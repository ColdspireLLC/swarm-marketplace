// What the page's views share: the page's columns and cards (as
// Requests draws them), the marks of an automation's state and of a run's,
// and the strip of its latest runs.
import { ui, type Child, type IconName, type Style, type Tone } from "swarm";
import { formatDuration, stamp } from "./cron";
import { projects } from "./runner";
import { activeRun, type Automation, type Run } from "./store";

export const NAV = "automations";

export const faint: Style = { fontSize: "small", color: "text3", whiteSpace: "nowrap" };
export const soft: Style = { fontSize: "small", color: "text2" };
export const line: Style = { flexShrink: 1, minWidth: 0, textOverflow: "ellipsis", whiteSpace: "nowrap" };
/**
 * Whether the surface being drawn is a phone's (args.compact "1"). The
 * page's render sets it as it starts; renders run one at a time, so the
 * parts read it while they're built.
 */
export const phone = { on: false };
export const setPhone = (args: { compact?: string }) => void (phone.on = args.compact === "1");

/** A card on a desktop, as the new shell's: an outline on the page, nothing filled. */
const desktopCard: Style = { borderRadius: "panel", border: "1px solid divider", overflow: "hidden" };
/** A phone's card: a shade off the page, rounded, no border, and no clip (a clip under Android's stretch costs a mask pass a frame). */
const phoneCard: Style = { backgroundColor: "color-mix(in srgb, text 5%, transparent)", borderRadius: "panel" };
export const card: Style = desktopCard;
export const cardStyle = (): Style => (phone.on ? phoneCard : desktopCard);
const desktopColumn: Style = { maxWidth: 760, width: "100%", alignSelf: "center", paddingLeft: 32, paddingRight: 32 };
/** The page's column: centred on a desktop; the screen's width less 16 each side on a phone. */
export const columnStyle = (): Style => (phone.on ? { width: "100%", paddingLeft: 16, paddingRight: 16 } : desktopColumn);
/** The list's width beside what's opened, the same in the page's head over it. */
export const LIST = 384;
/** How wide the page is, at the least, for the list beside what's opened; narrower, what's opened takes its place. */
export const WIDE = 860;
/** A pane's column beside the list: from its start, as its head's title is. */
export const paneStyle = (): Style => (phone.on ? { width: "100%", paddingLeft: 16, paddingRight: 16 } : { width: "100%", maxWidth: 760, paddingLeft: 28, paddingRight: 28 });
/** A line between a card's rows: across on a desktop, inset on a phone. */
export const divide = (divided: boolean): Style => (!divided ? {} : phone.on ? {} : { borderTop: "1px solid divider" });
/** On a phone, the inset line above a row of a card. */
export const insetLine = (divided: boolean, inset = 14): Child => (divided && phone.on ? <ui.box style={{ height: 1, marginLeft: inset, backgroundColor: "divider" }} /> : null);

/** The projects' names, as Projects last said. */
export const projectNames = ui.store(new Map<string, string>());
export async function learnProjects() {
	for (const p of await projects().catch(() => [])) projectNames.set(p.id, p.name);
}

export type State = "running" | "needs-look" | "on" | "failing" | "paused" | "done";

export function state(a: Automation): State {
	if (activeRun(a.id)) return "running";
	if (a.needsOK) return "needs-look";
	if (!a.enabled) return a.cron || a.nextAt || a.on ? "paused" : "done";
	return a.lastError ? "failing" : "on";
}

export const STATE: { [s in State]: { label: string; tone: Tone } } = {
	running: { label: "Running", tone: "accent" },
	"needs-look": { label: "Needs a look", tone: "amber" },
	on: { label: "Active", tone: "green" },
	failing: { label: "Failing", tone: "red" },
	paused: { label: "Paused", tone: "muted" },
	done: { label: "Done", tone: "muted" },
};

export const RUN: { [s in Run["status"]]: { label: string; tone: Tone; icon: IconName } } = {
	running: { label: "Running", tone: "accent", icon: "clock" },
	ok: { label: "Done", tone: "green", icon: "check-circle" },
	failed: { label: "Failed", tone: "red", icon: "alert-circle" },
	skipped: { label: "Skipped", tone: "muted", icon: "minimize" },
};

const toneColor = (t: Tone) => (t === "muted" || t === "default" || t === "faint" ? "text3" : t);

/** When it next runs, in a few words: "in 4m", "in 5h 10m" within the day, else its day and time ("Mon 09:30"). */
export function upcoming(t: number): string {
	const d = t - ui.now(30_000);
	if (d < 60_000) return "in under a minute";
	if (d < 20 * 3_600_000) return `in ${formatDuration(d)}`;
	const at = new Date(t);
	const p = (n: number) => String(n).padStart(2, "0");
	const day = d < 6 * 86_400_000 ? ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][at.getDay()] : stamp(t).replace(/, \d\d:\d\d$/, "");
	return `${day} ${p(at.getHours())}:${p(at.getMinutes())}`;
}

/** "in 4m", "2h ago", against the clock the render reads. */
export function relative(t: number): string {
	const d = t - ui.now(30_000);
	const abs = Math.abs(d);
	if (abs < 60_000) return d >= 0 ? "in under a minute" : "just now";
	return d >= 0 ? `in ${formatDuration(abs)}` : `${formatDuration(abs)} ago`;
}

/** What an automation does, in a few words. */
export function doing(a: Automation): string {
	if (a.mode === "script") return `${a.interpreter ?? "sh"} script${a.prompt ? ", then an agent" : ""}`;
	return a.target ? "Re-prompts a thread" : a.worktree ? "New thread in a worktree" : "New thread";
}

