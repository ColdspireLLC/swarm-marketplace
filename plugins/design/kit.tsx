// The editor's small parts, in Swarm's own look: what each design's
// window keeps, and the pieces the panels are built of (an icon's
// button, a field with what it is before its value, a section, a choice
// of a few, a color's swatch).
import { ui, type Child } from "swarm";
import { bump } from "./engine";
import * as ops from "./ops";
import * as store from "./store";
import type { Gradient, HSVA } from "./color";
import type { Comment } from "./store";

// ---- what the window keeps of each design it shows ----

export type View = {
	/** The panel's inspector, shown or folded. */
	inspector: boolean;
	comment: string;
	reply: string;
	prop: string;
	value: string;
	renaming: boolean;
	/** The page being renamed in the layers, by its id; null for none. */
	renamingPage: string | null;
	/** An export being made, and one made, waiting to be saved or copied, with what of the frame it couldn't keep. */
	exporting: string;
	ready: { name: string; data: Uint8Array | string; copy?: boolean; notes?: string[] } | null;
	/** The layers folded shut, each as frame/element. */
	folded: Set<string>;
	color: string;
	/** The color field whose picker is open, "" for none. */
	swatches: string;
	/** The open picker's color, as hue, saturation and brightness (a grey keeps its hue). */
	pick: { key: string; hsv: HSVA } | null;
	/** A gradient as it's dragged, before it's kept; the stop in hand. */
	grad: { key: string; g: Gradient } | null;
	stop: number;
	/** The font picker: open, what it's searched for, the kind shown. */
	fonts: { open: boolean; query: string; category: string };
	/** Choosing on a phone: the frame that shows. */
	side: string;
};

/** What the window keeps of each design it shows: each window's own (window), so what's open, typed or picked on a desktop isn't on the phone. Shallow: a View is changed in place, as the plain object it is. */
const views = ui.store(new Map<string, View>(), { window: true, shallow: true });

export function viewOf(work: string): View {
	let v = views.get(work);
	if (!v) {
		// A design deleted in another window, or by an agent, took its view only there: this window's goes as it next opens one, and its comments with it.
		for (const id of views.keys()) if (!store.get(id)) views.delete(id);
		for (const id of commentsRead.keys()) if (!store.get(id)) commentsRead.delete(id);
		views.set(work, (v = { inspector: false, comment: "", reply: "", prop: "", value: "", renaming: false, renamingPage: null, exporting: "", ready: null, folded: new Set(), color: "", swatches: "", pick: null, grad: null, stop: 0, fonts: { open: false, query: "", category: "" }, side: "" }));
	}
	return v;
}

/** A design's comments as last read, and how many changes in they were read: every window's, read once. */
export const commentsRead = new Map<string, { rev: number; list: Comment[] | null }>();

/** Lets go of what was kept for a design that's gone. */
export const forgetView = (work: string) => {
	views.delete(work);
	commentsRead.delete(work);
};

export const said = (e: unknown) => ops.said(e);

/** Asks before an act, as one of Swarm's dialogs; a Swarm from before them goes ahead, as its own menus did. */
export const confirm = (c: Parameters<typeof ui.confirm>[0]): Promise<boolean> => (typeof ui.confirm === "function" ? ui.confirm(c) : Promise.resolve(true));

/** Runs what a click asked for, saying why in a toast when it can't. */
export function act(fn: () => Promise<unknown> | unknown): void {
	void (async () => {
		try {
			await fn();
		} catch (e) {
			ui.toast(said(e));
		}
		bump();
	})();
}

export function ago(at: number): string {
	const s = Math.max(0, (Date.now() - at) / 1000);
	if (s < 60) return "just now";
	if (s < 3600) return `${Math.floor(s / 60)}m ago`;
	if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
	if (s < 86400 * 30) return `${Math.floor(s / 86400)}d ago`;
	return new Date(at).toISOString().slice(0, 10);
}

// ---- the look ----

export const line = { flexShrink: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } as const;
export const small = { fontSize: "caption", color: "text3", flexShrink: 0 } as const;
export const heading = { fontSize: "small", fontWeight: 600, color: "text" } as const;
/** What floats over the canvas: a toolbar, the zoom. Solid, as Swarm's popovers: an edge, a soft shadow. */
export const floating = { flexDirection: "row", alignItems: "center", gap: 2, padding: 4, borderRadius: "panel", backgroundColor: "overlay", border: "1px solid border", boxShadow: "0 8px 24px rgba(0,0,0,0.12), 0 2px 6px rgba(0,0,0,0.06)", pointerEvents: "auto" } as const;

