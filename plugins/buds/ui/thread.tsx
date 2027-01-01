// Buds in a thread. Beside a Bud's thread, its panel: the character in its
// mood, its plan, its crew and how work reaches it. Above its composer,
// what needs the user, only while something does; above a crew thread's,
// whose crew it's on. A mark on their rows in the thread list; and "Make
// this thread a Bud…" and "Give to a Bud" in each thread's menu.
import { call, ui, type Child, type Remove } from "swarm";
import { adopt, BotError, threadInfo, USER } from "../bot/bots";
import { openSection } from "./bud";
import { openNew, startPromote } from "./newbud";
import { botIdOf, crew, needsYou, standing, type Member } from "../bot/crew";
import { botOfThread, bots, profileOf, type Bot } from "../bot/store";
import { wakesOf, when } from "../bot/schedules";
import { standingMark, age, crewAtWork, Face, goBud, line, NAV, needCount, needsOf, openBud, threadsWorking } from "./parts";
import { lookAbout } from "./look";
import { clip } from "../bot/text";
import { granted } from "../bot/grants";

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

// Each window selects its own thread. Keep only the eight most recently
// inspected replies live across windows, without subscribing to timelines.
const inspected = ui.store(new Map<string, string>(), { shallow: true });
export function crewReply(thread: string, reply: string) {
	if (inspected.has(thread)) inspected.set(thread, reply.slice(0, 4000));
}

// A single, window-local preview. Never load a timeline for a crew row.
const preview = ui.store({ thread: "", owner: "", request: 0, reply: "", message: "", busy: false, loading: false }, { window: true });
async function inspect(b: Bot, m: Member) {
	const token = ++preview.request;
	if (preview.thread !== m.id) Object.assign(preview, { message: "", reply: "", busy: false });
	Object.assign(preview, { owner: b.id, thread: m.id, loading: true });
	const info = await threadInfo(m.id);
	if (preview.request !== token) return;
	preview.loading = false;
	if (!info || info.parent !== b.thread || info.archived) {
		preview.thread = "";
		ui.toast("This thread is no longer available on the crew.");
		return;
	}
	preview.reply = (info.lastReply ?? "").slice(0, 4000);
	inspected.delete(m.id);
	if (inspected.size >= 8) inspected.delete(inspected.keys().next().value!);
	inspected.set(m.id, preview.reply);
}

function review(b: Bot, m: Member): Child {
	const status = standing(m);
	const back = () => {
		preview.request++;
		preview.thread = "";
		preview.reply = "";
		preview.message = "";
	};
	async function send() {
		const text = preview.message.trim();
		if (!text || preview.busy || preview.thread !== m.id) return;
		const token = preview.request;
		preview.busy = true;
		try {
			const info = await threadInfo(m.id);
			if (!info || info.parent !== b.thread || info.archived) throw new Error("Thread is no longer on this crew.");
			await call("Tell", { thread: m.id, text });
			if (token === preview.request) preview.message = "";
			ui.toast("Sent to " + m.title);
		} catch (e) {
			ui.toast(e instanceof Error ? e.message : String(e));
		} finally {
			if (token === preview.request) preview.busy = false;
		}
	}
	return (
		<ui.column style={{ flex: 1, minHeight: 0, padding: 16, gap: 14 }}>
			<ui.row align="center" gap="s2">
				<ui.button kind="ghost" icon="users" onClick={back}>
					Crew
				</ui.button>
				<ui.spacer />
				<ui.iconButton label="Refresh reply" icon="refresh" disabled={preview.busy || preview.loading} onClick={() => inspect(b, m)} />
				<ui.iconButton label="Open full thread" icon="external" onClick={() => ui.openThread(m.id)} />
			</ui.row>
			<ui.text weight={600} style={{ fontSize: 18 }} maxLines={3}>
				{m.title}
			</ui.text>
			<ui.row align="center" gap="s2">
				{standingMark(status.tone)}
				<ui.text>{status.label}</ui.text>
				<ui.text tone="muted" style={line}>
					{m.branch || ""}
				</ui.text>
			</ui.row>
			<ui.column gap="s3" style={{ flex: 1, minHeight: 0, overflowY: "auto", borderTop: "1px solid divider", paddingTop: 16 }}>
				{m.error ? (
					<ui.text tone="red" maxLines={4}>
						{m.error}
					</ui.text>
				) : null}
				<ui.text size="small" tone="muted">
					Latest reply
				</ui.text>
				{preview.loading ? (
					<ui.text tone="muted">Loading…</ui.text>
				) : (
					<ui.text selectable style={{ lineHeight: 1.5 }}>
						{(inspected.get(m.id) ?? preview.reply) || "No reply yet."}
					</ui.text>
				)}
				{needsYou(m) ? (
					<ui.button kind="secondary" onClick={() => ui.openThread(m.id)}>
						Review in thread
					</ui.button>
				) : null}
			</ui.column>
			<ui.row gap="s2" align="center">
				<ui.field
					key={m.id}
					value={preview.message}
					disabled={preview.busy}
					placeholder="Message crew thread"
					onChange={(message) => (preview.message = message)}
					onSubmit={send}
					style={{ flex: 1, minWidth: 0 }}
				/>
				<ui.iconButton label="Send to crew" icon="up" disabled={preview.busy || !preview.message.trim()} onClick={send} />
			</ui.row>
		</ui.column>
	);
}

