// What X keeps, in the plugin's SQLite database: the user's accounts and a
// count of their followers each day, the posts sweeps found (theirs, with
// counts, and others' worth answering), the watches, the drafts and their
// pictures, and the threads it started.
import { storage, type SQLValue } from "swarm";
import type { Found, Kind, Post } from "./grok";
import { dayKey } from "./zone";

const MIGRATIONS = [
	`CREATE TABLE accounts (handle TEXT PRIMARY KEY COLLATE NOCASE, name TEXT NOT NULL DEFAULT '', followers INTEGER, note TEXT NOT NULL DEFAULT '', added_at TEXT NOT NULL, checked_at TEXT)`,
	`CREATE TABLE follower_days (handle TEXT NOT NULL COLLATE NOCASE, day TEXT NOT NULL, followers INTEGER NOT NULL, PRIMARY KEY (handle, day))`,
	`CREATE TABLE posts (id TEXT PRIMARY KEY, handle TEXT NOT NULL COLLATE NOCASE, name TEXT NOT NULL DEFAULT '', created TEXT NOT NULL, text TEXT NOT NULL, likes INTEGER NOT NULL DEFAULT 0, reposts INTEGER NOT NULL DEFAULT 0, replies INTEGER NOT NULL DEFAULT 0, quotes INTEGER NOT NULL DEFAULT 0, views INTEGER NOT NULL DEFAULT 0, bookmarks INTEGER NOT NULL DEFAULT 0, ours INTEGER NOT NULL DEFAULT 0, updated_at TEXT NOT NULL)`,
	`CREATE INDEX posts_ours ON posts (ours, created)`,
	`CREATE TABLE opportunities (post_id TEXT PRIMARY KEY, watch TEXT NOT NULL, kind TEXT NOT NULL, fit REAL NOT NULL, why TEXT NOT NULL, found_at TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'new', draft TEXT)`,
	`CREATE INDEX opportunities_status ON opportunities (status, found_at)`,
	`CREATE TABLE watches (id TEXT PRIMARY KEY, name TEXT NOT NULL, kind TEXT NOT NULL, queries TEXT NOT NULL, created_at TEXT NOT NULL, checked_at TEXT, fresh INTEGER NOT NULL DEFAULT 0)`,
	`CREATE TABLE drafts (id TEXT PRIMARY KEY, account TEXT NOT NULL COLLATE NOCASE, title TEXT NOT NULL, kind TEXT NOT NULL, parts TEXT NOT NULL, reply_to TEXT, quote_of TEXT, at TEXT, status TEXT NOT NULL, posted TEXT NOT NULL DEFAULT '[]', by_thread TEXT NOT NULL DEFAULT '', by_name TEXT NOT NULL DEFAULT '', opportunity TEXT, reminded INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)`,
	`CREATE INDEX drafts_status ON drafts (status, at)`,
	`CREATE TABLE media (id TEXT PRIMARY KEY, draft TEXT NOT NULL, part INTEGER NOT NULL, name TEXT NOT NULL, mime TEXT NOT NULL, size INTEGER NOT NULL, data TEXT NOT NULL)`,
	`CREATE INDEX media_draft ON media (draft)`,
	`CREATE TABLE sweeps (id INTEGER PRIMARY KEY AUTOINCREMENT, started TEXT NOT NULL, ended TEXT, searches INTEGER NOT NULL DEFAULT 0, found INTEGER NOT NULL DEFAULT 0, problems TEXT NOT NULL DEFAULT '[]', error TEXT)`,
	`CREATE TABLE crew (thread TEXT PRIMARY KEY, title TEXT NOT NULL, why TEXT NOT NULL, draft TEXT, opportunity TEXT, started_at TEXT NOT NULL)`,
	`ALTER TABLE accounts ADD COLUMN avatar TEXT NOT NULL DEFAULT ''`,
	`ALTER TABLE posts ADD COLUMN avatar TEXT NOT NULL DEFAULT ''`,
	`CREATE TABLE pictures (url TEXT PRIMARY KEY, mime TEXT NOT NULL, data TEXT NOT NULL, used_at TEXT NOT NULL)`,
];

