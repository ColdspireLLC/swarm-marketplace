// The canvases: one Chromium (chromium.ts), and in it a page for each
// design that's open, running the canvas (stage.txt). A window sees a
// design as that page's screencast, put in a framebuffer the size of the
// place it's drawn in, and its pointer and keys go back to the page; the
// agents' tools and the inspector call the page (window.__design), and
// the page tells what the user did there (a selection, an edit, a
// comment's place), which is kept (store.ts) and can be undone. A page
// apart, with scripts off, draws one frame alone for a screenshot, a
// small picture for the lists, or an export.
import { framebuffer, process, settings, ui, type FramebufferInput, type OpenFramebuffer } from "swarm";
import { Cdp, CdpError } from "./cdp";
import { ChromiumError, launch, type Running } from "./chromium";
import { fromBase64, jpegSize, toBase64 } from "./bytes";
import { keyEvent } from "./keys";
import STAGE from "./stage.txt";
import * as store from "./store";
import type { Comment, FrameDoc } from "./store";

export { toBase64 };

export const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** What the canvas refused, as the agent or the user reads it. */
export class StageError extends Error {
	constructor(message: string) {
		super(message);
		this.name = "StageError";
	}
}

/** An element of the selection, as the canvas describes it. */
/** What an element is, as the layers and the inspector show it. */
export type Kind = "text" | "picture" | "vector" | "control" | "row" | "column" | "grid" | "box";

export type Picked = {
	id: string;
	tag: string;
	kind: Kind;
	/** What it's called: its text, else its class, else its tag. */
	name: string;
	classes: string;
	/** Its text, when text is all it holds. */
	text: string | null;
	/** It's a text with parts of it styled: edited in place, on the canvas. */
	rich: boolean;
	/** It's placed by its own left and top: dragging moves it, where what flows is moved among its siblings. */
	positioned: boolean;
	preview: string;
	children: number;
	x: number;
	y: number;
	w: number;
	h: number;
	styles: Record<string, string>;
	inline: Record<string, string>;
	path: { id: string; tag: string }[];
};

export type Selection =
	| { kind: "frame"; frame: string; title: string; ids: string[]; w: number; h: number; x: number; y: number; contentHeight: number; background: string }
	| { kind: "element"; frame: string; title: string; ids: string[]; items: Picked[] };

/** An element as a row of the layers' tree. */
export type Layer = { id: string; tag: string; kind: Kind; label: string; depth: number; kids: number; hidden: boolean; locked: boolean };

/** Where the user pointed to comment. */
export type CommentAt = { frame: string; el: string; x: number; y: number; ex: number; ey: number };

type Change = { id: string; before: FrameDoc | null; after: FrameDoc | null };
type Step = { label: string; changes: Change[]; bytes: number };

export type Session = {
	work: string;
	target: string;
	sid: string;
	/** Its page has the design's frames: until then nothing but the opening itself calls it. */
	opened: boolean;
	fb: OpenFramebuffer | null;
	fbW: number;
	fbH: number;
	/** The place a window draws the picture in, once a window said. */
	place: { width: number; height: number; scale: number } | null;
	/** Whether its picture has the page's shape or a panel's, and when Design's page last drew it. */
	wide: boolean;
	wideAt: number;
	/** The size the canvas's page has now, in its pixels, and how many of them make a point: what the pointer is mapped by. */
	dims: { width: number; height: number; k: number };
	/** The page of the design it shows: "" the first. */
	pageId: string;
	casting: boolean;
	/** Whether a window draws it, where Swarm says; null where it doesn't. */
	shown: boolean | null;
	seenAt: number;
	usedAt: number;
	sel: Selection | null;
	/** A text is being edited in place: keys and a paste go into it. */
	editing: boolean;
	/** Goes up as the design's frames change: what was read of them before is stale. */
	rev: number;
	layers: { frame: string; rev: number; rows: Layer[] } | null;
	layersBusy: boolean;
	colors: { frame: string; rev: number; list: string[] } | null;
	colorsBusy: boolean;
	tool: "select" | "hand" | "comment";
	zoom: number;
	draft: CommentAt | null;
	pin: string;
	undo: Step[];
	redo: Step[];
	buttons: number;
	click: { at: number; x: number; y: number; count: number };
	paste: string | null;
	sizing: ReturnType<typeof setTimeout> | null;
	/** The page being sized to its place, while it is: the window's pointer and keys wait for it (input). */
	resizing: Promise<void> | null;
	/** The window's pointer and keys, sent to the page in the order they came. */
	inputs: Promise<void>;
	settling: ReturnType<typeof setTimeout> | null;
	chain: Promise<unknown>;
	closed: boolean;
};

/** The color behind the frames and the accent of the canvas's marks where the window doesn't say its own: Swarm's own themes'. */
const LOOKS = { light: { dark: false, ground: "#efeeeb", accent: "#2f6bea" }, dark: { dark: true, ground: "#0f0f0e", accent: "#5a8dff" } } as const;

export type Look = { dark: boolean; ground: string; accent: string };

/** How the window that last drew a canvas looks, once one said (a framebuffer's theme event); null on a Swarm from before it. */
let themed: Look | null = null;

