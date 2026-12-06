// Bytes as Chromium's DevTools sends and takes them, and a picture's size
// read from them: a JPEG of Chromium's, a PNG of the window's.

export function fromBase64(text: string): Uint8Array {
	const bin = atob(text);
	const out = new Uint8Array(bin.length);
	for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
	return out;
}

export function toBase64(data: Uint8Array): string {
	let bin = "";
	for (let i = 0; i < data.length; i += 0x8000) bin += String.fromCharCode(...data.subarray(i, i + 0x8000));
	return btoa(bin);
}

/** A JPEG's size, from its frame header; null for what isn't one, or is cut short. */
export function jpegSize(b: Uint8Array): { width: number; height: number } | null {
	if (b.length < 4 || b[0] !== 0xff || b[1] !== 0xd8) return null;
	for (let i = 2; i + 9 <= b.length; ) {
		if (b[i] !== 0xff) return null;
		const marker = b[i + 1]!;
		if (marker === 0xff) {
			i++;
			continue;
		}
		const len = (b[i + 2]! << 8) | b[i + 3]!;
		// The start of a frame, but for the tables that share its range.
		if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) return { height: (b[i + 5]! << 8) | b[i + 6]!, width: (b[i + 7]! << 8) | b[i + 8]! };
		i += 2 + len;
	}
	return null;
}

/** A PNG's size, from its header (a page's capture in the window); null for what isn't one. */
export function pngSize(b: Uint8Array): { width: number; height: number } | null {
	if (b.length < 24 || b[0] !== 0x89 || b[1] !== 0x50 || b[2] !== 0x4e || b[3] !== 0x47) return null;
	const at = (i: number) => ((b[i]! << 24) | (b[i + 1]! << 16) | (b[i + 2]! << 8) | b[i + 3]!) >>> 0;
	return { width: at(16), height: at(20) };
}
