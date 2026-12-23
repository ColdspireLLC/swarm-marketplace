// A font file as a design keeps it: the family, weight and style its
// styles name it by, read from the file (TrueType, OpenType), or from its
// name where the file's tables are packed (WOFF, WOFF2).

export type Face = { family: string; weight: string; style: string };

export const FONT_MIME: Record<string, string> = { ttf: "font/ttf", otf: "font/otf", woff: "font/woff", woff2: "font/woff2" };

const u16 = (b: Uint8Array, i: number) => ((b[i] ?? 0) << 8) | (b[i + 1] ?? 0);
const u32 = (b: Uint8Array, i: number) => ((u16(b, i) << 16) | u16(b, i + 2)) >>> 0;
const tagAt = (b: Uint8Array, i: number) => String.fromCharCode(b[i] ?? 0, b[i + 1] ?? 0, b[i + 2] ?? 0, b[i + 3] ?? 0);

/** What a file is by its first bytes: its tables plain (sfnt), packed (woff, woff2), or not a font. */
export function fontKind(b: Uint8Array): "sfnt" | "woff" | "woff2" | null {
	const tag = tagAt(b, 0);
	if (tag === "OTTO" || tag === "true" || u32(b, 0) === 0x00010000) return "sfnt";
	if (tag === "wOFF") return "woff";
	if (tag === "wOF2") return "woff2";
	return null;
}

/** A font's face, from its file's own tables; null where they say no family. */
export function readFace(b: Uint8Array): Face | null {
	if (fontKind(b) !== "sfnt") return null;
	const tables = new Map<string, number>();
	const count = Math.min(u16(b, 4), 64);
	for (let i = 0; i < count; i++) tables.set(tagAt(b, 12 + i * 16), u32(b, 12 + i * 16 + 8));
	const name = tables.get("name");
	if (name === undefined) return null;
	const names = new Map<number, string>();
	const strings = name + u16(b, name + 4);
	const records = Math.min(u16(b, name + 2), 512);
	for (let i = 0; i < records; i++) {
		const r = name + 6 + i * 12;
		const id = u16(b, r + 6);
		if (id !== 1 && id !== 16) continue;
		const platform = u16(b, r);
		const english = platform === 3 ? u16(b, r + 4) === 0x409 : u16(b, r + 4) === 0;
		if (names.has(id) && !english) continue;
		const at = strings + u16(b, r + 10);
		const len = Math.min(u16(b, r + 8), 256);
		let text = "";
		if (platform === 1) for (let k = 0; k < len; k++) text += String.fromCharCode(b[at + k] ?? 0);
		else for (let k = 0; k + 1 < len; k += 2) text += String.fromCharCode(u16(b, at + k));
		if (text.trim()) names.set(id, text.trim());
	}
	// The family with all its weights (16), else the one of four styles.
	const family = names.get(16) ?? names.get(1);
	if (!family) return null;
	const os2 = tables.get("OS/2");
	let weight = os2 === undefined ? "400" : String(Math.max(1, Math.min(1000, u16(b, os2 + 4) || 400)));
	const italic = os2 !== undefined && (u16(b, os2 + 62) & 1) === 1;
	const fvar = tables.get("fvar");
	if (fvar !== undefined) {
		const axes = fvar + u16(b, fvar + 4);
		for (let i = 0; i < Math.min(u16(b, fvar + 8), 16); i++) {
			const a = axes + i * u16(b, fvar + 10);
			if (tagAt(b, a) === "wght") weight = `${u16(b, a + 4)} ${u16(b, a + 12)}`;
		}
	}
	return { family, weight, style: italic ? "italic" : "normal" };
}

const WEIGHTS: Record<string, string> = { thin: "100", hairline: "100", extralight: "200", ultralight: "200", light: "300", regular: "400", normal: "400", book: "400", roman: "400", medium: "500", semibold: "600", demibold: "600", bold: "700", extrabold: "800", ultrabold: "800", black: "900", heavy: "900" };

/** A font's face as its file's name tells it: Geist-SemiBoldItalic.woff2, inter-latin-600-normal.woff2, InterVariable.woff2. */
export function guessFace(file: string): Face {
	const stem = file.replace(/\.[^.]*$/, "");
	let weight = "400";
	let style = "normal";
	if (/variable|\[[^\]]*wght|(^|[-_ ])vf($|[-_ ])/i.test(stem)) weight = "100 900";
	const words: string[] = [];
	for (const part of stem.replace(/\[[^\]]*\]/g, "").replace(/variable(font)?/gi, "").split(/[-_ ]+/)) {
		let p = part;
		if (/(italic|oblique)$/i.test(p)) {
			style = "italic";
			p = p.replace(/(italic|oblique)$/i, "");
		}
		const key = p.toLowerCase();
		if (!key || /^(latin|ext|subset|webfont|vf|wght|opsz)$/.test(key)) continue;
		if (words.length && (WEIGHTS[key] || /^[1-9]00$/.test(key))) {
			if (weight !== "100 900" && key !== "normal") weight = WEIGHTS[key] ?? key;
			continue;
		}
		words.push(...p.replace(/([a-z])([A-Z])/g, "$1 $2").split(" "));
	}
	return { family: words.map((w) => w[0]!.toUpperCase() + w.slice(1)).join(" ") || stem, weight, style };
}

/** A face's weight as an agent gives it: 100 to 1000, or a range of a variable font's; null for what's neither. */
export function weightFrom(text: string): string | null {
	const t = text.trim().toLowerCase();
	if (WEIGHTS[t]) return WEIGHTS[t]!;
	const m = /^(\d{1,4})(?:(?:\s+|\s*(?:\.\.|-)\s*)(\d{1,4}))?$/.exec(t);
	if (!m) return null;
	const [a, b] = [Number(m[1]), Number(m[2] ?? m[1])];
	return a >= 1 && b <= 1000 && a <= b ? (m[2] ? `${a} ${b}` : `${a}`) : null;
}
