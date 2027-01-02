// The Team page, Buds' home: who needs the user, answered in place, and
// each Bud as itself (its character in its mood, what it owns, what it's
// doing and its crew at work). A phone stacks it: the questions a row to
// swipe, the Buds a list.
import { ui, type Child } from "swarm";
import {
	goBud,
	needsOf,
	sectionHead,
	page,
	roster,
	statusLine,
	Face,
	go,
	openBud,
	accentAction,
	line,
	age,
	card,
	wakeWords,
	type Mood,
} from "./parts";
import { markRead, resolved, inbox, type Item } from "../bot/inbox";
import { standing, type Member } from "../bot/crew";
import { bots, profileOf, type Bot } from "../bot/store";
import { wakes, nextRun } from "../bot/schedules";
import { TEMPLATES, lookOf } from "../bot/templates";
import { avatar } from "../avatar";
import type { Profile } from "../team";
import { openSection } from "./bud";
import { openNew } from "./newbud";
import { openUpdate } from "./inbox";
import { questionBody } from "./question";

/** A question a Bud asked, answered here (question.tsx), under whose it is. */
export function questionCard(q: Item, b: Bot, p: Profile, compact: boolean, width?: number): Child {
	return (
		<ui.column key={q.id} style={{ ...card, padding: 16, gap: 10, width, flexShrink: 0, backgroundColor: "bg", overflow: "hidden" }}>
			<ui.row align="center" gap="s3">
				<Face p={p} b={b} size={compact ? 36 : 40} still />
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
				<Face p={p} b={b} size={compact ? 36 : 40} still />
				<ui.text weight={600}>{b.name}</ui.text>
				<ui.text tone="muted" size="small" style={line}>
					{own ? "its thread" : "its crew"}
				</ui.text>
			</ui.row>
			<ui.text weight={600} style={{ fontSize: compact ? 17 : 15, lineHeight: 1.35 }}>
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

function budRow(p: Profile, b: Bot | undefined, mood: Mood, lightweight: boolean): Child {
	const s = statusLine(b, p, false);
	return (
		<ui.pressable
			key={String(p.id)}
			label={`${p.name}: ${s.text}`}
			onClick={() => (b?.thread ? openBud(b) : goBud(String(p.id), p.name))}
			style={{
				flexDirection: "row",
				alignItems: "center",
				gap: 14,
				minHeight: 58,
				padding: "10 4",
				borderRadius: "button",
				active: { backgroundColor: "hover" },
				transition: { colors: true, duration: 120 },
				hover: { backgroundColor: "hover" },
			}}
		>
			<Face p={p} b={b} size={40} lightweight={lightweight} still={mood === "resting" || mood === "new"} ring="bg" />
			<ui.column grow={1} style={{ minWidth: 0 }} gap="s1">
				<ui.row align="center" gap="s2">
					<ui.text weight={600} style={{ fontSize: 15 }}>
						{p.name}
					</ui.text>
					{p.role ? (
						<ui.text tone="muted" size="small" style={line}>
							{String(p.role)}
						</ui.text>
					) : null}
				</ui.row>
				<ui.text style={{ ...line, color: s.tone === "amber" ? "amber" : "text2" }}>{s.text}</ui.text>
			</ui.column>
			<ui.icon icon="chevron-right" tone="muted" />
		</ui.pressable>
	);
}

/** No Buds yet: what they are, and the personas to start from. */
function welcome(compact: boolean): Child {
	return (
		<ui.column gap="s5" style={{ alignItems: compact ? "stretch" : "center", paddingTop: compact ? 8 : 40 }}>
			<ui.row align="center" justify="center">
				{[TEMPLATES[2]!, TEMPLATES[1]!, TEMPLATES[0]!].map((t, i) => {
					const size = i === 1 ? 112 : 78;
					return (
						<ui.box key={t.id} style={{ width: size, height: size }}>
							{avatar(lookOf(t), size, 0, i === 1)}
						</ui.box>
					);
				})}
			</ui.row>
			<ui.column gap="s2" style={{ alignItems: compact ? "flex-start" : "center", maxWidth: 560 }}>
				<ui.text weight={600} style={{ fontSize: compact ? 24 : 28, letterSpacing: "-.02em", textAlign: compact ? "left" : "center" }}>
					Give an area to a Bud
				</ui.text>
				<ui.text tone="muted" style={{ textAlign: compact ? "left" : "center", lineHeight: 1.5 }}>
					A Bud remembers how you work, runs its own threads and brings decisions back to you.
				</ui.text>
			</ui.column>
			<ui.row style={{ justifyContent: compact ? "stretch" : "center" }}>
				{accentAction("New Bud", () => openNew(compact), false, "plus", compact)}
			</ui.row>
			<ui.text tone="muted" weight={550}>
				Or start with a role
			</ui.text>
			<ui.box
				style={{
					display: "grid",
					gridTemplateColumns: compact ? "repeat(2, 1fr)" : "repeat(4, 1fr)",
					gap: 10,
					width: "100%",
					maxWidth: 760,
				}}
			>
				{TEMPLATES.map((t) => (
					<ui.pressable
						key={t.id}
						label={`${t.name}, ${t.role}`}
						onClick={() => openNew(compact, t.id)}
						style={{
							...card,
							flexDirection: "column",
							alignItems: "flex-start",
							padding: 14,
							gap: 8,
							hover: { backgroundColor: "hover" },
							transition: { duration: 120, colors: true },
						}}
					>
						<ui.box style={{ width: 44, height: 44 }}>{avatar(lookOf(t), 44, 0, false)}</ui.box>
						<ui.text weight={600}>{t.role}</ui.text>
						<ui.text size="small" tone="muted">
							{t.blurb}
						</ui.text>
					</ui.pressable>
				))}
			</ui.box>
		</ui.column>
	);
}

const dashboard = ui.store({ filter: "Overview", expanded: "" }, { window: true });

export function team(compact: boolean): Child {
	const list = roster();
	if (!list.length) return page(welcome(compact), compact, 820);
	const n = needsCount();
	const needs = dashboard.filter === "Resolved" ? [] : needsCards(compact, compact && n > 1 ? 300 : undefined);
	const updates = inbox.items.filter((i) => i.kind !== "question" || !!i.answer).filter((i) => dashboard.filter !== "Resolved" || resolved(i));
	const byTime = (i: Item) => i.by?.at ?? i.at;
	updates.sort((a, b) => byTime(b) - byTime(a));
	const groups = new Map<string, Item[]>();
	for (const item of updates) {
		const group = groups.get(item.bud) ?? [];
		group.push(item);
		groups.set(item.bud, group);
	}
	const unread = updates.filter((i) => !i.read);
	const summarized = dashboard.filter === "Overview" ? unread.slice(0, 3) : [];
	const recent = Array.from(groups.values())
		.map((group) => group.find((i) => !summarized.includes(i)))
		.filter((item): item is Item => !!item)
		.sort((a, b) => byTime(b) - byTime(a));
	const working = list.filter((x) => x.mood === "working");
	const decisions = list.filter(({ b }) => b && needsOf(b).questions.length).map((x) => x.p.name);
	const needsLine =
		decisions.length === 1
			? decisions[0] + " needs a decision"
			: decisions.length
				? decisions.length + " Buds need decisions"
				: n
					? n + (n === 1 ? " item needs you" : " items need you")
					: "";
	const briefing = [needsLine, working.length ? working.length + " working" : ""].filter(Boolean).join("   ·   ");
	const news = summarized.map((i) => {
		const name = bots.get(i.bud)?.name;
		if (i.kind === "handoff") return i.title + " · " + i.detail;
		if (i.kind === "merged") return name + " · " + i.title + " · " + i.detail;
		return name + " · " + i.title;
	});
	const upcoming = wakes.list
		.filter((w) => !w.paused)
		.map((w) => ({ w, at: nextRun(w) }))
		.sort((x, y) => x.at.getTime() - y.at.getTime());
	const side = (
		<ui.column style={{ gap: 8, ...(!compact ? { width: 268, flexShrink: 0, media: [{ maxWidth: 850, style: { width: "100%" as const } }] } : {}) }}>
			{sectionHead("Your Buds", list.length)}
			{list.map(({ p, b, mood }) => budRow(p, b, mood, list.length > 6))}
			{upcoming.length ? (
				<ui.column gap="s2" style={{ marginTop: 16, borderTop: "1px solid divider", paddingTop: 18 }}>
					{sectionHead("Coming up", upcoming.length, <ui.link label="Schedules" onClick={() => go("schedules", "Schedules")} />)}
					{upcoming.slice(0, 4).map(({ w, at }) => (
						<ui.pressable
							key={w.id}
							label={w.task}
							onClick={() => {
								const b = bots.get(w.bud);
								if (b) openSection(b, "Schedule");
							}}
							style={{ padding: "10 4", gap: 4, flexDirection: "column", borderRadius: "button", hover: { backgroundColor: "hover" } }}
						>
							<ui.text weight={500} maxLines={2}>
								{w.task}
							</ui.text>
							<ui.text size="small" tone="muted">
								{bots.get(w.bud)?.name} · {wakeWords(at)}
							</ui.text>
						</ui.pressable>
					))}
				</ui.column>
			) : null}
		</ui.column>
	);
	return page(
		<ui.row
			style={{
				gap: compact ? 20 : 32,
				alignItems: "stretch",
				flexDirection: compact ? "column" : "row",
				media: [{ maxWidth: 850, style: { flexDirection: "column" } }],
			}}
		>
			<ui.column style={{ flex: compact ? undefined : 1, minWidth: 0, gap: 16, media: [{ maxWidth: 850, style: { flex: "none" } }] }}>
				<ui.text weight={600} style={{ fontSize: compact ? 21 : 25, letterSpacing: "-.02em" }}>
					Team overview
				</ui.text>
				{dashboard.filter === "Overview" && briefing ? <ui.text tone="muted">{briefing}</ui.text> : null}
				<ui.segmented
					kind="tabs"
					label="Team updates"
					value={dashboard.filter}
					options={["Overview", "Needs you", "Resolved"].map((label) => ({
						label,
						value: label,
						detail: label === "Needs you" && n ? String(n) : undefined,
					}))}
					onChange={(v) => Object.assign(dashboard, { filter: v, expanded: "" })}
				/>
				{compact && needs.length > 1 ? (
					<ui.row gap="s3" style={{ overflowX: "auto", scrollSnapType: "x mandatory" }}>
						{needs}
					</ui.row>
				) : (
					needs
				)}
				{dashboard.filter === "Overview" && news.length ? (
					<ui.column gap="s3" style={{ ...card, padding: 16 }}>
						<ui.row align="center" gap="s2">
							<ui.icon icon="sparkle" size="sm" tone="accent" />
							<ui.text weight={600}>Since you last checked</ui.text>
							<ui.spacer />
							<ui.link label="Got it" onClick={() => markRead(unread.slice(0, 3).map((i) => i.id))} />
						</ui.row>
						{news.map((line, index) => (
							<ui.pressable
								key={unread[index]!.id}
								label={unread[index]!.title}
								onClick={() => openUpdate(unread[index]!, compact)}
								style={{
									gap: 10,
									padding: "6 4",
									alignItems: "center",
									borderRadius: "button",
									hover: { backgroundColor: "hover" },
									transition: { colors: true, duration: 140 },
								}}
							>
								<ui.box style={{ backgroundColor: "accent", width: 6, height: 6, borderRadius: "full", flexShrink: 0 }} />
								<ui.text maxLines={2} style={{ flex: 1, lineHeight: 1.4 }}>
									{line}
								</ui.text>
							</ui.pressable>
						))}
						{unread.length > 3 ? <ui.link label={"View all " + unread.length + " updates"} onClick={() => go("inbox", "Inbox")} /> : null}
					</ui.column>
				) : null}
				{!(dashboard.filter === "Overview" && news.length) && !needs.length && (dashboard.filter === "Needs you" || !recent.length) ? (
					<ui.text tone="muted">
						{dashboard.filter === "Resolved" ? "Answered decisions and merged work will appear here." : "Nothing needs you right now."}
					</ui.text>
				) : null}
				{dashboard.filter !== "Needs you" && recent.length ? (
					<ui.column>
						{sectionHead(
							dashboard.filter === "Resolved" ? "Decisions and merges" : "Latest by Bud",
							undefined,
							<ui.link label="Full inbox" onClick={() => go("inbox", "Inbox")} />,
						)}
						{recent.map((i) => {
							const b = bots.get(i.bud),
								p = b && profileOf(b);
							if (!b || !p) return null;
							const group = groups.get(i.bud)!.filter((x) => !summarized.includes(x));
							const open = dashboard.expanded === i.bud;
							const more = group.length - 1;
							const title = i.answer ? "You: " + i.answer : i.title;
							return (
								<ui.column key={i.bud}>
									<ui.pressable
										key={i.id}
										label={title}
										onClick={() => openUpdate(i, compact)}
										style={{
											flexDirection: "row",
											alignItems: "center",
											gap: 12,
											padding: "14 6",
											borderBottom: "1px solid divider",
											hover: { backgroundColor: "hover" },
										}}
									>
										<Face p={p} b={b} size={38} still />
										<ui.column grow={1} style={{ minWidth: 0, gap: 3 }}>
											<ui.text weight={550} maxLines={2}>
												{title}
											</ui.text>
											<ui.text size="small" tone="muted" style={line}>
												{b.name}
												{i.answer ? " · " + i.title : i.detail ? " · " + i.detail : ""}
											</ui.text>
										</ui.column>
										<ui.text size="small" tone="muted">
											{age(i.by?.at ?? i.at)}
										</ui.text>
									</ui.pressable>
									{more ? (
										<ui.column gap="s1" style={{ padding: "6 0 6 54" }}>
											<ui.link
												label={open ? "Show less" : "Show " + more + " more from " + b.name}
												onClick={() => (dashboard.expanded = open ? "" : i.bud)}
											/>
											{open
												? group.slice(1).map((event) => (
														<ui.pressable
															key={event.id}
															label={event.title}
															onClick={() => openUpdate(event, compact)}
															style={{ padding: "8 4", gap: 8, borderRadius: "button", hover: { backgroundColor: "hover" } }}
														>
															<ui.text style={{ flex: 1 }} maxLines={2}>
																{event.title}
															</ui.text>
															<ui.text size="small" tone="muted">
																{age(byTime(event))}
															</ui.text>
														</ui.pressable>
													))
												: null}
										</ui.column>
									) : null}
								</ui.column>
							);
						})}
					</ui.column>
				) : null}
			</ui.column>
			{side}
		</ui.row>,
		compact,
		1060,
	);
}
export function teamHead(compact: boolean): Child {
	return compact ? (
		<ui.iconButton icon="plus" label="New Bud" onClick={() => openNew(compact)} />
	) : (
		<ui.row gap="s2" align="center">
			<ui.button kind="ghost" icon="inbox" onClick={() => go("inbox", "Inbox")}>
				Inbox
			</ui.button>
			<ui.button kind="primary" icon="plus" onClick={() => openNew(compact)}>
				New Bud
			</ui.button>
		</ui.row>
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
				<ui.column style={{ width: "100%", padding: "4 4 10", gap: 2 }}>
					<ui.row align="center" style={{ width: "100%" }}>
						<ui.button kind="ghost" size="sm" onClick={() => go("team", "Team")}>
							Buds
						</ui.button>
						<ui.spacer />
						<ui.iconButton icon="plus" label="New Bud" onClick={() => openNew(phone)} />
					</ui.row>
					{all.slice(0, 5).map(({ b, p }) => {
						const status = statusLine(b, p);
						return (
							<ui.pressable
								key={String(p.id)}
								label={"Chat with " + p.name}
								onClick={() => (b ? openBud(b) : goBud(String(p.id), p.name))}
								style={{
									flexDirection: "row",
									gap: 8,
									padding: "7 8",
									alignItems: "center",
									backgroundColor: b && b.thread === args.selected ? "selected" : "transparent",
									borderRadius: "button",
									hover: { backgroundColor: "hover" },
								}}
							>
								<Face p={p} b={b} size={phone ? 38 : 34} still />
								<ui.column grow={1} style={{ minWidth: 0 }}>
									<ui.text weight={550} style={line}>
										{p.name}
									</ui.text>
									<ui.text size="small" style={{ ...line, color: status.tone === "amber" ? "accent" : "text2" }}>
										{status.text}
									</ui.text>
								</ui.column>
							</ui.pressable>
						);
					})}
					{all.length > 5 ? <ui.link label={"All " + all.length + " Buds"} onClick={() => go("team", "Team")} /> : null}
				</ui.column>
			);
		},
	});
}
