// X's compose page (its web intent) for a draft's part, and what a post's
// link says: kept apart from Swarm's API, so a unit test reads them.

/** X counts a link as 23 characters, whatever its length. */
export function length(text: string): number {
	return [...text.replace(/https?:\/\/\S+/g, "x".repeat(23))].length;
}

/** An X post's address. */
export const postUrl = (id: string, handle = "i") => `https://x.com/${handle}/status/${id}`;

/** A post's ID from its link (or the ID itself), "" when it isn't one. */
export function idOf(link: string): string {
	const t = link.trim();
	if (/^\d{1,25}$/.test(t)) return t;
	const m = /(?:x|twitter)\.com\/(?:[A-Za-z0-9_]+|i(?:\/web)?)\/status(?:es)?\/(\d{5,25})/i.exec(t);
	return m ? m[1]! : "";
}

/** What a part needs to be posted: its text, what it replies to, what it quotes. */
export interface Composed {
	parts: { text: string }[];
	posted: string[];
	replyTo: string;
	quoteOf: string;
}

/** Which part posts next: the first not yet posted. */
export const nextPart = (d: Composed) => Math.min(d.posted.length, d.parts.length - 1);

/** X's compose page for a draft's part: its text, the post it replies to (the part before, for a thread's), the post it quotes. */
export function intentUrl(d: Composed, part = nextPart(d)): string {
	const p = d.parts[part];
	const q: string[] = [`text=${encodeURIComponent(p?.text ?? "")}`];
	const replyTo = part > 0 ? d.posted[part - 1] : d.replyTo;
	if (replyTo) q.push(`in_reply_to=${replyTo}`);
	if (part === 0 && d.quoteOf) q.push(`url=${encodeURIComponent(postUrl(d.quoteOf))}`);
	return `https://x.com/intent/post?${q.join("&")}`;
}

/** Words of a post's text, as matching goes: no links, no case or punctuation. */
export const words = (t: string) =>
	t
		.toLowerCase()
		.replace(/https?:\/\/\S+/g, " ")
		.replace(/[^\p{L}\p{N}\s]/gu, " ")
		.split(/\s+/)
		.filter(Boolean);

/** How alike a draft's text is to a post's: the share of its first 30 words the post has. */
export function alike(draft: string, post: string): number {
	const x = words(draft).slice(0, 30);
	const y = new Set(words(post));
	if (!x.length) return 0;
	return x.filter((w) => y.has(w)).length / x.length;
}
