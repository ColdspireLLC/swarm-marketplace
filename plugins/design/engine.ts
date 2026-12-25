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
import swarm, { call, framebuffer, process, settings, ui, type FramebufferInput, type OpenFramebuffer, type OpenWebview, type WebviewInput } from "swarm";
import { Cdp, CdpError } from "./cdp";
import { ChromiumError, launch, type Running } from "./chromium";
import { fromBase64, jpegSize, pngSize, toBase64 } from "./bytes";
import { keyEvent, parseKey } from "./keys";
import EXPORT from "./export.txt";
import STAGE from "./stage.txt";
import { catalogForStage } from "./fonts";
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
	/** The color behind it: its own fill, else the nearest of what holds it that has one. */
	ground?: string;
	/** How it's sized across and down: at a length, as its content, or filling what holds it. Not the frame's body. */
	sizing?: { w: Sizing; h: Sizing } | null;
	/** Placed by its insets: how it keeps its place across and down as what holds it changes size. */
	pins?: { h: Pin; v: Pin } | null;
	/** It's a component's main, or an instance of one (gone: its main isn't in the design anymore). */
	component?: { id: string; name: string; main: boolean; gone?: boolean } | null;
	/** It's inside an instance of this component: its texts and styles change here, what it holds in the main. */
	partOf?: { id: string; name: string } | null;
	/** A drawing's paint: the fill and stroke of its shapes, and the stroke's width. */
	paints?: { fill: string; stroke: string; strokeWidth: string } | null;
	/** Where it goes as it's played (data-goto), and how: its trigger, transition, duration and easing as written; null for nowhere. */
	link: Link | null;
};
export type Sizing = "fixed" | "hug" | "fill";
export type Pin = "start" | "end" | "both" | "center" | "scale";

/** An element's link to another frame, as its attributes say it. */
export type Link = { to: string; trigger: string; transition: string; duration: string; easing: string };

export type Selection =
	| { kind: "frame"; frame: string; title: string; ids: string[]; w: number; h: number; x: number; y: number; contentHeight: number; background: string; backgroundImage?: string; tweaks?: Tweak[]; lively?: boolean; playing?: boolean }
	| { kind: "element"; frame: string; title: string; ids: string[]; items: Picked[] };

/** A control an agent gave a frame, which sets its CSS variable --id: the inspector shows it, for the user to try. */
export type Tweak = { id: string; label: string; type: "color" | "number" | "choice" | "toggle" | "text"; value: string | number | boolean; min?: number; max?: number; step?: number; unit?: string; options?: string[] };

/** Sets a frame's tweak on the canvas: shown at once (in a played copy too), kept as an edit a moment after. */
export async function setTweak(s: Session, frame: string, id: string, value: unknown): Promise<void> {
	const sel = s.sel;
	const was = sel?.kind === "frame" && sel.frame === frame ? sel.tweaks : undefined;
	if (sel?.kind === "frame" && was) sel.tweaks = was.map((t) => (t.id === id ? { ...t, value: value as Tweak["value"] } : t));
	bump();
	if (!(await stage<boolean>(s, "tweak", frame, id, value)) && sel?.kind === "frame" && was && s.sel === sel) {
		// Refused: the inspector shows what it is.
		sel.tweaks = was;
		bump();
	}
}

/** An element as a row of the layers' tree. */
export type Layer = { id: string; tag: string; kind: Kind; label: string; depth: number; kids: number; hidden: boolean; locked: boolean; comp?: "main" | "instance" | "" };

/** A component of the design: its main's name and where it is, and how many instances it has. */
export type Component = { id: string; name: string; frame: string; el: string; page: string; instances: number; main: boolean };

/** The design's components, as last read: read again, for the next render, when the design changed. */
export function componentList(s: Session): Component[] {
	const have = s.comps;
	if (have && have.rev === s.rev) return have.list;
	if (!s.compsBusy) {
		s.compsBusy = true;
		const rev = s.rev;
		void stage<Component[]>(s, "components")
			.then((list) => (s.comps = { rev, list }))
			.catch(() => (s.comps = { rev, list: [] }))
			.finally(() => {
				s.compsBusy = false;
				bump();
			});
	}
	return have?.list ?? [];
}

/** Selects a component's main, on its page: the canvas goes there. */
export async function goToMain(s: Session, cid: string): Promise<void> {
	const c = (await stage<Component[]>(s, "components")).find((x) => x.id === cid);
	if (!c || !c.main) throw new Error("Its main component isn't in this design anymore: detach the instance, or make another main.");
	await showPage(s, c.page);
	await stage(s, "select", c.frame, [c.el]);
	await stage(s, "zoom", "selection").catch(() => {});
}

/** Where the user pointed to comment. */
export type CommentAt = { frame: string; el: string; x: number; y: number; ex: number; ey: number };

type Change = { id: string; before: FrameDoc | null; after: FrameDoc | null };
type Step = { label: string; changes: Change[]; bytes: number };

/** The canvas's tools: select, the hand, comment, the ones that draw, the eyedropper, and placing a picture. */
export type Tool = "select" | "hand" | "comment" | "frame" | "rect" | "ellipse" | "text" | "pick" | "image";

