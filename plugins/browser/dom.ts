// What CDP gives the Chromium engine, for a page in the user's window
// (WebView2, WKWebView, WebKitGTK), where all the plugin has is a script
// evaluated in the page's main world: its outline (an accessibility tree
// of our own, as Accessibility.getFullAXTree's nodes, for outline()), an
// element found by its id of the last snapshot or a selector, where to
// press it, its focus, a select's options, a file input's files, and the
// console kept from the page's start.
//
// Each is plain browser JavaScript (ES2020, no modules) as an expression
// the page evaluates as it is. String.raw keeps its backslashes; none of
// them holds a backtick or a dollar brace of its own.

/** The page's registry of elements by id: a Map of numbers to WeakRefs, made afresh by each snapshot. */
const REFS = `Symbol.for("swarm.browser.refs")`;
/** The console's ring buffer, on each frame's window. */
const LOGS = `Symbol.for("swarm.browser.console")`;

/**
 * A function expression, (id, selector) => Element | null: the element
 * of the last snapshot's registry by id, still on the page, else the
 * first the selector matches. A selector the page doesn't take throws an
 * Error named "SwarmSelector".
 */
export const ELEMENT = String.raw`((id, selector) => {
	if (id !== null && id !== undefined) {
		const reg = window[${REFS}];
		const ref = reg && reg.get(id);
		const el = ref && ref.deref();
		if (el && el.isConnected) return el;
	}
	if (selector) {
		try {
			return document.querySelector(selector);
		} catch (e) {
			const x = new Error("not a selector: " + selector);
			x.name = "SwarmSelector";
			throw x;
		}
	}
	return null;
})`;

/**
 * A script that finds the element (by id, else selector) and runs body
 * with it as el, giving what body returns; or { error: "gone" } for an
 * id no longer on the page (and no selector), "selector" for a selector
 * the page doesn't take, "nothing" for one that matches nothing.
 */
export function withElement(id: number | null, selector: string | null, body: string): string {
	return String.raw`(() => {
	const find = ${ELEMENT};
	const id = ${JSON.stringify(id ?? null)}, selector = ${JSON.stringify(selector ?? null)};
	let el;
	try {
		el = find(id, selector);
	} catch (e) {
		if (e && e.name === "SwarmSelector") return { error: "selector" };
		throw e;
	}
	if (!el) return { error: selector ? "nothing" : id !== null ? "gone" : "nothing" };
	${body}
})()`;
}

/** Shared by the scripts that act: the element's box in the top page's viewport, scrolled into view if it isn't. */
const BOX = String.raw`
	const topWin = window;
	// The first box of the element's with an area, in the top page's CSS pixels: offset by each same-origin frame it's in.
	const box = () => {
		let r = null;
		const rects = el.getClientRects();
		for (let i = 0; i < rects.length; i++) if (rects[i].width > 0 && rects[i].height > 0) { r = rects[i]; break; }
		if (!r) return null;
		let x = r.left, y = r.top;
		let win = el.ownerDocument.defaultView;
		while (win && win !== topWin) {
			const fe = win.frameElement;
			if (!fe) break;
			const fr = fe.getBoundingClientRect();
			const cs = fe.ownerDocument.defaultView.getComputedStyle(fe);
			x += fr.left + fe.clientLeft + (parseFloat(cs.paddingLeft) || 0);
			y += fr.top + fe.clientTop + (parseFloat(cs.paddingTop) || 0);
			win = fe.ownerDocument.defaultView;
		}
		return { left: x, top: y, width: r.width, height: r.height, local: r };
	};
	// Whether what's at the box's middle is the element (or in it): not covered, nor scrolled away in a box of the page's.
	const reached = (b) => {
		const root = el.getRootNode();
		const at = root.elementFromPoint ? root.elementFromPoint(b.local.left + b.local.width / 2, b.local.top + b.local.height / 2) : null;
		for (let n = at; n; n = n.parentNode || n.host) if (n === el) return true;
		return !!at && el.contains(at);
	};
	const inView = (b) => b.left >= 0 && b.top >= 0 && b.left + b.width <= topWin.innerWidth && b.top + b.height <= topWin.innerHeight;
	const shown = () => {
		let b = box();
		if (!b) return null;
		if (!inView(b) || !reached(b)) {
			try {
				el.scrollIntoView({ block: "center", inline: "center", behavior: "instant" });
			} catch (e) {
				el.scrollIntoView();
			}
			b = box();
		}
		return b;
	};`;

/**
 * Where to press the element: its first box's middle in the page's
 * viewport, CSS pixels, scrolled into view where it wasn't all in it;
 * { x, y }, or { error: "gone" | "hidden" | "selector" | "nothing" }.
 */
export function POINT(id: number | null, selector: string | null): string {
	return withElement(
		id,
		selector,
		String.raw`${BOX}
	const b = shown();
	if (!b) return { error: "hidden" };
	return { x: Math.round(b.left + b.width / 2), y: Math.round(b.top + b.height / 2) };`,
	);
}

/** The element focused, through open shadow roots and same-origin frames. */
const ACTIVE = String.raw`(() => {
	let a = document.activeElement;
	for (let i = 0; a && i < 32; i++) {
		let doc = null;
		if (a.localName === "iframe" || a.localName === "frame") {
			try {
				doc = a.contentDocument;
			} catch (e) {}
		}
		if (a.shadowRoot && a.shadowRoot.activeElement) a = a.shadowRoot.activeElement;
		else if (doc && doc.activeElement) a = doc.activeElement;
		else break;
	}
	return a;
})`;

/**
 * Focuses the element, scrolled into view where it wasn't: true when the
 * focus is on it (or in it), false when it takes none, or
 * { error: "gone" | "selector" | "nothing" }.
 */
