// The user's clock: their time zone, and whether they read 3:00 PM or
// 15:00. The computer Swarm runs on may be a server in another zone (UTC,
// most often), so nothing here reads Date's local hours. The zone is the
// one picked in the Playbook, else the one Swarm says the user's window is
// in (Prefs.timeZone, from the Swarm after 0.12), else this computer's.
// It asks nothing of Swarm itself (clock.ts does).

export interface Mine {
	/** The zone picked in the Playbook, "" for none. */
	picked: string;
	/** The one the user's window is in, "" where Swarm doesn't say. */
	window: string;
	/** Times as 15:00. */
	h24: boolean;
}

export let mine: Mine = { picked: "", window: "", h24: false };
/** Keeps the user's clock in a tracked store, so that what shows a time is drawn again as it changes. */
export const track = (m: Mine) => void (mine = m);

/** The user's zone; "" for this computer's, which it may not be able to name (Windows). */
const zone = () => mine.picked || mine.window;
/** Whether the computer's own clock is UTC, now and in summer. */
const serverUTC = () => [0, 6].every((m) => new Date(2026, m, 1).getTimezoneOffset() === 0);
/** Whether the zone is the user's, as far as is known: a server's UTC is nobody's. */
export const zoneKnown = () => !!zone() || !serverUTC();
/** The zone by its full name, "America/New_York". */
export function zoneName(): string {
	const own = Intl.DateTimeFormat().resolvedOptions().timeZone;
	return zone() || (own !== "UTC" || serverUTC() ? own : "this computer's time zone");
}

export interface Local {
	year: number;
	/** 1 to 12. */
	month: number;
	day: number;
	hour: number;
	minute: number;
	/** 0 for Sunday. */
	weekday: number;
}

const formats = new Map<string, Intl.DateTimeFormat>();
function format(tz: string): Intl.DateTimeFormat {
	let f = formats.get(tz);
	if (!f) formats.set(tz, (f = new Intl.DateTimeFormat("en-US", { ...(tz ? { timeZone: tz } : {}), hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", second: "numeric" })));
	return f;
}

/** The wall clock at a time, in the user's zone. */
export function local(t: number | Date, tz = zone()): Local {
	const v: Record<string, number> = {};
	for (const p of format(tz).formatToParts(new Date(t))) v[p.type] = Number(p.value);
	return { year: v.year!, month: v.month!, day: v.day!, hour: v.hour!, minute: v.minute!, weekday: new Date(Date.UTC(v.year!, v.month! - 1, v.day!)).getUTCDay() };
}

/** The time of a wall clock in the user's zone; a day or an hour past its end runs on. An hour the clocks skip is the one after. */
export function at(year: number, month: number, day: number, hour = 0, minute = 0, tz = zone()): number {
	const want = Date.UTC(year, month - 1, day, hour, minute);
	const off = (t: number) => {
		const l = local(t, tz);
		return Date.UTC(l.year, l.month - 1, l.day, l.hour, l.minute) - Math.floor(t / 60_000) * 60_000;
	};
	const before = want - off(want - 86400_000);
	if (off(before) === off(want - 86400_000)) return before;
	const after = want - off(want + 86400_000);
	return off(after) === off(want + 86400_000) ? after : before;
}

/** The start of the user's day, days from the one t is in. */
export function dayStart(t: number | Date, days = 0): number {
	const l = local(t);
	return at(l.year, l.month, l.day + days);
}

/** The user's day at a time, "2026-12-23". */
export function dayKey(t: number | Date = Date.now()): string {
	const l = local(t);
	return `${l.year}-${String(l.month).padStart(2, "0")}-${String(l.day).padStart(2, "0")}`;
}

// ---- Choosing one ----

const all = Intl.supportedValuesOf("timeZone");

/** "new york", "America/New_York" → "America/New_York"; "" for none. */
export function zoneOf(text: string): string {
	const t = text.trim().toLowerCase().replace(/ /g, "_");
	if (!t) return "";
	if (t === "utc" || t === "gmt") return "UTC";
	const found = all.find((z) => z.toLowerCase() === t) ?? all.find((z) => z.toLowerCase().endsWith("/" + t));
	if (found) return found;
	// Another name of a zone's ("Asia/Calcutta"), or none's.
	try {
		return t.includes("/") ? new Intl.DateTimeFormat("en-US", { timeZone: text.trim() }).resolvedOptions().timeZone : "";
	} catch {
		return "";
	}
}

/** Zones whose name has what's typed. */
export const zonesLike = (q: string, max = 12) => all.filter((z) => z.toLowerCase().includes(q.trim().toLowerCase().replace(/ /g, "_"))).slice(0, max);

/** "America/New_York" → "New York". */
export const zoneCity = (z = zoneName()) => (/^(Etc\/)?(UTC|GMT|UCT)$/.test(z) ? "UTC" : z.split("/").pop()!.replace(/_/g, " "));
