// The Inbox: everything the Buds told the user, newest first: questions
// (answered here), threads waiting on the user, what each said as its
// turn ended, and what reached them from outside. A desktop shows the list
// and the one chosen beside it; a phone, the list, and the one chosen as
// a page of its own.
import { ui, type Child, type IconName } from "swarm";
import { inbox, markRead, type Item } from "../bot/inbox";
import { needsYou, own, crew, standing, type Member } from "../bot/crew";
import { bots, profileOf, type Bot } from "../bot/store";
import { Face, age, go, line, openBud, page, accentAction, pathFor } from "./parts";
import { questionCard, waitingCard } from "./team";
import type { Profile } from "../team";

type Filter = "All" | "Needs you" | "Done" | "Mentions";
// Its filter and the row chosen: each window's own.
const view = ui.store({ filter: "All" as Filter, selected: "" }, { window: true });

type Row = { id: string; at: number; bud: Bot; p: Profile; item?: Item; thread?: Member; needs: boolean };

const KIND: { [k in Item["kind"]]: [string, IconName] } = {
	question: ["Question", "help"],
	reply: ["Reply", "message"],
	mention: ["Mention", "at"],
	webhook: ["Webhook", "webhook"],
};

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
		case "Done":
			return all.filter((r) => r.item?.kind === "reply" || !!r.item?.answer);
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
	const sub = r.item?.answer ? "You: " + r.item.answer : r.item?.source ? r.item.source : (r.item?.detail ?? "");
	return (
		<ui.pressable
			key={r.id}
			label={`${r.bud.name}: ${titleOf(r)}`}
			checked={selected}
			onClick={() => {
				if (r.item && !r.item.read && r.item.kind !== "question") markRead([r.item.id]);
				if (compact) go(pathFor("inbox", r.id, true), kind);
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
			<Face p={r.p} size={compact ? 40 : 32} mood={r.needs ? "needs" : "resting"} still />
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
	if (r.thread)
		return <ui.column style={{ padding: compact ? 0 : 28, maxWidth: 640 }}>{waitingCard(r.thread, r.bud, r.p, compact)}</ui.column>;
	const i = r.item!;
	if (i.kind === "question" && !i.answer)
		return (
			<ui.column style={{ padding: compact ? 0 : 28, maxWidth: 640 }}>{questionCard(i, r.bud, r.p, compact, undefined, true)}</ui.column>
		);
	return (
		<ui.column gap="s4" style={{ padding: compact ? 0 : 28, maxWidth: 680 }}>
			<ui.row align="center" gap="s3">
				<Face p={r.p} size={44} mood="resting" still />
				<ui.column gap="s1">
					<ui.text weight={600} style={{ fontSize: 15 }}>
						{r.bud.name}
					</ui.text>
					<ui.text size="small" tone="muted">
						{[kindOf(r)[0], i.source, age(i.at)].filter(Boolean).join(" · ")}
					</ui.text>
				</ui.column>
			</ui.row>
			<ui.text weight={600} selectable style={{ fontSize: compact ? 20 : 22, lineHeight: 1.3, letterSpacing: "-.015em" }}>
				{i.title}
			</ui.text>
			{i.detail ? (
				<ui.text tone="muted" selectable style={{ lineHeight: 1.5 }}>
					{i.detail}
				</ui.text>
			) : null}
			{i.answer ? (
				<ui.row align="center" gap="s2" style={{ padding: "10 12", borderRadius: "control", backgroundColor: "hover" }}>
					<ui.icon icon="check" tone="green" size="sm" />
					<ui.text>You answered: {i.answer}</ui.text>
				</ui.row>
			) : null}
			<ui.row gap="s2">{accentAction(`Open ${r.bud.name}'s thread`, () => openBud(r.bud), false, "message", compact)}</ui.row>
		</ui.column>
	);
}

function filters(all: Row[], compact: boolean): Child {
	const n = all.filter((r) => r.needs).length;
	return (
		<ui.row gap="s2" style={{ padding: compact ? "4 16 12" : "12 16", overflowX: "auto", borderBottom: "1px solid divider" }}>
			{(["All", "Needs you", "Done", "Mentions"] as Filter[]).map((f) => {
				const on = view.filter === f;
				return (
					<ui.pressable
						key={f}
						label={f}
						role="tab"
						checked={on}
						onClick={() => (view.filter = f)}
						style={{
							flexDirection: "row",
							gap: 6,
							alignItems: "center",
							height: compact ? 40 : 28,
							paddingLeft: compact ? 14 : 10,
							paddingRight: compact ? 14 : 10,
							borderRadius: "button",
							borderWidth: 1,
							borderColor: on ? "text" : "border",
							backgroundColor: on ? "text" : "transparent",
							checked: { backgroundColor: "text" },
							flexShrink: 0,
						}}
					>
						<ui.text size={compact ? "body" : "small"} weight={on ? 600 : 450} style={{ color: on ? "bg" : "text2" }}>
							{f}
						</ui.text>
						{f === "Needs you" && n ? (
							<ui.text size="small" style={{ color: on ? "bg" : "text3" }}>
								{String(n)}
							</ui.text>
						) : null}
					</ui.pressable>
				);
			})}
		</ui.row>
	);
}

export function inboxPage(compact: boolean, sub?: string): Child {
	const all = rows();
	if (compact && sub) {
		const r = all.find((x) => x.id === sub);
		return page(r ? detail(r, true) : <ui.text tone="muted">That's gone from the inbox.</ui.text>, true);
	}
	const list = filtered(all);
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
