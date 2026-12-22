// What every page of Buds shares: where things go (go), the window's own
// choices (session), how a Bud stands (needs you, working, resting) read
// from its thread, its crew and its questions, and the small pieces the
// pages are drawn from.
import { call, ui, type Child, type Color, type IconName, type Style } from "swarm";
import { avatar } from "../avatar";
import { crew, needsYou, own, standing, watching, type Member } from "../bot/crew";
import { openQuestions, type Item } from "../bot/inbox";
import { bots, profileOf, type Bot } from "../bot/store";
import { nextWake } from "../bot/schedules";
import { STATE, STATE_NAMES, stateOf } from "../bot/doing";
import { read, type Profile } from "../team";

// Older 0.11 windows accept the same control and ignore the desktop
// tab style. Their SDK only declares the segmented variant.
export const tabStyle = (compact: boolean) => (compact ? { grow: 1 } : { kind: "tabs" as const });

export const NAV = "buds";
export const go = (path: string, title?: string, replace = false) => ui.navTo(NAV, path, { title, replace });

/**
 * A page's path for a phone or a desktop. The sidebar's rows are the
 * page's sections, which a phone opens with nothing under them, so Back
 * would leave Buds; a phone goes to the same page by another path, which
 * isn't a section, and Team stays under it. A desktop goes by the row's
 * own path, which it highlights.
 */
export const PHONE_PATHS: { [path: string]: string } = { bud: "b", inbox: "in", schedules: "sched", memory: "mem" };
export const VIEW_OF: { [alias: string]: string } = Object.fromEntries(Object.entries(PHONE_PATHS).map(([k, v]) => [v, k]));
export function pathFor(view: string, id: string | undefined, compact: boolean): string {
	const v = compact ? (PHONE_PATHS[view] ?? view) : view;
	// A Bud's row opens its thread (navItems): its page is under the row, which stays lit.
	if (view === "bud" && id && !compact) return `bud/${id}/drive`;
	return id ? `${v}/${id}` : v;
}
/** Opens a Bud's page. */
export const goBud = (id: string, name: string, compact: boolean, replace = false) => go(pathFor("bud", id, compact), name, replace);
export const sid = (p: Profile) => String(p.id);
export const options = (profiles: Profile[]) => profiles.map((p) => ({ value: sid(p), label: p.name }));

// The project a window chose, and whether its own action is under way:
// each window's own, so a project chosen on a desktop isn't the phone's.
const chosen = ui.store({ project: "", pending: false }, { window: true });
export const session = {
	projects: [] as { id: string; name: string }[],
	providers: [] as { id: string; name: string; model?: string }[],
	get project() {
		const id = chosen.project;
		return this.projects.some((p) => p.id === id) ? id : this.projects[0]?.id || "";
	},
	set project(id: string) {
		chosen.project = id;
	},
	get pending() {
		return chosen.pending;
	},
	set pending(v: boolean) {
		chosen.pending = v;
	},
};
export async function refreshDirectory() {
	const projects = await call("Projects", {}).catch(() => []);
	const providers = await call("Agents", {}).catch(() => []);
	session.projects = projects.filter((p) => !p.chats).map(({ id, name }) => ({ id, name }));
	session.providers = providers.filter((p) => !p.off).map(({ id, name, model }) => ({ id, name, model }));
	ui.update();
}
export const projectName = (id: string) => session.projects.find((p) => p.id === id)?.name ?? "";

/** A Bud's project, to choose: none first, as a Bud needs none and starts its crew where the work is. */
export const projectOptions = () => [{ value: "", label: "No project" }, ...session.projects.map((q) => ({ value: q.id, label: q.name }))];

/** Runs a user's action once at a time in this window, saying what went wrong as a toast. */
export async function run(fn: () => Promise<unknown>) {
	if (session.pending) return;
	session.pending = true;
	ui.update();
	try {
		await fn();
	} catch (e) {
		ui.toast(e instanceof Error ? e.message : String(e));
	} finally {
		session.pending = false;
		ui.update();
	}
}

// How a Bud stands.

export type Mood = "needs" | "working" | "resting" | "gone" | "new";

/** What of a Bud needs the user: its open questions, and its threads waiting on them or failed. */
export function needsOf(b: Bot): { questions: Item[]; threads: Member[] } {
	const o = own.get(b.id);
	const list = (crew.get(b.id) ?? []).filter(needsYou);
	return { questions: openQuestions(b.id), threads: o && needsYou(o) ? [o, ...list] : list };
}
export const needCount = (b: Bot) => {
	const n = needsOf(b);
	return n.questions.length + n.threads.length;
};

