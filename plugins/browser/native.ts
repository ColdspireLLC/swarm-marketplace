// What's done to a page in the user's window: page.ts's actions, with
// scripts in the page (dom.ts) where Chromium has its DevTools, and the
// window's input, which the page takes as the user's own (trusted
// events, a real pointer and keyboard), where Chromium has Input.*.
import { fs, process, type OpenWebview, type WebviewInput } from "swarm";
import { ARM_CHOOSER, bump, CHOOSER_OPENED, CHOSEN, choosing, filming, pageMods, PageError, threadView, wake, type Log, type Tab } from "./browser";
import { BASE, baseDir } from "./chromium";
import * as dom from "./dom";
import { parseKey } from "./keys";
import { DialogOpened, type Target, type Wait } from "./page";
import { outline, type AXNode } from "./snapshot";

const named = (t: Target) => (t.ref ? `ref ${t.ref}` : t.selector ? `selector ${t.selector}` : `${t.x},${t.y}`);

/** The tab's page in the window, awake. */
async function pageOf(t: Tab): Promise<OpenWebview> {
	await wake(t);
	if (!t.native) throw new PageError("This tab's page left the window: act on it again.");
	return t.native;
}

/**
 * What the page answers, or DialogOpened as a script's dialog opens
 * meanwhile: the page runs nothing more until it's answered.
 */
async function guard<T>(t: Tab, p: Promise<T>): Promise<T> {
	type Got = { value: T } | { error: unknown };
	const got: Promise<Got> = p.then(
		(value) => ({ value }),
		(error) => ({ error }),
	);
	for (;;) {
		const r = await Promise.race([got, new Promise<null>((done) => setTimeout(() => done(null), 40))]);
		if (r) {
			if ("error" in r) throw r.error;
			return r.value;
		}
		if (t.dialog && t.dialog.kind !== "auth" && t.dialog.kind !== "file") throw new DialogOpened();
	}
}

const run = async <T>(t: Tab, script: string): Promise<T> => guard(t, (await pageOf(t)).eval<T>(script));
const give = async (t: Tab, events: WebviewInput[]) => guard(t, (await pageOf(t)).input(events));

/**
 * Presses or keys of the agent's that may open a file chooser: one that
 * does is held in the page, and waits on the agent as a dialog, as
 * Chromium's does.
 */
async function pressing(t: Tab, events: WebviewInput[]) {
	await run(t, ARM_CHOOSER).catch(() => {});
	await give(t, events);
	const opened = await run<{ multiple: boolean } | null>(t, CHOOSER_OPENED).catch(() => null);
	if (!opened) return;
	t.dialog = { kind: "file", message: opened.multiple ? "The page asks for files." : "The page asks for a file.", value: "", multiple: opened.multiple };
	bump();
}

choosing.give = (t, paths) => upload(t, { selector: CHOSEN }, paths);

/** An element as the page's scripts find it: its id of the last snapshot, or a selector. */
function which(tab: Tab, t: Target): { id: number | null; selector: string | null } {
	if (t.ref) {
		const id = tab.refs.get(t.ref.replace(/^aria-ref=/, ""));
		if (!id) throw new PageError(`No element ${t.ref} in this tab's last snapshot: take a new one (refs end with each snapshot and each page).`);
		return { id, selector: null };
	}
	if (t.selector) return { id: null, selector: t.selector };
	throw new PageError("Name what to act on: a ref from browser_snapshot, a CSS selector, or x and y.");
}

type Failed = { error: "gone" | "hidden" | "selector" | "nothing" | string };
const failed = (v: unknown): v is Failed => !!v && typeof v === "object" && typeof (v as Failed).error === "string";

/** An error of the page's scripts, as the agent reads it. */
function said(t: Target, f: Failed): PageError {
	switch (f.error) {
		case "gone":
			return new PageError(`Element ${t.ref} is no longer on the page: take a new snapshot.`);
		case "hidden":
			return new PageError(`The element (${named(t)}) isn't shown on the page: it has no box to press.`);
		case "selector":
			return new PageError(`${t.selector} isn't a CSS selector the page takes.`);
		case "nothing":
			return new PageError(`Nothing on the page matches ${t.selector}.`);
		default:
			return new PageError(`The element (${named(t)}): ${f.error}`);
	}
}

export async function snapshot(tab: Tab, only?: Target): Promise<{ text: string; cut: boolean }> {
	const at = only?.ref || only?.selector ? which(tab, only) : null;
	const r = await run<{ nodes: AXNode[]; root?: number } | Failed>(tab, dom.SNAPSHOT(at ? (at.id ?? at.selector!) : undefined));
	if (failed(r)) throw said(only ?? {}, r);
	const s = outline(r.nodes ?? [], { only: at ? (r.root ?? -1) : undefined });
	tab.refs = s.refs;
	return { text: s.text, cut: s.cut };
}