export function FOCUS(id: number | null, selector: string | null): string {
	return withElement(
		id,
		selector,
		String.raw`${BOX}
	shown();
	try {
		el.focus({ preventScroll: true });
	} catch (e) {
		return false;
	}
	const a = (${ACTIVE})();
	for (let n = a; n; n = n.parentNode || n.host) if (n === el) return true;
	return false;`,
	);
}

/** Selects what the focused element holds, for what's typed next to take its place: true, or false where nothing's focused. */
export const CLEAR = String.raw`(() => {
	const e = (${ACTIVE})();
	if (!e || e.localName === "body" || e.localName === "html") return false;
	if ((e.localName === "input" || e.localName === "textarea") && typeof e.select === "function") {
		e.select();
		return true;
	}
	const doc = e.ownerDocument, s = doc.defaultView.getSelection();
	if (!s) return false;
	s.removeAllRanges();
	const r = doc.createRange();
	r.selectNodeContents(e);
	s.addRange(r);
	return true;
})()`;

/**
 * Chooses a select's options by value or label (one, unless it's
 * multiple), telling the page as a user's choice would: { chosen: labels }
 * or { error: "not a select" | "no option …: it has …" | "gone" | "selector" | "nothing" }.
 */
export function SELECT(id: number | null, selector: string | null, values: string[]): string {
	return withElement(
		id,
		selector,
		String.raw`const values = ${JSON.stringify(values)};
	if (el.localName !== "select") return { error: "not a select" };
	const options = Array.from(el.options);
	const want = new Set(values);
	const found = options.filter((o) => want.has(o.value) || want.has(o.label) || want.has(o.text.trim()));
	if (!found.length) return { error: "no option " + values.join(", ") + ": it has " + options.map((o) => o.label).join(", ") };
	for (const o of options) o.selected = el.multiple ? found.includes(o) : o === found[0];
	const E = el.ownerDocument.defaultView.Event;
	el.dispatchEvent(new E("input", { bubbles: true }));
	el.dispatchEvent(new E("change", { bubbles: true }));
	return { chosen: Array.from(el.selectedOptions).map((o) => o.label) };`,
	);
}

/**
 * Gives an <input type=file> files, their bytes as base64 (the first
 * only unless it's multiple), and tells the page as a user's choice
 * would: true, or { error: "not a file input" | "gone" | "selector" | "nothing" }.
 */
export function FILES(id: number | null, selector: string | null, files: { name: string; data: string }[]): string {
	return withElement(
		id,
		selector,
		String.raw`const files = ${JSON.stringify(files)};
	if (el.localName !== "input" || String(el.type).toLowerCase() !== "file") return { error: "not a file input" };
	const w = el.ownerDocument.defaultView;
	const TYPES = { txt: "text/plain", md: "text/markdown", csv: "text/csv", html: "text/html", htm: "text/html", css: "text/css", js: "text/javascript", mjs: "text/javascript", json: "application/json", xml: "application/xml", pdf: "application/pdf", zip: "application/zip", gz: "application/gzip", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", svg: "image/svg+xml", avif: "image/avif", ico: "image/x-icon", bmp: "image/bmp", heic: "image/heic", mp3: "audio/mpeg", wav: "audio/wav", ogg: "audio/ogg", m4a: "audio/mp4", mp4: "video/mp4", webm: "video/webm", mov: "video/quicktime", doc: "application/msword", docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", xls: "application/vnd.ms-excel", xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", ppt: "application/vnd.ms-powerpoint", pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation" };
	const dt = new w.DataTransfer();
	for (const f of el.multiple ? files : files.slice(0, 1)) {
		const bin = w.atob(f.data);
		const bytes = new w.Uint8Array(bin.length);
		for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
		const dot = f.name.lastIndexOf(".");
		const type = (dot >= 0 && TYPES[f.name.slice(dot + 1).toLowerCase()]) || "";
		dt.items.add(new w.File([bytes], f.name, { type }));
	}
	el.files = dt.files;
	el.dispatchEvent(new w.Event("input", { bubbles: true }));
	el.dispatchEvent(new w.Event("change", { bubbles: true }));
	return true;`,
	);
}

/**
 * The page as an accessibility tree, nodes shaped as
 * Accessibility.getFullAXTree's, for outline(): roles, names, values and
 * states per HTML's and ARIA's mapping as Chromium has them, what's
 * hidden left out, open shadow roots and same-origin frames walked.
 * Each element with a node is given an id (backendDOMNodeId) in a
 * registry kept in the page, made afresh: ELEMENT finds it by that.
 *
 * only (an id of the last snapshot's, or a CSS selector) gives that
 * element's part alone, root its id in the new registry (the id it had,
 * for an id): { nodes, root?, cut? }, or { error: "gone" | "selector" |
 * "nothing" }. cut says the walk stopped short: too many nodes, or too
 * long.
 */
