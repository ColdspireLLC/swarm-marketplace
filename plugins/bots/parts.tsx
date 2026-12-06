// What the page and the thread's panel share: Swarm's page column and
// cards (as Requests and Automations draw them), a bot's avatar, a crew
// thread's row, and the projects' names.
import { call, ui, type Child, type IconName, type Style } from "swarm";
import { colour, iconOf, type Avatar } from "./avatar";
import { ALL, avatarUrl, BODY, EYES, eyesAt, plush, REST, symbolAt, type Feeling } from "./plush";
import { crew, needsYou, own, standing, type Member } from "./crew";
import type { Bot } from "./store";

export const NAV = "bots";

export const faint: Style = { fontSize: "small", color: "text3", whiteSpace: "nowrap" };
export const soft: Style = { fontSize: "small", color: "text2" };
export const line: Style = { flexShrink: 1, minWidth: 0, textOverflow: "ellipsis", whiteSpace: "nowrap" };
/** Whether the surface being drawn is a phone's (args.compact "1"): a render sets it as it starts, and renders run one at a time. */
export const phone = { on: false };
export const setPhone = (args: { compact?: string }) => void (phone.on = args.compact === "1");

/** A card: a solid block of the page's field, no outline. */
const desktopCard: Style = { borderRadius: 14, backgroundColor: "field", overflow: "hidden" };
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

// How it moves. Only while it works does it keep moving (hopping, glancing
// round, blinking): a window draws every frame while anything animates,
// and a bot may sit idle in the sidebar for weeks. One that needs the user
// wobbles a few times for it as it's shown.

/** Keyframes of a transform, each "translate(x, y) scale(sx, sy)", as their functions must match from one to the next. */
const tf = (x: number, y: number, sx = 1, sy = 1) => ({ transform: `translate(${x}px, ${y}px) scale(${sx}, ${sy})` });

function hop(size: number) {
	const h = Math.max(1, Math.round(size * 0.1));
	return { keyframes: { "0%": tf(0, 0), "7%": tf(0, 0, 1.06, 0.93), "18%": tf(0, -h, 0.95, 1.06), "27%": tf(0, -h * 1.1), "38%": tf(0, 0, 1.07, 0.92), "47%": tf(0, 0, 0.98, 1.02), "55%": tf(0, 0), "100%": tf(0, 0) }, duration: 2200, iterationCount: "infinite", easing: "linear" } as const;
}

function look(size: number) {
	const d = Math.max(0.5, Math.round(size * 0.035 * 2) / 2);
	return { keyframes: { "0%": tf(0, 0), "8%": tf(-d, 0), "30%": tf(-d, 0), "37%": tf(d, 0), "62%": tf(d, 0), "70%": tf(0, 0), "100%": tf(0, 0) }, duration: 5200, iterationCount: "infinite", easing: "ease-in-out" } as const;
}

const blink = (delay: number) => ({ keyframes: { "0%": tf(0, 0), "88%": tf(0, 0), "92%": tf(0, 0, 1, 0.12), "96%": tf(0, 0), "100%": tf(0, 0) }, duration: 3400, iterationCount: "infinite", delay, easing: "linear" }) as const;

const WOBBLE = { keyframes: { "0%": { transform: "rotate(0deg)" }, "15%": { transform: "rotate(-7deg)" }, "35%": { transform: "rotate(6deg)" }, "55%": { transform: "rotate(-4deg)" }, "75%": { transform: "rotate(2deg)" }, "100%": { transform: "rotate(0deg)" } }, duration: 900, iterationCount: 3, delay: 200, easing: "ease-in-out" } as const;

/** A number of its own for a look: so that a row of bots doesn't blink in step. */
const seed = (s: string) => {
	let h = 7;
	for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
	return Math.abs(h);
};

/**
 * A bot's avatar: its plush character, whole, on nothing, drawn by
 * plush.wasm at twice the size shown for a sharp display: one picture,
 * or, while it moves, two (its eyes apart, to glance and blink). A symbol
 * or an emoji takes its face's place. It hops while the bot works,
 * sleeps while its thread is gone, and frets while it needs the user,
 * with a dot on its corner. Still keeps it from moving.
 */
