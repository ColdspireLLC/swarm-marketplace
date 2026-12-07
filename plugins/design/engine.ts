// The canvases: a page for each design that's open, running the canvas
// (stage.txt). While one of Swarm's windows is open on a computer, the
// page is in it: the window's own web view (swarm.webview), live and
// native in the panel, which takes the user's pointer and keys itself. A
// window that doesn't hold it (a phone's) draws its pictures in a
// framebuffer, and its pointer and keys go to the page as the user's.
// With no window open, the page is in a headless Chromium (chromium.ts)
// instead, whose screencast a window draws in a framebuffer the size of
// the place it's drawn in, its pointer and keys going back to the page.
// Either way the agents' tools and the inspector call the page
// (window.__design), and the page tells what the user did there (a
// selection, an edit, a comment's place), which is kept (store.ts) and
// can be undone. A page of Chromium's apart, with scripts off, draws one
// frame alone for a screenshot, a small picture for the lists, or an
// export.
import swarm, { framebuffer, process, settings, ui, type FramebufferInput, type OpenFramebuffer, type OpenWebview, type WebviewInput } from "swarm";
import { Cdp, CdpError } from "./cdp";
import { ChromiumError, launch, type Running } from "./chromium";
import { fromBase64, jpegSize, pngSize, toBase64 } from "./bytes";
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
	/** Its page in the user's window, where it's there; else target and sid are its page's in Chromium. */
	native: OpenWebview | null;
	/** What stops listening to the native page's events. */
	unlisten: (() => void) | null;
	/** Whether a window shows its native page, and the size it lays it out at, in CSS pixels, as it last said. */
	inView: boolean;
	laid: { width: number; height: number } | null;
	/** The native page's picture is being taken, for a window that doesn't hold the page. */
	capturing: boolean;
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
	/** The size the canvas's page has now, in its pixels, and how many of them make a point: what the pointer is mapped by. A native page's are CSS pixels, k 1. */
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

/** Whether the user's window is dark, as a page in it last said (its color scheme is the window's theme's); null until one did. */
let windowDark: boolean | null = null;

const mix = (a: string, b: string, t: number) => {
	const at = (h: string, i: number) => parseInt(h.slice(1 + i * 2, 3 + i * 2), 16);
	return "#" + [0, 1, 2].map((i) => Math.round(at(a, i) + (at(b, i) - at(a, i)) * t).toString(16).padStart(2, "0")).join("");
};

/**
 * How the canvases look: as the Canvas setting says, light or dark, in
 * Swarm's own colors; or, left to follow Swarm, as the window does: a
 * ground a shade off its background (toward its text where it's light,
 * toward black where it's dark, so white frames keep their edges) and
 * its accent for what's selected. A window that draws only native pages
 * tells no colors, only whether it's dark: Swarm's own look of that.
 */
export function look(): Look {
	const set = settings.get("canvas");
	if (set === "light" || set === "dark") return { ...LOOKS[set], accent: themed?.accent ?? LOOKS[set].accent };
	if (themed && (windowDark === null || themed.dark === windowDark)) return themed;
	return windowDark === null ? LOOKS.light : LOOKS[windowDark ? "dark" : "light"];
}

export const state = {
	/** Why no canvas can be drawn in Chromium, "" when one can. */
	error: "",
	/** No Chromium is there: the canvas offers the download, where it isn't in a window. */
	missing: false,
};

/** Why no canvas can be drawn in the window, "" when one can. */
let windowError = "";

// ---- pages in the window ----

/** The window's pages: undefined on a Swarm from before them, which draws every canvas in Chromium. */
const webview = (swarm as { webview?: typeof swarm.webview }).webview!;

/** Whether this Swarm opens a plugin's pages in its windows, and lets this one. */
let refused = typeof webview?.open !== "function";

/** Whether a canvas opens in the user's window now: one of Swarm's is open on a computer. */
export const inWindow = () => !refused && webview.available;

