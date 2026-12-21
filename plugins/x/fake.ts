// A Grok the tests run against: a server that answers as `grok -p … --json-schema`
// does, told the prompt and the schema, with made-up accounts and posts. The
// first answer to each prompt holds an empty object before the real one, as
// Grok's does after a rate-limited call it retried. Not part of the plugin.
import type { T } from "swarm/test";

const HOUR = 3600_000;
const iso = (hoursAgo: number) => new Date(Date.now() - hoursAgo * HOUR).toISOString();

export interface FakeGrok {
	url: string;
	prompts: string[];
	/** Posts each account has, newest first: a test adds one as the user "posts" a draft. */
	posts: { [handle: string]: any[] };
	followers: { [handle: string]: number };
}

export const post = (id: string, handle: string, text: string, hoursAgo: number, n: Partial<{ likes: number; reposts: number; replies: number; views: number }> = {}) => ({
	id,
	handle,
	name: handle,
	created: iso(hoursAgo),
	text,
	likes: n.likes ?? 5,
	reposts: n.reposts ?? 1,
	replies: n.replies ?? 2,
	quotes: 0,
	views: n.views ?? 1200,
	bookmarks: 0,
});

export async function grok(t: T): Promise<FakeGrok> {
	const g: FakeGrok = {
		url: "",
		prompts: [],
		followers: { swarmdotdev: 2418 },
		posts: {
			swarmdotdev: [post("1001", "swarmdotdev", "Swarm 0.11: Buds get a face, a studio and a crew", 30, { views: 31000, likes: 390 }), post("1002", "swarmdotdev", "Worktrees per thread, and what we learned", 60, { views: 52000, likes: 640 })],
		},
	};
	const s = await t.server(async (req) => {
		const { prompt } = req.json<{ prompt: string }>();
		g.prompts.push(prompt);
		let body: object;
		const acct = /x_user_search for "([^"]+)"/.exec(prompt);
		if (acct) {
			const h = acct[1]!;
			const known = h in g.followers;
			body = {
				found: known,
				handle: h,
				name: known ? "Swarm" : "",
				followers: g.followers[h] ?? 0,
				posts: g.posts[h] ?? [],
				mentions: known ? [{ ...post("2001", "mayabuilds", "what are people using to run 5+ coding agents at once? tmux is not it", 2, { views: 14000 }), kind: "looking", fit: 0.9, why: "Asks for exactly what Swarm does; no good answer yet." }] : [],
				problems: [],
			};
		} else if (prompt.includes("For each of these X searches")) {
			body = { posts: [{ ...post("3001", "swyx", "anyone else's agent UI fall over past 500 messages?", 1, { views: 31000 }), kind: "question", fit: 0.8, why: "We fixed exactly this in 0.9." }], problems: [] };
		} else body = { found: false, post: post("0", "nobody", "", 0), problems: [] };
		const first = g.prompts.filter((p) => p === prompt).length === 1;
		return { status: 200, headers: { "content-type": "application/json" }, body: JSON.stringify({ text: `${first ? "{}\n\n" : ""}${JSON.stringify(body)}` }) };
	});
	g.url = s.url;
	await t.set("grokApi", s.url);
	return g;
}
