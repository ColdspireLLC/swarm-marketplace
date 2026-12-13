// Colors and gradients as the picker works with them: a color read from
// what CSS gives or what the user types, turned into hue, saturation and
// brightness for the picker's square and sliders and back, and written
// as hex; a gradient read into its kind, angle and stops, and written
// back as CSS. Pure, so the test can hold it.

export type RGBA = { r: number; g: number; b: number; a: number };
export type HSVA = { h: number; s: number; v: number; a: number };

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

/** The few named colors a computed style or a user is likely to give; the rest CSS reads itself. */
const NAMED: Record<string, string> = { black: "#000000", white: "#ffffff", red: "#ff0000", green: "#008000", blue: "#0000ff", yellow: "#ffff00", orange: "#ffa500", purple: "#800080", gray: "#808080", grey: "#808080", pink: "#ffc0cb", teal: "#008080", navy: "#000080" };

/** A color from CSS's text: hex, rgb(), hsl(), a few names; null for what isn't one (a variable, a gradient). "transparent" is clear black. */
export function parse(text: string): RGBA | null {
	let t = String(text || "").trim().toLowerCase();
	if (!t) return null;
	if (t === "transparent") return { r: 0, g: 0, b: 0, a: 0 };
	if (NAMED[t]) t = NAMED[t]!;
	let m = /^#?([0-9a-f]{3,8})$/.exec(t);
	if (m && [3, 4, 6, 8].includes(m[1]!.length)) {
		let h = m[1]!;
		if (h.length <= 4) h = [...h].map((c) => c + c).join("");
		const n = (i: number) => parseInt(h.slice(i, i + 2), 16);
		return { r: n(0), g: n(2), b: n(4), a: h.length === 8 ? Math.round((n(6) / 255) * 1000) / 1000 : 1 };
	}
	const num = (s: string, scale: number) => (s.endsWith("%") ? (parseFloat(s) / 100) * scale : parseFloat(s));
	const alpha = (s: string | undefined) => (s === undefined ? 1 : clamp(s.endsWith("%") ? parseFloat(s) / 100 : parseFloat(s), 0, 1));
	m = /^rgba?\(\s*([\d.]+%?)[,\s]+([\d.]+%?)[,\s]+([\d.]+%?)(?:\s*[,/]\s*([\d.]+%?))?\s*\)$/.exec(t);
	if (m) return { r: clamp(Math.round(num(m[1]!, 255)), 0, 255), g: clamp(Math.round(num(m[2]!, 255)), 0, 255), b: clamp(Math.round(num(m[3]!, 255)), 0, 255), a: alpha(m[4]) };
	m = /^hsla?\(\s*([\d.]+)(?:deg)?[,\s]+([\d.]+)%[,\s]+([\d.]+)%(?:\s*[,/]\s*([\d.]+%?))?\s*\)$/.exec(t);
	if (m) {
		const [r, g, b] = hslToRgb(parseFloat(m[1]!), parseFloat(m[2]!) / 100, parseFloat(m[3]!) / 100);
		return { r, g, b, a: alpha(m[4]) };
	}
	return null;
}

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
	const k = (n: number) => (n + h / 30) % 12;
	const a = s * Math.min(l, 1 - l);
	const f = (n: number) => l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1));
	return [Math.round(f(0) * 255), Math.round(f(8) * 255), Math.round(f(4) * 255)];
}

/** #RRGGBB, with AA where it isn't opaque. */
export function toHex(c: RGBA): string {
	const h = (n: number) => clamp(Math.round(n), 0, 255).toString(16).padStart(2, "0");
	return `#${h(c.r)}${h(c.g)}${h(c.b)}${c.a < 1 ? h(c.a * 255) : ""}`.toUpperCase();
}

/** #RRGGBB alone, opaque: what the picker's square and hex field show. */
export const toHex6 = (c: RGBA) => toHex({ ...c, a: 1 });

export function toHsv(c: RGBA): HSVA {
	const r = c.r / 255;
	const g = c.g / 255;
	const b = c.b / 255;
	const max = Math.max(r, g, b);
	const d = max - Math.min(r, g, b);
	let h = 0;
	if (d) h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
	return { h: (h * 60 + 360) % 360, s: max ? d / max : 0, v: max, a: c.a };
}

export function fromHsv(c: HSVA): RGBA {
	const f = (n: number) => {
		const k = (n + c.h / 60) % 6;
		return Math.round((c.v - c.v * c.s * Math.max(0, Math.min(k, 4 - k, 1))) * 255);
	};
	return { r: f(5), g: f(3), b: f(1), a: c.a };
}

/** How light a color reads (WCAG's relative luminance), 0 to 1. */
export function luminance(c: RGBA): number {
	const ch = (n: number) => {
		const s = n / 255;
		return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
	};
	return 0.2126 * ch(c.r) + 0.7152 * ch(c.g) + 0.0722 * ch(c.b);
}

/** The contrast between two opaque colors, 1 to 21. */
export function contrast(a: RGBA, b: RGBA): number {
	const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
	return (x! + 0.05) / (y! + 0.05);
}

// ---- gradients ----

export type Stop = { color: string; at: number };
export type Gradient = { kind: "linear" | "radial"; angle: number; stops: Stop[] };

/** Splits at the commas that aren't in parentheses. */
function topLevel(s: string): string[] {
	const out: string[] = [];
	let depth = 0;
	let from = 0;
	for (let i = 0; i < s.length; i++) {
		const c = s[i];
		if (c === "(") depth++;
		else if (c === ")") depth--;
		else if (c === "," && depth === 0) {
			out.push(s.slice(from, i).trim());
			from = i + 1;
		}
	}
	out.push(s.slice(from).trim());
	return out.filter(Boolean);
}

