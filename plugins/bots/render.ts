// Bots' avatars as the plugin shows them: pictures asked for by key, drawn
// by a pool of drawing workers (drawer.ts, over paint.ts), kept in memory
// while shown and in the plugin's database after, and handed to the window.
//
// Nothing a surface draws waits on a picture: a render reads what's there
// and asks for what isn't, which lands a moment later and draws it again.
// Pictures are drawn off the plugin's own thread, several at once, in
// three ranks: what the studio's stage shows, what's on screen, and what's
// made ahead of a click (the studio's next looks: ahead), which shows the
// moment it's chosen.
import { ui } from "swarm";
import type { Avatar } from "./avatar";
import { BUNDLED } from "./bundled";
import { database } from "./store";
import { addPiles, DPR, keyOf, loadDrawing as loadPaint, PILE_VERSION, pilePrefixes, stillBaked, takePiles, type Kind } from "./paint";

export { HOP_ORIGIN, hopMotion, keyOf, mark, markColour, OVERSCAN, pictureBytes, silhouette, type Kind } from "./paint";

/** The sizes the plugin shows avatars at, where pictures of them ship drawn (bundled.ts): a choice's tile, a template's card, its pick, its chip, the empty page's row. */
export const SIZES = { tile: 32, card: 56, pick: 40, chip: 28, hero: 44 };

/** Whether the drawing is there; why not, if it couldn't be. */
export const drawing = ui.store({ ready: false, failed: "" });

/** The pictures shown, by key, as PNGs' bytes (handed to the window as such, not in a surface's recording, which a data: URL would swell past its limit): a render reads the one it shows, and is drawn again when it lands. */
const shown = ui.store(new Map<string, Uint8Array>());
/** At most this much of them kept in memory: about a window's worth. */
const SHOWN_BYTES = 24 << 20;
let shownBytes = 0;

/** Pictures made ahead of a click (ahead), not shown yet: moved into shown as they're asked for. The oldest go past AHEAD_BYTES. */
const made = new Map<string, Uint8Array>();
const AHEAD_BYTES = 40 << 20;
let madeBytes = 0;

// ---- The drawers ----

/** A drawer: draws a still, off the plugin's thread or in it. */
interface Drawer {
	busy: boolean;
	draw(job: Job): Promise<Uint8Array | null>;
	/** Starts it anew where it holds too much: called once it's free. */
	tidy?(): void;
	/** Has it load its canvas.wasm, now compiled. */
	go?(): void;
	/** Ends it: the drawing couldn't start. */
	stop?(): void;
}

/**
 * A drawing worker (drawer.ts): its own engine, its own canvas.wasm, the
 * material of the bodies it drew kept. Started anew once its canvas.wasm
 * holds past RECYCLE: a module's memory only grows, and a worker drawing
 * many bodies (each its form, its pile, megabytes of scratch) took its
 * share of the plugin's WebAssembly budget, and the others'.
 */
