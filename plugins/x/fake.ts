// A Grok the tests run against: what it answers, set as the plugin's
// grokAnswers setting, with made-up accounts and posts. A test changes it
// (a post of the user's added as they "post" a draft) and sets it again.
// Not part of the plugin.
import type { T } from "swarm/test";

const HOUR = 3600_000;
/** A profile picture, as Grok gives its address: here a small blue square, so no test reaches X. */
export const AVATAR = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAIAAACQkWg2AAAAFklEQVR4nGOQnf2BJMQwqmFUw/DVAACWCKgQZXFQmAAAAABJRU5ErkJggg==";
const iso = (hoursAgo: number) => new Date(Date.now() - hoursAgo * HOUR).toISOString();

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

export interface FakeGrok {
	/** Each account's posts, newest first. */
	posts: { [handle: string]: ReturnType<typeof post>[] };
	/** Sets what Grok answers to what's here now. */
	set(): Promise<void>;
}

export async function grok(t: T): Promise<FakeGrok> {
	const g: FakeGrok = {
		posts: {
			swarmdotdev: [post("1001", "swarmdotdev", "Swarm 0.11: Buds get a face, a studio and a crew", 30, { views: 31000, likes: 390 }), post("1002", "swarmdotdev", "Worktrees per thread, and what we learned", 60, { views: 52000, likes: 640 })],
		},
		set: () =>
			t.set(
				"grokAnswers",
				JSON.stringify({
					accounts: {
						swarmdotdev: {
							found: true,
							handle: "swarmdotdev",
							name: "Swarm",
							followers: 2418,
							avatar: AVATAR,
							posts: g.posts.swarmdotdev,
							mentions: [{ ...post("2001", "mayabuilds", "what are people using to run 5+ coding agents at once? tmux is not it", 2, { views: 14000 }), kind: "looking", fit: 0.9, why: "Asks for exactly what Swarm does; no good answer yet." }],
							problems: [],
						},
					},
					search: { posts: [{ ...post("3001", "swyx", "anyone else's agent UI fall over past 500 messages?", 1, { views: 31000 }), kind: "question", fit: 0.8, why: "We fixed exactly this in 0.9." }], problems: [] },
				}),
			),
	};
	await g.set();
	return g;
}
