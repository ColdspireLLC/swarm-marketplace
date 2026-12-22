// Reading X through Grok: Grok Build's X tools (x_user_search,
// x_keyword_search, x_semantic_search, x_thread_fetch) on the user's own
// Grok plan, asked headless with a JSON schema for what comes back. Nothing
// here reaches X's API, which is paid.
//
// `grok -p PROMPT --json-schema SCHEMA --output-format json` prints one JSON
// object whose text holds the answer. Grok sometimes writes an empty answer
// first (a tool call that was rate-limited, then retried), so the text can
// hold more than one object: the last that parses is the answer.
//
// Tests set grokAnswers to what Grok answers in their place (fake.ts): an
// account's read by its handle, a search's, a post's. Each goes through
// the same parsing as Grok's text, the empty object first included.
import { process, settings } from "swarm";

export class GrokError extends Error {
	constructor(
		message: string,
		/** missing: Grok isn't installed; signedOut: it is, signed out; limited: its plan's limit; failed: anything else. */
		readonly kind: "missing" | "signedOut" | "limited" | "failed",
	) {
		super(message);
	}
}

/** A post as Grok's tools tell it. */
export interface Post {
	id: string;
	handle: string;
	/** The author's profile picture's address, "" for none. */
	avatar?: string;
	name: string;
	/** RFC 3339. */
	created: string;
	text: string;
	likes: number;
	reposts: number;
	replies: number;
	quotes: number;
	views: number;
	bookmarks: number;
}

/** A post found for a watch, with what Grok made of it. */
export interface Found extends Post {
	kind: Kind;
	/** How well it fits the user's audience and what they offer, 0 to 1. */
	fit: number;
	/** Why it's worth the user's time, in a sentence. */
	why: string;
}

export type Kind = "question" | "looking" | "mention" | "trending" | "other";
export const KINDS: Kind[] = ["question", "looking", "mention", "trending", "other"];

const int = { type: "integer" };
const str = { type: "string" };
const postProps = {
	id: { type: "string", description: "The post's numeric ID, as the tool gave it" },
	handle: { type: "string", description: "The author's handle, without @" },
	avatar: { type: "string", description: "The author's Avatar address as the tool gave it, \"\" for none" },
	name: str,
	created: { type: "string", description: "When it was posted, as RFC 3339 (2026-12-21T16:37:01Z)" },
	text: str,
	likes: int,
	reposts: int,
	replies: int,
	quotes: int,
	views: int,
	bookmarks: int,
};
const postSchema = { type: "object", properties: postProps, required: Object.keys(postProps) };
const foundSchema = {
	type: "object",
	properties: {
		...postProps,
		kind: { type: "string", enum: KINDS, description: "question: asks something the user could answer; looking: looks for a tool like the user's; mention: names one of the user's accounts; trending: a big conversation in their space; other" },
		fit: { type: "number", description: "0 to 1: how worth the user's reply it is" },
		why: { type: "string", description: "One plain sentence: why it's worth the user's time, with the number that says so" },
	},
	required: [...Object.keys(postProps), "kind", "fit", "why"],
};
const problems = { type: "array", items: str, description: "Tool calls that failed after retrying, as the tool said" };

const MINUTE = 60_000;

/** Asks Grok, and returns the answer's JSON. */
export async function ask<T>(prompt: string, schema: object, timeout = 6 * MINUTE): Promise<T> {
	const fake = String(settings.get("grokAnswers") ?? "");
	if (fake) return answer<T>(`{}\n\n${JSON.stringify(standIn(JSON.parse(fake), prompt))}`);
	let out;
	try {
		out = await process.run("grok", ["-p", prompt, "--json-schema", JSON.stringify(schema), "--output-format", "json", "--disable-web-search"], { timeout });
	} catch (e) {
		const msg = String((e as Error)?.message ?? e);
		if (/not found|no such file|executable file/i.test(msg)) throw new GrokError("Grok isn't installed on this computer: install Grok Build and sign in with grok.", "missing");
		throw new GrokError(msg, "failed");
	}
	if (out.timedOut) throw new GrokError("Grok took too long and was stopped.", "failed");
	if (out.code !== 0) throw classify(out.stderr || out.stdout);
	let text = "";
	try {
		text = JSON.parse(out.stdout).text ?? "";
	} catch {
		throw new GrokError(`Grok answered with something other than JSON: ${out.stdout.slice(0, 200)}`, "failed");
	}
	return answer<T>(text);
}

/** What the tests' answers say to a prompt, as Grok would. */
function standIn(a: { accounts?: { [handle: string]: unknown }; search?: unknown; post?: unknown }, prompt: string): unknown {
	const acct = /x_user_search for "([^"]+)"/.exec(prompt);
	if (acct) return a.accounts?.[acct[1]!] ?? { found: false, handle: acct[1], name: "", followers: 0, posts: [], mentions: [], problems: [] };
	if (prompt.includes("For each of these X searches")) return a.search ?? { posts: [], problems: [] };
	return a.post ?? { found: false, post: {}, problems: [] };
}

