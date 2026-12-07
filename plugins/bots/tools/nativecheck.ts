// Checks what canvas.wasm does in bot-avatars' place — the pile's bake
// (canvas/src/fur.rs) and the matcaps (matcap.rs) — against the library's
// own, pixel for pixel, and times both. Run after a change to either, or
// to the library, as tools/pictures.ts is run:
//   $TMPDIR/esbuild tools/nativecheck.ts --bundle --platform=node --format=esm \
//     --alias:swarm=./tools/swarm-stub.mjs --outfile=tools/nativecheck.mjs && node tools/nativecheck.mjs && rm tools/nativecheck.mjs
import { bakeFur, matcap, Path2D } from "../canvas";
import { loadDrawing } from "../render";
import { buildFabricMatcap, buildForm, buildMatcap, FUR_STOCK, furFor, rasterize, setNative, stockLights, type FurStyle } from "../vendor/bot-avatars/plastic";
import { SHAPE_PATHS } from "../vendor/bot-avatars/shapes";

await loadDrawing();
const names = ["dark", "light", "glint", "back", "backSoft", "mask", "haze", "core"] as const;
const styles: [string, FurStyle][] = [
	["stock", FUR_STOCK],
	["shag", { length: 1.8, density: 1.2, fuzz: 1.4, clumps: 0.9, curl: 1.2, gravity: 0.5 }],
	["crisp", { length: 0.6, density: 2, fuzz: 0.3, clumps: 0.1, curl: 0.2, gravity: 1 }],
];
let bad = 0;
let run = 0;
for (const shape of Object.keys(SHAPE_PATHS).slice(0, 3)) {
	for (const [sname, style] of styles) {
		for (const cap of [192, 320, 512]) {
			const N = 96;
			const cov = rasterize(new Path2D((SHAPE_PATHS as Record<string, string>)[shape]) as never, N)!;
			const form = buildForm(cov, N, 9.75);
			const lx = 0.5, ly = -0.8;
			const lights = stockLights(lx, ly);
			const pix = (f: Record<string, unknown>) => names.map((n) => {
				const c = f[n] as { width: number; getContext(k: string): { getImageData(x: number, y: number, w: number, h: number): { data: Uint8ClampedArray } } };
				return c.getContext("2d").getImageData(0, 0, c.width, c.width).data;
			});
			setNative({});
			let t = performance.now();
			const js = furFor(form, `js${run}`, 9.75, cap, lx, ly, style, lights);
			const tJs = performance.now() - t;
			setNative({ fur: (form, R, lx, ly, style, lights) => bakeFur(form.N, form.sd, form.h, R, lx, ly, style as never, lights) as never });
			t = performance.now();
			const na = furFor(form, `na${run}`, 9.75, cap, lx, ly, style, lights);
			const tNa = performance.now() - t;
			run++;
			const a = pix(js as never), b = pix(na as never);
			const report = names.map((n, i) => {
				let diff = 0, big = 0;
				for (let k = 0; k < a[i].length; k++) {
					const d = Math.abs(a[i][k] - b[i][k]);
					if (d > 0) diff++;
					if (d > 8) big++;
				}
				if (big > a[i].length * 0.001) bad++;
				return `${n} ${((100 * diff) / a[i].length).toFixed(2)}%/${((100 * big) / a[i].length).toFixed(3)}%`;
			});
			console.log(`${shape} ${sname} R${js.R}: js ${tJs.toFixed(0)}ms native ${tNa.toFixed(0)}ms | ${report.join(" ")}`);
		}
	}
}
// The matcaps, for frames and materials of every kind.
let seed = 7;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const unit = () => {
	const v = [rnd() - 0.5, rnd() - 0.5, rnd() - 0.5];
	const l = Math.hypot(...v);
	return v.map((x) => x / l) as [number, number, number];
};
let worst = 0;
for (let n = 0; n < 200; n++) {
	const f = { L: unit(), V: unit(), H: unit(), U: unit(), W: unit(), A: unit(), B: unit(), D: unit(), K: unit() };
	const c = [rnd(), rnd(), rnd()] as [number, number, number];
	const p = { shadow: 0.1 + rnd(), highlight: rnd() * 1.5, spread: 0.3 + rnd() * 1.5, rim: rnd(), vivid: n % 3 ? rnd() : undefined, front: n % 4 ? rnd() * 1.5 : undefined, backSoft: n % 5 ? rnd() : undefined, sheen: n % 2 ? rnd() : undefined, shine: rnd() };
	for (const fabric of [false, true]) {
		const a = new Float32Array(64 * 64 * 3), b = new Float32Array(64 * 64 * 3);
		setNative({});
		(fabric ? buildFabricMatcap : buildMatcap)(a, c, f as never, p);
		setNative({ matcap });
		(fabric ? buildFabricMatcap : buildMatcap)(b, c, f as never, p);
		for (let j = 0; j < 64; j++)
			for (let i = 0; i < 64; i++) {
				const nx = (i / 63) * 2 - 1, ny = (j / 63) * 2 - 1;
				if (nx * nx + ny * ny > 1.14) continue;
				for (let ch = 0; ch < 3; ch++) worst = Math.max(worst, Math.abs(a[(j * 64 + i) * 3 + ch] - b[(j * 64 + i) * 3 + ch]));
			}
	}
}
console.log(`matcaps: at most ${worst.toFixed(4)} apart (of 255)`);
if (worst > 0.5) bad++;
const ta = new Float32Array(64 * 64 * 3), f0 = { L: unit(), V: unit(), H: unit(), U: unit(), W: unit(), A: unit(), B: unit(), D: unit(), K: unit() }, p0 = { shadow: 0.4, highlight: 1, spread: 1, rim: 0.5 };
for (const [name, n] of [["js", {}], ["native", { matcap }]] as const) {
	setNative(n);
	const t = performance.now();
	for (let i = 0; i < 100; i++) buildFabricMatcap(ta, [0.5, 0.3, 0.2], f0 as never, p0);
	console.log(`fabric matcap ${name}: ${((performance.now() - t) / 100).toFixed(2)}ms`);
}
console.log(bad ? `${bad} differ` : "same");
process.exit(bad ? 1 : 0);
