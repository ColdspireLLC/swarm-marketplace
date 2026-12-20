// The Bots page, laid out as Automations': the bots in one island, the
// one opened beside it while there's room (alone in a narrow window), and
// the form in that place. Over the bots, what needs the user, each by the
// kind of wait (never what it asks: that's its thread's). A bot's page is
// its header (who it is, what it's up to in a line of counts, Chat and
// Customize), then its tabs: its crew, its rules and notes (each edited in
// place), its schedules, and the ways to reach it. Chatting with it is its
// thread.
// Paths: "" the list, "b/ID" a bot, "new" the form.
import { call, ui, type Child, type IconName, type ThreadInfo } from "swarm";
import { configured, emberAddress, flux, introduce, refreshFlux, SERVICE_NAMES, SERVICES, type Service } from "./connectors";
import { adopt, BotError, deleteBot, demote, release, rotateKey, tell, USER, writeDrive } from "./bots";
import { hookUrl } from "./cli";
import { crew, hook, learnWakes, needsYou, own, refreshBot, wakes, type Member } from "./crew";
import { Form, openForm } from "./form";
import { agentName, APPROVAL_NAMES, BotAvatar, cardStyle, clock, columnStyle, Dot, empty, fact, faint, heading, line, memberRow, moodOf, NAV, needsWords, phone, Pill, project, projectNames, setPhone, soft, stageWash, statusLine, tagOf, title, toneColor, top, waitWords } from "./parts";
import { bots, DRIVE_MAX, type Bot, type DriveFile } from "./store";
import { TEMPLATES } from "./templates";
import { tint } from "./avatar";
import { openLook, readyLook } from "./look";

type Tab = "crew" | "drive" | "wakes" | "ways";
/** The tab a bot's page shows, the file of its drive and what's typed into it: each window's own. */
const view = ui.store({ tab: "crew" as Tab, file: "rules" as DriveFile, editing: "" as "" | DriveFile, text: "", bot: "", error: "", showDone: false }, { window: true });

const err = (e: unknown) => ui.toast(e instanceof BotError ? e.message : String(e));

/** The threads of each bot's project that could join its crew, read as its page opens. */
const candidates = ui.store(new Map<string, ThreadInfo[]>(), { shallow: true });
const asked = new Map<string, number>();
async function learnCandidates(b: Bot) {
	const list = await call("Threads", { project: b.project }).catch(() => [] as ThreadInfo[]);
	const taken = new Set([...bots.values()].map((x) => x.thread));
	candidates.set(
		b.id,
		list.filter((t) => !t.archived && !t.hidden && !taken.has(t.id) && t.parent !== b.thread).slice(0, 30),
	);
}

function when(t: number): string {
	const d = t - ui.now(60_000);
	if (d < 60_000) return "in under a minute";
	const m = Math.round(d / 60_000);
	return m < 60 ? `in ${m}m` : m < 48 * 60 ? `in ${Math.round(m / 60)}h` : `in ${Math.round(m / 1440)}d`;
}

