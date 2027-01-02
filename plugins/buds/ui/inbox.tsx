// The Inbox: everything the Buds told the user, newest first: questions
// (answered here), threads waiting on the user, what each said as its
// turn ended, and what reached them from outside. A desktop shows the list
// and the one chosen beside it; a phone, the list, and the one chosen as
// a page of its own.
import { ui, type Child, type IconName } from "swarm";
import { remember, USER } from "../bot/bots";
import { resolved, inbox, markRead, wholeOf, writeBack, type Item } from "../bot/inbox";
import { needsYou, own, crew, standing, type Member } from "../bot/crew";
import { bots, profileOf, type Bot } from "../bot/store";
import { Face, age, go, line, openBud, page, accentAction, pathFor, counted, run } from "./parts";
import { questionCard, waitingCard } from "./team";
import type { Profile } from "../team";

type Filter = "All" | "Needs you" | "Resolved" | "Mentions";
// Its filter, the row chosen, and what's being written back, by row: each window's own.
const view = ui.store({ filter: "All" as Filter, selected: "", back: {} as Record<string, string>, more: false }, { window: true, shallow: true });

type Row = { id: string; at: number; bud: Bot; p: Profile; item?: Item; thread?: Member; needs: boolean };

const KIND: { [k in Item["kind"]]: [string, IconName] } = {
	handoff: ["Handoff", "users"],
	merged: ["Merged", "branch"],
	question: ["Question", "help"],
	reply: ["Reply", "message"],
	mention: ["Mention", "at"],
	webhook: ["Webhook", "webhook"],
};

export function openUpdate(item: Item, compact: boolean) {
	if (!item.read && item.kind !== "question") markRead([item.id]);
	view.filter = "All";
	view.selected = item.id;
	view.more = true;
	go(compact ? pathFor("inbox", item.id) : "inbox", "Inbox");
}

function rows(): Row[] {
	const out: Row[] = [];
	for (const i of inbox.items) {
		const b = bots.get(i.bud);
		const p = b && profileOf(b);
		if (b && p) out.push({ id: i.id, at: i.at, bud: b, p, item: i, needs: i.kind === "question" && !i.answer });
	}
	for (const b of bots.values()) {
		const p = profileOf(b);
		if (!p) continue;
		const o = own.get(b.id);
		for (const m of [...(o ? [o] : []), ...(crew.get(b.id) ?? [])].filter(needsYou))
			out.push({ id: "t:" + m.id, at: Date.parse(m.updated) || Date.now(), bud: b, p, thread: m, needs: true });
	}
	return out.sort((a, b) => Number(b.needs) - Number(a.needs) || b.at - a.at);
}

function filtered(all: Row[]): Row[] {
	switch (view.filter) {
		case "Needs you":
			return all.filter((r) => r.needs);
		case "Resolved":
			return all.filter((r) => !!r.item && resolved(r.item));
		case "Mentions":
			return all.filter((r) => r.item?.kind === "mention" || r.item?.kind === "webhook");
		default:
			return all;
	}
}

function kindOf(r: Row): [string, IconName] {
	if (r.thread) return [standing(r.thread).label, r.thread.status === "error" ? "alert" : "hand"];
	if (r.item?.answer) return ["Answered", "check"];
	return KIND[r.item!.kind];
}

function titleOf(r: Row): string {
	if (r.thread) return r.thread.id === r.bud.thread ? `${r.bud.name}'s thread waits for you` : r.thread.title;
	return r.item!.title;
}

function row(r: Row, compact: boolean, selected: boolean): Child {
	const [kind, icon] = kindOf(r);
	const unread = r.needs || (r.item && !r.item.read);
	const last = r.item?.back?.at(-1);
	const sub = last ? "You: " + last.text : r.item?.answer ? "You: " + r.item.answer : r.item?.source ? r.item.source : (r.item?.detail ?? "");
	return (
		<ui.pressable
			key={r.id}
			label={`${r.bud.name}: ${titleOf(r)}`}
			checked={selected}
			onClick={() => {
				if (r.item && !r.item.read && r.item.kind !== "question") markRead([r.item.id]);
				if (compact) go(pathFor("inbox", r.id), kind);
				else view.selected = r.id;
			}}
			style={{
				flexDirection: "row",
				gap: 12,
				padding: compact ? "14 16 14 20" : "14 16 14 20",
				borderBottom: "1px solid divider",
				position: "relative",
				hover: { backgroundColor: "hover" },
				checked: { backgroundColor: "selected" },
				active: { backgroundColor: "hover" },
			}}
		>
			{unread ? (
				<ui.box
					style={{
						position: "absolute",
						left: 7,
						top: compact ? 31 : 27,
						width: 7,
						height: 7,
						borderRadius: "full",
						backgroundColor: "amber",
					}}
				/>
			) : null}
			<Face p={r.p} b={r.bud} size={compact ? 40 : 32} still />
			<ui.column grow={1} style={{ minWidth: 0 }} gap="s1">
				<ui.row align="center" gap="s2">
					<ui.text weight={600} style={compact ? { fontSize: 16 } : undefined}>
						{r.bud.name}
					</ui.text>
					<ui.icon icon={icon} size="sm" tone="muted" />
					<ui.text size="small" tone="muted" style={line}>
						{kind}
					</ui.text>
					<ui.spacer />
					<ui.text size="small" tone="muted">
						{age(r.at)}
					</ui.text>
				</ui.row>
				<ui.text
					weight={unread ? 550 : 400}
					maxLines={2}
					style={{ color: unread ? "text" : "text2", fontSize: compact ? 16 : undefined, lineHeight: 1.4 }}
				>
					{titleOf(r)}
				</ui.text>
				{sub ? (
					<ui.text size="small" tone="muted" style={line}>
						{sub}
					</ui.text>
				) : null}
			</ui.column>
		</ui.pressable>
	);
}

