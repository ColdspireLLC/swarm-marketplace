// A bot's avatar: a 3D character drawn by bot-avatars (vendor/bot-avatars)
// — one of its eighteen bodies or Bots' forty more (shapes.ts: a bunny,
// a penguin, a panda, a mushroom, a UFO…) — with ears and something on
// its head if it likes, in plush fur of a style, plastic, clay, toon or
// flat, in a colour and a tone, with markings in a second colour (its
// own: a penguin's front; or a belly, a mask, stripes, spots…); its eyes
// alone or a mouth too, in an ink, and a nose, cheeks, brows, lashes,
// fangs or a mustache (features.ts); and what it wears: a hat, glasses,
// headphones, something at its neck, in a colour. This is the choice; render.ts
// draws it.
import type { Brows, Cheeks, Mouth, Nose } from "./features";
import { EXTRA_BODIES, type Ears, type Marking, type Patch, type Topper } from "./shapes";
import type { MoreHat, Neck } from "./wearmore";
import { botAvatarPresets } from "./vendor/bot-avatars/presets";

export type { Brows, Cheeks, Ears, Marking, Mouth, Neck, Nose, Patch, Topper };
export type StockType = "clover" | "flower" | "triangle" | "square" | "blob" | "ghost" | "circle" | "drop" | "star" | "droid" | "mech" | "alien" | "hexagon" | "cat" | "cloud" | "pill" | "pebble" | "puddle";
export type ExtraType =
	| ("bunny" | "bear" | "mouse" | "pig" | "fox" | "owl" | "frog" | "chick" | "heart" | "mushroom" | "egg" | "ufo" | "octopus" | "tooth" | "pumpkin" | "bat" | "cactus" | "gem")
	| ("penguin" | "dog" | "panda" | "koala" | "lion" | "tiger" | "monkey" | "elephant" | "cow" | "sheep" | "deer" | "hedgehog" | "whale" | "shark" | "bee" | "dino" | "crab" | "raccoon" | "axolotl" | "ladybug" | "fish" | "giraffe");
export type BodyType = StockType | ExtraType;
export type Face = "eyes" | "mouth";
export type Hat = "none" | "beret" | "beanie" | "party" | "crown" | MoreHat;
/** Glasses, and what else it wears at its eyes: a monocle, a patch over one. */
export type Glasses = "none" | "round" | "square" | "shades" | "aviators" | "tiny" | "visor" | "monocle" | "patch";
export type Material = "fabric" | "plastic" | "smooth" | "crisp" | "flat";
export type Fur = "classic" | "short" | "shaggy" | "curly" | "sleek";
export type Tone = "soft" | "normal" | "vivid";

export interface Avatar {
	type: BodyType;
	/** A colour's id (COLORS), a colour of its own as #rrggbb, or "" for its type's own. */
	color: string;
	tone: Tone;
	material: Material;
	/** Its fur's style, plush. */
	fur: Fur;
	/** Its markings, in a second colour: its type's own (a penguin's front; nothing, for a type with none), or a kind any body takes. */
	marking: Marking;
	/** Their colour: "" for its type's own, or one that shows on its colour (pale on a dark one, dark on a pale), a colour's id, or #rrggbb. */
	mark: string;
	ears: Ears;
	topper: Topper;
	face: Face;
	/** Its eyes' ink: "" for black or white as its colour wants, an ink's id (INKS), or #rrggbb. */
	eyes: string;
	nose: Nose;
	cheeks: Cheeks;
	brows: Brows;
	lashes: boolean;
	/** What its mouth has besides: fangs, buck teeth, its tongue out, a mustache. */
	mouth: Mouth;
	hat: Hat;
	glasses: Glasses;
	headphones: boolean;
	/** What it wears at its neck. */
	neck: Neck;
	/** What it wears' colour: "" for a soft black, a colour's id, or #rrggbb. */
	accent: string;
}