const RECYCLE = 72 << 20;
class WorkerDrawer implements Drawer {
	busy = false;
	private w!: Worker;
	private next = 0;
	private memory = 0;
	private waiting = new Map<number, { ok: (png: Uint8Array | null) => void; no: (e: Error) => void }>();
	constructor() {
		this.start();
	}
	/** Piles it said it's packing, not yet sent: it isn't started anew before they come. */
	private piling = false;
	tidy() {
		if (this.memory <= RECYCLE || this.waiting.size || this.piling) return;
		this.w.terminate();
		this.memory = 0;
		this.start();
	}
	/** Piles baked elsewhere, for it to keep (paint.ts). */
	give(list: [string, Uint8Array][]) {
		if (list.length) this.w.postMessage({ piles: list });
	}
	/** The bodies looked for on disk, and the piles it has (given, or baked itself): as it starts, none. */
	private looked = new Set<number>();
	private has = new Set<string>();
	/** A body's piles, made before by any drawer (kept here, or on disk the first time), handed to it before it draws the body: it unpacks one rather than baking it. */
	async supply(job: Job) {
		const prefixes = pilePrefixes(job.a, job.dpr);
		const disk = !this.looked.has(job.body);
		this.looked.add(job.body);
		const list = (await pilesOf(prefixes, disk)).filter(([k]) => !this.has.has(k));
		for (const [k] of list) this.has.add(k);
		this.give(list);
	}
	go() {
		this.w.postMessage({ go: true });
	}
	stop() {
		this.w.terminate();
	}
	private start() {
		this.w = new Worker("drawer.ts", { type: "module" });
		// One started anew loads its canvas.wasm at once: it's compiled.
		if (compiled) this.go();
		this.looked.clear();
		this.has.clear();
		this.w.onmessage = (e: MessageEvent) => {
			const m = e.data as { id: number; png?: Uint8Array | null; error?: string; memory?: number; piles?: [string, Uint8Array][]; piling?: boolean };
			if (m.memory) this.memory = m.memory;
			if (m.piling) this.piling = true;
			if (m.piles) {
				for (const [k] of m.piles) this.has.add(k);
				if (m.piles.length) sharePiles(this, m.piles);
				this.piling = false;
				if (!this.busy) this.tidy();
			}
			const p = this.waiting.get(m.id);
			if (!p) return;
			this.waiting.delete(m.id);
			if (m.error) p.no(new Error(m.error));
			else p.ok(m.png ?? null);
		};
		this.w.onerror = (e: ErrorEvent) => {
			console.error(`Bots: a drawing worker: ${e.message}`);
			for (const p of this.waiting.values()) p.no(new Error(e.message));
			this.waiting.clear();
		};
	}
	async draw(job: Job): Promise<Uint8Array | null> {
		await this.supply(job).catch(() => {});
		const id = ++this.next;
		return new Promise((ok, no) => {
			this.waiting.set(id, { ok, no });
			this.w.postMessage({ id, a: job.a, css: job.css, kind: job.kind, dpr: job.dpr, ahead: job.rank === AHEAD });
		});
	}
}

/** The drawing on the plugin's own thread, where there are no workers: a picture a turn of its loop, never several in one. */
class HereDrawer implements Drawer {
	busy = false;
	private looked = new Set<number>();
	async draw(job: Job): Promise<Uint8Array | null> {
		// A body's piles from disk, before its first picture.
		if (!this.looked.has(job.body)) {
			this.looked.add(job.body);
			addPiles(await pilesOf(pilePrefixes(job.a, job.dpr), true).catch(() => []));
		}
		await new Promise((r) => setTimeout(r, 0));
		const png = stillBaked(job.a, job.css, job.kind, job.dpr);
		const made = takePiles();
		if (made.length) sharePiles(this, made);
		return png;
	}
}

// ---- Piles (paint.ts) ----
// A pile one drawer baked is handed to the others, and to a drawer started
// anew, and kept on disk for when Bots starts again: a body's pile is
// baked once, not once in each worker, or each time a worker starts anew.

/** The most packed piles kept here, and on disk. */
const PILES_HERE = 32 << 20, PILES_DISK = 96 << 20;
const piles = new Map<string, Uint8Array>();
let pileBytes = 0;

function keepPile(key: string, b: Uint8Array) {
	const had = piles.get(key);
	if (had) pileBytes -= had.length;
	piles.delete(key);
	piles.set(key, b);
	pileBytes += b.length;
	for (const [k, old] of piles) {
		if (pileBytes <= PILES_HERE) break;
		piles.delete(k);
		pileBytes -= old.length;
	}
}