function memberRow(m: Member, compact = false, owner?: Bot): Child {
	const s = standing(m);
	const since = m.updated ? age(Date.parse(m.updated)) : "";
	const small = [s.label, m.branch, since].filter(Boolean).join(" · ");
	return (
		<ui.pressable
			key={m.id}
			label={`${m.title}: ${s.label}`}
			onClick={() => (owner ? inspect(owner, m) : ui.openThread(m.id))}
			style={{
				flexDirection: "row",
				alignItems: "flex-start",
				gap: compact ? 14 : 10,
				padding: compact ? "10 4" : "9 10",
				minHeight: compact ? 60 : 46,
				borderRadius: "button",
				hover: { backgroundColor: "hover" },
				active: { backgroundColor: "hover" },
			}}
		>
			{/* On the title's line, as a card's icon is, not between its lines. */}
			<ui.box style={{ height: compact ? 22 : 20, justifyContent: "center", flexShrink: 0 }}>{standingMark(s.tone)}</ui.box>
			<ui.column grow={1} style={{ minWidth: 0, gap: 1 }}>
				<ui.text weight={500} size={compact ? "md" : undefined} style={line}>
					{m.title}
				</ui.text>
				{small ? (
					<ui.row align="center" gap="s1" style={{ minWidth: 0 }}>
						{m.branch ? <ui.icon icon="branch" size="sm" tone="muted" /> : null}
						<ui.text size={compact ? "small" : "caption"} tone="muted" style={line}>
							{small}
						</ui.text>
					</ui.row>
				) : null}
			</ui.column>
			{compact ? <ui.icon icon="chevron-right" size="sm" tone="muted" style={{ alignSelf: "center" }} /> : null}
		</ui.pressable>
	);
}