let ready: Promise<void> | null = null;
const db = () => storage.database();
export const open = () => (ready ??= db().migrate(MIGRATIONS));

const now = () => new Date().toISOString();
/** A day as X's search counts them, in UTC; the user's is dayKey (zone.ts). */
export const utcDay = (d = new Date()) => d.toISOString().slice(0, 10);
const num = (v: SQLValue) => (typeof v === "number" ? v : Number(v ?? 0) || 0);
const s = (v: SQLValue) => (v == null ? "" : String(v));
export const newId = (prefix: string) => `${prefix}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

// ---- Accounts ----

export interface Account {
	handle: string;
	name: string;
	/** Its profile picture's address, "" until a sweep reads it. */
	avatar: string;
	followers: number | null;
	note: string;
	addedAt: string;
	checkedAt: string;
}

const account = (r: { [k: string]: SQLValue }): Account => ({ handle: s(r.handle), name: s(r.name), avatar: s(r.avatar), followers: r.followers == null ? null : num(r.followers), note: s(r.note), addedAt: s(r.added_at), checkedAt: s(r.checked_at) });

export const cleanHandle = (h: string) => h.trim().replace(/^@+/, "").replace(/^https?:\/\/(www\.)?(x|twitter)\.com\//i, "").split(/[/?#\s]/)[0]!;
export const validHandle = (h: string) => /^[A-Za-z0-9_]{1,15}$/.test(h);

export async function accounts(): Promise<Account[]> {
	await open();
	return (await db().all(`SELECT * FROM accounts ORDER BY added_at`)).map(account);
}

export async function addAccount(handle: string, note = ""): Promise<Account> {
	await open();
	await db().exec(`INSERT INTO accounts (handle, note, added_at) VALUES (?, ?, ?) ON CONFLICT (handle) DO NOTHING`, [handle, note, now()]);
	return account((await db().get(`SELECT * FROM accounts WHERE handle = ?`, [handle]))!);
}

export async function removeAccount(handle: string) {
	await open();
	await db().exec(`DELETE FROM accounts WHERE handle = ?`, [handle]);
	await db().exec(`DELETE FROM follower_days WHERE handle = ?`, [handle]);
	await db().exec(`UPDATE posts SET ours = 0 WHERE handle = ?`, [handle]);
}

export async function setNote(handle: string, note: string) {
	await open();
	await db().exec(`UPDATE accounts SET note = ? WHERE handle = ?`, [note, handle]);
}

export async function sawAccount(handle: string, name: string, followers: number, avatar = "") {
	await open();
	await db().exec(`UPDATE accounts SET name = ?, followers = ?, avatar = CASE WHEN ? = '' THEN avatar ELSE ? END, checked_at = ? WHERE handle = ?`, [name, followers, avatar, avatar, now(), handle]);
	await db().exec(`INSERT INTO follower_days (handle, day, followers) VALUES (?, ?, ?) ON CONFLICT (handle, day) DO UPDATE SET followers = excluded.followers`, [handle, dayKey(), followers]);
}

/** Each account's count of followers each day, since day. */
export async function followerDays(since: string): Promise<{ handle: string; day: string; followers: number }[]> {
	await open();
	return (await db().all(`SELECT handle, day, followers FROM follower_days WHERE day >= ? ORDER BY day LIMIT 500`, [since])).map((r) => ({ handle: s(r.handle), day: s(r.day), followers: num(r.followers) }));
}

// ---- Posts ----

export interface Stored extends Post {
	ours: boolean;
}

const post = (r: { [k: string]: SQLValue }): Stored => ({
	id: s(r.id),
	handle: s(r.handle),
	name: s(r.name),
	avatar: s(r.avatar),
	created: s(r.created),
	text: s(r.text),
	likes: num(r.likes),
	reposts: num(r.reposts),
	replies: num(r.replies),
	quotes: num(r.quotes),
	views: num(r.views),
	bookmarks: num(r.bookmarks),
	ours: !!num(r.ours),
});

/** Keeps a post as a sweep read it: its counts as they are now. */
export async function keepPost(p: Post, ours: boolean) {
	await open();
	const created = isNaN(Date.parse(p.created)) ? now() : new Date(p.created).toISOString();
	await db().exec(
		`INSERT INTO posts (id, handle, name, created, text, likes, reposts, replies, quotes, views, bookmarks, ours, updated_at, avatar) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
		ON CONFLICT (id) DO UPDATE SET name = excluded.name, avatar = CASE WHEN excluded.avatar = '' THEN avatar ELSE excluded.avatar END, text = excluded.text, likes = excluded.likes, reposts = excluded.reposts, replies = excluded.replies, quotes = excluded.quotes, views = excluded.views, bookmarks = excluded.bookmarks, ours = max(ours, excluded.ours), updated_at = excluded.updated_at`,
		[String(p.id), p.handle.replace(/^@/, ""), p.name ?? "", created, p.text ?? "", p.likes | 0, p.reposts | 0, p.replies | 0, p.quotes | 0, p.views | 0, p.bookmarks | 0, ours ? 1 : 0, now(), p.avatar ?? ""],
	);
}

export async function postById(id: string): Promise<Stored | null> {
	await open();
	const r = await db().get(`SELECT * FROM posts WHERE id = ?`, [id]);
	return r ? post(r) : null;
}

/** The user's posts since a time, newest first. */
export async function ourPosts(since: string, limit = 200): Promise<Stored[]> {
	await open();
	return (await db().all(`SELECT * FROM posts WHERE ours = 1 AND created >= ? ORDER BY created DESC LIMIT ?`, [since, limit])).map(post);
}

// ---- Opportunities ----

export type OppStatus = "new" | "drafted" | "posted" | "dismissed";
export interface Opportunity {
	post: Stored;
	watch: string;
	kind: Kind;
	fit: number;
	why: string;
	foundAt: string;
	status: OppStatus;
	draft: string;
}

const opp = (r: { [k: string]: SQLValue }): Opportunity => ({ post: post(r), watch: s(r.watch), kind: s(r.kind) as Kind, fit: num(r.fit), why: s(r.why), foundAt: s(r.found_at), status: s(r.status) as OppStatus, draft: s(r.draft) });

/** Keeps what a sweep found for a watch; one already kept keeps its status. Whether it's new. */
export async function keepFound(f: Found, watch: string): Promise<boolean> {
	await open();
	await keepPost(f, false);
	const r = await db().exec(`INSERT INTO opportunities (post_id, watch, kind, fit, why, found_at) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (post_id) DO NOTHING`, [String(f.id), watch, f.kind, Math.max(0, Math.min(1, Number(f.fit) || 0)), f.why ?? "", now()]);
	return r.changes > 0;
}

/** Open opportunities (new or drafted), best first; of a watch when given. */
export async function opportunities(opts: { watch?: string; status?: OppStatus[]; limit?: number } = {}): Promise<Opportunity[]> {
	await open();
	const status = opts.status ?? ["new", "drafted"];
	const where = [`o.status IN (${status.map(() => "?").join(",")})`];
	const params: SQLValue[] = [...status];
	if (opts.watch) {
		where.push(`o.watch = ?`);
		params.push(opts.watch);
	}
	params.push(opts.limit ?? 100);
	return (await db().all(`SELECT p.*, o.watch, o.kind, o.fit, o.why, o.found_at, o.status, o.draft FROM opportunities o JOIN posts p ON p.id = o.post_id WHERE ${where.join(" AND ")} ORDER BY o.found_at DESC, o.fit DESC LIMIT ?`, params)).map(opp);
}

export async function opportunity(postId: string): Promise<Opportunity | null> {
	await open();
	const r = await db().get(`SELECT p.*, o.watch, o.kind, o.fit, o.why, o.found_at, o.status, o.draft FROM opportunities o JOIN posts p ON p.id = o.post_id WHERE o.post_id = ?`, [postId]);
	return r ? opp(r) : null;
}

export async function setOpportunity(postId: string, status: OppStatus, draft?: string) {
	await open();
	if (draft !== undefined) await db().exec(`UPDATE opportunities SET status = ?, draft = ? WHERE post_id = ?`, [status, draft, postId]);
	else await db().exec(`UPDATE opportunities SET status = ? WHERE post_id = ?`, [status, postId]);
}

/** Forgets what was dismissed or answered more than a month ago, and others' posts nothing points at. */
export async function prune() {
	await open();
	const month = new Date(Date.now() - 30 * 86400_000).toISOString();
	await db().exec(`DELETE FROM opportunities WHERE found_at < ? AND status IN ('dismissed', 'posted', 'new')`, [month]);
	await db().exec(`DELETE FROM posts WHERE ours = 0 AND updated_at < ? AND id NOT IN (SELECT post_id FROM opportunities) AND id NOT IN (SELECT reply_to FROM drafts WHERE reply_to IS NOT NULL) AND id NOT IN (SELECT quote_of FROM drafts WHERE quote_of IS NOT NULL)`, [month]);
	await db().exec(`DELETE FROM sweeps WHERE started < ?`, [month]);
}

// ---- Watches ----

export interface Watch {
	id: string;
	name: string;
	/** mentions: the user's accounts' mentions, read with each account; search: queries of the user's. */
	kind: "mentions" | "search";
	queries: string[];
	createdAt: string;
	checkedAt: string;
	fresh: number;
}

const watch = (r: { [k: string]: SQLValue }): Watch => ({ id: s(r.id), name: s(r.name), kind: s(r.kind) as Watch["kind"], queries: JSON.parse(s(r.queries) || "[]"), createdAt: s(r.created_at), checkedAt: s(r.checked_at), fresh: num(r.fresh) });

export const MENTIONS = "mentions";

export async function watches(): Promise<Watch[]> {
	await open();
	await db().exec(`INSERT INTO watches (id, name, kind, queries, created_at) VALUES (?, 'Mentions', 'mentions', '[]', ?) ON CONFLICT (id) DO NOTHING`, [MENTIONS, now()]);
	return (await db().all(`SELECT * FROM watches ORDER BY kind = 'mentions' DESC, created_at`)).map(watch);
}

export async function addWatch(name: string, queries: string[]): Promise<Watch> {
	await open();
	const id = newId("w");
	await db().exec(`INSERT INTO watches (id, name, kind, queries, created_at) VALUES (?, ?, 'search', ?, ?)`, [id, name, JSON.stringify(queries), now()]);
	return watch((await db().get(`SELECT * FROM watches WHERE id = ?`, [id]))!);
}

export async function updateWatch(id: string, name: string, queries: string[]) {
	await open();
	await db().exec(`UPDATE watches SET name = ?, queries = ? WHERE id = ? AND kind = 'search'`, [name, JSON.stringify(queries), id]);
}

export async function removeWatch(id: string) {
	await open();
	if (id === MENTIONS) return;
	await db().exec(`DELETE FROM watches WHERE id = ?`, [id]);
	await db().exec(`DELETE FROM opportunities WHERE watch = ? AND status = 'new'`, [id]);
}

export async function checkedWatch(id: string, fresh: number) {
	await open();
	await db().exec(`UPDATE watches SET checked_at = ?, fresh = ? WHERE id = ?`, [now(), fresh, id]);
}

export async function seenWatch(id: string) {
	await open();
	await db().exec(`UPDATE watches SET fresh = 0 WHERE id = ?`, [id]);
}

// ---- Drafts ----

export type DraftKind = "post" | "thread" | "reply" | "quote";
/** draft: not planned; scheduled: at a time, with a reminder; posting: part way through a thread; posted; discarded. */
export type DraftStatus = "draft" | "scheduled" | "posting" | "posted" | "discarded";

export interface MediaRef {
	id: string;
	name: string;
	mime: string;
	size: number;
}

export interface Part {
	text: string;
	media: MediaRef[];
}

export interface Draft {
	id: string;
	account: string;
	title: string;
	kind: DraftKind;
	parts: Part[];
	replyTo: string;
	quoteOf: string;
	at: string;
	status: DraftStatus;
	/** The IDs of the parts posted so far, in order. */
	posted: string[];
	byThread: string;
	byName: string;
	opportunity: string;
	reminded: boolean;
	createdAt: string;
	updatedAt: string;
}

const draft = (r: { [k: string]: SQLValue }): Draft => ({
	id: s(r.id),
	account: s(r.account),
	title: s(r.title),
	kind: s(r.kind) as DraftKind,
	parts: JSON.parse(s(r.parts) || "[]"),
	replyTo: s(r.reply_to),
	quoteOf: s(r.quote_of),
	at: s(r.at),
	status: s(r.status) as DraftStatus,
	posted: JSON.parse(s(r.posted) || "[]"),
	byThread: s(r.by_thread),
	byName: s(r.by_name),
	opportunity: s(r.opportunity),
	reminded: !!num(r.reminded),
	createdAt: s(r.created_at),
	updatedAt: s(r.updated_at),
});

export async function drafts(status: DraftStatus[] = ["draft", "scheduled", "posting"], limit = 200): Promise<Draft[]> {
	await open();
	return (await db().all(`SELECT * FROM drafts WHERE status IN (${status.map(() => "?").join(",")}) ORDER BY coalesce(at, created_at) DESC LIMIT ?`, [...status, limit])).map(draft);
}

export async function draftById(id: string): Promise<Draft | null> {
	await open();
	const r = await db().get(`SELECT * FROM drafts WHERE id = ?`, [id]);
	return r ? draft(r) : null;
}

/** A file to keep with a draft, read as it's kept: several videos at once would be past the plugin's memory. */
export interface NewMedia {
	name: string;
	mime: string;
	read(): Promise<Uint8Array>;
}

export interface NewDraft {
	account: string;
	title?: string;
	kind: DraftKind;
	parts: { text: string; media?: NewMedia[] }[];
	replyTo?: string;
	quoteOf?: string;
	at?: string;
	byThread?: string;
	byName?: string;
	opportunity?: string;
}

export const titleOf = (text: string) => {
	const first = text.trim().split(/\n/)[0]!.trim();
	return first.length > 60 ? first.slice(0, 57).trimEnd() + "…" : first || "Untitled";
};

export async function addDraft(d: NewDraft): Promise<Draft> {
	await open();
	const id = newId("d");
	const parts: Part[] = [];
	try {
		for (let i = 0; i < d.parts.length; i++) {
			const p = d.parts[i]!;
			const media: MediaRef[] = [];
			for (const m of p.media ?? []) media.push(await keepMedia(id, i, m));
			parts.push({ text: p.text, media });
		}
	} catch (e) {
		await db().exec(`DELETE FROM media WHERE draft = ?`, [id]);
		throw e;
	}
	const title = d.title?.trim() || (d.kind === "reply" ? "Reply" : d.kind === "quote" ? "Quote" : titleOf(d.parts[0]?.text ?? ""));
	const t = now();
	await db().exec(`INSERT INTO drafts (id, account, title, kind, parts, reply_to, quote_of, at, status, by_thread, by_name, opportunity, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, [
		id,
		d.account,
		title,
		d.kind,
		JSON.stringify(parts),
		d.replyTo || null,
		d.quoteOf || null,
		d.at || null,
		d.at ? "scheduled" : "draft",
		d.byThread ?? "",
		d.byName ?? "",
		d.opportunity || null,
		t,
		t,
	]);
	if (d.opportunity) await setOpportunity(d.opportunity, "drafted", id);
	return (await draftById(id))!;
}

