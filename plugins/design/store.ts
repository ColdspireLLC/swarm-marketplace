// What Design keeps: the designs, their frames' documents, the comments
// on them, the pictures they name, which design each thread works on and
// what each of an agent's turns changed, in the plugin's own SQLite
// database. The lists the window draws (a design's title, its frames'
// names and sizes) are mirrored in memory; a frame's document is read
// when a canvas opens it, and held nowhere here.
import { storage, type Database, type SQLValue } from "swarm";
import { without, type Deck } from "./choices";
import type { Face } from "./fontfile";
import { familiesOf } from "./fonts";

/** This computer, as Work.machine: Swarm's own name for it. */
export const HERE = "server";

/** What an agent asked the user to choose between on a design (design_choose), and how far they are. */
export type Choice = {
	id: string;
	work: string;
	/** The thread that asked, whose agent gets the answers. */
	thread: string;
	/** The timeline's item its card comes after. */
	item: number;
	/** open until its answers are sent; dropped where the agent asked something else, or took it back. */
	status: "open" | "sent" | "dropped";
	/** The user went back to the whole canvas: it waits there until they come back to it. */
	aside: boolean;
	deck: Deck;
	/** What the user adds to the answers as a whole. */
	extra: string;
	at: number;
};

/** A frame as it's kept: where it is on the canvas, and its document's parts. */
export type FrameDoc = {
	id: string;
	title: string;
	x: number;
	y: number;
	w: number;
	h: number;
	html: string;
	css: string;
	fonts: string[];
	attrs: Record<string, string>;
	/** The number its next element's id takes. */
	next: number;
	/** The page it's on: "" the design's first. */
	page: string;
};

/** A frame as the lists show it; bytes is its document's weight, its HTML and CSS, and fonts the Google Fonts it loads. */
export type FrameMeta = { id: string; title: string; w: number; h: number; rev: number; page: string; bytes: number; fonts: string[] };

/** A page of a design: frames kept apart, as a flow from another, a draft from what's settled. The first one's id is "". */
export type Page = { id: string; title: string };

export type Camera = { x: number; y: number; z: number };

export type Work = {
	id: string;
	title: string;
	project: string;
	/** The thread it was made in, "" for one the user made. */
	thread: string;
	/** The machine whose thread drew in it, HERE where only this computer's (or the user) did, "" for one from before this was kept: what its canvas reaches (engine.ts's whose). */
	machine: string;
	created: number;
	updated: number;
	archived: boolean;
	/** Where the camera was on each page, by the page's id. */
	cams: Record<string, Camera>;
	/** Its pages, the first always there. */
	pages: Page[];
	/** The page its canvas showed last, by its id: it opens there again. */
	shown: string;
	frames: FrameMeta[];
	/** How many comments are open. */
	open: number;
	/** The fonts it holds the files of. */
	faces: FaceMeta[];
};

/** A font file a design holds, by its file's name, and what its styles call it by. */
export type FaceMeta = { name: string; family: string; weight: string; style: string; bytes: number };

export type Reply = { by: "user" | "agent"; text: string; at: number };

export type Comment = {
	id: string;
	work: string;
	frame: string;
	/** The element it's on, "" for a place of the frame; ex, ey from that element's corner, x, y from the frame's. */
	el: string;
	x: number;
	y: number;
	ex: number;
	ey: number;
	/** Its number in the design, which its pin shows. */
	n: number;
	text: string;
	by: "user" | "agent";
	at: number;
	resolved: boolean;
	replies: Reply[];
};

/**
 * What one of an agent's turns did to a design: the frames it touched.
 * How each was before is kept apart, a row a frame (turn_frames), noted
 * as the turn first touches it: snapshot reads them.
 */
export type Turn = {
	thread: string;
	turn: number;
	work: string;
	/** The timeline's item its card comes after. */
	item: number;
	created: string[];
	updated: string[];
	/** The frames whose before is noted. */
	noted: string[];
	at: number;
	restored: boolean;
};

/**
 * A design has no fixed number of frames: what it holds is weighed, as
 * its frames' HTML and CSS (designBytes), which is what it costs to keep,
 * to send to its canvas and to hold there. The canvas loads only the page
 * it shows (and the pages lately shown), so what a design weighs costs
 * the computer little until a page of it is shown: a page past pageWarn
 * is said to be heavy. Past designWarn every change that adds says how
 * near the end it is; past designBytes what adds is refused. frames is a
 * sanity cap, far past any design's.
 *
 * A turn's snapshot is each frame it touched as it was before, a frame a
 * row: what a thread keeps of them all is snapshotBytes, the oldest
 * turns' going first.
 */
export const LIMITS = { frames: 1000, designBytes: 40 << 20, designWarn: 24 << 20, pageWarn: 6 << 20, pages: 32, works: 500, comments: 500, assets: 64, choicesKept: 40, assetBytes: 2 << 20, faces: 24, faceBytes: 6 << 20, facesBytes: 12 << 20, title: 80, turnsKept: 40, snapshotBytes: 96 << 20 };

/** How much a design weighs: its frames' HTML and CSS; a page's alone, given one. */
export const weightOf = (w: Work, page?: string) => w.frames.reduce((n, f) => (page === undefined || f.page === page ? n + f.bytes : n), 0);

