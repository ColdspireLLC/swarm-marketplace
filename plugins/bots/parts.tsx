// What the page and the thread's panel share: Swarm's page column and
// cards (as Requests and Automations draw them), a bot's avatar, a crew
// thread's row, and the projects' names.
import { call, ui, type Child, type IconName, type Style } from "swarm";
import type { Avatar } from "./avatar";
import { drawing, HOP_ORIGIN, hopMotion, isFresh, meanwhile, OVERSCAN, picture, silhouette } from "./render";
import { crew, needsYou, nextWake, own, requestName, requestOpen, standing, type Member } from "./crew";
import type { Bot } from "./store";

export const NAV = "bots";

export const faint: Style = { fontSize: "small", color: "text3", whiteSpace: "nowrap" };
export const soft: Style = { fontSize: "small", color: "text2" };
export const line: Style = { flexShrink: 1, minWidth: 0, textOverflow: "ellipsis", whiteSpace: "nowrap" };
/** Whether the surface being drawn is a phone's (args.compact "1"): a render sets it as it starts, and renders run one at a time. */
export const phone = { on: false };
export const setPhone = (args: { compact?: string }) => void (phone.on = args.compact === "1");

/** A card: an outline round what it groups, on the page. */
const desktopCard: Style = { borderRadius: 12, border: "1px solid border", overflow: "hidden" };
const phoneCard: Style = { backgroundColor: "color-mix(in srgb, text 5%, bg)", borderRadius: 10 };
export const cardStyle = (): Style => (phone.on ? phoneCard : desktopCard);
/** The page's column: centred on a desktop; the screen's width less 16 each side on a phone. */
export const columnStyle = (): Style => (phone.on ? { width: "100%", paddingLeft: 16, paddingRight: 16 } : { maxWidth: 760, width: "100%", alignSelf: "center", paddingLeft: 32, paddingRight: 32 });
/** On a phone, the inset line above a row of a card. */
export const insetLine = (divided: boolean, inset = 14): Child => (divided && phone.on ? <ui.box style={{ height: 1, marginLeft: inset, backgroundColor: "divider" }} /> : null);
export const top: Style = { flexDirection: "row", height: 44, flexShrink: 0, alignItems: "center", gap: 6, paddingLeft: 12, paddingRight: 8 };
export const title: Style = { fontSize: 20, fontWeight: 500, whiteSpace: "nowrap" };

/** The projects' names, as Projects last said. */
export const projectNames = ui.store(new Map<string, string>());
export async function learnProjects() {
	for (const p of await call("Projects", {}).catch(() => [])) if (projectNames.get(p.id) !== p.name) projectNames.set(p.id, p.name);
}

/** How a bot stands, as its avatar shows it: at work, waiting on the user, idle, or its thread gone. */
export type Mood = "working" | "needs" | "idle" | "gone";

export function moodOf(b: Bot): Mood {
	const o = own.get(b.id);
	if (o === null) return "gone";
	const list = crew.get(b.id) ?? [];
	if ((o && needsYou(o)) || list.some(needsYou)) return "needs";
	if ((o && standing(o).tone === "accent") || list.some((m) => !m.archived && standing(m).tone === "accent")) return "working";
	return "idle";
}

// How it moves: while its bot works, the hop bot-avatars gives it, three
// hops round (the third with a shimmy), its still moved as the rig moves
// it (render.ts' hopMotion), which the window plays in frames that only
// paint. One that needs the user wobbles a few times as it's shown.

export const WOBBLE = { keyframes: { "0%": { transform: "rotate(0deg)" }, "15%": { transform: "rotate(-7deg)" }, "35%": { transform: "rotate(6deg)" }, "55%": { transform: "rotate(-4deg)" }, "75%": { transform: "rotate(2deg)" }, "100%": { transform: "rotate(0deg)" } }, duration: 900, iterationCount: 3, delay: 200, easing: "ease-in-out" } as const;

/** The last picture each place that holds showed (BotAvatar's hold): a place a picture, the oldest going past so many. */
const held = new Map<string, Uint8Array | string>();
const HELD = 200;

/** Where in its round of hops a look starts, of the way: its own, the same each time, so a row of bots doesn't hop in step. */
const phaseOf = (a: Avatar) => {
	let h = 7;
	for (const ch of a.type + a.color + a.hat + a.glasses) h = (h * 31 + ch.charCodeAt(0)) | 0;
	return (Math.abs(h) % 60) / 60;
};

/** The pixels to a point a picture is drawn at where it's shown: a phone's display has three. */
export const dprHere = () => (phone.on ? 3 : 2);