const mix = (a: string, b: string, t: number) => {
	const at = (h: string, i: number) => parseInt(h.slice(1 + i * 2, 3 + i * 2), 16);
	return "#" + [0, 1, 2].map((i) => Math.round(at(a, i) + (at(b, i) - at(a, i)) * t).toString(16).padStart(2, "0")).join("");
};

/**
 * How the canvases look: as the Canvas setting says, light or dark, in
 * Swarm's own colors; or, left to follow Swarm, as the window does: a
 * ground a shade off its background (toward its text where it's light,
 * toward black where it's dark, so white frames keep their edges) and
 * its accent for what's selected.
 */
export function look(): Look {
	const set = settings.get("canvas");
	if (set === "light" || set === "dark") return { ...LOOKS[set], accent: themed?.accent ?? LOOKS[set].accent };
	return themed ?? LOOKS.light;
}

export const state = {
	/** Why no canvas can be drawn, "" when one can. */
	error: "",
	/** No Chromium is there: the canvas offers the download. */
	missing: false,
};

/** Tests shorten these. */
export const timing = { idle: 10 * 60_000, hidden: 75_000, stop: 60_000, probe: 30_000, thumb: 1200 };

const sessions = new Map<string, Session>();
const opening = new Map<string, Promise<Session>>();
let running: Running | null = null;
let starting: Promise<Running> | null = null;
let idleSince = 0;

export const bump = () => ui.update();

const TELL = "__designTell";
const MAX_SESSIONS = 6;
const MAX_PICTURES = 4;
/**
 * The picture where the window doesn't say its size (a Swarm from before
 * a framebuffer's size event): a panel's shape or a page's, at two pixels
 * a point, which the element then takes the shape of.
 */
const FALLBACK = { narrow: { width: 560, height: 440, scale: 2 }, wide: { width: 1120, height: 760, scale: 2 } };
const MAX_PIXELS = 3_200_000;
/** How long after Design's page last drew a picture it keeps the page's shape. */
const WIDE_HOLDS = 2000;
const NOTCH = 100;

// ---- Chromium ----

function browser(): Promise<Running> {
	if (running) return Promise.resolve(running);
	return (starting ??= launch("profile")
		.then((r) => {
			running = r;
			state.error = "";
			state.missing = false;
			listen(r);
			return r;
		})
		.catch((e) => {
			state.error = message(e);
			state.missing = e instanceof ChromiumError && e.missing;
			bump();
			throw e;
		})
		.finally(() => (starting = null)));
}

function listen(r: Running) {
	const { cdp } = r;
	cdp.onClose = () => {
		if (running !== r) return;
		running = null;
		shot = null;
		for (const s of [...sessions.values()]) drop(s);
		r.stop();
		state.error = "Chromium stopped. Open the design again to start it.";
		bump();
	};
	cdp.on("Runtime.bindingCalled", (p, sid) => {
		if (p.name !== TELL) return;
		const s = bySid(sid);
		if (!s) return;
		try {
			told(s, JSON.parse(String(p.payload)));
		} catch (e) {
			console.warn(`the canvas said what couldn't be read: ${message(e)}`);
		}
	});
	cdp.on("Page.screencastFrame", (p, sid) => {
		const began = performance.now();
		const s = bySid(sid);
		if (s) frame(s, String(p.data ?? ""));
		const took = performance.now() - began;
		// Acknowledged once drawn: Chromium sends the next only then, 30 a second at most.
		setTimeout(() => void cdp.send("Page.screencastFrameAck", { sessionId: p.sessionId }, sid).catch(() => {}), Math.max(33 - took, took));
	});
	cdp.on("Target.targetCrashed", (p) => {
		const s = [...sessions.values()].find((x) => x.target === p.targetId);
		if (s) drop(s);
		bump();
	});
}

const bySid = (sid: string) => [...sessions.values()].find((s) => s.sid === sid);

/** Gives every open canvas the look as it is now: the window's theme changed, or the Canvas setting. */
export function relook() {
	const l = look();
	for (const s of sessions.values()) if (s.opened) void stage(s, "look", l).catch(() => {});
	bump();
}

/** Whether Chromium runs. */
export const isRunning = () => running !== null;

/** Stops Chromium and every canvas: as the plugin stops, or for another Chromium to take its place. */
export async function shutdown() {
	for (const t of thumbTimers.values()) clearTimeout(t);
	thumbTimers.clear();
	for (const s of [...sessions.values()]) drop(s);
	const r = running;
	running = null;
	shot = null;
	if (r) {
		r.cdp.onClose = null;
		r.cdp.close();
		r.stop();
	}
}

/** Tries again after what stopped the canvas was fixed (a download, a setting). */
/** The picture's shape where the window gives it none: the size its canvas is drawn at. */
/** Whether a canvas's place is too short to float its tools over (a phone's keyboard up under a panel): what it has is the design's. */
export const short = (s: Session) => !!s.place && s.place.height < 220;

export function shape(work: string): number | null {
	const s = peek(work);
	if (!s || s.place || !s.dims.height) return null;
	return s.dims.width / s.dims.height;
}

export function retry() {
	state.error = "";
	state.missing = false;
	bump();
}

// ---- a design's page ----

