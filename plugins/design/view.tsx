// What the user sees: a design's canvas, its tools and zoom floating
// over it, the layers and the inspector beside it (inspector.tsx),
// beside a thread in the Design panel or full size on Design's page; the
// library of designs; each turn's card in a thread's timeline; and the
// row above the composer that says what's selected.
import { ui, type Child, type Style } from "swarm";
import { download, isDownloading } from "./chromium";
import { cantDraw, forget, look, needsChromium, peek, picture, redo, retry, shape, short, shutdown, stage, thumb, undo, useTool, watched, type Selection, type Session, type Tool } from "./engine";
import { chooser, compactChooser, readyLine, waiting } from "./choosing";
import { forgetChoices } from "./choose";
import { inspector, outline, type Place } from "./inspector";
import { act, ago, confirm, floating, forgetView, iconPress, line, notice, rule, said, small, tile as emptyTile, viewOf, type View } from "./kit";
import * as ops from "./ops";
import * as store from "./store";
import type { Work } from "./store";

/** The library's search and whether it shows the archived: each window's own (window), so a search on a desktop isn't on the phone. */
const library = ui.store({ query: "", archived: false }, { window: true });
/** Why the window's download of Chromium failed: the window's whose user asked for it. */
const downloadError = ui.state("", { window: true });

const canvasColor = () => look().ground as `#${string}`;

/** How wide Design's page is before the inspector sits beside the canvas, and before the layers do too. */
const BESIDE_FROM = 760;
const LAYERS_FROM = 1040;

// ---- the canvas ----

function getChromium() {
	downloadError.value = "";
	act(async () => {
		try {
			await download();
			await shutdown();
			retry();
		} catch (e) {
			downloadError.value = said(e);
		}
	});
}

async function zoom(s: Session | undefined, how: string) {
	if (!s) return;
	const cam = await stage<{ z: number }>(s, "zoom", how);
	s.zoom = cam.z;
}

/** The design's name, which opens what's done with the design itself; a field while it's renamed. */
function title(w: Work, v: View, o: Place): Child {
	if (v.renaming) {
		return (
			<ui.box key="rename" style={{ flex: 1, minWidth: 80, maxWidth: 260 }}>
				<ui.field
					key="rename"
					autoFocus
					value={w.title}
					placeholder="Name the design"
					onSubmit={(t) =>
						act(async () => {
							v.renaming = false;
							if (t.trim()) await store.rename(w.id, t);
						})
					}
					style={{ height: 28, fontSize: "body" }}
				/>
			</ui.box>
		);
	}
	const others = store
		.list()
		.filter((x) => x.id !== w.id)
		.slice(0, 12);
	return (
		<ui.menu key="title" label={`${w.title}: rename it, or show another design`} style={{ flexDirection: "row", alignItems: "center", gap: 6, height: 28, paddingLeft: 10, paddingRight: 8, borderRadius: "button", flexShrink: 1, minWidth: 0, hover: { backgroundColor: "hover" }, checked: { backgroundColor: "hover" } }}>
			<ui.icon icon="brush" style={{ width: 14, height: 14, color: "text2", flexShrink: 0 }} />
			<ui.text style={{ fontSize: "body", fontWeight: 600, ...line }}>{w.title}</ui.text>
			<ui.icon icon="chevron-down" style={{ width: 12, height: 12, color: "text3", flexShrink: 0 }} />
			<ui.item label="Rename…" icon="pencil" onClick={() => void (v.renaming = true)} />
			{o.thread ? <ui.item label="Open full size" icon="maximize" href={`swarm://plugin/design/w/${w.id}`} /> : null}
			<ui.item label="Library" icon="layers" href="swarm://plugin/design/" />
			{o.thread && others.length ? <ui.separator /> : null}
			{o.thread && others.length ? <ui.heading text="Show another design here" /> : null}
			{o.thread ? others.map((x) => <ui.item key={x.id} label={x.title} detail={`${x.frames.length} frame${x.frames.length === 1 ? "" : "s"}`} onClick={() => act(() => store.link(o.thread, x.id))} />) : null}
			<ui.separator />
			<ui.item label="New design" icon="plus" onClick={() => act(() => ops.create(o.thread, { title: "" }))} />
		</ui.menu>
	);
}

