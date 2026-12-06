// What's done to a page: its outline read, an element found by its ref,
// a CSS selector or a point, and clicked, typed into, hovered, chosen
// from, scrolled, dragged, given files; a script run in it; a condition
// waited for; a picture of it taken.
import { process } from "swarm";
import { filming, fromBase64, PageError, send as sendPage, threadView, wake, type Tab } from "./browser";
import { CdpError } from "./cdp";
import { keyEvent, parseKey } from "./keys";
import * as native from "./native";
import { outline, type AXNode } from "./snapshot";

/** A dialog opened on the page while a command was under way: the page holds until it's answered, and so would the command. */
export class DialogOpened extends Error {}

/**
 * A command to the page, awake: its answer, or DialogOpened as a
 * script's dialog opens meanwhile (a click's confirm, a script's
 * alert), since Chromium answers nothing more until it's closed.
 */
async function send<T = any>(tab: Tab, method: string, params: object = {}, timeout?: number): Promise<T> {
	type Got = { value: T } | { error: unknown };
	const got: Promise<Got> = sendPage<T>(tab, method, params, timeout).then(
		(value) => ({ value }),
		(error) => ({ error }),
	);
	for (;;) {
		const r = await Promise.race([got, new Promise<null>((done) => setTimeout(() => done(null), 40))]);
		if (r) {
			if ("error" in r) throw r.error;
			return r.value;
		}
		if (tab.dialog && tab.dialog.kind !== "file" && tab.dialog.kind !== "auth") throw new DialogOpened();
	}
}

/** Whether the tab's page, woken, is in the user's window: the native engine acts on it then. */
async function inWindow(tab: Tab): Promise<boolean> {
	await wake(tab);
	return tab.native !== null;
}

/** What to act on: an element by its ref of the last snapshot or a CSS selector, or a point of the page's viewport. */
export type Target = { ref?: string; selector?: string; x?: number; y?: number };

const named = (t: Target) => (t.ref ? `ref ${t.ref}` : t.selector ? `selector ${t.selector}` : `${t.x},${t.y}`);

type FrameTree = { frame: { id: string; url: string }; childFrames?: FrameTree[] };

/** The frames under a page's main one, depth first, a few at most. */
function frames(tree: FrameTree, out: { id: string; url: string }[] = []): { id: string; url: string }[] {
	for (const c of tree.childFrames ?? []) {
		if (out.length >= 12) break;
		out.push(c.frame);
		frames(c, out);
	}
	return out;
}

/**
 * The page's outline, each element with a ref; of one element only when
 * asked. Its frames follow, each under its address, their refs going
 * on from the page's; another site's frame is another process's, and
 * is only named.
 */
export async function snapshot(tab: Tab, only?: Target): Promise<{ text: string; cut: boolean }> {
	if (await inWindow(tab)) return native.snapshot(tab, only);
	const { nodes } = await send<{ nodes: AXNode[] }>(tab, "Accessibility.getFullAXTree", {});
	let at: number | undefined;
	if (only?.ref || only?.selector) {
		const objectId = await resolve(tab, only);
		const d = await send<{ node: { backendNodeId: number } }>(tab, "DOM.describeNode", { objectId });
		at = d.node.backendNodeId;
	}
	const s = outline(nodes ?? [], { only: at });
	const refs = s.refs;
	const parts = [s.text];
	let cut = s.cut;
	let room = 20_000 - s.text.length;
	if (at === undefined && !cut) {
		const { frameTree } = await send<{ frameTree: FrameTree }>(tab, "Page.getFrameTree", {});
		for (const f of frames(frameTree)) {
			if (room < 200) {
				cut = true;
				break;
			}
			const head = `- iframe ${f.url || "about:blank"}`;
			try {
				const sub = await send<{ nodes: AXNode[] }>(tab, "Accessibility.getFullAXTree", { frameId: f.id });
				const o = outline(sub.nodes ?? [], { from: refs.size, indent: 1, limit: room });
				for (const [ref, id] of o.refs) refs.set(ref, id);
				if (o.text) parts.push(`${head}:\n${o.text}`);
				cut ||= o.cut;
				room -= o.text.length + head.length;
			} catch (e) {
				if (e instanceof DialogOpened) throw e;
				parts.push(`${head} (another site's frame: not read)`);
			}
		}
	}
	tab.refs = refs;
	return { text: parts.filter(Boolean).join("\n"), cut };
}

