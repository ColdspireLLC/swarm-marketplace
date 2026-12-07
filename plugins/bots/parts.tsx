// What the page and the thread's panel share: Swarm's page column and
// cards (as Requests and Automations draw them), a bot's avatar, a crew
// thread's row, and the projects' names.
import { call, ui, type Child, type IconName, type Style } from "swarm";
import type { Avatar } from "./avatar";
import { drawing, isFresh, LOOP_FRAMES, LOOP_MS, loopCols, loopFrame, meanwhile, nearPicture, OVERSCAN, picture, silhouette } from "./render";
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

// How it moves: while its bot works, the hop bot-avatars gives it, three
// hops round (the third with a shimmy), as frames the window steps through. Only
// then does it keep moving: a window draws every frame while anything
// animates, and a bot may sit idle in the sidebar for weeks. One that
// needs the user wobbles a few times as it's shown.

const WOBBLE = { keyframes: { "0%": { transform: "rotate(0deg)" }, "15%": { transform: "rotate(-7deg)" }, "35%": { transform: "rotate(6deg)" }, "55%": { transform: "rotate(-4deg)" }, "75%": { transform: "rotate(2deg)" }, "100%": { transform: "rotate(0deg)" } }, duration: 900, iterationCount: 3, delay: 200, easing: "ease-in-out" } as const;

/** The last picture each place that holds showed (BotAvatar's hold): a few places, one picture each. */
const held = new Map<string, Uint8Array | string>();

const steps = new Map<string, Style["animation"]>();
/** The loop's sheet stepped through, a frame at a time, for frames w by h points, from frame phase on: a row of bots doesn't hop in step. */
function play(w: number, h: number, phase: number): Style["animation"] {
	let a = steps.get(`${w}x${h}/${phase}`);
	if (!a) {
		const cols = loopCols();
		const keyframes: { [at: string]: { transform: string } } = {};
		const at = (j: number) => {
			const i = (j + phase) % LOOP_FRAMES;
			return { transform: `translate(${-(i % cols) * w}px, ${-Math.floor(i / cols) * h}px)` };
		};
		for (let i = 0; i < LOOP_FRAMES; i++) {
			// Held for its share, then the next at once.
			keyframes[`${((i / LOOP_FRAMES) * 100).toFixed(3)}%`] = at(i);
			keyframes[`${(((i + 1) / LOOP_FRAMES) * 100 - 0.01).toFixed(3)}%`] = at(i);
		}
		keyframes["100%"] = at(LOOP_FRAMES - 1);
		a = { keyframes, duration: LOOP_MS, iterationCount: "infinite", easing: "linear" } as Style["animation"];
		steps.set(`${w}x${h}/${phase}`, a);
	}
	return a;
}

/** Where in its loop a look starts: its own, the same each time. */
const phaseOf = (a: Avatar) => {
	let h = 7;
	for (const ch of a.type + a.color + a.hat + a.glasses) h = (h * 31 + ch.charCodeAt(0)) | 0;
	return Math.abs(h) % LOOP_FRAMES;
};

/** How a tile fades as its picture is on its way, and back. */
const PASS = { duration: 140 };

/**
 * A bot's avatar: its 3D character, bot-avatars' (render.ts), whole, on
 * nothing, drawn a little larger than its box so a hop isn't clipped. At
 * work it hops; idle it stands turned a little; its thread gone, it
 * sleeps (and dims); needing the user, it wobbles, with a dot on its
 * corner. Still keeps it from moving; bare leaves off the dot and the
 * dimming (a preview of how it looks in each mood). Hold names a place
 * that shows one look after another (the studio's stage): there, while a
 * new look is drawn, the same look drawn at another size shows larger, or
 * else the last look stays, rather than its outline. First puts its
 * pictures before any others waiting (the stage's, over its tiles'), and
 * a large one is shown at half its sharpness first, sooner; soon puts
 * them before the rest, after those. Res draws its still smaller than
 * it's shown.
 */
