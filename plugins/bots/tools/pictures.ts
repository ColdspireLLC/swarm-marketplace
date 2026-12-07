// Draws the pictures that ship with the plugin (bundled.ts): every shape's
// tile, in one sheet, and each template where Bots shows it, as render.ts
// draws them in Swarm. Run from the plugin's folder, with an esbuild (Swarm's go.mod has
// one: go build -o $TMPDIR/esbuild github.com/evanw/esbuild/cmd/esbuild):
//
//   printf 'export const BUNDLED: { [key: string]: string } = {};\nexport const SHAPES = { src: "", cols: 1, at: {} as { [type: string]: number } };\n' > bundled.ts
//   $TMPDIR/esbuild tools/pictures.ts --bundle --platform=node --format=esm \
//     --alias:swarm=./tools/swarm-stub.mjs --outfile=tools/pictures.mjs && node tools/pictures.mjs && rm tools/pictures.mjs
import { mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { plain, TYPES, type Avatar } from "../avatar";
import { drawSheet, keyOf, loadDrawing, picture, SIZES, waiting, type Kind } from "../render";
import { TEMPLATES } from "../templates";

const want: [Avatar, number, Kind][] = [
	...TEMPLATES.flatMap((t) => [
		[t.avatar, SIZES.card, "default"],
		[t.avatar, SIZES.chip, "default"],
		[t.avatar, SIZES.pick, "default"],
		[t.avatar, SIZES.pick, "working"],
		[t.avatar, SIZES.hero, "working"],
	] as [Avatar, number, Kind][]),
];

await loadDrawing();
const ask = () => want.map(([a, css, kind]) => picture(a, css, kind));
ask();
// Each is drawn once its fur is baked: until none waits, and twice more for the stand-ins' places.
for (let calm = 0; calm < 50; ) {
	await new Promise((r) => setTimeout(r, 20));
	ask();
	calm = waiting() ? 0 : calm + 1;
}
rmSync("pictures", { recursive: true, force: true });
mkdirSync("pictures");
const lines: string[] = [];
for (const [[a, css, kind], png] of want.map((w, i) => [w, ask()[i]] as const)) {
	if (!(png instanceof Uint8Array)) throw new Error(`${a.type} at ${css} wasn't drawn`);
	const key = keyOf(a, css, kind);
	const name = `pictures/${createHash("sha256").update(key).digest("hex").slice(0, 16)}.png`;
	writeFileSync(name, png);
	lines.push(`\t${JSON.stringify(key)}: ${JSON.stringify(name)},`);
}
// Every shape's tile, plain, in one picture: a cell each, in TYPES' order.
const COLS = 10;
const sheet = await drawSheet(TYPES.map((t) => plain(t.id)), SIZES.tile, COLS);
if (!sheet) throw new Error("the shapes' sheet wasn't drawn");
writeFileSync("pictures/shapes.png", sheet);
writeFileSync(
	"bundled.ts",
	`// Pictures that ship drawn, so a first look at Bots draws nothing: the
// templates, by their key (render.ts' keyOf), at the sizes they're shown;
// and every shape's tile, plain, as cells of one picture (SHAPES: a window
// keeps only so many pictures, and the studio shows every shape at once).
// Written by tools/pictures.ts; see README.md.
export const BUNDLED: { [key: string]: string } = {
${lines.sort().join("\n")}
};

/** The shapes' tiles: the picture, its cells a row, and each type's cell. */
export const SHAPES: { src: string; cols: number; at: { [type: string]: number } } = {
	src: "pictures/shapes.png",
	cols: ${COLS},
	at: { ${TYPES.map((t, i) => `${t.id}: ${i}`).join(", ")} },
};
`,
);
console.log(`${readdirSync("pictures").length} pictures`);
process.exit(0);