/** One row, whole: a question to answer, a thread to respond in, or what a Bud said. */
function detail(r: Row | undefined, compact: boolean): Child {
	if (!r)
		return (
			<ui.column style={{ flex: 1, alignItems: "center", justifyContent: "center", gap: 8, padding: 40 }}>
				<ui.icon icon="inbox" tone="muted" />
				<ui.text tone="muted">Choose something on the left.</ui.text>
			</ui.column>
		);
	if (r.thread) return <ui.column style={{ padding: compact ? 0 : 28, maxWidth: 640 }}>{waitingCard(r.thread, r.bud, r.p, compact)}</ui.column>;
	const i = r.item!;
	const whole = i.kind === "reply" ? wholeOf(i.id) : undefined;
	if (i.kind === "question" && !i.answer)
		return <ui.column style={{ padding: compact ? 0 : 28, maxWidth: 640 }}>{questionCard(i, r.bud, r.p, compact)}</ui.column>;
	return (
		<ui.column gap="s4" style={{ padding: compact ? 0 : 28, maxWidth: 680 }}>
			<ui.row align="center" gap="s3">
				<Face p={r.p} b={r.bud} size={44} still />
				<ui.column gap="s1">
					<ui.text weight={600} style={{ fontSize: 15 }}>
						{r.bud.name}
					</ui.text>
					<ui.text size="small" tone="muted">
						{[kindOf(r)[0], i.source, age(i.at)].filter(Boolean).join(" · ")}
					</ui.text>
				</ui.column>
			</ui.row>
			{whole ? <ui.markdown text={whole.text} style={{ fontSize: compact ? 16 : undefined }} /> : null}
			{whole ? null : (
				<ui.text weight={600} selectable style={{ fontSize: compact ? 20 : 22, lineHeight: 1.3, letterSpacing: "-.015em" }}>
					{i.title}
				</ui.text>
			)}
			{i.detail && !whole ? (
				<ui.text tone="muted" selectable style={{ lineHeight: 1.5 }}>
					{i.detail}
				</ui.text>
			) : null}
			{i.answer ? (
				<ui.row align="center" gap="s2" style={{ padding: "10 12", borderRadius: "control", backgroundColor: "hover" }}>
					<ui.icon icon={i.answer === "Skipped" ? "x" : "check"} tone={i.answer === "Skipped" ? "muted" : "green"} size="sm" />
					<ui.text>{i.answer === "Skipped" ? "You skipped it" : `You answered: ${i.answer}`}</ui.text>
				</ui.row>
			) : null}
			{i.answer && resolved(i) && i.title.length + i.answer.length <= 357 && !r.bud.memories?.some((m) => m.text === i.title + " — " + i.answer) ? (
				<ui.link
					label="Remember this decision"
					onClick={() =>
						run(async () => {
							remember(r.bud, i.title + " — " + i.answer, USER);
							ui.toast("Saved to " + r.bud.name + "’s memories");
						})
					}
				/>
			) : null}
			{whole?.cut ? (
				<ui.text size="small" tone="muted">
					It goes on in its thread.
				</ui.text>
			) : null}
			{i.kind === "reply" ? writeBox(i, r.bud, compact) : null}
			{i.kind === "reply" ? null : (
				<ui.row gap="s2">{accentAction(`Open ${r.bud.name}'s thread`, () => openBud(r.bud), false, "message", compact)}</ui.row>
			)}
		</ui.column>
	);
}

