// A bot's character as a plush toy, its face stitched on, drawn by
// plush.wasm (plush/, in Rust: the plugin's QuickJS took over a second
// for a large one, the module a few milliseconds). What's kept is the
// choice, never the picture: the PNG is drawn from it, and the last few
// drawn are kept by key.
import { ui, wasm, type WasmModule } from "swarm";
import { ACCESSORIES, colour, FACES, luminance, MARKINGS, mix as mixHex, NOSES, SHAPES, type Avatar, type Tone } from "./avatar";

/** How the face shows how its bot stands: worried while it needs the user, asleep while its thread is gone. */
export type Feeling = "" | "needs" | "gone";

/** What's drawn of it: its body, its face's rest (cheeks, a nose), its eyes; all of them together. */
export const BODY = 1, REST = 2, EYES = 4, ALL = 7;

/** The body's middle in the 64-unit box, as plush.wasm has it. */
export const CX = 32, CY = 37;

/** Whether plush.wasm is loaded: a render reads it, so what waited for it draws once it's here. */
export const plush = ui.store({ ready: false, failed: "" });

let mod: WasmModule | null = null;
let loading: Promise<WasmModule | null> | null = null;
/** Each body's top, eyes' line, half its eyes' gap and half its width, as plush.wasm measures it. */
const metrics = new Map<string, [number, number, number, number]>();

/** Loads plush.wasm, once. */
export function loadPlush(): Promise<WasmModule | null> {
	loading ??= wasm
		.load("plush.wasm")
		.then((m) => {
			mod = m;
			for (const [i, s] of SHAPES.entries()) metrics.set(s.id, [0, 1, 2, 3].map((w) => m.exports.metric!(i, w) as number) as [number, number, number, number]);
			plush.ready = true;
			return m;
		})
		.catch((err) => {
			plush.failed = err instanceof Error ? err.message : String(err);
			console.error(`Bots: plush.wasm: ${plush.failed}`);
			return null;
		});
	return loading;
}

/** A body's measures: its top and its eyes' line (y from its middle), half its eyes' gap, and half its width. */
export function body(a: Avatar): { top: number; eyes: number; gap: number; half: number } {
	const [top, eyes, gap, half] = metrics.get(a.shape) ?? metrics.get("orb") ?? [-18.5, -1.5, 6.6, 19];
	return { top, eyes, gap, half };
}

/** How far above the body's top what it wears reaches. */
const REACH: { [a in Avatar["accessory"]]: number } = { none: 0, antenna: 12, sprout: 10, ears: 7.5, roundEars: 2, horns: 7, halo: 9.5, crown: 10.5, spark: 7 };

/** How a's character fits its box: how much larger than its units it's drawn, and the y of its units at the box's middle. */
export interface Fit {
	zoom: number;
	y: number;
}

/** A's fit: as large as its box takes, its body and what it wears from top to foot, in the middle. */
export function fitOf(a: Avatar, scale = 1): Fit {
	const top = CY + body(a).top - REACH[a.accessory ?? "none"] - 1.5, foot = CY + 20;
	return { zoom: Math.min(1.24, 58 / (foot - top)) * scale, y: (top + foot) / 2 };
}

// Colours, in linear light as plush.wasm mixes them, and as 0xRRGGBB.

type RGB = [number, number, number];
const lin = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const gam = (c: number) => Math.round(255 * Math.min(1, Math.max(0, c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055)));
const rgbOf = (hex: string): RGB => {
	const n = parseInt(hex.slice(1), 16);
	return [lin(((n >> 16) & 255) / 255), lin(((n >> 8) & 255) / 255), lin((n & 255) / 255)];
};
const mix = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const int = (c: RGB) => (gam(c[0]) << 16) | (gam(c[1]) << 8) | gam(c[2]);
const luma = (c: RGB) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];

/** The markings' tone over a body of colour base. */
function toneRGB(t: Tone, base: RGB): RGB {
	return t === "white" ? rgbOf("#F7F5F2") : t === "black" ? rgbOf("#26232B") : t === "light" ? mix(base, [1, 1, 1], 0.5) : mix(base, [0, 0, 0], 0.55);
}

const index = <T extends { id: string }>(xs: readonly T[], id: string) => Math.max(0, xs.findIndex((x) => x.id === id));

/** The numbers plush.wasm draws a from: its look, then its face. */
function args(a: Avatar, mood: Feeling): number[] {
	const base = rgbOf(colour(a.color).hex);
	const marking = a.marking ?? "none";
	const tone = toneRGB(a.tone ?? "white", base);
	// Inside an ear: the markings' tone where it has any, a pink otherwise.
	const inner = marking !== "none" ? tone : mix(mix(base, rgbOf("#FF8FAB"), 0.55), [1, 1, 1], 0.25);
	// A sprout's leaves, deeper on a green.
	const leaf = rgbOf(["green", "teal", "lime"].includes(a.color) ? "#2F8F57" : "#4DB36A");
	const warm = ["orange", "amber", "yellow", "tomato"].includes(a.color) ? 1 : 0;
	return [index(SHAPES, a.shape), index(ACCESSORIES, a.accessory ?? "none"), index(MARKINGS, marking), int(base), int(tone), int(inner), int(leaf), index(FACES, a.face), index(NOSES, a.nose ?? "none"), mood === "needs" ? 1 : mood === "gone" ? 2 : 0, warm];
}

