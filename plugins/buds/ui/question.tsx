// What a Bud asks, to answer: the same card in its thread's dock, on the
// Team page and in the Inbox, and answered as an agent's own question is.
// Its answers are rows to pick from, each whole with what it means, the
// one the Bud recommends first and marked; then a note to it, an answer of
// the user's own, or none (Skip). Nothing goes until Answer.
import { ui, type Child } from "swarm";
import { answer, openQuestions, picking, skip, type Item } from "../bot/inbox";
import { run } from "./parts";

/** What the user has picked and written of a question so far. */
interface Pick {
	on: string[];
	own: string;
	note: string;
	noting: boolean;
}
const NONE: Pick = { on: [], own: "", note: "", noting: false };

// By question: each window's own.
const picks = ui.store({ by: {} as Record<string, Pick> }, { window: true, shallow: true });

const pickOf = (q: Item) => picks.by[q.id] ?? NONE;

/** Keeps what's picked of q, and lets go of the questions no longer open. */
function set(q: Item, patch: Partial<Pick>) {
	const open = new Set(openQuestions().map((x) => x.id));
	const kept = Object.entries(picks.by).filter(([id]) => open.has(id));
	const p = { ...pickOf(q), ...patch };
	picks.by = { ...Object.fromEntries(kept), [q.id]: p };
	// What's written in its Bud's composer goes with it.
	picking(q.id, said(q, { ...p, own: "" })?.shown ?? "");
}

function forget(q: Item) {
	const { [q.id]: _gone, ...rest } = picks.by;
	picks.by = rest;
	picking(q.id, "");
}

/** What the user answers with p: as the Bud reads it, and on one line; nothing while there's no answer. Their own stands for the one picked, or joins those checked. */
function said(q: Item, p: Pick): { text: string; shown: string } | undefined {
	const own = p.own.trim();
	const got = own && !q.multiple ? [own] : [...(q.options ?? []).filter((o) => p.on.includes(o)), ...(own ? [own] : [])];
	if (!got.length) return undefined;
	const note = notable(q, p) ? p.note.trim() : "";
	const text = got.length > 1 ? got.map((o) => "- " + o).join("\n") : got[0]!;
	return { text: note ? `${text}\n\n${note}` : text, shown: got.join(", ") + (note ? `. ${note}` : "") };
}

/** Whether p has an answer of q's to add a note to: the user's own says it all itself. */
const notable = (q: Item, p: Pick) => p.on.length > 0 && (!!q.multiple || !p.own.trim());

/** An answer to pick: its mark, its label whole, whether the Bud recommends it, and what it means. */
function option(q: Item, o: string, p: Pick, compact: boolean): Child {
	const on = p.on.includes(o) && (!!q.multiple || !p.own.trim());
	const about = q.about?.[o];
	const best = !!q.recommended?.includes(o);
	const size = compact ? 18 : 15;
	const lead = compact ? 22 : 20;
	return (
		<ui.pressable
			key={o}
			role={q.multiple ? "checkbox" : "radio"}
			label={[best ? `${o} (recommended)` : o, about].filter(Boolean).join(": ")}
			checked={on}
			onClick={() => {
				// As it is now: another may have been picked since this was drawn.
				const had = pickOf(q).on;
				if (q.multiple) set(q, { on: had.includes(o) ? had.filter((x) => x !== o) : [...had, o] });
				// Picked, it stands for what was typed as their own.
				else set(q, { on: [o], own: "" });
			}}
			style={{
				flexDirection: "row",
				alignItems: "flex-start",
				gap: 10,
				padding: 8,
				borderRadius: compact ? 10 : 8,
				border: "1px solid transparent",
				hover: { backgroundColor: "hover" },
				active: { backgroundColor: "press" },
				checked: {
					backgroundColor: "color-mix(in srgb, accent 9%, transparent)",
					borderColor: "color-mix(in srgb, accent 32%, transparent)",
				},
			}}
		>
			{/* By the label's first line, however many it takes. */}
			<ui.box style={{ height: lead, justifyContent: "center", flexShrink: 0 }}>
				<ui.box
					style={{
						width: size,
						height: size,
						borderRadius: q.multiple ? 4 : "full",
						border: on ? "none" : "1.5px solid text3",
						backgroundColor: on ? "accent" : undefined,
						alignItems: "center",
						justifyContent: "center",
					}}
				>
					{!on ? null : q.multiple ? (
						<ui.icon icon="check" style={{ width: 11, height: 11, color: "accentText" }} />
					) : (
						<ui.box style={{ width: 6, height: 6, borderRadius: "full", backgroundColor: "accentText" }} />
					)}
				</ui.box>
			</ui.box>
			<ui.column grow={1} style={{ minWidth: 0, flexShrink: 1, gap: 2 }}>
				<ui.row align="start" gap="s3" wrap style={{ minWidth: 0, rowGap: 2 }}>
					<ui.text weight={500} style={{ fontSize: compact ? 16 : 14, lineHeight: `${lead}px`, minWidth: 0, flexShrink: 1 }}>
						{o}
					</ui.text>
					{best ? (
						<ui.text size="small" weight={500} style={{ color: "accent", lineHeight: `${lead}px`, flexShrink: 0 }}>
							Recommended
						</ui.text>
					) : null}
				</ui.row>
				{about ? (
					<ui.text size={compact ? "md" : "small"} tone="muted" style={{ lineHeight: 1.45 }}>
						{about}
					</ui.text>
				) : null}
			</ui.column>
		</ui.pressable>
	);
}

