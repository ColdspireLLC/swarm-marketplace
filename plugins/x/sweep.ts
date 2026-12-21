// A sweep: Grok reads each of the user's accounts (its followers, its
// latest posts with their counts, its mentions) and each watch's searches,
// and what it finds is kept. It runs at the Playbook's hours, or when the
// user or an agent asks. One at a time.
//
// After a sweep, drafts the user opened on X are matched to the posts it
// found of theirs, by their text: a draft is posted once each of its posts
// is found, with no link pasted back.
import { schedule, ui } from "swarm";
import * as db from "./db";
import * as grok from "./grok";
import { compact } from "./fmt";
import { about, data, PAGE, reload, syncNav } from "./store";

export interface SweepResult {
	searches: number;
	found: number;
	fresh: number;
	problems: string[];
	error?: string;
}

let running: Promise<SweepResult> | null = null;

export const sweeping = () => !!running;

/** Sweeps now, or joins the one under way. */
export function sweep(): Promise<SweepResult> {
	return (running ??= run().finally(() => {
		running = null;
		data.sweeping = "";
		void reload().then(syncNav);
	}));
}

const DAY = 86400_000;

async function run(): Promise<SweepResult> {
	await reload();
	const id = await db.startSweep();
	const res: SweepResult = { searches: 0, found: 0, fresh: 0, problems: [] };
	const standout: db.Opportunity[] = [];
	const judge = about();
	try {
		let mentions = 0;
		for (const a of data.accounts) {
			data.sweeping = `Reading @${a.handle}`;
			const r = await grok.readAccount(a.handle, judge);
			res.searches += 3;
			res.problems.push(...(r.problems ?? []));
			if (!r.found) {
				res.problems.push(`Grok found no account @${a.handle}.`);
				continue;
			}
			await db.sawAccount(a.handle, r.name || a.name, r.followers | 0);
			// Their own posts, not what they reposted.
			for (const p of r.posts ?? []) if (p?.id && sameHandle(p.handle, a.handle) && !/^RT @/.test(p.text ?? "")) await db.keepPost(p, true);
			for (const f of r.mentions ?? []) {
				if (!f?.id || sameHandle(f.handle, a.handle)) continue;
				res.found++;
				if (await db.keepFound({ ...f, kind: f.kind === "other" ? "mention" : f.kind }, db.MENTIONS)) {
					mentions++;
					standout.push(...(await stands(f.id)));
				}
			}
		}
		if (data.accounts.length) await db.checkedWatch(db.MENTIONS, mentions + (data.watches.find((w) => w.id === db.MENTIONS)?.fresh ?? 0));
		res.fresh += mentions;
		for (const w of data.watches) {
			if (w.kind !== "search" || !w.queries.length) continue;
			data.sweeping = `Searching ${w.name}`;
			const since = db.today(new Date(Math.min(Date.now() - DAY, w.checkedAt ? Date.parse(w.checkedAt) - DAY : Date.now() - 2 * DAY)));
			const r = await grok.search(w.queries, judge, since);
			res.searches += w.queries.length;
			res.problems.push(...(r.problems ?? []));
			let fresh = 0;
			for (const f of r.posts ?? []) {
				if (!f?.id || data.accounts.some((a) => sameHandle(a.handle, f.handle))) continue;
				res.found++;
				if (await db.keepFound(f, w.id)) {
					fresh++;
					standout.push(...(await stands(f.id)));
				}
			}
			await db.checkedWatch(w.id, w.fresh + fresh);
			res.fresh += fresh;
		}
		await matchPosted();
		await db.endSweep(id, res);
	} catch (e) {
		res.error = (e as Error).message;
		if (e instanceof grok.GrokError) data.grok = { kind: e.kind, message: e.message };
		await db.endSweep(id, res);
		return res;
	}
	data.grok = null;
	tell(standout);
	return res;
}

const sameHandle = (a: string, b: string) => a.replace(/^@/, "").toLowerCase() === b.replace(/^@/, "").toLowerCase();