/** A body's preset: its colour, where its face sits, its light; and its own outline, for one of Bots'. */
export interface Preset {
	label: string;
	color: string;
	faceX: number;
	faceY: number;
	faceScale: number;
	brightness?: number;
	saturation?: number;
	path?: string;
	/** Its own markings and their colour, and what a plain one has besides (a beak, curly fur): Bots' bodies'. */
	marks?: Patch[];
	mark?: string;
	look?: { [field: string]: string | boolean };
	hat?: number;
}

const presets = { ...(botAvatarPresets as { [t in StockType]: Preset }), ...(EXTRA_BODIES as { [t in ExtraType]: Preset }) } as { [t in BodyType]: Preset };

export const TYPES: { id: BodyType; name: string }[] = (Object.keys(presets) as BodyType[]).map((id) => ({ id, name: presets[id].label }));
export const FACES: { id: Face; name: string }[] = [
	{ id: "eyes", name: "Eyes" },
	{ id: "mouth", name: "Eyes and mouth" },
];
export const HATS: { id: Hat; name: string }[] = [
	{ id: "none", name: "None" },
	{ id: "beret", name: "Beret" },
	{ id: "beanie", name: "Beanie" },
	{ id: "party", name: "Party hat" },
	{ id: "crown", name: "Crown" },
	{ id: "tophat", name: "Top hat" },
	{ id: "cowboy", name: "Cowboy hat" },
	{ id: "wizard", name: "Wizard hat" },
	{ id: "cap", name: "Cap" },
	{ id: "chef", name: "Chef's hat" },
	{ id: "santa", name: "Santa hat" },
	{ id: "viking", name: "Viking helmet" },
	{ id: "flowers", name: "Flower crown" },
	{ id: "halo", name: "Halo" },
];
export const GLASSES: { id: Glasses; name: string }[] = [
	{ id: "none", name: "None" },
	{ id: "round", name: "Round glasses" },
	{ id: "square", name: "Square glasses" },
	{ id: "shades", name: "Shades" },
	{ id: "aviators", name: "Aviators" },
	{ id: "tiny", name: "Tiny glasses" },
	{ id: "visor", name: "Visor" },
	{ id: "monocle", name: "Monocle" },
	{ id: "patch", name: "Eye patch" },
];
export const NECKS: { id: Neck; name: string }[] = [
	{ id: "none", name: "Nothing at its neck" },
	{ id: "bow", name: "Bow tie" },
	{ id: "tie", name: "Tie" },
	{ id: "bandana", name: "Bandana" },
	{ id: "bell", name: "Bell" },
	{ id: "medal", name: "Medal" },
];
export const MATERIALS: { id: Material; name: string }[] = [
	{ id: "fabric", name: "Plush" },
	{ id: "plastic", name: "Plastic" },
	{ id: "smooth", name: "Clay" },
	{ id: "crisp", name: "Toon" },
	{ id: "flat", name: "Flat" },
];
export const FURS: { id: Fur; name: string }[] = [
	{ id: "classic", name: "Classic" },
	{ id: "short", name: "Short" },
	{ id: "shaggy", name: "Shaggy" },
	{ id: "curly", name: "Curly" },
	{ id: "sleek", name: "Sleek" },
];
export const TONES: { id: Tone; name: string }[] = [
	{ id: "soft", name: "Soft" },
	{ id: "normal", name: "Bright" },
	{ id: "vivid", name: "Vivid" },
];
export const EARS: { id: Ears; name: string }[] = [
	{ id: "none", name: "No ears" },
	{ id: "pointy", name: "Pointy ears" },
	{ id: "round", name: "Round ears" },
	{ id: "bunny", name: "Bunny ears" },
	{ id: "mouse", name: "Mouse ears" },
	{ id: "floppy", name: "Floppy ears" },
	{ id: "antlers", name: "Antlers" },
	{ id: "wings", name: "Wings" },
];
export const TOPPERS: { id: Topper; name: string }[] = [
	{ id: "none", name: "Nothing on top" },
	{ id: "antenna", name: "Antenna" },
	{ id: "antennae", name: "Antennae" },
	{ id: "horns", name: "Horns" },
	{ id: "unicorn", name: "Unicorn horn" },
	{ id: "sprout", name: "Sprout" },
	{ id: "flower", name: "Flower" },
	{ id: "bow", name: "Bow" },
	{ id: "mohawk", name: "Mohawk" },
	{ id: "tuft", name: "Tuft" },
	{ id: "heart", name: "Heart bobble" },
	{ id: "star", name: "Star bobble" },
];
export const MARKINGS: { id: Marking; name: string }[] = [
	{ id: "none", name: "No markings" },
	{ id: "own", name: "Its own" },
	{ id: "belly", name: "Belly" },
	{ id: "front", name: "Front" },
	{ id: "muzzle", name: "Muzzle" },
	{ id: "mask", name: "Mask" },
	{ id: "patches", name: "Eye patches" },
	{ id: "stripes", name: "Stripes" },
	{ id: "spots", name: "Spots" },
	{ id: "dipped", name: "Dipped" },
];
export const MOUTHS: { id: Mouth; name: string }[] = [
	{ id: "none", name: "Nothing more" },
	{ id: "fangs", name: "Fangs" },
	{ id: "teeth", name: "Buck teeth" },
	{ id: "tongue", name: "Tongue out" },
	{ id: "mustache", name: "Mustache" },
];
export const NOSES: { id: Nose; name: string }[] = [
	{ id: "none", name: "No nose" },
	{ id: "button", name: "Button nose" },
	{ id: "heart", name: "Heart nose" },
	{ id: "snout", name: "Snout" },
	{ id: "beak", name: "Beak" },
	{ id: "whiskers", name: "Whiskers" },
	{ id: "big", name: "Big nose" },
	{ id: "clown", name: "Clown nose" },
];
export const CHEEKS: { id: Cheeks; name: string }[] = [
	{ id: "none", name: "Plain cheeks" },
	{ id: "blush", name: "Blush" },
	{ id: "freckles", name: "Freckles" },
	{ id: "both", name: "Blush and freckles" },
];
export const BROWS: { id: Brows; name: string }[] = [
	{ id: "none", name: "No brows" },
	{ id: "soft", name: "Soft brows" },
	{ id: "bold", name: "Bold brows" },
];

