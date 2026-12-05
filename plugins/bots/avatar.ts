// A bot's avatar: a character on a tile. The tile is the bot's colour mixed
// into the page's (drawn by the window, so it follows the theme); on it,
// rising from its foot as a bust, the character: a shape in the colour
// itself, its face (capsule eyes, a visor, one big eye…), cheeks where it
// smiles, and an accessory (an antenna, a sprout, ears, a halo…). Flat:
// solid colours, no gradients or outlines. What's kept is the choice,
// never the picture: the SVG is made from it, and the few made are kept
// by key.
import type { IconName } from "swarm";

export type Shape = "orb" | "bean" | "squircle" | "blob" | "ghost" | "flower" | "star" | "hex" | "drop" | "cloud";
export type Expression = "calm" | "dots" | "happy" | "smile" | "wink" | "sleepy" | "wide" | "cyclops" | "visor" | "none" | "icon" | "emoji";
export type Accessory = "none" | "antenna" | "sprout" | "ears" | "roundEars" | "halo" | "horns" | "crown" | "spark";
export type Marking = "none" | "tuxedo" | "belly" | "muzzle" | "patches" | "stripe" | "spots";
export type Tone = "white" | "light" | "dark" | "black";
export type Nose = "none" | "beak" | "button" | "cat" | "snout";
export type Frame = "circle" | "rounded";

