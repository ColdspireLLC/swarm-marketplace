// What the Buds tell the user, in one place: the questions they ask
// (swarm buds ask, with a few answers to tap), what each said as a turn
// ended, and what reached them from outside (Flux, Ember, a webhook).
// Kept short: the newest 64, each a line or two, never a whole reply.
// What needs the user live (a thread waiting on a permission, a crew
// thread that failed) isn't kept here: it's read from their threads
// (crew.ts), and the Team page and the Inbox show both.
import { call, storage, ui } from "swarm";
import { bots, type Bot } from "./store";
import { BotError } from "./bots";
import { clip, summary } from "./text";

export { clip, summary };

export type Kind = "question" | "reply" | "mention" | "webhook";

export interface Item {
	id: string;
	bud: string;
	kind: Kind;
	/** Its first line: the question, or what the reply led with. */
	title: string;
	/** A line under it. */
	detail: string;
	/** A question's answers to pick from, the recommended first. */
	options?: string[];
	/** What each of them means, for those the Bud said it of. */
	about?: Record<string, string>;
	/** The ones the Bud would pick. */
	recommended?: string[];
	/** Whether the user may pick several. */
	multiple?: boolean;
	/** The answer the user gave, once they did. */
	answer?: string;
	/** Whether the answer is what they wrote in the composer with it open, which its agent may say didn't answer it. */
	typed?: boolean;
	/** What they had picked on its card as they wrote it (typed): it goes with what they wrote. */
	picked?: string;
	/** The message that takes the answer to its Bud's agent, until the agent has it. */
	by?: Reply;
	/** A question's place in its Bud's thread: the item it came after, once read (0 before). */
	after?: number;
	/** The message that took its answer from its card (or the Inbox) to its Bud, in its thread: the answer shows there. */
	sent?: number;
	/** What the user wrote back to a reply, here: each with its message in the thread, once known. */
	back?: Back[];
	/** Where it came from, for a mention or a webhook: "Flux SWARM-451", "Ember". */
	source?: string;
	at: number;
	read: boolean;
}

/**
 * The message that answers a question: Buds' own, for an answer tapped or
 * typed on a card, or the user's from the composer, which answers every
 * question open as they sent it. It's kept with the questions it answers,
 * so what the agent is told of them goes with that message and no other.
 */
export interface Reply {
	id: string;
	/** Its text, as sent: with whose it is, what the message hook knows it by. */
	text: string;
	/** Whether the user wrote it in the composer, rather than Buds sending it. */
	typed?: boolean;
	/** Its item in the thread's timeline, once known. */
	item?: number;
	at: number;
	/** Whether the agent read the answer with swarm buds before the message reached it. */
	read?: boolean;
	/** Whether the user gave no answer (skip). */
	skipped?: boolean;
}

/** What the user wrote back to a reply in the Inbox. */
export interface Back {
	text: string;
	at: number;
	item?: number;
}

const KEY = "inbox.v1";
/** A reply whole, by its item's id, kept apart: read only as it's opened. */
const WHOLE = "reply/";
/** The most kept of one; the rest is in its thread. */
const WHOLE_MAX = 16_000;
/** The most kept of what the user wrote back to one reply. */
const BACK_MAX = 8;
export const INBOX_MAX = 64;
export const QUESTION_MAX = 300;
export const CONTEXT_MAX = 600;
export const OPTION_MAX = 80;
export const ABOUT_MAX = 200;
/** The most of an answer the question keeps to show: its message has it whole. */
const ANSWER_MAX = 300;

export const inbox = ui.store({ items: [] as Item[] });

export const inboxListeners: Array<() => void> = [];
const changed = () => inboxListeners.forEach((f) => f());

export function loadInbox() {
	inbox.items = (storage.get<Item[]>(KEY) ?? []).filter((i) => bots.has(i.bud)).slice(0, INBOX_MAX);
	sweep();
}

/** Lets go of the replies kept whole whose items are gone. */
function sweep() {
	const ids = new Set(inbox.items.map((i) => WHOLE + i.id));
	for (const k of storage.keys()) if (k.startsWith(WHOLE) && !ids.has(k)) storage.delete(k);
}

/** A reply whole, as its Bud wrote it, and whether it goes on in its thread; nothing where its first lines are all of it. */
export function wholeOf(id: string): { text: string; cut: boolean } | undefined {
	const text = storage.get<string>(WHOLE + id);
	return text ? { text, cut: text.length >= WHOLE_MAX } : undefined;
}