const TOOLS = [
	["select", "icons/cursor.svg", "Select (V)"],
	["hand", "hand", "Move the canvas (H)"],
] as const;
const DRAW_TOOLS = [
	["frame", "icons/frame-tool.svg", "Frame (F): drag one out, on the canvas or in a frame"],
	["rect", "icons/rect.svg", "Rectangle (R)"],
	["ellipse", "icons/ellipse.svg", "Ellipse (O)"],
	["text", "icons/text-tool.svg", "Text (T)"],
	["image", "icons/image-tool.svg", "Picture: click where it goes, or drop or paste one on the canvas"],
] as const;

/** Plays the frame selected, else the page's first; stops what's played. */
function playButton(s: Session): Child {
	if (s.playing) return iconPress("stop", "Stop playing (Esc)", () => act(() => stage(s, "play", "")), { on: true, size: 30 });
	const w = store.get(s.work);
	const onPage = w?.frames.filter((f) => f.page === s.pageId) ?? [];
	const f = onPage.find((m) => m.id === s.sel?.frame) ?? onPage[0];
	return iconPress("play", f ? `Play ${f.title}` : "Play a frame", () => f && act(() => stage(s, "play", f.id)), { disabled: !f, size: 30 });
}

/** Over the canvas: the tools and undo at its foot, the zoom at its top corner. */
function floaters(s: Session): Child[] {
	return [
		<ui.box key="tools" style={{ position: "absolute", left: 0, right: 0, bottom: 14, alignItems: "center", pointerEvents: "none" }}>
			<ui.box style={floating}>
				{TOOLS.map(([id, icon, name]) => iconPress(icon, name, () => act(() => useTool(s, id)), { on: s.tool === id, role: "radio", size: 30 }))}
				{rule("r0")}
				{DRAW_TOOLS.map(([id, icon, name]) => iconPress(icon, name, () => act(() => useTool(s, s.tool === id ? "select" : id)), { on: s.tool === id, role: "radio", size: 30 }))}
				{rule("r2")}
				{iconPress("message", "Comment (C)", () => act(() => useTool(s, s.tool === "comment" ? "select" : "comment")), { on: s.tool === "comment", role: "radio", size: 30 })}
				{rule("r1")}
				{playButton(s)}
				{iconPress("undo", s.undo.length ? `Undo ${s.undo[s.undo.length - 1]!.label}` : "Undo", () => act(() => undo(s)), { disabled: !s.undo.length, size: 30 })}
				{iconPress("redo", s.redo.length ? `Redo ${s.redo[s.redo.length - 1]!.label}` : "Redo", () => act(() => redo(s)), { disabled: !s.redo.length, size: 30 })}
			</ui.box>
		</ui.box>,
		<ui.box key="zoom" style={{ position: "absolute", right: 12, top: 12, pointerEvents: "none" }}>
			<ui.box style={{ ...floating, padding: 3, gap: 0 }}>
				{iconPress("icons/minus.svg", "Zoom out", () => act(() => zoom(s, "out")), { size: 26 })}
				<ui.menu label={`Zoom: ${Math.round(s.zoom * 100)}%`} style={{ height: 26, minWidth: 46, paddingLeft: 6, paddingRight: 6, alignItems: "center", justifyContent: "center", borderRadius: "button", hover: { backgroundColor: "hover" }, checked: { backgroundColor: "hover" } }}>
					<ui.text style={{ fontSize: "small", fontWeight: 500, color: "text2", fontVariantNumeric: "tabular-nums" }}>{`${Math.round(s.zoom * 100)}%`}</ui.text>
					<ui.item label="Fit the design" shortcut="1" onClick={() => act(() => zoom(s, "fit"))} />
					<ui.item label="Fit the selection's frame" shortcut="2" onClick={() => act(() => zoom(s, "selection"))} />
					<ui.item label="100%" shortcut="0" onClick={() => act(() => zoom(s, "100"))} />
				</ui.menu>
				{iconPress("plus", "Zoom in", () => act(() => zoom(s, "in")), { size: 26 })}
			</ui.box>
		</ui.box>,
	];
}

/**
 * Where a design nears what it holds, or the page shown is heavy to show,
 * a note at the canvas's top corner says so, as a design tool warns of
 * its memory: nothing while it's neither.
 */
