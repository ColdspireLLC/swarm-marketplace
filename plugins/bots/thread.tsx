// Bots in a thread: above a bot's composer, how many of its threads need
// the user, only while some do (the rest is in its Crew panel); above a
// crew thread's, whose crew it's on; a Crew
// tab beside a bot's thread, as Capy opens the crew beside the Captain's
// chat; a mark on its thread's row in the sidebar, where the list shows it, and its crew's;
// and "Make this thread a bot…" and "Give to a bot" in each thread's menu.
import { ui, type Child, type Remove } from "swarm";
import { adopt, BotError, threadInfo, USER } from "./bots";
import { botIdOf, crew, needsYou, own } from "./crew";
import { fillThread, openForm } from "./form";
import { needCount } from "./page";
import { BotAvatar, cardStyle, empty, heading, line, memberRow, moodOf, NAV, needsWords, setPhone, soft, stageWash, tagOf } from "./parts";
import { tint } from "./avatar";
import { botOfThread, bots, type Bot } from "./store";

/** The bot whose crew a thread is on, as we follow it. */
function bossOf(thread: string): Bot | undefined {
	const id = botIdOf(thread);
	const b = id ? bots.get(id) : undefined;
	return b && b.thread !== thread ? b : undefined;
}

/** The threads given a badge, so one no longer a bot's loses it. */
const marked = new Set<string>();

/** A mark on each bot's thread's row (where the list has it: Bots' section takes its place in Swarm's), and on its crew's naming it. */
export function syncBadges() {
	const now = new Map<string, { text?: string; icon?: never; tone?: "amber" | "muted"; tooltip: string }>();
	for (const b of bots.values()) {
		const n = needCount(b);
		now.set(b.thread, { icon: "robot" as never, tone: n ? "amber" : "muted", tooltip: n ? `${b.name}, a bot: ${n === 1 ? "something needs you" : `${n} things need you`}` : `${b.name}, a bot` });
		for (const m of crew.get(b.id) ?? []) if (!m.archived) now.set(m.id, { icon: "users" as never, tone: "muted", tooltip: `On ${b.name}'s crew` });
	}
	for (const t of marked) if (!now.has(t)) (ui.badge(t, null), ui.threadMenuState(t, "give", null), marked.delete(t));
	// A bot's own thread can't be on a crew.
	for (const b of bots.values()) ui.threadMenuState(b.thread, "give", { hidden: true });
	for (const [t, badge] of now) (ui.badge(t, badge), marked.add(t));
}

function crewPanel(b: Bot): Child {
	const list = crew.get(b.id) ?? [];
	const open = list.filter((m) => !m.archived);
	const need = open.filter(needsYou);
	const working = open.filter((m) => !needsYou(m) && tagOf(m).tone === "accent");
	const ready = open.filter((m) => !needsYou(m) && tagOf(m).tone === "green");
	const rest = open.filter((m) => !need.includes(m) && !working.includes(m) && !ready.includes(m));
	const group = (name: string, ms: typeof open) =>
		ms.length ? (
			<ui.box key={name} style={{ gap: 6 }}>
				{heading(name)}
				<ui.box style={cardStyle()}>{ms.map((m, i) => memberRow(m, i > 0))}</ui.box>
			</ui.box>
		) : null;
	return (
		<ui.scroll style={{ flexGrow: 1 }}>
			<ui.box style={{ padding: 12, gap: 16 }}>
				<ui.pressable label={`Open ${b.name}'s page`} href={`swarm://plugin/${NAV}/b/${b.id}`} style={{ flexDirection: "row", gap: 12, alignItems: "center", padding: "10 12", borderRadius: 14, backgroundImage: stageWash(tint(b.avatar)), hover: { opacity: 0.92 } }}>
					<BotAvatar avatar={b.avatar} size={44} mood={moodOf(b)} hold={"b:" + b.id} bare />
					<ui.box style={{ flexGrow: 1, flexShrink: 1, minWidth: 0, gap: 2 }}>
						<ui.text style={{ fontWeight: 600, ...line }}>{b.name}</ui.text>
						{b.role ? <ui.text style={{ ...soft, ...line }}>{b.role}</ui.text> : null}
					</ui.box>
					<ui.icon icon="arrow-right" style={{ width: 14, height: 14, color: "text2" }} />
				</ui.pressable>
				{open.length ? null : <ui.box style={cardStyle()}>{empty("users", "No crew yet", "Ask it for something and it starts threads for it.")}</ui.box>}
				{group("Needs you", need)}
				{group("At work", working)}
				{group("To merge", ready)}
				{group("Idle", rest)}
				<ui.box style={{ gap: 6 }}>
					{heading("Notes")}
					<ui.box style={{ borderLeft: "2px solid border", paddingLeft: 10 }}>{b.notes.trim() ? <ui.markdown>{b.notes}</ui.markdown> : <ui.text style={{ ...soft, color: "text3" }}>Nothing yet: it keeps its plan here.</ui.text>}</ui.box>
				</ui.box>
			</ui.box>
		</ui.scroll>
	);
}

