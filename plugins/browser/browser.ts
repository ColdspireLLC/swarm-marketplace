// The browser itself: each thread's tabs, and the engines their pages
// live in. A tab is kept as its address and title; its page lives while
// the thread's panel shows it or its agent uses it, and sleeps after a
// quarter of an hour of neither, to wake where it was.
//
// A page wakes in the user's window while one of Swarm's is open on a
// computer: the window's own web view (swarm.webview), live and native
// in the panel, which the user and the agent share (the agent reads it
// with scripts, dom.ts, and drives it with input the page takes as the
// user's). With no window open, it wakes in a headless Chromium instead,
// started as the first tab needs it and stopped a minute after the last
// sleeps, whose screencast the panel draws in a framebuffer, the
// window's pointer and keys there going to the page. A window that
// doesn't hold a native page (a phone's) draws its pictures the same way.
//
// A thread whose agent works on another machine has pages that reach what
// that agent may and no more: the internet, and its machine's own
// localhost, never this computer's. Swarm holds a page in the window to
// that (its webview's thread), in a window whose engine keeps to it; where
// none does (a Mac's), the page is in a Chromium of that machine's own,
// started to connect through Swarm's guard alone (guard).
import swarm, { framebuffer, process, settings, storage, ui, type FramebufferInput, type OpenFramebuffer, type OpenWebview, type WebviewInput, type WebviewState } from "swarm";
import { Cdp } from "./cdp";
import { CONSOLE_PRELOAD } from "./dom";
import { baseDir, ChromiumError, launch, WORKERS, type Running } from "./chromium";
import { keyEvent } from "./keys";
import { own } from "./own";
import type { Marking } from "./marks";
import type { Server } from "./servers";

/** What the panel reads: bumped as anything it shows changes. */
export const view = ui.store({ v: 0 });
export const bump = () => void view.v++;

/** Find on page in a window's panel, by thread: open, what's looked for, and how many places have it. Each window's own (window): find opened on a desktop isn't on the phone. */
export const finds = ui.store(new Map<string, { open: boolean; text: string; count: number }>(), { window: true });
/** Opens find on page for a thread, as it was left, in the window acting: the menu's, or the page's own Ctrl+F, which Swarm tells as the window's whose key it was (where it doesn't, every window's). */
export function openFind(thread: string) {
	const f = finds.get(thread);
	finds.set(thread, { open: true, text: f?.text ?? "", count: f?.count ?? 0 });
	bump();
}
/** A film the user recorded, by thread, until it's added to the message, saved or let go: the window's whose user stopped it (or started it, where it stopped by itself), each window's own (window). */
export const films = ui.store(new Map<string, { data: Uint8Array; seconds: number }>(), { window: true, shallow: true });

export const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Runs fn, and what it starts, for no window, where Swarm has ui.forEveryWindow: a page woken or cast as one window shows it is every window's. */
export const everyWindow = <T>(fn: () => T): T => (typeof ui.forEveryWindow === "function" ? ui.forEveryWindow(fn) : fn());

/** An error an agent reads as the page's or the action's, not a crash. */
export class PageError extends Error {
	constructor(message: string) {
		super(message);
		this.name = "PageError";
	}
}

export type Log = { level: "log" | "info" | "warn" | "error"; text: string; at: number };

/** What a page waits on the user or the agent for: a script's dialog, a file to choose, or its server's sign-in (the user's alone). */
export type Dialog = { kind: "alert" | "confirm" | "prompt" | "file" | "auth"; message: string; value: string; node?: number; multiple?: boolean; id?: number; host?: string };

export type Tab = {
	id: string;
	thread: string;
	url: string;
	title: string;
	/** Its page, "" while it sleeps: Chromium's target, or NATIVE for a page in the window. */
	target: string;
	/** Its page in the user's window, while it's there: then it has no session. */
	native: OpenWebview | null;
	/** What stops listening to the native page's events. */
	unlisten: (() => void) | null;
	/** Whether a window shows its native page, and how much larger than life the page draws. */
	shown: boolean;
	zoom: number;
	/** The size the window lays its native page out at, as it last said. */
	laid: { width: number; height: number } | null;
	session: string;
	/** Its main frame. */
	frame: string;
	loading: boolean;
	canBack: boolean;
	canForward: boolean;
	dialog: Dialog | null;
	/** Why its last load failed, as Chromium says it. */
	failed: string;
	logs: Log[];
	/** The last snapshot's refs: each element's backend node id. */
	refs: Map<string, number>;
	/** When the user or the agent last used it, and the agent alone. */
	used: number;
	agentAt: number;
	/** Told as its load ends. */
	loaded: (() => void)[];
	waking: Promise<void> | null;
	/** The name and password the user gave its server's sign-in, while the page loads again with them, and the requests they were given to. */
	auth: { user: string; password: string; given: Set<string> } | null;
	/** What the user marked on it, while marking is on (marks.ts): the pointer marks its page then, and presses nothing in it. */
	marks: Marking | null;
};

export type Scheme = "system" | "light" | "dark";

/** A thread's browser: its tabs, and the panel's picture of the active one. */
export type ThreadView = {
	thread: string;
	tabs: Tab[];
	active: string;
	/** "fill" (the panel's size), a preset's name, or WIDTHxHEIGHT. */
	viewport: string;
	scheme: Scheme;
	fb: OpenFramebuffer | null;
	fbW: number;
	fbH: number;
	/** Whether a window draws the picture now, and since when it doesn't. */
	shown: boolean;
	hiddenAt: number;
	/** The place the window draws it in, in points, and the display's pixels to a point. */
	place: { width: number; height: number; scale: number } | null;
	/** The page's size, as its tabs have it. */
	size: Size;
	/** The session whose screencast feeds the picture, "" for none. */
	cast: string;
	queue: Promise<void>;
	buttons: number;
	click: { at: number; x: number; y: number; count: number };
	sizing: ReturnType<typeof setTimeout> | null;
	/** What couldn't be done for it last: no Chromium, or one that wouldn't start. */
	error: string;
	/** The agent used it while no window showed it: the row above the composer offers it. */
	unseen: boolean;
	/** The frame last drawn, as the JPEG it came as: the screenshot a click attaches at once. */
	lastFrame: Uint8Array | null;
	/** The machine its agent works on, "" for this computer; null until its first page asks (stand). */
	machine: string | null;
	/** The proxy its pages in Chromium go through, for a thread on another machine: its port here. */
	guard: number;
	/** Whether a window there is now holds its pages: every window does a thread's of this computer. */
	windowed: boolean;
	/** The profile the user gave the thread, "" for the chosen one. */
	profile: string;
	/** How much larger than life a page that fits the panel is drawn: 1.25 is 125%. */
	zoom: number;
	/** A viewport of a size turned on its side: a phone held sideways. */
	rotated: boolean;
	/** The fallback picture of a native page is being taken. */
	capturing: boolean;
	/** The user took the page from the agent, and when they last used it since: the agent waits until they hand it back. */
	control: boolean;
	controlAt: number;
	/** The servers of the programs started in the thread's folder, and when they were last looked for. */
	servers: Server[];
	serversAt: number;
	/** The user's clipboard, told as they paste in the picture: what the paste's key pastes. */
	paste: string | null;
	clipping: ReturnType<typeof setTimeout> | null;
};

/** An address as Chromium here reaches it, for a thread: a thread on another computer has that one's localhost (reach.ts). */
export const reaching: { url: (thread: string, url: string, machine: string) => Promise<string> } = { url: async (_thread, url) => url };

/** What's told of a thread's page as it's cast and pressed, while it's recorded (rec.ts): whether it is, each frame, each press. */
export const filming: { on: (tv: ThreadView) => boolean; frame: (tv: ThreadView, t: Tab | null, bytes: Uint8Array) => void; press: (tv: ThreadView, t: Tab, x: number, y: number) => void; drop: (tv: ThreadView) => void } = { on: () => false, frame: () => {}, press: () => {}, drop: () => {} };

export type Size = { width: number; height: number; dpr: number };

export const PRESETS: Record<string, { width: number; height: number; label: string }> = {
	desktop: { width: 1440, height: 900, label: "Desktop" },
	laptop: { width: 1280, height: 800, label: "Laptop" },
	tablet: { width: 820, height: 1180, label: "Tablet" },
	phone: { width: 390, height: 844, label: "Phone" },
};

/** The most pixels a frame has: past it, a HiDPI page is drawn at fewer pixels a point. */
const MAX_PIXELS = 3_200_000;
/** A wheel's notch, in the page's pixels: what the window scrolled to make one. */
const NOTCH = 40;
/** How long a tab nobody shows or uses stays awake, and Chromium runs with none awake. */
export const timing = { idle: 15 * 60_000, linger: 60_000, hidden: 30_000 };

const threads = new Map<string, ThreadView>();
/** A profile's Chromium, for the threads of a machine ("" this computer): running, on its way up or out, and when it last had a tab awake. */
type Engine = { profile: string; machine: string; running: Running | null; starting: Promise<Running> | null; stopping: Promise<void> | null; lastAwake: number };
const engines = new Map<string, Engine>();

const engineKey = (profile: string, machine: string) => (machine ? `${profile}@${machine}` : profile);

function engine(profile: string, machine: string): Engine {
	const key = engineKey(profile, machine);
	let e = engines.get(key);
	if (!e) engines.set(key, (e = { profile, machine, running: null, starting: null, stopping: null, lastAwake: 0 }));
	return e;
}

// ---- profiles ----

/** A profile: cookies, logins and site data of its own, in a folder of its own, a Chromium of its own while its tabs are awake. */
export type Profile = { id: string; name: string };
export const DEFAULT: Profile = { id: "default", name: "Default" };

type KeptProfiles = { list: Profile[]; chosen: string; next: number };
let shelf: KeptProfiles = { list: [], chosen: DEFAULT.id, next: 1 };

/** The profiles: the one there always is, then the user's. */
export const profiles = (): Profile[] => [DEFAULT, ...shelf.list];
/** The profile a thread with none of its own uses. */
export const chosenProfile = (): Profile => profiles().find((p) => p.id === shelf.chosen) ?? DEFAULT;
/** A thread's profile: the one the user gave it, while there is one, else the chosen one. */
export const profileOf = (tv: ThreadView): Profile => profiles().find((p) => p.id === tv.profile) ?? chosenProfile();
/** A profile's folder of the plugin's. */
export const profileFolder = (id: string) => (id === DEFAULT.id ? "profile" : `profiles/${id}`);
/** The folder of what a machine's threads' pages keep in a profile: apart from this computer's, whose localhost keeps its own there. */
const folderOf = (id: string, machine: string) => (machine ? `${WORKERS}/${machine}/${profileFolder(id)}` : profileFolder(id));

function saveProfiles() {
	storage.set("profiles", shelf);
	bump();
}

