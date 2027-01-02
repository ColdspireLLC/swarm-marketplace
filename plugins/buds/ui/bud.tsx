// A Bud's page: who it is and how it stands over its tabs: its rules
// (rules, crew rules and notes, which it writes and the user edits), what
// it remembers, its crew, what wakes it, and its settings, how work
// reaches it among them. A Bud not started yet shows how to start it.
// Laid out as Settings' pages; a phone's tabs are a segmented control.
import { ui, type Child } from "swarm";
import {
	APPROVAL_NAMES,
	deleteBud,
	demote,
	setArea,
	setOutside,
	setPersona,
	setProfile,
	setWebhook,
	start,
	USER,
	remember,
	writeDrive,
	FILE_NAMES,
} from "../bot/bots";
import { crew, standing, requestOpen, worksAs, type Member } from "../bot/crew";
import { hookUrl } from "../bot/cli";
import { configured, flux } from "../bot/connectors";
import { grantHref, granted, needs, type Optional } from "../bot/grants";
import { AREA_MAX, DRIVE_MAX, bots, profileOf, type Bot, type DriveFile } from "../bot/store";
import { repeatDays, week } from "../activity";
import { addWake, pauseWake, removeWake, when, wakesOf, nextRun } from "../bot/schedules";
import { inbox, markRead } from "../bot/inbox";
import { modelName } from "../bot/text";
import { openStudio } from "../customize";
import { read, type Profile } from "../team";
import rules from "../rules.txt";

/** How a Bud may sound and move: the choices its profile takes (rules.txt). */
const choices = (JSON.parse(rules) as { choices: Record<string, string[]> }).choices;
const TEMPERS = choices.temper ?? [];
const TONES = choices.tone ?? [];
const SPEEDS: [number, string][] = [
	[0.5, "Slow"],
	[1, "Normal"],
	[1.5, "Lively"],
	[2, "Fast"],
];
import {
	standingMark,
	tabStyle,
	Face,
	accentAction,
	act,
	age,
	card,
	empty,
	go,
	labelled,
	line,
	openBud,
	page,
	projectName,
	projectOptions,
	choiceRow,
	group,
	quiet,
	row,
	rows,
	section,
	settingRow,
	run,
	session,
	standingLine,
	statusLine,
	wakeWords,
	counted,
} from "./parts";

type Tab = "Rules" | "Memory" | "Crew" | "Schedule" | "Settings";

/** The Bud whose settings are open over the window, and what it's put away for meanwhile, to come back after: its look being changed, or a question. */
const sheet = ui.store({ id: "", look: false, asking: false }, { window: true });

/** Opens a Bud's page at a tab: over what the user's in on a desktop, as the thread they're chatting in; a page of its own on a phone. */
export function openSection(b: Bot, tab: Tab, compact = false) {
	view.tab = tab;
	if (compact) return go("bud/" + b.id + "/drive", b.name);
	sheet.id = b.id;
	ui.showOverlay("bud-settings");
}

/** Closes the settings, where they're open over the window: something else is opened from them. */
function leave() {
	if (sheet.id) ui.hideOverlay("bud-settings");
}

/** Opens its look in the studio, its settings put away while it's up. */
export function openLook(id: string) {
	if (sheet.id) {
		sheet.look = true;
		ui.hideOverlay("bud-settings");
	}
	openStudio(read(), id);
}
/** The studio closed: the settings it was opened from come back. */
export function returnToSettings() {
	if (!sheet.look) return;
	sheet.look = false;
	if (bots.has(sheet.id)) ui.showOverlay("bud-settings");
}

/**
 * Asks before an act, as ui.confirm. A press on the question is one
 * outside the settings under it, which closes them: they come back, unless
 * the act ends what they're of (ends).
 */
async function ask(o: Parameters<typeof ui.confirm>[0], ends = false): Promise<boolean> {
	const id = sheet.id;
	sheet.asking = !!id;
	try {
		const ok = await ui.confirm(o);
		if (id && bots.has(id) && !(ok && ends)) {
			sheet.id = id;
			ui.showOverlay("bud-settings");
		}
		return ok;
	} finally {
		sheet.asking = false;
	}
}

