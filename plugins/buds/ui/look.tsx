// A Bud's own thread, drawn as the Bud's (ui.look): its name and face over
// each of its answers, who it is and what it's doing in the thread's
// header, its crew called crew, and its panel beside it. Its questions sit
// in the thread where it asked them, as cards the user answers in place.
import { ui, type Child, type Remove, type Style } from "swarm";
import { lookKey, portraitPng } from "../portrait";
import { answer, inbox, type Item } from "../bot/inbox";
import { bots, profileOf, type Bot } from "../bot/store";
import { crewAtWork, crewOpen, Face, moodOf, needsOf, projectName, run, wakeWords, type Mood } from "./parts";
import { STATE, STATE_NAMES, stateOf } from "../bot/doing";
import { nextWake } from "../bot/schedules";

/** Its face, drawn once by look: bytes the window keeps by reference, not again with every change. */
const faces = new Map<string, { key: string; png?: Uint8Array; drawing?: boolean }>();

function faceOf(b: Bot, then: () => void): Uint8Array | undefined {
	const p = profileOf(b);
	if (!p) return undefined;
	const key = lookKey(p);
	const f = faces.get(b.id);
	if (f && f.key === key) return f.png;
	const next = { key, png: f?.png, drawing: true };
	faces.set(b.id, next);
	void portraitPng(p, 128)
		.then((png) => {
			if (faces.get(b.id) === next) {
				next.png = png;
				next.drawing = false;
				then();
			}
		})
		.catch(() => (next.drawing = false));
	return next.png;
}

/** What a Bud's doing, as its thread's header says it, and its dot's tone. */
export function lookStatus(b: Bot, mood: Mood = moodOf(b)): { text: string; tone: "accent" | "amber" | "muted" | "red" | "green" } {
	// In its state's words, as its face shows it (doing.ts).
	const state = stateOf(b);
	const open = crewOpen(b).length;
	const left = crewAtWork(b).length;
	const crewLeft = open > 1 && left ? ` · ${left} of ${open} left` : "";
	switch (state) {
		case STATE.waiting: {
			const n = needsOf(b);
			return { text: n.questions.length ? "Needs you · a question" : "Needs you", tone: "amber" };
		}
		case STATE.error:
			return { text: mood === "gone" ? "Its thread is gone" : "Stopped on an error", tone: "red" };
		case STATE.done:
			return { text: "Done" + crewLeft, tone: "green" };
		case STATE.relieved:
			return { text: "Done, after a snag" + crewLeft, tone: "green" };
		case STATE.excited:
			return { text: "Its crew's work merged" + crewLeft, tone: "green" };
		case STATE.confused:
			return { text: "Hit a snag", tone: "amber" };
		case STATE.surprised:
			return { text: "Someone wrote to it", tone: "accent" };
		case STATE.curious:
			return { text: "Watching its crew" + crewLeft, tone: "accent" };
		case STATE.idle:
		case STATE.sleeping: {
			const wake = nextWake(b.id);
			return { text: STATE_NAMES[state]! + (wake ? " · " + wakeWords(wake).toLowerCase() : ""), tone: "muted" };
		}
	}
	return { text: STATE_NAMES[state]! + crewLeft, tone: "accent" };
}

/** What a Bud is about, after its name: its role, and where. */
export function lookAbout(b: Bot): string {
	const where = projectName(b.project);
	const role = b.role.trim();
	return role && where ? `${role} in ${where}` : role || (where ? `In ${where}` : "");
}

const drawn = new Set<string>();

/** Each Bud's thread drawn as the Bud's; a thread no Bud's any more, as any. */
export function syncLooks(again: () => void) {
	const now = new Set<string>();
	for (const b of bots.values()) {
		if (!b.thread) continue;
		now.add(b.thread);
		const s = lookStatus(b);
		const color = profileOf(b)?.color;
		ui.look(b.thread, {
			name: b.name,
			mark: faceOf(b, again),
			initial: b.name.slice(0, 1),
			// Its character's colour, for its mark where its picture isn't drawn yet.
			tint: typeof color === "string" && /^#[0-9a-f]{6}$/i.test(color) ? color : undefined,
			about: lookAbout(b),
			status: s.text,
			tone: s.tone,
			crew: "crew",
			panel: "bud",
			panelIcon: "users",
			// Its character, moving, in the state it's in (doing.ts): where the thread shows it.
			face: ({ args }) => {
				const now = bots.get(b.id);
				const p = now && profileOf(now);
				return p ? <Face p={p} size={Number(args?.size) || 30} state={stateOf(now)} /> : null;
			},
		});
	}
	for (const t of drawn) if (!now.has(t)) ui.look(t, null);
	drawn.clear();
	for (const t of now) drawn.add(t);
}

// Its questions, in its thread.

const cards = new Map<string, { thread: string; after: number; said: string; update(): void; remove: Remove }>();
const asking = new Map<string, { thread: string; close(): void }>();

/**
 * Each question a Bud asked, in its thread: open, docked over its composer
 * as Swarm's own agents' questions are (ui.ask), where it can't scroll
 * away; answered (there, on the Team page, in the Inbox, or by what the
 * user wrote), a line where it was asked, saying what they chose.
 */