export function addProfile(name: string): Profile {
	const clean = name.trim().slice(0, 40);
	if (!clean) throw new PageError("Give the profile a name.");
	if (profiles().some((p) => p.name.toLowerCase() === clean.toLowerCase())) throw new PageError(`There's a profile ${clean} already.`);
	if (shelf.list.length >= 8) throw new PageError("Eight profiles at most: remove one first.");
	const p = { id: `p${shelf.next++}`, name: clean };
	shelf.list.push(p);
	saveProfiles();
	return p;
}

export function chooseProfile(id: string) {
	if (!profiles().some((p) => p.id === id)) throw new PageError(`No profile ${id}.`);
	const before = chosenProfile().id;
	shelf.chosen = id;
	saveProfiles();
	if (before !== id) for (const tv of threads.values()) if (!profiles().some((p) => p.id === tv.profile)) void moved(tv, before);
}

/** Removes a profile and what it kept: the threads that used it go to the chosen one. Its folder is the caller's to remove, once its Chromium stopped. */
export async function removeProfile(id: string): Promise<void> {
	if (id === DEFAULT.id || !shelf.list.some((p) => p.id === id)) throw new PageError("The default profile stays; another is removed by its id.");
	for (const tv of threads.values()) if (profileOf(tv).id === id) for (const t of tv.tabs) await sleep(t);
	shelf.list = shelf.list.filter((p) => p.id !== id);
	if (shelf.chosen === id) shelf.chosen = DEFAULT.id;
	for (const tv of threads.values()) if (tv.profile === id) tv.profile = "";
	saveProfiles();
	persist();
	await stopBrowser(id);
	for (const [key, e] of engines) if (e.profile === id) engines.delete(key);
}

/** Gives a thread a profile of its own ("" for the chosen one): its tabs sleep, and wake in that profile's Chromium. */
export async function useProfile(tv: ThreadView, id: string) {
	if (id && !profiles().some((p) => p.id === id)) throw new PageError(`No profile ${id}.`);
	const before = profileOf(tv).id;
	tv.profile = id;
	persist();
	bump();
	await moved(tv, before);
}

/** A thread's profile changed from before: its pages, which were the other Chromium's, sleep, and the one shown wakes in its own. */
async function moved(tv: ThreadView, before: string) {
	if (profileOf(tv).id === before) return;
	const old = engines.get(engineKey(before, tv.machine ?? ""))?.running;
	for (const t of tv.tabs) {
		const target = t.target;
		if (!target) continue;
		if (t.native) {
			await sleep(t);
			continue;
		}
		if (tv.cast === t.session) tv.cast = "";
		slept(t);
		await old?.cdp.send("Target.closeTarget", { targetId: target }).catch(() => {});
	}
	bump();
	recastNow(tv);
}
let nextTab = 1;

/** How the browser is, for the panel: starting, running under what, or why not. */
export const state = { starting: false, label: "", missing: false, error: "" };

// ---- what's kept ----

type Kept = { tabs: { id: string; url: string; title: string }[]; active: string; viewport: string; scheme: Scheme; zoom?: number; rotated?: boolean; profile?: string };

let saving: ReturnType<typeof setTimeout> | null = null;

function persist() {
	saving ??= setTimeout(flush, 500);
}

function flush() {
	if (saving) clearTimeout(saving);
	saving = null;
	const out: Record<string, Kept> = {};
	for (const tv of threads.values()) {
		if (!tv.tabs.length && tv.viewport === "fill" && tv.scheme === "system" && tv.zoom === 1 && !tv.profile) continue;
		out[tv.thread] = { tabs: tv.tabs.map((t) => ({ id: t.id, url: t.url, title: t.title })), active: tv.active, viewport: tv.viewport, scheme: tv.scheme, zoom: tv.zoom, rotated: tv.rotated, ...(tv.profile ? { profile: tv.profile } : {}) };
	}
	storage.set("threads", out);
	storage.set("nextTab", nextTab);
}

function newTab(thread: string, id: string, url: string, title: string): Tab {
	return { id, thread, url, title, target: "", native: null, unlisten: null, shown: false, zoom: 1, laid: null, session: "", frame: "", loading: false, canBack: false, canForward: false, dialog: null, failed: "", logs: [], refs: new Map(), used: Date.now(), agentAt: 0, loaded: [], waking: null, auth: null, marks: null };
}

function newView(thread: string): ThreadView {
	return { thread, tabs: [], active: "", viewport: "fill", scheme: "system", fb: null, fbW: 0, fbH: 0, shown: false, hiddenAt: 0, place: null, size: { width: 1280, height: 800, dpr: 1 }, cast: "", queue: Promise.resolve(), buttons: 0, click: { at: 0, x: 0, y: 0, count: 0 }, sizing: null, error: "", unseen: false, lastFrame: null, machine: null, guard: 0, windowed: true, profile: "", zoom: 1, rotated: false, capturing: false, control: false, controlAt: 0, servers: [], serversAt: 0, paste: null, clipping: null };
}

/** Brings back the tabs kept, asleep, but those of threads that are no more. */
export function restore(alive?: Set<string>) {
	nextTab = Number(storage.get("nextTab")) || 1;
	const p = storage.get("profiles") as Partial<KeptProfiles> | undefined;
	shelf = { list: Array.isArray(p?.list) ? p.list.filter((x) => /^p\d+$/.test(String(x?.id)) && typeof x?.name === "string") : [], chosen: typeof p?.chosen === "string" ? p.chosen : DEFAULT.id, next: Number(p?.next) || 1 };
	const kept = (storage.get("threads") ?? {}) as Record<string, Kept>;
	for (const [thread, k] of Object.entries(kept)) {
		if (alive && !alive.has(thread)) continue;
		const tv = newView(thread);
		tv.tabs = (k.tabs ?? []).map((t) => newTab(thread, String(t.id), String(t.url ?? ""), String(t.title ?? "")));
		tv.active = tv.tabs.some((t) => t.id === k.active) ? k.active : (tv.tabs[0]?.id ?? "");
		tv.viewport = typeof k.viewport === "string" ? k.viewport : "fill";
		tv.scheme = k.scheme === "light" || k.scheme === "dark" ? k.scheme : "system";
		tv.zoom = typeof k.zoom === "number" && k.zoom >= 0.25 && k.zoom <= 3 ? k.zoom : 1;
		tv.rotated = k.rotated === true;
		tv.profile = typeof k.profile === "string" ? k.profile : "";
		threads.set(thread, tv);
	}
	if (alive) persist();
}

export function threadView(thread: string): ThreadView {
	let tv = threads.get(thread);
	if (!tv) threads.set(thread, (tv = newView(thread)));
	return tv;
}

export const allViews = () => [...threads.values()];
/** Whether a window shows a thread's current page: its picture, or the page itself in the window. */
export const inSight = (tv: ThreadView) => tv.shown || !!activeTab(tv)?.shown;
export const activeTab = (tv: ThreadView) => tv.tabs.find((t) => t.id === tv.active) ?? null;
const tabOfSession = (session: string) => allTabs().find((t) => t.session === session && session !== "") ?? null;
const tabOfTarget = (target: string) => allTabs().find((t) => t.target === target && target !== "") ?? null;
const allTabs = () => [...threads.values()].flatMap((tv) => tv.tabs);

/** One thing at a time for a thread's picture: waking, sizing, casting. */
function serial(tv: ThreadView, fn: () => Promise<void>): Promise<void> {
	const next = tv.queue.then(fn).catch((e) => {
		console.warn(`thread ${tv.thread}'s page: ${message(e)}`);
		tv.error = message(e);
		bump();
	});
	tv.queue = next;
	return next;
}

// ---- Chromium ----

/**
 * Whether this Swarm holds the pages of a thread on another machine to
 * that one: it has what does (swarm.machines.proxy, swarm.webview's
 * availableFor), which its version doesn't say, a hotpatch's being the
 * release's. One that doesn't opens them in its window as it ever did, and
 * Browser runs none in Chromium.
 */
export const guards =
	typeof (swarm.machines as Partial<typeof swarm.machines> | undefined)?.proxy === "function" && typeof (swarm.webview as Partial<typeof swarm.webview> | undefined)?.availableFor === "function";

/**
 * Where a thread's agent works, as Swarm says it, before a page of its
 * goes anywhere: on another machine, its pages here go through guard
 * alone. It throws where Swarm can't say, rather than have a page reach
 * what the agent may not.
 */
async function stand(tv: ThreadView): Promise<void> {
	if (!guards) {
		tv.machine = (await placing.of(tv.thread)).machine;
		return;
	}
	if (tv.machine === null) {
		const p = await swarm.machines.proxy(tv.thread);
		tv.guard = p?.port ?? 0;
		tv.machine = p?.machine ?? "";
	}
	if (tv.machine) tv.windowed = inWindow() && (await webview.availableFor(tv.thread));
}

/** Whether a page of a thread's wakes in a window now. */
export const inWindowOf = (tv: ThreadView) => inWindow() && (!tv.machine || tv.windowed);

/** Where a thread works, as its Swarm's list of threads has it (reach.ts). */
export const placing: { of: (thread: string) => Promise<{ dir: string; machine: string }> } = { of: async () => ({ dir: "", machine: "" }) };

/** A profile's Chromium for the threads of a machine, started if it isn't running: guard is the proxy those go through, 0 on this computer alone. */
async function browser(profile: string, machine: string, guard: number): Promise<Running> {
	if (machine && !guard) throw new PageError("This thread's pages have no guard: open them again.");
	const e = engine(profile, machine);
	if (e.running) return e.running;
	e.starting ??= (async () => {
		state.starting = true;
		state.error = "";
		state.missing = false;
		bump();
		try {
			if (e.stopping) await e.stopping;
			const r = await own(async () => {
				const r = await launch(folderOf(profile, machine), guard);
				await setup(e, r);
				return r;
			});
			e.running = r;
			state.label = r.label;
			e.lastAwake = Date.now();
			return r;
		} catch (err) {
			state.missing = err instanceof ChromiumError && err.missing;
			state.error = message(err);
			throw err;
		} finally {
			state.starting = false;
			e.starting = null;
			bump();
		}
	})();
	return e.starting;
}

/** The Chromium a tab's page is in, or would be: its thread's profile's. */
const browserOf = async (t: Tab) => browserFor(threadView(t.thread));
async function browserFor(tv: ThreadView): Promise<Running> {
	await stand(tv);
	if (tv.machine && !guards) throw new PageError("This thread works on another computer, and this Swarm can't keep a page here to it: its pages open while a window of Swarm's is open on a computer, or once Swarm is updated.");
	return browser(profileOf(tv).id, tv.machine ?? "", tv.guard);
}
/** A thread's Chromium, started or not. */
const engineOf = (tv: ThreadView) => engine(profileOf(tv).id, tv.machine ?? "");
/** The DevTools of a thread's Chromium, while it runs. */
const live = (tv: ThreadView) => engineOf(tv).running?.cdp;

