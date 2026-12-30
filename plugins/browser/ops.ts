// What an agent does with its thread's browser, the same from its
// tools (tools.ts) and its shell (cli.ts): each an action on the
// thread's own tabs, answered in words it reads.
import { call, settings } from "swarm";
import { pngSize, activate, activeTab, inSight, answer, bump, closeTab, DRIVING, emulate, loaded, navigate, openTab, PageError, PRESETS, profileOf, profiles, refresh, marking, threadView, userHolds, travel, viewportLabel, wake, type Scheme, type Tab, type ThreadView } from "./browser";
import { address } from "./address";
import { readLogs } from "./native";
import { letPass, marksOf, nameOf, told } from "./marks";
import * as page from "./page";
import { placeOf, reachNote } from "./reach";
import { recordingOf, startRecording, stopRecording } from "./rec";
import { servers } from "./servers";

/** What an action says, and the picture it took. */
export type Out = { text: string; image?: Uint8Array };

const engine = () => String(settings.get("searchEngine") ?? "google");

/** A tab in a line: what it's called and where it is. */
function line(tv: ThreadView, t: Tab): string {
	const state = !t.target ? (t.failed ? "failed" : "asleep") : t.loading ? "loading" : "";
	return `Tab ${t.id}${t.id === tv.active ? " (current)" : ""}: ${t.title || "Untitled"} — ${t.url || "about:blank"}${state ? ` [${state}]` : ""}`;
}

/** What stands in the way on a tab, if anything: a failed load, a dialog. */
function trouble(t: Tab): string {
	const out: string[] = [];
	if (t.failed) out.push(`${t.failed}${/ERR_CONNECTION_REFUSED/.test(t.failed) ? " (nothing listens there: is the dev server running?)" : ""}`);
	if (t.dialog?.kind === "auth") out.push(`${t.dialog.message} That sign-in is the user's alone, in their Browser panel: ask them to give it, or dismiss it with browser_dialog, accept false.`);
	else if (t.dialog?.kind === "file") out.push(`${t.dialog.message} Answer with browser_dialog: accept with the absolute paths as text, one a line, or accept false to cancel.`);
	else if (t.dialog) out.push(`A ${t.dialog.kind} dialog is open: ${JSON.stringify(t.dialog.message)}. Answer it with browser_dialog; the page waits until then.`);
	return out.join("\n");
}

const join = (...parts: (string | undefined | false)[]) => parts.filter(Boolean).join("\n");

/** The thread's tab an action is for: the one named, shown from then on, or the current one, awake. */
async function pick(thread: string, id?: string, acts = false): Promise<Tab> {
	const tv = threadView(thread);
	const t = id ? tv.tabs.find((x) => x.id === String(id)) : activeTab(tv);
	if (!t) throw new PageError(id ? `This thread has no tab ${id}: browser_status lists its tabs.` : "This thread has no browser tab yet: open a page with browser_open.");
	if (tv.active !== t.id) activate(tv, t.id);
	t.used = Date.now();
	if (!inSight(tv)) tv.unseen = true;
	if (acts) acting(t);
	const woke = !t.target;
	await wake(t);
	// A page the window opens just now has no document yet, where Chromium's navigation gives one: what's asked waits for it a while.
	if (woke && t.native) await loaded(t, 10_000);
	bump();
	return t;
}

/** The agent acts on a tab: the panel says so, and the user's own presses wait, for a moment after. */
function acting(t: Tab) {
	t.used = t.agentAt = Date.now();
	setTimeout(bump, DRIVING + 100);
}

const STILL = "Reading it still works: browser_snapshot, browser_console, browser_wait_for, and swarm browser marks in the shell.";
/** Why the agent waits. */
const held = (tv: ThreadView) =>
	marking(activeTab(tv))
		? `The user is marking what they mean on this page: don't act on it until they're done (browser_status says when). ${STILL}`
		: `The user took control of this thread's browser: don't act on it until they hand it back (browser_status says when). ${STILL}`;

/** A page here is given this computer's files: not for the agent of a thread on another, whose they aren't. */
function ownFiles(thread: string) {
	if (threadView(thread).machine) throw new PageError("A page is given files of the computer Swarm runs on, and this thread works on another: ask the user to attach the file, in their Browser panel.");
}

/** The tab, with nothing in the way of acting on its page. */
async function ready(thread: string, id?: string): Promise<Tab> {
	if (userHolds(threadView(thread))) throw new PageError(held(threadView(thread)));
	const t = await pick(thread, id, true);
	if (t.dialog) throw new PageError(trouble(t));
	await letPass(t);
	return t;
}