export function registerSettings() {
	ui.overlay({
		id: "bud-settings",
		title: "Bud settings",
		width: 640,
		bare: true,
		onClose: () => {
			stopEdit();
			if (!sheet.look && !sheet.asking) sheet.id = "";
		},
		render: () => {
			const b = bots.get(sheet.id);
			const p = b && profileOf(b);
			if (!b || !p) return null;
			return (
				// One height for every tab, so choosing one moves nothing.
				<ui.column style={{ height: 620, maxHeight: "84vh" }}>
					<ui.column style={{ padding: "16 16 0", gap: 14, flexShrink: 0 }}>
						{header(b, p, false, <ui.iconButton icon="x" label="Close settings" onClick={leave} />)}
						{tabs(b, false)}
					</ui.column>
					<ui.column style={{ flex: 1, minHeight: 0, overflowY: "auto", padding: "18 16 20" }}>
						<ui.column style={{ gap: 24, flexShrink: 0 }}>{tabBody(b, p, false)}</ui.column>
					</ui.column>
				</ui.column>
			);
		},
	});
}
// The tab, the file being edited (as "BUD:FILE") and what's typed: each
// window's own, written only by what the user does, never as it renders.
const view = ui.store(
	{
		tab: "Rules" as Tab,
		editing: "",
		text: "",
		wakeOpen: false,
		wakeOwner: "",
		wakeID: "",
		wakeDays: "Weekdays",
		wakeAt: "09:00",
		wakeTask: "",
		startFor: "",
		startProject: "",
		startArea: "",
		startApproval: "ask",
		startProvider: "",
		startModel: "",
		startEffort: "",
	},
	{ window: true },
);

const SAYS: { [f in DriveFile]: string } = {
	rules: "How it works. It adds to these as you tell it.",
	crewRules: "What every crew thread is told.",
	notes: "Its plan, what's open, what's done.",
};
const EMPTY: { [f in DriveFile]: string } = {
	rules: "None yet. Tell it how you want things done and it writes them here.",
	crewRules: "None yet.",
	notes: "Nothing yet: it keeps its plan here.",
};

function stopEdit() {
	view.editing = "";
}

function editor(key: string, max: number, save: (text: string) => Promise<unknown>, compact: boolean): Child {
	return (
		<ui.column gap="s2">
			<ui.field
				key={"edit-" + key}
				multiline
				autoFocus
				placeholder={key === "area" ? "What it owns" : FILE_NAMES[key as DriveFile] ? "Its " + FILE_NAMES[key as DriveFile] : ""}
				value={view.text}
				onChange={(v) => {
					view.text = v;
				}}
				style={{ height: compact ? 180 : 150, width: "100%" }}
			/>
			<ui.row align="center" gap="s2">
				<ui.text size="small" tone={view.text.length > max ? "red" : "muted"}>
					{`${view.text.length} / ${max}`}
				</ui.text>
				<ui.spacer />
				<ui.button kind="ghost" size="sm" onClick={() => stopEdit()}>
					Cancel
				</ui.button>
				<ui.button
					kind="primary"
					size="sm"
					disabled={session.pending || view.text.length > max}
					onClick={() =>
						run(async () => {
							await save(view.text);
							stopEdit();
						})
					}
				>
					Save
				</ui.button>
			</ui.row>
		</ui.column>
	);
}

/** Bullet lines as the drive keeps them, a line each; anything else as Markdown. */
function driveBody(text: string, empty: string, compact: boolean): Child {
	if (!text.trim())
		return (
			<ui.text tone="muted" style={{ lineHeight: 1.5 }}>
				{empty}
			</ui.text>
		);
	return <ui.markdown text={text} style={{ fontSize: compact ? 16 : undefined }} />;
}

function driveCard(b: Bot, f: DriveFile, compact: boolean): Child {
	const editing = view.editing === b.id + ":" + f;
	return section(
		FILE_NAMES[f].replace(/^./, (c) => c.toUpperCase()),
		<ui.column style={compact ? { borderRadius: "card", backgroundColor: "hover", padding: 16, gap: 10 } : { ...card, padding: "12 14" }}>
			{editing ? editor(f, DRIVE_MAX[f], (t) => writeDrive(bots.get(b.id)!, f, t, "set", USER), compact) : driveBody(b[f], EMPTY[f], compact)}
			{editing || !b[f].trim() ? null : (
				<ui.text size="small" tone="faint">
					{SAYS[f]}
				</ui.text>
			)}
		</ui.column>,
		{
			key: f,
			end: editing
				? undefined
				: quiet("Edit", () => {
						view.editing = b.id + ":" + f;
						view.text = b[f];
					}),
		},
	);
}

/** What a way in needs of Swarm's permissions, and where the user gives it. */
function needing(detail: string, note?: { text: string; grant: Optional }): Child {
	if (!note) return detail;
	return (
		<ui.column gap="s1">
			<ui.text size="small" tone="muted">
				{detail}
			</ui.text>
			<ui.text size="small" tone="muted">
				{note.text}
			</ui.text>
			<ui.link label="Grant…" size="sm" href={grantHref(note.grant)} style={{ alignSelf: "flex-start" }} />
		</ui.column>
	);
}

