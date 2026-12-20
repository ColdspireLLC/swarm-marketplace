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
	/** Where it came from, for a mention or a webhook: "Flux SWARM-451", "Ember". */
	source?: string;
	at: number;
	read: boolean;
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
	ui.notify(`${b.name} asks: ${clip(q, 120)}`, { title: "Buds", href: "swarm://plugin/buds/inbox" });
	return item;
}

/** b's turn ended with a reply: one line of it, in place of its last one not yet read. */
export function replied(b: Bot, markdown: string) {
	const s = summary(markdown);
	if (!s.title) return;
	const item: Item = { id: newId(), bud: b.id, kind: "reply", title: s.title, detail: s.detail, at: Date.now(), read: false };
	put([item, ...inbox.items.filter((i) => !(i.bud === b.id && i.kind === "reply" && !i.read))]);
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

/** The user answers a question: its Bud is told, and the question is done. */
export async function answer(id: string, text: string) {
	const item = inbox.items.find((i) => i.id === id);
	const b = item ? bots.get(item.bud) : undefined;
	if (!item || !b) throw new BotError("That question is gone.", "not_found");
	if (item.answer) throw new BotError("That's answered already.", "exists");
	const said = text.trim();
	if (!said) throw new BotError("Say the answer.", "missing");
	await call("Tell", { thread: b.thread, text: `[Buds: the user answered your question "${item.title}"]\n\n${said}` });
	put(inbox.items.map((i) => (i.id === id ? { ...i, answer: clip(said, 200), read: true } : i)));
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
	if (inbox.items.some((i) => i.bud === bud)) put(inbox.items.filter((i) => i.bud !== bud));
}