/** Waits out what an action set off: a moment for a load to begin, then for it to end. */
async function settle(t: Tab) {
	await new Promise((r) => setTimeout(r, 150));
	if (t.loading) await loaded(t, 10_000);
	await refresh(t);
	acting(t);
}

/** Looks for the thread's servers again, a few seconds after the last look at most: whether they changed. */
export async function lookForServers(thread: string): Promise<boolean> {
	const tv = threadView(thread);
	if (Date.now() - tv.serversAt < 4000) return false;
	tv.serversAt = Date.now();
	const place = await placeOf(thread);
	const found = await servers(place.dir, place.machine);
	const changed = JSON.stringify(found) !== JSON.stringify(tv.servers);
	tv.servers = found;
	if (changed) bump();
	return changed;
}

export async function status(thread: string): Promise<Out> {
	const tv = threadView(thread);
	await Promise.all([...tv.tabs.map(refresh), lookForServers(thread)]);
	const listening = tv.servers.length ? `Listening from this thread's folder: ${tv.servers.map((s) => `localhost:${s.port} (${s.name})`).join(", ")}.` : "";
	if (!tv.tabs.length) return { text: join("This thread has no browser tab yet: open a page with browser_open.", listening) };
	return {
		text: join(
			...tv.tabs.map((t) => join(line(tv, t), trouble(t))),
			`Viewport: ${viewportLabel(tv)}${tv.viewport === "fill" ? `, ${tv.size.width}×${tv.size.height}` : ""}. Color scheme: ${tv.scheme}.`,
			listening,
			reachNote(thread),
			profiles().length > 1 ? `Profile (its cookies and logins): ${profileOf(tv).name}. The user chooses it, in their panel.` : "",
			...tv.tabs.map((t) => (t.marks?.marks.length ? `The user has marked ${t.marks.marks.length === 1 ? "something" : `${t.marks.marks.length} things`} on tab ${t.id}: swarm browser marks, in the shell, reads what, and their notes.` : "")),
			marking(activeTab(tv)) ? "The user is marking the page: don't act on it until they're done." : userHolds(tv) ? "The user has taken control of the browser: don't act on it until they hand it back." : inSight(tv) ? "The user's Browser panel shows the current tab." : "",
		),
	};
}

export async function open(thread: string, url: string, o: { newTab?: boolean } = {}): Promise<Out> {
	const tv = threadView(thread);
	const to = address(url, engine());
	if (userHolds(tv)) throw new PageError(held(tv));
	let t = o.newTab ? null : activeTab(tv);
	if (!t) {
		t = openTab(thread, to);
		acting(t);
		if (!inSight(tv)) tv.unseen = true;
		await wake(t);
	} else {
		t = await ready(thread);
		await navigate(t, to);
	}
	const done = await loaded(t, 20_000);
	return { text: join(line(tv, t), trouble(t), reachNote(thread), !done && "It's still loading: browser_wait_for what you expect on it.") };
}

/** Shows a server's address to the user: in the tab that's on that server, else in a new one. */
export function showServer(thread: string, url: string) {
	const tv = threadView(thread);
	const t = tv.tabs.find((t) => originOf(t.url) === originOf(url));
	if (!t) return void openTab(thread, url);
	activate(tv, t.id);
	// Its root is the server as it is there: a page of it is asked for by its path.
	if (new URL(url).pathname !== "/" && t.url !== url) void navigate(t, url).catch(() => {});
}

function originOf(url: string): string {
	try {
		return new URL(url).origin;
	} catch {
		return "";
	}
}

export async function go(thread: string, how: "back" | "forward" | "reload", id?: string): Promise<Out> {
	const t = await ready(thread, id);
	await travel(t, how);
	await settle(t);
	return { text: join(line(threadView(thread), t), trouble(t)) };
}

/** The recent errors and warnings of a tab's console, a few lines, for a snapshot. */
function complaints(t: Tab): string {
	const bad = t.logs.filter((l) => l.level === "error" || l.level === "warn").slice(-5);
	return bad.length ? `Console (${bad.length} recent ${bad.length === 1 ? "problem" : "problems"}; browser_console has all):\n${bad.map((l) => `  ${l.level}: ${l.text.split("\n")[0]!.slice(0, 200)}`).join("\n")}` : "";
}