/** A weight in words: KB under a megabyte, MB past it. */
export const mb = (n: number) => (n < 1 << 20 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / (1 << 20)).toFixed(1).replace(/\.0$/, "")} MB`);

/** What the user is told when a limit or a missing design stops something. */
export class DesignError extends Error {
	constructor(message: string) {
		super(message);
		this.name = "DesignError";
	}
}

let db: Database;
const works = new Map<string, Work>();
const links = new Map<string, string>();
const choices = new Map<string, Choice>();
/** The choice open on each design: one at most. */
const asked = new Map<string, Choice>();

const num = (v: SQLValue | undefined) => Number(v ?? 0);
const str = (v: SQLValue | undefined) => String(v ?? "");
const json = <T>(v: SQLValue | undefined, or: T): T => {
	try {
		return v ? (JSON.parse(String(v)) as T) : or;
	} catch {
		return or;
	}
};

/** The cameras kept with a design: by page, or the one of before pages, which is the first page's. */
function camsOf(v: SQLValue | undefined): Record<string, Camera> {
	const c = json<Record<string, unknown> | null>(v, null);
	if (!c) return {};
	if (typeof c.z === "number") return { "": c as unknown as Camera };
	return c as Record<string, Camera>;
}

/** A design's pages as kept: the first is always there, whatever was written. */
function pagesOf(v: SQLValue | undefined): Page[] {
	const kept = json<Page[]>(v, []).filter((p) => p && typeof p.id === "string" && typeof p.title === "string");
	return kept.some((p) => p.id === "") ? kept : [{ id: "", title: "Page 1" }, ...kept.filter((p) => p.id !== "")];
}

/** The page of a design a frame is on: the first, where the one it names is gone. */
export const pageIn = (w: Work | undefined, page: string): string => (w?.pages.some((p) => p.id === page) ? page : "");

const namesIn = (urls: string[]) => [...new Set(urls.flatMap(familiesOf))];

const faceMeta = (r: Record<string, SQLValue>): FaceMeta => {
	const f = json<Partial<Face>>(r.face, {});
	// Its data: address is a third longer than its file.
	return { name: str(r.name), family: f.family ?? "", weight: f.weight ?? "400", style: f.style ?? "normal", bytes: Math.round(num(r.bytes) * 0.75) };
};

/** Opens the database, and reads the lists. */
export async function open() {
	db = storage.database();
	await db.migrate([
		`CREATE TABLE works (id TEXT PRIMARY KEY, title TEXT NOT NULL, project TEXT NOT NULL DEFAULT '', thread TEXT NOT NULL DEFAULT '', created INTEGER NOT NULL, updated INTEGER NOT NULL, archived INTEGER NOT NULL DEFAULT 0, cam TEXT, fseq INTEGER NOT NULL DEFAULT 0, cseq INTEGER NOT NULL DEFAULT 0)`,
		`CREATE TABLE frames (work TEXT NOT NULL, id TEXT NOT NULL, ord INTEGER NOT NULL, title TEXT NOT NULL, x REAL NOT NULL, y REAL NOT NULL, w REAL NOT NULL, h REAL NOT NULL, html TEXT NOT NULL, css TEXT NOT NULL, fonts TEXT NOT NULL, attrs TEXT NOT NULL, next INTEGER NOT NULL, rev INTEGER NOT NULL DEFAULT 1, thumb TEXT, PRIMARY KEY (work, id))`,
		`CREATE TABLE comments (id TEXT PRIMARY KEY, work TEXT NOT NULL, frame TEXT NOT NULL, el TEXT NOT NULL DEFAULT '', x REAL NOT NULL, y REAL NOT NULL, ex REAL NOT NULL DEFAULT 0, ey REAL NOT NULL DEFAULT 0, n INTEGER NOT NULL, text TEXT NOT NULL, by TEXT NOT NULL, at INTEGER NOT NULL, resolved INTEGER NOT NULL DEFAULT 0, replies TEXT NOT NULL DEFAULT '[]')`,
		`CREATE INDEX comments_work ON comments (work)`,
		`CREATE TABLE links (thread TEXT PRIMARY KEY, work TEXT NOT NULL)`,
		`CREATE TABLE turns (thread TEXT NOT NULL, turn INTEGER NOT NULL, work TEXT NOT NULL, item INTEGER NOT NULL DEFAULT 0, created TEXT NOT NULL DEFAULT '[]', updated TEXT NOT NULL DEFAULT '[]', before TEXT NOT NULL DEFAULT '{}', at INTEGER NOT NULL, restored INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (thread, turn))`,
		`CREATE TABLE assets (work TEXT NOT NULL, name TEXT NOT NULL, data TEXT NOT NULL, PRIMARY KEY (work, name))`,
		`ALTER TABLE frames ADD COLUMN page TEXT NOT NULL DEFAULT ''`,
		`ALTER TABLE works ADD COLUMN pages TEXT NOT NULL DEFAULT '[]'`,
		`ALTER TABLE works ADD COLUMN shown TEXT NOT NULL DEFAULT ''`,
		// A turn's frames as they were before it, a row each, written once as the turn first touches each.
		`CREATE TABLE turn_frames (thread TEXT NOT NULL, turn INTEGER NOT NULL, frame TEXT NOT NULL, doc TEXT, bytes INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (thread, turn, frame))`,
		`CREATE TABLE choices (id TEXT PRIMARY KEY, work TEXT NOT NULL, thread TEXT NOT NULL, item INTEGER NOT NULL DEFAULT 0, status TEXT NOT NULL, aside INTEGER NOT NULL DEFAULT 0, deck TEXT NOT NULL, extra TEXT NOT NULL DEFAULT '', at INTEGER NOT NULL)`,
		// A font's file, beside the pictures: what its styles call it by, as JSON; NULL for a picture.
		`ALTER TABLE assets ADD COLUMN face TEXT`,
		`ALTER TABLE works ADD COLUMN machine TEXT NOT NULL DEFAULT ''`,
	]);
	works.clear();
	links.clear();
	choices.clear();
	asked.clear();
	// 500 rows a read: the lists are read a page at a time.
	for (let from = ""; ; ) {
		const rows = await db.all(`SELECT id, title, project, thread, machine, created, updated, archived, cam, pages, shown FROM works WHERE id > ? ORDER BY id LIMIT 500`, [from]);
		for (const r of rows) works.set(str(r.id), { id: str(r.id), title: str(r.title), project: str(r.project), thread: str(r.thread), machine: str(r.machine), created: num(r.created), updated: num(r.updated), archived: num(r.archived) === 1, cams: camsOf(r.cam), pages: pagesOf(r.pages), shown: str(r.shown), frames: [], open: 0, faces: [] });
		if (rows.length < 500) break;
		from = str(rows[rows.length - 1]!.id);
	}
	for (let off = 0; ; off += 500) {
		const rows = await db.all(`SELECT work, id, title, w, h, rev, page, length(html) + length(css) AS bytes, fonts FROM frames ORDER BY work, ord LIMIT 500 OFFSET ?`, [off]);
		for (const r of rows) {
			const w = works.get(str(r.work));
			w?.frames.push({ id: str(r.id), title: str(r.title), w: num(r.w), h: num(r.h), rev: num(r.rev), page: pageIn(w, str(r.page)), bytes: num(r.bytes), fonts: namesIn(json<string[]>(r.fonts, [])) });
		}
		if (rows.length < 500) break;
	}
	for (let off = 0; ; off += 500) {
		const rows = await db.all(`SELECT work, name, face, length(data) AS bytes FROM assets WHERE face IS NOT NULL ORDER BY work, name LIMIT 500 OFFSET ?`, [off]);
		for (const r of rows) works.get(str(r.work))?.faces.push(faceMeta(r));
		if (rows.length < 500) break;
	}
	for (const r of await db.all(`SELECT work, COUNT(*) AS n FROM comments WHERE resolved = 0 GROUP BY work LIMIT 500`)) {
		const w = works.get(str(r.work));
		if (w) w.open = num(r.n);
	}
	for (let off = 0; ; off += 500) {
		const rows = await db.all(`SELECT thread, work FROM links LIMIT 500 OFFSET ?`, [off]);
		for (const r of rows) if (works.has(str(r.work))) links.set(str(r.thread), str(r.work));
		if (rows.length < 500) break;
	}
	for (const r of await db.all(`SELECT * FROM choices ORDER BY at DESC LIMIT 500`)) {
		const deck = json<Deck | null>(r.deck, null);
		if (!deck || !works.has(str(r.work))) continue;
		const status = str(r.status);
		const c: Choice = { id: str(r.id), work: str(r.work), thread: str(r.thread), item: num(r.item), status: status === "open" || status === "sent" ? status : "dropped", aside: num(r.aside) === 1, deck, extra: str(r.extra), at: num(r.at) };
		choices.set(c.id, c);
		if (c.status === "open") asked.set(c.work, c);
	}
}

// ---- designs ----

/** The designs, the latest changed first. */
export function list(o: { archived?: boolean; project?: string; query?: string } = {}): Work[] {
	const q = (o.query ?? "").trim().toLowerCase();
	return [...works.values()]
		.filter((w) => w.archived === !!o.archived && (!o.project || w.project === o.project) && (!q || w.title.toLowerCase().includes(q)))
		.sort((a, b) => b.updated - a.updated);
}

export const get = (id: string): Work | undefined => works.get(id);

/** A design by its id, or the error that says there's none. */
export function need(id: string): Work {
	const w = works.get(id);
	if (!w) throw new DesignError(`There's no design ${id}: design_status lists this thread's, swarm design list all of them.`);
	return w;
}

const newId = (prefix: string) => prefix + Math.random().toString(36).slice(2, 8) + Date.now().toString(36).slice(-3);

export const cleanTitle = (title: string, or: string) => title.replace(/\s+/g, " ").trim().slice(0, LIMITS.title) || or;

/**
 * A new design, there at once (the window goes to it in the click that
 * made it) and kept a moment after: saved resolves once it is, and
 * what's written to it meanwhile is written after it.
 */
export function begin(o: { title: string; project?: string; thread?: string }): { work: Work; saved: Promise<void> } {
	if ([...works.values()].filter((w) => !w.archived).length >= LIMITS.works) throw new DesignError(`Design keeps ${LIMITS.works} designs at most: archive or delete some.`);
	const now = Date.now();
	const w: Work = { id: newId("d"), title: cleanTitle(o.title, "Untitled design"), project: o.project ?? "", thread: o.thread ?? "", machine: HERE, created: now, updated: now, archived: false, cams: {}, pages: [{ id: "", title: "Page 1" }], shown: "", frames: [], open: 0, faces: [] };
	works.set(w.id, w);
	const saved = db.exec(`INSERT INTO works (id, title, project, thread, machine, created, updated) VALUES (?, ?, ?, ?, ?, ?, ?)`, [w.id, w.title, w.project, w.thread, w.machine, now, now]).then(
		() => {},
		(e) => {
			works.delete(w.id);
			throw e;
		},
	);
	return { work: w, saved };
}

export async function create(o: { title: string; project?: string; thread?: string }): Promise<Work> {
	const { work, saved } = begin(o);
	await saved;
	return work;
}

/** Keeps the machine whose thread drew in a design, "" where that isn't known: a worker's stays, whoever draws in it after. */
export async function drewOn(w: Work, machine: string) {
	if (w.machine === machine || machine === HERE || (!machine && w.machine !== HERE)) return;
	w.machine = machine;
	await db.exec(`UPDATE works SET machine = ? WHERE id = ?`, [machine, w.id]);
}

export async function rename(id: string, title: string) {
	const w = need(id);
	w.title = cleanTitle(title, w.title);
	await touch(w);
	await db.exec(`UPDATE works SET title = ? WHERE id = ?`, [w.title, id]);
}

export async function archive(id: string, on: boolean) {
	const w = need(id);
	w.archived = on;
	await db.exec(`UPDATE works SET archived = ? WHERE id = ?`, [on ? 1 : 0, id]);
}

export async function setCamera(id: string, page: string, cam: Camera) {
	const w = works.get(id);
	if (!w) return;
	w.cams[pageIn(w, page)] = cam;
	await db.exec(`UPDATE works SET cam = ? WHERE id = ?`, [JSON.stringify(w.cams), id]);
}

/** Keeps the page a design's canvas shows, to open on it again. */
export async function setShown(id: string, page: string) {
	const w = works.get(id);
	if (!w || w.shown === pageIn(w, page)) return;
	w.shown = pageIn(w, page);
	await db.exec(`UPDATE works SET shown = ? WHERE id = ?`, [w.shown, id]);
}

// ---- pages ----

const savePages = (w: Work) => db.exec(`UPDATE works SET pages = ?, cam = ? WHERE id = ?`, [JSON.stringify(w.pages), JSON.stringify(w.cams), w.id]);

/** A design's page by its id or its title, as an agent or a command names one. */
export function page(w: Work, ref: string): Page | undefined {
	const key = ref.trim();
	return w.pages.find((p) => p.id === key) ?? w.pages.find((p) => p.title.toLowerCase() === key.toLowerCase());
}

export async function addPage(id: string, title: string): Promise<Page> {
	const w = need(id);
	if (w.pages.length >= LIMITS.pages) throw new DesignError(`A design holds ${LIMITS.pages} pages at most.`);
	const n = w.pages.reduce((m, p) => Math.max(m, Number(p.id.slice(1)) || 1), 1) + 1;
	// One given no name is the next "Page N" there isn't yet.
	let fresh = w.pages.length + 1;
	while (w.pages.some((p) => p.title.toLowerCase() === `page ${fresh}`)) fresh++;
	const made: Page = { id: `p${n}`, title: cleanTitle(title, `Page ${fresh}`) };
	if (w.pages.some((p) => p.title.toLowerCase() === made.title.toLowerCase())) throw new DesignError(`This design has a page "${made.title}" already.`);
	w.pages.push(made);
	await savePages(w);
	await touch(w);
	return made;
}

export async function renamePage(id: string, pageId: string, title: string) {
	const w = need(id);
	const p = w.pages.find((x) => x.id === pageId);
	if (!p) throw new DesignError("That page is gone.");
	p.title = cleanTitle(title, p.title);
	await savePages(w);
}

/** Takes a page away, once it's empty: the first stays, as a design has one. */
export async function removePage(id: string, pageId: string) {
	const w = need(id);
	if (pageId === "" || !w.pages.some((p) => p.id === pageId)) throw new DesignError("A design keeps its first page.");
	if (w.frames.some((f) => f.page === pageId)) throw new DesignError("That page still has frames: delete them, or move them to another page, first.");
	w.pages = w.pages.filter((p) => p.id !== pageId);
	delete w.cams[pageId];
	await savePages(w);
}

/** Deletes a design with all that's of it. */
export async function remove(id: string) {
	works.delete(id);
	for (const [t, w] of links) if (w === id) links.delete(t);
	await db.exec(`DELETE FROM turn_frames WHERE EXISTS (SELECT 1 FROM turns t WHERE t.thread = turn_frames.thread AND t.turn = turn_frames.turn AND t.work = ?)`, [id]);
	asked.delete(id);
	for (const c of choices.values()) if (c.work === id) choices.delete(c.id);
	for (const table of ["frames", "comments", "assets", "turns", "links", "choices"]) await db.exec(`DELETE FROM ${table} WHERE work = ?`, [id]);
	await db.exec(`DELETE FROM works WHERE id = ?`, [id]);
}

/** A copy of a design, with its frames and pictures; its comments and turns stay the original's. */
export async function duplicate(id: string): Promise<Work> {
	const from = need(id);
	const w = await create({ title: cleanTitle(`${from.title} copy`, "Untitled design"), project: from.project });
	// What a worker drew is a worker's in the copy too; what nobody knows of, neither.
	w.machine = from.machine;
	await db.exec(`UPDATE works SET machine = ? WHERE id = ?`, [w.machine, w.id]);
	w.pages = from.pages.map((p) => ({ ...p }));
	await savePages(w);
	for (const f of await frames(id)) await putFrame(w.id, f);
	await db.exec(`UPDATE works SET fseq = (SELECT fseq FROM works WHERE id = ?) WHERE id = ?`, [id, w.id]);
	await db.exec(`INSERT INTO assets (work, name, data, face) SELECT ?, name, data, face FROM assets WHERE work = ?`, [w.id, id]);
	w.faces = from.faces.map((x) => ({ ...x }));
	return w;
}

async function touch(w: Work) {
	w.updated = Date.now();
	await db.exec(`UPDATE works SET updated = ? WHERE id = ?`, [w.updated, w.id]);
}

// ---- frames ----

const frameOf = (w: Work | undefined, r: Record<string, SQLValue>): FrameDoc => ({ id: str(r.id), title: str(r.title), x: num(r.x), y: num(r.y), w: num(r.w), h: num(r.h), html: str(r.html), css: str(r.css), fonts: json<string[]>(r.fonts, []), attrs: json<Record<string, string>>(r.attrs, {}), next: num(r.next), page: pageIn(w, str(r.page)) });

/** A design's frames' documents, in their order. */
export async function frames(work: string): Promise<FrameDoc[]> {
	const w = works.get(work);
	// As many as a design may hold: one past the cap would be kept and never shown.
	return (await db.all(`SELECT * FROM frames WHERE work = ? ORDER BY ord LIMIT ${LIMITS.frames}`, [work])).map((r) => frameOf(w, r));
}

export async function frame(work: string, id: string): Promise<FrameDoc | null> {
	const r = await db.get(`SELECT * FROM frames WHERE work = ? AND id = ?`, [work, id]);
	return r ? frameOf(works.get(work), r) : null;
}

/** The id a design's next frame takes. */
export async function nextFrameId(work: string): Promise<string> {
	const w = need(work);
	if (w.frames.length >= LIMITS.frames) throw new DesignError(`A design holds ${LIMITS.frames} frames at most: delete some, or move pages of it to a design of their own.`);
	if (weightOf(w) >= LIMITS.designBytes) throw new DesignError(full(w, weightOf(w)));
	await db.exec(`UPDATE works SET fseq = fseq + 1 WHERE id = ?`, [work]);
	return `f${num((await db.get(`SELECT fseq FROM works WHERE id = ?`, [work]))?.fseq)}`;
}

/** What's said where a design is full. */
const full = (w: Work, bytes: number) => `"${w.title}" would weigh ${mb(bytes)}: a design holds ${mb(LIMITS.designBytes)} of frames' HTML and CSS at most. Move some of its pages to a design of their own (swarm design copy, then delete them here), or delete frames it doesn't need.`;

/** Keeps a frame as it is now: a new one goes last. Its picture in the lists is stale from here. */
export async function putFrame(work: string, f: FrameDoc) {
	const w = need(work);
	const have = w.frames.find((m) => m.id === f.id);
	const on = pageIn(w, f.page ?? "");
	const bytes = f.html.length + f.css.length;
	// What makes a design heavier past what it holds is refused; what makes it lighter, or no heavier, never is.
	const total = weightOf(w) - (have?.bytes ?? 0) + bytes;
	if (total > LIMITS.designBytes && bytes > (have?.bytes ?? 0)) throw new DesignError(full(w, total));
	if (have) {
		await db.exec(`UPDATE frames SET title = ?, x = ?, y = ?, w = ?, h = ?, html = ?, css = ?, fonts = ?, attrs = ?, next = ?, page = ?, rev = rev + 1, thumb = NULL WHERE work = ? AND id = ?`, [f.title, f.x, f.y, f.w, f.h, f.html, f.css, JSON.stringify(f.fonts), JSON.stringify(f.attrs), f.next, on, work, f.id]);
		Object.assign(have, { title: f.title, w: f.w, h: f.h, rev: have.rev + 1, page: on, bytes, fonts: namesIn(f.fonts) });
	} else {
		if (w.frames.length >= LIMITS.frames) throw new DesignError(`A design holds ${LIMITS.frames} frames at most: delete some, or move pages of it to a design of their own.`);
		const ord = num((await db.get(`SELECT COALESCE(MAX(ord), 0) + 1 AS o FROM frames WHERE work = ?`, [work]))?.o);
		await db.exec(`INSERT INTO frames (work, id, ord, title, x, y, w, h, html, css, fonts, attrs, next, page) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, [work, f.id, ord, f.title, f.x, f.y, f.w, f.h, f.html, f.css, JSON.stringify(f.fonts), JSON.stringify(f.attrs), f.next, on]);
		w.frames.push({ id: f.id, title: f.title, w: f.w, h: f.h, rev: 1, page: on, bytes, fonts: namesIn(f.fonts) });
	}
	await touch(w);
}

