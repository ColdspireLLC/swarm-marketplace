// Running automations: the tick that starts what's due, a run of each
// mode, and settling it. An agent run starts a thread (or tells the
// target thread) and ends as that thread's turn ends; a script run runs
// the script here and ends with it, handing what it printed to an agent
// where the automation has a prompt. One run of an automation at a time.
import { call, process, threads, type Project, type ThreadInfo } from "swarm";
import { afterRun, afterStart, cantTell, capApproval, dueNow, silent, soonest } from "./plan";
import { activeRun, addRun, automations, runOnThread, save, updateRun, type Automation, type Run, type RunStatus, type Trigger } from "./store";

/** The most a script may run: process.run's own limit. */
export const SCRIPT_TIMEOUT_MAX = 10 * 60_000;
export const SCRIPT_TIMEOUT_DEFAULT = 2 * 60_000;

/** Metadata put on the threads automations start, which keeps them from making automations. */
export const META = "automation";

async function change(a: Automation, c: Partial<Automation>) {
	const now = automations.get(a.id) ?? a;
	await save({ ...now, ...c, updated: Date.now() });
}

const firstLine = (s: string) =>
	s
		.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, "")
		.split("\n")
		.map((l) => l.trim())
		.find(Boolean) ?? "";

/** Ends a run, and settles its automation's failures and retry. */
export async function finish(run: Run, status: RunStatus, summary: string, extra: Partial<Run> = {}) {
	const now = Date.now();
	await updateRun(run, { status, summary, ended: now, ...extra });
	const a = automations.get(run.automation);
	if (a) await change(a, afterRun(a, run.trigger, status, status === "failed" ? summary : undefined, now));
	arm();
}

let projectsCache: { at: number; list: Project[] } | null = null;
export async function projects(): Promise<Project[]> {
	if (!projectsCache || Date.now() - projectsCache.at > 30_000) projectsCache = { at: Date.now(), list: await call("Projects", {}) };
	return projectsCache.list;
}

/** Where a script runs: its own folder, else its project's, where that is on this computer. */
export async function scriptDir(a: Automation): Promise<string | undefined> {
	if (a.cwd) return a.cwd;
	const p = (await projects()).find((x) => x.id === a.project);
	return p && !p.machine ? p.path : undefined;
}

/**
 * A thread without its timeline, which can be tens of MB, past what a
 * plugin's memory takes: ThreadInfo, or from a Swarm before it the whole
 * thread's.
 */
export async function threadInfo(thread: string): Promise<ThreadInfo> {
	try {
		return await call("ThreadInfo", { thread });
	} catch {
		const d = await call("Thread", { thread });
		return { ...d.info, machine: d.thread?.machine ?? "" };
	}
}

/** Whether a thread can be told: there, and not archived. */
async function threadThere(id: string): Promise<boolean> {
	try {
		return !(await threadInfo(id)).archived;
	} catch {
		return false;
	}
}