export interface Avatar {
	shape: Shape;
	/** A colour's id (COLORS). */
	color: string;
	face: Expression;
	accessory: Accessory;
	frame: Frame;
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

export const FRAMES: { id: Frame; name: string }[] = [
	{ id: "circle", name: "Circle" },
	{ id: "rounded", name: "Rounded" },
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
function mix(a: string, b: string, t: number): string {
	const x = rgb(a), y = rgb(b);
	return "#" + x.map((v, i) => Math.round(v + (y[i]! - v) * t).toString(16).padStart(2, "0")).join("");
}
function luminance(hex: string): number {
	const [r, g, b] = rgb(hex).map((v) => {
		const c = v / 255;
		return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
	});
	return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}
/** Whether what's drawn on the colour is drawn light: on a dark one. */
export const darkColour = (id: string) => luminance(colour(id).hex) < 0.12;

// Shapes: each rises from the tile's foot, its top near y 20 of 64, its middle near 42.

const f = (n: number) => (Math.round(n * 10) / 10).toString();

/** A closed curve through r(θ) about cx, cy, at n points. */
function polar(r: (t: number) => number, n: number, cx = 32, cy = 42, rot = -Math.PI / 2): string {
	const pts: [number, number][] = [];
	for (let i = 0; i < n; i++) {
		const t = (i / n) * Math.PI * 2;
		pts.push([cx + r(t) * Math.cos(t + rot), cy + r(t) * Math.sin(t + rot)]);
	}
	return smooth(pts);
}

/** A closed Catmull-Rom curve through pts, as cubic Béziers. */
function smooth(pts: [number, number][]): string {
	const n = pts.length;
	let d = `M${f(pts[0]![0])} ${f(pts[0]![1])}`;
	for (let i = 0; i < n; i++) {
		const p0 = pts[(i - 1 + n) % n]!, p1 = pts[i]!, p2 = pts[(i + 1) % n]!, p3 = pts[(i + 2) % n]!;
		d += `C${f(p1[0] + (p2[0] - p0[0]) / 6)} ${f(p1[1] + (p2[1] - p0[1]) / 6)} ${f(p2[0] - (p3[0] - p1[0]) / 6)} ${f(p2[1] - (p3[1] - p1[1]) / 6)} ${f(p2[0])} ${f(p2[1])}`;
	}
	return d + "Z";
}

/** A regular polygon of n corners about cx, cy, its corners rounded by k. */
function rounded(n: number, r: number, k: number, cx = 32, cy = 42, rot = -Math.PI / 2): string {
	const pts: [number, number][] = [];
	for (let i = 0; i < n; i++) {
		const t = rot + (i / n) * Math.PI * 2;
		pts.push([cx + r * Math.cos(t), cy + r * Math.sin(t)]);
	}
	let d = "";
	for (let i = 0; i < n; i++) {
		const p = pts[i]!, prev = pts[(i - 1 + n) % n]!, next = pts[(i + 1) % n]!;
		const a = [p[0] + (prev[0] - p[0]) * k * 0.5, p[1] + (prev[1] - p[1]) * k * 0.5];
		const b = [p[0] + (next[0] - p[0]) * k * 0.5, p[1] + (next[1] - p[1]) * k * 0.5];
		d += `${i ? "L" : "M"}${f(a[0]!)} ${f(a[1]!)}Q${f(p[0])} ${f(p[1])} ${f(b[0]!)} ${f(b[1]!)}`;
	}
	return d + "Z";
}

interface Body {
	d: string;
	/** Its top's y, where an accessory sits, and its eyes' y. */
	top: number;
	eyes: number;
}

const BODIES: { [s in Shape]: Body } = {
	orb: { d: "M32 21A21 21 0 1 1 31.99 21Z", top: 21, eyes: 40 },
	bean: { d: "M11 70V41A21 21 0 0 1 53 41V70Z", top: 20, eyes: 39 },
	squircle: { d: "M27 22H37C47 22 52 27 52 37V70H12V37C12 27 17 22 27 22Z", top: 22, eyes: 40 },
	blob: {
		d: smooth([
			[33, 21],
			[46, 25],
			[53, 38],
			[51, 53],
			[40, 63],
			[24, 62],
			[13, 52],
			[12, 36],
			[20, 25],
		]),
		top: 21,
		eyes: 40,
	},
	ghost: { d: "M12 63V41A20 20 0 0 1 52 41V63L46.7 58.5 41.3 63 36 58.5 30.7 63 25.3 58.5 20 63 14.7 58.5Z", top: 21, eyes: 39 },
	flower: { d: polar((t) => 19 + 3.2 * Math.cos(8 * t), 48), top: 20, eyes: 41 },
	star: { d: polar((t) => 18.5 + 5.5 * Math.cos(5 * t), 60, 32, 43), top: 19, eyes: 43 },
	hex: { d: rounded(6, 22, 0.36, 32, 43, 0), top: 24, eyes: 42 },
	drop: { d: "M32 17C32 17 52 35 52 46A20 20 0 0 1 12 46C12 35 32 17 32 17Z", top: 19, eyes: 46 },
	cloud: { d: polar((t) => 19.5 + 2.6 * Math.cos(6 * t) + 1 * Math.cos(3 * t + 1), 48, 32, 43), top: 21, eyes: 42 },
};

function faceSvg(a: Avatar, b: Body, ink: string, cheek: string, mouth = true): string {
	const y = b.eyes;
	const L = 24, R = 40;
	const stroke = (d: string, w = 3) => `<path d="${d}" fill="none" stroke="${ink}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`;
	const capsule = (x: number) => `<rect x="${x - 2.4}" y="${y - 4.4}" width="4.8" height="8.8" rx="2.4" fill="${ink}"/>`;
	const cheeks = `<ellipse cx="${L - 4}" cy="${y + 7}" rx="3.4" ry="2.2" fill="${cheek}"/><ellipse cx="${R + 4}" cy="${y + 7}" rx="3.4" ry="2.2" fill="${cheek}"/>`;
	const arc = (x: number) => stroke(`M${x - 4.5} ${y + 1.5}Q${x} ${y - 4.5} ${x + 4.5} ${y + 1.5}`);
	switch (a.face) {
		case "calm":
			return capsule(L) + capsule(R);
		case "dots":
			return `<circle cx="${L}" cy="${y}" r="3.2" fill="${ink}"/><circle cx="${R}" cy="${y}" r="3.2" fill="${ink}"/>`;
		case "happy":
			return arc(L) + arc(R) + cheeks;
		case "smile":
			return capsule(L) + capsule(R) + cheeks + (mouth ? stroke(`M28 ${y + 8}Q32 ${y + 11.5} 36 ${y + 8}`, 2.6) : "");
		case "wink":
			return capsule(L) + arc(R) + cheeks;
		case "sleepy":
			return stroke(`M${L - 4.5} ${y}Q${L} ${y + 4} ${L + 4.5} ${y}`) + stroke(`M${R - 4.5} ${y}Q${R} ${y + 4} ${R + 4.5} ${y}`);
		case "wide":
			return [L, R].map((x) => `<circle cx="${x}" cy="${y}" r="5.6" fill="#FFFFFF"/><circle cx="${x + 1}" cy="${y + 0.8}" r="2.8" fill="#1C1C1F"/><circle cx="${x + 2}" cy="${y - 0.6}" r="1" fill="#FFFFFF"/>`).join("");
		case "cyclops":
			return `<circle cx="32" cy="${y}" r="8.2" fill="#FFFFFF"/><circle cx="33" cy="${y + 1}" r="4.2" fill="#1C1C1F"/><circle cx="34.8" cy="${y - 0.8}" r="1.5" fill="#FFFFFF"/>`;
		case "visor":
			return `<rect x="15" y="${y - 5}" width="34" height="10" rx="5" fill="#1C1C1F"/><rect x="20" y="${y - 1.6}" width="7.5" height="3.2" rx="1.6" fill="#8EEBFF"/><rect x="36.5" y="${y - 1.6}" width="7.5" height="3.2" rx="1.6" fill="#8EEBFF"/>`;
		default:
			return "";
	}
}

/** The accessory: behind the body (ears, horns) or over it. */
function accessorySvg(a: Avatar, b: Body, base: string, deep: string, ears: string): { back: string; front: string } {
	const t = b.top;
	const gold = a.color === "amber" || a.color === "yellow" ? "#E2A336" : "#FFC53D";
	switch (a.accessory) {
		case "antenna":
			return { back: `<path d="M32 ${t + 2}V${t - 8}" stroke="${deep}" stroke-width="2.6" stroke-linecap="round"/>`, front: `<circle cx="32" cy="${t - 10}" r="3.4" fill="${deep}"/>` };
		case "sprout": {
			const leaf = a.color === "green" || a.color === "teal" || a.color === "lime" ? "#1F7A45" : "#46A758";
			return {
				back: `<path d="M32 ${t + 2}V${t - 5}" stroke="${leaf}" stroke-width="2.4" stroke-linecap="round"/>`,
				front: `<path d="M32 ${t - 5}C29 ${t - 12} 22 ${t - 12} 21 ${t - 8}C24 ${t - 3} 29 ${t - 3} 32 ${t - 5}Z" fill="${leaf}"/><path d="M32 ${t - 5}C35 ${t - 13} 42 ${t - 13} 43 ${t - 9}C40 ${t - 3} 35 ${t - 3} 32 ${t - 5}Z" fill="${leaf}"/>`,
			};
		}
		case "ears":
			return {
				back: `<path d="M14 ${t + 14}L15.5 ${t - 5}L29 ${t + 3}Z" fill="${base}" stroke="${base}" stroke-width="4" stroke-linejoin="round"/><path d="M50 ${t + 14}L48.5 ${t - 5}L35 ${t + 3}Z" fill="${base}" stroke="${base}" stroke-width="4" stroke-linejoin="round"/>`,
				front: "",
			};
		case "roundEars":
			return { back: `<circle cx="16.5" cy="${t + 5}" r="7.5" fill="${ears}"/><circle cx="47.5" cy="${t + 5}" r="7.5" fill="${ears}"/>`, front: "" };
		case "horns":
			return {
				back: `<path d="M18 ${t + 8}Q12 ${t - 1} 17 ${t - 9}Q20 ${t - 1} 27 ${t + 2}Z" fill="${deep}"/><path d="M46 ${t + 8}Q52 ${t - 1} 47 ${t - 9}Q44 ${t - 1} 37 ${t + 2}Z" fill="${deep}"/>`,
				front: "",
			};
		case "halo":
			return { back: "", front: `<ellipse cx="32" cy="${t - 7}" rx="12" ry="3.6" fill="none" stroke="${gold}" stroke-width="3"/>` };
		case "crown":
			return { back: "", front: `<path d="M22.5 ${t + 1}V${t - 8}L27.5 ${t - 3.5}L32 ${t - 10}L36.5 ${t - 3.5}L41.5 ${t - 8}V${t + 1}Z" fill="${gold}" stroke="${gold}" stroke-width="2" stroke-linejoin="round"/>` };
		case "spark": {
			const x = 47, y = t - 4;
			return { back: "", front: `<path d="M${x} ${y - 7}Q${x + 1} ${y - 1} ${x + 7} ${y}Q${x + 1} ${y + 1} ${x} ${y + 7}Q${x - 1} ${y + 1} ${x - 7} ${y}Q${x - 1} ${y - 1} ${x} ${y - 7}Z" fill="${deep}"/>` };
		}
		default:
			return { back: "", front: "" };
	}
}

/**
 * The character's SVG, on a transparent ground: the window draws its tile
 * (BotAvatar). With tile, on a tile of its own in the colour's light tint,
 * for where no tile is drawn (a mention's mark).
 */
/** The markings' tone, as a colour: white, a light or dark shade of the body's, or black. */
function toneHex(t: Tone, base: string): string {
	return t === "white" ? "#FFFFFF" : t === "black" ? "#1C1C1F" : t === "light" ? mix(base, "#FFFFFF", 0.55) : mix(base, "#000000", 0.38);
}

/** Markings over the body, clipped to it (clip-path b): what goes where, by the eyes' line y. */
function markingSvg(m: Marking, b: Body, fill: string): string {
	const y = b.eyes;
	switch (m) {
		case "tuxedo":
			// A penguin's: round the eyes, down the front.
			return `<path d="M32 ${y - 5}C24 ${y - 14} 12 ${y - 6} 14.5 ${y + 6}C16 ${y + 17} 22 ${y + 30} 32 ${y + 34}C42 ${y + 30} 48 ${y + 17} 49.5 ${y + 6}C52 ${y - 6} 40 ${y - 14} 32 ${y - 5}Z" fill="${fill}"/>`;
		case "belly":
			return `<ellipse cx="32" cy="${y + 22}" rx="14" ry="15" fill="${fill}"/>`;
		case "muzzle":
			return `<ellipse cx="32" cy="${y + 10}" rx="11" ry="8" fill="${fill}"/>`;
		case "patches":
			return `<ellipse cx="23.5" cy="${y + 0.5}" rx="6.4" ry="7.6" transform="rotate(-18 23.5 ${y + 0.5})" fill="${fill}"/><ellipse cx="40.5" cy="${y + 0.5}" rx="6.4" ry="7.6" transform="rotate(18 40.5 ${y + 0.5})" fill="${fill}"/>`;
		case "stripe":
			return `<rect x="28.5" y="${b.top - 4}" width="7" height="${y - b.top + 1}" rx="3.5" fill="${fill}"/>`;
		case "spots":
			return `<circle cx="17" cy="${y + 14}" r="3.4" fill="${fill}"/><circle cx="46.5" cy="${y + 10}" r="2.8" fill="${fill}"/><circle cx="44" cy="${y + 20}" r="2.2" fill="${fill}"/><circle cx="21" cy="${y - 11}" r="2.2" fill="${fill}"/>`;
		default:
			return "";
	}
}

/** The nose or beak, under the eyes. */
function noseSvg(n: Nose, b: Body, id: string, base: string, ink: string): string {
	const y = b.eyes;
	switch (n) {
		case "beak": {
			const beak = ["orange", "amber", "yellow", "tomato"].includes(id) ? "#C2410C" : "#F5A524";
			return `<path d="M28.2 ${y + 5}H35.8L32 ${y + 10.5}Z" fill="${beak}" stroke="${beak}" stroke-width="2.4" stroke-linejoin="round"/>`;
		}
		case "button":
			return `<ellipse cx="32" cy="${y + 7}" rx="3.2" ry="2.4" fill="${ink}"/>`;
		case "cat":
			return `<path d="M30 ${y + 6}H34L32 ${y + 8.4}Z" fill="${ink}" stroke="${ink}" stroke-width="1.8" stroke-linejoin="round"/><path d="M32 ${y + 8.6}Q31 ${y + 11} 28.8 ${y + 10.2}M32 ${y + 8.6}Q33 ${y + 11} 35.2 ${y + 10.2}" fill="none" stroke="${ink}" stroke-width="1.6" stroke-linecap="round"/><path d="M15 ${y + 6}L22 ${y + 7.5}M15 ${y + 10}L22 ${y + 9.5}M49 ${y + 6}L42 ${y + 7.5}M49 ${y + 10}L42 ${y + 9.5}" stroke="${ink}" stroke-width="1.4" stroke-linecap="round" stroke-opacity="0.75"/>`;
		case "snout":
			return `<ellipse cx="32" cy="${y + 9}" rx="6.4" ry="4.6" fill="${mix(base, "#FFFFFF", 0.35)}"/><ellipse cx="29.6" cy="${y + 9}" rx="1.3" ry="1.8" fill="${ink}"/><ellipse cx="34.4" cy="${y + 9}" rx="1.3" ry="1.8" fill="${ink}"/>`;
		default:
			return "";
	}
}

/** What the avatar shows of how its bot stands: worried while it needs the user, its eyes closed while its thread is gone. */
export type Feeling = "" | "needs" | "gone";

/** Worried brows over the eyes: their inner ends raised. */
function browsSvg(a: Avatar, b: Body, ink: string): string {
	// Under a tuxedo's edge they'd sit on its seam: a little lower there, on the white.
	const y = b.eyes - (a.face === "visor" ? 9 : a.face === "wide" || a.face === "cyclops" ? 11 : a.marking === "tuxedo" ? 6.2 : 8);
	const line = (d: string) => `<path d="${d}" fill="none" stroke="${ink}" stroke-width="2.8" stroke-linecap="round"/>`;
	if (a.face === "cyclops") return line(`M25 ${y + 1}Q32 ${y - 4} 39 ${y + 1}`);
	return line(`M18.5 ${y + 2}L27 ${y - 1.5}`) + line(`M37 ${y - 1.5}L45.5 ${y + 2}`);
}

/** Where the eyes are, as fractions of the tile, and what they're on: for a blink drawn over them. Null for a face that doesn't blink. */
export function eyesOf(a: Avatar): { top: number; height: number; left: number; width: number; under: string } | null {
	if (!["calm", "dots", "smile", "wink", "wide", "cyclops"].includes(a.face) || a.marking === "patches") return null;
	const b = BODIES[a.shape] ?? BODIES.orb;
	const base = colour(a.color).hex;
	const under = a.marking === "tuxedo" ? toneHex(a.tone ?? "white", base) : base;
	const y = 62 + (b.eyes - 62) * 1.12;
	const half = a.face === "cyclops" ? 10 : a.face === "wide" ? 15 : 14;
	const tall = a.face === "cyclops" ? 19 : a.face === "wide" ? 13 : 11;
	return { top: (y - tall / 2) / 64, height: tall / 64, left: (32 - half * 1.12) / 64, width: (2 * half * 1.12) / 64, under };
}

export function svg(a: Avatar, tile = false, mood: Feeling = ""): string {
	const base = colour(a.color).hex;
	const deep = mix(base, "#000000", 0.28);
	const marking = a.marking ?? "none";
	const markHex = toneHex(a.tone ?? "white", base);
	// Eyes take the colour of what they're on: the body, or markings round them.
	const under = marking === "tuxedo" || marking === "patches" ? markHex : base;
	const ink = luminance(under) < 0.12 ? "#FFFFFF" : "#1C1C1F";
	const cheek = mix(mix(under, "#FF5C8A", 0.55), "#FFFFFF", 0.25);
	const b = BODIES[a.shape] ?? BODIES.orb;
	// Round ears take dark markings' tone, as a panda's.
	const ears = marking !== "none" && (a.tone === "black" || a.tone === "dark") ? markHex : base;
	const acc = accessorySvg(a, b, base, deep, ears);
	const nose = a.nose ?? "none";
	const noseInk = luminance(marking === "muzzle" || marking === "tuxedo" ? markHex : base) < 0.12 ? "#FFFFFF" : "#1C1C1F";
	const shown = mood === "gone" && a.face !== "icon" && a.face !== "emoji" ? { ...a, face: "sleepy" as Expression } : a;
	const face = (a.face === "icon" || a.face === "emoji" ? "" : faceSvg(shown, b, ink, cheek, nose === "none") + (mood === "needs" ? browsSvg(a, b, ink) : "")) + noseSvg(nose, b, a.color, base, noseInk);
	const marks = marking === "none" ? "" : `<g clip-path="url(#b)">${markingSvg(marking, b, markHex)}</g>`;
	const ground = tile ? (a.frame === "circle" ? `<circle cx="32" cy="32" r="32" fill="${mix(base, "#FFFFFF", 0.78)}"/>` : `<rect width="64" height="64" rx="18" fill="${mix(base, "#FFFFFF", 0.78)}"/>`) : "";
	const clip = tile ? (a.frame === "circle" ? `<clipPath id="c"><circle cx="32" cy="32" r="32"/></clipPath>` : `<clipPath id="c"><rect width="64" height="64" rx="18"/></clipPath>`) : `<clipPath id="c"><rect width="64" height="64"/></clipPath>`;
	return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><defs>${clip}<clipPath id="b"><path d="${b.d}"/></clipPath></defs>${ground}<g clip-path="url(#c)"><g transform="translate(32 62) scale(1.12) translate(-32 -62)">${acc.back}<path d="${b.d}" fill="${base}"/>${marks}${face}${acc.front}</g></g></svg>`;
}

function hash(s: string): number {
	let h = 5381;
	for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
	return h;
}

const made = new Map<string, string>();
/** a's character as a data: URL, made once for each shown; a few hundred kept at most. */
export function dataUrl(a: Avatar, mood: Feeling = ""): string {
	const key = `${a.shape}|${a.color}|${a.face}|${a.accessory}|${a.marking}|${a.tone}|${a.nose}|${mood}`;
	let u = made.get(key);
	if (!u) {
		u = "data:image/svg+xml;utf8," + encodeURIComponent(svg(a, false, mood));
		if (made.size >= 300) made.delete(made.keys().next().value!);
		made.set(key, u);
	}
	return u;
}

/**
 * The avatar as a one-colour mark, for a place that draws a mark as a mask
 * in a tint (Flux's comment agents): its silhouette (body and accessory),
 * its face and nose cut out; the tint its colour, lighter in a dark theme.
 */
export function mark(a: Avatar): { svg: string; tint: { light: string; dark: string } } {
	const b = BODIES[a.shape] ?? BODIES.orb;
	const black = (s: string) => s.replace(/(fill|stroke)="(?!none)[^"]*"/g, '$1="#000000"');
	const acc = accessorySvg(a, b, "#000000", "#000000", "#000000");
	// In the mask, black cuts out and white keeps: the face's ink cuts, its highlights and cheeks stay.
	const nose = a.nose ?? "none";
	const face = (a.face === "icon" || a.face === "emoji" ? "" : faceSvg(a, b, "#000000", "#FFFFFF", nose === "none")) + black(noseSvg(nose, b, a.color, "#000000", "#000000"));
	const region = `x="-16" y="-16" width="96" height="96"`;
	const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><g transform="translate(32 62) scale(1.12) translate(-32 -62)"><mask id="f" maskUnits="userSpaceOnUse" ${region}><rect ${region} fill="#FFFFFF"/>${face}</mask><g mask="url(#f)">${black(acc.back)}<path d="${b.d}" fill="#000000"/>${black(acc.front)}</g></g></svg>`;
	const base = colour(a.color).hex;
	return { svg, tint: { light: luminance(base) > 0.5 ? mix(base, "#000000", 0.3) : base, dark: luminance(base) < 0.08 ? mix(base, "#FFFFFF", 0.7) : mix(base, "#FFFFFF", 0.2) } };
}

/** The avatar on its own tile as SVG bytes, for a mention's mark (8 KB at most: about 3). */
export function bytes(a: Avatar): Uint8Array {
	return new TextEncoder().encode(svg(a, true));
}

/** Animals to start from: each a whole look, to change from there. */
export const ANIMALS: { id: string; name: string; avatar: Omit<Avatar, "frame"> }[] = [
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
	const frame = pick<Frame>(["circle", "circle", "rounded"], h >> 17);
	// One in four is an animal.
	if ((h >>> 20) % 4 === 0) return { ...pick(ANIMALS, h >> 22).avatar, frame };
	return { shape: pick(SHAPES, h).id, color: pick(colors, h >> 4).id, face: pick(faces, h >> 9), accessory: pick(accessories, h >> 13), frame, marking: "none", tone: "white", nose: "none" };
}

/** The avatar's colour: for what's tinted after the bot (its tile, its page's band). */
export const tint = (a: Avatar) => colour(a.color).hex;

/** An icon to draw on an avatar whose face is a symbol. */
export const iconOf = (a: Avatar) => (a.icon || "robot") as IconName;
