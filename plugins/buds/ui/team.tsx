// The Team page, Buds' home: who needs the user, answered in place, and
// each Bud as itself (its character in its mood, what it owns, what it's
// doing and its crew at work). A phone stacks it: the questions a row to
// swipe, the Buds a list.
import { stateOf } from "../bot/doing";
import { ui, type Child, type IconName } from "swarm";
import {
	standingMark,
	goBud,
	pathFor,
	crewOpen,
	needsOf,
	sectionHead,
	page,
	roster,
	statusLine,
	moodPill,
	Face,
	go,
	openBud,
	accentAction,
	run,
	line,
	age,
	card,
	crewAtWork,
	wakeWords,
	type Mood,
} from "./parts";
import { answer, dismiss, inbox, openQuestions, type Item } from "../bot/inbox";
import { standing, type Member } from "../bot/crew";
import type { Bot } from "../bot/store";
import { nextWake } from "../bot/schedules";
import { TEMPLATES, lookOf } from "../bot/templates";
import { avatar } from "../avatar";
import type { Profile } from "../team";

// A free answer being typed, by question: each window's own.
// What's typed to answer a question here, and the questions whose own answer's field is open (Other…), this window's.
const typed = ui.store({ answers: {} as Record<string, string>, own: {} as Record<string, boolean> }, { window: true, shallow: true });

function greeting(): string {
	const h = new Date().getHours();
	return h < 5 ? "Working late." : h < 12 ? "Good morning." : h < 18 ? "Good afternoon." : "Good evening.";
}

