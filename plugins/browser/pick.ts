// Picking: the user points at what they mean. While it's on, the
// pointer no longer reaches the page: the element under it is lit, a
// click picks it, and a drag marks an area. What was picked is told to
// the agent as the page's own words for it (its selector, HTML, styles,
// the component that made it and where its source is, as React, Vue and
// Svelte say in development) and a picture of it, which the panel adds
// to the thread's message.
import { ui, type FramebufferInput } from "swarm";
import { bump, evalIn, fromBase64, message, send, taking, type Picked, type Tab, type ThreadView } from "./browser";

type Point = { x: number; y: number };
type Rect = { x: number; y: number; width: number; height: number };

/**
 * The picker's mark in the page: one box over everything, which takes
 * no pointer, drawn where the page draws (Chromium's own inspector
 * overlay isn't in a headless page's picture). Blue round an element,
 * red round an area.
 */
const MARK = `(() => {
	let o = document.getElementById("__swarm_browser_pick");
	if (!o) {
		o = document.createElement("div");
		o.id = "__swarm_browser_pick";
		o.setAttribute("aria-hidden", "true");
		o.style.cssText = "position:fixed;z-index:2147483647;pointer-events:none;box-sizing:border-box;margin:0;padding:0;display:none;border-radius:2px";
		document.documentElement.appendChild(o);
	}
	return o;
})()`;
/** The element at a point, through the shadow roots over it. */
const AT = `((x, y) => {
	let el = document.elementFromPoint(x, y);
	for (let n = 0; el && el.shadowRoot && n < 8; n++) {
		const inner = el.shadowRoot.elementFromPoint(x, y);
		if (!inner || inner === el) break;
		el = inner;
	}
	return el;
})`;
const place = (r: string, color: string, fill: string) => `Object.assign(o.style, { display: "block", left: ${r}.x + "px", top: ${r}.y + "px", width: ${r}.width + "px", height: ${r}.height + "px", border: "2px solid ${color}", background: "${fill}" })`;
const HOVER = (p: Point) => `(() => { const o = ${MARK}; const el = ${AT}(${p.x}, ${p.y}); if (!el || el === document.documentElement) { o.style.display = "none"; return; } const r = el.getBoundingClientRect(); ${place("r", "rgb(66,133,244)", "rgba(66,133,244,0.16)")}; })()`;
const AREA = (r: Rect) => `(() => { const o = ${MARK}; const r = ${JSON.stringify(r)}; ${place("r", "rgb(234,67,53)", "rgba(234,67,53,0.06)")}; })()`;
const SHOW = (on: boolean) => `(() => { const o = document.getElementById("__swarm_browser_pick"); if (o) o.style.display = "${on ? "block" : "none"}"; })()`;
const CLEAR = `(() => { const o = document.getElementById("__swarm_browser_pick"); if (o) o.remove(); })()`;

const run = <T = unknown>(t: Tab, expression: string) => evalIn<T>(t, expression, 10_000);

/**
 * The picker in a page in the window, where the pointer goes to the page
 * itself: it takes the pointer and Esc before the page's own handlers,
 * marks what's under it as the panel's picker does, and keeps what was
 * picked (a point, an area, or nothing as Esc stops) for the plugin,
 * which asks for it a few times a second (TAKE).
 */
const PICKER = `(() => {
	const k = Symbol.for("swarm.browser.pick");
	if (window[k]) return true;
	const s = (window[k] = { result: null, down: null, off: null });
	const mark = () => ${MARK};
	const at = ${AT};
	const draw = (x, y) => {
		const o = mark();
		if (s.down && (Math.abs(x - s.down.x) > 6 || Math.abs(y - s.down.y) > 6)) {
			const r = { x: Math.min(x, s.down.x), y: Math.min(y, s.down.y), width: Math.abs(x - s.down.x), height: Math.abs(y - s.down.y) };
			${place("r", "rgb(234,67,53)", "rgba(234,67,53,0.06)")};
			return;
		}
		const el = at(x, y);
		if (!el || el === document.documentElement || el === o) { o.style.display = "none"; return; }
		const r = el.getBoundingClientRect();
		${place("r", "rgb(66,133,244)", "rgba(66,133,244,0.16)")};
	};
	const stop = (e) => { e.preventDefault(); e.stopImmediatePropagation(); };
	const on = {
		pointermove: (e) => { stop(e); draw(e.clientX, e.clientY); },
		pointerdown: (e) => { stop(e); if (e.button === 0) s.down = { x: e.clientX, y: e.clientY }; },
		pointerup: (e) => {
			stop(e);
			if (e.button !== 0 || !s.down) return;
			const a = s.down;
			s.down = null;
			const r = { x: Math.round(Math.min(a.x, e.clientX)), y: Math.round(Math.min(a.y, e.clientY)), width: Math.round(Math.abs(a.x - e.clientX)), height: Math.round(Math.abs(a.y - e.clientY)) };
			s.result = r.width > 6 || r.height > 6 ? { area: r, at: { x: e.clientX, y: e.clientY } } : { at: { x: e.clientX, y: e.clientY } };
		},
		mousedown: stop, mouseup: stop, click: stop, dblclick: stop, contextmenu: stop, auxclick: stop,
		keydown: (e) => { if (e.key === "Escape") { stop(e); s.result = { cancel: true }; } },
	};
	for (const [name, fn] of Object.entries(on)) addEventListener(name, fn, true);
	const cursor = document.createElement("style");
	cursor.textContent = "* { cursor: crosshair !important; }";
	document.documentElement.appendChild(cursor);
	s.off = () => { for (const [name, fn] of Object.entries(on)) removeEventListener(name, fn, true); cursor.remove(); };
	return true;
})()`;
/** What the page's picker picked since it was last asked: null for nothing yet, false for no picker there (a new document). */
const TAKE = `(() => { const s = window[Symbol.for("swarm.browser.pick")]; if (!s) return false; const r = s.result; s.result = null; return r; })()`;
const UNPICK = `(() => { const k = Symbol.for("swarm.browser.pick"); const s = window[k]; if (s) { s.off(); delete window[k]; } })()`;

