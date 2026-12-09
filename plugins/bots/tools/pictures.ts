// Draws the pictures that ship with the plugin (bundled.ts): every shape's
// tile, in one sheet, every choice's of the studio's, in another, and each
// template where Bots shows it, as render.ts draws them in Swarm. Run from the plugin's folder, with an esbuild (Swarm's go.mod has
// one: go build -o $TMPDIR/esbuild github.com/evanw/esbuild/cmd/esbuild):
//
//   $TMPDIR/esbuild tools/pictures.ts --bundle --platform=node --format=esm \
//     --alias:swarm=./tools/swarm-stub.mjs --outfile=tools/pictures.mjs && node tools/pictures.mjs && rm tools/pictures.mjs
import { mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { deflateSync, inflateSync } from "node:zlib";
import { createHash } from "node:crypto";
import { plain, TYPES, type Avatar } from "../avatar";
import { CELL, inTile, tiles, ZOOM } from "../choices";
import { drawSheet, drawTiles, keyOf, loadDrawing, stillBaked, type Kind } from "../paint";
import { TEMPLATES } from "../templates";

/** The sizes the plugin shows avatars at (render.ts' SIZES, which imports the plugin's API). */
const SIZES = { tile: 32, card: 56, pick: 40, chip: 28, hero: 44 };

// Each as a display of two pixels to a point shows it, and one of three (a phone's). The empty page's row hops (hero, at work), and so does the template chosen in the form (pick, at work). And each on the studio's stage, as a computer's and a phone's show it (look.tsx' stageOf): opened on a template's look, it shows it at once.
const want: [Avatar, number, Kind, number][] = TEMPLATES.flatMap((t) => [
	...[2, 3].flatMap(
		(dpr) =>
			[
				[t.avatar, SIZES.card, "default", dpr],
				[t.avatar, SIZES.chip, "default", dpr],
				[t.avatar, SIZES.pick, "default", dpr],
				[t.avatar, SIZES.pick, "working", dpr],
				[t.avatar, SIZES.hero, "working", dpr],
			] as [Avatar, number, Kind, number][],
	),
	[t.avatar, 132, "default", 2],
	[t.avatar, 84, "default", 3],
]);

await loadDrawing();
const drawn = want.map(([a, css, kind, dpr]) => stillBaked(a, css, kind, dpr));
// Every shape's tile, plain, in one picture: a cell each, in TYPES' order.
const COLS = 10;
const sheet = await drawSheet(TYPES.map((t) => plain(t.id)), SIZES.tile, COLS);
// And at three pixels to a point: a phone's tiles, and on a display of two a figure half again as large (a type's own markings' tile).
const sheet3 = await drawSheet(TYPES.map((t) => plain(t.id)), SIZES.tile, COLS, { dpr: 3 });
// Every choice of the studio's, on its figure, in one picture; and again for a display of three pixels to a point (a phone's).
const TILE_COLS = 10;
const all = tiles();
const choices = await drawTiles(all, { cell: CELL, cols: TILE_COLS, inTile, zoom: ZOOM });
const choices3 = await drawTiles(all, { cell: CELL, cols: TILE_COLS, inTile, zoom: ZOOM, dpr: 3 });
// All of them drawn before any that ships is touched: a run that fails leaves what's there.
for (const [i, [a, css]] of want.entries()) if (!(drawn[i] instanceof Uint8Array)) throw new Error(`${a.type} at ${css} wasn't drawn`);
if (!sheet || !sheet3) throw new Error("the shapes' sheet wasn't drawn");
if (!choices || !choices3) throw new Error("the choices' sheet wasn't drawn");
/**
 * A PNG packed as small as zlib makes it: the canvas packs its pictures
 * fast, as it must for those it makes while Swarm runs; these are made
 * once and sent to every window.
 */
function packed(png: Uint8Array): Uint8Array {
	const b = Buffer.from(png);
	const chunks: { type: string; data: Buffer }[] = [];
	for (let at = 8; at < b.length; ) {
		const n = b.readUInt32BE(at);
		chunks.push({ type: b.toString("latin1", at + 4, at + 8), data: b.subarray(at + 8, at + 8 + n) });
		at += 12 + n;
	}
	const idat = deflateSync(inflateSync(Buffer.concat(chunks.filter((c) => c.type === "IDAT").map((c) => c.data))), { level: 9, memLevel: 9 });
	const table = new Uint32Array(256).map((_, i) => {
		let c = i;
		for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
		return c >>> 0;
	});
	const chunk = (type: string, data: Buffer) => {
		const body = Buffer.concat([Buffer.from(type, "latin1"), data]);
		let crc = 0xffffffff;
		for (const v of body) crc = table[(crc ^ v) & 0xff]! ^ (crc >>> 8);
		const out = Buffer.alloc(body.length + 8);
		out.writeUInt32BE(data.length, 0);
		body.copy(out, 4);
		out.writeUInt32BE((crc ^ 0xffffffff) >>> 0, body.length + 4);
		return out;
	};
	let done = false;
	const out = [b.subarray(0, 8)];
	for (const c of chunks) {
		if (c.type !== "IDAT") out.push(chunk(c.type, c.data));
		else if (!done) (out.push(chunk("IDAT", idat)), (done = true));
	}
	const small = Buffer.concat(out);
	return small.length < b.length ? small : png;
}
rmSync("pictures", { recursive: true, force: true });
mkdirSync("pictures");
const lines: string[] = [];
for (const [i, [a, css, kind, dpr]] of want.entries()) {
	const key = keyOf(a, css, kind, dpr);
	const name = `pictures/${createHash("sha256").update(key).digest("hex").slice(0, 16)}.png`;
	writeFileSync(name, packed(drawn[i] as Uint8Array));
	lines.push(`\t${JSON.stringify(key)}: ${JSON.stringify(name)},`);
}
writeFileSync("pictures/shapes.png", packed(sheet));
writeFileSync("pictures/shapes@3x.png", packed(sheet3));
writeFileSync("pictures/choices.png", packed(choices));
writeFileSync("pictures/choices@3x.png", packed(choices3));
writeFileSync(
	"bundled.ts",
	`// Pictures that ship drawn, so a first look at Bots draws nothing: the
// templates, by their key (render.ts' keyOf), at the sizes they're shown;
// every shape's tile, plain, as cells of one picture (SHAPES: a window
// keeps only so many pictures, and the studio shows every shape at once);
// and every choice's tile of the studio's (choices.ts), cells of another.
// Written by tools/pictures.ts; see README.md.
export const BUNDLED: { [key: string]: string } = {
${lines.sort().join("\n")}
};

/** The shapes' tiles: the picture, and the one at three pixels to a point; its cells a row, its rows, and each type's cell. */
export const SHAPES: { src: string; sharp: string; cols: number; rows: number; at: { [type: string]: number } } = {
	src: "pictures/shapes.png",
	sharp: "pictures/shapes@3x.png",
	cols: ${COLS},
	rows: ${Math.ceil(TYPES.length / COLS)},
	at: { ${TYPES.map((t, i) => `${t.id}: ${i}`).join(", ")} },
};

/** The choices' tiles: the picture, and the one for a display of three pixels to a point; its cells' side in points, its cells a row, its rows, and each choice's cell. */
export const CHOICES: { src: string; sharp: string; cell: number; cols: number; rows: number; at: { [key: string]: number } } = {
	src: "pictures/choices.png",
	sharp: "pictures/choices@3x.png",
	cell: ${CELL},
	cols: ${TILE_COLS},
	rows: ${Math.ceil(all.length / TILE_COLS)},
	at: { ${all.map((t, i) => `${JSON.stringify(t.key)}: ${i}`).join(", ")} },
};
`,
);
console.log(`${readdirSync("pictures").length} pictures`);
process.exit(0);