let giveMenu: Remove | undefined;
let giveKey = "";
/** "Give to a bot", its choices the bots there are: made again as their names or faces change. */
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
		title: "Give to a bot",
		icon: "users",
		group: "bots",
		choices: all.map((b) => ({ id: b.id, title: b.name, icon: "robot" as const })),
		run: async ({ thread, value }) => {
			const b = value ? bots.get(value) : undefined;
			if (!thread || !b) return;
			try {
				await adopt(b, thread, USER);
				ui.toast(`On ${b.name}'s crew now`);
			} catch (e) {
				ui.toast(e instanceof BotError ? e.message : String(e));
			}
		},
	});
}

export function registerThread() {
	ui.context({
		id: "bot",
		title: "Bot",
		icon: "robot",
		group: "bots",
		summary: ({ thread }): Child => {
			const b = botOfThread(thread);
			if (b) {
				// Only what needs the user, and only while something does: its crew is a click away, in the Crew panel.
				const n = needCount(b) - (own.get(b.id) && needsYou(own.get(b.id)!) ? 1 : 0);
				if (!n) return null;
				return (
					<ui.pressable label={`${needsWords(n)}: show ${b.name}'s crew`} onClick={() => void ui.showPanel(thread, "crew")} style={{ flexDirection: "row", gap: 5, alignItems: "center", height: 22, padding: "0 9 0 8", borderRadius: 11, backgroundColor: "amberSoft", hover: { opacity: 0.85 } }}>
						<ui.icon icon="users" style={{ width: 11, height: 11, color: "amber" }} />
						<ui.text style={{ fontSize: "caption", fontWeight: 600, color: "amber", whiteSpace: "nowrap" }}>{needsWords(n)}</ui.text>
					</ui.pressable>
				);
			}
			const boss = bossOf(thread);
			if (!boss) return null;
			return (
				<ui.box label={`On ${boss.name}'s crew`} style={{ flexDirection: "row", gap: 6, alignItems: "center", minWidth: 0 }}>
					<ui.text style={{ color: "text2", flexShrink: 0 }}>On the crew of</ui.text>
					<BotAvatar avatar={boss.avatar} size={16} />
					<ui.text style={{ fontWeight: 500, ...line }}>{boss.name}</ui.text>
				</ui.box>
			);
		},
		badge: ({ thread, args }) => {
			setPhone(args);
			const b = botOfThread(thread);
			return b && (crew.get(b.id) ?? []).some((m) => tagOf(m).tone === "accent") ? <ui.box label="Crew at work" style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: "accent", animation: { name: "pulse" } }} /> : null;
		},
		action: ({ thread }) => {
			const b = botOfThread(thread) ?? bossOf(thread);
			return b ? <ui.iconButton icon={botOfThread(thread) ? "users" : "arrow-right"} label={botOfThread(thread) ? "Show its crew" : `Open ${b.name}`} href={botOfThread(thread) ? undefined : `swarm://thread/${b.thread}`} onClick={botOfThread(thread) ? () => void ui.showPanel(thread, "crew") : undefined} /> : null;
		},
	});

	ui.panel({
		id: "crew",
		title: "Crew",
		icon: "users",
		render: ({ thread, args }) => {
			setPhone(args);
			const b = botOfThread(thread);
			if (b) return crewPanel(b);
			const boss = bossOf(thread);
			return empty("users", boss ? `On ${boss.name}'s crew` : "Not a bot", boss ? `${boss.name} hears what this thread says as its turns end.` : "A bot runs threads of its own for its area of a project. Make this thread one from its menu, or make one on the Bots page.");
		},
	});

	ui.threadMenu({
		id: "promote",
		title: "Make this thread a bot…",
		icon: "robot",
		group: "bots",
		run: async ({ thread }) => {
			if (!thread) return;
			if (botOfThread(thread)) return void ui.navTo(NAV, "b/" + botOfThread(thread)!.id);
			// To the page at once, while the click is the user's; the thread's name follows.
			openForm({ thread: { id: thread, title: "", project: "" } });
			const info = await threadInfo(thread);
			if (info) fillThread(info);
		},
	});
}
