// The font picker, under the Type section's font: every Google Font,
// searched and filtered by kind, each name drawn in its own face; the
// fonts the frame already loads first, and the system's own. Picking one
// links the frame to its stylesheet and sets the selected elements'
// font-family, with what to fall back on.
import { fetch, ui, type Child } from "swarm";
import { bump } from "./engine";
import { find, fontFileOf, KIND_NAMES, previewCssUrl, search, stack, type Font, type Kind } from "./fonts";
import { line, small, type View } from "./kit";

// ---- each name in its own face ----

type Preview = { state: "loading" | "ready" | "failed"; family: string; remove?: () => void; used: number; failedAt?: number };
const previews = new Map<string, Preview>();
let tick = 0;
let loading = 0;
/** How many fonts the window holds for the list at once: the least lately shown let go past it. */
const KEEP = 240;

/** The family a font's name is drawn in, once its letters have come; undefined until then (drawn in Swarm's own). */
export function previewOf(f: Font): string | undefined {
	const have = previews.get(f.family);
	if (have && !(have.state === "failed" && Date.now() - (have.failedAt ?? 0) > 60_000)) {
		have.used = ++tick;
		return have.state === "ready" ? have.family : undefined;
	}
	if (typeof ui.font !== "function" || loading >= 8) return undefined;
	const p: Preview = { state: "loading", family: `Design preview · ${f.family}`, used: ++tick };
	previews.set(f.family, p);
	loading++;
	void (async () => {
		try {
			const res = await fetch(previewCssUrl(f));
			if (!res.ok) throw new Error(String(res.status));
			const src = fontFileOf(await res.text());
			if (!src) throw new Error("no font file");
			p.remove = ui.font({ family: p.family, src });
			p.state = "ready";
			letGo();
		} catch {
			// Asked again a minute on: a network that dropped for a moment doesn't leave the row in the fallback face.
			p.state = "failed";
			p.failedAt = Date.now();
		} finally {
			loading--;
			bump();
		}
	})();
	return undefined;
}

function letGo() {
	const ready = [...previews.values()].filter((p) => p.state === "ready");
	if (ready.length <= KEEP) return;
	ready.sort((a, b) => a.used - b.used);
	for (const p of ready.slice(0, ready.length - KEEP)) {
		p.remove?.();
		for (const [k, v] of previews) if (v === p) previews.delete(k);
	}
}

// ---- the picker ----

/** The system's own fonts, which need nothing loaded. */
const SYSTEM: { name: string; css: string; face: string }[] = [
	{ name: "System UI", css: "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif", face: "system-ui" },
	{ name: "System serif", css: "ui-serif, Georgia, 'Times New Roman', serif", face: "serif" },
	{ name: "System mono", css: "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace", face: "monospace" },
];

export type FontPickerOpts = {
	v: View;
	/** The family the selection is set in now. */
	current: string;
	/** The families the frame already loads. */
	loaded: string[];
	/** The families the design holds the files of. */
	own: string[];
	onPick: (f: Font) => void;
	onSystem: (css: string) => void;
};

const row = { flexDirection: "row", alignItems: "center", gap: 8, height: 32, paddingLeft: 10, paddingRight: 10, borderRadius: "control", justifyContent: "flex-start", width: "100%", hover: { backgroundColor: "hover" }, checked: { backgroundColor: "accentSoft" } } as const;

function fontRow(f: Font, on: boolean, onPick: (f: Font) => void): Child {
	const face = previewOf(f);
	return (
		<ui.pressable key={f.family} label={f.family} role="option" checked={on} onClick={() => onPick(f)} style={row}>
			<ui.text style={{ fontSize: 15, flex: 1, color: "text", ...line, ...(face ? { fontFamily: face as never } : {}) }}>{f.family}</ui.text>
			{on ? <ui.icon icon="check" style={{ width: 14, height: 14, color: "accent", flexShrink: 0 }} /> : <ui.text style={{ ...small, color: "text3" }}>{f.variable ? "Variable" : `${f.weights.length} weight${f.weights.length === 1 ? "" : "s"}`}</ui.text>}
		</ui.pressable>
	);
}

