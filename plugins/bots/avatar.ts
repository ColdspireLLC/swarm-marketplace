// A bot's avatar: a little plush character in its colour, of its shape,
// with its face (eyes that blink and glance, or a symbol or an emoji),
// markings dyed into its fur, a nose or a beak, and what it wears. This is
// the choice; plush.ts draws its body (plush.wasm), face.ts its face.
import type { IconName } from "swarm";

export type Shape = "orb" | "bean" | "squircle" | "blob" | "ghost" | "flower" | "star" | "hex" | "drop" | "cloud" | "clover" | "pebble" | "triangle";
export type Expression = "calm" | "dots" | "happy" | "smile" | "wink" | "sleepy" | "wide" | "cyclops" | "visor" | "none" | "icon" | "emoji";
export type Accessory = "none" | "antenna" | "sprout" | "ears" | "roundEars" | "halo" | "horns" | "crown" | "spark";
export type Marking = "none" | "tuxedo" | "belly" | "muzzle" | "patches" | "stripe" | "spots";
export type Tone = "white" | "light" | "dark" | "black";
export type Nose = "none" | "beak" | "button" | "cat" | "snout";

export interface Avatar {
	shape: Shape;
	/** A colour's id (COLORS). */
	color: string;
	face: Expression;
	accessory: Accessory;
	/** Markings in a second tone over the body (a penguin's tuxedo, a fox's muzzle), and its nose or beak. */
	marking: Marking;
	tone: Tone;
	nose: Nose;
	/** With face "icon", one of Swarm's icons drawn on it; with "emoji", an emoji. */
	icon?: string;
	emoji?: string;
}

export interface Colour {
	id: string;
	name: string;
	hex: string;
}

/** The colours, solid, as Radix's ninth steps have them. */
export const COLORS: Colour[] = [
	{ id: "violet", name: "Violet", hex: "#6E56CF" },
	{ id: "indigo", name: "Indigo", hex: "#3E63DD" },
	{ id: "blue", name: "Blue", hex: "#0090FF" },
	{ id: "cyan", name: "Cyan", hex: "#00A2C7" },
	{ id: "teal", name: "Teal", hex: "#12A594" },
	{ id: "green", name: "Green", hex: "#30A46C" },
	{ id: "lime", name: "Lime", hex: "#99D52A" },
	{ id: "yellow", name: "Yellow", hex: "#FFE629" },
	{ id: "amber", name: "Amber", hex: "#FFC53D" },
	{ id: "orange", name: "Orange", hex: "#F76B15" },
	{ id: "tomato", name: "Tomato", hex: "#E54D2E" },
	{ id: "crimson", name: "Crimson", hex: "#E93D82" },
	{ id: "pink", name: "Pink", hex: "#D6409F" },
	{ id: "purple", name: "Purple", hex: "#8E4EC6" },
	{ id: "brown", name: "Brown", hex: "#AD7F58" },
	{ id: "slate", name: "Slate", hex: "#8B8D98" },
	{ id: "black", name: "Black", hex: "#2B2B31" },
	{ id: "silver", name: "Silver", hex: "#CDCED6" },
];

export const SHAPES: { id: Shape; name: string }[] = [
	{ id: "orb", name: "Orb" },
	{ id: "bean", name: "Bean" },
	{ id: "squircle", name: "Block" },
	{ id: "blob", name: "Blob" },
	{ id: "ghost", name: "Ghost" },
	{ id: "flower", name: "Flower" },
	{ id: "star", name: "Star" },
	{ id: "hex", name: "Hex" },
	{ id: "drop", name: "Drop" },
	{ id: "cloud", name: "Cloud" },
	{ id: "clover", name: "Clover" },
	{ id: "pebble", name: "Pebble" },
	{ id: "triangle", name: "Triangle" },
];

export const FACES: { id: Expression; name: string }[] = [
	{ id: "calm", name: "Calm" },
	{ id: "dots", name: "Dots" },
	{ id: "happy", name: "Happy" },
	{ id: "smile", name: "Smile" },
	{ id: "wink", name: "Wink" },
	{ id: "sleepy", name: "Sleepy" },
	{ id: "wide", name: "Wide eyes" },
	{ id: "cyclops", name: "One eye" },
	{ id: "visor", name: "Visor" },
	{ id: "none", name: "None" },
	{ id: "icon", name: "Symbol" },
	{ id: "emoji", name: "Emoji" },
];

export const ACCESSORIES: { id: Accessory; name: string }[] = [
	{ id: "none", name: "None" },
	{ id: "antenna", name: "Antenna" },
	{ id: "sprout", name: "Sprout" },
	{ id: "ears", name: "Pointy ears" },
	{ id: "roundEars", name: "Round ears" },
	{ id: "halo", name: "Halo" },
	{ id: "horns", name: "Horns" },
	{ id: "crown", name: "Crown" },
	{ id: "spark", name: "Spark" },
];