function stamp(now: number) {
	const d = new Date(now);
	const p = (n: number) => String(n).padStart(2, "0");
	return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

/**
 * An automation as it may run now: an agent's does no more than the agent that last set it may do as it runs, not only
 * as it was set. Nobody asks as it comes due, and Swarm takes what a schedule does for the plugin's own. Throws why not.
 */
/**
 * Whether a is held for the user's OK (SWARM-540): an agent's automation
 * from before setBy was kept (no setBy) that tells a thread, runs a script,
 * or whose project isn't on its creator's machine. heldForOK covers the
 * first two from a alone; this resolves the creator for the machine case.
 */
async function needsUserOK(a: Automation): Promise<boolean> {
	if (a.origin !== "agent" || a.setBy !== undefined) return false;
	if (a.target || a.mode === "script") return true;
	// A plain prompt is held only for the off-machine case. Its creator says
	// whose machine it's on, so when that can't be looked up — no creator, or
	// its thread gone — hold it until the user's OK rather than run it where
	// it may not belong (it would fail open on the server otherwise).
	if (!a.creator) return true;
	const agent = await threadInfo(a.creator).catch(() => null);
	if (!agent) return true;
	if (!agent.machine) return false;
	const proj = (await projects()).find((x) => x.id === a.project);
	return (proj?.machine ?? "") !== agent.machine;
}

async function held(a: Automation): Promise<Automation> {
	const by = a.setBy ?? (a.origin === "user" ? "user" : (a.creator ?? ""));
	if (by === "user") return a;
	const agent = await threadInfo(by).catch(() => null);
	if (!agent) {
		// Its thread was deleted: what it was held to as it was set still is. The threads it started have no parent now.
		if (a.target || a.mode === "script") throw new Error("The thread that set it is gone: set it again.");
		return a;
	}
	if (a.mode === "script" && agent.approval !== "all") throw new Error("The thread that set it no longer runs at Full access, which its script takes.");
	// A worker's thread reaches its own machine alone: a script runs on the server, which it can't, and its project is on its own machine.
	if (agent.machine) {
		if (a.mode === "script") throw new Error("The thread that set it is on another computer: a script runs on this one, which it can't reach.");
		const proj = (await projects()).find((x) => x.id === a.project);
		if ((proj?.machine ?? "") !== agent.machine) throw new Error("The thread that set it is on another computer than this automation's project: a thread on a worker reaches its own machine alone.");
	}
	if (a.target) {
		const no = cantTell(agent, await threadInfo(a.target).catch(() => null));
		if (no) throw new Error(no);
	}
	return { ...a, approval: a.mode === "agent" || a.prompt ? capApproval(a.approval, agent, a.provider || agent.provider) : a.approval };
}

/** Hands prompt to an agent: the target thread, else a thread of its own. The run goes on until that turn ends. */
async function wake(a: Automation, run: Run, prompt: string): Promise<Run> {
	if (a.target) {
		if (!(await threadThere(a.target))) {
			// A target that's gone pauses every automation that tells it: none of their runs could.
			for (const b of [...automations.values()]) if (b.target === a.target && b.enabled) await change(b, { enabled: false, lastError: "Its thread was archived or deleted: paused." });
			await finish(run, "failed", "Its thread was archived or deleted: paused.");
			return run;
		}
		const told = await call("Tell", { thread: a.target, text: prompt });
		// Told while a turn runs, it waits for that turn: the run is the turn after.
		return updateRun(run, { thread: a.target, skipTurns: told.queued ? 1 : 0 });
	}
	const t = await threads.spawn({
		project: a.project,
		provider: a.provider || undefined,
		model: a.model || undefined,
		effort: a.effort || undefined,
		approval: a.approval || undefined,
		worktree: a.worktree || undefined,
		branch: a.worktree ? a.branch || undefined : undefined,
		title: `${a.name} · ${stamp(run.started)}`,
		prompt,
		metadata: { [META]: a.id, run: run.id },
	});
	const r = await updateRun(run, { thread: t.id });
	const early = endedEarly.get(t.id);
	if (early) (endedEarly.delete(t.id), await turnEnded(t.id, early.reason, early.error));
	return r;
}

/** Turns that ended on a thread before its run knew it (a quick agent's first), for a moment. */
const endedEarly = new Map<string, { reason: string; error?: string }>();

async function runScript(a: Automation, run: Run) {
	const program = a.interpreter ?? "sh";
	const flag = program === "node" ? "-e" : "-c";
	const res = await process.run(program, [flag, a.script ?? ""], {
		cwd: await scriptDir(a),
		timeout: Math.min(a.timeoutMs ?? SCRIPT_TIMEOUT_DEFAULT, SCRIPT_TIMEOUT_MAX),
		env: { SWARM_AUTOMATION_ID: a.id, SWARM_AUTOMATION_RUN: String(run.id), SWARM_PROJECT: a.project },
	});
	const out = { code: res.code, stdout: res.stdout, stderr: res.stderr };
	if (res.timedOut) return finish(run, "failed", `Timed out after ${Math.round((a.timeoutMs ?? SCRIPT_TIMEOUT_DEFAULT) / 1000)}s`, out);
	if (res.code !== 0) return finish(run, "failed", `Exited ${res.code}${firstLine(res.stderr) ? `: ${firstLine(res.stderr)}` : ""}`, out);
	if (silent(res.stdout, res.stderr)) return finish(run, "skipped", "Nothing to report", out);
	if (!a.prompt) return finish(run, "ok", firstLine(res.stdout) || "Done", out);
	const text = `${a.prompt}\n\nThe automation's script (${a.name}) printed:\n\n\`\`\`\n${(res.stdout + (res.stderr ? `\n${res.stderr}` : "")).trim().slice(0, 20_000)}\n\`\`\``;
	const r = await updateRun(run, { ...out, summary: "Handed its output to an agent" });
	await wake(a, r, text);
}

/** Starts a run of a now: one at a time, so while one runs, a scheduled one (or an event's) is noted as skipped, a manual one is that run. told: what the agent is told instead of its prompt (an event's). */
export async function start(a: Automation, trigger: Trigger, told?: string): Promise<Run> {
	const now = Date.now();
	if (trigger !== "manual") await change(a, afterStart(a, trigger, now));
	const active = activeRun(a.id);
	if (active) {
		if (trigger === "manual") return active;
		return addRun({ automation: a.id, trigger, status: "skipped", started: now, ended: now, summary: `Its run from ${stamp(active.started)} was still going` });
	}
	// Held for the user's OK (SWARM-540): an agent's automation from before
	// setBy was kept, that tells a thread, runs a script, or whose project
	// isn't on its creator's machine, doesn't run — on any trigger — until
	// the user Edits and Saves it. Flagged so the clock skips it from now on.
	if (await needsUserOK(a)) {
		if (!a.needsOK) await change(a, { needsOK: true });
		return addRun({ automation: a.id, trigger, status: "skipped", started: now, ended: now, summary: "Held for your OK — Edit and Save it to allow it to run" });
	}
	let run = await addRun({ automation: a.id, trigger, status: "running", started: now });
	try {
		// A target that's gone wake says, and pauses it.
		const now = a.target && !(await threadThere(a.target)) ? a : await held(a);
		if (a.mode === "script") await runScript(now, run);
		// Run by hand, an event's automation has no event: its {{…}} say so.
		else run = await wake(now, run, told ?? (a.on ? (a.prompt ?? "").replace(/\{\{[^}]*\}\}/g, "(none: it was run by hand, with no event)") : (a.prompt ?? "")));
	} catch (e) {
		await finish(run, "failed", e instanceof Error ? e.message : String(e));
	}
	arm();
	return run;
}

