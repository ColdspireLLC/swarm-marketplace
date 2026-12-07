// Checks what canvas.wasm does in bot-avatars' place — the pile's bake
// (canvas/src/fur.rs), the matcaps (matcap.rs), and a body's form, its
// soft mask and its texels' shading (form.rs) — against the library's
// own, pixel for pixel, and times both. Run after a change to either, or
// to the library, as tools/pictures.ts is run:
//   $TMPDIR/esbuild tools/nativecheck.ts --bundle --platform=node --format=esm \
//     --alias:swarm=./tools/swarm-stub.mjs --outfile=tools/nativecheck.mjs && node tools/nativecheck.mjs && rm tools/nativecheck.mjs
import { bakeFur, buildForm as nativeForm, matcap, Path2D, shadeTexels as nativeShade, softMask as nativeSoft } from "../canvas";
import { loadDrawing } from "../render";
import { buildFabricMatcap, buildForm, buildMatcap, edgeLift, FUR_STOCK, furFor, rasterize, setNative, shadeTexels, softMaskOf, stockLights, type FurStyle } from "../vendor/bot-avatars/plastic";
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
// A body's form, its soft mask and its shaded texels, for every stock outline at each size a form is made at.
{
	const worstOf = (a: ArrayLike<number>, b: ArrayLike<number>) => {
		let w = 0;
		for (let i = 0; i < a.length; i++) w = Math.max(w, Math.abs(a[i]! - b[i]!));
		return w;
	};
	const far = { i00: 0, w: 0, ao: 0, sd: 0, h: 0, soft: 0, shade: 0 };
	const took = { js: 0, native: 0, softJs: 0, softNative: 0, shadeJs: 0, shadeNative: 0 };
	let forms = 0;
	const mc = new Float32Array(64 * 64 * 3), aoMul = new Float32Array(256);
	buildFabricMatcap(mc, [0.5, 0.3, 0.2], f0 as never, p0);
	for (let a = 0; a < 256; a++) aoMul[a] = Math.max(0, 1 - 0.9 * (1 - a / 255));
	for (const shape of Object.keys(SHAPE_PATHS)) {
		for (const N of [64, 96, 128]) {
			const cov = rasterize(new Path2D((SHAPE_PATHS as Record<string, string>)[shape]) as never, N)!;
			setNative({});
			let t = performance.now();
			const js = buildForm(cov, N, 9.75);
			took.js += performance.now() - t;
			t = performance.now();
			const na = nativeForm(cov, N, 9.75)!;
			took.native += performance.now() - t;
			forms++;
			// Its matcap cells, as where they point (a cell over is the same light, a texel's weight apart).
			let cells = 0;
			for (let i = 0; i < N * N; i++) if (js.i00[i] !== na.i00[i]) cells++;
			far.i00 = Math.max(far.i00, cells / (N * N));
			far.w = Math.max(far.w, worstOf(js.wx, na.wx), worstOf(js.wy, na.wy));
			far.ao = Math.max(far.ao, worstOf(js.ao, na.ao));
			far.sd = Math.max(far.sd, worstOf(js.sd, na.sd));
			far.h = Math.max(far.h, worstOf(js.h, na.h));
			const pixels = (c: unknown) => {
				const k = c as { width: number; getContext(k: string): { getImageData(x: number, y: number, w: number, h: number): { data: Uint8ClampedArray } } };
				return k.getContext("2d").getImageData(0, 0, k.width, k.width).data;
			};
			for (const R of [192, 320]) {
				t = performance.now();
				const sj = softMaskOf(js, R);
				took.softJs += performance.now() - t;
				t = performance.now();
				const sn = nativeSoft(N, js.sd, R);
				took.softNative += performance.now() - t;
				far.soft = Math.max(far.soft, worstOf(pixels(sj), pixels(sn)));
			}
			for (const lift of [undefined, edgeLift(js)]) {
				const pj = new Uint8ClampedArray(N * N * 4), pn = new Uint8ClampedArray(N * N * 4);
				t = performance.now();
				shadeTexels(js, mc, pj, aoMul, lift);
				took.shadeJs += performance.now() - t;
				t = performance.now();
				nativeShade(js, mc, pn, aoMul, lift);
				took.shadeNative += performance.now() - t;
				// Where it's drawn: what's clear keeps what the picture had there.
				for (let i = 0; i < N * N; i++) if (js.ao[i]) for (let ch = 0; ch < 4; ch++) far.shade = Math.max(far.shade, Math.abs(pj[i * 4 + ch]! - pn[i * 4 + ch]!));
			}
		}
	}
	console.log(`forms: cells ${(100 * far.i00).toFixed(2)}% apart at most, weights ${far.w}, ao ${far.ao} (of 255), sd ${far.sd.toExponential(1)}, h ${far.h.toExponential(1)}; soft masks ${far.soft}, shaded ${far.shade} (of 255)`);
	console.log(`a form: js ${(took.js / forms).toFixed(1)}ms native ${(took.native / forms).toFixed(1)}ms; a soft mask: js ${(took.softJs / forms / 2).toFixed(1)}ms native ${(took.softNative / forms / 2).toFixed(1)}ms; shading: js ${(took.shadeJs / forms / 2).toFixed(2)}ms native ${(took.shadeNative / forms / 2).toFixed(2)}ms`);
	if (far.i00 > 0.001 || far.w > 1 || far.ao > 1 || far.sd > 1e-4 || far.h > 1e-4 || far.soft > 1 || far.shade > 1) bad++;
}
console.log(bad ? `${bad} differ` : "same");
process.exit(bad ? 1 : 0);