/**
 * A question open, whole: what it asks, why, its answers, and Skip and
 * Answer. docked is over its Bud's composer, where the user's own answer
 * is typed; elsewhere it has a field for one.
 */
export function questionBody(q: Item, name: string, compact: boolean, docked = false): Child {
	const p = pickOf(q);
	const opts = q.options ?? [];
	const now = said(q, p);
	const send = () => {
		// As it is now: what was just typed may not be drawn yet.
		const a = said(q, pickOf(q));
		if (!a) return;
		return run(async () => {
			await answer(q.id, a.text, a.shown);
			forget(q);
			if (!docked) ui.toast(`Told ${name}`);
		});
	};
	const waiting = docked ? openQuestions(q.bud).length : 1;
	const field = { flexGrow: 1, width: "100%", height: compact ? 44 : 34 };
	return (
		<ui.column style={{ gap: compact ? 8 : 6, minWidth: 0 }}>
			<ui.text weight={600} selectable style={{ fontSize: compact ? 17 : docked ? 14 : 15, lineHeight: 1.4 }}>
				{q.title}
			</ui.text>
			{q.detail ? (
				<ui.text size={compact || !docked ? "md" : "small"} tone="muted" selectable style={{ lineHeight: 1.5 }}>
					{q.detail}
				</ui.text>
			) : null}
			{opts.length ? (
				// Its rows' marks stand under the question's first letter.
				<ui.column style={{ gap: 2, margin: compact ? "4 -8 0" : "2 -8 0" }}>{opts.map((o) => option(q, o, p, compact))}</ui.column>
			) : null}
			{p.noting && notable(q, p) ? (
				<ui.field
					key="note"
					value={p.note}
					placeholder={`Add a note for ${name}`}
					autoFocus
					onChange={(note) => set(q, { note })}
					onSubmit={send}
					style={field}
				/>
			) : null}
			{docked ? (
				<ui.text size="small" tone="muted">
					{waiting > 1
						? `${opts.length ? "Or type" : "Type"} below: one reply answers ${waiting === 2 ? "both" : `all ${waiting}`} questions`
						: opts.length
							? now
								? "Type below to say more: it goes with your pick"
								: "Or type your own answer below"
							: "Type your answer below"}
				</ui.text>
			) : (
				<ui.field
					key="own"
					value={p.own}
					placeholder={opts.length ? "Or type your own answer" : `Answer ${name}`}
					onChange={(own) => set(q, { own })}
					onSubmit={send}
					style={field}
				/>
			)}
			<ui.row align="center" gap="s2" style={{ marginTop: 4 }}>
				{notable(q, p) && !p.noting ? (
					<ui.button key="noting" kind="ghost" icon="plus" onClick={() => set(q, { noting: true })} style={{ marginLeft: compact ? -8 : -6 }}>
						Add a note
					</ui.button>
				) : null}
				<ui.spacer />
				<ui.button
					key="skip"
					kind="ghost"
					tooltip={`Give no answer: ${name} goes on without one`}
					onClick={() =>
						run(async () => {
							await skip(q.id);
							forget(q);
						})
					}
				>
					Skip
				</ui.button>
				{/* Docked with nothing to pick, the composer's Send answers it. */}
				{docked && !opts.length ? null : (
					<ui.button key="answer" kind="primary" disabled={!now} onClick={send}>
						Answer
					</ui.button>
				)}
			</ui.row>
		</ui.column>
	);
}
