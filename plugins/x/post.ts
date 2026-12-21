// Posting: the user posts every draft, on X, signed in as the account it's
// for. Post opens X's compose page (its web intent) with the text written,
// a reply to what it answers, and the part's picture on the clipboard to
// paste. A thread goes a post at a time: each next one replies to the one
// before, once its link is pasted back or a sweep finds it.
import { call, threads, ui } from "swarm";
import * as db from "./db";
import { playbook, playbookText } from "./playbook";
import { data, reload, syncNav } from "./store";
import { markPosted } from "./sweep";

export const LIMIT = 280;

/** X counts a link as 23 characters, whatever its length. */
export function length(text: string): number {
	return [...text.replace(/https?:\/\/\S+/g, "x".repeat(23))].length;
}

/** An X post's address. */
export const postUrl = (id: string, handle = "i") => `https://x.com/${handle === "i" ? "i" : handle}/status/${id}`;

/** A post's ID from its link (or the ID itself), "" when it isn't one. */
export function idOf(link: string): string {
	const t = link.trim();
	if (/^\d{5,25}$/.test(t)) return t;
	const m = /(?:x|twitter)\.com\/(?:[A-Za-z0-9_]+|i(?:\/web)?)\/status(?:es)?\/(\d{5,25})/i.exec(t);
	return m ? m[1]! : "";
}

/** Which part posts next: the first not yet posted. */
export const nextPart = (d: db.Draft) => Math.min(d.posted.length, d.parts.length - 1);

/** X's compose page for a draft's part: its text, what it replies to, and the post it quotes. */
export function intentUrl(d: db.Draft, part = nextPart(d)): string {
	const p = d.parts[part];
	const q: string[] = [`text=${encodeURIComponent(p?.text ?? "")}`];
	const replyTo = part > 0 ? d.posted[part - 1] : d.replyTo;
	if (replyTo) q.push(`in_reply_to=${replyTo}`);
	if (part === 0 && d.quoteOf) q.push(`url=${encodeURIComponent(postUrl(d.quoteOf))}`);
	return `https://x.com/intent/post?${q.join("&")}`;
}

/** Whether the next part can go: a part after the first needs the one before it posted. */
export const canPost = (d: db.Draft) => d.status !== "posted" && d.status !== "discarded" && (d.posted.length === 0 || d.posted.length < d.parts.length);

/**
 * What Post does as X opens: the part's first picture to the clipboard,
 * and the draft marked as being posted. Runs in the click, as the
 * clipboard asks.
 */
export async function opened(d: db.Draft) {
	const part = d.parts[nextPart(d)];
	const pic = part?.media.find((m) => m.mime.startsWith("image/"));
	if (pic) {
		const m = await db.mediaBytes(pic.id);
		if (m) ui.copyImage(m.data);
	}
	if (d.status !== "posting") await db.updateDraft(d.id, { status: "posting" });
	await reload();
	syncNav();
	if (pic) ui.toast(part!.media.length > 1 ? `The first picture is on your clipboard: paste it in X. Save the other ${part!.media.length - 1} from the draft.` : "Its picture is on your clipboard: paste it in X.");
}

/** The link the user pasted back, of the part they just posted. */
export async function pasted(d: db.Draft, link: string): Promise<string> {
	const id = idOf(link);
	if (!id) return "That isn't a link to a post on X.";
	if (d.posted.includes(id)) return "That post is already this draft's.";
	await markPosted(d, [...d.posted, id]);
	await reload();
	syncNav();
	return "";
}

/** Marks a draft posted without links: the user posted it another way. */
export async function postedAnyway(d: db.Draft) {
	await db.updateDraft(d.id, { status: "posted" });
	if (d.opportunity) await db.setOpportunity(d.opportunity, "posted");
	await reload();
	syncNav();
}

// ---- Threads that help ----

const quote = (t: string) => t.split("\n").map((l) => `> ${l}`).join("\n");

/** Starts a thread to do X work: told the Playbook and how to leave drafts, and kept as the crew's. */
export async function startHelper(o: { title: string; task: string; why: string; draft?: string; opportunity?: string }): Promise<string> {
	const p = playbook();
	const prompt = `${o.task}

Here is the user's X Playbook: follow its voice and rules.

${playbookText(p, data.accounts)}

Leave your work as drafts with swarm x (swarm x --help says how; the x skill says more): swarm x draft for a post, a reply or a quote, swarm x thread for a thread. The user posts every draft themselves, so never try to post. Attach a screenshot or a short screen recording when showing the thing beats telling it. When you're done, show the draft with the ::x card swarm x draft prints.`;
	const t = await threads.spawn({ prompt, title: o.title, noProject: true });
	await db.addCrew({ thread: t.id, title: t.title || o.title, why: o.why, draft: o.draft ?? "", opportunity: o.opportunity ?? "" });
	await reload();
	return t.id;
}

/** Draft a reply, or a quote, to an opportunity's post. */
export async function helpWith(o: db.Opportunity, as: "reply" | "quote"): Promise<string> {
	const handle = data.accounts[0]?.handle ?? "";
	const flag = as === "reply" ? `--reply-to ${o.post.id}` : `--quote ${o.post.id}`;
	const task = `Write a ${as === "reply" ? "reply to" : "quote post of"} this post on X by @${o.post.handle} (${o.post.views} views, ${o.post.replies} replies), as ${handle ? `@${handle}` : "the user's account that fits best"}:

${quote(o.post.text)}

Why it's worth answering: ${o.why}

Write something that genuinely helps the people reading it, in the user's voice; no pitch for its own sake. Then leave it with: swarm x draft ${flag}${handle ? ` --account ${handle}` : ""} "…"`;
	return startHelper({ title: `${as === "reply" ? "Reply to" : "Quote"} @${o.post.handle}`, task, why: `${as === "reply" ? "Reply" : "Quote"} for an opportunity`, opportunity: o.post.id });
}

/** Has a thread tighten a draft, and leave it as a new one. */
export async function tighten(d: db.Draft): Promise<string> {
	const text = d.parts.map((p, i) => (d.parts.length > 1 ? `Post ${i + 1}:\n${p.text}` : p.text)).join("\n\n");
	const task = `Tighten this ${d.kind} for X, as @${d.account}: shorter, more specific, every post under 280 characters, in the user's voice. Keep its pictures in mind; they stay.

${quote(text)}

Then replace its text with: swarm x edit ${d.id} --part N "…" for each post you change.`;
	return startHelper({ title: `Tighten “${d.title}”`, task, why: "Tighten a draft", draft: d.id });
}

/** How a crew thread stands, as its row says. */
export async function crewStatus(thread: string): Promise<{ title: string; status: string; waiting: string } | null> {
	try {
		const t = await call("ThreadInfo", { thread });
		return { title: t.title, status: t.status, waiting: t.waiting ?? "" };
	} catch {
		return null;
	}
}