function put(items: Item[]) {
	inbox.items = items.slice(0, INBOX_MAX);
	storage.set(KEY, inbox.items);
	sweep();
	changed();
}

const newId = () => Date.now().toString(36) + Math.floor(Math.random() * 1e6).toString(36);

/** What a Bud asks: each option "LABEL" or "LABEL | what it means"; recommend, the labels it would pick, or "none". */
export interface Asked {
	question: string;
	context?: string;
	options?: string[];
	recommend?: string[];
	multiple?: boolean;
}

/** The answers of what a Bud asks, read and checked: the recommended first. */
function answersIn({ options = [], recommend = [], multiple }: Asked): Pick<Item, "options" | "about" | "recommended" | "multiple"> {
	const best = new Set<string>();
	const about: Record<string, string> = {};
	const labels = options
		.filter((o) => o.trim())
		.map((o) => {
			const [, label = o.trim(), means = ""] = /^\s*(.*?)\s+\|\s+([\s\S]*)$/.exec(o) ?? [];
			// "(Recommended)" after it, as agents write their own questions' options.
			const plain = label.replace(/\s*\(recommended\)\s*$/i, "").trim();
			if (plain !== label) best.add(plain);
			if (means.trim()) about[plain] = means.trim();
			return plain;
		});
	const picked = recommend.map((r) => r.trim()).filter(Boolean);
	if (!labels.length) {
		if (picked.length || multiple) throw new BotError("--recommend and --multiple go with --option answers: give two to four.");
		return {};
	}
	if (labels.length === 1 || labels.length > 4) throw new BotError("Give two to four --option answers, or none.");
	if (new Set(labels.map((l) => l.toLowerCase())).size < labels.length) throw new BotError("Two of the answers are the same.");
	if (labels.some((l) => !l || l.length > OPTION_MAX))
		throw new BotError(`Keep each answer to ${OPTION_MAX} characters, and say what it means after it: --option "LABEL | what it means".`);
	if (Object.values(about).some((a) => a.length > ABOUT_MAX)) throw new BotError(`Say what an answer means in ${ABOUT_MAX} characters at most.`);
	const called = (r: string) => labels.find((l) => l.toLowerCase() === r.replace(/\s*\(recommended\)\s*$/i, "").toLowerCase());
	const none = picked.length === 1 && picked[0]!.toLowerCase() === "none" && !called("none");
	for (const r of none ? [] : picked) {
		const l = called(r);
		if (!l) throw new BotError(`No answer is "${r}": recommend one of ${labels.map((x) => `"${x}"`).join(", ")}.`);
		best.add(l);
	}
	if (none && best.size) throw new BotError("You recommend an answer and none: say one or the other.");
	if (!none && !best.size)
		throw new BotError('Say which answer you recommend, --recommend "LABEL", and why in the context or after its label; --recommend none only where it\'s the user\'s taste alone.', "missing");
	if (best.size > 1 && !multiple) throw new BotError("Recommend one answer, or let the user pick several with --multiple.");
	return {
		options: [...labels.filter((l) => best.has(l)), ...labels.filter((l) => !best.has(l))],
		about: Object.keys(about).length ? about : undefined,
		recommended: best.size ? [...best] : undefined,
		multiple: multiple || undefined,
	};
}

/** b asks the user: a question, a line of context, and two to four answers to pick from. */
export function ask(b: Bot, asked: Asked): Item {
	const q = asked.question.trim();
	const context = (asked.context ?? "").trim();
	if (!q) throw new BotError("Say what to ask: --question.", "missing");
	if (q.length > QUESTION_MAX) throw new BotError(`A question of ${QUESTION_MAX} characters at most.`);
	if (context.length > CONTEXT_MAX) throw new BotError(`Context of ${CONTEXT_MAX} characters at most.`);
	const item: Item = {
		id: newId(),
		bud: b.id,
		kind: "question",
		title: q,
		detail: context,
		...answersIn(asked),
		at: Date.now(),
		read: false,
	};
	// A Bud's newer question takes the place of one it asked of the same, still open.
	put([item, ...inbox.items.filter((i) => !(i.bud === b.id && i.kind === "question" && !i.answer && i.title === q))]);
	// From the Bud, as a message from a person: its name, and in Swarm its face, lead it.
	ui.notify(`Asks: ${clip(q, 120)}`, {
		title: b.name,
		href: b.thread ? `swarm://thread/${b.thread}` : "swarm://plugin/buds/inbox",
	});
	// Where it was asked in its thread: its card sits there as the thread goes on.
	if (b.thread)
		void call("Items", { thread: b.thread, max: 1, lean: true })
			.then((r) => {
				const last = r.items[r.items.length - 1];
				if (last) put(inbox.items.map((x) => (x.id === item.id ? { ...x, after: last.id } : x)));
			})
			.catch(() => {});
	return item;
}