async function keepMedia(draft: string, part: number, m: NewMedia): Promise<MediaRef> {
	const id = newId("m");
	const data = await m.read();
	await db().exec(`INSERT INTO media (id, draft, part, name, mime, size, data) VALUES (?, ?, ?, ?, ?, ?, ?)`, [id, draft, part, m.name, m.mime, data.length, data.toBase64()]);
	return { id, name: m.name, mime: m.mime, size: data.length };
}

export async function mediaBytes(id: string): Promise<{ name: string; mime: string; data: Uint8Array } | null> {
	await open();
	const r = await db().get(`SELECT name, mime, data FROM media WHERE id = ?`, [id]);
	return r ? { name: s(r.name), mime: s(r.mime), data: Uint8Array.fromBase64(s(r.data)) } : null;
}

export async function addMedia(d: Draft, part: number, m: NewMedia): Promise<Draft> {
	const ref = await keepMedia(d.id, part, m);
	const parts = d.parts.map((p, i) => (i === part ? { ...p, media: [...p.media, ref] } : p));
	return updateDraft(d.id, { parts });
}

export async function removeMedia(d: Draft, mediaId: string): Promise<Draft> {
	await db().exec(`DELETE FROM media WHERE id = ?`, [mediaId]);
	return updateDraft(d.id, { parts: d.parts.map((p) => ({ ...p, media: p.media.filter((m) => m.id !== mediaId) })) });
}

