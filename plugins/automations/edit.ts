// Making and changing automations, the page's and the command line's
// alike, and what an agent may make. An agent's automation runs while
// nobody watches, so it may do no more than the agent itself: its runs'
// threads ask for what the agent would have to ask for, a script (which
// runs here, asking nobody) needs an agent at Full access, and it re-
// prompts only the agent's own thread or one the agent started. A thread
// an automation started, or one running an automation's turn, makes none,
// so automations can't breed. It changes only those it made: what it puts
// in another agent's would run with that one's reach. A command line Swarm
// can't vouch for makes and changes none.
import { call, threads, type ThreadInfo } from "swarm";
import { CronError, nextCron, parseCron, parseDuration } from "./cron";
import { APPROVALS, cantTell, capApproval, nextTime } from "./plan";
import { META, projects, SCRIPT_TIMEOUT_MAX, threadInfo as readThreadInfo } from "./runner";
import { automations, newId, runOnThread, save, type Automation, type Interpreter, type Mode } from "./store";
import { FLUX_EVENTS, GITLAB_EVENTS, newSecret, OPS, type Condition, type On } from "./events";

export const INTERPRETERS: Interpreter[] = ["sh", "bash", "node", "python3"];
export const MAX_AUTOMATIONS = 100;

export class EditError extends Error {
	constructor(
		message: string,
		readonly code = "invalid",
		readonly hint?: string,
	) {
		super(message);
	}
}

/** Who makes or changes one: the user, or an agent (thread "" for a command line Swarm can't vouch for, refused). */
export type Who = { user: true } | { user: false; thread: string };

/** What's asked: any field left out stays as it was (or its default, new). "" clears a text one. */
export interface Spec {
	name?: string;
	project?: string;
	mode?: Mode;
	cron?: string;
	/** A one-shot's time, as Date.parse reads it, or "in" a duration from now. */
	at?: string;
	in?: string;
	prompt?: string;
	provider?: string;
	model?: string;
	effort?: string;
	approval?: string;
	worktree?: boolean;
	branch?: string;
	target?: string;
	script?: string;
	interpreter?: string;
	timeout?: string | number;
	cwd?: string;
	enabled?: boolean;
	/** What sets it off instead of a schedule: gitlab, webhook, flux; "schedule" goes back to its schedule. */
	on?: On | "schedule";
	/** GitLab's events it takes, or Flux's (created, labelled); [] all of them. */
	events?: string[];
	/** Only when these hold of an event; [] none. */
	conditions?: Condition[];
	/** Several within this long run once, with the latest: 2m; 0 each runs. */
	coalesce?: string | number;
}

/** A condition as the command line says it: "label is one of bug, customer". */
export function parseCondition(text: string): Condition {
	const m = /^\s*([\w.]+)\s+(is not|is one of|is|contains)\s+(.+?)\s*$/i.exec(text);
	if (!m) throw new EditError(`"${text}" isn't a condition: FIELD is|is not|is one of|contains VALUE, as "label is one of bug, customer".`);
	return { field: m[1]!, op: m[2]!.toLowerCase() as Condition["op"], value: m[3]! };
}

async function threadInfo(id: string): Promise<ThreadInfo | null> {
	try {
		return await readThreadInfo(id);
	} catch {
		return null;
	}
}

/** The agent's thread, as far as it may make automations: refused where it may not. */
async function agentThread(who: Who): Promise<ThreadInfo | null> {
	if (who.user) return null;
	if (!who.thread) throw new EditError("Swarm can't tell who runs this command line, so it makes and changes no automations.", "forbidden", "An agent runs it with its thread's token (SWARM_THREAD_TOKEN), the user from a terminal of Swarm's.");
	const meta = await threads.metadata(who.thread).catch(() => ({}) as { [k: string]: unknown });
	if (meta[META]) throw new EditError("A thread an automation started can't make or change automations.", "forbidden", "Ask the user to, in Automations.");
	if (runOnThread(who.thread)) throw new EditError("This thread is running an automation's turn: it can make or change automations once that turn ends.", "forbidden");
	const info = await threadInfo(who.thread);
	if (!info) throw new EditError("Couldn't read this thread.", "forbidden");
	return info;
}

