// The datacenter's backup schedules (Proxmox's backup jobs): when each
// runs, which guests, where to, how many it keeps, and whether it's on;
// what's worked out of them in words; a job made, changed, deleted, or
// run now as Proxmox's own Run now does (vzdump on each node with its
// guests, with the job's options); and the guests no job backs up.
import * as api from "./pve";
import type { Conn, Form, Guest, Resource } from "./pve";

const enc = encodeURIComponent;
const req = api.req;

/** A backup job, as /cluster/backup lists it. */
export interface Job {
	id: string;
	type?: string;
	/** A calendar event: 02:00, sun 01:00, mon..fri 21:00. */
	schedule?: string;
	/** 0 when off; on when it's not there. */
	enabled?: number;
	storage?: string;
	mode?: string;
	/** The guests it backs up, 100,101; or all of them (all), but those in exclude; or a pool's. */
	vmid?: string;
	all?: number;
	exclude?: string;
	pool?: string;
	/** Only the guests of this node. */
	node?: string;
	compress?: string;
	/** keep-last=3,keep-daily=7, or the same as an object. */
	"prune-backups"?: string | Record<string, string | number>;
	"notes-template"?: string;
	comment?: string;
	"next-run"?: number;
	[key: string]: unknown;
}

export const jobs = (c: Conn) => req<Job[]>(c, "GET", "/cluster/backup");
export const addJob = (c: Conn, form: Form) => req<null>(c, "POST", "/cluster/backup", form);
export const setJob = (c: Conn, id: string, form: Form) => req<null>(c, "PUT", `/cluster/backup/${enc(id)}`, form);
export const enableJob = (c: Conn, id: string, on: boolean) => setJob(c, id, { enabled: on ? 1 : 0 });
export const deleteJob = (c: Conn, id: string) => req<null>(c, "DELETE", `/cluster/backup/${enc(id)}`);
/** The guests no job backs up. */
export const notBackedUp = (c: Conn) => req<{ vmid: number | string; name?: string; type?: string }[]>(c, "GET", "/cluster/backup-info/not-backed-up");

export const jobOn = (j: Job) => j.enabled === undefined || Number(j.enabled) !== 0;

// ---- When, in words ----

const DAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] as const;
export type Day = (typeof DAYS)[number];
export const DAY_NAMES: Record<Day, string> = { mon: "Monday", tue: "Tuesday", wed: "Wednesday", thu: "Thursday", fri: "Friday", sat: "Saturday", sun: "Sunday" };
const two = (n: number) => String(n).padStart(2, "0");
const and = (xs: string[]) => (xs.length <= 1 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);

/** The days a calendar event's weekdays name (mon..fri, sat,sun), Monday first; none where it isn't one. */
function daysOf(spec: string): Day[] | undefined {
	const out = new Set<number>();
	for (const part of spec.split(",")) {
		const [a, b] = part.split("..") as [string, string | undefined];
		const i = DAYS.indexOf(a.slice(0, 3) as Day);
		const j = b === undefined ? i : DAYS.indexOf(b.slice(0, 3) as Day);
		if (i < 0 || j < 0) return undefined;
		for (let k = i; ; k = (k + 1) % 7) {
			out.add(k);
			if (k === j) break;
		}
	}
	return [...out].sort().map((k) => DAYS[k]!);
}

function daysWords(days: Day[]): string {
	if (days.length === 7) return "";
	if (days.join() === "mon,tue,wed,thu,fri") return "Weekdays";
	if (days.join() === "sat,sun") return "Weekends";
	return and(days.map((d) => `${DAY_NAMES[d]}s`));
}

const num = (s: string) => (/^\d{1,2}$/.test(s) ? Number(s) : undefined);
const step = (s: string) => /^(?:\*|0)\/(\d+)$/.exec(s)?.[1];