/**
 * How heavy a design is, in words, once it's near what it holds or the
 * page given is heavy to show: "" while it's neither.
 */
export function weightNote(w: Work, page?: string): string {
	const total = weightOf(w);
	const notes: string[] = [];
	if (total >= LIMITS.designWarn) notes.push(`"${w.title}" weighs ${mb(total)} of the ${mb(LIMITS.designBytes)} a design holds (its frames' HTML and CSS): past that, new frames and edits that add are refused. Move whole pages to a design of their own (swarm design copy), or delete frames it doesn't need.`);
	if (page !== undefined) {
		const here = weightOf(w, page);
		if (here >= LIMITS.pageWarn) notes.push(`Its page "${w.pages.find((p) => p.id === page)?.title ?? ""}" weighs ${mb(here)}: the canvas loads every frame of the page it shows, so a page this heavy is slow to show and costs the computer memory. Move some of its frames to another page (design_layout page).`);
	}
	return notes.join("\n");
}

export async function removeFrame(work: string, id: string) {
	const w = need(work);
	w.frames = w.frames.filter((m) => m.id !== id);
	await db.exec(`DELETE FROM frames WHERE work = ? AND id = ?`, [work, id]);
	const gone = await db.exec(`DELETE FROM comments WHERE work = ? AND frame = ?`, [work, id]);
	if (gone.changes) await recount(w);
	// What's chosen between is chosen between the frames there are.
	const c = asked.get(work);
	const deck = c && without(c.deck, id);
	if (c && deck !== c.deck) await setChoice(c, deck ? { deck } : { status: "dropped" });
	await touch(w);
}