function wakesTab(b: Bot): Child {
	const list = wakes.get(b.id);
	const ask = `Every weekday at 9, check the open requests and tell me what needs me.`;
	return (
		<ui.box key="wakes" style={{ gap: 16 }}>
			{list?.length ? (
				<ui.box style={cardStyle()}>
					{list.map((w, i) => (
						<ui.pressable key={w.id} label={`${w.name}: ${w.schedule}`} href={w.href} style={{ flexDirection: "row", gap: 12, alignItems: "center", minHeight: phone.on ? 60 : 52, padding: "8 12", borderTop: i && !phone.on ? "1px solid divider" : undefined, hover: { backgroundColor: "hover" } }}>
							<ui.icon icon="clock" style={{ width: 14, height: 14, color: w.state === "failing" ? "red" : "text2", flexShrink: 0 }} />
							<ui.box style={{ flexGrow: 1, flexShrink: 1, minWidth: 0, gap: 2 }}>
								<ui.text style={{ ...line, fontWeight: 500 }}>{w.name}</ui.text>
								<ui.text style={{ ...faint, ...line }}>{[w.schedule, w.state !== "paused" && w.nextAt ? `next ${when(w.nextAt)}` : ""].filter(Boolean).join(" · ")}</ui.text>
							</ui.box>
							{w.state === "failing" ? <Pill tone="red" text="Failing" /> : w.state === "running" ? <Pill tone="accent" text="Running" live /> : w.state === "paused" ? <Pill tone="muted" text="Paused" /> : null}
							<ui.icon icon="chevron-right" style={{ width: 12, height: 12, color: "text3" }} />
						</ui.pressable>
					))}
				</ui.box>
			) : list === undefined ? null : (
				<ui.box style={cardStyle()}>{empty("clock", "No schedules yet", list === null ? `Schedules are the Automations plugin's, which can't list ${b.name}'s here: install it, or let Bots ask it in Settings, Plugins, Bots.` : `Nothing wakes ${b.name} on its own yet.`)}</ui.box>
			)}
			<ui.box style={{ flexDirection: "row", gap: 12, alignItems: "center", padding: "12 14", borderRadius: 12, backgroundColor: "field" }}>
				<ui.box style={{ flexGrow: 1, flexShrink: 1, minWidth: 0, gap: 3 }}>
					<ui.text style={{ fontWeight: 500 }}>{`Add one by asking ${b.name}`}</ui.text>
					<ui.text style={{ ...soft, whiteSpace: "normal" }}>{`"${ask}"`}</ui.text>
				</ui.box>
				<ui.button kind="secondary" size="sm" icon="message" onClick={() => void tell(b, ask, USER).then(() => ui.openThread(b.thread), err)}>
					{`Ask ${b.name}`}
				</ui.button>
			</ui.box>
			{list?.length ? <ui.text style={faint}>Schedules are the Automations plugin's: each opens there.</ui.text> : null}
		</ui.box>
	);
}

/** How many of a bot's threads need the user: its own, waiting on them, and its crew's. */
export function needCount(b: Bot): number {
	const o = own.get(b.id);
	return (crew.get(b.id) ?? []).filter(needsYou).length + (o && needsYou(o) ? 1 : 0);
}

// The list.

function row(b: Bot, chosen: boolean): Child {
	const st = statusLine(b);
	// What wakes it, for its line: asked at most once a minute.
	void learnWakes(b);
	return (
		<ui.pressable
			key={b.id}
			label={b.name}
			checked={chosen}
			onClick={() => ui.navTo(NAV, chosen ? "" : "b/" + b.id, { title: b.name })}
			style={{ minHeight: phone.on ? 68 : 68, width: "100%", flexDirection: "row", gap: 12, alignItems: "center", padding: phone.on ? "10 14" : "10 12 10 10", borderRadius: phone.on ? 0 : 12, borderTop: undefined, hover: { backgroundColor: chosen ? "selected" : "hover" }, active: { backgroundColor: "selected" }, checked: { backgroundColor: "selected" }, transition: { duration: 110, colors: true } }}>
			<BotAvatar avatar={b.avatar} size={phone.on ? 46 : 48} mood={moodOf(b)} hold={"b:" + b.id} bare />
			<ui.box style={{ flexGrow: 1, flexShrink: 1, minWidth: 0, gap: 3 }}>
				<ui.box style={{ flexDirection: "row", gap: 6, alignItems: "baseline" }}>
					<ui.text style={{ fontWeight: 600, flexShrink: 0 }}>{b.name}</ui.text>
					{b.role ? <ui.text style={{ ...soft, ...line }}>{b.role}</ui.text> : null}
				</ui.box>
				<ui.box style={{ flexDirection: "row", gap: 6, alignItems: "center", minWidth: 0 }}>
					<Dot tone={st.tone} size={6} />
					<ui.text style={{ fontSize: "small", color: toneColor(st.tone), ...line }}>{st.text}</ui.text>
				</ui.box>
			</ui.box>
			{phone.on ? <ui.icon icon="chevron-right" style={{ width: 12, height: 12, color: "text3" }} /> : null}
		</ui.pressable>
	);
}

/** What waits on the user across the bots, by the kind of wait: a bot's own thread, or one of its crew. */
function waiting(): { b: Bot; m: Member; own: boolean }[] {
	const out: { b: Bot; m: Member; own: boolean }[] = [];
	for (const b of bots.values()) {
		const o = own.get(b.id);
		if (o && needsYou(o)) out.push({ b, m: o, own: true });
		for (const m of crew.get(b.id) ?? []) if (needsYou(m)) out.push({ b, m, own: false });
	}
	return out;
}

function inbox(): Child {
	const list = waiting();
	if (!list.length) return null;
	return (
		<ui.box key="inbox" style={{ gap: 8 }}>
			<ui.box style={{ flexDirection: "row", gap: 6, alignItems: "center", paddingLeft: phone.on ? 4 : 8 }}>
				<Dot tone="amber" size={6} />
				<ui.text style={{ fontSize: phone.on ? "caption" : "small", fontWeight: 600, color: "amber", textTransform: phone.on ? "uppercase" : undefined }}>Needs you</ui.text>
				<ui.text style={{ ...faint, fontWeight: 500 }}>{String(list.length)}</ui.text>
			</ui.box>
			<ui.box style={{ borderRadius: 12, backgroundColor: "amberSoft", border: "1px solid color-mix(in srgb, amber 26%, transparent)", overflow: "hidden" }}>
				{list.map(({ b, m, own: mine }, i) => (
					<ui.pressable key={m.id} label={`${b.name}${mine ? "" : "'s crew"} ${waitWords(m)}`} onClick={() => ui.openThread(m.id)} style={{ flexDirection: "row", gap: 10, alignItems: "center", padding: phone.on ? "12 14" : "10 12", borderTop: i ? "1px solid color-mix(in srgb, amber 22%, transparent)" : undefined, hover: { backgroundColor: "hover" } }}>
						<BotAvatar avatar={b.avatar} size={phone.on ? 32 : 28} still bare />
						<ui.box style={{ flexGrow: 1, flexShrink: 1, minWidth: 0, gap: 2 }}>
							<ui.box style={{ flexDirection: "row", minWidth: 0 }}>
								<ui.text style={{ fontWeight: 600, flexShrink: 0 }}>{mine ? b.name : `${b.name}'s`}</ui.text>
								<ui.text style={line}>{mine ? ` ${waitWords(m)}` : ` crew ${waitWords(m)}`}</ui.text>
							</ui.box>
							<ui.text style={{ ...soft, ...line }}>{mine ? "In its own thread" : m.title}</ui.text>
						</ui.box>
						{phone.on ? <ui.icon icon="chevron-right" style={{ width: 12, height: 12, color: "text3" }} /> : (
							<ui.button kind="secondary" size="sm" onClick={() => ui.openThread(m.id)}>
								{m.waiting === "question" ? "Answer" : "Open"}
							</ui.button>
						)}
					</ui.pressable>
				))}
			</ui.box>
		</ui.box>
	);
}

/** A persona to start from: its avatar on a stage of its colours, its name and role, what it does. */
function templateCard(t: (typeof TEMPLATES)[number]): Child {
	const hue = tint(t.avatar);
	if (phone.on)
		return (
			<ui.pressable key={t.id} label={`${t.name}, ${t.role}: ${t.blurb}`} onClick={() => openForm({ template: t.id })} style={{ flexDirection: "row", gap: 14, alignItems: "center", padding: "10 14 10 10", hover: { backgroundColor: "hover" } }}>
				<ui.box style={{ width: 64, height: 64, borderRadius: 16, backgroundImage: stageWash(hue), alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
					<BotAvatar avatar={t.avatar} size={52} still />
				</ui.box>
				<ui.box style={{ flexGrow: 1, flexShrink: 1, minWidth: 0, gap: 3 }}>
					<ui.box style={{ flexDirection: "row", gap: 6, alignItems: "baseline" }}>
						<ui.text style={{ fontWeight: 600 }}>{t.name}</ui.text>
						<ui.text style={{ ...soft, ...line }}>{t.role}</ui.text>
					</ui.box>
					<ui.text style={{ ...soft, whiteSpace: "normal" }}>{t.blurb}</ui.text>
				</ui.box>
			</ui.pressable>
		);
	return (
		<ui.pressable
			key={t.id}
			label={`${t.name}, ${t.role}: ${t.blurb}`}
			onClick={() => openForm({ template: t.id })}
			style={{ flexDirection: "column", alignItems: "stretch", flexGrow: 1, flexBasis: 0, minWidth: 150, borderRadius: 16, overflow: "hidden", border: "1px solid border", backgroundColor: "bg", hover: { borderColor: "borderStrong" }, transition: { duration: 140, colors: true } }}>
			<ui.box style={{ height: 150, backgroundImage: stageWash(hue), alignItems: "center", justifyContent: "flex-end", paddingBottom: 6, position: "relative" }}>
				<ui.box style={{ position: "absolute", left: "50%", marginLeft: -42, bottom: 8, width: 84, height: 10, borderRadius: 10, backgroundColor: "rgba(0,0,0,0.12)" }} />
				<BotAvatar avatar={t.avatar} size={112} mood="idle" still />
			</ui.box>
			<ui.box style={{ padding: "14 16 16 16", gap: 6, flexGrow: 1 }}>
				<ui.box style={{ flexDirection: "row", gap: 6, alignItems: "baseline" }}>
					<ui.text style={{ fontWeight: 600 }}>{t.name}</ui.text>
					<ui.text style={{ ...soft, ...line }}>{t.role}</ui.text>
				</ui.box>
				<ui.text style={{ ...soft, flexGrow: 1 }}>{t.blurb}</ui.text>
				<ui.box style={{ flexDirection: "row", gap: 4, alignItems: "center", marginTop: 6 }}>
					<ui.text style={{ fontSize: "small", fontWeight: 500, color: "accent" }}>{`Start with ${t.name}`}</ui.text>
					<ui.icon icon="arrow-right" style={{ width: 12, height: 12, color: "accent" }} />
				</ui.box>
			</ui.box>
		</ui.pressable>
	);
}

function newMenu(): Child {
	return (
		<ui.menu wide label="New bot" icon="plus" kind="primary" size={phone.on ? "md" : "sm"} tooltip="New bot" style={phone.on ? { alignSelf: "stretch" } : undefined}>
			<ui.item icon="plus" label="A bot of your own" detail="Its name, its look, what it's for" onClick={() => openForm()} />
			<ui.separator />
			<ui.heading>Start from</ui.heading>
			{TEMPLATES.map((t) => (
				<ui.item key={t.id} icon={t.icon} label={`${t.name}, ${t.role}`} detail={t.blurb} onClick={() => openForm({ template: t.id })} />
			))}
		</ui.menu>
	);
}

/** Said over the page while the bots aren't told who they are: Bots' message hook isn't granted. */
function hookWarning(): Child {
	if (!hook.missing) return null;
	return (
		<ui.box key="hook" style={{ flexDirection: "row", gap: 10, alignItems: "flex-start", padding: "12 14", borderRadius: 12, backgroundColor: "amberSoft", border: "1px solid color-mix(in srgb, amber 26%, transparent)" }}>
			<ui.box style={{ width: 20, height: 20, borderRadius: 10, backgroundColor: "amber", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
				<ui.icon icon="alert" style={{ width: 12, height: 12, color: "bg" }} />
			</ui.box>
			<ui.box style={{ flexGrow: 1, flexShrink: 1, minWidth: 0, gap: 3 }}>
				<ui.text style={{ fontWeight: 600 }}>Your bots aren't told who they are</ui.text>
				<ui.text style={soft}>Bots isn't told of their messages, so they get neither their instructions nor their rules and notes. Grant Bots its message hook in Settings, Plugins, Bots.</ui.text>
			</ui.box>
		</ui.box>
	);
}

/** No bots yet: what one is, the personas to start from, and what it does. */
function firstRun(): Child {
	const feat = (icon: IconName, head: string, sub: string) => (
		<ui.box key={head} style={{ flexDirection: "row", gap: 12, alignItems: "flex-start", flexGrow: 1, flexBasis: 0, minWidth: 0 }}>
			<ui.icon icon={icon} style={{ width: 16, height: 16, color: "text2", marginTop: 1, flexShrink: 0 }} />
			<ui.box style={{ gap: 2, flexShrink: 1, minWidth: 0 }}>
				<ui.text style={{ fontWeight: 600 }}>{head}</ui.text>
				<ui.text style={soft}>{sub}</ui.text>
			</ui.box>
		</ui.box>
	);
	return (
		<ui.box style={{ gap: phone.on ? 20 : 36, paddingTop: phone.on ? 8 : 40 }}>
			<ui.box style={{ flexDirection: phone.on ? "column" : "row", gap: phone.on ? 12 : 24, alignItems: phone.on ? "stretch" : "flex-end" }}>
				<ui.box style={{ gap: 10, flexGrow: 1, flexShrink: 1, minWidth: 0 }}>
					<ui.text style={{ fontSize: phone.on ? 26 : 32, fontWeight: 600, letterSpacing: -0.5 }}>Meet your bots</ui.text>
					<ui.text style={{ color: "text2", fontSize: phone.on ? "body" : 15, maxWidth: 540 }}>A bot is an agent you keep. It owns one area of a project, runs threads of its own for the work, and remembers how you like it done.</ui.text>
				</ui.box>
				<ui.button kind="secondary" size={phone.on ? "md" : "sm"} icon="plus" onClick={() => openForm()}>
					A bot of your own
				</ui.button>
			</ui.box>
			{phone.on ? <ui.box style={cardStyle()}>{TEMPLATES.map(templateCard)}</ui.box> : <ui.box style={{ flexDirection: "row", gap: 12, alignItems: "stretch" }}>{TEMPLATES.map(templateCard)}</ui.box>}
			<ui.box style={{ flexDirection: phone.on ? "column" : "row", gap: phone.on ? 16 : 32 }}>
				{feat("message", "Chat with it", "It's a thread of its own. Tell it what it's for and how you like things done.")}
				{feat("users", "It runs a crew", "Each piece of work is a thread in its own worktree. It tells you what needs you.")}
				{feat("at", "Ask it from anywhere", "@-mention it in any thread, in Flux or in Ember, or wake it on a schedule.")}
			</ui.box>
		</ui.box>
	);
}

function list(open: string): Child {
	const rank = (b: Bot) => ({ needs: 0, working: 1, idle: 2, gone: 3 })[moodOf(b)];
	const all = [...bots.values()].sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name));
	if (!all.length)
		return (
			<ui.box style={{ flexGrow: 1, minHeight: 0 }}>
				{phone.on ? null : <ui.box dragWindow style={top} />}
				<ui.scroll key="first" style={{ flexGrow: 1 }}>
					<ui.box style={{ ...columnStyle(), maxWidth: phone.on ? undefined : 1100, paddingBottom: 32 }}>{firstRun()}</ui.box>
				</ui.scroll>
			</ui.box>
		);
	const rows = all.map((b) => row(b, b.id === open));
	return (
		<ui.box style={{ flexGrow: 1, minHeight: 0 }}>
			{phone.on ? null : (
				<ui.box dragWindow style={{ flexDirection: "row", minHeight: 64, gap: 8, alignItems: "center", padding: "12 16 4 20", flexShrink: 0 }}>
					<ui.box style={{ flexDirection: "row", gap: 8, alignItems: "baseline", flexShrink: 1, minWidth: 0 }}>
						<ui.text style={title}>Bots</ui.text>
						<ui.text style={{ color: "text3", whiteSpace: "nowrap" }}>{String(all.length)}</ui.text>
					</ui.box>
					<ui.spacer />
					{newMenu()}
				</ui.box>
			)}
			<ui.scroll key="list" style={{ flexGrow: 1 }}>
				<ui.box style={{ padding: phone.on ? "8 16 32 16" : "4 12 20 12", gap: 20 }}>
					{hookWarning()}
					{inbox()}
					<ui.box style={{ gap: phone.on ? 8 : 2 }}>
						{heading("Your bots")}
						{phone.on ? <ui.box style={cardStyle()}>{rows.map((r, i) => (i ? [<ui.box key={"l" + i} style={{ height: 1, marginLeft: 72, backgroundColor: "divider" }} />, r] : r))}</ui.box> : rows}
					</ui.box>
					{phone.on ? newMenu() : null}
				</ui.box>
			</ui.scroll>
		</ui.box>
	);
}

// One bot.

const DRIVE: { file: DriveFile; name: string; says: string; none: string; empty: string }[] = [
	{ file: "rules", name: "Its rules", says: "How it works", none: "No rules yet", empty: "it writes them as you tell it how to work: \"keep each change under 200 lines\", or \"never touch the public API\"." },
	{ file: "crewRules", name: "Crew rules", says: "What every crew thread is told", none: "No crew rules yet", empty: "it writes them as you tell it how its crew should work." },
	{ file: "notes", name: "Notes", says: "Its plan, what's open", none: "No notes yet", empty: "it keeps its plan here, and what's open and done." },
];

/** Its rules, its crew's and its notes: one shown at a time, as Markdown, edited in place. */
function driveTab(b: Bot): Child {
	const d = DRIVE.find((x) => x.file === view.file) ?? DRIVE[0]!;
	const file = d.file;
	const editing = view.bot === b.id && view.editing === file;
	const text = b[file];
	const edit = () => Object.assign(view, { bot: b.id, editing: file, text, error: "" });
	const save = async () => {
		try {
			await writeDrive(b, file, view.text, "set", USER);
			view.editing = "";
			view.error = "";
		} catch (e) {
			view.error = e instanceof BotError ? e.message : String(e);
		}
	};
	const pick = phone.on ? (
		<ui.segmented key="files" label="Which" value={file} options={DRIVE.map((x) => ({ value: x.file, label: x.file === "rules" ? "Rules" : x.name }))} onChange={(v) => Object.assign(view, { file: v as DriveFile, editing: "" })} />
	) : (
		<ui.box key="files" style={{ width: 176, flexShrink: 0, gap: 2 }}>
			{DRIVE.map((x) => (
				<ui.pressable key={x.file} label={x.name} role="tab" checked={x.file === file} onClick={() => Object.assign(view, { file: x.file, editing: "" })} style={{ flexDirection: "column", alignItems: "flex-start", padding: "8 10", borderRadius: 8, gap: 1, hover: { backgroundColor: "hover" }, checked: { backgroundColor: "selected" } }}>
					<ui.text style={{ fontWeight: 500 }}>{x.name}</ui.text>
					<ui.text style={{ ...faint, whiteSpace: "normal" }}>{x.says}</ui.text>
				</ui.pressable>
			))}
		</ui.box>
	);
	const body = editing ? (
		<ui.box style={{ gap: 8, flexGrow: 1, flexShrink: 1, minWidth: 0 }}>
			<ui.field key={"edit-" + file} multiline autoFocus value={view.text} onChange={(v) => (view.text = v)} style={{ minHeight: 160, fontFamily: "mono", fontSize: "small" }} />
			<ui.box style={{ flexDirection: "row", gap: 6, alignItems: "center" }}>
				<ui.text style={{ ...faint, color: view.text.length > DRIVE_MAX[file] ? "red" : "text3" }}>{`${view.text.length} / ${DRIVE_MAX[file]}`}</ui.text>
				{view.error ? <ui.text style={{ fontSize: "small", color: "red", ...line }}>{view.error}</ui.text> : null}
				<ui.spacer />
				<ui.button kind="ghost" size="sm" onClick={() => void (view.editing = "")}>
					Cancel
				</ui.button>
				<ui.button kind="primary" size="sm" onClick={() => save()}>
					Save
				</ui.button>
			</ui.box>
		</ui.box>
	) : !text.trim() ? (
		<ui.box style={{ ...cardStyle(), flexGrow: 1, flexShrink: 1, minWidth: 0, justifyContent: "center" }}>
			{empty("file-text", d.none, `${b.name} ${d.empty}`, <ui.button kind="secondary" size="sm" icon="pencil" onClick={edit}>Write them yourself</ui.button>)}
		</ui.box>
	) : (
		<ui.box style={{ ...cardStyle(), flexGrow: 1, flexShrink: 1, minWidth: 0 }}>
			<ui.box style={{ flexDirection: "row", gap: 8, alignItems: "center", padding: "6 8 6 16", borderBottom: "1px solid divider" }}>
				<ui.text style={{ ...faint, ...line }}>{d.says}</ui.text>
				<ui.spacer />
				<ui.button kind="ghost" size="sm" icon="pencil" onClick={edit}>
					Edit
				</ui.button>
			</ui.box>
			<ui.box style={{ padding: "12 16" }}>
				<ui.markdown>{text}</ui.markdown>
			</ui.box>
			<ui.box style={{ flexDirection: "row", gap: 8, padding: "8 16", borderTop: "1px solid divider" }}>
				<ui.text style={{ ...faint, ...line }}>{`Tell ${b.name} in chat to change ${file === "notes" ? "them" : "these"}.`}</ui.text>
				<ui.spacer />
				<ui.text style={faint}>{`${text.length} / ${DRIVE_MAX[file]}`}</ui.text>
			</ui.box>
		</ui.box>
	);
	return (
		<ui.box key="drive" style={{ flexDirection: phone.on ? "column" : "row", gap: phone.on ? 12 : 16, alignItems: "stretch" }}>
			{pick}
			{body}
		</ui.box>
	);
}

function crewTab(b: Bot): Child {
	const list = crew.get(b.id) ?? [];
	const open = list.filter((m) => !m.archived);
	const done = list.filter((m) => m.archived);
	const cands = candidates.get(b.id) ?? [];
	const give = (kind: "ghost" | "secondary", text: string) => (
		<ui.menu label={text} icon="plus" kind={kind} size="sm" tooltip={`Give ${b.name} a thread for its crew`} disabled={!cands.length}>
			<ui.heading>{`Threads of ${projectNames.get(b.project) ?? "its project"}`}</ui.heading>
			{cands.map((t) => (
				<ui.item key={t.id} icon="message" label={t.title || t.id} onClick={() => adopt(b, t.id, USER).then(() => void learnCandidates(b), err)} />
			))}
		</ui.menu>
	);
	const letGo = (id: string) => <ui.iconButton icon="x" label="Let it go from the crew" onClick={() => release(b, id, USER).then(() => void learnCandidates(b), err)} style={phone.on ? { display: "none" } : { opacity: 0, groupHover: { opacity: 1 }, focus: { opacity: 1 } }} />;
	const rank = (m: Member) => ["amber", "red", "accent", "green", "muted"].indexOf(tagOf(m).tone);
	const sorted = [...open].sort((x, y) => rank(x) - rank(y));
	return (
		<ui.box key="crew" style={{ gap: 10 }}>
			{open.length ? (
				<ui.box style={cardStyle()}>{sorted.map((m, i) => memberRow(m, i > 0, letGo(m.id)))}</ui.box>
			) : (
				<ui.box style={cardStyle()}>{empty("users", "No crew yet", `Ask ${b.name} for something and it starts threads for it, each in its own worktree. Or give it a thread you have.`, give("secondary", "Give it a thread"))}</ui.box>
			)}
			<ui.box style={{ flexDirection: "row", gap: 6, alignItems: "center" }}>
				{open.length ? give("ghost", `Give ${b.name} a thread`) : null}
				<ui.spacer />
				{done.length ? (
					<ui.pressable label={view.showDone ? "Hide what's done" : `Done: ${done.length}`} onClick={() => void (view.showDone = !view.showDone)} style={{ flexDirection: "row", gap: 4, alignItems: "center", height: 28, padding: "0 8", borderRadius: "control", hover: { backgroundColor: "hover" } }}>
						<ui.text style={faint}>{`Done · ${done.length}`}</ui.text>
						<ui.icon icon={view.showDone ? "chevron-down" : "chevron-right"} style={{ width: 12, height: 12, color: "text3" }} />
					</ui.pressable>
				) : null}
			</ui.box>
			{view.showDone && done.length ? <ui.box style={cardStyle()}>{done.map((m, i) => memberRow(m, i > 0))}</ui.box> : null}
		</ui.box>
	);
}

/** Ember's public address, as last asked of the relay. */
const where = ui.store({ asked: false, learned: false, set: false, ember: null as string | null, flux: false });
async function learnAddress(set: boolean) {
	ui.untracked(() => Object.assign(where, { asked: true, set }));
	where.ember = await emberAddress().catch(() => null);
	where.learned = true;
}

const ICONS: { [s in Service]: IconName } = { flux: "tasks", ember: "flame" };

function connectors(b: Bot): Child {
	// Ember's address asked again as it's set up, its settings read here; Flux looked at as the page first shows.
	const set = configured("ember");
	if (ui.untracked(() => !where.asked || where.set !== set)) void learnAddress(set);
	if (ui.untracked(() => !where.flux)) {
		ui.untracked(() => (where.flux = true));
		refreshFlux();
	}
	const how: { [s in Service]: string } = { flux: `@${b.name} … in a comment on an issue`, ember: `@${b.name} … in the channel, or a reply to its posts` };
	const pill = (sv: Service): Child =>
		sv === "flux" ? (
			flux.state === "on" ? <Pill tone="green" text="On" /> : <Pill tone="muted" text={flux.state === "off" ? "Not connected" : "No Flux plugin"} />
		) : !configured("ember") ? (
			<Pill tone="muted" text="Not set up" />
		) : where.ember ? (
			<Pill tone="green" text="On" />
		) : (
			<Pill tone="amber" text="No public address" />
		);
	const setUp: { [s in Service]: string } = {
		flux: flux.state === "off" ? "To set it up: connect Flux on its page." : "To set it up: install the Flux plugin and connect it, and let Bots reach it (Settings, Plugins, Bots).",
		ember: "To set it up: its webhook and secret in Settings, Plugins, Bots; its address to give Ember then shows here.",
	};
	return (
		<ui.box key="connectors" style={{ gap: 8 }}>
			{heading("Flux and Ember")}
			<ui.box style={cardStyle()}>
				{SERVICES.map((sv, i) => {
					const ready = configured(sv);
					const url = sv === "ember" ? where.ember : null;
					return (
						<ui.box key={sv} style={{ flexDirection: "row", gap: 10, alignItems: "flex-start", padding: phone.on ? "12 14" : "10 12", borderTop: i && !phone.on ? "1px solid divider" : undefined }}>
							<ui.icon icon={ICONS[sv]} style={{ width: 16, height: 16, color: "text2", marginTop: 2, flexShrink: 0 }} />
							<ui.box style={{ flexGrow: 1, flexShrink: 1, minWidth: 0, gap: 3 }}>
								<ui.box style={{ flexDirection: "row", gap: 8, alignItems: "center" }}>
									<ui.text style={{ fontWeight: 500 }}>{SERVICE_NAMES[sv]}</ui.text>
									{pill(sv)}
								</ui.box>
								<ui.text style={{ ...soft, whiteSpace: "normal" }}>{ready ? `Ask it: ${how[sv]}` : setUp[sv]}</ui.text>
								{url ? (
									<ui.box style={{ flexDirection: "row", gap: 6, alignItems: "center" }}>
										<ui.text selectable style={{ fontFamily: "mono", fontSize: "small", color: "text3", ...line }}>{url.replace(/\/hook\/.+/, "/hook/…")}</ui.text>
										<ui.iconButton icon="copy" label="Copy Ember's address" onClick={() => (ui.copy(url), ui.toast("Copied Ember's address"))} />
									</ui.box>
								) : null}
								{sv === "ember" && ready ? (
									<ui.button kind="secondary" size="sm" icon="flame" onClick={() => void introduce(b).then(() => ui.toast(`${b.name} posted in Ember`), err)} style={{ alignSelf: "flex-start", marginTop: 4 }}>
										Post in Ember
									</ui.button>
								) : null}
								{sv === "ember" && ready && !url && where.learned ? (
									<ui.text style={{ ...faint, whiteSpace: "normal" }}>No public address: grant Bots "Take requests from the internet", and keep public addresses on in Settings, General.</ui.text>
								) : null}
							</ui.box>
						</ui.box>
					);
				})}
			</ui.box>
		</ui.box>
	);
}

function waysTab(b: Bot): Child {
	const url = hookUrl(b);
	return (
		<ui.box key="ways" style={{ gap: 16 }}>
			<ui.box style={{ gap: 8 }}>
				<ui.box style={cardStyle()}>
					{fact("Chat", false, <ui.link key="l" label="Its thread" onClick={() => ui.openThread(b.thread)} />)}
					{fact("Mention", true, <ui.text key="t" style={{ ...soft, ...line }}>{`@${b.name} in any thread's message: that thread's agent asks it`}</ui.text>)}
					{fact(
						"Webhook",
						true,
						<ui.text key="u" selectable style={{ fontFamily: "mono", fontSize: "small", color: "text2", ...line }}>
							{url.replace(/key=.*/, "key=…")}
						</ui.text>,
						<ui.spacer key="s" />,
						<ui.iconButton key="c" icon="copy" label="Copy its address" onClick={() => (ui.copy(url), ui.toast("Copied the webhook's address"))} />,
					)}
				</ui.box>
				<ui.text style={{ ...faint, whiteSpace: "normal" }}>What's POSTed to its webhook from this computer is told it, as a request; its address is its key.</ui.text>
			</ui.box>
			{connectors(b)}
			<ui.box style={{ flexDirection: "row", gap: 16, flexWrap: "wrap" }}>
				<ui.text style={faint}>{`Permission: ${APPROVAL_NAMES[b.approval ?? ""] ?? "the agent's default"}`}</ui.text>
				<ui.box style={{ flexDirection: "row", gap: 4, alignItems: "center" }}>
					<ui.text style={faint}>{`Made ${new Date(b.created).toLocaleDateString()}`}</ui.text>
					{b.origin === "agent" && b.creator ? <ui.link label="by an agent" size="sm" onClick={() => ui.openThread(b.creator!)} /> : null}
				</ui.box>
			</ui.box>
		</ui.box>
	);
}

function askDelete(b: Bot) {
	void ui.confirm({ title: `Delete ${b.name}?`, text: "Its rules and notes go and its thread is archived. Its crew's threads stay.", action: "Delete", cancel: "Keep it", danger: true }).then(async (yes) => {
		if (!yes) return;
		await deleteBot(b, USER).catch(err);
		ui.navTo(NAV, "");
		ui.toast(`Deleted ${b.name}`);
	});
}

function askDemote(b: Bot) {
	void ui.confirm({ title: `Turn ${b.name} back into a thread?`, text: "Its rules and notes go; its conversation and crew stay.", action: "Turn it back" }).then(async (yes) => {
		if (!yes) return;
		await demote(b, USER).catch(err);
		ui.navTo(NAV, "");
	});
}

function moreMenu(b: Bot): Child {
	return (
		<ui.menu label="" icon="more" kind="secondary" size={phone.on ? "md" : "sm"} tooltip="More">
			<ui.item icon="wand" label="Customize…" detail="Its name, role and look" onClick={() => openLook(b.id)} />
			<ui.item icon="copy" label="Copy its webhook's address" onClick={() => (ui.copy(hookUrl(b)), ui.toast("Copied the webhook's address"))} />
			<ui.item icon="refresh" label="New webhook address" detail="The old one stops working" onClick={() => rotateKey(b, USER).then(() => ui.toast("Its webhook has a new address"), err)} />
			<ui.separator />
			<ui.item icon="undo" label="Turn back into a thread…" detail="Its conversation and crew stay" onClick={() => askDemote(b)} />
			<ui.item icon="trash" label="Delete…" danger onClick={() => askDelete(b)} />
		</ui.menu>
	);
}

/** What a bot's threads add up to, in one line: what needs the user, what works, what's left to merge, what's done. */
function counts(b: Bot): Child {
	const list = crew.get(b.id) ?? [];
	const open = list.filter((m) => !m.archived);
	const parts: [string, "amber" | "accent" | "green" | "text3"][] = [];
	const need = needCount(b);
	if (need) parts.push([needsWords(need), "amber"]);
	const working = open.filter((m) => tagOf(m).tone === "accent").length;
	if (working) parts.push([`${working} working`, "accent"]);
	const ready = open.filter((m) => !needsYou(m) && tagOf(m).tone === "green").length;
	if (ready) parts.push([ready === 1 ? "1 request to merge" : `${ready} requests to merge`, "green"]);
	const done = list.filter((m) => m.archived).length;
	if (done) parts.push([`${done} done`, "text3"]);
	if (!parts.length) parts.push([list.length ? "Nothing open" : "No crew yet", "text3"]);
	const next = wakes.get(b.id)?.filter((w) => w.state !== "paused" && w.nextAt).sort((x, y) => x.nextAt! - y.nextAt!)[0];
	if (next) parts.push([`next run ${clock(next.nextAt!)}`, "text3"]);
	return (
		<ui.box key="counts" style={{ flexDirection: "row", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
			{parts.map(([t, c], i) => [i ? <ui.text key={"d" + i} style={faint}>·</ui.text> : null, <ui.text key={t} style={{ fontSize: "small", color: c, whiteSpace: "nowrap" }}>{t}</ui.text>])}
		</ui.box>
	);
}

/** The bot's tabs, with what each holds counted. */
function tabs(b: Bot): Child {
	const open = (crew.get(b.id) ?? []).filter((m) => !m.archived).length;
	const w = wakes.get(b.id)?.length ?? 0;
	const list: [Tab, string, number][] = [
		["crew", "Crew", open],
		["drive", phone.on ? "Rules" : "Rules & notes", 0],
		["wakes", "Schedules", w],
		["ways", "Ways in", 0],
	];
	return (
		<ui.box key="tabs" style={{ flexDirection: "row", gap: phone.on ? 16 : 20, borderBottom: "1px solid divider" }}>
			{list.map(([id, name, n]) => {
				const on = view.tab === id;
				return (
					<ui.pressable key={id} label={name} role="tab" checked={on} onClick={() => Object.assign(view, { tab: id, editing: "" })} style={{ flexDirection: "row", gap: 5, alignItems: "baseline", paddingBottom: 10, paddingTop: 2, borderBottom: on ? "2px solid text" : "2px solid transparent", marginBottom: -1, checked: { backgroundColor: "transparent" }, hover: { opacity: 0.8 } }}>
						<ui.text style={{ fontWeight: on ? 600 : 400, color: on ? "text" : "text2", whiteSpace: "nowrap" }}>{name}</ui.text>
						{n ? <ui.text style={{ color: "text3", fontWeight: 500, whiteSpace: "nowrap" }}>{String(n)}</ui.text> : null}
					</ui.pressable>
				);
			})}
		</ui.box>
	);
}

/** A bot whose thread was deleted: it can't be asked anything; its page keeps what it had until it's deleted. */
function goneRow(b: Bot): Child {
	return (
		<ui.box key="gone" style={{ flexDirection: "row", gap: 10, alignItems: "flex-start", padding: "12 14", borderRadius: 12, backgroundColor: "redSoft" }}>
			<ui.icon icon="alert-circle" style={{ width: 16, height: 16, color: "red", marginTop: 1, flexShrink: 0 }} />
			<ui.box style={{ flexGrow: 1, flexShrink: 1, minWidth: 0, gap: 3 }}>
				<ui.text style={{ fontWeight: 600 }}>{`${b.name}'s thread was deleted`}</ui.text>
				<ui.text style={soft}>It can't be asked anything now. Its rules, notes and crew are kept until you delete it.</ui.text>
			</ui.box>
			<ui.button kind="dangerSolid" size="sm" onClick={() => askDelete(b)}>
				{`Delete ${b.name}`}
			</ui.button>
		</ui.box>
	);
}

function detail(b: Bot | undefined): Child {
	const close = () => ui.navTo(NAV, "");
	if (!b)
		return (
			<ui.box style={{ flexGrow: 1 }}>
				{phone.on ? null : (
					<ui.box dragWindow style={{ ...top, justifyContent: "flex-end" }}>
						<ui.iconButton icon="x" label="Close" onClick={close} />
					</ui.box>
				)}
				{empty("robot", "That bot was deleted")}
			</ui.box>
		);
	if (ui.untracked(() => Date.now() - (asked.get(b.id) ?? 0) > 15_000)) {
		asked.set(b.id, Date.now());
		void learnCandidates(b);
		void learnWakes(b, true);
		refreshBot(b, 0);
	}
	const o = own.get(b.id);
	const mood = moodOf(b);
	const hue = tint(b.avatar);
	const tile = phone.on ? 76 : 96;
	// Its studio opens from here: its picture there made ahead.
	readyLook(b.avatar);
	const tab = view.tab;
	return (
		<ui.box style={{ flexGrow: 1, minHeight: 0 }}>
			{phone.on ? null : (
				<ui.box dragWindow style={{ ...top, justifyContent: "flex-end" }}>
					<ui.iconButton icon="x" label="Close" onClick={close} />
				</ui.box>
			)}
			<ui.scroll key={"b-" + b.id} style={{ flexGrow: 1 }}>
				<ui.box style={{ ...columnStyle(), maxWidth: phone.on ? undefined : 860, gap: phone.on ? 16 : 20, paddingBottom: phone.on ? 32 : 24, paddingTop: phone.on ? 8 : 0 }}>
					<ui.box style={{ flexDirection: "row", gap: phone.on ? 16 : 20, alignItems: "center" }}>
						<ui.pressable label={`Customize ${b.name}`} tooltip="Customize" onClick={() => openLook(b.id)} style={{ width: tile, height: tile, borderRadius: Math.round(tile * 0.23), backgroundImage: stageWash(hue), alignItems: "center", justifyContent: "center", flexShrink: 0, opacity: mood === "gone" ? 0.6 : 1, hover: { opacity: 0.9 } }}>
							<BotAvatar avatar={b.avatar} size={Math.round(tile * 0.86)} mood={mood} hold={"b:" + b.id} bare />
						</ui.pressable>
						<ui.box style={{ flexGrow: 1, flexShrink: 1, minWidth: 0, gap: 6 }}>
							<ui.box style={{ flexDirection: "row", gap: 10, alignItems: "center" }}>
								<ui.text style={{ fontSize: phone.on ? 22 : 24, fontWeight: 600, ...line }}>{b.name}</ui.text>
								{mood === "gone" ? <Pill tone="red" text="Thread gone" /> : mood === "needs" ? <Pill tone="amber" text="Needs you" /> : mood === "working" ? <Pill tone="accent" text="Working" live /> : null}
							</ui.box>
							<ui.box style={{ flexDirection: "row", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
								{b.role ? <ui.text style={{ fontSize: "small", color: "text2", whiteSpace: "nowrap" }}>{`${b.role} on`}</ui.text> : null}
								{project(b.project)}
								{phone.on ? null : <ui.text style={{ ...faint, ...line }}>{`· ${agentName(b)}`}</ui.text>}
							</ui.box>
							{phone.on ? <ui.text style={{ ...faint, ...line }}>{agentName(b)}</ui.text> : (
								<ui.box style={{ flexDirection: "row", gap: 6, alignItems: "center", marginTop: 4 }}>
									<ui.button kind="primary" size="sm" icon="message" disabled={o === null} onClick={() => ui.openThread(b.thread)}>
										{`Chat with ${b.name}`}
									</ui.button>
									<ui.button kind="secondary" size="sm" icon="wand" onClick={() => openLook(b.id)}>
										Customize
									</ui.button>
									{moreMenu(b)}
								</ui.box>
							)}
						</ui.box>
					</ui.box>
					{phone.on ? (
						<ui.box style={{ flexDirection: "row", gap: 8 }}>
							<ui.button kind="primary" size="md" icon="message" disabled={o === null} onClick={() => ui.openThread(b.thread)} style={{ flex: 1 }}>
								Chat
							</ui.button>
							<ui.button kind="secondary" size="md" icon="wand" onClick={() => openLook(b.id)}>
								Customize
							</ui.button>
							{moreMenu(b)}
						</ui.box>
					) : null}
					<ui.box style={{ marginTop: phone.on ? 0 : -8 }}>{counts(b)}</ui.box>
					{o === null ? goneRow(b) : null}
					{tabs(b)}
					{tab === "crew" ? crewTab(b) : tab === "drive" ? driveTab(b) : tab === "wakes" ? wakesTab(b) : waysTab(b)}
				</ui.box>
			</ui.scroll>
		</ui.box>
	);
}

/** How many things of the bots' need the user, on the page's row in the sidebar. A row each would take the sidebar's thread list's place while the page shows, and a bot's chat is a thread there. */
export function syncNav() {
	const total = [...bots.values()].reduce((n, b) => n + needCount(b), 0);
	ui.navBadge(NAV, total ? { text: String(total) } : null);
}

export function registerPage() {
	ui.nav({
		id: NAV,
		title: "Bots",
		icon: "robot",
		islands: true,
		render: ({ args }) => {
			setPhone(args);
			const path = String(args.path || "");
			let side: Child = null;
			let open = "";
			if (path === "new") side = Form();
			else if (path.startsWith("b/")) {
				open = path.slice(2);
				side = detail(bots.get(open));
			}
			return (
				<ui.box style={{ flexDirection: "row", flexGrow: 1, minHeight: 0, gap: 6, alignItems: "stretch" }}>
					<ui.island key="list" style={{ flexGrow: 1, flexShrink: 1, flexBasis: 0, minWidth: 0, minHeight: 0, display: side ? "none" : "flex", media: [{ minWidth: 900, style: !side ? { display: "flex" } : bots.size ? { display: "flex", flexGrow: 0, flexShrink: 0, flexBasis: 400 } : { display: "none" } }] }}>
						{list(open)}
					</ui.island>
					{side ? (
						<ui.island key="side" style={{ flexGrow: 1, flexShrink: 1, flexBasis: 0, minWidth: 0, minHeight: 0, }}>
							{side}
						</ui.island>
					) : null}
				</ui.box>
			);
		},
	});
	ui.command({ id: "new-bot", title: "New bot", icon: "robot", palette: true, run: () => openForm() });
}
