// What a bot's threads are doing: its own thread's state, and its crew,
// the threads whose parent is its thread (Swarm's family: the threads its
// agent started, and those the user gave it). Read from Swarm's Threads
// for the bot's project, again a moment after anything of theirs changes,
// and kept slim: what a row shows, never a reply or a timeline.
import { dayTime, summary } from "./text";
import { call, on, ui, type ThreadInfo } from "swarm";
import { bots, type Bot } from "./store";

export interface Member {
	id: string;
	title: string;
	status: string;
	/** What it waits for the user to do: "permission", "question" or "plan"; "" for nothing. */
	waiting: string;
	/** Its turn ended, but it waits on what it started (tasks it awaits, threads that report to it): still at work (SWARM-506). */
	waits?: boolean;
	/** Its agent, model and approval as its thread has them now: switched in its composer since it started, they're these. */
	provider?: string;
	model?: string;
	approval?: string;
	error?: string;
	/** When it carries on by itself, stopped at a usage limit or by its agent's service, in ms: nothing for the user to do meanwhile. */
	resumes?: number;
	archived: boolean;
	branch?: string;
	request?: string;
	requestState?: string;
	updated: string;
	/** What its agent said last, its first sentence: a Bud's own thread's alone. */
	said?: string;
	/** When it was made: which of its Bud's answers started it (ui/look.tsx). */
	created: string;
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

/** Told a request of a bot's crew merged, by the bot's id. */
export const mergeListeners: Array<(bot: string, member: Member) => void> = [];

/** Told after a read changed what a bot's threads are doing: the sidebar's rows and badges follow it. */
export const crewListeners: Array<() => void> = [];

/** The archived crew a bot's page shows, the newest. */
const KEEP_ARCHIVED = 8;

/** Which bot each thread we follow is of: its own thread, or one of its crew. */
const known = new Map<string, string>();

/** When each bot's own thread's status last changed as heard here, by the bot's id. */
export const ownMovedAt = new Map<string, number>();

/** What Swarm told live last, by thread, numbered as it came (heard): a read begun before it doesn't undo it. */
const told = new Map<string, number>();
let tells = 0;

const slim = (t: ThreadInfo): Member => ({
	id: t.id,
	title: t.title || "Untitled",
	status: t.status,
	waiting: t.waiting ?? "",
	// Swarm 0.12's (SWARM-506), which older types don't name yet.
	waits: (t as ThreadInfo & { waits?: boolean }).waits || undefined,
	provider: t.provider || undefined,
	model: t.model || undefined,
	approval: t.approval || undefined,
	error: t.error || undefined,
	resumes: (t.resumes && Date.parse(t.resumes) > 0 && Date.parse(t.resumes)) || undefined,
	archived: !!t.archived,
	branch: t.branch || undefined,
	request: t.request || undefined,
	requestState: t.requestState || undefined,
	updated: t.updated,
	created: t.created,
});

// Each Bud's last reply as read, and its first sentence: made again only as it says something else.
const words = new Map<string, { reply: string; said: string }>();
function saidLast(t: ThreadInfo): string | undefined {
	const reply = t.lastReply ?? "";
	const had = words.get(t.id);
	if (had?.reply === reply) return had.said || undefined;
	const said = summary(reply).title;
	words.set(t.id, { reply, said });
	return said || undefined;
}

const same = (a: Member[] | undefined, b: Member[]) => !!a && a.length === b.length && a.every((m, i) => JSON.stringify(m) === JSON.stringify(b[i]));

/**
 * Reads every bot's threads again, and keeps what changed: its own, in a
 * folder of its own, and its crew, in whichever projects they work in,
 * from one listing of the threads, the hidden ones with them.
 */
async function read() {
	const since = tells;
	let list: ThreadInfo[];
	try {
		list = await call("Threads", {});
	} catch (e) {
		console.error(`Buds: couldn't read the threads: ${e instanceof Error ? e.message : e}`);
		return;
	}
	const byId = new Map(list.map((t) => [t.id, t]));
	// What live told while the listing was on its way is newer than it.
	const newer = (m: Member, was: Member | null | undefined): Member =>
		was && (told.get(m.id) ?? 0) > since ? { ...m, status: was.status, waits: was.waits, waiting: was.waiting } : m;
	const kids = new Map<string, ThreadInfo[]>();
	for (const t of list)
		if (t.parent) {
			const k = kids.get(t.parent);
			if (k) k.push(t);
			else kids.set(t.parent, [t]);
		}
	let moved = false;
	for (const b of bots.values()) {
		if (!b.thread) continue;
		const mine = byId.get(b.thread);
		if (mine) {
			if (!turnsAtStart.has(mine.id)) turnsAtStart.set(mine.id, mine.turns);
			else if (!hook.heard && !hook.missing && mine.turns > turnsAtStart.get(mine.id)!) hook.missing = true;
		}
		const m = mine ? { ...newer(slim(mine), own.get(b.id)), said: saidLast(mine) } : null;
		if (JSON.stringify(own.get(b.id)) !== JSON.stringify(m)) {
			if (own.get(b.id)?.status !== m?.status) ownMovedAt.set(b.id, Date.now());
			(moved = true), own.set(b.id, m);
		}
		known.set(b.thread, b.id);
		const members = kids.get(b.thread) ?? [];
		const open = members.filter((t) => !t.archived).sort((x, y) => y.created.localeCompare(x.created));
		const done = members
			.filter((t) => t.archived)
			.sort((x, y) => (y.archivedAt ?? y.updated).localeCompare(x.archivedAt ?? x.updated))
			.slice(0, KEEP_ARCHIVED);
		const had = crew.get(b.id);
		const next = [...open, ...done].map((t) =>
			newer(
				slim(t),
				had?.find((h) => h.id === t.id),
			),
		);
		for (const m of next) known.set(m.id, b.id);
		// A request of its crew's merged since it was last read.
		if (had)
			for (const m of next)
				if (m.requestState === "merged" && had.some((h) => h.id === m.id && h.requestState !== "merged")) mergeListeners.forEach((f) => f(b.id, m));
		if (!same(crew.get(b.id), next)) (moved = true), crew.set(b.id, next);
	}
	// What live told before the listing began is in it now.
	for (const [t, n] of told) if (n <= since) told.delete(t);
	if (moved) crewListeners.forEach((f) => f());
}

let due: number | undefined;
/** Reads the threads again in a moment: what changes together is read once. */
function soon(wait = 400) {
	if (due !== undefined) return;
	due = setTimeout(() => {
		due = undefined;
		void read();
	}, wait);
}

export function refreshBot(_b: Bot, wait = 400) {
	soon(wait);
}

export function refreshAll(wait = 0) {
	if (bots.size) soon(wait);
}

/** Reads now, for a command that answers with what's there. */
export async function readNow(_b: Bot) {
	if (due !== undefined) clearTimeout(due), (due = undefined);
	await read();
}

/** The bot a thread we follow belongs to, its own or of its crew. */
export const botIdOf = (thread: string) => known.get(thread);

/** A thread a bot of ours changed, or may have: read the threads again. */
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
	ownMovedAt.delete(b.id);
	words.delete(b.thread);
	for (const [t, id] of known) if (id === b.id) known.delete(t);
}