type Taken = { at: Point; area?: Rect; cancel?: boolean } | { cancel: true; at?: undefined; area?: undefined };

/** Picks in a page in the window: its picker put in, and asked what it picked until picking stops. */
async function pickInPage(tv: ThreadView, t: Tab) {
	while (tv.picking && t.native) {
		try {
			const r = await run<Taken | null | false>(t, TAKE);
			if (r === false) await run(t, PICKER);
			else if (r?.cancel) {
				await setPicking(tv, t, false);
				return;
			} else if (r?.at) {
				await run(t, UNPICK).catch(() => {});
				await finish(tv, t, r.area ?? null, r.at);
				if (tv.picking) await run(t, PICKER).catch(() => {});
			}
		} catch {
			// Between two documents: the next document gets it.
		}
		await new Promise((r) => setTimeout(r, 120));
	}
	await run(t, UNPICK).catch(() => {});
}

/** The pointer while picking: where it went down, where it is, and whether the page is being asked. */
const state = new WeakMap<ThreadView, { down: Point | null; at: Point; busy: boolean; again: boolean }>();

const of = (tv: ThreadView) => {
	let s = state.get(tv);
	if (!s) state.set(tv, (s = { down: null, at: { x: 0, y: 0 }, busy: false, again: false }));
	return s;
};

/** Turns picking on or off for a thread's current tab. */
export async function setPicking(tv: ThreadView, t: Tab | null, on: boolean) {
	if (tv.picking === on) return;
	tv.picking = on;
	state.delete(tv);
	bump();
	if (on && t?.native) void pickInPage(tv, t);
	if (!on && !tv.picked && (t?.session || t?.native)) await run(t, CLEAR).catch(() => {});
}

/** Lets go of what was picked, and its mark. */
export async function dropPicked(tv: ThreadView, t: Tab | null) {
	tv.picked = null;
	bump();
	if (t?.session || t?.native) await run(t, CLEAR).catch(() => {});
}

const rectOf = (a: Point, b: Point): Rect => ({ x: Math.round(Math.min(a.x, b.x)), y: Math.round(Math.min(a.y, b.y)), width: Math.round(Math.abs(a.x - b.x)), height: Math.round(Math.abs(a.y - b.y)) });

/** Marks what the pointer is over, or the area dragged: one question to the page at a time, the latest place after it. */
async function mark(tv: ThreadView, t: Tab) {
	const s = of(tv);
	if (s.busy) {
		s.again = true;
		return;
	}
	s.busy = true;
	try {
		do {
			s.again = false;
			const r = s.down ? rectOf(s.down, s.at) : null;
			await run(t, r && (r.width > 6 || r.height > 6) ? AREA(r) : HOVER(s.at));
		} while (s.again && tv.picking);
	} catch {
		// The page changed under the pointer.
	} finally {
		s.busy = false;
	}
}

taking.input = (tv: ThreadView, t: Tab, e: FramebufferInput, at: Point): boolean => {
	if (!tv.picking) return false;
	if (e.type === "key") {
		if (e.down && e.key === "Escape") void setPicking(tv, t, false);
		return true;
	}
	if (e.type !== "pointer") return false;
	if (e.wheel) return false; // the page still scrolls, to what's meant
	const s = of(tv);
	s.at = at;
	const pressed = (e.buttons & 1) !== 0;
	if (pressed && !s.down) s.down = at;
	if (!pressed && s.down) {
		const r = rectOf(s.down, at);
		s.down = null;
		void finish(tv, t, r.width > 6 || r.height > 6 ? r : null, at);
		return true;
	}
	void mark(tv, t);
	return true;
};

