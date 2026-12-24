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
	/** A question's answers to tap. */
	options?: string[];
	/** The answer the user gave, once they did. */
	answer?: string;
	/** Whether the answer is what they wrote in the composer with it open, which its agent may say didn't answer it. */
	typed?: boolean;
	/** The message that takes the answer to its Bud's agent, until the agent has it. */
	by?: Reply;
	/** A question's place in its Bud's thread: the item it came after, once read (0 before). */
	after?: number;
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
	/** The key Buds sends it by (Tell's), which Swarm says it's by from then on. */
	id: string;
	/** Whether the user wrote it in the composer, rather than Buds sending it. */
	typed?: boolean;
	/** Its item in the thread's timeline, once it's there. */
	item?: number;
	at: number;
	/** Whether the agent read the answer with swarm buds before the message reached it. */
	read?: boolean;
}

const KEY = "inbox.v1";
export const INBOX_MAX = 64;
export const QUESTION_MAX = 300;
export const CONTEXT_MAX = 600;
export const OPTION_MAX = 40;

export const inbox = ui.store({ items: [] as Item[] });

export const inboxListeners: Array<() => void> = [];
const changed = () => inboxListeners.forEach((f) => f());

export function loadInbox() {
	inbox.items = (storage.get<Item[]>(KEY) ?? []).filter((i) => bots.has(i.bud)).slice(0, INBOX_MAX);
}

function put(items: Item[]) {
	inbox.items = items.slice(0, INBOX_MAX);
	storage.set(KEY, inbox.items);
	changed();
}

const newId = () => Date.now().toString(36) + Math.floor(Math.random() * 1e6).toString(36);

