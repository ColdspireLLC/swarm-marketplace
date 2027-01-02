// What every page of Buds shares: where things go (go), the window's own
// choices (session), how a Bud stands (needs you, working, resting) read
// from its thread, its crew and its questions, and the small pieces the
// pages are drawn from.
import { call, ui, type Child, type Color, type IconName, type Style } from "swarm";
import { avatar } from "../avatar";
import { activity } from "../bot/activity";
import { atWork, crew, needsYou, own, standing, watching, type Member } from "../bot/crew";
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
 * A page's path, the sidebar's row's own, which it highlights: a phone's
 * sidebar is its drawer's.
 */
export function pathFor(view: string, id: string | undefined): string {
	// A Bud's row opens its thread (navItems): its page is under the row,
	// which stays lit. On a phone too, now its drawer is the sidebar:
	// bud/ID there is the row's, its thread, and Drive went nowhere.
	if (view === "bud" && id) return `bud/${id}/drive`;
	return id ? `${view}/${id}` : view;
}
/** Opens a Bud's page. */
export const goBud = (id: string, name: string, replace = false) => go(pathFor("bud", id), name, replace);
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
export const projectOptions = () => [
	{ value: "", label: "No project", icon: "folder" },
	...session.projects.map((q) => ({ value: q.id, label: q.name, icon: "folder" })),
];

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