/** Whether a Chromium runs now: a profile's, or any. */
export const isRunning = (profile?: string) => [...engines.values()].some((e) => e.running && (!profile || e.profile === profile));

/**
 * Stops a profile's Chromium, or every one: its tabs sleep where they
 * are. It's asked to close, so that it writes what its profile had not
 * yet saved (a cookie set a moment ago), and ended if it hasn't by
 * itself; the next of that profile waits for it, since two can't have
 * a profile.
 */
export function stopBrowser(profile?: string): Promise<void> {
	return Promise.all([...engines.values()].filter((e) => !profile || e.profile === profile).map(stopEngine)).then(() => {});
}

function stopEngine(e: Engine): Promise<void> {
	const r = e.running;
	if (!r) return e.stopping ?? Promise.resolve();
	e.running = null;
	asleep(e);
	r.cdp.onClose = null;
	bump();
	const done = r.cdp
		.send("Browser.close", {}, "", 2000)
		.catch(() => {})
		.then(() => new Promise<void>((resolve) => setTimeout(resolve, 600)))
		.then(() => {
			r.cdp.close();
			r.stop();
			if (e.stopping === done) e.stopping = null;
		});
	return (e.stopping = done);
}

/** A profile's Chromium's own DevTools, started if it isn't running: for what's the browser's, not a tab's (its cookies). A thread's is that of its machine's threads. */
export async function devtools(profile = chosenProfile().id, thread?: string) {
	if (!thread) return (await browser(profile, "", 0)).cdp;
	const tv = threadView(thread);
	await stand(tv);
	return (await browser(profile, tv.machine ?? "", tv.guard)).cdp;
}

/** Every tab in a Chromium asleep, as it goes. */
function asleep(e: Engine) {
	for (const tv of threads.values()) {
		if (engineOf(tv) !== e) continue;
		tv.cast = "";
		for (const t of tv.tabs) if (!t.native) slept(t);
	}
}

function slept(t: Tab) {
	t.unlisten?.();
	t.unlisten = null;
	t.native = null;
	t.shown = false;
	t.target = t.session = t.frame = "";
	t.loading = false;
	t.dialog = null;
	t.auth = null;
	t.refs = new Map();
	for (const fn of t.loaded.splice(0)) fn();
}

async function setup(e: Engine, r: Running) {
	const { cdp } = r;
	cdp.onClose = () => {
		// It went by itself: crashed, or killed.
		if (e.running !== r) return;
		e.running = null;
		asleep(e);
		r.stop();
		state.error = "Chromium stopped. Reload a tab to start it again.";
		bump();
	};
	listen(cdp);
	await cdp.send("Target.setDiscoverTargets", { discover: true });
	// The page it started with is nobody's.
	const { targetInfos } = await cdp.send<{ targetInfos: { targetId: string; type: string }[] }>("Target.getTargets");
	for (const t of targetInfos ?? []) if (t.type === "page") void cdp.send("Target.closeTarget", { targetId: t.targetId }).catch(() => {});
	// Pages may use their own clipboard (a Copy button's writeText), which is Chromium's alone until the window takes it.
	await cdp.send("Browser.grantPermissions", { permissions: ["clipboardReadWrite", "clipboardSanitizedWrite"] }).catch(() => {});
	try {
		const base = await baseDir();
		const slash = process.platform === "windows" ? "\\" : "/";
		// ~/.cache/swarm-browser, so two up is the home folder.
		const home = base.split(slash).slice(0, -2).join(slash);
		await cdp.send("Browser.setDownloadBehavior", { behavior: "allow", downloadPath: `${home}${slash}Downloads`, eventsEnabled: true });
	} catch {
		// An older Chromium: downloads stay as it has them.
	}
}

function log(t: Tab, level: Log["level"], text: string) {
	t.logs.push({ level, text: text.length > 2000 ? text.slice(0, 2000) + "…" : text, at: Date.now() });
	if (t.logs.length > 200) t.logs.splice(0, t.logs.length - 200);
}

const said = (a: any): string => (a?.value !== undefined ? (typeof a.value === "string" ? a.value : JSON.stringify(a.value)) : String(a?.description ?? a?.unserializableValue ?? a?.type ?? ""));

function listen(cdp: Cdp) {
	cdp.on("Target.targetInfoChanged", ({ targetInfo: i }) => {
		const t = tabOfTarget(i?.targetId);
		if (!t) return;
		const title = String(i.title ?? "");
		if (title !== t.title && !untitled(title, String(i.url ?? t.url))) {
			t.title = title;
			persist();
			bump();
		}
	});
	cdp.on("Target.targetCreated", ({ targetInfo: i }) => {
		// A page a tab opened (a link's new window, window.open): a tab of that thread's.
		if (i?.type !== "page" || !i.openerId || tabOfTarget(i.targetId)) return;
		const opener = tabOfTarget(i.openerId);
		if (!opener) return;
		const tv = threadView(opener.thread);
		const t = newTab(opener.thread, String(nextTab++), String(i.url ?? ""), "");
		tv.tabs.push(t);
		tv.active = t.id;
		trim(tv);
		t.waking = attach(cdp, tv, t, i.targetId).finally(() => (t.waking = null));
		void serial(tv, () => recast(tv));
		persist();
		bump();
	});
	const gone = (id: string, why: string) => {
		const t = tabOfTarget(id);
		if (!t) return;
		const tv = threadView(t.thread);
		if (tv.cast === t.session) tv.cast = "";
		slept(t);
		if (why) {
			t.failed = why;
			void cdp.send("Target.closeTarget", { targetId: id }).catch(() => {});
		} else removeTab(tv, t); // the page closed itself
		bump();
	};
	cdp.on("Target.targetDestroyed", ({ targetId }) => gone(targetId, ""));
	cdp.on("Target.targetCrashed", ({ targetId }) => gone(targetId, "This page crashed. Reload it to start it again."));

	cdp.on("Page.frameStartedLoading", ({ frameId }, s) => {
		const t = tabOfSession(s);
		if (!t || frameId !== t.frame) return;
		t.loading = true;
		bump();
	});
	cdp.on("Page.frameStoppedLoading", ({ frameId }, s) => {
		const t = tabOfSession(s);
		if (!t || frameId !== t.frame) return;
		t.loading = false;
		bump();
		// Its title first: what waited for the load reads it.
		void history(cdp, t)
			.then(() => signIn(cdp, t))
			.then(() => {
				for (const fn of t.loaded.splice(0)) fn();
			});
	});
	cdp.on("Page.frameNavigated", ({ frame }, s) => {
		const t = tabOfSession(s);
		if (!t || frame?.parentId) return;
		t.frame = frame.id;
		// Chromium's own page for a load that failed keeps the address asked for.
		if (!String(frame.url).startsWith("chrome-error://")) {
			t.url = String(frame.url ?? "");
			t.failed = "";
		}
		t.refs = new Map();
		t.title = "";
		void history(cdp, t);
		persist();
		bump();
	});
	cdp.on("Page.navigatedWithinDocument", ({ frameId, url }, s) => {
		const t = tabOfSession(s);
		if (!t || frameId !== t.frame) return;
		t.url = String(url ?? "");
		void history(cdp, t);
		persist();
		bump();
	});
	cdp.on("Page.javascriptDialogOpening", (p, s) => {
		const t = tabOfSession(s);
		if (!t) return;
		if (p.type === "beforeunload") {
			void cdp.send("Page.handleJavaScriptDialog", { accept: true }, s).catch(() => {});
			return;
		}
		t.dialog = { kind: p.type, message: String(p.message ?? ""), value: String(p.defaultPrompt ?? "") };
		bump();
	});
	cdp.on("Page.javascriptDialogClosed", (_p, s) => {
		const t = tabOfSession(s);
		if (!t || t.dialog?.kind === "file" || t.dialog?.kind === "auth") return;
		t.dialog = null;
		bump();
	});
	cdp.on("Runtime.bindingCalled", (p, s) => {
		const t = tabOfSession(s);
		if (!t || p.name !== TELL) return;
		let told: { title?: unknown; copy?: unknown };
		try {
			told = JSON.parse(String(p.payload ?? ""));
		} catch {
			return;
		}
		if (typeof told.copy === "string") copied(threadView(t.thread), told.copy);
		if (typeof told.title !== "string") return;
		const title = told.title.slice(0, 300);
		if (title === t.title) return;
		t.title = title;
		persist();
		bump();
	});
	// A page loading again with the user's sign-in: each request goes on, the server's challenge answered once.
	cdp.on("Fetch.requestPaused", (p, s) => void cdp.send("Fetch.continueRequest", { requestId: p.requestId }, s).catch(() => {}));
	cdp.on("Fetch.authRequired", (p, s) => {
		const a = tabOfSession(s)?.auth;
		const give = a && !a.given.has(p.requestId);
		if (give) a.given.add(p.requestId);
		const response = give ? { response: "ProvideCredentials", username: a.user, password: a.password } : { response: "CancelAuth" };
		void cdp.send("Fetch.continueWithAuth", { requestId: p.requestId, authChallengeResponse: response }, s).catch(() => {});
	});
	cdp.on("Page.fileChooserOpened", (p, s) => {
		const t = tabOfSession(s);
		if (!t) return;
		t.dialog = { kind: "file", message: p.mode === "selectMultiple" ? "The page asks for files." : "The page asks for a file.", value: "", node: p.backendNodeId, multiple: p.mode === "selectMultiple" };
		bump();
	});
	cdp.on("Runtime.consoleAPICalled", (p, s) => {
		const t = tabOfSession(s);
		if (!t) return;
		const level = p.type === "error" || p.type === "assert" ? "error" : p.type === "warning" ? "warn" : p.type === "info" ? "info" : "log";
		log(t, level, (p.args ?? []).map(said).join(" "));
	});
	cdp.on("Runtime.exceptionThrown", ({ exceptionDetails: d }, s) => {
		const t = tabOfSession(s);
		if (!t || !d) return;
		const where = d.url ? ` (${d.url}:${(d.lineNumber ?? 0) + 1})` : "";
		log(t, "error", `${d.exception?.description ?? d.text ?? "Uncaught exception"}${where}`);
	});
	cdp.on("Log.entryAdded", ({ entry: e }, s) => {
		const t = tabOfSession(s);
		if (!t || !e || e.level === "verbose") return;
		log(t, e.level === "error" ? "error" : e.level === "warning" ? "warn" : "info", `${e.text ?? ""}${e.url ? ` (${e.url})` : ""}`);
	});
	cdp.on("Browser.downloadProgress", (p) => {
		if (p.state === "completed") ui.toast("Downloaded to your Downloads folder.");
	});
	cdp.on("Page.screencastFrame", (p, s) => {
		const began = performance.now();
		frame(s, String(p.data ?? ""));
		const took = performance.now() - began;
		// Acknowledged once drawn, and Chromium sends the next only then: a page that never rests is
		// drawn 30 times a second at most, and takes half the plugin's time at most, the rest its tools'.
		const ack = () => void cdp.send("Page.screencastFrameAck", { sessionId: p.sessionId }, s).catch(() => {});
		setTimeout(ack, Math.max(FRAME_EVERY - took, took));
	});
}

