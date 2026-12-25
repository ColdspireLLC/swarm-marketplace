// What an agent does with a design, the same from its tools (tools.ts)
// and its shell (cli.ts): each an action on the calling thread's design,
// answered in words the agent reads, with a picture where it asked for
// one. What a turn changes is remembered frame by frame as it was before
// (store.ts's turns), so the turn's card in the timeline can put it back.
import { call, fetch, fs, ui } from "swarm";
import { ICON_NAME, ICON_SETS, iconSvg, iconUrl } from "./icons";
import { ChromiumError } from "./chromium";
import { FONT_MIME, fontKind, guessFace, readFace, weightFrom } from "./fontfile";
import { asks, bump, cantDraw, capture, type Code, drawnBy, message, peek, playRun, record, redo, repin, restore, serial, session, showPage, stage, StageError, toBase64, undo, type Component, type PlayStep, type Selection, type Session } from "./engine";
import * as store from "./store";
import { DesignError, type FrameDoc, type Work } from "./store";

export type Out = { text: string; image?: Uint8Array; images?: Uint8Array[]; /** Said beside the text, where the text is a file's content (written to a shell's standard output). */ notes?: string[] };

const DEVICES: Record<string, [number, number]> = { desktop: [1440, 900], laptop: [1280, 800], tablet: [768, 1024], phone: [390, 844] };

// ---- which design ----

/** The design an action is on: the one named, else the thread's own. */
export function workOf(thread: string, id?: string): Work {
	if (id) return store.need(id);
	const w = thread ? store.linked(thread) : undefined;
	if (!w) throw new DesignError("This thread has no design yet: design_create starts one, design_open takes one from the library (design_status lists them).");
	return w;
}

export function frameOf(w: Work, id: string | undefined) {
	const key = String(id ?? "").trim();
	if (!key) {
		if (w.frames.length === 1) return w.frames[0]!;
		throw new DesignError(w.frames.length ? `Say which frame: ${w.frames.map((f) => `${f.id} "${f.title}"`).join(", ")}.` : "This design has no frame yet: design_frame draws one.");
	}
	const f = w.frames.find((m) => m.id === key) ?? w.frames.find((m) => m.title.toLowerCase() === key.toLowerCase());
	if (!f) throw new DesignError(`There's no frame ${key} in "${w.title}": it has ${w.frames.map((m) => `${m.id} "${m.title}"`).join(", ") || "none"}.`);
	return f;
}

// ---- turns ----

/** The timeline's last item of each thread with a design, which a turn's card comes after. */
const lastItem = new Map<string, number>();
/** The turn each thread's agent is in, once it changed a design in it. */
const openTurn = new Map<string, number>();
type CardMeta = Omit<store.Turn, "noted">;
const cards = new Map<string, { meta: CardMeta; card: { update(): void; remove(): void } }>();

/** What the core tells of the threads: where each timeline is, and where a turn ends. */
export function onEvent(e: { type: string; thread?: string; data?: unknown }) {
	const thread = e.thread ?? "";
	if (!thread) return;
	if (e.type === "item.added") {
		const id = Number((e.data as { Item?: { id?: number } } | undefined)?.Item?.id);
		// Only where a design is, so the map holds no more than the threads that draw.
		if (id > 0 && (store.linked(thread) || lastItem.has(thread))) lastItem.set(thread, id);
	} else if (e.type === "prompt.delivered" || e.type === "turn.ended") {
		// The row above the composer that says the agent is drawing goes with the turn.
		watched.delete(thread);
		if (openTurn.delete(thread)) bump();
	} else if (e.type === "thread.deleted") {
		lastItem.delete(thread);
		openTurn.delete(thread);
		watched.delete(thread);
		for (const [k, c] of cards) {
			if (c.meta.thread !== thread) continue;
			c.card.remove();
			cards.delete(k);
		}
		void store.forgetThread(thread).catch(() => {});
	}
}

/** The threads whose Design panel was asked for in the turn they're in: once a turn, so one the user closed stays closed. */
const watched = new Set<string>();

/**
 * Shows the Design panel beside a thread whose agent has begun on a
 * design, where Swarm lets a plugin ask (ui.showPanel): the user watches
 * it drawn without looking for it. Once a turn.
 */
function watch(thread: string) {
	if (!thread || watched.has(thread)) return;
	watched.add(thread);
	// A Swarm from before the call leaves the panel to the turn's card and the row above the composer.
	if (typeof ui.showPanel === "function") ui.showPanel(thread, "design");
}

/** The design a thread's agent has changed in the turn it's in, if it has. */
export function drawingNow(thread: string): Work | undefined {
	return openTurn.has(thread) ? store.linked(thread) : undefined;
}

/** Notes how frames are before an agent's turn first changes them, and gives the turn. */
async function before(thread: string, w: Work, frames: string[]): Promise<store.Turn | null> {
	if (!thread) return null;
	let n = openTurn.get(thread);
	let t = n ? await store.turn(thread, n) : null;
	if (!t || t.work !== w.id) {
		await drawnBy(w, thread);
		t = await store.beginTurn(thread, w.id, await lastItemOf(thread));
		openTurn.set(thread, (n = t.turn));
	}
	watch(thread);
	// Only the frames it touches, each once, as they were before it first did.
	for (const id of frames) if (!t.noted.includes(id)) await store.noteBefore(t, id, await store.frame(w.id, id));
	return t;
}

/**
 * The thread's last item: as the plugin heard of it, else as Swarm has it (a thread's first turn on a design,
 * whose items came before it was linked; the plugin just started). A card after no item would show at the
 * timeline's end, below everything after it, for good.
 */
export async function lastItemOf(thread: string): Promise<number> {
	const heard = lastItem.get(thread);
	if (heard) return heard;
	try {
		const id = (await call("Items", { thread, max: 1 })).items.at(-1)?.id ?? 0;
		if (id > 0) lastItem.set(thread, id);
		return id;
	} catch {
		return 0;
	}
}

/**
 * The item a turn's card comes after where it was kept without one (as a build before lastItemOf did): the
 * thread's last item as the turn began, by its time, read a page at a time from the end. 0 where the thread is
 * gone or has none before it.
 */
async function itemAt(thread: string, at: number): Promise<number> {
	let before = 0;
	let earliest = 0;
	for (let page = 0; page < 25; page++) {
		let items: { id: number; time: string }[];
		try {
			items = (await call("Items", { thread, max: 200, item: before })).items.filter((x): x is NonNullable<typeof x> => !!x);
		} catch {
			return 0;
		}
		if (!items.length) break;
		for (let i = items.length - 1; i >= 0; i--) {
			// Go's time has nanoseconds, more than every engine's Date.parse takes: milliseconds.
			if (Date.parse(items[i]!.time.replace(/(\.\d{3})\d+/, "$1")) <= at) return items[i]!.id;
		}
		earliest = items[0]!.id;
		before = earliest;
	}
	// Older than the pages read (a long thread's distant turn): at the earliest read, not at the end.
	return earliest;
}

/** Notes what the turn did, and shows (or updates) its card. */
async function after(t: store.Turn | null, created: string[], updated: string[]) {
	if (!t) return;
	for (const id of created) if (!t.created.includes(id)) t.created.push(id);
	for (const id of updated) if (!t.created.includes(id) && !t.updated.includes(id)) t.updated.push(id);
	await store.saveTurn(t);
	const { noted: _n, ...meta } = t;
	showCard(meta);
}

const cardKey = (m: { thread: string; turn: number }) => `${m.thread}/${m.turn}`;

/** A turn's card in its thread's timeline. Its drawing is the panel's (cards.tsx), set as the plugin starts. */
export const drawing: { card: (m: CardMeta) => unknown } = { card: () => null };

function showCard(meta: CardMeta) {
	// One after no item would show at the timeline's end, below what came after it, for good: it waits for
	// its item, which restoreCards finds by the turn's time as the plugin next starts.
	if (meta.item <= 0) return;
	const key = cardKey(meta);
	const have = cards.get(key);
	if (have) {
		have.meta = meta;
		have.card.update();
		return;
	}
	const entry = { meta, card: null as unknown as { update(): void; remove(): void } };
	entry.card = ui.timelineCard(meta.thread, { id: `turn-${meta.turn}`, after: meta.item || undefined, render: () => drawing.card(entry.meta) as never });
	cards.set(key, entry);
	// A thread keeps its last forty turns (store.ts): the card of the one that just went goes too.
	const old = cardKey({ thread: meta.thread, turn: meta.turn - store.LIMITS.turnsKept });
	cards.get(old)?.card.remove();
	cards.delete(old);
}