export interface Colour {
	id: string;
	name: string;
	hex: string;
}

/** The colours to pick from, beside each type's own: bot-avatars' palette, then a few deeper ones. */
export const COLORS: Colour[] = [
	{ id: "sky", name: "Sky", hex: "#41C4FF" },
	{ id: "mint", name: "Mint", hex: "#2FCB7A" },
	{ id: "magenta", name: "Magenta", hex: "#DC48FF" },
	{ id: "lavender", name: "Lavender", hex: "#9A62FF" },
	{ id: "teal", name: "Teal", hex: "#1ED3C6" },
	{ id: "butter", name: "Butter", hex: "#EFDB8E" },
	{ id: "lime", name: "Lime", hex: "#9CD66A" },
	{ id: "coral", name: "Coral", hex: "#EB7575" },
	{ id: "apricot", name: "Apricot", hex: "#EAA06F" },
	{ id: "periwinkle", name: "Periwinkle", hex: "#ACAAF3" },
	{ id: "pink", name: "Pink", hex: "#EE8BDB" },
	{ id: "sage", name: "Sage", hex: "#ABC793" },
	{ id: "slate", name: "Slate", hex: "#95A6C4" },
	{ id: "cloud", name: "Cloud", hex: "#D5DBEA" },
	{ id: "white", name: "White", hex: "#F4F2FA" },
	{ id: "red", name: "Red", hex: "#E5484D" },
	{ id: "orange", name: "Orange", hex: "#F76B15" },
	{ id: "black", name: "Black", hex: "#2B2B31" },
];

