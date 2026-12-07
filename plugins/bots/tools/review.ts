// Draws bodies in sets of looks, side by side, to look over: whether a hat
// sits on every head, headphones beside every pair of eyes, a marking on
// every material. A look a column, as many bodies a row as fit eight tiles. Run from the plugin's
// folder, as tools/pictures.ts is, after a change to how anything is worn,
// placed or drawn, and look at each row:
//
//   $TMPDIR/esbuild tools/review.ts --bundle --platform=node --format=esm \
//     --alias:swarm=./tools/swarm-stub.mjs --outfile=tools/review.mjs
//   node tools/review.mjs OUT.png SET [TYPE[+EARS]…]   (every body without any)
//   SIZE=160 node tools/review.mjs …                    (larger tiles)
//
// SET is one of the keys of SETS below, or shuffle (what Shuffle gives). A dozen bodies make a sheet that
// reads well; all of them, a very tall one.
import { writeFileSync } from "node:fs";
import { EARS, generate, plain, TOPPERS, TYPES, type Avatar } from "../avatar";
import type { Kind } from "../render";
import { drawSheet } from "../render";

type Look = Partial<Avatar> & { kind?: Exclude<Kind, "loop"> };
const SETS: { [set: string]: Look[] } = {
	// What's worn: each hat, and headphones and a bow tie with one.
	wear: [{ hat: "beanie", accent: "sky" }, { hat: "crown" }, { hat: "beret", accent: "red", glasses: "round" }, { headphones: true, neck: "bow", accent: "red", hat: "party" }],
	phones: [{ headphones: true, accent: "red" }, { headphones: true, neck: "bow", face: "mouth" }, { headphones: true, hat: "beanie", accent: "sky" }, { headphones: true, glasses: "shades", hat: "crown" }],
	// Bots' own hats, what's at its neck, and what's at its eyes.
	hats: (["tophat", "cowboy", "wizard", "cap", "chef", "santa", "viking", "flowers", "halo"] as const).map((hat) => ({ hat })),
	necks: (["bow", "tie", "bandana", "bell", "medal"] as const).map((neck) => ({ neck, face: "mouth" as const })),
	eyewear: (["aviators", "tiny", "visor", "monocle", "patch"] as const).map((glasses) => ({ glasses })),
	// One look of each, eight bodies a row: all of them at a glance.
	plain: [{}],
	phone: [{ headphones: true, accent: "red" }],
	beanie: [{ hat: "beanie", accent: "sky" }],
	glasses: [{ glasses: "round" }, { glasses: "square", face: "mouth" }, { glasses: "shades" }, { glasses: "round", brows: "bold", lashes: true, cheeks: "both" }],
	// What stands on its head, and its ears (a stock body's).
	toppers: TOPPERS.slice(1).map((t) => ({ topper: t.id })),
	ears: EARS.slice(1).map((e) => ({ ears: e.id })),
	// Its markings, each kind, and in each material.
	marks: (["belly", "front", "muzzle", "mask", "patches", "stripes", "spots", "dipped"] as const).map((marking) => ({ marking })),
	materials: (["fabric", "plastic", "smooth", "crisp", "flat"] as const).map((material) => ({ material })),
	// Its face: each nose, and what its mouth has.
	noses: (["button", "heart", "snout", "beak", "whiskers", "big", "clown"] as const).map((nose) => ({ nose, face: "mouth" as const })),
	mouths: (["fangs", "teeth", "tongue", "mustache"] as const).map((mouth) => ({ mouth, face: "mouth" as const })),
	// Each state it's shown in.
	moods: (["default", "working", "worried", "sleeping"] as const).map((kind) => ({ kind, face: "mouth" as const })),
};

const [out, set, ...types] = process.argv.slice(2);
/** A tile's size: 72, or SIZE's for a closer look at a few. */
const SIZE = Number(process.env.SIZE) || 72;
if (out && set === "shuffle") {
	// What Shuffle gives, and a new bot by its name: generate's own, 64 of them (or as many as asked), eight a row.
	const n = Number(types[0]) || 64;
	const png = await drawSheet(Array.from({ length: n }, (_, i) => generate("bot", i + 1)), 72, 8, { ground: "#FAFAF8" });
	if (!png) throw new Error("the sheet wasn't drawn");
	writeFileSync(out, png);
	console.log(`${n} shuffles: ${out}`);
	process.exit(0);
}
const looks = SETS[set ?? ""];
if (!out || !looks) {
	console.error(`usage: review.mjs OUT.png SET [TYPE[+EARS]…]\nSET: ${Object.keys(SETS).join(", ")}, or shuffle [COUNT]`);
	process.exit(2);
}
const bodies = (types.length ? types : TYPES.map((t) => t.id)).map((spec) => {
	const [type, ears] = spec.split("+");
	if (!TYPES.some((t) => t.id === type)) throw new Error(`no body ${type}`);
	return { ...plain(type as Avatar["type"]), ...(ears ? { ears: ears as Avatar["ears"] } : {}) };
});
// As many bodies a row as fit eight tiles: two of four looks, one of many.
const cols = Math.max(1, Math.min(bodies.length, Math.floor(8 / looks.length))) * looks.length;
const png = await drawSheet(bodies.flatMap((b) => looks.map(({ kind, ...l }) => [{ ...b, ...l } as Avatar, kind ?? "default"] as [Avatar, Exclude<Kind, "loop">])), SIZE, cols, { ground: "#FAFAF8" });
if (!png) throw new Error("the sheet wasn't drawn");
writeFileSync(out, png);
console.log(`${bodies.length} bodies in ${looks.length} looks: ${out}`);
process.exit(0);
