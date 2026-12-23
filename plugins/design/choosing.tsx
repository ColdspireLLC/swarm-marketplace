// Choosing between frames, as the user sees it: in the Design panel (and
// on Design's page), the question over the canvas, which shows two frames
// side by side, a button for each under them, and what else they can say;
// on a phone, one frame at a time, each by its name. Then their picks
// together, to send. And the card in the thread that says what's asked.
import { ui, type Child } from "swarm";
import { current, done, last, rejected, type Deck } from "./choices";
import { asking, bringBack, keepFrame, leave, noneOf, pickFrame, ready, send, setAsideFor, undoPick, write } from "./choose";
import { canStill, peek, still, thumb as small, watched, type Session } from "./engine";
import { act, iconPress, line, thumb, viewOf } from "./kit";
import * as store from "./store";
import type { Choice, Work } from "./store";

const nameOf = (w: Work | undefined, d: Deck, id: string) => w?.frames.find((f) => f.id === id)?.title ?? d.names[id] ?? "";
const count = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

const ghost = { height: 28, padding: "0 10px", borderRadius: "button", color: "text2", flexShrink: 0, hover: { backgroundColor: "hover", color: "text" } } as const;
const quiet = (label: string, onClick: () => void, tall = false): Child => (
	<ui.pressable key={label} label={label} onClick={onClick} style={{ ...ghost, ...(tall ? { height: 40 } : {}) }}>
		<ui.text style={{ fontSize: "body", fontWeight: 500, color: "text2", groupHover: { color: "text" } }}>{label}</ui.text>
	</ui.pressable>
);

/** How far along they are, and the way back to the whole canvas: the end of the question's line. */
function where(c: Choice, size = 28): Child[] {
	const n = c.deck.questions.length;
	const left = c.deck.now.queue.length;
	return [
		left && n > 1 ? <ui.text key="count" style={{ fontSize: "body", color: "text2", fontVariantNumeric: "tabular-nums", flexShrink: 0 }}>{`${n - left + 1} of ${n}`}</ui.text> : null,
		iconPress("maximize", "Show the whole canvas", () => setAsideFor(c, true), { size }),
	];
}

/** A key's cap, as Swarm's own beside what the key does. */
const cap = (key: string): Child => (
	<ui.box key="cap" style={{ minWidth: 18, height: 18, padding: "0 4px", alignItems: "center", justifyContent: "center", borderRadius: 4, backgroundColor: "field", boxShadow: "inset 0 0 0 1px divider", flexShrink: 0 }}>
		<ui.text style={{ fontSize: "caption", fontWeight: 500, color: "text2" }}>{key}</ui.text>
	</ui.box>
);

/** A question's frames by name, where there are more than the two shown: which are in, out or still to come. One that isn't in comes in by a click. */
function field(w: Work, c: Choice): Child {
	const at = current(c.deck);
	if (!at || at.q.frames.length < 3) return null;
	return (
		<ui.box key="field" style={{ flexDirection: "row", flexWrap: "wrap", gap: 4, minWidth: 0 }}>
			{at.q.frames.map((id) => {
				const name = nameOf(w, c.deck, id);
				const inside = at.run.pair.includes(id);
				const out = at.run.out.includes(id);
				return (
					<ui.pressable key={id} label={inside ? `${name}, shown` : out ? `${name}, out: compare it again` : `${name}, still to come: compare it now`} tooltip={inside ? undefined : "Compare it now"} onClick={() => bringBack(c, id)} style={{ ...ghost, flexShrink: 1, maxWidth: 200, ...(inside ? { backgroundColor: "selected", color: "text", hover: { backgroundColor: "selected" } } : {}) }}>
						<ui.text style={{ ...line, fontSize: "body", fontWeight: 500, color: inside ? "text" : "text2", groupHover: { color: "text" }, textDecoration: out ? "line-through" : "none" }}>{name}</ui.text>
					</ui.pressable>
				);
			})}
		</ui.box>
	);
}