/** An element as Chromium's object: by its ref, or the first its selector matches. */
async function resolve(tab: Tab, t: Target): Promise<string> {
	if (t.ref) {
		const id = tab.refs.get(t.ref.replace(/^aria-ref=/, ""));
		if (!id) throw new PageError(`No element ${t.ref} in this tab's last snapshot: take a new one (refs end with each snapshot and each page).`);
		try {
			const r = await send<{ object: { objectId: string } }>(tab, "DOM.resolveNode", { backendNodeId: id });
			return r.object.objectId;
		} catch (e) {
			if (e instanceof CdpError) throw new PageError(`Element ${t.ref} is no longer on the page: take a new snapshot.`);
			throw e;
		}
	}
	if (t.selector) {
		const r = await send<{ result: { objectId?: string; subtype?: string }; exceptionDetails?: unknown }>(tab, "Runtime.evaluate", { expression: `document.querySelector(${JSON.stringify(t.selector)})` });
		if (r.exceptionDetails) throw new PageError(`${t.selector} isn't a CSS selector the page takes.`);
		if (!r.result.objectId) throw new PageError(`Nothing on the page matches ${t.selector}.`);
		return r.result.objectId;
	}
	throw new PageError("Name what to act on: a ref from browser_snapshot, a CSS selector, or x and y.");
}

/** Where to press: the middle of the element, scrolled into view, or the point given. */
async function point(tab: Tab, t: Target): Promise<{ x: number; y: number }> {
	if (!t.ref && !t.selector) {
		if (typeof t.x !== "number" || typeof t.y !== "number") throw new PageError("Name what to act on: a ref from browser_snapshot, a CSS selector, or x and y together.");
		return { x: t.x, y: t.y };
	}
	const objectId = await resolve(tab, t);
	await send(tab, "DOM.scrollIntoViewIfNeeded", { objectId }).catch(() => {});
	let quads: number[][] = [];
	try {
		quads = (await send<{ quads: number[][] }>(tab, "DOM.getContentQuads", { objectId })).quads ?? [];
	} catch {
		// no box at all
	}
	const q = quads.find((q) => q.length === 8);
	if (!q) throw new PageError(`The element (${named(t)}) isn't shown on the page: it has no box to press.`);
	return { x: Math.round((q[0]! + q[2]! + q[4]! + q[6]!) / 4), y: Math.round((q[1]! + q[3]! + q[5]! + q[7]!) / 4) };
}

const mouse = (tab: Tab, type: string, p: { x: number; y: number }, more: object = {}) => send(tab, "Input.dispatchMouseEvent", { type, x: p.x, y: p.y, ...more });

export async function click(tab: Tab, t: Target, o: { button?: "left" | "right" | "middle"; count?: number } = {}) {
	if (await inWindow(tab)) return native.click(tab, t, o);
	const p = await point(tab, t);
	filming.press(threadView(tab.thread), tab, p.x, p.y);
	const button = o.button ?? "left";
	const buttons = button === "left" ? 1 : button === "right" ? 2 : 4;
	await mouse(tab, "mouseMoved", p);
	for (let n = 1; n <= Math.max(1, Math.min(3, o.count ?? 1)); n++) {
		await mouse(tab, "mousePressed", p, { button, buttons, clickCount: n });
		await mouse(tab, "mouseReleased", p, { button, buttons: 0, clickCount: n });
	}
	return p;
}

export async function hover(tab: Tab, t: Target) {
	if (await inWindow(tab)) return native.hover(tab, t);
	const p = await point(tab, t);
	await mouse(tab, "mouseMoved", p);
	return p;
}

/** Types text where the focus is, or into the element named, in place of what it had with clear. */
export async function type(tab: Tab, t: Target | null, text: string, clear = false) {
	if (await inWindow(tab)) return native.type(tab, t, text, clear);
	if (t) {
		const objectId = await resolve(tab, t);
		await send(tab, "DOM.scrollIntoViewIfNeeded", { objectId }).catch(() => {});
		try {
			await send(tab, "DOM.focus", { objectId });
		} catch {
			await click(tab, t); // what takes no focus itself: a click finds what does
		}
	}
	if (clear) {
		await send(tab, "Runtime.evaluate", {
			expression: `(() => { const e = document.activeElement; if (!e) return; if (typeof e.select === "function") e.select(); else { const s = getSelection(); s.removeAllRanges(); const r = document.createRange(); r.selectNodeContents(e); s.addRange(r); } })()`,
		});
		if (!text) await key(tab, "Delete");
	}
	if (text) await send(tab, "Input.insertText", { text });
}