/** How work reaches it: a mention, its schedule, its webhook. */
function waysIn(b: Bot, compact: boolean): Child[] {
	const ws = wakesOf(b.id).filter((w) => !w.paused);
	const services = [flux.state === "on" && "Flux", configured("ember") && "Ember"].filter(Boolean).join(" and ");
	// Without HTTP its webhook is off, whatever it kept: its address would take nothing.
	const hook = granted.http && !!b.hookKey;
	return [
		row({
			icon: "at",
			title: "Mentions",
			detail: needing(
				granted.mentions ? `@${b.name} in any thread${services ? `, ${services}` : ""}` : `@${b.name} in ${services || "Flux and Ember"}`,
				granted.mentions ? undefined : { text: needs("mentions", `@${b.name} in a thread`), grant: "mentions" },
			),
			end: <ui.toggle tooltip="Mentions" checked={b.outside} onChange={(v) => run(() => setOutside(bots.get(b.id)!, v, USER))} />,
			compact,
		}),
		row({
			icon: "calendar",
			title: "Schedule",
			detail: ws.length ? when(ws[0]!) + (ws.length > 1 ? ` and ${ws.length - 1} more` : "") : "Nothing wakes it yet",
			end: act("Change", () => (view.tab = "Schedule"), { name: "Change its schedule" }),
			compact,
		}),
		row({
			icon: "webhook",
			title: "Webhook",
			detail: needing(hook ? "POST to it from this computer" : "Off", granted.http ? undefined : { text: needs("http", "A webhook"), grant: "http" }),
			end: <ui.toggle tooltip="Webhook" checked={hook} disabled={!granted.http} onChange={(v) => run(() => setWebhook(bots.get(b.id)!, v, USER))} />,
			compact,
		}),
		hook ? (
			<ui.row align="center" gap="s2" style={{ padding: "6 10 6 42" }}>
				<ui.text mono size="small" tone="muted" style={{ ...line, flex: 1 }}>
					{hookUrl(b)}
				</ui.text>
				<ui.iconButton icon="copy" label="Copy the webhook's address" copy={hookUrl(b)} />
			</ui.row>
		) : null,
	];
}

/** What it runs as, which its thread's composer sets. */
function runsAs(b: Bot, compact: boolean): Child[] {
	const w = worksAs(b);
	const agent = (w.provider && session.providers.find((p) => p.id === w.provider)?.name) || w.provider || "Default agent";
	return [
		row({ icon: "bot", title: "Agent", detail: [agent, modelName(w.model ?? "")].filter(Boolean).join(" · "), compact }),
		row({
			icon: "shield",
			title: "Permissions",
			detail: `${APPROVAL_NAMES[w.approval || "ask"] ?? "Ask before acting"}. Its crew get no more.`,
			compact,
		}),
	];
}

function crewRow(m: Member, compact: boolean): Child {
	const s = standing(m);
	return row({
		title: m.title,
		label: `${m.title}: ${s.label}`,
		lead: <ui.box style={{ alignSelf: "flex-start", marginTop: 1 }}>{standingMark(s.tone)}</ui.box>,
		detail: (
			<ui.row gap="s2" align="center" style={{ minWidth: 0 }}>
				<ui.text size="small" tone={s.tone === "amber" || s.tone === "red" ? s.tone : "muted"} style={{ flexShrink: 0 }}>
					{s.label}
				</ui.text>
				{m.branch ? (
					<ui.text size="small" tone="muted" mono style={line}>
						{m.branch}
					</ui.text>
				) : null}
				{requestOpen(m) && m.request ? (
					<ui.text size="small" tone="muted" style={{ flexShrink: 0 }}>
						request open
					</ui.text>
				) : null}
			</ui.row>
		),
		end: (
			<ui.text size="small" tone="faint" style={{ flexShrink: 0 }}>
				{age(Date.parse(m.updated) || Date.now())}
			</ui.text>
		),
		onClick: () => {
			leave();
			ui.openThread(m.id);
		},
		compact,
	});
}

