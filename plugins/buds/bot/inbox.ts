// What the Buds tell the user, in one place: the questions they ask
// (swarm buds ask, with a few answers to tap), what each said as a turn
// ended, and what reached them from outside (Flux, Ember, a webhook).
// Kept short: the newest 64, each a line or two, never a whole reply.
// What needs the user live (a thread waiting on a permission, a crew
// thread that failed) isn't kept here: it's read from their threads
// (crew.ts), and the Team page and the Inbox show both.
import { call, storage, ui, type Image } from "swarm";
import { bots, type Bot } from "./store";
import { BotError } from "./bots";
import { clip, summary } from "./text";

export { clip, summary };

export type Kind = "question" | "reply" | "mention" | "webhook" | "handoff" | "merged";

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
	/** The key Buds sends it by (Tell's), which Swarm says it's by from then on. */
	id: string;
	/** Whether the user wrote it in the composer, rather than Buds sending it. */
	typed?: boolean;
	/** Its item in the thread's timeline, once it's there. */
	item?: number;
	at: number;
	/** Whether the agent read the answer with swarm buds before the message reached it. */
	read?: boolean;
	/** Whether the user gave no answer (skip). */
	skipped?: boolean;
}

/** What the user wrote back to a reply in the Inbox. */
export interface Back {
	/** The key it was sent by, as a reply's (Reply.id). */
	id: string;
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
		throw new BotError(
			"Say which answer you recommend, --recommend \"LABEL\", and why in the context or after its label; --recommend none only where it's the user's taste alone.",
			"missing",
		);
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

/** What names a message Buds sends with the user's words, other than an answer or a word back (by their own IDs). */
const FROM_USER = "user:";
export const userKey = () => FROM_USER + newId();
export const isUserKey = (key?: string) => !!key?.startsWith(FROM_USER);

/**
 * The user's message goes to the Bud of thread now: its reply as this turn
 * ends is for them (replied). Said as its agent gets the message, never as
 * it's sent: one sent while another turn ends would take that turn's words
 * for its answer.
 */
export function heardUser(thread: string) {
	heard.add(thread);
}

/** thread is gone: nothing it says is for the user any more. */
export function forgetHeard(thread: string) {
	heard.delete(thread);
}

// Record only confirmed transfers and merges. Never displace a question
// that is still waiting for the user.
export function milestone(b: Bot, kind: "handoff" | "merged", title: string, detail: string, source?: string) {
	const kept = inbox.items.slice();
	if (kept.length >= INBOX_MAX) {
		const i = kept.findLastIndex((x) => x.kind !== "question" || !!x.answer);
		if (i < 0) return;
		kept.splice(i, 1);
	}
	put([{ id: newId(), bud: b.id, kind, title: clip(title, 140), detail: clip(detail, 200), at: Date.now(), source, read: false }, ...kept]);
}
export function resolved(i: Item) {
	return i.kind === "merged" || (!!i.answer && !i.by?.skipped);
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
	const { answer: _a, by: _b, typed: _t, sent: _s, ...q } = i;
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
export async function answer(id: string, text: string, shown = text, images?: Image[]) {
	await reply(id, text, shown, { images });
}

/** The user gives a question no answer: its Bud is told so, to go on without one. */
export async function skip(id: string) {
	await reply(id, "I'm skipping this question.", "Skipped", { skipped: true });
}

async function reply(id: string, text: string, shown: string, { skipped, images }: { skipped?: boolean; images?: Image[] }) {
	const item = inbox.items.find((i) => i.id === id);
	const b = item ? bots.get(item.bud) : undefined;
	if (!item || !b) throw new BotError("That question is gone.", "not_found");
	if (item.answer) throw new BotError("That's answered already.", "exists");
	const said = text.trim();
	if (!said) throw new BotError("Say the answer.", "missing");
	// Kept before it's sent: the message may be on its way to the agent before Tell says it went.
	const by: Reply = { id: newId(), at: Date.now(), skipped };
	put(inbox.items.map((i) => (i.id === id ? { ...i, answer: clip(shown, ANSWER_MAX), read: true, by } : i)));
	try {
		// Pictures in their own answer go with it.
		if (images?.length) await call("SendImages", { thread: b.thread, text: said, images, key: by.id });
		else await call("Tell", { thread: b.thread, text: said, key: by.id });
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
	const back: Back = { id: newId(), text: said, at: Date.now() };
	const edit = (f: (had: Back[]) => Back[]) => put(inbox.items.map((i) => (i.id === id ? { ...i, read: true, back: f(i.back ?? []) } : i)));
	// Kept before it's sent, as an answer is (reply): its message is known by it.
	edit((had) => [...had, back].slice(-BACK_MAX));
	try {
		await call("Tell", { thread: b.thread, text: said, key: back.id });
	} catch (e) {
		edit((had) => had.filter((x) => x.id !== back.id));
		throw e;
	}
}

/** What the agent is told with a message Buds sent: that it's the user's, written back to what it said; "" for another. */
export function backOf(b: Bot, m: Sent): string {
	const i = m.key ? inbox.items.find((x) => x.bud === b.id && x.back?.some((r) => r.id === m.key)) : undefined;
	return i ? `[Buds: the user wrote this from Buds' Inbox, back to what you said: "${i.title}".]` : "";
}

/** Whose word a message Buds sent to b's thread is, the user's: the question it answers, or what they wrote back; undefined for Buds' own. */
export const saidWith = (b: Bot, item: number): Item | undefined =>
	inbox.items.find((i) => i.bud === b.id && (i.sent === item || i.back?.some((r) => r.item === item)));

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
		if (!by.item) change(by.id, (i) => ({ ...i, by: { ...i.by!, item: m.item }, sent: by.typed ? undefined : m.item }));
		return by;
	}
	// What the user wrote back in the Inbox answers no question: its place in the thread is kept, to show there as theirs.
	if (m.key && inbox.items.some((i) => i.back?.some((r) => r.id === m.key))) {
		put(inbox.items.map((i) => (i.back ? { ...i, back: i.back.map((r) => (r.id === m.key ? { ...r, item: m.item } : r)) } : i)));
		return undefined;
	}
	const docked = new Set((m.asks ?? []).filter((a) => a.plugin === "buds").map((a) => a.id));
	const qs = new Set(
		openQuestions(b.id)
			.filter((q) => docked.has(askId(q.id)))
			.map((q) => q.id),
	);
	if (!qs.size) return undefined;
	const reply: Reply = { id: newId(), typed: true, item: m.item, at: Date.now() };
	put(inbox.items.map((i) => (qs.has(i.id) ? { ...i, answer: clip(m.text.trim(), ANSWER_MAX), read: true, typed: true, by: reply } : i)));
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
	if (reply.skipped)
		return `[Buds: the user skipped your question ${names}: they gave no answer. Go on without one where you can, leave what needed their yes undone, and don't ask it again unless something changes.]`;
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
			if (text) change(r.id, (i) => ({ ...i, answer: clip(text, ANSWER_MAX) }));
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
				const sent = reply.typed ? undefined : it?.id;
				if (it && t.queue?.includes(it.id)) change(reply.id, (i) => ({ ...i, by: { ...i.by!, item: it.id }, sent }));
				else change(reply.id, it && !it.unsent ? (i) => done({ ...i, sent }) : open);
			}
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
