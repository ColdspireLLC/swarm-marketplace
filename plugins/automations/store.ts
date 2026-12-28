// What Automations keeps: each automation and its runs, in the plugin's
// SQLite database, mirrored in tracked stores the page renders from. An
// automation's settings are one JSON column, so a field added later needs
// no migration; what the scheduler queries has columns of its own.
import { storage, ui } from "swarm";
import { heldForOK } from "./plan";
import type { Condition, On } from "./events";

export type Mode = "agent" | "script";
export type Interpreter = "sh" | "bash" | "node" | "python3";
export type RunStatus = "running" | "ok" | "failed" | "skipped";
export type Trigger = "schedule" | "retry" | "manual" | "event";

export interface Automation {
	id: string;
	name: string;
	project: string;
	mode: Mode;
	/** A 5-field cron in local time; or at, once. */
	cron?: string;
	at?: number;
	enabled: boolean;
	/** Agent mode's prompt; in script mode, what an agent is told along with the script's output, when it prints something (none: no agent). */
	prompt?: string;
	provider?: string;
	model?: string;
	effort?: string;
	approval?: string;
	worktree?: boolean;
	branch?: string;
	/** Re-prompt this thread rather than start one each run. */
	target?: string;
	script?: string;
	interpreter?: Interpreter;
	timeoutMs?: number;
	cwd?: string;
	/** Who made it: the user, or the agent of creator. */
	origin: "user" | "agent";
	creator?: string;
	/** Who last set what it does: "user", or an agent's thread, whose reach its runs are held to (runner's held). None on one from before this was kept: its maker. */
	setBy?: string;
	/** What sets it off instead of a schedule: a GitLab event, any service's webhook, or a Flux issue created or labelled. None: its schedule. */
	on?: On;
	/** GitLab's events it takes (pipeline, merge_request…), or Flux's (created, labelled); none, all of them. */
	events?: string[];
	/** Only when these all hold of an event. */
	conditions?: Condition[];
	/** Several within this long run once, with the latest; 0 or none, each runs. */
	coalesceMs?: number;
	/** What an event's sender proves itself with: GitLab's token, or the key a webhook's signature is made with. None for Flux's, which it asks for. */
	secret?: string;
	/** Held for the user's OK: an agent's automation from before setBy was kept, that tells a thread, runs a script, or whose project isn't on its creator's machine. It doesn't run until the user Edits and Saves it; an agent's edit doesn't release it (SWARM-540). */
	needsOK?: boolean;
	/** The next time it comes due, and when a failed run is tried again. */
	nextAt: number | null;
	retryAt: number | null;
	failures: number;
	lastError?: string;
	created: number;
	updated: number;
}

export interface Run {
	id: number;
	automation: string;
	trigger: Trigger;
	status: RunStatus;
	started: number;
	ended?: number;
	/** The thread it started or told. */
	thread?: string;
	/** Turns of its thread to let end before its own: one that ran as it was told. */
	skipTurns?: number;
	summary?: string;
	code?: number;
	stdout?: string;
	stderr?: string;
}

/** What came of an event sent to it: it ran, didn't match, came with others, was held, or was turned away. Waiting: within its window, to run with the latest. */
export type Outcome = "ran" | "filtered" | "coalesced" | "held" | "refused" | "waiting";

export interface Delivery {
	id: number;
	automation: string;
	at: number;
	outcome: Outcome;
	/** What it was, in a line: "CONDUISH-88 created, label bug". */
	title: string;
	/** What came of it, in a line: "No condition matched: label". */
	said: string;
	/** The run it started, and its thread. */
	run?: number;
	thread?: string;
	/** While it waits within its window: what the agent is to be told, so a restart still runs it. */
	prompt?: string;
}

/** The deliveries each automation keeps; older ones go. */
export const KEEP_DELIVERIES = 50;

/** The runs each automation keeps; older ones go. */
export const KEEP_RUNS = 50;
/** What a script's output keeps of each stream. */
export const OUTPUT_MAX = 64 * 1024;

export const automations = ui.store(new Map<string, Automation>());
/** Each automation's latest runs, newest first. */
export const runs = ui.store(new Map<string, Run[]>());
/** Each automation's latest deliveries, newest first. */
export const deliveries = ui.store(new Map<string, Delivery[]>());

const db = () => storage.database();

/** Told after each change to what's kept: the sidebar's rows follow it. */
export const listeners: Array<() => void> = [];
const changed = () => listeners.forEach((f) => f());

export async function load() {
	await db().migrate([
		`CREATE TABLE automations (id TEXT PRIMARY KEY, data TEXT NOT NULL)`,
		`CREATE TABLE runs (id INTEGER PRIMARY KEY AUTOINCREMENT, automation TEXT NOT NULL, status TEXT NOT NULL, started INTEGER NOT NULL, data TEXT NOT NULL)`,
		`CREATE INDEX runs_by_automation ON runs (automation, id)`,
		`CREATE TABLE deliveries (id INTEGER PRIMARY KEY AUTOINCREMENT, automation TEXT NOT NULL, data TEXT NOT NULL)`,
		`CREATE INDEX deliveries_by_automation ON deliveries (automation, id)`,
	]);
	automations.clear();
	runs.clear();
	deliveries.clear();
	for (const row of await db().all(`SELECT data FROM automations`)) {
		const a = JSON.parse(String(row.data)) as Automation;
		// A pre-setBy agent automation that tells or scripts is held for the
		// user's OK; the off-machine case is caught when it next comes due.
		if (heldForOK(a)) a.needsOK = true;
		automations.set(a.id, a);
	}
	for (const a of automations.values()) {
		const rows = await db().all(`SELECT id, data FROM runs WHERE automation = ? ORDER BY id DESC LIMIT ?`, [a.id, KEEP_RUNS]);
		runs.set(
			a.id,
			rows.map((r) => ({ ...(JSON.parse(String(r.data)) as Run), id: Number(r.id) })),
		);
		if (!a.on) continue;
		const ds = await db().all(`SELECT id, data FROM deliveries WHERE automation = ? ORDER BY id DESC LIMIT ?`, [a.id, KEEP_DELIVERIES]);
		deliveries.set(
			a.id,
			ds.map((r) => ({ ...(JSON.parse(String(r.data)) as Delivery), id: Number(r.id) })),
		);
	}
}