function crewTab(b: Bot, compact: boolean): Child {
	const list = crew.get(b.id) ?? [];
	const open = list.filter((m) => !m.archived);
	const done = list.filter((m) => m.archived);
	if (!list.length)
		return empty(
			"users",
			"No crew yet",
			`Ask ${b.name} for something and it starts threads for it. Give it one of yours from the thread's menu.`,
			compact,
		);
	return (
		<>
			{open.length
				? section(
						"Open",
						rows(
							open.map((m) => crewRow(m, compact)),
							compact,
						),
						{ count: open.length },
					)
				: null}
			{done.length
				? section(
						"Done lately",
						rows(
							done.map((m) => crewRow(m, compact)),
							compact,
						),
					)
				: null}
		</>
	);
}

function scheduleTab(b: Bot, compact: boolean): Child {
	const owner = view.wakeOwner === b.id;
	const activeID = owner ? view.wakeID : "";
	const task = owner ? view.wakeTask : "";
	const at = owner ? view.wakeAt : "09:00";
	const days = owner ? view.wakeDays : "Weekdays";
	const current = repeatDays(days);
	const valid = current.length > 0 && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(at.trim());
	const set = (patch: Partial<{ wakeID: string; wakeTask: string; wakeDays: string; wakeAt: string }>) => {
		if (view.wakeOwner !== b.id) Object.assign(view, { wakeOwner: b.id, wakeID: "", wakeTask: "", wakeAt: "09:00", wakeDays: "Weekdays" });
		Object.assign(view, patch);
	};
	const clear = () => {
		set({ wakeID: "", wakeTask: "", wakeAt: "09:00", wakeDays: "Weekdays" });
		view.wakeOpen = false;
	};
	const ws = wakesOf(b.id);
	const form = owner && view.wakeOpen;
	return (
		<>
			{section(
				"Schedules",
				ws.length
					? rows(
							ws.map((w) =>
								row({
									icon: "calendar",
									title: when(w) + (w.paused ? " · paused" : ""),
									detail: w.task + (w.paused ? "" : " · " + wakeWords(nextRun(w)).replace("Wakes", "Next")),
									end: (
										<ui.row align="center" gap="s1">
											<ui.iconButton
												icon="pencil"
												label="Edit schedule"
												onClick={() => {
													set({ wakeID: w.id, wakeDays: w.days, wakeTask: w.task, wakeAt: w.at });
													view.wakeOpen = true;
												}}
											/>
											<ui.iconButton
												icon="trash"
												label="Remove"
												onClick={() => {
													removeWake(w.id, USER);
													if (activeID === w.id) clear();
												}}
											/>
											<ui.toggle tooltip={`${when(w)}: on`} checked={!w.paused} onChange={(v) => pauseWake(w.id, !v)} style={{ marginLeft: 6 }} />
										</ui.row>
									),
									compact,
								}),
							),
							compact,
						)
					: empty("calendar", `Nothing wakes ${b.name} yet`, "It can set its own, or add one here.", compact),
				{
					end: form
						? undefined
						: quiet(
								"Add a schedule…",
								() => {
									set({ wakeID: "", wakeTask: "", wakeAt: "09:00", wakeDays: "Weekdays" });
									view.wakeOpen = true;
								},
								"plus",
							),
				},
			)}
			{form
				? section(
						activeID ? "Edit schedule" : "New schedule",
						// As Settings' forms: a shade off the page, small names over its fields, what it does beside its button.
						<ui.column style={{ borderRadius: "panel", backgroundColor: "hover", padding: 12, gap: 12 }}>
							{labelled(
								"Task",
								<ui.field
									multiline
									value={task}
									placeholder={`What ${b.name} does when it wakes`}
									onChange={(v) => set({ wakeTask: v })}
									style={{ height: 72, width: "100%" }}
								/>,
							)}
							<ui.row style={{ gap: 16, flexWrap: "wrap", alignItems: "flex-start" }}>
								<ui.column style={{ gap: 4 }}>
									<ui.text size="small" tone="muted" style={{ lineHeight: "20px" }}>
										Days
									</ui.text>
									<ui.row style={{ gap: 4 }}>
										{week.map((day) => {
											const on = current.includes(day);
											return (
												<ui.pressable
													key={day}
													role="checkbox"
													label={day}
													checked={on}
													onClick={() => {
														const chosen = repeatDays(view.wakeOwner === b.id ? view.wakeDays : "Weekdays");
														set({ wakeDays: week.filter((d) => (d === day ? !chosen.includes(d) : chosen.includes(d))).join(",") });
													}}
													style={{
														width: compact ? 38 : 40,
														height: compact ? 40 : 28,
														alignItems: "center",
														justifyContent: "center",
														borderRadius: "button",
														color: "text3",
														hover: { backgroundColor: "press" },
														checked: { backgroundColor: "bg", color: "text", boxShadow: "inset 0 0 0 1px border" },
														transition: { colors: true, duration: 120 },
													}}
												>
													<ui.text size="small" weight={500}>
														{day.slice(0, 3)}
													</ui.text>
												</ui.pressable>
											);
										})}
									</ui.row>
								</ui.column>
								<ui.column style={{ gap: 4, width: 84 }}>
									<ui.text size="small" tone="muted" style={{ lineHeight: "20px" }}>
										Time
									</ui.text>
									<ui.field value={at} placeholder="09:00" onChange={(v) => set({ wakeAt: v })} style={{ width: "100%" }} />
								</ui.column>
							</ui.row>
							<ui.row gap="s2" align="center">
								<ui.text tone="muted" size="small" maxLines={2} style={{ flex: 1 }}>
									{valid
										? wakeWords(nextRun({ id: activeID, bud: b.id, task, days, at: at.trim() })) + ", on this computer's clock"
										: "Choose a day at least, and a time as HH:MM."}
								</ui.text>
								<ui.button kind="ghost" size="sm" onClick={clear}>
									Cancel
								</ui.button>
								<ui.button
									kind="primary"
									size="sm"
									disabled={session.pending || !task.trim() || !valid}
									onClick={() =>
										run(async () => {
											addWake(bots.get(b.id)!, { task: view.wakeTask, days: view.wakeDays, at: view.wakeAt.trim() }, USER, view.wakeID || undefined);
											clear();
										})
									}
								>
									{activeID ? "Save schedule" : "Add schedule"}
								</ui.button>
							</ui.row>
						</ui.column>,
					)
				: null}
		</>
	);
}

