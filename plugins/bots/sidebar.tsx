// The bots in the sidebar, over the threads, as Capy lists its Captains
// first: a section in the thread list's slot "top", a row each with its
// avatar, which breathes while it works, its name, and what it's up to.
// A row opens its chat; under it, its crew at work, as Capy nests a
// Captain's crew under it. Their threads the list then leaves out (its
// rpc "claim", made again each minute while there are bots), so a bot and
// its crew show once, in their place; turned off, the plugin's claim runs
// out, and they're threads in the list again.
import { rpc, ui, type Child } from "swarm";
import { crew, needsYou, own, standing, type Member } from "./crew";
import { openForm } from "./form";
import { needCount } from "./page";
import { BotAvatar, crewLine, line, moodOf, NAV, setPhone } from "./parts";
import { bots, type Bot } from "./store";

/** How often the claim on the bots' threads is made again: well within the list's CLAIM_FOR. */
export const CLAIM_EVERY = 60_000;

const view = ui.store({ folded: false });

/** What a bot is up to, in a few words, and its colour. */
function doing(b: Bot): { text: string; color: "amber" | "accent" | "text3" | "red" } {
	const mood = moodOf(b);
	if (mood === "gone") return { text: "Its thread is gone", color: "red" };
	if (mood === "needs") {
		const n = needCount(b);
		return { text: n === 1 ? "Needs you" : `${n} things need you`, color: "amber" };
	}
	const list = crew.get(b.id) ?? [];
	if (mood === "working") {
		const o = own.get(b.id);
		const busy = list.filter((m) => !m.archived && standing(m).tone === "accent").length;
		return { text: busy ? `${busy} crew working` : o && standing(o).tone === "accent" ? "Thinking…" : crewLine(list), color: "accent" };
	}
	const open = list.filter((m) => !m.archived).length;
	return { text: [b.role, open ? `${open} crew` : ""].filter(Boolean).join(" · ") || "Idle", color: "text3" };
}

function rank(b: Bot): number {
	const m = moodOf(b);
	return m === "needs" ? 0 : m === "working" ? 1 : m === "gone" ? 3 : 2;
}

function row(b: Bot, selected: string, compact: boolean): Child {
	const on = selected === b.thread;
	const d = doing(b);
	const n = needCount(b);
	return (
		<ui.pressable
			key={b.id}
			label={`${b.name}: ${d.text}`}
			checked={on}
			onClick={() => ui.openThread(b.thread)}
			style={{
				flexDirection: "row",
				gap: 10,
				alignItems: "center",
				minHeight: compact ? 60 : 48,
				padding: compact ? "8 12" : "6 8",
				borderRadius: compact ? 12 : "control",
				hover: { backgroundColor: "hover" },
				active: { backgroundColor: "hover" },
				checked: { backgroundColor: "selected" },
				transition: { duration: 110, colors: true },
			}}>
			<BotAvatar avatar={b.avatar} size={compact ? 36 : 30} mood={moodOf(b)} hold={"b:" + b.id} />
			<ui.box style={{ flexGrow: 1, flexShrink: 1, minWidth: 0, gap: 1 }}>
				<ui.text style={{ fontWeight: 500, ...line }}>{b.name}</ui.text>
				<ui.text style={{ fontSize: "small", color: d.color, ...line }}>{d.text}</ui.text>
			</ui.box>
			{n > 1 ? (
				<ui.box style={{ minWidth: 18, height: 18, borderRadius: 9, paddingLeft: 5, paddingRight: 5, backgroundColor: "amber", alignItems: "center", justifyContent: "center" }}>
					<ui.text style={{ fontSize: "caption", fontWeight: 600, color: "#1a1206" }}>{String(n)}</ui.text>
				</ui.box>
			) : null}
		</ui.pressable>
	);
}

/** The crew a bot's row shows under it, the rest a "more" that opens its page. */
export const CREW_SHOWN = 5;

const rankMember = (m: Member) => (needsYou(m) ? 0 : standing(m).tone === "accent" ? 1 : 2);