/** How a tile fades as its picture is on its way, and back. */
const PASS = { duration: 140 };

/**
 * A bot's avatar: its 3D character, bot-avatars' (render.ts), whole, on
 * nothing, drawn a little larger than its box so a hop isn't clipped. At
 * work it hops; idle it stands turned a little; its thread gone, it
 * sleeps (and dims); needing the user, it wobbles, with a dot on its
 * corner. Still keeps it from moving; bare leaves off the dot and the
 * dimming. Hold names a place that shows one look after another (a
 * bot's, wherever it's shown; the form's draft): there, while a new look
 * is drawn, the last one stays, faint, rather than its outline. Never a
 * picture made for another size: enlarged, it's soft.
 */
export function BotAvatar({ avatar, size = 28, mood = "idle", still, bare, hold }: { avatar: Avatar; size?: number; mood?: Mood; still?: boolean; bare?: boolean; hold?: string }) {
	const cell = Math.round(size * OVERSCAN);
	const off = Math.round((size - cell) / 2);
	const kind = mood === "gone" ? "sleeping" : mood === "working" ? "working" : mood === "needs" ? "worried" : "default";
	const dpr = dprHere();
	// One just made, larger than a mark, is fetched hidden while what showed before stays: the window shows a grey box while it fetches one.
	let warm: Uint8Array | string | null = null;
	let src = picture(avatar, size, kind, true, dpr);
	if (src && size > 32 && isFresh(avatar, size, kind, dpr)) [warm, src] = [src, null];
	// While its picture is made: the same look in another state; else, where it holds, the look it last showed there, faint (on its way, not wrong).
	let passing = false;
	const place = hold ? `${hold}/${size}/${dpr}` : "";
	if (hold && src) {
		// The most lately shown last: the oldest go.
		held.delete(place);
		held.set(place, src);
		if (held.size > HELD) held.delete(held.keys().next().value!);
	}
	if (!src) {
		src = meanwhile(avatar, size, kind, dpr);
		if (!src && hold) passing = !!(src = held.get(place) ?? null);
	}
	const moves = still ? undefined : mood === "working" ? hopMotion(size, phaseOf(avatar)) : mood === "needs" ? WOBBLE : undefined;
	const dot = Math.max(7, Math.round(size * 0.26));
	const box: Style = { position: "absolute", left: off, top: off, width: cell, height: cell };
	return (
		<ui.box label="" style={{ width: size, height: size, flexShrink: 0, position: "relative" }}>
			{src ? (
				<ui.box style={{ ...box, transformOrigin: mood === "working" ? HOP_ORIGIN : "50% 80%", animation: moves as Style["animation"], opacity: passing ? 0.5 : mood === "gone" && !bare ? 0.7 : undefined, transition: hold ? PASS : undefined }}>
					<ui.image src={src} alt="" style={{ width: cell, height: cell }} />
				</ui.box>
			) : (
				// While it's drawn (a moment, the first time): its outline in its colour, with its eyes; if it can't be, that for good.
				<ui.box style={{ ...box, opacity: drawing.failed ? 1 : 0.85 }}>
					<ui.image src={silhouette(avatar)} alt="" style={{ width: cell, height: cell }} />
				</ui.box>
			)}
			{warm ? (
				// Fetched, unseen, at the size it'll show at.
				<ui.box style={{ position: "absolute", left: 0, top: 0, width: 1, height: 1, overflow: "hidden", opacity: 0 }}>
					<ui.image src={warm} alt="" style={{ width: cell, height: cell }} />
				</ui.box>
			) : null}
			{(mood === "needs" || mood === "gone") && !bare ? <ui.box style={{ position: "absolute", right: -1, bottom: -1, width: dot, height: dot, borderRadius: dot / 2, backgroundColor: mood === "gone" ? "red" : "amber", boxShadow: "0 0 0 2px bg" }} /> : null}
		</ui.box>
	);
}

/** A colour mixed into the page's, opaque: a stage or a band tinted after a bot, never see-through. */
export const wash = (hex: string, pct = 14) => `color-mix(in srgb, ${hex} ${pct}%, bg)` as Style["backgroundColor"];

/** A bot's stage: a light of its colour from above, deepening to its floor. */
export const stageWash = (hex: string) => `linear-gradient(180deg, color-mix(in srgb, ${hex} 10%, bg), color-mix(in srgb, ${hex} 28%, bg))` as Style["backgroundImage"];

export type PillTone = "accent" | "amber" | "red" | "green" | "muted";
const PILL: { [t in PillTone]: { bg: Style["backgroundColor"]; fg: Style["color"] } } = {
	accent: { bg: "accentSoft", fg: "accent" },
	amber: { bg: "amberSoft", fg: "amber" },
	red: { bg: "redSoft", fg: "red" },
	green: { bg: "greenSoft", fg: "green" },
	muted: { bg: "selected", fg: "text2" },
};