/** b's turn ended with a reply: one line of it, in place of its last one not yet read. */
export function replied(b: Bot, markdown: string) {
	// Only what answers the user: a turn of its crew's news, another
	// thread's question or its schedule tells them nothing they asked.
	if (!b.thread || !heard.delete(b.thread)) return;
	const s = summary(markdown);
	if (!s.title) return;
	const item: Item = { id: newId(), bud: b.id, kind: "reply", title: s.title, detail: s.detail, at: Date.now(), read: false };
	put([item, ...inbox.items.filter((i) => !(i.bud === b.id && i.kind === "reply" && !i.read))]);
	if (markdown.trim() !== s.title) storage.set(WHOLE + item.id, markdown.trim().slice(0, WHOLE_MAX));
}

/** The Buds' threads whose turn now answers the user: they wrote to it, answered its question or told it something. */
const heard = new Set<string>();

/** The user spoke to the Bud of thread: its reply as its turn ends is for them (replied). */
export function heardUser(thread: string) {
	heard.add(thread);
}

/** thread is gone: nothing it says is for the user any more. */
export function forgetHeard(thread: string) {
	heard.delete(thread);
	plain.delete(thread);
	toTakeBack.delete(thread);
}

/** Something reached b from outside Swarm. */
export function arrived(b: Bot, kind: "mention" | "webhook", source: string, text: string) {
	put([
		{
			id: newId(),
			bud: b.id,
			kind,
			title: clip(text, 140) || "(nothing but the mention)",
			detail: "",
			source,
			at: Date.now(),
			read: false,
		},
		...inbox.items,
	]);
}

/** Open questions: asked, not answered. */
export const openQuestions = (bud?: string) => inbox.items.filter((i) => i.kind === "question" && !i.answer && (!bud || i.bud === bud));

/** Changes the questions a reply answers. */
function change(reply: string, f: (i: Item) => Item) {
	if (inbox.items.some((i) => i.by?.id === reply)) put(inbox.items.map((i) => (i.by?.id === reply ? f(i) : i)));
}

/** A question open again: what was to answer it never reached its Bud, or didn't answer it. */
function open(i: Item): Item {
	const { answer: _a, by: _b, typed: _t, picked: _p, sent: _s, ...q } = i;
	return q;
}

/** A question whose answer its agent has. */
function done({ by: _b, ...i }: Item): Item {
	return i;
}

/** The replies on their way to thread's agent, the first sent first, each with the questions it answers. */
function onTheirWay(thread: string): { reply: Reply; items: Item[] }[] {
	const out = new Map<string, { reply: Reply; items: Item[] }>();
	for (const i of inbox.items) {
		if (!i.by || bots.get(i.bud)?.thread !== thread) continue;
		const had = out.get(i.by.id);
		if (had) had.items.unshift(i);
		else out.set(i.by.id, { reply: i.by, items: [i] });
	}
	return [...out.values()].sort((a, b) => a.reply.at - b.reply.at || (a.reply.item ?? 0) - (b.reply.item ?? 0));
}

/** The replies whose message is being given to the agent now (the message hook has run for it), by id: too late to take back. */
const handed = new Set<string>();

/** The user answers a question: its Bud is told, in their words, and the question is done. shown is the answer on one line, where the message has more. */
export async function answer(id: string, text: string, shown = text) {
	await reply(id, text, shown);
}

/** The user gives a question no answer: its Bud is told so, to go on without one. */
export async function skip(id: string) {
	await reply(id, "I'm skipping this question.", "Skipped", true);
}

