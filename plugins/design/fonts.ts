// Google Fonts, as the font picker offers them: every family that has
// Latin letters (fonts.txt, the most used first, from Google's own list:
// family|kind|weights|italic), searched and filtered by kind; the
// stylesheet a frame loads one with; and each name drawn in its own
// face in the list, from a font of just its letters that Google makes
// (text=), registered with the window as it scrolls into view.
import CATALOG from "./fonts.txt";

export type Font = { family: string; kind: Kind; weights: number[]; variable: boolean; italic: boolean; rank: number };
export type Kind = "sans" | "serif" | "display" | "hand" | "mono";

const KINDS: Record<string, Kind> = { s: "sans", r: "serif", d: "display", h: "hand", m: "mono" };
export const KIND_NAMES: readonly (readonly [Kind | "", string])[] = [
	["", "All fonts"],
	["sans", "Sans serif"],
	["serif", "Serif"],
	["display", "Display"],
	["hand", "Handwriting"],
	["mono", "Monospace"],
];
const FALLBACK: Record<Kind, string> = { sans: "ui-sans-serif, system-ui, sans-serif", serif: "ui-serif, Georgia, serif", display: "system-ui, sans-serif", hand: "cursive", mono: "ui-monospace, Menlo, monospace" };
const STEPS = [100, 200, 300, 400, 500, 600, 700, 800, 900];

let all: Font[] | null = null;
let byName: Map<string, Font> | null = null;

/** Every font of the catalog, the most used first. */
export function fonts(): Font[] {
	if (all) return all;
	all = CATALOG.split("\n")
		.filter(Boolean)
		.map((line, rank) => {
			const [family, k, w, i] = line.split("|");
			const range = /^(\d+)\.\.(\d+)$/.exec(w ?? "");
			const weights = range ? STEPS.filter((n) => n >= Number(range[1]) && n <= Number(range[2])) : (w ?? "400").split(",").map(Number);
			return { family: family!, kind: KINDS[k ?? "s"] ?? "sans", weights: weights.length ? weights : [400], variable: !!range, italic: i === "1", rank };
		});
	byName = new Map(all.map((f) => [f.family.toLowerCase(), f]));
	return all;
}

/** A font of the catalog by its family, whatever its case. */
export function find(family: string): Font | undefined {
	fonts();
	return byName!.get(family.trim().replace(/^['"]|['"]$/g, "").toLowerCase());
}

/** The fonts a search finds, of a kind: names that start with it first, then that hold it. */
export function search(query: string, kind: Kind | "" = ""): Font[] {
	const q = query.trim().toLowerCase();
	const list = fonts().filter((f) => !kind || f.kind === kind);
	if (!q) return list;
	const starts: Font[] = [];
	const holds: Font[] = [];
	for (const f of list) {
		const name = f.family.toLowerCase();
		if (name.startsWith(q) || name.split(" ").some((w) => w.startsWith(q))) starts.push(f);
		else if (name.includes(q)) holds.push(f);
	}
	return [...starts, ...holds];
}

/** The first family a font-family names, as it's written without quotes. */
export function familyOf(css: string): string {
	const first = String(css || "").split(",")[0] ?? "";
	return first.trim().replace(/^['"]|['"]$/g, "");
}

/** A font-family that names the font and what to fall back on while it loads or where it can't. */
export function stack(f: Font): string {
	return `"${f.family}", ${FALLBACK[f.kind]}`;
}

/** The families a stylesheet of Google's gives. */
export const familiesOf = (url: string): string[] =>
	[...url.matchAll(/[?&]family=([^:&]+)/g)].map((m) => {
		try {
			return decodeURIComponent(m[1]!.replace(/\+/g, " "));
		} catch {
			return m[1]!;
		}
	});

/** The stylesheet that loads a font, all its weights and its italics: what a frame links to. */
export const cssUrl = (f: Font): string => `https://fonts.googleapis.com/css2?family=${f.family.replace(/ /g, "+")}${axis(f)}&display=swap`;

/** A font's weights and italics, as its stylesheet's address asks for them. */
function axis(f: Font): string {
	const w = f.variable ? `${f.weights[0]}..${f.weights[f.weights.length - 1]}` : f.weights.join(";");
	if (f.italic) {
		const both = f.variable ? `0,${w};1,${w}` : [...f.weights.map((n) => `0,${n}`), ...f.weights.map((n) => `1,${n}`)].join(";");
		return `:ital,wght@${both}`;
	}
	return `:wght@${w}`;
}

let catalog: Record<string, string> | null = null;

/** Every font for the canvas, which links a frame to those its styles name: the names, by what their addresses end with. */
export function catalogForStage(): Record<string, string> {
	if (catalog) return catalog;
	const by: Record<string, string[]> = {};
	for (const f of fonts()) (by[axis(f)] ??= []).push(f.family);
	return (catalog = Object.fromEntries(Object.entries(by).map(([k, v]) => [k, v.join("|")])));
}

/** The stylesheet of just a font's name's letters at its usual weight: a few KB, to draw the name in its list. */
export const previewCssUrl = (f: Font) => `https://fonts.googleapis.com/css2?family=${f.family.replace(/ /g, "+")}${f.weights.includes(400) ? "" : `:wght@${f.weights[0]}`}&text=${encodeURIComponent(f.family)}`;

/** The font file a stylesheet of Google's names, as a client that's no browser is given: TrueType. */
export function fontFileOf(css: string): string | null {
	const m = /url\((https:\/\/fonts\.gstatic\.com\/[^)\s]+)\)/.exec(css);
	return m ? m[1]! : null;
}
