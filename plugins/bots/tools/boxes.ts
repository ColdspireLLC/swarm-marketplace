// Prints each of Bots' bodies' outline's box (shapes.ts' BOXES), measured
// off it rasterized: run after drawing a new body, and paste its line.
//   $TMPDIR/esbuild tools/boxes.ts --bundle --platform=node --format=esm \
//     --alias:swarm=./tools/swarm-stub.mjs --outfile=tools/boxes.mjs && node tools/boxes.mjs && rm tools/boxes.mjs
import { Path2D } from "../canvas";
import { loadDrawing } from "../render";
import { DRAWN } from "../shapes";
import { rasterize } from "../vendor/bot-avatars/plastic";

await loadDrawing();
const N = 424, SPAN = 106, PAD = 3;
for (const [id, b] of Object.entries(DRAWN)) {
	const cov = rasterize(new Path2D(b.path) as never, N) as Uint8ClampedArray;
	let x0 = N, y0 = N, x1 = 0, y1 = 0;
	for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) if (cov[y * N + x]! > 127) ((x0 = Math.min(x0, x)), (x1 = Math.max(x1, x)), (y0 = Math.min(y0, y)), (y1 = Math.max(y1, y)));
	const u = (i: number) => Math.round((i * SPAN) / N - PAD);
	console.log(`\t${id}: [${u(x0)}, ${u(y0)}, ${u(x1 + 1)}, ${u(y1 + 1)}],`);
}
process.exit(0);