/** What becomes of a color the eyedropper picks off the canvas: the inspector's field that asked for it. */
export const eyedropper: { done: ((color: string) => void) | null } = { done: null };

/** What the canvas asks of the design that it can't do itself: a frame drawn, a picture placed. ops.ts sets these. */
export const asks: { frame: ((s: Session, r: { x: number; y: number; w: number; h: number; page: string }) => Promise<unknown>) | null; picture: ((s: Session, p: { name: string; data: string; w: number; h: number; frame: string; x: number; y: number; page: string }) => Promise<unknown>) | null; /** The frames a design's canvas shows side by side in place of its page, for the user to choose between; null, its page. */ compared: ((work: string) => string[] | null) | null; choose: ((s: Session, frame: string) => unknown) | null; choosing: ((s: Session, act: "undo" | "later") => unknown) | null } = { frame: null, picture: null, compared: null, choose: null, choosing: null };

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
	colors: { frame: string; rev: number; list: string[]; vars: { name: string; value: string }[]; fonts: string[] } | null;
	colorsBusy: boolean;
	tool: Tool;
	/** The frame the user plays on the canvas, and what its scripts said wrong while it played (errors, warnings), the latest last. */
	playing: string | null;
	playLog: PlayLine[];
	/** The number of the last of playLog the agent has been told of, and of the last there. */
	playTold: number;
	playN: number;
	zoom: number;
	/** The frames its canvas compares, as last asked, whether they're side by side (cols more than one) or stacked, and whether they're there yet (seated). */
	compare: { ids: string; cols: number; seated: boolean } | null;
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
	/** From the page taking its new size until the stage has its scale: the canvas's calls wait it out (stage). */
	scaling: Promise<void> | null;
	/** The window's pointer and keys, sent to the page in the order they came. */
	inputs: Promise<void>;
	/** The design's components as last read, at the change they were read at. */
	comps: { rev: number; list: Component[] } | null;
	/** The parts of the canvas's page put in it on first use (the exporter): whether each is there. */
	parts: Partial<Record<Part, Promise<boolean>>>;
	compsBusy: boolean;
	settling: ReturnType<typeof setTimeout> | null;
	chain: Promise<unknown>;
	closed: boolean;
};

/** The color behind the frames and the accent of the canvas's marks where the window doesn't say its own: Swarm's own themes'. */
const LOOKS = { light: { dark: false, ground: "#efeeeb", accent: "#2f6bea" }, dark: { dark: true, ground: "#0f0f0e", accent: "#5a8dff" } } as const;

export type Look = { dark: boolean; ground: string; accent: string };

/** A line of what a played frame's scripts said wrong. */
export type PlayLine = { n: number; frame: string; level: "error" | "warn"; text: string; at: number };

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

/** Why a design's canvas can't be drawn in the window, by the design: one the window refuses (a worker's, in a Mac's) says nothing of the others. */
const windowErrors = new Map<string, string>();

// ---- pages in the window ----

/** The window's pages: undefined on a Swarm from before them, which draws every canvas in Chromium. */
const webview = (swarm as { webview?: typeof swarm.webview }).webview!;

/** Whether this Swarm opens a plugin's pages in its windows, and lets this one. */
let refused = typeof webview?.open !== "function";

/** Whether a canvas opens in the user's window now: one of Swarm's is open on a computer. */
export const inWindow = () => !refused && webview.available;

/** Whether the canvas can't draw for want of a Chromium: none is there, and no window could have it instead. */
export const needsChromium = () => state.missing && !inWindow();

/** Why a design's canvas can't draw, "" when it can: the window's reason where a window has the canvas, Chromium's where none does. */
export const cantDraw = (work: string) => (inWindow() ? (windowErrors.get(work) ?? "") : state.error);

/** Tests shorten these. */
export const timing = { idle: 10 * 60_000, hidden: 75_000, stop: 60_000, probe: 30_000, thumb: 1200 };

const sessions = new Map<string, Session>();
const opening = new Map<string, Promise<Session>>();
let running: Running | null = null;
let starting: Promise<Running> | null = null;
let idleSince = 0;

export const bump = () => ui.update();

/** Runs fn, and what it starts, for no window, where Swarm has ui.forEveryWindow: a canvas opened as one window draws it is every window's, and what it tells (a hint, a change it couldn't keep) is said in each. */
const everyWindow = <T>(fn: () => T): T => (typeof ui.forEveryWindow === "function" ? ui.forEveryWindow(fn) : fn());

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
	windowErrors.clear();
	absent = false;
	bump();
}

// ---- a design's page ----

function fresh(work: string): Session {
	return { work, native: null, unlisten: null, inView: false, laid: null, capturing: false, target: "", sid: "", opened: false, fb: null, fbW: 0, fbH: 0, place: null, wide: false, wideAt: 0, dims: { width: 0, height: 0, k: 1 }, pageId: "", casting: false, shown: null, seenAt: Date.now(), usedAt: Date.now(), sel: null, editing: false, rev: 0, layers: null, layersBusy: false, comps: null, compsBusy: false, parts: {}, colors: null, colorsBusy: false, tool: "select", playing: null, playLog: [], playTold: 0, playN: 0, zoom: 1, compare: null, draft: null, pin: "", undo: [], redo: [], buttons: 0, click: { at: 0, x: 0, y: 0, count: 0 }, paste: null, sizing: null, resizing: null, scaling: null, inputs: Promise.resolve(), settling: null, chain: Promise.resolve(), closed: false };
}