function heading(title: string, end?: Child, compact = false): Child {
	return (
		<ui.row align="center" style={{ padding: compact ? "18 4 8" : "14 10 6" }}>
			<ui.text size={compact ? "md" : "small"} tone="muted" weight={500}>
				{title}
			</ui.text>
			<ui.spacer />
			{end}
		</ui.row>
	);
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** The Buds whose plan is open whole in their panel, this window's. */
const plans = ui.store({ open: [] as string[] }, { window: true, shallow: true });

/** How much of a plan its panel shows until it's opened: whole lines. */
const PLAN_LINES = 8;
const PLAN_CHARS = 700;

/** The first of a plan, whole lines of it, a heading only with what's under it; all of it where that's not long. */
function planStart(text: string): string {
	const lines = text.split("\n");
	const kept: string[] = [];
	let n = 0;
	let chars = 0;
	for (const l of lines) {
		if (l.trim() && (n === PLAN_LINES || (n && chars + l.length > PLAN_CHARS))) break;
		kept.push(l);
		if (l.trim()) n++;
		chars += l.length;
	}
	if (kept.length === lines.length) return text;
	while (kept.length > 1 && (!kept.at(-1)!.trim() || kept.at(-1)!.startsWith("#"))) kept.pop();
	return kept.join("\n");
}

/** Its plan (its notes: what's next, what's open, what's done), the first of it until it's opened. */
function plan(b: Bot, compact: boolean): Child {
	const text = b.notes.trim();
	const open = plans.open.includes(b.id);
	const start = planStart(text);
	const long = start !== text;
	// A heading is a line in bold here: the panel's own are smaller than Markdown's.
	const shown = (open ? text : start).replace(/^#{1,6}\s+(.+?)\s*#*$/gm, (_, h: string) => `**${h.replace(/\*\*/g, "")}**\n`);
	return (
		<ui.column
			style={{
				margin: compact ? 0 : "0 10",
				padding: compact ? "12 16" : "10 12",
				borderRadius: compact ? 16 : 10,
				backgroundColor: "hover",
				gap: 6,
			}}
		>
			{text ? (
				<ui.markdown text={shown} />
			) : (
				<ui.text size={compact ? "md" : "small"} tone="muted" style={{ lineHeight: 1.5 }}>
					No plan yet. It writes one here as it takes things on.
				</ui.text>
			)}
			{long ? (
				<ui.link
					label={open ? "Show less" : "Show all"}
					size="small"
					onClick={() => (plans.open = open ? plans.open.filter((x) => x !== b.id) : [...plans.open, b.id])}
					style={{ alignSelf: "flex-start" }}
				/>
			) : null}
		</ui.column>
	);
}

/** Its panel beside its thread, a sheet over it on a phone: who it is, its plan, its crew, and how work reaches it. Its rules, which seldom change, are its page's. */
function budPanel(b: Bot, compact: boolean): Child {
	const p = profileOf(b);
	if (!p) return null;
	const list = (crew.get(b.id) ?? []).filter((m) => !m.archived);
	const selected = preview.owner === b.id && list.find((m) => m.id === preview.thread);
	if (selected && !compact) return review(b, selected);
	const working = list.filter((m) => standing(m).tone === "accent").length;
	const done = list.filter((m) => !needsYou(m) && standing(m).tone !== "accent").length;
	const ws = wakesOf(b.id).filter((w) => !w.paused);
	const made = new Date(b.created);
	const about = lookAbout(b);
	const owns = [about ? "Owns " + about.charAt(0).toLowerCase() + about.slice(1) : "", `since ${MONTHS[made.getMonth()]} ${made.getDate()}`]
		.filter(Boolean)
		.join(" · ");
	const way = (icon: "at" | "calendar" | "webhook", text: string, value?: string, key?: string) => (
		<ui.row key={key ?? text} gap="s3" align="center" style={{ padding: compact ? "10 4" : "7 10", minHeight: compact ? 48 : 0 }}>
			<ui.icon icon={icon} size={compact ? "md" : "sm"} tone="muted" />
			<ui.text size={compact ? "md" : "small"} style={{ ...line, flexGrow: 1 }}>
				{text}
			</ui.text>
			{value ? (
				<ui.text size={compact ? "md" : "small"} tone="muted" style={{ flexShrink: 0 }}>
					{value}
				</ui.text>
			) : null}
		</ui.row>
	);
	const ways = (
		<ui.column style={{ gap: 2 }}>
			{b.outside
				? way("at", `@${b.name.toLowerCase()} in Flux and Ember`)
				: way("at", `@${b.name.toLowerCase()} in threads`, granted.mentions ? undefined : "Needs mentions")}
			{ws.map((w) => way("calendar", when(w), clip(w.task, 24), w.id))}
			{b.hookKey && !compact ? way("webhook", "Webhook", granted.http ? "On" : "Needs HTTP") : null}
		</ui.column>
	);
	if (compact) {
		const counts = [list.length ? `${done} of ${list.length} done` : "No crew at work", working ? threadsWorking(working) : ""]
			.filter(Boolean)
			.join(" · ");
		return (
			<ui.column style={{ padding: "4 16 24", gap: 0 }}>
				<ui.row align="center" gap="s4" style={{ padding: "4 4 12" }}>
					<Face p={p} b={b} size={56} />
					<ui.column grow={1} style={{ minWidth: 0, gap: 2 }}>
						<ui.text weight={600} style={{ fontSize: 18, ...line }}>
							{b.name}
						</ui.text>
						<ui.text size="md" tone="muted" style={line}>
							{counts}
						</ui.text>
					</ui.column>
				</ui.row>
				{heading("Plan", <ui.link label="Rules and notes" onClick={() => goBud(b.id, b.name)} />, true)}
				{plan(b, true)}
				{heading("Crew", undefined, true)}
				{list.length ? (
					list.map((m) => memberRow(m, true))
				) : (
					<ui.text size="md" tone="muted" style={{ padding: "8 4" }}>
						It starts threads as it takes things on.
					</ui.text>
				)}
				{heading("Ways in", undefined, true)}
				{ways}
			</ui.column>
		);
	}
	return (
		<ui.scroll style={{ flexGrow: 1 }}>
			<ui.column style={{ paddingBottom: 16 }}>
				<ui.column style={{ alignItems: "center", gap: 6, padding: "22 20 18", borderBottom: "1px solid divider" }}>
					<Face p={p} b={b} size={88} />
					<ui.text weight={600} style={{ fontSize: 17, marginTop: 4 }}>
						{b.name}
					</ui.text>
					<ui.text size="small" tone="muted" style={{ textAlign: "center" }} maxLines={2}>
						{b.role || owns}
					</ui.text>
					<ui.row align="center" gap="s2" style={{ marginTop: 6 }}>
						<ui.button kind="secondary" size="sm" icon="settings" onClick={() => openSection(b, "Settings")}>
							Settings
						</ui.button>
						<ui.button kind="secondary" size="sm" icon="plus" onClick={() => openNew(false)}>
							New Bud
						</ui.button>
					</ui.row>
				</ui.column>
				<ui.column style={{ padding: "0 6" }}>
					{heading("Crew", list.length ? <ui.text size="small" tone="muted">{`${done} of ${list.length} done`}</ui.text> : null)}
					{list.length ? (
						list.map((m) => memberRow(m, false, b))
					) : (
						<ui.text size="small" tone="muted" style={{ padding: "0 10" }}>
							No crew at work. It starts threads as it takes things on.
						</ui.text>
					)}
					{heading("Schedule", <ui.link label="Manage" size="small" onClick={() => openSection(b, "Schedule")} />)}
					{ws.length ? (
						ws.map((w) => way("calendar", when(w), clip(w.task, 24), w.id))
					) : (
						<ui.text size="small" tone="muted" style={{ padding: "0 10" }}>
							No scheduled runs
						</ui.text>
					)}
					{heading("Plan", <ui.link label="Rules and notes" onClick={() => openSection(b, "Drive")} size="small" />)}
					{plan(b, false)}
					{heading("Memory")}
					{(["rules", "crewRules", "notes"] as const).map((f, i) => (
						<ui.pressable
							key={f}
							label={["Rules", "Crew rules", "Notes"][i]}
							onClick={() => openSection(b, f)}
							style={{
								flexDirection: "row",
								alignItems: "center",
								gap: 10,
								padding: "10 10",
								borderRadius: "button",
								hover: { backgroundColor: "hover" },
							}}
						>
							<ui.icon icon={f === "rules" ? "file-text" : f === "crewRules" ? "users" : "brain"} size="sm" tone="muted" />
							<ui.text>{["Rules", "Crew rules", "Notes"][i]}</ui.text>
							<ui.spacer />
							<ui.icon icon="chevron-right" size="sm" tone="muted" />
						</ui.pressable>
					))}
				</ui.column>
			</ui.column>
		</ui.scroll>
	);
}

/** Its crew and plan, short, under the row above the composer. */
function details(b: Bot, compact: boolean): Child {
	const list = (crew.get(b.id) ?? []).filter((m) => !m.archived);
	return (
		<ui.column style={{ gap: 2, paddingBottom: 6 }}>
			{list.length ? (
				list.slice(0, 6).map((m) => memberRow(m))
			) : (
				<ui.text size="small" tone="muted" style={{ padding: "6 10" }}>
					No crew at work. It starts threads as it takes things on.
				</ui.text>
			)}
			{b.notes.trim() ? (
				<ui.text size="small" tone="muted" maxLines={3} style={{ padding: "6 10", lineHeight: 1.5 }}>
					{b.notes.trim()}
				</ui.text>
			) : null}
			<ui.row style={{ padding: "4 6" }}>
				<ui.button kind="ghost" size="sm" icon="arrow-right" onClick={() => goBud(b.id, b.name)}>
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
		summary: ({ thread, args }): Child => {
			const b = botOfThread(thread);
			if (b) {
				// Its questions are in its thread, and its header says how it
				// stands: here, only its crew's threads that need the user, and
				// on a phone what its crew is at.
				const count = needsOf(b).threads.filter((m) => m.id !== thread).length;
				if (count) {
					const words = count === 1 ? "Its crew needs you" : `${count} crew threads need you`;
					return (
						<ui.pressable
							label={words}
							onClick={() => void ui.showPanel(thread, "bud")}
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
				// Its crew at work, by name, each opening its thread, as Capy's live line.
				const at = crewAtWork(b);
				if (!at.length) return null;
				const shown = at.slice(0, args?.compact === "1" ? 1 : 3);
				return (
					<ui.row align="center" gap="s2" style={{ minWidth: 0, height: 24 }}>
						{standingMark("accent")}
						<ui.text tone="muted" style={{ flexShrink: 0 }}>
							Crew
						</ui.text>
						{shown.map((m, i) => (
							<ui.row key={m.id} align="center" gap="s2" style={{ minWidth: 0, flexShrink: 1 }}>
								{i ? (
									<ui.text tone="muted" style={{ flexShrink: 0 }}>
										·
									</ui.text>
								) : null}
								<ui.link label={m.title} onClick={() => ui.openThread(m.id)} style={line} />
							</ui.row>
						))}
						{at.length > shown.length ? <ui.text tone="muted" style={{ flexShrink: 0 }}>{`and ${at.length - shown.length} more`}</ui.text> : null}
					</ui.row>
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
					{p ? <Face p={p} b={boss} size={18} still /> : null}
					<ui.text weight={500} style={line}>
						{boss.name}
					</ui.text>
				</ui.row>
			);
		},

		// Open, below the row: its crew and rules, as its panel has them; a phone, which has no side panels, sees them here.
		// A Bud's own thread's row (its crew at work) opens on its crew too, not on nothing.
		details: ({ thread, args }) => {
			const b = botOfThread(thread) ?? bossOf(thread);
			return b ? details(b, args?.compact === "1") : null;
		},
		action: ({ thread }) => {
			const own = botOfThread(thread);
			const b = own ?? bossOf(thread);
			if (!b) return null;
			return own ? null : <ui.iconButton icon="arrow-right" label={`Open ${b.name}`} onClick={() => openBud(b)} />;
		},
	});

	ui.panel({
		id: "bud",
		title: "Bud",
		icon: "bot",
		render: ({ thread, args }) => {
			const compact = args?.compact === "1";
			const b = botOfThread(thread);
			if (b) return budPanel(b, compact);
			const boss = bossOf(thread);
			if (boss) return budPanel(boss, compact);
			return (
				<ui.column style={{ padding: 24, gap: 8, alignItems: "center" }}>
					<ui.icon icon="bot" tone="muted" />
					<ui.text weight={600}>Not a Bud's thread</ui.text>
					<ui.text size="small" tone="muted" style={{ textAlign: "center" }}>
						A Bud keeps an area of your work and runs threads of its own for it. Make this thread one from its menu, or give it to a Bud's crew.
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