const NUMBERS = ["No", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine"];
const count = (n: number) => (n < NUMBERS.length ? NUMBERS[n]! : String(n));

function summaryLine(list: ReturnType<typeof roster>): string {
	const working = list.filter((r) => r.mood === "working").length;
	const resting = list.filter((r) => r.mood === "resting").length;
	const crew = list.reduce((n, r) => n + (r.b ? crewAtWork(r.b).length : 0), 0);
	const parts = [];
	if (working) parts.push(`${count(working)} ${working === 1 ? "is" : "are"} on it`);
	if (resting) parts.push(`${count(resting).toLowerCase()} ${resting === 1 ? "is" : "are"} resting`);
	if (crew) parts.push(`${crew} crew ${crew === 1 ? "thread" : "threads"} at work`);
	return parts.length ? parts.join(", ").replace(/^./, (c) => c.toUpperCase()) + "." : "";
}

/** A question a Bud asked, answered here: its answers as buttons, and Other… for the user's own; or a line to type. */
export function questionCard(q: Item, b: Bot, p: Profile, compact: boolean, width?: number, full = false): Child {
	const free = !q.options?.length;
	const own = free || !!typed.own[q.id];
	const draft = typed.answers[q.id] ?? "";
	const send = (text: string) =>
		run(async () => {
			await answer(q.id, text);
			const { [q.id]: _a, ...answers } = typed.answers;
			const { [q.id]: _o, ...opened } = typed.own;
			typed.answers = answers;
			typed.own = opened;
			ui.toast(`Told ${b.name}`);
		});
	const field = (
		<ui.row gap="s2" align="center">
			<ui.field
				value={draft}
				placeholder={free ? `Answer ${b.name}` : "Your own answer"}
				autoFocus={!free}
				onChange={(v) => {
					typed.answers = { ...typed.answers, [q.id]: v };
				}}
				onSubmit={(v) => (v.trim() ? send(v) : undefined)}
				style={{ flex: 1, height: compact ? 44 : 36 }}
			/>
			<ui.iconButton icon="up" label="Send" disabled={!draft.trim()} onClick={() => send(draft)} />
		</ui.row>
	);
	return (
		<ui.column key={q.id} style={{ ...card, padding: 16, gap: 10, width, flexShrink: 0, backgroundColor: "bg" }}>
			<ui.row align="center" gap="s3">
				<Face p={p} size={compact ? 36 : 40} mood="needs" still />
				<ui.text weight={600}>{b.name}</ui.text>
				<ui.text tone="muted" size="small" style={line}>
					{[b.role, age(q.at)].filter(Boolean).join(" · ")}
				</ui.text>
			</ui.row>
			<ui.text weight={600} style={{ fontSize: compact ? 17 : 15, lineHeight: 1.35 }}>
				{q.title}
			</ui.text>
			{q.detail ? (
				<ui.text tone="muted" style={{ lineHeight: 1.45 }} maxLines={full ? undefined : compact ? 3 : 4}>
					{q.detail}
				</ui.text>
			) : null}
			{free ? null : (
				<ui.box style={compact ? { flexDirection: "column", gap: 8 } : { flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
					{q.options!.map((o, i) =>
						i === 0 ? (
							<ui.box key={o}>{accentAction(o, () => send(o), false, undefined, compact)}</ui.box>
						) : (
							<ui.button key={o} kind="secondary" onClick={() => send(o)} style={compact ? { width: "100%" } : undefined}>
								{o}
							</ui.button>
						),
					)}
					{/* The user's own answer, in a field it opens below. */}
					{own ? null : (
						<ui.button
							key="own"
							kind="ghost"
							onClick={() => (typed.own = { ...typed.own, [q.id]: true })}
							style={compact ? { width: "100%" } : undefined}
						>
							Other…
						</ui.button>
					)}
				</ui.box>
			)}
			{own ? field : null}
			<ui.row gap="s1" align="center">
				<ui.button kind="ghost" size="sm" icon="message" onClick={() => openBud(b)}>
					Reply in its thread
				</ui.button>
				<ui.spacer />
				<ui.iconButton icon="x" label="Leave it" tooltip="Leave it: it goes from Needs you" onClick={() => dismiss(q.id)} />
			</ui.row>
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
				<Face p={p} size={compact ? 36 : 40} mood="needs" still />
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

function crewLines(b: Bot): Child {
	const list = crewOpen(b).slice(0, 3);
	if (!list.length) return null;
	return (
		<ui.column gap="s1">
			{list.map((m) => {
				const s = standing(m);
				return (
					<ui.row key={m.id} align="center" gap="s2">
						{standingMark(s.tone)}
						<ui.text size="small" tone="muted" style={{ ...line, flex: 1 }}>
							{m.title}
						</ui.text>
					</ui.row>
				);
			})}
		</ui.column>
	);
}

function metaLine(b: Bot): Child {
	const wake = nextWake(b.id);
	const text = wake ? wakeWords(wake) : b.hookKey ? "Webhook on" : b.outside ? `@${b.name} in Flux and Ember` : "";
	if (!text) return null;
	return (
		<ui.row align="center" gap="s2" style={{ borderTop: "1px solid divider", paddingTop: 10, marginTop: "auto" }}>
			<ui.icon icon={wake ? "calendar" : b.hookKey ? "webhook" : "at"} size="sm" tone="muted" />
			<ui.text size="small" tone="muted" style={line}>
				{text}
			</ui.text>
		</ui.row>
	);
}

function budCard(p: Profile, b: Bot | undefined, mood: Mood, lightweight: boolean): Child {
	const s = statusLine(b, p, false);
	return (
		<ui.pressable
			key={String(p.id)}
			label={`${p.name}: ${s.text}`}
			onClick={() => go("bud/" + p.id, p.name)}
			style={{
				flexDirection: "column",
				alignItems: "stretch",
				borderRadius: "card",
				backgroundColor: "hover",
				padding: 16,
				gap: 12,
				minHeight: 196,
				hover: { backgroundColor: "selected" },
				transition: { duration: 120, colors: true },
			}}
		>
			<ui.row align="center" gap="s3" style={{ width: "100%" }}>
				<Face p={p} size={52} mood={mood} lightweight={lightweight} state={b ? stateOf(b) : undefined} />
				<ui.column grow={1} style={{ minWidth: 0 }} gap="s1">
					<ui.text weight={600} style={{ fontSize: 15, ...line }}>
						{p.name}
					</ui.text>
					<ui.text size="small" tone="muted" style={line}>
						{p.role ? String(p.role) : b ? "" : "Not started"}
					</ui.text>
				</ui.column>
				{moodPill(mood, b)}
			</ui.row>
			<ui.text maxLines={2} style={{ lineHeight: 1.45, color: mood === "resting" || mood === "new" ? "text2" : "text" }}>
				{b ? (s.tone === "muted" && b.area ? b.area : s.text) : "Give it an area to own and it starts its own thread."}
			</ui.text>
			{b ? (
				crewOpen(b).length ? (
					crewLines(b)
				) : (
					metaLine(b)
				)
			) : (
				<ui.row style={{ marginTop: "auto" }}>
					{accentAction("Start " + p.name, () => go("start/" + p.id, "Start " + p.name), false, "play")}
				</ui.row>
			)}
		</ui.pressable>
	);
}

function budRow(p: Profile, b: Bot | undefined, mood: Mood, lightweight: boolean): Child {
	const s = statusLine(b, p, false);
	return (
		<ui.pressable
			key={String(p.id)}
			label={`${p.name}: ${s.text}`}
			onClick={() => (b?.thread ? openBud(b) : goBud(String(p.id), p.name, true))}
			style={{
				flexDirection: "row",
				alignItems: "center",
				gap: 14,
				minHeight: 68,
				padding: "10 4",
				borderRadius: "button",
				active: { backgroundColor: "hover" },
			}}
		>
			<ui.box style={{ position: "relative" }}>
				<Face
					p={p}
					size={48}
					mood={mood}
					lightweight={lightweight}
					state={b ? stateOf(b) : undefined}
					still={mood === "resting" || mood === "new"}
				/>
			</ui.box>
			<ui.column grow={1} style={{ minWidth: 0 }} gap="s1">
				<ui.row align="center" gap="s2">
					<ui.text weight={600} style={{ fontSize: 17 }}>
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
			<ui.column gap="s2" style={{ alignItems: compact ? "flex-start" : "center", maxWidth: 560 }}>
				<ui.text weight={600} style={{ fontSize: compact ? 24 : 28, letterSpacing: "-.02em", textAlign: compact ? "left" : "center" }}>
					Give an area to a Bud
				</ui.text>
				<ui.text tone="muted" style={{ textAlign: compact ? "left" : "center", lineHeight: 1.5 }}>
					A Bud keeps one area of your work from now on: it runs threads of its own for the work, remembers how you like things done, and
					asks only when it needs you.
				</ui.text>
			</ui.column>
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
						onClick={() => go("new/" + t.id, "New Bud")}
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
			<ui.row style={{ justifyContent: compact ? "stretch" : "center" }}>
				{accentAction("New Bud", () => go("new", "New Bud"), false, "plus", compact)}
			</ui.row>
		</ui.column>
	);
}

/** A phone has no sidebar: the Inbox, the schedules and the team's memory are a row of links over the page. */
function places(): Child {
	const unread = inbox.items.filter((i) => !i.read).length;
	const asks = openQuestions().length;
	const n = asks || unread;
	const link = (title: string, icon: IconName, view: string, badge = 0) => (
		<ui.pressable
			key={view}
			label={title}
			onClick={() => go(pathFor(view, undefined, true), title)}
			style={{
				flex: 1,
				minWidth: 0,
				flexDirection: "row",
				alignItems: "center",
				justifyContent: "center",
				gap: 6,
				height: 44,
				padding: "0 8",
				borderRadius: "button",
				borderWidth: 1,
				borderColor: "border",
				active: { backgroundColor: "hover" },
			}}
		>
			<ui.text weight={500} style={line}>
				{title}
			</ui.text>
			{badge ? (
				<ui.box
					style={{
						minWidth: 18,
						height: 18,
						borderRadius: "full",
						backgroundColor: "amber",
						alignItems: "center",
						justifyContent: "center",
						padding: "0 5",
					}}
				>
					<ui.text size="caption" weight={600} style={{ color: "bg" }}>
						{String(badge)}
					</ui.text>
				</ui.box>
			) : null}
		</ui.pressable>
	);
	return (
		<ui.row gap="s2">
			{link("Inbox", "inbox", "inbox", n)}
			{link("Schedules", "calendar", "schedules")}
			{link("Memory", "book", "memory")}
		</ui.row>
	);
}

export function team(compact: boolean): Child {
	const list = roster();
	if (!list.length) return page(welcome(compact), compact, 820);
	// Full motion graphs for every card can exceed the window's 1 MB
	// recording limit. Large rosters use the thread badges' native keyframes.
	const lightweight = list.length > 8;
	const many = needsCount() > 1;
	const needs = needsCards(compact, compact && many ? 300 : undefined);
	const title = needs.length
		? `${greeting()} ${needs.length === 1 ? "One thing needs you." : `${count(needs.length)} things need you.`}`
		: `${greeting()} Nothing needs you.`;
	return page(
		<>
			{compact ? places() : null}
			{compact ? null : (
				<ui.column gap="s1">
					<ui.text weight={600} style={{ fontSize: 26, letterSpacing: "-.02em" }}>
						{title}
					</ui.text>
					<ui.text tone="muted">{summaryLine(list)}</ui.text>
				</ui.column>
			)}
			{needs.length ? (
				<ui.column gap="s3">
					{sectionHead("Needs you", needs.length)}
					{compact && many ? (
						<ui.row gap="s3" style={{ overflowX: "auto", scrollSnapType: "x mandatory", margin: "0 -16", padding: "0 16 4" }}>
							{needs}
						</ui.row>
					) : (
						<ui.box
							style={{
								display: "grid",
								gridTemplateColumns: "repeat(2, 1fr)",
								gap: 12,
								media: [{ maxWidth: 760, style: { gridTemplateColumns: "1fr" } }],
							}}
						>
							{needs}
						</ui.box>
					)}
				</ui.column>
			) : null}
			{compact ? (
				(["needs", "working", "gone", "resting", "new"] as Mood[]).map((m) => {
					const rows = list.filter((r) => r.mood === m);
					if (!rows.length) return null;
					return (
						<ui.column key={m} gap="s1">
							<ui.text tone="muted" size="small" weight={550}>
								{m === "needs"
									? "Waiting on you"
									: m === "working"
										? "Working"
										: m === "gone"
											? "Thread gone"
											: m === "resting"
												? "Resting"
												: "Not started"}
							</ui.text>
							{rows.map((r) => budRow(r.p, r.b, r.mood, lightweight))}
						</ui.column>
					);
				})
			) : (
				<ui.column gap="s3">
					{sectionHead("Your Buds", list.length)}
					<ui.box
						style={{
							display: "grid",
							gridTemplateColumns: "repeat(3, 1fr)",
							gap: 12,
							media: [
								{ maxWidth: 1080, style: { gridTemplateColumns: "repeat(2, 1fr)" } },
								{ maxWidth: 640, style: { gridTemplateColumns: "1fr" } },
							],
						}}
					>
						{list.map((r) => budCard(r.p, r.b, r.mood, lightweight))}
					</ui.box>
				</ui.column>
			)}
		</>,
		compact,
	);
}

/** The bar's end: New Bud. */
export function teamHead(compact: boolean): Child {
	return compact ? (
		<ui.iconButton icon="plus" label="New Bud" onClick={() => go("new", "New Bud")} />
	) : (
		<ui.row gap="s2" align="center">
			<ui.button kind="ghost" icon="inbox" onClick={() => go("inbox", "Inbox")}>
				Inbox
			</ui.button>
			<ui.button kind="primary" icon="plus" onClick={() => go("new", "New Bud")}>
				New Bud
			</ui.button>
		</ui.row>
	);
}