/** The piles kept whose keys start with one of prefixes: here, else on disk where disk. */
async function pilesOf(prefixes: string[], disk: boolean): Promise<[string, Uint8Array][]> {
	const of = (k: string) => prefixes.some((p) => k.startsWith(p));
	const found = [...piles].filter(([k]) => of(k));
	if (found.length || !disk) return found;
	const d = await database().catch(() => null);
	if (!d) return [];
	await sweepPiles(d);
	const rows = await d.all(`SELECT key, data FROM piles WHERE ${prefixes.map(() => "substr(key, 1, ?) = ?").join(" OR ")}`, prefixes.flatMap((p) => [p.length, p])).catch(() => []);
	const list: [string, Uint8Array][] = [];
	for (const row of rows) if (typeof row.key === "string" && typeof row.data === "string" && of(row.key)) list.push([row.key, unbase64(row.data)]);
	for (const [k, b] of list) keepPile(k, b);
	if (list.length) void d.exec(`UPDATE piles SET used = ? WHERE key IN (${list.map(() => "?").join(",")})`, [Date.now(), ...list.map(([k]) => k)]).catch(() => {});
	return list;
}

/** Piles a drawer baked: kept, for the others as they draw the body, and on disk. */
function sharePiles(_from: Drawer, list: [string, Uint8Array][]) {
	for (const [k, b] of list) keepPile(k, b);
	for (const [k, b] of list) savePile(k, b);
}

/** The piles an earlier PILE_VERSION packed, which none reads again: let go once a run, as the disk is first asked. */
let swept: Promise<unknown> | null = null;
function sweepPiles(d: Awaited<ReturnType<typeof database>>) {
	const v = `${PILE_VERSION}|`;
	return (swept ??= d.exec("DELETE FROM piles WHERE substr(key, 1, ?) != ?", [v.length, v]).catch(() => {}));
}

let pileSaves = 0;
function savePile(key: string, b: Uint8Array) {
	saving = saving.then(async () => {
		const d = await database().catch(() => null);
		if (!d) return;
		await sweepPiles(d);
		const text = base64(b);
		await d.exec("INSERT OR REPLACE INTO piles (key, data, used, size) VALUES (?, ?, ?, ?)", [key, text, Date.now(), text.length]).catch(() => {});
		if (++pileSaves % 16 === 1) await d.exec("DELETE FROM piles WHERE key IN (SELECT key FROM (SELECT key, SUM(size) OVER (ORDER BY used DESC) AS total FROM piles) WHERE total > ?)", [PILES_DISK]).catch(() => {});
	});
}



/** As many drawers as draw at once: three, whose canvas.wasm take some 55 MB each (up to RECYCLE) of the plugin's 256 MB of WebAssembly memory, the plugin's own besides. */
const DRAWERS = 3;
const drawers: Drawer[] = [];
/** Whether the drawers are workers: only then is anything made ahead, which on the plugin's own thread would hold up all else it does. */
let workers = false;

let loading: Promise<boolean> | null = null;
/** Whether canvas.wasm is compiled: a drawer loads its own once it is (WorkerDrawer.go). */
let compiled = false;
/**
 * Starts the drawing, once: canvas.wasm here (an avatar's outline, shown
 * while its picture is made, is read off its shape), and the drawers. The
 * workers start while canvas.wasm loads (a fifth of a second where it's
 * compiled: the first time, as Swarm keeps it compiled after), and each
 * loads its own once it's loaded, from what Swarm keeps compiled, the
 * workers' script bundled once for them all: where they waited for it, a
 * picture asked of them then waited for both, one after the other; where
 * they loaded it at once, each compiled it again.
 */
export function loadDrawing(): Promise<boolean> {
	if (loading) return loading;
	workers = typeof Worker === "function";
	if (workers) for (let i = 0; i < DRAWERS; i++) drawers.push(new WorkerDrawer());
	loading = loadPaint()
		.then(() => {
			compiled = true;
			for (const d of drawers) d.go?.();
			if (!workers) drawers.push(new HereDrawer());
			drawing.ready = true;
			void pump();
			return true;
		})
		.catch((err) => {
			for (const d of drawers) d.stop?.();
			drawers.length = 0;
			drawing.failed = err instanceof Error ? err.message : String(err);
			console.error(`Bots: canvas.wasm: ${drawing.failed}`);
			return false;
		});
	return loading;
}