const SIDES: Record<string, number> = { top: 0, "top right": 45, "right top": 45, right: 90, "bottom right": 135, "right bottom": 135, bottom: 180, "bottom left": 225, "left bottom": 225, left: 270, "top left": 315, "left top": 315 };

/** A background-image's first gradient, as the editor works with it; null for none (a picture, a gradient of another kind). */
export function parseGradient(css: string): Gradient | null {
	const m = /^(repeating-)?(linear|radial)-gradient\((.*)\)$/s.exec(topLevel(String(css || "").trim())[0] ?? "");
	if (!m || m[1]) return null;
	const kind = m[2] as "linear" | "radial";
	const parts = topLevel(m[3]!);
	let angle = 180;
	const head = parts[0] ?? "";
	if (kind === "linear") {
		const deg = /^(-?[\d.]+)(deg|turn|rad)$/.exec(head);
		if (deg) {
			angle = deg[2] === "turn" ? parseFloat(deg[1]!) * 360 : deg[2] === "rad" ? (parseFloat(deg[1]!) * 180) / Math.PI : parseFloat(deg[1]!);
			parts.shift();
		} else if (head.startsWith("to ")) {
			angle = SIDES[head.slice(3).trim()] ?? 180;
			parts.shift();
		}
	} else if (!parse(head.split(/\s+(?=[\d.-]+%?$)/)[0] ?? "")) {
		// A radial's shape and place ("circle at center"): kept as a centred circle.
		parts.shift();
	}
	const stops: Stop[] = [];
	for (const p of parts) {
		const sm = /^(.*?)(?:\s+(-?[\d.]+)%)?$/.exec(p)!;
		if (!parse(sm[1]!)) return null;
		stops.push({ color: toHex(parse(sm[1]!)!), at: sm[2] === undefined ? NaN : parseFloat(sm[2]) });
	}
	if (stops.length < 2) return null;
	// Stops without a place are spread evenly between those that have one, as CSS does.
	if (Number.isNaN(stops[0]!.at)) stops[0]!.at = 0;
	if (Number.isNaN(stops[stops.length - 1]!.at)) stops[stops.length - 1]!.at = 100;
	for (let i = 1; i < stops.length; i++) {
		if (!Number.isNaN(stops[i]!.at)) continue;
		let j = i;
		while (Number.isNaN(stops[j]!.at)) j++;
		const a = stops[i - 1]!.at;
		const step = (stops[j]!.at - a) / (j - i + 1);
		for (let k = i; k < j; k++) stops[k]!.at = Math.round((a + step * (k - i + 1)) * 100) / 100;
	}
	return { kind, angle: ((Math.round(angle) % 360) + 360) % 360, stops };
}

/** A gradient as CSS: its stops in order of their places. */
export function gradientCss(g: Gradient): string {
	const stops = [...g.stops].sort((a, b) => a.at - b.at).map((s) => `${s.color} ${Math.round(s.at * 10) / 10}%`);
	return g.kind === "radial" ? `radial-gradient(circle, ${stops.join(", ")})` : `linear-gradient(${Math.round(g.angle)}deg, ${stops.join(", ")})`;
}

/** The color a gradient has at a place between its stops: a new stop's, where it's added. */
export function colorAt(g: Gradient, at: number): string {
	const s = [...g.stops].sort((a, b) => a.at - b.at);
	if (at <= s[0]!.at) return s[0]!.color;
	for (let i = 1; i < s.length; i++) {
		if (at > s[i]!.at) continue;
		const a = parse(s[i - 1]!.color)!;
		const b = parse(s[i]!.color)!;
		const t = (at - s[i - 1]!.at) / Math.max(0.0001, s[i]!.at - s[i - 1]!.at);
		const mix = (x: number, y: number) => x + (y - x) * t;
		return toHex({ r: mix(a.r, b.r), g: mix(a.g, b.g), b: mix(a.b, b.b), a: Math.round(mix(a.a, b.a) * 1000) / 1000 });
	}
	return s[s.length - 1]!.color;
}

// ---- shadows ----

export type Shadow = { x: number; y: number; blur: number; spread: number; color: string; inset: boolean };

/** A box-shadow's layers, as computed styles write them ("rgba(0, 0, 0, 0.1) 0px 4px 12px 0px"); [] for none. */
export function parseShadows(css: string): Shadow[] {
	const t = String(css || "").trim();
	if (!t || t === "none") return [];
	const out: Shadow[] = [];
	for (const layer of topLevel(t)) {
		let rest = layer;
		let color = "#00000040";
		const cm = /(rgba?\([^)]*\)|hsla?\([^)]*\)|#[0-9a-f]{3,8}\b)/i.exec(rest);
		if (cm) {
			color = toHex(parse(cm[1]!) ?? { r: 0, g: 0, b: 0, a: 0.25 });
			rest = rest.replace(cm[1]!, " ");
		}
		const inset = /\binset\b/.test(rest);
		const n = rest
			.replace(/\binset\b/, " ")
			.trim()
			.split(/\s+/)
			.filter(Boolean)
			.map((x) => parseFloat(x))
			.filter((x) => Number.isFinite(x));
		if (n.length < 2) continue;
		out.push({ x: n[0]!, y: n[1]!, blur: n[2] ?? 0, spread: n[3] ?? 0, color, inset });
	}
	return out;
}

export const shadowsCss = (list: Shadow[]) => (list.length ? list.map((s) => `${s.inset ? "inset " : ""}${s.x}px ${s.y}px ${s.blur}px ${s.spread}px ${s.color}`).join(", ") : null);
