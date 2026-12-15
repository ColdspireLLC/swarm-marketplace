// Beside the canvas: the layers (a design's frames, and the elements of
// the one in hand as a tree) and the inspector (what's selected, group
// by group: its layout, its type, its fill, its stroke; a frame's size
// and export; a comment being written or read; with nothing selected,
// the design itself).
import { call, ui, type Child } from "swarm";
import { contrast, gradientCss, parse, parseGradient, parseShadows, shadowsCss, toHex } from "./color";
import { bump, code, componentList, eyedropper, goToMain, layers, message, palette, preview, previewCall, previewed, repin, setTweak, showPage, stage, tokens, useTool, type Kind, type Layer, type Link, type Picked, type Selection, type Session, type Tweak } from "./engine";
import { fontButton, fontPicker } from "./fontpicker";
import { cssUrl, familyOf, find, stack } from "./fonts";
import { act, ago, choice, confirm, heading, iconPress, line, MIXED, pair, pick, propField, section, small, swatch, viewOf, type View } from "./kit";
import { gradientEditor, picker } from "./picker";
import * as ops from "./ops";
import * as store from "./store";
import type { Comment, Work } from "./store";
import { shown, typed } from "./values";

/** Where a canvas is: beside a thread, or its page, wide; headed, the page's title bar has its name and the inspector's toggle (a desktop's, not a phone's). */
export type Place = { thread: string; wide: boolean; headed?: boolean };

const KIND_ICON: Record<Kind, string> = { text: "icons/text.svg", picture: "icons/picture.svg", vector: "icons/vector.svg", control: "icons/control.svg", row: "icons/row.svg", column: "icons/column.svg", grid: "icons/grid.svg", box: "icons/box.svg" };
const KIND_NAME: Record<Kind, string> = { text: "Text", picture: "Picture", vector: "Drawing", control: "Control", row: "Row", column: "Column", grid: "Grid", box: "Box" };

/** A design's comments, read again when any changed. */
function commentsOf(w: Work, v: View): Comment[] {
	const rev = store.commentsRev();
	if (v.comments === null || v.commentsRev !== rev) {
		v.commentsRev = rev;
		void store.comments(w.id).then((list) => {
			v.comments = list;
			ui.update();
		});
	}
	return v.comments ?? [];
}

// ---- the layers ----

/** A small mark at a layer row's end: its eye, its lock. */
const mark = (icon: string, label: string, tip: string, right: number, onClick: () => void): Child => (
	<ui.pressable key={label} label={label} tooltip={tip} onClick={onClick} style={{ position: "absolute", right, top: 3, width: 22, height: 22, alignItems: "center", justifyContent: "center", borderRadius: "full", hover: { backgroundColor: "hover" } }}>
		<ui.icon icon={icon as never} style={{ width: 13, height: 13, color: "text3" }} />
	</ui.pressable>
);

/** The design's frames, and the elements of the one in hand as a tree: a row selects on the canvas. */
export function outline(w: Work, s: Session | undefined, v: View, fill: boolean, head?: Child): Child {
	const pageId = store.pageIn(w, s?.pageId ?? "");
	const frames = w.frames.filter((f) => f.page === pageId);
	const at = s?.sel?.frame ?? frames[0]?.id ?? "";
	const picked = new Set(s?.sel?.kind === "element" ? s.sel.ids : []);
	const all: Layer[] = s && at ? layers(s, at) : [];
	const comps = s ? componentList(s) : [];
	// What's under a folded row stays out.
	const rows: Layer[] = [];
	let under = -1;
	for (const r of all) {
		if (under >= 0 && r.depth > under) continue;
		under = v.folded.has(`${at}/${r.id}`) ? r.depth : -1;
		rows.push(r);
	}
	const row = (i: number): Child => {
		const r = rows[i]!;
		const key = `${at}/${r.id}`;
		const shut = v.folded.has(key);
		const on = picked.has(r.id);
		const indent = r.depth * 12;
		return (
			// The row's whole width selects; its fold and its eye sit over it.
			<ui.box style={{ position: "relative", width: "100%", height: 28, paddingLeft: 6, paddingRight: 6 }}>
				<ui.pressable
					label={`Select the ${r.tag}${r.label && r.label !== r.tag ? ` ${r.label}` : ""}`}
					role="option"
					checked={on}
					onClick={() => act(() => s && stage(s, "select", at, [r.id]))}
					style={{ alignSelf: "stretch", height: 26, marginTop: 1, flexDirection: "row", gap: 7, paddingLeft: indent + 22, paddingRight: on ? 54 : r.hidden && r.locked ? 54 : r.hidden || r.locked ? 30 : 6, borderRadius: "control", justifyContent: "flex-start", color: "text2", opacity: r.hidden ? 0.45 : 1, hover: { backgroundColor: "hover" }, checked: { backgroundColor: "accentSoft", color: "text" } }}>
					<ui.icon icon={(r.comp === "main" ? "icons/component.svg" : r.comp === "instance" ? "icons/instance.svg" : KIND_ICON[r.kind]) as never} style={{ width: 14, height: 14, color: r.comp ? "violet" : on ? "accent" : "text3", flexShrink: 0 }} />
					<ui.text style={{ fontSize: 12, color: r.comp ? "violet" : on ? "text" : "text2", fontWeight: on ? 500 : 400, flex: 1, ...line }}>{r.label}</ui.text>
				</ui.pressable>
				{r.kids ? (
					<ui.pressable label={shut ? `Unfold ${r.label}` : `Fold ${r.label}`} onClick={() => void (shut ? v.folded.delete(key) : v.folded.add(key))} style={{ position: "absolute", left: 8 + indent, top: 2, width: 18, height: 24, alignItems: "center", justifyContent: "center", borderRadius: 4, color: "text3", hover: { color: "text" } }}>
						<ui.icon icon={shut ? "chevron-right" : "chevron-down"} style={{ width: 12, height: 12, color: "currentColor" }} />
					</ui.pressable>
				) : null}
				{r.locked || on ? mark(r.locked ? "lock" : "icons/unlock.svg", r.locked ? `Unlock ${r.label}` : `Lock ${r.label}`, r.locked ? "Unlock it: the canvas picks it again" : "Lock it: the canvas picks what's behind it", r.hidden || on ? 31 : 9, () => act(() => ops.edit("", { design: w.id, frame: at, operations: [{ op: "set_attr", id: r.id, attrs: { "data-locked": r.locked ? null : "" } }] }, "user"))) : null}
				{r.hidden || on ? mark(r.hidden ? "eye-off" : "eye", r.hidden ? `Show ${r.label}` : `Hide ${r.label}`, r.hidden ? "Show it" : "Hide it", 9, () => act(() => ops.edit("", { design: w.id, frame: at, operations: [{ op: "set_style", id: r.id, style: { display: r.hidden ? null : "none" } }] }, "user"))) : null}
			</ui.box>
		);
	};
	const pad = fill ? 6 : 0;
	return (
		<ui.box key="outline" style={fill ? { flex: 1, minHeight: 0 } : {}}>
			{head}
			<ui.box style={{ padding: `8px ${pad}px 6px`, gap: 1, flexShrink: 0, borderTop: head ? "1px solid divider" : undefined }}>
				<ui.box style={{ flexDirection: "row", alignItems: "center", paddingLeft: fill ? 6 : 0, paddingBottom: 2, minHeight: 24 }}>
					<ui.text style={{ ...heading, flex: 1 }}>Pages</ui.text>
					{iconPress(
						"plus",
						"Add a page",
						() =>
							act(async () => {
								const p = await store.addPage(w.id, "");
								if (s) await showPage(s, p.id);
								v.renamingPage = p.id;
							}),
						{ size: 22 },
					)}
				</ui.box>
				{w.pages.map((p) => {
					const on = p.id === pageId;
					const count = w.frames.filter((f) => f.page === p.id).length;
					if (v.renamingPage === p.id) {
						return (
							<ui.box key={p.id} style={{ height: 28, justifyContent: "center", paddingLeft: 2, paddingRight: 2 }}>
								<ui.field key={`rename-${p.id}`} autoFocus value={p.title} placeholder="Name the page" onSubmit={(t) => act(async () => ((v.renamingPage = null), t.trim() && (await store.renamePage(w.id, p.id, t))))} style={{ height: 26, fontSize: 12 }} />
							</ui.box>
						);
					}
					return (
						<ui.box key={p.id} style={{ position: "relative", height: 28 }}>
							<ui.pressable
								label={`Show the page ${p.title}`}
								role="option"
								checked={on}
								onClick={() => act(() => s && showPage(s, p.id))}
								style={{ alignSelf: "stretch", flexDirection: "row", gap: 7, height: 28, paddingLeft: 6, paddingRight: on ? 30 : 8, borderRadius: "control", justifyContent: "flex-start", color: "text2", hover: { backgroundColor: "hover" }, checked: { backgroundColor: "hover", color: "text" } }}>
								<ui.icon icon="file" style={{ width: 14, height: 14, color: on ? "text" : "text3", flexShrink: 0 }} />
								<ui.text style={{ fontSize: 12, flex: 1, color: on ? "text" : "text2", fontWeight: on ? 500 : 400, ...line }}>{p.title}</ui.text>
								{on ? null : <ui.text style={{ ...small, fontVariantNumeric: "tabular-nums" }}>{String(count)}</ui.text>}
							</ui.pressable>
							{on ? (
								<ui.menu label={`More for the page ${p.title}`} style={{ position: "absolute", right: 3, top: 3, width: 22, height: 22, alignItems: "center", justifyContent: "center", borderRadius: "full", color: "text3", hover: { backgroundColor: "press", color: "text" }, checked: { backgroundColor: "press", color: "text" } }}>
									<ui.icon icon="more" style={{ width: 13, height: 13, color: "currentColor" }} />
									<ui.item label="Rename…" icon="pencil" onClick={() => void (v.renamingPage = p.id)} />
									<ui.item
										label="Delete the page"
										icon="trash"
										danger
										disabled={p.id === "" || count > 0}
										detail={p.id === "" ? "A design keeps its first page" : count ? "Delete or move its frames first" : undefined}
										onClick={() => act(async () => (s && (await showPage(s, "")), await store.removePage(w.id, p.id)))}
									/>
								</ui.menu>
							) : null}
						</ui.box>
					);
				})}
			</ui.box>
			<ui.box style={{ padding: `10px ${pad}px 6px`, gap: 1, flexShrink: 0, borderTop: "1px solid divider" }}>
				<ui.text style={{ ...heading, paddingLeft: fill ? 6 : 0, paddingBottom: 4 }}>Frames</ui.text>
				{frames.length ? null : <ui.text style={{ color: "text3", fontSize: 12, padding: fill ? "0 6px 4px" : "0 0 4px" }}>{w.frames.length ? "None on this page yet." : "None yet. Ask the agent to draw one: /design a pricing page for…"}</ui.text>}
				{frames.map((f) => (
					<ui.pressable
						key={f.id}
						label={`Select the frame ${f.title}`}
						role="option"
						checked={at === f.id}
						onClick={() => act(async () => s && (await stage(s, "select", f.id, []), await stage(s, "reveal", f.id)))}
						style={{ flexDirection: "row", gap: 7, height: 28, paddingLeft: 6, paddingRight: 8, borderRadius: "control", justifyContent: "flex-start", color: "text2", hover: { backgroundColor: "hover" }, checked: { backgroundColor: "hover", color: "text" } }}>
						<ui.icon icon="icons/frame.svg" style={{ width: 14, height: 14, color: at === f.id ? "text" : "text3", flexShrink: 0 }} />
						<ui.text style={{ fontSize: 12, flex: 1, color: at === f.id ? "text" : "text2", fontWeight: at === f.id ? 500 : 400, ...line }}>{f.title}</ui.text>
						<ui.text style={{ ...small, fontVariantNumeric: "tabular-nums" }}>{`${Math.round(f.w)} × ${Math.round(f.h)}`}</ui.text>
					</ui.pressable>
				))}
			</ui.box>
			{comps.length ? (
				<ui.box style={{ padding: `10px ${pad}px 6px`, gap: 1, flexShrink: 0, borderTop: "1px solid divider" }}>
					<ui.text style={{ ...heading, paddingLeft: fill ? 6 : 0, paddingBottom: 4 }}>Components</ui.text>
					{comps.map((c) => (
						<ui.box key={c.id} style={{ position: "relative", height: 28 }}>
							<ui.pressable
								label={`Insert an instance of ${c.name}`}
								tooltip={at ? `An instance of ${c.name}, ${picked.size ? "after what's selected" : "at the end of the frame"}` : "Select a frame to put it in"}
								disabled={!at || !s}
								onClick={() => act(() => s && stage(s, "insertInstance", at, c.id, s.sel?.kind === "element" ? s.sel.ids[s.sel.ids.length - 1] : ""))}
								style={{ alignSelf: "stretch", flexDirection: "row", gap: 7, height: 28, paddingLeft: 6, paddingRight: 34, borderRadius: "control", justifyContent: "flex-start", color: "text2", hover: { backgroundColor: "hover" } }}>
								<ui.icon icon="icons/component.svg" style={{ width: 14, height: 14, color: "violet", flexShrink: 0 }} />
								<ui.text style={{ fontSize: 12, flex: 1, color: "text2", ...line }}>{c.name}</ui.text>
								<ui.text style={{ ...small, fontVariantNumeric: "tabular-nums" }}>{c.main ? String(c.instances) : "No main"}</ui.text>
							</ui.pressable>
							{c.main ? <ui.box style={{ position: "absolute", right: 3, top: 2 }}>{iconPress("icons/target.svg", `Go to the main of ${c.name}`, () => act(() => s && goToMain(s, c.id)), { size: 24 })}</ui.box> : null}
						</ui.box>
					))}
				</ui.box>
			) : null}
			{at ? (
				<ui.box style={{ padding: `10px ${pad}px 4px`, flexShrink: 0, borderTop: "1px solid divider" }}>
					<ui.text style={{ ...heading, paddingLeft: fill ? 6 : 0 }}>Layers</ui.text>
				</ui.box>
			) : null}
			{at && !rows.length ? <ui.text style={{ color: "text3", fontSize: 12, padding: fill ? "2px 12px" : "2px 0" }}>{s ? "Nothing in this frame yet." : "…"}</ui.text> : null}
			{rows.length ? <ui.list count={rows.length} rowHeight={28} rowKey={(i) => `${at}/${rows[i]!.id}`} row={row} style={fill ? { flex: 1, minHeight: 0 } : { height: Math.min(280, rows.length * 28) }} /> : null}
		</ui.box>
	);
}