// A calendar event's time (02:00, 2,14:00, *:30, */6:00, */15), in words
// that follow its days; none where it's another.
function timeWords(spec: string): { at?: string; every?: string } | undefined {
	if (!spec.includes(":")) {
		// Minutes alone: */15 is every 15 minutes.
		const n = step(spec);
		return n ? { every: `every ${n} minutes` } : undefined;
	}
	const [h, m, s] = spec.split(":") as [string, string, string | undefined];
	if (s !== undefined && Number(s) !== 0) return undefined;
	const min = num(m);
	if (h === "*") {
		if (min !== undefined) return { every: min ? `every hour at :${two(min)}` : "every hour" };
		const n = step(m);
		return n ? { every: `every ${n} minutes` } : undefined;
	}
	if (min === undefined) return undefined;
	const n = step(h);
	if (n) return { every: `every ${n} hours${min ? ` at :${two(min)}` : ""}` };
	const hours = h.split(",").map(num);
	if (hours.some((x) => x === undefined || x > 23)) return undefined;
	return { at: `at ${and(hours.map((x) => `${two(x!)}:${two(min)}`))}` };
}

const NAMED: Record<string, string> = {
	minutely: "Every minute",
	hourly: "Every hour",
	daily: "Every day at 00:00",
	weekly: "Mondays at 00:00",
	monthly: "The 1st of each month at 00:00",
	yearly: "Each 1 January at 00:00",
	annually: "Each 1 January at 00:00",
	quarterly: "The first day of each quarter at 00:00",
	semiannually: "Each 1 January and 1 July at 00:00",
};

/**
 * A schedule in words: Every day at 02:00, Sundays at 01:00, Weekdays at
 * 21:00, Every 6 hours. A calendar event of another form (a date, seconds)
 * is given as it is.
 */
export function scheduleWords(raw: string | undefined): string {
	const s = (raw ?? "").trim().toLowerCase().replace(/\s+/g, " ");
	if (!s) return "No schedule";
	if (NAMED[s]) return NAMED[s]!;
	let days: Day[] | undefined;
	let time: ReturnType<typeof timeWords> = { at: "at 00:00" };
	for (const part of s.split(" ")) {
		if (/^[a-z]/.test(part)) {
			if (days) return raw!.trim();
			days = daysOf(part);
			if (!days) return raw!.trim();
		} else {
			time = timeWords(part);
			if (!time) return raw!.trim();
		}
	}
	const d = days ? daysWords(days) : "";
	if (time.every) return d ? `${d}, ${time.every}` : time.every.charAt(0).toUpperCase() + time.every.slice(1);
	return d ? `${d} ${time.at}` : `Every day ${time.at}`;
}

/** A schedule's words in a sentence's middle: every day at 02:00, but Sundays at 01:00, and a calendar event as it is. */
export function scheduleInSentence(raw: string | undefined): string {
	const w = scheduleWords(raw);
	return /^(Mon|Tues|Wednes|Thurs|Fri|Satur|Sun)days/.test(w) || w === raw?.trim() ? w : w.charAt(0).toLowerCase() + w.slice(1);
}

/** What the form starts with for a schedule: every day or one day a week at a time, or written as Proxmox takes it. */
export type Preset = { preset: "daily"; time: string } | { preset: "weekly"; day: Day; time: string } | { preset: "custom"; text: string };

export function presetOf(schedule: string | undefined): Preset {
	const s = (schedule ?? "").trim().toLowerCase();
	let m = /^(\d{1,2}):(\d{2})$/.exec(s);
	if (m && Number(m[1]) < 24) return { preset: "daily", time: `${two(Number(m[1]))}:${m[2]}` };
	m = /^(mon|tue|wed|thu|fri|sat|sun) (\d{1,2}):(\d{2})$/.exec(s);
	if (m && Number(m[2]) < 24) return { preset: "weekly", day: m[1] as Day, time: `${two(Number(m[2]))}:${m[3]}` };
	return { preset: "custom", text: schedule ?? "" };
}

export const timeOk = (t: string) => /^([01]?\d|2[0-3]):[0-5]\d$/.test(t.trim());

/** The calendar event a preset is. */
export function scheduleOf(p: { preset: "daily" | "weekly" | "custom"; day: Day; time: string; text: string }): string {
	if (p.preset === "custom") return p.text.trim();
	return p.preset === "weekly" ? `${p.day} ${p.time.trim()}` : p.time.trim();
}

// ---- How many it keeps ----