/** b asks the user: a question, a line of context, and two to four answers to tap. */
export function ask(b: Bot, question: string, context: string, options: string[]): Item {
	const q = question.trim();
	if (!q) throw new BotError("Say what to ask: --question.", "missing");
	if (q.length > QUESTION_MAX) throw new BotError(`A question of ${QUESTION_MAX} characters at most.`);
	if (context.length > CONTEXT_MAX) throw new BotError(`Context of ${CONTEXT_MAX} characters at most.`);
	const opts = options.map((o) => o.trim()).filter(Boolean);
	if (opts.length === 1 || opts.length > 4) throw new BotError("Give two to four --option answers, or none.");
	if (opts.some((o) => o.length > OPTION_MAX))
		throw new BotError(`Keep each answer to ${OPTION_MAX} characters: a few words the user taps.`);
	const item: Item = {
		id: newId(),
		bud: b.id,
		kind: "question",
		title: q,
		detail: context.trim(),
		options: opts.length ? opts : undefined,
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
	const { answer: _a, by: _b, typed: _t, ...q } = i;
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

/** The user answers a question: its Bud is told, in their words, and the question is done. */
export async function answer(id: string, text: string) {
	const item = inbox.items.find((i) => i.id === id);
	const b = item ? bots.get(item.bud) : undefined;
	if (!item || !b) throw new BotError("That question is gone.", "not_found");
	if (item.answer) throw new BotError("That's answered already.", "exists");
	const said = text.trim();
	if (!said) throw new BotError("Say the answer.", "missing");
	// Kept before it's sent: the message may be on its way to the agent before Tell says it went.
	const by: Reply = { id: newId(), at: Date.now() };
	put(inbox.items.map((i) => (i.id === id ? { ...i, answer: clip(said, 200), read: true, by } : i)));
	heardUser(b.thread);
	try {
		await call("Tell", { thread: b.thread, text: said, key: by.id });
	} catch (e) {
		change(by.id, open);
		throw e;
	}
}

/** A message on its way to a Bud's agent, as Swarm tells of it: in its thread's timeline, and to the message hook. */
export interface Sent {
	item: number;
	/** The key its sender named it by: Buds' own, its reply's. */
	key?: string;
	text: string;
	/** What the plugins asked in the thread as the user sent it. */
	asks?: { plugin: string; id: string }[];
}

/** A question's ask in its thread's dock (ui.ask), by its own id. */
export const askId = (question: string) => "q-" + question;

/**
 * A message of the user's to b, or one Buds sent, is on its way to its
 * agent: the reply it is, undefined for none. What the user wrote answers
 * the questions docked as they sent it, all of them, so one reply is all
 * they write; which of them it speaks to its agent can tell, and opens the
 * others again (reopen). Told of twice, it's one reply.
 */
export function replying(b: Bot, m: Sent): Reply | undefined {
	const by = onTheirWay(b.thread).find(({ reply }) => reply.item === m.item || (!!m.key && reply.id === m.key))?.reply;
	if (by) {
		if (!by.item) change(by.id, (i) => ({ ...i, by: { ...i.by!, item: m.item } }));
		return by;
	}
	const docked = new Set((m.asks ?? []).filter((a) => a.plugin === "buds").map((a) => a.id));
	const qs = new Set(openQuestions(b.id).filter((q) => docked.has(askId(q.id))).map((q) => q.id));
	if (!qs.size) return undefined;
	const reply: Reply = { id: newId(), typed: true, item: m.item, at: Date.now() };
	put(inbox.items.map((i) => (qs.has(i.id) ? { ...i, answer: clip(m.text.trim(), 200), read: true, typed: true, by: reply } : i)));
	return reply;
}

/** What the agent is told with a message to b, as it's given it: the questions it answers, "" for none. */
export function answersOf(b: Bot, m: Sent): string {
	const id = replying(b, m)?.id;
	const got = onTheirWay(b.thread).find(({ reply }) => reply.id === id);
	if (!got) return "";
	handed.add(got.reply.id);
	const { reply, items } = got;
	const names = items.map((i) => `"${i.title}" (${i.id})`).join(", ");
	const many = items.length > 1;
	if (reply.read)
		return `[Buds: you have this answer already: you read it with \`swarm buds\`. It's the same one, to your question${many ? "s" : ""} ${names}; nothing new to do.]`;
	if (!reply.typed) return `[Buds: this message is the user's answer to your question ${names}.]`;
	return many
		? `[Buds: the user wrote this with ${items.length} questions of yours open, and it answers them: ${names}. Any it doesn't speak to, open again with \`swarm buds reopen ID\`.]`
		: `[Buds: the user wrote this with your question open, and it answers it: ${names}. If it doesn't speak to it, open it again with \`swarm buds reopen ID\`.]`;
}

/** What Swarm says of thread's messages: a reply the agent has is done with; one that never reached it leaves its questions open. */
export function followReply(thread: string, type: string, item: number, text?: string) {
	const r = onTheirWay(thread).find(({ reply }) => reply.item === item)?.reply;
	if (!r) return;
	switch (type) {
		case "prompt.delivered":
		case "item.steered":
			handed.delete(r.id);
			change(r.id, done);
			break;
		case "item.edited":
			if (text) change(r.id, (i) => ({ ...i, answer: clip(text, 200) }));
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
		// One that no longer waits says itself that the agent has its answer (answersOf).
		if (!reply.typed && reply.item) await call("Unqueue", { thread: b.thread, item: reply.item }).catch(() => {});
	}
	return out;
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
 * As Buds starts: what became meanwhile of the replies it left on their
 * way, read from their threads. One the agent has is done with; one that
 * never reached it leaves its questions open.
 */
export async function settleReplies() {
	const left = inbox.items.filter((i) => i.by);
	const threads = new Set(left.map((i) => bots.get(i.bud)?.thread).filter((t): t is string => !!t));
	await Promise.all(
		[...threads].map(async (thread) => {
			const t = (await call("Thread", { thread }).catch(() => undefined))?.thread;
			if (!t) return;
			for (const { reply } of onTheirWay(thread)) {
				// One sent since is followed as it goes.
				if (!left.some((i) => i.by!.id === reply.id)) continue;
				const it = t.items?.find((x) => x && (x.id === reply.item || x.key === reply.id));
				if (it && t.queue?.includes(it.id)) change(reply.id, (i) => ({ ...i, by: { ...i.by!, item: it.id } }));
				else change(reply.id, it && !it.unsent ? done : open);
			}
		}),
	);
}

export function markRead(ids: string[] | "all") {
	if (!inbox.items.some((i) => !i.read && (ids === "all" || ids.includes(i.id)))) return;
	put(inbox.items.map((i) => (ids === "all" || ids.includes(i.id) ? { ...i, read: true } : i)));
}

/** A question the user would rather leave: it goes from Needs you, and its Bud hears nothing. */
export function dismiss(id: string) {
	put(inbox.items.filter((i) => i.id !== id));
}

/** Forgets a Bud's items as it goes. */
export function forgetBud(bud: string) {
	for (const i of inbox.items) if (i.bud === bud && i.by) handed.delete(i.by.id);
	if (inbox.items.some((i) => i.bud === bud)) put(inbox.items.filter((i) => i.bud !== bud));
}
