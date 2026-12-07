// Checks that every body's eyes stay on it when it's turned as a still is
// (render.ts' still: yaw 0.32): an eye past the outline's edge is cut by
// the face's clip. Prints each body whose eye would be, and by how much.
//   $TMPDIR/esbuild tools/eyes.ts --bundle --platform=node --format=esm \
//     --alias:swarm=./tools/swarm-stub.mjs --outfile=tools/eyes.mjs && node tools/eyes.mjs && rm tools/eyes.mjs
import { presetOf, TYPES } from "../avatar";
import { Path2D } from "../canvas";
import { loadDrawing } from "../render";
import { rasterize } from "../vendor/bot-avatars/plastic";
import { SHAPE_PATHS } from "../vendor/bot-avatars/shapes";

await loadDrawing();
const N = 424, SPAN = 106, PAD = 3, YAW = 0.32, R = 30;
let bad = 0;
for (const { id } of TYPES) {
	const p = presetOf(id);
	const cov = rasterize(new Path2D(p.path ?? (SHAPE_PATHS as { [k: string]: string })[id]!) as never, N) as Uint8ClampedArray;
	const px = (v: number) => Math.round(((v + PAD) * N) / SPAN);
	const inside = (x: number, y: number) => cov[Math.min(N - 1, Math.max(0, px(y))) * N + Math.min(N - 1, Math.max(0, px(x)))]! > 127;
	// The eye turned toward the edge, at its outer side, at its middle and its top and bottom.
	for (const eyeY of [1, -3.5]) {
		const lon = Math.asin(12.5 / R) + YAW;
		const ex = p.faceX + p.faceScale * (R * Math.sin(lon) + 6.3 * Math.cos(lon));
		let over = 0;
		for (const dy of [-5, 0, 5]) {
			const y = p.faceY + p.faceScale * (eyeY + dy);
			let x = ex;
			while (x > p.faceX && !inside(x, y)) x -= 0.25;
			over = Math.max(over, ex - x);
		}
		if (over > 1) {
			bad++;
			console.log(`${id} (${eyeY === 1 ? "eyes" : "mouth"}): its eye is ${over.toFixed(1)} past its edge`);
		}
	}
}
console.log(bad ? `${bad} cut` : "every eye stays on its body");
process.exit(bad ? 1 : 0);