function fresh(work: string): Session {
	return { work, target: "", sid: "", opened: false, fb: null, fbW: 0, fbH: 0, place: null, wide: false, wideAt: 0, dims: { width: 0, height: 0, k: 1 }, pageId: "", casting: false, shown: null, seenAt: Date.now(), usedAt: Date.now(), sel: null, editing: false, rev: 0, layers: null, layersBusy: false, colors: null, colorsBusy: false, tool: "select", zoom: 1, draft: null, pin: "", undo: [], redo: [], buttons: 0, click: { at: 0, x: 0, y: 0, count: 0 }, paste: null, sizing: null, resizing: null, inputs: Promise.resolve(), settling: null, chain: Promise.resolve(), closed: false };
}

/** The open canvas of a design, if it has one that's ready. */
export const peek = (work: string) => {
	const s = sessions.get(work);
	return s?.opened ? s : undefined;
};

/** A design's canvas, opened if it isn't: its page made in Chromium, its frames loaded. */
export function session(work: string): Promise<Session> {
	const have = peek(work);
	if (have) {
		have.usedAt = Date.now();
		return Promise.resolve(have);
	}
	let p = opening.get(work);
	if (!p) {
		p = open(work).finally(() => opening.delete(work));
		opening.set(work, p);
	}
	return p;
}

async function open(work: string): Promise<Session> {
	store.need(work);
	const { cdp } = await browser();
	// Room for it: the canvas longest unused that no window draws.
	if (sessions.size >= MAX_SESSIONS) {
		const out = [...sessions.values()].filter((s) => !visible(s)).sort((a, b) => a.usedAt - b.usedAt)[0];
		if (out) drop(out);
	}
	const s = fresh(work);
	const { targetId } = await cdp.send<{ targetId: string }>("Target.createTarget", { url: "about:blank" });
	s.target = targetId;
	try {
		const { sessionId } = await cdp.send<{ sessionId: string }>("Target.attachToTarget", { targetId, flatten: true });
		s.sid = sessionId;
		await Promise.all([cdp.send("Page.enable", {}, s.sid), cdp.send("Runtime.enable", {}, s.sid)]);
		await Promise.all([cdp.send("Runtime.addBinding", { name: TELL }, s.sid), cdp.send("Emulation.setFocusEmulationEnabled", { enabled: true }, s.sid).catch(() => {}), applySize(cdp, s)]);
		sessions.set(work, s);
		const r = await cdp.send<Evaluated>("Runtime.evaluate", { expression: STAGE, returnByValue: true }, s.sid);
		if (r.exceptionDetails) throw new StageError(`The canvas didn't start: ${thrown(r)}`);
		await load(s);
		// Only now is it anyone's to call: a call made while its frames load would draw what the load then clears.
		s.opened = true;
	} catch (e) {
		drop(s);
		throw e;
	}
	idleSince = 0;
	return s;
}

/** Shows the design as it's kept: after it opens, and after what changed it elsewhere. */
async function load(s: Session) {
	const w = store.need(s.work);
	const [frames, assets, comments] = await Promise.all([store.frames(s.work), store.assets(s.work), store.comments(s.work)]);
	// A canvas opened anew shows the page it showed last.
	s.pageId = store.pageIn(w, s.pageId || w.shown);
	await stage(s, "load", { frames, assets, comments: pins(comments), page: s.pageId, cam: w.cams[s.pageId] ?? null, k: s.dims.k, look: look(), empty: "Nothing drawn yet. Ask the agent: /design a settings screen for…" });
	const cam = await stage<{ z: number }>(s, "camera");
	s.zoom = cam.z;
}

const pins = (comments: Comment[]) => comments.map((c) => ({ id: c.id, n: c.n, frame: c.frame, el: c.el, x: c.x, y: c.y, ex: c.ex, ey: c.ey, resolved: c.resolved }));

/** Shows a design's comments' pins as they are now. */
export async function repin(work: string) {
	const s = peek(work);
	if (!s) return;
	await stage(s, "comments", pins(await store.comments(work)), s.pin).catch(() => {});
}

/** Shows another page of a design on its canvas, the camera where it was there. */
export async function showPage(s: Session, page: string): Promise<void> {
	const w = store.need(s.work);
	const to = store.pageIn(w, page);
	if (to === s.pageId) return;
	const cam = await stage<{ z: number }>(s, "page", to, w.cams[to] ?? null);
	s.pageId = to;
	void store.setShown(s.work, to).catch(() => {});
	s.zoom = cam.z;
	s.draft = null;
	s.layers = null;
	bump();
}

/** Closes a design's canvas: its page, its picture, what it could undo. */
export function drop(s: Session) {
	if (s.closed) return;
	s.closed = true;
	if (sessions.get(s.work) === s) sessions.delete(s.work);
	if (s.sizing) clearTimeout(s.sizing);
	if (s.settling) clearTimeout(s.settling);
	const fb = s.fb;
	s.fb = null;
	s.undo = [];
	s.redo = [];
	s.layers = null;
	s.colors = null;
	try {
		fb?.close();
	} catch {
		// closed already
	}
	if (running && s.target) void running.cdp.send("Target.closeTarget", { targetId: s.target }).catch(() => {});
}

/** Closes the canvas of a design that's gone. */
export function forget(work: string) {
	const s = sessions.get(work);
	if (s) drop(s);
	for (const k of [...thumbs.keys()]) if (k.startsWith(work + "/")) thumbs.delete(k);
}

type Evaluated = { result?: { value?: unknown }; exceptionDetails?: { text?: string; exception?: { description?: string; value?: unknown } } };

