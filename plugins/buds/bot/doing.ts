// What each Bud is doing, as its character shows it: one of its states
// (customize.tsx's, the studio's), read from its own thread as it goes.
// Told something, it listens; at work, the step it's on says how: reading,
// coding, testing, researching, thinking; waiting on the user, it waits;
// a turn ended, it's done a while (relieved, where a step failed on the
// way), then idle, then asleep; failed, an error; its crew at work while
// it rests, curious; its crew's request merged, excited. For a moment
// over that: surprised, written to by other than the user; confused, a
// step failed.
import { on } from "swarm";
import { botIdOf, crew, failed, mergeListeners, needsYou, own, ownMovedAt, resumesAt, watching } from "./crew";
import { openQuestions } from "./inbox";
import { botOfThread, bots, type Bot } from "./store";
import { STATE, stepState } from "./steps";

export { STATE, STATE_NAMES, stepState } from "./steps";

const botOfId = (id: string) => bots.get(id);

/** How long a finished turn shows as done, and how long idle before it sleeps. */
export const DONE_FOR = 90_000;
export const SLEEP_AFTER = 30 * 60_000;

/** How long a moment's state shows over what it's doing: surprised by who wrote, confused by what failed. */
export const MOMENT = 5_000;

/** What each Bud's thread last did, by the Bud: the state it showed, and since when. */
const last = new Map<string, { state: number; at: number }>();
/** A moment's state over it, until when, by the Bud. */
const moment = new Map<string, { state: number; until: number }>();
/** The Buds a step failed for in the turn under way: done, they're relieved. */
const stumbled = new Set<string>();
export const doingListeners: Array<() => void> = [];
let timer: number | undefined;

/** Told the state changed: and once more as a done turn goes idle, and idle goes to sleep. */
function changed() {
	doingListeners.forEach((f) => f());
	if (timer !== undefined) clearTimeout(timer);
	let next = Infinity;
	const now = Date.now();
	for (const { state, at } of last.values()) {
		if (state === STATE.done || state === STATE.relieved || state === STATE.excited) next = Math.min(next, at + DONE_FOR - now);
		next = Math.min(next, at + SLEEP_AFTER - now);
	}
	for (const { until } of moment.values()) if (until > now) next = Math.min(next, until - now);
	if (next < Infinity) timer = setTimeout(changed, Math.max(next, 1000) + 50);
}

/** A moment's state for a few seconds, over what it goes on doing. */
function startle(b: Bot, state: number) {
	moment.set(b.id, { state, until: Date.now() + MOMENT });
	changed();
}

function note(b: Bot, state: number) {
	const was = last.get(b.id);
	if (was?.state === state) return;
	last.set(b.id, { state, at: Date.now() });
	changed();
}

/** The call each Bud's step is on, which its end alone ends. */
const stepOn = new Map<string, string>();