/** What the user wrote back to a reply, and a box to write more: it goes to the Bud as a message of theirs. */
function writeBox(i: Item, b: Bot, compact: boolean): Child {
	const text = view.back[i.id] ?? "";
	const send = () => {
		// As it is now: what was just typed may not be drawn yet.
		const now = view.back[i.id] ?? "";
		if (!now.trim()) return;
		return run(async () => {
			await writeBack(i.id, now);
			const { [i.id]: _sent, ...rest } = view.back;
			view.back = rest;
			ui.toast(`Told ${b.name}`);
		});
	};
	return (
		<ui.column gap="s3" style={{ marginTop: 4 }}>
			{(i.back ?? []).map((x) => (
				<ui.column key={x.id} style={{ alignItems: "flex-end" }}>
					<ui.box style={{ maxWidth: "80%", padding: "9 13", borderRadius: "panel", backgroundColor: "accentSoft" }}>
						<ui.text selectable style={{ lineHeight: 1.5 }}>
							{x.text}
						</ui.text>
					</ui.box>
				</ui.column>
			))}
			<ui.field
				key={"back-" + i.id}
				multiline
				value={text}
				placeholder={`Reply to ${b.name}`}
				onChange={(v) => (view.back = { ...view.back, [i.id]: v })}
				onSubmit={send}
				style={{ height: compact ? 96 : 76 }}
			/>
			<ui.row gap="s2" align="center">
				<ui.button kind="ghost" icon="message" onClick={() => openBud(b)}>
					Open thread
				</ui.button>
				<ui.spacer />
				<ui.button kind="primary" disabled={!text.trim()} onClick={send}>
					Send
				</ui.button>
			</ui.row>
		</ui.column>
	);
}

function filters(all: Row[], compact: boolean): Child {
	const n = all.filter((r) => r.needs).length;
	// Swarm's choice of a few, its thumb sliding to the one chosen.
	return (
		<ui.row style={{ padding: compact ? "4 16 12" : "12 16", borderBottom: "1px solid divider" }}>
			<ui.segmented
				label="Show"
				grow={compact ? 1 : undefined}
				value={view.filter}
				options={(["All", "Needs you", "Resolved", "Mentions"] as Filter[]).map((f) => counted(f, f, f === "Needs you" ? n : 0))}
				onChange={(f) => (view.filter = f as Filter)}
			/>
		</ui.row>
	);
}

/** How many rows it opens with, past a screen's: the rest are asked for, so that opening it lays out what shows (SWARM-519). */
const ROWS = 14;

export function inboxPage(compact: boolean, sub?: string): Child {
	const all = rows();
	if (compact && sub) {
		const r = all.find((x) => x.id === sub);
		return page(r ? detail(r, true) : <ui.text tone="muted">That's gone from the inbox.</ui.text>, true);
	}
	const every = filtered(all);
	const list = view.more ? every : every.slice(0, ROWS);
	const older =
		every.length > list.length ? (
			<ui.row key="older" justify="center" style={{ padding: 12 }}>
				<ui.button kind="ghost" onClick={() => (view.more = true)}>
					{`Show ${every.length - list.length} older`}
				</ui.button>
			</ui.row>
		) : null;
	const empty = (
		<ui.column style={{ alignItems: "center", gap: 8, padding: 40 }}>
			<ui.icon icon="inbox" tone="muted" />
			<ui.text weight={600}>{view.filter === "All" ? "Nothing yet" : `Nothing in ${view.filter}`}</ui.text>
			<ui.text tone="muted" size="small" style={{ textAlign: "center", maxWidth: 300 }}>
				What your Buds ask and say lands here.
			</ui.text>
		</ui.column>
	);
	if (compact)
		return (
			<ui.column style={{ flex: 1, minHeight: 0 }}>
				{filters(all, true)}
				<ui.column style={{ flex: 1, minHeight: 0, overflowY: "auto" }}>
					{list.length ? list.map((r) => row(r, true, false)) : empty}
					{older}
				</ui.column>
			</ui.column>
		);
	const selected = list.find((r) => r.id === view.selected) ?? list[0];
	return (
		<ui.row style={{ flex: 1, minHeight: 0, alignItems: "stretch" }}>
			<ui.column
				style={{
					width: 420,
					flexShrink: 0,
					borderRight: "1px solid divider",
					minHeight: 0,
					media: [{ maxWidth: 900, style: { width: 320 } }],
				}}
			>
				{filters(all, false)}
				<ui.column style={{ flex: 1, minHeight: 0, overflowY: "auto" }}>
					{list.length ? list.map((r) => row(r, false, r === selected)) : empty}
					{older}
				</ui.column>
			</ui.column>
			<ui.column style={{ flex: 1, minWidth: 0, minHeight: 0, overflowY: "auto" }}>{detail(selected, false)}</ui.column>
		</ui.row>
	);
}

export function inboxHead(compact: boolean): Child {
	const unread = inbox.items.some((i) => !i.read && i.kind !== "question");
	return compact ? (
		<ui.iconButton icon="check" label="Mark all read" disabled={!unread} onClick={() => markRead("all")} />
	) : (
		<ui.button kind="ghost" icon="check" disabled={!unread} onClick={() => markRead("all")}>
			Mark all read
		</ui.button>
	);
}