const thrown = (r: Evaluated) =>
	String(r.exceptionDetails?.exception?.description ?? r.exceptionDetails?.exception?.value ?? r.exceptionDetails?.text ?? "it failed")
		.split("\n")[0]!
		.replace(/^(Uncaught \(in promise\) )?Error: /, "");

/** Calls the canvas: window.__design[method](...args), what it returns. What it throws is the caller's to read. */
export async function stage<T = unknown>(s: Session, method: string, ...args: unknown[]): Promise<T> {
	if (!running || s.closed) throw new StageError("The canvas closed. Try again.");
	s.usedAt = Date.now();
	const expression = `(async () => JSON.stringify((await window.__design.${method}(...${JSON.stringify(args)})) ?? null))()`;
	let r: Evaluated;
	try {
		r = await running.cdp.send<Evaluated>("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }, s.sid, 60_000);
	} catch (e) {
		throw new StageError(e instanceof CdpError ? `The canvas didn't answer: ${e.message}` : message(e));
	}
	if (r.exceptionDetails) throw new StageError(thrown(r));
	return JSON.parse(String(r.result?.value ?? "null")) as T;
}

/** Runs one thing at a time on a canvas: what keeps a change after what made it. */
export function serial<T>(s: Session, fn: () => Promise<T>): Promise<T> {
	const next = s.chain.then(fn, fn);
	s.chain = next.catch(() => {});
	return next;
}

/** A frame's elements as the layers' tree, as last read: read again, for the next render, when the frame changed. */
export function layers(s: Session, frame: string): Layer[] {
	const have = s.layers;
	if (have && have.frame === frame && have.rev === s.rev) return have.rows;
	if (!s.layersBusy) {
		s.layersBusy = true;
		const rev = s.rev;
		void stage<Layer[]>(s, "layers", frame)
			.then((rows) => (s.layers = { frame, rev, rows }))
			.catch(() => (s.layers = { frame, rev, rows: [] }))
			.finally(() => {
				s.layersBusy = false;
				bump();
			});
	}
	return have && have.frame === frame ? have.rows : [];
}

/** The colors a frame uses, the most used first, as last read: read again, for the next render, when the frame changed. */
export function palette(s: Session, frame: string): string[] {
	const have = s.colors;
	if (have && have.frame === frame && have.rev === s.rev) return have.list;
	if (!s.colorsBusy) {
		s.colorsBusy = true;
		const rev = s.rev;
		void stage<string[]>(s, "palette", frame)
			.then((list) => (s.colors = { frame, rev, list }))
			.catch(() => (s.colors = { frame, rev, list: [] }))
			.finally(() => {
				s.colorsBusy = false;
				bump();
			});
	}
	return have && have.frame === frame ? have.list : [];
}

// ---- what the canvas tells ----

type Told =
	| { t: "ready" }
	| { t: "sel"; sel: Selection | null }
	| { t: "tool"; tool: Session["tool"] }
	| { t: "cam"; cam: store.Camera; page?: string }
	| { t: "editing"; on: boolean }
	| { t: "edit"; label: string; frames: FrameDoc[]; removed?: string[] }
	| { t: "comment"; at: CommentAt }
	| { t: "pin"; id: string }
	| { t: "undo" }
	| { t: "redo" };

function told(s: Session, m: Told) {
	s.usedAt = Date.now();
	switch (m.t) {
		case "sel":
			s.sel = m.sel;
			break;
		case "tool":
			s.tool = m.tool;
			if (m.tool !== "comment") s.draft = null;
			break;
		case "editing":
			s.editing = m.on;
			break;
		case "cam":
			s.zoom = m.cam.z;
			void store.setCamera(s.work, m.page ?? s.pageId, m.cam).catch(() => {});
			break;
		case "edit":
			void serial(s, () => userEdit(s, m.label, m.frames ?? [], m.removed ?? [])).catch((e) => ui.toast(`Couldn't keep that change: ${message(e)}`));
			break;
		case "comment":
			s.draft = m.at;
			s.pin = "";
			break;
		case "pin":
			s.pin = m.id;
			s.draft = null;
			break;
		case "undo":
			void undo(s);
			break;
		case "redo":
			void redo(s);
			break;
		default:
			return;
	}
	bump();
}

// ---- changes, kept and undone ----

const weight = (f: FrameDoc | null) => (f ? f.html.length + f.css.length : 0);
const UNDO = { steps: 40, bytes: 8 << 20 };

/** Keeps the frames a change made, and remembers how they were, to undo it. */
export async function record(s: Session, label: string, frames: FrameDoc[], removed: string[] = []): Promise<Change[]> {
	const changes: Change[] = [];
	for (const after of frames) {
		const before = await store.frame(s.work, after.id);
		await store.putFrame(s.work, after);
		changes.push({ id: after.id, before, after });
		staleThumb(s.work, after.id);
	}
	for (const id of removed) {
		const before = await store.frame(s.work, id);
		if (!before) continue;
		await store.removeFrame(s.work, id);
		changes.push({ id, before, after: null });
	}
	if (changes.length) {
		s.rev++;
		s.undo.push({ label, changes, bytes: changes.reduce((n, c) => n + weight(c.before) + weight(c.after), 0) });
		s.redo = [];
		trim(s);
	}
	return changes;
}

function trim(s: Session) {
	let bytes = s.undo.reduce((n, st) => n + st.bytes, 0);
	while (s.undo.length > UNDO.steps || (bytes > UNDO.bytes && s.undo.length > 1)) bytes -= s.undo.shift()!.bytes;
}

async function userEdit(s: Session, label: string, frames: FrameDoc[], removed: string[]) {
	await record(s, label, frames, removed);
	if (removed.length) await repin(s.work);
	bump();
}

async function put(s: Session, id: string, f: FrameDoc | null) {
	s.rev++;
	if (f) {
		await stage(s, "restore", f);
		await store.putFrame(s.work, f);
		staleThumb(s.work, id);
	} else {
		await stage(s, "remove", id);
		await store.removeFrame(s.work, id);
	}
}

/** Takes back the last change to the design: the user's or an agent's. */
export function undo(s: Session): Promise<string> {
	return serial(s, async () => {
		const st = s.undo.pop();
		if (!st) return "";
		for (const c of [...st.changes].reverse()) await put(s, c.id, c.before);
		s.redo.push(st);
		await repin(s.work);
		bump();
		return st.label;
	});
}

export function redo(s: Session): Promise<string> {
	return serial(s, async () => {
		const st = s.redo.pop();
		if (!st) return "";
		for (const c of st.changes) await put(s, c.id, c.after);
		s.undo.push(st);
		await repin(s.work);
		bump();
		return st.label;
	});
}

/** Puts frames back as they were (a turn's restore), as one change that can be undone. */
export function restore(s: Session, label: string, before: Record<string, FrameDoc | null>): Promise<void> {
	return serial(s, async () => {
		const changes: Change[] = [];
		for (const [id, was] of Object.entries(before)) {
			const now = await store.frame(s.work, id);
			if (!was && !now) continue;
			await put(s, id, was);
			changes.push({ id, before: now, after: was });
		}
		if (changes.length) {
			s.undo.push({ label, changes, bytes: changes.reduce((n, c) => n + weight(c.before) + weight(c.after), 0) });
			s.redo = [];
			trim(s);
		}
		await repin(s.work);
		bump();
	});
}

// ---- the picture ----

const visible = (s: Session) => s.fb !== null && (s.shown ?? Date.now() - s.seenAt < timing.hidden);

/**
 * The canvas's page, as large as the picture's pixels: Chromium casts a
 * page at one pixel a CSS pixel whatever scale it's told, so the page is
 * laid out in the display's pixels and draws what's its own k times
 * larger (the stage's scale), k of them to a point of the window's.
 */
function sizeOf(s: Session) {
	const p = s.place ?? (s.wide ? FALLBACK.wide : FALLBACK.narrow);
	// As small as the place gets, a phone's keyboard up under a panel: a page of another shape would be drawn smaller, with bars.
	const w = Math.max(160, Math.min(4096, p.width));
	const h = Math.max(64, Math.min(4096, p.height));
	let k = Math.max(1, Math.min(3, p.scale || 1));
	if (w * k * h * k > MAX_PIXELS) k = Math.max(1, Math.sqrt(MAX_PIXELS / (w * h)));
	return { width: Math.round(w * k), height: Math.round(h * k), k };
}

async function applySize(cdp: Cdp, s: Session) {
	const z = sizeOf(s);
	await cdp.send("Emulation.setDeviceMetricsOverride", { width: z.width, height: z.height, deviceScaleFactor: 1, mobile: false }, s.sid);
	s.dims = z;
	return z;
}

/** A design's picture for a window to draw, opened as it's first drawn: 0 while its canvas isn't open yet, or four others are on screen. */
export function picture(work: string, wide: boolean): number {
	const s = peek(work);
	if (!s) {
		void session(work)
			.then(bump)
			.catch(() => bump());
		return 0;
	}
	s.seenAt = Date.now();
	// Where the window doesn't say the picture's place, its shape is the page's while the page draws it: a
	// thread's panel under the page renders too, and mustn't take the shape back. Once the page has
	// been quiet a while, a render of the panel alone does.
	if (wide) s.wideAt = Date.now();
	const shape = wide || Date.now() - s.wideAt < WIDE_HOLDS;
	if (!wide && shape && !s.settling) {
		s.settling = setTimeout(() => {
			s.settling = null;
			bump();
		}, WIDE_HOLDS + 100);
	}
	if (s.wide !== shape) {
		s.wide = shape;
		if (!s.place) void resize(s);
	}
	if (s.fb) return s.fb.id;
	const open = [...sessions.values()].filter((x) => x.fb);
	if (open.length >= MAX_PICTURES) {
		const out = open.filter((x) => !visible(x)).sort((a, b) => a.seenAt - b.seenAt)[0];
		if (!out) return 0;
		closePicture(out);
	}
	const z = s.dims;
	s.fbW = z.width;
	s.fbH = z.height;
	s.fb = framebuffer.open({
		width: s.fbW,
		height: s.fbH,
		title: "Design",
		onInput: (e) => input(s, e),
		onClose: () => {
			if (!s.fb) return;
			s.fb = null;
			s.shown = null;
			void recast(s);
		},
	});
	void recast(s);
	return s.fb.id;
}

function closePicture(s: Session) {
	const fb = s.fb;
	if (!fb) return;
	s.fb = null;
	s.shown = null;
	try {
		fb.close();
	} catch {
		// closed already
	}
	void recast(s);
}

/** Casts the canvas into its picture while it has one that's drawn, and nothing otherwise. */
function recast(s: Session): Promise<void> {
	return serial(s, async () => {
		if (!running || s.closed) return;
		const want = s.fb !== null && s.shown !== false;
		if (want === s.casting) return;
		const { cdp } = running;
		if (!want) {
			s.casting = false;
			await cdp.send("Page.stopScreencast", {}, s.sid).catch(() => {});
			return;
		}
		const z = s.dims;
		s.casting = true;
		try {
			await cdp.send("Page.startScreencast", { format: "jpeg", quality: 92, maxWidth: z.width, maxHeight: z.height, everyNthFrame: 1 }, s.sid);
		} catch (e) {
			s.casting = false;
			throw e;
		}
	}).catch((e) => console.warn(`casting the canvas: ${message(e)}`));
}

function resize(s: Session): Promise<void> {
	const done: Promise<void> = serial(s, async () => {
		if (!running || s.closed) return;
		const { cdp } = running;
		const z = await applySize(cdp, s);
		const cam = await stage<{ z: number }>(s, "scale", z.k);
		s.zoom = cam.z;
		if (!s.casting) return;
		// A cast keeps the size it began at: begun again at the new one.
		await cdp.send("Page.stopScreencast", {}, s.sid).catch(() => {});
		await cdp.send("Page.startScreencast", { format: "jpeg", quality: 92, maxWidth: z.width, maxHeight: z.height, everyNthFrame: 1 }, s.sid);
	})
		.catch((e) => console.warn(`sizing the canvas: ${message(e)}`))
		.finally(() => {
			if (s.resizing === done) s.resizing = null;
		});
	s.resizing = done;
	return done;
}

function frame(s: Session, data: string) {
	if (!s.fb || !data) return;
	try {
		const bytes = fromBase64(data);
		const z = jpegSize(bytes);
		if (!z) return;
		if (z.width !== s.fbW || z.height !== s.fbH) {
			s.fb.resize(z.width, z.height);
			s.fbW = z.width;
			s.fbH = z.height;
		}
		s.fb.put(0, 0, z.width, z.height, bytes, "jpeg");
	} catch (e) {
		console.warn(`a picture of the canvas: ${message(e)}`);
	}
}

// ---- the window's pointer and keys ----

const modifiers = (e: { alt: boolean; ctrl: boolean; meta: boolean; shift: boolean }) => (e.alt ? 1 : 0) | (e.ctrl ? 2 : 0) | (e.meta ? 4 : 0) | (e.shift ? 8 : 0);

/**
 * What the window does on the picture, and what it says of it: the place
 * it's drawn in, whether it's drawn, and a paste. A Swarm from before
 * those says none of them, and the picture keeps a shape of its own.
 */
function input(s: Session, e: FramebufferInput) {
	if (e.type === "shown") {
		s.shown = e.shown;
		if (e.shown) s.seenAt = Date.now();
		void recast(s);
		return;
	}
	if (e.type === "clipboard") {
		s.paste = e.text;
		return;
	}
	if (e.type === "theme") {
		const hex = /^#[0-9a-f]{6}$/i;
		if (!hex.test(e.background) || !hex.test(e.text) || !hex.test(e.accent)) return;
		themed = { dark: e.dark, ground: e.dark ? mix(e.background, "#000000", 0.38) : mix(e.background, e.text, 0.055), accent: e.accent };
		relook();
		return;
	}
	if (e.type === "size") {
		if (!(e.width > 0 && e.height > 0 && e.scale > 0)) return;
		const wasShort = short(s);
		s.place = { width: e.width / e.scale, height: e.height / e.scale, scale: e.scale };
		if (short(s) !== wasShort) bump();
		// A window dragged to size says so many times: the canvas is sized where it ends.
		if (s.sizing) clearTimeout(s.sizing);
		s.sizing = setTimeout(() => {
			s.sizing = null;
			void resize(s);
		}, 120);
		return;
	}
	if (!running || s.closed) return;
	s.usedAt = s.seenAt = Date.now();
	// Against the picture as the point was placed on it: a Swarm from before pointers said its size, the one put last.
	const seen = "width" in e && e.width > 0 ? e.width : s.fbW;
	// After the page has taken the size it's being given, and its camera with it: a click as the panel
	// opens lands on what was shown where it was aimed, not on the page half laid out.
	s.inputs = s.inputs.then(async () => {
		if (s.resizing) await s.resizing;
		if (running && !s.closed) send(s, e, seen);
	});
}

/** Sends the window's pointer or key on to the page. */
function send(s: Session, e: Exclude<FramebufferInput, { type: "shown" | "clipboard" | "theme" | "size" }>, seen: number) {
	const cdp = running!.cdp;
	const go = (method: string, params: object) => void cdp.send(method, params, s.sid).catch(() => {});
	if (e.type === "key") {
		// In a text being edited, a paste pastes the user's clipboard, which the window told just before its key;
		// otherwise the key is the canvas's own paste, of the elements copied there.
		if ((e.ctrl || e.meta) && !e.alt && e.key.toLowerCase() === "v" && s.paste !== null) {
			const text = s.paste;
			if (!e.down) s.paste = null;
			if (s.editing) {
				if (e.down) go("Input.insertText", { text });
				return;
			}
		}
		go("Input.dispatchKeyEvent", keyEvent(e, process.platform));
		return;
	}
	const z = s.dims;
	const k = seen > 0 ? z.width / seen : 1;
	const at = { x: Math.round(e.x * k * 100) / 100, y: Math.round(e.y * k * 100) / 100, modifiers: modifiers(e) };
	if (e.wheel) {
		go("Input.dispatchMouseEvent", { type: "mouseWheel", ...at, deltaX: e.wheel.dx * NOTCH * z.k, deltaY: e.wheel.dy * NOTCH * z.k, buttons: e.buttons });
		return;
	}
	const changed = s.buttons ^ e.buttons;
	s.buttons = e.buttons;
	if (!changed) {
		go("Input.dispatchMouseEvent", { type: "mouseMoved", ...at, button: e.buttons & 1 ? "left" : "none", buttons: e.buttons });
		return;
	}
	for (const [bit, button] of [[1, "left"], [2, "right"], [4, "middle"]] as const) {
		if (!(changed & bit)) continue;
		if (e.buttons & bit) {
			const now = Date.now();
			const again = bit === 1 && now - s.click.at < 400 && Math.abs(at.x - s.click.x) < 5 && Math.abs(at.y - s.click.y) < 5;
			s.click = { at: now, x: at.x, y: at.y, count: again ? Math.min(3, s.click.count + 1) : 1 };
			go("Input.dispatchMouseEvent", { type: "mousePressed", ...at, button, buttons: e.buttons, clickCount: s.click.count });
		} else {
			go("Input.dispatchMouseEvent", { type: "mouseReleased", ...at, button, buttons: e.buttons, clickCount: s.click.count || 1 });
		}
	}
}

// ---- a frame drawn alone ----

/** Whether a frame's document has what it draws with: its stylesheets, its fonts, its pictures. */
const SETTLED = `(() => {
	if ([...document.querySelectorAll('link[rel="stylesheet"]')].some((l) => !l.sheet)) return "stylesheets";
	if (!document.body) return "body";
	document.body.offsetHeight;
	if (document.fonts.status !== "loaded") return "fonts";
	if ([...document.images].some((i) => !i.complete)) return "pictures";
	return "ok";
})()`;

type Shot = { target: string; sid: string; frame: string };
let shot: Shot | null = null;
let shots: Promise<unknown> = Promise.resolve();
/** Until when a frame's fonts aren't waited for long: they didn't come last time (no network). */
let fontsLateUntil = 0;

async function shotPage(cdp: Cdp): Promise<Shot> {
	if (shot) return shot;
	const { targetId } = await cdp.send<{ targetId: string }>("Target.createTarget", { url: "about:blank" });
	const { sessionId } = await cdp.send<{ sessionId: string }>("Target.attachToTarget", { targetId, flatten: true });
	await Promise.all([cdp.send("Page.enable", {}, sessionId), cdp.send("Runtime.enable", {}, sessionId)]);
	// A design's document runs nothing: scripts are off for the page, beside the document's own policy.
	await cdp.send("Emulation.setScriptExecutionDisabled", { value: true }, sessionId);
	const tree = await cdp.send<{ frameTree: { frame: { id: string } } }>("Page.getFrameTree", {}, sessionId);
	return (shot = { target: targetId, sid: sessionId, frame: tree.frameTree.frame.id });
}

export type Capture = { scale?: number; element?: string; format?: "png" | "jpeg" | "pdf"; quality?: number };

/** A frame's document drawn by itself: a PNG or JPEG of it (or of one element), or a PDF of one page its size. */
export function capture(doc: { html: string; w: number; h: number }, o: Capture = {}): Promise<Uint8Array> {
	const run = async () => {
		const { cdp } = await browser();
		const p = await shotPage(cdp);
		const scale = Math.max(0.05, Math.min(3, o.scale ?? 1));
		const w = Math.round(doc.w);
		const h = Math.round(doc.h);
		await cdp.send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: Math.max(1, scale), mobile: false }, p.sid);
		const html = o.format === "pdf" ? doc.html.replace("<style id=\"design-base\">", `<style id="design-base">@page{size:${w}px ${h}px;margin:0}html{-webkit-print-color-adjust:exact;print-color-adjust:exact}`) : doc.html;
		await cdp.send("Page.setDocumentContent", { frameId: p.frame, html }, p.sid);
		// The page runs no script, its timers neither: what it waits for is asked from here until it's so,
		// twice running, since laying the text out is what asks for its fonts.
		const until = Date.now() + (Date.now() < fontsLateUntil ? 600 : 5000);
		let ready = 0;
		while (ready < 2 && Date.now() < until) {
			const r = await cdp.send<Evaluated>("Runtime.evaluate", { expression: SETTLED, returnByValue: true }, p.sid, 10_000);
			ready = r.result?.value === "ok" ? ready + 1 : 0;
			if (ready < 2) await new Promise((done) => setTimeout(done, 25));
		}
		fontsLateUntil = ready < 2 ? Date.now() + 60_000 : 0;
		if (o.format === "pdf") {
			const r = await cdp.send<{ data: string }>("Page.printToPDF", { printBackground: true, paperWidth: w / 96, paperHeight: h / 96, marginTop: 0, marginBottom: 0, marginLeft: 0, marginRight: 0, pageRanges: "1", preferCSSPageSize: true }, p.sid, 60_000);
			return fromBase64(r.data);
		}
		let clip = { x: 0, y: 0, width: w, height: h };
		if (o.element) {
			const id = o.element.replace(/^#/, "");
			const r = await cdp.send<Evaluated>("Runtime.evaluate", { expression: `(() => { const el = document.querySelector('[data-d="' + ${JSON.stringify(id)} + '"]'); if (!el) return null; const r = el.getBoundingClientRect(); return JSON.stringify({ x: r.x, y: r.y, width: r.width, height: r.height }); })()`, returnByValue: true }, p.sid);
			if (!r.result?.value) throw new StageError(`There's no element #${id} in that frame.`);
			const b = JSON.parse(String(r.result.value)) as typeof clip;
			// A margin around it, kept inside the frame, so it's seen where it sits.
			const pad = 12;
			const x = Math.max(0, Math.floor(b.x - pad));
			const y = Math.max(0, Math.floor(b.y - pad));
			clip = { x, y, width: Math.max(1, Math.min(w, Math.ceil(b.x + b.width + pad)) - x), height: Math.max(1, Math.min(h, Math.ceil(b.y + b.height + pad)) - y) };
		}
		const r = await cdp.send<{ data: string }>("Page.captureScreenshot", { format: o.format === "jpeg" ? "jpeg" : "png", quality: o.format === "jpeg" ? (o.quality ?? 80) : undefined, clip: { ...clip, scale: scale < 1 ? scale : 1 }, captureBeyondViewport: false }, p.sid, 60_000);
		// What it drew isn't kept in the page.
		void cdp.send("Page.setDocumentContent", { frameId: p.frame, html: "" }, p.sid).catch(() => {});
		return fromBase64(r.data);
	};
	const next = shots.then(run, run);
	shots = next.catch(() => {});
	return next;
}