/** Where a page's next frame goes: right of the others there, level with the first. */
export async function nextPlace(work: string, page: string): Promise<{ x: number; y: number }> {
	const w = need(work);
	const ids = w.frames.filter((f) => f.page === page).map((f) => f.id);
	if (!ids.length) return { x: 0, y: 0 };
	const r = await db.get(`SELECT MAX(x + w) AS right, MIN(y) AS top, COUNT(*) AS n FROM frames WHERE work = ? AND id IN (${ids.map(() => "?").join(",")})`, [work, ...ids]);
	return num(r?.n) ? { x: Math.round(num(r?.right)) + 80, y: Math.round(num(r?.top)) } : { x: 0, y: 0 };
}

/** A frame's small picture for the lists, as base64, "" until one is made. */
export async function thumb(work: string, id: string): Promise<string> {
	return str((await db.get(`SELECT thumb FROM frames WHERE work = ? AND id = ?`, [work, id]))?.thumb);
}

export async function setThumb(work: string, id: string, rev: number, data: string) {
	// Only of the frame as it is: a change since made it stale again.
	await db.exec(`UPDATE frames SET thumb = ? WHERE work = ? AND id = ? AND rev = ?`, [data, work, id, rev]);
}

// ---- which design a thread works on ----

export const linked = (thread: string): Work | undefined => {
	const id = links.get(thread);
	const w = id ? works.get(id) : undefined;
	return w && !w.archived ? w : undefined;
};

