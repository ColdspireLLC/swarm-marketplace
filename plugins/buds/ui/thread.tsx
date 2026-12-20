// Buds in a thread. Beside a Bud's thread, its panel: the character in its
// mood, its crew, its rules and how work reaches it. Above its composer,
// what needs the user, only while something does; above a crew thread's,
// whose crew it's on. A mark on their rows in the thread list; and "Make
// this thread a Bud…" and "Give to a Bud" in each thread's menu.
import { ui, type Child, type Remove } from "swarm";
import { adopt, BotError, threadInfo, USER } from "../bot/bots";
import { startPromote } from "./newbud";
import { botIdOf, crew, needsYou, standing, type Member } from "../bot/crew";
import { botOfThread, bots, profileOf, type Bot } from "../bot/store";
import { wakesOf, when } from "../bot/schedules";
import { Face, goBud, line, moodOf, NAV, needCount, needsOf, openBud } from "./parts";

/** The Bud whose crew a thread is on, as we follow it. */
function bossOf(thread: string): Bot | undefined {
	const id = botIdOf(thread);
	const b = id ? bots.get(id) : undefined;
	return b && b.thread !== thread ? b : undefined;
}

const marked = new Set<string>();

/** A mark on each Bud's thread's row, and on its crew's naming it. */
export function syncBadges() {
	const now = new Map<string, { icon: "bot" | "users"; tone: "amber" | "muted"; tooltip: string }>();
	for (const b of bots.values()) {
		const n = needCount(b);
		now.set(b.thread, {
			icon: "bot",
			tone: n ? "amber" : "muted",
			tooltip: n ? `${b.name}, a Bud: ${n === 1 ? "something needs you" : `${n} things need you`}` : `${b.name}, a Bud`,
		});
		for (const m of crew.get(b.id) ?? []) if (!m.archived) now.set(m.id, { icon: "users", tone: "muted", tooltip: `On ${b.name}'s crew` });
	}
	for (const t of marked)
		if (!now.has(t)) {
			ui.badge(t, null);
			ui.threadMenuState(t, "give", null);
			ui.threadMenuState(t, "promote", null);
			marked.delete(t);
		}
	// A Bud's own thread is a Bud already, and can't be on a crew.
	for (const b of bots.values()) {
		ui.threadMenuState(b.thread, "give", { hidden: true });
		ui.threadMenuState(b.thread, "promote", { hidden: true });
	}
	for (const [t, badge] of now) {
		ui.badge(t, badge);
		marked.add(t);
	}
}

function memberRow(m: Member): Child {
	const s = standing(m);
	return (
		<ui.pressable
			key={m.id}
			label={`${m.title}: ${s.label}`}
			onClick={() => ui.openThread(m.id)}
			style={{
				flexDirection: "row",
				alignItems: "center",
				gap: 10,
				padding: "8 10",
				minHeight: 48,
				borderRadius: "button",
				hover: { backgroundColor: "hover" },
				active: { backgroundColor: "hover" },
			}}
		>
			<ui.box style={{ width: 18, alignItems: "center" }}>
				{s.tone === "accent" ? (
					<ui.spinner tone="accent" style={{ width: 15, height: 15 }} />
				) : (
					<ui.icon
						icon={s.tone === "amber" ? "alert-circle" : s.tone === "red" ? "alert" : "check-circle"}
						style={{ color: s.tone === "muted" ? "text3" : s.tone }}
					/>
				)}
			</ui.box>
			<ui.column grow={1} style={{ minWidth: 0 }}>
				<ui.text weight={500} style={line}>
					{m.title}
				</ui.text>
				<ui.text size="caption" tone="muted" style={line}>
					{[m.branch, s.label].filter(Boolean).join(" · ")}
				</ui.text>
			</ui.column>
		</ui.pressable>
	);
}

function heading(title: string, end?: Child): Child {
	return (
		<ui.row align="center" style={{ padding: "14 10 6" }}>
			<ui.text size="small" tone="muted" weight={550}>
				{title}
			</ui.text>
			<ui.spacer />
			{end}
		</ui.row>
	);
}

