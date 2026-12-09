// The Bots page, laid out as Automations': the bots in one island, the
// one opened beside it while there's room (alone in a narrow window), and
// the form in that place. A bot's page is its crew and what needs the
// user first, then its drive (rules, crew rules, notes, each edited in
// place), then the ways to reach it. Chatting with it is its thread.
// Paths: "" the list, "b/ID" a bot, "new" the form.
import { SIZES } from "./render";
import { call, rpc, ui, type Child, type IconName, type ThreadInfo } from "swarm";
import { configured, emberAddress, flux, introduce, refreshFlux, SERVICE_NAMES, SERVICES, type Service } from "./connectors";
import { adopt, BotError, deleteBot, demote, FILE_NAMES, release, rotateKey, tell, USER, writeDrive } from "./bots";
import { hookUrl } from "./cli";
import { crew, hook, needsYou, own, refreshBot, standing } from "./crew";
import { Form, openForm } from "./form";
import { agentName, APPROVAL_NAMES, BotAvatar, Pill, Stat, wash, cardStyle, columnStyle, crewLine, empty, fact, faint, heading, line, memberRow, NAV, phone, project, projectNames, setPhone, soft, title, top } from "./parts";
import { bots, DRIVE_MAX, type Bot, type DriveFile } from "./store";
import { TEMPLATES } from "./templates";
import { tint } from "./avatar";
import { openLook, readyLook } from "./look";
import { moodOf } from "./parts";

const view = ui.store({ editing: "" as "" | DriveFile, text: "", bot: "", error: "", showDone: false });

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

/** What wakes each bot, as Automations lists the automations that re-prompt its thread; null where Automations can't say (not installed, or one before it could). */
interface Wake {
	id: string;
	name: string;
	schedule: string;
	state: string;
	nextAt: number | null;
	href: string;
}
const wakes = ui.store(new Map<string, Wake[] | null>(), { shallow: true });
async function learnWakes(b: Bot) {
	try {
		const list = (await rpc.call("automations", "list", { target: b.thread })) as Wake[];
		wakes.set(b.id, Array.isArray(list) ? list : null);
	} catch {
		wakes.set(b.id, null);
	}
}

function when(t: number): string {
	const d = t - ui.now(60_000);
	if (d < 60_000) return "in under a minute";
	const m = Math.round(d / 60_000);
	return m < 60 ? `in ${m}m` : m < 48 * 60 ? `in ${Math.round(m / 60)}h` : `in ${Math.round(m / 1440)}d`;
}

function wakesSection(b: Bot): Child {
	const list = wakes.get(b.id);
	const ask = `Every weekday at 9, check the open requests and tell me what needs me.`;
	return (
		<ui.box key="wakes" style={{ gap: 8 }}>
			{heading("Schedules", list?.length ? <ui.text style={faint}>{`${list.length}`}</ui.text> : null)}
			{list?.length ? (
				<ui.box style={cardStyle()}>
					{list.map((w, i) => (
						<ui.pressable key={w.id} label={`${w.name}: ${w.schedule}`} href={w.href} style={{ flexDirection: "row", gap: 10, alignItems: "center", minHeight: phone.on ? 52 : 40, padding: "6 12", borderTop: i && !phone.on ? "1px solid divider" : undefined, hover: { backgroundColor: "hover" } }}>
							<ui.icon icon="clock" style={{ width: 14, height: 14, color: w.state === "failing" ? "red" : "text2", flexShrink: 0 }} />
							<ui.box style={{ flexGrow: 1, flexShrink: 1, minWidth: 0, gap: 1 }}>
								<ui.text style={line}>{w.name}</ui.text>
								<ui.text style={{ ...faint, ...line }}>{[w.schedule, w.state === "paused" ? "paused" : w.nextAt ? `next ${when(w.nextAt)}` : ""].filter(Boolean).join(" · ")}</ui.text>
							</ui.box>
							{w.state === "failing" ? <Pill tone="red" text="Failing" /> : w.state === "running" ? <Pill tone="accent" text="Running" live /> : null}
							<ui.icon icon="chevron-right" style={{ width: 12, height: 12, color: "text3" }} />
						</ui.pressable>
					))}
				</ui.box>
			) : (
				<ui.box style={{ ...cardStyle(), padding: "12 14", gap: 8 }}>
					<ui.text style={soft}>{list === null ? `Schedules come from the Automations plugin, which can't list ${b.name}'s here yet. Ask ${b.name} and it sets one up:` : `Nothing wakes ${b.name} on a schedule yet. Ask it and it sets one up:`}</ui.text>
					<ui.box style={{ flexDirection: "row", gap: 8, alignItems: "center" }}>
						<ui.text style={{ ...faint, whiteSpace: "normal", flexShrink: 1 }}>{`"${ask}"`}</ui.text>
						<ui.spacer />
						<ui.button kind="secondary" size="sm" icon="message" onClick={() => void tell(b, ask, USER).then(() => ui.openThread(b.thread), err)}>
							Ask it
						</ui.button>
					</ui.box>
				</ui.box>
			)}
		</ui.box>
	);
}