/** Keeps a picture with the thread, for its reply to show: the Markdown line. */
async function showLine(thread: string, data: Uint8Array, caption: string): Promise<string> {
	let bin = "";
	for (let i = 0; i < data.length; i += 0x8000) bin += String.fromCharCode(...data.subarray(i, i + 0x8000));
	const path = await call("KeepMedia", { thread, file: btoa(bin) });
	return `![${caption.replace(/[[\]]/g, "")}](<${String(path).replace(/\\/g, "/")}>)`;
}

export type SnapshotOptions = page.Target & { tab?: string; screenshot?: boolean; full?: boolean; show?: boolean; outline?: boolean };

export async function snapshot(thread: string, o: SnapshotOptions = {}): Promise<Out> {
	const t = await pick(thread, o.tab);
	const tv = threadView(thread);
	const parts: (string | false | undefined)[] = [line(tv, t), trouble(t)];
	// A dialog holds the page's scripts: its outline can't be read until it's answered.
	if (o.outline !== false && !(t.dialog && t.dialog.kind !== "file" && t.dialog.kind !== "auth")) {
		const s = await page.snapshot(t, o.ref || o.selector ? o : undefined);
		parts.push(s.text || "(the page shows nothing named)", s.cut && "… cut to fit: snapshot one part of it by its ref, or read more with browser_evaluate.");
		await readLogs(t);
		parts.push(complaints(t));
	}
	let image: Uint8Array | undefined;
	if (o.screenshot || o.show) {
		image = await page.screenshot(t, !!o.full);
		// The window's picture is at its display's pixels, which may be more than the page's.
		const z = t.native ? pngSize(image) : null;
		const k = z ? z.width / Math.max(1, tv.size.width) : 1;
		if (z && Math.abs(k - 1) > 0.05) parts.push(`Screenshot: ${o.full ? "the whole page" : `${tv.size.width}×${tv.size.height} of the page`}, at ${z.width}×${z.height} pixels: ${Math.round(k * 100) / 100} of them to each of the page's. x and y count in the page's: divide the picture's by ${Math.round(k * 100) / 100}.`);
		else parts.push(`Screenshot: ${o.full ? "the whole page" : `${tv.size.width}×${tv.size.height}`}, a pixel to each of the page's, which x and y count in.`);
		if (o.show) parts.push(`Put this line in your reply, on a line of its own, to show it:\n${await showLine(thread, image, `Screenshot of ${t.title || t.url}`)}`);
	}
	return { text: join(...parts), image: o.screenshot ? image : undefined };
}

/** What the user marked on a page and hasn't sent yet, and their notes; or one of them, by its number, with its picture. */
export function marks(thread: string, o: { tab?: string; mark?: number } = {}): Out {
	const tv = threadView(thread);
	if (o.tab && !tv.tabs.some((t) => t.id === String(o.tab))) throw new PageError(`This thread has no tab ${o.tab}: browser_status lists its tabs.`);
	const m = marksOf(tv, o.tab ? String(o.tab) : undefined);
	if (!m?.marks.length) return { text: "The user has marked nothing on this page. What they marked before and added to a message is in that message." };
	if (o.mark !== undefined) {
		const x = m.marks.find((x) => x.n === Number(o.mark)) ?? (Number(o.mark) === 0 ? m.marks.find((x) => x.kind === "drawing") : undefined);
		if (!x) throw new PageError(`There's no mark ${o.mark}: they are ${m.marks.map((x) => x.n || "0, what's drawn").join(", ")}.`);
		return { text: `${x.n ? `${x.n}. ` : ""}${nameOf(x)}\n\n${told(x)}`, image: x.image ?? undefined };
	}
	const lines = m.marks.map((x) => {
		const what = x.about?.text ? ` "${x.about.text.slice(0, 80)}"` : "";
		const at = x.about ? ` \`${x.about.selector}\`` : ` ${x.box.width}×${x.box.height} at ${x.box.x},${x.box.y} of the page`;
		return join(`${x.n ? `${x.n}. ${nameOf(x)}` : `${nameOf(x)} (mark 0)`}${what}:${at}${x.lost ? " (no longer on the page)" : ""}${x.title || x.url ? `, on ${x.url}` : ""}`, x.note.trim() ? `   Note: ${x.note.trim().replaceAll("\n", "\n   ")}` : "   No note.");
	});
	return { text: join(`The user marked ${m.marks.length === 1 ? "this" : `these ${m.marks.length}`}, and hasn't sent ${m.marks.length === 1 ? "it" : "them"} yet:`, ...lines, "Ask for one by its number for its HTML, styles and picture.") };
}