export async function updateDraft(id: string, ch: Partial<Pick<Draft, "account" | "title" | "kind" | "parts" | "at" | "status" | "posted" | "reminded" | "replyTo" | "quoteOf">>): Promise<Draft> {
	await open();
	const sets: string[] = [];
	const params: SQLValue[] = [];
	const put = (col: string, v: SQLValue) => (sets.push(`${col} = ?`), params.push(v));
	if (ch.account !== undefined) put("account", ch.account);
	if (ch.title !== undefined) put("title", ch.title);
	if (ch.kind !== undefined) put("kind", ch.kind);
	if (ch.parts !== undefined) put("parts", JSON.stringify(ch.parts));
	if (ch.replyTo !== undefined) put("reply_to", ch.replyTo || null);
	if (ch.quoteOf !== undefined) put("quote_of", ch.quoteOf || null);
	if (ch.at !== undefined) {
		put("at", ch.at || null);
		put("reminded", 0);
	}
	if (ch.status !== undefined) put("status", ch.status);
	if (ch.posted !== undefined) put("posted", JSON.stringify(ch.posted));
	if (ch.reminded !== undefined) put("reminded", ch.reminded ? 1 : 0);
	put("updated_at", now());
	await db().exec(`UPDATE drafts SET ${sets.join(", ")} WHERE id = ?`, [...params, id]);
	return (await draftById(id))!;
}