/** An icon's button: its hover a circle, as Swarm's icon buttons. */
const press = { alignItems: "center", justifyContent: "center", borderRadius: "button", color: "text2", flexShrink: 0, hover: { backgroundColor: "hover", color: "text" }, disabled: { opacity: 0.4 } } as const;
const lit = { backgroundColor: "accent", color: "accentText", hover: { backgroundColor: "accent", color: "accentText" } } as const;

/** A round button of an icon: a tool, an act. On, it's filled with the accent, as the tool in hand. */
export function iconPress(icon: string, name: string, onClick: () => void, o: { on?: boolean; disabled?: boolean; size?: number; role?: "radio" | "button"; danger?: boolean } = {}): Child {
	const size = o.size ?? 28;
	return (
		<ui.pressable key={name} label={name} tooltip={name} role={o.role ?? "button"} checked={o.role === "radio" ? !!o.on : undefined} disabled={o.disabled} onClick={onClick} style={{ ...press, width: size, height: size, ...(o.danger ? { hover: { backgroundColor: "redSoft", color: "red" } } : {}), ...(o.on ? lit : {}) }}>
			<ui.icon icon={icon as never} style={{ width: size >= 28 ? 16 : 14, height: size >= 28 ? 16 : 14, color: "currentColor" }} />
		</ui.pressable>
	);
}

/** A thin line between the groups of a toolbar. */
export const rule = (key: string): Child => <ui.box key={key} style={{ width: 1, height: 16, backgroundColor: "divider", margin: "0 3px", flexShrink: 0 }} />;

const fieldBox = { flexDirection: "row", alignItems: "center", gap: 6, height: 28, paddingLeft: 8, paddingRight: 6, borderRadius: "control", backgroundColor: "field", minWidth: 0, boxShadow: "inset 0 0 0 1px transparent", hover: { boxShadow: "inset 0 0 0 1px border" }, focus: { boxShadow: "inset 0 0 0 1px accent" } } as const;
const bare = { flex: 1, minWidth: 0, height: 26, padding: 0, fontSize: "small", backgroundColor: "transparent", boxShadow: "none", fontVariantNumeric: "tabular-nums" } as const;

export type Field = {
	id: string;
	/** What it is, before its value: an icon of the plugin's or Swarm's, or a letter. */
	icon?: string;
	letter?: string;
	value: string;
	/** What it's called: its name to a screen reader, its tooltip, and what it shows empty. */
	name: string;
	/** Its value isn't set on the element, only what it comes to: shown fainter. */
	dim?: boolean;
	onSubmit: (text: string) => void;
	before?: Child;
};

/** A property's field: what it is, then its value, which Enter applies. */
/** What a field shows for elements whose values differ: left as it is, it changes none of them. */
export const MIXED = "Mixed";

export function propField(f: Field): Child {
	return (
		<ui.box key={f.id} tooltip={f.name} style={fieldBox}>
			{f.before}
			{f.icon ? <ui.icon icon={f.icon as never} style={{ width: 14, height: 14, color: "text3", flexShrink: 0 }} /> : f.letter ? <ui.text style={{ fontSize: "caption", color: "text3", flexShrink: 0, minWidth: 9 }}>{f.letter}</ui.text> : null}
			<ui.field key={f.id} value={f.value} placeholder={f.name} onSubmit={(t) => (f.value === MIXED && t.trim() === MIXED ? undefined : f.onSubmit(t))} style={{ ...bare, color: f.dim ? "text2" : "text" }} />
		</ui.box>
	);
}

/** A select, as the fields beside it. */
export const pick = { height: 28, minWidth: 0, paddingLeft: 8, paddingRight: 6, borderRadius: "control", backgroundColor: "field", fontSize: "small", justifyContent: "space-between", alignSelf: "stretch", hover: { boxShadow: "inset 0 0 0 1px border" } } as const;

/** Two fields side by side, or one across. */
export const pair = (key: string, ...children: Child[]): Child => (
	<ui.box key={key} style={{ display: "grid", gridTemplateColumns: children.length > 1 ? "1fr 1fr" : "1fr", gap: 8 }}>
		{children}
	</ui.box>
);