// ---- The pictures asked for ----

/** What a picture waits for, of three ranks: the stage's, one on screen, one made ahead. */
const STAGE = 0, SHOWN = 1, AHEAD = 2;
interface Job {
	key: string;
	a: Avatar;
	css: number;
	kind: Kind;
	dpr: number;
	rank: number;
	/** Its body, by which a job goes to the drawer that drew it last: its material is there. */
	body: number;
	/** When it was asked: the latest first, after what the same render asked before it (a render's asks in the order it shows them). */
	at: number;
	/** Looked for on disk already. */
	checked?: boolean;
	/** Not kept on disk: a look passed through (a colour being dragged), or one made ahead and never shown. */
	unkept?: boolean;
	/** Being drawn. */
	drawing?: boolean;
}
const jobs = new Map<string, Job>();
let order = 0, asks = 0;
function stamp(): number {
	if (!asks) setTimeout(() => (asks = 0), 0);
	return ++order * 1000 - asks++;
}

/** A's body, as a number: where its material is (a drawer keeps what it made for the bodies it drew). */
const bodyOf = (a: Avatar) => {
	let h = 7;
	for (const ch of `${a.type}|${a.ears}|${a.topper}|${a.material}|${a.fur}`) h = (h * 31 + ch.charCodeAt(0)) | 0;
	return Math.abs(h);
};

/** Asks for a's still: at its rank, or a higher one where it's asked again. */
function ask(a: Avatar, css: number, kind: Kind, dpr: number, rank: number, unkept = false): Job {
	const key = keyOf(a, css, kind, dpr);
	let job = jobs.get(key);
	if (!job) {
		job = { key, a: { ...a }, css, kind, dpr, rank, body: bodyOf(a), at: stamp(), unkept };
		jobs.set(key, job);
		trim();
	} else if (rank < job.rank) {
		job.rank = rank;
		job.unkept = !!job.unkept && unkept;
		job.at = stamp();
	}
	void pump();
	return job;
}

/** At most this many waiting of those on screen and made ahead: the oldest asked, of the lowest rank, go. */
const WAITING_MAX = 400;
function trim() {
	if (jobs.size <= WAITING_MAX) return;
	const gone = [...jobs.values()].filter((j) => !j.drawing && j.rank !== STAGE).sort((p, q) => q.rank - p.rank || p.at - q.at);
	for (const j of gone.slice(0, jobs.size - WAITING_MAX)) jobs.delete(j.key);
}

/**
 * A picture of a, css points a side, of kind, at dpr pixels to a point:
 * its PNG, or null while it's made (asked for once; the render that reads
 * it draws again when it lands). Meanwhile a still shows the same look in
 * another state where there is one (meanwhile); exact, nothing but the
 * picture.
 */
export function picture(a: Avatar, css: number, kind: Kind, exact = false, dpr = DPR): Uint8Array | string | null {
	const key = keyOf(a, css, kind, dpr);
	// One that ships drawn: a file of the plugin's, which the window reads.
	const file = BUNDLED[key];
	if (file) return file;
	const u = shown.get(key);
	if (u) return u;
	ui.untracked(() => fromAhead(key) || landing.has(key) || ask(a, css, kind, dpr, SHOWN));
	if (exact) return null;
	return meanwhile(a, css, kind, dpr);
}

/** One made ahead, asked for: shown, on the next beat (at once, now). */
function fromAhead(key: string, now = false): boolean {
	const png = made.get(key);
	if (!png) return false;
	made.delete(key);
	madeBytes -= png.length;
	keep(key, png, now);
	return true;
}

/**
 * The studio's stage's picture of a: there now (shipped, shown, made, or
 * made ahead: true, and shown in the draw this call sets off), or asked
 * for before any other, shown as it lands.
 */
