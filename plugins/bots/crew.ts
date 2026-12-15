// What a bot's threads are doing: its own thread's state, and its crew,
// the threads whose parent is its thread (Swarm's family: the threads its
// agent started, and those the user gave it). Read from Swarm's Threads
// for the bot's project, again a moment after anything of theirs changes,
// and kept slim: what a row shows, never a reply or a timeline.
import { call, on, rpc, ui, type ThreadInfo } from "swarm";
import { bots, type Bot } from "./store";

export interface Member {
	id: string;
	title: string;
	status: string;
	/** What it waits for the user to do: "permission", "question" or "plan"; "" for nothing. */
	waiting: string;
	error?: string;
	archived: boolean;
	branch?: string;
	request?: string;
	requestState?: string;
	updated: string;
}

/** Each bot's crew, by its id: open ones first, newest first, and its last few archived. */
export const crew = ui.store(new Map<string, Member[]>(), { shallow: true });
/** Each bot's own thread, by the bot's id; missing while unread, null for a thread that's gone. */
export const own = ui.store(new Map<string, Member | null>(), { shallow: true });

/**
 * Whether the plugin is told of messages (its message hook, a grant of its
 * own the user may not have given): without it the bots aren't told who
 * they are. heard is set as the hook first runs; missing, once a bot's
 * thread took a turn past those it had when first read, with none heard.
 */
export const hook = ui.store({ heard: false, missing: false });
const turnsAtStart = new Map<string, number>();

/** Told after a read changed what a bot's threads are doing: the sidebar's rows and badges follow it. */
export const crewListeners: Array<() => void> = [];

/** The archived crew a bot's page shows, the newest. */
const KEEP_ARCHIVED = 8;

/** Which bot each thread we follow is of: its own thread, or one of its crew. */
const known = new Map<string, string>();

const slim = (t: ThreadInfo): Member => ({
	id: t.id,
	title: t.title || "Untitled",
	status: t.status,
	waiting: t.waiting ?? "",
	error: t.error || undefined,
	archived: !!t.archived,
	branch: t.branch || undefined,
	request: t.request || undefined,
	requestState: t.requestState || undefined,
	updated: t.updated,
});

const same = (a: Member[] | undefined, b: Member[]) => !!a && a.length === b.length && a.every((m, i) => JSON.stringify(m) === JSON.stringify(b[i]));

/** Reads each bot of project's threads again, and keeps what changed. */
async function read(project: string) {
	let list: ThreadInfo[];
	try {
		list = await call("Threads", { project });
	} catch (e) {
		console.error(`Bots: couldn't read ${project}'s threads: ${e instanceof Error ? e.message : e}`);
		return;
	}
	let moved = false;
	for (const b of bots.values()) {
		if (b.project !== project) continue;
		const mine = list.find((t) => t.id === b.thread);
		if (mine) {
			if (!turnsAtStart.has(mine.id)) turnsAtStart.set(mine.id, mine.turns);
			else if (!hook.heard && !hook.missing && mine.turns > turnsAtStart.get(mine.id)!) hook.missing = true;
		}
		const m = mine ? slim(mine) : null;
		if (JSON.stringify(own.get(b.id)) !== JSON.stringify(m)) ((moved = true), own.set(b.id, m));
		known.set(b.thread, b.id);
		const members = list.filter((t) => t.parent === b.thread);
		const open = members.filter((t) => !t.archived).sort((x, y) => y.created.localeCompare(x.created));
		const done = members.filter((t) => t.archived).sort((x, y) => (y.archivedAt ?? y.updated).localeCompare(x.archivedAt ?? x.updated)).slice(0, KEEP_ARCHIVED);
		const next = [...open, ...done].map(slim);
		for (const m of next) known.set(m.id, b.id);
		if (!same(crew.get(b.id), next)) ((moved = true), crew.set(b.id, next));
	}
	if (moved) crewListeners.forEach((f) => f());
}

const due = new Map<string, number>();
/** Reads project's threads again in a moment: what changes together is read once. */
export function refreshProject(project: string, wait = 400) {
	if (!project || due.has(project)) return;
	due.set(
		project,
		setTimeout(() => {
			due.delete(project);
			void read(project);
		}, wait),
	);
}

export function refreshBot(b: Bot, wait = 400) {
	refreshProject(b.project, wait);
}

export function refreshAll(wait = 0) {
	for (const p of new Set([...bots.values()].map((b) => b.project))) refreshProject(p, wait);
}

/** Reads now, for a command that answers with what's there. */
export async function readNow(b: Bot) {
	const t = due.get(b.project);
	if (t !== undefined) (clearTimeout(t), due.delete(b.project));
	await read(b.project);
}