/** Where to press, in the window's points from the page's top-left: the element's middle, scrolled into view, or the point given. */
async function point(tab: Tab, t: Target): Promise<{ x: number; y: number }> {
	if (!t.ref && !t.selector) {
		if (typeof t.x !== "number" || typeof t.y !== "number") throw new PageError("Name what to act on: a ref from browser_snapshot, a CSS selector, or x and y together.");
		return { x: t.x, y: t.y };
	}
	const w = which(tab, t);
	const r = await run<{ x: number; y: number } | Failed>(tab, dom.POINT(w.id, w.selector));
	if (failed(r)) throw said(t, r);
	return r;
}

/** A point of the page's, in its CSS pixels, as the window's input takes it: zoomed. */
const zoomed = (tab: Tab, p: { x: number; y: number }) => ({ x: Math.round(p.x * tab.zoom * 100) / 100, y: Math.round(p.y * tab.zoom * 100) / 100 });

export async function click(tab: Tab, t: Target, o: { button?: "left" | "right" | "middle"; count?: number } = {}) {
	const p = await point(tab, t);
	filming.press(threadView(tab.thread), tab, p.x, p.y);
	const button = o.button ?? "left";
	const buttons = button === "left" ? 1 : button === "right" ? 2 : 4;
	const at = zoomed(tab, p);
	const events: WebviewInput[] = [{ type: "mouseMove", ...at }];
	for (let n = 1; n <= Math.max(1, Math.min(3, o.count ?? 1)); n++) {
		events.push({ type: "mouseDown", ...at, button, buttons, clickCount: n });
		events.push({ type: "mouseUp", ...at, button, buttons: 0, clickCount: n });
	}
	await pressing(tab, events);
	return p;
}

export async function hover(tab: Tab, t: Target) {
	const p = await point(tab, t);
	await give(tab, [{ type: "mouseMove", ...zoomed(tab, p) }]);
	return p;
}

export async function type(tab: Tab, t: Target | null, text: string, clear = false) {
	if (t) {
		const w = which(tab, t);
		const r = await run<boolean | Failed>(tab, dom.FOCUS(w.id, w.selector));
		if (failed(r)) throw said(t, r);
		// What takes no focus itself: a click finds what does.
		if (r !== true) await click(tab, t);
	}
	if (clear) {
		await run(tab, dom.CLEAR);
		if (!text) await key(tab, "Delete");
	}
	if (text) await give(tab, [{ type: "text", text }]);
}

export async function key(tab: Tab, combo: string) {
	const k = parseKey(combo);
	if (!k) throw new PageError(`No key ${combo}: a character, or Enter, Tab, Escape, Backspace, Delete, Space, the arrows, Home, End, PageUp, PageDown, F1 to F12, with Control+, Shift+, Alt+ or Meta+ before it.`);
	const mods = pageMods(k);
	const text = k.ctrl || k.meta || k.alt ? undefined : k.key.length === 1 ? k.key : k.key === "Enter" ? "\r" : undefined;
	await pressing(tab, [
		{ type: "keyDown", key: k.key, text, mods },
		{ type: "keyUp", key: k.key, mods },
	]);
}

export async function select(tab: Tab, t: Target, values: string[]): Promise<string[]> {
	const w = which(tab, t);
	const v = await run<{ error?: string; chosen?: string[] }>(tab, dom.SELECT(w.id, w.selector, values));
	if (v?.error === "not a select") throw new PageError(`The element (${named(t)}) isn't a <select>: for a custom dropdown, click it open, then click the option.`);
	if (v?.error && ["gone", "selector", "nothing"].includes(v.error)) throw said(t, v as Failed);
	if (v?.error) throw new PageError(`It has ${v.error}.`.replace("It has no option", "There's no option"));
	return v?.chosen ?? [];
}

export async function scroll(tab: Tab, t: Target | null, dx: number, dy: number) {
	const z = threadView(tab.thread).size;
	const p = t ? await point(tab, t) : { x: Math.round(z.width / 2), y: Math.round(z.height / 2) };
	await give(tab, [{ type: "wheel", ...zoomed(tab, p), deltaX: dx, deltaY: dy }]);
}

export async function drag(tab: Tab, from: Target, to: Target) {
	const a = await point(tab, from);
	await give(tab, [
		{ type: "mouseMove", ...zoomed(tab, a) },
		{ type: "mouseDown", ...zoomed(tab, a), button: "left", buttons: 1, clickCount: 1 },
	]);
	const b = await point(tab, to);
	const moves: WebviewInput[] = [];
	for (let i = 1; i <= 8; i++) moves.push({ type: "mouseMove", ...zoomed(tab, { x: a.x + ((b.x - a.x) * i) / 8, y: a.y + ((b.y - a.y) * i) / 8 }), buttons: 1 });
	moves.push({ type: "mouseUp", ...zoomed(tab, b), button: "left", buttons: 0, clickCount: 1 });
	await give(tab, moves);
}

/** The most an upload gives the page: its files go through a script of the page's. */
const UPLOAD_MAX = 32 << 20;