/** How many of a bot's threads need the user: its own, waiting on them, and its crew's. */
export function needCount(b: Bot): number {
	const o = own.get(b.id);
	return (crew.get(b.id) ?? []).filter(needsYou).length + (o && needsYou(o) ? 1 : 0);
}

// The list.

function row(b: Bot, chosen: boolean, divided: boolean): Child {
	const o = own.get(b.id);
	const need = needCount(b);
	const sub = [projectNames.size > 1 ? projectNames.get(b.project) : "", o === null ? "Its thread is gone" : crewLine(crew.get(b.id))].filter(Boolean).join(" · ");
	return (
		<ui.box key={b.id}>
			<ui.pressable
				label={b.name}
				checked={chosen}
				onClick={() => ui.navTo(NAV, chosen ? "" : "b/" + b.id, { title: b.name })}
				style={{ minHeight: phone.on ? 68 : 64, width: "100%", flexDirection: "row", gap: 12, alignItems: "center", padding: phone.on ? "10 12 10 14" : "10 10 10 12", borderRadius: 14, backgroundColor: chosen ? wash(tint(b.avatar), 16) : "field", hover: { backgroundColor: chosen ? wash(tint(b.avatar), 16) : wash(tint(b.avatar), 7) }, active: { backgroundColor: wash(tint(b.avatar), 12) }, transition: { duration: 140, colors: true } }}>
				<BotAvatar avatar={b.avatar} size={38} mood={moodOf(b)} hold={"b:" + b.id} />
				<ui.box style={{ flexGrow: 1, flexShrink: 1, minWidth: 0, gap: 3 }}>
					<ui.box style={{ flexDirection: "row", gap: 6, alignItems: "baseline" }}>
						<ui.text style={{ fontWeight: 500, flexShrink: 0 }}>{b.name}</ui.text>
						{b.role ? <ui.text style={{ ...faint, ...line }}>{b.role}</ui.text> : null}
					</ui.box>
					<ui.text style={{ ...faint, ...line, color: o === null ? "red" : "text3" }}>{sub}</ui.text>
				</ui.box>
				{need ? <Pill tone="amber" text={need === 1 ? "Needs you" : `${need} need you`} /> : null}
				{phone.on ? null : <ui.iconButton icon="message" label={`Chat with ${b.name}`} disabled={o === null} onClick={() => ui.openThread(b.thread)} />}
			</ui.pressable>
		</ui.box>
	);
}

/** A persona to start from: its avatar on a stage of its colours, its name and role, what it does. */
function templateCard(t: (typeof TEMPLATES)[number]): Child {
	const hue = tint(t.avatar);
	return (
		<ui.pressable
			key={t.id}
			label={`${t.name}, ${t.role}: ${t.blurb}`}
			onClick={() => openForm({ template: t.id })}
			style={{ flexDirection: "column", alignItems: "stretch", flexGrow: 1, flexBasis: phone.on ? "100%" : "30%", minWidth: 200, gap: 0, borderRadius: 16, overflow: "hidden", backgroundColor: "field", hover: { backgroundColor: wash(hue, 7) }, transition: { duration: 140, colors: true } }}>
			<ui.box style={{ paddingTop: 18, alignItems: "center", justifyContent: "center" }}>
				<BotAvatar avatar={t.avatar} size={SIZES.card} />
			</ui.box>
			<ui.box style={{ padding: "10 14 14 14", gap: 4 }}>
				<ui.box style={{ flexDirection: "row", gap: 6, alignItems: "baseline" }}>
					<ui.text style={{ fontWeight: 600 }}>{t.name}</ui.text>
					<ui.text style={{ ...faint, ...line }}>{t.role}</ui.text>
				</ui.box>
				<ui.text style={soft}>{t.blurb}</ui.text>
			</ui.box>
		</ui.pressable>
	);
}