/** The bot a thread we follow belongs to, its own or of its crew. */
export const botIdOf = (thread: string) => known.get(thread);

/** A thread a bot of ours changed, or may have: read its bot's project again. */
export function touched(thread: string | undefined) {
	if (!thread) return;
	const id = known.get(thread);
	const b = id ? bots.get(id) : undefined;
	if (b) refreshBot(b);
}

/** Forgets what a deleted bot had. */
export function forget(b: Bot) {
	crew.delete(b.id);
	own.delete(b.id);
	wakes.delete(b.id);
	wakesAsked.delete(b.id);
	for (const [t, id] of known) if (id === b.id) known.delete(t);
}

/** Follows the threads as they change: theirs as they go, and new ones whose parent is a bot's thread. */
export function follow() {
	on("live", ({ thread }) => touched(thread));
	on("attention", ({ thread }) => touched(thread));
	on("event", (e) => {
		if (!e.thread) return;
		if (e.type === "thread.created" || e.type === "thread.forked") {
			touched(e.data.Thread?.parent);
			return;
		}
		if (e.type === "thread.parent") {
			// Given to a bot or taken from one: the bot it went to, and the one it left.
			touched(e.thread);
			touched(e.data.Parent);
			return;
		}
		if (e.type === "thread.deleted") {
			touched(e.thread);
			known.delete(e.thread);
			return;
		}
		switch (e.type) {
			case "thread.archived":
			case "thread.unarchived":
			case "thread.renamed":
			case "thread.titled":
			case "thread.pr":
			case "thread.request":
			case "thread.requestRead":
			case "thread.branch":
				touched(e.thread);
		}
	});
}

/** What a member is doing, in a word or two, and the tone it's shown in. */
export function standing(m: Member): { label: string; tone: "accent" | "amber" | "red" | "green" | "muted" } {
	if (m.archived) return { label: m.requestState === "merged" ? "Merged" : "Done", tone: "muted" };
	if (m.waiting || m.status === "waiting") return { label: m.waiting === "question" ? "Has a question" : m.waiting === "plan" ? "Plan to approve" : "Needs permission", tone: "amber" };
	if (m.status === "error") return { label: "Failed", tone: "red" };
	if (m.status === "starting" || m.status === "running") return { label: "Working", tone: "accent" };
	if (m.requestState === "merged") return { label: "Merged", tone: "green" };
	if (m.request) return { label: "Request open", tone: "green" };
	return { label: "Idle", tone: "muted" };
}

/** Whether a member needs the user: it waits on them, or failed. */
export const needsYou = (m: Member) => !m.archived && (!!m.waiting || m.status === "waiting" || m.status === "error");

/** What wakes a bot, as Automations lists the automations that re-prompt its thread; null where Automations can't say (not installed, or one before it could). */
export interface Wake {
	id: string;
	name: string;
	schedule: string;
	state: string;
	nextAt: number | null;
	href: string;
}
export const wakes = ui.store(new Map<string, Wake[] | null>(), { shallow: true });
const wakesAsked = new Map<string, number>();
/** Asks Automations what wakes b, at most once a minute unless forced. */
export async function learnWakes(b: Bot, force = false) {
	if (!force && Date.now() - (wakesAsked.get(b.id) ?? 0) < 60_000) return;
	wakesAsked.set(b.id, Date.now());
	try {
		const list = (await rpc.call("automations", "list", { target: b.thread })) as Wake[];
		const next = Array.isArray(list) ? list : null;
		if (JSON.stringify(wakes.get(b.id)) !== JSON.stringify(next)) wakes.set(b.id, next);
	} catch {
		if (wakes.get(b.id) !== null) wakes.set(b.id, null);
	}
}

/** The next time something wakes b on a schedule, if Automations has said. */
export function nextWake(b: Bot): number | null {
	const at = (wakes.get(b.id) ?? []).filter((w) => w.state !== "paused" && w.nextAt).map((w) => w.nextAt!);
	return at.length ? Math.min(...at) : null;
}

/** A request's short name from its address: !418 for GitLab's, #418 for GitHub's and others'. */
export function requestName(url: string): string {
	const n = /(merge_requests|pull|pulls)\/(\d+)/.exec(url);
	if (!n) return "Its request";
	return (n[1] === "merge_requests" ? "!" : "#") + n[2];
}

/** Whether a member has a request open: what's left of it is the user's merge. */
export const requestOpen = (m: Member) => !!m.request && m.requestState !== "merged" && m.requestState !== "closed";