async function reply(id: string, text: string, shown: string, skipped?: boolean) {
	const item = inbox.items.find((i) => i.id === id);
	const b = item ? bots.get(item.bud) : undefined;
	if (!item || !b) throw new BotError("That question is gone.", "not_found");
	if (item.answer) throw new BotError("That's answered already.", "exists");
	const said = text.trim();
	if (!said) throw new BotError("Say the answer.", "missing");
	// Kept before it's sent: the message may be on its way to the agent before Tell says it went.
	const by: Reply = { id: newId(), text: said, at: Date.now(), skipped };
	put(inbox.items.map((i) => (i.id === id ? { ...i, answer: clip(shown, ANSWER_MAX), read: true, by } : i)));
	heardUser(b.thread);
	try {
		await call("Tell", { thread: b.thread, text: said });
	} catch (e) {
		change(by.id, open);
		throw e;
	}
}

/** The user writes back to what a Bud said, from the Inbox. */
export async function writeBack(id: string, text: string) {
	const item = inbox.items.find((i) => i.id === id);
	const b = item ? bots.get(item.bud) : undefined;
	if (!item || !b) throw new BotError("That's gone from the inbox.", "not_found");
	const said = text.trim();
	if (!said) throw new BotError("Say what to tell it.", "missing");
	const back: Back = { text: said, at: Date.now() };
	const edit = (f: (had: Back[]) => Back[]) => put(inbox.items.map((i) => (i.id === id ? { ...i, read: true, back: f(i.back ?? []) } : i)));
	// Kept before it's sent, as an answer is (reply): its message is known by it.
	edit((had) => [...had, back].slice(-BACK_MAX));
	heardUser(b.thread);
	try {
		await call("Tell", { thread: b.thread, text: said });
	} catch (e) {
		edit((had) => had.filter((x) => x.at !== back.at));
		throw e;
	}
}

/** What the agent is told with a message Buds sent: that it's the user's, written back to what it said; "" for another. */
export function backOf(b: Bot, text: string): string {
	const said = text.trim();
	const i = inbox.items.find((x) => x.bud === b.id && x.back?.some((r) => r.text === said));
	return i ? `[Buds: the user wrote this from Buds' Inbox, back to what you said: "${i.title}".]` : "";
}

/** Whose word a message Buds sent to b's thread is, the user's: the question it answers, or what they wrote back; undefined for Buds' own. */
export const saidWith = (b: Bot, item: number): Item | undefined =>
	inbox.items.find((i) => i.bud === b.id && (i.sent === item || i.back?.some((r) => r.item === item)));

/** What the user wrote to a Bud with none of its questions open, by its thread, until its agent has it: a question asked since isn't answered by it. */
const plain = new Map<string, { text: string; item?: number }[]>();

/** Whether what the user wrote to thread, on its way to its agent, was sent with no question open. */
export const isPlain = (thread: string, text: string) => !!plain.get(thread)?.some((m) => m.text === text.trim());

/** What's picked on each open question's card and not sent, on one line: what the user writes in the composer goes with it. */
const picks = new Map<string, string>();

/** The user picked shown on the card of question id; nothing, "". */
export function picking(id: string, shown: string) {
	for (const k of picks.keys()) if (!inbox.items.some((i) => i.id === k)) picks.delete(k);
	if (shown) picks.set(id, shown);
	else picks.delete(id);
}

/** An answer written in the composer as the question shows it, after what was picked on its card. */
const withPick = (picked: string | undefined, said: string) => clip(picked ? `${picked}. ${said}` : said, ANSWER_MAX);

/**
 * The user wrote to b's thread: their message answers the questions open as
 * they sent it, all of them, so one reply is all they write. Which of them
 * it speaks to its agent can tell, and opens the others again (reopen).
 */
export function wrote(b: Bot, text: string) {
	const said = text.trim();
	if (!said) return;
	const qs = new Set(openQuestions(b.id).map((q) => q.id));
	if (!qs.size) return void plain.set(b.thread, [...(plain.get(b.thread) ?? []), { text: said }]);
	const by: Reply = { id: newId(), text: said, typed: true, at: Date.now() };
	put(
		inbox.items.map((i) => {
			if (!qs.has(i.id)) return i;
			const picked = picks.get(i.id);
			return { ...i, answer: withPick(picked, said), picked, read: true, typed: true, by };
		}),
	);
}

/**
 * A message of the user's (or, mine, one Buds sent) is in b's thread, as
 * item, on its way to its agent. The message hook may have run for it
 * already: it's known by its words then, else it was sent now.
 */