/**
 * Starts what's due, each run on its own: a long script holds up no other
 * automation. start moves an automation's schedule on before its first
 * wait, so the next tick doesn't start it again.
 */
export function tick() {
	const now = Date.now();
	for (const a of [...automations.values()]) {
		const t = dueNow(a, now);
		if (t) void start(a, t).catch((e) => console.error(`${a.name}: ${e instanceof Error ? e.message : e}`));
	}
	arm();
}

let look = () => {};
/** The automations changed: what's due soonest is looked at again (clock). */
export function arm() {
	look();
}

/**
 * Between the minute's ticks, starts what's due within the minute as it
 * comes due: an automation "in 30s" runs then. One loop of the plugin's
 * own, from its start: whoever changes an automation (an agent's command,
 * its turn's end) only wakes it. A timer they set would be theirs, and
 * the others' automations it starts held to what that agent may do.
 */
export async function clock() {
	for (;;) {
		let timer: number | undefined;
		const due = await new Promise<boolean>((done) => {
			look = () => done(false);
			const at = soonest(automations.values());
			const wait = at === null ? Infinity : at - Date.now();
			if (wait < 65_000) timer = setTimeout(() => done(true), Math.max(0, wait) + 50);
		});
		if (timer !== undefined) clearTimeout(timer);
		if (due) tick();
	}
}

/** A thread's turn ended: the run it was for is over. */
export async function turnEnded(thread: string, reason: string, error?: string) {
	const run = runOnThread(thread);
	if (!run) {
		endedEarly.set(thread, { reason, error });
		setTimeout(() => endedEarly.delete(thread), 10_000);
		return;
	}
	if (run.skipTurns) return void (await updateRun(run, { skipTurns: run.skipTurns - 1 }));
	if (reason === "end_turn") return finish(run, "ok", run.summary === "Handed its output to an agent" ? "An agent took its output" : "The agent finished");
	if (reason === "cancelled") return finish(run, "skipped", "Stopped");
	return finish(run, "failed", error || `The agent's turn ended: ${reason.replace(/_/g, " ")}`);
}

/** As the plugin starts: runs a restart cut off. A script's is over; an agent's ends with its thread's turn, unless that's already done. */
export async function settle() {
	for (const a of automations.values()) {
		const run = activeRun(a.id);
		if (!run) continue;
		if (!run.thread) {
			await finish(run, "skipped", "Interrupted: Swarm or the plugin stopped");
			continue;
		}
		try {
			const info = await threadInfo(run.thread);
			const s = info.status;
			if (info.archived) await finish(run, "skipped", "Its thread was archived");
			else if (s === "error") await finish(run, "failed", info.error || "The agent failed");
			else if (s === "idle" && !info.queued) await finish(run, "ok", "The agent finished");
		} catch {
			await finish(run, "skipped", "Its thread is gone");
		}
	}
}