/** What a job keeps, by Proxmox's key (keep-last: 3); none, the storage's own. */
export type Keep = Record<string, number>;

export function parseKeep(p: unknown): Keep {
	const out: Keep = {};
	if (!p) return out;
	const pairs = typeof p === "string" ? p.split(",").map((x) => x.split("=") as [string, string | undefined]) : Object.entries(p as Record<string, unknown>).map(([k, v]) => [k, String(v)] as [string, string]);
	for (const [k, v] of pairs) if (/^keep-/.test(k.trim()) && Number(v) > 0) out[k.trim()] = Number(v);
	return out;
}

export const keepString = (k: Keep) => Object.entries(k).filter(([, v]) => v > 0).map(([key, v]) => `${key}=${v}`).join(",");

const KEEP_ORDER = ["keep-last", "keep-hourly", "keep-daily", "keep-weekly", "keep-monthly", "keep-yearly"];

/** How many it keeps, in words: the last 3, 7 daily and 4 weekly. */
export function keepWords(k: Keep): string {
	if (k["keep-all"]) return "Keeps them all";
	const parts = KEEP_ORDER.filter((key) => k[key]).map((key) => (key === "keep-last" ? `the last ${k[key]}` : `${k[key]} ${key.slice(5)}`));
	return parts.length ? `Keeps ${and(parts)}` : "Keeps what its storage says";
}

// ---- Which guests ----

const idsOf = (s: string | undefined) => (s ?? "").split(/[,\s]+/).filter(Boolean).map(Number).filter((n) => !isNaN(n));

/** The guests a job backs up, of those the token sees. */
export function coveredBy(j: Job, list: Resource[]): Guest[] {
	const gs = list.filter(api.isGuest);
	let out: Guest[];
	if (Number(j.all) === 1) {
		const ex = new Set(idsOf(j.exclude));
		out = gs.filter((g) => !ex.has(g.vmid));
	} else if (j.pool) out = gs.filter((g) => g.pool === j.pool);
	else {
		const ids = new Set(idsOf(j.vmid));
		out = gs.filter((g) => ids.has(g.vmid));
	}
	return j.node ? out.filter((g) => g.node === j.node) : out;
}

/** Which guests, in words: All, All but db, web, db and 3 more, the pool's. */
export function guestsWords(j: Job, list: Resource[]): string {
	const gs = list.filter(api.isGuest);
	const name = (id: number) => {
		const g = gs.find((x) => x.vmid === id);
		return g ? api.guestName(g) : String(id);
	};
	const few = (ids: number[]) => (ids.length > 4 ? `${ids.slice(0, 3).map(name).join(", ")} and ${ids.length - 3} more` : and(ids.map(name)));
	const on = j.node ? ` on ${j.node}` : "";
	if (Number(j.all) === 1) return (idsOf(j.exclude).length ? `All but ${few(idsOf(j.exclude))}` : "All guests") + on;
	if (j.pool) return `Pool ${j.pool}${on}`;
	const ids = idsOf(j.vmid);
	return ids.length ? few(ids) + on : "No guests";
}

export const modeWords = (m: string | undefined) => (m === "stop" ? "Stop" : m === "suspend" ? "Suspend" : "Snapshot");

// ---- Made and changed ----

/** A job as its form has it. */
export interface Draft {
	schedule: string;
	storage: string;
	mode: api.BackupMode;
	/** All guests, those picked, or the pool it had (kept as it was). */
	which: "all" | "some" | "pool";
	vmids: number[];
	keep: { last: number; daily: number; weekly: number; monthly: number };
	notes: string;
	comment: string;
	enabled: boolean;
}

export function draftOf(j?: Job): Draft {
	const k = parseKeep(j?.["prune-backups"]);
	return {
		schedule: j?.schedule ?? "02:00",
		storage: j?.storage ?? "",
		mode: (j?.mode as api.BackupMode | undefined) ?? "snapshot",
		which: !j || Number(j.all) === 1 ? "all" : j.pool ? "pool" : "some",
		vmids: idsOf(j?.vmid),
		keep: { last: k["keep-last"] ?? 0, daily: k["keep-daily"] ?? 0, weekly: k["keep-weekly"] ?? 0, monthly: k["keep-monthly"] ?? 0 },
		notes: j ? (j["notes-template"] ?? "") : "{{guestname}}",
		comment: j?.comment ?? "",
		enabled: j ? jobOn(j) : true,
	};
}