export function moodOf(b: Bot | undefined): Mood {
	if (!b) return "new";
	if (needCount(b)) return "needs";
	const o = own.get(b.id);
	if (o === null) return "gone";
	if (o && (o.status === "running" || o.status === "starting")) return "working";
	if (watching(b)) return "working";
	return "resting";
}


export const crewAtWork = (b: Bot) =>
	(crew.get(b.id) ?? []).filter((m) => !m.archived && (m.status === "running" || m.status === "starting"));
/** How many of a Bud's crew threads are working, in the one way every count says it: "1 thread working", "2 threads working". */
export const threadsWorking = (n: number) => `${n} ${n === 1 ? "thread" : "threads"} working`;
export const crewOpen = (b: Bot) => (crew.get(b.id) ?? []).filter((m) => !m.archived);
/** What a Bud watching (watching) waits on, in words: its crew, or, with none, the tasks its agent awaits. */
export const watchWords = (b: Bot) => (crewOpen(b).length ? "Watching its crew" : "Waiting on its tasks");

export function age(t: number) {
	const mins = Math.floor((Date.now() - t) / 60000);
	return mins < 1 ? "now" : mins < 60 ? mins + "m" : mins < 1440 ? Math.floor(mins / 60) + "h" : Math.floor(mins / 1440) + "d";
}

export function wakeWords(d: Date) {
	const now = new Date();
	const days = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
	const time = `${d.getHours()}:${String(d.getMinutes()).padStart(2, "0")}`;
	const same = d.toDateString() === now.toDateString();
	const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).toDateString() === d.toDateString();
	return `Wakes ${same ? "today" : tomorrow ? "tomorrow" : days[d.getDay()]} ${time}`;
}

/** What a Bud is up to, in a line, and its tone. */
export function statusLine(b: Bot | undefined, p?: Profile, asked = true): { text: string; tone: "amber" | "accent" | "muted" | "red" } {
	if (!b) return { text: "Not started", tone: "muted" };
	const n = needsOf(b);
	// What it asks, unless the page shows the question itself (asked false): then once is enough.
	if (n.questions.length) return { text: asked ? "Asks: " + n.questions[0]!.title : "Waiting on your answer", tone: "amber" };
	if (n.threads.length) {
		const m = n.threads[0]!;
		const what = standing(m).label;
		return { text: m.id === b.thread ? what : `${what} · ${m.title}`, tone: m.status === "error" ? "red" : "amber" };
	}
	const o = own.get(b.id);
	if (o === null) return { text: "Its thread is gone", tone: "red" };
	const working = crewAtWork(b);
	if (working.length)
		return { text: working.length === 1 ? working[0]!.title : `${threadsWorking(working.length)} · ${working[0]!.title}`, tone: "accent" };
	// Else what it's doing, in its state's words, as its face and its thread's header say it (doing.ts).
	const state = stateOf(b);
	if (o && (o.status === "running" || o.status === "starting")) return { text: STATE_NAMES[state]!, tone: "accent" };
	// Its crew's reports gathering for it, none of them at work now: it waits for them, not done.
	if (state === STATE.curious) return { text: watchWords(b), tone: "accent" };
	if (state === STATE.done || state === STATE.relieved || state === STATE.excited)
		return {
			text: state === STATE.done ? "Done" : state === STATE.relieved ? "Done, after a snag" : "Its crew's work merged",
			tone: "muted",
		};
	const wake = nextWake(b.id);
	if (wake) return { text: wakeWords(wake), tone: "muted" };
	void p;
	return { text: STATE_NAMES[state]!, tone: "muted" };
}

// Pieces.

