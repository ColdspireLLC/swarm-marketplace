// Choosing between frames: an agent asks (design_choose), the user keeps
// one of two at a time on the canvas until each question has its pick,
// and the answers go to the agent as the user's message, or with the
// message they write. What's asked and how far it is is kept (store.ts),
// so it waits through a restart; the picks' own rules are choices.ts's.
import { call, ui } from "swarm";
import { answers, bring, current, done, keep, later, none, note, pick, picks, rejected, start, told, undo, type Deck, type Question } from "./choices";
import { asks, bump, compare, message, peek, record, serial, session, showPage, stage } from "./engine";
import { frameOf, lastItemOf, workOf, type Out } from "./ops";
import * as store from "./store";
import { DesignError, type Choice, type FrameDoc, type Work } from "./store";

const LIMITS = { questions: 8, frames: 8, text: 200, context: 300, note: 1000 };

/** The page what wasn't chosen goes to. */
export const NOT_CHOSEN = "Not chosen";

// ---- what follows a change ----

/** The frame just kept on a design, for its canvas to mark. */
const kept = new Map<string, string>();
const cards = new Map<string, { update(): void; remove(): void }>();
/** A choice's card in its thread's timeline: its drawing is choosing.tsx's, set as the plugin starts. */
export const drawing: { card: (c: Choice) => unknown } = { card: () => null };

asks.compared = (work) => {
	const c = store.openChoice(work);
	if (!c || c.aside) return null;
	if (!done(c.deck)) return current(c.deck)!.run.pair;
	const won = picks(c.deck);
	return won.length ? won : null;
};
asks.choose = (s, frame) => {
	const c = store.openChoice(s.work);
	if (c) keepFrame(c, frame);
};
asks.choosing = (s, act) => {
	const c = store.openChoice(s.work);
	if (c) act === "undo" ? undoPick(c) : leave(c);
};
store.onChoice.changed = (c) => {
	const mark = kept.get(c.work) ?? "";
	kept.delete(c.work);
	const s = peek(c.work);
	if (s) void compare(s, mark).catch((e) => s.closed || console.warn(`showing what's chosen between: ${message(e)}`));
	showCard(c);
	bump();
};

function showCard(c: Choice) {
	// After no item it would show at the timeline's end for good (as a turn's, ops.ts).
	if (!c.thread || c.item <= 0) return;
	const have = cards.get(c.id);
	if (have) have.update();
	else cards.set(c.id, ui.timelineCard(c.thread, { id: `choice-${c.id}`, after: c.item, render: () => drawing.card(c) as never }));
}

/** The cards of the choices kept, as the plugin starts. */
export function restoreChoices() {
	for (const c of store.choiceList()) showCard(c);
}

/** Takes away the cards of choices no longer kept: their design was deleted, or their thread. */
export function forgetChoices() {
	const have = new Set(store.choiceList().map((c) => c.id));
	for (const [id, card] of cards) {
		if (have.has(id)) continue;
		card.remove();
		cards.delete(id);
	}
}

const change = (c: Choice, deck: Deck) => {
	if (deck !== c.deck) void store.setChoice(c, { deck }).catch((e) => ui.toast(`Couldn't keep that pick: ${message(e)}`));
};

// ---- what the user does ----

let keptAt = 0;
export function keepFrame(c: Choice, frame: string) {
	// A double click is one pick: the second would keep it against one never seen.
	if (Date.now() - keptAt < 250) return;
	const deck = keep(c.deck, frame);
	if (deck === c.deck) return;
	keptAt = Date.now();
	kept.set(c.work, frame);
	change(c, deck);
}
/** Picks a frame outright, on a phone. */
export function pickFrame(c: Choice, frame: string) {
	if (Date.now() - keptAt < 250) return;
	keptAt = Date.now();
	change(c, pick(c.deck, frame));
}
export const bringBack = (c: Choice, frame: string) => change(c, bring(c.deck, frame));
export const noneOf = (c: Choice) => change(c, none(c.deck));
export const leave = (c: Choice) => change(c, later(c.deck));
export const undoPick = (c: Choice) => change(c, undo(c.deck));
export const setAsideFor = (c: Choice, aside: boolean) => void store.setChoice(c, { aside }).catch(() => {});

