// What the inspector shows of a style and what it takes for one: CSS's
// values as a designer reads and types them. Lengths go without their
// px, colors as hex, an opacity as a percentage.

const COLORS = new Set(["color", "background-color", "border-color", "border-top-color"]);
const LENGTHS = new Set(["width", "height", "min-width", "min-height", "max-width", "max-height", "font-size", "line-height", "letter-spacing", "gap", "padding", "margin", "border-radius", "border-width", "border-top-width", "top", "left", "right", "bottom"]);

/** Whether a property is a color's. */
export const isColor = (prop: string) => COLORS.has(prop);

const two = (n: number) => String(Math.round(n * 100) / 100);

/** A color as the inspector writes it: #rrggbb, with its alpha where it has one; "" for none at all, and what isn't rgb() as it is. */
export function hex(color: string): string {
	const text = color.trim();
	const m = /^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:[,\s/]+([\d.]+%?))?\s*\)$/.exec(text);
	if (!m) return text === "transparent" ? "" : text;
	const a = m[4] === undefined ? 1 : m[4].endsWith("%") ? parseFloat(m[4]) / 100 : parseFloat(m[4]);
	if (!(a > 0)) return "";
	const h = (n: string | number) => Math.round(Math.max(0, Math.min(255, Number(n)))).toString(16).padStart(2, "0");
	return `#${h(m[1]!)}${h(m[2]!)}${h(m[3]!)}${a < 1 ? h(a * 255) : ""}`.toUpperCase();
}

/** A style's value as the inspector shows it. */
export function shown(prop: string, value: string | undefined): string {
	const v = (value ?? "").trim();
	if (!v) return "";
	if (isColor(prop)) return hex(v);
	if (prop === "opacity") return Number.isFinite(parseFloat(v)) ? `${two(parseFloat(v) * 100)}%` : v;
	if (LENGTHS.has(prop)) {
		const parts = v.split(/\s+/).map((p) => (/^-?[\d.]+px$/.test(p) ? two(parseFloat(p)) : p));
		// Four sides all the same read as one, two pairs as two: as the shorthand is written.
		if (parts.length === 4 && parts[0] === parts[2] && parts[1] === parts[3]) parts.length = 2;
		if (parts.length === 2 && parts[0] === parts[1]) parts.length = 1;
		return parts.join(" ");
	}
	if (prop === "font-family") return v.replace(/"/g, "");
	return v;
}

/** What was typed for a style, as CSS; null for nothing, which takes the style off. */
export function typed(prop: string, text: string): string | null {
	const v = text.trim();
	if (!v) return null;
	if (isColor(prop)) return /^[0-9a-f]{3}$|^[0-9a-f]{4}$|^[0-9a-f]{6}$|^[0-9a-f]{8}$/i.test(v) ? `#${v}` : v;
	if (prop === "opacity") {
		const n = parseFloat(v);
		if (!Number.isFinite(n)) return v;
		return two(Math.max(0, Math.min(1, v.endsWith("%") || n > 1 ? n / 100 : n)));
	}
	if (LENGTHS.has(prop)) {
		return v
			.split(/\s+/)
			.map((p) => {
				if (!/^-?(\d+\.?\d*|\.\d+)$/.test(p)) return p;
				// A line height of 1.4 is a multiple of the text's size; of 24, pixels.
				if (prop === "line-height" && Math.abs(parseFloat(p)) <= 4) return p;
				return `${p}px`;
			})
			.join(" ");
	}
	return v;
}