/** A tag: its tone's colour, soft, behind its words in that colour; a pulse while live, an icon before it. */
export function Pill({ tone, text, live, icon }: { tone: PillTone; text: string; live?: boolean; icon?: IconName }) {
	const p = PILL[tone];
	return (
		<ui.box label={text} style={{ flexDirection: "row", gap: 5, alignItems: "center", height: phone.on ? 24 : 20, paddingLeft: live || icon ? 7 : 8, paddingRight: 8, borderRadius: 12, backgroundColor: p.bg, flexShrink: 0 }}>
			{live ? <ui.box style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: p.fg as Style["backgroundColor"], animation: { name: "pulse" } }} /> : null}
			{icon ? <ui.icon icon={icon} style={{ width: 11, height: 11, color: p.fg }} /> : null}
			<ui.text style={{ fontSize: "caption", fontWeight: 600, color: p.fg, whiteSpace: "nowrap" }}>{text}</ui.text>
		</ui.box>
	);
}

/** A dot of a tone: how a thread stands, at a glance. */
export function Dot({ tone, size = 7 }: { tone: PillTone | "idle"; size?: number }) {
	const c = tone === "accent" ? "accent" : tone === "amber" ? "amber" : tone === "red" ? "red" : tone === "green" ? "green" : "text3";
	return <ui.box style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: c, flexShrink: 0, opacity: tone === "idle" || tone === "muted" ? 0.6 : 1, boxShadow: tone === "accent" ? "0 0 0 3px accentSoft" : undefined }} />;
}

/** "1 needs you", "2 need you". */
export const needsWords = (n: number) => (n === 1 ? "1 needs you" : `${n} need you`);

/** What a member waits on the user for, in words: the kind of wait, never what it asks. */
export function waitWords(m: Member): string {
	if (m.status === "error") return "failed";
	return m.waiting === "question" ? "has a question" : m.waiting === "plan" ? "has a plan to approve" : "wants permission";
}

/** A crew thread's one tag, and the dot before it. */
export function tagOf(m: Member): { tone: PillTone; text: string; live?: boolean; request?: string } {
	if (m.archived) return { tone: "muted", text: m.requestState === "merged" ? "Merged" : "Done" };
	if (needsYou(m)) {
		const w = waitWords(m);
		return { tone: m.status === "error" ? "red" : "amber", text: w.charAt(0).toUpperCase() + w.slice(1) };
	}
	if (m.status === "starting" || m.status === "running") return { tone: "accent", text: "Working", live: true };
	if (m.requestState === "merged") return { tone: "muted", text: `${requestName(m.request!)} merged`, request: m.request };
	if (requestOpen(m)) return { tone: "green", text: `${requestName(m.request!)} to merge`, request: m.request };
	return { tone: "muted", text: "Idle" };
}

/** A time to come, short: 9:00 today, Mon 9:00 this week, Dec 20 past that. */
export function clock(t: number): string {
	const d = new Date(t), now = new Date(ui.now(60_000));
	const hm = `${d.getHours()}:${String(d.getMinutes()).padStart(2, "0")}`;
	if (d.toDateString() === now.toDateString()) return hm;
	if (t - now.getTime() < 6 * 86_400_000) return `${["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][d.getDay()]} ${hm}`;
	return `${["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][d.getMonth()]} ${d.getDate()}`;
}

/** What a bot is up to, from what Swarm tells of its threads and what Automations says wakes it: long for its row on the Bots page, short for the sidebar. */
export function statusLine(b: Bot, short = false): { text: string; tone: "amber" | "accent" | "red" | "idle" } {
	const o = own.get(b.id);
	if (o === null) return { text: "Its thread is gone", tone: "red" };
	const open = (crew.get(b.id) ?? []).filter((m) => !m.archived);
	const need = open.filter(needsYou);
	const busy = open.filter((m) => tagOf(m).tone === "accent");
	const working = busy.length ? `${busy.length} working` : o && (o.status === "running" || o.status === "starting") ? "Working" : "";
	if ((o && needsYou(o)) || need.length) {
		const n = need.length + (o && needsYou(o) ? 1 : 0);
		if (short) return { text: [needsWords(n), working].filter(Boolean).join(" · "), tone: "amber" };
		if (o && needsYou(o)) {
			const w = waitWords(o);
			return { text: w === "failed" ? "Its last turn failed" : w.charAt(0).toUpperCase() + w.slice(1) + (o.waiting === "question" ? " for you" : ""), tone: "amber" };
		}
		return { text: n === 1 ? `${need[0]!.title} needs you` : `${n} threads need you`, tone: "amber" };
	}
	if (working) return { text: !short && busy.length === 1 ? `${working} · ${busy[0]!.title}` : working, tone: "accent" };
	const ready = open.filter(requestOpen).length;
	const next = nextWake(b);
	const parts = ["Idle", ready ? `${ready} to merge` : "", next ? `next ${short ? "" : "run "}${clock(next)}` : ""];
	return { text: parts.filter(Boolean).join(" · "), tone: "idle" };
}