/** A new opportunity that's worth a notification: a good fit with reach, or someone looking for what the user makes. */
async function stands(postId: string): Promise<db.Opportunity[]> {
	const o = await db.opportunity(postId);
	if (!o) return [];
	return (o.kind === "looking" && o.fit >= 0.6) || (o.fit >= 0.7 && o.post.views >= 10_000) ? [o] : [];
}

/** Tells the user of the best few found, at most three a sweep. */
function tell(list: db.Opportunity[]) {
	const best = list.sort((a, b) => b.fit * Math.log10(10 + b.post.views) - a.fit * Math.log10(10 + a.post.views)).slice(0, 3);
	for (const o of best) {
		const what = o.kind === "looking" ? "is looking for what you make" : o.kind === "question" ? "asked something you can answer" : o.kind === "mention" ? "mentioned you" : "is talking about your space";
		ui.notify(`${o.why}${o.post.views ? ` · ${compact(o.post.views)} views` : ""}`, { title: `@${o.post.handle} ${what}`, href: `swarm://plugin/${PAGE}/opportunities/r/${o.post.id}` });
	}
}

/** Words of a post's text, as matching goes: no links, no mentions, no case or punctuation. */
export const words = (t: string) =>
	t
		.toLowerCase()
		.replace(/https?:\/\/\S+/g, " ")
		.replace(/[^\p{L}\p{N}\s]/gu, " ")
		.split(/\s+/)
		.filter(Boolean);

/** How alike two texts are: the share of a's words that b has, in a's order, from its start. */
export function alike(a: string, b: string): number {
	const x = words(a).slice(0, 30);
	const y = new Set(words(b));
	if (!x.length) return 0;
	return x.filter((w) => y.has(w)).length / x.length;
}

/** Drafts the user opened on X, found among their posts: each post's ID kept, and the draft posted once all are. */
export async function matchPosted() {
	const open = await db.drafts(["posting"]);
	if (!open.length) return;
	const since = new Date(Date.now() - 7 * DAY).toISOString();
	const ours = await db.ourPosts(since);
	for (const d of open) {
		const posted = [...d.posted];
		for (let i = posted.length; i < d.parts.length; i++) {
			const p = ours.find((o) => sameHandle(o.handle, d.account) && Date.parse(o.created) >= Date.parse(d.updatedAt) - DAY && alike(d.parts[i]!.text, o.text) >= 0.8 && !posted.includes(o.id));
			if (!p) break;
			posted.push(p.id);
		}
		if (posted.length !== d.posted.length) await markPosted(d, posted);
	}
}

/** Keeps a draft's posted IDs; done once each part has one. */
export async function markPosted(d: db.Draft, posted: string[]): Promise<db.Draft> {
	const done = posted.length >= d.parts.length;
	const next = await db.updateDraft(d.id, { posted, status: done ? "posted" : "posting" });
	if (done && d.opportunity) await db.setOpportunity(d.opportunity, "posted");
	return next;
}

let lastHour = "";

/** Each hour: a sweep at the Playbook's hours; each minute: drafts due. */
export function startSchedules() {
	schedule("sweep", "0 * * * *", async () => {
		const p = data.playbook;
		const now = new Date();
		const hour = `${db.today(now)}T${now.getHours()}`;
		if (!p.started || !p.allow.sweep || !data.accounts.length || !p.sweepAt.includes(now.getHours()) || lastHour === hour) return;
		lastHour = hour;
		await sweep();
	});
	schedule("due", "* * * * *", remind);
	schedule("prune", "17 4 * * *", async () => {
		await db.prune();
		await db.pruneDrafts();
	});
}

/** Tells the user of each scheduled draft that's due, once. */
export async function remind() {
	const list = await db.due();
	for (const d of list) {
		ui.notify(`${d.parts[0]?.text.slice(0, 120) ?? ""}`, { title: `Time to post as @${d.account}: ${d.title}`, href: `swarm://plugin/${PAGE}/drafts/r/${d.id}` });
		await db.updateDraft(d.id, { reminded: true });
	}
	if (list.length) await reload();
}