export function BotAvatar({ avatar, size = 28, mood = "idle", still }: { avatar: Avatar; size?: number; mood?: Mood; still?: boolean }) {
	const px = Math.min(512, Math.ceil((size * 2) / 4) * 4);
	const over = avatar.face === "icon" || avatar.face === "emoji";
	const feeling: Feeling = mood === "needs" || mood === "gone" ? mood : "";
	const moving = !still && mood === "working";
	const apart = moving && !over && avatar.face !== "none";
	const src = avatarUrl(avatar, px, apart ? BODY | REST : ALL, feeling);
	const dot = Math.max(7, Math.round(size * 0.26));
	const mark = mood === "needs" || mood === "gone" ? <ui.box style={{ position: "absolute", right: -1, bottom: -1, width: dot, height: dot, borderRadius: dot / 2, backgroundColor: mood === "gone" ? "red" : "amber", boxShadow: "0 0 0 2px bg" }} /> : null;
	if (!src)
		// Until plush.wasm is here (a moment as the plugin starts), or if it can't load: a soft ball of its colour.
		return (
			<ui.box label="" style={{ width: size, height: size, flexShrink: 0, position: "relative", alignItems: "center", justifyContent: "center" }}>
				<ui.box style={{ width: Math.round(size * 0.72), height: Math.round(size * 0.68), borderRadius: size, backgroundColor: colour(avatar.color).hex as Style["backgroundColor"], opacity: plush.failed ? 1 : 0.35 }} />
				{mark}
			</ui.box>
		);
	const sym = over ? symbolAt(avatar) : null;
	const full: Style = { position: "absolute", left: 0, top: 0, width: size, height: size };
	return (
		<ui.box label="" style={{ width: size, height: size, flexShrink: 0, position: "relative" }}>
			<ui.box style={{ ...full, transformOrigin: "50% 92%", animation: moving ? hop(size) : !still && mood === "needs" ? WOBBLE : undefined, opacity: mood === "gone" ? 0.62 : undefined }}>
				<ui.image src={src} alt="" style={full} />
				{apart ? (
					<ui.box style={{ ...full, animation: look(size) }}>
						<ui.box style={{ ...full, transformOrigin: `50% ${Math.round(eyesAt(avatar) * 100)}%`, animation: blink(seed(avatar.color + avatar.shape + avatar.face) % 1700) }}>
							<ui.image src={avatarUrl(avatar, px, EYES)} alt="" style={full} />
						</ui.box>
					</ui.box>
				) : null}
				{sym ? (
					<ui.box style={{ position: "absolute", left: 0, right: 0, top: Math.round(size * (sym.y - 0.2)), height: Math.round(size * 0.4), alignItems: "center", justifyContent: "center" }}>
						{avatar.face === "emoji" ? (
							<ui.text style={{ fontSize: Math.round(size * 0.32), lineHeight: 1 }}>{avatar.emoji || "🤖"}</ui.text>
						) : (
							<ui.icon icon={iconOf(avatar)} style={{ width: Math.round(size * 0.32), height: Math.round(size * 0.32), color: sym.light ? "#F4F2EE" : "#1B1A2E" }} />
						)}
					</ui.box>
				) : null}
			</ui.box>
			{mark}
		</ui.box>
	);
}

/** A colour mixed into the page's, opaque: a stage or a band tinted after a bot, never see-through. */
export const wash = (hex: string, pct = 14) => `color-mix(in srgb, ${hex} ${pct}%, bg)` as Style["backgroundColor"];

export type PillTone = "accent" | "amber" | "red" | "green" | "muted";
const PILL: { [t in PillTone]: { bg: Style["backgroundColor"]; fg: Style["color"] } } = {
	accent: { bg: "accent", fg: "accentText" },
	amber: { bg: "amber", fg: "#1c1404" },
	red: { bg: "red", fg: "#ffffff" },
	green: { bg: "green", fg: "#ffffff" },
	// A shade darker than the cards it sits on (theirs is the field), opaque.
	muted: { bg: "color-mix(in srgb, text 10%, bg)" as Style["backgroundColor"], fg: "text2" },
};