/** Discards a draft: its pictures go at once; it stays a month, for Undo. */
export async function discardDraft(id: string) {
	await open();
	await db().exec(`DELETE FROM media WHERE draft = ?`, [id]);
	const d = await draftById(id);
	await db().exec(`UPDATE drafts SET status = 'discarded', parts = ?, updated_at = ? WHERE id = ?`, [JSON.stringify((d?.parts ?? []).map((p) => ({ text: p.text, media: [] }))), now(), id]);
	if (d?.opportunity) await setOpportunity(d.opportunity, "new", "");
}

/** Forgets drafts discarded or posted more than a month ago, and their pictures. */
export async function pruneDrafts() {
	await open();
	const month = new Date(Date.now() - 30 * 86400_000).toISOString();
	await db().exec(`DELETE FROM media WHERE draft IN (SELECT id FROM drafts WHERE status IN ('discarded', 'posted') AND updated_at < ?)`, [month]);
	await db().exec(`DELETE FROM drafts WHERE status IN ('discarded', 'posted') AND updated_at < ?`, [month]);
}

/** Scheduled drafts due by now whose reminder hasn't gone. */
export async function due(): Promise<Draft[]> {
	await open();
	return (await db().all(`SELECT * FROM drafts WHERE status = 'scheduled' AND reminded = 0 AND at <= ?`, [now()])).map(draft);
}