export function fontPicker(o: FontPickerOpts): Child {
	const st = o.v.fonts;
	const cur = o.current.toLowerCase();
	const results = search(st.query, st.category as Kind | "");
	const inFrame = st.query || st.category ? [] : o.loaded.map((n) => find(n)).filter((f): f is Font => !!f);
	const head: Child[] = [];
	if (inFrame.length) {
		head.push(<ui.text key="h-frame" style={{ ...small, padding: "6px 10px 2px" }}>In this frame</ui.text>);
		for (const f of inFrame) head.push(fontRow(f, f.family.toLowerCase() === cur, o.onPick));
	}
	const mine = o.own.filter((n) => !st.category && n.toLowerCase().includes(st.query.trim().toLowerCase()));
	if (mine.length) {
		head.push(<ui.text key="h-own" style={{ ...small, padding: "6px 10px 2px" }}>This design's own</ui.text>);
		for (const n of mine)
			head.push(
				<ui.pressable key={`own-${n}`} label={n} role="option" checked={n.toLowerCase() === cur} onClick={() => o.onSystem(`"${n}", system-ui, sans-serif`)} style={row}>
					<ui.text style={{ fontSize: 15, flex: 1, ...line }}>{n}</ui.text>
					{n.toLowerCase() === cur ? <ui.icon icon="check" style={{ width: 14, height: 14, color: "accent", flexShrink: 0 }} /> : null}
				</ui.pressable>,
			);
	}
	if (!st.query && !st.category) {
		head.push(<ui.text key="h-system" style={{ ...small, padding: "8px 10px 2px" }}>The system's</ui.text>);
		for (const f of SYSTEM)
			head.push(
				<ui.pressable key={f.name} label={f.name} role="option" checked={false} onClick={() => o.onSystem(f.css)} style={row}>
					<ui.text style={{ fontSize: 15, flex: 1, fontFamily: f.face as never, ...line }}>{f.name}</ui.text>
				</ui.pressable>,
			);
		head.push(<ui.text key="h-google" style={{ ...small, padding: "8px 10px 2px" }}>Google Fonts</ui.text>);
	}
	const rows = [...head, ...results.map((f) => fontRow(f, f.family.toLowerCase() === cur, o.onPick))];
	return (
		<ui.box key="font-picker" style={{ gap: 8, padding: 8, borderRadius: "card", backgroundColor: "raised", boxShadow: "0 0 0 1px divider, 0 4px 14px rgba(0,0,0,0.08)", dark: { backgroundColor: "field" } }}>
			<ui.search key="font-search" autoFocus value={st.query} placeholder={`Search ${results.length && !st.query ? "1,600+" : ""} fonts`.replace("  ", " ")} onChange={(q) => void ((st.query = q), bump())} style={{ height: 30 }} />
			<ui.box style={{ flexDirection: "row", flexWrap: "wrap", gap: 4 }}>
				{KIND_NAMES.map(([k, name]) => (
					<ui.pressable key={`k-${k}`} label={name} role="radio" checked={st.category === k} onClick={() => void ((st.category = k), bump())} style={{ height: 22, paddingLeft: 8, paddingRight: 8, borderRadius: "button", backgroundColor: "field", color: "text2", hover: { color: "text" }, checked: { backgroundColor: "accent", color: "accentText" } }}>
						<ui.text style={{ fontSize: "caption", color: "currentColor" }}>{k ? name : "All"}</ui.text>
					</ui.pressable>
				))}
			</ui.box>
			{rows.length ? (
				<ui.list count={rows.length} rowHeight={32} rowKey={(i) => `fr-${i < head.length ? `h${i}` : results[i - head.length]!.family}`} row={(i) => <ui.box style={{ width: "100%", height: 32 }}>{rows[i]}</ui.box>} style={{ height: Math.min(320, rows.length * 32) }} />
			) : (
				<ui.text style={{ ...small, padding: "8px 10px" }}>{`No font is called "${st.query}".`}</ui.text>
			)}
		</ui.box>
	);
}

/** The row that shows the selection's font, in its face, and opens the picker. */
export function fontButton(v: View, family: string): Child {
	const f = find(family);
	const face = f ? previewOf(f) : undefined;
	return (
		<ui.pressable key="font-button" label={`Font: ${family || "inherited"}`} tooltip="Font" role="button" checked={v.fonts.open} onClick={() => void ((v.fonts.open = !v.fonts.open), bump())} style={{ flexDirection: "row", alignItems: "center", gap: 8, height: 32, paddingLeft: 10, paddingRight: 8, borderRadius: "control", backgroundColor: "field", justifyContent: "flex-start", hover: { boxShadow: "inset 0 0 0 1px border" }, checked: { boxShadow: "inset 0 0 0 1px accent" } }}>
			<ui.text style={{ fontSize: 14, flex: 1, ...line, ...(face ? { fontFamily: face as never } : {}) }}>{family || "Inherited"}</ui.text>
			<ui.icon icon={v.fonts.open ? "chevron-down" : "chevron-right"} style={{ width: 12, height: 12, color: "text3", flexShrink: 0 }} />
		</ui.pressable>
	);
}