/** A badge, solid: its tone's colour filled, its words on it. */
export function Pill({ tone, text, live }: { tone: PillTone; text: string; live?: boolean }) {
	const p = PILL[tone];
	return (
		<ui.box label={text} style={{ flexDirection: "row", gap: 5, alignItems: "center", height: 20, paddingLeft: live ? 7 : 8, paddingRight: 8, borderRadius: 10, backgroundColor: p.bg, flexShrink: 0 }}>
			{live ? <ui.box style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: p.fg as Style["backgroundColor"], animation: { name: "pulse" } }} /> : null}
			<ui.text style={{ fontSize: "caption", fontWeight: 600, color: p.fg, whiteSpace: "nowrap" }}>{text}</ui.text>
		</ui.box>
	);
}

/** A number and what it counts, on a solid block of the page's field. */
export function Stat({ value, label, tone }: { value: number; label: string; tone?: "accent" | "amber" | "green" }) {
	return (
		<ui.box key={label} style={{ flexGrow: 1, flexBasis: 0, minWidth: 0, gap: 2, padding: "10 12", borderRadius: 12, backgroundColor: "field" }}>
			<ui.text style={{ fontSize: 20, fontWeight: 600, color: value && tone ? tone : "text" }}>{String(value)}</ui.text>
			<ui.text style={{ fontSize: "small", color: "text2", ...line }}>{label}</ui.text>
		</ui.box>
	);
}



/** A crew thread's row: how it stands, its title, its request; it opens the thread. */
export function memberRow(m: Member, divided: boolean, menu?: Child): Child {
	const s = standing(m);
	const working = s.tone === "accent";
	return (
		<ui.box key={m.id} style={{ borderTop: divided && !phone.on ? "1px solid divider" : undefined }}>
			{insetLine(divided, 38)}
			<ui.pressable
				label={`${m.title}: ${s.label}`}
				onClick={() => ui.openThread(m.id)}
				style={{ flexDirection: "row", minHeight: phone.on ? 52 : 40, gap: 10, alignItems: "center", padding: phone.on ? "8 8 8 14" : "6 6 6 12", hover: { backgroundColor: "hover" }, active: { backgroundColor: "hover" }, transition: { duration: 110, colors: true } }}>
				<ui.box style={{ flexGrow: 1, flexShrink: 1, minWidth: 0, gap: 2 }}>
					<ui.text style={{ ...line, color: m.archived ? "text2" : "text", fontWeight: needsYou(m) ? 500 : 400 }}>{m.title}</ui.text>
					{m.branch && phone.on ? <ui.text style={{ ...faint, ...line }}>{m.branch}</ui.text> : null}
				</ui.box>
				{m.branch && !phone.on ? <ui.text style={{ ...faint, ...line, maxWidth: 160, fontFamily: "mono" }}>{m.branch}</ui.text> : null}
				{s.tone === "muted" ? <ui.text style={{ ...faint }}>{s.label}</ui.text> : <Pill tone={s.tone} text={s.label} live={working} />}
				{m.request ? <ui.iconButton icon="pr" label="Open its request" href={m.request} /> : null}
				{menu}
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

/** What a bot's crew is up to, in a few words: "2 working · 1 needs you". */
export function crewLine(list: Member[] | undefined): string {
	const open = (list ?? []).filter((m) => !m.archived);
	if (!open.length) return "No crew at work";
	const working = open.filter((m) => standing(m).tone === "accent").length;
	const need = open.filter(needsYou).length;
	const rest = open.length - working - need;
	return [working && `${working} working`, need && `${need} need${need === 1 ? "s" : ""} you`, rest && `${rest} idle`].filter(Boolean).join(" · ");
}

export const APPROVAL_NAMES: { [k: string]: string } = { ask: "Ask first", edits: "Accept edits", auto: "Auto", all: "Full access" };

export const agentName = (b: Bot) => [b.provider ? b.provider.charAt(0).toUpperCase() + b.provider.slice(1) : "The default agent", b.model, b.effort].filter(Boolean).join(" · ");