// ---- the inspector ----

export function inspector(w: Work, s: Session | undefined, v: View, o: Place): Child {
	const parts: Child[] = [];
	if (v.exporting || v.ready) parts.push(saving(v));
	if (s?.draft) parts.push(composer(w, s, v));
	else if (s?.pin) parts.push(thread(w, s, v, o));
	else if (s?.sel?.kind === "element") parts.push(element(w, s, s.sel, v));
	else if (s?.sel?.kind === "frame") parts.push(frame(w, s, s.sel, v));
	else parts.push(overview(w, s, v, o));
	return <ui.box style={{ paddingBottom: 12 }}>{parts}</ui.box>;
}

/** The head of what's selected: what it is, what it's called, and what's done to it whole. */
function head(icon: string, title: string, sub: Child, acts: Child): Child {
	return (
		<ui.box key="head" style={{ padding: "10px 8px 10px 12px", gap: 4 }}>
			<ui.box style={{ flexDirection: "row", alignItems: "center", gap: 8, minHeight: 26 }}>
				<ui.icon icon={icon as never} style={{ width: 16, height: 16, color: "text2", flexShrink: 0 }} />
				<ui.text style={{ fontSize: 13, fontWeight: 600, flex: 1, ...line }}>{title}</ui.text>
				{acts}
			</ui.box>
			{sub}
		</ui.box>
	);
}

function saving(v: View): Child {
	const r = v.ready;
	return (
		<ui.box key="saving" style={{ padding: "10px 12px 0", gap: 6 }}>
			<ui.box style={{ flexDirection: "row", alignItems: "center", gap: 8, padding: "6px 6px 6px 10px", borderRadius: "control", backgroundColor: r ? "greenSoft" : "field" }}>
				{r ? <ui.icon icon="check" tone="green" size="sm" /> : <ui.spinner />}
				<ui.text style={{ flex: 1, fontSize: 12, ...line }}>{r ? (r.copy ? (typeof r.data === "string" ? "The SVG is ready" : "The picture is ready") : `${r.name} is ready`) : `Making ${v.exporting}…`}</ui.text>
				{r ? (
					<ui.button
						label={r.copy ? "Copy" : "Save"}
						kind="primary"
						size="sm"
						onClick={() => {
							// The window saves and copies only while a click is being handled: what it takes was made before it.
							if (r.copy) typeof r.data === "string" ? ui.copy(r.data) : ui.copyImage(r.data);
							else ui.saveFile(r.name, r.data);
							v.ready = null;
						}}
					/>
				) : null}
				{r ? iconPress("x", "Never mind", () => void (v.ready = null), { size: 24 }) : null}
			</ui.box>
			{r?.notes?.length ? (
				<ui.box style={{ flexDirection: "row", gap: 6, alignItems: "flex-start", paddingLeft: 2 }}>
					<ui.icon icon="alert" style={{ width: 14, height: 14, flexShrink: 0, color: "amber" }} />
					<ui.text style={{ ...small, flexShrink: 1 }}>{`SVG can't draw all of it as the frame does: ${r.notes.join("; ")}.`}</ui.text>
				</ui.box>
			) : null}
		</ui.box>
	);
}

type ExportAs = "png" | "pdf" | "svg" | "html" | "prototype" | "copy" | "copy-svg";

/** Makes an export of a frame, or of an element of it, for the window to save or copy once it's ready. */
function exportAs(w: Work, v: View, frame: string, format: ExportAs, element?: string) {
	const f = w.frames.find((m) => m.id === frame);
	if (!f || v.exporting) return;
	const as = format === "copy" ? "png" : format === "copy-svg" ? "svg" : format;
	const name = ops.fileName(element ? `${f.title}-${element}` : f.title);
	v.ready = null;
	v.exporting = format === "copy" ? "a picture to copy" : format === "copy-svg" ? "an SVG to copy" : `${name}.${as === "prototype" ? "html" : as}`;
	act(async () => {
		try {
			const out = await ops.exported(w, frame, as, element);
			v.ready = { name: `${name}.${out.ext}`, data: out.bytes, copy: format === "copy" || format === "copy-svg", notes: out.notes };
		} finally {
			v.exporting = "";
		}
	});
}

const KEYS = [
	["V", "Select"],
	["H", "Move the canvas"],
	["C", "Comment"],
	["1", "Fit the design"],
	["0", "Zoom to 100%"],
	["Enter", "Edit a text"],
	["Esc", "Select what holds it"],
	["Mod D", "Duplicate"],
	["Mod [ ]", "Move earlier, later"],
	["Mod C V", "Copy, paste"],
	["Mod Z", "Undo"],
	["F", "Draw a frame"],
	["R", "Draw a rectangle"],
	["O", "Draw an ellipse"],
	["T", "Write a text"],
	["P", "Draw a path"],
	["Shift P", "Draw freehand"],
	["Enter", "Edit a drawing's points"],
	["Alt Shift U", "Union"],
	["I", "Pick a color"],
	["Shift A", "Auto layout"],
	["Mod G", "Group"],
	["Mod Alt K", "Create component"],
	["Mod Alt B", "Detach instance"],
	["Alt", "Measure distances"],
] as const;