const writing = new Map<string, ReturnType<typeof setTimeout>>();
/** Keeps what the user writes (a question's note, or what they add to them all, i -1) a moment after they stop. */
export function write(c: Choice, i: number, text: string) {
	const said = text.slice(0, LIMITS.note);
	if (i < 0) c.extra = said;
	else c.deck = note(c.deck, i, said);
	clearTimeout(writing.get(c.id));
	writing.set(
		c.id,
		setTimeout(() => {
			writing.delete(c.id);
			void store.setChoice(c, {}).catch(() => {});
		}, 400),
	);
}

/** Keeps what's still to be, as the plugin stops: a pick just made, and what's being written. */
export async function keepAll() {
	for (const t of writing.values()) clearTimeout(t);
	for (const id of writing.keys()) {
		const c = store.choiceList().find((x) => x.id === id);
		if (c) void store.setChoice(c, {}).catch(() => {});
	}
	writing.clear();
	await store.choicesKept();
}

/** The deck with its frames named as they are now. */
function named(w: Work, d: Deck): Deck {
	const names = { ...d.names };
	for (const f of w.frames) if (names[f.id] !== undefined) names[f.id] = f.title;
	return { ...d, names };
}

/** Moves what wasn't chosen to a page of its own, as one change that undo takes back: whether anything is there. */
async function putAway(w: Work, d: Deck): Promise<boolean> {
	const lost = rejected(d).filter((id) => w.frames.some((f) => f.id === id));
	if (!lost.length) return false;
	const page = (store.page(w, NOT_CHOSEN) ?? (await store.addPage(w.id, NOT_CHOSEN))).id;
	const going = lost.filter((id) => w.frames.find((f) => f.id === id)!.page !== page);
	if (!going.length) return true;
	const s = await session(w.id);
	await serial(s, async () => {
		const at = await store.nextPlace(w.id, page);
		const moved: FrameDoc[] = [];
		for (const id of going) {
			const r = await stage<{ frame: FrameDoc }>(s, "layout", id, { page, x: at.x, y: at.y });
			moved.push(r.frame);
			at.x += r.frame.w + 80;
		}
		await record(s, "Put away what wasn't chosen", moved);
	});
	return true;
}

/** Answers being sent, so they go once. */
const sending = new Set<string>();

/** Ends a choice whose answers go to the agent: what lost is put away, and the canvas is its page again. */
async function finish(c: Choice): Promise<boolean> {
	const w = store.need(c.work);
	let away = false;
	try {
		away = await putAway(w, c.deck);
	} catch (e) {
		// The answers matter more than where the others are.
		console.warn(`putting away what wasn't chosen: ${message(e)}`);
	}
	// The canvas goes to what was picked, fitted: that page has other frames now than its camera was left on.
	const s = peek(w.id);
	const won = w.frames.find((f) => f.id === picks(c.deck)[0]);
	if (s && won) {
		if (away) delete w.cams[won.page];
		await showPage(s, won.page).catch(() => {});
	}
	await store.setChoice(c, { status: "sent", deck: named(w, c.deck) });
	return away;
}

const awayLine = `The others are on the page "${NOT_CHOSEN}".`;

/** Sends the agent the answers, as the user's message. */
export async function send(c: Choice): Promise<void> {
	if (c.status !== "open" || !done(c.deck) || sending.has(c.id)) return;
	sending.add(c.id);
	try {
		const w = store.need(c.work);
		const deck = named(w, c.deck);
		const away = await finish(c);
		try {
			await call("Send", { thread: c.thread, text: [`My picks on "${w.title}":`, told(deck), c.extra.trim(), away ? awayLine : ""].filter(Boolean).join("\n\n") });
		} catch (e) {
			await store.setChoice(c, { status: "open" });
			throw new DesignError(`Couldn't send your picks to the thread: ${message(e)}`);
		}
	} finally {
		sending.delete(c.id);
	}
}

/** The choice of a thread's whose answers are ready and not sent: they go with the message the user writes. */
export function ready(thread: string): { c: Choice; w: Work } | null {
	const w = store.linked(thread);
	const c = w && store.openChoice(w.id);
	return w && c && c.thread === thread && done(c.deck) && !sending.has(c.id) ? { c, w } : null;
}

/** The choice a thread's agent waits on, where the user has more to pick and hasn't put it aside. */
export function asking(thread: string): Choice | undefined {
	const w = store.linked(thread);
	const c = w && store.openChoice(w.id);
	return c && c.thread === thread && !c.aside && !done(c.deck) ? c : undefined;
}