function newMenu(): Child {
	return (
		<ui.menu wide label={phone.on ? "New bot" : "New"} icon="plus" kind="primary" size={phone.on ? "md" : "sm"} tooltip="New bot" style={phone.on ? { alignSelf: "stretch" } : undefined}>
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
		<ui.box key="hook" style={{ flexDirection: "row", gap: 10, alignItems: "flex-start", padding: "12 14", borderRadius: 14, backgroundColor: wash("amber", 16) }}>
			<ui.box style={{ width: 22, height: 22, borderRadius: 11, backgroundColor: "amber", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
				<ui.icon icon="alert" style={{ width: 12, height: 12, color: "#1c1404" }} />
			</ui.box>
			<ui.box style={{ flexGrow: 1, flexShrink: 1, minWidth: 0, gap: 2 }}>
				<ui.text style={{ fontWeight: 600 }}>Your bots aren't told who they are</ui.text>
				<ui.text style={soft}>Bots isn't told of their messages, so they get neither their instructions nor their rules and notes. Grant Bots its message hook in Settings, Plugins, Bots.</ui.text>
			</ui.box>
		</ui.box>
	);
}

function list(open: string): Child {
	const all = [...bots.values()].sort((a, b) => needCount(b) - needCount(a) || a.name.localeCompare(b.name));
	const body = !all.length ? (
		<ui.box style={{ gap: 24 }}>
			<ui.box style={{ alignItems: "center", gap: 10, paddingTop: 12 }}>
				<ui.box style={{ flexDirection: "row", gap: 0 }}>
					{TEMPLATES.map((t, i) => (
						<ui.box key={t.id} style={{ marginLeft: i ? 6 : 0, marginTop: i % 2 ? 8 : 0 }}>
							<BotAvatar avatar={t.avatar} size={SIZES.hero} mood="working" />
						</ui.box>
					))}
				</ui.box>
				<ui.text style={{ fontSize: 18, fontWeight: 600, textAlign: "center" }}>Meet your bots</ui.text>
				<ui.text style={{ ...soft, textAlign: "center", maxWidth: 420 }}>A bot is an agent you keep. It owns an area of a project, runs threads of its own for the work, and remembers how you want it done.</ui.text>
			</ui.box>
			<ui.box style={{ gap: 8 }}>
				{heading("Start from")}
				<ui.box style={{ flexDirection: phone.on ? "column" : "row", flexWrap: phone.on ? "nowrap" : "wrap", gap: 10 }}>{TEMPLATES.map(templateCard)}</ui.box>
			</ui.box>
		</ui.box>
	) : (
		<ui.box style={{ gap: 6 }}>{all.map((b, i) => row(b, b.id === open, i > 0))}</ui.box>
	);
	return (
		<ui.box style={{ flexGrow: 1, minHeight: 0 }}>
			{phone.on ? null : <ui.box dragWindow style={top} />}
			<ui.box style={{ ...columnStyle(), flexShrink: 0, paddingBottom: 12, paddingTop: phone.on ? 8 : 0, gap: 10 }}>
				{phone.on ? newMenu() : (
					<ui.box style={{ flexDirection: "row", minHeight: 28, gap: 8, alignItems: "center" }}>
						<ui.box style={{ flexDirection: "row", gap: 6, alignItems: "baseline", flexShrink: 1, minWidth: 0 }}>
							<ui.text style={title}>Bots</ui.text>
							{all.length ? <ui.text style={{ fontSize: "body", color: "text3", whiteSpace: "nowrap" }}>{String(all.length)}</ui.text> : null}
						</ui.box>
						<ui.spacer />
						{newMenu()}
					</ui.box>
				)}
			</ui.box>
			<ui.scroll key="list" style={{ flexGrow: 1 }}>
				<ui.box style={{ ...columnStyle(), paddingBottom: phone.on ? 32 : 24, gap: 12 }}>
					{hookWarning()}
					{body}
				</ui.box>
			</ui.scroll>
		</ui.box>
	);
}

// One bot.

/** One file of its drive: shown as Markdown, edited in place. */
function driveCard(b: Bot, file: DriveFile, hint: string): Child {
	const editing = view.bot === b.id && view.editing === file;
	const text = b[file];
	const save = async () => {
		try {
			await writeDrive(b, file, view.text, "set", USER);
			view.editing = "";
			view.error = "";
		} catch (e) {
			view.error = e instanceof BotError ? e.message : String(e);
		}
	};
	const label = FILE_NAMES[file].charAt(0).toUpperCase() + FILE_NAMES[file].slice(1);
	return (
		<ui.box key={file} style={{ gap: 8 }}>
			{heading(label, <ui.text style={faint}>{hint}</ui.text>, editing ? null : <ui.button kind="ghost" size="sm" icon="pencil" onClick={() => Object.assign(view, { bot: b.id, editing: file, text, error: "" })}>Edit</ui.button>)}
			{editing ? (
				<ui.box style={{ gap: 8 }}>
					<ui.field key={"edit-" + file} multiline autoFocus value={view.text} onChange={(v) => (view.text = v)} style={{ minHeight: 120, fontFamily: "mono", fontSize: "small" }} />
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
			) : (
				<ui.box style={{ ...cardStyle(), padding: "10 14" }}>{text.trim() ? <ui.markdown>{text}</ui.markdown> : <ui.text style={{ ...soft, color: "text3" }}>{file === "notes" ? "Nothing yet: it keeps its plan here." : "None yet: it writes them as you tell it how to work."}</ui.text>}</ui.box>
			)}
		</ui.box>
	);
}

function crewSection(b: Bot): Child {
	const list = crew.get(b.id) ?? [];
	const open = list.filter((m) => !m.archived);
	const done = list.filter((m) => m.archived);
	const cands = candidates.get(b.id) ?? [];
	const give = (
		<ui.menu label="Add a thread" icon="plus" kind="ghost" size="sm" tooltip={`Give ${b.name} a thread for its crew`} disabled={!cands.length}>
			<ui.heading>{`Threads of ${projectNames.get(b.project) ?? "its project"}`}</ui.heading>
			{cands.map((t) => (
				<ui.item key={t.id} icon="message" label={t.title || t.id} onClick={() => adopt(b, t.id, USER).then(() => void learnCandidates(b), err)} />
			))}
		</ui.menu>
	);
	const letGo = (id: string) => <ui.iconButton icon="x" label="Let it go from the crew" onClick={() => release(b, id, USER).then(() => void learnCandidates(b), err)} style={phone.on ? undefined : { opacity: 0, groupHover: { opacity: 1 }, focus: { opacity: 1 } }} />;
	return (
		<ui.box key="crew" style={{ gap: 8 }}>
			{heading("Crew", open.length ? <ui.text style={faint}>{crewLine(list)}</ui.text> : null, give)}
			{open.length ? (
				<ui.box style={cardStyle()}>{open.map((m, i) => memberRow(m, i > 0, letGo(m.id)))}</ui.box>
			) : (
				<ui.box style={cardStyle()}>{empty("users", "No crew at work", `Ask ${b.name} for something and it starts threads for it, or give it a thread you have.`)}</ui.box>
			)}
			{done.length ? (
				<ui.box style={{ gap: 6 }}>
					<ui.pressable label={view.showDone ? "Hide what's done" : `Done: ${done.length}`} onClick={() => void (view.showDone = !view.showDone)} style={{ flexDirection: "row", gap: 4, alignItems: "center", alignSelf: "flex-start", height: 28, padding: "0 6", borderRadius: "control", hover: { backgroundColor: "hover" } }}>
						<ui.icon icon={view.showDone ? "chevron-down" : "chevron-right"} style={{ width: 12, height: 12, color: "text3" }} />
						<ui.text style={faint}>{`Done · ${done.length}`}</ui.text>
					</ui.pressable>
					{view.showDone ? <ui.box style={cardStyle()}>{done.map((m, i) => memberRow(m, i > 0))}</ui.box> : null}
				</ui.box>
			) : null}
		</ui.box>
	);
}

function needsSection(b: Bot): Child {
	const o = own.get(b.id);
	const list = [...(o && needsYou(o) ? [{ ...o, title: `${b.name} itself` }] : []), ...(crew.get(b.id) ?? []).filter(needsYou)];
	if (!list.length) return null;
	return (
		<ui.box key="needs" style={{ gap: 8, padding: "12 14", borderRadius: 14, backgroundColor: wash("amber", 16) }}>
			<ui.box style={{ flexDirection: "row", gap: 8, alignItems: "center" }}>
				<ui.box style={{ width: 22, height: 22, borderRadius: 11, backgroundColor: "amber", alignItems: "center", justifyContent: "center" }}>
					<ui.icon icon="hand" style={{ width: 12, height: 12, color: "#1c1404" }} />
				</ui.box>
				<ui.text style={{ fontWeight: 600 }}>{list.length === 1 ? "Needs you" : `${list.length} need you`}</ui.text>
			</ui.box>
			<ui.box style={{ gap: 2 }}>
				{list.map((m) => (
					<ui.box key={m.id} style={{ flexDirection: "row", gap: 8, alignItems: "center", minHeight: 32 }}>
						<ui.text style={{ ...line, flexGrow: 1 }}>{m.title}</ui.text>
						<Pill tone={standing(m).tone === "red" ? "red" : "amber"} text={standing(m).label} />
						<ui.button kind="secondary" size="sm" onClick={() => ui.openThread(m.id)}>
							Open
						</ui.button>
					</ui.box>
				))}
			</ui.box>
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

function waysIn(b: Bot): Child {
	const url = hookUrl(b);
	return (
		<ui.box key="ways" style={{ gap: 8 }}>
			{heading("Ways in")}
			<ui.box style={cardStyle()}>
				{fact("Chat", false, <ui.link key="l" label="Its thread" onClick={() => ui.openThread(b.thread)} />)}
				{fact("Mention", true, <ui.text key="t" style={{ ...soft, ...line }}>{`@${b.name} in any thread's message: that thread's agent asks it`}</ui.text>)}
				{fact(
					"Webhook",
					true,
					<ui.text key="u" selectable style={{ fontFamily: "mono", fontSize: "small", color: "text2", ...line }}>
						{url.replace(/key=.*/, "key=…")}
					</ui.text>,
					<ui.iconButton key="c" icon="copy" label="Copy its address" onClick={() => (ui.copy(url), ui.toast("Copied the webhook's address"))} />,
				)}
			</ui.box>
			<ui.text style={{ ...faint, whiteSpace: "normal" }}>What's POSTed to its webhook from this computer is told it, as a request; its address is its key.</ui.text>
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
		<ui.menu label={phone.on ? "" : "More"} icon="more" kind={phone.on ? "secondary" : "ghost"} size={phone.on ? "md" : "sm"} tooltip="More">
			<ui.item icon="wand" label="Customize…" detail="Its name, role and look" onClick={() => openLook(b.id)} />
			<ui.item icon="copy" label="Copy its webhook's address" onClick={() => (ui.copy(hookUrl(b)), ui.toast("Copied the webhook's address"))} />
			<ui.item icon="refresh" label="New webhook address" detail="The old one stops working" onClick={() => rotateKey(b, USER).then(() => ui.toast("Its webhook has a new address"), err)} />
			<ui.separator />
			<ui.item icon="undo" label="Turn back into a thread…" onClick={() => askDemote(b)} />
			<ui.item icon="trash" label="Delete…" danger onClick={() => askDelete(b)} />
		</ui.menu>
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
		void learnWakes(b);
		refreshBot(b, 0);
	}
	const o = own.get(b.id);
	const s = o ? standing(o) : null;
	const hue = tint(b.avatar);
	const size = phone.on ? 64 : 80;
	// Its studio opens from here: its picture there made ahead.
	readyLook(b.avatar);
	const open = (crew.get(b.id) ?? []).filter((m) => !m.archived);
	return (
		<ui.box style={{ flexGrow: 1, minHeight: 0 }}>
			{phone.on ? null : (
				<ui.box dragWindow style={{ ...top, justifyContent: "flex-end" }}>
					<ui.iconButton icon="x" label="Close" onClick={close} />
				</ui.box>
			)}
			<ui.scroll key={"b-" + b.id} style={{ flexGrow: 1 }}>
				<ui.box style={{ ...columnStyle(), gap: 16, paddingBottom: phone.on ? 32 : 24, paddingTop: phone.on ? 8 : 0 }}>
					<ui.box style={{ gap: 0 }}>
						<ui.box style={{ height: phone.on ? 76 : 96, borderRadius: 18, backgroundColor: wash(hue, 18) }} />
						<ui.box style={{ flexDirection: "row", gap: 14, alignItems: "flex-end", marginTop: -Math.round(size * 0.55), paddingLeft: 18, paddingRight: 4 }}>
							<ui.pressable label={`Customize ${b.name}`} tooltip="Customize" onClick={() => openLook(b.id)} style={{ borderRadius: 20, padding: 4, hover: { opacity: 0.92 } }}>
								<BotAvatar avatar={b.avatar} size={size} mood={moodOf(b)} hold={"b:" + b.id} />
							</ui.pressable>
							<ui.box style={{ flexGrow: 1, flexShrink: 1, minWidth: 0, gap: 2, paddingBottom: 8 }}>
								<ui.box style={{ flexDirection: "row", gap: 10, alignItems: "center" }}>
									<ui.text style={{ fontSize: phone.on ? 22 : 24, fontWeight: 700, ...line }}>{b.name}</ui.text>
									{o === null ? <Pill tone="red" text="Thread gone" /> : s && s.tone !== "muted" ? <Pill tone={s.tone} text={s.label} live={s.tone === "accent"} /> : null}
								</ui.box>
								{b.role ? <ui.text style={{ color: "text2", ...line }}>{b.role}</ui.text> : null}
							</ui.box>
						</ui.box>
						<ui.box style={{ flexDirection: "row", gap: 8, alignItems: "center", paddingLeft: 22, paddingTop: 8 }}>
							{project(b.project)}
							<ui.text style={{ ...faint, ...line }}>{agentName(b)}</ui.text>
						</ui.box>
					</ui.box>
					<ui.box style={{ flexDirection: "row", gap: 8 }}>
						<Stat value={open.filter((m) => standing(m).tone === "accent").length} label={phone.on ? "working" : "crew working"} tone="accent" />
						<Stat value={needCount(b)} label="need you" tone="amber" />
						<Stat value={open.filter((m) => m.request && m.requestState !== "merged").length} label={phone.on ? "requests" : "requests open"} tone="green" />
						{phone.on ? null : <Stat value={(crew.get(b.id) ?? []).filter((m) => m.archived).length} label="done lately" />}
					</ui.box>
					<ui.box style={{ flexDirection: "row", gap: 6, alignItems: "center" }}>
						<ui.button kind="primary" size={phone.on ? "md" : "sm"} icon="message" disabled={o === null} onClick={() => ui.openThread(b.thread)} style={phone.on ? { flex: 1 } : undefined}>
							{phone.on ? "Chat" : `Chat with ${b.name}`}
						</ui.button>
						<ui.button kind="secondary" size={phone.on ? "md" : "sm"} icon="wand" onClick={() => openLook(b.id)}>
							Customize
						</ui.button>
						{phone.on ? null : <ui.spacer />}
						{moreMenu(b)}
					</ui.box>
					{needsSection(b)}
					{crewSection(b)}
					{wakesSection(b)}
					{driveCard(b, "rules", "how it works")}
					{driveCard(b, "crewRules", "every crew thread is told")}
					{driveCard(b, "notes", "its plan, what's open and done")}
					{waysIn(b)}
					{connectors(b)}
					<ui.box style={{ gap: 8 }}>
						{heading("About")}
						<ui.box style={cardStyle()}>
							{fact("Permission", false, <ui.text key="t">{APPROVAL_NAMES[b.approval ?? ""] ?? "The agent's default"}</ui.text>)}
							{fact("Made", true, <ui.text key="t">{new Date(b.created).toLocaleDateString()}</ui.text>, b.origin === "agent" && b.creator ? <ui.link key="l" label="by an agent" onClick={() => ui.openThread(b.creator!)} /> : null)}
						</ui.box>
					</ui.box>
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
					<ui.island key="list" style={{ flexGrow: 1, flexShrink: 1, flexBasis: 0, minWidth: 0, minHeight: 0, display: side ? "none" : "flex", media: [{ minWidth: 900, style: { display: "flex" } }] }}>
						{list(open)}
					</ui.island>
					{side ? (
						<ui.island key="side" style={{ flexGrow: 1, flexShrink: 1, flexBasis: 0, minWidth: 0, minHeight: 0, media: [{ minWidth: 900, style: { flexGrow: 0, flexBasis: "56%" } }] }}>
							{side}
						</ui.island>
					) : null}
				</ui.box>
			);
		},
	});
	ui.command({ id: "new-bot", title: "New bot", icon: "robot", palette: true, run: () => openForm() });
}