/** Eyes' inks to pick from, beside its own (black or white, as its colour wants). */
export const INKS: Colour[] = [
	{ id: "ink", name: "Ink", hex: "#1E1A33" },
	{ id: "snow", name: "Snow", hex: "#F7F5F2" },
	{ id: "cocoa", name: "Cocoa", hex: "#5A3A2A" },
	{ id: "ocean", name: "Ocean", hex: "#1F5FD1" },
	{ id: "forest", name: "Forest", hex: "#1E7A46" },
	{ id: "berry", name: "Berry", hex: "#B0256B" },
	{ id: "gold", name: "Gold", hex: "#C99212" },
];

/** A colour of its own, as #rrggbb, rather than one of COLORS's. */
export const isHex = (v: string) => /^#[0-9a-f]{6}$/i.test(v);

/** A type's preset: its colour, where its face sits, its light. */
export const presetOf = (t: BodyType) => presets[t] ?? presets.clover;

/** The colour an avatar is drawn in: its type's own for "", one of COLORS by id, or its own #rrggbb. */
export function colour(a: Pick<Avatar, "type" | "color">): Colour {
	if (isHex(a.color)) return { id: a.color, name: "Custom", hex: a.color.toUpperCase() };
	return COLORS.find((c) => c.id === a.color) ?? { id: "", name: "Its own", hex: presetOf(a.type).color };
}

export interface Hsv {
	/** 0 to 360. */
	h: number;
	/** 0 to 1 each. */
	s: number;
	v: number;
}

export function hexToHsv(hex: string): Hsv {
	const [r, g, b] = rgb(hex).map((x) => x / 255) as [number, number, number];
	const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
	let h = 0;
	if (d) h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
	return { h: (h * 60 + 360) % 360, s: max ? d / max : 0, v: max };
}

export function hsvToHex({ h, s, v }: Hsv): string {
	const c = v * s, x = c * (1 - Math.abs(((h / 60) % 2) - 1)), m = v - c;
	const [r, g, b] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
	return "#" + [r, g, b].map((n) => Math.round((n + m) * 255).toString(16).padStart(2, "0")).join("").toUpperCase();
}

