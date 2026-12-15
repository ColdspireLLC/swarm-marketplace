// Icons for frames, from Iconify: over 200,000 in 150 sets (Lucide,
// Tabler, Phosphor, Material Symbols, brands' logos, flags, emoji), each
// fetched as its SVG by its name ("lucide:search") and written into the
// frame inline, so it takes the text's color and needs nothing loaded.
// What's here is pure, for the test; ops.ts fetches.

/** An icon's name: its set and its own, as Iconify names them. */
export const ICON_NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*:[a-z0-9]+(?:[-_][a-z0-9]+)*$/;

/** The sets worth naming first, by what they're for. */
export const ICON_SETS = [
	["lucide", "clean outline icons for interfaces (the default)"],
	["tabler", "outline icons, a large set"],
	["ph", "Phosphor: thin, light, regular, bold, fill and duotone (ph:house-fill)"],
	["material-symbols", "Google's (…-outline, …-rounded)"],
	["heroicons", "Tailwind's (…-solid, …-20-solid)"],
	["simple-icons", "brands' logos, one color (simple-icons:github)"],
	["logos", "brands' logos in their own colors (logos:stripe)"],
	["flag", "countries' flags (flag:fr-4x3)"],
	["fluent-emoji-flat", "emoji, flat and colored"],
] as const;

export const iconUrl = (name: string) => {
	const [set, icon] = name.split(":");
	return `https://api.iconify.design/${set}/${icon}.svg`;
};

export type IconLook = { size?: number; color?: string; stroke?: number; label?: string; name?: string };

/** An icon's SVG as a frame holds it: its size in pixels, its color (currentColor, the text's, unless given), a name to read it by or none, and a line width where its set draws with lines. */
export function iconSvg(svg: string, o: IconLook = {}): string {
	const m = /<svg\b([^>]*)>([\s\S]*)<\/svg>\s*$/.exec(svg.trim());
	if (!m) throw new Error("not an SVG");
	let attrs = m[1]!.replace(/\s(width|height|class|style|aria-[\w-]+|role)="[^"]*"/g, "");
	const size = Math.max(4, Math.min(1024, Math.round(Number(o.size) || 24)));
	const label = String(o.label ?? "").replace(/[<>"&]/g, "").trim();
	attrs += ` width="${size}" height="${size}"`;
	if (o.name && ICON_NAME.test(o.name)) attrs += ` data-icon="${o.name}"`;
	attrs += label ? ` role="img" aria-label="${label}"` : ` aria-hidden="true"`;
	const style = [o.color ? `color:${String(o.color).replace(/[;"<>]/g, "")}` : "", "flex-shrink:0"].filter(Boolean).join(";");
	attrs += ` style="${style}"`;
	let body = m[2]!;
	if (o.stroke !== undefined && Number.isFinite(Number(o.stroke))) body = body.replace(/stroke-width="[\d.]+"/g, `stroke-width="${Number(o.stroke)}"`);
	return `<svg${attrs}>${body}</svg>`;
}