export function SNAPSHOT(only?: number | string): string {
	return String.raw`(() => {
	const ONLY = ${JSON.stringify(only ?? null)};
	const W = window, D = document;
	const MAX_NODES = 5000, MAX_SEEN = 60000, MAX_CHARS = 80000, BUDGET_MS = 2000, MAX_DEPTH = 512;
	const clock = (W.performance && typeof W.performance.now === "function") ? () => W.performance.now() : () => Date.now();
	const began = clock();

	let start = null;
	if (ONLY !== null) {
		let el;
		try {
			el = (${ELEMENT})(typeof ONLY === "number" ? ONLY : null, typeof ONLY === "string" ? ONLY : null);
		} catch (e) {
			if (e && e.name === "SwarmSelector") return { error: "selector" };
			throw e;
		}
		if (!el) return { error: typeof ONLY === "string" ? "nothing" : "gone" };
		start = el;
	}

	const reg = new Map();
	W[${REFS}] = reg;
	let nextId = 1;
	const register = (el, keep) => {
		let id = keep;
		if (!id) {
			id = nextId++;
			if (id === ONLY) id = nextId++;
		}
		reg.set(id, new WeakRef(el));
		return id;
	};

	const nodes = [];
	let chars = 0, seen = 0, stop = false;
	const add = (n) => {
		n.nodeId = String(nodes.length + 1);
		nodes.push(n);
		chars += 24 + (n.name ? String(n.name.value).length : 0);
		if (nodes.length >= MAX_NODES || chars > MAX_CHARS || (nodes.length % 64 === 0 && clock() - began > BUDGET_MS)) stop = true;
		return n;
	};

	const one = (s) => String(s == null ? "" : s).replace(/\s+/g, " ").trim();
	const attr = (el, a) => (el.getAttribute ? el.getAttribute(a) : null);
	const style = (el, pseudo) => {
		const v = el.ownerDocument.defaultView || W;
		try {
			return v.getComputedStyle(el, pseudo);
		} catch (e) {
			return null;
		}
	};
	const HTML_NS = "http://www.w3.org/1999/xhtml", SVG_NS = "http://www.w3.org/2000/svg";
	const SKIP = new Set(["script", "style", "template", "noscript", "head", "title", "meta", "link", "base", "datalist", "param", "source", "track"]);
	const ARIA = new Set("alert alertdialog application article banner blockquote button caption cell checkbox code columnheader combobox comment complementary contentinfo definition deletion dialog directory document emphasis feed figure form generic grid gridcell group heading img image insertion link list listbox listitem log main mark marquee math menu menubar menuitem menuitemcheckbox menuitemradio meter navigation none note option paragraph presentation progressbar radio radiogroup region row rowgroup rowheader scrollbar search searchbox separator slider spinbutton status strong subscript superscript switch tab table tablist tabpanel term textbox time timer toolbar tooltip tree treegrid treeitem".split(" "));
	// Roles named by what they hold, as Chromium names them.
	const FROM_CONTENT = new Set(["button", "cell", "checkbox", "columnheader", "gridcell", "heading", "link", "menuitem", "menuitemcheckbox", "menuitemradio", "option", "radio", "rowheader", "switch", "tab", "tooltip", "treeitem", "term", "DisclosureTriangle"]);
	// What a name from content leaves out: containers of items of their own.
	const NOT_IN_NAME = new Set(["tree", "treeitem", "group", "listbox", "menu", "menubar", "table", "grid", "treegrid", "dialog", "alertdialog", "tablist"]);
	// Roles that stand for nothing themselves: what's in them goes to their parent.
	const FLAT = new Set(["generic", "none"]);
	const TEXTLIKE = new Set(["", "text", "email", "tel", "url", "search", "password", "number"]);
	const CHECKABLE = new Set(["checkbox", "radio", "switch", "menuitemcheckbox", "menuitemradio"]);
	const VALUED_ARIA = new Set(["slider", "spinbutton", "progressbar", "scrollbar", "meter"]);

	// A modal dialog makes the rest of the page inert.
	let modal = null;
	try {
		const m = D.querySelectorAll("dialog:modal");
		modal = m.length ? m[m.length - 1] : null;
	} catch (e) {}
	const within = (outer, inner) => {
		for (let n = inner; n; n = n.parentNode || n.host) if (n === outer) return true;
		return false;
	};

	// Children as they're shown: a host's shadow root's, a slot's assigned nodes, a closed details' summary only.
	const kidsOf = (n) => {
		if (n.nodeType === 1) {
			if (n.shadowRoot) return n.shadowRoot.childNodes;
			if (n.localName === "slot" && typeof n.assignedNodes === "function") {
				const a = n.assignedNodes({ flatten: true });
				return a.length ? a : n.childNodes;
			}
			if (n.localName === "details" && !n.open) {
				for (const c of n.children) if (c.localName === "summary") return [c];
				return [];
			}
		}
		return n.childNodes;
	};

	// Text as it's shown: in the case its style gives it.
	const shownCase = (s, tt) => {
		if (!tt || tt === "none") return s;
		if (tt === "uppercase") return s.toUpperCase();
		if (tt === "lowercase") return s.toLowerCase();
		if (tt === "capitalize") return s.replace(/(^|[\s(\[{"'“-])(\p{L})/gu, (m, a, b) => a + b.toUpperCase());
		return s;
	};
	// What a ::before or ::after says: its strings and quotes, an icon font's private characters left out.
	const pseudoText = (el, which) => {
		const cs = style(el, which);
		const c = cs && cs.content;
		if (!c || c === "none" || c === "normal") return "";
		if (cs.display === "none" || cs.visibility !== "visible") return "";
		let out = "";
		const re = /"((?:[^"\\]|\\.)*)"|'((?:[^'\\]|\\.)*)'|(open-quote|close-quote)/g;
		let m;
		while ((m = re.exec(c))) {
			if (m[3]) out += m[3] === "open-quote" ? "“" : "”";
			else out += (m[1] !== undefined ? m[1] : m[2]).replace(/\\([0-9a-fA-F]{1,6}) ?|\\(.)/g, (x, hex, ch) => (hex ? String.fromCodePoint(parseInt(hex, 16)) : ch));
		}
		return out.replace(/[-]|[\uDB80-\uDBFF][\uDC00-\uDFFF]/g, "");
	};

	const typeOf = (el) => String(attr(el, "type") || "").toLowerCase();
	const inputRole = (el) => {
		const t = typeOf(el);
		const listed = !!attr(el, "list");
		switch (t) {
			case "hidden": return null;
			case "button": case "submit": case "reset": case "image": case "file": return "button";
			case "checkbox": return "checkbox";
			case "radio": return "radio";
			case "range": return "slider";
			case "number": return "spinbutton";
			case "search": return listed ? "combobox" : "searchbox";
			case "date": case "month": case "week": return "Date";
			case "time": return "InputTime";
			case "datetime-local": return "DateTime";
			case "color": return "ColorWell";
			default: return listed ? "combobox" : "textbox";
		}
	};
	const hasName = (el) => !!(one(attr(el, "aria-label")) || attr(el, "aria-labelledby") || attr(el, "title"));
	// A table of data, or one that lays out the page (Chromium's LayoutTable: said through).
	const dataTable = (t) => {
		if (attr(t, "role") || attr(t, "summary") || hasName(t)) return true;
		if (t.caption || t.tHead || t.tFoot || t.querySelector("th, col, colgroup, [headers], [scope]")) return true;
		const rows = t.rows ? t.rows.length : 0;
		return rows >= 20;
	};
	const tableOf = (el) => {
		for (let n = el.parentElement; n; n = n.parentElement) if (n.localName === "table") return n;
		return null;
	};
	// A header's or a footer's of a part of the page, not of the page: in one, through shadow roots.
	const landmarkScoped = (el) => {
		for (let n = el.parentNode || el.host; n; n = n.parentNode || n.host) {
			if (n.nodeType !== 1) continue;
			const r = attr(n, "role"), t = n.localName;
			if (r ? /^(article|complementary|main|navigation|region)$/.test(r) : /^(article|aside|main|nav|section)$/.test(t)) return true;
		}
		return false;
	};

	const implicitRole = (el, tag) => {
		if (el.namespaceURI === SVG_NS) {
			if (tag !== "svg") return "generic";
			// A picture, named or not, as Chromium has it; one with text in it says it.
			return !hasName(el) && !el.querySelector(":scope > title") && el.querySelector("text") ? "SvgRoot" : "image";
		}
		if (el.namespaceURI !== HTML_NS) return "generic";
		switch (tag) {
			case "a": case "area": return el.hasAttribute("href") ? "link" : "generic";
			case "article": return "article";
			case "aside": return "complementary";
			case "blockquote": return "blockquote";
			case "button": return "button";
			case "caption": return "caption";
			case "code": return "code";
			case "dd": return "definition";
			case "del": case "s": return "deletion";
			case "details": return "group";
			case "dfn": case "dt": return "term";
			case "dialog": return "dialog";
			case "dl": return "DescriptionList";
			case "em": return "emphasis";
			case "fieldset": return "group";
			case "figure": return "figure";
			case "figcaption": return "Figcaption";
			case "footer": return landmarkScoped(el) ? "sectionfooter" : "contentinfo";
			case "header": return landmarkScoped(el) ? "sectionheader" : "banner";
			case "form": return "form";
			case "h1": case "h2": case "h3": case "h4": case "h5": case "h6": return "heading";
			case "hr": return "separator";
			case "iframe": case "frame": return "Iframe";
			case "img": return attr(el, "alt") === "" && !hasName(el) ? null : "image";
			case "input": return inputRole(el);
			case "ins": return "insertion";
			case "label": return "LabelText";
			case "legend": return "Legend";
			case "li": return "listitem";
			case "main": return "main";
			case "mark": return "mark";
			case "menu": case "ol": case "ul": return "list";
			case "meter": return "meter";
			case "nav": return "navigation";
			case "optgroup": return "group";
			case "option": return "option";
			case "output": return "status";
			case "p": return "paragraph";
			case "progress": return "progressbar";
			case "search": return "search";
			case "section": return hasName(el) ? "region" : "generic";
			case "select": return el.multiple || el.size > 1 ? "listbox" : "combobox";
			case "strong": return "strong";
			case "sub": return "subscript";
			case "sup": return "superscript";
			case "summary": return el.parentElement && el.parentElement.localName === "details" ? "DisclosureTriangle" : "generic";
			case "table": return dataTable(el) ? "table" : "generic";
			case "thead": case "tfoot": { const t = tableOf(el); return t && dataTable(t) ? "rowgroup" : "generic"; }
			case "tr": { const t = tableOf(el); return t && dataTable(t) ? "row" : "generic"; }
			case "td": { const t = tableOf(el); return t && dataTable(t) ? (attr(t, "role") === "grid" || attr(t, "role") === "treegrid" ? "gridcell" : "cell") : "generic"; }
			case "th": {
				const t = tableOf(el);
				if (!t || !dataTable(t)) return "generic";
				const scope = String(attr(el, "scope") || "").toLowerCase();
				if (scope === "row" || scope === "rowgroup") return "rowheader";
				if (scope === "col" || scope === "colgroup") return "columnheader";
				const row = el.parentElement;
				if (row && row.parentElement && row.parentElement.localName === "thead") return "columnheader";
				if (row && row.querySelector(":scope > td")) return "rowheader";
				return "columnheader";
			}
			case "textarea": return "textbox";
			case "time": return "time";
			case "video": return "Video";
			case "audio": return "Audio";
			case "canvas": return "Canvas";
			case "abbr": return "Abbr";
			case "math": return "math";
			case "br": case "wbr": return null;
			default: return "generic";
		}
	};
	const roleOf = (el) => {
		const r = attr(el, "role");
		if (r) {
			for (const t of r.trim().toLowerCase().split(/\s+/)) {
				if (!ARIA.has(t)) continue;
				if (t === "img" || t === "image") return "image";
				if (t === "presentation" || t === "none") {
					// One that can be focused keeps its own role.
					if (el.hasAttribute("tabindex")) break;
					return "none";
				}
				if (t === "region" && !hasName(el)) return "generic";
				return t;
			}
		}
		return implicitRole(el, el.localName);
	};

	const byId = (el, id) => {
		const root = el.getRootNode ? el.getRootNode() : D;
		return (root.getElementById ? root.getElementById(id) : null) || el.ownerDocument.getElementById(id);
	};

	// What an element says in a name of another's: its text as shown, a field's value, a picture's alt; all its text, shown or not, with all.
	const contentText = (root, skip, all) => {
		let out = "";
		const visit = (n, vis, depth, tt) => {
			if (out.length > 1000 || depth > 64) return;
			if (n.nodeType === 3) {
				if (vis) out += shownCase(n.data, tt);
				return;
			}
			if (n.nodeType !== 1 || n === skip) return;
			const tag = n.localName;
			if (SKIP.has(tag) || (!all && n !== root && attr(n, "aria-hidden") === "true")) return;
			let v = vis, block = false, t = tt;
			if (!all) {
				const cs = style(n);
				if (cs) {
					if (cs.display === "none") return;
					v = cs.visibility === "visible";
					block = !String(cs.display).startsWith("inline") && cs.display !== "contents";
					t = cs.textTransform;
				}
			}
			if (n !== root) {
				const r = roleOf(n);
				if (r && NOT_IN_NAME.has(r)) return;
				const label = one(attr(n, "aria-label"));
				if (label) {
					if (v) out += " " + label + " ";
					return;
				}
				if (tag === "img" || tag === "area") {
					if (v) out += attr(n, "alt") || "";
					return;
				}
				if (n.namespaceURI === SVG_NS) {
					const ti = tag === "svg" ? n.querySelector(":scope > title") : null;
					if (v && ti) out += ti.textContent;
					return;
				}
				if (tag === "input") {
					const ty = typeOf(n);
					if (v && ((TEXTLIKE.has(ty) && ty !== "password") || ty === "submit" || ty === "button" || ty === "reset")) out += " " + n.value + " ";
					return;
				}
				if (tag === "textarea") {
					if (v) out += " " + n.value + " ";
					return;
				}
				if (tag === "select") {
					const o = n.selectedOptions && n.selectedOptions[0];
					if (v && o) out += " " + (o.label || o.text) + " ";
					return;
				}
			}
			if (tag === "br") {
				out += " ";
				return;
			}
			if (block) out += " ";
			if (v && !all) out += pseudoText(n, "::before");
			for (const c of kidsOf(n)) visit(c, v, depth + 1, t);
			if (v && !all) out += pseudoText(n, "::after");
			if (block) out += " ";
		};
		visit(root, true, 0, "none");
		return one(out).slice(0, 1000);
	};

	const labelledBy = (el) => {
		const ids = String(attr(el, "aria-labelledby") || "").trim();
		if (!ids) return "";
		const parts = [];
		for (const id of ids.split(/\s+/)) {
			const t = byId(el, id);
			if (!t) continue;
			if (t === el) parts.push(one(attr(el, "aria-label")) || contentText(el, null, false));
			else {
				const s = style(t);
				// What it names it by may be hidden (a tooltip's text): all of it, then.
				const hidden = !s || s.display === "none" || s.visibility !== "visible" || attr(t, "aria-hidden") === "true";
				parts.push(one(attr(t, "aria-label")) || (t.localName === "input" || t.localName === "textarea" ? t.value : contentText(t, null, hidden)));
			}
		}
		return one(parts.join(" "));
	};
	const labelsText = (el) => {
		const ls = el.labels;
		if (!ls || !ls.length) return "";
		const parts = [];
		for (const l of ls) parts.push(contentText(l, el, false));
		return one(parts.join(" "));
	};

	const nameOf = (el, role) => {
		const tag = el.localName;
		let s = labelledBy(el);
		if (s) return s;
		s = one(attr(el, "aria-label"));
		if (s) return s;
		if (el.namespaceURI === HTML_NS) {
			switch (tag) {
				case "input": {
					const t = typeOf(el);
					if (t === "submit" || t === "reset" || t === "button") return one(el.value) || (t === "submit" ? "Submit" : t === "reset" ? "Reset" : one(attr(el, "title")));
					if (t === "image") return one(attr(el, "alt")) || one(el.value) || one(attr(el, "title")) || "Submit";
					s = labelsText(el) || one(attr(el, "title")) || one(attr(el, "placeholder")) || one(attr(el, "aria-placeholder"));
					if (s) return s;
					return t === "file" ? "Choose File" : "";
				}
				case "textarea":
					return labelsText(el) || one(attr(el, "title")) || one(attr(el, "placeholder")) || one(attr(el, "aria-placeholder"));
				case "select": case "meter": case "progress": case "output": case "button":
					s = labelsText(el);
					if (s) return s;
					break;
				case "img": case "area":
					s = one(attr(el, "alt"));
					if (s) return s;
					break;
				case "fieldset":
					for (const c of el.children) if (c.localName === "legend") return contentText(c, null, false);
					break;
				case "table":
					if (el.caption) return contentText(el.caption, null, false);
					break;
				case "iframe": case "frame":
					return one(attr(el, "title"));
				case "optgroup":
					return one(attr(el, "label"));
				case "option":
					return one(attr(el, "label")) || one(el.text);
			}
		} else if (el.namespaceURI === SVG_NS && tag === "svg") {
			const t = el.querySelector(":scope > title");
			if (t) return one(t.textContent);
		}
		if (FROM_CONTENT.has(role)) {
			s = contentText(el, null, false);
			if (s) return s;
		}
		return one(attr(el, "title"));
	};

	const valueOf = (el, role) => {
		const tag = el.localName;
		if (tag === "input") {
			const t = typeOf(el);
			// A password's length, as Chromium has it; never what it is.
			if (t === "password") return "•".repeat(String(el.value).length);
			if (t === "checkbox" || t === "radio" || t === "button" || t === "submit" || t === "reset" || t === "image" || t === "file") return "";
			return String(el.value);
		}
		if (tag === "textarea") return String(el.value);
		// An editor of the page's own: what it holds, as the user reads it.
		if ((role === "textbox" || role === "searchbox") && el.isContentEditable) return String(el.innerText || "").slice(0, 2000);
		if (tag === "select" && role === "combobox") {
			const o = el.selectedOptions && el.selectedOptions[0];
			return o ? one(o.label || o.text) : "";
		}
		if (VALUED_ARIA.has(role)) return one(attr(el, "aria-valuetext") || attr(el, "aria-valuenow") || "");
		return "";
	};

	const active = (${ACTIVE})();
	const levelOf = (el, role) => {
		const a = parseInt(attr(el, "aria-level"), 10);
		if (a > 0) return a;
		if (role === "heading") {
			const m = /^h([1-6])$/.exec(el.localName);
			return m ? Number(m[1]) : 2;
		}
		if (role === "listitem" || role === "treeitem") {
			let n = 0;
			for (let p = el.parentElement; p; p = p.parentElement) {
				const t = p.localName, r = attr(p, "role");
				if (role === "listitem" ? (r === "list" || (!r && (t === "ul" || t === "ol" || t === "menu"))) : r === "treeitem") n++;
			}
			return role === "listitem" ? Math.max(1, n) : n + 1;
		}
		return undefined;
	};

	const propsOf = (el, role) => {
		const out = [];
		const put = (name, value) => out.push({ name, value: { value } });
		const tag = el.localName;
		const html = el.namespaceURI === HTML_NS;
		if (CHECKABLE.has(role)) {
			if (tag === "input" && (typeOf(el) === "checkbox" || typeOf(el) === "radio")) put("checked", el.indeterminate ? "mixed" : el.checked ? "true" : "false");
			else {
				const c = attr(el, "aria-checked");
				put("checked", c === "true" || c === "mixed" ? c : "false");
			}
		}
		const pressed = attr(el, "aria-pressed");
		if (role === "button" && (pressed === "true" || pressed === "false" || pressed === "mixed")) put("pressed", pressed);
		const expanded = attr(el, "aria-expanded");
		if (expanded === "true" || expanded === "false") put("expanded", expanded === "true");
		else if (role === "DisclosureTriangle") put("expanded", !!el.parentElement.open);
		else if (tag === "select" && role === "combobox") put("expanded", false);
		const sel = attr(el, "aria-selected");
		if (sel === "true" || sel === "false") put("selected", sel === "true");
		else if (tag === "option" && html) put("selected", !!el.selected);
		else if (role === "tab") put("selected", false);
		let disabled = attr(el, "aria-disabled") === "true";
		if (!disabled && html && "disabled" in el) {
			try {
				disabled = el.matches(":disabled");
			} catch (e) {
				disabled = !!el.disabled;
			}
		}
		if (disabled) put("disabled", true);
		if ((html && el.required === true) || attr(el, "aria-required") === "true") put("required", true);
		if (el === active && tag !== "body" && tag !== "html") put("focused", true);
		const inv = attr(el, "aria-invalid");
		if (inv && inv !== "false") put("invalid", inv === "" ? "true" : inv);
		else if (html && (tag === "input" || tag === "textarea" || tag === "select")) {
			try {
				if (el.matches(":user-invalid")) put("invalid", "true");
			} catch (e) {}
		}
		const level = levelOf(el, role);
		if (level !== undefined) put("level", level);
		if (role === "link") {
			let url = "";
			try {
				url = html ? String(el.href || "") : new URL(attr(el, "href") || attr(el, "xlink:href") || "", el.baseURI).href;
			} catch (e) {}
			if (url) put("url", url);
		}
		return out;
	};

	const textNode = (s, out) => {
		const n = add({ role: { value: "StaticText" }, name: { value: s.length > 2000 ? s.slice(0, 2000) : s } });
		out.push(n.nodeId);
	};
	const pseudo = (el, which, out) => {
		const s = pseudoText(el, which);
		if (/\S/.test(s)) textNode(s, out);
	};

	// A frame: its document walked where it's this site's, else named only.
	const frame = (el, node) => {
		let doc = null;
		try {
			doc = el.contentDocument;
		} catch (e) {}
		if (doc && doc.documentElement) {
			const kids = [];
			const r = add({ role: { value: "RootWebArea" }, name: { value: one(doc.title) }, childIds: kids });
			node.childIds.push(r.nodeId);
			walk(doc.documentElement, kids, { vis: true, depth: 0, tt: "none" });
			return;
		}
		const src = attr(el, "src") || "about:blank";
		let url = src, other = true;
		try {
			const u = new URL(src, el.baseURI);
			url = u.protocol === "about:" || u.protocol === "data:" ? u.protocol : u.origin + u.pathname + (u.search ? "?…" : "");
			other = u.origin !== el.ownerDocument.defaultView.location.origin;
		} catch (e) {}
		const was = node.name ? node.name.value : "";
		node.name = { value: (was ? was + ": " : "") + (other ? "another site's frame, " + url + " (not read)" : "a frame of this site's the page can't read, " + url + " (sandboxed)") };
	};

	// Options of a select, as Chromium lists them: a popup's of a dropdown, the list's own of a listbox.
	const options = (el, out) => {
		const ctx = { vis: true, depth: 0, tt: "none" };
		for (const c of el.children) {
			if (stop) return;
			if (c.localName === "option") emit(c, "option", out, ctx, true);
			else if (c.localName === "optgroup") {
				const g = emit(c, "group", out, ctx, true);
				g.childIds = [];
				for (const o of c.children) if (o.localName === "option" && !stop) emit(o, "option", g.childIds, ctx, true);
				if (!g.childIds.length) delete g.childIds;
			}
		}
	};

	// Makes an element's node, and its children's but where noKids (they're made here); keep is the id it's to have.
	const emit = (el, role, out, ctx, noKids, keep) => {
		const node = { role: { value: role } };
		const name = FLAT.has(role) ? one(attr(el, "aria-label")) : nameOf(el, role);
		if (name) node.name = { value: name };
		const value = valueOf(el, role);
		if (value) node.value = { value };
		const props = propsOf(el, role);
		if (props.length) node.properties = props;
		node.backendDOMNodeId = register(el, keep);
		add(node);
		out.push(node.nodeId);
		if (noKids || stop) return node;
		node.childIds = [];
		const tag = el.localName;
		if (tag === "select") {
			if (role === "combobox") {
				const popup = add({ role: { value: "MenuListPopup" }, childIds: [] });
				node.childIds.push(popup.nodeId);
				options(el, popup.childIds);
			} else options(el, node.childIds);
		} else if (tag === "iframe" || tag === "frame") frame(el, node);
		else if (role === "Date" || role === "InputTime" || role === "DateTime" || role === "ColorWell") {
			if (el.value) textNode(String(el.value), node.childIds);
		} else if (role === "SvgRoot") {
			const t = one(el.textContent);
			if (t) textNode(t, node.childIds);
		} else if (tag === "input" || tag === "textarea" || role === "image" || tag === "video" || tag === "audio" || tag === "canvas") {
			// a field's or a picture's insides are its own
		} else {
			const say = !ctx.quiet;
			if (say) pseudo(el, "::before", node.childIds);
			for (const c of kidsOf(el)) {
				if (stop) break;
				walk(c, node.childIds, ctx);
			}
			if (say) pseudo(el, "::after", node.childIds);
		}
		if (!node.childIds.length) delete node.childIds;
		return node;
	};

	// Walks a node of the page, putting what it shows into out: its node, or its children's where it stands for nothing; keep makes one of it whatever it is.
	const walk = (n, out, ctx, keep) => {
		if (stop) return;
		if (n.nodeType === 3) {
			if (ctx.vis && !ctx.inert && !ctx.quiet && /\S/.test(n.data)) textNode(shownCase(n.data, ctx.tt), out);
			return;
		}
		if (n.nodeType !== 1 || ctx.depth > MAX_DEPTH) return;
		if (++seen > MAX_SEEN) {
			stop = true;
			return;
		}
		const el = n, tag = el.localName;
		if (SKIP.has(tag)) return;
		if (attr(el, "aria-hidden") === "true" || el.hasAttribute("inert")) return;
		let inert = ctx.inert;
		if (modal && !keep) {
			if (el === modal || within(modal, el)) inert = false;
			else if (within(el, modal)) inert = true;
			else return;
		}
		const cs = style(el);
		if (cs && cs.display === "none") return;
		const vis = cs ? cs.visibility === "visible" : ctx.vis;
		const role = roleOf(el);
		if (role === null) return;
		// A checkbox's or a radio's label is its name, and says nothing more itself, as Chromium has it.
		let quiet = ctx.quiet, flat = FLAT.has(role);
		if (role === "LabelText" && !keep) {
			const c = el.control;
			if (c && c.localName === "input" && (typeOf(c) === "checkbox" || typeOf(c) === "radio")) quiet = flat = true;
		}
		const next = { vis, inert, quiet, depth: ctx.depth + 1, tt: cs ? cs.textTransform : ctx.tt };
		if (keep) {
			emit(el, role, out, next, false, keep);
			return;
		}
		if (flat || !vis || inert) {
			const say = vis && !inert && !quiet;
			if (say) pseudo(el, "::before", out);
			for (const c of kidsOf(el)) {
				if (stop) break;
				walk(c, out, next);
			}
			if (say) pseudo(el, "::after", out);
			return;
		}
		emit(el, role, out, next, false);
	};

	if (start) {
		// The element's node, whatever it is (outline() starts at it), with the id it had, or the first.
		const id = typeof ONLY === "number" ? ONLY : nextId++;
		walk(start, [], { vis: true, depth: 0, tt: "none" }, id);
		if (!nodes.length) return { nodes: [] };
		return stop ? { nodes, root: id, cut: true } : { nodes, root: id };
	}
	const kids = [];
	const top = add({ role: { value: "RootWebArea" }, name: { value: one(D.title) }, childIds: kids });
	walk(D.documentElement, kids, { vis: true, depth: 0, tt: "none" });
	if (!kids.length) delete top.childIds;
	return stop ? { nodes, cut: true } : { nodes };
})()`;
}

