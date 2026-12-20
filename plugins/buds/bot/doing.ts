// What each Bud is doing, as its character shows it: one of its states
// (customize.tsx's, the studio's), read from its own thread as it goes.
// Told something, it listens; at work, the step it's on says how: reading,
// coding, testing, researching, thinking; waiting on the user, it waits;
// a turn ended, it's done a while, then idle, then asleep; failed, an
// error; its crew at work while it rests, curious.
import { on } from "swarm";
import { crew, needsYou, own } from "./crew";
import { openQuestions } from "./inbox";
import { botOfThread, type Bot } from "./store";

/** The states, by their place in the studio's list. */
export const STATE = {
	idle: 0,
	listening: 1,
	thinking: 2,
	done: 3,
	researching: 4,
	coding: 5,
	waiting: 6,
	sleeping: 7,
	reading: 8,
	testing: 9,
	error: 10,
	curious: 12,
} as const;

/** The states' names, as the studio lists them. */
export const STATE_NAMES = [
	"Idle",
	"Listening",
	"Thinking",
	"Done",
	"Researching",
	"Coding",
	"Waiting",
	"Sleeping",
	"Reading",
	"Testing",
	"Error",
	"Excited",
	"Curious",
	"Surprised",
	"Relieved",
	"Confused",
];

/** How long a finished turn shows as done, and how long idle before it sleeps. */
export const DONE_FOR = 90_000;
export const SLEEP_AFTER = 30 * 60_000;

/** What each Bud's thread last did, by the Bud: the state it showed, and since when. */
const last = new Map<string, { state: number; at: number }>();
export const doingListeners: Array<() => void> = [];
let timer: number | undefined;

/** Told the state changed: and once more as a done turn goes idle, and idle goes to sleep. */
function changed() {
	doingListeners.forEach((f) => f());
	if (timer !== undefined) clearTimeout(timer);
	let next = Infinity;
	const now = Date.now();
	for (const { state, at } of last.values()) {
		if (state === STATE.done) next = Math.min(next, at + DONE_FOR - now);
		next = Math.min(next, at + SLEEP_AFTER - now);
	}
	if (next < Infinity) timer = setTimeout(changed, Math.max(next, 1000) + 50);
}

function note(b: Bot, state: number) {
	const was = last.get(b.id);
	if (was?.state === state) return;
	last.set(b.id, { state, at: Date.now() });
	changed();
}

/** What a step of the agent's work shows it doing. */
function stepState(kind: string, tool?: { Kind?: string; Title?: string; Input?: string; Summary?: string }): number | undefined {
	switch (kind) {
		case "user":
			return STATE.listening;
		case "thought":
			return STATE.thinking;
		case "assistant":
			return STATE.thinking;
		case "tool": {
			const k = tool?.Kind ?? "";
			const said = `${tool?.Title ?? ""} ${tool?.Input ?? ""} ${tool?.Summary ?? ""}`;
			if (k === "read") return STATE.reading;
			if (k === "edit" || k === "delete" || k === "move") return STATE.coding;
			if (k === "search" || k === "fetch") return STATE.researching;
			if (k === "execute") return /\b(test|tests|spec|vitest|jest|pytest|check)\b/i.test(said) ? STATE.testing : STATE.coding;
			return STATE.thinking;
		}
	}
	return undefined;
}

/** Follows each Bud's thread's steps, and its turns' ends. */
export function followDoing() {
	on("event", (e) => {
		if (e.type !== "item.added" || !e.thread) return;
		const b = botOfThread(e.thread);
		const it = e.data?.Item;
		if (!b || !it) return;
		const s = stepState(it.kind, it.tool ?? undefined);
		if (s !== undefined) note(b, s);
	});
}

/** A Bud's turn ended: done, or stopped, or failed. */
export function turnEnded(b: Bot, reason: string) {
	note(b, reason === "end_turn" ? STATE.done : reason === "error" ? STATE.error : STATE.idle);
}

/** The state a Bud's character shows now. */
export function stateOf(b: Bot | undefined): number {
	if (!b) return STATE.idle;
	const o = own.get(b.id);
	if (o === null || o?.status === "error") return STATE.error;
	if (o && (o.waiting || o.status === "waiting")) return STATE.waiting;
	if (openQuestions(b.id).length) return STATE.waiting;
	const was = last.get(b.id);
	const now = Date.now();
	if (o && (o.status === "running" || o.status === "starting")) {
		return was && was.state !== STATE.done && was.state !== STATE.idle && was.state !== STATE.error ? was.state : STATE.thinking;
	}
	const list = (crew.get(b.id) ?? []).filter((m) => !m.archived);
	if (list.some(needsYou)) return STATE.waiting;
	if (list.some((m) => m.status === "running" || m.status === "starting")) return STATE.curious;
	if (was?.state === STATE.done && now - was.at < DONE_FOR) return STATE.done;
	if (was?.state === STATE.error && now - was.at < DONE_FOR) return STATE.error;
	const since = was?.at ?? (o?.updated ? Date.parse(o.updated) : now);
	return now - since > SLEEP_AFTER ? STATE.sleeping : STATE.idle;
}

/** Forgets a Bud that's gone. */
export function forgetDoing(id: string) {
	last.delete(id);
}