function rgb(hex: string): [number, number, number] {
	const n = parseInt(hex.slice(1), 16);
	return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
export function mix(a: string, b: string, t: number): string {
	const x = rgb(a), y = rgb(b);
	return "#" + x.map((v, i) => Math.round(v + (y[i]! - v) * t).toString(16).padStart(2, "0")).join("");
}
export function luminance(hex: string): number {
	const [r, g, b] = rgb(hex).map((v) => {
		const c = v / 255;
		return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
	});
	return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}

/** A colour by its id among these, or its own #rrggbb; undefined for "" or one not known. */
export function pickColour(id: string, among: Colour[]): string | undefined {
	if (isHex(id)) return id.toUpperCase();
	return among.find((c) => c.id === id)?.hex;
}

/** The avatar's colour: for what's tinted after the bot (its page's band, its row's wash). */
export const tint = (a: Avatar) => colour(a).hex;

/** In words: "A plush lavender bunny with round ears, a beret and round glasses". What stands on its head isn't said under a hat, which hides it. */
export function describe(a: Avatar): string {
	const c = colour(a);
	const name = (xs: { id: string; name: string }[], id: string) => xs.find((x) => x.id === id)!.name.toLowerCase();
	const marked = { belly: "a pale belly", front: "a pale front", muzzle: "a muzzle", mask: "a mask", patches: "eye patches", stripes: "stripes", spots: "spots", dipped: "a dipped coat" } as { [m: string]: string };
	const mouthed = { fangs: "fangs", teeth: "buck teeth", tongue: "its tongue out", mustache: "a mustache" } as { [m: string]: string };
	const wears = [marked[a.marking], a.ears !== "none" && name(EARS, a.ears), a.topper !== "none" && a.hat === "none" && `${a.topper === "antennae" || a.topper === "horns" ? "" : a.topper === "antenna" ? "an " : "a "}${name(TOPPERS, a.topper)}`, mouthed[a.mouth], a.hat !== "none" && `a ${name(HATS, a.hat)}`, a.glasses !== "none" && (a.glasses === "monocle" ? "a monocle" : a.glasses === "patch" ? "an eye patch" : a.glasses === "visor" ? "a visor" : name(GLASSES, a.glasses)), a.headphones && "headphones", a.neck !== "none" && `a ${name(NECKS, a.neck)}`].filter(Boolean) as string[];
	const list = wears.length > 1 ? `${wears.slice(0, -1).join(", ")} and ${wears.at(-1)}` : wears[0];
	const material = { fabric: "plush", plastic: "plastic", smooth: "clay", crisp: "toon", flat: "flat" }[a.material];
	return `A ${material} ${c.id && !isHex(c.id) ? c.name.toLowerCase() + " " : ""}${TYPES.find((t) => t.id === a.type)!.name.toLowerCase()}${list ? ` with ${list}` : ""}`;
}

function hash(s: string): number {
	let h = 5381;
	for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
	return h;
}

const BARE = { color: "", tone: "normal", material: "fabric", fur: "classic", marking: "none", mark: "", ears: "none", topper: "none", face: "eyes", eyes: "", nose: "none", cheeks: "none", brows: "none", lashes: false, mouth: "none", hat: "none", glasses: "none", headphones: false, neck: "none", accent: "" } as const;
/** What a type's plain look has that others' haven't: its own markings where it has any, and its look (a penguin's beak). */
const ownOf = (type: BodyType): { [field: string]: string | boolean } => ({ ...(presetOf(type).marks ? { marking: "own" } : {}), ...presetOf(type).look });

/** A plain look of a type: its own colour and markings, plush, its eyes, nothing worn. */
export const plain = (type: BodyType): Avatar => ({ type, ...BARE, ...ownOf(type) }) as Avatar;

/** A as another type: what it had of its old type's own (its markings, its beak) becomes the new one's; what was chosen for it stays. Ears only where a body takes them. */
export function retyped(a: Avatar, type: BodyType): Avatar {
	const was = ownOf(a.type), now = ownOf(type);
	const b = { ...a, type } as unknown as { [field: string]: string | boolean };
	for (const f of new Set([...Object.keys(was), ...Object.keys(now)])) {
		const bare = (BARE as { [field: string]: string | boolean })[f]!;
		if (b[f] === (was[f] ?? bare) || (f === "marking" && b[f] === "own")) b[f] = now[f] ?? bare;
	}
	if (presetOf(type).path !== undefined) b.ears = "none";
	return b as unknown as Avatar;
}

/** An avatar of its own for a name: the same name, the same avatar, until shuffled (seed). Mostly its type's own colour and plush, now and then something more. */
export function generate(name: string, seed = 0): Avatar {
	let h = hash(`${name.trim().toLowerCase()}#${seed}`) >>> 0;
	const r = (n: number) => {
		// A few bits at a time, stirred.
		h = Math.imul(h ^ (h >>> 15), 2246822519) >>> 0;
		h = (h ^ (h >>> 13)) >>> 0;
		return h % n;
	};
	const one = <T>(xs: readonly { id: T }[]) => xs[r(xs.length)]!.id;
	const a = plain(one(TYPES));
	if (r(4) === 0) a.color = one(COLORS);
	if (r(6) === 0) a.material = one(MATERIALS.slice(1));
	if (r(5) === 0) a.fur = one(FURS.slice(1));
	if (r(3) === 0) a.face = "mouth";
	if (r(3) === 0) a.cheeks = one(CHEEKS.slice(1));
	if (r(5) === 0) a.nose = one(NOSES.slice(1));
	if (r(6) === 0) a.brows = one(BROWS.slice(1));
	a.lashes = r(7) === 0;
	if (r(6) === 0 && presetOf(a.type).path === undefined) a.ears = one(EARS.slice(1));
	if (r(6) === 0) a.topper = one(TOPPERS.slice(1));
	if (a.marking === "none" && r(7) === 0) a.marking = one(MARKINGS.slice(2));
	if (r(12) === 0) ((a.mouth = one(MOUTHS.slice(1))), (a.face = a.mouth === "mustache" ? a.face : "mouth"));
	// A hat hides what stands on its head: one or the other.
	if (a.topper === "none" && r(4) === 0) a.hat = one(HATS.slice(1));
	if (r(5) === 0) a.glasses = one(GLASSES.slice(1));
	a.headphones = r(10) === 0;
	if (r(7) === 0) a.neck = one(NECKS.slice(1));
	return a;
}

/** A part of a look, as the editor splits it. */
export type Part = "shape" | "colour" | "head" | "face" | "wear";

/**
 * A with one part of it made anew from seed, the rest kept: its shape, its
 * colour and finish, what's on its head, its face, or what it wears. Each
 * comes out different from what it was, and fuller than generate's (a
 * whole bot's), whose parts are mostly plain.
 */
export function shuffled(a: Avatar, part: Part, seed: number): Avatar {
	let h = (hash(`${part}#${seed}`) ^ seed) >>> 0;
	const r = (n: number) => {
		h = Math.imul(h ^ (h >>> 15), 2246822519) >>> 0;
		h = (h ^ (h >>> 13)) >>> 0;
		return h % n;
	};
	const one = <T>(xs: readonly { id: T }[], not?: T) => {
		const left = xs.filter((x) => x.id !== not);
		return left[r(left.length)]!.id;
	};
	const maybe = <T>(xs: readonly { id: T }[], odds: number) => (r(100) < odds ? one(xs.slice(1)) : xs[0]!.id);
	const b = { ...a };
	switch (part) {
		case "shape":
			return retyped(a, one(TYPES, a.type));
		case "colour":
			b.color = one(COLORS, a.color);
			b.tone = r(3) ? "normal" : one(TONES);
			if (r(4) === 0) b.material = one(MATERIALS, a.material);
			if (b.material === "fabric" && r(2) === 0) b.fur = one(FURS, a.fur);
			// Its markings: its own most of the time where it has any, else one of the kinds half the time.
			b.marking = presetOf(b.type).marks && r(3) ? "own" : r(2) ? one(MARKINGS.slice(2), a.marking) : "none";
			b.mark = r(3) ? "" : one(COLORS);
			break;
		case "head":
			for (let i = 0; i < 4 && b.ears === a.ears && b.topper === a.topper; i++) {
				b.ears = presetOf(b.type).path === undefined ? maybe(EARS, 55) : "none";
				b.topper = maybe(TOPPERS, 55);
			}
			break;
		case "face":
			b.face = r(2) ? "mouth" : "eyes";
			b.eyes = r(4) === 0 ? one(INKS.slice(1)) : "";
			b.nose = maybe(NOSES, 50);
			b.cheeks = maybe(CHEEKS, 50);
			b.brows = maybe(BROWS, 40);
			b.lashes = r(3) === 0;
			b.mouth = maybe(MOUTHS, 30);
			if (b.mouth !== "none" && b.mouth !== "mustache") b.face = "mouth";
			break;
		case "wear":
			for (let i = 0; i < 4 && b.hat === a.hat && b.glasses === a.glasses && b.headphones === a.headphones && b.neck === a.neck; i++) {
				b.hat = maybe(HATS, 60);
				b.glasses = maybe(GLASSES, 40);
				b.headphones = r(5) === 0;
				b.neck = maybe(NECKS, 35);
			}
			b.accent = r(2) ? "" : one(COLORS);
			break;
	}
	return b;
}

const OLD_SHAPES: { [k: string]: BodyType } = { orb: "circle", bean: "pill", squircle: "square", blob: "blob", ghost: "ghost", flower: "flower", star: "star", hex: "hexagon", drop: "drop", cloud: "cloud", clover: "clover", pebble: "pebble", triangle: "triangle" };
const OLD_COLORS: { [k: string]: string } = { violet: "lavender", indigo: "periwinkle", blue: "sky", cyan: "teal", green: "mint", yellow: "butter", amber: "apricot", tomato: "red", crimson: "pink", purple: "magenta", brown: "apricot", silver: "cloud" };
const of = <T extends string>(xs: { id: T }[], v: unknown, d: T): T => (xs.some((x) => x.id === v) ? (v as T) : d);
const colourOr = (v: unknown, among: Colour[]) => (typeof v === "string" && (isHex(v) || among.some((c) => c.id === v)) ? (isHex(v) ? v.toUpperCase() : v) : "");

/** An avatar as it was kept, made one of these: what it doesn't say is plain; a bot made before the 3D characters (a shape, a face, an accessory, markings) is given the nearest, its ears, antenna and nose kept. */
export function avatarOf(raw: unknown): Avatar {
	const o = (raw && typeof raw === "object" ? raw : {}) as { [k: string]: unknown };
	if (TYPES.some((t) => t.id === o.type)) {
		return {
			type: o.type as BodyType,
			color: colourOr(o.color, COLORS),
			tone: of(TONES, o.tone, "normal"),
			material: of(MATERIALS, o.material, "fabric"),
			fur: of(FURS, o.fur, "classic"),
			// One kept before markings has none: it stays as it was drawn.
			marking: of(MARKINGS, o.marking, "none"),
			mark: colourOr(o.mark, COLORS),
			ears: of(EARS, o.ears, "none"),
			topper: of(TOPPERS, o.topper, "none"),
			face: o.face === "mouth" ? "mouth" : "eyes",
			eyes: colourOr(o.eyes, INKS),
			nose: of(NOSES, o.nose, "none"),
			cheeks: of(CHEEKS, o.cheeks, "none"),
			brows: of(BROWS, o.brows, "none"),
			lashes: o.lashes === true,
			mouth: of(MOUTHS, o.mouth, "none"),
			hat: of(HATS, o.hat, "none"),
			glasses: of(GLASSES, o.glasses, "none"),
			headphones: o.headphones === true,
			// One kept with a bow tie as a yes or no has it as what's at its neck.
			neck: o.bowTie === true ? "bow" : of(NECKS, o.neck, "none"),
			accent: colourOr(o.accent, COLORS),
		};
	}
	// Before: its shape the nearest body, its ears, antenna, horns and sprout kept, its nose and its smile too.
	const str = (k: string) => (typeof o[k] === "string" ? (o[k] as string) : "");
	const acc = str("accessory"), face = str("face"), c = str("color");
	const a: Avatar = { type: OLD_SHAPES[str("shape")] ?? "clover", ...BARE };
	a.color = isHex(c) ? c.toUpperCase() : (OLD_COLORS[c] ?? (COLORS.some((x) => x.id === c) ? c : ""));
	a.ears = acc === "ears" ? "pointy" : acc === "roundEars" ? "round" : "none";
	a.topper = acc === "antenna" ? "antenna" : acc === "horns" ? "horns" : acc === "sprout" ? "sprout" : "none";
	a.hat = acc === "crown" ? "crown" : "none";
	a.face = ["smile", "happy", "wink"].includes(face) ? "mouth" : "eyes";
	a.cheeks = ["smile", "happy", "wink"].includes(face) ? "blush" : "none";
	a.glasses = face === "visor" ? "shades" : "none";
	a.nose = ({ beak: "beak", button: "button", cat: "whiskers", snout: "snout" } as { [k: string]: Nose })[str("nose")] ?? "none";
	return a;
}
