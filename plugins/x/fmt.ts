// Numbers and times as the page shows them, times on the user's clock and
// in their zone (zone.ts).
import { at, dayStart, local, mine } from "./zone";

/** 2418 → "2,418". */
export function commas(n: number): string {
	const neg = n < 0;
	const s = String(Math.round(Math.abs(n)));
	return (neg ? "−" : "") + s.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}

/** 31400 → "31K", 1400 → "1.4K", 999 → "999". */
export function compact(n: number): string {
	const a = Math.abs(n);
	const one = (v: number, unit: string) => (v >= 100 ? String(Math.round(v)) : String(Math.round(v * 10) / 10)) + unit;
	if (a >= 1e9) return one(n / 1e9, "B");
	if (a >= 1e6) return one(n / 1e6, "M");
	if (a >= 1e4) return Math.round(n / 1e3) + "K";
	if (a >= 1e3) return one(n / 1e3, "K");
	return String(Math.round(n));
}

/** +142, −3, or "" for none. */
export const signed = (n: number) => (n > 0 ? `+${commas(n)}` : n < 0 ? commas(n) : "");

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const LONG_MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const LONG_DAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
const pad = (n: number) => String(n).padStart(2, "0");

/** "41m", "2h", "3d", "Dec 4": how long ago, short. */
export function ago(iso: string, now = Date.now()): string {
	const t = Date.parse(iso);
	if (isNaN(t)) return "";
	const s = Math.max(0, (now - t) / 1000);
	if (s < 60) return "now";
	if (s < 3600) return `${Math.floor(s / 60)}m`;
	if (s < 86400) return `${Math.floor(s / 3600)}h`;
	if (s < 7 * 86400) return `${Math.floor(s / 86400)}d`;
	return day(iso);
}

/** "41m ago", "just now", "on Dec 4": ago, in a sentence. */
export function agoText(iso: string, now = Date.now()): string {
	const a = ago(iso, now);
	if (!a) return "";
	if (a === "now") return "just now";
	return /^\d/.test(a) ? `${a} ago` : `on ${a}`;
}

/** "Dec 4", the user's day; a day alone ("2026-12-04") is that day. */
export const day = (iso: string) => {
	const d = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
	if (d) return `${MONTHS[Number(d[2]) - 1]} ${Number(d[3])}`;
	const t = Date.parse(iso);
	return isNaN(t) ? "" : monthDay(t);
};

/** "3:00 PM", or "15:00" where Swarm's Time format is 24-hour. */
export function clock(iso: string | number): string {
	const t = typeof iso === "number" ? iso : Date.parse(iso);
	if (isNaN(t)) return "";
	const { hour, minute } = local(t);
	return mine.h24 ? `${pad(hour)}:${pad(minute)}` : `${hour % 12 || 12}:${pad(minute)} ${hour < 12 ? "AM" : "PM"}`;
}

/** An hour of the day: 15 → "3 PM", or "15:00". */
export const hourText = (h: number) => (mine.h24 ? `${pad(h)}:00` : `${h % 12 || 12} ${h < 12 ? "AM" : "PM"}`);

/** "Today 3:00 PM", "Tomorrow 9:00 AM", "Thu 10:00 AM", "Dec 30, 10:00 AM": when something's planned. */
export function when(iso: string, now = Date.now()): string {
	const at = Date.parse(iso);
	if (isNaN(at)) return "";
	const days = Math.round((dayStart(at) - dayStart(now)) / 86400_000);
	const t = clock(at);
	if (days === 0) return `Today ${t}`;
	if (days === 1) return `Tomorrow ${t}`;
	if (days === -1) return `Yesterday ${t}`;
	if (days > 1 && days < 7) return `${weekday(at)} ${t}`;
	return `${monthDay(at)}, ${t}`;
}

export const weekday = (t: number) => DAYS[local(t).weekday]!;
export const monthDay = (t: number) => {
	const l = local(t);
	return `${MONTHS[l.month - 1]} ${l.day}`;
};

