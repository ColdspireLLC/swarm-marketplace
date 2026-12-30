// Marking a page: while it's on, the user points at what they mean, element
// by element, area by area, or drawing over the page, and writes what's
// wrong with each. The page draws the marks and tells what's done
// (markpage.ts); they're kept here, by tab, so that the page loading again
// or making its elements anew leaves them. Then they go in the thread's
// message (ui.quote), each with what the agent needs: an element's selector,
// HTML and styles, the component that made it and where its source is, as
// React, Vue and Svelte say in development, and a picture of the place.
import { image, ui } from "swarm";
import { activeTab, bump, evalIn, everyWindow, fromBase64, message, pngSize, send, threadView, type Tab, type ThreadView } from "./browser";
import { INSTALL, PASS, POSE, REMOVE, SYNC, TAKE, UNPOSE, type Box, type Described, type Done, type PageMark, type Tool, type Took } from "./markpage";

export type { Tool } from "./markpage";

export type Mark = PageMark & {
	/** The page it's on: its address without what's after #, and its title then. */
	url: string;
	title: string;
	/** What the user wrote of it. */
	note: string;
	/** Its element, as the page said it was, or those in its area. */
	about: Described | null;
	inside: Described[];
	/** A picture of the place, and whether what's drawn there changed since. */
	image: Uint8Array | null;
	stale: boolean;
	/** Its element isn't on the page any more. */
	lost: boolean;
	size: { width: number; height: number };
};

/** A tab being marked. */
export type Marking = {
	tool: Tool;
	marks: Mark[];
	/** The mark whose note is open, "" for none, and where it is in the page's viewport. */
	open: string;
	at: Box | null;
	view: { width: number; height: number };
	/** The marks as they were before each thing done, for Undo: their notes are as they are. */
	before: Mark[][];
	/** The last thing done in the page that's in the marks. */
	seen: number;
	/** Pictures being taken. */
	taking: number;
	queue: Promise<void>;
	/** When the user last did something with it. */
	used: number;
};

type Quotes = Parameters<typeof ui.quote>[1];

/** The most a page has: what a message takes at once, with a drawing. */
const MOST = 19;