export async function addDelivery(d: Omit<Delivery, "id">): Promise<Delivery> {
	const res = await db().exec(`INSERT INTO deliveries (automation, data) VALUES (?, ?)`, [d.automation, JSON.stringify(d)]);
	const kept = { ...d, id: res.lastInsertId };
	// Newest first, by when each was taken: two at once may be written in either order.
	const list = [kept, ...(deliveries.get(d.automation) ?? [])].sort((x, y) => y.id - x.id);
	const gone = list.splice(KEEP_DELIVERIES);
	deliveries.set(d.automation, list);
	if (gone.length) await db().exec(`DELETE FROM deliveries WHERE automation = ? AND id <= ?`, [d.automation, gone[0]!.id]);
	return kept;
}

export async function updateDelivery(d: Delivery, change: Partial<Delivery>): Promise<Delivery> {
	const next: Delivery = { ...d, ...change };
	if (next.outcome !== "waiting") delete next.prompt;
	const list = deliveries.get(d.automation);
	if (list) deliveries.set(d.automation, list.map((x) => (x.id === d.id ? next : x)));
	await db().exec(`UPDATE deliveries SET data = ? WHERE id = ?`, [JSON.stringify(next), d.id]);
	return next;
}

export async function save(a: Automation) {
	automations.set(a.id, { ...a });
	changed();
	await db().exec(`INSERT INTO automations (id, data) VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET data = excluded.data`, [a.id, JSON.stringify(a)]);
}

export async function remove(id: string) {
	automations.delete(id);
	runs.delete(id);
	changed();
	await db().exec(`DELETE FROM automations WHERE id = ?`, [id]);
	await db().exec(`DELETE FROM runs WHERE automation = ?`, [id]);
	deliveries.delete(id);
	await db().exec(`DELETE FROM deliveries WHERE automation = ?`, [id]);
}

function clip(text: string | undefined): string | undefined {
	if (!text) return text;
	return text.length > OUTPUT_MAX ? text.slice(0, OUTPUT_MAX) + "\n… (cut short)" : text;
}

export async function addRun(r: Omit<Run, "id">): Promise<Run> {
	const data = { ...r, stdout: clip(r.stdout), stderr: clip(r.stderr) };
	const res = await db().exec(`INSERT INTO runs (automation, status, started, data) VALUES (?, ?, ?, ?)`, [r.automation, r.status, r.started, JSON.stringify(data)]);
	const run = { ...data, id: res.lastInsertId };
	const list = [run, ...(runs.get(r.automation) ?? [])];
	const gone = list.splice(KEEP_RUNS);
	runs.set(r.automation, list);
	changed();
	if (gone.length) await db().exec(`DELETE FROM runs WHERE automation = ? AND id <= ?`, [r.automation, gone[0]!.id]);
	return run;
}

export async function updateRun(run: Run, change: Partial<Run>) {
	const next: Run = { ...run, ...change, stdout: clip(change.stdout ?? run.stdout), stderr: clip(change.stderr ?? run.stderr) };
	const list = runs.get(run.automation);
	if (list) {
		const i = list.findIndex((x) => x.id === run.id);
		if (i >= 0) list[i] = next;
	}
	changed();
	await db().exec(`UPDATE runs SET status = ?, data = ? WHERE id = ?`, [next.status, JSON.stringify(next), run.id]);
	return next;
}

/** The run of a's still going, if any. */
export function activeRun(id: string): Run | undefined {
	return runs.get(id)?.find((r) => r.status === "running");
}

/** The running run that a thread's turn belongs to. */
export function runOnThread(thread: string): Run | undefined {
	for (const list of runs.values()) for (const r of list) if (r.status === "running" && r.thread === thread) return r;
	return undefined;
}

export function newId(): string {
	const chars = "abcdefghijkmnpqrstuvwxyz23456789";
	for (;;) {
		let s = "auto_";
		for (let i = 0; i < 6; i++) s += chars[Math.floor(Math.random() * chars.length)];
		if (!automations.has(s)) return s;
	}
}

/** An automation by id, or by name (case aside), or by a unique start of either. */
export function find(ref: string): Automation | undefined {
	const all = [...automations.values()];
	const r = ref.toLowerCase();
	return (
		automations.get(ref) ??
		all.find((a) => a.name.toLowerCase() === r) ??
		(() => {
			const hits = all.filter((a) => a.id.startsWith(ref) || a.name.toLowerCase().startsWith(r));
			return hits.length === 1 ? hits[0] : undefined;
		})()
	);
}