function heavy(w: Work, page: string): Child {
	const total = store.weightOf(w);
	const here = store.weightOf(w, page);
	let text = "";
	if (total >= store.LIMITS.designWarn) text = `This design is ${store.mb(total)} of the ${store.mb(store.LIMITS.designBytes)} it can hold. Move some pages to a design of their own.`;
	else if (here >= store.LIMITS.pageWarn) text = `This page is heavy (${store.mb(here)}): it's slow to show. Move some frames to another page.`;
	if (!text) return null;
	return (
		<ui.box key="heavy" style={{ position: "absolute", left: 12, top: 12, maxWidth: "60%", pointerEvents: "none" }}>
			<ui.box tooltip={text} style={{ flexDirection: "row", alignItems: "center", gap: 6, padding: "5px 10px", borderRadius: "panel", backgroundColor: "amberSoft", boxShadow: "0 0 0 1px border" }}>
				<ui.icon icon="alert" tone="amber" style={{ width: 14, height: 14, flexShrink: 0 }} />
				<ui.text style={{ fontSize: "small", ...line }}>{text}</ui.text>
			</ui.box>
		</ui.box>
	);
}

/** A design's canvas: its tools over it, its layers and its inspector beside it where there's room, the inspector under it in a panel. */

/** The canvas's name, with the tool it's in: what a screen reader says of it, and what a click on it will do. */
const TOOL_LABELS: Record<Tool, string> = {
	select: "The canvas",
	hand: "The canvas, moving",
	comment: "The canvas, commenting",
	frame: "The canvas, drawing a frame",
	rect: "The canvas, drawing a rectangle",
	ellipse: "The canvas, drawing an ellipse",
	text: "The canvas, drawing a text",
	pick: "The canvas, picking a color",
	image: "The canvas, placing a picture",
};
function canvasLabel(s: Session | null | undefined): string {
	if (s?.compare) return s.compare.seated ? "The canvas, comparing: an arrow keeps the frame on its side" : "The canvas, about to compare";
	return TOOL_LABELS[s?.tool ?? "select"];
}