export const crewAtWork = (b: Bot) => (crew.get(b.id) ?? []).filter(atWork);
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
	const time = `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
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
	if (working.length === 1) {
		const progress = activity.get(working[0]!.id);
		if (progress?.tool || progress?.step) return { text: (progress.tool || progress.step)!, tone: "accent" };
	}
	if (working.length)
		return { text: working.length === 1 ? working[0]!.title : `${threadsWorking(working.length)} · ${working[0]!.title}`, tone: "accent" };
	// Else what it's doing, in its state's words, as its face and its thread's header say it (doing.ts).
	const state = stateOf(b);
	// A moment (someone wrote to it, a step failed), in its header's words, not the name of the face it makes.
	if (state === STATE.surprised || state === STATE.confused) return { text: lookStatus(b).text, tone: "accent" };
	if (o && (o.status === "running" || o.status === "starting"))
		return { text: activity.get(b.thread)?.tool || activity.get(b.thread)?.step || STATE_NAMES[state]!, tone: "accent" };
	// Its crew's reports gathering for it, none of them at work now: it waits for them, not done.
	if (state === STATE.curious) return { text: watchWords(b), tone: "accent" };
	if (state === STATE.done || state === STATE.relieved || state === STATE.excited)
		return {
			text: state === STATE.done ? "Replied" : state === STATE.relieved ? "Progress made" : "Its crew's work merged",
			tone: "muted",
		};
	const wake = nextWake(b.id);
	if (wake) return { text: wakeWords(wake), tone: "muted" };
	void p;
	return { text: STATE_NAMES[state]!, tone: "muted" };
}

/**
 * A Bud's line in a list: what it's at or needs while it's at something,
 * else what it said last and when, as a chat's row has it: "Sleeping"
 * says nothing the user would open it for.
 */
export function rowLine(b: Bot | undefined, p?: Profile, asked = true): { text: string; tone: "amber" | "accent" | "muted" | "red"; when: string } {
	const s = statusLine(b, p, asked);
	const o = b && own.get(b.id);
	const at = o ? Date.parse(o.updated) : 0;
	return { text: (s.tone === "muted" && o?.said) || s.text, tone: s.tone, when: at ? age(at) : "" };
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
	const crewLeft = open > 1 && left ? ` · ${left} of ${open} active` : "";
	switch (state) {
		case STATE.waiting: {
			const n = needsOf(b);
			return { text: n.questions.length ? "Needs you · a question" : "Needs you", tone: "amber" };
		}
		case STATE.error:
			return { text: mood === "gone" ? "Its thread is gone" : "Stopped on an error", tone: "red" };
		case STATE.done:
			return { text: "Replied" + crewLeft, tone: "green" };
		case STATE.relieved:
			return { text: "Progress made" + crewLeft, tone: "green" };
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

/** A quiet action at a section's end, as Settings has them: a small ghost button, never a link in the accent. */
export function quiet(label: string, onClick: () => unknown, icon?: IconName): Child {
	return (
		<ui.button kind="ghost" size="sm" icon={icon} onClick={onClick}>
			{label}
		</ui.button>
	);
}

/** A section: its name small over what it holds, as Settings' groups, a count, and a quiet action at its end. */
export function section(title: string, body: Child, o: { count?: number; end?: Child; key?: string } = {}): Child {
	return (
		<ui.column key={o.key ?? title} style={{ gap: 8, width: "100%" }}>
			<ui.row align="center" gap="s2" style={{ minHeight: 24, paddingLeft: 4 }}>
				<ui.text size="small" tone="muted" weight={600}>
					{title}
				</ui.text>
				{o.count ? (
					<ui.text tone="faint" size="small">
						{String(o.count)}
					</ui.text>
				) : null}
				<ui.spacer />
				{o.end}
			</ui.row>
			{body}
		</ui.column>
	);
}

/** Settings' column, which every page of Buds keeps to. */
export const PAGE_WIDTH = 576;

/** The page's frame: a column that scrolls, centred, as wide as Settings' pages on a desktop, the window's width on a phone. */
export function page(content: Child, compact: boolean): Child {
	return (
		<ui.column style={{ flex: 1, minHeight: 0, overflowY: "auto", alignItems: "center", padding: compact ? "12 16 28" : "24 24 40" }}>
			<ui.column style={{ width: "100%", maxWidth: PAGE_WIDTH, gap: compact ? 20 : 24, flexShrink: 0 }}>{content}</ui.column>
		</ui.column>
	);
}

/** The page's title bar, drawn by Buds (its page is bare): the page's own name, and its actions at the end. A phone's bar has the name already. */
export function bar(title: string, compact: boolean, end?: Child): Child {
	if (compact) return end ?? null;
	return (
		<ui.row align="center" gap="s2" style={{ width: "100%", height: "100%", padding: "0 16", borderBottom: "1px solid divider" }}>
			<ui.text weight={600} style={line}>
				{title}
			</ui.text>
			<ui.spacer />
			{end}
		</ui.row>
	);
}

/** What a page says of itself under its bar, before its cards. */
export const intro = (text: string): Child => (
	<ui.text size="small" tone="muted" style={{ lineHeight: 1.5 }}>
		{text}
	</ui.text>
);

/** Swarm's card: the page's own colour, a hairline round it. */
export const card: Style = { borderRadius: "panel", borderWidth: 1, borderColor: "divider", padding: 16, gap: 10 };

/** A card of rows with a hairline between them, as Settings' groups; a phone's is a shade off the page with no line. */
export function rows(list: Child[], compact = false): Child {
	return (
		<ui.column
			style={compact ? { borderRadius: "card", backgroundColor: "hover", overflow: "hidden" } : { ...card, padding: 0, gap: 0, overflow: "hidden" }}
		>
			{list.filter(Boolean).map((r, i) => (
				<ui.column key={String(i)} style={{ borderTop: i ? "1px solid divider" : undefined }}>
					{r}
				</ui.column>
			))}
		</ui.column>
	);
}

/**
 * A row of a card, as Settings': what it is, what it's set to or says
 * under it, and its control at the end. With onClick the row is pressed
 * whole, lit as the pointer comes.
 */
export function row(o: {
	title: string;
	detail?: Child;
	icon?: IconName;
	/** A picture at its start, in the icon's place: a face. */
	lead?: Child;
	end?: Child;
	label?: string;
	tone?: "amber" | "red";
	lines?: number;
	strong?: boolean;
	onClick?: () => unknown;
	compact: boolean;
}): Child {
	const style: Style = {
		flexDirection: "row",
		alignItems: "center",
		gap: 12,
		minHeight: o.compact ? 56 : 49,
		padding: o.compact ? "10 16" : "9 14",
	};
	const inside = (
		<>
			{o.lead ??
				(o.icon ? (
					<ui.icon icon={o.icon} tone="muted" style={{ alignSelf: o.detail ? "flex-start" : "center", marginTop: o.detail ? 2 : 0 }} />
				) : null)}
			<ui.column grow={1} style={{ minWidth: 0, flexShrink: 1, gap: 1 }}>
				<ui.text weight={o.strong ? 600 : 500} maxLines={o.lines ?? 1} size={o.compact ? "prose" : undefined}>
					{o.title}
				</ui.text>
				{typeof o.detail === "string" ? (
					<ui.text size="small" tone={o.tone ?? "muted"} maxLines={2} style={{ lineHeight: 1.45 }}>
						{o.detail}
					</ui.text>
				) : (
					(o.detail ?? null)
				)}
			</ui.column>
			{o.end}
		</>
	);
	if (!o.onClick) return <ui.row style={style}>{inside}</ui.row>;
	return (
		<ui.pressable
			label={o.label ?? (typeof o.detail === "string" ? `${o.title}: ${o.detail}` : o.title)}
			onClick={o.onClick}
			style={{ ...style, hover: { backgroundColor: "hover" }, active: { backgroundColor: "press" }, transition: { colors: true, duration: 120 } }}
		>
			{inside}
		</ui.pressable>
	);
}

/** Who a Bud is and how it stands, on one line: its state in its own tone only while it needs the user. */
export function standingLine(who: string, s: { text: string; tone: string }): Child {
	return (
		<ui.row style={{ minWidth: 0, gap: 4 }}>
			{who ? (
				<ui.text size="small" tone="muted" style={{ flexShrink: 0 }}>
					{who + " ·"}
				</ui.text>
			) : null}
			<ui.text size="small" tone={s.tone === "amber" || s.tone === "red" ? s.tone : "muted"} style={line}>
				{s.text}
			</ui.text>
		</ui.row>
	);
}

/** The chevron of a row that opens something. */
export const more = (): Child => <ui.icon icon="chevron-right" size="sm" tone="faint" />;

/** A small outlined button at a row's end, as Settings' Set… and Remove…. */
export function act(label: string, onClick: () => unknown, o: { danger?: boolean; icon?: IconName; name?: string } = {}): Child {
	return (
		<ui.button kind={o.danger ? "danger" : "secondary"} size="sm" icon={o.icon} tooltip={o.name} onClick={onClick}>
			{label}
		</ui.button>
	);
}

/** A card that holds nothing yet: what would be there, and how it comes. */
export function empty(icon: IconName, title: string, detail: string, compact: boolean): Child {
	return rows([row({ icon, title, detail, compact })], compact);
}

/** A form's field under its small name, as Swarm's dialogs have them. */
export function labelled(title: string, field: Child, end?: Child): Child {
	return (
		<ui.column key={title} style={{ gap: 4, width: "100%", minWidth: 0 }}>
			<ui.row align="center" style={{ minHeight: 20 }}>
				<ui.text size="small" tone="muted">
					{title}
				</ui.text>
				<ui.spacer />
				{end}
			</ui.row>
			{field}
		</ui.column>
	);
}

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

/** A Bud and its profile, together, as the sidebar shows them: those that need the user, the rest by name, then those not started. Working moves none. */
export function roster(): { p: Profile; b?: Bot; mood: Mood }[] {
	const rank: { [m in Mood]: number } = { needs: 0, gone: 1, working: 2, resting: 2, new: 3 };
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
					icon={tone === "amber" ? "alert-circle" : tone === "red" ? "alert" : tone === "muted" ? "moon" : "check-circle"}
					size="sm"
					style={{ color: tone === "amber" ? "amber" : tone === "red" ? "red" : tone === "muted" ? "text3" : "green" }}
				/>
			)}
		</ui.box>
	);
}

/**
 * A group of settings: Swarm's card of rows under its heading. A phone's
 * are iOS's, with a word under them (footer), which a desktop's rows say
 * themselves.
 */
export function group(key: string, heading: string, list: Child[], footer?: string, compact = false, end?: Child): Child {
	if (!compact) return heading ? section(heading, rows(list), { key, end }) : <ui.column key={key}>{rows(list)}</ui.column>;
	return (
		<ui.column key={key} gap="s2" style={{ width: "100%" }}>
			{heading ? (
				<ui.text size="small" tone="muted" weight={550} style={{ paddingLeft: 16 }}>
					{heading}
				</ui.text>
			) : null}
			{rows(list, true)}
			{footer ? (
				<ui.text size="small" tone="muted" style={{ paddingLeft: 16, paddingRight: 16, lineHeight: 1.45 }}>
					{footer}
				</ui.text>
			) : null}
		</ui.column>
	);
}

/**
 * A setting. On a desktop, what it's set to under its name and a small
 * button that changes it (action), or its switch; on a phone, iOS's row:
 * the value at the end, tapped whole.
 */
export function settingRow(o: {
	label: string;
	value?: string;
	/** What it does, under its name on a desktop. */
	detail?: string;
	/** A long value goes under the label on a phone too. */
	below?: boolean;
	/** A picture at its start, in the icon's place: its face. */
	lead?: Child;
	tone?: "red" | "accent";
	/** The button's word on a desktop. */
	action?: string;
	/** A switch at its end, in the chevron's place, which a tap on the row flips. */
	toggle?: { on: boolean; set: (on: boolean) => unknown };
	onClick?: () => unknown;
	compact: boolean;
}): Child {
	if (!o.compact)
		return row({
			title: o.label,
			detail: o.value ?? o.detail,
			lead: o.lead,
			compact: false,
			end: o.toggle ? (
				<ui.toggle tooltip={o.label} checked={o.toggle.on} onChange={(v) => o.toggle!.set(v)} />
			) : o.onClick ? (
				act(o.action ?? "Edit", o.onClick, { danger: o.tone === "red", name: o.label })
			) : undefined,
		});
	const color = o.tone === "red" ? "red" : o.tone === "accent" ? "accent" : "text";
	return (
		<ui.pressable
			label={o.value && !o.below ? `${o.label}: ${o.value}` : o.label}
			onClick={o.toggle ? () => o.toggle!.set(!o.toggle!.on) : o.onClick}
			style={{
				flexDirection: "row",
				alignItems: "center",
				gap: 12,
				minHeight: 50,
				padding: o.below ? "10 16" : "0 16",
				active: { backgroundColor: "press" },
			}}
		>
			{o.lead}
			<ui.column grow={1} gap="s1" style={{ minWidth: 0 }}>
				<ui.text weight={500} size="prose" style={{ color }}>
					{o.label}
				</ui.text>
				{o.below && o.value ? (
					<ui.text size="small" tone="muted" maxLines={2} style={{ lineHeight: 1.45 }}>
						{o.value}
					</ui.text>
				) : null}
			</ui.column>
			{!o.below && o.value ? (
				<ui.text tone="muted" size="prose" style={{ ...line, maxWidth: "55%" }}>
					{o.value}
				</ui.text>
			) : null}
			{o.toggle ? (
				<ui.toggle tooltip={o.label} checked={o.toggle.on} onChange={(v) => o.toggle!.set(v)} />
			) : o.tone ? null : (
				<ui.icon icon="chevron-right" tone="muted" />
			)}
		</ui.pressable>
	);
}

/** A setting of a few choices: Swarm's select at its end; on a phone its menu from a tap anywhere on the row. */
export function choiceRow(o: {
	label: string;
	detail?: string;
	value: string;
	options: { value: string; label: string }[];
	set: (v: string) => unknown;
	compact: boolean;
}): Child {
	if (!o.compact)
		return row({
			title: o.label,
			detail: o.detail,
			compact: false,
			end: <ui.select label={o.label} value={o.value} options={o.options} onChange={o.set} />,
		});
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
				minHeight: 50,
				padding: "0 16",
				borderRadius: 0,
				active: { backgroundColor: "press" },
			}}
		>
			<ui.text weight={500} size="prose" style={{ flex: 1, color: "text", textAlign: "left" }}>
				{o.label}
			</ui.text>
			<ui.text tone="muted" size="prose" style={line}>
				{shown}
			</ui.text>
			<ui.icon icon="chevron-down" tone="muted" />
			{o.options.map((x) => (
				<ui.item key={x.value} label={x.label} checked={x.value === o.value} onClick={() => o.set(x.value)} />
			))}
		</ui.menu>
	);
}

/** A tab's choice with its count, quiet after its label (a segmented choice's detail). */
export function counted(value: string, label: string, n: number) {
	return n ? { value, label, detail: String(n) } : { value, label };
}
