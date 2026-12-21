// Numbers and times as the page shows them. Plugins have no Intl, so these
// are by hand.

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
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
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

/** "Dec 4". */
export const day = (iso: string) => {
	const d = new Date(iso);
	return isNaN(d.getTime()) ? "" : `${MONTHS[d.getMonth()]} ${d.getDate()}`;
};

/** "15:00", local. */
export const clock = (iso: string) => {
	const d = new Date(iso);
	return isNaN(d.getTime()) ? "" : `${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

/** "Today 15:00", "Tomorrow 9:00", "Thu 10:00", "Dec 30 10:00": when something's planned. */
export function when(iso: string, now = new Date()): string {
	const d = new Date(iso);
	if (isNaN(d.getTime())) return "";
	const start = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
	const days = Math.round((start(d) - start(now)) / 86400_000);
	const t = clock(iso);
	if (days === 0) return `Today ${t}`;
	if (days === 1) return `Tomorrow ${t}`;
	if (days === -1) return `Yesterday ${t}`;
	if (days > 1 && days < 7) return `${DAYS[d.getDay()]} ${t}`;
	return `${day(iso)} ${t}`;
}

export const weekday = (d: Date) => DAYS[d.getDay()]!;
export const monthDay = (d: Date) => `${MONTHS[d.getMonth()]} ${d.getDate()}`;

/** A local date and time as the user typed it ("2026-12-22 15:00", "15:00", "tomorrow 9:00", an RFC 3339 time) → ISO, or "" when it isn't one. */
export function parseWhen(text: string, now = new Date()): string {
	const t = text.trim().toLowerCase();
	if (!t) return "";
	if (/^\d{4}-\d{2}-\d{2}t/.test(t) && !isNaN(Date.parse(text))) return new Date(text).toISOString();
	const m = /^(?:(today|tomorrow)|(\d{4})-(\d{2})-(\d{2}))?[ t]*(\d{1,2}):(\d{2})$/.exec(t);
	if (!m) return "";
	const d = new Date(now);
	if (m[2]) d.setFullYear(Number(m[2]), Number(m[3]) - 1, Number(m[4]));
	else if (m[1] === "tomorrow") d.setDate(d.getDate() + 1);
	d.setHours(Number(m[5]), Number(m[6]), 0, 0);
	if (!m[1] && !m[2] && d.getTime() < now.getTime()) d.setDate(d.getDate() + 1);
	return isNaN(d.getTime()) ? "" : d.toISOString();
}

/** For a field: an ISO time as "2026-12-22 15:00", local. */
export function fieldTime(iso: string): string {
	const d = new Date(iso);
	if (isNaN(d.getTime())) return "";
	return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