/**
 * A thread of a bot's as Swarm tells it live: its status and whether it
 * waits on what it started, kept at once. The read that follows a moment
 * later has the rest; without this, a turn's first steps (heard as they
 * come) would land while its thread still read as at rest, and its
 * character show idle or done for a moment as the turn began.
 */
function heard(thread: string, live: { status: string; waits?: boolean }) {
	const id = known.get(thread);
	if (!id) return;
	// Stopped short: whether it failed or only waits for a limit to end is
	// the read's to say. Called failed meanwhile, it would ask for the user.
	if (live.status === "error") return;
	told.set(thread, ++tells);
	const fresh = (m: Member): Member | undefined => {
		const waits = live.waits || undefined;
		const waiting = live.status === "waiting" ? m.waiting : "";
		if (m.status === live.status && m.waits === waits && m.waiting === waiting) return undefined;
		return { ...m, status: live.status, waits, waiting };
	};
	const mine = own.get(id);
	if (mine?.id === thread) {
		const m = fresh(mine);
		if (m && m.status !== mine.status) ownMovedAt.set(id, Date.now());
		if (m) own.set(id, m), crewListeners.forEach((f) => f());
		return;
	}
	const list = crew.get(id);
	const i = list?.findIndex((m) => m.id === thread) ?? -1;
	const m = i >= 0 ? fresh(list![i]) : undefined;
	if (!m) return;
	crew.set(
		id,
		list!.map((x, j) => (j === i ? m : x)),
	);
	crewListeners.forEach((f) => f());
}

