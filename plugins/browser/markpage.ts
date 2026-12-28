// Marking, in the page: what the user points at is outlined and numbered
// where the page draws, in either engine, so the outlines scroll with it
// and are in its pictures. While it's on, the page's own handlers hear no
// pointer: a click marks the element under it, a drag an area or a stroke.
// What the user did is kept for the plugin, which asks a few times a second
// (TAKE) and answers with the marks as they are (SYNC), marks.ts.

/** What the page is told of a mark: its place is in the document's own points, which a scroll leaves. */
export type PageMark = { id: string; kind: "element" | "region" | "drawing"; n: number; way: string[]; cls: string; text: string; box: Box; strokes: number[][] };
export type Box = { x: number; y: number; width: number; height: number };
export type Tool = "pick" | "region" | "draw" | "comment";

/** What the user did in the page since it was last asked. */
export type Done =
	| { type: "element"; id: string; seq: number; way: string[]; cls: string; box: Box; about: unknown; note: boolean }
	| { type: "region"; id: string; seq: number; box: Box; inside: unknown[] }
	| { type: "stroke"; seq: number; box: Box; points: number[] }
	| { type: "open"; id: string; seq: number }
	| { type: "escape" | "undo"; seq: number };

/** What the page answers: what was done, where the mark whose note is open is in the viewport, and the marks whose element is gone. */
export type Took = { done: Done[]; open: Box | null; view: { width: number; height: number }; lost: string[] };

const KEY = `Symbol.for("swarm.browser.marks")`;
const BLUE = "#2f6bea";
const RED = "#d63a32";
const GREY = "#8a8a85";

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