// ---- the lists' small pictures ----

const thumbs = new Map<string, Uint8Array | null>();
const thumbTimers = new Map<string, ReturnType<typeof setTimeout>>();
const THUMBS = 120;
const THUMB_WIDTH = 480;

const thumbKey = (work: string, frame: string) => `${work}/${frame}`;

/** A frame changed: its small picture is made again a moment after the last change. */
function staleThumb(work: string, frame: string) {
	const key = thumbKey(work, frame);
	thumbs.delete(key);
	const t = thumbTimers.get(key);
	if (t) clearTimeout(t);
	thumbTimers.set(
		key,
		setTimeout(() => {
			thumbTimers.delete(key);
			void makeThumb(work, frame);
		}, timing.thumb),
	);
}

async function makeThumb(work: string, frame: string): Promise<Uint8Array | null> {
	const s = peek(work);
	const meta = store.get(work)?.frames.find((f) => f.id === frame);
	if (!s || !meta) return null;
	try {
		const doc = await stage<{ html: string; w: number; h: number }>(s, "document", frame);
		// The top of a long frame, as a card's picture shows it.
		const h = Math.min(doc.h, doc.w * 1.6);
		const bytes = await capture({ html: doc.html, w: doc.w, h }, { scale: Math.min(1, THUMB_WIDTH / doc.w), format: "jpeg", quality: 82 });
		await store.setThumb(work, frame, meta.rev, toBase64(bytes));
		remember(thumbKey(work, frame), bytes);
		bump();
		return bytes;
	} catch (e) {
		console.warn(`a small picture of ${frame}: ${message(e)}`);
		return null;
	}
}