/** Follows the threads as they change: theirs as they go, and new ones whose parent is a bot's thread. */
export function follow() {
	on("live", ({ thread, live }) => {
		heard(thread, live);
		touched(thread);
	});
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
			// What it works as, switched in its thread (worksAs).
			case "thread.ran":
			case "thread.model":
			case "thread.approval":
				touched(e.thread);
		}
	});
}

/** When a thread carries on by itself, stopped until then; 0 for one that isn't. */
export const resumesAt = (m: Member | null | undefined) =>
	m?.resumes && m.resumes > Date.now() && m.status !== "running" && m.status !== "starting" ? m.resumes : 0;
/** A thread that failed, and stays so until the user does something. */
export const failed = (m: Member | null | undefined) => m?.status === "error" && !resumesAt(m);
/** When that is, in words: the limit's end, as Swarm's header has it, which it waits 30 s past. */
export const resumeTime = (m: Member) => dayTime(new Date(resumesAt(m) - 30_000));
export const resumeWords = (m: Member) => `Resumes ${resumeTime(m)}`;

/** What a member is doing, in a word or two, and the tone it's shown in. */
export function standing(m: Member): { label: string; tone: "accent" | "amber" | "red" | "green" | "muted" } {
	if (m.archived) return { label: m.requestState === "merged" ? "Merged" : "Archived", tone: "muted" };
	if (m.waiting || m.status === "waiting")
		return {
			label: m.waiting === "question" ? "Has a question" : m.waiting === "plan" ? "Plan to approve" : "Needs permission",
			tone: "amber",
		};
	if (resumesAt(m)) return { label: resumeWords(m), tone: "amber" };
	if (m.status === "error") return { label: "Failed", tone: "red" };
	if (atWork(m)) return { label: "Working", tone: "accent" };
	if (m.requestState === "merged") return { label: "Merged", tone: "green" };
	if (m.request) return { label: "Request open", tone: "green" };
	return { label: "Idle", tone: "muted" };
}

/** Whether a member is at work: its turn under way, or waiting on what it started past its turn (SWARM-506). */
export const atWork = (m: Member) => !m.archived && (m.status === "running" || m.status === "starting" || !!m.waits);

/**
 * Whether a bot watches its crew: one of them at work, or its own thread
 * waiting on what it started, as its crew's reports gather for it between
 * the last of them done and it woken (SWARM-507). Not done until it ends.
 */
export const watching = (b: Bot) => !!own.get(b.id)?.waits || (crew.get(b.id) ?? []).some(atWork);

/**
 * What a bot works as: its thread's agent, model and approval as they are
 * now, switched in its thread or not; what it was made with only until its
 * thread is read. Its effort, which a thread doesn't tell, is what it was
 * made with, while its agent is the one it was made with.
 */
export function worksAs(b: Bot): { provider?: string; model?: string; effort?: string; approval?: string } {
	const o = own.get(b.id);
	if (!o) return { provider: b.provider, model: b.model, effort: b.effort, approval: b.approval };
	return { provider: o.provider, model: o.model, effort: o.provider === b.provider ? b.effort : undefined, approval: o.approval };
}

/** Whether a member needs the user: it waits on them, or failed. */
export const needsYou = (m: Member) => !m.archived && (!!m.waiting || m.status === "waiting" || failed(m));

/** A request's short name from its address: !418 for GitLab's, #418 for GitHub's and others'. */
export function requestName(url: string): string {
	const n = /(merge_requests|pull|pulls)\/(\d+)/.exec(url);
	if (!n) return "Its request";
	return (n[1] === "merge_requests" ? "!" : "#") + n[2];
}

/** Whether a member has a request open: what's left of it is the user's merge. */
export const requestOpen = (m: Member) => !!m.request && m.requestState !== "merged" && m.requestState !== "closed";