/** An element as the page describes it. */
export type Described = {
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

/** Puts marking in a page: true once it's there. The marks come with SYNC. */
export const INSTALL = `(() => {
	const k = ${KEY};
	if (window[k]) return true;
	const describe = ${DESCRIBE};
	const s = (window[k] = { tool: "pick", marks: [], mine: [], els: new Map(), done: [], seq: 0, open: "", down: null, line: null, hover: null, born: Date.now(), pass: 0, lost: new Set(), shot: false });
	const host = document.createElement("div");
	host.id = "__swarm_browser_marks";
	host.setAttribute("aria-hidden", "true");
	host.style.cssText = "all:initial;position:absolute;left:0;top:0;width:0;height:0;margin:0;padding:0;border:0;overflow:visible;background:none;z-index:2147483647;pointer-events:none;display:block";
	const root = host.attachShadow({ mode: "closed" });
	// Sheets made in script, which a page's own policy of styles lets be.
	const sheet = (text) => { const c = new CSSStyleSheet(); c.replaceSync(text); return c; };
	root.adoptedStyleSheets = [sheet("div,svg{position:absolute;box-sizing:border-box;pointer-events:none}.m{border:2px solid ${BLUE};border-radius:4px;background:rgba(47,107,234,.08)}.m.r{border-style:dashed}.m.h{border-color:rgba(47,107,234,.55)}.m.o{box-shadow:0 0 0 3px rgba(47,107,234,.25)}.m.l{border:2px dashed ${GREY};background:rgba(138,138,133,.08)}.b{width:20px;height:20px;border-radius:20px;background:${BLUE};color:#fff;font:600 11px/20px ui-sans-serif,system-ui,sans-serif;text-align:center}.l .b{background:${GREY}}svg{left:0;top:0;width:1px;height:1px;overflow:visible}path{fill:none;stroke:${RED};stroke-width:2.5;stroke-linecap:round;stroke-linejoin:round}.shot .m{background:none;box-shadow:none}.shot .m.h{display:none}")];
	const layer = document.createElement("div");
	root.append(layer);
	// Frames and disabled controls keep their pointer to themselves: not while marking.
	const cursor = sheet("*{cursor:crosshair!important}");
	const guard = sheet("iframe,embed,object,:disabled{pointer-events:none!important}");
	const put = () => {
		if (!host.isConnected) document.documentElement.appendChild(host);
		if (!document.adoptedStyleSheets.includes(guard)) document.adoptedStyleSheets = [...document.adoptedStyleSheets, cursor, guard];
		// Over a dialog of the page's, which is over everything else.
		let modal = null;
		try { modal = document.querySelector("dialog:modal, :fullscreen"); } catch {}
		if (modal !== s.modal && host.showPopover) {
			s.modal = modal;
			try {
				if (host.matches(":popover-open")) host.hidePopover();
				if (modal) { host.setAttribute("popover", "manual"); host.showPopover(); } else host.removeAttribute("popover");
			} catch {}
		}
	};
	const at = (x, y) => {
		const held = document.querySelector("iframe,embed,object,:disabled");
		if (held) guard.disabled = true;
		let el = document.elementFromPoint(x, y);
		for (let n = 0; el && el.shadowRoot && n < 8; n++) {
			const inner = el.shadowRoot.elementFromPoint(x, y);
			if (!inner || inner === el) break;
			el = inner;
		}
		if (held) guard.disabled = false;
		return el === document.documentElement ? null : el;
	};
	// Where an element is, for a page that loads again: a path of selectors, one for each shadow root it's under.
	const esc = (v) => (window.CSS && CSS.escape ? CSS.escape(v) : v);
	const wayOf = (el) => {
		const way = [];
		for (let e = el; e; ) {
			const r = e.getRootNode();
			const parts = [];
			for (let n = e; n && n.nodeType === 1; n = n.parentElement) {
				if (n.id && r.querySelectorAll("#" + esc(n.id)).length === 1) { parts.unshift("#" + esc(n.id)); break; }
				const same = n.parentNode ? [...n.parentNode.children].filter((x) => x.localName === n.localName) : [];
				parts.unshift(esc(n.localName) + (same.length > 1 ? ":nth-of-type(" + (same.indexOf(n) + 1) + ")" : ""));
			}
			way.unshift(parts.join(" > "));
			e = r.host || null;
		}
		return way;
	};
	const classes = (el) => [...el.classList].sort().join(" ");
	const said = (el) => (el.innerText || el.value || el.getAttribute("aria-label") || el.getAttribute("alt") || "").trim().replace(/\\s+/g, " ").slice(0, 300);
	const find = (m) => {
		let r = document, el = null;
		try {
			for (const step of m.way) {
				el = r && r.querySelector(step);
				r = el && el.shadowRoot;
			}
		} catch { el = null; }
		const last = m.way[m.way.length - 1] || "";
		const like = (e) => said(e) === m.text || (!!m.cls && classes(e) === m.cls) || (!!e.id && last === "#" + esc(e.id));
		if (el && like(el)) return el;
		// Moved: the one of its kind that says the same.
		const tag = (/([a-z][\\w-]*)(?::nth-of-type\\(\\d+\\))?$/i.exec(last) || [])[1];
		if (!tag || last.startsWith("#") || !m.text || m.way.length > 1) return null;
		const all = [...document.querySelectorAll(tag)].filter((e) => classes(e) === m.cls && said(e) === m.text);
		return all.length === 1 ? all[0] : null;
	};
	const origin = () => host.getBoundingClientRect();
	const toDoc = (r) => { const o = origin(); return { x: Math.round(r.x - o.x), y: Math.round(r.y - o.y), width: Math.round(r.width), height: Math.round(r.height) }; };
	// What scrolls an element out of sight inside the page.
	const clips = (el) => {
		const out = [];
		for (let n = el.parentElement; n && n !== document.body && n !== document.documentElement; n = n.parentElement) if (getComputedStyle(n).overflow !== "visible") out.push(n);
		return out;
	};
	const shown = (el, r) => clips(el).every((c) => { const b = c.getBoundingClientRect(); return b.right > r.x && b.x < r.right && b.bottom > r.y && b.y < r.bottom; });
	const PAD = 4;
	// A little round it, but not past the page's edges, which would have it scroll.
	const grown = (r) => {
		const d = document.scrollingElement || document.documentElement, o = origin();
		const left = -scrollX - o.x, top = -scrollY - o.y;
		const x = Math.max(r.x - PAD, Math.min(r.x, left)), y = Math.max(r.y - PAD, Math.min(r.y, top));
		return { x, y, width: Math.min(r.x + r.width + PAD, Math.max(r.x + r.width, left + d.clientWidth)) - x, height: Math.min(r.y + r.height + PAD, Math.max(r.y + r.height, top + (s.tall || 1e9))) - y };
	};
	const path = (p) => {
		let d = "M" + p[0] + " " + p[1];
		for (let i = 2; i + 3 < p.length; i += 2) d += "Q" + p[i] + " " + p[i + 1] + " " + (p[i] + p[i + 2]) / 2 + " " + (p[i + 1] + p[i + 3]) / 2;
		return d + "L" + p[p.length - 2] + " " + p[p.length - 1];
	};
	const all = () => [...s.marks, ...s.mine];
	const boxOf = (m) => {
		if (m.kind !== "element") return m.box;
		const el = s.els.get(m.id);
		if (el && el.isConnected) {
			const r = el.getBoundingClientRect();
			m.hid = !shown(el, r) || (!r.width && !r.height);
			if (!m.hid) m.box = toDoc(r);
		}
		return m.box;
	};
	const draw = () => {
		s.due = false;
		put();
		s.tall = Math.max(document.documentElement.offsetHeight, innerHeight);
		const kids = [];
		const box = (b, cls, n) => {
			const e = document.createElement("div");
			e.className = "m " + cls;
			e.style.cssText = "left:" + b.x + "px;top:" + b.y + "px;width:" + b.width + "px;height:" + b.height + "px";
			if (n) {
				const c = document.createElement("div");
				c.className = "b";
				c.textContent = n;
				c.style.cssText = "left:" + Math.max(-13, -b.x - 2) + "px;top:" + Math.max(-13, -b.y - 2) + "px";
				e.append(c);
			}
			kids.push(e);
		};
		const strokes = [];
		for (const m of all()) {
			if (m.kind === "drawing") { strokes.push(...m.strokes); continue; }
			const b = boxOf(m);
			if (m.hid) continue;
			box(m.kind === "element" ? grown(b) : b, (m.kind === "region" ? "r" : "") + (s.lost.has(m.id) ? " l" : "") + (s.open === m.id ? " o" : ""), m.n);
		}
		if (s.line) strokes.push(s.line);
		if (s.hover && s.hover.isConnected && !s.shot && !all().some((m) => s.els.get(m.id) === s.hover)) box(toDoc(s.hover.getBoundingClientRect()), "h");
		if (s.rect) box(s.rect, "r");
		if (strokes.length) {
			const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
			for (const p of strokes) {
				const e = document.createElementNS("http://www.w3.org/2000/svg", "path");
				e.setAttribute("d", path(p));
				svg.append(e);
			}
			kids.push(svg);
		}
		layer.className = s.shot ? "shot" : "";
		layer.replaceChildren(...kids);
	};
	const soon = () => { if (!s.due) { s.due = true; requestAnimationFrame(draw); } };
	const tell = (d) => { d.seq = ++s.seq; s.done.push(d); if (s.done.length > 200) s.done.shift(); return d.seq; };
	const next = () => all().filter((m) => m.kind !== "drawing").length + 1;
	const id = () => "m" + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
	const inside = (b, p, pad) => p.x >= b.x - pad && p.x <= b.x + b.width + pad && p.y >= b.y - pad && p.y <= b.y + b.height + pad;
	const point = (e) => { const o = origin(); return { x: Math.round((e.clientX - o.x) * 10) / 10, y: Math.round((e.clientY - o.y) * 10) / 10 }; };
	// The mark whose number is pressed, or, for its note, the smallest one pressed in.
	const hit = (p) => {
		const on = all().filter((m) => m.kind !== "drawing" && !m.hid);
		for (const m of [...on].reverse()) {
			const b = m.kind === "element" ? grown(m.box) : m.box;
			if (Math.hypot(p.x - Math.max(b.x - 1, 10), p.y - Math.max(b.y - 1, 10)) <= 12) return m;
		}
		if (s.tool !== "comment") return null;
		for (const m of all()) if (m.kind === "drawing" && m.strokes.some((q) => q.some((_, i) => i % 2 === 0 && Math.hypot(p.x - q[i], p.y - q[i + 1]) < 10))) return m;
		return on.filter((m) => m.kind === "region" || s.lost.has(m.id)).filter((m) => inside(m.box, p, 0)).sort((a, b) => a.box.width * a.box.height - b.box.width * b.box.height)[0] || null;
	};
	const mark = (el) => {
		const had = all().find((m) => s.els.get(m.id) === el);
		if (had) { s.open = had.id; tell({ type: "open", id: had.id }); return; }
		const about = describe.call(el);
		if (!about) return;
		const m = { id: id(), kind: "element", n: next(), way: wayOf(el), cls: classes(el), text: about.text, box: toDoc(el.getBoundingClientRect()), strokes: [] };
		s.els.set(m.id, el);
		if (s.tool === "comment") s.open = m.id;
		m.seq = tell({ type: "element", id: m.id, way: m.way, cls: m.cls, box: m.box, about, note: s.tool === "comment" });
		s.mine.push(m);
	};
	const area = (b) => {
		const o = origin(), seen = [], out = [];
		for (const [fx, fy] of [[0.5, 0.5], [0.25, 0.25], [0.75, 0.25], [0.25, 0.75], [0.75, 0.75]]) {
			const el = at(b.x + o.x + b.width * fx, b.y + o.y + b.height * fy);
			if (el && !seen.includes(el)) { seen.push(el); const d = describe.call(el); if (d) out.push(d); }
		}
		const m = { id: id(), kind: "region", n: next(), way: [], cls: "", text: "", box: b, strokes: [] };
		m.seq = tell({ type: "region", id: m.id, box: b, inside: out });
		s.mine.push(m);
	};
	const rect = (a, b) => ({ x: Math.round(Math.min(a.x, b.x)), y: Math.round(Math.min(a.y, b.y)), width: Math.round(Math.abs(a.x - b.x)), height: Math.round(Math.abs(a.y - b.y)) });
	const rest = () => { s.down = s.line = s.rect = null; };
	const ours = (fn) => (e) => {
		if (!e.isTrusted || Date.now() < s.pass) return;
		e.preventDefault();
		e.stopImmediatePropagation();
		if (fn) fn(e);
	};
	const on = {
		pointermove: ours((e) => {
			const p = point(e);
			if (s.down && s.tool === "region") s.rect = rect(s.down, p);
			else if (s.down && s.line) {
				for (const c of e.getCoalescedEvents && e.getCoalescedEvents().length ? e.getCoalescedEvents() : [e]) {
					const q = point(c), l = s.line;
					if (Math.hypot(q.x - l[l.length - 2], q.y - l[l.length - 1]) > 2 && l.length < 1600) l.push(q.x, q.y);
				}
			} else if (!s.down && (s.tool === "pick" || s.tool === "comment")) s.hover = hit(p) || e.pointerType === "touch" ? null : at(e.clientX, e.clientY);
			soon();
		}),
		pointerdown: ours((e) => {
			if (e.button !== 0) return;
			s.down = point(e);
			s.down.on = hit(s.down);
			if (s.tool === "draw" && !s.down.on) s.line = [s.down.x, s.down.y];
			s.hover = null;
			soon();
		}),
		pointerup: ours((e) => {
			if (e.button !== 0 || !s.down) return;
			const a = s.down, p = point(e), line = s.line, r = rect(a, p), far = r.width > 6 || r.height > 6;
			rest();
			if (a.on && !far) { s.open = a.on.id; tell({ type: "open", id: a.on.id }); }
			else if (s.tool === "draw" && line) {
				if (Math.hypot(p.x - line[line.length - 2], p.y - line[line.length - 1]) > 0.5) line.push(p.x, p.y);
				if (line.length >= 4) {
					const xs = line.filter((_, i) => i % 2 === 0), ys = line.filter((_, i) => i % 2);
					const x = Math.min(...xs), y = Math.min(...ys);
					const m = { id: id(), kind: "drawing", n: 0, way: [], cls: "", text: "", box: { x, y, width: 0, height: 0 }, strokes: [line] };
					m.seq = tell({ type: "stroke", points: line, box: { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y } });
					s.mine.push(m);
				}
			} else if (s.tool === "region") { if (far) area(r); }
			else if (!far) { const el = at(e.clientX, e.clientY); if (el) mark(el); }
			soon();
		}),
		pointercancel: () => { rest(); soon(); },
		mousedown: ours(), mouseup: ours(), click: ours(), dblclick: ours(), contextmenu: ours(), auxclick: ours(), dragstart: ours(),
		keydown: (e) => {
			if (!e.isTrusted || Date.now() < s.pass) return;
			const undo = (e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "z";
			if (e.key !== "Escape" && !undo) return;
			e.preventDefault();
			e.stopImmediatePropagation();
			if (s.down) { rest(); soon(); } else tell({ type: undo ? "undo" : "escape" });
		},
	};
	for (const [name, fn] of Object.entries(on)) addEventListener(name, fn, { capture: true, passive: false });
	const out = () => { if (!s.down) { s.hover = null; soon(); } };
	document.addEventListener("pointerleave", out);
	addEventListener("scroll", soon, { capture: true, passive: true });
	addEventListener("resize", soon);
	// An element made again (a page that renders again) is found again; one that isn't there is lost, once the page has had time to make it.
	const look = () => {
		const settled = document.readyState === "complete" && Date.now() - s.born > 1500;
		for (const m of all()) {
			if (m.kind !== "element") continue;
			let el = s.els.get(m.id);
			if (!el || !el.isConnected) {
				el = find(m);
				if (el) s.els.set(m.id, el);
			}
			if (el) s.lost.delete(m.id);
			else if (settled) s.lost.add(m.id);
		}
		soon();
	};
	s.tick = setInterval(look, 400);
	const watch = new MutationObserver(soon);
	watch.observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ["class", "style", "open", "hidden"] });
	s.sync = (o) => {
		s.tool = o.tool;
		s.open = o.open;
		s.marks = o.marks;
		// What was done since the plugin last heard stays till it has.
		s.mine = s.mine.filter((m) => m.seq > o.seen);
		s.mine.filter((m) => m.kind !== "drawing").forEach((m, i) => { m.n = o.marks.filter((x) => x.kind !== "drawing").length + i + 1; });
		const ids = new Set(all().map((m) => m.id));
		for (const x of s.els.keys()) if (!ids.has(x)) s.els.delete(x);
		for (const x of s.lost) if (!ids.has(x)) s.lost.delete(x);
		if (o.tool !== "pick" && o.tool !== "comment") s.hover = null;
		look();
	};
	s.view = (m) => { const b = m.kind === "element" ? grown(boxOf(m)) : m.box, o = origin(); return { x: b.x + o.x, y: b.y + o.y, width: b.width, height: b.height }; };
	s.of = (i) => all().find((m) => m.id === i);
	s.draw = draw;
	s.off = () => {
		clearInterval(s.tick);
		watch.disconnect();
		for (const [name, fn] of Object.entries(on)) removeEventListener(name, fn, { capture: true });
		document.removeEventListener("pointerleave", out);
		removeEventListener("scroll", soon, { capture: true });
		removeEventListener("resize", soon);
		host.remove();
		document.adoptedStyleSheets = document.adoptedStyleSheets.filter((x) => x !== cursor && x !== guard);
	};
	put();
	return true;
})()`;

/** Has the page show the marks as the plugin has them, having heard what was done up to seen: false where marking isn't in it (a new document). */
export const SYNC = (o: { tool: Tool; open: string; seen: number; marks: PageMark[] }) => `(() => { const s = window[${KEY}]; if (!s) return false; s.sync(${JSON.stringify(o)}); return true; })()`;

/** What the user did since it was last asked; false where marking isn't in the page. */
export const TAKE = `(() => { const s = window[${KEY}]; if (!s) return false; const m = s.open && s.of(s.open); return { done: s.done.splice(0), open: m ? s.view(m) : null, view: { width: innerWidth, height: innerHeight }, lost: [...s.lost] }; })()`;

/** Has the page draw its marks for a picture, bare of their tint, and says where one is in the viewport: null where it isn't there. */
export const POSE = (id: string) => `(async () => { const s = window[${KEY}]; const m = s && s.of(${JSON.stringify(id)}); if (!m || m.hid || s.lost.has(m.id)) return null; s.shot = true; s.draw(); await new Promise((r) => { requestAnimationFrame(() => requestAnimationFrame(r)); setTimeout(r, 120); }); return { ...s.view(m), vw: innerWidth, vh: innerHeight }; })()`;
export const UNPOSE = `(() => { const s = window[${KEY}]; if (s) { s.shot = false; s.draw(); } })()`;

/** The page's pointer is the agent's for a moment: its presses go to the page. */
export const PASS = `(() => { const s = window[${KEY}]; if (s) s.pass = Date.now() + 2000; })()`;

/** Takes marking out of the page. */
export const REMOVE = `(() => { const s = window[${KEY}]; if (s) { s.off(); delete window[${KEY}]; } })()`;