export const MARKINGS: { id: Marking; name: string }[] = [
	{ id: "none", name: "None" },
	{ id: "tuxedo", name: "Tuxedo" },
	{ id: "belly", name: "Belly" },
	{ id: "muzzle", name: "Muzzle" },
	{ id: "patches", name: "Eye patches" },
	{ id: "stripe", name: "Stripe" },
	{ id: "spots", name: "Spots" },
];

export const TONES: { id: Tone; name: string }[] = [
	{ id: "white", name: "White" },
	{ id: "light", name: "Light" },
	{ id: "dark", name: "Dark" },
	{ id: "black", name: "Black" },
];

export const NOSES: { id: Nose; name: string }[] = [
	{ id: "none", name: "None" },
	{ id: "beak", name: "Beak" },
	{ id: "button", name: "Button" },
	{ id: "cat", name: "Whiskers" },
	{ id: "snout", name: "Snout" },
];

/** A colour of its own, as #rrggbb, rather than one of COLORS's. */
export const isHex = (v: string) => /^#[0-9a-f]{6}$/i.test(v);

/** A colour by its id, or a colour of its own by its #rrggbb. */
export const colour = (id: string): Colour => (isHex(id) ? { id, name: "Custom", hex: id.toUpperCase() } : (COLORS.find((c) => c.id === id) ?? COLORS[0]!));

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

// Colours worked out of a colour: its shades, how light it is.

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

/** Animals to start from: each a whole look, to change from there. */
export const ANIMALS: { id: string; name: string; avatar: Avatar }[] = [
	{ id: "penguin", name: "Penguin", avatar: { shape: "bean", color: "black", face: "dots", accessory: "none", marking: "tuxedo", tone: "white", nose: "beak" } },
	{ id: "fox", name: "Fox", avatar: { shape: "orb", color: "orange", face: "calm", accessory: "ears", marking: "muzzle", tone: "white", nose: "button" } },
	{ id: "panda", name: "Panda", avatar: { shape: "orb", color: "silver", face: "dots", accessory: "roundEars", marking: "patches", tone: "black", nose: "button" } },
	{ id: "owl", name: "Owl", avatar: { shape: "squircle", color: "brown", face: "wide", accessory: "ears", marking: "patches", tone: "light", nose: "beak" } },
	{ id: "cat", name: "Cat", avatar: { shape: "orb", color: "slate", face: "calm", accessory: "ears", marking: "none", tone: "white", nose: "cat" } },
	{ id: "bear", name: "Bear", avatar: { shape: "blob", color: "brown", face: "dots", accessory: "roundEars", marking: "muzzle", tone: "light", nose: "button" } },
	{ id: "pig", name: "Pig", avatar: { shape: "orb", color: "pink", face: "happy", accessory: "ears", marking: "none", tone: "white", nose: "snout" } },
	{ id: "chick", name: "Chick", avatar: { shape: "drop", color: "yellow", face: "dots", accessory: "none", marking: "belly", tone: "light", nose: "beak" } },
	{ id: "frog", name: "Frog", avatar: { shape: "blob", color: "green", face: "wide", accessory: "none", marking: "belly", tone: "light", nose: "none" } },
];

const pick = <T>(xs: readonly T[], n: number): T => xs[Math.abs(n) % xs.length]!;

/** An avatar of its own for a name: the same name, the same avatar, until shuffled (seed). */
export function generate(name: string, seed = 0): Avatar {
	const h = hash(`${name.trim().toLowerCase()}#${seed}`);
	const faces: Expression[] = ["calm", "calm", "happy", "smile", "wink", "wide", "cyclops", "visor", "dots"];
	const accessories: Accessory[] = ["none", "none", "antenna", "sprout", "ears", "halo", "horns", "crown", "spark"];
	const colors = COLORS.filter((c) => c.id !== "silver" && c.id !== "slate" && c.id !== "black");
	// One in four is an animal.
	if ((h >>> 20) % 4 === 0) return { ...pick(ANIMALS, h >> 22).avatar };
	return { shape: pick(SHAPES, h).id, color: pick(colors, h >> 4).id, face: pick(faces, h >> 9), accessory: pick(accessories, h >> 13), marking: "none", tone: "white", nose: "none" };
}

function hash(s: string): number {
	let h = 5381;
	for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
	return h;
}

/** The avatar's colour: for what's tinted after the bot (its page's band, its row's wash). */
export const tint = (a: Avatar) => colour(a.color).hex;

/** An icon to draw on an avatar whose face is a symbol. */
export const iconOf = (a: Avatar) => (a.icon || "robot") as IconName;