export function stage(a: Avatar, css: number, kind: Kind, o: { dpr?: number; unkept?: boolean } = {}): boolean {
	const dpr = o.dpr ?? DPR;
	const key = keyOf(a, css, kind, dpr);
	if (BUNDLED[key] || ui.untracked(() => shown.has(key))) return true;
	if (fromAhead(key, true)) return true;
	if (landing.has(key)) {
		land();
		return true;
	}
	ui.untracked(() => {
		// The stage shows one look: those it was asked for before and aren't being drawn yet (a colour dragged through) wait as the rest made ahead do, or go.
		for (const j of jobs.values()) if (j.rank === STAGE && !j.drawing && j.key !== key) j.unkept ? jobs.delete(j.key) : (j.rank = AHEAD);
		ask(a, css, kind, dpr, STAGE, o.unkept);
	});
	return false;
}

/**
 * Has the looks a studio may show next made ahead, at its stage's size,
 * the likeliest first: what was asked ahead before and isn't being drawn
 * gives way to these.
 */
export function ahead(looks: Avatar[], css: number, kind: Kind, dpr = DPR) {
	if (!drawing.ready || !workers) return;
	ui.untracked(() => {
		for (const j of [...jobs.values()]) if (j.rank === AHEAD && !j.drawing) jobs.delete(j.key);
		// The likeliest first: each asked a moment before the next.
		order += 1;
		const base = ++order * 1000 + looks.length;
		looks.forEach((a, i) => {
			const key = keyOf(a, css, kind, dpr);
			if (BUNDLED[key] || shown.has(key) || made.has(key) || landing.has(key) || jobs.has(key)) return;
			jobs.set(key, { key, a: { ...a }, css, kind, dpr, rank: AHEAD, body: bodyOf(a), at: base - i, unkept: true, checked: true });
		});
		trim();
		void pump();
	});
}

/** The next for drawer d: of the highest rank waiting, looked for on disk already, its bodies' first where one is, the latest asked first. The first drawer makes nothing ahead: it's free for the stage's next picture, which then never waits for one made ahead to be done. */
function next(d: number): Job | null {
	let best: Job | null = null, mine: Job | null = null;
	const better = (j: Job, than: Job | null) => !than || j.rank < than.rank || (j.rank === than.rank && j.at > than.at);
	for (const j of jobs.values()) {
		if (j.drawing || !j.checked || (j.rank === AHEAD && d === 0 && drawers.length > 1)) continue;
		if (better(j, best)) best = j;
		if (j.body % drawers.length === d && better(j, mine)) mine = j;
	}
	return mine && best && mine.rank === best.rank ? mine : best;
}

let pumping = false;
async function pump() {
	if (pumping || !drawing.ready) return;
	pumping = true;
	try {
		// Those just asked for, looked for on disk first, all in one question.
		const asked = [...jobs.values()].filter((j) => !j.checked);
		if (asked.length) await fromDisk(asked);
		drawers.forEach((d, i) => {
			if (d.busy) return;
			const job = next(i);
			if (!job) return;
			job.drawing = d.busy = true;
			void d
				.draw(job)
				.then((png) => drawn(job, png))
				.catch((err) => console.error(`Bots: drawing ${job.key}: ${err instanceof Error ? err.message : err}`))
				.finally(() => {
					d.busy = false;
					d.tidy?.();
					if (jobs.get(job.key) === job) jobs.delete(job.key);
					void pump();
				});
		});
	} finally {
		pumping = false;
	}
	if ([...jobs.values()].some((j) => !j.checked)) void pump();
}