function classify(said: string): GrokError {
	const s = said.trim().slice(0, 400);
	if (/sign ?in|log ?in|unauthori[sz]ed|not authenticated|401/i.test(s)) return new GrokError("Grok is signed out: run grok in a terminal and sign in.", "signedOut");
	if (/usage limit|rate limit|quota|too many requests|429/i.test(s)) return new GrokError(`Grok's plan is at its limit for now: ${s}`, "limited");
	return new GrokError(s || "Grok failed.", "failed");
}

/** The last JSON object in text that parses. */
export function answer<T>(text: string): T {
	const found = objects(text);
	for (let i = found.length - 1; i >= 0; i--) {
		try {
			return JSON.parse(found[i]!) as T;
		} catch {
			// an object cut short: the one before it, then
		}
	}
	throw new GrokError(`Grok's answer had no JSON: ${text.slice(0, 200)}`, "failed");
}

/** The JSON objects at text's top level, as text. */
export function objects(text: string): string[] {
	const out: string[] = [];
	let depth = 0;
	let start = -1;
	let inString = false;
	let escaped = false;
	for (let i = 0; i < text.length; i++) {
		const c = text[i];
		if (inString) {
			if (escaped) escaped = false;
			else if (c === "\\") escaped = true;
			else if (c === '"') inString = false;
			continue;
		}
		if (c === '"') inString = depth > 0;
		else if (c === "{") {
			if (depth === 0) start = i;
			depth++;
		} else if (c === "}" && depth > 0) {
			depth--;
			if (depth === 0) out.push(text.slice(start, i + 1));
		}
	}
	return out;
}

const RULES = `Use only your X tools (x_user_search, x_keyword_search, x_semantic_search, x_thread_fetch). Don't search the web, read or write files, or run commands. If a tool fails with a rate limit (429), wait a moment and call it again, up to three times; then list it under problems. Give counts and IDs exactly as the tools return them; never make one up. Answer with the JSON only.`;

export interface AccountRead {
	found: boolean;
	handle: string;
	name: string;
	followers: number;
	/** Its profile picture's address. */
	avatar: string;
	posts: Post[];
	mentions: Found[];
	problems: string[];
}

/**
 * An account of the user's: its followers, its latest posts with their
 * counts, and who mentioned it lately. about is the Playbook's audience and
 * what the user offers, for judging the mentions.
 */
export function readAccount(handle: string, about: string): Promise<AccountRead> {
	const h = handle.replace(/^@/, "");
	const prompt = `${RULES}

1. Call x_user_search for "${h}". Use only the result whose handle is exactly @${h} (ignoring case): its follower count, display name and Avatar address. If none is exactly @${h}, answer found false, followers 0, and empty lists.
2. Call x_keyword_search with query "from:${h} -is:retweet", mode "Latest", limit 10: these are its posts.
3. Call x_keyword_search with query "@${h} -from:${h}", mode "Latest", limit 10: these are its mentions. For each, judge kind, fit and why for the account's owner.

About the account's owner, for judging: ${about || "a maker of software tools."}`;
	return ask<AccountRead>(prompt, {
		type: "object",
		properties: { found: { type: "boolean" }, handle: str, name: str, followers: int, avatar: { type: "string", description: "Its Avatar address as the tool gave it" }, posts: { type: "array", items: postSchema }, mentions: { type: "array", items: foundSchema }, problems },
		required: ["found", "handle", "name", "followers", "avatar", "posts", "mentions", "problems"],
	});
}

export interface SearchRead {
	posts: Found[];
	problems: string[];
}

/** A watch's searches: what's new for each, judged for the user. */
export function search(queries: string[], about: string, since: string): Promise<SearchRead> {
	const list = queries.map((q) => `- ${JSON.stringify(q)}`).join("\n");
	const prompt = `${RULES}

For each of these X searches, call x_keyword_search with mode "Latest" and limit 10, adding " since:${since}" to the query:
${list}

Leave out reposts, and posts by the same author more than twice. For each post left, judge kind, fit and why for the user.

About the user, for judging: ${about || "a maker of software tools."}`;
	return ask<SearchRead>(prompt, { type: "object", properties: { posts: { type: "array", items: foundSchema }, problems }, required: ["posts", "problems"] });
}

/** One post, by its ID: for a card, or a post of the user's found again. */
export async function readPost(id: string): Promise<Post | null> {
	const prompt = `${RULES}

Call x_thread_fetch with post_id "${id}" and answer with the post whose ID is ${id}: found false if there's none.`;
	const r = await ask<{ found: boolean; post: Post }>(prompt, { type: "object", properties: { found: { type: "boolean" }, post: postSchema }, required: ["found", "post"] });
	return r.found && r.post?.id === id ? r.post : null;
}

/** Whether Grok is there and signed in: what the page says before the first sweep. */
export async function check(): Promise<{ ok: true } | { ok: false; error: GrokError }> {
	if (settings.get("grokAnswers")) return { ok: true };
	try {
		const out = await process.run("grok", ["--version"], { timeout: 20_000 });
		if (out.code !== 0) return { ok: false, error: classify(out.stderr || out.stdout) };
		return { ok: true };
	} catch (e) {
		const msg = String((e as Error)?.message ?? e);
		return { ok: false, error: new GrokError(/not found|no such file|executable file|not granted|permission/i.test(msg) ? "Grok isn't installed on this computer, or X may not run it: install Grok Build, then grant X to run grok." : msg, "missing") };
	}
}