function remember(key: string, bytes: Uint8Array | null) {
	thumbs.delete(key);
	thumbs.set(key, bytes);
	while (thumbs.size > THUMBS) thumbs.delete(thumbs.keys().next().value!);
}

/** A frame's small picture, if it's at hand; read (or made, where its canvas is open) for the next render when it isn't. */
export function thumb(work: string, frame: string): Uint8Array | null {
	const key = thumbKey(work, frame);
	if (thumbs.has(key)) return thumbs.get(key) ?? null;
	remember(key, null);
	void (async () => {
		const kept = await store.thumb(work, frame);
		if (kept) remember(key, fromBase64(kept));
		else if (!thumbTimers.has(key)) await makeThumb(work, frame);
		if (thumbs.get(key)) bump();
	})().catch(() => {});
	return null;
}

// ---- what runs by itself ----

/**
 * Lets go of what nobody uses: the pictures no window draws, the canvases
 * idle a while, and Chromium once none is open. A render marks a canvas
 * seen, and only what a window shows renders: each pass asks for one, so
 * a canvas left on screen stays, and one whose panel closed goes.
 */
export function sweep(now = Date.now()) {
	for (const s of [...sessions.values()]) {
		if (s.fb && !visible(s)) closePicture(s);
		if (!s.fb && now - s.usedAt > timing.idle) drop(s);
	}
	if (running && sessions.size === 0 && !starting && opening.size === 0) {
		if (!idleSince) idleSince = now;
		else if (now - idleSince > timing.stop) {
			idleSince = 0;
			void shutdown();
		}
	} else idleSince = 0;
	if ([...sessions.values()].some((s) => s.fb && s.shown === null)) bump();
}