/** Presses a key, with its modifiers: "Enter", "Control+A". */
export async function key(tab: Tab, combo: string) {
	if (await inWindow(tab)) return native.key(tab, combo);
	const k = parseKey(combo);
	if (!k) throw new PageError(`No key ${combo}: a character, or Enter, Tab, Escape, Backspace, Delete, Space, the arrows, Home, End, PageUp, PageDown, F1 to F12, with Control+, Shift+, Alt+ or Meta+ before it.`);
	const e = { ...k, code: "", shift: !!k.shift, ctrl: !!k.ctrl, alt: !!k.alt, meta: !!k.meta };
	await send(tab, "Input.dispatchKeyEvent", keyEvent({ ...e, down: true }, process.platform));
	await send(tab, "Input.dispatchKeyEvent", keyEvent({ ...e, down: false }, process.platform));
}

/** Chooses options of a select by their value or label: what's chosen now. */
export async function select(tab: Tab, t: Target, values: string[]): Promise<string[]> {
	if (await inWindow(tab)) return native.select(tab, t, values);
	const objectId = await resolve(tab, t);
	const r = await send<{ result: { value?: { error?: string; chosen?: string[] } } }>(tab, "Runtime.callFunctionOn", {
		objectId,
		returnByValue: true,
		arguments: [{ value: values }],
		functionDeclaration: `function (values) {
			if (!(this instanceof HTMLSelectElement)) return { error: "not a select" };
			const want = new Set(values);
			const found = [...this.options].filter((o) => want.has(o.value) || want.has(o.label) || want.has(o.text.trim()));
			if (!found.length) return { error: "no option " + values.join(", ") + ": it has " + [...this.options].map((o) => o.label).join(", ") };
			for (const o of this.options) o.selected = this.multiple ? found.includes(o) : o === found[0];
			this.dispatchEvent(new Event("input", { bubbles: true }));
			this.dispatchEvent(new Event("change", { bubbles: true }));
			return { chosen: [...this.selectedOptions].map((o) => o.label) };
		}`,
	});
	const v = r.result.value;
	if (v?.error === "not a select") throw new PageError(`The element (${named(t)}) isn't a <select>: for a custom dropdown, click it open, then click the option.`);
	if (v?.error) throw new PageError(`It has ${v.error}.`.replace("It has no option", "There's no option"));
	return v?.chosen ?? [];
}

/** Turns the wheel over the element, or the middle of the page: positive dy scrolls down. */
export async function scroll(tab: Tab, t: Target | null, dx: number, dy: number) {
	if (await inWindow(tab)) return native.scroll(tab, t, dx, dy);
	const z = threadView(tab.thread).size;
	const p = t ? await point(tab, t) : { x: Math.round(z.width / 2), y: Math.round(z.height / 2) };
	await mouse(tab, "mouseWheel", p, { deltaX: dx, deltaY: dy });
}

export async function drag(tab: Tab, from: Target, to: Target) {
	if (await inWindow(tab)) return native.drag(tab, from, to);
	const a = await point(tab, from);
	await mouse(tab, "mouseMoved", a);
	await mouse(tab, "mousePressed", a, { button: "left", buttons: 1, clickCount: 1 });
	const b = await point(tab, to);
	for (let i = 1; i <= 8; i++) await mouse(tab, "mouseMoved", { x: Math.round(a.x + ((b.x - a.x) * i) / 8), y: Math.round(a.y + ((b.y - a.y) * i) / 8) }, { button: "left", buttons: 1 });
	await mouse(tab, "mouseReleased", b, { button: "left", buttons: 0, clickCount: 1 });
}

/** Gives a file input its files, by their paths on this computer. */
export async function upload(tab: Tab, t: Target, paths: string[]) {
	if (await inWindow(tab)) return native.upload(tab, t, paths);
	const objectId = await resolve(tab, t);
	try {
		await send(tab, "DOM.setFileInputFiles", { objectId, files: paths });
	} catch (e) {
		if (e instanceof CdpError) throw new PageError(`Couldn't give the element (${named(t)}) files: ${e.message} (it takes an <input type=file>, and absolute paths)`);
		throw e;
	}
}