/** A's character as a PNG of size pixels a side, or null before plush.wasm is here: its layers (ALL), its face showing mood; on a circle of tile's colour (#rrggbb), shrunk by scale into it. */
export function plushPng(a: Avatar, size: number, opts: { scale?: number; tile?: string; layers?: number; mood?: Feeling } = {}): Uint8Array | null {
	if (!mod) return null;
	const f = fitOf(a, opts.scale ?? 1);
	const n = mod.exports.render!(...args(a, opts.mood ?? ""), opts.layers ?? ALL, size, f.zoom, f.y, opts.tile ? parseInt(opts.tile.slice(1), 16) : -1) as number;
	return mod.memory!.read((mod.exports.out!() as number) >>> 0, n);
}

/**
 * The avatar as a one-colour mark, for a place that draws a mark as a mask
 * in a tint (Flux's comment agents): its silhouette (body and what it
 * wears), its eyes cut out; the tint its colour, lighter in a dark theme.
 * Null before plush.wasm is here (loadPlush).
 */
export function mark(a: Avatar): { svg: string; tint: { light: string; dark: string } } | null {
	if (!mod) return null;
	const f = fitOf(a);
	const n = mod.exports.outline!(index(SHAPES, a.shape), index(ACCESSORIES, a.accessory ?? "none"), index(FACES, a.face), f.zoom, f.y, 96) as number;
	const path = new TextDecoder().decode(mod.memory!.read((mod.exports.out!() as number) >>> 0, n));
	const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><path d="${path}" fill="#000000"/></svg>`;
	const base = colour(a.color).hex;
	return { svg, tint: { light: luminance(base) > 0.5 ? mixHex(base, "#000000", 0.3) : base, dark: luminance(base) < 0.08 ? mixHex(base, "#FFFFFF", 0.7) : mixHex(base, "#FFFFFF", 0.2) } };
}

/** The avatar as a picture for a mention's mark: a small PNG's data: URL (8 KB at most), or "" before plush.wasm is here. */
export function markUrl(a: Avatar): string {
	for (const px of [40, 32]) {
		const png = plushPng(a, px);
		if (!png) return "";
		const u = "data:image/png;base64," + base64(png);
		if (u.length <= 8000) return u;
	}
	return "";
}

/** Where unit y of a's body is drawn, as a fraction of the box down. */
const down = (a: Avatar, y: number) => {
	const f = fitOf(a);
	return (32 + (y - f.y) * f.zoom) / 64;
};

/** The eyes' line, as a fraction of the box down: where they blink about. */
export const eyesAt = (a: Avatar) => down(a, CY + body(a).eyes);

/** Where a face that's a symbol or an emoji sits, as a fraction of the box down (its middle), and whether it's drawn light, as eyes on that colour are. */
export function symbolAt(a: Avatar): { y: number; light: boolean } {
	const base = rgbOf(colour(a.color).hex);
	const m = a.marking ?? "none";
	const under = m === "tuxedo" || m === "patches" ? toneRGB(a.tone ?? "white", base) : base;
	return { y: down(a, CY + body(a).eyes + 2), light: luma(under) < 0.07 };
}

const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
/** Bytes as base64. */
export function base64(b: Uint8Array): string {
	let s = "";
	for (let i = 0; i < b.length; i += 3) {
		const n = (b[i]! << 16) | ((b[i + 1] ?? 0) << 8) | (b[i + 2] ?? 0);
		s += B64[(n >> 18) & 63]! + B64[(n >> 12) & 63]! + (i + 1 < b.length ? B64[(n >> 6) & 63]! : "=") + (i + 2 < b.length ? B64[n & 63]! : "=");
	}
	return s;
}

/** What changes a picture of a. */
const lookKey = (a: Avatar) => `${a.shape}|${a.color}|${a.face}|${a.accessory}|${a.marking}|${a.tone}|${a.nose}`;

const drawn = new Map<string, string>();
/** At most this many pictures kept: those on screen and a few more (the customize dialog shows about fifty). */
const DRAWN_MAX = 96;

/** A picture of a as a data: URL, px pixels a side, of its layers showing mood: drawn once while it's kept; "" before plush.wasm is here. */
export function avatarUrl(a: Avatar, px: number, layers = ALL, mood: Feeling = ""): string {
	if (!plush.ready) return "";
	const key = `${lookKey(a)}|${mood}|${layers}@${px}`;
	let u = drawn.get(key);
	if (u) {
		// Kept as the last used.
		drawn.delete(key);
		drawn.set(key, u);
		return u;
	}
	const png = plushPng(a, px, { layers, mood });
	if (!png) return "";
	u = "data:image/png;base64," + base64(png);
	if (drawn.size >= DRAWN_MAX) drawn.delete(drawn.keys().next().value!);
	drawn.set(key, u);
	return u;
}