function textEditor(key: "area" | "name" | "role" | "talk", max: number, save: (t: string) => Promise<unknown>, compact: boolean): Child {
	const done = () =>
		run(async () => {
			await save(view.text);
			stopEdit();
		});
	if (key === "area" || key === "talk")
		return (
			<ui.column key={key} style={{ padding: compact ? 16 : "10 14" }}>
				{editor(key, max, save, compact)}
			</ui.column>
		);
	// Past its most, what's typed stays and says so, as the editor's count does: not cut.
	const over = view.text.trim().length > max;
	return (
		<ui.column key={key} gap="s2" style={{ padding: compact ? "8 16" : "9 14" }}>
			<ui.row gap="s2" align="center">
				<ui.field autoFocus value={view.text} onChange={(v) => (view.text = v)} onSubmit={() => (over ? undefined : done())} style={{ flex: 1 }} />
				<ui.button kind="ghost" size="sm" onClick={() => stopEdit()}>
					Cancel
				</ui.button>
				<ui.button kind="primary" size="sm" disabled={session.pending || over} onClick={done}>
					Save
				</ui.button>
			</ui.row>
			{over ? (
				<ui.text size="small" tone="red">
					{`${key === "name" ? "A name" : "A role"} of ${max} characters at most.`}
				</ui.text>
			) : null}
		</ui.column>
	);
}

/** A row of a Bud's text: what it's set to, which a tap edits in its place. */
function textRow(
	b: Bot,
	key: "area" | "name" | "role" | "talk",
	label: string,
	value: string,
	max: number,
	save: (t: string) => Promise<unknown>,
	compact: boolean,
): Child {
	if (view.editing === b.id + ":" + key) return textEditor(key, max, save, compact);
	return settingRow({
		label,
		value: value || "Not set",
		below: key === "area" || key === "talk",
		compact,
		onClick: () => {
			view.editing = b.id + ":" + key;
			view.text = value;
		},
	});
}

/** Makes it a plain thread, asked first. */
const plain = (b: Bot) =>
	run(async () => {
		const ok = await ask(
			{
				title: `Make ${b.name} a plain thread?`,
				text: "Its rules and notes go. Its conversation and its crew's threads stay, and you can start it again.",
				action: "Make it a thread",
			},
			true,
		);
		if (!ok) return;
		leave();
		await demote(bots.get(b.id)!, USER);
	});

/** Deletes it, asked first. */
const remove = (b: Bot) =>
	run(async () => {
		const ok = await ask(
			{
				title: `Delete ${b.name}?`,
				text: "Its character, rules and notes go and its thread is archived. Its crew's threads stay, as threads of their own.",
				action: "Delete",
				danger: true,
			},
			true,
		);
		if (!ok) return;
		leave();
		await deleteBud(b.id, USER);
		go("team", "Team", true);
	});