export function canvas(w: Work, o: Place): Child {
	const v = viewOf(w.id);
	const s = peek(w.id);
	const asked = store.openChoice(w.id);
	const choosing = asked && !asked.aside ? asked : undefined;
	let body: Child;
	let live = false;
	// What can't be drawn says so on the window's own colors: the canvas's ground follows the Canvas setting, or
	// a light one until a page tells the window's theme, and a notice on it reads as a bright slab, or not at all.
	let ground = true;
	const fill = { flex: 1, minHeight: 0, minWidth: 0, width: "100%", alignSelf: "stretch", borderRadius: 0 } as const;
	if (s?.native) {
		// The canvas's page, live in the window, which takes the pointer and keys itself. A window that doesn't
		// hold it (a phone's) draws its picture instead, its pointer and keys going to the page.
		const fb = picture(w.id, o.wide, o.thread);
		live = true;
		body = (
			<ui.webview webview={s.native.id} label={canvasLabel(s)} style={fill}>
				{fb ? <ui.framebuffer framebuffer={fb} label={canvasLabel(s)} drags keyboard={s.editing} style={fill} /> : notice("layers", "Four designs are on screen", "Design draws four canvases at once: close another one's panel to see this one.")}
			</ui.webview>
		);
	} else if (needsChromium()) {
		ground = false;
		body = notice(
			"download",
			"Design needs a Chromium",
			downloadError.value || "Where no window of Swarm on a computer has the canvas, a headless Chromium on the agents' computer draws it. Download one (about 120 MB), or install Chrome, Chromium or Edge.",
			<ui.box style={{ marginTop: 10 }}>
				<ui.button label={isDownloading() ? "Downloading…" : "Download Chromium"} kind="primary" disabled={isDownloading()} onClick={getChromium} />
			</ui.box>,
		);
	} else if (cantDraw(w.id)) {
		ground = false;
		body = notice("alert", "The canvas can't draw", cantDraw(w.id), <ui.box style={{ marginTop: 10 }}><ui.button label="Try again" icon="refresh" kind="secondary" onClick={retry} /></ui.box>);
	} else {
		const fb = picture(w.id, o.wide, o.thread);
		// A Swarm that says where it draws the picture gets one that fills the place; an older one, the picture's own shape.
		const ratio = shape(w.id);
		live = fb !== 0;
		body = fb ? (
			ratio ? (
				// As wide as its place, at its own shape: what's below it is the canvas's color, and what doesn't fit is cut off, not scaled.
				<ui.box style={{ flex: 1, minHeight: 0, overflow: "hidden" }}>
					{/* Swarm fits the picture in its element and leaves black where their shapes differ by a pixel's rounding: the element is a hair larger than a box that cuts it off on every side, so those slivers fall outside. */}
					<ui.box style={{ alignSelf: "stretch", aspectRatio: ratio * 1.012, overflow: "hidden", flexShrink: 0 }}>
						<ui.framebuffer framebuffer={fb} label={canvasLabel(s)} drags keyboard={!!s?.editing} style={{ alignSelf: "stretch", marginLeft: -8, marginRight: -8, marginTop: -4, aspectRatio: ratio * 1.004, flexShrink: 0, borderRadius: 0 }} />
					</ui.box>
				</ui.box>
			) : (
				<ui.framebuffer framebuffer={fb} label={canvasLabel(s)} drags keyboard={!!s?.editing} style={fill} />
			)
		) : s ? (
			notice("layers", "Four designs are on screen", "Design draws four canvases at once: close another one's panel to see this one.")
		) : (
			<ui.box style={{ flex: 1, alignItems: "center", justifyContent: "center" }}>
				<ui.spinner />
			</ui.box>
		);
	}
	const board = (
		<ui.box key="board" style={{ flex: 1, minHeight: 120, minWidth: 0, position: "relative", ...(ground ? { backgroundColor: canvasColor() } : {}) }}>
			{body}
			{live && s && !choosing && !short(s) ? floaters(s) : null}
			{live && s && !choosing && !short(s) ? heavy(w, s.pageId) : null}
		</ui.box>
	);
	if (choosing) {
		if (o.compact) return compactChooser(w, choosing, board);
		// A comment being written or read, and the tweaks of a frame selected, still have their place.
		const beside = s?.draft || s?.pin || (s?.sel?.kind === "frame" && s.sel.tweaks?.length);
		return chooser(w, choosing, s, board, beside ? inspector(w, s, v, { ...o, wide: false }) : null);
	}
	const open = v.inspector || !!s?.sel || !!s?.draft || !!s?.pin || !!v.ready || !!v.exporting;
	const under = open ? inspector(w, s, v, { ...o, wide: false }) : null;
	const toggle = iconPress("sliders", v.inspector ? "Hide the inspector" : "Show the inspector", () => void (v.inspector = !v.inspector), { on: v.inspector && !s?.sel });
	const bar = { flexDirection: "row", alignItems: "center", gap: 4, height: 40, padding: "0 8px 0 6px", flexShrink: 0, borderBottom: "1px solid divider" } as const;
	if (!o.wide) {
		return (
			<ui.box style={{ flex: 1, minHeight: 0, minWidth: 0, alignSelf: "stretch" }}>
				<ui.box key="bar" style={bar}>
					{title(w, v, o)}
					<ui.box style={{ flex: 1 }} />
					{asked ? waiting(asked) : null}
					{toggle}
				</ui.box>
				{board}
				{under ? <ui.scroll style={{ maxHeight: "48%", flexShrink: 0, borderTop: "1px solid divider" }}>{under}</ui.scroll> : null}
			</ui.box>
		);
	}
	// The layers, the canvas and the inspector side by side where the page has the room; on a narrow window, or
	// a phone, the canvas with the inspector under it, as beside a thread.
	return (
		<ui.box style={{ flex: 1, minHeight: 0, minWidth: 0, alignSelf: "stretch" }}>
			{asked ? (
				<ui.box key="asked" style={{ ...bar, justifyContent: "space-between", padding: "0 10px 0 16px" }}>
					<ui.text style={{ ...line, fontSize: "body", color: "text2" }}>The agent asks you to choose between frames.</ui.text>
					{waiting(asked)}
				</ui.box>
			) : null}
			{o.headed ? null : (
				<ui.box key="bar" style={{ ...bar, media: [{ minWidth: LAYERS_FROM, style: { display: "none" } }] }}>
					{title(w, v, o)}
					<ui.box style={{ flex: 1 }} />
					{o.barred ? null : <ui.box style={{ media: [{ minWidth: BESIDE_FROM, style: { display: "none" } }] }}>{toggle}</ui.box>}
				</ui.box>
			)}
			<ui.box style={{ flex: 1, minHeight: 0, flexDirection: "row" }}>
				<ui.box key="layers" style={{ width: 240, flexShrink: 0, minHeight: 0, borderRight: "1px solid divider", display: "none", media: [{ minWidth: LAYERS_FROM, style: { display: "flex" } }] }}>
					{outline(w, s, v, true, o.headed ? undefined : <ui.box style={{ flexDirection: "row", alignItems: "center", height: 44, padding: "0 6px", flexShrink: 0 }}>{title(w, v, o)}</ui.box>)}
				</ui.box>
				<ui.box key="middle" style={{ flex: 1, minWidth: 0, minHeight: 0 }}>
					{board}
					{under ? <ui.scroll key="under" style={{ maxHeight: "48%", flexShrink: 0, borderTop: "1px solid divider", media: [{ minWidth: BESIDE_FROM, style: { display: "none" } }] }}>{under}</ui.scroll> : null}
				</ui.box>
				<ui.scroll key="beside" style={{ width: 264, flexShrink: 0, borderLeft: "1px solid divider", display: "none", media: [{ minWidth: BESIDE_FROM, style: { display: "flex" } }] }}>{inspector(w, s, v, o)}</ui.scroll>
			</ui.box>
		</ui.box>
	);
}