export async function link(thread: string, work: string) {
	need(work);
	links.set(thread, work);
	await db.exec(`INSERT INTO links (thread, work) VALUES (?, ?) ON CONFLICT (thread) DO UPDATE SET work = excluded.work`, [thread, work]);
}

/** The threads whose design this is. */
export const threadsOf = (work: string): string[] => [...links].filter(([, w]) => w === work).map(([t]) => t);

/** A thread went: its link and its turns' snapshots go with it; its designs stay in the library. */
export async function forgetThread(thread: string) {
	links.delete(thread);
	await db.exec(`DELETE FROM links WHERE thread = ?`, [thread]);
	await db.exec(`DELETE FROM turns WHERE thread = ?`, [thread]);
	await db.exec(`DELETE FROM turn_frames WHERE thread = ?`, [thread]);
	for (const c of [...choices.values()].filter((c) => c.thread === thread)) {
		choices.delete(c.id);
		if (c.status === "open") await setChoice(c, { status: "dropped" });
	}
	await db.exec(`DELETE FROM choices WHERE thread = ?`, [thread]);
}

// ---- what the user chooses between ----

/** Told of each change to a choice: its card, and what the canvas shows, follow. ops.ts sets it. */
export const onChoice: { changed: (c: Choice) => void } = { changed: () => {} };