export async function resolveProject(ref: string | undefined, who: Who): Promise<string> {
	const list = await projects();
	if (ref) {
		const r = ref.toLowerCase();
		const p = list.find((x) => x.id === ref) ?? list.find((x) => x.name.toLowerCase() === r);
		if (!p) throw new EditError(`No project ${ref}.`, "not_found", `Projects: ${list.map((x) => x.name).join(", ") || "none"}.`);
		return p.id;
	}
	if (!who.user && who.thread) {
		const t = await threadInfo(who.thread);
		if (t?.project) return t.project;
	}
	if (list.length === 1) return list[0]!.id;
	throw new EditError("Which project? Say --project.", "missing", `Projects: ${list.map((x) => x.name).join(", ") || "none"}.`);
}

const text = (v: string | undefined, was: string | undefined) => (v === undefined ? was : v.trim() || undefined);

/** Makes an automation of spec, or changes `was` by it; saved, and its next time set. */
export async function apply(spec: Spec, who: Who, was?: Automation): Promise<Automation> {
	const creator = await agentThread(who);
	if (!was && automations.size >= MAX_AUTOMATIONS) throw new EditError(`There are ${MAX_AUTOMATIONS} automations already: delete one first.`, "limit");
	if (was) touchable(was, who);
	const now = Date.now();
	const a: Automation = was
		? { ...was }
		: { id: newId(), name: "", project: "", mode: "agent", enabled: true, origin: who.user ? "user" : "agent", creator: who.user ? undefined : who.thread || undefined, nextAt: null, retryAt: null, failures: 0, created: now, updated: now };

	if (spec.name !== undefined) a.name = spec.name.trim();
	if (!a.name) throw new EditError("An automation needs a name: --name.", "missing");
	if (a.name.length > 80) throw new EditError("A name of 80 characters at most.");
	if (spec.project !== undefined || !was) a.project = await resolveProject(spec.project, who);
	if (spec.mode) {
		if (spec.mode !== "agent" && spec.mode !== "script") throw new EditError(`No mode ${spec.mode}: agent or script.`);
		a.mode = spec.mode;
	} else if (!was && spec.script !== undefined) a.mode = "script";

	// What sets it off: an event, or its schedule.
	if (spec.on !== undefined) {
		if (spec.on !== "gitlab" && spec.on !== "webhook" && spec.on !== "flux" && spec.on !== "schedule") throw new EditError(`No trigger ${spec.on}: schedule, gitlab, webhook or flux.`);
		const now = spec.on === "schedule" ? undefined : spec.on;
		// Another kind's events are no events of this one.
		if (now !== a.on && spec.events === undefined) a.events = undefined;
		a.on = now;
	}
	if (a.on) {
		if (spec.events !== undefined) {
			const known = (a.on === "flux" ? FLUX_EVENTS : a.on === "gitlab" ? GITLAB_EVENTS : []).map(([k]) => k);
			const bad = spec.events.find((e) => !known.includes(e));
			if (bad) throw new EditError(a.on === "webhook" ? "A webhook takes whatever its service sends: it has no events to pick." : `No ${a.on === "flux" ? "Flux" : "GitLab"} event ${bad}: ${known.join(", ")}.`);
			const events = [...new Set(spec.events)];
			// Every one ticked is all of them.
			a.events = events.length && events.length < known.length ? events : undefined;
		}
		if (spec.conditions !== undefined) {
			if (spec.conditions.length > 10) throw new EditError("Ten conditions at most.");
			for (const c of spec.conditions) {
				if (!c.field.trim() || !OPS.includes(c.op)) throw new EditError(`A condition is a field, ${OPS.join(", ")}, and a value.`);
				if (!c.value.trim()) throw new EditError(`Say what ${c.field} ${c.op}.`);
			}
			a.conditions = spec.conditions.length ? spec.conditions.map((c) => ({ field: c.field.trim(), op: c.op, value: c.value.trim() })) : undefined;
		}
		if (spec.coalesce !== undefined) {
			const ms = typeof spec.coalesce === "number" ? spec.coalesce : parseDuration(spec.coalesce || "0", "m");
			if (ms === null || ms < 0 || ms > 3_600_000) throw new EditError("Several at once: a window from 0 (each runs) to 1h.");
			a.coalesceMs = ms || undefined;
		}
		if (a.mode === "script" || spec.script) throw new EditError("An event wakes an agent: give it a prompt, not a script.");
		// Flux is asked (flux.ts): nothing is sent to it to sign.
		a.secret = a.on === "flux" ? undefined : (a.secret ?? newSecret());
		a.cron = undefined;
		a.at = undefined;
	} else {
		a.events = a.conditions = a.coalesceMs = a.secret = undefined;
	}

	// The schedule: a cron, or once.
	const given = [spec.cron, spec.at, spec.in].filter((x) => x !== undefined && x !== "");
	if (given.length > 1) throw new EditError("One schedule: --cron, --at or --in.");
	let rescheduled = false;
	if (spec.cron) {
		try {
			const c = parseCron(spec.cron);
			if (nextCron(c, now) === null) throw new CronError("it never comes due");
		} catch (e) {
			throw new EditError(`That cron won't do: ${(e as Error).message}.`, "invalid", "Five fields in this computer's time: 30 9 * * 1-5 is 9:30 on weekdays.");
		}
		a.cron = spec.cron.trim();
		a.at = undefined;
		rescheduled = true;
	} else if (spec.at || spec.in) {
		let at: number;
		if (spec.in) {
			const ms = parseDuration(spec.in, "m");
			if (ms === null || ms < 0) throw new EditError(`"${spec.in}" isn't a duration: 30s, 5m, 2h, 1d.`);
			at = now + ms;
		} else {
			at = Date.parse(spec.at!);
			if (Number.isNaN(at)) throw new EditError(`"${spec.at}" isn't a time: 2026-11-08T09:00, as ISO 8601 has it.`);
			if (at < now - 60_000) throw new EditError(`${spec.at} has passed.`);
		}
		a.at = at;
		a.cron = undefined;
		rescheduled = true;
	}
	if (a.on && given.length) throw new EditError("An event sets it off: it has no schedule as well.");
	if (!a.on && !a.cron && a.at === undefined) throw new EditError("When should it run? --cron for a repeat, --at or --in for once, or --on for an event.", "missing");

	a.prompt = text(spec.prompt, a.prompt);
	a.provider = text(spec.provider, a.provider);
	a.model = text(spec.model, a.model);
	a.effort = text(spec.effort, a.effort);
	a.branch = text(spec.branch, a.branch);
	if (spec.worktree !== undefined) a.worktree = spec.worktree;
	if (spec.approval !== undefined) {
		if (spec.approval && !APPROVALS.includes(spec.approval)) throw new EditError(`No approval ${spec.approval}: ${APPROVALS.join(", ")}.`);
		a.approval = spec.approval || undefined;
	}
	if (spec.target !== undefined) {
		a.target = spec.target.trim() || undefined;
		if (a.target) {
			const t = await threadInfo(a.target);
			if (!t || t.archived) throw new EditError(`No thread ${a.target} to tell.`, "not_found");
			a.target = t.id;
		}
	}
	// Whatever it changes: the thread it had been given may be one it can't tell.
	if (creator && a.target) {
		const no = cantTell(creator, await threadInfo(a.target));
		if (no) throw new EditError(no, "forbidden", "Leave --target-thread out to start a thread each run.");
	}
	a.script = spec.script !== undefined ? spec.script || undefined : a.script;
	if (spec.interpreter !== undefined) {
		if (!INTERPRETERS.includes(spec.interpreter as Interpreter)) throw new EditError(`No interpreter ${spec.interpreter}: ${INTERPRETERS.join(", ")}.`);
		a.interpreter = spec.interpreter as Interpreter;
	}
	if (spec.timeout !== undefined) {
		const ms = typeof spec.timeout === "number" ? spec.timeout : parseDuration(spec.timeout, "ms");
		if (ms === null || ms < 1000 || ms > SCRIPT_TIMEOUT_MAX) throw new EditError("A timeout from 1s to 10m.");
		a.timeoutMs = ms;
	}
	a.cwd = text(spec.cwd, a.cwd);
	if (a.cwd && !/^(\/|[A-Za-z]:[\\/]|~)/.test(a.cwd)) throw new EditError("--cwd takes an absolute folder.");

	if (a.mode === "agent" && !a.prompt) throw new EditError("An agent automation needs a prompt: --prompt.", "missing");
	if (a.mode === "script" && !a.script) throw new EditError("A script automation needs its script: --script, or --script-file.", "missing");
	if (a.mode === "script") a.interpreter ??= "sh";

	// An agent's: no more than it may do itself.
	if (creator) {
		if (creator.machine) {
			if (a.mode === "script") throw new EditError("A script runs on the computer Swarm runs on, which this thread is not: only a thread there may make one.", "forbidden");
			const proj = (await projects()).find((x) => x.id === a.project);
			if ((proj?.machine ?? "") !== creator.machine) throw new EditError("An agent's automation works on its own computer: pick a project there.", "forbidden", "A thread on a worker reaches its own machine alone.");
		}
		if (a.mode === "script" && creator.approval !== "all")
			throw new EditError("A script runs on this computer without asking anyone, so only an agent at Full access may make one.", "forbidden", "Use agent mode, or ask the user to make it in Automations.");
		if (a.mode === "agent" || a.prompt) a.approval = capApproval(a.approval, creator, a.provider || creator.provider);
		if (!was) a.creator = creator.id;
	} else if (!a.approval && !was) a.approval = "auto";

	if (spec.enabled !== undefined) a.enabled = spec.enabled;
	if (spec.on !== undefined) rescheduled = true;
	if (rescheduled || !was) {
		a.nextAt = nextTime(a, now);
		a.retryAt = null;
		if (a.at !== undefined && spec.enabled === undefined) a.enabled = true;
	}
	if (who.user) {
		// The user's Save is the one OK that releases a held automation (SWARM-540).
		a.setBy = "user";
		a.needsOK = false;
	} else if (was?.needsOK) {
		// An agent's edit of a held automation isn't that OK: it stays held,
		// and keeps reading as from before setBy was recorded.
		a.setBy = was.setBy;
		a.needsOK = true;
	} else {
		a.setBy = who.thread;
	}
	a.updated = now;
	await save(a);
	return a;
}

