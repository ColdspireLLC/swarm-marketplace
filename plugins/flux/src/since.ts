// What other plugins follow of a Flux from a cursor they keep (rpc.ts's
// comments, changes.ts's issues): what came new to the copy, noted by the
// sync version it was written at, and the cursor past what a caller was
// given. Flux's sync versions count up per workspace, one per write, and
// its pulls come in their order. Plain, with no packages, so its tests
// call it as it is.

/** Something come new to the copy, by the sync version it was written at. id is its own: one noted twice is noted once. */
export interface Arrival {
	id: string;
	v: number;
}

/** The arrivals kept: a caller that polls every few seconds is never this far behind. */
export const MAX_ARRIVALS = 500;

/**
 * What came new to a Flux's copy, oldest first, the latest MAX_ARRIVALS of
 * it: what a cursor's reads answer from, without going over the
 * workspace.
 */
export class Arrivals<T extends Arrival = Arrival> {
	readonly list: T[];
	private readonly ids = new Set<string>();

	constructor(list: T[] = []) {
		this.list = list.filter((a) => a && typeof a.id === "string" && typeof a.v === "number").slice(-MAX_ARRIVALS);
		for (const a of this.list) this.ids.add(a.id);
	}

	/** Notes one new to the copy, once; whether it was new to this. */
	record(a: T): boolean {
		if (this.ids.has(a.id)) return false;
		this.list.push(a);
		this.ids.add(a.id);
		if (this.list.length > MAX_ARRIVALS) {
			for (const gone of this.list.splice(0, this.list.length - MAX_ARRIVALS)) this.ids.delete(gone.id);
		}
		return true;
	}

	version(id: string): number | undefined {
		return this.ids.has(id) ? this.list.find((a) => a.id === id)?.v : undefined;
	}

	clear() {
		this.list.length = 0;
		this.ids.clear();
	}
}

/**
 * Where a caller is: the workspace, the sync version all up to which it
 * was given, and those past it it was given too (its own, written here
 * and not pulled back yet).
 */
interface Cursor {
	ws: string;
	v: number;
	seen: string[];
}

function encode(c: Cursor): string {
	return [String(c.v), c.ws, ...(c.seen.length ? [c.seen.join(",")] : [])].join(":");
}

function decode(s: string, what: string): Cursor {
	const [v = "", ws = "", seen = ""] = s.split(":");
	if (!/^-?\d+$/.test(v) || !ws) throw new Error(`${JSON.stringify(s)} isn't a cursor ${what} gave.`);
	return { ws, v: Number(v), seen: seen ? seen.split(",") : [] };
}

/**
 * What came after since, a cursor this gave, oldest first and page at
 * most, and the cursor past it; without since, none and a cursor for now,
 * so a caller starts from the present. version is the copy's sync
 * version: everything up to it has been pulled. make is what the caller
 * is given of one, null for one it isn't (deleted since, or not what it
 * asked for). more: there's more past the cursor, to ask again for now.
 * what names the call in an error.
 */
export function readSince<T extends Arrival, E>(
	arrivals: Arrivals<T>,
	ws: string,
	version: number,
	since: string | undefined,
	page: number,
	make: (a: T) => E | null,
	what: string,
): { cursor: string; list: E[]; more: boolean } {
	if (since === undefined) return { cursor: encode({ ws, v: version, seen: [] }), list: [], more: false };
	const at = decode(since, what);
	// Another workspace's: the default Flux is another now. From the present.
	if (at.ws !== ws) return { cursor: encode({ ws, v: version, seen: [] }), list: [], more: false };
	const seen = new Set(at.seen);
	const fresh = arrivals.list.filter((a) => a.v > at.v && !seen.has(a.id)).sort((a, b) => a.v - b.v);
	const passed = fresh.slice(0, page);
	const list = passed.map(make).filter((e): e is E => e !== null);
	// Given up to the copy's version, or, a page cut short, to just under its
	// last's, that one and any of the same version noted as seen.
	const last = passed[passed.length - 1];
	const more = fresh.length > page;
	const upTo = Math.max(at.v, more && last ? Math.min(version, last.v - 1) : version);
	const past = new Set<string>();
	for (const id of at.seen) if ((arrivals.version(id) ?? -Infinity) > upTo) past.add(id);
	for (const a of passed) if (a.v > upTo) past.add(a.id);
	return { cursor: encode({ ws, v: upTo, seen: [...past] }), list, more };
}