/** The cards of the turns kept, as the plugin starts; a turn kept without its item gets it, once, after. */
export async function restoreCards() {
	const unplaced: CardMeta[] = [];
	for (const meta of await store.turnCards()) (meta.item > 0 ? showCard(meta) : unplaced.push(meta));
	void (async () => {
		for (const meta of unplaced) {
			const item = await itemAt(meta.thread, meta.at);
			if (item <= 0) continue;
			await store.setTurnItem(meta.thread, meta.turn, item);
			showCard({ ...meta, item });
		}
	})().catch(() => {});
}

/** Puts a turn's frames back as they were before it. */
export async function restoreTurn(thread: string, n: number): Promise<string> {
	const t = await store.turn(thread, n);
	if (!t || !store.get(t.work)) throw new DesignError("That turn's design is gone.");
	const before = await store.snapshot(thread, n);
	if (!Object.keys(before).length) throw new DesignError("How the design was before this turn is no longer kept (a thread keeps its latest turns' snapshots): undo it frame by frame instead.");
	const s = await session(t.work, thread);
	await restore(s, "Restore previous version", before);
	t.restored = true;
	await store.saveTurn(t);
	const { noted: _n, ...meta } = t;
	showCard(meta);
	return `Restored "${store.need(t.work).title}" to before that turn.`;
}

/** Forgets a design's cards: it was deleted. */
export function forgetCards(work: string) {
	for (const [k, c] of cards) {
		if (c.meta.work !== work) continue;
		c.card.remove();
		cards.delete(k);
	}
}

// ---- reading ----

/** What design_status says of what the user chooses between: choose.ts's, set as the plugin starts. */
export const choosing: { lines: (w: Work, thread: string) => string[] } = { lines: () => [] };

const size = (f: { w: number; h: number }) => `${Math.round(f.w)}×${Math.round(f.h)}`;

/** What the user has selected on a design's canvas, in words; "" for nothing. */
export function selectionLine(w: Work): string {
	const sel = peek(w.id)?.sel;
	if (!sel) return "";
	return describeSelection(sel);
}

export function describeSelection(sel: Selection): string {
	if (sel.kind === "frame") return `frame ${sel.frame} "${sel.title}"`;
	const items = sel.items.map((i) => `#${i.id} <${i.tag}>${i.preview ? ` "${i.preview.slice(0, 60)}"` : ""} (${i.w}×${i.h})`);
	return `in frame ${sel.frame} "${sel.title}": ${items.join(", ")}`;
}

function summary(w: Work, mine: boolean): string[] {
	const lines = [`Design ${w.id} "${w.title}"${mine ? " (this thread's)" : ""}: ${w.frames.length ? `${w.frames.length} frame${w.frames.length === 1 ? "" : "s"}, ${store.mb(store.weightOf(w))} of the ${store.mb(store.LIMITS.designBytes)} a design holds` : "no frame yet"}`];
	const heavy = store.weightNote(w);
	if (heavy) lines.push(heavy);
	const use = fontUse(w.frames);
	const own = ownFonts(w);
	if (use.length) lines.push(`Its fonts, by how many frames load each: ${use.slice(0, 8).map(([n, c]) => `${n} (${c})`).join(", ")}${use.length > 8 ? ", …" : ""}. A new frame takes the same.`);
	if (own.length) lines.push(`Fonts it holds the files of, named in a font-family as any: ${own.join(", ")}.`);
	if (w.pages.length === 1) {
		for (const f of w.frames) lines.push(`- ${f.id} "${f.title}" ${size(f)}`);
		return lines;
	}
	// More pages than one: each with its frames, and the one the canvas shows.
	const on = peek(w.id)?.pageId ?? store.pageIn(w, w.shown);
	for (const p of w.pages) {
		lines.push(`Page "${p.title}"${p.id === on ? " (the one the canvas shows)" : ""}, ${store.mb(store.weightOf(w, p.id))}:`);
		const frames = w.frames.filter((f) => f.page === p.id);
		for (const f of frames) lines.push(`- ${f.id} "${f.title}" ${size(f)}`);
		if (!frames.length) lines.push("- no frame yet");
	}
	return lines;
}

/** The page an action names, by its title or id: made, where there's none of that title yet. */
async function pageFor(w: Work, ref: string | undefined, or: string): Promise<string> {
	const key = String(ref ?? "").trim();
	if (!key) return store.pageIn(w, or);
	return (store.page(w, key) ?? (await store.addPage(w.id, key))).id;
}

/** Has the canvas show the page a frame is on: what an agent draws, or points at, is seen. */
async function toPage(s: Session, w: Work, frame: string) {
	const f = w.frames.find((m) => m.id === frame);
	if (f) await showPage(s, f.page);
}

export async function status(thread: string, all = false, design?: string): Promise<Out> {
	const own = design ? store.need(design) : thread ? store.linked(thread) : undefined;
	const lines: string[] = [];
	if (own) {
		lines.push(...summary(own, !design));
		const sel = selectionLine(own);
		const s = peek(own.id);
		const playing = s?.playing ? own.frames.find((f) => f.id === s.playing) : undefined;
		if (playing) lines.push(`The user is playing frame ${playing.id} "${playing.title}" on the canvas.`);
		else if (sel) lines.push(`The user has selected ${sel}.`);
		lines.push(...choosing.lines(own, thread));
		if (own.open) lines.push(`${own.open} open comment${own.open === 1 ? "" : "s"} (design_comments reads them).`);
		const fresh = s ? s.playLog.filter((l) => l.n > s.playTold) : [];
		if (s && fresh.length) {
			// Told once: what the frames' scripts said wrong as the user played them.
			lines.push("As the user played the design, its scripts said:", ...fresh.slice(-8).map((l) => `- frame ${l.frame}, ${l.level}: ${l.text}`));
			s.playTold = fresh[fresh.length - 1]!.n;
		}
	} else {
		lines.push("This thread has no design yet. design_create starts one: read the design skill first, and post your brief before drawing.");
	}
	const others = store.list().filter((w) => w.id !== own?.id);
	if (others.length) {
		lines.push("", all ? "The library:" : "Lately in the library (design_open takes one):");
		for (const w of others.slice(0, all ? 100 : 6)) lines.push(`- ${w.id} "${w.title}", ${w.frames.length} frame${w.frames.length === 1 ? "" : "s"}`);
	}
	const cant = cantDraw(own?.id ?? "");
	if (cant) lines.push("", `The canvas can't draw now: ${cant}`);
	return { text: lines.join("\n") };
}

export type Read = { design?: string; frame?: string; element?: string; format?: "tree" | "html" | "css"; depth?: number; styles?: string[] };