// ---- Sweeps ----

export interface Sweep {
	id: number;
	started: string;
	ended: string;
	searches: number;
	found: number;
	problems: string[];
	error: string;
}

const sweep = (r: { [k: string]: SQLValue }): Sweep => ({ id: num(r.id), started: s(r.started), ended: s(r.ended), searches: num(r.searches), found: num(r.found), problems: JSON.parse(s(r.problems) || "[]"), error: s(r.error) });

export async function startSweep(): Promise<number> {
	await open();
	return (await db().exec(`INSERT INTO sweeps (started) VALUES (?)`, [now()])).lastInsertId;
}

export async function endSweep(id: number, r: { searches: number; found: number; problems: string[]; error?: string }) {
	await open();
	await db().exec(`UPDATE sweeps SET ended = ?, searches = ?, found = ?, problems = ?, error = ? WHERE id = ?`, [now(), r.searches, r.found, JSON.stringify(r.problems.slice(0, 20)), r.error ?? null, id]);
}

export async function lastSweep(): Promise<Sweep | null> {
	await open();
	const r = await db().get(`SELECT * FROM sweeps ORDER BY id DESC LIMIT 1`);
	return r ? sweep(r) : null;
}

/** Searches Grok ran since a time: what the page says of the plan's use. */
export async function searchesSince(since: string): Promise<number> {
	await open();
	return num((await db().get(`SELECT coalesce(sum(searches), 0) AS n FROM sweeps WHERE started >= ?`, [since]))?.n ?? 0);
}