/** The choice a design's canvas asks, if one is open. */
export const openChoice = (work: string): Choice | undefined => asked.get(work);

/** The choices kept, the newest first. */
export const choiceList = (): Choice[] => [...choices.values()].sort((a, b) => b.at - a.at);

/** The last choice on a design that was answered: the thread's own, given one. */
export const lastAnswered = (work: string, thread = ""): Choice | undefined => choiceList().find((c) => c.work === work && (!thread || c.thread === thread) && c.status === "sent");

/** Asks a new choice on a design: the one open there gives way. */
export async function addChoice(work: string, thread: string, item: number, deck: Deck): Promise<Choice> {
	need(work);
	const was = asked.get(work);
	if (was) await setChoice(was, { status: "dropped" });
	const c: Choice = { id: newId("q"), work, thread, item, status: "open", aside: false, deck, extra: "", at: Date.now() };
	await db.exec(`INSERT INTO choices (id, work, thread, item, status, deck, at) VALUES (?, ?, ?, ?, ?, ?, ?)`, [c.id, work, thread, item, c.status, JSON.stringify(deck), c.at]);
	choices.set(c.id, c);
	asked.set(work, c);
	// A thread keeps its last forty, as its turns.
	for (const old of choiceList().filter((x) => x.thread === thread && x.status !== "open").slice(LIMITS.choicesKept)) {
		choices.delete(old.id);
		await db.exec(`DELETE FROM choices WHERE id = ?`, [old.id]);
	}
	onChoice.changed(c);
	return c;
}

/** Changes a choice: at once for what shows it, kept a moment after. */
export async function setChoice(c: Choice, change: Partial<Pick<Choice, "status" | "aside" | "deck" | "extra">>) {
	Object.assign(c, change);
	if (c.status !== "open") {
		if (asked.get(c.work) === c) asked.delete(c.work);
		// Nothing of it is taken back once it's sent.
		c.deck = { ...c.deck, past: [] };
	} else if (choices.has(c.id)) asked.set(c.work, c);
	onChoice.changed(c);
	const written = db.exec(`UPDATE choices SET status = ?, aside = ?, deck = ?, extra = ? WHERE id = ?`, [c.status, c.aside ? 1 : 0, JSON.stringify(c.deck), c.extra, c.id]);
	keeping.add(written);
	await written.finally(() => keeping.delete(written));
}

/** The changes to choices on their way to the database. */
const keeping = new Set<Promise<unknown>>();
/** Done once each change to a choice is kept: what the plugin waits for as it stops. */
export const choicesKept = () => Promise.allSettled([...keeping]);

// ---- comments ----

const commentOf = (r: Record<string, SQLValue>): Comment => ({ id: str(r.id), work: str(r.work), frame: str(r.frame), el: str(r.el), x: num(r.x), y: num(r.y), ex: num(r.ex), ey: num(r.ey), n: num(r.n), text: str(r.text), by: str(r.by) === "agent" ? "agent" : "user", at: num(r.at), resolved: num(r.resolved) === 1, replies: json<Reply[]>(r.replies, []) });

export async function comments(work: string): Promise<Comment[]> {
	return (await db.all(`SELECT * FROM comments WHERE work = ? ORDER BY n LIMIT ${LIMITS.comments}`, [work])).map(commentOf);
}

let commentsChanged = 0;
/** A count that goes up as any comment changes: what was read of them before is stale. */
export const commentsRev = () => commentsChanged;

async function recount(w: Work) {
	commentsChanged++;
	w.open = num((await db.get(`SELECT COUNT(*) AS n FROM comments WHERE work = ? AND resolved = 0`, [w.id]))?.n);
}