const toBase64: (b: Uint8Array) => string =
	typeof (Uint8Array.prototype as { toBase64?: unknown }).toBase64 === "function"
		? (b) => (b as Uint8Array & { toBase64(): string }).toBase64()
		: (b) => {
				let s = "";
				for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
				return btoa(s);
			};

/**
 * Gives a file input its files, by their paths on this computer: read
 * here (copied where the plugin reads, a moment) and handed the input
 * by a script, as a drop would, since the page is on the window's
 * computer, which may not have them.
 */
export async function upload(tab: Tab, t: Target, paths: string[]) {
	const w = which(tab, t);
	const files: { name: string; data: string }[] = [];
	let total = 0;
	await fs.mkdir(`${BASE}/uploads`);
	const dir = await baseDir();
	const slash = process.platform === "windows" ? "\\" : "/";
	try {
		for (const [i, path] of paths.entries()) {
			const name = path.split(/[\\/]/).pop() || `file${i + 1}`;
			const copy = `uploads/${Date.now()}-${i}`;
			const to = `${dir}${slash}${copy.replace("/", slash)}`;
			const r = process.platform === "windows" ? await process.run("cmd", ["/c", "copy", "/y", path, to], { timeout: 30_000 }) : await process.run("cp", ["--", path, to], { timeout: 30_000 });
			if (r.code !== 0) throw new PageError(`Couldn't read ${path}: ${(r.stderr || r.stdout).trim() || "no such file"} (it takes absolute paths on this computer).`);
			const bytes = await fs.readBytes(`${BASE}/${copy}`);
			await fs.remove(`${BASE}/${copy}`).catch(() => {});
			total += bytes.length;
			if (total > UPLOAD_MAX) throw new PageError(`Those files are past ${UPLOAD_MAX >> 20} MB together: give fewer, or smaller.`);
			files.push({ name, data: toBase64(bytes) });
		}
	} finally {
		await fs.remove(`${BASE}/uploads`).catch(() => {});
	}
	const r = await run<true | Failed>(tab, dom.FILES(w.id, w.selector, files));
	if (failed(r)) throw r.error === "not a file input" ? new PageError(`Couldn't give the element (${named(t)}) files: it takes an <input type=file>.`) : said(t, r);
}

export async function evaluate(tab: Tab, expression: string): Promise<string> {
	let v: unknown;
	try {
		v = await guard(tab, (await pageOf(tab)).eval(expression));
	} catch (e) {
		if (e instanceof DialogOpened || e instanceof PageError) throw e;
		throw new PageError(`The script threw: ${e instanceof Error ? e.message : String(e)}`);
	}
	let out = v === undefined ? "undefined" : JSON.stringify(v, null, 2);
	if (out.length > 65_536) out = out.slice(0, 65_536) + "\n… (cut at 64 KB: ask for less)";
	return out;
}

export async function waitFor(tab: Tab, w: Wait): Promise<number> {
	const test = `(() => {
		const w = ${JSON.stringify({ text: w.text ?? "", selector: w.selector ?? "", url: w.url ?? "" })};
		try {
			return (!w.text || (document.body?.innerText ?? "").includes(w.text)) && (!w.selector || !!document.querySelector(w.selector)) && (!w.url || location.href.includes(w.url));
		} catch { return { error: "selector" }; }
	})()`;
	const limit = Math.max(100, Math.min(120_000, w.timeout ?? 15_000));
	const began = Date.now();
	for (;;) {
		let r: boolean | Failed | null = null;
		try {
			r = await run<boolean | Failed>(tab, test);
		} catch (e) {
			// A page between two documents answers nothing: asked again.
			if (e instanceof DialogOpened || e instanceof PageError) throw e;
		}
		if (failed(r)) throw new PageError(`${w.selector} isn't a CSS selector the page takes.`);
		if (r !== null && !!r !== !!w.gone) return Date.now() - began;
		if (Date.now() - began > limit) throw new PageError(`Still ${w.gone ? "there" : "not there"} after ${Math.round(limit / 1000)} s.`);
		await new Promise((r) => setTimeout(r, 150));
	}
}

export async function screenshot(tab: Tab, full = false): Promise<Uint8Array> {
	return guard(tab, (await pageOf(tab)).capture(full ? { full: true } : undefined));
}

export async function find(tab: Tab, text: string, back = false): Promise<number> {
	const page = await pageOf(tab);
	if (!text) {
		await page.stopFind().catch(() => {});
		return 0;
	}
	return (await page.find(text, { backward: back, next: true })).matches;
}

/** What the page logged since it was last asked, into the tab's console. */
export async function readLogs(tab: Tab) {
	if (!tab.native) return;
	let got: Log[] = [];
	try {
		got = (await tab.native.eval<Log[]>(dom.CONSOLE_DRAIN(true))) ?? [];
	} catch {
		return; // between two documents, or a dialog's open
	}
	for (const l of got) tab.logs.push({ level: l.level, text: String(l.text ?? ""), at: Number(l.at) || Date.now() });
	if (tab.logs.length > 200) tab.logs.splice(0, tab.logs.length - 200);
}
