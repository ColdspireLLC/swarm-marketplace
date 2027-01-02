// The Team page, Buds' home: who needs the user, answered in place, and
// what came since they looked, and each Bud as itself. One column of
// Swarm's cards, as Settings' pages; a phone swipes the questions.
import { ui, type Child } from "swarm";
import {
	goBud,
	needsOf,
	page,
	roster,
	rowLine,
	Face,
	go,
	openBud,
	accentAction,
	line,
	age,
	bar,
	card,
	more,
	quiet,
	row,
	rows,
	section,
	standingLine,
	wakeWords,
	type Mood,
} from "./parts";
import { markRead, inbox, type Item } from "../bot/inbox";
import { standing, type Member } from "../bot/crew";
import { bots, profileOf, type Bot } from "../bot/store";
import { wakes, nextRun } from "../bot/schedules";
import { TEMPLATES, lookOf } from "../bot/templates";
import { avatar } from "../avatar";
import type { Profile } from "../team";
import { budMenu, openSection } from "./bud";
import { openNew } from "./newbud";
import { openUpdate } from "./inbox";
import { questionBody } from "./question";

/** A question a Bud asked, answered here (question.tsx), under whose it is. */
export function questionCard(q: Item, b: Bot, p: Profile, compact: boolean, width?: number): Child {
	return (
		<ui.column key={q.id} style={{ ...card, padding: 16, gap: 10, width, flexShrink: 0, backgroundColor: "bg", overflow: "hidden" }}>
			<ui.row align="center" gap="s3">
				<Face p={p} b={b} size={28} still />
				<ui.text weight={600}>{b.name}</ui.text>
				<ui.text tone="muted" size="small" style={line}>
					{[b.role, age(q.at)].filter(Boolean).join(" · ")}
				</ui.text>
				<ui.spacer />
				<ui.iconButton icon="message" label={`Open ${b.name}'s thread`} onClick={() => openBud(b)} />
			</ui.row>
			{questionBody(q, b.name, compact, 16)}
		</ui.column>
	);
}

/** A thread of a Bud's that waits on the user (a permission, a question of its agent's, a plan) or failed. */
export function waitingCard(m: Member, b: Bot, p: Profile, compact: boolean, width?: number): Child {
	const s = standing(m);
	const own = m.id === b.thread;
	return (
		<ui.column key={m.id} style={{ ...card, padding: 16, gap: 10, width, flexShrink: 0, backgroundColor: "bg" }}>
			<ui.row align="center" gap="s3">
				<Face p={p} b={b} size={28} still />
				<ui.text weight={600}>{b.name}</ui.text>
				<ui.text tone="muted" size="small" style={line}>
					{own ? "its thread" : "its crew"}
				</ui.text>
			</ui.row>
			<ui.text weight={500} size={compact ? "prose" : undefined} style={{ lineHeight: 1.4 }}>
				{s.label}
				{own ? "" : ` in “${m.title}”`}
			</ui.text>
			<ui.text tone="muted">
				{m.error
					? m.error
					: m.waiting === "permission"
						? "Its agent wants to do something you haven't allowed yet."
						: m.waiting === "plan"
							? "It has a plan for you to approve."
							: "It's waiting for you in the thread."}
			</ui.text>
			<ui.row gap="s2">
				{accentAction(m.status === "error" ? "Open the thread" : "Respond", () => ui.openThread(m.id), false, "arrow-right", compact)}
			</ui.row>
		</ui.column>
	);
}

function needsCount(): number {
	let n = 0;
	for (const { b } of roster()) if (b) n += needsOf(b).questions.length + needsOf(b).threads.length;
	return n;
}

/** What needs the user across the Buds: questions first, newest first, then waiting threads. */
export function needsCards(compact: boolean, width?: number): Child[] {
	const cards: { at: number; child: Child }[] = [];
	for (const { p, b } of roster()) {
		if (!b) continue;
		const n = needsOf(b);
		for (const q of n.questions) cards.push({ at: q.at + 1e13, child: questionCard(q, b, p, compact, width) });
		for (const m of n.threads) cards.push({ at: Date.parse(m.updated) || 0, child: waitingCard(m, b, p, compact, width) });
	}
	return cards.sort((a, b) => b.at - a.at).map((c) => c.child);
}

function budRow(p: Profile, b: Bot | undefined, mood: Mood, lightweight: boolean, compact: boolean): Child {
	const s = rowLine(b, p, false);
	return row({
		title: p.name,
		label: `${p.name}: ${s.text}`,
		detail: standingLine(p.role ? String(p.role) : "", s),
		lead: (
			<Face
				p={p}
				b={b}
				size={compact ? 40 : 32}
				lightweight={lightweight}
				still={mood === "resting" || mood === "new"}
				ring={compact ? "hover" : "bg"}
			/>
		),
		end: (
			<ui.text size="small" tone="faint" style={{ flexShrink: 0 }}>
				{s.when}
			</ui.text>
		),
		onClick: () => (b?.thread ? openBud(b) : goBud(String(p.id), p.name)),
		compact,
	});
}