// ---- beside a thread ----

/** The Design panel of a thread: its design's canvas, or how to start one. */
export function panel(thread: string, compact = false): Child {
	const w = store.linked(thread);
	if (w) return canvas(w, { thread, wide: false, compact });
	const recent = store.list().slice(0, 8);
	return (
		<ui.scroll style={{ flex: 1 }}>
			<ui.box style={{ padding: "40px 20px 24px", gap: 20, alignItems: "center" }}>
				<ui.box style={{ alignItems: "center", gap: 6 }}>
					{emptyTile("brush")}
					<ui.text style={{ fontWeight: 600 }}>No design in this thread yet</ui.text>
					<ui.text style={{ color: "text2", textAlign: "center", maxWidth: 340, fontSize: "body" }}>Ask the agent for one: type /design and what to draw. It draws frames here, which you select, comment on and edit.</ui.text>
				</ui.box>
				<ui.box style={{ flexDirection: "row", justifyContent: "center", alignSelf: "stretch" }}>
					<ui.button label="New design" icon="plus" kind="secondary" onClick={() => act(() => ops.create(thread, { title: "" }))} />
				</ui.box>
				{recent.length ? (
					<ui.box style={{ alignSelf: "stretch", gap: 2, marginTop: 4 }}>
						<ui.text style={{ fontSize: "small", fontWeight: 600, color: "text2", padding: "0 8px 4px" }}>Or show one from the library</ui.text>
						{recent.map((x) => (
							<ui.pressable key={x.id} label={`Show ${x.title}`} onClick={() => act(() => store.link(thread, x.id))} style={{ flexDirection: "row", gap: 8, height: 32, padding: "0 8px", borderRadius: "control", justifyContent: "flex-start", hover: { backgroundColor: "hover" } }}>
								<ui.icon icon="brush" style={{ width: 14, height: 14, color: "text3", flexShrink: 0 }} />
								<ui.text style={{ flex: 1, fontSize: "body", ...line }}>{x.title}</ui.text>
								<ui.text style={small}>{ago(x.updated)}</ui.text>
							</ui.pressable>
						))}
					</ui.box>
				) : null}
			</ui.box>
		</ui.scroll>
	);
}

/** What's selected on a thread's design, which goes with its next message. */
export function selected(thread: string): { sel: Selection; work: Work; session: Session } | null {
	const w = store.linked(thread);
	const s = w ? peek(w.id) : undefined;
	return w && s?.sel ? { sel: s.sel, work: w, session: s } : null;
}

/** The design a thread's agent is changing this turn, where no window has its canvas up. */
function unwatched(thread: string): Work | null {
	const w = ops.drawingNow(thread);
	if (!w) return null;
	const s = peek(w.id);
	return !s || !watched(s) ? w : null;
}

export function contextSummary(thread: string): Child {
	const picked = readyLine(thread);
	if (picked) return <ui.text style={line}>{picked}</ui.text>;
	const x = selected(thread);
	if (!x) {
		const w = unwatched(thread);
		return w ? <ui.text style={line}>{`Design: the agent is drawing ${w.title}`}</ui.text> : null;
	}
	const what = x.sel.kind === "frame" ? `the frame ${x.sel.title}` : x.sel.items.length > 1 ? `${x.sel.items.length} elements of ${x.sel.title}` : `<${x.sel.items[0]!.tag}>${x.sel.items[0]!.preview ? ` "${x.sel.items[0]!.preview.slice(0, 32)}"` : ""}`;
	return <ui.text style={line}>{`Design: ${what} selected`}</ui.text>;
}