/** The open canvas of a design, if it has one that's ready. */
export const peek = (work: string) => {
	const s = sessions.get(work);
	return s?.opened ? s : undefined;
};

/** The machine each thread works on, HERE this computer's; null where Design isn't let see the threads. */
async function machines(): Promise<Map<string, string> | null> {
	try {
		return new Map((await call("Threads", {})).map((t) => [t.id, t.machine || store.HERE]));
	} catch (e) {
		console.warn(`where the threads work: ${message(e)}`);
		return null;
	}
}

/**
 * Whose a design's canvas is, as its page in a window says it: what an agent drew runs there as it's played,
 * and a worker's reaches what that worker may, however it's shown (beside another thread, on Design's own page,
 * in a window as it comes). by is the thread asking. A worker's thread that drew in the design, where there is
 * one; its machine, once no such thread is left; else a thread of this computer's, or this computer. Nobody's
 * known, from before that was kept: nothing's said, and Swarm holds it as it does what it can't tell of.
 */
async function whose(work: string, by: string): Promise<{ thread?: string; machine?: string }> {
	const w = store.need(work);
	// The latest it was linked to first.
	const ids = [...new Set([by, ...store.threadsOf(work).reverse(), w.thread])].filter(Boolean);
	const on = await machines();
	if (!on) return {};
	const far = ids.find((id) => (on.get(id) ?? store.HERE) !== store.HERE);
	if (far) {
		await store.drewOn(w, on.get(far)!);
		return { thread: far };
	}
	if (w.machine && w.machine !== store.HERE) return { machine: w.machine };
	const here = ids.find((id) => on.has(id));
	if (here) return { thread: here };
	return w.machine || !w.thread ? { machine: store.HERE } : {};
}

/** Keeps where a thread that draws in a design works. */
export async function drawnBy(w: store.Work, thread: string) {
	await store.drewOn(w, (await machines())?.get(thread) ?? "");
}

/** A design's canvas, opened if it isn't, for the thread that asks where one does: its page made in the window or Chromium, its frames loaded. */
export function session(work: string, by = ""): Promise<Session> {
	const have = peek(work);
	if (have) {
		have.usedAt = Date.now();
		return Promise.resolve(have);
	}
	let p = opening.get(work);
	if (!p) {
		p = everyWindow(() => open(work, by).finally(() => opening.delete(work)));
		opening.set(work, p);
	}
	return p;
}