// ---- Crew: the threads X started ----

export interface Crew {
	thread: string;
	title: string;
	why: string;
	draft: string;
	opportunity: string;
	startedAt: string;
}

export async function addCrew(c: Omit<Crew, "startedAt">) {
	await open();
	await db().exec(`INSERT INTO crew (thread, title, why, draft, opportunity, started_at) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (thread) DO NOTHING`, [c.thread, c.title, c.why, c.draft || null, c.opportunity || null, now()]);
}

export async function crew(limit = 30): Promise<Crew[]> {
	await open();
	return (await db().all(`SELECT * FROM crew ORDER BY started_at DESC LIMIT ?`, [limit])).map((r) => ({ thread: s(r.thread), title: s(r.title), why: s(r.why), draft: s(r.draft), opportunity: s(r.opportunity), startedAt: s(r.started_at) }));
}

export async function forgetCrew(thread: string) {
	await open();
	await db().exec(`DELETE FROM crew WHERE thread = ?`, [thread]);
}

// ---- Pictures: profile pictures, as downloaded ----

export async function picture(url: string): Promise<{ mime: string; data: Uint8Array } | null> {
	await open();
	const r = await db().get(`SELECT mime, data FROM pictures WHERE url = ?`, [url]);
	if (!r) return null;
	await db().exec(`UPDATE pictures SET used_at = ? WHERE url = ?`, [now(), url]);
	return { mime: s(r.mime), data: Uint8Array.fromBase64(s(r.data)) };
}

export async function keepPicture(url: string, mime: string, data: Uint8Array) {
	await open();
	await db().exec(`INSERT INTO pictures (url, mime, data, used_at) VALUES (?, ?, ?, ?) ON CONFLICT (url) DO UPDATE SET mime = excluded.mime, data = excluded.data, used_at = excluded.used_at`, [url, mime, data.toBase64(), now()]);
}

/** Forgets pictures nothing has shown for a month. */
export async function prunePictures() {
	await open();
	await db().exec(`DELETE FROM pictures WHERE used_at < ?`, [new Date(Date.now() - 30 * 86400_000).toISOString()]);
}