/** With nothing selected: the design itself, its frames and layers where they aren't beside the canvas, and its comments. */
function overview(w: Work, s: Session | undefined, v: View, o: Place): Child {
	const comments = commentsOf(w, v);
	const open = comments.filter((c) => !c.resolved);
	return (
		<ui.box key="overview">
			{o.wide ? (
				head(
					"brush",
					"Design",
					<ui.box style={{ gap: 8, paddingRight: 4, paddingTop: 2 }}>
						{propField({ id: "design-name", icon: "pencil", value: w.title, name: "The design's name", onSubmit: (t) => act(() => t.trim() && store.rename(w.id, t)) })}
						<ui.text style={small}>{`${w.frames.length} frame${w.frames.length === 1 ? "" : "s"} · changed ${ago(w.updated)}`}</ui.text>
					</ui.box>,
					null,
				)
			) : (
				<ui.box style={{ padding: "0 12px 4px" }}>{outline(w, s, v, false)}</ui.box>
			)}
			{section(
				open.length ? `Comments · ${open.length} open` : "Comments",
				<ui.box style={{ gap: 2 }}>
					{comments.length ? null : <ui.text style={{ color: "text3", fontSize: 12 }}>None. Pick the comment tool (C), then click what it's about.</ui.text>}
					{comments.map((c) => (
						<ui.pressable
							key={c.id}
							label={`Comment ${c.n}`}
							onClick={() =>
								act(async () => {
									if (!s) return;
									s.pin = c.id;
									const on = w.frames.find((f) => f.id === c.frame);
									if (on) await showPage(s, on.page);
									await repin(w.id);
									await stage(s, "reveal", c.frame).catch(() => {});
								})
							}
							style={{ flexDirection: "row", gap: 8, padding: "6px 6px", marginLeft: -6, marginRight: -6, borderRadius: "control", justifyContent: "flex-start", alignItems: "flex-start", opacity: c.resolved ? 0.55 : 1, hover: { backgroundColor: "hover" } }}>
							{chip(c)}
							<ui.box style={{ flex: 1, minWidth: 0, gap: 1 }}>
								<ui.text style={{ fontSize: 12, lineClamp: 2 }}>{c.text}</ui.text>
								<ui.text style={small}>{`${c.by === "agent" ? "The agent" : "You"} · ${ago(c.at)}${c.replies.length ? ` · ${c.replies.length} repl${c.replies.length === 1 ? "y" : "ies"}` : ""}`}</ui.text>
							</ui.box>
						</ui.pressable>
					))}
				</ui.box>,
			)}
			{o.wide
				? section(
						"Keys",
						<ui.box style={{ gap: 5 }}>
							{KEYS.map(([keys, what]) => (
								<ui.box key={keys} style={{ flexDirection: "row", alignItems: "center", gap: 4, minHeight: 20 }}>
									<ui.text style={{ fontSize: 12, color: "text2", flex: 1 }}>{what}</ui.text>
									{keys.split(" ").map((k) => (
										<ui.box key={k} style={{ minWidth: 18, height: 18, paddingLeft: 5, paddingRight: 5, borderRadius: 4, backgroundColor: "field", boxShadow: "inset 0 0 0 1px divider", alignItems: "center", justifyContent: "center" }}>
											<ui.text style={{ fontSize: 10.5, color: "text2" }}>{k}</ui.text>
										</ui.box>
									))}
								</ui.box>
							))}
						</ui.box>,
					)
				: null}
		</ui.box>
	);
}

/** A comment's number, as its pin has it. */
const chip = (c: Comment): Child => (
	<ui.box style={{ minWidth: 18, height: 18, paddingLeft: 5, paddingRight: 5, borderRadius: "full", backgroundColor: c.resolved ? "text3" : "amber", alignItems: "center", justifyContent: "center", flexShrink: 0, marginTop: 1 }}>
		<ui.text style={{ fontSize: 10.5, fontWeight: 600, color: "#ffffff", fontVariantNumeric: "tabular-nums" }}>{String(c.n)}</ui.text>
	</ui.box>
);

const DEVICES = [
	["desktop", "Desktop", 1440, 900],
	["laptop", "Laptop", 1280, 800],
	["tablet", "Tablet", 768, 1024],
	["phone", "Phone", 390, 844],
] as const;

function frame(w: Work, s: Session, sel: Extract<Selection, { kind: "frame" }>, v: View): Child {
	const set = (o: ops.Layout) => act(() => ops.layout("", { design: w.id, frame: sel.frame, ...o }, "user"));
	const over = sel.contentHeight > sel.h + 1;
	const device = DEVICES.find(([, , dw, dh]) => Math.round(sel.w) === dw && Math.round(sel.h) === dh)?.[0] ?? "custom";
	return (
		<ui.box key={`frame-${sel.frame}`}>
			{head(
				"icons/frame.svg",
				sel.title,
				null,
				<ui.box style={{ flexDirection: "row", gap: 2 }}>
					{iconPress("message", "Comment on it", () => void ((s.draft = { frame: sel.frame, el: "", x: 16, y: 16, ex: 0, ey: 0 }), (s.pin = "")), { size: 26 })}
					{iconPress("copy", "Duplicate it", () => set({ duplicate: true }), { size: 26 })}
					{iconPress("trash", "Delete it", () => act(async () => (await confirm({ title: `Delete "${sel.title}"?`, text: "The frame and its comments go. Undo brings the frame back.", action: "Delete", danger: true })) && ops.layout("", { design: w.id, frame: sel.frame, delete: true }, "user")), { size: 26, danger: true })}
				</ui.box>,
			)}
			{section(
				"Frame",
				<ui.box style={{ gap: 8 }}>
					{propField({ id: "title", icon: "pencil", value: sel.title, name: "The frame's name", onSubmit: (t) => set({ title: t }) })}
					<ui.select
						style={pick}
						label="Its size, as a device's"
						value={device}
						options={[...DEVICES.map(([id, name, dw, dh]) => ({ value: id, label: `${name} · ${dw} × ${dh}` })), ...(device === "custom" ? [{ value: "custom", label: "Custom size" }] : [])]}
						onChange={(d) => {
							const dev = DEVICES.find(([id]) => id === d);
							if (dev) set({ width: dev[2], height: dev[3] });
						}}
					/>
					{pair(
						"size",
						propField({ id: "w", letter: "W", value: String(Math.round(sel.w)), name: "Width", onSubmit: (t) => set({ width: Number(t) }) }),
						propField({ id: "h", letter: "H", value: String(Math.round(sel.h)), name: "Height, or fit", onSubmit: (t) => set({ height: t.trim() === "fit" ? "fit" : Number(t) }) }),
					)}
					{w.pages.length > 1 ? (
						<ui.select style={pick} label="The page it's on" value={store.pageIn(w, s.pageId)} options={w.pages.map((p) => ({ value: p.id, label: `On ${p.title}` }))} onChange={(to) => set({ page: w.pages.find((p) => p.id === to)?.title })} />
					) : null}
					<ui.box style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
						<ui.button key="Fit its content" label="Fit its content" icon="icons/fit.svg" kind="secondary" size="sm" onClick={() => set({ height: "fit" })} />
						{over ? <ui.text style={{ ...small, color: "amber", flexShrink: 1 }}>{`${Math.round(sel.contentHeight - sel.h)} of its content is cut off`}</ui.text> : null}
					</ui.box>
				</ui.box>,
			)}
			{prototype(s, sel)}
			{section("Fill", fillRows({ w, s, v, frame: sel.frame, ids: ["body"] }, sel.background, sel.backgroundImage ?? ""))}
			{variables({ w, s, v, frame: sel.frame, ids: ["body"] })}
			{section(
				"Export",
				<ui.box style={{ flexDirection: "row", gap: 6, flexWrap: "wrap" }}>
					<ui.button label="PNG" kind="secondary" size="sm" onClick={() => exportAs(w, v, sel.frame, "png")} />
					<ui.button label="SVG" tooltip="A vector drawing for Figma or Illustrator: its texts text, its boxes shapes" kind="secondary" size="sm" onClick={() => exportAs(w, v, sel.frame, "svg")} />
					<ui.button label="PDF" kind="secondary" size="sm" onClick={() => exportAs(w, v, sel.frame, "pdf")} />
					<ui.button label="HTML" kind="secondary" size="sm" onClick={() => exportAs(w, v, sel.frame, "html")} />
					{w.frames.length > 1 || sel.lively ? <ui.button label="Prototype" tooltip="Every frame in one page that plays, from this one" kind="secondary" size="sm" onClick={() => exportAs(w, v, sel.frame, "prototype")} /> : null}
					<ui.button label="Copy PNG" icon="copy" kind="ghost" size="sm" onClick={() => exportAs(w, v, sel.frame, "copy")} />
					<ui.button label="Copy SVG" icon="copy" kind="ghost" size="sm" onClick={() => exportAs(w, v, sel.frame, "copy-svg")} />
				</ui.box>,
			)}
		</ui.box>
	);
}

/** A frame's color variables (:root's --brand and the like): each one's color, to change everywhere it's used at once. */
function variables(t: Target): Child {
	const list = tokens(t.s, t.frame).vars;
	if (!list.length) return null;
	return section(
		"Color variables",
		<ui.box style={{ gap: 4 }}>
			{list.map((x) => {
				const key = `${t.frame}-var-${x.name}`;
				const open = t.v.swatches === key;
				const commit = (c: string) => !c.startsWith("var(") && keepStyles(t, { [x.name]: c });
				return (
					<ui.box key={key} style={{ gap: 8 }}>
						<ui.pressable label={`${x.name}: ${x.value}`} role="button" checked={open} onClick={() => void ((t.v.swatches = open ? "" : key), (t.v.pick = null), bump())} style={{ flexDirection: "row", alignItems: "center", gap: 8, height: 28, paddingLeft: 6, paddingRight: 8, borderRadius: "control", justifyContent: "flex-start", hover: { backgroundColor: "hover" }, checked: { backgroundColor: "hover" } }}>
							{swatch(x.value, { size: 18 })}
							<ui.text style={{ fontSize: 12, flex: 1, ...line }}>{x.name.replace(/^--/, "")}</ui.text>
							<ui.text style={{ ...small, fontVariantNumeric: "tabular-nums" }}>{x.value.slice(0, 7)}</ui.text>
						</ui.pressable>
						{open ? picker({ key, value: x.value, v: t.v, palette: tokens(t.s, t.frame).list, solid: true, live: (c) => preview(t.s, t.frame, ["body"], { [x.name]: c }), commit, eyedrop: () => eyedrop(t.s, commit) }) : null}
					</ui.box>
				);
			})}
			<ui.text style={{ ...small, flexShrink: 1, paddingTop: 2 }}>Changing one changes every element that uses it.</ui.text>
		</ui.box>,
	);
}

/** A frame's play: its button, what its scripts said wrong as it played, and the tweaks the agent gave it. */
function prototype(s: Session, sel: Extract<Selection, { kind: "frame" }>): Child {
	const list = sel.tweaks ?? [];
	const log = s.playLog.filter((l) => l.frame === sel.frame).slice(-3);
	if (!sel.lively && !list.length && !sel.playing) return null;
	const playing = s.playing === sel.frame;
	return section(
		list.length ? "Prototype and tweaks" : "Prototype",
		<ui.box style={{ gap: 8 }}>
			<ui.box style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
				<ui.button key="play" label={playing ? "Stop" : "Play"} icon={playing ? "stop" : "play"} kind={playing ? "primary" : "secondary"} size="sm" onClick={() => act(() => stage(s, "play", playing ? "" : sel.frame))} />
				<ui.text style={{ ...small, flexShrink: 1 }}>{playing ? "Its scripts run and its links go: click through it on the canvas. Esc stops." : sel.lively ? "Its scripts, handlers and links run as it's played." : "Played, its tweaks reach its scripts as they change."}</ui.text>
			</ui.box>
			{log.map((l, i) => (
				<ui.box key={`log-${i}`} style={{ flexDirection: "row", gap: 6, alignItems: "flex-start" }}>
					<ui.icon icon={l.level === "error" ? "alert-circle" : "alert"} style={{ width: 14, height: 14, flexShrink: 0, color: l.level === "error" ? "red" : "amber" }} />
					<ui.text style={{ fontSize: 11, color: "text2", flexShrink: 1, minWidth: 0 }}>{l.text}</ui.text>
				</ui.box>
			))}
			{list.map((t) => tweakRow(s, sel.frame, t))}
		</ui.box>,
	);
}

/** One tweak's control, its label before it. */
function tweakRow(s: Session, frame: string, t: Tweak): Child {
	const set = (v: unknown) => act(() => setTweak(s, frame, t.id, v));
	const key = `tw-${frame}-${t.id}`;
	let control: Child;
	if (t.type === "color") {
		const v = viewOf(s.work);
		const open = v.swatches === key;
		return (
			<ui.box key={`row-${key}`} style={{ gap: 8 }}>
				<ui.pressable label={`${t.label}: ${t.value}`} role="button" checked={open} onClick={() => void ((v.swatches = open ? "" : key), (v.pick = null), bump())} style={{ flexDirection: "row", alignItems: "center", gap: 8, height: 28, paddingLeft: 0, paddingRight: 8, borderRadius: "control", justifyContent: "flex-start", hover: { backgroundColor: "hover" } }}>
					<ui.text style={{ ...small, color: "text2", width: 84, ...line }}>{t.label}</ui.text>
					{swatch(String(t.value), { size: 18 })}
					<ui.text style={{ fontSize: 12, flex: 1, fontVariantNumeric: "tabular-nums", ...line }}>{String(t.value).toUpperCase()}</ui.text>
				</ui.pressable>
				{open ? picker({ key, value: String(t.value), v, palette: palette(s, frame), solid: true, live: (c) => void setTweak(s, frame, t.id, c), commit: (c) => !c.startsWith("var(") && set(c) }) : null}
			</ui.box>
		);
	}
	else if (t.type === "choice") control = <ui.select key={key} style={pick} label={t.label} value={String(t.value)} options={(t.options ?? []).map((o) => ({ value: o, label: o }))} onChange={set} />;
	else if (t.type === "toggle") return <ui.toggle key={`row-${key}`} label={t.label} checked={!!t.value} onChange={set} />;
	else if (t.type === "number") {
		const step = t.step ?? 1;
		const n = Number(t.value);
		// What it is as the button's pressed: a second press before the inspector draws again goes on from the first.
		const now = () => {
			const sel = s.sel;
			const have = sel?.kind === "frame" && sel.frame === frame ? sel.tweaks?.find((x) => x.id === t.id) : undefined;
			return Number(have?.value ?? t.value);
		};
		const round = (x: number) => Number((Math.round(x / step) * step).toFixed(6));
		control = (
			<ui.box key={key} style={{ flexDirection: "row", alignItems: "center", gap: 2, flex: 1, minWidth: 0 }}>
				<ui.box style={{ flex: 1, minWidth: 0 }}>{propField({ id: key, value: `${Number(n.toFixed(4))}`, letter: t.unit || undefined, name: `${t.label}, ${t.min} to ${t.max}`, onSubmit: (v) => set(Number(v.replace(/[^\d.+-]/g, ""))) })}</ui.box>
				{iconPress("icons/minus.svg", `Less ${t.label}`, () => set(Math.max(t.min ?? -Infinity, round(now() - step))), { size: 26, disabled: n <= (t.min ?? -Infinity) })}
				{iconPress("plus", `More ${t.label}`, () => set(Math.min(t.max ?? Infinity, round(now() + step))), { size: 26, disabled: n >= (t.max ?? Infinity) })}
			</ui.box>
		);
	} else control = propField({ id: key, value: String(t.value), name: t.label, onSubmit: set });
	return (
		<ui.box key={`row-${key}`} style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
			<ui.text style={{ ...small, color: "text2", width: 84, ...line }}>{t.label}</ui.text>
			<ui.box style={{ flex: 1, minWidth: 0 }}>{control}</ui.box>
		</ui.box>
	);
}

/** Where a color goes: the frame and elements it styles. */
type Target = { w: Work; s: Session; v: View; frame: string; ids: string[] };

/** Keeps styles on the target's elements: a step of undo, once the previews sent have shown. */
function keepStyles(t: Target, style: Record<string, string | null>) {
	act(async () => {
		await previewed(t.s);
		await ops.edit("", { design: t.w.id, frame: t.frame, operations: t.ids.map((id) => ({ op: "set_style", id, style })) }, "user");
	});
}

/** Has the canvas's eyedropper pick a color, for `done`. */
function eyedrop(s: Session, done: (color: string) => void) {
	eyedropper.done = done;
	act(() => useTool(s, "pick"));
}

/** A color's row: its swatch and value, which open the picker under it. */
/**
 * A color of an element's: its swatch and value, its picker open below it. none: it can be taken off. apply: how
 * it's shown live and kept, where it isn't one style of the elements' (a drawing's paint, kept by the canvas).
 */
function colorRow(t: Target, prop: string, name: string, value: string, o: { none?: boolean; mixed?: boolean; apply?: { live: (css: string) => void; commit: (css: string | null) => void } } = {}): Child {
	const key = `${t.frame}-${t.ids[0]}-${prop}`;
	const write = prop === "border-top-color" ? "border-color" : prop;
	const now = shown(prop, value);
	const open = t.v.swatches === key;
	const toggle = () => {
		t.v.swatches = open ? "" : key;
		t.v.pick = null;
		bump();
	};
	const off = (css: string | null) => (o.apply ? o.apply.commit(css) : keepStyles(t, { [write]: css }));
	const commit = (css: string) => off(css === "transparent" && o.none ? null : (typed(prop, css) ?? css));
	const c = parse(value);
	const pct = c && c.a > 0 && c.a < 1 ? `${Math.round(c.a * 100)}%` : "";
	const tok = t.s && tokens(t.s, t.frame);
	return (
		<ui.box key={key} style={{ gap: 8 }}>
			<ui.box style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
				<ui.pressable label={open ? `Close ${name}'s picker` : `Pick ${name}`} tooltip={name} role="button" checked={open} onClick={toggle} style={{ flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", gap: 8, height: 28, paddingLeft: 6, paddingRight: 8, borderRadius: "control", backgroundColor: "field", justifyContent: "flex-start", hover: { boxShadow: "inset 0 0 0 1px border" }, checked: { boxShadow: "inset 0 0 0 1px accent" } }}>
					{swatch(now.startsWith("#") || !now ? now : value, { size: 18 })}
					<ui.text style={{ fontSize: 12, flex: 1, fontVariantNumeric: "tabular-nums", color: now || o.mixed ? "text" : "text3", ...line }}>{o.mixed ? MIXED : now ? (now.startsWith("#") ? now.slice(0, 7) : now) : "None"}</ui.text>
					{pct && !o.mixed ? <ui.text style={{ ...small, fontVariantNumeric: "tabular-nums" }}>{pct}</ui.text> : null}
				</ui.pressable>
				{o.none && now ? iconPress("icons/minus.svg", `Take ${name} off`, () => off(null), { size: 26 }) : null}
			</ui.box>
			{open
				? picker({
						key,
						value,
						v: t.v,
						palette: tok?.list ?? palette(t.s, t.frame),
						vars: tok?.vars,
						live: (css) => (o.apply ? o.apply.live(css) : preview(t.s, t.frame, t.ids, { [write]: css })),
						commit,
						eyedrop: () => eyedrop(t.s, commit),
					})
				: null}
		</ui.box>
	);
}

/** A fill: a solid color or a gradient, chosen above its editor. */
function fillRows(t: Target, color: string, image: string, mixed = false): Child {
	const g = parseGradient(image);
	const pictured = !g && image && image !== "none";
	const key = `${t.frame}-${t.ids[0]}-fill`;
	const tok = tokens(t.s, t.frame);
	const kind = g ? "gradient" : "solid";
	const toKind = (k: string) => {
		if (k === kind) return;
		if (k === "solid") return keepStyles(t, { "background-image": null });
		const base = parse(color) && parse(color)!.a > 0 ? toHex(parse(color)!) : "#6E56CF";
		const c = parse(base)!;
		const to = toHex({ ...c, a: 0 });
		t.v.stop = 0;
		keepStyles(t, { "background-image": gradientCss({ kind: "linear", angle: 180, stops: [{ color: toHex({ ...c, a: 1 }), at: 0 }, { color: to, at: 100 }] }) });
	};
	return (
		<ui.box key={key} style={{ gap: 10 }}>
			{words("Fill kind", kind, [["solid", "Solid", "A solid color"], ["gradient", "Gradient", "A gradient"]], toKind)}
			{g
				? gradientEditor({ key, g, v: t.v, palette: tok.list, live: (css) => preview(t.s, t.frame, t.ids, { "background-image": css }), commit: (css) => keepStyles(t, { "background-image": css }), eyedrop: (apply) => eyedrop(t.s, apply) })
				: colorRow(t, "background-color", "Fill", color, { none: true, mixed })}
			{pictured ? (
				<ui.box style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
					<ui.icon icon="image" style={{ width: 14, height: 14, color: "text3" }} />
					<ui.text style={{ ...small, flex: 1, ...line }}>{image.startsWith("url(") ? "A picture fills it" : image}</ui.text>
					{iconPress("icons/minus.svg", "Take the picture off", () => keepStyles(t, { "background-image": null }), { size: 24 })}
				</ui.box>
			) : null}
		</ui.box>
	);
}

/** A number's field: its letter or icon, its value, Enter applies it; up and down arrows of the keyboard aren't there, but typing is. */
function numField(id: string, look: { letter?: string; icon?: string }, value: string, name: string, onSubmit: (t: string) => void): Child {
	return propField({ id, ...look, value, name, onSubmit });
}

/** The shadows an element casts, each a row of its own: offsets, blur, spread, color; and one more. */
function shadowRows(t: Target, css: string): Child {
	const list = parseShadows(css);
	const write = (next: typeof list) => keepStyles(t, { "box-shadow": shadowsCss(next) });
	const key = `${t.frame}-${t.ids[0]}-shadow`;
	return (
		<ui.box key={key} style={{ gap: 8 }}>
			{list.map((sh, i) => {
				const set = (k: keyof typeof sh, val: number | string | boolean) => write(list.map((x, j) => (j === i ? { ...x, [k]: val } : x)));
				const num = (k: "x" | "y" | "blur" | "spread", letter: string, name: string) => numField(`${key}-${i}-${k}`, { letter }, String(sh[k]), name, (v) => Number.isFinite(parseFloat(v)) && set(k, parseFloat(v)));
				const ckey = `${key}-${i}-color`;
				const open = t.v.swatches === ckey;
				return (
					<ui.box key={`sh-${i}`} style={{ gap: 6, padding: 8, borderRadius: "control", boxShadow: "inset 0 0 0 1px divider" }}>
						<ui.box style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
							{swatch(sh.color, { size: 18, name: open ? "Close the shadow's color" : "The shadow's color", on: open, onClick: () => void ((t.v.swatches = open ? "" : ckey), (t.v.pick = null), bump()) })}
							<ui.text style={{ fontSize: 12, flex: 1 }}>{sh.inset ? "Inner shadow" : "Drop shadow"}</ui.text>
							{iconPress(sh.inset ? "icons/box.svg" : "icons/frame.svg", sh.inset ? "Make it a drop shadow" : "Make it an inner shadow", () => set("inset", !sh.inset), { size: 24 })}
							{iconPress("icons/minus.svg", "Remove the shadow", () => write(list.filter((_, j) => j !== i)), { size: 24 })}
						</ui.box>
						{pair(`sh-${i}-xy`, num("x", "X", "Offset across"), num("y", "Y", "Offset down"))}
						{pair(`sh-${i}-bs`, num("blur", "B", "Blur"), num("spread", "S", "Spread"))}
						{open
							? picker({
									key: ckey,
									value: sh.color,
									v: t.v,
									palette: tokens(t.s, t.frame).list,
									solid: true,
									live: (c) => preview(t.s, t.frame, t.ids, { "box-shadow": shadowsCss(list.map((x, j) => (j === i ? { ...x, color: c } : x))) }),
									commit: (c) => !c.startsWith("var(") && set("color", c),
								})
							: null}
					</ui.box>
				);
			})}
		</ui.box>
	);
}

const BLENDS = ["normal", "multiply", "screen", "overlay", "darken", "lighten", "color-dodge", "color-burn", "hard-light", "soft-light", "difference", "exclusion", "hue", "saturation", "color", "luminosity"] as const;
const blendName = (b: string) => b.replace(/-/g, " ").replace(/^./, (c) => c.toUpperCase());
/** A filter's blur in pixels, read from a filter's text; 0 for none. */
const blurOf = (css: string | undefined) => parseFloat(/blur\(\s*([\d.]+)px\s*\)/.exec(css ?? "")?.[1] ?? "0") || 0;

const WEIGHTS = [
	["100", "Thin"],
	["200", "Extra light"],
	["300", "Light"],
	["400", "Regular"],
	["500", "Medium"],
	["600", "Semibold"],
	["700", "Bold"],
	["800", "Extra bold"],
	["900", "Black"],
] as const;
const ALIGNS = [
	["left", "icons/align-left.svg", "Align left"],
	["center", "icons/align-center.svg", "Align center"],
	["right", "icons/align-right.svg", "Align right"],
	["justify", "icons/align-justify.svg", "Justify"],
] as const;
const FLOWS = [
	["block", "icons/box.svg", "What it holds stacks as blocks"],
	["column", "icons/column.svg", "What it holds is a column"],
	["row", "icons/row.svg", "What it holds is a row"],
] as const;
const ACROSS = [
	["stretch", "Stretch"],
	["flex-start", "Start"],
	["center", "Center"],
	["flex-end", "End"],
	["baseline", "Baseline"],
] as const;
const ALONG = [
	["flex-start", "Start"],
	["center", "Center"],
	["flex-end", "End"],
	["space-between", "Space between"],
	["space-around", "Space around"],
] as const;
const ARRANGE = [
	["left", "icons/align-h-left.svg", "Align left edges"],
	["center", "icons/align-h-center.svg", "Align centers across"],
	["right", "icons/align-h-right.svg", "Align right edges"],
	["top", "icons/align-v-top.svg", "Align top edges"],
	["middle", "icons/align-v-middle.svg", "Align middles"],
	["bottom", "icons/align-v-bottom.svg", "Align bottom edges"],
] as const;
const SIZINGS = [
	["fixed", "Fixed"],
	["hug", "Hug contents"],
	["fill", "Fill container"],
] as const;
const PINS_H = [
	["start", "Left"],
	["end", "Right"],
	["both", "Left and right"],
	["center", "Center"],
	["scale", "Scale"],
] as const;
const PINS_V = [
	["start", "Top"],
	["end", "Bottom"],
	["both", "Top and bottom"],
	["center", "Center"],
	["scale", "Scale"],
] as const;
const CASES = [
	["none", "Aa", "As typed"],
	["uppercase", "AB", "Uppercase"],
	["lowercase", "ab", "Lowercase"],
	["capitalize", "Ab", "Capitalized"],
] as const;
const LINES = [
	["none", "—", "No line"],
	["underline", "U", "Underline"],
	["line-through", "S", "Strike through"],
] as const;

/** A choice of a few, each a word or a mark: as choice, in text. */
function words(name: string, value: string, options: readonly (readonly [string, string, string])[], onChange: (v: string) => void): Child {
	return (
		<ui.box key={name} tooltip={name} style={{ flexDirection: "row", height: 28, padding: 2, gap: 2, borderRadius: "full", backgroundColor: "field", boxShadow: "inset 0 0 0 1px divider", minWidth: 0 }}>
			{options.map(([val, mark, label]) => (
				<ui.pressable key={val} label={label} tooltip={label} role="radio" checked={value === val} onClick={() => onChange(val)} style={{ flex: 1, height: 24, alignItems: "center", justifyContent: "center", borderRadius: "full", color: "text3", hover: { color: "text" }, ...(value === val ? { backgroundColor: "raised", color: "text", boxShadow: "0 0 0 1px edge, 0 1px 2px rgba(0,0,0,0.12)", dark: { backgroundColor: "selected", boxShadow: "0 0 0 1px edge" } } : {}) }}>
					<ui.text style={{ fontSize: 11.5, fontWeight: 500, color: "currentColor", textDecoration: val === "underline" ? "underline" : val === "line-through" ? "line-through" : undefined }}>{mark}</ui.text>
				</ui.pressable>
			))}
		</ui.box>
	);
}

function element(w: Work, s: Session, sel: Extract<Selection, { kind: "element" }>, v: View): Child {
	const one = sel.items[0]!;
	const many = sel.items.length > 1;
	const ids = sel.items.map((i) => i.id);
	const t: Target = { w, s, v, frame: sel.frame, ids };
	const edit = (operations: unknown[]) => act(() => ops.edit("", { design: w.id, frame: sel.frame, operations }, "user"));
	const styles = (style: Record<string, string | null>) => edit(ids.map((id) => ({ op: "set_style", id, style })));
	const set = (prop: string, text: string) => styles({ [prop]: typed(prop, text) });
	const raw = (i: Picked, prop: string) => i.inline[prop] ?? i.styles[prop];
	/** Whether the elements selected differ in a style: the inspector says "Mixed" for it, as Figma does. */
	const differ = (prop: string) => many && new Set(sel.items.map((i) => shown(prop, raw(i, prop)))).size > 1;
	const val = (prop: string) => (differ(prop) ? MIXED : shown(prop, raw(one, prop)));
	/** A select's options, with "Mixed" first where the elements differ in it, which changes nothing chosen. */
	const opts = (prop: string, list: { value: string; label: string }[]) => (differ(prop) ? [{ value: MIXED, label: MIXED }, ...list] : list);
	const chosen = (prop: string, value: string) => (differ(prop) ? MIXED : value);
	/** A select over a value of each element's, not a style: sizing and constraints. */
	const across = <K extends string>(key: string, label: string, get: (i: Picked) => K | undefined, list: readonly (readonly [K, string])[], apply: (to: K) => void) => {
		const vals = new Set(sel.items.map(get));
		const mixedHere = vals.size > 1;
		return <ui.select key={key} style={pick} label={label} value={mixedHere ? MIXED : (get(one) ?? list[0]![0])} options={[...(mixedHere ? [{ value: MIXED, label: MIXED }] : []), ...list.map(([value, name]) => ({ value, label: name }))]} onChange={(to) => void (to !== MIXED && apply(to as K))} />;
	};
	const placed = sel.items.every((i) => i.positioned);
	const onPick = (prop: string, fn: (to: string) => void) => (to: string) => void (to !== MIXED && fn(to));
	const field = (prop: string, name: string, look: { icon?: string; letter?: string; dim?: boolean }) => propField({ id: `${one.id}-${prop}`, value: val(prop), name, ...look, onSubmit: (t) => set(prop, t) });
	const flex = one.kind === "row" || one.kind === "column";
	const holds = one.children > 0 || flex || one.kind === "grid";
	const texty = one.kind === "text" || one.kind === "control" || (many && sel.items.some((i) => i.kind === "text"));
	const stroked = parseFloat(one.styles["border-top-width"] ?? "0") > 0 && one.styles["border-top-style"] !== "none";
	const free = sel.items.some((i) => i.positioned);
	const family = familyOf(one.styles["font-family"] ?? "");
	const italic = sel.items.every((i) => i.styles["font-style"] === "italic");
	const families = new Set(sel.items.map((i) => familyOf(i.styles["font-family"] ?? "")));
	const font = find(family);
	const tok = tokens(s, sel.frame);
	const corners = ["border-top-left-radius", "border-top-right-radius", "border-bottom-right-radius", "border-bottom-left-radius"].map((p) => (val(p) === MIXED ? MIXED : shown("border-radius", one.styles[p])));
	const mixed = new Set(corners).size > 1;
	const rotation = parseFloat(one.styles.rotate ?? "") || 0;
	/** Drawings all: painted with a fill and a stroke, as Figma's vectors, not a box's background and border. */
	const drawn = sel.items.every((i) => !!i.paints);
	return (
		<ui.box key={`el-${sel.frame}-${one.id}`}>
			{head(
				many ? "layers" : KIND_ICON[one.kind],
				many ? `${sel.items.length} elements` : one.name,
				many ? null : crumbs(s, sel, one),
				<ui.box style={{ flexDirection: "row", gap: 2 }}>
					{!many && !one.component && !one.partOf ? iconPress("icons/component.svg", "Create component (Mod+Alt+K)", () => act(() => stage(s, "makeComponent", sel.frame, one.id, "")), { size: 26 }) : null}
					{iconPress("message", "Comment on it", () => void ((s.draft = { frame: sel.frame, el: one.id, x: one.x, y: one.y, ex: 0, ey: 0 }), (s.pin = "")), { size: 26 })}
					{iconPress("copy", "Duplicate it", () => act(() => stage(s, "duplicateSelected")), { size: 26 })}
					{iconPress("trash", "Delete it", () => act(() => stage(s, "removeSelected")), { size: 26, danger: true })}
				</ui.box>,
			)}
			{s.editing ? <ui.box style={{ padding: "0 12px 12px" }}>{formatting(s, v)}</ui.box> : null}
			{!many ? componentRows(s, sel, one) : null}
			{!many && !s.editing && (one.text !== null || one.rich)
				? section(
						"Content",
						<ui.box style={{ gap: 6 }}>
							{one.text !== null ? <ui.field key={`${one.id}-text`} multiline value={one.text} placeholder="Its text" onSubmit={(t) => edit([{ op: "set_text", id: one.id, text: t }])} style={{ fontSize: 12, minHeight: 52 }} /> : null}
							<ui.text style={{ ...small, flexShrink: 1 }}>Double-click it on the canvas to edit it there, and style a part of it.</ui.text>
						</ui.box>,
					)
				: null}
			{section(
				"Position",
				<ui.box style={{ gap: 8 }}>
					{free || many ? (
						<ui.box style={{ flexDirection: "row", gap: 2, justifyContent: "space-between" }}>
							{ARRANGE.map(([how, icon, name]) => iconPress(icon, many ? name : `${name} with what holds it`, () => act(async () => (await stage<boolean>(s, "arrange", how)) || ui.toast("Only what's placed by its own left and top moves: give it absolute position first.")), { size: 28 }))}
							{many ? iconPress("icons/spread-h.svg", "Space evenly across", () => act(() => stage(s, "arrange", "spread-x")), { size: 28, disabled: sel.items.filter((i) => i.positioned).length < 3 }) : null}
							{many ? iconPress("icons/spread-v.svg", "Space evenly down", () => act(() => stage(s, "arrange", "spread-y")), { size: 28, disabled: sel.items.filter((i) => i.positioned).length < 3 }) : null}
						</ui.box>
					) : null}
					{one.positioned ? pair("xy", field("left", "X, from what holds it", { letter: "X" }), field("top", "Y, from what holds it", { letter: "Y" })) : null}
					{placed
						? pair(
								"pins",
								across("pin-h", "Keeps its place across", (i) => i.pins?.h, PINS_H, (to) => act(() => stage(s, "pinAs", sel.frame, ids, "h", to))),
								across("pin-v", "Keeps its place down", (i) => i.pins?.v, PINS_V, (to) => act(() => stage(s, "pinAs", sel.frame, ids, "v", to))),
							)
						: null}
					{pair(
						"place",
						<ui.select
							key="position"
							style={pick}
							label="How it's placed"
							value={chosen("position", one.positioned ? "absolute" : one.styles.position === "relative" || one.styles.position === "sticky" ? one.styles.position : "static")}
							options={opts("position", [
								{ value: "static", label: "In the flow" },
								{ value: "relative", label: "In the flow, nudged" },
								{ value: "absolute", label: "Absolute" },
								{ value: "sticky", label: "Sticky" },
							])}
							onChange={onPick("position", (to) => act(() => stage(s, "placeAs", sel.frame, ids, to)))}
						/>,
						propField({ id: `${one.id}-rotate`, icon: "icons/rotate.svg", value: differ("rotate") ? MIXED : rotation ? `${Math.round(rotation * 10) / 10}°` : "0°", name: "Rotation", onSubmit: (t) => styles({ rotate: Number.isFinite(parseFloat(t)) && parseFloat(t) !== 0 ? `${parseFloat(t)}deg` : null }) }),
					)}
				</ui.box>,
			)}
			{section(
				"Layout",
				<ui.box style={{ gap: 8 }}>
					{pair("size", field("width", "Width", { letter: "W", dim: !("width" in one.inline) }), field("height", "Height", { letter: "H", dim: !("height" in one.inline) }))}
					{one.sizing
						? pair(
								"sizing",
								across("size-w", "Width is", (i) => i.sizing?.w, SIZINGS, (to) => act(() => stage(s, "sizeAs", sel.frame, ids, "w", to))),
								across("size-h", "Height is", (i) => i.sizing?.h, SIZINGS, (to) => act(() => stage(s, "sizeAs", sel.frame, ids, "h", to))),
							)
						: null}
					{holds && one.kind !== "grid"
						? choice("How what it holds is laid out", differ("display") || differ("flex-direction") ? MIXED : flex ? one.kind : "block", FLOWS, (to) => styles(to === "block" ? { display: "block", "flex-direction": null } : { display: "flex", "flex-direction": to }))
						: null}
					{flex
						? pair(
								"flex",
								field("gap", "Gap between what it holds", { icon: "icons/gap.svg" }),
								<ui.select key="across" style={pick} label="Across" value={chosen("align-items", one.styles["align-items"] === "normal" ? "stretch" : (one.styles["align-items"] ?? "stretch"))} options={opts("align-items", ACROSS.map(([value, label]) => ({ value, label })))} onChange={onPick("align-items", (to) => styles({ "align-items": to }))} />,
							)
						: null}
					{flex ? <ui.select key="along" style={pick} label="Along" value={chosen("justify-content", one.styles["justify-content"] === "normal" ? "flex-start" : (one.styles["justify-content"] ?? "flex-start"))} options={opts("justify-content", ALONG.map(([value, label]) => ({ value, label })))} onChange={onPick("justify-content", (to) => styles({ "justify-content": to }))} /> : null}
					{pair("space", field("padding", "Padding", { icon: "icons/padding.svg" }), field("margin", "Margin", { icon: "icons/margin.svg" }))}
					{holds ? <ui.toggle key="clip" label="Clip what overflows it" checked={one.styles.overflow === "hidden" || one.styles.overflow === "clip"} onChange={(on) => styles({ overflow: on ? "hidden" : null })} /> : null}
				</ui.box>,
			)}
			{texty
				? section(
						"Type",
						<ui.box style={{ gap: 8 }}>
							{fontButton(v, families.size > 1 ? MIXED : family)}
							{v.fonts.open
								? fontPicker({
										v,
										current: family,
										loaded: tok.fonts,
										onPick: (f) => {
											v.fonts.open = false;
											v.fonts.query = "";
											edit([...(tok.fonts.some((n) => n.toLowerCase() === f.family.toLowerCase()) ? [] : [{ op: "add_font", url: cssUrl(f) }]), ...ids.map((id) => ({ op: "set_style", id, style: { "font-family": stack(f) } }))]);
										},
										onSystem: (css) => {
											v.fonts.open = false;
											styles({ "font-family": css });
										},
									})
								: null}
							{pair(
								"weight",
								<ui.select key="weight" style={pick} label="Weight" value={chosen("font-weight", WEIGHTS.some(([n]) => n === one.styles["font-weight"]) ? one.styles["font-weight"]! : "400")} options={opts("font-weight", WEIGHTS.filter(([n]) => families.size > 1 || !font || font.weights.includes(Number(n)) || n === one.styles["font-weight"]).map(([value, label]) => ({ value, label: `${label}` })))} onChange={onPick("font-weight", (to) => styles({ "font-weight": to }))} />,
								field("font-size", "Font size", { icon: "icons/font-size.svg" }),
							)}
							{pair("lines", field("line-height", "Line height", { icon: "icons/line-height.svg" }), field("letter-spacing", "Letter spacing", { icon: "icons/letter-spacing.svg" }))}
							<ui.box style={{ flexDirection: "row", gap: 6 }}>
								<ui.box style={{ flex: 1, minWidth: 0 }}>{choice("Alignment", chosen("text-align", one.styles["text-align"] === "start" ? "left" : one.styles["text-align"] === "end" ? "right" : (one.styles["text-align"] ?? "left")), ALIGNS, (to) => styles({ "text-align": to }))}</ui.box>
								{iconPress("icons/italic.svg", italic ? "Upright" : "Italic", () => styles({ "font-style": italic ? null : "italic" }), { size: 28, on: italic, role: "radio" })}
							</ui.box>
							{pair(
								"case",
								words("Case", chosen("text-transform", one.styles["text-transform"] && one.styles["text-transform"] !== "none" ? one.styles["text-transform"] : "none"), CASES, (to) => styles({ "text-transform": to === "none" ? null : to })),
								words("Line", chosen("text-decoration-line", (one.styles["text-decoration-line"] ?? "none").split(" ")[0] ?? "none"), LINES, (to) => styles({ "text-decoration-line": to === "none" ? null : to })),
							)}
							{colorRow(t, "color", "Text color", one.styles.color ?? "", { mixed: differ("color") })}
							{many ? null : contrastNote(one)}
						</ui.box>,
					)
				: null}
			{many && sel.items.every((i) => BOOLEAN_KINDS.has(i.kind)) ? booleanRows(s) : null}
			{drawn ? vectorRows(t, sel, one) : null}
			{drawn ? null : section("Fill", fillRows(t, one.styles["background-color"] ?? "", one.styles["background-image"] ?? "", differ("background-color") || differ("background-image")))}
			{drawn ? null : section(
				"Stroke",
				<ui.box style={{ gap: 8 }}>
					{colorRow(t, "border-top-color", "Stroke color", stroked ? (one.styles["border-top-color"] ?? "") : "", { mixed: differ("border-top-color") })}
					{pair(
						"stroke",
						propField({
							id: `${one.id}-border-width`,
							icon: "icons/stroke.svg",
							value: differ("border-top-width") ? MIXED : stroked ? shown("border-top-width", one.styles["border-top-width"]) : "",
							name: "Stroke width",
							onSubmit: (t) => {
								const width = typed("border-width", t);
								styles(width === null || parseFloat(width) === 0 ? { "border-width": null, "border-style": null } : { "border-width": width, "border-style": stroked ? one.styles["border-top-style"]! : "solid" });
							},
						}),
						<ui.select key="stroke-style" style={pick} label="Stroke style" value={chosen("border-top-style", stroked ? (one.styles["border-top-style"] ?? "solid") : "solid")} options={opts("border-top-style", ["solid", "dashed", "dotted", "double"].map((x) => ({ value: x, label: x[0]!.toUpperCase() + x.slice(1) })))} onChange={(to) => to !== MIXED && styles({ "border-style": to, ...(stroked ? {} : { "border-width": "1px" }) })} />,
					)}
					<ui.box style={{ flexDirection: "row", gap: 6, alignItems: "center" }}>
						<ui.box style={{ flex: 1, minWidth: 0 }}>{propField({ id: `${one.id}-radius`, icon: "icons/radius.svg", value: mixed ? MIXED : corners[0]!, name: "Corner radius", onSubmit: (t) => set("border-radius", t) })}</ui.box>
						{iconPress("icons/corners.svg", v.prop === "corners" ? "One radius for every corner" : "A radius for each corner", () => void ((v.prop = v.prop === "corners" ? "" : "corners"), bump()), { size: 28, on: v.prop === "corners" || mixed, role: "radio" })}
					</ui.box>
					{v.prop === "corners" || mixed
						? pair(
								"corners",
								...(["border-top-left-radius", "border-top-right-radius", "border-bottom-right-radius", "border-bottom-left-radius"] as const).map((p, i) => propField({ id: `${one.id}-${p}`, letter: ["↖", "↗", "↘", "↙"][i], value: corners[i]!, name: ["Top left", "Top right", "Bottom right", "Bottom left"][i]!, onSubmit: (x) => styles({ [p]: typed("border-radius", x) }) })),
							)
						: null}
				</ui.box>,
			)}
			{section(
				"Effects",
				<ui.box style={{ gap: 8 }}>
					{pair(
						"looks",
						field("opacity", "Opacity", { icon: "icons/opacity.svg" }),
						<ui.select key="blend" style={pick} label="Blend mode" value={chosen("mix-blend-mode", one.styles["mix-blend-mode"] || "normal")} options={opts("mix-blend-mode", BLENDS.map((b) => ({ value: b, label: b === "normal" ? "Normal blend" : blendName(b) })))} onChange={(to) => to !== MIXED && styles({ "mix-blend-mode": to === "normal" ? null : to })} />,
					)}
					{shadowRows(t, one.styles["box-shadow"] ?? "")}
					{pair(
						"blurs",
						propField({ id: `${one.id}-blur`, icon: "icons/blur.svg", value: differ("filter") ? MIXED : blurOf(one.styles.filter) ? String(blurOf(one.styles.filter)) : "", name: "Blur", onSubmit: (x) => styles({ filter: parseFloat(x) > 0 ? `blur(${parseFloat(x)}px)` : null }) }),
						propField({ id: `${one.id}-backdrop`, icon: "icons/backdrop.svg", value: differ("backdrop-filter") ? MIXED : blurOf(one.styles["backdrop-filter"]) ? String(blurOf(one.styles["backdrop-filter"])) : "", name: "Backdrop blur", onSubmit: (x) => styles({ "backdrop-filter": parseFloat(x) > 0 ? `blur(${parseFloat(x)}px)` : null }) }),
					)}
				</ui.box>,
				<ui.box style={{ flexDirection: "row", gap: 2 }}>
					{iconPress("plus", "Add a shadow", () => keepStyles(t, { "box-shadow": shadowsCss([...parseShadows(one.styles["box-shadow"] ?? ""), { x: 0, y: 4, blur: 12, spread: 0, color: "#00000026", inset: false }]) }), { size: 24 })}
				</ui.box>,
			)}
			{link(w, sel, one, ids, edit)}
			{section(
				"Any CSS",
				<ui.box style={{ gap: 6 }}>
					{pair(
						"css",
						propField({ id: "prop", value: v.prop === "corners" ? "" : v.prop, name: "property", onSubmit: (t) => void (v.prop = t.trim()) }),
						propField({
							id: "value",
							value: v.value,
							name: "value",
							onSubmit: (t) => {
								if (!v.prop.trim() || v.prop === "corners") return;
								styles({ [v.prop.trim()]: t.trim() || null });
								v.prop = v.value = "";
							},
						}),
					)}
					<ui.text style={{ ...small, flexShrink: 1 }}>Enter applies a field. An empty value takes the style off.</ui.text>
				</ui.box>,
			)}
			{many ? null : handoff(w, s, sel.frame, one, v)}
		</ui.box>
	);
}

/** What combines into one drawing: boxes, ellipses and drawings. */
const BOOLEAN_KINDS = new Set<Kind>(["box", "row", "column", "grid", "vector"]);
const BOOLEANS = [
	["union", "icons/union.svg", "Union (Alt+Shift+U)"],
	["subtract", "icons/subtract.svg", "Subtract (Alt+Shift+S)"],
	["intersect", "icons/intersect.svg", "Intersect (Alt+Shift+I)"],
	["exclude", "icons/exclude.svg", "Exclude (Alt+Shift+X)"],
] as const;

/** Shapes selected: combined into one drawing, as Figma's booleans. */
function booleanRows(s: Session): Child {
	return section(
		"Boolean",
		<ui.box style={{ flexDirection: "row", gap: 2 }}>
			{BOOLEANS.map(([how, icon, name]) => iconPress(icon, name, () => act(() => stage(s, "boolean", how)), { size: 28 }))}
		</ui.box>,
	);
}

/** Drawings selected: their fill, their stroke and its width, kept by the canvas on each shape that paints; and their points. */
function vectorRows(t: Target, sel: Extract<Selection, { kind: "element" }>, one: Picked): Child {
	const { s } = t;
	const paint = (prop: "fill" | "stroke" | "stroke-width", value: string | null, live = false) => (live ? previewCall(s, "paint", sel.frame, t.ids, prop, value, true) : act(async () => (await previewed(s), stage(s, "paint", sel.frame, t.ids, prop, value, false))));
	const of = (k: "fill" | "stroke" | "strokeWidth") => sel.items.map((i) => i.paints?.[k] ?? "none");
	const differs = (k: "fill" | "stroke" | "strokeWidth") => new Set(of(k)).size > 1;
	const shownPaint = (v: string) => (v === "none" ? "" : v);
	const width = one.paints?.strokeWidth ?? "0px";
	return (
		<ui.box key="vector">
			{section(
				"Fill",
				colorRow(t, "fill", "Fill", shownPaint(one.paints?.fill ?? "none"), { none: true, mixed: differs("fill"), apply: { live: (css) => paint("fill", css, true), commit: (css) => paint("fill", css ?? "none") } }),
			)}
			{section(
				"Stroke",
				<ui.box style={{ gap: 8 }}>
					{colorRow(t, "stroke", "Stroke", shownPaint(one.paints?.stroke ?? "none"), { none: true, mixed: differs("stroke"), apply: { live: (css) => paint("stroke", css, true), commit: (css) => paint("stroke", css ?? "none") } })}
					{propField({
						id: `${one.id}-stroke-width`,
						icon: "icons/stroke.svg",
						value: differs("strokeWidth") ? MIXED : parseFloat(width) > 0 && one.paints?.stroke !== "none" ? shown("stroke-width", width) : "",
						name: "Stroke width",
						onSubmit: (x) => {
							const n = parseFloat(x);
							if (!Number.isFinite(n) || n < 0) return;
							paint("stroke-width", `${n}px`);
							// A width given to a drawing with no stroke gives it one to show.
							if (n > 0 && sel.items.some((i) => i.paints?.stroke === "none")) paint("stroke", "#1e1e1e");
						},
					})}
				</ui.box>,
			)}
			{sel.items.length === 1
				? section(
						"Vector",
						<ui.box style={{ gap: 6 }}>
							<ui.button label="Edit points" icon="icons/vector.svg" kind="secondary" size="sm" disabled={!one.points} onClick={() => act(() => stage(s, "editPoints"))} style={{ alignSelf: "flex-start" }} />
							<ui.text style={{ ...small, flexShrink: 1 }}>{one.points ? "Or double-click it on the canvas. Drag a point or its handles (Alt: one alone), click the line to add one, Delete takes one off, Enter keeps it." : "Its points are edited where it's one path: combine its shapes into one first."}</ui.text>
						</ui.box>,
					)
				: null}
		</ui.box>
	);
}

/** What the element is of a component: its main (named, and its instances put from it), an instance of one, or part of one. */
function componentRows(s: Session, sel: Extract<Selection, { kind: "element" }>, one: Picked): Child {
	const c = one.component;
	if (one.partOf && !c) {
		const part = one.partOf;
		return (
			<ui.box key="part-of" style={{ flexDirection: "row", alignItems: "flex-start", gap: 8, padding: "0 12px 10px" }}>
				<ui.icon icon="icons/instance.svg" style={{ width: 14, height: 14, color: "violet", flexShrink: 0, marginTop: 1 }} />
				<ui.text style={{ ...small, flex: 1, flexShrink: 1 }}>{`Part of an instance of ${part.name}: its texts, styles and icons change here; what it holds, in the main.`}</ui.text>
				<ui.pressable label={`Go to the main of ${part.name}`} onClick={() => act(() => goToMain(s, part.id))} style={{ flexShrink: 0, padding: "0 4px", borderRadius: 4, hover: { backgroundColor: "hover" } }}>
					<ui.text style={{ fontSize: 11.5, color: "accent", fontWeight: 500 }}>Main</ui.text>
				</ui.pressable>
			</ui.box>
		);
	}
	if (!c) return null;
	const count = componentList(s).find((x) => x.id === c.id)?.instances ?? 0;
	if (c.main) {
		return section(
			"Component",
			<ui.box style={{ gap: 8 }}>
				{propField({ id: `${c.id}-name`, icon: "icons/component.svg", value: c.name, name: "The component's name", onSubmit: (t) => void (t.trim() && act(() => stage(s, "renameComponent", c.id, t))) })}
				<ui.text style={{ ...small, flexShrink: 1 }}>{count ? `${count} instance${count === 1 ? "" : "s"} follow it: what changes here changes in them, but for what was changed in each.` : "Its main: instances of it follow what changes here. Duplicate or copy it to make one."}</ui.text>
				<ui.box style={{ flexDirection: "row", gap: 6 }}>
					<ui.button label="Insert an instance" kind="secondary" size="sm" onClick={() => act(() => stage(s, "insertInstance", sel.frame, c.id, one.id))} />
				</ui.box>
			</ui.box>,
		);
	}
	return section(
		"Instance",
		<ui.box style={{ gap: 8 }}>
			<ui.box style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
				<ui.icon icon="icons/instance.svg" style={{ width: 14, height: 14, color: "violet", flexShrink: 0 }} />
				<ui.text style={{ fontSize: 12.5, fontWeight: 500, flex: 1, ...line }}>{c.name}</ui.text>
				{c.gone ? null : iconPress("icons/target.svg", "Go to main component", () => act(() => goToMain(s, c.id)), { size: 26 })}
			</ui.box>
			<ui.text style={{ ...small, flexShrink: 1, ...(c.gone ? { color: "amber" } : {}) }}>{c.gone ? "Its main component was deleted: detach it to make it a plain copy." : "It follows its main. Its texts, styles and icons change here and stay its own."}</ui.text>
			<ui.box style={{ flexDirection: "row", gap: 6 }}>
				{c.gone ? null : <ui.button label="Reset" kind="secondary" size="sm" onClick={() => act(() => stage(s, "instances", sel.frame, [one.id], "reset"))} />}
				<ui.button label="Detach" kind="ghost" size="sm" onClick={() => act(() => stage(s, "instances", sel.frame, [one.id], "detach"))} />
			</ui.box>
		</ui.box>,
	);
}

const TRIGGERS = [
	["click", "On click"],
	["hover", "On hover"],
	["press", "On press"],
	["after", "After a delay"],
	["key", "On a key"],
] as const;
const TRANSITIONS = [
	["instant", "Instant"],
	["dissolve", "Dissolve"],
	["smart", "Smart animate"],
	["move-in", "Move in"],
	["move-out", "Move out"],
	["push", "Push"],
	["slide-in", "Slide in"],
	["slide-out", "Slide out"],
] as const;
const DIRECTIONS = [
	["left", "icons/arrow-left.svg", "Going left"],
	["right", "icons/arrow-right.svg", "Going right"],
	["up", "icons/arrow-up.svg", "Going up"],
	["down", "icons/arrow-down.svg", "Going down"],
] as const;
const EASINGS = [
	["ease-out", "Ease out"],
	["ease-in", "Ease in"],
	["ease-in-out", "Ease in and out"],
	["linear", "Linear"],
	["ease-in-back", "Ease in back"],
	["ease-out-back", "Ease out back"],
	["ease-in-out-back", "Ease in and out back"],
	["spring", "Spring"],
] as const;
/** What a link's transition may be written as, beside its own names (the canvas reads it the same). */
const ALIASES: Record<string, string> = { "": "instant", none: "instant", fade: "dissolve", "smart-animate": "smart", move: "move-in", slide: "slide-in" };
const LINK_ATTRS = ["data-goto", "data-trigger", "data-transition", "data-duration", "data-easing"] as const;

/** An element's link as played, to set: where it goes, on what, and by which transition, how long and how eased. */
function link(w: Work, sel: Extract<Selection, { kind: "element" }>, one: Picked, ids: string[], edit: (operations: unknown[]) => void): Child {
	const set = (attrs: Record<string, string | null>) => edit(ids.map((id) => ({ op: "set_attr", id, attrs })));
	const l: Link | null = one.link ?? null;
	const here = w.frames.find((f) => f.id === sel.frame);
	const pageOf = (f: { page: string }) => (w.pages.length > 1 && f.page !== here?.page ? ` · ${w.pages.find((p) => p.id === f.page)?.title ?? ""}` : "");
	const options = [{ value: "", label: "No link" }, { value: "back", label: "Back, the way it came" }, ...w.frames.map((f) => ({ value: f.id, label: `To ${f.title}${f.id === sel.frame ? " (this frame, again)" : pageOf(f)}` }))];
	const target = !l ? "" : l.to.trim() === "back" ? "back" : (w.frames.find((f) => f.id === l.to.trim().replace(/^#/, "")) ?? w.frames.find((f) => f.title.toLowerCase() === l.to.trim().toLowerCase()))?.id ?? l.to;
	if (l && !options.some((o) => o.value === target)) options.push({ value: target, label: `To "${l.to}", no frame of that name` });
	const goes = (
		<ui.select
			key="goto"
			style={pick}
			label="Where it goes as it's played"
			value={target}
			options={options}
			onChange={(to) => set(to ? { "data-goto": to } : Object.fromEntries(LINK_ATTRS.map((a) => [a, null])))}
		/>
	);
	if (!l) return section("Prototype", <ui.box style={{ gap: 8 }}>{goes}</ui.box>);

	const trig = l.trigger.trim();
	const on = trig.toLowerCase().startsWith("after:") ? "after" : trig.toLowerCase().startsWith("key:") ? "key" : TRIGGERS.some(([t]) => t === trig.toLowerCase()) ? trig.toLowerCase() : "click";
	const [, name = "", way] = /^(.*?)(?:-(left|right|up|down))?$/.exec(l.transition.trim().toLowerCase()) ?? [];
	const kind = ALIASES[name] ?? name;
	const known = TRANSITIONS.some(([t]) => t === kind);
	const moves = ["move-in", "move-out", "push", "slide-in", "slide-out"].includes(kind);
	const dir = way ?? "left";
	const ms = l.duration.trim() || "300";
	const easing = l.easing.trim().toLowerCase().replace(/\s+/g, "") || "ease-out";
	const timed = (to: string) => ({ "data-transition": to, "data-duration": ms.replace(/\s*ms$/i, ""), "data-easing": easing });
	const trigger = (
		<ui.select
			key="trigger"
			style={pick}
			label="What sets it off"
			value={on}
			options={TRIGGERS.map(([value, label]) => ({ value, label }))}
			onChange={(to) => set({ "data-trigger": to === "click" ? null : to === "after" ? "after:800" : to === "key" ? "key:Enter" : to })}
		/>
	);
	const detail =
		on === "after"
			? propField({ id: `${one.id}-after`, letter: "ms", value: trig.slice(6).trim().replace(/ms$/i, ""), name: "Its delay, in milliseconds", onSubmit: (t) => Number.isFinite(parseFloat(t)) && set({ "data-trigger": `after:${Math.max(0, Math.round(parseFloat(t)))}` }) })
			: on === "key"
				? propField({ id: `${one.id}-key`, icon: "keyboard", value: trig.slice(4).trim(), name: "Its key: Enter, Escape, ArrowRight, a, Space…", onSubmit: (t) => t.trim() && set({ "data-trigger": `key:${t.trim()}` }) })
				: null;
	const transition = (
		<ui.select
			key="transition"
			style={pick}
			label="Its transition"
			value={known ? kind : l.transition}
			options={[...TRANSITIONS.map(([value, label]) => ({ value, label })), ...(known ? [] : [{ value: l.transition, label: `"${l.transition}", not one there is` }])]}
			onChange={(to) => set(to === "instant" ? { "data-transition": null, "data-duration": null, "data-easing": null } : timed(["move-in", "move-out", "push", "slide-in", "slide-out"].includes(to) ? `${to}-${dir}` : to))}
		/>
	);
	const timing =
		known && kind !== "instant"
			? pair(
					"timing",
					propField({ id: `${one.id}-duration`, letter: "ms", value: ms.replace(/\s*ms$/i, ""), name: "How long it takes, in milliseconds", onSubmit: (t) => Number.isFinite(parseFloat(t)) && set({ "data-duration": String(Math.max(0, Math.min(10000, Math.round(parseFloat(t))))) }) }),
					<ui.select
						key="easing"
						style={pick}
						label="Its easing"
						value={easing}
						options={[...EASINGS.map(([value, label]) => ({ value, label })), ...(EASINGS.some(([e]) => e === easing) ? [] : [{ value: easing, label: easing.startsWith("cubic-bezier") ? "Its own curve" : `"${easing}", not one there is` }])]}
						onChange={(to) => set({ "data-easing": to })}
					/>,
				)
			: null;
	return section(
		"Prototype",
		<ui.box style={{ gap: 8 }}>
			{goes}
			{detail ? pair("trigger", trigger, detail) : trigger}
			{moves ? pair("transition", transition, choice("Which way it goes", dir, DIRECTIONS, (d) => set({ "data-transition": `${kind}-${d}` }))) : transition}
			{timing}
		</ui.box>,
	);
}

/** Where a text's color is hard to read on what's behind it: its contrast, against WCAG's 4.5 to 1. */
function contrastNote(one: Picked): Child {
	const fg = parse(one.styles.color ?? "");
	const bg = parse(one.ground ?? "");
	if (!fg || !bg || fg.a < 1) return null;
	const ratio = contrast(fg, bg);
	const large = parseFloat(one.styles["font-size"] ?? "16") >= 24 || (parseFloat(one.styles["font-size"] ?? "16") >= 18.66 && Number(one.styles["font-weight"]) >= 700);
	const need = large ? 3 : 4.5;
	return (
		<ui.box key="contrast" style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
			<ui.icon icon={ratio >= need ? "check-circle" : "alert"} style={{ width: 13, height: 13, color: ratio >= need ? "green" : "amber", flexShrink: 0 }} />
			<ui.text style={{ ...small, color: ratio >= need ? "text3" : "amber" }}>{`Contrast ${ratio.toFixed(2)}:1 on its ground${ratio >= need ? "" : `: ${need}:1 reads for everyone`}`}</ui.text>
		</ui.box>
	);
}

/** What an element is taken on as: its code to paste (its CSS rule, its HTML), and its export as a vector or a picture. */
function handoff(w: Work, s: Session, frame: string, one: Picked, v: View): Child[] {
	// Copied only once it's of the element as the inspector shows it: a style just changed is in it.
	const { code: c, fresh, error } = code(s, frame, one.id, JSON.stringify([one.styles, one.inline, one.text, one.classes, one.w, one.h]));
	const copy = (text: string, what: string) => {
		ui.copy(text);
		ui.toast(`Copied its ${what}`);
	};
	return [
		section(
			"Code",
			c ? (
				<ui.box style={{ gap: 6 }}>
					<ui.source key={`css-${frame}-${one.id}`} text={c.css} language="css" style={{ maxHeight: 240 }} />
					{error ? <ui.text style={{ ...small, color: "amber", flexShrink: 1 }}>{`Its styles changed, and couldn't be read again: ${error}`}</ui.text> : null}
				</ui.box>
			) : (
				<ui.text style={{ ...small, flexShrink: 1, color: error ? "amber" : "text3" }}>{error ? `Its styles couldn't be read: ${error}` : "Reading its styles…"}</ui.text>
			),
			// Over the code, as Figma's Dev Mode has them: where they are whatever length the code grows to.
			c ? (
				<ui.box style={{ flexDirection: "row", gap: 6 }}>
					<ui.button label="Copy CSS" icon="copy" kind="secondary" size="sm" disabled={!fresh} onClick={() => copy(c.css, "CSS")} />
					<ui.button label="Copy HTML" icon="copy" kind="secondary" size="sm" disabled={!fresh} onClick={() => copy(c.html, "HTML")} />
				</ui.box>
			) : null,
		),
		section(
			"Export",
			<ui.box style={{ flexDirection: "row", gap: 6, flexWrap: "wrap" }}>
				<ui.button label="PNG" kind="secondary" size="sm" onClick={() => exportAs(w, v, frame, "png", one.id)} />
				<ui.button label="SVG" tooltip="A vector drawing for Figma or Illustrator: its texts text, its boxes shapes" kind="secondary" size="sm" onClick={() => exportAs(w, v, frame, "svg", one.id)} />
				<ui.button label="Copy SVG" icon="copy" kind="ghost" size="sm" onClick={() => exportAs(w, v, frame, "copy-svg", one.id)} />
			</ui.box>,
		),
	];
}

/** Where the element is in its frame: each of what holds it, to select instead. */
function crumbs(s: Session, sel: Selection, one: Picked): Child {
	const path = one.path.filter((p) => p.tag !== "body");
	const crumb = { padding: "1px 4px", borderRadius: 4, hover: { backgroundColor: "hover" } } as const;
	return (
		<ui.box style={{ flexDirection: "row", alignItems: "flex-start", gap: 8 }}>
		<ui.box style={{ flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 1, marginLeft: -4 }}>
			<ui.pressable label={`Select the frame ${sel.title}`} onClick={() => act(() => stage(s, "select", sel.frame, []))} style={crumb}>
				<ui.text style={{ fontSize: 11, color: "text3" }}>{sel.title}</ui.text>
			</ui.pressable>
			{path.map((p, i) => (
				<ui.box key={p.id} style={{ flexDirection: "row", alignItems: "center", gap: 1 }}>
					<ui.text style={{ fontSize: 11, color: "text3" }}>›</ui.text>
					<ui.pressable label={`Select the ${p.tag} #${p.id}`} disabled={i === path.length - 1} onClick={() => act(() => stage(s, "select", sel.frame, [p.id]))} style={crumb}>
						<ui.text style={{ fontSize: 11, color: i === path.length - 1 ? "text2" : "text3" }}>{p.tag}</ui.text>
					</ui.pressable>
				</ui.box>
			))}
		</ui.box>
			<ui.text style={{ ...small, fontVariantNumeric: "tabular-nums", paddingTop: 2, paddingRight: 4 }}>{`${KIND_NAME[one.kind]} · ${one.w} × ${one.h}`}</ui.text>
		</ui.box>
	);
}

const formats = [
	["Bold", "bold", "bold"],
	["Italic", "italic", "italic"],
	["Underline", "underline", "underline"],
	["Strike through", "strikeThrough", "strikethrough"],
] as const;

/** While a text is edited on the canvas: styles for the part of it that's selected there. */
function formatting(s: Session, v: View): Child {
	const open = v.swatches === "format-color";
	const toggle = () => {
		v.swatches = open ? "" : "format-color";
		v.pick = null;
		bump();
	};
	const frame = s.sel?.frame;
	const tok = frame ? tokens(s, frame) : null;
	return (
		<ui.box key="formatting" style={{ gap: 8, padding: 10, borderRadius: "card", backgroundColor: "accentSoft" }}>
			<ui.text style={{ fontSize: 12, color: "text2" }}>Editing its text. Select a part of it on the canvas to style it.</ui.text>
			<ui.box style={{ flexDirection: "row", alignItems: "center", gap: 2 }}>
				{formats.map(([name, command, icon]) => iconPress(icon, name, () => act(() => stage(s, "format", command)), { size: 28 }))}
				<ui.box style={{ flex: 1 }} />
				<ui.pressable label={open ? "Close the text color's picker" : "Pick a color for it"} tooltip="A color for the part selected" role="button" checked={open} onClick={toggle} style={{ flexDirection: "row", alignItems: "center", gap: 6, height: 28, paddingLeft: 6, paddingRight: 8, borderRadius: "control", backgroundColor: "field", hover: { boxShadow: "inset 0 0 0 1px border" }, checked: { boxShadow: "inset 0 0 0 1px accent" } }}>
					{swatch(v.color || "#000000", { size: 18 })}
					<ui.text style={{ fontSize: 12, fontVariantNumeric: "tabular-nums" }}>{v.color ? v.color.slice(0, 7).toUpperCase() : "Color"}</ui.text>
				</ui.pressable>
			</ui.box>
			{open
				? picker({
						key: "format-color",
						value: v.color || "#000000",
						v,
						palette: tok?.list ?? [],
						vars: tok?.vars,
						solid: true,
						live: (css) => void stage(s, "format", "foreColor", css).catch(() => {}),
						commit: (css) => {
							v.color = css;
							act(() => stage(s, "format", "foreColor", css));
						},
					})
				: null}
			<ui.box style={{ flexDirection: "row", gap: 6 }}>
				<ui.button label="Done" kind="primary" size="sm" onClick={() => act(() => stage(s, "endText", true))} />
				<ui.button label="Plain again" kind="ghost" size="sm" onClick={() => act(() => stage(s, "format", "removeFormat"))} />
				<ui.button label="Cancel" kind="ghost" size="sm" onClick={() => act(() => stage(s, "endText", false))} />
			</ui.box>
		</ui.box>
	);
}

// ---- comments ----

/** A comment being written, where the user pointed. */
function composer(w: Work, s: Session, v: View): Child {
	const at = s.draft!;
	const f = w.frames.find((m) => m.id === at.frame);
	const add = (text: string) =>
		act(async () => {
			if (!text.trim()) return;
			const c = await store.addComment(w.id, { frame: at.frame, el: at.el, x: at.x, y: at.y, ex: at.ex, ey: at.ey, text, by: "user" });
			v.comment = "";
			s.draft = null;
			s.pin = c.id;
			await repin(w.id);
			await useTool(s, "select").catch(() => {});
		});
	const cancel = () => {
		s.draft = null;
		v.comment = "";
		act(() => stage(s, "draft", null));
	};
	return (
		<ui.box key="composer">
			{head("message", `Comment on ${f?.title ?? "the frame"}`, at.el ? <ui.text style={small}>{`On its element #${at.el}`}</ui.text> : null, iconPress("x", "Never mind", cancel, { size: 26 }))}
			<ui.box style={{ padding: "0 12px", gap: 8 }}>
				<ui.field key="comment" multiline autoFocus value={v.comment} placeholder="What should change here?" onChange={(t) => void (v.comment = t)} onSubmit={add} style={{ fontSize: 13, minHeight: 64 }} />
				<ui.box style={{ flexDirection: "row", gap: 6 }}>
					<ui.button label="Comment" kind="primary" size="sm" onClick={() => add(v.comment)} />
					<ui.button label="Cancel" kind="ghost" size="sm" onClick={cancel} />
				</ui.box>
			</ui.box>
		</ui.box>
	);
}

const said = (by: "user" | "agent", text: string, at: number, key: string): Child => (
	<ui.box key={key} style={{ gap: 2 }}>
		<ui.box style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
			<ui.icon icon={by === "agent" ? "sparkle" : "user"} style={{ width: 12, height: 12, color: by === "agent" ? "violet" : "text3" }} />
			<ui.text style={{ fontSize: 12, fontWeight: 600 }}>{by === "agent" ? "The agent" : "You"}</ui.text>
			<ui.text style={small}>{ago(at)}</ui.text>
		</ui.box>
		<ui.text style={{ fontSize: 13, userSelect: "text", paddingLeft: 18 }}>{text}</ui.text>
	</ui.box>
);

/** A comment and its replies, as its pin opens it. */
function thread(w: Work, s: Session, v: View, o: Place): Child {
	const c = commentsOf(w, v).find((x) => x.id === s.pin);
	const close = () => act(async () => ((s.pin = ""), await repin(w.id)));
	if (!c) return head("message", "That comment is gone", null, iconPress("x", "Close the comment", close, { size: 26 }));
	const f = w.frames.find((m) => m.id === c.frame);
	const after = () => repin(w.id);
	const reply = (text: string) =>
		act(async () => {
			if (!text.trim()) return;
			await store.reply(w.id, c.id, text, "user");
			v.reply = "";
			await after();
		});
	const to = o.thread || store.threadsOf(w.id)[0] || "";
	return (
		<ui.box key={`thread-${c.id}`}>
			{head(
				"message",
				`Comment ${c.n}${c.resolved ? " · resolved" : ""}`,
				<ui.text style={small}>{`On ${f?.title ?? "a frame that's gone"}${c.el ? ` · #${c.el}` : ""}`}</ui.text>,
				<ui.box style={{ flexDirection: "row", gap: 2 }}>
					{iconPress("check", c.resolved ? "Reopen it" : "Resolve it", () => act(async () => (await store.resolve(w.id, c.id, !c.resolved), await after())), { size: 26, on: c.resolved })}
					{iconPress(
						"trash",
						"Delete the comment",
						() =>
							act(async () => {
								await store.removeComment(w.id, c.id);
								s.pin = "";
								await after();
							}),
						{ size: 26, danger: true },
					)}
					{iconPress("x", "Close the comment", close, { size: 26 })}
				</ui.box>,
			)}
			<ui.box style={{ padding: "2px 12px 0", gap: 12 }}>
				{said(c.by, c.text, c.at, "first")}
				{c.replies.map((r, i) => said(r.by, r.text, r.at, `r${i}`))}
				<ui.field key="reply" multiline value={v.reply} placeholder="Reply…" onChange={(t) => void (v.reply = t)} onSubmit={reply} style={{ fontSize: 13, minHeight: 44 }} />
				<ui.box style={{ flexDirection: "row", gap: 6, flexWrap: "wrap" }}>
					<ui.button label="Reply" kind="secondary" size="sm" onClick={() => reply(v.reply)} />
					{to && !c.resolved ? <ui.button label="Ask the agent" icon="sparkle" kind="ghost" size="sm" onClick={() => act(() => askAgent(to, w, c))} /> : null}
				</ui.box>
			</ui.box>
		</ui.box>
	);
}

/** Sends the thread's agent a comment to act on, as a message of the user's. */
async function askAgent(threadId: string, w: Work, c: Comment) {
	try {
		await call("Send", { thread: threadId, text: `Please address comment ${c.n} on the design "${w.title}": ${c.text}\n\n(design_comments has it, with where it is; reply to it and resolve it once it's done.)` });
		ui.toast("Sent to the thread's agent.");
	} catch (e) {
		throw new store.DesignError(`Couldn't send it to the thread: ${message(e)}`);
	}
}