export function contextAction(thread: string): Child {
	if (readyLine(thread)) return <ui.iconButton icon="eye" label="Show it in the Design panel" href="swarm://panel/design/design" />;
	const x = selected(thread);
	if (!x) return unwatched(thread) ? <ui.iconButton icon="eye" label="Watch it in the Design panel" href="swarm://panel/design/design" /> : null;
	return <ui.iconButton icon="x" label="Clear the selection: don't send it with the message" onClick={() => act(() => stage(x.session, "select", "", []))} />;
}

// ---- a turn's card ----

/** What a turn of the agent's did to a design, in the thread's timeline. */
export function turnCard(m: { thread: string; turn: number; work: string; created: string[]; updated: string[]; restored: boolean }): Child {
	const w = store.get(m.work);
	if (!w) return null;
	const name = (id: string) => w.frames.find((f) => f.id === id)?.title;
	const drew = m.created.map(name).filter(Boolean) as string[];
	const changed = m.updated.map(name).filter(Boolean) as string[];
	const gone = m.created.length + m.updated.length - drew.length - changed.length;
	// A turn over many frames names the first few.
	const few = (names: string[]) => (names.length > 4 ? `${names.slice(0, 3).join(", ")} and ${names.length - 3} more` : names.join(", "));
	const did = [drew.length ? `Drew ${few(drew)}` : "", changed.length ? `${drew.length ? "changed" : "Changed"} ${few(changed)}` : "", gone && !drew.length && !changed.length ? "Its frames were deleted since" : ""].filter(Boolean).join(" · ");
	const shown = [...m.created, ...m.updated].filter((id) => name(id)).slice(0, 3);
	const more = m.created.length + m.updated.length - gone - shown.length;
	const tile = { width: 176, height: 110, borderRadius: "control", overflow: "hidden", backgroundColor: "field", boxShadow: "0 0 0 1px border", flexShrink: 0 } as const;
	return (
		<ui.card title={w.title} icon="brush">
			<ui.box style={{ gap: 10 }}>
				<ui.text style={{ color: "text2", fontSize: "body" }}>{m.restored ? `${did} · restored to before this turn` : did}</ui.text>
				{shown.length ? (
					<ui.box style={{ flexDirection: "row", gap: 8, flexWrap: "wrap" }}>
						{shown.map((id) => {
							const bytes = thumb(w.id, id);
							return (
								<ui.pressable key={id} label={`Open ${name(id)}`} href="swarm://panel/design/design" style={{ ...tile, alignItems: "stretch", justifyContent: "flex-start", hover: { boxShadow: "0 0 0 1px borderStrong, 0 2px 8px rgba(0,0,0,0.08)" } }}>
									{bytes ? <ui.image src={bytes} alt={name(id)!} style={{ width: 176, height: 110, objectFit: "cover" }} /> : null}
								</ui.pressable>
							);
						})}
						{more > 0 ? (
							<ui.box style={{ ...tile, width: 56, alignItems: "center", justifyContent: "center" }}>
								<ui.text style={{ color: "text2", fontSize: "body" }}>{`+${more}`}</ui.text>
							</ui.box>
						) : null}
					</ui.box>
				) : null}
				<ui.box style={{ flexDirection: "row", gap: 6, flexWrap: "wrap" }}>
					<ui.button label="Open" icon="sidebar-right" kind="secondary" size="sm" href="swarm://panel/design/design" />
					<ui.button label="Full size" icon="maximize" kind="ghost" size="sm" href={`swarm://plugin/design/w/${w.id}`} />
					{m.restored ? null : (
						<ui.button
							label="Restore previous version"
							icon="rewind"
							kind="ghost"
							size="sm"
							onClick={() => act(async () => (await confirm({ title: "Restore the design to before this turn?", text: "The frames this turn drew go, and the ones it changed come back as they were. Undo on the canvas takes the restore back.", action: "Restore" })) && ui.toast(await ops.restoreTurn(m.thread, m.turn)))}
						/>
					)}
				</ui.box>
			</ui.box>
		</ui.card>
	);
}

// ---- the library ----

