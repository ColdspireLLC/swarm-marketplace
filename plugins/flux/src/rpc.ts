// What other plugins ask of Flux through Swarm's rpc (main.tsx registers
// these): whether it's connected, the comments new in its workspace, and a
// comment posted, all through this plugin's own connection and token. The
// first Flux's, the one Settings sets first. Plain functions of what they
// need of a Flux, with no packages, so its tests call them as they are.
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

/** A comment come new to the copy, by the sync version it was written at. */
export interface Arrival {
	id: string;
	v: number;
}

/** The arrivals kept: a caller that polls every few seconds is never this far behind. */
export const MAX_ARRIVALS = 500;
/** The most comments one call answers: a backlog drains over several. */
export const COMMENTS_PAGE = 50;

/**
 * The comments that came new to a Flux's copy, oldest first, the latest
 * MAX_ARRIVALS of them: what `comments` answers from, without going over
 * the workspace. Flux's sync versions count up per workspace, one per
 * write, and its pulls come in their order.
 */
export class Arrivals {
	readonly list: Arrival[];
	private readonly ids = new Set<string>();

	constructor(list: Arrival[] = []) {
		this.list = list.filter((a) => a && typeof a.id === "string" && typeof a.v === "number").slice(-MAX_ARRIVALS);
		for (const a of this.list) this.ids.add(a.id);
	}

	/** Notes a comment new to the copy, once; whether it was new to this. */
	record(id: string, v: number): boolean {
		if (this.ids.has(id)) return false;
		this.list.push({ id, v });
		this.ids.add(id);
		if (this.list.length > MAX_ARRIVALS) {
			for (const gone of this.list.splice(0, this.list.length - MAX_ARRIVALS)) this.ids.delete(gone.id);
		}
		return true;
	}

	version(id: string): number | undefined {
		return this.ids.has(id) ? this.list.find((a) => a.id === id)?.v : undefined;
	}

	clear() {
		this.list.length = 0;
		this.ids.clear();
	}
}

/**
 * Where a caller is: the workspace, the sync version all comments up to
 * which it was given, and those past it it was given too (its own, posted
 * here and not pulled back yet).
 */
interface Cursor {
	ws: string;
	v: number;
	seen: string[];
}

function encode(c: Cursor): string {
	return [String(c.v), c.ws, ...(c.seen.length ? [c.seen.join(",")] : [])].join(":");
}

function decode(s: string): Cursor {
	const [v = "", ws = "", seen = ""] = s.split(":");
	if (!/^-?\d+$/.test(v) || !ws) throw new Error(`${JSON.stringify(s)} isn't a cursor comments gave.`);
	return { ws, v: Number(v), seen: seen ? seen.split(",") : [] };
}

/**
 * The comments after since, a cursor `comments` gave, oldest first and
 * COMMENTS_PAGE at most, and the cursor past them; without since, none and
 * a cursor for now, so a caller starts from the present. version is the
 * copy's sync version: everything up to it has been pulled. make is a
 * comment's event, null for one deleted since.
 */
export function readSince(arrivals: Arrivals, ws: string, version: number, since: string | undefined, make: (id: string) => CommentEvent | null): { cursor: string; comments: CommentEvent[] } {
	if (since === undefined) return { cursor: encode({ ws, v: version, seen: [] }), comments: [] };
	const at = decode(since);
	// Another workspace's: the default Flux is another now. From the present.
	if (at.ws !== ws) return { cursor: encode({ ws, v: version, seen: [] }), comments: [] };
	const seen = new Set(at.seen);
	const fresh = arrivals.list.filter((a) => a.v > at.v && !seen.has(a.id)).sort((a, b) => a.v - b.v);
	const passed = fresh.slice(0, COMMENTS_PAGE);
	const comments = passed.map((a) => make(a.id)).filter((e): e is CommentEvent => e !== null);
	// Given up to the copy's version, or, a page cut short, to just under its
	// last's, that one and any of the same version noted as seen.
	const last = passed[passed.length - 1];
	const upTo = Math.max(at.v, fresh.length > COMMENTS_PAGE && last ? Math.min(version, last.v - 1) : version);
	const past = new Set<string>();
	for (const id of at.seen) if ((arrivals.version(id) ?? -Infinity) > upTo) past.add(id);
	for (const a of passed) if (a.v > upTo) past.add(a.id);
	return { cursor: encode({ ws, v: upTo, seen: [...past] }), comments };
}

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
