// What a Bud asks, to answer on the Team page and in the Inbox: drawn as
// Swarm's own question card, which asks it in the Bud's thread (ui.ask's
// questions, look.tsx). Its answers are rows to pick from, the one the Bud
// recommends first; then a note, an answer of the user's own, or none
// (Skip). Nothing goes until Answer.
import { ui, type Child } from "swarm";
import { answer, openQuestions, skip, type Item } from "../bot/inbox";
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
}

function forget(q: Item) {
	const { [q.id]: _gone, ...rest } = picks.by;
	picks.by = rest;
}

/** What the user answers with p: as the Bud reads it, and on one line; nothing while there's no answer. Their own stands for the one picked, or joins those checked. */
function said(q: Item, p: Pick): { text: string; shown: string } | undefined {
	const own = p.own.trim();
	const got = own && !q.multiple ? [own] : [...(q.options ?? []).filter((o) => p.on.includes(o)), ...(own ? [own] : [])];
	if (!got.length) return undefined;
	return answerOf(got, notable(q, p) ? p.note.trim() : "");
}

/** An answer's label as the user reads it: the one its Bud recommends says so, as agents write their own questions'. */
export const labelOf = (q: Item, o: string) => (q.recommended?.includes(o) ? `${o} (Recommended)` : o);

/** What the user answers, picked or written (got) with their note: as the Bud reads it, and on one line. */
export function answerOf(got: string[], note: string): { text: string; shown: string } {
	const text = got.length > 1 ? got.map((o) => "- " + o).join("\n") : got[0]!;
	return { text: note ? `${text}\n\n${note}` : text, shown: got.join(", ") + (note ? `. ${note}` : "") };
}

/** Whether p has an answer of q's to add a note to: the user's own says it all itself. */
const notable = (q: Item, p: Pick) => p.on.length > 0 && (!!q.multiple || !p.own.trim());

/** An answer to pick: its mark, its label whole, whether the Bud recommends it, and what it means. */
function option(q: Item, o: string, p: Pick, compact: boolean): Child {
	const on = p.on.includes(o) && (!!q.multiple || !p.own.trim());
	const about = q.about?.[o];
	const size = compact ? 18 : 15;
	const lead = compact ? 22 : 20;
	return (
		<ui.pressable
			key={o}
			role={q.multiple ? "checkbox" : "radio"}
			label={[labelOf(q, o), about].filter(Boolean).join(": ")}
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
				<ui.text weight={500} style={{ fontSize: compact ? 16 : 14, lineHeight: `${lead}px`, color: on ? "text" : "text2" }}>
					{labelOf(q, o)}
				</ui.text>
				{about ? (
					<ui.text size={compact ? "md" : "small"} tone="muted" style={{ lineHeight: 1.45 }}>
						{about}
					</ui.text>
				) : null}
			</ui.column>
		</ui.pressable>
	);
}

/** A question open, whole: what it asks, why, its answers, a field for the user's own, and Skip and Answer in a foot across its card (of padding pad). */
export function questionBody(q: Item, name: string, compact: boolean, pad: number): Child {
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
			ui.toast(`Told ${name}`);
		});
	};
	const field = { flexGrow: 1, width: "100%" as const, height: compact ? 44 : 34 };
	return (
		<ui.column style={{ gap: compact ? 8 : 6, minWidth: 0 }}>
			<ui.text selectable style={{ fontSize: compact ? 16 : 14, lineHeight: 1.45 }}>
				{q.title}
			</ui.text>
			{q.detail ? (
				<ui.text selectable style={{ fontSize: compact ? 16 : 14, lineHeight: 1.45 }}>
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
			<ui.field
				key="own"
				value={p.own}
				placeholder={opts.length ? "Or type your own answer" : `Answer ${name}`}
				onChange={(own) => set(q, { own })}
				onSubmit={send}
				style={field}
			/>
			<ui.row
				align="center"
				gap="s2"
				style={{
					margin: `6 -${pad} -${pad}`,
					padding: compact ? "12 14" : "9 11",
					borderTop: "1px solid divider",
					borderRadius: "0 0 card card",
					backgroundColor: "color-mix(in srgb, text 2.5%, transparent)",
				}}
			>
				{notable(q, p) && !p.noting ? (
					<ui.button key="noting" kind="ghost" icon="plus" onClick={() => set(q, { noting: true })}>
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
				<ui.button key="answer" kind="primary" disabled={!now} onClick={send}>
					Answer
				</ui.button>
			</ui.row>
		</ui.column>
	);
}