export function BotAvatar({ avatar, size = 28, mood = "idle", still, bare, hold, first, soon, res = 1 }: { avatar: Avatar; size?: number; mood?: Mood; still?: boolean; bare?: boolean; hold?: string; first?: boolean; soon?: boolean; res?: number }) {
	const cell = Math.round(size * OVERSCAN);
	const off = Math.round((size - cell) / 2);
	const moving = !still && mood === "working";
	const kind = mood === "gone" ? "sleeping" : mood === "working" ? "working" : mood === "needs" ? "worried" : "default";
	// The size its still is drawn at: its own, or less of it (res) where it's shown larger than it's looked at (a face's close-up).
	const at = Math.max(16, Math.round(size * res));
	// One just made, larger than a mark, is fetched hidden while what showed before stays: the window shows a grey box while it fetches one.
	let warmLoop: Uint8Array | string | null = null;
	let warmStill: Uint8Array | string | null = null;
	let loop = moving ? picture(avatar, size, "loop", false, first) : null;
	if (loop && size > 32 && isFresh(avatar, size, "loop")) [warmLoop, loop] = [loop, null];
	let src = loop ? null : picture(avatar, at, kind, true, first, soon);
	if (src && size > 32 && isFresh(avatar, at, kind)) [warmStill, src] = [src, null];
	if (!loop && !src && first && size >= 100) {
		// A large one that goes first is drawn at half its size before it, a few times sooner, and shown until its own is there.
		const half = Math.round(size / 2);
		const quick = picture(avatar, half, kind, true, true);
		if (quick && isFresh(avatar, half, kind)) warmStill ??= quick;
		else src = quick;
	}
	// A tile showing its last look while its new one is drawn is faint: on its way, not wrong.
	let passing = false;
	if (!loop && !src) {
		const was = hold ? held.get(`${hold}/${size}`) : undefined;
		src = (hold ? (nearPicture(avatar, kind, at) ?? was) : null) ?? meanwhile(avatar, at, kind);
		passing = !!hold && !first && !!src && src === was;
	}
	if (hold && src) held.set(`${hold}/${size}`, src);
	const lf = loopFrame(size);
	const sheet = { width: lf.w * loopCols(), height: lf.h * Math.ceil(LOOP_FRAMES / loopCols()) };
	const dot = Math.max(7, Math.round(size * 0.26));
	const box: Style = { position: "absolute", left: off, top: off, width: cell, height: cell, overflow: "hidden" };
	return (
		<ui.box label="" style={{ width: size, height: size, flexShrink: 0, position: "relative" }}>
			{loop ? (
				<ui.box style={{ ...box, top: off - lf.head, width: lf.w, height: lf.h }}>
					{/* The sheet in a box its size (an image is never wider than what holds it), moved a frame at a time under the clip; its frames have room above for the hop. */}
					<ui.box style={{ position: "absolute", left: 0, top: 0, ...sheet, animation: play(lf.w, lf.h, phaseOf(avatar)) }}>
						<ui.image src={loop} alt="" style={sheet} />
					</ui.box>
				</ui.box>
			) : src ? (
				<ui.box style={{ ...box, transformOrigin: "50% 80%", animation: !still && mood === "needs" ? WOBBLE : undefined, opacity: passing ? 0.5 : mood === "gone" && !bare ? 0.7 : undefined, transition: hold ? PASS : undefined }}>
					<ui.image src={src} alt="" style={{ width: cell, height: cell }} />
				</ui.box>
			) : (
				// While it's drawn (a moment, the first time): its outline in its colour, with its eyes; if it can't be, that for good.
				<ui.box style={{ ...box, opacity: drawing.failed ? 1 : 0.85 }}>
					<ui.image src={silhouette(avatar)} alt="" style={{ width: cell, height: cell }} />
				</ui.box>
			)}
			{warmLoop || warmStill ? (
				// Fetched, unseen, at the size it'll show at.
				<ui.box style={{ position: "absolute", left: 0, top: 0, width: 1, height: 1, overflow: "hidden", opacity: 0 }}>
					{warmLoop ? <ui.image key="loop" src={warmLoop} alt="" style={sheet} /> : null}
					{warmStill ? <ui.image key="still" src={warmStill} alt="" style={{ width: cell, height: cell }} /> : null}
				</ui.box>
			) : null}
			{(mood === "needs" || mood === "gone") && !bare ? <ui.box style={{ position: "absolute", right: -1, bottom: -1, width: dot, height: dot, borderRadius: dot / 2, backgroundColor: mood === "gone" ? "red" : "amber", boxShadow: "0 0 0 2px bg" }} /> : null}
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