/** What leads an automation: its mode's icon, red where it's failing, a spinner while it runs; on its first line of text, lineHeight high. */
export function mark(a: Automation, size = 16, lineHeight = 20): Child {
	const s = state(a);
	return (
		<ui.box style={{ width: size, height: lineHeight, alignSelf: "flex-start", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
			{s === "running" ? (
				<ui.spinner tone="accent" />
			) : (
				<ui.icon icon={s === "failing" ? "alert-circle" : s === "needs-look" ? "alert-circle" : a.mode === "script" ? "terminal" : "bot"} style={{ width: size, height: size, color: s === "failing" ? "red" : s === "needs-look" ? "amber" : s === "paused" || s === "done" ? "text3" : "text2" }} />
			)}
		</ui.box>
	);
}

/** A run's mark: a dot of its outcome, a spinner while it goes. */
export function runMark(r: Run): Child {
	if (r.status === "running") return <ui.spinner tone="accent" />;
	return <ui.icon icon={RUN[r.status].icon} style={{ width: 14, height: 14, color: toneColor(RUN[r.status].tone) as Style["color"], flexShrink: 0 }} />;
}

export function runTip(r: Run): string {
	const took = r.ended ? `, ${formatDuration(Math.max(1000, r.ended - r.started))}` : "";
	return `${RUN[r.status].label} · ${stamp(r.started)}${took}${r.summary ? `\n${r.summary}` : ""}`;
}

/** The latest runs, oldest at the left, a bar each in its outcome's colour, in slots of a fixed width so the rows' strips line up; slots not yet run are faint. */
export function strip(list: Run[], n = 6, height = 16): Child {
	const shown = list.slice(0, n).reverse();
	const slots = [...Array(n - shown.length).fill(null), ...shown] as (Run | null)[];
	return (
		<ui.box label={shown.length ? (shown.length === 1 ? "Its last run" : `Its last ${shown.length} runs`) : "No runs yet"} style={{ flexDirection: "row", gap: 2, alignItems: "flex-end", height, flexShrink: 0 }}>
			{slots.map((r, i) =>
				r ? (
					<ui.box key={r.id} tooltip={runTip(r)} style={{ width: 3, height: r.status === "skipped" ? 5 : r.status === "running" ? height - 4 : height - 2, borderRadius: 1, backgroundColor: (r.status === "skipped" ? "text3" : toneColor(RUN[r.status].tone)) as Style["backgroundColor"], opacity: r.status === "skipped" ? 0.5 : 1 }} />
				) : (
					<ui.box key={"e" + i} style={{ width: 3, height: 5, borderRadius: 1, backgroundColor: "border" }} />
				),
			)}
		</ui.box>
	);
}

/** Fills what has nothing to show, as Swarm's empty states. */
export function empty(icon: IconName, heading: string, sub = "", action?: Child): Child {
	return (
		<ui.box style={{ alignSelf: "center", maxWidth: 340, padding: "s8 s4", gap: 6, alignItems: "center" }}>
			<ui.icon icon={icon} style={{ width: 22, height: 22, color: "text3", marginBottom: 4 }} />
			<ui.text style={{ fontWeight: 500, textAlign: "center" }}>{heading}</ui.text>
			{sub ? <ui.text style={{ ...soft, textAlign: "center" }}>{sub}</ui.text> : null}
			{action ? <ui.box style={{ marginTop: 8 }}>{action}</ui.box> : null}
		</ui.box>
	);
}

/** A labelled line of a summary card. */
export function fact(label: string, divided: boolean, ...value: Child[]): Child {
	if (phone.on)
		// A phone's: the label over its value, as its settings rows.
		return (
			<ui.box key={label}>
				{insetLine(divided)}
				<ui.box style={{ minHeight: 52, gap: 4, justifyContent: "center", padding: "8 14" }}>
					<ui.text style={faint}>{label}</ui.text>
					<ui.box style={{ flexDirection: "row", gap: 6, alignItems: "center", minWidth: 0, flexWrap: "wrap" }}>{value}</ui.box>
				</ui.box>
			</ui.box>
		);
	return (
		<ui.box key={label} style={{ flexDirection: "row", minHeight: 38, gap: 8, alignItems: "center", padding: "8 14", borderTop: divided ? "1px solid divider" : undefined }}>
			<ui.text style={{ ...faint, width: 96, flexShrink: 0 }}>{label}</ui.text>
			<ui.box style={{ flexDirection: "row", gap: 6, alignItems: "center", flexGrow: 1, flexShrink: 1, minWidth: 0 }}>{value}</ui.box>
		</ui.box>
	);
}

/** A section's small heading. */
export function heading(text: string, extra?: Child): Child {
	return (
		<ui.box style={{ flexDirection: "row", gap: 6, alignItems: "center", minHeight: phone.on ? 28 : 24 }}>
			<ui.text style={phone.on ? { fontSize: "small", fontWeight: 500, color: "text3", whiteSpace: "nowrap", paddingLeft: 4 } : { fontSize: "small", fontWeight: 600, color: "text2", whiteSpace: "nowrap" }}>{text}</ui.text>
			{extra}
		</ui.box>
	);
}

export function project(id: string): Child {
	return (
		<ui.box style={{ flexDirection: "row", gap: 4, alignItems: "center", flexShrink: 0 }}>
			<ui.projectIcon project={id} />
			<ui.text style={{ fontSize: "small", color: "text2", whiteSpace: "nowrap" }}>{projectNames.get(id) ?? "A project"}</ui.text>
		</ui.box>
	);
}