/** A crew thread under its bot: how it stands, as a dot (a spinner while it works), and its title; it opens the thread. */
function crewRow(m: Member, selected: string, compact: boolean): Child {
	const s = standing(m);
	const dot = s.tone === "amber" ? "amber" : s.tone === "red" ? "red" : s.tone === "green" ? "green" : "text3";
	return (
		<ui.pressable
			key={m.id}
			label={`${m.title}: ${s.label}`}
			checked={selected === m.id}
			onClick={() => ui.openThread(m.id)}
			style={{ flexDirection: "row", gap: 8, alignItems: "center", minHeight: compact ? 44 : 28, paddingLeft: compact ? 60 : 48, paddingRight: 8, borderRadius: compact ? 10 : "control", hover: { backgroundColor: "hover" }, active: { backgroundColor: "hover" }, checked: { backgroundColor: "selected" }, transition: { duration: 110, colors: true } }}>
			<ui.box style={{ width: 12, alignItems: "center", flexShrink: 0 }}>
				{s.tone === "accent" ? <ui.spinner tone="accent" /> : <ui.box style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: dot }} />}
			</ui.box>
			<ui.text style={{ fontSize: "small", color: needsYou(m) ? "text" : "text2", fontWeight: needsYou(m) ? 500 : 400, ...line }}>{m.title}</ui.text>
		</ui.pressable>
	);
}

function crewOf(b: Bot, selected: string, compact: boolean): Child[] {
	const open = (crew.get(b.id) ?? []).filter((m) => !m.archived).sort((x, y) => rankMember(x) - rankMember(y));
	if (!open.length) return [];
	// The one on screen shows even past the first few.
	const shown = open.slice(0, CREW_SHOWN);
	const sel = open.find((m) => m.id === selected);
	if (sel && !shown.includes(sel)) shown.push(sel);
	const rest = open.length - shown.length;
	return [
		...shown.map((m) => crewRow(m, selected, compact)),
		rest > 0 ? (
			<ui.pressable key={b.id + "-more"} label={`${rest} more of ${b.name}'s crew`} onClick={() => ui.navTo(NAV, "b/" + b.id, { title: b.name })} style={{ minHeight: compact ? 40 : 26, paddingLeft: compact ? 80 : 68, justifyContent: "center", borderRadius: "control", hover: { backgroundColor: "hover" } }}>
				<ui.text style={{ fontSize: "small", color: "text3" }}>{`${rest} more`}</ui.text>
			</ui.pressable>
		) : null,
	];
}

function section(selected: string, compact: boolean): Child {
	const all = [...bots.values()].sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name));
	if (!all.length) return null;
	const need = all.filter((b) => moodOf(b) === "needs").length;
	return (
		<ui.box style={{ gap: 1, flexGrow: 1, alignSelf: "stretch", paddingBottom: 8, marginBottom: 6, borderBottom: "1px solid divider" }}>
			<ui.box style={{ flexDirection: "row", alignItems: "center", gap: 2, height: compact ? 36 : 28, paddingLeft: compact ? 12 : 8 }}>
				<ui.pressable label={view.folded ? "Show the bots" : "Fold the bots"} checked={!view.folded} onClick={() => void (view.folded = !view.folded)} style={{ flexDirection: "row", gap: 4, alignItems: "center", flexGrow: 1, height: "100%" }}>
					<ui.text style={{ fontSize: "caption", fontWeight: 600, color: "text3", textTransform: "uppercase", letterSpacing: 0.4 }}>Bots</ui.text>
					{view.folded && need ? <ui.box style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: "amber", marginLeft: 4 }} /> : null}
					<ui.icon icon={view.folded ? "chevron-right" : "chevron-down"} style={{ width: 10, height: 10, color: "text3" }} />
				</ui.pressable>
				<ui.iconButton icon="plus" label="New bot" onClick={() => openForm()} style={{ width: 24, height: 24 }} />
				<ui.iconButton icon="arrow-right" label="All bots" href={`swarm://plugin/${NAV}`} style={{ width: 24, height: 24 }} />
			</ui.box>
			{view.folded ? null : all.map((b) => [row(b, selected, compact), ...crewOf(b, selected, compact)])}
		</ui.box>
	);
}

let claimed = "";
let timer: number | undefined;
let warned = false;

/** Tells the list which threads the section shows: now, as the bots change, and each minute after. */
export async function claim(force = false) {
	// Each bot's thread, and its crew at work, which show under it.
	const ids = [...bots.values()].flatMap((b) => [b.thread, ...(crew.get(b.id) ?? []).filter((m) => !m.archived).map((m) => m.id)]).filter(Boolean).sort();
	const key = ids.join(",");
	if (!force && key === claimed) return;
	claimed = key;
	try {
		await rpc.call("thread-list", "claim", { threads: ids });
	} catch (e) {
		// Another thread list, or none granted: the bots' threads stay in it as well.
		if (!warned) console.log(`Bots: the thread list didn't take its claim: ${e instanceof Error ? e.message : e}`);
		warned = true;
	}
}

export function registerSidebar() {
	ui.fill("thread-list.top", {
		render: ({ args }) => {
			setPhone(args);
			return section(String(args.selected ?? ""), args.compact === "1");
		},
	});
	if (timer === undefined) timer = setInterval(() => void claim(true), CLAIM_EVERY);
}