async function open(work: string, by: string): Promise<Session> {
	store.need(work);
	if (inWindow()) {
		const s = await openNative(work, by);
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
async function openNative(work: string, by: string): Promise<Session | null> {
	let page: OpenWebview;
	try {
		page = await webview.open({ url: "about:blank", session: "design", background: look().ground, ...(await whose(work, by)) });
	} catch (e) {
		const m = message(e);
		if (/permission/.test(m)) refused = true;
		if (/permission|no window/.test(m)) return null;
		windowErrors.set(work, `The canvas didn't open in the window: ${m}`);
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
		windowErrors.set(work, `The canvas didn't start: ${message(e)}`);
		bump();
		throw e;
	}
	windowErrors.delete(work);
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
	s.playing = null;
	// Its own fonts ahead of its frames, which are drawn in them: a file a time, as each is megabytes.
	for (const x of w.faces) {
		const face = await store.face(s.work, x.name);
		if (face) await stage(s, "face", face).catch((e) => console.warn(`the font ${x.name}: ${message(e)}`));
	}
	await stage(s, "load", { frames, assets, catalog: catalogForStage(), comments: pins(comments), page: s.pageId, cam: w.cams[s.pageId] ?? null, k: s.dims.k, look: look(), empty: "Nothing drawn yet. Ask the agent: /design a settings screen for…" });
	const cam = await stage<{ z: number }>(s, "camera");
	s.zoom = cam.z;
	s.compare = null;
	await compare(s);
}

/**
 * Has the canvas show what the user chooses between, side by side, or its
 * page again once there's nothing to choose. kept is the frame they just
 * kept, which it marks for a moment before the next comes.
 */
export async function compare(s: Session, kept = ""): Promise<void> {
	const ids = asks.compared?.(s.work) ?? null;
	const key = ids?.join(" ") ?? "";
	if ((s.compare?.ids ?? "") === key) return;
	s.compare = ids ? { ids: key, cols: s.compare?.cols || 2, seated: false } : null;
	const r = await stage<{ cols: number } | null>(s, "compare", ids ?? [], kept, ids ? null : (store.get(s.work)?.cams[s.pageId] ?? null));
	// Another pair was asked for meanwhile: that one says when it's there.
	if (r?.cols && s.compare?.ids === key) s.compare = { ...s.compare, cols: r.cols, seated: true };
	bump();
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
	windowErrors.delete(work);
	for (const k of [...thumbs.keys()]) if (k.startsWith(work + "/")) thumbs.delete(k);
	for (const k of [...stills.keys()]) if (k.startsWith(work + "/")) stills.delete(k);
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

/**
 * Parts of the canvas's page put in it only when first used, once a page, each as a function's body (no page's
 * policy on eval stands in its way): the exporter, of SVGs and an element's code (130 KB), which a canvas only
 * looked at never needs.
 */
export type Part = "export";
const PARTS: Record<Part, string> = { export: `(function () {\n${EXPORT}\n;return true;})()` };
/** The canvas's calls that need a part. */
const NEEDS: Record<string, Part> = { svg: "export", code: "export" };
/** Puts a part in the canvas's page, if it isn't there: whether it is. One that failed is tried again when next asked for. */
function part(s: Session, name: Part): Promise<boolean> {
	return (s.parts[name] ??= evaluate(s, PARTS[name], 120_000).then(
		() => true,
		(e) => {
			delete s.parts[name];
			console.warn(`putting ${name} in the canvas: ${message(e)}`);
			return false;
		},
	));
}

/** Calls the canvas: window.__design[method](...args), what it returns. What it throws is the caller's to read. */
export function stage<T = unknown>(s: Session, method: string, ...args: unknown[]): Promise<T> {
	s.usedAt = Date.now();
	const call = () => evaluate<T>(s, `window.__design.${method}(...${JSON.stringify(args)})`);
	// Between the page's new size and the stage's scale for it, what the stage measures is of neither: a play
	// asked for then fitted the frame to a scale twice the size.
	const run = () => (s.scaling ? s.scaling.then(call) : call());
	const needs = NEEDS[method];
	if (!needs) return run();
	return part(s, needs).then((ok) => (ok ? run() : Promise.reject(new StageError(`The canvas couldn't load what ${method} needs: try again.`))));
}

/** Switches the canvas's tool ahead of the window's next pointer: an evaluate and an input reach the page by
 *  different ways, so a click right after a tool's button would otherwise land before the tool does. */
export function useTool(s: Session, tool: Tool): Promise<unknown> {
	const done = s.inputs.then(() => stage(s, "tool", tool));
	s.inputs = done.then(
		() => {},
		() => {},
	);
	return done;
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
	return tokens(s, frame).list;
}

/** A frame's colors, its color variables and the fonts it loads, as last read: read again, for the next render, when the frame changed. */
export function tokens(s: Session, frame: string): { list: string[]; vars: { name: string; value: string }[]; fonts: string[] } {
	const have = s.colors;
	if (have && have.frame === frame && have.rev === s.rev) return have;
	if (!s.colorsBusy) {
		s.colorsBusy = true;
		const rev = s.rev;
		void stage<{ colors: string[]; vars: { name: string; value: string }[]; fonts: string[] }>(s, "palette", frame)
			.then((t) => (s.colors = { frame, rev, list: t.colors, vars: t.vars, fonts: t.fonts }))
			.catch(() => (s.colors = { frame, rev, list: [], vars: [], fonts: [] }))
			.finally(() => {
				s.colorsBusy = false;
				bump();
			});
	}
	return have && have.frame === frame ? have : { list: [], vars: [], fonts: [] };
}

/** Shows styles on elements while the inspector drags them, keeping nothing, one call at a time: the latest waiting is the one sent next. */
const previews = new WeakMap<Session, { busy: boolean; next: unknown[] | null; idle: Promise<void>; done: () => void }>();
export function preview(s: Session, frame: string, ids: string[], styles: Record<string, string | null>) {
	previewCall(s, "preview", frame, ids, styles);
}
/** As preview, for any of the canvas's calls that shows a change live and keeps nothing (a drawing's paint). */
export function previewCall(s: Session, fn: string, ...args: unknown[]) {
	let q = previews.get(s);
	if (!q) {
		q = { busy: false, next: null, idle: Promise.resolve(), done: () => {} };
		previews.set(s, q);
	}
	q.next = [fn, ...args];
	if (q.busy) return;
	const queue = q;
	queue.busy = true;
	queue.idle = new Promise((r) => (queue.done = r));
	void (async () => {
		while (queue.next) {
			const [name, ...rest] = queue.next as [string, ...unknown[]];
			queue.next = null;
			await stage(s, name, ...rest).catch(() => {});
		}
		queue.busy = false;
		queue.done();
	})();
}
/** Waits for the previews sent to be shown, dropping any not yet sent: what's kept next comes after them. */
export function previewed(s: Session): Promise<void> {
	const q = previews.get(s);
	if (!q) return Promise.resolve();
	q.next = null;
	return q.idle;
}

/** An element's code: its CSS rule and its HTML, to paste. */
export type Code = { css: string; html: string };
const codes = new WeakMap<Session, { frame: string; id: string; rev: number; seen: string; code: Code | null; busy: boolean; failed: number; error: string }>();

/**
 * The code of an element, as last read, and whether it's of the element as it is now: read again, for the next
 * render, when the frame changed, the element as the canvas last told it (seen) did, or another is asked for;
 * null until it's read. A read that fails is tried again, three times, keeping what was read before; then error
 * says why, until the element or its frame changes.
 */
export function code(s: Session, frame: string, id: string, seen: string): { code: Code | null; fresh: boolean; error: string } {
	let have = codes.get(s);
	const same = !!have && have.frame === frame && have.id === id;
	const current = same && have!.rev === s.rev && have!.seen === seen;
	if (current && !have!.busy && (!have!.failed || have!.failed >= 3)) return { code: have!.code, fresh: !have!.failed, error: have!.failed ? have!.error : "" };
	if (!have?.busy) {
		const was = same ? have!.code : null;
		codes.set(s, (have = { frame, id, rev: s.rev, seen, code: was, busy: true, failed: current ? have!.failed : 0, error: "" }));
		const mine = have;
		void stage<Code>(s, "code", frame, id)
			.then((c) => {
				mine.code = c;
				mine.failed = 0;
			})
			.catch((e) => {
				mine.failed++;
				mine.error = message(e);
				console.warn(`reading #${id}'s code: ${mine.error}`);
			})
			.finally(() => {
				mine.busy = false;
				bump();
			});
	}
	return { code: same ? have!.code : null, fresh: false, error: "" };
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
	| { t: "play"; frame: string | null }
	| { t: "playlog"; frame: string; level: "error" | "warn"; text: string }
	| { t: "goto"; frame: string; page: string }
	| { t: "scheme"; dark: boolean }
	| { t: "picked"; color: string }
	| { t: "drawframe"; x: number; y: number; w: number; h: number; page: string }
	| { t: "picture"; name: string; data: string; w: number; h: number; frame: string; x: number; y: number; page: string }
	| { t: "hint"; text: string }
	| { t: "main"; component: string }
	| { t: "compare"; cols: number }
	| { t: "choose"; frame: string }
	| { t: "choosing"; act: "undo" | "later" };

function told(s: Session, m: Told) {
	s.usedAt = Date.now();
	switch (m.t) {
		case "sel":
			s.sel = m.sel;
			break;
		case "tool":
			s.tool = m.tool;
			if (m.tool !== "pick") eyedropper.done = null;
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
		case "play":
			s.playing = m.frame || null;
			break;
		case "playlog":
			s.playLog.push({ n: ++s.playN, frame: String(m.frame), level: m.level === "warn" ? "warn" : "error", text: String(m.text).slice(0, 500), at: Date.now() });
			if (s.playLog.length > 30) s.playLog.splice(0, s.playLog.length - 30);
			break;
		case "goto":
			// A link to a frame of another page: the canvas goes there, and plays it by the link's transition.
			void serial(s, async () => {
				await showPage(s, m.page);
				await stage(s, "follow");
			}).catch(() => {});
			break;
		case "redo":
			void redo(s);
			break;
		case "picked": {
			const done = eyedropper.done;
			eyedropper.done = null;
			if (done && m.color) done(String(m.color).toUpperCase());
			break;
		}
		case "drawframe":
			if (asks.frame) void asks.frame(s, m).catch((e) => ui.toast(`Couldn't draw the frame: ${message(e)}`));
			break;
		case "picture":
			if (asks.picture) void asks.picture(s, m).catch((e) => ui.toast(`Couldn't place the picture: ${message(e)}`));
			break;
		case "hint":
			ui.toast(String(m.text).slice(0, 240));
			break;
		case "main":
			void serial(s, () => goToMain(s, String(m.component))).catch((e) => ui.toast(message(e)));
			break;
		case "compare":
			if (!s.compare || s.compare.cols === m.cols) return;
			s.compare = { ...s.compare, cols: Number(m.cols) || 1 };
			break;
		case "choose":
			asks.choose?.(s, String(m.frame));
			break;
		case "choosing":
			asks.choosing?.(s, m.act === "undo" ? "undo" : "later");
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
export function picture(work: string, wide: boolean, thread = ""): number {
	const s = peek(work);
	if (!s) {
		void session(work, thread)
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
		if (s.fb && s.shown === true) void everyWindow(() => castNative(s));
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
		let scaled = () => {};
		s.scaling = new Promise<void>((done) => (scaled = done));
		let z: ReturnType<typeof sizeOf>;
		try {
			z = await applySize(cdp, s);
			s.zoom = (await evaluate<{ z: number }>(s, `window.__design.scale(${z.k})`)).z;
		} finally {
			s.scaling = null;
			scaled();
		}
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

/** Ends what of a document's animations end, and holds the rest at their start: run with the page's scripts off, as a picture's. */
const FINISH = `(() => {
	let n = 0;
	for (const a of document.getAnimations()) {
		try {
			const t = a.effect && a.effect.getComputedTiming();
			if (t && Number.isFinite(t.endTime)) a.finish();
			else a.pause();
			n++;
		} catch (e) {}
	}
	return n;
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

/** How a frame's picture is taken: at what scale, of which element (with pad of what's around it, 12 when left out), in what format. */
export type Capture = { scale?: number; element?: string; pad?: number; format?: "png" | "jpeg" | "pdf"; quality?: number };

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
		// A still picture shows a frame as it settles: its animations that end, ended (a fade in, faded in).
		await cdp.send("Runtime.evaluate", { expression: FINISH, returnByValue: true }, p.sid).catch(() => {});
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
			// A margin around it, kept inside the frame, so it's seen where it sits; none for an export of it.
			const pad = o.pad ?? 12;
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

// ---- a frame played by an agent ----

/** A step of an agent's play: what it clicks, types or waits for, and when it looks. */
export type PlayStep = { click?: string; hover?: string; type?: string; into?: string; key?: string; wait?: number; scroll?: number; at?: string; shot?: boolean };
/** A frame of a play, as the prototype's page tells it. */
export type PlayFrame = { id: string; title: string; w: number; h: number };
export type Played = { shots: { bytes: Uint8Array; label: string }[]; lines: string[]; log: { level: string; text: string }[]; at: PlayFrame; kept: { html: string; css: string } | null };

/** Where a played frame may load from: its fonts and the CDNs' libraries. Everything else is refused, its navigation too. */
const PLAY_LOADS = ["data:", "blob:", "https://fonts.googleapis.com/", "https://fonts.gstatic.com/", "https://cdn.jsdelivr.net/", "https://unpkg.com/", "https://cdnjs.cloudflare.com/", "https://esm.sh/"];
const PLAY_LIMITS = { steps: 40, shots: 8, wait: 10_000, total: 90_000 };

/** Finds what a step names: an element id (e12), else a CSS selector, else a button, link or element by its text; its middle, scrolled into view. */
const FIND = `((ref) => {
	ref = String(ref || "").trim();
	let el = null;
	if (/^#?e\\d+$/.test(ref)) el = document.querySelector('[data-d="' + ref.replace(/^#/, "") + '"]');
	if (!el) try { el = document.querySelector(ref); } catch (e) {}
	if (!el) {
		const want = ref.replace(/^text[=:]/i, "").trim().toLowerCase();
		const all = [...document.querySelectorAll('button, a, [role=button], input[type=submit], label, [data-goto], summary, li, h1, h2, h3, p, span, div')];
		el = all.find((n) => (n.innerText || n.value || "").trim().toLowerCase() === want) || all.find((n) => (n.innerText || "").trim().toLowerCase().startsWith(want) && n.children.length < 4);
	}
	if (!el) return null;
	el.scrollIntoView({ block: "nearest", inline: "nearest" });
	const r = el.getBoundingClientRect();
	return JSON.stringify({ x: r.x + r.width / 2, y: r.y + r.height / 2, tag: el.localName, id: el.getAttribute("data-d") || "" });
})`;

/** A link followed in a play, as the prototype's page tells it. */
type Went = { id?: string; title?: string; back?: boolean; said?: string; matched?: number | null; state?: Record<string, string>; to?: string; missing?: boolean };

/**
 * Plays a design as the user would on the canvas, from a frame: the prototype's page (deck, in the canvas's
 * page) in a page of Chromium's with scripts on, each frame's document asked of frameDoc as a link goes to it,
 * by its transition, which a step waits out. Clicks, types, keys, scrolls and waits, a picture where a step asks
 * and one at the end. The page loads nothing but fonts and the CDNs' libraries: every other request, a
 * navigation too, is refused.
 */
export function playRun(deck: string, start: PlayFrame, steps: PlayStep[], frameDoc: (id: string) => Promise<string | null>, o: { scale?: number; keep?: boolean } = {}): Promise<Played> {
	const run = async (): Promise<Played> => {
		const { cdp } = await offscreen();
		const { targetId } = await cdp.send<{ targetId: string }>("Target.createTarget", { url: "about:blank" });
		const { sessionId: sid } = await cdp.send<{ sessionId: string }>("Target.attachToTarget", { targetId, flatten: true });
		const offs: (() => void)[] = [];
		const until = Date.now() + PLAY_LIMITS.total;
		const out: Played = { shots: [], lines: [], log: [], at: start, kept: null };
		try {
			offs.push(
				cdp.on("Fetch.requestPaused", (p: { requestId: string; request: { url: string } }, session) => {
					if (session !== sid) return;
					const ok = PLAY_LOADS.some((u) => p.request.url.startsWith(u));
					if (!ok && out.log.length < 50) out.log.push({ level: "warn", text: `Refused to load ${p.request.url.slice(0, 120)}: a frame loads only fonts, the CDNs' libraries and its own pictures.` });
					void cdp.send(ok ? "Fetch.continueRequest" : "Fetch.failRequest", ok ? { requestId: p.requestId } : { requestId: p.requestId, errorReason: "BlockedByClient" }, sid).catch(() => {});
				}),
				// The page asks for a frame's document as a link goes to it.
				cdp.on("Runtime.bindingCalled", (p: { name: string; payload: string }, session) => {
					if (session !== sid || p.name !== "__designNeed") return;
					void (async () => {
						const doc = await frameDoc(p.payload).catch(() => null);
						await cdp.send("Runtime.evaluate", { expression: `window.__deck.have(${JSON.stringify(p.payload)}, ${JSON.stringify(doc)})` }, sid).catch(() => {});
					})();
				}),
			);
			await Promise.all([cdp.send("Page.enable", {}, sid), cdp.send("Runtime.enable", {}, sid), cdp.send("Fetch.enable", { patterns: [{ urlPattern: "*" }] }, sid), cdp.send("Runtime.addBinding", { name: "__designNeed" }, sid)]);
			const tree = await cdp.send<{ frameTree: { frame: { id: string } } }>("Page.getFrameTree", {}, sid);
			const frameId = tree.frameTree.frame.id;
			const scale = Math.max(1, Math.min(2, o.scale ?? 1));
			const evaluate = async <T>(expression: string): Promise<T | null> => {
				const r = await cdp.send<Evaluated>("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true }, sid, 15_000);
				if (r.exceptionDetails) throw new StageError(thrown(r));
				return (r.result?.value ?? null) as T | null;
			};
			/** Runs an expression in the frame shown, through its runtime. */
			const inFrame = async <T>(js: string): Promise<T | null> => {
				const r = await evaluate<{ v?: T; error?: string }>(`window.__deck.eval(${JSON.stringify(js)})`);
				if (r?.error) throw new StageError(`Frame ${out.at.id} "${out.at.title}" couldn't be read: ${r.error}`);
				return (r?.v ?? null) as T | null;
			};
			const pause = (ms: number) => new Promise<void>((done) => setTimeout(done, Math.max(0, Math.min(ms, until - Date.now()))));
			const size = async (f: PlayFrame) => cdp.send("Emulation.setDeviceMetricsOverride", { width: Math.round(f.w), height: Math.round(f.h), deviceScaleFactor: scale, mobile: false }, sid);
			/** What came of the step: the links it followed, their transitions waited out, and the frame it went to loaded. */
			const settle = async (first = false) => {
				await evaluate("window.__deck.idle()");
				const d = await evaluate<{ went: Went[]; log: { level: string; text: string }[] }>("window.__deck.drain()");
				for (const x of d?.log ?? []) if (out.log.length < 50) out.log.push(x);
				for (const g of d?.went ?? []) {
					if (g.missing) out.lines.push(`  a link went to "${g.to}": ${g.to === "back" ? "there's no frame before this one" : "there's no frame of that id or title"}`);
					else out.lines.push(`  → went ${g.back ? "back " : ""}to frame ${g.id} "${g.title}"${g.said ? ` by ${g.said}` : ""}${typeof g.matched === "number" ? `, ${g.matched} element${g.matched === 1 ? "" : "s"} matched by data-name or id` : ""}${g.state && Object.keys(g.state).length ? `, state ${Object.entries(g.state).map(([k, v]) => `${k}=${v}`).join(" ")}` : ""}`);
				}
				if (!first && !(d?.went ?? []).some((g) => !g.missing)) return;
				const at = await evaluate<PlayFrame>("window.__deck.at()");
				if (!at) return;
				if (at.w !== out.at.w || at.h !== out.at.h) await size(at);
				out.at = at;
				// Its stylesheets, fonts, pictures and libraries come; then its scripts' first drawing.
				for (let ready = 0, end = Date.now() + 6000; ready < 2 && Date.now() < end; ) {
					const r = await inFrame<string>(`document.readyState === "complete" ? ${SETTLED} : "loading"`).catch(() => null);
					ready = r === "ok" ? ready + 1 : 0;
					if (ready < 2) await pause(40);
				}
				await pause(150);
			};
			const shoot = async (label: string) => {
				if (out.shots.length >= PLAY_LIMITS.shots) return;
				const r = await cdp.send<{ data: string }>("Page.captureScreenshot", { format: "png", captureBeyondViewport: false }, sid, 30_000);
				out.shots.push({ bytes: fromBase64(r.data), label });
			};
			const point = async (ref: string) => {
				const r = await inFrame<string>(`${FIND}(${JSON.stringify(ref)})`);
				if (!r) throw new StageError(`Nothing in frame ${out.at.id} "${out.at.title}" is ${JSON.stringify(ref)}: name an element by its id (e12), a CSS selector, or its text.`);
				return JSON.parse(r) as { x: number; y: number; tag: string; id: string };
			};
			const mouse = (type: string, x: number, y: number, extra: Record<string, unknown> = {}) => cdp.send("Input.dispatchMouseEvent", { type, x, y, ...extra }, sid);
			const key = async (combo: string) => {
				const k = parseKey(combo);
				if (!k) throw new StageError(`${combo} isn't a key: Enter, Tab, Escape, ArrowDown, a, Shift+Tab, Control+A…`);
				await cdp.send("Input.dispatchKeyEvent", keyEvent({ ...k, down: true, code: "" }, process.platform), sid);
				await cdp.send("Input.dispatchKeyEvent", keyEvent({ ...k, down: false, code: "" }, process.platform), sid);
			};

			await size(start);
			await cdp.send("Page.setDocumentContent", { frameId, html: deck }, sid);
			for (const end = Date.now() + 5000; !(await evaluate<boolean>("!!window.__deck")); await pause(20)) if (Date.now() > end) throw new StageError("The play's page didn't start.");
			await settle(true);
			if (steps.length > PLAY_LIMITS.steps) throw new StageError(`${PLAY_LIMITS.steps} steps at most in a play.`);
			for (let i = 0; i < steps.length; i++) {
				if (Date.now() > until) {
					out.lines.push(`Stopped at step ${i + 1}: a play takes ${PLAY_LIMITS.total / 1000} s at most.`);
					break;
				}
				const st = steps[i] ?? {};
				let did = "";
				if (st.click !== undefined) {
					const p = await point(String(st.click));
					await mouse("mouseMoved", p.x, p.y);
					await mouse("mousePressed", p.x, p.y, { button: "left", buttons: 1, clickCount: 1 });
					await mouse("mouseReleased", p.x, p.y, { button: "left", buttons: 0, clickCount: 1 });
					did = `clicked ${p.id ? `#${p.id}` : `<${p.tag}>`} ${JSON.stringify(st.click)}`;
				} else if (st.hover !== undefined) {
					const p = await point(String(st.hover));
					await mouse("mouseMoved", p.x, p.y);
					did = `hovered ${p.id ? `#${p.id}` : `<${p.tag}>`}`;
				} else if (st.type !== undefined) {
					if (st.into !== undefined) {
						const p = await point(String(st.into));
						await mouse("mousePressed", p.x, p.y, { button: "left", buttons: 1, clickCount: 1 });
						await mouse("mouseReleased", p.x, p.y, { button: "left", buttons: 0, clickCount: 1 });
					}
					await cdp.send("Input.insertText", { text: String(st.type).slice(0, 2000) }, sid);
					did = `typed ${JSON.stringify(String(st.type).slice(0, 60))}${st.into ? ` into ${JSON.stringify(st.into)}` : ""}`;
				} else if (st.key !== undefined) {
					await key(String(st.key));
					did = `pressed ${st.key}`;
				} else if (st.scroll !== undefined) {
					const p = st.at !== undefined ? await point(String(st.at)) : { x: out.at.w / 2, y: out.at.h / 2 };
					await mouse("mouseWheel", p.x, p.y, { deltaX: 0, deltaY: Number(st.scroll) || 0 });
					did = `scrolled ${Number(st.scroll) || 0}`;
				} else if (st.wait !== undefined) {
					const ms = Math.max(0, Math.min(PLAY_LIMITS.wait, Number(st.wait) || 0));
					await pause(ms);
					did = `waited ${ms} ms`;
				} else if (!st.shot) {
					throw new StageError(`steps[${i}] does nothing: a step is one of click, hover, type (with into), key, scroll (with at) or wait, and shot to look.`);
				}
				// What the step began (a script's work, a link's transition) has a moment to start.
				if (st.wait === undefined && did) await pause(120);
				if (did) out.lines.push(`${i + 1}. ${did}`);
				await settle();
				if (st.shot) await shoot(`after step ${i + 1}${did ? ` (${did})` : ""}`);
			}
			await settle();
			const last = steps[steps.length - 1];
			if (!last?.shot || !out.shots.length) await shoot("at the end");
			if (o.keep) {
				const k = await inFrame<string>(`JSON.stringify((() => {
					const body = document.body.cloneNode(true);
					for (const s of body.querySelectorAll("script:not([data-tweaks])")) s.remove();
					const css = [...document.querySelectorAll("style")].filter((s) => s.id !== "design-base" && s.id !== "design-tweaks").map((s) => s.textContent).join("\\n");
					return { html: body.outerHTML, css };
				})())`);
				out.kept = k ? (JSON.parse(k) as { html: string; css: string }) : null;
			}
			return out;
		} finally {
			for (const off of offs) off();
			void cdp.send("Target.closeTarget", { targetId }).catch(() => {});
		}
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

// ---- pictures of what's chosen between, on a phone ----

/** The latest few, sharp at a phone's size, each as its frame was at a change of it: one at a time shows, and the next is ready. */
const stills = new Map<string, { rev: number; bytes: Uint8Array | null }>();
const STILLS = 6;
const STILL_WIDTH = 1080;

/** Whether a frame can be drawn by itself: a Chromium is there to. */
export const canStill = () => running !== null || !(state.missing || absent);

/** How large a frame's still is: a long page's top, as tall as it's read at. */
export const stillSize = (f: { w: number; h: number }) => ({ w: f.w, h: Math.min(f.h, f.w * 2.2) });

/** A frame drawn by itself for a phone, which shows one at a time: at hand, or made for the next render. */
export function still(work: string, frame: string): Uint8Array | null {
	const f = store.get(work)?.frames.find((m) => m.id === frame);
	if (!f) return null;
	const key = thumbKey(work, frame);
	const have = stills.get(key);
	if (have?.rev === f.rev) {
		stills.delete(key);
		stills.set(key, have);
		return have.bytes;
	}
	// Until it's drawn again, as it was.
	const entry = { rev: f.rev, bytes: have?.bytes ?? null };
	stills.set(key, entry);
	while (stills.size > STILLS) stills.delete(stills.keys().next().value!);
	void (async () => {
		const doc = await stage<{ html: string; w: number; h: number }>(await session(work), "document", frame);
		const z = stillSize(doc);
		entry.bytes = await capture({ html: doc.html, ...z }, { scale: Math.min(2.5, STILL_WIDTH / z.w), format: "jpeg", quality: 90 });
		bump();
	})().catch((e) => {
		console.warn(`a picture of ${frame} to choose by: ${message(e)}`);
		bump();
	});
	return entry.bytes;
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
