// A bot's avatar: one of bot-avatars' eighteen 3D characters
// (vendor/bot-avatars), in plush fur or glossy plastic, in its type's own
// colour or one of the user's, with its eyes alone or a mouth too, and
// what it wears (a hat, glasses, headphones, a bow tie). This is the
// choice; render.ts draws it.
import { botAvatarPresets } from "./vendor/bot-avatars/presets";

export type BodyType = "clover" | "flower" | "triangle" | "square" | "blob" | "ghost" | "circle" | "drop" | "star" | "droid" | "mech" | "alien" | "hexagon" | "cat" | "cloud" | "pill" | "pebble" | "puddle";
export type Face = "eyes" | "mouth";
export type Hat = "none" | "beret" | "beanie" | "party" | "crown";
export type Glasses = "none" | "round" | "square" | "shades";
export type Material = "fabric" | "plastic";

export interface Avatar {
	type: BodyType;
	/** A colour's id (COLORS), a colour of its own as #rrggbb, or "" for its type's own. */
	color: string;
	face: Face;
	hat: Hat;
	glasses: Glasses;
	headphones: boolean;
	bowTie: boolean;
	material: Material;
}

const presets = botAvatarPresets as { [t in BodyType]: { label: string; color: string; faceX: number; faceY: number; faceScale: number; brightness?: number; saturation?: number } };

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
];
export const GLASSES: { id: Glasses; name: string }[] = [
	{ id: "none", name: "None" },
	{ id: "round", name: "Round glasses" },
	{ id: "square", name: "Square glasses" },
	{ id: "shades", name: "Shades" },
];
export const MATERIALS: { id: Material; name: string }[] = [
	{ id: "fabric", name: "Plush" },
	{ id: "plastic", name: "Plastic" },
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

/** The avatar's colour: for what's tinted after the bot (its page's band, its row's wash). */
export const tint = (a: Avatar) => colour(a).hex;

/** In words: "A plush lavender circle with a beret and round glasses". */
export function describe(a: Avatar): string {
	const c = colour(a);
	const wears = [a.hat !== "none" && `a ${HATS.find((h) => h.id === a.hat)!.name.toLowerCase()}`, a.glasses !== "none" && GLASSES.find((g) => g.id === a.glasses)!.name.toLowerCase(), a.headphones && "headphones", a.bowTie && "a bow tie"].filter(Boolean) as string[];
	const list = wears.length > 1 ? `${wears.slice(0, -1).join(", ")} and ${wears.at(-1)}` : wears[0];
	return `A ${a.material === "plastic" ? "plastic" : "plush"} ${c.id && !isHex(c.id) ? c.name.toLowerCase() + " " : ""}${TYPES.find((t) => t.id === a.type)!.name.toLowerCase()}${list ? ` with ${list}` : ""}`;
}

function hash(s: string): number {
	let h = 5381;
	for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
	return h;
}

const pick = <T>(xs: readonly T[], n: number): T => xs[Math.abs(n) % xs.length]!;

/** An avatar of its own for a name: the same name, the same avatar, until shuffled (seed). Mostly its type's own colour, now and then something to wear. */
export function generate(name: string, seed = 0): Avatar {
	const h = hash(`${name.trim().toLowerCase()}#${seed}`);
	const u = (shift: number, n: number) => ((h >>> shift) & 0xff) % n;
	return {
		type: pick(TYPES, h).id,
		color: u(5, 4) === 0 ? pick(COLORS, h >> 9).id : "",
		face: u(13, 3) === 0 ? "mouth" : "eyes",
		hat: u(16, 4) === 0 ? pick(HATS.slice(1), h >> 18).id : "none",
		glasses: u(20, 5) === 0 ? pick(GLASSES.slice(1), h >> 22).id : "none",
		headphones: u(24, 9) === 0,
		bowTie: u(26, 9) === 0,
		material: "fabric",
	};
}

const OLD_SHAPES: { [k: string]: BodyType } = { orb: "circle", bean: "pill", squircle: "square", blob: "blob", ghost: "ghost", flower: "flower", star: "star", hex: "hexagon", drop: "drop", cloud: "cloud", clover: "clover", pebble: "pebble", triangle: "triangle" };
const OLD_COLORS: { [k: string]: string } = { violet: "lavender", indigo: "periwinkle", blue: "sky", cyan: "teal", green: "mint", yellow: "butter", amber: "apricot", tomato: "red", crimson: "pink", purple: "magenta", brown: "apricot", silver: "cloud" };

/** An avatar as it was kept, made one of these: a bot made before the 3D characters (a shape, a face, an accessory, markings) is given the nearest. */
export function avatarOf(raw: unknown): Avatar {
	const o = (raw && typeof raw === "object" ? raw : {}) as { [k: string]: unknown };
	const str = (k: string) => (typeof o[k] === "string" ? (o[k] as string) : "");
	if (TYPES.some((t) => t.id === o.type)) {
		const c = str("color");
		return {
			type: o.type as BodyType,
			color: isHex(c) ? c.toUpperCase() : COLORS.some((x) => x.id === c) ? c : "",
			face: o.face === "mouth" ? "mouth" : "eyes",
			hat: HATS.some((x) => x.id === o.hat) ? (o.hat as Hat) : "none",
			glasses: GLASSES.some((x) => x.id === o.glasses) ? (o.glasses as Glasses) : "none",
			headphones: o.headphones === true,
			bowTie: o.bowTie === true,
			material: o.material === "plastic" ? "plastic" : "fabric",
		};
	}
	// Before: ears made a cat, an antenna a droid, a crown stays one, a smile shows the mouth.
	const acc = str("accessory");
	const c = str("color");
	return {
		type: acc === "ears" || acc === "roundEars" ? "cat" : acc === "antenna" ? "droid" : (OLD_SHAPES[str("shape")] ?? "clover"),
		color: isHex(c) ? c.toUpperCase() : (OLD_COLORS[c] ?? (COLORS.some((x) => x.id === c) ? c : "")),
		face: ["smile", "happy", "wink"].includes(str("face")) ? "mouth" : "eyes",
		hat: acc === "crown" ? "crown" : "none",
		glasses: str("face") === "visor" ? "shades" : "none",
		headphones: false,
		bowTie: false,
		material: "fabric",
	};
}