export function syncCards() {
	const want = new Map<string, { item: Item; b: Bot }>();
	const open = new Map<string, { item: Item; b: Bot }>();
	for (const item of inbox.items) {
		const b = item.kind === "question" ? bots.get(item.bud) : undefined;
		if (!b?.thread) continue;
		// Answered: placed where it was asked, or at the thread's end.
		if (item.answer) want.set(item.id, { item, b });
		else open.set(item.id, { item, b });
	}
	for (const [id, a] of asking) {
		const o = open.get(id);
		if (!o || o.b.thread !== a.thread) {
			asking.delete(id);
			a.close();
		}
	}
	// Oldest first, as Swarm docks them: the one shown is the one the composer answers (settle).
	for (const [id, { item, b }] of [...open].reverse()) {
		if (asking.has(id)) continue;
		const q = ui.ask<string>(b.thread, {
			id: "q-" + id,
			title: `${b.name} asks`,
			icon: "help",
			render: ({ args, answer: pick }) => {
				const now = inbox.items.find((i) => i.id === id);
				return now && !now.answer ? questionCard(now, args?.compact === "1", (o) => pick?.(o)) : null;
			},
		});
		asking.set(id, { thread: b.thread, close: q.close });
		void q.then((o) => {
			if (asking.get(id)?.close !== q.close) return;
			asking.delete(id);
			if (typeof o === "string") void run(() => answer(id, o));
		});
	}
	for (const [id, c] of cards) {
		const w = want.get(id);
		if (!w || w.b.thread !== c.thread || (w.item.after ?? 0) !== c.after) {
			c.remove();
			cards.delete(id);
		}
	}
	for (const [id, { item, b }] of want) {
		const had = cards.get(id);
		const said = JSON.stringify(item);
		if (had) {
			// Drawn again only as what it shows changes.
			if (had.said !== said) {
				had.said = said;
				had.update();
			}
			continue;
		}
		const h = ui.timelineCard(b.thread, {
			id: "q-" + id,
			after: item.after || undefined,
			render: ({ args }) => {
				const now = inbox.items.find((i) => i.id === id);
				return now ? questionCard(now, args?.compact === "1") : null;
			},
		});
		cards.set(id, { thread: b.thread, after: item.after ?? 0, said, ...h });
	}
}

/** A question in its Bud's thread: what it asks, why, and its answers to tap (pick, the dock's answer, else answered here); answered, the one the user chose. */
function questionCard(q: Item, compact: boolean, pick?: (o: string) => void): Child {
	const choose = (o: string) => (pick ? pick(o) : run(() => answer(q.id, o)));
	const opts = q.options ?? [];
	if (q.answer) {
		return (
			<ui.row
				align="center"
				gap="s3"
				style={{ borderRadius: compact ? 14 : 12, backgroundColor: "hover", padding: compact ? "12 14" : "10 14", minWidth: 0 }}
			>
				<ui.icon icon="check" size="sm" style={{ color: "green", flexShrink: 0 }} />
				<ui.text size={compact ? "md" : "small"} tone="muted" style={{ flexGrow: 1, flexShrink: 1, minWidth: 0 }} maxLines={2}>
					{q.title}
				</ui.text>
				{/* Whole while the question wraps to make room, then cut with "…" past most of the row, which leaves the question room. */}
				<ui.text size={compact ? "md" : "small"} weight={500} maxLines={1} style={{ flexShrink: 0.02, minWidth: 0, maxWidth: "60%" }}>
					{q.answer}
				</ui.text>
			</ui.row>
		);
	}
	// Docked (pick), the dock is its card: no card of its own inside it.
	const frame: Style = pick
		? { padding: compact ? "2 4 4" : "0 2 2", gap: compact ? 8 : 6 }
		: { borderRadius: compact ? 18 : 12, backgroundColor: "hover", padding: compact ? 16 : "14 16", gap: compact ? 8 : 6 };
	return (
		<ui.column style={frame}>
			<ui.text weight={600} style={{ fontSize: compact ? 17 : 14, lineHeight: compact ? 1.35 : 1.4 }}>
				{q.title}
			</ui.text>
			{q.detail ? (
				<ui.text size={compact ? "md" : "small"} tone="muted" style={{ lineHeight: 1.5 }}>
					{q.detail}
				</ui.text>
			) : null}
			{opts.length ? (
				compact ? (
					// Two a row, as the design's, where they fit; one a row where one's long.
					<ui.box
						style={{ display: "grid", gridTemplateColumns: opts.some((o) => o.length > 14) ? "1fr" : "1fr 1fr", gap: 8, marginTop: 6 }}
					>
						{opts.map((o) => (
							<ui.button key={o} kind="secondary" style={{ width: "100%" }} onClick={() => choose(o)}>
								{o}
							</ui.button>
						))}
					</ui.box>
				) : (
					<ui.row gap="s2" wrap style={{ marginTop: 6 }}>
						{opts.map((o) => (
							<ui.button key={o} kind="secondary" size="sm" onClick={() => choose(o)}>
								{o}
							</ui.button>
						))}
					</ui.row>
				)
			) : null}
			{/* Docked, the composer below answers it too, as an agent's question's does; elsewhere it isn't below. */}
			{pick ? (
				<ui.text size="small" tone="muted" style={{ marginTop: opts.length ? 2 : 0 }}>
					{opts.length ? "Or type your own answer below" : "Type your answer below"}
				</ui.text>
			) : !opts.length ? (
				<ui.text size="small" tone="muted">
					Answer it in the composer.
				</ui.text>
			) : null}
		</ui.column>
	);
}