/**
 * A page whose server wants a name and password (HTTP's own sign-in, a
 * 401) asks the user for them in the panel: Chromium shows no dialog of
 * its own when it's driven. The sign-in just tried and refused asks again.
 */
async function signIn(cdp: Cdp, t: Tab) {
	if (!t.session) return;
	const tried = t.auth !== null;
	if (tried) {
		t.auth = null;
		await cdp.send("Fetch.disable", {}, t.session).catch(() => {});
	}
	try {
		// A 401's own page, or Chromium's page for a load its server's challenge ended.
		const r = await cdp.send<{ result: { value?: boolean } }>("Runtime.evaluate", { expression: `(performance.getEntriesByType("navigation")[0] || {}).responseStatus === 401 || (${tried} && location.href.startsWith("chrome-error:"))`, returnByValue: true }, t.session, 5000);
		if (!r.result.value || t.dialog) return;
		challenge(t, tried);
	} catch {
		// The page went meanwhile.
	}
}

/** Asks the user for a tab's server's name and password. */
function challenge(t: Tab, tried = false) {
	let host = t.url;
	try {
		host = new URL(t.url).host;
	} catch {
		// as it is
	}
	t.dialog = { kind: "auth", message: tried ? `${host} didn't take that name and password.` : `${host} asks for a name and password.`, value: "" };
	bump();
}

/** What Chromium calls a load its server's sign-in ended, with nobody to ask. */
const CHALLENGED = "net::ERR_INVALID_AUTH_CREDENTIALS";