/** A picture drawn: shown (the stage's at once), or kept ahead. */
function drawn(job: Job, png: Uint8Array | null) {
	if (!png) return;
	if (job.rank === AHEAD) {
		while (madeBytes + png.length > AHEAD_BYTES && made.size) {
			const [k, v] = made.entries().next().value!;
			made.delete(k);
			madeBytes -= v.length;
		}
		made.set(job.key, png);
		madeBytes += png.length;
		return;
	}
	keep(job.key, png, job.rank === STAGE);
	if (!job.unkept) save(job.key, png);
}

/** How many pictures wait to be made: none once all asked for are drawn. */
export const waiting = () => jobs.size;

// ---- Shown ----

/**
 * The pictures just made, for a moment (FRESH ms): the window takes that
 * long to fetch one, a grey box in its place meanwhile, so a picture
 * larger than a mark shows what it did before, with the new one hidden
 * beside it to be fetched, until it's there (BotAvatar).
 */
const fresh = ui.store(new Map<string, true>());
const FRESH = 280;

// Pictures made and not shown yet. They're shown together, a few times a
// second (land), not each as it's made: every one shown draws every surface
// that shows avatars again, and again as it stops being fresh. The stage's
// is shown at once.
//
// One beat does both: those of the beat before stop being fresh as the next
// land, FRESH ms on, in one draw.
const landing = new Map<string, Uint8Array>();
/** When each fresh one landed. */
const landed = new Map<string, number>();
let beat: ReturnType<typeof setTimeout> | null = null;
const LAND = 120;

function keep(key: string, png: Uint8Array, now = false) {
	landing.set(key, png);
	if (now) land();
	else beat ??= setTimeout(land, LAND);
}

function land() {
	if (beat) clearTimeout(beat);
	beat = null;
	const now = Date.now();
	// Those that have been fresh long enough: the window has them.
	for (const [key, at] of landed) {
		if (now - at < FRESH - 20) continue;
		landed.delete(key);
		fresh.delete(key);
		inlined.delete(key);
	}
	const keys = [...landing.keys()];
	for (const [key, png] of landing) {
		const was = shown.get(key);
		if (was) shownBytes -= was.length;
		shown.set(key, png);
		shownBytes += png.length;
		fresh.set(key, true);
		landed.set(key, now);
	}
	landing.clear();
	// The next beat, when the last of these stops being fresh: what's made until then lands with it.
	let last = 0;
	for (const at of landed.values()) last = Math.max(last, at);
	if (landed.size) beat = setTimeout(land, Math.max(20, last + FRESH - now));
	// The oldest go first past the budget (a Map keeps the order they were set in).
	for (const [k, v] of shown) {
		if (shownBytes <= SHOWN_BYTES) break;
		if (keys.includes(k)) continue;
		shown.delete(k);
		shownBytes -= v.length;
	}
}

/**
 * A's still as a surface's one picture shows it (a studio's stage): its
 * bytes, or while it's fresh a data: URL of them, which a window shows
 * without fetching it (the others wait out the fetch behind what they
 * showed), with the bytes beside it for the window to fetch meanwhile
 * (warm). Null where it isn't there: stage asks for it.
 */
export function staged(a: Avatar, css: number, kind: Kind, dpr = DPR): { src: Uint8Array | string; warm?: Uint8Array } | null {
	const key = keyOf(a, css, kind, dpr);
	const file = BUNDLED[key];
	if (file) return { src: file };
	const png = shown.get(key);
	if (!png) return null;
	if (!fresh.has(key)) return { src: png };
	let url = inlined.get(key);
	if (!url) {
		// Only while it's fresh: the picture by reference takes its place once the window has that, or every draw of the surface would carry it.
		if (inlined.size >= 4) inlined.delete(inlined.keys().next().value!);
		inlined.set(key, (url = "data:image/png;base64," + base64(png)));
	}
	return { src: url, warm: png };
}
const inlined = new Map<string, string>();