/** What the page says of an element: run in the page, on the element. */
const DESCRIBE = `function () {
	const el = this.nodeType === 1 ? this : this.parentElement;
	if (!el) return null;
	const esc = (s) => (window.CSS && CSS.escape ? CSS.escape(s) : s);
	const selector = (e) => {
		const parts = [];
		for (let n = e; n && n.nodeType === 1 && parts.length < 6; n = n.parentElement) {
			if (n.id) { parts.unshift("#" + esc(n.id)); break; }
			let p = n.localName;
			const cls = [...n.classList].filter((c) => c.length < 40).slice(0, 2);
			if (cls.length) p += "." + cls.map(esc).join(".");
			const same = n.parentElement ? [...n.parentElement.children].filter((x) => x.localName === n.localName) : [];
			if (same.length > 1) p += ":nth-of-type(" + (same.indexOf(n) + 1) + ")";
			parts.unshift(p);
			if (n === document.body) break;
		}
		return parts.join(" > ");
	};
	const cs = getComputedStyle(el);
	const styles = {};
	for (const k of ["display", "position", "color", "background-color", "font-family", "font-size", "font-weight", "line-height", "margin", "padding", "border", "border-radius", "gap", "flex-direction", "justify-content", "align-items", "opacity", "z-index", "overflow"]) {
		const v = cs.getPropertyValue(k);
		if (v && v !== "normal" && v !== "none" && v !== "auto" && v !== "0px" && v !== "rgba(0, 0, 0, 0)" && v !== "static" && v !== "visible" && v !== "1") styles[k] = v;
	}
	// Who made it, innermost first: React's fibers, Vue's components, Svelte's meta, as development builds keep them.
	const made = [];
	const frame = (stack) => {
		for (const l of String(stack || "").split("\\n")) {
			const m = /\\(?((?:https?:\\/\\/[^/]+)?\\/[^\\s():]+?):(\\d+):\\d+\\)?$/.exec(l.trim());
			if (m && !/node_modules|\\/react(-dom)?[./]|chunk-/.test(m[1])) return { file: m[1].replace(/^https?:\\/\\/[^/]+/, "").replace(/\\?.*$/, ""), line: Number(m[2]) };
		}
		return null;
	};
	try {
		const key = Object.keys(el).find((k) => k.startsWith("__reactFiber$") || k.startsWith("__reactInternalInstance$"));
		for (let f = key ? el[key] : null; f && made.length < 6; f = f.return) {
			const t = f.type;
			const name = typeof t === "function" ? t.displayName || t.name : t && typeof t === "object" ? t.displayName || (t.render && (t.render.displayName || t.render.name)) || (t.type && (t.type.displayName || t.type.name)) : null;
			if (!name) continue;
			const src = f._debugSource ? { file: f._debugSource.fileName, line: f._debugSource.lineNumber } : frame(f._debugStack && f._debugStack.stack);
			made.push({ name, file: src ? src.file : null, line: src ? src.line : null });
		}
		for (let n = el; n && !made.length; n = n.parentElement) {
			for (let c = n.__vueParentComponent; c && made.length < 6; c = c.parent) made.push({ name: (c.type && (c.type.name || c.type.__name)) || "Anonymous", file: (c.type && c.type.__file) || null, line: null });
			const sv = n.__svelte_meta && n.__svelte_meta.loc;
			if (sv && !made.length) made.push({ name: "Svelte", file: sv.file, line: sv.line });
		}
	} catch {}
	const r = el.getBoundingClientRect();
	const text = (el.innerText || el.value || el.getAttribute("aria-label") || el.getAttribute("alt") || "").trim().replace(/\\s+/g, " ");
	return {
		tag: el.localName,
		selector: selector(el),
		text: text.slice(0, 300),
		html: el.outerHTML.length > 2400 ? el.outerHTML.slice(0, 2400) + "…" : el.outerHTML,
		rect: { x: Math.round(r.x), y: Math.round(r.y), width: Math.round(r.width), height: Math.round(r.height) },
		styles,
		made,
		role: el.getAttribute("role") || "",
		title: document.title,
		url: location.href,
		viewport: { width: innerWidth, height: innerHeight },
	};
}`;

type Described = {
	tag: string;
	selector: string;
	text: string;
	html: string;
	rect: { x: number; y: number; width: number; height: number };
	styles: Record<string, string>;
	made: { name: string; file: string | null; line: number | null }[];
	role: string;
	title: string;
	url: string;
	viewport: { width: number; height: number };
};