export async function read(thread: string, o: Read): Promise<Out> {
	const w = workOf(thread, o.design);
	const f = frameOf(w, o.frame);
	const s = await session(w.id, thread);
	if (o.styles?.length) {
		const items = await stage<{ id: string; tag: string; x: number; y: number; w: number; h: number; styles: Record<string, string>; inline: Record<string, string> }[]>(s, "styles", f.id, o.styles);
		return { text: items.map((i) => `#${i.id} <${i.tag}> ${i.w}×${i.h} at ${i.x},${i.y}\n` + Object.entries(i.styles).map(([k, v]) => `  ${k}: ${v}`).join("\n") + (Object.keys(i.inline).length ? `\n  set on it: ${Object.entries(i.inline).map(([k, v]) => `${k}: ${v}`).join("; ")}` : "")).join("\n\n") };
	}
	if (o.format === "css") {
		const id = String(o.element ?? "").replace(/^#/, "");
		if (!id || id === "body") throw new DesignError('format "css" is of an element: give its element (e12).');
		return { text: (await stage<Code>(s, "code", f.id, id)).css };
	}
	if (o.format === "html") {
		const r = await stage<{ html: string; css?: string; fonts?: string[] }>(s, "html", f.id, o.element ?? "");
		const parts = [r.html];
		if (r.css) parts.unshift(`<style>\n${r.css}\n</style>`);
		if (r.fonts?.length) parts.unshift(r.fonts.map((u) => `<link rel="stylesheet" href="${u}">`).join("\n"));
		const text = parts.join("\n");
		return { text: text.length > 120_000 ? text.slice(0, 120_000) + "\n… (cut: read a part by its element)" : text };
	}
	const r = await stage<{ text: string; contentHeight: number; elements: number }>(s, "outline", f.id, { id: o.element, depth: o.depth });
	const head = `Frame ${f.id} "${f.title}" ${size(f)}, ${r.elements} elements${r.contentHeight > f.h + 1 ? `; its content is ${r.contentHeight} tall, ${Math.round(r.contentHeight - f.h)} past the frame (design_layout height: "fit")` : ""}. Each line: #id tag.classes width×height at x,y "its own text".`;
	const comps = await stage<Component[]>(s, "components");
	const list = comps.length ? `\nThe design's components (insert_instance puts one; an instance follows its main, keeping its own texts and styles): ${comps.map((c) => `${c.id} "${c.name}" (${c.main ? `main #${c.el} in frame ${c.frame}` : "its main deleted"}, ${c.instances} instance${c.instances === 1 ? "" : "s"})`).join("; ")}.` : "";
	return { text: `${head}\n${r.text || "(empty)"}${list}` };
}

// ---- writing ----

export async function create(thread: string, o: { title?: string; project?: string; agent?: boolean }): Promise<Out> {
	const w = await store.create({ title: o.title ?? "", project: o.project, thread });
	if (thread) await store.link(thread, w.id);
	// An agent's new design opens beside its thread, empty until it draws; one the user makes is where they made it.
	if (o.agent) watch(thread);
	bump();
	return { text: `Made design ${w.id} "${w.title}", now this thread's: the user sees it in the Design panel beside the thread. Draw its first frame with design_frame.` };
}

export async function openWork(thread: string, id: string): Promise<Out> {
	const w = store.need(id);
	if (w.archived) throw new DesignError(`"${w.title}" is archived: the user restores it from Design's library.`);
	if (!thread) throw new DesignError("A thread takes a design: run it from a thread.");
	await store.link(thread, w.id);
	watch(thread);
	bump();
	return { text: [`"${w.title}" is this thread's design now.`, ...summary(w, true)].join("\n") };
}

function sizeFrom(o: { device?: string; width?: number; height?: number | string }): { w: number; h: number | "fit" } {
	const dev = o.device ? DEVICES[o.device.toLowerCase()] : undefined;
	if (o.device && !dev) throw new DesignError(`${o.device} isn't a device: desktop (1440×900), laptop (1280×800), tablet (768×1024) or phone (390×844), or give width and height.`);
	const w = Math.round(Number(o.width ?? dev?.[0] ?? 1440));
	const h = o.height === "fit" ? "fit" : Math.round(Number(o.height ?? dev?.[1] ?? 900));
	if (!(w >= 16 && w <= 4096)) throw new DesignError("A frame is 16 to 4096 wide.");
	if (h !== "fit" && !(h >= 16 && h <= 16384)) throw new DesignError('A frame is 16 to 16384 tall, or "fit" for as tall as its content.');
	return { w, h };
}

type PutResult = { frame: FrameDoc; also?: FrameDoc[]; dropped: string[]; type: TypeReport; lively: boolean; tweaks: number; contentHeight: number; top: { id: string; tag: string; text: string }[] };

/** What the canvas says of a frame's text: fonts it linked by itself, families there's no font of, stylesheets that didn't come. */
type TypeReport = { linked: string[]; missing: { name: string; id: string; n: number; to: string }[]; failed: { name: string; google: boolean }[]; system: boolean };

const and = (list: string[]) => (list.length < 2 ? list.join("") : `${list.slice(0, -1).join(", ")} and ${list[list.length - 1]}`);

/** What an agent is told of a frame's fonts: what it asked for and isn't drawn in first of all, since a picture shows another font and doesn't say so. */
function typeLines(t: TypeReport | undefined): string[] {
	if (!t) return [];
	const lines: string[] = [];
	if (t.linked.length) lines.push(`Loaded ${and(t.linked)} from Google Fonts, as its styles name ${t.linked.length === 1 ? "it" : "them"}.`);
	for (const m of t.missing) lines.push(`No font here is called "${m.name}": ${m.n === 1 ? `#${m.id} is` : `${m.n} elements (#${m.id} first) are`} drawn in ${m.to || "a system font"} instead, and may look different on the user's computer. Add its file with design_asset (the project may have it: .ttf, .otf, .woff2), or name a Google font.`);
	const lost = t.failed.filter((f) => f.google).map((f) => f.name);
	const none = t.failed.filter((f) => !f.google).map((f) => f.name);
	if (none.length) lines.push(`Google Fonts has no ${and(none)}: add ${none.length === 1 ? "its file" : "their files"} with design_asset, or pick another font.`);
	if (lost.length) lines.push(`${and(lost)} didn't come from Google Fonts (no network?): what's drawn now is a system font.`);
	return lines;
}

/** How many of a design's frames load each font, the most used first. */
function fontUse(frames: Work["frames"]): [string, number][] {
	const use = new Map<string, number>();
	for (const f of frames) for (const n of f.fonts) use.set(n, (use.get(n) ?? 0) + 1);
	return [...use].sort((a, b) => b[1] - a[1]);
}

/** The fonts of a design's own, by family, with the weights it has of each. */
function ownFonts(w: Work): string[] {
	const by = new Map<string, string[]>();
	for (const x of w.faces) by.set(x.family, [...(by.get(x.family) ?? []), `${x.weight.replace(" ", " to ")}${x.style === "italic" ? " italic" : ""}`]);
	return [...by].map(([family, weights]) => `${family} (${weights.sort().join(", ")})`);
}

/** A frame set in none of the fonts the design's others are: said, since it's more often forgotten than meant. */
function strangerLine(w: Work, id: string, t: TypeReport): string {
	const others = w.frames.filter((f) => f.id !== id && f.fonts.length);
	const mine = w.frames.find((f) => f.id === id)?.fonts ?? [];
	if (!others.length || (!mine.length && !t.system)) return "";
	const use = fontUse(others);
	if (mine.some((n) => use.some(([o]) => o === n))) return "";
	return `${mine.length ? `It's set in ${and(mine)}` : "Its text is in the system's font"}, and the design's other frames in ${and(use.slice(0, 4).map(([n, c]) => `${n} (${c})`))}: use those, unless this one is meant to differ.`;
}

const droppedLines = (dropped: string[]) => (dropped.length ? ["Left out (nothing else changed):", ...dropped.map((d) => `- ${d}`)] : []);

export type Put = { design?: string; frame?: string; page?: string; title?: string; device?: string; width?: number; height?: number | string; html: string; fonts?: string[]; x?: number; y?: number; tweaks?: unknown[] };

/** Draws a frame from an agent's HTML: a new one, or one's document replaced. */
export async function putFrame(thread: string, o: Put): Promise<Out> {
	const w = workOf(thread, o.design);
	if (typeof o.html !== "string" || !o.html.trim()) throw new DesignError("Give the frame's html.");
	const have = o.frame ? frameOf(w, o.frame) : undefined;
	const s = await session(w.id, thread);
	return serial(s, async () => {
		const id = have?.id ?? (await store.nextFrameId(w.id));
		const t = await before(thread, w, have ? [id] : []);
		const explicit = o.device !== undefined || o.width !== undefined || o.height !== undefined;
		const z = have && !explicit ? null : sizeFrom(o);
		// A new frame goes on the page named, else the one the canvas shows; one redrawn stays where it is unless told.
		const page = have && !o.page ? have.page : await pageFor(w, o.page, s.pageId);
		const at = have ? null : await store.nextPlace(w.id, page);
		const r = await stage<PutResult>(s, "put", { id, page, title: o.title ? store.cleanTitle(o.title, "") : undefined, html: o.html, fonts: o.fonts, tweaks: o.tweaks, w: z?.w ?? have?.w, h: z?.h ?? have?.h, x: o.x ?? at?.x, y: o.y ?? at?.y });
		const also = r.also ?? [];
		if (t) for (const d of also) await store.noteBefore(t, d.id, await store.frame(w.id, d.id));
		try {
			await record(s, have ? `Agent: redraw ${r.frame.title}` : `Agent: draw ${r.frame.title}`, [r.frame, ...also]);
		} catch (e) {
			// It couldn't be kept (a limit): the canvas shows what's kept.
			if (!have) await stage(s, "remove", id).catch(() => {});
			throw e;
		}
		if (!have && t) await store.noteBefore(t, id, null);
		await after(t, have ? [] : [id], [...(have ? [id] : []), ...also.map((d) => d.id)]);
		await showPage(s, page);
		if (!have && w.frames.filter((f) => f.page === page).length > 1) await stage(s, "reveal", id).catch(() => {});
		bump();
		const over = r.contentHeight > r.frame.h + 1;
		const where = w.pages.length > 1 ? `, on its page "${w.pages.find((p) => p.id === page)?.title}"` : "";
		return {
			text: [
				`${have ? "Redrew" : "Drew"} frame ${id} "${r.frame.title}" ${size(r.frame)} in "${w.title}"${where}.`,
				over ? `Its content is ${r.contentHeight} tall, ${Math.round(r.contentHeight - r.frame.h)} past the frame, which clips it: design_layout with height "fit" (or a height), unless it's meant to scroll.` : "",
				r.top.length ? `Its top elements: ${r.top.map((e) => `#${e.id} <${e.tag}>`).join(", ")}${r.top.length >= 30 ? ", …" : ""}. design_read gives the rest.` : "It's empty.",
				...droppedLines(r.dropped),
				...typeLines(r.type),
				have ? "" : strangerLine(w, id, r.type),
				r.tweaks ? `Its ${r.tweaks} tweak${r.tweaks === 1 ? "" : "s"} show in the inspector, for the user to try.` : "",
				r.lively ? "It has scripts or links, which run only when it's played: the user plays it with ▶ on its corner. A picture shows it as it's drawn, before any script: try it with design_play." : "",
				store.weightNote(w, page),
				"Look at it before going on: design_screenshot.",
			]
				.filter(Boolean)
				.join("\n"),
		};
	});
}

type Applied = { frame: FrameDoc; also?: FrameDoc[]; components?: { id: string; el: string }[]; created: string[]; changed: string[]; dropped: string[]; type?: TypeReport; duplicates: { source: string; id: string; texts: { id: string; text: string }[] }[]; contentHeight: number };

// ---- icons ----

const iconCache = new Map<string, string>();

/** An icon's SVG, as Iconify has it: fetched once, kept for the next. */
async function iconText(name: string): Promise<string> {
	const have = iconCache.get(name);
	if (have) return have;
	if (!ICON_NAME.test(name)) throw new DesignError(`"${name}" isn't an icon's name: a set and the icon, as lucide:search or simple-icons:github. design_icons finds them.`);
	let res: Response;
	try {
		res = await fetch(iconUrl(name));
	} catch (e) {
		throw new DesignError(`Couldn't reach Iconify for ${name}: ${message(e)}. Draw the icon as inline SVG instead.`);
	}
	const text = res.ok ? await res.text() : "";
	if (text.length > 256 * 1024) throw new DesignError(`${name} is larger than an icon should be (${Math.round(text.length / 1024)} KB). Pick another.`);
	if (!text.trim().startsWith("<svg")) throw new DesignError(`There's no icon ${name}. design_icons with a word finds the names a set has.`);
	if (iconCache.size >= 400) iconCache.delete(iconCache.keys().next().value!);
	iconCache.set(name, text);
	return text;
}

/** An edit's operations with its icons fetched: insert_icon becomes insert_html, set_icon replace_html, of the icon's SVG. */
async function withIcons(operations: unknown[]): Promise<unknown[]> {
	if (!Array.isArray(operations) || !operations.some((o) => o && typeof o === "object" && /^(insert|set)_icon$/.test(String((o as { op?: unknown }).op)))) return operations;
	const out: unknown[] = [];
	for (const raw of operations) {
		const op = (raw ?? {}) as Record<string, unknown>;
		if (op.op !== "insert_icon" && op.op !== "set_icon") {
			out.push(raw);
			continue;
		}
		const name = String(op.name ?? op.icon ?? "").trim().toLowerCase();
		let svg: string;
		try {
			svg = iconSvg(await iconText(name), { name, size: Number(op.size) || 24, color: typeof op.color === "string" ? op.color : undefined, stroke: op.stroke === undefined ? undefined : Number(op.stroke), label: typeof op.label === "string" ? op.label : undefined });
		} catch (e) {
			throw e instanceof DesignError ? e : new DesignError(`The icon ${name} couldn't be read: ${message(e)}`);
		}
		const { op: kind, name: _n, icon: _i, size: _s, color: _c, stroke: _w, label: _l, ...rest } = op;
		out.push(kind === "set_icon" ? { ...rest, op: "replace_html", html: svg } : { ...rest, op: "insert_html", html: svg });
	}
	return out;
}

/** Icons whose names hold a word, from Iconify's sets: the agent's way to find one before it's placed. */
export async function icons(o: { query?: string; set?: string; limit?: number }): Promise<Out> {
	const q = String(o.query ?? "").trim();
	if (!q) return { text: [`Name a word to find icons by: design_icons {query: "arrow"}, and a set to keep to (set: "lucide"). The sets to know:`, ...ICON_SETS.map(([id, what]) => `- ${id}: ${what}`), `Place one with design_edit's insert_icon: {op: "insert_icon", name: "lucide:arrow-right", parent: "e4", size: 20}.`].join("\n") };
	const limit = Math.max(1, Math.min(100, Math.round(Number(o.limit) || 40)));
	const set = String(o.set ?? "").trim().toLowerCase();
	const url = `https://api.iconify.design/search?query=${encodeURIComponent(q)}&limit=${Math.max(32, limit)}${set ? `&prefixes=${encodeURIComponent(set)}` : "&prefixes=lucide,tabler,ph,material-symbols,heroicons,simple-icons,logos,flag,fluent-emoji-flat"}`;
	let found: string[];
	try {
		const res = await fetch(url);
		if (!res.ok) throw new Error(`${res.status}`);
		found = ((await res.json()) as { icons?: string[] }).icons ?? [];
	} catch (e) {
		throw new DesignError(`Couldn't search Iconify: ${message(e)}.`);
	}
	found = found.slice(0, limit);
	if (!found.length) return { text: `No icon${set ? ` of ${set}` : ""} is called anything like "${q}". Try another word, or another set.` };
	const bySet = new Map<string, string[]>();
	for (const n of found) {
		const [s] = n.split(":");
		bySet.set(s!, [...(bySet.get(s!) ?? []), n]);
	}
	return { text: [`Icons for "${q}":`, ...[...bySet].map(([s, list]) => `- ${s}: ${list.join(", ")}`), `Place one with design_edit: {op: "insert_icon", name: "${found[0]}", parent: "e4", size: 20} (before/after as insert_html; color, stroke, label); set_icon with id swaps one placed.`].join("\n") };
}

/** Applies edits to a frame's elements: all of them, or none. */
export async function edit(thread: string, o: { design?: string; frame?: string; operations: unknown[] }, who: "agent" | "user" = "agent"): Promise<Out> {
	const w = workOf(thread, o.design);
	const f = frameOf(w, o.frame);
	o = { ...o, operations: await withIcons(o.operations) };
	const s = await session(w.id, thread);
	return serial(s, async () => {
		const t = who === "agent" ? await before(thread, w, [f.id]) : null;
		const r = await stage<Applied>(s, "apply", f.id, o.operations, who);
		// Instances elsewhere follow a main this changed: kept in the same step, and told to the agent.
		const also = r.also ?? [];
		if (t) for (const d of also) await store.noteBefore(t, d.id, await store.frame(w.id, d.id));
		await record(s, who === "agent" ? `Agent: edit ${f.title}` : "Edit", [r.frame, ...also]);
		await after(t, [], [f.id, ...also.map((d) => d.id)]);
		bump();
		const lines = [`Edited frame ${f.id} "${f.title}": ${o.operations.length} operation${o.operations.length === 1 ? "" : "s"} applied.`];
		if (r.created.length) lines.push(`Made: ${r.created.map((id) => `#${id}`).join(", ")}.`);
		for (const c of r.components ?? []) lines.push(`#${c.el} is component ${c.id}'s main now: put instances with insert_instance {component: "${c.id}"}; they follow it.`);
		if (also.length) lines.push(`Its instances followed, in ${also.map((d) => `frame ${d.id} "${d.title}"`).join(", ")}.`);
		for (const d of r.duplicates) lines.push(`Copy of #${d.source}: #${d.id}${d.texts.length ? `, its texts ${d.texts.map((x) => `#${x.id} "${x.text}"`).join(", ")}` : ""}.`);
		if (r.contentHeight > r.frame.h + 1) lines.push(`Its content is now ${r.contentHeight} tall, ${Math.round(r.contentHeight - r.frame.h)} past the frame: design_layout with height "fit".`);
		lines.push(...droppedLines(r.dropped), ...typeLines(r.type));
		const heavy = store.weightNote(w);
		if (heavy) lines.push(heavy);
		return { text: lines.join("\n") };
	});
}

export type Layout = { design?: string; frame?: string; page?: string; title?: string; x?: number; y?: number; width?: number; height?: number | string; device?: string; delete?: boolean; duplicate?: boolean; rename_design?: string };

/** A frame's name, place and size; a copy of it; its removal; the design's name. */
export async function layout(thread: string, o: Layout, who: "agent" | "user" = "agent"): Promise<Out> {
	const w = workOf(thread, o.design);
	const said: string[] = [];
	if (o.rename_design !== undefined) {
		await store.rename(w.id, o.rename_design);
		said.push(`The design is "${w.title}" now.`);
		bump();
		if (o.frame === undefined && !o.delete && !o.duplicate && o.title === undefined && o.width === undefined && o.height === undefined && o.device === undefined && o.x === undefined && o.y === undefined) return { text: said.join("\n") };
	}
	const f = frameOf(w, o.frame);
	const s = await session(w.id, thread);
	return serial(s, async () => {
		const agent = who === "agent";
		if (o.delete) {
			const t = agent ? await before(thread, w, [f.id]) : null;
			await stage(s, "remove", f.id);
			await record(s, agent ? `Agent: delete ${f.title}` : "Delete frame", [], [f.id]);
			await after(t, [], [f.id]);
			await repin(w.id);
			bump();
			return { text: [...said, `Deleted frame ${f.id} "${f.title}".`].join("\n") };
		}
		if (o.duplicate) {
			const doc = await stage<FrameDoc>(s, "kept", f.id);
			const id = await store.nextFrameId(w.id);
			const t = agent ? await before(thread, w, []) : null;
			const page = await pageFor(w, o.page, doc.page);
			const at = await store.nextPlace(w.id, page);
			// Copies of a component's main in it are instances of it: one main to a component.
			const copy = await stage<FrameDoc>(s, "asCopy", { ...doc, id, page, title: store.cleanTitle(o.title ?? `${doc.title} copy`, "Frame"), x: o.x ?? at.x, y: o.y ?? at.y } satisfies FrameDoc);
			await stage(s, "restore", copy);
			try {
				await record(s, agent ? `Agent: copy ${f.title}` : "Duplicate frame", [copy]);
			} catch (e) {
				await stage(s, "remove", id).catch(() => {});
				throw e;
			}
			if (t) await store.noteBefore(t, id, null);
			await after(t, [id], []);
			await showPage(s, page);
			if (agent) await stage(s, "reveal", id).catch(() => {});
			else await stage(s, "select", id, []).catch(() => {});
			bump();
			return { text: [...said, `Copied frame ${f.id} as ${id} "${copy.title}", with the same element ids.`, store.weightNote(w, page)].filter(Boolean).join("\n") };
		}
		const l: Record<string, unknown> = {};
		if (o.title !== undefined) l.title = store.cleanTitle(o.title, f.title);
		if (o.x !== undefined) l.x = Number(o.x);
		if (o.y !== undefined) l.y = Number(o.y);
		if (o.device !== undefined || o.width !== undefined || o.height !== undefined) {
			const z = sizeFrom({ device: o.device, width: o.width ?? (o.device ? undefined : f.w), height: o.height ?? (o.device ? undefined : f.h) });
			l.w = z.w;
			l.h = z.h;
		}
		if (o.page !== undefined) {
			// To another page: right of what's there.
			const to = await pageFor(w, o.page, f.page);
			if (to !== f.page) {
				l.page = to;
				if (o.x === undefined && o.y === undefined) Object.assign(l, await store.nextPlace(w.id, to));
			}
		}
		if (!Object.keys(l).length) throw new DesignError("Say what to change: title, page, x, y, width, height, device, duplicate or delete.");
		const t = agent ? await before(thread, w, [f.id]) : null;
		const r = await stage<{ frame: FrameDoc; contentHeight: number }>(s, "layout", f.id, l);
		await record(s, agent ? `Agent: lay out ${f.title}` : "Frame", [r.frame]);
		// What an agent moves to another page is followed there; what the user moves leaves them where they are.
		if (agent && typeof l.page === "string") await showPage(s, l.page);
		await after(t, [], [f.id]);
		bump();
		return { text: [...said, `Frame ${f.id} "${r.frame.title}" is ${size(r.frame)} at ${r.frame.x},${r.frame.y}.${r.contentHeight > r.frame.h + 1 ? ` Its content is ${r.contentHeight} tall, ${Math.round(r.contentHeight - r.frame.h)} past it.` : ""}`].join("\n") };
	});
}

export type Pages = { design?: string; add?: string; rename?: string; title?: string; remove?: string; show?: string };

/** A design's pages: listed, one added, named, taken away once it's empty, or shown on the canvas. */
export async function pages(thread: string, o: Pages): Promise<Out> {
	const w = workOf(thread, o.design);
	const said: string[] = [];
	const named = (ref: string) => {
		const p = store.page(w, ref);
		if (!p) throw new DesignError(`There's no page ${ref} in "${w.title}": it has ${w.pages.map((x) => `"${x.title}"`).join(", ")}.`);
		return p;
	};
	if (o.add !== undefined) said.push(`Added the page "${(await store.addPage(w.id, o.add)).title}": design_frame draws on it with page: its title.`);
	if (o.rename !== undefined) {
		const p = named(o.rename);
		await store.renamePage(w.id, p.id, o.title ?? "");
		said.push(`The page is "${p.title}" now.`);
	}
	if (o.remove !== undefined) {
		const p = named(o.remove);
		const s = peek(w.id);
		if (s?.pageId === p.id) await showPage(s, "");
		await store.removePage(w.id, p.id);
		said.push(`Took the page "${p.title}" away.`);
	}
	if (o.show !== undefined) {
		const p = named(o.show);
		await showPage(await session(w.id, thread), p.id);
		said.push(`The canvas shows the page "${p.title}".`);
	}
	bump();
	const on = peek(w.id)?.pageId ?? store.pageIn(w, w.shown);
	return { text: [...said, ...w.pages.map((p) => `Page "${p.title}"${p.id === on ? " (shown)" : ""}: ${w.frames.filter((f) => f.page === p.id).length} frames`)].join("\n") };
}

export type Copy = { from: string; design?: string; pages?: string[]; frames?: string[]; to?: string };

/**
 * Copies frames of another design into this one: its pages named (by
 * title), or its frames named, else all of it. Each lands on the page of
 * the same title, made where there's none (or on to), laid out as it was
 * there, right of what the page has; with new ids, and the pictures they
 * name. The design they come from is left as it is.
 */
export async function copyFrames(thread: string, o: Copy, who: "agent" | "user" = "agent"): Promise<Out> {
	const w = workOf(thread, o.design);
	const src = store.need(String(o.from ?? "").trim());
	if (src.id === w.id) throw new DesignError("That's this design: copy frames within it with design_layout duplicate.");
	const pages = (o.pages ?? []).map((ref) => {
		const p = store.page(src, ref);
		if (!p) throw new DesignError(`There's no page ${ref} in "${src.title}": it has ${src.pages.map((x) => `"${x.title}"`).join(", ")}.`);
		return p.id;
	});
	const named = (o.frames ?? []).map((ref) => frameOf(src, ref).id);
	const ids = new Set(src.frames.filter((f) => (!pages.length && !named.length) || pages.includes(f.page) || named.includes(f.id)).map((f) => f.id));
	if (!ids.size) throw new DesignError(`"${src.title}" has no frame to copy there.`);
	const docs = (await store.frames(src.id)).filter((f) => ids.has(f.id));
	// Whole or not at all: what would make the design too heavy, or too many, is refused before anything's copied.
	const adds = docs.reduce((n, f) => n + f.html.length + f.css.length, 0);
	if (store.weightOf(w) + adds > store.LIMITS.designBytes) throw new DesignError(`Those ${docs.length} frames weigh ${store.mb(adds)}, and "${w.title}" ${store.mb(store.weightOf(w))}: a design holds ${store.mb(store.LIMITS.designBytes)} of frames' HTML and CSS at most. Copy fewer pages.`);
	if (w.frames.length + docs.length > store.LIMITS.frames) throw new DesignError(`A design holds ${store.LIMITS.frames} frames at most: copy fewer.`);
	const theirs = await store.assets(src.id);
	const ours = await store.assets(w.id);
	const clash = Object.keys(theirs).filter((n) => ours[n] !== undefined && ours[n] !== theirs[n]);
	if (clash.length) throw new DesignError(`Both designs have a picture named ${clash.map((n) => `asset:${n}`).join(", ")}, not the same one: rename one of them first.`);
	const fresh = Object.keys(theirs).filter((n) => ours[n] === undefined);
	if (Object.keys(ours).length + fresh.length > store.LIMITS.assets) throw new DesignError(`A design holds ${store.LIMITS.assets} pictures at most: these would make ${Object.keys(ours).length + fresh.length}.`);
	// Its fonts come too, but for those this design has: by what they're called, whatever their files are.
	const called = (x: store.FaceMeta) => `${x.family.toLowerCase()} ${x.weight} ${x.style}`;
	const has = new Set(w.faces.map(called));
	const faces = src.faces.filter((x) => !has.has(called(x))).map((x) => ({ from: x.name, to: { ...x, name: freeName(w, x.name) } }));
	store.checkFaces(w, faces.map((x) => x.to));
	const s = await session(w.id, thread);
	return serial(s, async () => {
		const agent = who === "agent";
		const t = agent ? await before(thread, w, []) : null;
		// Each page they come from onto one here: where it is, its frames keep their places among themselves.
		const onto = new Map<string, { page: string; dx: number; dy: number }>();
		for (const from of new Set(docs.map((d) => d.page))) {
			const title = src.pages.find((p) => p.id === from)?.title ?? "Page 1";
			const page = await pageFor(w, o.to || title, s.pageId);
			const mine = docs.filter((d) => d.page === from);
			const at = await store.nextPlace(w.id, page);
			const left = Math.min(...mine.map((d) => d.x));
			const top = Math.min(...mine.map((d) => d.y));
			// Onto a page already taken by another of them (to): right of what the earlier ones made.
			const prior = [...onto.values()].filter((x) => x.page === page);
			const shift = prior.length ? Math.max(...docs.filter((d) => onto.get(d.page)?.page === page).map((d) => d.x + d.w + (onto.get(d.page)?.dx ?? 0))) + 80 : at.x;
			onto.set(from, { page, dx: shift - left, dy: at.y - top });
		}
		for (const n of fresh) await store.addAsset(w.id, n, theirs[n]!);
		if (fresh.length) await stage(s, "assets", await store.assets(w.id));
		for (const x of faces) {
			const face = await store.face(src.id, x.from);
			if (!face) continue;
			const mine = { ...face, name: x.to.name };
			await stage(s, "face", mine);
			await store.addFace(w.id, mine);
		}
		const made: FrameDoc[] = [];
		for (const d of docs) {
			const to = onto.get(d.page)!;
			made.push(await stage<FrameDoc>(s, "asCopy", { ...d, id: await store.nextFrameId(w.id), page: to.page, x: Math.round(d.x + to.dx), y: Math.round(d.y + to.dy) } satisfies FrameDoc));
		}
		// Onto the canvas, where those of a page not shown wait asleep, then kept: one step that undo takes back.
		for (const f of made) await stage(s, "restore", f);
		try {
			await record(s, agent ? `Agent: copy ${made.length} frames from ${src.title}` : `Copy frames from ${src.title}`, made);
		} catch (e) {
			for (const f of made) {
				await stage(s, "remove", f.id).catch(() => {});
				if (w.frames.some((m) => m.id === f.id)) await store.removeFrame(w.id, f.id).catch(() => {});
			}
			throw e;
		}
		if (t) for (const f of made) await store.noteBefore(t, f.id, null);
		await after(t, made.map((f) => f.id), []);
		bump();
		const landed = [...new Set(made.map((f) => f.page))].map((p) => `"${w.pages.find((x) => x.id === p)?.title}" (${made.filter((f) => f.page === p).length})`);
		return { text: [`Copied ${made.length} frame${made.length === 1 ? "" : "s"} of "${src.title}" into "${w.title}", onto ${landed.join(", ")}${fresh.length ? `, with ${fresh.length} picture${fresh.length === 1 ? "" : "s"}` : ""}. "${src.title}" is as it was.`, store.weightNote(w)].filter(Boolean).join("\n") };
	});
}

/** Selects a frame or its elements on the canvas, as the user does by clicking: to point at them. */
export async function select(thread: string, o: { design?: string; frame?: string; elements?: string[]; clear?: boolean }): Promise<Out> {
	const w = workOf(thread, o.design);
	const s = await session(w.id, thread);
	if (o.clear) {
		await stage(s, "select", "", []);
		return { text: "Nothing is selected now." };
	}
	const f = frameOf(w, o.frame);
	await toPage(s, w, f.id);
	const sel = await stage<Selection | null>(s, "select", f.id, o.elements ?? []);
	await stage(s, "reveal", f.id).catch(() => {});
	bump();
	return { text: sel ? `Selected ${describeSelection(sel)}: the user sees it marked on the canvas.` : "Nothing is selected." };
}

/** Takes back the design's last change, or makes the last one undone again: the canvas's own undo. */
export async function undoLast(thread: string, design: string | undefined, again: boolean): Promise<Out> {
	const w = workOf(thread, design);
	const s = await session(w.id, thread);
	const label = again ? await redo(s) : await undo(s);
	return { text: label ? `${again ? "Redid" : "Undid"}: ${label}.` : again ? "Nothing to redo." : "Nothing to undo: the canvas remembers the changes made since it opened." };
}

// ---- pictures ----

/** Keeps a picture with the thread, for its reply to show: the Markdown line. */
async function showLine(thread: string, data: Uint8Array, caption: string): Promise<string> {
	const path = await call("KeepMedia", { thread, file: toBase64(data) });
	return `![${caption.replace(/[[\]]/g, "")}](<${String(path).replace(/\\/g, "/")}>)`;
}

/** The line that shows a picture to the user, or why there's none: Design may not have been granted to add pictures to threads. */
async function shown(thread: string, data: Uint8Array, caption: string): Promise<string> {
	try {
		return `To show it to the user, put this line in your reply: ${await showLine(thread, data, caption)}`;
	} catch (e) {
		return `It can't be shown in your reply (${message(e)}): the user sees the frame on the canvas, in the Design panel.`;
	}
}

const MAX_SHOT = 6_000_000;

/** A frame drawn alone, as it's kept: with nothing of the canvas over it. */
export async function picture(w: Work, frame: string, o: { element?: string; scale?: number } = {}, thread = ""): Promise<{ bytes: Uint8Array; scale: number; title: string }> {
	const s = await session(w.id, thread);
	const doc = await stage<{ html: string; w: number; h: number; title: string }>(s, "document", frame);
	let scale = o.scale === 2 ? 2 : 1;
	// A whole frame of many pixels is drawn smaller rather than refused.
	if (!o.element && doc.w * doc.h * scale * scale > MAX_SHOT) scale = Math.max(0.25, Math.sqrt(MAX_SHOT / (doc.w * doc.h)));
	return { bytes: await capture(doc, { scale, element: o.element, format: "png" }), scale, title: doc.title };
}

export async function screenshot(thread: string, o: { design?: string; frame?: string; element?: string; scale?: number; show?: boolean }): Promise<Out> {
	const w = workOf(thread, o.design);
	const f = frameOf(w, o.frame);
	const p = await picture(w, f.id, o, thread);
	const what = o.element ? `#${o.element.replace(/^#/, "")} of frame ${f.id} "${f.title}", with what's around it` : `frame ${f.id} "${f.title}" ${size(f)}`;
	const lines = [`A picture of ${what}${p.scale !== 1 ? `, at ${Math.round(p.scale * 100)}%` : ""}.`];
	if (o.show && thread) lines.push(await shown(thread, p.bytes, `${w.title}: ${f.title}`));
	lines.push("Review it before your next change: spacing and alignment, type (sizes, line lengths, last lines), contrast, the palette against your brief, and anything clipped, empty or repeated.");
	return { text: lines.join("\n"), image: p.bytes };
}

export type Play = { design?: string; frame?: string; steps?: PlayStep[]; scale?: number; show?: boolean; keep?: string };

/** Plays a frame as the user would, in Chromium: its scripts run, the steps clicked and typed, its links going by their transitions, pictures as it goes. */
export async function play(thread: string, o: Play): Promise<Out> {
	const w = workOf(thread, o.design);
	const f = frameOf(w, o.frame);
	const s = await session(w.id, thread);
	if (!Array.isArray(o.steps ?? [])) throw new DesignError("steps is a list: [{click: \"e12\"}, {wait: 300, shot: true}]");
	const deck = await stage<{ html: string }>(s, "prototype", f.id, true);
	const docOf = (id: string) => stage<{ html: string }>(s, "document", id, "agent").then((d) => d.html);
	const r = await playRun(deck.html, { id: f.id, title: f.title, w: f.w, h: f.h }, o.steps ?? [], docOf, { scale: o.scale === 2 ? 2 : 1, keep: !!o.keep });
	const lines = [`Played frame ${f.id} "${f.title}" ${size(f)}, its scripts running.`, ...r.lines];
	if (r.at.id !== f.id) lines.push(`It ended on frame ${r.at.id} "${r.at.title}".`);
	lines.push(r.log.length ? "What its scripts said wrong (fix these):" : "Its scripts said nothing wrong.", ...r.log.map((l) => `- ${l.level}: ${l.text}`));
	lines.push(`${r.shots.length} picture${r.shots.length === 1 ? "" : "s"}, in order: ${r.shots.map((x) => x.label).join("; ")}.`);
	if (o.keep && r.kept) {
		const at = w.frames.find((m) => m.id === r.at.id) ?? f;
		const kept = await putFrame(thread, { design: w.id, title: o.keep, html: `<style>${r.kept.css}</style>${r.kept.html}`, width: at.w, height: at.h, page: w.pages.find((p) => p.id === at.page)?.title, fonts: (await store.frame(w.id, at.id))?.fonts });
		lines.push(`Kept how it ended as a frame of its own: ${kept.text.split("\n")[0]}`);
	}
	const last = r.shots[r.shots.length - 1];
	if (o.show && thread && last) lines.push(await shown(thread, last.bytes, `${w.title}: ${r.at.title}, played`));
	return { text: lines.join("\n"), images: r.shots.map((x) => x.bytes) };
}

const MIME: Record<string, string> = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", avif: "image/avif", svg: "image/svg+xml" };

const isAbsolute = (p: string) => p.startsWith("/") || p.startsWith("~") || /^[A-Za-z]:[\\/]/.test(p);
const join = (dir: string, p: string) => (isAbsolute(p) || !dir ? p : `${dir.replace(/[\\/]+$/, "")}/${p}`);

export type Asset = { design?: string; path?: string; name?: string; family?: string; weight?: string | number; style?: string; remove?: string };

const nameFrom = (text: string, or: string) => text.toLowerCase().replace(/[^\w.-]+/g, "-").replace(/^[-.]+/, "").slice(0, 60) || or;

/** A name no file of the design's has, from one. */
function freeName(w: Work, name: string): string {
	let out = name;
	for (let i = 2; w.faces.some((x) => x.name === out); i++) out = name.replace(/(\.[^.]*)?$/, `-${i}$1`);
	return out;
}

/** Adds a picture or a font file to a design, for its frames to name; or takes a font out. */
export async function asset(thread: string, o: Asset, dir: string): Promise<Out> {
	const w = workOf(thread, o.design);
	if (o.remove) return dropFont(w, o.remove);
	const given = String(o.path ?? "").trim();
	if (!given) throw new DesignError("Give the file's path: a picture, or a font.");
	const path = join(dir, given);
	const base = path.split(/[\\/]/).pop() ?? "";
	const ext = (base.split(".").pop() ?? "").toLowerCase();
	const font = FONT_MIME[ext];
	const mime = font ?? MIME[ext];
	if (!mime) throw new DesignError(`${base} isn't a picture a design takes (PNG, JPEG, GIF, WebP, AVIF or SVG), nor a font (TTF, OTF, WOFF or WOFF2).`);
	const most = font ? store.LIMITS.faceBytes : store.LIMITS.assetBytes;
	let bytes: Uint8Array;
	try {
		bytes = await fs.readBytes(path);
	} catch (e) {
		throw new DesignError(`Couldn't read ${path}: ${message(e)}`);
	}
	if (bytes.length > most) throw new DesignError(`${base} is ${store.mb(bytes.length)}: a design's ${font ? "font file" : "picture"} is ${most >> 20} MB at most. ${font ? "A WOFF2 of it, or one of fewer letters, is smaller." : "Scale it down first."}`);
	const data = `data:${mime};base64,${toBase64(bytes)}`;
	if (font) return addFont(w, base, bytes, data, o);
	const name = nameFrom(o.name ?? base, `picture.${ext}`);
	if (w.faces.some((x) => x.name === name)) throw new DesignError(`A font of this design is called ${name}: give the picture another name.`);
	const ref = await store.addAsset(w.id, name, data);
	const s = peek(w.id);
	if (s) await stage(s, "assets", await store.assets(w.id)).catch(() => {});
	return { text: `Added ${base} to "${w.title}" as ${ref}: name it in a frame's <img src="${ref}">, or in its stylesheet as url(${ref}).` };
}

/** Keeps a font with a design: from then on, any frame whose styles name its family is drawn in it. */
async function addFont(w: Work, base: string, bytes: Uint8Array, data: string, o: Asset): Promise<Out> {
	if (!fontKind(bytes)) throw new DesignError(`${base} isn't a font: its first bytes are none of a TrueType, OpenType, WOFF or WOFF2 file's.`);
	const read = readFace(bytes);
	const face = read ?? guessFace(base);
	const family = String(o.family ?? "").replace(/["\\\n\r,;{}<>]/g, "").trim().slice(0, 80);
	if (family) face.family = family;
	if (o.weight !== undefined && String(o.weight).trim()) {
		const weight = weightFrom(String(o.weight));
		if (!weight) throw new DesignError(`"${o.weight}" isn't a weight: 100 to 900, or a variable font's range, "100 900".`);
		face.weight = weight;
	}
	if (o.style) {
		if (!/^(normal|italic)$/.test(o.style)) throw new DesignError(`"${o.style}" isn't a font's style: normal or italic.`);
		face.style = o.style;
	}
	// One of the same family, weight and style is replaced by this.
	const same = w.faces.find((x) => x.family.toLowerCase() === face.family.toLowerCase() && x.weight === face.weight && x.style === face.style);
	const name = same?.name ?? freeName(w, nameFrom(o.name ?? base, "font"));
	const x = { ...face, name, bytes: bytes.length, data };
	store.checkFaces(w, [x]);
	const s = peek(w.id);
	// Tried on the canvas first: a file no browser reads is refused, not kept.
	if (s) {
		try {
			await stage(s, "face", x);
		} catch (e) {
			throw new DesignError(`The browser that draws designs couldn't read ${base}: ${message(e)}`);
		}
	}
	await store.addFace(w.id, x);
	bump();
	return { text: `${same ? "Replaced" : "Added"} the font ${face.family}, weight ${face.weight.replace(" ", " to ")}${face.style === "italic" ? ", italic" : ""}, ${same ? "in" : "to"} "${w.title}"${read || (family && o.weight !== undefined) ? "" : ` (told from the file's name: give family, weight or style if that's not it)`}. Name it as any font, font-family: "${face.family}": every frame that does is drawn in it, with nothing to link. Each other weight is a file of its own to add.` };
}

async function dropFont(w: Work, ref: string): Promise<Out> {
	const key = ref.replace(/^asset:/, "").trim().toLowerCase();
	const gone = w.faces.filter((x) => x.name === key || x.family.toLowerCase() === key);
	if (!gone.length) throw new DesignError(`"${w.title}" holds no font ${ref}${w.faces.length ? `: it has ${w.faces.map((x) => `${x.name} (${x.family} ${x.weight})`).join(", ")}` : ""}.`);
	const s = peek(w.id);
	for (const x of gone) {
		await store.removeFace(w.id, x.name);
		if (s) await stage(s, "noFace", x.name).catch(() => {});
	}
	bump();
	return { text: `Took ${gone.map((x) => x.name).join(", ")} out of "${w.title}".` };
}

export type Export = { design?: string; frame?: string; element?: string; format?: string; path?: string };

/** What an export is: its bytes, its file's extension, its frame's title, and what of the frame it couldn't keep. */
export type Exported = { bytes: Uint8Array | string; ext: string; title: string; notes?: string[] };

/** A frame's bytes in a format, or an element's in PNG and SVG: what an export writes, or the window saves. */
export async function exported(w: Work, frame: string, format: string, element?: string, thread = ""): Promise<Exported> {
	const s = await session(w.id, thread);
	const el = String(element ?? "").replace(/^#/, "");
	if (el && el !== "body" && format !== "svg" && format !== "png") throw new DesignError(`An element exports as svg or png; ${format} is of a whole frame (design_read with format "html" gives an element's HTML).`);
	if (format === "svg") {
		const r = await stage<{ svg: string; title: string; notes: string[] }>(s, "svg", frame, el);
		return { bytes: r.svg, ext: "svg", title: r.title, notes: r.notes };
	}
	if (format === "prototype") {
		const p = await stage<{ html: string; title: string }>(s, "prototype", frame);
		return { bytes: p.html, ext: "html", title: p.title };
	}
	const doc = await stage<{ html: string; w: number; h: number; title: string; lively: boolean }>(s, "document", frame);
	// A page that does something keeps doing it: its scripts and handlers live, as when it's played.
	if (format === "html") return { bytes: doc.lively ? (await stage<{ html: string }>(s, "document", frame, true)).html : doc.html, ext: "html", title: doc.title };
	if (format === "pdf") return { bytes: await capture(doc, { format: "pdf" }), ext: "pdf", title: doc.title };
	if (format !== "png") throw new DesignError(`${format} isn't a format a frame exports as: png, svg, pdf, html, or prototype (every frame of the design in one page that plays, from this one).`);
	const scale = doc.w * doc.h * 4 > 24_000_000 ? 1 : 2;
	return { bytes: await capture(doc, { scale, format: "png", element: el && el !== "body" ? el : undefined, pad: 0 }), ext: "png", title: doc.title };
}

export const fileName = (title: string) => title.replace(/[^\w.-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "frame";

/** Writes a frame, or an element of it, to a file, in the thread's folder unless the path says elsewhere; from a shell, "-" gives a text format as the command's output. */
export async function exportFrame(thread: string, o: Export, dir: string, shell = false): Promise<Out> {
	const w = workOf(thread, o.design);
	const f = frameOf(w, o.frame);
	const format = String(o.format ?? (o.path?.split(".").pop() ?? "png")).toLowerCase();
	if (format === "prototype" && o.path && !/\.html?$/i.test(o.path)) throw new DesignError("A prototype is an HTML page: give a path ending in .html.");
	const el = String(o.element ?? "").replace(/^#/, "");
	const out = await exported(w, f.id, format, el, thread);
	const what = format === "prototype" ? `the design, from frame ${f.id} "${f.title}", as one page that plays (its links go from frame to frame)` : el ? `#${el} of frame ${f.id} "${f.title}"` : `frame ${f.id} "${f.title}"`;
	const lines: string[] = [];
	if (format === "svg") lines.push("Its texts are text, its boxes shapes with their fills, strokes and shadows, its pictures and drawings in it: it opens in Figma, Illustrator or a browser, and needs the frame's fonts where it's opened.");
	if (out.notes?.length) lines.push(`What SVG can't draw as the frame does: ${out.notes.join("; ")}.`);
	if (shell && o.path?.trim() === "-") {
		if (typeof out.bytes !== "string") throw new DesignError(`A ${format} isn't text: give a path to write it to.`);
		return { text: out.bytes, notes: lines };
	}
	const path = join(dir, o.path?.trim() || `${fileName(el ? `${f.title}-${el}` : f.title)}.${out.ext}`);
	try {
		if (typeof out.bytes === "string") await fs.writeText(path, out.bytes);
		else await fs.writeBytes(path, out.bytes);
	} catch (e) {
		throw new DesignError(`Couldn't write ${path}: ${message(e)}`);
	}
	return { text: [`Wrote ${what} to ${path}${format === "html" ? ": one self-contained page, its element ids kept as data-d" : ""}.`, ...lines].join("\n") };
}

// ---- comments ----

export type Comments = { design?: string; all?: boolean; reply?: string; text?: string; resolve?: string; reopen?: string; frame?: string; element?: string };

export async function comments(thread: string, o: Comments, by: "agent" | "user" = "agent"): Promise<Out> {
	const w = workOf(thread, o.design);
	const said: string[] = [];
	if (o.reply) {
		const c = await store.reply(w.id, o.reply, o.text ?? "", by);
		said.push(`Replied to comment ${c.n}.`);
	} else if (o.text) {
		const f = frameOf(w, o.frame);
		const c = await store.addComment(w.id, { frame: f.id, el: (o.element ?? "").replace(/^#/, ""), text: o.text, by });
		said.push(`Added comment ${c.n} on frame ${f.id}.`);
	}
	if (o.resolve) said.push(`Resolved comment ${(await store.resolve(w.id, o.resolve, true)).n}.`);
	if (o.reopen) said.push(`Reopened comment ${(await store.resolve(w.id, o.reopen, false)).n}.`);
	if (said.length) {
		await repin(w.id);
		bump();
	}
	const list = (await store.comments(w.id)).filter((c) => o.all || !c.resolved);
	const lines = [...said, list.length ? `${o.all ? "Comments" : "Open comments"} on "${w.title}":` : `No ${o.all ? "" : "open "}comments on "${w.title}".`];
	for (const c of list) {
		const frame = w.frames.find((f) => f.id === c.frame);
		lines.push(`${c.n}. ${c.resolved ? "(resolved) " : ""}on frame ${c.frame}${frame ? ` "${frame.title}"` : ""}${c.el ? `, element #${c.el}` : ` at ${Math.round(c.x)},${Math.round(c.y)}`}, by ${c.by === "agent" ? "an agent" : "the user"}: ${c.text}`);
		for (const r of c.replies) lines.push(`   ${r.by === "agent" ? "agent" : "user"}: ${r.text}`);
	}
	if (list.some((c) => !c.resolved) && by === "agent") lines.push("Reply to each you act on (reply, text), and resolve it once it's done.");
	return { text: lines.join("\n") };
}

/** What an action's failure says to who asked. */
export const said = (e: unknown) => (e instanceof DesignError || e instanceof StageError || e instanceof ChromiumError ? e.message : `Failed: ${message(e)}`);

// ---- what the user draws and places on the canvas ----

/** A frame the user drew off every other with a tool: empty, named as the next of its kind, and selected. */
asks.frame = async (s: Session, r: { x: number; y: number; w: number; h: number; page: string }) => {
	const w = store.get(s.work);
	if (!w) return;
	const id = await serial(s, async () => {
		const id = await store.nextFrameId(w.id);
		const n = Math.max(0, ...w.frames.map((f) => Number(/^Frame (\d+)$/.exec(f.title)?.[1] ?? 0))) + 1;
		const put = await stage<PutResult>(s, "put", { id, page: store.pageIn(w, r.page), title: `Frame ${n}`, html: "", w: r.w, h: r.h, x: r.x, y: r.y });
		await record(s, "Draw frame", [put.frame]);
		return id;
	});
	await stage(s, "select", id, []);
	bump();
};

/** A picture dropped or pasted on the canvas: kept as the design's, and placed on the frame it was dropped on, else as a frame of its own. */
asks.picture = async (s: Session, p: { name: string; data: string; w: number; h: number; frame: string; x: number; y: number; page: string }) => {
	const w = store.get(s.work);
	if (!w) return;
	if (!/^data:image\/(png|jpeg|gif|webp|avif|svg\+xml)[;,]/.test(p.data)) throw new DesignError("That isn't a picture a design takes: PNG, JPEG, GIF, WebP, AVIF or SVG.");
	if (p.data.length > store.LIMITS.assetBytes * 1.4) throw new DesignError(`That picture is past ${store.LIMITS.assetBytes >> 20} MB.`);
	const have = await store.assets(w.id);
	const [stem, ext] = [p.name.replace(/\.[^.]*$/, "") || "picture", p.name.split(".").pop() || "png"];
	let name = `${stem}.${ext}`;
	for (let i = 2; have[name] && have[name] !== p.data; i++) name = `${stem}-${i}.${ext}`;
	const ref = await store.addAsset(w.id, name, p.data);
	await stage(s, "assets", await store.assets(w.id));
	const alt = stem.replace(/[-_]+/g, " ");
	if (p.frame && w.frames.some((f) => f.id === p.frame)) {
		await serial(s, () => stage(s, "placePicture", p.frame, ref, p.x, p.y, p.w, p.h, alt));
		return;
	}
	const k = Math.min(1, 1600 / Math.max(p.w, p.h));
	const fw = Math.max(16, Math.round(p.w * k));
	const fh = Math.max(16, Math.round(p.h * k));
	const id = await serial(s, async () => {
		const id = await store.nextFrameId(w.id);
		const put = await stage<PutResult>(s, "put", { id, page: store.pageIn(w, p.page), title: alt.slice(0, 60) || "Picture", html: `<style>body{margin:0}</style><img src="${ref}" alt="${alt.replace(/"/g, "")}" style="display:block;width:100%;height:100%;object-fit:cover">`, w: fw, h: fh, x: Math.round(p.x - fw / 2), y: Math.round(p.y - fh / 2) });
		await record(s, "Place picture", [put.frame]);
		return id;
	});
	await stage(s, "select", id, []);
	bump();
};