const here = (t: Tab) => t.url.replace(/#.*$/, "");
export const numbered = (m: Marking) => m.marks.filter((x) => x.kind !== "drawing");
const awake = (t: Tab) => !!(t.session || t.native);
const run = <T = unknown>(t: Tab, script: string) => evalIn<T>(t, script, 10_000);

/** Numbers the marks as they come: what's drawn has none. */
function number(m: Marking) {
	let n = 0;
	for (const x of m.marks) x.n = x.kind === "drawing" ? 0 : ++n;
}

/** Has the page show the marks as they are now, those of this page. */
async function show(t: Tab) {
	const m = t.marks;
	if (!m || !awake(t)) return;
	const marks = m.marks.filter((x) => x.url === here(t)).map(({ id, kind, n, way, cls, text, box, strokes }) => ({ id, kind, n, way, cls, text, box, strokes }));
	await run(t, SYNC({ tool: m.tool, open: m.open, seen: m.seen, marks })).catch(() => {}); // between two documents: the next gets them
}

function changed(t: Tab) {
	if (t.marks) {
		t.marks.used = Date.now();
		number(t.marks);
	}
	bump();
	void show(t);
}

/** Turns marking on for a tab. */
export function startMarking(t: Tab) {
	if (t.marks) return;
	const m: Marking = { tool: "pick", marks: [], open: "", at: null, view: { width: 0, height: 0 }, before: [], seen: 0, taking: 0, queue: Promise.resolve(), used: Date.now() };
	t.marks = m;
	bump();
	// Every window's: the page is marked on whichever shows it.
	everyWindow(() => void follow(t, m));
}

/** Turns marking off, the marks with it. */
export async function stopMarking(t: Tab) {
	t.marks = null;
	bump();
	if (awake(t)) await run(t, REMOVE).catch(() => {});
}

/** Turns it off as the user asks, asking them first where they wrote something. */
export async function leaveMarking(t: Tab) {
	const m = t.marks;
	if (!m) return;
	const notes = m.marks.filter((x) => x.note.trim()).length;
	if (notes) {
		const all = m.marks.length;
		const yes = await ui.confirm({ title: "Leave without your marks?", text: `${all === 1 ? "The mark goes" : `All ${all} marks go`}, with ${notes === 1 ? "the note" : `the ${notes} notes`} you wrote.`, action: "Leave", danger: true });
		if (!yes || t.marks !== m) return;
	}
	await stopMarking(t);
}

/** Asks the page what the user did, until marking stops: a page that loads again is given the marks again. */
async function follow(t: Tab, m: Marking) {
	while (t.marks === m) {
		if (awake(t) && !t.dialog) {
			try {
				const r = await run<Took | false>(t, TAKE);
				if (t.marks !== m) break;
				if (r === false) {
					m.seen = 0;
					await run(t, INSTALL);
					await show(t);
				} else if (r) take(t, m, r);
			} catch {
				// Between two documents: the next gets it.
			}
		}
		if (t.marks !== m) break; // the tab closed with it, or its thread went
		const tv = threadView(t.thread);
		await new Promise((r) => setTimeout(r, tv.shown || t.shown ? 120 : 1000));
	}
	if (!t.marks && awake(t)) await run(t, REMOVE).catch(() => {});
}

const NOWHERE: Box = { x: 0, y: 0, width: 0, height: 0 };

/** Takes in what the user did in the page. */
function take(t: Tab, m: Marking, r: Took) {
	let news = false;
	const was = JSON.stringify([m.at, m.view]);
	m.view = r.view;
	for (const d of r.done) {
		m.seen = Math.max(m.seen, d.seq);
		news = true;
		done(t, m, d);
	}
	m.at = r.open;
	for (const x of m.marks) {
		const lost = x.url === here(t) && r.lost.includes(x.id);
		if (lost !== x.lost) {
			x.lost = lost;
			bump();
		}
	}
	if (news) changed(t);
	else if (m.open && JSON.stringify([m.at, m.view]) !== was) bump();
}

function done(t: Tab, m: Marking, d: Done) {
	const base = { url: here(t), title: t.title, note: "", about: null, inside: [], image: null, stale: true, lost: false, way: [], cls: "", text: "", strokes: [], n: 0, size: m.view };
	const keep = (x: Mark) => {
		if (x.kind !== "drawing" && numbered(m).length >= MOST) {
			ui.toast(`${MOST} marks at most in one message: add these first.`);
			return;
		}
		remember(m);
		m.marks = [...m.marks, x];
		picture(t, m, x.id);
	};
	switch (d.type) {
		case "element": {
			const about = d.about as Described;
			keep({ ...base, id: d.id, kind: "element", way: d.way, cls: d.cls, text: about.text, box: d.box, about, title: about.title });
			if (d.note && m.marks.some((x) => x.id === d.id)) m.open = d.id;
			return;
		}
		case "region":
			return keep({ ...base, id: d.id, kind: "region", box: d.box, inside: d.inside as Described[] });
		case "stroke": {
			// What's drawn on a page is one mark, however many strokes.
			const had = m.marks.find((x) => x.kind === "drawing" && x.url === here(t));
			if (!had) return keep({ ...base, id: `d${Date.now().toString(36)}`, kind: "drawing", box: d.box, strokes: [d.points] });
			remember(m);
			const grown = union(had.box, d.box);
			m.marks = m.marks.map((x) => (x === had ? { ...x, box: grown, strokes: [...x.strokes, d.points], stale: true } : x));
			picture(t, m, had.id);
			for (const x of m.marks) if (x.kind === "region" && x.url === here(t) && meet(x.box, d.box)) picture(t, m, x.id);
			return;
		}
		case "open":
			m.open = m.marks.find((x) => x.id === d.id)?.id ?? (d.id ? (m.marks.find((x) => x.kind === "drawing" && x.url === here(t))?.id ?? "") : "");
			return;
		case "undo":
			return back(t, m);
		case "escape":
			if (m.open) m.open = "";
			else if (!m.marks.some((x) => x.note.trim())) void stopMarking(t);
			else ui.toast("Your marks have notes: press the pencil again to leave them.");
	}
}

const union = (a: Box, b: Box): Box => {
	const x = Math.min(a.x, b.x);
	const y = Math.min(a.y, b.y);
	return { x, y, width: Math.max(a.x + a.width, b.x + b.width) - x, height: Math.max(a.y + a.height, b.y + b.height) - y };
};
const meet = (a: Box, b: Box) => a.x <= b.x + b.width && b.x <= a.x + a.width && a.y <= b.y + b.height && b.y <= a.y + a.height;

function remember(m: Marking) {
	m.before = [...m.before.slice(-49), m.marks];
}

function back(t: Tab, m: Marking) {
	const was = m.before.pop();
	if (!was) return;
	// A note is what the user wrote since: it stays with its mark.
	m.marks = was.map((x) => {
		const now = m.marks.find((y) => y.id === x.id);
		return now ? { ...x, note: now.note, lost: now.lost } : x;
	});
	if (!m.marks.some((x) => x.id === m.open)) m.open = "";
	for (const x of m.marks) if (x.kind !== "element" && x.url === here(t)) picture(t, m, x.id);
}

/** Takes back the last thing marked, drawn or removed. */
export function undo(t: Tab) {
	if (!t.marks) return;
	back(t, t.marks);
	changed(t);
}

export function setTool(t: Tab, tool: Tool) {
	if (!t.marks) return;
	t.marks.tool = tool;
	changed(t);
}

export function openNote(t: Tab, id: string) {
	if (!t.marks) return;
	t.marks.open = id;
	changed(t);
}

export function writeNote(t: Tab, id: string, note: string) {
	const x = t.marks?.marks.find((y) => y.id === id);
	if (!x) return;
	x.note = note.slice(0, 8000);
	t.marks!.used = Date.now();
}

export function removeMark(t: Tab, id: string) {
	const m = t.marks;
	if (!m) return;
	remember(m);
	m.marks = m.marks.filter((x) => x.id !== id);
	m.open = "";
	changed(t);
}

/** Takes a mark's picture, one at a time: of the place in sight, with the marks on it. One out of sight keeps the one it had. */
function picture(t: Tab, m: Marking, id: string) {
	m.taking++;
	const go = async () => {
		if (t.marks !== m || !awake(t)) return;
		// Its number is on it first.
		await show(t);
		const at = await run<(Box & { vw: number; vh: number }) | null>(t, POSE(id));
		try {
			const clip = at && around(at, m.marks.find((x) => x.id === id)?.kind === "drawing" ? 40 : 10);
			if (!clip) return;
			const shot = await capture(t, clip, at.vw);
			const x = m.marks.find((y) => y.id === id);
			if (x) {
				x.image = shot;
				x.stale = false;
			}
		} finally {
			await run(t, UNPOSE).catch(() => {});
		}
	};
	m.queue = m.queue
		.then(() => Promise.race([go(), new Promise<void>((r) => setTimeout(r, 8000))]))
		.catch((e) => console.warn(`a mark's picture: ${message(e)}`))
		.then(() => {
			m.taking--;
			bump();
		});
}

/** What of the viewport a picture of a place in it has: a little around it. */
function around(b: Box & { vw: number; vh: number }, pad: number): Box | null {
	const x = Math.max(0, Math.floor(b.x - pad));
	const y = Math.max(0, Math.floor(b.y - pad));
	const width = Math.min(b.vw, Math.ceil(b.x + b.width + pad)) - x;
	const height = Math.min(b.vh, Math.ceil(b.y + b.height + pad)) - y;
	return width > 4 && height > 4 ? { x, y, width, height } : null;
}

/** A picture of a part of what a page shows, vw of its points wide: cut out of all of it, since a part asked of Chromium has the page, and the panel's picture of it, that size for a moment. */
async function capture(t: Tab, clip: Box, vw: number): Promise<Uint8Array> {
	const all = t.native ? await t.native.capture() : fromBase64((await send<{ data: string }>(t, "Page.captureScreenshot", { format: "png" }, 20_000)).data);
	const k = (pngSize(all)?.width ?? vw) / vw;
	return image.crop(all, { x: clip.x * k, y: clip.y * k, width: clip.width * k, height: clip.height * k });
}

// ---- in words ----

/** What a mark is called: "td.tax-line", "An area of the page". */
export function nameOf(x: Mark): string {
	if (x.kind === "region") return "An area of the page";
	if (x.kind === "drawing") return "Drawn on the page";
	const last = x.about?.selector.split(" > ").pop() ?? "";
	const cls = /\.(?:\\.|[\w-])+/.exec(last.replace(/:nth-of-type\(\d+\)$/, ""))?.[0] ?? "";
	return last.startsWith("#") ? `${x.about!.tag}${last}` : `${x.about?.tag ?? "element"}${cls}`;
}

const short = (s: string, most: number) => (s.length > most ? `${s.slice(0, most).trimEnd()}…` : s);

/** What its chip says: its name, and an element's words after it. */
export const labelOf = (x: Mark) => short(nameOf(x), 40) + (x.kind === "element" && x.text ? ` · “${short(x.text, 24)}”` : "");

const where = (m: Described["made"][number]) => (m.file ? ` (${m.file}${m.line ? `:${m.line}` : ""})` : "");
/** A fence no line of text closes. */
const fence = (text: string, lang: string) => {
	let f = "```";
	while (text.includes(f)) f += "`";
	return `${f}${lang}\n${text}\n${f}`;
};
/** A page's words on a line, in the agent's reading the page's. */
const quoted = (s: string, most: number) => JSON.stringify(short(s, most));

/** A mark as the agent reads it: the user's note first, then the page's own words for what it is. */
export function told(x: Mark): string {
	const out: string[] = [];
	if (x.note.trim()) out.push(`The user's note: ${x.note.trim()}`, "");
	const page = `${x.title ? `${quoted(x.title, 120)}, ` : ""}${x.url}`;
	const size = x.size.width ? `, in a viewport of ${x.size.width}×${x.size.height}` : "";
	const box = `${x.box.width}×${x.box.height} at ${x.box.x},${x.box.y} of the page${size}`;
	const d = x.about;
	if (x.kind === "element" && d) {
		out.push(`Marked in the Browser panel, on ${page}${x.lost ? ". The page has no such element any more: this is as it was" : ""}.`, "");
		out.push(`- Selector: \`${d.selector}\``, `- Box: ${box}`);
		if (d.role) out.push(`- Role: ${quoted(d.role, 60)}`);
		if (d.made.length) out.push(`- Component: ${d.made.map((c) => `${c.name}${where(c)}`).join(" ← ")}`);
		if (d.text) out.push(`- Text: ${quoted(d.text, 300)}`);
		const styles = Object.entries(d.styles);
		if (styles.length) out.push(`- Computed styles: \`${styles.map(([k, v]) => `${k}: ${v}`).join("; ").replaceAll("`", "'")}\``);
		out.push("", fence(short(d.html, 1600), "html"));
	} else {
		out.push(x.kind === "region" ? `An area marked in the Browser panel, on ${page}: ${box}.` : `Drawn over the page by hand in the Browser panel, in red, on ${page}: ${box}.`);
		if (x.inside.length) out.push("", "In it:", "", ...x.inside.map((i) => `- \`${i.selector}\`${i.text ? `: ${quoted(i.text, 120)}` : ""}${i.made[0] ? ` — ${i.made[0].name}${where(i.made[0])}` : ""}`));
	}
	if (x.image) out.push("", x.kind === "element" ? "A picture of it, with its mark:" : "A picture of the place, with the marks on it:");
	return out.join("\n");
}

/** The marks as the agent gets them, in order, numbered as the user sees them; what's drawn is last. */
function quotes(m: Marking): Quotes {
	const all = [...numbered(m), ...m.marks.filter((x) => x.kind === "drawing")];
	return all.map((x) => ({ label: labelOf(x), ...(x.n ? { mark: String(x.n) } : { icon: "pencil" as const }), text: told(x), images: x.image ? [x.image] : [] }));
}

/** Whether the marks can go in the message: there are some, and their pictures are taken. */
export const ready = (m: Marking) => m.marks.length > 0 && m.taking === 0;

/** Puts the marks in the thread's message, or sends it with them: nothing waits, since only the user's own press may. */
export function deliver(t: Tab, now: boolean) {
	const m = t.marks;
	if (!m || !ready(m)) return;
	if (!ui.quote(t.thread, quotes(m), { send: now })) {
		ui.toast("Couldn't add your marks to the message: press it again.");
		return;
	}
	void stopMarking(t);
}

/** The agent's input is the page's, not marks, where it acts on a page left being marked. */
export async function letPass(t: Tab) {
	if (t.marks && awake(t)) await run(t, PASS).catch(() => {});
}

/** The thread's marks for its agent: those on its current tab, or on the tab named. */
export const marksOf = (tv: ThreadView, id?: string) => (id ? tv.tabs.find((x) => x.id === id) : activeTab(tv))?.marks ?? null;