export const cleanText = (text: string, max = 2000) => String(text ?? "").replace(/\r\n?/g, "\n").trim().slice(0, max);

export async function addComment(work: string, c: { frame: string; el?: string; x?: number; y?: number; ex?: number; ey?: number; text: string; by: "user" | "agent" }): Promise<Comment> {
	const w = need(work);
	const text = cleanText(c.text);
	if (!text) throw new DesignError("A comment needs some text.");
	if (!w.frames.some((f) => f.id === c.frame)) throw new DesignError(`There's no frame ${c.frame} in this design.`);
	if (num((await db.get(`SELECT COUNT(*) AS n FROM comments WHERE work = ?`, [work]))?.n) >= LIMITS.comments) throw new DesignError(`A design holds ${LIMITS.comments} comments at most: delete resolved ones.`);
	await db.exec(`UPDATE works SET cseq = cseq + 1 WHERE id = ?`, [work]);
	const n = num((await db.get(`SELECT cseq FROM works WHERE id = ?`, [work]))?.cseq);
	const made: Comment = { id: newId("c"), work, frame: c.frame, el: c.el ?? "", x: c.x ?? 16, y: c.y ?? 16, ex: c.ex ?? 0, ey: c.ey ?? 0, n, text, by: c.by, at: Date.now(), resolved: false, replies: [] };
	await db.exec(`INSERT INTO comments (id, work, frame, el, x, y, ex, ey, n, text, by, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, [made.id, work, made.frame, made.el, made.x, made.y, made.ex, made.ey, n, text, made.by, made.at]);
	await recount(w);
	return made;
}

async function comment(work: string, ref: string): Promise<Comment> {
	const key = ref.replace(/^#/, "");
	const r = /^\d+$/.test(key) ? await db.get(`SELECT * FROM comments WHERE work = ? AND n = ?`, [work, Number(key)]) : await db.get(`SELECT * FROM comments WHERE work = ? AND id = ?`, [work, key]);
	if (!r) throw new DesignError(`There's no comment ${ref} on this design.`);
	return commentOf(r);
}

/** Answers a comment, by its number or id. */
export async function reply(work: string, ref: string, text: string, by: "user" | "agent"): Promise<Comment> {
	const c = await comment(work, ref);
	const said = cleanText(text);
	if (!said) throw new DesignError("A reply needs some text.");
	if (c.replies.length >= 50) throw new DesignError("A comment takes 50 replies at most.");
	c.replies.push({ by, text: said, at: Date.now() });
	await db.exec(`UPDATE comments SET replies = ? WHERE id = ?`, [JSON.stringify(c.replies), c.id]);
	commentsChanged++;
	return c;
}

export async function resolve(work: string, ref: string, on: boolean): Promise<Comment> {
	const c = await comment(work, ref);
	c.resolved = on;
	await db.exec(`UPDATE comments SET resolved = ? WHERE id = ?`, [on ? 1 : 0, c.id]);
	await recount(need(work));
	return c;
}

export async function removeComment(work: string, ref: string) {
	const c = await comment(work, ref);
	await db.exec(`DELETE FROM comments WHERE id = ?`, [c.id]);
	await recount(need(work));
}

// ---- the pictures a design names ----

/** A design's pictures, each as a data: address by its name. */
export async function assets(work: string): Promise<Record<string, string>> {
	const out: Record<string, string> = {};
	for (const r of await db.all(`SELECT name, data FROM assets WHERE work = ? AND face IS NULL LIMIT ${LIMITS.assets}`, [work])) out[str(r.name)] = str(r.data);
	return out;
}

/** Keeps a picture with a design, as a data: address: the name its frames call it by. */
export async function addAsset(work: string, name: string, data: string): Promise<string> {
	need(work);
	const have = await db.get(`SELECT name FROM assets WHERE work = ? AND name = ? AND face IS NULL`, [work, name]);
	if (!have && num((await db.get(`SELECT COUNT(*) AS n FROM assets WHERE work = ? AND face IS NULL`, [work]))?.n) >= LIMITS.assets) throw new DesignError(`A design holds ${LIMITS.assets} pictures at most.`);
	await db.exec(`INSERT INTO assets (work, name, data) VALUES (?, ?, ?) ON CONFLICT (work, name) DO UPDATE SET data = excluded.data`, [work, name, data]);
	return `asset:${name}`;
}

/** One of a design's fonts with its file, as a data: address. */
export async function face(work: string, name: string): Promise<(FaceMeta & { data: string }) | null> {
	const r = await db.get(`SELECT name, face, data, length(data) AS bytes FROM assets WHERE work = ? AND name = ? AND face IS NOT NULL`, [work, name]);
	return r ? { ...faceMeta(r), data: str(r.data) } : null;
}

/** Takes a font's file out of a design. */
export async function removeFace(work: string, name: string) {
	const w = need(work);
	await db.exec(`DELETE FROM assets WHERE work = ? AND name = ? AND face IS NOT NULL`, [work, name]);
	w.faces = w.faces.filter((f) => f.name !== name);
	await touch(w);
}

/** Refuses fonts past what a design holds: more of them, or heavier, than its canvas should carry. */
export function checkFaces(w: Work, add: FaceMeta[]) {
	const names = new Set(add.map((x) => x.name));
	const all = [...w.faces.filter((x) => !names.has(x.name)), ...add];
	if (all.length > LIMITS.faces) throw new DesignError(`A design holds ${LIMITS.faces} font files at most.`);
	const bytes = all.reduce((n, x) => n + x.bytes, 0);
	if (bytes > LIMITS.facesBytes) throw new DesignError(`Its font files would weigh ${mb(bytes)}: a design holds ${mb(LIMITS.facesBytes)} of them at most. Add only the weights the design uses.`);
}

/** Keeps a font with a design: in place of the one of the same family, weight and style, where there is one. */
export async function addFace(work: string, x: FaceMeta & { data: string }) {
	const w = need(work);
	const { data, ...meta } = x;
	checkFaces(w, [meta]);
	await db.exec(`INSERT INTO assets (work, name, data, face) VALUES (?, ?, ?, ?) ON CONFLICT (work, name) DO UPDATE SET data = excluded.data, face = excluded.face`, [work, x.name, data, JSON.stringify({ family: x.family, weight: x.weight, style: x.style })]);
	w.faces = [...w.faces.filter((f) => f.name !== x.name), meta];
	await touch(w);
}

// ---- what a turn did ----

const turnOf = (r: Record<string, SQLValue>, noted: string[]): Turn => ({ thread: str(r.thread), turn: num(r.turn), work: str(r.work), item: num(r.item), created: json<string[]>(r.created, []), updated: json<string[]>(r.updated, []), noted, at: num(r.at), restored: num(r.restored) === 1 });

/** A new turn of a thread's on a design, after the timeline's item. */
export async function beginTurn(thread: string, work: string, item: number): Promise<Turn> {
	const turn = num((await db.get(`SELECT COALESCE(MAX(turn), 0) + 1 AS t FROM turns WHERE thread = ?`, [thread]))?.t);
	const t: Turn = { thread, turn, work, item, created: [], updated: [], noted: [], at: Date.now(), restored: false };
	await db.exec(`INSERT INTO turns (thread, turn, work, item, at) VALUES (?, ?, ?, ?, ?)`, [thread, turn, work, item, t.at]);
	// The oldest turns go: a thread keeps its last forty.
	await db.exec(`DELETE FROM turns WHERE thread = ? AND turn <= ?`, [thread, turn - LIMITS.turnsKept]);
	await db.exec(`DELETE FROM turn_frames WHERE thread = ? AND turn <= ?`, [thread, turn - LIMITS.turnsKept]);
	// And past what a thread keeps of snapshots, the oldest turns' snapshots: their cards can't restore.
	let kept = 0;
	for (const r of await db.all(`SELECT turn, SUM(bytes) AS b FROM turn_frames WHERE thread = ? GROUP BY turn ORDER BY turn DESC LIMIT ${LIMITS.turnsKept}`, [thread])) {
		kept += num(r.b);
		if (kept <= LIMITS.snapshotBytes) continue;
		await db.exec(`DELETE FROM turn_frames WHERE thread = ? AND turn <= ?`, [thread, num(r.turn)]);
		break;
	}
	return t;
}

/**
 * Notes a frame as it was before a turn first touched it (null: the turn
 * made it), once: later changes in the turn leave it as it was. Only
 * what the turn touches is kept, a row a frame, so a turn on a large
 * design keeps no more than the frames it changed.
 */
export async function noteBefore(t: Turn, frame: string, doc: FrameDoc | null) {
	if (t.noted.includes(frame)) return;
	const text = doc ? JSON.stringify(doc) : null;
	await db.exec(`INSERT INTO turn_frames (thread, turn, frame, doc, bytes) VALUES (?, ?, ?, ?, ?) ON CONFLICT DO NOTHING`, [t.thread, t.turn, frame, text, text?.length ?? 0]);
	t.noted.push(frame);
}

export async function saveTurn(t: Turn) {
	await db.exec(`UPDATE turns SET created = ?, updated = ?, restored = ? WHERE thread = ? AND turn = ?`, [JSON.stringify(t.created), JSON.stringify(t.updated), t.restored ? 1 : 0, t.thread, t.turn]);
}

/** Sets the timeline's item a turn's card comes after: one kept without (older builds), found since. */
export async function setTurnItem(thread: string, n: number, item: number) {
	await db.exec(`UPDATE turns SET item = ? WHERE thread = ? AND turn = ?`, [item, thread, n]);
}

/** A turn as kept, without its snapshot. */
export async function turn(thread: string, n: number): Promise<Turn | null> {
	const r = await db.get(`SELECT thread, turn, work, item, created, updated, at, restored FROM turns WHERE thread = ? AND turn = ?`, [thread, n]);
	if (!r) return null;
	const noted = (await db.all(`SELECT frame FROM turn_frames WHERE thread = ? AND turn = ? LIMIT ${LIMITS.frames}`, [thread, n])).map((x) => str(x.frame));
	return turnOf(r, noted);
}

/** Each frame a turn touched as it was before it (null for one it made): {} where that's no longer kept. */
export async function snapshot(thread: string, n: number): Promise<Record<string, FrameDoc | null>> {
	const out: Record<string, FrameDoc | null> = {};
	for (const r of await db.all(`SELECT frame, doc FROM turn_frames WHERE thread = ? AND turn = ? LIMIT ${LIMITS.frames}`, [thread, n])) out[str(r.frame)] = r.doc ? json<FrameDoc | null>(r.doc, null) : null;
	if (Object.keys(out).length) return out;
	// A turn kept before snapshots were a row a frame: its own, whole.
	return json<Record<string, FrameDoc | null>>((await db.get(`SELECT before FROM turns WHERE thread = ? AND turn = ?`, [thread, n]))?.before, {});
}

/** The turns that have cards, without their snapshots: every thread's, the newest first. */
export async function turnCards(): Promise<Turn[]> {
	const out: Turn[] = [];
	for (const r of await db.all(`SELECT thread, turn, work, item, created, updated, at, restored FROM turns ORDER BY at DESC LIMIT 500`)) {
		const t = turnOf(r, []);
		if (works.has(t.work) && t.created.length + t.updated.length > 0) out.push(t);
	}
	return out;
}