/** Pauses or resumes a; resuming a cron starts again from now, its failures forgotten. */
export async function setEnabled(a: Automation, on: boolean, who: Who): Promise<Automation> {
	await mayTouch(a, who);
	const now = Date.now();
	const next: Automation = { ...a, enabled: on, updated: now };
	if (on) {
		next.failures = 0;
		next.retryAt = null;
		if (a.cron) next.nextAt = nextTime(a, now);
		else if (a.nextAt === null && !a.on) throw new EditError("It ran once already: give it a new time (--at or --in).", "invalid");
	}
	await save(next);
	return next;
}

/** The user's automations are theirs, and another agent's that one's: an agent reads them, and changes, runs, pauses or deletes only those it made. */
function touchable(a: Automation, who: Who) {
	if (who.user) return;
	if (a.origin === "agent" && a.creator !== who.thread) throw new EditError(`${a.name} is another thread's: an agent may read it but not change, run or delete it.`, "forbidden", "Make one of your own, or ask the user to change it, in Automations.");
	if (a.origin === "user") throw new EditError(`${a.name} is the user's: an agent may read it but not change, run or delete it.`, "forbidden", "Ask the user to, in Automations.");
}

/** That who may act on a: run, pause, resume or delete it. */
export async function mayTouch(a: Automation, who: Who) {
	touchable(a, who);
	const creator = await agentThread(who);
	if (creator && a.mode === "script" && creator.approval !== "all") throw new EditError("A script runs on this computer without asking anyone, so only an agent at Full access may run or change one.", "forbidden");
}

/** A new secret for an event's automation: its sender needs the new one from now, the old one turned away. */
export async function rotateSecret(a: Automation, who: Who): Promise<Automation> {
	await mayTouch(a, who);
	if (!a.on) throw new EditError(`${a.name} runs on a schedule: it has no secret.`);
	if (a.on === "flux") throw new EditError(`${a.name} asks Flux for its issues: nothing is sent to it, so it has no secret.`);
	const next: Automation = { ...a, secret: newSecret(), updated: Date.now() };
	await save(next);
	return next;
}