export function added(b: Bot, item: number, text: string, mine: boolean) {
	const said = text.trim();
	const known = () => {
		const r = onTheirWay(b.thread).find(({ reply }) => !!reply.typed !== mine && !reply.item && reply.text === said);
		if (r) change(r.reply.id, (i) => ({ ...i, by: { ...i.by!, item }, sent: mine ? item : undefined }));
		const back = mine && !r ? inbox.items.find((i) => i.bud === b.id && i.back?.some((x) => !x.item && x.text === said)) : undefined;
		if (back) {
			const at = back.back!.find((x) => !x.item && x.text === said)!.at;
			put(inbox.items.map((i) => (i.id === back.id ? { ...i, back: i.back!.map((x) => (x.at === at ? { ...x, item } : x)) } : i)));
		}
		const m = mine ? undefined : plain.get(b.thread)?.find((x) => !x.item && x.text === said);
		if (m) m.item = item;
		return !!(r || m);
	};
	if (known() || mine) return;
	wrote(b, said);
	known();
}

/**
 * What the agent is told with a message of thread's: the questions it
 * answers, "" for none. mine is whether Buds sent it. Two of the same words
 * take their questions in the order they were sent; one handed over again,
 * as a turn ended before it took it, is told them again.
 */
export function answersOf(b: Bot, text: string, mine: boolean): string {
	const same = onTheirWay(b.thread).filter(({ reply }) => !!reply.typed !== mine && reply.text === text.trim());
	const got = same.find(({ reply }) => !handed.has(reply.id)) ?? (mine || !isPlain(b.thread, text) ? same[0] : undefined);
	if (!got) return "";
	handed.add(got.reply.id);
	const { reply, items } = got;
	const names = items.map((i) => `"${i.title}" (${i.id})${i.picked ? `, where they had picked: ${i.picked}` : ""}`).join("; ");
	const many = items.length > 1;
	const since = Math.floor((Date.now() - reply.at) / 60_000);
	const when = since > 0 ? `, sent ${since} min ago` : "";
	if (reply.read)
		return `[Buds: you have this answer already: you read it with \`swarm buds\`. It's the same one${when}, to your question${many ? "s" : ""} ${names}; nothing new to do.]`;
	if (reply.skipped)
		return `[Buds: the user skipped your question ${names}${when}: they gave no answer. Go on without one where you can, leave what needed their yes undone, and don't ask it again unless something changes.]`;
	if (!reply.typed) return `[Buds: this message is the user's answer to your question ${names}${when}.]`;
	return many
		? `[Buds: the user wrote this${when} with ${items.length} questions of yours open, and it answers them: ${names}. Any it doesn't speak to, open again with \`swarm buds reopen ID\`.]`
		: `[Buds: the user wrote this${when} with your question open, and it answers it: ${names}. If it doesn't speak to it, open it again with \`swarm buds reopen ID\`.]`;
}

/** What Swarm says of thread's messages: a reply the agent has is done with; one that never reached it leaves its questions open. */
export function followReply(thread: string, type: string, item: number, text?: string) {
	const m = plain.get(thread);
	if (m?.some((x) => x.item === item)) {
		if (type === "item.edited") return void plain.set(thread, m.map((x) => (x.item === item ? { text: (text ?? x.text).trim(), item } : x)));
		const rest = m.filter((x) => x.item !== item);
		return void (rest.length ? plain.set(thread, rest) : plain.delete(thread));
	}
	const r = onTheirWay(thread).find(({ reply }) => reply.item === item)?.reply;
	if (!r) return;
	switch (type) {
		case "prompt.delivered":
		case "item.steered":
			handed.delete(r.id);
			change(r.id, done);
			break;
		case "item.edited":
			if (text) change(r.id, (i) => ({ ...i, answer: withPick(i.picked, text), by: { ...i.by!, text: text.trim() } }));
			break;
		case "item.unsent":
		case "item.removed":
			handed.delete(r.id);
			change(r.id, r.read ? done : open);
	}
}

/** What b's agent reads of an answer on its way to it, as it asks. */
export interface Answered {
	item: Item;
	/** Whether the answer is in the message the agent gets next, told as its answer: it isn't said here too. */
	coming: boolean;
}

/**
 * b's agent reads its answers (swarm buds questions, inbox): those not yet
 * with it are its now. The message Buds sent for one is taken back; one
 * that can't be, as the user's own, says as it arrives that the agent has it.
 */