/** Whether the canvas can't draw for want of a Chromium: none is there, and no window could have it instead. */
export const needsChromium = () => state.missing && !inWindow();

/** Why the canvas can't draw, "" when it can: the window's reason where a window has the canvas, Chromium's where none does. */
export const cantDraw = () => (inWindow() ? windowError : state.error);

/** Tests shorten these. */
export const timing = { idle: 10 * 60_000, hidden: 75_000, stop: 60_000, probe: 30_000, thumb: 1200 };

const sessions = new Map<string, Session>();
const opening = new Map<string, Promise<Session>>();
let running: Running | null = null;
let starting: Promise<Running> | null = null;
let idleSince = 0;

export const bump = () => ui.update();

/** How long the canvas holds the plugin's ask for what it tells (window.__design.__next) with nothing to tell: well inside a script's timeout, the window's and Chromium's. */
const ASK = 20_000;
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

/**
 * Chromium, started if it isn't running. Why it couldn't start is the
 * canvas's to show where a canvas asked; offscreen work (a frame's
 * picture, quiet) only fails.
 */
function browser(quiet = false): Promise<Running> {
	if (running) return Promise.resolve(running);
	const p = (starting ??= launch("profile")
		.then((r) => {
			running = r;
			state.error = "";
			state.missing = false;
			listen(r);
			return r;
		})
		.finally(() => (starting = null)));
	if (quiet) return p;
	return p.catch((e) => {
		state.error = message(e);
		state.missing = e instanceof ChromiumError && e.missing;
		bump();
		throw e;
	});
}

function listen(r: Running) {
	const { cdp } = r;
	cdp.onClose = () => {
		if (running !== r) return;
		running = null;
		shot = null;
		const had = [...sessions.values()].filter((s) => !s.native);
		for (const s of had) drop(s);
		r.stop();
		if (had.length) state.error = "Chromium stopped. Open the design again to start it.";
		bump();
	};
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
	// One still loading too: its load may have read the look before it changed.
	for (const s of sessions.values()) void stage(s, "look", l).catch(() => {});
	bump();
}

/** Whether Chromium runs. */
export const isRunning = () => running !== null;

/**
 * Stops Chromium and the canvases in it, for another Chromium to take its
 * place; with all, the canvases in the window too, as the plugin stops.
 */
