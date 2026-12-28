// What other plugins ask of Flux through Swarm's rpc (main.tsx registers
// these): whether it's connected, the comments new in its workspace (from a
// cursor, as since.ts keeps them), and a comment posted, all through this
// plugin's own connection and token. The first Flux's, the one Settings
// sets first. The issues created or relabelled are changes.ts's. Plain
// functions of what they need of a Flux, with no packages, so its tests
// call them as they are.
import { parseCommentAgent, type CommentAgent } from "./agent";
import type { Comment, Issue } from "./contract";

/** A comment new to the workspace, as `comments` answers it. */
export interface CommentEvent {
	id: string;
	issue: { id: string; key: string; title: string; url: string };
	/** The Flux member whose comment it is. */
	author: { id: string; username: string; name: string } | null;
	markdown: string;
	/** The agent that wrote it for its author, if one did. */
	agent: { name: string; provider: string } | null;
	createdAt: string;
}

/** The most comments one call answers: a backlog drains over several. */
export const COMMENTS_PAGE = 50;

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** What status answers of a Flux. */
export interface StatusSource {
	state: string;
	baseUrl: string;
	workspace: { id: string; name: string } | null;
	me: { id: string; username: string; name: string } | null;
}

export function statusOf(flux: StatusSource) {
	return {
		connected: flux.state === "ready",
		...(flux.baseUrl ? { url: flux.baseUrl } : {}),
		...(flux.workspace ? { workspace: { id: flux.workspace.id, name: flux.workspace.name } } : {}),
		...(flux.me ? { me: { id: flux.me.id, username: flux.me.username, name: flux.me.name } } : {}),
	};
}

/**
 * The agent a plugin's comment carries: what it said of it with Flux's
 * checks, a part that fails them left out, as Flux's app leaves it out.
 * Its provider is "plugin:" and the plugin's id, which Swarm says, never
 * what the plugin sent.
 */
export function agentOf(input: unknown, caller: string): CommentAgent {
	const raw = isObject(input) ? input : {};
	const agent = parseCommentAgent({ name: raw.name, icon: raw.icon, tint: raw.tint, url: raw.url, threadId: raw.threadId, provider: `plugin:${caller}` });
	if (!agent) throw new Error("A comment's agent needs a name: {name, icon?, tint?, url?, threadId?}.");
	return agent;
}

/** What comment needs of a Flux. */
export interface CommentTarget {
	findIssue(ref: string): Issue | null;
	addComment(issueId: string, markdown: string, agent?: CommentAgent | null): Promise<Comment>;
	issueUrl(issue: Issue): string;
}

/** Comments on an issue as the connected account, as `swarm flux comment` does; with an agent, as that agent's. */
export async function postComment(flux: CommentTarget, input: unknown, caller: string): Promise<{ id: string; url: string }> {
	const o = isObject(input) ? input : {};
	const ref = typeof o.issue === "string" ? o.issue.trim() : "";
	const markdown = typeof o.markdown === "string" ? o.markdown : "";
	if (!ref) throw new Error("Say which issue: {issue: \"ABC-12\", markdown}.");
	if (!markdown.trim()) throw new Error("The comment is empty: give its markdown.");
	const agent = o.agent === undefined || o.agent === null ? null : agentOf(o.agent, caller);
	const issue = flux.findIssue(ref);
	if (!issue) throw new Error(`No Flux issue ${ref}.`);
	const comment = await flux.addComment(issue.id, markdown, agent);
	return { id: comment.id, url: flux.issueUrl(issue) };
}

/** The since a caller gave, checked. */
export function sinceOf(input: unknown): string | undefined {
	const since = isObject(input) ? input.since : undefined;
	if (since === undefined || since === null || since === "") return undefined;
	if (typeof since !== "string") throw new Error("since is the cursor a call of comments gave, a string.");
	return since;
}
