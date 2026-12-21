// Profile pictures: the addresses Grok's X tools give (pbs.twimg.com),
// downloaded once at 200×200 and kept in the database, and the last 64
// shown kept in memory for the sidebar's marks and the page's.
import { ui } from "swarm";
import * as db from "./db";

const KEEP = 64;
const shown = new Map<string, Uint8Array | null>();
const reading = new Set<string>();
let listeners: (() => void)[] = [];

/** Runs fn as each picture arrives (the sidebar, to show it). */
export const onPicture = (fn: () => void) => void listeners.push(fn);

/** X's 200×200 size of a profile picture, whatever size the address names. */
export function sized(url: string): string {
	if (!/^https:\/\/pbs\.twimg\.com\/profile_images\//.test(url)) return url;
	return url.replace(/(_(normal|bigger|mini|200x200|400x400))?(\.\w+)$/, "_200x200$3");
}

async function load(url: string): Promise<Uint8Array | null> {
	const kept = await db.picture(url);
	if (kept) return kept.data;
	const data = /^data:image\/[\w+.-]+;base64,/.exec(url);
	if (data) return Uint8Array.fromBase64(url.slice(data[0].length));
	if (!/^https:\/\/pbs\.twimg\.com\//.test(url)) return null;
	const res = await fetch(sized(url));
	if (!res.ok) return null;
	const bytes = new Uint8Array(await res.arrayBuffer());
	if (bytes.length > 512 * 1024) return null;
	await db.keepPicture(url, res.headers.get("content-type") ?? "image/jpeg", bytes);
	return bytes;
}

/** A picture's bytes when they're here; null while they're read, or for none. */
export function pictureOf(url: string): Uint8Array | null {
	if (!url) return null;
	if (shown.has(url)) {
		const b = shown.get(url)!;
		shown.delete(url);
		shown.set(url, b);
		return b;
	}
	if (!reading.has(url)) {
		reading.add(url);
		void load(url)
			.catch(() => null)
			.then((b) => {
				reading.delete(url);
				shown.set(url, b);
				while (shown.size > KEEP) shown.delete(shown.keys().next().value!);
				if (b) {
					for (const fn of listeners) fn();
					ui.update();
				}
			});
	}
	return null;
}
