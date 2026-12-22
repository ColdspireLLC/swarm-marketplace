// Profile pictures: the addresses Grok's X tools give (pbs.twimg.com),
// downloaded once at 200×200 and kept in the database, and the last 64
// shown kept in memory for the sidebar's marks and the page's.
import { ui } from "swarm";
import * as db from "./db";

const KEEP = 64;
const shown = new Map<string, Uint8Array | null>();
const reading = new Set<string>();
/** Downloads that failed (no network grant yet, X unreachable): when each may be tried again, and how long it waited last. */
const failed = new Map<string, { at: number; wait: number }>();
const FIRST_WAIT = 60_000;
const MOST_WAIT = 3600_000;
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

let retry: { at: number; timer: ReturnType<typeof setTimeout> } | null = null;

/** Draws again at the earliest retry, once: what's drawn asks for its failed pictures again. */
function retryAt(at: number) {
	if (retry && retry.at <= at) return;
	if (retry) clearTimeout(retry.timer);
	retry = {
		at,
		timer: setTimeout(() => {
			retry = null;
			for (const fn of listeners) fn();
			ui.update();
		}, Math.max(0, at - Date.now())),
	};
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
	const f = failed.get(url);
	if (!reading.has(url) && (!f || Date.now() >= f.at)) {
		reading.add(url);
		void load(url)
			.catch(() => null)
			.then((b) => {
				reading.delete(url);
				if (!b) {
					// Tried again later, longer each time, so a grant given since (pbs.twimg.com) takes without a restart.
					const wait = f ? Math.min(f.wait * 2, MOST_WAIT) : FIRST_WAIT;
					failed.set(url, { at: Date.now() + wait, wait });
					while (failed.size > 4 * KEEP) failed.delete(failed.keys().next().value!);
					retryAt(Date.now() + wait);
					return;
				}
				failed.delete(url);
				shown.set(url, b);
				while (shown.size > KEEP) shown.delete(shown.keys().next().value!);
				for (const fn of listeners) fn();
				ui.update();
			});
	}
	return null;
}
