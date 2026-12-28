// Marking, over the page: the tools at its foot, with what sends the marks
// (marks.ts), and the note of the mark that's open, beside it.
import { ui, type Child, type IconName } from "swarm";
import { type Tab, type ThreadView } from "./browser";
import { deliver, nameOf, numbered, openNote, ready, removeMark, setTool, undo, writeNote, type Marking, type Tool } from "./marks";
import { surface } from "./surface";

const TOOLS: { id: Tool; icon: IconName; label: string }[] = [
	{ id: "pick", icon: "hand", label: "Mark elements" },
	{ id: "region", icon: "maximize", label: "Mark an area: drag over it" },
	{ id: "draw", icon: "pencil", label: "Draw on the page" },
	{ id: "comment", icon: "message", label: "Comment: mark something and write a note" },
];

const rule = () => <ui.box style={{ width: 1, height: 20, margin: "0 4px", backgroundColor: "divider", flexShrink: 0 }} />;

/** The tools. On a phone a finger's slide scrolls, so there it marks what's tapped alone. */
export function strip(t: Tab, m: Marking, compact: boolean): Child {
	const n = numbered(m).length;
	const drawn = m.marks.length > n;
	const add = n ? `Add ${n} to the draft` : drawn ? "Add the drawing to the draft" : "Add to the draft";
	return (
		<ui.box style={{ position: "absolute", bottom: 16, left: 8, right: 8, zIndex: 2, alignItems: "center" }}>
			<ui.box label="Marking" style={{ flexDirection: "row", flexWrap: "wrap", justifyContent: "center", alignItems: "center", gap: 2, padding: 4, borderRadius: 12, maxWidth: "100%", ...surface }}>
				{TOOLS.filter((x) => !compact || x.id === "pick" || x.id === "comment").map((x) => (
					<ui.iconButton key={x.id} icon={x.icon} label={x.label} onClick={() => setTool(t, x.id)} style={{ width: 34, height: 34, borderRadius: 8, ...(m.tool === x.id ? { backgroundColor: "selected", color: "text" } : {}) }} />
				))}
				{rule()}
				<ui.iconButton icon="undo" label="Undo" disabled={!m.before.length} onClick={() => undo(t)} style={{ width: 34, height: 34, borderRadius: 8 }} />
				{rule()}
				<ui.box style={{ flexDirection: "row", gap: 2, flexShrink: 0 }}>
					<ui.button label={add} kind="ghost" disabled={!ready(m)} onClick={() => deliver(t, false)} style={{ height: 34, borderRadius: 8 }} />
					<ui.button label="Send now" kind="primary" disabled={!ready(m)} onClick={() => deliver(t, true)} style={{ height: 34, borderRadius: 8 }} />
				</ui.box>
			</ui.box>
		</ui.box>
	);
}

const WIDTH = 292;
/** What a note takes under its mark, and the tools at the page's foot. */
const TALL = 150;
const FOOT = 74;

/** Where a note goes: under its mark, or over it where there's no room under it, inside the page. */
function spot(tv: ThreadView, t: Tab, m: Marking, compact: boolean) {
	const at = m.at;
	const wide = m.view.width;
	if (!at || !wide) return { left: 8, top: 8 };
	// The page's points in the window's: a page of a size of its own is drawn to fit, in the middle.
	const place = t.native ? { width: wide * t.zoom, height: m.view.height * t.zoom } : (tv.place ?? m.view);
	const k = Math.min(place.width / wide, place.height / m.view.height);
	const x = (place.width - wide * k) / 2 + at.x * k;
	const y = (place.height - m.view.height * k) / 2 + at.y * k;
	const under = y + at.height * k + 10;
	const side = compact ? { left: 8, right: 8 } : { left: Math.round(Math.max(8, Math.min(x + Math.min(40, (at.width * k) / 4), place.width - WIDTH - 8))) };
	if (under + TALL <= place.height - FOOT) return { ...side, top: Math.round(Math.max(8, under)) };
	if (y - 10 >= TALL) return { ...side, bottom: Math.round(place.height - y + 10) };
	return { ...side, bottom: FOOT };
}

/** The note of the mark that's open. */
export function note(tv: ThreadView, t: Tab, m: Marking, compact: boolean): Child {
	const x = m.marks.find((y) => y.id === m.open);
	if (!x) return null;
	return (
		<ui.box key={`note-${x.id}`} label={`Note on ${nameOf(x)}`} style={{ position: "absolute", zIndex: 3, ...(compact ? {} : { width: WIDTH, maxWidth: "95%" }), ...spot(tv, t, m, compact), padding: "10px 10px 8px", gap: 8, borderRadius: 10, ...surface }}>
			<ui.text style={{ fontFamily: "mono", fontSize: 11.5, color: "text3", whiteSpace: "nowrap", textOverflow: "ellipsis" }}>{`${x.n ? `${x.n} · ` : ""}${nameOf(x)}`}</ui.text>
			{x.lost ? <ui.text style={{ fontSize: "small", color: "text2" }}>It's no longer on the page. The agent gets it as it was.</ui.text> : null}
			<ui.field key={`text-${x.id}`} multiline autoFocus value={x.note} placeholder="What should change?" onChange={(v) => writeNote(t, x.id, v)} onSubmit={() => openNote(t, "")} style={{ border: "none", backgroundColor: "transparent", padding: 0, boxShadow: "none", minHeight: 38 }} />
			<ui.box style={{ flexDirection: "row", alignItems: "center", justifyContent: "flex-end", gap: 6 }}>
				<ui.button label="Remove" kind="ghost" size="sm" onClick={() => removeMark(t, x.id)} />
				<ui.button label="Done" kind="secondary" size="sm" onClick={() => openNote(t, "")} />
			</ui.box>
		</ui.box>
	);
}