/** No Buds yet: what they are, and the roles to start one from. */
function welcome(compact: boolean): Child {
	return (
		<>
			<ui.column style={{ gap: 4, paddingLeft: 4 }}>
				<ui.text weight={600} size="display">
					Give an area to a Bud
				</ui.text>
				<ui.text tone="muted" style={{ lineHeight: 1.5 }}>
					A Bud keeps one area of your work: it remembers how you like it done, runs threads of its own for it, and brings you the decisions.
				</ui.text>
			</ui.column>
			{section(
				"Start from a role",
				rows(
					TEMPLATES.map((t) =>
						row({
							title: t.role,
							detail: t.blurb,
							label: `${t.name}, ${t.role}`,
							lead: <ui.box style={{ width: 36, height: 36, flexShrink: 0 }}>{avatar(lookOf(t), 36, 0, false)}</ui.box>,
							end: more(),
							onClick: () => openNew(compact, t.id),
							compact,
						}),
					),
					compact,
				),
				{ end: compact ? undefined : quiet("Blank", () => openNew(compact), "plus") },
			)}
			{compact ? accentAction("New Bud", () => openNew(compact), false, "plus", true) : null}
		</>
	);
}

/** Whose older updates are open under its latest: this window's. */
const open = ui.store({ bud: "" }, { window: true });
/** How much of what's new the page says itself; the Inbox has the rest. */
const NEWS = 5;

const atOf = (i: Item) => i.by?.at ?? i.at;

/** What a Bud said or did, as a row: what, whose, and when. */
function updateRow(i: Item, compact: boolean, end?: Child): Child {
	const b = bots.get(i.bud);
	const p = b && profileOf(b);
	if (!b || !p) return null;
	const title = i.answer ? "You: " + i.answer : i.title;
	const about = i.answer ? i.title : i.detail;
	return row({
		title,
		label: title,
		detail: (
			<ui.text size="small" tone="muted" style={line}>
				{[b.name, about].filter(Boolean).join(" · ")}
			</ui.text>
		),
		lead: <Face p={p} b={b} size={compact ? 36 : 28} still />,
		end: end ?? (
			<ui.text size="small" tone="faint" style={{ flexShrink: 0 }}>
				{age(atOf(i))}
			</ui.text>
		),
		strong: !i.read,
		onClick: () => openUpdate(i, compact),
		compact,
	});
}

/** The latest of each Bud's, the older ones of it folded under. */
function earlier(items: Item[], compact: boolean): Child[] {
	const by = new Map<string, Item[]>();
	for (const i of items) by.set(i.bud, [...(by.get(i.bud) ?? []), i]);
	return [...by.values()].flatMap((mine) => {
		const b = bots.get(mine[0]!.bud);
		const rest = mine.length - 1;
		const unfolded = open.bud === mine[0]!.bud;
		return [
			updateRow(mine[0]!, compact),
			...(unfolded ? mine.slice(1).map((i) => updateRow(i, compact)) : []),
			rest && b ? (
				<ui.pressable
					label={unfolded ? "Show less" : `${rest} more from ${b.name}`}
					onClick={() => (open.bud = unfolded ? "" : b.id)}
					style={{
						flexDirection: "row",
						alignItems: "center",
						gap: 4,
						height: compact ? 44 : 32,
						paddingLeft: compact ? 64 : 54,
						color: "text3",
						hover: { backgroundColor: "hover", color: "text2" },
					}}
				>
					<ui.text size="small">{unfolded ? "Show less" : `${rest} more from ${b.name}`}</ui.text>
					<ui.icon icon="chevron-down" style={{ width: 10, height: 10, transform: unfolded ? "rotate(180deg)" : undefined }} />
				</ui.pressable>
			) : null,
		];
	});
}