/** Why a draft can't be saved, or "". */
export function draftProblem(d: Draft): string {
	if (!d.schedule.trim()) return "Say when it runs.";
	if (!d.storage) return "Choose where its backups go.";
	if (d.which === "some" && !d.vmids.length) return "Choose the guests it backs up.";
	return "";
}

/**
 * The form that makes a job of a draft, or changes was to it: what it
 * no longer has is deleted, and what the form doesn't show (another
 * retention, its notifications, its compression) is left as it was. A
 * new one to anything but a Proxmox Backup Server is compressed with
 * zstd, as Proxmox's own form does.
 */
export function jobForm(d: Draft, was: Job | undefined, pbs: boolean): Form {
	const keep = parseKeep(was?.["prune-backups"]);
	const set = (key: string, n: number) => (n > 0 ? (keep[key] = Math.floor(n)) : delete keep[key]);
	set("keep-last", d.keep.last);
	set("keep-daily", d.keep.daily);
	set("keep-weekly", d.keep.weekly);
	set("keep-monthly", d.keep.monthly);
	const prune = keepString(keep);
	const form: Form = {
		schedule: d.schedule.trim(),
		storage: d.storage,
		mode: d.mode,
		enabled: d.enabled ? 1 : 0,
		"prune-backups": prune || undefined,
		"notes-template": d.notes.trim() || undefined,
		comment: d.comment.trim() || undefined,
	};
	if (d.which === "all") form.all = 1;
	if (d.which === "some") form.vmid = d.vmids.join(",");
	if (!was) {
		if (!pbs) form.compress = "zstd";
		return form;
	}
	const del: string[] = [];
	const had = (k: string) => was[k] !== undefined && was[k] !== "";
	if (d.which === "all") del.push(...["vmid", "pool"].filter(had));
	if (d.which === "some") del.push(...["all", "exclude", "pool"].filter(had));
	if (!prune && had("prune-backups")) del.push("prune-backups");
	if (!form["notes-template"] && had("notes-template")) del.push("notes-template");
	if (!form.comment && had("comment")) del.push("comment");
	if (del.length) form.delete = del.join(",");
	return form;
}

// ---- Run now ----

/** What's a job's but not vzdump's: when and whether it runs, and its words. */
const NOT_VZDUMP = new Set(["id", "type", "schedule", "enabled", "comment", "next-run", "repeat-missed", "starttime", "dow", "digest"]);

/** vzdump's form for a job: its options as they are, an object as Proxmox writes one (keep-last=3,keep-daily=7). */
export function vzdumpForm(j: Job): Form {
	const form: Form = {};
	for (const [k, v] of Object.entries(j)) {
		if (NOT_VZDUMP.has(k) || v === undefined || v === null || v === "") continue;
		form[k] = typeof v === "object" ? Object.entries(v as Record<string, unknown>).map(([a, b]) => `${a}=${b}`).join(",") : (v as string | number | boolean);
	}
	return form;
}

/** The online nodes with a guest the job backs up: where it runs now. */
export function runNodes(j: Job, list: Resource[]): string[] {
	const online = new Set(list.filter((r) => r.type === "node" && r.status === "online").map((r) => r.node!));
	return [...new Set(coveredBy(j, list).map((g) => g.node))].filter((n) => online.has(n)).sort();
}

/** Runs a job now: vzdump on each of its nodes, with its options. Each node's task. */
export async function runJob(c: Conn, j: Job, list: Resource[]): Promise<{ node: string; upid: string }[]> {
	const nodes = runNodes(j, list);
	if (!nodes.length) throw new api.PveError(coveredBy(j, list).length ? "No node with a guest it backs up is online." : "It backs up no guest this token sees.", 0);
	const form = vzdumpForm(j);
	return Promise.all(nodes.map(async (node) => ({ node, upid: await req<string>(c, "POST", `/nodes/${enc(node)}/vzdump`, form) })));
}