/** What a Bud's row offers on a right-click, in either sidebar. */
export function budMenu(b: Bot, compact: boolean): Child {
	const unread = inbox.items.filter((i) => i.bud === b.id && !i.read && i.kind !== "question").map((i) => i.id);
	return (
		<ui.menu context label={b.name}>
			<ui.item icon="message" label="Open chat" onClick={() => openBud(b)} />
			<ui.item icon="settings" label="Settings…" onClick={() => openSection(b, "Settings", compact)} />
			<ui.item icon="file-text" label="Rules and notes…" onClick={() => openSection(b, "Rules", compact)} />
			<ui.item icon="color-palette" label="Customize look…" onClick={() => openLook(b.id)} />
			{unread.length ? <ui.item icon="check" label="Mark read" onClick={() => markRead(unread)} /> : null}
			<ui.separator />
			<ui.item icon="chat-bubble" label="Make it a plain thread…" onClick={() => plain(b)} />
			<ui.item icon="trash" label="Delete…" danger onClick={() => remove(b)} />
		</ui.menu>
	);
}

/** Its settings, in groups as Settings has them: who it is, how work reaches it, its character, and how it ends. */
function settingsTab(b: Bot, p: Profile, compact: boolean): Child {
	const now = () => bots.get(b.id)!;
	const persona = (patch: Parameters<typeof setPersona>[1]) => run(async () => setPersona(String(p.id), patch, USER));
	return (
		<>
			{group(
				"who",
				"Profile",
				[
					textRow(b, "name", "Name", b.name, 28, (t) => setProfile(now(), { name: t }, USER), compact),
					textRow(b, "role", "Role", b.role, 36, (t) => setProfile(now(), { role: t }, USER), compact),
					textRow(b, "area", "What it owns", b.area, AREA_MAX, (t) => setArea(now(), t, USER), compact),
					settingRow({
						label: "Look",
						value: "Character, colours, face and extras",
						below: true,
						lead: compact ? <Face p={p} b={b} size={28} still /> : undefined,
						action: "Customize…",
						compact,
						onClick: () => openLook(String(p.id)),
					}),
				],
				"What it owns is told to it as it changes, and every crew thread works within it.",
				compact,
			)}
			{group("ways", "Ways in", waysIn(b, compact), undefined, compact)}
			{group(
				"runs",
				"Runs as",
				runsAs(b, compact),
				undefined,
				compact,
				quiet("Change in its thread", () => {
					leave();
					openBud(b);
				}),
			)}
			{group(
				"voice",
				"Voice",
				[
					choiceRow({
						label: "Personality",
						detail: "What it's like to work with",
						value: String(p.temper ?? "Curious"),
						options: TEMPERS.map((v) => ({ value: v, label: v })),
						set: (temper) => persona({ temper }),
						compact,
					}),
					choiceRow({
						label: "Tone",
						detail: "How it puts things",
						value: String(p.tone ?? "Direct"),
						options: TONES.map((v) => ({ value: v, label: v })),
						set: (tone) => persona({ tone }),
						compact,
					}),
					textRow(
						b,
						"talk",
						"How it talks",
						String(p.instructions ?? ""),
						2000,
						async (t) => setPersona(String(p.id), { instructions: t }, USER),
						compact,
					),
				],
				"How it sounds, told to it with its rules.",
				compact,
			)}
			{group(
				"motion",
				"Motion",
				[
					choiceRow({
						label: "Animation",
						detail: "How fast it moves",
						value: String(p.speed ?? 1),
						options: SPEEDS.map(([v, l]) => ({ value: String(v), label: l })),
						set: (v) => persona({ speed: Number(v) }),
						compact,
					}),
					settingRow({
						label: "Celebrations",
						detail: "As its crew's work merges",
						compact,
						toggle: { on: !!p.celebrate, set: (celebrate) => persona({ celebrate }) },
					}),
					settingRow({
						label: "Reaction sounds",
						detail: "A sound as it finishes",
						compact,
						toggle: { on: !!p.sound, set: (sound) => persona({ sound }) },
					}),
					settingRow({
						label: "Follows the pointer",
						detail: "Its eyes, as the pointer moves by",
						compact,
						toggle: { on: !!p.tracking, set: (tracking) => persona({ tracking }) },
					}),
				],
				undefined,
				compact,
			)}
			{group(
				"end",
				"",
				[
					settingRow({
						label: "Make it a plain thread",
						detail: "Its conversation and its crew's threads stay; its rules go",
						tone: "accent",
						action: "Make a thread…",
						compact,
						onClick: () => plain(b),
					}),
					settingRow({
						label: `Delete ${b.name}`,
						detail: "Its thread is archived; its crew's threads stay",
						tone: "red",
						action: "Delete…",
						compact,
						onClick: () => remove(b),
					}),
				],
				"A plain thread keeps the conversation and lets its crew go; deleting it also archives its thread.",
				compact,
			)}
		</>
	);
}