const noteOf = (c: Choice, i: number) => (i < 0 ? c.extra : c.deck.now.runs[i]!.note);
const noteField = (c: Choice, i: number, height = 32): Child => (
	<ui.field key={`note-${c.id}-${i}`} value={noteOf(c, i)} placeholder={i < 0 ? "Anything to add before the agent goes on?" : "Add a note on this one"} onChange={(t) => write(c, i, t)} style={{ flex: 1, minWidth: 0, height, fontSize: "body" }} />
);

const TITLE = "Your picks";
/** What sending does besides, where something lost. */
const after = (d: Deck) => (rejected(d).length ? "The others move to a page of their own when you send." : "");

/** What the canvas's place shows while the user chooses: board is the canvas itself, under what it's put to. */
export function chooser(w: Work, c: Choice, s: Session | undefined, board: Child, under: Child): Child {
	const at = current(c.deck);
	const stacked = s?.compare?.cols === 1;
	const keys = stacked ? (["ArrowUp", "ArrowDown"] as const) : (["ArrowLeft", "ArrowRight"] as const);
	const marks = stacked ? ["↑", "↓"] : ["←", "→"];
	return (
		<ui.box style={{ flex: 1, minHeight: 0, minWidth: 0, alignSelf: "stretch" }}>
			<ui.box key="ask" style={{ gap: 10, padding: "12px 10px 14px 18px", flexShrink: 0, borderBottom: "1px solid divider" }}>
				<ui.box style={{ flexDirection: "row", alignItems: "flex-start", gap: 8 }}>
					<ui.box style={{ flex: 1, minWidth: 0, gap: 2, paddingTop: 2 }}>
						<ui.text style={{ fontSize: "title", fontWeight: 600 }}>{at ? at.q.text : TITLE}</ui.text>
						{(at ? at.q.context : after(c.deck)) ? <ui.text style={{ fontSize: "body", color: "text2" }}>{at ? at.q.context : after(c.deck)}</ui.text> : null}
					</ui.box>
					<ui.box style={{ flexDirection: "row", alignItems: "center", gap: 6, height: 28 }}>{where(c)}</ui.box>
				</ui.box>
				{at ? field(w, c) : <ui.scroll style={{ maxHeight: 180 }}><ui.box style={{ paddingRight: 8 }}>{rows(w, c.deck)}</ui.box></ui.scroll>}
			</ui.box>
			{board}
			{under ? <ui.scroll key="under" style={{ maxHeight: "40%", flexShrink: 0, borderTop: "1px solid divider" }}>{under}</ui.scroll> : null}
			{at ? (
				<ui.box key="keep" style={{ flexDirection: "row", justifyContent: "center", gap: 10, padding: "12px 12px 0", flexShrink: 0, borderTop: "1px solid divider" }}>
					{at.run.pair.map((id, i) => {
						const label = `${last(at.run) ? "Choose" : "Keep"} ${nameOf(w, c.deck, id)}`;
						return (
							<ui.pressable
								key={`side-${i}`}
								label={label}
								onClick={() => keepFrame(c, id)}
								keys={[...keys]}
								onKeyDown={(e: { key: string }) => {
									const to = at.run.pair[(keys as readonly string[]).indexOf(e.key)];
									if (to) keepFrame(c, to);
								}}
								style={{ flex: 1, minWidth: 0, height: 36, padding: "0 12px", gap: 8, flexDirection: "row", alignItems: "center", justifyContent: "center", borderRadius: "button", backgroundColor: "raised", boxShadow: "0 0 0 1px edge", hover: { backgroundColor: "color-mix(in srgb, text 8%, raised)" } }}
							>
								<ui.text style={{ ...line, fontSize: "body", fontWeight: 500 }}>{label}</ui.text>
								{cap(marks[i]!)}
							</ui.pressable>
						);
					})}
				</ui.box>
			) : null}
			<ui.box key="foot" style={{ flexDirection: "row", alignItems: "center", gap: 6, padding: "10px 12px", flexShrink: 0, ...(at ? {} : { borderTop: "1px solid divider" }) }}>
				{iconPress("undo", "Undo the last pick (U)", () => undoPick(c), { disabled: !c.deck.past.length })}
				{noteField(c, at ? at.i : -1)}
				{at ? quiet("None of these", () => noneOf(c)) : null}
				{at && c.deck.now.queue.length > 1 ? quiet("Later", () => leave(c)) : null}
				{at ? null : <ui.button label="Send picks" kind="primary" onClick={() => act(() => send(c))} />}
			</ui.box>
		</ui.box>
	);
}