export async function shutdown(all = false) {
	if (all) {
		for (const t of thumbTimers.values()) clearTimeout(t);
		thumbTimers.clear();
		carried.clear();
		if (purging) clearTimeout(purging);
		purging = null;
	}
	for (const s of [...sessions.values()]) if (all || !s.native) drop(s);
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
export const short = (s: Session) => (s.native && s.inView && s.laid ? s.laid.height < 220 : !!s.place && s.place.height < 220);

export function shape(work: string): number | null {
	const s = peek(work);
	// A page in the window fills its place.
	if (!s || s.native || s.place || !s.dims.height) return null;
	return s.dims.width / s.dims.height;
}

export function retry() {
	state.error = "";
	state.missing = false;
	windowError = "";
	absent = false;
	bump();
}

// ---- a design's page ----

function fresh(work: string): Session {
	return { work, native: null, unlisten: null, inView: false, laid: null, capturing: false, target: "", sid: "", opened: false, fb: null, fbW: 0, fbH: 0, place: null, wide: false, wideAt: 0, dims: { width: 0, height: 0, k: 1 }, pageId: "", casting: false, shown: null, seenAt: Date.now(), usedAt: Date.now(), sel: null, editing: false, rev: 0, layers: null, layersBusy: false, colors: null, colorsBusy: false, tool: "select", zoom: 1, draft: null, pin: "", undo: [], redo: [], buttons: 0, click: { at: 0, x: 0, y: 0, count: 0 }, paste: null, sizing: null, resizing: null, inputs: Promise.resolve(), settling: null, chain: Promise.resolve(), closed: false };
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
	if (inWindow()) {
		const s = await openNative(work);
		if (s) return s;
	}
	const { cdp } = await browser();
	room();
	const s = fresh(work);
	const { targetId } = await cdp.send<{ targetId: string }>("Target.createTarget", { url: "about:blank" });
	s.target = targetId;
	try {
		const { sessionId } = await cdp.send<{ sessionId: string }>("Target.attachToTarget", { targetId, flatten: true });
		s.sid = sessionId;
		await Promise.all([cdp.send("Page.enable", {}, s.sid), cdp.send("Runtime.enable", {}, s.sid)]);
		await Promise.all([cdp.send("Emulation.setFocusEmulationEnabled", { enabled: true }, s.sid).catch(() => {}), applySize(cdp, s)]);
		sessions.set(work, s);
		const r = await cdp.send<Evaluated>("Runtime.evaluate", { expression: STAGE, returnByValue: true }, s.sid);
		if (r.exceptionDetails) throw new StageError(`The canvas didn't start: ${thrown(r)}`);
		await started(s);
	} catch (e) {
		// What it could undo, given back as it opens again.
		moved(s);
		throw e;
	}
	idleSince = 0;
	return s;
}

/** Room for one more canvas: the one longest unused that no window draws goes. */
function room() {
	if (sessions.size < MAX_SESSIONS) return;
	const out = [...sessions.values()].filter((s) => !visible(s)).sort((a, b) => a.usedAt - b.usedAt)[0];
	if (out) drop(out);
}

/**
 * Opens a design's canvas in the user's window: null where it didn't,
 * the window gone meanwhile or the user not granting the plugin pages
 * of its own there, and Chromium has it then.
 */
async function openNative(work: string): Promise<Session | null> {
	let page: OpenWebview;
	try {
		page = await webview.open({ url: "about:blank", session: "design", background: look().ground });
	} catch (e) {
		const m = message(e);
		if (/permission/.test(m)) refused = true;
		if (/permission|no window/.test(m)) return null;
		windowError = `The canvas didn't open in the window: ${m}`;
		bump();
		throw e;
	}
	room();
	const s = fresh(work);
	s.native = page;
	const offs = [
		page.on("shown", (z) => shownNative(s, page, z)),
		page.on("gone", () => {
			if (s.native !== page) return;
			// Its window closed (or its page crashed): the canvas opens again where it's next drawn or used, Chromium's where no window is.
			moved(s);
			bump();
		}),
	];
	s.unlisten = () => offs.forEach((off) => off());
	sessions.set(work, s);
	try {
		await evaluate(s, STAGE);
		await started(s);
	} catch (e) {
		const gone = s.closed;
		moved(s);
		if (gone) throw new StageError("The canvas closed as it opened. Try again.");
		windowError = `The canvas didn't start: ${message(e)}`;
		bump();
		throw e;
	}
	windowError = "";
	idleSince = 0;
	return s;
}

/** A canvas whose page runs the stage: what it tells heard, what it could undo before it moved given back, its design loaded, what was selected selected again. */
async function started(s: Session) {
	const c = carried.get(s.work);
	if (c) {
		carried.delete(s.work);
		s.undo = c.undo;
		s.redo = c.redo;
		s.tool = c.tool;
	}
	void hear(s);
	await load(s);
	// A frame or element gone meanwhile is no longer selected.
	if (c?.sel) await stage(s, "select", c.sel.frame, c.sel.kind === "element" ? c.sel.ids : []).catch(() => {});
	// Only now is it anyone's to call: a call made while its frames load would draw what the load then clears.
	s.opened = true;
}

/**
 * What a canvas could undo and what was selected in it, kept as its page
 * moves to the other engine or window (into a window that opened or the
 * user turned to, out of one that closed) until it opens there: a canvas
 * that doesn't open again lets it go as it would idle.
 */
const carried = new Map<string, { undo: Step[]; redo: Step[]; tool: Session["tool"]; sel: Selection | null; at: number }>();

/** Closes a canvas whose page is moving to the other engine: it opens again there as it's next drawn or used. */
function moved(s: Session) {
	if (s.closed) return;
	if (s.undo.length || s.redo.length || s.sel) carried.set(s.work, { undo: s.undo, redo: s.redo, tool: s.tool, sel: s.sel, at: Date.now() });
	drop(s);
}

/** What a native page says of where it's shown: the size it's laid out at is the canvas's. */
function shownNative(s: Session, page: OpenWebview, z: { shown: boolean; width?: number; height?: number }) {
	if (s.native !== page) return;
	const was = s.inView;
	const wasShort = short(s);
	s.inView = z.shown;
	if (z.shown) s.seenAt = Date.now();
	const width = Math.round(z.width ?? 0);
	const height = Math.round(z.height ?? 0);
	if (z.shown && width > 0 && height > 0 && (s.laid?.width !== width || s.laid?.height !== height)) {
		s.laid = { width, height };
		s.dims = { width, height, k: 1 };
		// A window dragged to size says so many times: the camera's fitted where it ends.
		if (s.sizing) clearTimeout(s.sizing);
		s.sizing = setTimeout(() => {
			s.sizing = null;
			void resize(s);
		}, 120);
	}
	if (was !== s.inView || wasShort !== short(s)) bump();
}

/**
 * Hears what the canvas tells, for as long as it's open: one ask in
 * flight (window.__design.__next), which the page answers as soon as it
 * has something to tell, and with nothing after a while; then the next.
 */
async function hear(s: Session) {
	while (!s.closed) {
		let got: Told[] | null;
		try {
			got = await evaluate<Told[]>(s, `window.__design.__next(${ASK})`, ASK + 15_000);
		} catch {
			if (s.closed) return;
			// The page is busy past the ask's time, or between two documents: asked again a moment later.
			await new Promise((done) => setTimeout(done, 1000));
			continue;
		}
		for (const m of Array.isArray(got) ? got : []) {
			if (s.closed) return;
			try {
				told(s, m);
			} catch (e) {
				console.warn(`what the canvas said: ${message(e)}`);
			}
		}
	}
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

let purging: ReturnType<typeof setTimeout> | null = null;

/**
 * Frames put to sleep as a page is left give their memory back to
 * Chromium's allocator, which holds it until it's told memory is wanted:
 * told, a moment after the last page shown, as a system short of memory
 * would. Half a page's weight again, else.
 */
function purgeSoon(s: Session) {
	if (purging) clearTimeout(purging);
	purging = setTimeout(() => {
		purging = null;
		// Chromium's own: the window's web view keeps its memory as it sees fit.
		if (running && !s.closed && !s.native && s.sid) void running.cdp.send("Memory.simulatePressureNotification", { level: "moderate" }, s.sid).catch(() => {});
	}, 5000);
}

/** Shows another page of a design on its canvas, the camera where it was there. */
export async function showPage(s: Session, page: string): Promise<void> {
	const w = store.need(s.work);
	const to = store.pageIn(w, page);
	if (to === s.pageId) return;
	const cam = await stage<{ z: number }>(s, "page", to, w.cams[to] ?? null);
	s.pageId = to;
	// Kept before it's said to be shown: a canvas opened again opens there.
	await store.setShown(s.work, to).catch(() => {});
	s.zoom = cam.z;
	s.draft = null;
	s.layers = null;
	purgeSoon(s);
	bump();
}

/** The canvases open, and the frames each has loaded: the page it shows, and those of others lately used. */
export async function canvases(): Promise<{ work: string; page: string; loaded: string[] }[]> {
	const out: { work: string; page: string; loaded: string[] }[] = [];
	for (const s of sessions.values()) if (s.opened) out.push({ work: s.work, page: s.pageId, loaded: await stage<string[]>(s, "loaded").catch(() => []) });
	return out;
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
	const page = s.native;
	s.unlisten?.();
	s.unlisten = null;
	s.native = null;
	s.inView = false;
	if (page) void page.close().catch(() => {});
	else if (running && s.target) void running.cdp.send("Target.closeTarget", { targetId: s.target }).catch(() => {});
}

/** Closes the canvas of a design that's gone. */
export function forget(work: string) {
	const s = sessions.get(work);
	if (s) drop(s);
	carried.delete(work);
	for (const k of [...thumbs.keys()]) if (k.startsWith(work + "/")) thumbs.delete(k);
}

type Evaluated = { result?: { value?: unknown }; exceptionDetails?: { text?: string; exception?: { description?: string; value?: unknown } } };

const thrown = (r: Evaluated) =>
	String(r.exceptionDetails?.exception?.description ?? r.exceptionDetails?.exception?.value ?? r.exceptionDetails?.text ?? "it failed")
		.split("\n")[0]!
		.replace(/^(Uncaught \(in promise\) )?Error: /, "");

/** Why a native page's script failed, as the canvas's own errors read. */
function evalError(e: unknown): string {
	const m = message(e);
	const threw = /javascript error: (.*)/.exec(m);
	if (threw) return threw[1]!.replace(/^(Uncaught \(in promise\) )?Error: /, "");
	return /gone|closed|no window/.test(m) ? "The canvas closed. Try again." : `The canvas didn't answer: ${m}`;
}

/** Runs an expression in a canvas's page, either engine's: its value (a promise's, awaited), as JSON. What it throws is the caller's to read. */
async function evaluate<T>(s: Session, expr: string, timeout = 60_000): Promise<T> {
	if (s.closed) throw new StageError("The canvas closed. Try again.");
	if (s.native) {
		// The window's own timeout, 30 s.
		try {
			return ((await s.native.eval<T>(expr)) ?? null) as T;
		} catch (e) {
			throw new StageError(evalError(e));
		}
	}
	if (!running) throw new StageError("The canvas closed. Try again.");
	const expression = `(async () => JSON.stringify((await (${expr})) ?? null))()`;
	let r: Evaluated;
	try {
		r = await running.cdp.send<Evaluated>("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }, s.sid, timeout);
	} catch (e) {
		throw new StageError(e instanceof CdpError ? `The canvas didn't answer: ${e.message}` : message(e));
	}
	if (r.exceptionDetails) throw new StageError(thrown(r));
	return JSON.parse(String(r.result?.value ?? "null")) as T;
}

/** Calls the canvas: window.__design[method](...args), what it returns. What it throws is the caller's to read. */
export function stage<T = unknown>(s: Session, method: string, ...args: unknown[]): Promise<T> {
	s.usedAt = Date.now();
	return evaluate<T>(s, `window.__design.${method}(...${JSON.stringify(args)})`);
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
	| { t: "redo" }
	| { t: "scheme"; dark: boolean };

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
		case "scheme":
			// Chromium's page has a scheme of its own, not the window's.
			if (!s.native || windowDark === !!m.dark) return;
			windowDark = !!m.dark;
			relook();
			return;
		default:
			return;
	}
	bump();
}

// ---- changes, kept and undone ----

const weight = (f: FrameDoc | null) => (f ? f.html.length + f.css.length : 0);
// Forty steps, whatever a design weighs: a step holds only the frames it changed, before and after.
const UNDO = { steps: 40, bytes: 24 << 20 };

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

/** Whether a window draws a canvas's picture, where Swarm says; else whether a render asked for it lately. */
const pictured = (s: Session) => s.fb !== null && (s.shown ?? Date.now() - s.seenAt < timing.hidden);

/** Whether a window draws a canvas: its page in the window, or its picture. */
const visible = (s: Session) => (s.native !== null && s.inView) || pictured(s);

/** Whether a window watches a canvas now: the agent's drawing there is seen. */
export const watched = (s: Session) => (s.native !== null && s.inView) || (s.fb !== null && Date.now() - s.seenAt < 3000);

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
		if (!s.place && !s.native) void resize(s);
	}
	if (s.fb) return s.fb.id;
	const open = [...sessions.values()].filter((x) => x.fb);
	if (open.length >= MAX_PICTURES) {
		const out = open.filter((x) => !pictured(x)).sort((a, b) => a.seenAt - b.seenAt)[0];
		if (!out) return 0;
		closePicture(out);
	}
	// A native page's picture is its capture's size, known once one's taken.
	const z = s.native ? (s.laid ?? FALLBACK.narrow) : s.dims;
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
	if (s.native) {
		if (s.fb && s.shown === true) void castNative(s);
		return Promise.resolve();
	}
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
		if (s.closed) return;
		if (s.native) {
			// Laid out at the window's own scale: what's the stage's is drawn at one CSS pixel to a point.
			const cam = await stage<{ z: number }>(s, "scale", 1);
			s.zoom = cam.z;
			bump();
			return;
		}
		if (!running) return;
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

/**
 * Draws a native page in its picture while a window draws that (one that
 * doesn't hold the page: a phone's), as often as the window gives a
 * picture, ten times a second at most.
 */
async function castNative(s: Session) {
	if (s.capturing) return;
	s.capturing = true;
	try {
		for (;;) {
			const page = s.native;
			if (!page || s.closed || !s.fb || s.shown !== true) return;
			const began = Date.now();
			let png: Uint8Array | null = null;
			try {
				png = await page.capture();
			} catch {
				// Laid out nowhere yet, or gone: the next try.
			}
			const z = png && pngSize(png);
			if (png && z && s.fb && s.native === page) {
				if (z.width !== s.fbW || z.height !== s.fbH) {
					s.fb.resize(z.width, z.height);
					s.fbW = z.width;
					s.fbH = z.height;
				}
				s.fb.put(0, 0, z.width, z.height, png, "png");
			}
			await new Promise((done) => setTimeout(done, Math.max(png ? 100 - (Date.now() - began) : 500, 16)));
		}
	} finally {
		s.capturing = false;
	}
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
		// A native page is laid out by the window that holds it, not by the picture's place.
		if (s.native) return;
		// A window dragged to size says so many times: the canvas is sized where it ends.
		if (s.sizing) clearTimeout(s.sizing);
		s.sizing = setTimeout(() => {
			s.sizing = null;
			void resize(s);
		}, 120);
		return;
	}
	if (s.native) return nativeInput(s, s.native, e);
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

/** The modifiers' bits of a native page's input: 1 Shift, 2 Ctrl, 4 Alt, 8 Meta. */
const pageMods = (e: { shift: boolean; ctrl: boolean; alt: boolean; meta: boolean }) => (e.shift ? 1 : 0) | (e.ctrl ? 2 : 0) | (e.alt ? 4 : 0) | (e.meta ? 8 : 0);

/** The window's pointer and keys on a native page's picture (a phone's), given the page as the user's. */
function nativeInput(s: Session, page: OpenWebview, e: Exclude<FramebufferInput, { type: "shown" | "clipboard" | "theme" | "size" }>) {
	if (s.closed) return;
	s.usedAt = s.seenAt = Date.now();
	const out: WebviewInput[] = [];
	if (e.type === "key") {
		const mods = pageMods(e);
		// In a text being edited, a paste pastes the user's clipboard, which the window told just before its key;
		// otherwise the key is the canvas's own paste, of the elements copied there.
		if ((e.ctrl || e.meta) && !e.alt && e.key.toLowerCase() === "v" && s.paste !== null && s.editing) {
			if (e.down) out.push({ type: "text", text: s.paste });
			else s.paste = null;
		} else {
			if ((e.ctrl || e.meta) && !e.alt && e.key.toLowerCase() === "v" && !e.down) s.paste = null;
			out.push({ type: e.down ? "keyDown" : "keyUp", key: e.key, code: e.code || undefined, text: e.down ? e.text : undefined, mods });
		}
	} else {
		// The picture's pixels to the page's CSS pixels, as its input counts them (its zoom is 1).
		const seen = e.width > 0 ? e.width : s.fbW;
		const k = seen > 0 ? (s.laid?.width ?? s.fbW) / seen : 1;
		const at = { x: Math.round(e.x * k * 100) / 100, y: Math.round(e.y * k * 100) / 100, mods: pageMods(e) };
		if (e.wheel) out.push({ type: "wheel", ...at, deltaX: e.wheel.dx * NOTCH, deltaY: e.wheel.dy * NOTCH });
		else {
			const changed = s.buttons ^ e.buttons;
			s.buttons = e.buttons;
			if (!changed) out.push({ type: "mouseMove", ...at, buttons: e.buttons });
			for (const [bit, button] of [[1, "left"], [2, "right"], [4, "middle"]] as const) {
				if (!(changed & bit)) continue;
				if (e.buttons & bit) {
					const now = Date.now();
					const again = bit === 1 && now - s.click.at < 400 && Math.abs(at.x - s.click.x) < 5 && Math.abs(at.y - s.click.y) < 5;
					s.click = { at: now, x: at.x, y: at.y, count: again ? Math.min(3, s.click.count + 1) : 1 };
					out.push({ type: "mouseDown", ...at, button, clickCount: s.click.count, buttons: e.buttons });
				} else out.push({ type: "mouseUp", ...at, button, clickCount: s.click.count || 1, buttons: e.buttons });
			}
		}
	}
	if (out.length) void page.input(out).catch(() => {});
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

/** No Chromium was there for a frame drawn alone, as last tried: the lists' small pictures don't try again until one's downloaded or set. */
let absent = false;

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

/**
 * Chromium for a frame drawn alone, offscreen work that doesn't show on
 * the canvas: a canvas in the window has no page of the frame's own size
 * to draw it in, so this is Chromium's alone, wherever the canvas is.
 */
async function offscreen(): Promise<Running> {
	try {
		const r = await browser(true);
		absent = false;
		return r;
	} catch (e) {
		if (!(e instanceof ChromiumError) || running) throw e;
		if (e.missing) absent = true;
		throw new ChromiumError(`A picture of a frame by itself (a screenshot, an export as PNG or PDF, the lists' small pictures) is drawn by a Chromium, apart from the canvas: ${e.message}`, e.missing);
	}
}

/** A frame's document drawn by itself: a PNG or JPEG of it (or of one element), or a PDF of one page its size. */
export function capture(doc: { html: string; w: number; h: number }, o: Capture = {}): Promise<Uint8Array> {
	const run = async () => {
		const { cdp } = await offscreen();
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
	// No Chromium to draw it with (a canvas in the window needs none): the lists show the frame's name alone.
	if (!s || !meta || ((state.missing || absent) && !running)) return null;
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
		if (!s.fb && !visible(s) && now - s.usedAt > timing.idle) drop(s);
	}
	for (const [work, c] of carried) if (now - c.at > timing.idle) carried.delete(work);
	// Chromium goes a while after its last canvas: those in the window don't need it.
	if (running && ![...sessions.values()].some((s) => !s.native) && !starting && opening.size === 0) {
		if (!idleSince) idleSince = now;
		else if (now - idleSince > timing.stop) {
			idleSince = 0;
			void shutdown();
		}
	} else idleSince = 0;
	if ([...sessions.values()].some((s) => s.fb && s.shown === null)) bump();
}

/**
 * A window opened on a computer: the canvases in Chromium move into it,
 * each that's drawn opening there at once, the others as they're next
 * drawn or used. (A window gone took its pages already: "gone".)
 */
function windowCame() {
	// Why the canvas couldn't draw before is no reason now.
	retry();
	const move = (s: Session) => {
		if (s.native || s.closed || !inWindow()) return;
		const shown = visible(s);
		void serial(s, async () => moved(s)).then(() => (shown ? session(s.work).then(bump) : undefined)).catch(() => bump());
	};
	for (const s of [...sessions.values()]) if (s.opened) move(s);
	// One opening in Chromium as the window came moves once it's open.
	for (const p of opening.values()) void p.then(move).catch(() => {});
	bump();
}

if (!refused)
	webview.onAvailable((on) => {
		if (on) windowCame();
		else bump();
	});