/**
 * Run before each document's own scripts: keeps what the page's console
 * says, its uncaught errors and rejections, and the resources it failed
 * to load, the last 200, on the window; the top frame's are kept in
 * sessionStorage as it goes, for the next page of the same site.
 */
export const CONSOLE_PRELOAD = String.raw`(() => {
	try {
		const W = window, KEY = ${LOGS};
		if (W[KEY]) return;
		const C = W.console;
		if (!C) return;
		const stringify = JSON.stringify, parse = JSON.parse, toStr = String, now = Date.now.bind(Date);
		const buf = [];
		Object.defineProperty(W, KEY, { value: { buf }, configurable: true });
		const SAVED = "swarm.browser.console";
		const clip = (s) => (s.length > 2000 ? s.slice(0, 2000) + "…" : s);
		const put = (level, text) => {
			buf.push({ level, text: clip(text), at: now() });
			if (buf.length > 200) buf.splice(0, buf.length - 200);
		};
		// An error's stack, the lines that say where: Chromium's starts with the error itself, WebKit's has lines of no place ("eval code@").
		const where = (e) => {
			const s = e && typeof e.stack === "string" ? e.stack : "";
			const lines = s ? s.split("\n").filter((l) => /:\d+/.test(l) && l.indexOf(toStr(e)) !== 0) : [];
			return lines.length ? "\n" + lines.join("\n") : "";
		};
		const errorText = (e) => toStr(e) + where(e);
		// What a value logged says: a string as it is, else its JSON, else String's.
		const said = (v) => {
			if (typeof v === "string") return v;
			try {
				if (v instanceof W.Error) return errorText(v);
				if (v && typeof v === "object" && typeof v.nodeType === "number" && typeof v.nodeName === "string") return "<" + v.nodeName.toLowerCase() + ">";
			} catch (e) {}
			try {
				const j = stringify(v);
				if (j !== undefined) return j.length > 2000 ? j.slice(0, 2000) : j;
			} catch (e) {}
			try {
				return toStr(v);
			} catch (e) {
				return typeof v;
			}
		};
		let busy = false;
		const keep = (level, args) => {
			if (busy) return;
			busy = true;
			try {
				const parts = [];
				for (let i = 0; i < args.length; i++) parts.push(said(args[i]));
				put(level, parts.join(" "));
			} catch (e) {
			} finally {
				busy = false;
			}
		};
		const LEVELS = { log: "log", debug: "log", trace: "log", dir: "log", table: "log", info: "info", warn: "warn", error: "error" };
		for (const m of Object.keys(LEVELS)) {
			const orig = C[m];
			if (typeof orig !== "function") continue;
			C[m] = function (...args) {
				keep(LEVELS[m], args);
				return orig.apply(this, args);
			};
		}
		const assert = C.assert;
		if (typeof assert === "function") {
			C.assert = function (cond, ...args) {
				if (!cond) keep("error", ["Assertion failed:"].concat(args.length ? args : ["console.assert"]));
				return assert.apply(this, [cond].concat(args));
			};
		}
		W.addEventListener("error", (e) => {
			try {
				const t = e.target;
				if (t && t !== W && t.nodeType === 1) {
					const url = t.currentSrc || t.src || t.href || t.getAttribute("src") || t.getAttribute("href") || "";
					put("error", "Failed to load resource (<" + toStr(t.localName) + ">): " + toStr(url));
					return;
				}
				let text = toStr(e.message || (e.error ? toStr(e.error) : "Uncaught exception"));
				if (text.indexOf("Uncaught") !== 0) text = "Uncaught " + text;
				if (e.filename && e.filename !== "undefined") text += " (" + e.filename + ":" + (e.lineno || 0) + ")";
				put("error", text + where(e.error));
			} catch (x) {}
		}, true);
		W.addEventListener("unhandledrejection", (e) => {
			try {
				put("error", "Uncaught (in promise) " + said(e.reason));
			} catch (x) {}
		});
		// What the page before this one, of the same site, kept: taken back once, merged with what's here.
		const takeBack = () => {
			let raw = null;
			try {
				raw = W.sessionStorage.getItem(SAVED);
				if (raw !== null) W.sessionStorage.removeItem(SAVED);
			} catch (e) {
				return;
			}
			if (!raw) return;
			try {
				const got = parse(raw);
				if (!got || !Array.isArray(got.buf) || now() - Number(got.at) > 60000) return;
				const all = got.buf.filter((l) => l && typeof l.text === "string" && typeof l.at === "number" && (l.level === "log" || l.level === "info" || l.level === "warn" || l.level === "error")).concat(buf);
				all.sort((a, b) => a.at - b.at);
				const seen = new Set();
				const merged = all.filter((l) => {
					const k = l.at + "|" + l.level + "|" + l.text;
					if (seen.has(k)) return false;
					seen.add(k);
					return true;
				});
				buf.length = 0;
				for (const l of merged.slice(-200)) buf.push(l);
			} catch (e) {}
		};
		// Only the top frame's are kept: a frame of the same site would write over them.
		if (W === W.top) {
			takeBack();
			W.addEventListener("pagehide", () => {
				try {
					W.sessionStorage.setItem(SAVED, stringify({ at: now(), buf }));
				} catch (e) {}
			});
			W.addEventListener("pageshow", (e) => {
				if (e.persisted) takeBack();
			});
		}
	} catch (e) {}
})();`;

/** What the console kept, the page's and its same-origin frames', oldest first: [{ level, text, at }], emptied with clear. */
export function CONSOLE_DRAIN(clear: boolean): string {
	return String.raw`(() => {
	const KEY = ${LOGS}, clear = ${clear ? "true" : "false"};
	const out = [];
	const visit = (w, depth) => {
		let k = null;
		try {
			k = w[KEY];
		} catch (e) {
			return;
		}
		if (k && Array.isArray(k.buf)) {
			for (const l of k.buf) out.push({ level: l.level, text: l.text, at: l.at });
			if (clear) k.buf.length = 0;
		}
		if (depth > 4) return;
		let n = 0;
		try {
			n = w.frames.length;
		} catch (e) {}
		for (let i = 0; i < n && i < 24; i++) {
			try {
				visit(w.frames[i], depth + 1);
			} catch (e) {}
		}
	};
	visit(window, 0);
	out.sort((a, b) => a.at - b.at);
	return out.slice(-200);
})()`;
}