/** Each question and its answer, or what it chooses between. */
function rows(w: Work | undefined, d: Deck, large = false): Child {
	return (
		<ui.box style={{ gap: large ? 14 : 8 }}>
			{d.questions.map((q, i) => {
				const r = d.now.runs[i]!;
				const said = r.none ? "None of these" : r.pick ? nameOf(w, d, r.pick) : "";
				const note = r.note.trim();
				const answer = <ui.text key="said" style={{ fontSize: large ? "prose" : "body", fontWeight: said ? 500 : 400, color: said ? "text" : "text3", ...(large ? {} : { maxWidth: "45%", textAlign: "right" }) }}>{said || count(q.frames.length, "option")}</ui.text>;
				return (
					<ui.box key={`q${i}`} style={{ gap: 1 }}>
						<ui.box style={large ? { gap: 1 } : { flexDirection: "row", gap: 12, alignItems: "flex-start" }}>
							<ui.text style={{ ...(large ? {} : { flex: 1, minWidth: 0 }), fontSize: "body", color: "text2" }}>{q.text}</ui.text>
							{answer}
						</ui.box>
						{note ? <ui.text style={{ fontSize: "body", color: "text2" }}>{`“${note}”`}</ui.text> : null}
					</ui.box>
				);
			})}
		</ui.box>
	);
}

/**
 * On a phone, which shows one frame at a time: each of the question's by its name, looked at in turn in the same
 * place, and one chosen outright. Going two by two is for where two are seen at once.
 */