/** Runs a script in the page: what it gives, as JSON, 64 KB at most. */
export async function evaluate(tab: Tab, expression: string): Promise<string> {
	if (await inWindow(tab)) return native.evaluate(tab, expression);
	const r = await send<{ result: { value?: unknown; type: string; description?: string }; exceptionDetails?: { text?: string; exception?: { description?: string } } }>(
		tab,
		"Runtime.evaluate",
		{ expression, awaitPromise: true, returnByValue: true, userGesture: true, timeout: 20_000, replMode: true },
		30_000,
	);
	if (r.exceptionDetails) throw new PageError(`The script threw: ${r.exceptionDetails.exception?.description ?? r.exceptionDetails.text ?? "an error"}`);
	const v = r.result.value;
	let out = v === undefined ? (r.result.type === "undefined" ? "undefined" : (r.result.description ?? r.result.type)) : JSON.stringify(v, null, 2);
	if (out.length > 65_536) out = out.slice(0, 65_536) + "\n… (cut at 64 KB: ask for less)";
	return out;
}

export type Wait = { text?: string; selector?: string; url?: string; gone?: boolean; timeout?: number };

/** Waits until the page says text, has what a selector matches and is at an address containing url, all that are given; or, with gone, until it doesn't. */
export async function waitFor(tab: Tab, w: Wait): Promise<number> {
	if (!w.text && !w.selector && !w.url) throw new PageError("Say what to wait for: text, selector or url.");
	if (await inWindow(tab)) return native.waitFor(tab, w);
	const test = `(() => {
		const w = ${JSON.stringify({ text: w.text ?? "", selector: w.selector ?? "", url: w.url ?? "" })};
		const ok = (!w.text || (document.body?.innerText ?? "").includes(w.text)) && (!w.selector || !!document.querySelector(w.selector)) && (!w.url || location.href.includes(w.url));
		return ok;
	})()`;
	const limit = Math.max(100, Math.min(120_000, w.timeout ?? 15_000));
	const began = Date.now();
	for (;;) {
		const r = await send<{ result: { value?: boolean }; exceptionDetails?: unknown }>(tab, "Runtime.evaluate", { expression: test, returnByValue: true });
		if (r.exceptionDetails) throw new PageError(`${w.selector} isn't a CSS selector the page takes.`);
		if (!!r.result.value !== !!w.gone) return Date.now() - began;
		if (Date.now() - began > limit) throw new PageError(`Still ${w.gone ? "there" : "not there"} after ${Math.round(limit / 1000)} s.`);
		await new Promise((r) => setTimeout(r, 150));
	}
}

/** A PNG of what the page shows, or of all of it, a pixel to each of the page's (the ones x and y count in). */
export async function screenshot(tab: Tab, full = false): Promise<Uint8Array> {
	if (await inWindow(tab)) return native.screenshot(tab, full);
	const z = threadView(tab.thread).size;
	let clip = { x: 0, y: 0, width: z.width, height: z.height, scale: 1 / z.dpr };
	if (full) {
		const m = await send<{ cssContentSize: { width: number; height: number } }>(tab, "Page.getLayoutMetrics", {});
		clip = { ...clip, width: Math.ceil(m.cssContentSize.width), height: Math.min(Math.ceil(m.cssContentSize.height), 12_000) };
	}
	const r = await send<{ data: string }>(tab, "Page.captureScreenshot", { format: "png", clip, captureBeyondViewport: full }, 60_000);
	return fromBase64(r.data);
}

/** Finds text on the page, as a browser's find does: the next place it's at (or the one before) selected and brought into view, and how many places have it. */
export async function find(tab: Tab, text: string, back = false): Promise<number> {
	if (await inWindow(tab)) return native.find(tab, text, back);
	if (!text) return 0;
	const r = await send<{ result: { value?: number } }>(tab, "Runtime.evaluate", {
		expression: `(() => {
			const q = ${JSON.stringify(text)};
			const hay = (document.body ? document.body.innerText : "").toLowerCase();
			let n = 0;
			for (let i = hay.indexOf(q.toLowerCase()); i >= 0; i = hay.indexOf(q.toLowerCase(), i + q.length)) n++;
			if (n) window.find(q, false, ${back}, true, false, true, false);
			return n;
		})()`,
		returnByValue: true,
		userGesture: true,
	});
	return r.result.value ?? 0;
}