const CARD = 252;
/** From how wide the library lays its cards out side by side; narrower, a phone's, one across. */
const WIDE_LIST = 600;
const cardWidth: Style = { width: "100%", media: [{ minWidth: WIDE_LIST, style: { width: CARD } }] };

function workCard(w: Work): Child {
	const cover = w.frames[0];
	const bytes = cover ? thumb(w.id, cover.id) : null;
	return (
		<ui.box key={w.id} style={{ ...cardWidth, borderRadius: "card", backgroundColor: "raised", boxShadow: "0 0 0 1px edge", overflow: "hidden", hover: { boxShadow: "0 0 0 1px borderStrong, 0 6px 18px rgba(0,0,0,0.08)" }, transition: { duration: 140, colors: true } }}>
			<ui.pressable label={`Open ${w.title}`} href={`swarm://plugin/design/w/${w.id}`} style={{ height: 158, alignItems: "stretch", justifyContent: "flex-start", backgroundColor: "field", borderBottom: "1px solid divider" }}>
				{bytes ? <ui.image src={bytes} alt={w.title} style={{ width: "100%", height: 158, objectFit: "cover" }} /> : <ui.box style={{ flex: 1, alignItems: "center", justifyContent: "center" }}><ui.icon icon="brush" tone="muted" /></ui.box>}
			</ui.pressable>
			<ui.box style={{ flexDirection: "row", alignItems: "center", gap: 4, padding: "9px 6px 10px 12px" }}>
				<ui.box style={{ flex: 1, minWidth: 0, gap: 1 }}>
					<ui.text style={{ fontSize: "body", fontWeight: 500, ...line }}>{w.title}</ui.text>
					<ui.text style={{ ...small, ...line }}>{`${w.frames.length} frame${w.frames.length === 1 ? "" : "s"} · ${ago(w.updated)}${w.open ? ` · ${w.open} open comment${w.open === 1 ? "" : "s"}` : ""}`}</ui.text>
				</ui.box>
				<ui.menu label={`More for ${w.title}`} style={{ width: 28, height: 28, alignItems: "center", justifyContent: "center", borderRadius: "button", color: "text3", flexShrink: 0, hover: { backgroundColor: "hover", color: "text" }, checked: { backgroundColor: "hover", color: "text" } }}>
					<ui.icon icon="more" size="sm" />
					<ui.item label="Open" icon="maximize" href={`swarm://plugin/design/w/${w.id}`} />
					<ui.item label="Duplicate" icon="copy" onClick={() => act(() => store.duplicate(w.id))} />
					<ui.item label={w.archived ? "Restore" : "Archive"} icon="archive" onClick={() => act(() => store.archive(w.id, !w.archived))} />
					<ui.separator />
					<ui.item label="Delete…" icon="trash" danger onClick={() => act(async () => (await confirm({ title: `Delete "${w.title}"?`, text: "The design, its frames, comments and pictures go. This can't be undone.", action: "Delete", danger: true })) && removeWork(w.id))} />
				</ui.menu>
			</ui.box>
		</ui.box>
	);
}

async function removeWork(id: string) {
	forget(id);
	ops.forgetCards(id);
	forgetView(id);
	await store.remove(id);
	forgetChoices();
}

/** A new design, gone to in the click that makes it: the window goes to a page only then. */
function startDesign() {
	const { work, saved } = store.begin({ title: "" });
	ui.navTo("design", `w/${work.id}`);
	act(() => saved);
}

/**
 * The page's title bar on a desktop, the whole of it (the page is bare): the library's name and New design, or
 * a design's place in it, Design / its name, whose menu renames it, and the inspector's toggle where it isn't beside the canvas.
 */
function pageHead(w: Work | undefined): Child {
	const bar = { flex: 1, minWidth: 0, height: "100%", flexDirection: "row", alignItems: "center", gap: 4, paddingLeft: 16, paddingRight: 16 } as const;
	if (!w) {
		return (
			<ui.box style={bar}>
				<ui.text style={{ fontSize: "prose", fontWeight: 600, ...line }}>Design</ui.text>
				<ui.box style={{ flex: 1 }} />
				{iconPress("plus", "New design", startDesign)}
			</ui.box>
		);
	}
	const v = viewOf(w.id);
	const s = peek(w.id);
	return (
		<ui.box style={{ ...bar, paddingLeft: 10, paddingRight: 10 }}>
			<ui.pressable label="Library" href="swarm://plugin/design/" style={{ height: 28, paddingLeft: 6, paddingRight: 6, borderRadius: "button", flexShrink: 0, hover: { backgroundColor: "hover" } }}>
				<ui.text style={{ fontSize: "prose", fontWeight: 600, color: "text2", groupHover: { color: "text" } }}>Design</ui.text>
			</ui.pressable>
			<ui.text style={{ fontSize: "prose", color: "text3", flexShrink: 0 }}>/</ui.text>
			{title(w, v, { thread: "", wide: true })}
			<ui.box style={{ flex: 1 }} />
			<ui.box style={{ media: [{ minWidth: BESIDE_FROM, style: { display: "none" } }] }}>
				{iconPress("sliders", v.inspector ? "Hide the inspector" : "Show the inspector", () => void (v.inspector = !v.inspector), { on: v.inspector && !s?.sel })}
			</ui.box>
		</ui.box>
	);
}