export async function take(b: Bot): Promise<Answered[]> {
	const out: Answered[] = [];
	for (const { reply, items } of onTheirWay(b.thread)) {
		const coming = handed.has(reply.id);
		for (const item of items) out.push({ item, coming });
		if (coming) continue;
		change(reply.id, (i) => ({ ...i, by: { ...i.by!, read: true } }));
		if (!reply.typed && reply.item) await takeBack(b.thread, reply.item);
	}
	return out;
}

/** The messages of Buds' own to take back once their thread goes on: Swarm refused the agent that read them. */
const toTakeBack = new Map<string, number[]>();

/** Takes back a message Buds sent, still waiting: one that isn't any more says itself that the agent has its answer (answersOf). */
async function takeBack(thread: string, item: number) {
	try {
		await call("Unqueue", { thread, item });
	} catch {
		// From 0.13 a plugin takes nothing back for an agent: Buds does it itself, as the step that read it ends (wentOn).
		toTakeBack.set(thread, [...(toTakeBack.get(thread) ?? []), item]);
	}
}

/** Something happened in thread: the answers its agent read are taken back. */
export function wentOn(thread: string) {
	const items = toTakeBack.get(thread);
	if (!items) return;
	toTakeBack.delete(thread);
	for (const item of items) void call("Unqueue", { thread, item }).catch(() => {});
}

/** b's agent says the user's message didn't answer a question of its: it's open again. Not one they answered on its card. */
export function reopen(b: Bot, id: string): Item {
	const q = inbox.items.find((i) => i.id === id && i.bud === b.id && i.kind === "question");
	if (!q) throw new BotError(`${b.name} has no question ${id}.`, "not_found");
	if (!q.answer) return q;
	if (!q.typed) throw new BotError("The user answered that one itself: ask another if you need to.", "forbidden");
	put(inbox.items.map((i) => (i.id === id ? open(i) : i)));
	return q;
}

/**
 * As Buds starts: the messages still on their way to a Bud with questions,
 * read from its thread, as what became of them meanwhile wasn't heard. A
 * reply the agent has is done with; one that never reached it leaves its
 * questions open.
 */
export async function settleReplies() {
	const started = Date.now();
	const asked = new Set(inbox.items.filter((i) => i.kind === "question" && (i.by || !i.answer)).map((i) => i.bud));
	await Promise.all(
		[...asked].map(async (id) => {
			const thread = bots.get(id)?.thread;
			const t = thread ? (await call("Thread", { thread }).catch(() => undefined))?.thread : undefined;
			if (!thread || !t) return;
			const queued = (t.items ?? []).filter((it) => it && t.queue?.includes(it.id));
			for (const { reply } of onTheirWay(thread)) {
				// One sent since is followed as it goes.
				if (reply.at >= started) continue;
				// Stopped before its item was known: its latest message of these words.
				const it = t.items?.findLast((x) => x && (reply.item ? x.id === reply.item : x.kind === "user" && x.text === reply.text && Date.parse(x.time) >= reply.at - 1000));
				if (it && queued.includes(it)) change(reply.id, (i) => ({ ...i, by: { ...i.by!, item: it.id }, sent: reply.typed ? undefined : it.id }));
				else change(reply.id, it && !it.unsent ? (i) => done({ ...i, sent: reply.typed ? undefined : it.id }) : open);
			}
			const known = new Set(onTheirWay(thread).map(({ reply }) => reply.item));
			const rest = queued.filter((it) => !known.has(it!.id) && it!.kind === "user" && !it!.from && !it!.plugin && !it!.own);
			if (rest.length && !plain.has(thread)) plain.set(thread, rest.map((it) => ({ text: (it!.text ?? "").trim(), item: it!.id })));
		}),
	);
}

export function markRead(ids: string[] | "all") {
	if (!inbox.items.some((i) => !i.read && (ids === "all" || ids.includes(i.id)))) return;
	put(inbox.items.map((i) => (ids === "all" || ids.includes(i.id) ? { ...i, read: true } : i)));
}

/** Forgets a Bud's items as it goes. */
export function forgetBud(bud: string) {
	for (const i of inbox.items) if (i.bud === bud && i.by) handed.delete(i.by.id);
	if (inbox.items.some((i) => i.bud === bud)) put(inbox.items.filter((i) => i.bud !== bud));
}