function budPanel(b: Bot): Child {
	const p = profileOf(b);
	if (!p) return null;
	const list = (crew.get(b.id) ?? []).filter((m) => !m.archived);
	const done = list.filter((m) => !needsYou(m) && standing(m).tone !== "accent").length;
	const ws = wakesOf(b.id).filter((w) => !w.paused);
	return (
		<ui.scroll style={{ flexGrow: 1 }}>
			<ui.column style={{ paddingBottom: 16 }}>
				<ui.pressable
					label={`${b.name}'s page`}
					onClick={() => ui.navTo(NAV, "bud/" + b.id, { title: b.name })}
					style={{
						flexDirection: "column",
						alignItems: "center",
						gap: 6,
						padding: "20 16 16",
						borderBottom: "1px solid divider",
						hover: { backgroundColor: "hover" },
					}}
				>
					<Face p={p} size={84} mood={moodOf(b)} />
					<ui.text weight={600} style={{ fontSize: 17, marginTop: 4 }}>
						{b.name}
					</ui.text>
					<ui.text size="small" tone="muted" style={{ textAlign: "center" }} maxLines={2}>
						{b.role || "Bud"}
					</ui.text>
				</ui.pressable>
				<ui.column style={{ padding: "0 6" }}>
					{heading("Crew", list.length ? <ui.text size="small" tone="muted">{`${done} of ${list.length} done`}</ui.text> : null)}
					{list.length ? (
						list.map(memberRow)
					) : (
						<ui.text size="small" tone="muted" style={{ padding: "0 10" }}>
							No crew at work. It starts threads as it takes things on.
						</ui.text>
					)}
					{heading("Rules", <ui.link label="Drive" onClick={() => ui.navTo(NAV, "bud/" + b.id, { title: b.name })} size="small" />)}
					<ui.column style={{ margin: "0 4", padding: "10 12", borderRadius: "control", backgroundColor: "hover" }}>
						{b.rules.trim() ? (
							<ui.text size="small" tone="muted" maxLines={6} style={{ lineHeight: 1.5 }}>
								{b.rules.trim()}
							</ui.text>
						) : (
							<ui.text size="small" tone="muted">
								None yet. Tell it how you want things done.
							</ui.text>
						)}
					</ui.column>
					{heading("Ways in")}
					<ui.column style={{ padding: "0 10", gap: 10 }}>
						<ui.row gap="s2" align="center">
							<ui.icon icon="at" tone="muted" size="sm" />
							<ui.text size="small" style={line}>
								@{b.name}
								{b.outside ? " in threads, Flux and Ember" : " in threads"}
							</ui.text>
						</ui.row>
						{ws.map((w) => (
							<ui.row key={w.id} gap="s2" align="center">
								<ui.icon icon="calendar" tone="muted" size="sm" />
								<ui.text size="small" style={line}>
									{when(w)}
								</ui.text>
							</ui.row>
						))}
						{b.hookKey ? (
							<ui.row gap="s2" align="center">
								<ui.icon icon="webhook" tone="muted" size="sm" />
								<ui.text size="small">Webhook on</ui.text>
							</ui.row>
						) : null}
					</ui.column>
				</ui.column>
			</ui.column>
		</ui.scroll>
	);
}

/** Its crew and rules, short, under the row above the composer. */
function details(b: Bot, compact: boolean): Child {
	const list = (crew.get(b.id) ?? []).filter((m) => !m.archived);
	return (
		<ui.column style={{ gap: 2, paddingBottom: 6 }}>
			{list.length ? (
				list.slice(0, 6).map(memberRow)
			) : (
				<ui.text size="small" tone="muted" style={{ padding: "6 10" }}>
					No crew at work. It starts threads as it takes things on.
				</ui.text>
			)}
			{b.rules.trim() ? (
				<ui.text size="small" tone="muted" maxLines={3} style={{ padding: "6 10", lineHeight: 1.5 }}>
					{b.rules.trim()}
				</ui.text>
			) : null}
			<ui.row style={{ padding: "4 6" }}>
				<ui.button kind="ghost" size="sm" icon="arrow-right" onClick={() => goBud(b.id, b.name, compact)}>
					{`${b.name}'s page`}
				</ui.button>
			</ui.row>
		</ui.column>
	);
}

let giveMenu: Remove | undefined;
let giveKey = "";
/** "Give to a Bud", its choices the Buds there are: made again as their names change. */
export function syncMenus() {
	const all = [...bots.values()].sort((a, b) => a.name.localeCompare(b.name));
	const key = JSON.stringify(all.map((b) => [b.id, b.name]));
	if (key === giveKey) return;
	giveKey = key;
	giveMenu?.();
	giveMenu = undefined;
	if (!all.length) return;
	giveMenu = ui.threadMenu({
		id: "give",
		title: "Give to a Bud",
		icon: "users",
		group: "buds",
		choices: all.map((b) => ({ id: b.id, title: b.name, icon: "bot" as const })),
		run: async ({ thread, value }) => {
			const b = value ? bots.get(value) : undefined;
			if (!thread || !b) return;
			try {
				await adopt(b, thread, USER);
				ui.toast(`On ${b.name}'s crew now`);
			} catch (e) {
				ui.toast(e instanceof BotError || e instanceof Error ? e.message : String(e));
			}
		},
	});
}