function header(b: Bot | undefined, p: Profile, compact: boolean, end?: Child): Child {
	const s = statusLine(b, p);
	const sub = b ? [b.role || "Bud", projectName(b.project) && `in ${projectName(b.project)}`].filter(Boolean).join(" ") : String(p.role || "Bud");
	if (compact)
		return (
			<ui.column style={{ alignItems: "center", gap: 6, paddingTop: 8 }}>
				<Face p={p} b={b} size={96} />
				<ui.text weight={600} style={{ fontSize: 22, letterSpacing: "-.015em", marginTop: 4 }}>
					{p.name}
				</ui.text>
				<ui.text tone="muted">{sub}</ui.text>
				{b ? (
					<ui.text size="small" style={{ color: s.tone === "amber" ? "amber" : "text2", textAlign: "center" }} maxLines={2}>
						{s.text}
					</ui.text>
				) : null}
				{b ? (
					<ui.row style={{ width: "100%", paddingTop: 8 }}>{accentAction("Open its thread", () => openBud(b), false, "message", true)}</ui.row>
				) : null}
			</ui.column>
		);
	return (
		<ui.row align="center" gap="s4">
			<Face p={p} b={b} size={52} />
			<ui.column grow={1} style={{ minWidth: 0, gap: 2 }}>
				<ui.text weight={600} size="display" style={line}>
					{p.name}
				</ui.text>
				{standingLine(b ? sub : "", b ? s : { text: sub, tone: "muted" })}
			</ui.column>
			{b ? (
				<ui.row gap="s2" align="center">
					<ui.iconButton icon="color-palette" label="Change look" onClick={() => openLook(String(p.id))} />
					{end ?? (
						<ui.button kind="secondary" onClick={() => openBud(b)}>
							Open thread
						</ui.button>
					)}
				</ui.row>
			) : null}
		</ui.row>
	);
}

const memoryDraft = ui.store({ owner: "", id: "", text: "" }, { window: true });
function memories(b: Bot, compact: boolean): Child {
	const list = b.memories ?? [];
	const active = memoryDraft.owner === b.id;
	const edit = active ? memoryDraft.id : "";
	const text = active ? memoryDraft.text : "";
	const start = (id = "", text = "") => Object.assign(memoryDraft, { owner: b.id, id, text });
	return (
		<>
			{section(
				edit ? "Edit memory" : "Remember something",
				<ui.column gap="s4">
					<ui.field
						multiline
						key={b.id + edit}
						style={{ height: 64, width: "100%" }}
						placeholder="What should I remember?"
						value={text}
						onChange={(v) => start(edit, v)}
					/>
					<ui.row align="center" gap="s2" style={{ paddingLeft: 4 }}>
						<ui.text size="small" tone={text.length > 360 ? "red" : "muted"} style={{ flex: 1 }}>
							{text.length > 300 ? `${text.length} / 360` : `A decision, or a problem that comes back: ${b.name} knows it in every conversation.`}
						</ui.text>
						{edit ? (
							<ui.button kind="ghost" size="sm" onClick={() => start()}>
								Cancel
							</ui.button>
						) : null}
						<ui.button
							kind="primary"
							size="sm"
							disabled={!text.trim() || text.length > 360}
							onClick={() =>
								run(async () => {
									remember(b, text, USER, edit || undefined);
									start();
								})
							}
						>
							{edit ? "Save memory" : "Remember"}
						</ui.button>
					</ui.row>
				</ui.column>,
				{ key: "remember" },
			)}
			{list.length
				? section(
						"Memories",
						rows(
							list.map((m) =>
								row({
									title: m.text,
									lines: 6,
									detail: learned(m.at) + (m.repeats > 1 ? ` · seen ${m.repeats} times` : ""),
									end: (
										<ui.row gap="s1">
											<ui.iconButton icon="pencil" label="Edit memory" onClick={() => start(m.id, m.text)} />
											<ui.iconButton
												icon="trash"
												label="Forget memory"
												onClick={() =>
													run(async () => {
														if (await ask({ title: "Forget this memory?", text: m.text, action: "Forget", danger: true })) {
															remember(b, "", USER, m.id, true);
															if (edit === m.id) start();
														}
													})
												}
											/>
										</ui.row>
									),
									compact,
								}),
							),
							compact,
						),
						{ count: list.length },
					)
				: null}
		</>
	);
}