export function team(compact: boolean): Child {
	const list = roster();
	if (!list.length) return page(welcome(compact), compact);
	const n = needsCount();
	const needs = needsCards(compact, compact && n > 1 ? 300 : undefined);
	const updates = inbox.items.filter((i) => i.kind !== "question" || !!i.answer).sort((a, b) => atOf(b) - atOf(a));
	const unread = updates.filter((i) => !i.read);
	const news = unread.slice(0, NEWS);
	const past = updates.filter((i) => i.read);
	const upcoming = wakes.list
		.filter((w) => !w.paused)
		.map((w) => ({ w, at: nextRun(w) }))
		.sort((x, y) => x.at.getTime() - y.at.getTime());
	return page(
		<>
			{needs.length
				? section(
						"Needs you",
						compact && needs.length > 1 ? (
							<ui.row gap="s3" style={{ overflowX: "auto", scrollSnapType: "x mandatory" }}>
								{needs}
							</ui.row>
						) : (
							<ui.column gap="s4">{needs}</ui.column>
						),
						{ count: n },
					)
				: null}
			{news.length
				? section(
						"Since you last looked",
						rows(
							news.map((i) => updateRow(i, compact)),
							compact,
						),
						{
							count: unread.length,
							end: (
								<>
									{unread.length > NEWS ? quiet("Open Inbox", () => go("inbox", "Inbox")) : null}
									{quiet("Mark read", () => markRead(unread.map((i) => i.id)))}
								</>
							),
						},
					)
				: null}
			{section(
				"Buds",
				rows(
					list.map(({ p, b, mood }) => budRow(p, b, mood, list.length > 6, compact)),
					compact,
				),
				{ count: list.length },
			)}
			{past.length ? section("Earlier", rows(earlier(past, compact), compact), { end: quiet("Open Inbox", () => go("inbox", "Inbox")) }) : null}
			{upcoming.length
				? section(
						"Coming up",
						rows(
							upcoming.slice(0, 4).map(({ w, at }) =>
								row({
									title: w.task,
									label: w.task,
									icon: "calendar",
									detail: `${bots.get(w.bud)?.name} · ${wakeWords(at)}`,
									end: more(),
									onClick: () => {
										const b = bots.get(w.bud);
										if (b) openSection(b, "Schedule", compact);
									},
									compact,
								}),
							),
							compact,
						),
						{ end: quiet("Schedules", () => go("schedules", "Schedules")) },
					)
				: null}
		</>,
		compact,
	);
}

export function teamHead(compact: boolean): Child {
	return compact ? (
		<ui.iconButton icon="plus" label="New Bud" onClick={() => openNew(compact)} />
	) : (
		bar(
			"Team",
			false,
			quiet("New Bud", () => openNew(compact), "plus"),
		)
	);
}

// Keep the main project list usable with a large roster. The Team page
// always has the complete list, including Buds that haven't started.
export function registerRoster() {
	ui.fill("thread-list.top", {
		render: ({ args }) => {
			const all = roster();
			if (!all.length) return null;
			const phone = args.compact === "1";
			return (
				// As the list's own sections: its head's icon and name, and rows whose words start where a thread's do.
				<ui.column style={{ width: "100%", paddingBottom: 8, gap: 1 }}>
					<ui.row align="center" style={{ width: "100%", height: phone ? 40 : 28 }}>
						<ui.pressable
							label="Buds"
							onClick={() => go("team", "Team")}
							style={{
								flexDirection: "row",
								alignItems: "center",
								gap: 7,
								height: "100%",
								paddingLeft: 9,
								paddingRight: 8,
								borderRadius: "control",
								color: "text2",
								hover: { color: "text" },
							}}
						>
							<ui.icon icon="bot" style={{ width: 12, height: 12 }} />
							<ui.text size="small" weight={500}>
								Buds
							</ui.text>
						</ui.pressable>
						<ui.spacer />
						<ui.iconButton icon="plus" label="New Bud" onClick={() => openNew(phone)} />
					</ui.row>
					{all.slice(0, 5).map(({ b, p }) => {
						const status = rowLine(b, p);
						return (
							<ui.pressable
								key={String(p.id)}
								label={"Chat with " + p.name}
								onClick={() => (b ? openBud(b) : goBud(String(p.id), p.name))}
								checked={!!b && b.thread === args.selected}
								style={{
									flexDirection: "row",
									gap: phone ? 10 : 4,
									padding: phone ? "6 8" : "4 8 4 5",
									alignItems: "center",
									borderRadius: "button",
									hover: { backgroundColor: "hover" },
									checked: { backgroundColor: "raised" },
								}}
							>
								{b ? budMenu(b, phone) : null}
								<Face p={p} b={b} size={phone ? 36 : 24} still />
								<ui.column grow={1} style={{ minWidth: 0 }}>
									<ui.row align="center" gap="s2">
										<ui.text weight={500} size={phone ? "prose" : undefined} style={{ ...line, flex: 1 }}>
											{p.name}
										</ui.text>
										<ui.text size="small" tone="faint" style={{ flexShrink: 0 }}>
											{status.when}
										</ui.text>
									</ui.row>
									<ui.text size="small" tone={status.tone === "amber" || status.tone === "red" ? status.tone : "muted"} style={line}>
										{status.text}
									</ui.text>
								</ui.column>
							</ui.pressable>
						);
					})}
					{all.length > 5 ? (
						<ui.pressable
							label={`${all.length - 5} more`}
							onClick={() => go("team", "Team")}
							style={{
								flexDirection: "row",
								alignItems: "center",
								height: phone ? 40 : 26,
								paddingLeft: phone ? 54 : 33,
								borderRadius: "control",
								color: "text3",
								hover: { backgroundColor: "hover", color: "text2" },
							}}
						>
							<ui.text size="small">{`${all.length - 5} more`}</ui.text>
						</ui.pressable>
					) : null}
				</ui.column>
			);
		},
	});
}