/** Design's page: the library, or one design full size; compact, on a phone, whose bar names the page itself. */
export function page(path: string, slot: string, compact = false): Child {
	const m = /^w\/([\w-]+)/.exec(path);
	const w = m ? store.get(m[1]!) : undefined;
	if (slot === "head") {
		if (!compact) return pageHead(w);
		// A design's: the inspector's toggle, as the desktop's bar has it; Back, the bar's, goes to the library.
		if (w) {
			const v = viewOf(w.id);
			return iconPress("sliders", v.inspector ? "Hide the inspector" : "Show the inspector", () => void (v.inspector = !v.inspector), { on: v.inspector && !peek(w.id)?.sel });
		}
		// A design that's gone has nothing of its own; the library's is New design, an icon's button: a phone's bar has room for
		// little beside the page's name, and the library's first card says it in words.
		return m ? null : iconPress("plus", "New design", startDesign);
	}
	// A phone's bar's Back goes to the library.
	if (m && !w) return notice("alert", "That design is gone", "It was deleted, or it's of another computer.", compact ? undefined : <ui.box style={{ marginTop: 10 }}><ui.button label="Library" kind="secondary" href="swarm://plugin/design/" /></ui.box>);
	if (w) return canvas(w, { thread: "", wide: true, headed: !compact, barred: compact, compact });
	const { query, archived } = library;
	const list = store.list({ archived, query });
	const any = store.list().length + store.list({ archived: true }).length > 0;
	return (
		<ui.scroll style={{ flex: 1 }}>
			<ui.box style={{ padding: "16px 16px 28px", gap: 16, media: [{ minWidth: WIDE_LIST, style: { padding: "20px 28px 32px", gap: 20 } }] }}>
				<ui.box style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
					<ui.box style={{ flex: 1, minWidth: 0, maxWidth: 320 }}>
						<ui.search value={query} placeholder="Search designs" onChange={(t) => void (library.query = t)} />
					</ui.box>
					<ui.segmented
						label="Which designs"
						value={archived ? "archived" : "recent"}
						options={[
							{ value: "recent", label: "Recent" },
							{ value: "archived", label: "Archived" },
						]}
						onChange={(val) => void (library.archived = val === "archived")}
						style={{ flexShrink: 0 }}
					/>
				</ui.box>
				{list.length || (!query && !archived) ? (
					<ui.box style={{ flexDirection: "row", flexWrap: "wrap", gap: 20 }}>
						{query || archived ? null : (
							<ui.pressable key="new" label="New design" onClick={startDesign} style={{ ...cardWidth, height: 96, media: [{ minWidth: WIDE_LIST, style: { width: CARD, height: 158 + 56 } }], borderRadius: "card", border: "1px dashed borderStrong", gap: 8, flexDirection: "column", alignItems: "center", justifyContent: "center", color: "text2", hover: { backgroundColor: "hover", color: "text" } }}>
								<ui.icon icon="plus" style={{ color: "currentColor" }} />
								<ui.text style={{ fontSize: "body", fontWeight: 500, color: "currentColor" }}>New design</ui.text>
								{any ? null : <ui.text style={{ ...small, textAlign: "center", maxWidth: 190, flexShrink: 1 }}>Or type /design in a thread, and the agent draws it</ui.text>}
							</ui.pressable>
						)}
						{list.map(workCard)}
					</ui.box>
				) : (
					notice("brush", query ? "No design matches" : "Nothing archived", query ? "Try another word of its name." : "A design archived from its menu waits here.")
				)}
			</ui.box>
		</ui.scroll>
	);
}