export type Act = page.Target & {
	tab?: string;
	action: "click" | "double_click" | "right_click" | "hover" | "type" | "press" | "select" | "scroll" | "drag" | "upload";
	text?: string;
	clear?: boolean;
	submit?: boolean;
	key?: string;
	values?: string[];
	paths?: string[];
	dx?: number;
	dy?: number;
	to_ref?: string;
	to_selector?: string;
	snapshot?: boolean;
};

export async function act(thread: string, a: Act): Promise<Out> {
	const t = await ready(thread, a.tab);
	const tv = threadView(thread);
	const before = t.url;
	const target: page.Target = { ref: a.ref, selector: a.selector, x: a.x, y: a.y };
	const has = !!(a.ref || a.selector || typeof a.x === "number");
	let did = "";
	try {
		did = await perform(t, a, target, has);
	} catch (e) {
		if (!(e instanceof page.DialogOpened)) throw e;
		did = "The page opened a dialog as it did.";
	}
	await settle(t);
	const parts = [did, t.url !== before && `Now at: ${line(tv, t)}`, trouble(t)];
	if (a.snapshot && !t.dialog) {
		const s = await page.snapshot(t);
		parts.push(s.text, s.cut && "… cut to fit.", complaints(t));
	}
	return { text: join(...parts) };
}

/** Does an action on a tab's page: what it did, in words. */
async function perform(t: Tab, a: Act, target: page.Target, has: boolean): Promise<string> {
	let did = "";
	switch (a.action) {
		case "click":
		case "double_click":
		case "right_click": {
			const p = await page.click(t, target, { button: a.action === "right_click" ? "right" : "left", count: a.action === "double_click" ? 2 : 1 });
			did = `${a.action === "click" ? "Clicked" : a.action === "double_click" ? "Double-clicked" : "Right-clicked"} at ${p.x},${p.y}.`;
			break;
		}
		case "hover": {
			const p = await page.hover(t, target);
			did = `The pointer is at ${p.x},${p.y}.`;
			break;
		}
		case "type":
			if (typeof a.text !== "string") throw new PageError("type takes text.");
			await page.type(t, has ? target : null, a.text, !!a.clear);
			if (a.submit) await page.key(t, "Enter");
			did = `Typed ${a.text.length} ${a.text.length === 1 ? "character" : "characters"}${a.submit ? ", then Enter" : ""}.`;
			break;
		case "press":
			if (!a.key) throw new PageError("press takes a key.");
			if (has) await page.type(t, target, "");
			await page.key(t, a.key);
			did = `Pressed ${a.key}.`;
			break;
		case "select":
			if (!a.values?.length) throw new PageError("select takes values: the options' values or labels.");
			did = `Chosen: ${(await page.select(t, target, a.values)).join(", ")}.`;
			break;
		case "scroll":
			if (!a.dx && !a.dy) throw new PageError("scroll takes dy (positive scrolls down) or dx.");
			await page.scroll(t, has ? target : null, a.dx ?? 0, a.dy ?? 0);
			did = "Scrolled.";
			break;
		case "drag":
			if (!a.to_ref && !a.to_selector) throw new PageError("drag takes what to drop it on: to_ref or to_selector.");
			await page.drag(t, target, { ref: a.to_ref, selector: a.to_selector });
			did = "Dragged it there.";
			break;
		case "upload":
			if (!a.paths?.length) throw new PageError("upload takes paths: the files' absolute paths.");
			ownFiles(t.thread);
			await page.upload(t, target, a.paths);
			did = `Gave it ${a.paths.length} ${a.paths.length === 1 ? "file" : "files"}.`;
			break;
		default:
			throw new PageError(`No action ${String(a.action)}.`);
	}
	return did;
}

export async function evaluate(thread: string, expression: string, id?: string): Promise<Out> {
	const t = await ready(thread, id);
	let value = "";
	try {
		value = await page.evaluate(t, expression);
	} catch (e) {
		if (!(e instanceof page.DialogOpened)) throw e;
		value = "The script opened a dialog, and waits on it.";
	}
	await settle(t);
	return { text: join(value, trouble(t)) };
}