/** When it learned something, as Swarm says days: "Learned today", "Learned 3 days ago". */
function learned(at: number): string {
	const days = Math.floor((new Date().setHours(0, 0, 0, 0) - new Date(at).setHours(0, 0, 0, 0)) / 864e5);
	return "Learned " + (days <= 0 ? "today" : days === 1 ? "yesterday" : `${days} days ago`);
}

function tabs(b: Bot, compact: boolean): Child {
	const n = (crew.get(b.id) ?? []).filter((m) => !m.archived).length;
	// A phone's four fit its width: what it remembers is with its rules there.
	const list: Tab[] = compact ? ["Rules", "Crew", "Schedule", "Settings"] : ["Rules", "Memory", "Crew", "Schedule", "Settings"];
	return (
		<ui.segmented
			key={compact ? "segmented" : "tabs"}
			label={`${b.name}'s page`}
			{...tabStyle(compact)}
			value={compact && view.tab === "Memory" ? "Rules" : view.tab}
			options={list.map((t) => counted(t, t, t === "Crew" ? n : t === "Memory" ? (b.memories?.length ?? 0) : 0))}
			onChange={(t) => (view.tab = t as Tab)}
		/>
	);
}

/** Starting a Bud that has no thread: its project, what it owns, and what it may do. */
function startForm(p: Profile, compact: boolean): Child {
	const mine = view.startFor === String(p.id);
	const area = mine ? view.startArea : "";
	const project = mine ? view.startProject : "";
	return (
		<>
			<ui.text tone="muted" style={{ lineHeight: 1.5 }}>
				{p.name} starts a thread of its own, told what it owns. It runs crew threads for the work, in the project each is in, and asks you when it
				needs a call.
			</ui.text>
			{labelled(
				"Project",
				<ui.select
					label="Project"
					kind="field"
					value={project}
					options={projectOptions()}
					onChange={(v) => Object.assign(view, { startFor: String(p.id), startProject: v })}
				/>,
			)}
			{labelled(
				"What it owns",
				<ui.field
					multiline
					value={area}
					placeholder="Everything about… Keep it… Tell me when…"
					onChange={(v) => Object.assign(view, { startFor: String(p.id), startArea: v })}
					style={{ height: 110, width: "100%" }}
				/>,
			)}
			<ui.row gap="s2" align="center" wrap>
				<ui.agentPicker
					provider={view.startProvider}
					value={view.startModel}
					effort={view.startEffort}
					onChange={(v) => Object.assign(view, { startProvider: v.provider, startModel: v.model ?? "", startEffort: v.effort ?? "" })}
				/>
				<ui.modePicker provider={view.startProvider} value={view.startApproval} onChange={(v) => (view.startApproval = v)} />
				<ui.spacer />
				{accentAction(
					"Start " + p.name,
					() =>
						run(async () => {
							const b = await start(
								String(p.id),
								{
									project,
									area,
									approval: view.startApproval,
									provider: view.startProvider || undefined,
									model: view.startModel || undefined,
									effort: view.startEffort || undefined,
								},
								USER,
							);
							view.startArea = "";
							view.startFor = "";
							ui.toast(`${b.name} is starting`);
						}),
					session.pending,
					undefined,
					compact,
				)}
			</ui.row>
		</>
	);
}

/** What the tab chosen holds. */
function tabBody(b: Bot, p: Profile, compact: boolean): Child {
	const files = (["rules", "crewRules", "notes"] as DriveFile[]).map((f) => driveCard(b, f, compact));
	const body: { [t in Tab]: () => Child } = {
		Rules: () => (
			<>
				{files}
				{compact ? memories(b, true) : null}
			</>
		),
		Memory: () => (compact ? body.Rules() : memories(b, false)),
		Crew: () => crewTab(b, compact),
		Schedule: () => scheduleTab(b, compact),
		Settings: () => settingsTab(b, p, compact),
	};
	return body[view.tab]();
}

export function budPage(id: string, compact: boolean): Child {
	const p = profileOf(id);
	if (!p) return page(<ui.text tone="muted">That Bud is gone.</ui.text>, compact);
	const b = bots.get(id);
	if (!b)
		return page(
			<>
				{header(undefined, p, compact)}
				{startForm(p, compact)}
			</>,
			compact,
		);
	return page(
		<>
			{header(b, p, compact)}
			{tabs(b, compact)}
			{tabBody(b, p, compact)}
		</>,
		compact,
	);
}