export function compactChooser(w: Work, c: Choice, board: Child): Child {
	const v = viewOf(w.id);
	const at = current(c.deck);
	/** An act that leaves the question: the next starts at its first. */
	const go = (fn: () => void) => () => {
		v.side = "";
		fn();
	};
	const wrap = (title: string, body: Child, end: Child) => (
		<ui.box style={{ flex: 1, minHeight: 0, minWidth: 0, alignSelf: "stretch" }}>
			<ui.box key="ask" style={{ flexDirection: "row", alignItems: "flex-start", gap: 2, padding: "8px 6px 10px 16px", flexShrink: 0 }}>
				<ui.box style={{ flex: 1, minWidth: 0, gap: 2, paddingTop: 8 }}>
					<ui.text style={{ fontSize: "title", fontWeight: 600 }}>{title}</ui.text>
					{at?.q.context ? <ui.text style={{ fontSize: "small", color: "text2" }}>{at.q.context}</ui.text> : null}
				</ui.box>
				<ui.box style={{ flexDirection: "row", alignItems: "center", height: 40 }}>
					{c.deck.past.length ? iconPress("undo", "Undo the last pick", go(() => undoPick(c)), { size: 40 }) : null}
					{where(c, 40)}
				</ui.box>
			</ui.box>
			{body}
			<ui.box key="foot" style={{ padding: "12px 16px", gap: 10, flexShrink: 0 }}>
				<ui.box key="note" style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>{[noteField(c, at ? at.i : -1, 44), c.deck.now.queue.length > 1 ? quiet("Later", go(() => leave(c)), true) : null]}</ui.box>
				<ui.box key="acts" style={{ flexDirection: "row", gap: 10 }}>{end}</ui.box>
			</ui.box>
		</ui.box>
	);
	const wide = { height: 48, flex: 1, minWidth: 0 } as const;
	if (!at) {
		return wrap(
			TITLE,
			<ui.scroll key="rows" style={{ flex: 1, minHeight: 0 }}>
				<ui.box style={{ padding: "0 16px", gap: 16 }}>
					{rows(w, c.deck, true)}
					{after(c.deck) ? <ui.text style={{ fontSize: "small", color: "text2" }}>{after(c.deck)}</ui.text> : null}
				</ui.box>
			</ui.scroll>,
			<ui.button key="send" label="Send picks" kind="primary" onClick={() => act(() => send(c))} style={wide} />,
		);
	}
	const { frames } = at.q;
	const on = frames.includes(v.side) ? v.side : frames[0]!;
	const next = frames[(frames.indexOf(on) + 1) % frames.length]!;
	const name = nameOf(w, c.deck, on);
	// The next's picture is made ready as this one shows.
	const bytes = still(w.id, on) ?? small(w.id, on);
	still(w.id, next);
	const flip = (to: string) => void (v.side = to);
	// A few share the width; more, and they'd be cut to nothing: two lines of them.
	const cols = frames.length <= 3 ? frames.length : Math.ceil(frames.length / 2);
	return wrap(
		at.q.text,
		[
			<ui.box key="names" style={{ display: "grid", gridTemplateColumns: Array(cols).fill("1fr").join(" "), gap: 2, margin: "0 16px", padding: 3, borderRadius: "button", backgroundColor: "field", flexShrink: 0 }}>
				{frames.map((id) => (
					<ui.pressable key={id} label={nameOf(w, c.deck, id)} role="tab" checked={id === on} onClick={() => flip(id)} style={{ minWidth: 0, height: 38, padding: "0 8px", alignItems: "center", justifyContent: "center", borderRadius: "control", ...(id === on ? thumb : {}) }}>
						<ui.text style={{ ...line, fontSize: "body", fontWeight: 500, color: id === on ? "text" : "text2" }}>{nameOf(w, c.deck, id)}</ui.text>
					</ui.pressable>
				))}
			</ui.box>,
			!bytes && !canStill() ? (
				board
			) : (
				<ui.pressable key="picture" label={`${name}: show ${nameOf(w, c.deck, next)}`} onClick={() => flip(next)} style={{ flex: 1, minHeight: 0, padding: "14px 16px 0", alignItems: "center", justifyContent: "center" }}>
					{bytes ? <ui.image key={on} src={bytes} alt={name} style={{ width: "100%", height: "100%", objectFit: "contain", borderRadius: 0 }} /> : <ui.spinner />}
				</ui.pressable>
			),
		],
		[
			<ui.button key="none" label="None of these" kind="secondary" onClick={go(() => noneOf(c))} style={wide} />,
			<ui.button key="choose" label={`Choose ${name}`} kind="primary" onClick={go(() => pickFrame(c, on))} style={wide} />,
		],
	);
}

/** Over the canvas, where the user went back to all of it: the way to what's asked. */
export function waiting(c: Choice): Child {
	return <ui.button key="choose" label={done(c.deck) ? "Your picks" : "Choose"} kind="primary" size="sm" onClick={() => setAsideFor(c, false)} />;
}

/** In the thread: what's asked, and once it's answered, what was picked. */
export function choiceCard(c: Choice): Child {
	const w = store.get(c.work);
	if (!w) return null;
	const open = c.status === "open";
	const title = c.status === "sent" ? TITLE : c.status === "dropped" ? "No longer asked" : done(c.deck) ? "Ready to send" : "Waiting for your picks";
	return (
		<ui.card title={title} icon="columns">
			<ui.box style={{ gap: 12 }}>
				{rows(w, c.deck)}
				{open ? (
					<ui.box style={{ flexDirection: "row" }}>
						<ui.button label={done(c.deck) ? "Review" : "Choose"} kind="secondary" size="sm" href="swarm://panel/design/design" onClick={() => (c.aside ? setAsideFor(c, false) : undefined)} />
					</ui.box>
				) : null}
			</ui.box>
		</ui.card>
	);
}

/** Above the composer: answers that go with the message being written; or that the agent asks, where no window shows it (a phone, a window come since): its card may be far up. */
export function readyLine(thread: string): string {
	const r = ready(thread);
	if (!r) {
		const c = asking(thread);
		const s = c && peek(c.work);
		return c && !(s && watched(s)) ? "Design: the agent asks you to choose" : "";
	}
	const n = r.c.deck.questions.length;
	return `Design: ${count(n, "answer")} ${n === 1 ? "goes" : "go"} with your message`;
}