export async function waitFor(thread: string, w: page.Wait & { tab?: string }): Promise<Out> {
	const t = await pick(thread, w.tab);
	if (t.dialog) throw new PageError(trouble(t));
	const ms = await page.waitFor(t, w);
	return { text: `${w.gone ? "Gone" : "There"} after ${ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(1)} s`}.` };
}

export async function consoleLogs(thread: string, o: { tab?: string; level?: string; clear?: boolean } = {}): Promise<Out> {
	const t = await pick(thread, o.tab);
	await readLogs(t);
	const order = ["log", "info", "warn", "error"];
	const from = Math.max(0, order.indexOf(o.level ?? "log"));
	const lines = t.logs.filter((l) => order.indexOf(l.level) >= from);
	const text = lines.length ? lines.map((l) => `${new Date(l.at).toISOString().slice(11, 19)} ${l.level}: ${l.text}`).join("\n") : "The page's console has said nothing.";
	if (o.clear) t.logs = [];
	return { text: text.length > 30_000 ? "… (the earliest cut)\n" + text.slice(-30_000) : text };
}

export async function dialog(thread: string, accept: boolean, text?: string, id?: string): Promise<Out> {
	if (userHolds(threadView(thread))) throw new PageError(held(threadView(thread)));
	const t = await pick(thread, id, true);
	if (!t.dialog) return { text: "No dialog is open on this tab." };
	const kind = t.dialog.kind;
	if (kind === "auth" && accept) throw new PageError("A server's sign-in is the user's alone to give, in their Browser panel: ask them, or dismiss it with accept false.");
	if (kind === "file" && accept) ownFiles(thread);
	await answer(t, accept, text);
	await settle(t);
	return { text: join(kind === "auth" ? "Dismissed the sign-in." : kind === "file" ? (accept ? "Gave the page the files." : "Cancelled the file chooser.") : `${accept ? "Accepted" : "Dismissed"} the ${kind} dialog.`, trouble(t)) };
}

export async function emulation(thread: string, o: { viewport?: string; color_scheme?: string; landscape?: boolean; zoom?: number }): Promise<Out> {
	const tv = threadView(thread);
	if (o.color_scheme !== undefined && !["system", "light", "dark"].includes(o.color_scheme)) throw new PageError("color_scheme is system, light or dark.");
	if (userHolds(tv)) throw new PageError(held(tv));
	if (o.viewport === undefined && o.color_scheme === undefined && o.landscape === undefined && o.zoom === undefined) throw new PageError(`Give a viewport (fill, ${Object.keys(PRESETS).join(", ")}, or WIDTHxHEIGHT), landscape, zoom, or a color_scheme (system, light, dark).`);
	await emulate(tv, { viewport: o.viewport, scheme: o.color_scheme as Scheme | undefined, rotated: o.landscape, zoom: typeof o.zoom === "number" ? o.zoom / 100 : undefined });
	return { text: `Viewport: ${viewportLabel(tv)}${tv.viewport === "fill" ? `, ${tv.size.width}×${tv.size.height}` : ""}. Color scheme: ${tv.scheme}.` };
}

export async function close(thread: string, id?: string): Promise<Out> {
	const tv = threadView(thread);
	const t = id ? tv.tabs.find((x) => x.id === String(id)) : activeTab(tv);
	if (!t) return { text: id ? `This thread has no tab ${id}.` : "This thread has no tab open." };
	if (userHolds(tv)) throw new PageError(held(tv));
	await closeTab(t);
	return { text: join(`Closed tab ${t.id}.`, tv.tabs.length ? (await status(thread)).text : "") };
}

/** Films the thread's current tab, from start to stop: the film kept with the thread, for the reply to show. */
export async function record(thread: string, action: "start" | "stop", id?: string): Promise<Out> {
	const tv = threadView(thread);
	if (action === "start") {
		if (userHolds(tv)) throw new PageError(held(tv));
		await pick(thread, id, true);
		await startRecording(tv, "agent");
		return { text: "Recording the page: act on it, then stop the recording. It stops by itself after 3 minutes." };
	}
	if (action !== "stop") throw new PageError("start or stop.");
	if (recordingOf(tv)?.by === "user") throw new PageError("The user is recording this page: theirs to stop.");
	const film = await stopRecording(tv);
	if (film.data.length > 24 << 20) return { text: `The recording is ${Math.round(film.data.length / (1 << 20))} MB, too large to show in the thread: record a shorter one.` };
	return { text: `Recorded ${film.seconds} s. Put this line in your reply, on a line of its own, to show it:\n${await showLine(thread, film.data, `Recording of ${activeTab(tv)?.title || "the page"}`)}` };
}