/** A group of the inspector: its name, what acts on it at the end of its line, and its rows. */
export function section(title: string, rows: Child, action?: Child): Child {
	return (
		<ui.box key={title} style={{ padding: "10px 12px 12px", gap: 8, borderTop: "1px solid divider" }}>
			<ui.box style={{ flexDirection: "row", alignItems: "center", minHeight: 22 }}>
				<ui.text style={{ ...heading, flex: 1 }}>{title}</ui.text>
				{action}
			</ui.box>
			{rows}
		</ui.box>
	);
}

/** The one chosen of a choice: raised over its track, as Swarm's thumb (in the dark theme, the selected fill). Set by what's chosen, not the checked state, which takes no dark variant. */
export const thumb = { backgroundColor: "raised", color: "text", boxShadow: "0 0 0 1px edge, 0 1px 2px rgba(0,0,0,0.12)", hover: { color: "text" }, dark: { backgroundColor: "selected", boxShadow: "0 0 0 1px edge" } } as const;

/** A choice of a few, each an icon: the one chosen raised, as Swarm's segmented control, its track and thumb capsules. */
export function choice(name: string, value: string, options: readonly (readonly [value: string, icon: string, name: string])[], onChange: (value: string) => void): Child {
	return (
		<ui.box key={name} tooltip={name} style={{ flexDirection: "row", height: 28, padding: 2, gap: 2, borderRadius: "button", backgroundColor: "field", boxShadow: "inset 0 0 0 1px divider", minWidth: 0 }}>
			{options.map(([val, icon, label]) => (
				<ui.pressable key={val} label={label} tooltip={label} role="radio" checked={value === val} onClick={() => onChange(val)} style={{ flex: 1, height: 24, alignItems: "center", justifyContent: "center", borderRadius: "control", color: "text3", hover: { color: "text" }, ...(value === val ? thumb : {}) }}>
					<ui.icon icon={icon as never} style={{ width: 14, height: 14, color: "currentColor" }} />
				</ui.pressable>
			))}
		</ui.box>
	);
}

/** A color's swatch: the color on a ring, a slash where there's none. */
export function swatch(color: string, o: { size?: number; name?: string; onClick?: () => void; on?: boolean } = {}): Child {
	const size = o.size ?? 16;
	const look = { width: size, height: size, borderRadius: 4, flexShrink: 0, backgroundColor: (color || "transparent") as never, boxShadow: o.on ? "0 0 0 1px bg, 0 0 0 2.5px accent" : "inset 0 0 0 1px color-mix(in srgb, text 16%, transparent)", alignItems: "center", justifyContent: "center" } as const;
	const none = color ? null : <ui.box style={{ width: size * 0.9, height: 1.5, backgroundColor: "red", transform: "rotate(-45deg)" }} />;
	if (!o.onClick) return <ui.box key={`sw-${color}`} style={look}>{none}</ui.box>;
	return (
		<ui.pressable key={`sw-${color}`} label={o.name ?? (color || "No color")} tooltip={o.name ?? (color || "No color")} onClick={o.onClick} style={{ ...look, hover: { transform: "scale(1.12)" } }}>
			{none}
		</ui.pressable>
	);
}

/** An empty place's icon in a tile, as Swarm's own empty states. */
export const tile = (icon: string): Child => (
	<ui.box style={{ width: 40, height: 40, borderRadius: "card", backgroundColor: "field", boxShadow: "inset 0 0 0 1px divider", alignItems: "center", justifyContent: "center", marginBottom: 6 }}>
		<ui.icon icon={icon as never} style={{ width: 18, height: 18, color: "text2" }} />
	</ui.box>
);

/** A place that has nothing yet, or can't show what it has: what it is, why, and what to do. */
export function notice(icon: string, title: string, text: string, more?: Child): Child {
	return (
		<ui.box style={{ flex: 1, alignItems: "center", justifyContent: "center", padding: 24, gap: 6 }}>
			{tile(icon)}
			<ui.text style={{ fontWeight: 600, textAlign: "center" }}>{title}</ui.text>
			<ui.text style={{ color: "text2", textAlign: "center", maxWidth: 360, fontSize: "body" }}>{text}</ui.text>
			{more}
		</ui.box>
	);
}