/** Times as they may be typed, for a hint. */
export const examples = () => (mine.h24 ? "15:00, tomorrow 9:00, Dec 30 15:00" : "3 PM, tomorrow 9:30 AM, Dec 30 3 PM");

/**
 * A date and time as typed, in the user's zone ("3pm", "15:00", "tomorrow
 * 9:30 AM", "thu 10am", "Dec 30, 3 PM", "2026-12-30 15:00"), or an RFC 3339
 * time with its zone → ISO, or "" when it isn't one. A time alone that's
 * gone today is tomorrow's.
 */
export function parseWhen(text: string, now = Date.now()): string {
	const t = text.trim().toLowerCase();
	if (/^\d{4}-\d{2}-\d{2}t.*(z|[+-]\d{2}:?\d{2})$/.test(t)) return isNaN(Date.parse(text.trim())) ? "" : new Date(text.trim()).toISOString();
	const m = /^(?:(.*?)(?:,\s*|\s+|t|\s+at\s+))??(\d{1,2})(?::(\d{2}))?(?::\d{2})?\s*(am|pm)?$/.exec(t);
	// A number alone ("15", "dec 30") is no time of day.
	if (!m || (m[3] === undefined && !m[4])) return "";
	let hour = Number(m[2]);
	const minute = Number(m[3] ?? 0);
	if (minute > 59 || (m[4] ? hour < 1 || hour > 12 : hour > 23)) return "";
	if (m[4]) hour = (hour % 12) + (m[4] === "pm" ? 12 : 0);
	const today = local(now);
	const on = (m[1] ?? "").trim().replace(/,$/, "");
	const iso = (y: number, mo: number, d: number) => new Date(at(y, mo, d, hour, minute)).toISOString();
	if (!on) {
		const a = iso(today.year, today.month, today.day);
		return Date.parse(a) < now ? iso(today.year, today.month, today.day + 1) : a;
	}
	if (on === "today") return iso(today.year, today.month, today.day);
	if (on === "tomorrow") return iso(today.year, today.month, today.day + 1);
	const wd = DAYS.findIndex((d) => on.slice(0, 3) === d.toLowerCase() && LONG_DAYS[DAYS.indexOf(d)]!.startsWith(on));
	if (wd >= 0) {
		const a = iso(today.year, today.month, today.day + ((wd - today.weekday + 7) % 7));
		return Date.parse(a) < now ? iso(today.year, today.month, today.day + ((wd - today.weekday + 7) % 7 || 7)) : a;
	}
	const real = (y: number, mo: number, d: number) => mo >= 1 && mo <= 12 && d >= 1 && d <= new Date(Date.UTC(y, mo, 0)).getUTCDate();
	const ymd = /^(\d{4})-(\d{2})-(\d{2})$/.exec(on);
	if (ymd) return real(+ymd[1]!, +ymd[2]!, +ymd[3]!) ? iso(+ymd[1]!, +ymd[2]!, +ymd[3]!) : "";
	const md = /^([a-z]{3,9})\.? (\d{1,2})(?:,? (\d{4}))?$/.exec(on);
	const month = md ? LONG_MONTHS.findIndex((x) => x.startsWith(md[1]!)) + 1 : 0;
	if (!md || !month) return "";
	// Without its year, the nearest: a day long gone is next year's.
	let year = Number(md[3] ?? today.year);
	if (!md[3] && at(year, month, Number(md[2])) < now - 180 * 86400_000) year++;
	return real(year, month, Number(md[2])) ? iso(year, month, Number(md[2])) : "";
}

/** For a field: an ISO time as parseWhen reads it back, "Dec 30, 3:00 PM", its year where it isn't this one. */
export function fieldTime(iso: string, now = Date.now()): string {
	const t = Date.parse(iso);
	if (isNaN(t)) return "";
	const { year } = local(t);
	return `${monthDay(t)}, ${year === local(now).year ? "" : `${year}, `}${clock(t)}`;
}