export function registerThread() {
	ui.context({
		id: "bud",
		title: "Bud",
		icon: "bot",
		group: "buds",
		summary: ({ thread }): Child => {
			const b = botOfThread(thread);
			if (b) {
				const n = needsOf(b);
				const count = n.questions.length + n.threads.filter((m) => m.id !== thread).length;
				if (!count) {
					// Its crew in a word, which opens its panel: a phone's only way to it.
					const open = (crew.get(b.id) ?? []).filter((m) => !m.archived);
					const working = open.filter((m) => m.status === "running" || m.status === "starting").length;
					const words = working ? `${working} crew at work` : open.length ? `${open.length} crew` : "No crew at work";
					return (
						<ui.row align="center" gap="s1" style={{ height: 22 }}>
							{working ? <ui.box style={{ width: 6, height: 6, borderRadius: "full", backgroundColor: "accent" }} /> : null}
							<ui.text size="caption" tone="muted" style={{ whiteSpace: "nowrap" }}>
								{words}
							</ui.text>
						</ui.row>
					);
				}
				const words = n.questions.length
					? `${b.name} asked you something`
					: count === 1
						? "Its crew needs you"
						: `${count} things need you`;
				return (
					<ui.pressable
						label={words}
						onClick={() => (n.questions.length ? ui.navTo(NAV, "inbox", { title: "Inbox" }) : void ui.showPanel(thread, "bud"))}
						style={{
							flexDirection: "row",
							gap: 5,
							alignItems: "center",
							height: 22,
							padding: "0 9 0 8",
							borderRadius: "full",
							backgroundColor: "amberSoft",
							hover: { opacity: 0.85 },
						}}
					>
						<ui.icon icon="alert-circle" size="sm" style={{ color: "amber" }} />
						<ui.text size="caption" weight={600} style={{ color: "amber", whiteSpace: "nowrap" }}>
							{words}
						</ui.text>
					</ui.pressable>
				);
			}
			const boss = bossOf(thread);
			if (!boss) return null;
			const p = profileOf(boss);
			return (
				<ui.row align="center" gap="s2" style={{ minWidth: 0 }}>
					<ui.text tone="muted" style={{ flexShrink: 0 }}>
						On the crew of
					</ui.text>
					{p ? <Face p={p} size={18} mood="resting" still /> : null}
					<ui.text weight={500} style={line}>
						{boss.name}
					</ui.text>
				</ui.row>
			);
		},
		badge: ({ thread }) => {
			const b = botOfThread(thread);
			return b && (crew.get(b.id) ?? []).some((m) => !m.archived && (m.status === "running" || m.status === "starting")) ? (
				<ui.box label="Crew at work" style={{ width: 6, height: 6, borderRadius: "full", backgroundColor: "accent" }} />
			) : null;
		},
		// Open, below the row: its crew and rules, as its panel has them; a phone, which has no side panels, sees them here.
		details: ({ thread, args }) => {
			const b = botOfThread(thread) ?? bossOf(thread);
			return b ? details(b, args?.compact === "1") : null;
		},
		action: ({ thread }) => {
			const own = botOfThread(thread);
			const b = own ?? bossOf(thread);
			if (!b) return null;
			return own ? (
				<ui.iconButton icon="users" label="Show its crew" onClick={() => void ui.showPanel(thread, "bud")} />
			) : (
				<ui.iconButton icon="arrow-right" label={`Open ${b.name}`} onClick={() => openBud(b)} />
			);
		},
	});

	ui.panel({
		id: "bud",
		title: "Bud",
		icon: "bot",
		render: ({ thread }) => {
			const b = botOfThread(thread);
			if (b) return budPanel(b);
			const boss = bossOf(thread);
			if (boss) return budPanel(boss);
			return (
				<ui.column style={{ padding: 24, gap: 8, alignItems: "center" }}>
					<ui.icon icon="bot" tone="muted" />
					<ui.text weight={600}>Not a Bud's thread</ui.text>
					<ui.text size="small" tone="muted" style={{ textAlign: "center" }}>
						A Bud keeps an area of a project and runs threads of its own for it. Make this thread one from its menu, or give it to a Bud's
						crew.
					</ui.text>
				</ui.column>
			);
		},
	});

	ui.threadMenu({
		id: "promote",
		title: "Make this thread a Bud…",
		icon: "bot",
		group: "buds",
		run: async ({ thread }) => {
			if (!thread) return;
			const own = botOfThread(thread);
			if (own) return void ui.navTo(NAV, "b/" + own.id, { title: own.name });
			// To the form at once, while the click is the user's; the thread's name follows.
			startPromote(thread, "");
			ui.navTo(NAV, "promote/" + thread, { title: "Make it a Bud" });
			const info = await threadInfo(thread);
			if (info?.title) startPromote(thread, info.title);
		},
	});
}