/** What shows while a's still is made: the same look in another state (one that just stopped working, say); null where there's none. */
export function meanwhile(a: Avatar, css: number, kind: Kind, dpr = DPR): Uint8Array | string | null {
	for (const k of ["default", "worried", "working", "sleeping"] as const) {
		if (k === kind) continue;
		const key = keyOf(a, css, k, dpr);
		const p = BUNDLED[key] ?? shown.get(key);
		if (p) return p;
	}
	return null;
}

/** Whether a's picture was made a moment ago: the window is still fetching it (fresh). */
export const isFresh = (a: Avatar, css: number, kind: Kind, dpr = DPR) => fresh.has(keyOf(a, css, kind, dpr));

// ---- On disk ----

/** At most this many bytes of pictures kept on disk: the oldest used go past it. */
const KEPT_BYTES = 48 << 20;

/**
 * The pictures of jobs that were made before, from the database: shown
 * without being drawn. All of them in one question: a page asks for many
 * at once, and a question each was as many round trips before the first
 * was drawn.
 */
async function fromDisk(list: Job[]) {
	for (const j of list) j.checked = true;
	const d = await database().catch(() => null);
	if (!d) return;
	const found: string[] = [];
	// Under the 500 rows a question answers, and SQLite's count of ?s.
	for (let i = 0; i < list.length; i += 200) {
		const some = list.slice(i, i + 200);
		const rows = await d.all(`SELECT key, png FROM pictures WHERE key IN (${some.map(() => "?").join(",")})`, some.map((j) => j.key)).catch(() => []);
		for (const row of rows) {
			const job = some.find((j) => j.key === row.key);
			if (!job || typeof row.png !== "string" || job.drawing) continue;
			keep(job.key, unbase64(row.png), job.rank === STAGE);
			jobs.delete(job.key);
			found.push(job.key);
		}
	}
	if (found.length) void d.exec(`UPDATE pictures SET used = ? WHERE key IN (${found.map(() => "?").join(",")})`, [Date.now(), ...found]).catch(() => {});
}

// Kept on disk after it's shown, one write after another, never waited for
// by the next picture's drawing; what's past the budget goes every so many
// writes, not at each (it reads every row's size).
let saving: Promise<unknown> = Promise.resolve();
let saves = 0;
function save(key: string, png: Uint8Array) {
	saving = saving.then(async () => {
		const d = await database().catch(() => null);
		if (!d) return;
		const text = base64(png);
		await d.exec("INSERT OR REPLACE INTO pictures (key, png, used, size) VALUES (?, ?, ?, ?)", [key, text, Date.now(), text.length]).catch(() => {});
		if (++saves % 32 === 1) await d.exec("DELETE FROM pictures WHERE key IN (SELECT key FROM (SELECT key, SUM(size) OVER (ORDER BY used DESC) AS total FROM pictures) WHERE total > ?)", [KEPT_BYTES]).catch(() => {});
	});
}

/** Base64 as bytes: the host's own decoding where it has it, a hundred times this loop's speed. */
function unbase64(s: string): Uint8Array {
	const native = (Uint8Array as unknown as { fromBase64?: (s: string) => Uint8Array }).fromBase64;
	if (native) return native(s);
	const bin = atob(s);
	const b = new Uint8Array(bin.length);
	for (let i = 0; i < bin.length; i++) b[i] = bin.charCodeAt(i);
	return b;
}

const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
/** Bytes as base64: the host's own encoding where it has it (a stage's picture took 60 ms of this loop, at every click). */
export function base64(b: Uint8Array): string {
	const native = (b as { toBase64?: () => string }).toBase64;
	if (native) return native.call(b);
	const out: string[] = [];
	for (let i = 0; i < b.length; i += 3) {
		const n = (b[i]! << 16) | ((b[i + 1] ?? 0) << 8) | (b[i + 2] ?? 0);
		out.push(B64[(n >> 18) & 63]! + B64[(n >> 12) & 63]! + (i + 1 < b.length ? B64[(n >> 6) & 63]! : "=") + (i + 2 < b.length ? B64[n & 63]! : "="));
	}
	return out.join("");
}