/** The colour a status line's words take. */
export const toneColor = (t: "amber" | "accent" | "red" | "idle") => (t === "idle" ? "text3" : t);

/** A crew thread's row: a dot of how it stands, its title and branch, one tag (its request's, which opens it); it opens the thread. */
export function memberRow(m: Member, divided: boolean, menu?: Child): Child {
	const t = tagOf(m);
	const tag = <Pill tone={t.tone} text={t.text} icon={t.request ? "pr" : undefined} />;
	return (
		<ui.box key={m.id} style={{ borderTop: divided && !phone.on ? "1px solid divider" : undefined }}>
			{insetLine(divided, 33)}
			<ui.pressable
				label={`${m.title}: ${t.text}`}
				onClick={() => ui.openThread(m.id)}
				style={{ flexDirection: "row", minHeight: phone.on ? 60 : 52, gap: 12, alignItems: "center", padding: phone.on ? "10 10 10 14" : "8 8 8 14", hover: { backgroundColor: "hover" }, active: { backgroundColor: "hover" }, transition: { duration: 110, colors: true } }}>
				<Dot tone={t.tone === "muted" ? "idle" : t.tone} />
				<ui.box style={{ flexGrow: 1, flexShrink: 1, minWidth: 0, gap: phone.on ? 4 : 2 }}>
					<ui.text style={{ ...line, color: m.archived ? "text2" : "text", fontWeight: 500 }}>{m.title}</ui.text>
					{phone.on ? <ui.box style={{ flexDirection: "row" }}>{tag}</ui.box> : m.branch ? <ui.text style={{ ...faint, ...line, fontFamily: "mono" }}>{m.branch}</ui.text> : null}
				</ui.box>
				{phone.on ? null : t.request ? (
					<ui.pressable label={`Open ${t.text.split(" ")[0]}`} href={t.request} style={{ borderRadius: 12, hover: { opacity: 0.8 } }}>
						{tag}
					</ui.pressable>
				) : (
					tag
				)}
				{menu}
				{phone.on ? <ui.icon icon="chevron-right" style={{ width: 12, height: 12, color: "text3" }} /> : null}
			</ui.pressable>
		</ui.box>
	);
}

/** Fills what has nothing to show: its icon bare, no box round it. */
export function empty(icon: IconName, heading: string, sub = "", action?: Child): Child {
	return (
		<ui.box style={{ alignSelf: "center", maxWidth: 360, padding: "s8 s4", gap: 6, alignItems: "center" }}>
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
		<ui.box key={label} style={{ flexDirection: "row", minHeight: 36, gap: 8, alignItems: "center", padding: "6 12", borderTop: divided ? "1px solid divider" : undefined }}>
			<ui.text style={{ ...faint, width: 96, flexShrink: 0 }}>{label}</ui.text>
			<ui.box style={{ flexDirection: "row", gap: 6, alignItems: "center", flexGrow: 1, flexShrink: 1, minWidth: 0 }}>{value}</ui.box>
		</ui.box>
	);
}

/** A section's small heading, with what goes at its end. */
export function heading(text: string, extra?: Child, end?: Child): Child {
	return (
		<ui.box style={{ flexDirection: "row", gap: 6, alignItems: "center", minHeight: phone.on ? 28 : 24 }}>
			<ui.text style={phone.on ? { fontSize: "caption", fontWeight: 600, color: "text3", textTransform: "uppercase", whiteSpace: "nowrap", paddingLeft: 4 } : { fontSize: "small", fontWeight: 600, color: "text2", whiteSpace: "nowrap" }}>{text}</ui.text>
			{extra}
			{end ? <ui.spacer /> : null}
			{end}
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

export const APPROVAL_NAMES: { [k: string]: string } = { ask: "Ask first", edits: "Accept edits", auto: "Auto", all: "Full access" };

export const agentName = (b: Bot) => [b.provider ? b.provider.charAt(0).toUpperCase() + b.provider.slice(1) : "The default agent", b.model, b.effort].filter(Boolean).join(" · ");