/** Follows each Bud's thread's steps, and its turns' ends. */
export function followDoing() {
	on("event", (e) => {
		if (!e.thread) return;
		const b = botOfThread(e.thread);
		if (!b) {
			// A reaction to a crew report, even while its Bud is between turns.
			if (e.type === "turn.ended") {
				const owner = botIdOf(e.thread);
				const parent = owner ? bots.get(owner) : undefined;
				const result = e.data.Summary?.turn;
				if (parent && result) {
					if (result.reason === "error") {
						stumbled.add(parent.id);
						startle(parent, STATE.confused);
					} else if (result.reason === "end_turn") startle(parent, stumbled.delete(parent.id) || result.files ? STATE.relieved : STATE.curious);
				}
			}
			return;
		}
		if (e.type === "tool.updated") {
			const status = e.data?.Call?.Status;
			// A command or a call that failed: it's confused a moment, and
			// relieved if its turn ends well all the same.
			if (status === "failed") {
				stumbled.add(b.id);
				startle(b, STATE.confused);
			}
			// The step it's on done: it's thinking again until its next, not
			// still coding or testing. Another call's end (one that finished
			// before, told late) leaves the step it's on as it is.
			const id = e.data?.Call?.ID;
			if ((status === "completed" || status === "failed") && id && stepOn.get(b.id) === id) {
				stepOn.delete(b.id);
				note(b, STATE.thinking);
			}
			return;
		}
		if (e.type !== "item.added") return;
		const it = e.data?.Item;
		if (!it) return;
		// Written to by someone other than the user (another thread's agent,
		// a webhook, Flux or Ember): surprised a moment, then it listens.
		if (it.kind === "user" && (it.from || /^\[Buds: (thread |(?!your schedule|the user|this message))/.test(it.text ?? "")))
			startle(b, STATE.surprised);
		const s = stepState(it.kind, it.tool ?? undefined);
		if (it.kind === "tool" && it.tool?.ID) stepOn.set(b.id, it.tool.ID);
		else if (s !== undefined) stepOn.delete(b.id);
		if (s !== undefined) note(b, s);
	});
	// A request of its crew's merged: excited a while.
	mergeListeners.push((id) => {
		const b = botOfId(id);
		if (b) {
			note(b, STATE.excited);
			startle(b, STATE.excited);
		}
	});
}

/** A Bud's turn ended: done, or stopped, or failed. */
export function turnEnded(b: Bot, reason: string) {
	const rough = stumbled.delete(b.id);
	note(b, reason === "end_turn" ? (rough ? STATE.relieved : STATE.done) : reason === "error" ? STATE.error : STATE.idle);
}

/** The state a Bud's character shows now. */
export function stateOf(b: Bot | undefined): number {
	if (!b) return STATE.idle;
	const o = own.get(b.id);
	if (o === null || failed(o)) return STATE.error;
	if (o && resumesAt(o)) return STATE.sleeping;
	if (o && (o.waiting || o.status === "waiting")) return STATE.waiting;
	if (openQuestions(b.id).length) return STATE.waiting;
	const was = last.get(b.id);
	const now = Date.now();
	const m = moment.get(b.id);
	if (m && m.until > now) return m.state;
	// Told something, its thread's status unmoved since: it listens. A
	// message starts a turn, and Swarm adds the message before it marks the
	// turn begun, so an idle status read in between is the one from before.
	if (was?.state === STATE.listening && (ownMovedAt.get(b.id) ?? 0) <= was.at) return STATE.listening;
	if (o && (o.status === "running" || o.status === "starting")) {
		const after = [STATE.done, STATE.idle, STATE.error, STATE.relieved, STATE.excited] as number[];
		return was && !after.includes(was.state) ? was.state : STATE.thinking;
	}
	const list = (crew.get(b.id) ?? []).filter((m) => !m.archived);
	if (list.some(failed)) return STATE.error;
	if (list.some(needsYou)) return STATE.waiting;
	if (watching(b)) return STATE.curious;
	if (was && (was.state === STATE.done || was.state === STATE.relieved || was.state === STATE.excited) && now - was.at < DONE_FOR) return was.state;
	if (was?.state === STATE.error && now - was.at < DONE_FOR) return STATE.error;
	// At rest after a step of its work: its turn ended, though its end
	// isn't heard yet (or the hook isn't granted): done, from then.
	const resting = [
		STATE.listening,
		STATE.done,
		STATE.idle,
		STATE.error,
		STATE.relieved,
		STATE.excited,
		STATE.sleeping,
		STATE.curious,
		STATE.waiting,
	] as number[];
	if (was && !resting.includes(was.state) && now - was.at < DONE_FOR) return STATE.done;
	const since = was?.at ?? (o?.updated ? Date.parse(o.updated) : now);
	return now - since > SLEEP_AFTER ? STATE.sleeping : STATE.idle;
}

/** Forgets a Bud that's gone. */
export function forgetDoing(id: string) {
	last.delete(id);
	moment.delete(id);
	stumbled.delete(id);
}