export const line: Style = { whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" };

/** A Bud's status as a dot's colour, as its thread's header draws it: muted, the theme's faint text. */
export const TONE_COLOR = { accent: "accent", amber: "amber", red: "red", green: "green", muted: "text3" } as const;

/**
 * A Bud's character as it is now, wherever it's drawn: in what it's doing
 * (doing.ts), as its thread's header shows it; asleep with its eyes shut
 * and its "zz", at work at its laptop, waiting with its "?". A Bud not
 * started stands awake and faded.
 *
 * still draws that state as one picture with no clock (a resting row, a
 * card, a chip): what it's doing, not how it moves. lightweight keeps a
 * moving one on plain keyframes, for long lists. ring, the ground it sits
 * on, puts what it's doing as a dot on its corner, ringed in it, as a
 * phone's bar has it.
 */
export function Face(props: { p: Profile; b?: Bot; size: number; still?: boolean; lightweight?: boolean; ring?: Color }) {
	const { p, b, size, still } = props;
	const state = b ? stateOf(b) : STATE.idle;
	const dot = b && props.ring ? TONE_COLOR[lookStatus(b).tone] : undefined;
	// The dot as the phone's bar draws it on its 40: a third of the face, ringed.
	const d = Math.max(7, Math.round(size / 3));
	return (
		<ui.box style={{ width: size, height: size, flexShrink: 0, position: "relative", opacity: !b && still ? 0.62 : 1 }}>
			{avatar(p, size, state, !still, 0, undefined, false, props.lightweight || still)}
			{dot ? (
				<ui.box
					style={{
						position: "absolute",
						right: -1,
						bottom: -1,
						width: d,
						height: d,
						borderRadius: "full",
						backgroundColor: dot,
						borderWidth: size >= 40 ? 2.5 : 2,
						borderColor: props.ring,
					}}
				/>
			) : null}
		</ui.box>
	);
}

/** What a Bud's doing, as its thread's header says it, and its dot's tone. */
export function lookStatus(b: Bot, mood: Mood = moodOf(b)): { text: string; tone: "accent" | "amber" | "muted" | "red" | "green" } {
	// In its state's words, as its face shows it (doing.ts).
	const state = stateOf(b);
	const open = crewOpen(b).length;
	const left = crewAtWork(b).length;
	const crewLeft = open > 1 && left ? ` · ${left} of ${open} left` : "";
	switch (state) {
		case STATE.waiting: {
			const n = needsOf(b);
			return { text: n.questions.length ? "Needs you · a question" : "Needs you", tone: "amber" };
		}
		case STATE.error:
			return { text: mood === "gone" ? "Its thread is gone" : "Stopped on an error", tone: "red" };
		case STATE.done:
			return { text: "Done" + crewLeft, tone: "green" };
		case STATE.relieved:
			return { text: "Done, after a snag" + crewLeft, tone: "green" };
		case STATE.excited:
			return { text: "Its crew's work merged" + crewLeft, tone: "green" };
		case STATE.confused:
			return { text: "Hit a snag", tone: "amber" };
		case STATE.surprised:
			return { text: "Someone wrote to it", tone: "accent" };
		case STATE.curious:
			return { text: watchWords(b) + crewLeft, tone: "accent" };
		case STATE.idle:
		case STATE.sleeping: {
			const wake = nextWake(b.id);
			return { text: STATE_NAMES[state]! + (wake ? " · " + wakeWords(wake).toLowerCase() : ""), tone: "muted" };
		}
	}
	return { text: STATE_NAMES[state]! + crewLeft, tone: "accent" };
}

export function pill(text: string, tone: "amber" | "accent" | "muted" | "green" | "red", icon?: IconName): Child {
	const bg = tone === "amber" ? "amberSoft" : tone === "green" ? "greenSoft" : tone === "red" ? "redSoft" : "hover";
	const fg = tone === "amber" ? "amber" : tone === "green" ? "green" : tone === "red" ? "red" : "text2";
	return (
		<ui.row
			align="center"
			gap="s1"
			style={{ height: 22, paddingLeft: 8, paddingRight: 9, borderRadius: "full", backgroundColor: bg, flexShrink: 0 }}
		>
			{tone === "accent" ? (
				<ui.box style={{ width: 6, height: 6, borderRadius: "full", backgroundColor: "accent" }} />
			) : icon ? (
				<ui.icon icon={icon} size="sm" style={{ color: fg }} />
			) : null}
			<ui.text size="caption" weight={550} style={{ color: tone === "accent" ? "text" : fg, whiteSpace: "nowrap" }}>
				{text}
			</ui.text>
		</ui.row>
	);
}

export function moodPill(m: Mood, b?: Bot): Child {
	// A started Bud's, in its state's words, as its thread's header says them (doing.ts).
	if (b && m !== "needs" && m !== "gone") {
		const s = stateOf(b);
		if (s === STATE.done || s === STATE.relieved || s === STATE.excited) return pill("Done", "green", "check");
		if (s === STATE.curious) return pill(watchWords(b), "accent");
		if (s === STATE.sleeping || s === STATE.idle) return pill(STATE_NAMES[s]!, "muted", "moon");
		if (s === STATE.error) return pill("Error", "red", "alert");
		if (s === STATE.waiting) return pill("Needs you", "amber");
		return pill(STATE_NAMES[s]!, "accent");
	}
	return m === "needs"
		? pill("Needs you", "amber")
		: m === "working"
			? pill("Working", "accent")
			: m === "gone"
				? pill("Thread gone", "red")
				: m === "new"
					? pill("Not started", "muted", "play")
					: pill("Resting", "muted", "moon");
}

/** A section's heading: its title in small, muted text, a count, and what sits at its end. */
export function sectionHead(title: string, count?: number, end?: Child): Child {
	return (
		<ui.row align="center" gap="s2" style={{ minHeight: 24 }}>
			<ui.text weight={600}>{title}</ui.text>
			{count ? (
				<ui.text tone="muted" size="small">
					{String(count)}
				</ui.text>
			) : null}
			<ui.spacer />
			{end}
		</ui.row>
	);
}

/** The page's frame: a column that scrolls, centred to width on a desktop, the window's width on a phone. */
export function page(content: Child, compact: boolean, width = 1040): Child {
	return (
		<ui.column style={{ flex: 1, minHeight: 0, overflowY: "auto", alignItems: "center", padding: compact ? "12 16 28" : "28 40 40" }}>
			<ui.column style={{ width: "100%", maxWidth: width, gap: compact ? 20 : 28 }}>{content}</ui.column>
		</ui.column>
	);
}

export const card: Style = { borderRadius: "card", borderWidth: 1, borderColor: "border", padding: 16, gap: 10 };
export const sunk: Style = { borderRadius: "card", backgroundColor: "hover", padding: 16, gap: 10 };

/** The page's main action: Swarm's own primary button, its height and corners the theme's, as every other button beside it; full width where wide. */
export function accentAction(label: string, onClick: () => unknown, disabled = false, icon?: IconName, wide = false): Child {
	return (
		<ui.button kind="primary" icon={icon} disabled={disabled} onClick={onClick} style={wide ? { width: "100%" } : undefined}>
			{label}
		</ui.button>
	);
}

/** Opens a Bud's own thread: chatting with it. */
export function openBud(b: Bot) {
	ui.openThread(b.thread);
}

/** A Bud and its profile, together, sorted as the sidebar shows them: needs you, working, resting, not started. */
export function roster(): { p: Profile; b?: Bot; mood: Mood }[] {
	const rank: { [m in Mood]: number } = { needs: 0, working: 1, gone: 2, resting: 3, new: 4 };
	return profilesWithBots()
		.map(({ p, b }) => ({ p, b, mood: moodOf(b) }))
		.sort((x, y) => rank[x.mood] - rank[y.mood] || x.p.name.localeCompare(y.p.name));
}

function profilesWithBots(): { p: Profile; b?: Bot }[] {
	return read().profiles.map((p) => ({ p, b: bots.get(sid(p)) }));
}

/** How a crew thread stands, as a mark: Swarm's spinner at work, a check done, an alert waiting on the user or failed; in an icon's box, the same everywhere. */
export function standingMark(tone: "accent" | "amber" | "red" | "green" | "muted"): Child {
	return (
		<ui.box style={{ width: 16, height: 16, alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
			{tone === "accent" ? (
				<ui.spinner tone="accent" />
			) : (
				<ui.icon
					icon={tone === "amber" ? "alert-circle" : tone === "red" ? "alert" : "check-circle"}
					size="sm"
					style={{ color: tone === "amber" ? "amber" : tone === "red" ? "red" : "green" }}
				/>
			)}
		</ui.box>
	);
}

/**
 * A group of settings, as a phone's Settings has them: a heading, rows on
 * one card with lines between them, and a word under it. The same on a
 * desktop, no wider than reads.
 */
export function group(key: string, heading: string, rows: Child[], footer?: string): Child {
	return (
		<ui.column key={key} gap="s2" style={{ width: "100%", maxWidth: 640 }}>
			{heading ? (
				<ui.text size="small" tone="muted" weight={550} style={{ paddingLeft: 16 }}>
					{heading}
				</ui.text>
			) : null}
			<ui.column style={{ borderRadius: "card", backgroundColor: "hover", overflow: "hidden" }}>
				{rows.map((r, i) => (
					<ui.column key={String(i)}>
						{i ? <ui.box style={{ height: 1, backgroundColor: "divider", marginLeft: 16 }} /> : null}
						{r}
					</ui.column>
				))}
			</ui.column>
			{footer ? (
				<ui.text size="small" tone="muted" style={{ paddingLeft: 16, paddingRight: 16, lineHeight: 1.45 }}>
					{footer}
				</ui.text>
			) : null}
		</ui.column>
	);
}

/**
 * A row of a group: its icon and label at the start, what it's set to at
 * the end, muted, and a chevron where it opens something; a long value
 * goes under the label instead (below). Red for what can't be undone.
 */
export function settingRow(o: {
	label: string;
	value?: string;
	below?: boolean;
	icon?: IconName;
	/** A picture at its start, in the icon's place: its face. */
	lead?: Child;
	tone?: "red" | "accent";
	chevron?: boolean;
	/** A switch at its end, in the chevron's place, which a tap on the row flips. */
	toggle?: { on: boolean; set: (on: boolean) => unknown };
	onClick?: () => unknown;
	compact: boolean;
}): Child {
	const color = o.tone === "red" ? "red" : o.tone === "accent" ? "accent" : "text";
	return (
		<ui.pressable
			label={o.value && !o.below ? `${o.label}: ${o.value}` : o.label}
			onClick={o.toggle ? () => o.toggle!.set(!o.toggle!.on) : o.onClick}
			style={{
				flexDirection: "row",
				alignItems: "center",
				gap: 12,
				minHeight: o.compact ? 50 : 44,
				padding: o.below ? "10 16" : "0 16",
				hover: { backgroundColor: "press" },
				active: { backgroundColor: "press" },
			}}
		>
			{o.lead ?? (o.icon ? <ui.icon icon={o.icon} tone={o.tone ?? "muted"} /> : null)}
			<ui.column grow={1} gap="s1" style={{ minWidth: 0 }}>
				<ui.text weight={o.tone ? 550 : 450} style={{ color, fontSize: o.compact ? 16 : undefined }}>
					{o.label}
				</ui.text>
				{o.below && o.value ? (
					<ui.text size="small" tone="muted" maxLines={2} style={{ lineHeight: 1.45 }}>
						{o.value}
					</ui.text>
				) : null}
			</ui.column>
			{!o.below && o.value ? (
				<ui.text tone="muted" style={{ ...line, maxWidth: "55%", fontSize: o.compact ? 16 : undefined }}>
					{o.value}
				</ui.text>
			) : null}
			{o.toggle ? (
				<ui.toggle tooltip={o.label} checked={o.toggle.on} onChange={(v) => o.toggle!.set(v)} />
			) : o.chevron === false ? null : (
				<ui.icon icon="chevron-right" tone="muted" />
			)}
		</ui.pressable>
	);
}

/**
 * A row of a group whose value is one of a few: what it's set to at its
 * end, and Swarm's own menu of the rest from a tap anywhere on it (a sheet
 * on a phone), the one chosen checked.
 */
export function choiceRow(o: { label: string; value: string; options: { value: string; label: string }[]; set: (v: string) => unknown; compact: boolean }): Child {
	const shown = o.options.find((x) => x.value === o.value)?.label ?? o.value;
	return (
		<ui.menu
			label={`${o.label}: ${shown}`}
			kind="ghost"
			style={{
				flexDirection: "row",
				alignItems: "center",
				justifyContent: "flex-start",
				gap: 12,
				width: "100%",
				minHeight: o.compact ? 50 : 44,
				padding: "0 16",
				borderRadius: 0,
				hover: { backgroundColor: "press" },
				active: { backgroundColor: "press" },
			}}
		>
			<ui.text weight={450} style={{ flex: 1, color: "text", fontSize: o.compact ? 16 : undefined, textAlign: "left" }}>
				{o.label}
			</ui.text>
			<ui.text tone="muted" style={{ ...line, fontSize: o.compact ? 16 : undefined }}>
				{shown}
			</ui.text>
			<ui.icon icon="chevron-down" tone="muted" />
			{o.options.map((x) => (
				<ui.item key={x.value} label={x.label} checked={x.value === o.value} onClick={() => o.set(x.value)} />
			))}
		</ui.menu>
	);
}

/** A tab's choice with its count: after its label as a segmented choice's detail (UI format 43), or in its label on an older Swarm, which draws no detail. */
export function counted(value: string, label: string, n: number) {
	if (!n) return { value, label };
	return ui.format >= 43 ? { value, label, detail: String(n) } : { value, label: `${label} ${n}` };
}