/** A title Chromium makes up of the address, for a page that has none. */
const untitled = (title: string, url: string) => !title || title === url || title === url.replace(/^[a-z]+:\/\//, "").replace(/\/$/, "") || title.startsWith("about:");

/** Brings a tab's title, and whether it can go back and forward, to what its page's history says. */
async function history(cdp: Cdp, t: Tab) {
	if (!t.session) return;
	try {
		const h = await cdp.send<{ currentIndex: number; entries: { title: string; url: string }[] }>("Page.getNavigationHistory", {}, t.session);
		const at = h.entries[h.currentIndex];
		const title = at && !untitled(at.title, at.url) ? at.title : "";
		const back = h.currentIndex > 0;
		const forward = h.currentIndex < h.entries.length - 1;
		if (back !== t.canBack || forward !== t.canForward || (title && title !== t.title)) {
			t.canBack = back;
			t.canForward = forward;
			if (title) t.title = title;
			persist();
			bump();
		}
	} catch {
		// The page went meanwhile.
	}
}

// ---- tabs ----

const WORLD = "swarm-browser";
const TELL = "__swarmBrowserTell";
/**
 * What a page tells of itself, from a world of its own, which the
 * headless shell tells of in no event: its title as it's set (the head
 * watched, where a title is, not the whole page), and what a copy or a
 * cut puts on the clipboard (what the page's own handler set, else what
 * was selected; never a password's).
 */
const PAGE_SCRIPT = `(() => {
	if (window !== window.top) return;
	const tell = (o) => { try { ${TELL}(JSON.stringify(o)); } catch {} };
	let last;
	const title = () => { const t = document.title; if (t !== last) { last = t; tell({ title: t }); } };
	const watch = () => { const h = document.head; if (!h) return false; new MutationObserver(title).observe(h, { childList: true, subtree: true, characterData: true }); title(); return true; };
	if (!watch()) document.addEventListener("DOMContentLoaded", watch, { once: true });
	const copied = (e) => {
		let text = "";
		try { text = e.clipboardData.getData("text/plain"); } catch {}
		if (!text) {
			const a = document.activeElement;
			if (a && (a.tagName === "INPUT" || a.tagName === "TEXTAREA") && typeof a.selectionStart === "number") text = a.type === "password" ? "" : a.value.slice(a.selectionStart, a.selectionEnd);
			else text = String(getSelection());
		}
		if (text) tell({ copy: text.slice(0, 1000000) });
	};
	addEventListener("copy", copied);
	addEventListener("cut", copied);
})()`;

/** What Chromium's clipboard last had, as the window was told it. */
let clipboard = "";

/** A copy in a page: the clipboard of the window that has the keyboard on the thread's picture. */
function copied(tv: ThreadView, text: string) {
	if (!text || text === clipboard) return;
	clipboard = text;
	const fb = tv.fb as (OpenFramebuffer & { clipboard?: (text: string) => void }) | null;
	try {
		fb?.clipboard?.(text.slice(0, 1_000_000));
	} catch {
		// An older Swarm, or text past its limit: the page keeps its copy.
	}
}

/**
 * Reads Chromium's clipboard after a click, where the page may read it
 * (https, localhost): what a page's own Copy button put there, which
 * says so in no event.
 */
function readClipboard(tv: ThreadView, t: Tab) {
	if (tv.clipping) clearTimeout(tv.clipping);
	tv.clipping = setTimeout(() => {
		tv.clipping = null;
		const cdp = live(tv);
		if (!cdp || !t.session || t.dialog) return;
		cdp.send<{ result: { value?: unknown } }>("Runtime.evaluate", { expression: "window.isSecureContext && navigator.clipboard && document.hasFocus() ? navigator.clipboard.readText().catch(() => null) : null", awaitPromise: true, returnByValue: true }, t.session, 5000)
			.then((r) => {
				if (typeof r.result.value === "string") copied(tv, r.result.value);
			})
			.catch(() => {});
	}, 250);
}

/** Has a page of Chromium's be the tab's: its events told, sized as the thread's are. */
async function attach(cdp: Cdp, tv: ThreadView, t: Tab, target: string) {
	const { sessionId } = await cdp.send<{ sessionId: string }>("Target.attachToTarget", { targetId: target, flatten: true });
	t.target = target;
	t.session = sessionId;
	t.failed = "";
	const s = sessionId;
	await Promise.all([cdp.send("Page.enable", {}, s), cdp.send("Runtime.enable", {}, s), cdp.send("Log.enable", {}, s)]);
	const tree = await cdp.send<{ frameTree: { frame: { id: string } } }>("Page.getFrameTree", {}, s);
	t.frame = tree.frameTree.frame.id;
	await Promise.all([
		// Its title and its copies, as they're made: a script of ours tells them, from a world of its own.
		cdp.send("Runtime.addBinding", { name: TELL, executionContextName: WORLD }, s).catch(() => {}),
		cdp.send("Page.addScriptToEvaluateOnNewDocument", { source: PAGE_SCRIPT, worldName: WORLD }, s).catch(() => {}),
		cdp.send("Emulation.setFocusEmulationEnabled", { enabled: true }, s).catch(() => {}),
		cdp.send("Page.setInterceptFileChooserDialog", { enabled: true }, s).catch(() => {}),
		applySize(cdp, t, tv.size),
		applyScheme(cdp, t, tv.scheme),
	]);
}

const applySize = (cdp: Cdp, t: Tab, z: Size) => cdp.send("Emulation.setDeviceMetricsOverride", { width: z.width, height: z.height, deviceScaleFactor: z.dpr, mobile: false }, t.session);

/** Whether the window that last drew a page is dark (a framebuffer's theme event); null until one said, and on a Swarm from before it. */
let windowDark: boolean | null = null;

/** A thread's pages' color scheme: the one chosen, or, left to the system, Swarm's own theme's, as a browser follows its system's. */
const applyScheme = (cdp: Cdp, t: Tab, scheme: Scheme) => {
	const value = scheme !== "system" ? scheme : windowDark === null ? "" : windowDark ? "dark" : "light";
	return cdp.send("Emulation.setEmulatedMedia", { features: value ? [{ name: "prefers-color-scheme", value }] : [] }, t.session);
};

/** Why an address didn't load, in words; "" for a load Chromium gave up for a download, which is none. */
const failure = (url: string, error: string) => (error === "net::ERR_ABORTED" ? "" : `Couldn't load ${url}: ${error}`);

/** Wakes a tab: its page made in Chromium, at its address. */
export function wake(t: Tab): Promise<void> {
	if (t.target) return Promise.resolve();
	return (t.waking ??= everyWindow(async () => {
		const tv = threadView(t.thread);
		try {
			await stand(tv);
			if (inWindowOf(tv) && (await wakeNative(t, tv))) return;
			const { cdp } = await browserFor(tv);
			tv.error = "";
			tv.size = sizeOf(tv);
			const { targetId } = await cdp.send<{ targetId: string }>("Target.createTarget", { url: "about:blank" });
			await attach(cdp, tv, t, targetId);
			if (t.url && t.url !== "about:blank") {
				t.loading = true;
				let to = t.url;
				try {
					to = await reaching.url(t.thread, t.url, tv.machine ?? "");
				} catch (e) {
					t.failed = message(e);
					t.loading = false;
					return;
				}
				const r = await cdp.send<{ errorText?: string }>("Page.navigate", { url: to }, t.session);
				if (r.errorText === CHALLENGED) challenge(t);
				else if (r.errorText) t.failed = failure(t.url, r.errorText);
				if (r.errorText) t.loading = false;
			}
			engineOf(tv).lastAwake = Date.now();
		} finally {
			t.waking = null;
			bump();
		}
	}));
}

/** Puts a tab to sleep: its page closed, its address kept. */
export async function sleep(t: Tab) {
	const target = t.target;
	if (!target) return;
	const tv = threadView(t.thread);
	if (t.native) {
		const page = t.native;
		slept(t);
		bump();
		await page.close().catch(() => {});
		return;
	}
	if (tv.cast === t.session) tv.cast = "";
	slept(t);
	engineOf(tv).lastAwake = Date.now();
	await live(tv)?.send("Target.closeTarget", { targetId: target }).catch(() => {});
	bump();
}

/** How many tabs a thread keeps: past it, the one longest unused goes. */
const MAX_TABS = 24;

function trim(tv: ThreadView) {
	while (tv.tabs.length > MAX_TABS) {
		const out = tv.tabs.filter((t) => t.id !== tv.active).sort((a, b) => a.used - b.used)[0];
		if (!out) return;
		void closeTab(out);
		tv.tabs.splice(tv.tabs.indexOf(out), 1);
	}
}

/** A new tab of a thread's, the one it shows now. */
export function openTab(thread: string, url: string): Tab {
	const tv = threadView(thread);
	const t = newTab(thread, String(nextTab++), url, "");
	tv.tabs.push(t);
	tv.active = t.id;
	trim(tv);
	persist();
	bump();
	void serial(tv, () => recast(tv));
	return t;
}

function removeTab(tv: ThreadView, t: Tab) {
	const i = tv.tabs.indexOf(t);
	if (i < 0) return;
	t.marks = null;
	tv.tabs.splice(i, 1);
	if (tv.active === t.id) tv.active = (tv.tabs[i] ?? tv.tabs[i - 1])?.id ?? "";
	persist();
	bump();
	void serial(tv, () => recast(tv));
}

export async function closeTab(t: Tab) {
	await sleep(t);
	removeTab(threadView(t.thread), t);
}

/** Shows another of a thread's tabs. */
export function activate(tv: ThreadView, id: string) {
	if (tv.active === id || !tv.tabs.some((t) => t.id === id)) return;
	tv.active = id;
	persist();
	bump();
	void serial(tv, () => recast(tv));
}

/** A thread is no more: its tabs and its picture go. */
export async function forget(thread: string) {
	const tv = threads.get(thread);
	if (!tv) return;
	threads.delete(thread);
	finds.delete(thread);
	films.delete(thread);
	if (tv.sizing) clearTimeout(tv.sizing);
	if (tv.clipping) clearTimeout(tv.clipping);
	filming.drop(tv);
	for (const t of tv.tabs) t.marks = null;
	for (const t of tv.tabs) await sleep(t);
	closeFb(tv);
	persist();
	bump();
}

/** Loads an address in a tab, awake or not: Chromium's word of why it couldn't, "" when it could. */
export async function navigate(t: Tab, url: string): Promise<string> {
	t.used = Date.now();
	if (!t.target) {
		t.url = url;
		t.title = "";
		persist();
		await wake(t);
		return t.failed;
	}
	try {
		const tv = threadView(t.thread);
		await stand(tv);
		url = await reaching.url(t.thread, url, tv.machine ?? "");
	} catch (e) {
		t.failed = message(e);
		bump();
		return t.failed;
	}
	t.loading = true;
	t.failed = "";
	bump();
	if (t.native) {
		// Its state events say how the load goes, and whether it failed.
		await t.native.load(url);
		return t.failed;
	}
	const { cdp } = await browserOf(t);
	const r = await cdp.send<{ errorText?: string; loaderId?: string }>("Page.navigate", { url }, t.session);
	if (r.errorText === CHALLENGED) {
		t.url = url;
		challenge(t);
	} else if (r.errorText) t.failed = failure(url, r.errorText);
	if (r.errorText || !r.loaderId) {
		t.loading = false;
		for (const fn of t.loaded.splice(0)) fn();
	}
	bump();
	return t.failed;
}

/** Back, forward, or the page again. */
export async function travel(t: Tab, how: "back" | "forward" | "reload") {
	t.used = Date.now();
	if (!t.target) return wake(t);
	if (t.native) {
		if (how === "reload") return t.native.reload();
		if (!(how === "back" ? t.canBack : t.canForward)) throw new PageError(`There's no page to go ${how} to.`);
		t.loading = true;
		return how === "back" ? t.native.back() : t.native.forward();
	}
	const { cdp } = await browserOf(t);
	if (how === "reload") {
		await cdp.send("Page.reload", {}, t.session);
		return;
	}
	const h = await cdp.send<{ currentIndex: number; entries: { id: number }[] }>("Page.getNavigationHistory", {}, t.session);
	const to = h.entries[h.currentIndex + (how === "back" ? -1 : 1)];
	if (!to) throw new PageError(`There's no page to go ${how} to.`);
	t.loading = true;
	await cdp.send("Page.navigateToHistoryEntry", { entryId: to.id }, t.session);
}

/** A tab's title and history, read from its page now. */
export async function refresh(t: Tab) {
	const cdp = live(threadView(t.thread));
	if (cdp && t.session) await history(cdp, t);
}

/** Waits for a tab's load to end, as long as ms: whether it did. */
export function loaded(t: Tab, ms: number): Promise<boolean> {
	if (!t.loading) return Promise.resolve(true);
	return new Promise((resolve) => {
		const done = () => {
			clearTimeout(timer);
			resolve(true);
		};
		const timer = setTimeout(() => {
			const i = t.loaded.indexOf(done);
			if (i >= 0) t.loaded.splice(i, 1);
			resolve(false);
		}, ms);
		t.loaded.push(done);
	});
}

/** Answers a tab's dialog: a script's, accepted or not, or a file chooser's, with the paths chosen (none cancels it). */
export async function answer(t: Tab, accept: boolean, text?: string) {
	const d = t.dialog;
	if (!d || (!t.session && !t.native)) throw new PageError("No dialog is open.");
	if (t.native) return answerNative(t, t.native, d, accept, text);
	const { cdp } = await browserOf(t);
	if (d.kind === "auth") {
		t.dialog = null;
		bump();
		if (!accept) return;
		const [user = "", password = ""] = (text ?? "").split("\n");
		t.auth = { user, password, given: new Set() };
		await cdp.send("Fetch.enable", { handleAuthRequests: true }, t.session);
		t.loading = true;
		// Its address again, not a reload: what's shown may be Chromium's page for the load that failed.
		const r = await cdp.send<{ errorText?: string }>("Page.navigate", { url: t.url }, t.session);
		if (r.errorText) {
			// Refused again, with no page to say so: asked again here.
			t.auth = null;
			t.loading = false;
			await cdp.send("Fetch.disable", {}, t.session).catch(() => {});
			if (r.errorText === CHALLENGED) challenge(t, true);
			else t.failed = failure(t.url, r.errorText);
			for (const fn of t.loaded.splice(0)) fn();
			bump();
		}
		return;
	}
	if (d.kind === "file") {
		const files = accept ? (text ?? "").split("\n").map((p) => p.trim()).filter(Boolean) : [];
		t.dialog = null;
		bump();
		if (files.length) await cdp.send("DOM.setFileInputFiles", { files: d.multiple ? files : files.slice(0, 1), backendNodeId: d.node }, t.session);
		return;
	}
	await cdp.send("Page.handleJavaScriptDialog", { accept, ...(d.kind === "prompt" && accept ? { promptText: text ?? d.value } : {}) }, t.session);
	t.dialog = null;
	bump();
}

/** A command to a tab's page, awake. */
export async function send<T = any>(t: Tab, method: string, params: object = {}, timeout?: number): Promise<T> {
	await wake(t);
	if (t.native) throw new PageError(`${method} is Chromium's, and this tab's page is in the window.`);
	const { cdp } = await browserOf(t);
	return cdp.send<T>(method, params, t.session, timeout);
}

// ---- pages in the window ----

/** A tab's target while its page is in the user's window. */
export const NATIVE = "window";

/**
 * What a page in the window runs before its own scripts, besides its
 * console kept (dom.ts): a file chooser the agent's click or key opens
 * is held, not shown on the user's screen, and marked for the agent to
 * answer (browser_dialog), as Chromium's is when it's driven. The
 * user's own clicks open the system's as ever.
 */
const CHOOSER_PRELOAD = `(() => {
	const k = Symbol.for("swarm.browser.chooser");
	if (window[k]) return;
	const s = (window[k] = { acting: 0, opened: null });
	const take = (input) => {
		if (Date.now() > s.acting) return false;
		for (const o of document.querySelectorAll("[data-swarm-chooser]")) o.removeAttribute("data-swarm-chooser");
		input.setAttribute("data-swarm-chooser", "");
		s.opened = { multiple: !!input.multiple };
		return true;
	};
	const proto = HTMLInputElement.prototype;
	for (const name of ["click", "showPicker"]) {
		const fn = proto[name];
		if (typeof fn === "function") proto[name] = function () { if (this.type === "file" && take(this)) return; return fn.apply(this, arguments); };
	}
	addEventListener("click", (e) => {
		const t = e.composedPath ? e.composedPath()[0] : e.target;
		const input = t instanceof HTMLInputElement ? t : t && t.closest && t.closest("label") ? t.closest("label").control : null;
		if (input instanceof HTMLInputElement && input.type === "file" && take(input)) e.preventDefault();
	}, true);
})();`;

/** The agent is about to press or type on a page in the window: a file chooser it opens is held for it. */
export const ARM_CHOOSER = `(() => { const s = window[Symbol.for("swarm.browser.chooser")]; if (s) { s.acting = Date.now() + 1500; s.opened = null; } })()`;
/** The file chooser the agent's press opened, if it did: whether it takes several. */
export const CHOOSER_OPENED = `(() => { const s = window[Symbol.for("swarm.browser.chooser")]; if (!s) return null; s.acting = 0; const o = s.opened; s.opened = null; return o; })()`;
/** The input whose chooser was held, for a selector. */
export const CHOSEN = "[data-swarm-chooser]";

/** Gives a held file chooser's input its files (native.ts). */
export const choosing: { give: (t: Tab, paths: string[]) => Promise<void> } = { give: async () => {} };

/** The window's pages: undefined on a Swarm from before them, which runs every page in Chromium. */
export const webview = (swarm as { webview?: typeof swarm.webview }).webview!;

/** Whether this Swarm opens a plugin's pages in its windows, and lets this one. */
let refused = typeof webview?.open !== "function";

/** Whether a page wakes in the user's window now: one of Swarm's is open on a computer. */
export const inWindow = () => !refused && webview.available;

/** The modifiers' bits of a page's input: 1 Shift, 2 Ctrl, 4 Alt, 8 Meta. */
export const pageMods = (e: { shift?: boolean; ctrl?: boolean; alt?: boolean; meta?: boolean }) => (e.shift ? 1 : 0) | (e.ctrl ? 2 : 0) | (e.alt ? 4 : 0) | (e.meta ? 8 : 0);

/**
 * Wakes a tab in the user's window: whether it did. It didn't when the
 * window went meanwhile, or the user didn't grant the plugin pages of
 * its own there: Chromium has it then.
 */
async function wakeNative(t: Tab, tv: ThreadView): Promise<boolean> {
	let url = "about:blank";
	if (t.url && t.url !== "about:blank") {
		try {
			url = await reaching.url(t.thread, t.url, tv.machine ?? "");
		} catch (e) {
			t.failed = message(e);
			return true;
		}
	}
	let page: OpenWebview;
	// Its thread: Swarm holds a page of one on another machine to what its agent may reach.
	const opts = { url, session: profileOf(tv).id, reach: true, thread: t.thread, preload: `${CONSOLE_PRELOAD};\n${CHOOSER_PRELOAD}` };
	try {
		page = await webview.open(opts);
	} catch (e) {
		const m = message(e);
		if (/permission/.test(m)) refused = true;
		if (/permission|no window|none of its windows/.test(m)) return false;
		throw e;
	}
	if (tv.machine && guards) keepsData(tv.machine);
	if (t.native || t.target) {
		// Woken meanwhile, another way.
		void page.close().catch(() => {});
		return true;
	}
	t.native = page;
	t.target = NATIVE;
	t.failed = "";
	t.loading = url !== "about:blank";
	const offs = [
		page.on("state", (s) => nativeState(t, page, s)),
		page.on("dialog", (d) => {
			if (t.native !== page) return;
			if (d.kind === "beforeunload") {
				void page.answerDialog(d.id, true).catch(() => {});
				return;
			}
			t.dialog = { kind: d.kind, message: d.message, value: d.defaultText ?? "", id: d.id };
			bump();
		}),
		page.on("auth", (a) => {
			if (t.native !== page) return;
			const tried = t.auth !== null;
			t.auth = null;
			challenge(t, tried);
			if (t.dialog) t.dialog.host = a.host;
		}),
		page.on("newwindow", (w) => {
			if (t.native !== page || !w.url) return;
			// The page's new window: a tab of the thread's, the one it shows.
			const opened = openTab(t.thread, w.url);
			void wake(opened).catch(() => {});
		}),
		page.on("download", (d) => {
			if (!d.done) return;
			ui.toast(d.error ? `Couldn't download ${d.name ?? "the file"}: ${d.error}` : `Downloaded ${d.name ?? "a file"} to your Downloads folder.`);
		}),
		page.on("shown", (z) => {
			if (t.native !== page) return;
			t.shown = z.shown;
			if (z.width && z.height) t.laid = { width: Math.round(z.width), height: Math.round(z.height) };
			if (tv.viewport === "fill" && t.laid && activeTab(tv) === t) tv.size = { ...t.laid, dpr: tv.size.dpr };
			bump();
		}),
		page.on("gone", (g) => {
			if (t.native !== page) return;
			slept(t);
			// Its window closed or slept, or one the user uses now took it (moved): it wakes again where the thread's next used, there. A crash is said.
			if (!g.moved && !/window/.test(g.reason)) t.failed = "This page crashed. Reload it to start it again.";
			bump();
		}),
	];
	t.unlisten = () => offs.forEach((off) => off());
	if (tv.viewport === "fill" && tv.zoom !== 1) await page.zoom(tv.zoom).catch(() => {});
	// What the thread's servers answer on besides the page's own port: an API's, a socket's.
	const ports = tv.servers.map((sv) => sv.port);
	if (ports.length) void page.forwardPorts(ports).catch(() => {});
	bump();
	return true;
}

/**
 * A color scheme the thread chose for a page in the window, which takes
 * the window's otherwise: its stylesheets' prefers-color-scheme queries
 * answered as that scheme's (those it can read: its own site's), and its
 * scripts' matchMedia too, the stylesheets added later as well, and the
 * browser's own controls drawn in it (color-scheme). "" gives the page
 * back its own.
 */
const schemeScript = (want: "" | "light" | "dark") => `(() => {
	const k = Symbol.for("swarm.browser.scheme");
	let s = window[k];
	if (!s) {
		if (!${JSON.stringify(want)}) return;
		s = window[k] = { want: "", media: new WeakMap(), mm: window.matchMedia, due: false };
		const fix = (q) => !s.want ? q : String(q).replace(/\(\s*prefers-color-scheme\s*:\s*(dark|light)\s*\)/gi, (_, v) => (v.toLowerCase() === s.want ? "(min-width: 0px)" : "(max-width: 0px) and (min-width: 1px)"));
		const walk = (rules) => {
			for (const r of rules) {
				if (r.media && typeof r.media.mediaText === "string" && r.type === 4) {
					if (!s.media.has(r)) s.media.set(r, r.media.mediaText);
					const t = fix(s.media.get(r));
					if (r.media.mediaText !== t) r.media.mediaText = t;
				}
				if (r.cssRules) walk(r.cssRules);
			}
		};
		s.all = () => {
			s.due = false;
			for (const sheet of document.styleSheets) { try { walk(sheet.cssRules); } catch {} }
			document.documentElement.style.colorScheme = s.want;
		};
		const soon = () => { if (!s.due) { s.due = true; requestAnimationFrame(s.all); } };
		window.matchMedia = function (q) { return s.mm.call(window, fix(q)); };
		new MutationObserver((list) => { for (const m of list) for (const n of m.addedNodes) if (n.nodeName === "STYLE" || n.nodeName === "LINK") return soon(); }).observe(document.documentElement, { childList: true, subtree: true });
		document.addEventListener("load", (e) => { if (e.target && e.target.nodeName === "LINK") soon(); }, true);
	}
	s.want = ${JSON.stringify(want)};
	s.all();
})()`;

/** A page in the window takes its thread's color scheme: the window's own, or the one chosen. */
const applyNativeScheme = (t: Tab, scheme: Scheme) => t.native?.eval(schemeScript(scheme === "system" ? "" : scheme)).catch(() => {});

/** Where a native page is, as it tells. */
function nativeState(t: Tab, page: OpenWebview, s: WebviewState) {
	if (t.native !== page) return;
	const url = String(s.url ?? "");
	if (url && url !== t.url) {
		t.url = url;
		t.refs = new Map();
		t.title = "";
	}
	const title = String(s.title ?? "");
	if (!untitled(title, t.url)) t.title = title.slice(0, 300);
	t.failed = s.error ? failure(t.url, s.error) : "";
	t.canBack = !!s.canBack;
	t.canForward = !!s.canForward;
	t.zoom = s.zoom || 1;
	const was = t.loading;
	t.loading = !!s.loading;
	if (!t.loading) {
		// A new document takes the thread's scheme as it loads.
		const tv = threadView(t.thread);
		if (was && tv.scheme !== "system") void applyNativeScheme(t, tv.scheme);
		t.auth = null;
		for (const fn of t.loaded.splice(0)) fn();
	}
	persist();
	bump();
}

async function answerNative(t: Tab, page: OpenWebview, d: Dialog, accept: boolean, text?: string) {
	t.dialog = null;
	bump();
	if (d.kind === "auth") {
		if (!accept || !d.host) return;
		const [user = "", password = ""] = (text ?? "").split("\n");
		t.auth = { user, password, given: new Set() };
		await page.signIn(d.host, user, password);
		t.loading = true;
		await page.load(t.url);
		return;
	}
	if (d.kind === "file") {
		const files = accept ? (text ?? "").split("\n").map((p) => p.trim()).filter(Boolean) : [];
		if (files.length) await choosing.give(t, d.multiple ? files : files.slice(0, 1));
		else await page.eval(`(() => { for (const o of document.querySelectorAll(${JSON.stringify(CHOSEN)})) o.removeAttribute("data-swarm-chooser"); })()`).catch(() => {});
		return;
	}
	if (d.id === undefined) return;
	await page.answerDialog(d.id, accept, d.kind === "prompt" && accept ? (text ?? d.value) : undefined);
}

/** Runs a script in a tab's page, either engine's: its value. */
export async function evalIn<T = unknown>(t: Tab, expression: string, timeout = 10_000): Promise<T> {
	await wake(t);
	if (t.native) return t.native.eval<T>(expression);
	const r = await send<{ result: { value?: T } }>(t, "Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true }, timeout);
	return r.result.value as T;
}

/** A picture of what a tab's page shows: PNG from the window, else JPEG from Chromium. */
export async function capture(t: Tab): Promise<{ bytes: Uint8Array; format: "png" | "jpeg" }> {
	await wake(t);
	if (t.native) return { bytes: await t.native.capture(), format: "png" };
	const r = await send<{ data: string }>(t, "Page.captureScreenshot", { format: "jpeg", quality: 80 }, 20_000);
	return { bytes: fromBase64(r.data), format: "jpeg" };
}

/** A PNG's width and height, from its header. */
export function pngSize(b: Uint8Array): { width: number; height: number } | null {
	if (b.length < 24 || b[0] !== 0x89 || b[1] !== 0x50) return null;
	const at = (i: number) => ((b[i]! << 24) | (b[i + 1]! << 16) | (b[i + 2]! << 8) | b[i + 3]!) >>> 0;
	return { width: at(16), height: at(20) };
}

/** The machines whose threads' pages kept data in a window's sessions of their own: what there is to clear with a profile. */
const machinesKept = () => (storage.get("machines") as string[] | undefined) ?? [];
function keepsData(machine: string) {
	const all = machinesKept();
	if (!all.includes(machine)) storage.set("machines", [...all, machine]);
}

/**
 * Deletes what a profile's pages in the window kept (cookies, storage,
 * caches), as its folder of Chromium's is, those of the threads on other
 * machines too: now while a window holds such pages, else as the next
 * does, what's still to clear kept.
 */
export async function clearWindowData(profile: string) {
	if (refused) return;
	due([engineKey(profile, ""), ...machinesKept().map((m) => engineKey(profile, m))]);
	if (inWindow()) await clearDue();
}

const dueNow = () => (storage.get("clearWindow") as string[] | undefined) ?? [];
const due = (keys: string[]) => storage.set("clearWindow", [...new Set([...dueNow(), ...keys])]);

async function clearDue() {
	for (const key of dueNow()) {
		const [profile = "", machine = ""] = key.split("@");
		let page: OpenWebview;
		try {
			// A page of the profile's session, a moment, which clears it.
			page = await webview.open({ session: profile, ...(machine ? { machine } : {}) });
		} catch (e) {
			// No window that holds a machine's pages now: as one comes.
			if (machine && /no window|none of its windows/.test(message(e))) continue;
			throw e;
		}
		try {
			await page.clearData();
		} finally {
			await page.close().catch(() => {});
		}
		storage.set("clearWindow", dueNow().filter((k) => k !== key));
	}
}

/** Lets go of what the pages of machines no longer joined kept, but those in alive. */
export async function forgetMachines(alive: Set<string>) {
	const gone = machinesKept().filter((m) => !alive.has(m));
	if (!gone.length || refused) return;
	due(gone.flatMap((m) => profiles().map((p) => engineKey(p.id, m))));
	storage.set("machines", machinesKept().filter((m) => alive.has(m)));
	if (inWindow()) await clearDue();
}

/** The window held the pages, and holds them no more, or the other way: each tab awake wakes again where it now goes. */
if (!refused)
	webview.onAvailable((on) => {
		if (on) void clearDue().catch((e) => console.warn(`clearing a profile's pages' data: ${message(e)}`));
		for (const tv of allViews()) void rehome(tv, on).catch(() => {});
		bump();
	});

async function rehome(tv: ThreadView, on: boolean) {
	if (tv.machine && guards) {
		tv.windowed = on && (await webview.availableFor(tv.thread));
		bump();
	}
	if (!inWindowOf(tv)) return;
	for (const t of tv.tabs) {
		// A window gone took its pages already ("gone"); a window come takes Chromium's.
		if (!on || !t.target || t.native) continue;
		const shown = tv.active === t.id && (inSight(tv) || driving(t));
		void sleep(t).then(() => (shown ? wake(t) : undefined)).catch(() => {});
	}
}

/**
 * Draws a thread's native page in its picture while a window draws that
 * (one that doesn't hold the page: a phone's), or it's recorded: as
 * often as the window gives a picture, ten times a second at most.
 */
async function castNative(tv: ThreadView) {
	if (tv.capturing) return;
	tv.capturing = true;
	try {
		for (;;) {
			const t = activeTab(tv);
			if (!t?.native || !((tv.shown && tv.fb) || filming.on(tv))) return;
			const began = Date.now();
			let png: Uint8Array | null = null;
			try {
				png = await t.native.capture();
			} catch {
				// Between two documents, or hidden: the next try.
			}
			const z = png && pngSize(png);
			if (png && z) {
				filming.frame(tv, t, png);
				if (tv.fb) {
					if (z.width !== tv.fbW || z.height !== tv.fbH) {
						tv.fb.resize(z.width, z.height);
						tv.fbW = z.width;
						tv.fbH = z.height;
					}
					tv.fb.put(0, 0, z.width, z.height, png, "png");
				}
			}
			await new Promise((r) => setTimeout(r, Math.max(png ? 100 - (Date.now() - began) : 500, 16)));
		}
	} finally {
		tv.capturing = false;
	}
}

/** The window's pointer and keys on a native page's picture (a phone's), given the page as the user's. */
function nativeInput(tv: ThreadView, t: Tab, page: OpenWebview, e: FramebufferInput) {
	if (t.dialog) return;
	t.used = Date.now();
	const out: WebviewInput[] = [];
	if (e.type === "key") {
		const mods = pageMods(e);
		if ((e.ctrl || e.meta) && !e.alt && e.key.toLowerCase() === "v" && tv.paste !== null) {
			if (e.down) out.push({ type: "text", text: tv.paste });
			else tv.paste = null;
		} else out.push({ type: e.down ? "keyDown" : "keyUp", key: e.key, code: e.code || undefined, text: e.down ? e.text : undefined, mods });
	} else if (e.type === "pointer") {
		// The picture's pixels to the page's own, then to the window's points, as the page's input counts.
		const k = tv.fbW > 0 ? ((t.laid?.width ?? tv.size.width) * t.zoom) / (e.width > 0 ? e.width : tv.fbW) : 1;
		const at = { x: Math.round(e.x * k * 100) / 100, y: Math.round(e.y * k * 100) / 100, mods: pageMods(e) };
		if (e.wheel) out.push({ type: "wheel", ...at, deltaX: e.wheel.dx * NOTCH, deltaY: e.wheel.dy * NOTCH });
		else {
			const changed = tv.buttons ^ e.buttons;
			tv.buttons = e.buttons;
			if (!changed) out.push({ type: "mouseMove", ...at, buttons: e.buttons });
			for (const [bit, button] of [[1, "left"], [2, "right"], [4, "middle"]] as const) {
				if (!(changed & bit)) continue;
				if (e.buttons & bit) {
					const now = Date.now();
					const again = bit === 1 && now - tv.click.at < 400 && Math.abs(at.x - tv.click.x) < 5 && Math.abs(at.y - tv.click.y) < 5;
					tv.click = { at: now, x: at.x, y: at.y, count: again ? Math.min(3, tv.click.count + 1) : 1 };
					out.push({ type: "mouseDown", ...at, button, clickCount: tv.click.count, buttons: e.buttons });
				} else out.push({ type: "mouseUp", ...at, button, clickCount: tv.click.count || 1, buttons: e.buttons });
			}
		}
	}
	if (out.length) void page.input(out).catch(() => {});
}

// ---- the page's size ----

/** The steps a zoom goes through. */
export const ZOOMS = [0.5, 0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2];

/**
 * The page's size for a thread: its viewport's (on its side when
 * rotated), or the place the panel draws it in, a zoomed page having
 * fewer of its own pixels across the same place.
 */
export function sizeOf(tv: ThreadView): Size {
	const scale = tv.place?.scale ?? 1;
	const preset = PRESETS[tv.viewport];
	const custom = /^(\d{2,4})x(\d{2,4})$/.exec(tv.viewport);
	let width = 1280;
	let height = 800;
	let dpr = Math.min(2, Math.max(1, scale));
	if (preset || custom) {
		width = preset ? preset.width : Number(custom![1]);
		height = preset ? preset.height : Number(custom![2]);
		if (tv.rotated) [width, height] = [height, width];
		// As many pixels as the place draws it with, no more.
		if (tv.place) dpr = Math.min(2, Math.max(1, Math.min((tv.place.width * scale) / width, (tv.place.height * scale) / height)));
	} else if (tv.place) {
		width = Math.round(tv.place.width / tv.zoom);
		height = Math.round(tv.place.height / tv.zoom);
		dpr = Math.min(3, Math.max(0.5, scale * tv.zoom));
	}
	width = Math.max(240, Math.min(3840, width));
	height = Math.max(160, Math.min(3840, height));
	if (width * height * dpr * dpr > MAX_PIXELS) dpr = Math.max(0.5, Math.sqrt(MAX_PIXELS / (width * height)));
	return { width, height, dpr: Math.round(dpr * 100) / 100 };
}

/** The viewport as the user reads it. */
export function viewportLabel(tv: ThreadView): string {
	const p = PRESETS[tv.viewport];
	if (tv.viewport === "fill") return tv.zoom === 1 ? "Fits the panel" : `Fits the panel, ${Math.round(tv.zoom * 100)}%`;
	const z = sizeOf(tv);
	return `${p ? `${p.label} ` : ""}${z.width}×${z.height}${tv.rotated ? ", on its side" : ""}`;
}

/** Sets a thread's viewport or color scheme, on its tabs awake too. */
export function emulate(tv: ThreadView, o: { viewport?: string; scheme?: Scheme; zoom?: number; rotated?: boolean }) {
	if (o.zoom !== undefined) tv.zoom = Math.max(ZOOMS[0]!, Math.min(ZOOMS[ZOOMS.length - 1]!, o.zoom));
	if (o.rotated !== undefined) tv.rotated = o.rotated;
	if (o.viewport !== undefined) {
		const v = o.viewport.toLowerCase().replace("×", "x");
		if (v !== "fill" && !PRESETS[v] && !/^\d{2,4}x\d{2,4}$/.test(v)) throw new PageError(`No viewport ${o.viewport}: fill, ${Object.keys(PRESETS).join(", ")}, or WIDTHxHEIGHT.`);
		if (v !== tv.viewport && o.rotated === undefined) tv.rotated = false;
		tv.viewport = v;
	}
	if (o.scheme !== undefined) tv.scheme = o.scheme;
	persist();
	bump();
	return serial(tv, async () => {
		const cdp = live(tv);
		if (cdp) for (const t of tv.tabs) if (t.session) await applyScheme(cdp, t, tv.scheme).catch(() => {});
		// A page in the window is laid out at the viewport's size where it's shown (pageWidth): its zoom is its own.
		for (const t of tv.tabs) {
			if (!t.native) continue;
			await t.native.zoom(tv.viewport === "fill" ? tv.zoom : 1).catch(() => {});
			await applyNativeScheme(t, tv.scheme);
		}
		await resize(tv);
	});
}

/** The page's size brought to what the thread's is now, and the picture's with it. */
async function resize(tv: ThreadView) {
	const t = activeTab(tv);
	// A page in the window that fills the panel is the size the window says.
	const z = t?.native && tv.viewport === "fill" && t.laid ? { ...t.laid, dpr: tv.size.dpr } : sizeOf(tv);
	const same = z.width === tv.size.width && z.height === tv.size.height && z.dpr === tv.size.dpr;
	tv.size = z;
	const cdp = live(tv);
	if (!cdp) return;
	if (!same) for (const t of tv.tabs) if (t.session) await applySize(cdp, t, z).catch(() => {});
	if (!same && tv.cast) {
		// The screencast is of a size: again, at the new one.
		await cdp.send("Page.stopScreencast", {}, tv.cast).catch(() => {});
		tv.cast = "";
	}
	await recast(tv);
}

// ---- the picture ----

export const fromBase64: (s: string) => Uint8Array =
	typeof (Uint8Array as any).fromBase64 === "function"
		? (s) => (Uint8Array as any).fromBase64(s)
		: (s) => {
				const bin = atob(s);
				const out = new Uint8Array(bin.length);
				for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
				return out;
			};

/** A JPEG's width and height, from its frame header. */
export function jpegSize(b: Uint8Array): { width: number; height: number } | null {
	let i = 2;
	while (i + 9 < b.length) {
		if (b[i] !== 0xff) return null;
		const marker = b[i + 1]!;
		if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
			return { height: (b[i + 5]! << 8) | b[i + 6]!, width: (b[i + 7]! << 8) | b[i + 8]! };
		}
		i += 2 + ((b[i + 2]! << 8) | b[i + 3]!);
	}
	return null;
}

/** The least time between two frames, in milliseconds. */
const FRAME_EVERY = 33;

/** What the pictures cost so far: frames drawn, their bytes, and the time they took. */
export const drawn = { frames: 0, bytes: 0, ms: 0 };

/** A screencast's frame, put in the picture of the thread it's cast for. */
function frame(session: string, data: string) {
	const tv = allViews().find((v) => v.cast === session && session !== "");
	if (!tv || !data) return;
	const began = performance.now();
	try {
		const bytes = fromBase64(data);
		filming.frame(tv, activeTab(tv), bytes);
		const z = jpegSize(bytes);
		if (!z || !tv.fb) return;
		if (z.width !== tv.fbW || z.height !== tv.fbH) {
			tv.fb.resize(z.width, z.height);
			tv.fbW = z.width;
			tv.fbH = z.height;
		}
		tv.fb.put(0, 0, z.width, z.height, bytes, "jpeg");
		tv.lastFrame = bytes;
		drawn.frames++;
		drawn.bytes += bytes.length;
		drawn.ms += performance.now() - began;
	} catch (e) {
		console.warn(`a frame: ${message(e)}`);
	}
}

function closeFb(tv: ThreadView) {
	const fb = tv.fb;
	if (!fb) return;
	tv.fb = null;
	tv.shown = false;
	tv.lastFrame = null;
	try {
		fb.close();
	} catch {
		// closed already
	}
}

/** How many pictures are open at once: Swarm's limit of a plugin's framebuffers. */
const MAX_PICTURES = 4;

/** The thread's picture, opened as its panel first draws it: four at once, the one longest unseen making room; 0 when all four are on screen. */
export function picture(tv: ThreadView): number {
	if (tv.fb) return tv.fb.id;
	const open = allViews().filter((v) => v.fb);
	if (open.length >= MAX_PICTURES) {
		// Room made by one no window draws; with every one on screen, this panel waits its turn.
		const out = open.filter((v) => !v.shown).sort((a, b) => a.hiddenAt - b.hiddenAt)[0];
		if (!out) return 0;
		closeFb(out);
	}
	const z = sizeOf(tv);
	tv.fbW = Math.round(z.width * z.dpr);
	tv.fbH = Math.round(z.height * z.dpr);
	tv.hiddenAt = Date.now();
	tv.fb = framebuffer.open({
		width: tv.fbW,
		height: tv.fbH,
		title: "Browser",
		onInput: (e) => input(tv, e),
		onClose: () => {
			if (tv.fb) {
				tv.fb = null;
				tv.shown = false;
				void serial(tv, () => recast(tv));
			}
		},
	});
	return tv.fb.id;
}

/**
 * Casts the active tab into the picture while a window draws it, and
 * nothing while none does: the tab woken, the cast of another stopped.
 */
export async function recast(tv: ThreadView) {
	const t = activeTab(tv);
	// Watched in a window, or recorded.
	const watched = (tv.shown && tv.fb !== null) || filming.on(tv);
	if (watched && t && !t.target && !t.failed) await wake(t);
	const cdp = live(tv);
	if (t?.native) {
		// The window has the page: a picture of it is taken for a window that doesn't, while one draws it.
		if (tv.cast) await cdp?.send("Page.stopScreencast", {}, tv.cast).catch(() => {});
		tv.cast = "";
		if (watched) void everyWindow(() => castNative(tv));
		return;
	}
	const want = watched && t?.session ? t.session : "";
	if (tv.cast && tv.cast !== want) {
		await cdp?.send("Page.stopScreencast", {}, tv.cast).catch(() => {});
		tv.cast = "";
	}
	if (!want || !cdp || tv.cast === want) return;
	// A page between two documents (a load that just began) takes no cast yet: a moment later it does.
	for (let tries = 0; ; tries++) {
		try {
			tv.cast = want;
			await cdp.send("Page.startScreencast", { format: "jpeg", quality: 80, maxWidth: Math.round(tv.size.width * tv.size.dpr), maxHeight: Math.round(tv.size.height * tv.size.dpr), everyNthFrame: 1 }, want);
			return;
		} catch (e) {
			tv.cast = "";
			if (tries >= 8 || !/Not attached to an active page/i.test(message(e))) throw e;
			await new Promise((r) => setTimeout(r, 120));
			if (!((tv.shown && tv.fb !== null) || filming.on(tv)) || activeTab(tv)?.session !== want) return;
		}
	}
}

/** Casts, or stops casting, a thread's page as what watches it changed. */
export const recastNow = (tv: ThreadView) => void serial(tv, () => recast(tv));

/** Has what the panel shows tried again: after a download, or a setting that changes which Chromium runs. */
export function retry() {
	state.error = "";
	state.missing = false;
	for (const tv of threads.values()) {
		tv.error = "";
		for (const t of tv.tabs) t.failed = t.target ? t.failed : "";
		if (tv.shown) void serial(tv, () => recast(tv));
	}
	bump();
}

// ---- the window's input ----

/** How high the preview above the composer is, in points. */
export const PREVIEW = 200;

/** How long after an agent's action it's taken to be on the page still. */
export const DRIVING = 4000;
/** How long the user's hold on a page lasts with nothing done to it. */
export const CONTROL = 120_000;

/** Whether the agent is on a tab now. */
export const driving = (t: Tab) => Date.now() - t.agentAt < DRIVING;

/** Whether the user is marking a page now (marks.ts): the agent keeps off it until they're done, or leave it be two minutes. */
export const marking = (t: Tab | null) => !!t?.marks && Date.now() - t.marks.used < CONTROL;

/** Whether the user holds the thread's pages, the agent waiting: until they hand them back, or leave them be two minutes; and while they mark one. */
export function userHolds(tv: ThreadView): boolean {
	if (marking(activeTab(tv))) return true;
	if (tv.control && Date.now() - tv.controlAt > CONTROL) tv.control = false;
	return tv.control;
}

/** The user takes the thread's pages from the agent, or hands them back. */
export function setControl(tv: ThreadView, on: boolean) {
	tv.control = on;
	tv.controlAt = Date.now();
	bump();
	// The pill goes by itself as the hold lapses.
	if (on) setTimeout(bump, CONTROL + 500);
}

const modifiers = (e: { alt: boolean; ctrl: boolean; meta: boolean; shift: boolean }) => (e.alt ? 1 : 0) | (e.ctrl ? 2 : 0) | (e.meta ? 4 : 0) | (e.shift ? 8 : 0);

function input(tv: ThreadView, e: FramebufferInput) {
	if (e.type === "shown") {
		tv.shown = e.shown;
		if (!e.shown) tv.hiddenAt = Date.now();
		bump();
		void serial(tv, () => recast(tv));
		return;
	}
	if (e.type === "clipboard") {
		tv.paste = e.text;
		return;
	}
	if (e.type === "theme") {
		// The window's theme turned: the pages left to the system's scheme turn with it.
		if (e.dark === windowDark) return;
		windowDark = e.dark;
		for (const v of allViews()) {
			if (v.scheme !== "system") continue;
			const cdp = live(v);
			if (cdp) for (const t of v.tabs) if (t.session) void applyScheme(cdp, t, v.scheme).catch(() => {});
		}
		return;
	}
	if (e.type === "size") {
		const place = { width: e.width / e.scale, height: e.height / e.scale, scale: e.scale };
		// The preview above the composer is no place to fit a page to: it's drawn there small, at the size it has.
		if (place.width < 120 || place.height < PREVIEW + 40) return;
		tv.place = place;
		// A window being dragged to size says so many times: the page is sized where it ends.
		if (tv.sizing) clearTimeout(tv.sizing);
		tv.sizing = setTimeout(() => {
			tv.sizing = null;
			void serial(tv, () => resize(tv));
		}, 120);
		return;
	}
	const t = activeTab(tv);
	if (t?.native) return nativeInput(tv, t, t.native, e);
	const cdp = live(tv);
	if (!t?.session || !cdp || t.dialog) return;
	t.used = Date.now();
	// By the framebuffer's size the point was placed on, which a resize just made may be newer than.
	const placed = e.type === "pointer" && e.width > 0 ? e.width : tv.fbW;
	const k = placed > 0 ? tv.size.width / placed : 1;
	const where = e.type === "pointer" ? { x: Math.round(e.x * k * 100) / 100, y: Math.round(e.y * k * 100) / 100 } : { x: 0, y: 0 };
	// The agent is on the page: the user's presses and keys wait until they take it, so the two don't act at once.
	const acts = e.type === "key" || (e.type === "pointer" && !e.wheel && (e.buttons !== 0 || tv.buttons !== 0));
	if (acts && !tv.control && !t.marks && driving(t)) {
		tv.buttons = 0;
		return;
	}
	if (acts && tv.control) tv.controlAt = Date.now();
	const go = (method: string, params: object) => void cdp.send(method, params, t.session).catch(() => {});
	if (e.type === "key") {
		// Find on page is the panel's, as a browser's is its own.
		if (t.marks) {
			// The page's marks take Escape and undo; the rest are for no page meanwhile.
			if (e.key === "Escape" || ((e.ctrl || e.meta) && e.key.toLowerCase() === "z")) go("Input.dispatchKeyEvent", keyEvent(e, process.platform));
			return;
		}
		if ((e.ctrl || e.meta) && !e.alt && !e.shift && e.key.toLowerCase() === "f") {
			if (e.down) openFind(tv.thread);
			return;
		}
		// A paste pastes the user's clipboard, which the window told just before its key: typed in as text.
		if ((e.ctrl || e.meta) && !e.alt && e.key.toLowerCase() === "v" && tv.paste !== null) {
			if (!e.down) tv.paste = null;
			else go("Input.insertText", { text: tv.paste });
			return;
		}
		go("Input.dispatchKeyEvent", keyEvent(e, process.platform));
		return;
	}
	const at = { ...where, modifiers: modifiers(e) };
	if (e.wheel) {
		go("Input.dispatchMouseEvent", { type: "mouseWheel", ...at, deltaX: e.wheel.dx * NOTCH, deltaY: e.wheel.dy * NOTCH, buttons: e.buttons });
		return;
	}
	const changed = tv.buttons ^ e.buttons;
	tv.buttons = e.buttons;
	if (!changed) {
		go("Input.dispatchMouseEvent", { type: "mouseMoved", ...at, button: e.buttons & 1 ? "left" : "none", buttons: e.buttons });
		return;
	}
	for (const [bit, button] of [[1, "left"], [2, "right"], [4, "middle"]] as const) {
		if (!(changed & bit)) continue;
		if (e.buttons & bit) {
			const now = Date.now();
			const again = bit === 1 && now - tv.click.at < 400 && Math.abs(at.x - tv.click.x) < 5 && Math.abs(at.y - tv.click.y) < 5;
			tv.click = { at: now, x: at.x, y: at.y, count: again ? Math.min(3, tv.click.count + 1) : 1 };
			go("Input.dispatchMouseEvent", { type: "mousePressed", ...at, button, buttons: e.buttons, clickCount: tv.click.count });
			filming.press(tv, t, at.x, at.y);
		} else {
			go("Input.dispatchMouseEvent", { type: "mouseReleased", ...at, button, buttons: e.buttons, clickCount: tv.click.count || 1 });
			if (bit === 1 && !t.marks) readClipboard(tv, t);
		}
	}
}

// ---- what runs by itself ----

/** Lets go of what nobody uses: pictures no window draws, tabs asleep after idle, Chromium with none awake. */
export async function sweep(now = Date.now()) {
	for (const tv of allViews()) {
		if (tv.fb && !tv.shown && now - tv.hiddenAt > timing.hidden) closeFb(tv);
		for (const t of tv.tabs) {
			const watched = (tv.shown || t.shown || filming.on(tv)) && tv.active === t.id;
			if (t.target && !watched && now - t.used > timing.idle) await sleep(t);
		}
	}
	for (const e of [...engines.values()]) {
		const awake = allViews().some((tv) => engineOf(tv) === e && tv.tabs.some((t) => (t.target && !t.native) || t.waking));
		if (awake) e.lastAwake = now;
		else if (e.running && !e.starting && now - e.lastAwake > timing.linger) void stopEngine(e);
	}
}

/** As the plugin stops: Chromium with it. */
export function shutdown(): Promise<void> {
	if (saving) flush();
	for (const tv of threads.values()) {
		if (tv.sizing) clearTimeout(tv.sizing);
		if (tv.clipping) clearTimeout(tv.clipping);
		filming.drop(tv);
	}
	return stopBrowser();
}

let ran = { chromePath: settings.get("chromePath"), sandbox: settings.get("sandbox") };
settings.onChange(() => {
	const now = { chromePath: settings.get("chromePath"), sandbox: settings.get("sandbox") };
	if (now.chromePath === ran.chromePath && now.sandbox === ran.sandbox) return;
	ran = now;
	// Another Chromium, or its sandbox: the tabs shown start it as set.
	void stopBrowser();
	retry();
});