/** What the page says of the element at a point. */
const describe = (t: Tab, p: Point) => run<Described | null>(t, `(() => { const el = ${AT}(${Math.round(p.x)}, ${Math.round(p.y)}); return el ? (${DESCRIBE}).call(el) : null; })()`).then((d) => d ?? null);

const where = (m: Described["made"][number]) => (m.file ? ` (${m.file}${m.line ? `:${m.line}` : ""})` : "");

/** An element as the agent reads it. */
export function elementMarkdown(d: Described): string {
	const lines = [
		`# Picked element: <${d.tag}>${d.text ? ` "${d.text.slice(0, 80)}"` : ""}`,
		"",
		`The user picked this element in the Browser panel, on ${d.title || "a page"} (${d.url}).`,
		"",
		`- Selector: \`${d.selector}\``,
		`- Box: ${d.rect.width}×${d.rect.height} at ${d.rect.x},${d.rect.y}, in a viewport of ${d.viewport.width}×${d.viewport.height}`,
	];
	if (d.role) lines.push(`- Role: ${d.role}`);
	if (d.made.length) lines.push(`- Component: ${d.made.map((m) => `${m.name}${where(m)}`).join(" ← ")}`);
	if (d.text) lines.push(`- Text: ${d.text}`);
	const styles = Object.entries(d.styles);
	if (styles.length) lines.push("", "## Computed styles", "", "```css", ...styles.map(([k, v]) => `${k}: ${v};`), "```");
	lines.push("", "## HTML", "", "```html", d.html, "```", "");
	return lines.join("\n");
}

async function shot(t: Tab, clip: { x: number; y: number; width: number; height: number }): Promise<Uint8Array | null> {
	if (clip.width < 1 || clip.height < 1) return null;
	try {
		// The window pictures all the page shows: the mark says where.
		if (t.native) return await t.native.capture();
		const r = await send<{ data: string }>(t, "Page.captureScreenshot", { format: "png", clip: { ...clip, scale: 1 } }, 20_000);
		return fromBase64(r.data);
	} catch {
		return null;
	}
}

/** Ends a pick: the element where the pointer was let go, or the area dragged over. */
async function finish(tv: ThreadView, t: Tab, area: Rect | null, at: Point) {
	try {
		const z = tv.size;
		if (area) {
			// The page with the area outlined, and what's in it by name.
			await run(t, AREA(area));
			const image = await shot(t, { x: 0, y: 0, width: z.width, height: z.height });
			const inside: Described[] = [];
			for (const [fx, fy] of [[0.5, 0.5], [0.25, 0.25], [0.75, 0.25], [0.25, 0.75], [0.75, 0.75]] as const) {
				const d = await describe(t, { x: area.x + area.width * fx, y: area.y + area.height * fy }).catch(() => null);
				if (d && !inside.some((x) => x.selector === d.selector)) inside.push(d);
			}
			const first = inside[0];
			const markdown = [
				"# Marked area of a page",
				"",
				`The user marked an area in the Browser panel, on ${first?.title || t.title || "a page"} (${first?.url || t.url}): ${area.width}×${area.height} at ${area.x},${area.y}, in a viewport of ${z.width}×${z.height}. The picture beside this file shows the page with the area outlined in red.`,
				"",
				"## What's in it",
				"",
				...inside.map((d) => `- \`${d.selector}\`${d.text ? `: ${d.text.slice(0, 120)}` : ""}${d.made[0] ? ` — ${d.made[0].name}${where(d.made[0])}` : ""}`),
				"",
			].join("\n");
			tv.picked = { title: "Marked area", detail: `${area.width}×${area.height} on ${first?.title || t.title || t.url}`, name: "marked-area", markdown, image };
		} else {
			const d = await describe(t, at);
			if (!d) return;
			// Its picture without the mark, a little of what's around it; in the window, all of it with the mark.
			if (!t.native) await run(t, SHOW(false));
			else await run(t, HOVER(at));
			const pad = 8;
			const x = Math.max(0, d.rect.x - pad);
			const y = Math.max(0, d.rect.y - pad);
			const image = await shot(t, { x, y, width: Math.min(z.width - x, d.rect.width + 2 * pad), height: Math.min(z.height - y, d.rect.height + 2 * pad) });
			await run(t, HOVER(at)).catch(() => {});
			const made = d.made[0];
			tv.picked = {
				title: `<${d.tag}>${d.text ? ` “${d.text.slice(0, 40)}${d.text.length > 40 ? "…" : ""}”` : ""}`,
				detail: made ? `${made.name}${where(made)}` : d.selector,
				name: `picked-${d.tag}`,
				markdown: elementMarkdown(d),
				image,
			};
		}
		tv.picking = false;
		state.delete(tv);
	} catch (e) {
		ui.toast(`Couldn't pick that: ${message(e)}`);
	}
	bump();
}