/** What the agent is told of answers that go with a message of the user's own: they're sent by that. */
export function withMessage(thread: string): string {
	const r = ready(thread);
	if (!r) return "";
	const { c, w } = r;
	const text = [`The user has answered your design_choose on "${w.title}" (design ${w.id}):`, ...answers(named(w, c.deck)), ...(c.extra.trim() ? [`They add: ${c.extra.trim()}`] : []), ...(rejected(c.deck).length ? [`What wasn't chosen goes to the design's page "${NOT_CHOSEN}".`] : [])].join("\n");
	sending.add(c.id);
	void finish(c)
		.catch((e) => console.warn(`ending what was chosen: ${message(e)}`))
		.finally(() => sending.delete(c.id));
	return text;
}

// ---- what the agent does ----

export type Choose = { design?: string; questions?: { question?: string; context?: string; frames?: string[] }[]; withdraw?: boolean };

/** Asks the user to choose between frames. It doesn't wait: the answers come as their message. */
export async function choose(thread: string, o: Choose): Promise<Out> {
	const w = workOf(thread, o.design);
	if (!thread) throw new DesignError("The answers go to a thread's agent: run it from a thread.");
	const open = store.openChoice(w.id);
	if (open && open.thread !== thread) throw new DesignError(`Another thread is asking the user to choose on "${w.title}" already: wait until they've answered it.`);
	if (o.withdraw) {
		if (!open) return { text: "Nothing is asked on this design now." };
		await store.setChoice(open, { status: "dropped" });
		return { text: "Took back what you asked the user to choose: the canvas shows the design's page again." };
	}
	const asked = Array.isArray(o.questions) ? o.questions : [];
	if (!asked.length) throw new DesignError('Give the questions: [{question: "What should the home screen lead with?", frames: ["f1", "f2", "f3"]}].');
	if (asked.length > LIMITS.questions) throw new DesignError(`Ask ${LIMITS.questions} questions at most at once: the ones the rest depends on first.`);
	const names: Record<string, string> = {};
	const questions = asked.map((q, i): Question => {
		const text = store.cleanText(q?.question ?? "", LIMITS.text).replace(/\s+/g, " ");
		if (!text) throw new DesignError(`Question ${i + 1} has no question.`);
		if (!Array.isArray(q.frames)) throw new DesignError(`Question ${i + 1} ("${text}") names no frames to choose between.`);
		const frames = [...new Set(q.frames.map((ref) => frameOf(w, String(ref)).id))];
		if (frames.length < 2 || frames.length > LIMITS.frames) throw new DesignError(`Question ${i + 1} ("${text}") has ${frames.length} frame${frames.length === 1 ? "" : "s"}: give 2 to ${LIMITS.frames}, each drawn already.`);
		for (const id of frames) names[id] = w.frames.find((f) => f.id === id)!.title;
		return { text, context: store.cleanText(q.context ?? "", LIMITS.context).replace(/\s+/g, " "), frames };
	});
	await store.addChoice(w.id, thread, await lastItemOf(thread), start(questions, names));
	// Asked of the user, it's shown even where they closed the panel this turn.
	if (typeof ui.showPanel === "function") ui.showPanel(thread, "design");
	return {
		text: [
			`Asked the user ${questions.length === 1 ? "a question" : `${questions.length} questions`} on "${w.title}"${open ? ", in place of what you asked before" : ""}: they see the frames two at a time in the Design panel, and keep one until one is left.`,
			"This doesn't wait. Their picks come as their next message. Go on with what doesn't depend on them (drawing on another page is fine: their canvas stays on the choice), or end your turn. Don't ask it again in words.",
		].join("\n"),
	};
}

/** Where a choice is, for design_status. */
export function choiceLines(w: Work, thread: string): string[] {
	const c = store.openChoice(w.id);
	if (c) {
		const n = c.deck.questions.length;
		const left = c.deck.now.queue.length;
		return [left ? `The user is choosing (design_choose), ${n - left} of ${n} answered:` : "The user has picked (design_choose), and hasn't sent it yet:", ...answers(named(w, c.deck))];
	}
	const was = store.lastAnswered(w.id, thread);
	return was ? ["What the user last chose:", ...answers(was.deck)] : [];
}
