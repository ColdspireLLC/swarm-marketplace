// A Bud's page: who it is and how it stands, its drive (rules, crew rules
// and notes, which it writes and the user edits), its crew, what wakes it,
// how work reaches it, and its settings. A Bud not started yet shows how
// to start it. A phone stacks it, its tabs a segmented control.
import { ui, type Child, type IconName } from "swarm";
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
import { inbox } from "../bot/inbox";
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
	age,
	card,
	go,
	line,
	moodOf,
	moodPill,
	openBud,
	page,
	projectName,
	projectOptions,
	choiceRow,
	group,
	settingRow,
	run,
	session,
	statusLine,
	sunk,
	wakeWords,
	counted,
} from "./parts";

type Tab = "Memories" | "Drive" | "Crew" | "Schedule" | "Settings" | DriveFile | "Connections" | "Permissions";

export function openSection(b: Bot, tab: Tab) {
	view.tab = tab;
	go("bud/" + b.id + "/drive", b.name);
}
// The tab, the file being edited (as "BUD:FILE") and what's typed: each
// window's own, written only by what the user does, never as it renders.
const view = ui.store(
	{
		tab: "Drive" as Tab,
		editing: "",
		text: "",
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

const ICON: { [f in DriveFile]: IconName } = { rules: "scroll-text", crewRules: "users", notes: "notebook" };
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
				style={{ height: compact ? 180 : 150 }}
			/>
			<ui.row align="center" gap="s2">
				<ui.text size="small" tone={view.text.length > max ? "red" : "muted"}>
					{`${view.text.length} / ${max}`}
				</ui.text>
				<ui.spacer />
				<ui.button kind="ghost" onClick={() => stopEdit()}>
					Cancel
				</ui.button>
				{accentAction(
					"Save",
					() =>
						run(async () => {
							await save(view.text);
							stopEdit();
						}),
					session.pending || view.text.length > max,
				)}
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
	return (
		<ui.column key={f} style={{ ...card, padding: 0, gap: 0 }}>
			<ui.row align="center" gap="s2" style={{ padding: "12 16", borderBottom: "1px solid divider" }}>
				<ui.icon icon={ICON[f]} tone="muted" />
				<ui.text weight={600}>{FILE_NAMES[f].replace(/^./, (c) => c.toUpperCase())}</ui.text>
				{compact ? null : (
					<ui.text size="small" tone="muted" style={{ ...line, flex: 1 }}>
						{SAYS[f]}
					</ui.text>
				)}
				{compact ? <ui.spacer /> : null}
				{editing ? null : (
					<ui.button
						kind="ghost"
						size="sm"
						onClick={() => {
							view.editing = b.id + ":" + f;
							view.text = b[f];
						}}
					>
						Edit
					</ui.button>
				)}
			</ui.row>
			<ui.column style={{ padding: "12 16 14" }}>
				{editing ? editor(f, DRIVE_MAX[f], (t) => writeDrive(bots.get(b.id)!, f, t, "set", USER), compact) : driveBody(b[f], EMPTY[f], compact)}
			</ui.column>
		</ui.column>
	);
}

function stat(n: number, label: string): Child {
	return (
		<ui.column style={{ flex: 1, padding: "10 12", borderRadius: "control", backgroundColor: "hover", gap: 2 }}>
			<ui.text weight={600} style={{ fontSize: 20, letterSpacing: "-.01em" }}>
				{String(n)}
			</ui.text>
			<ui.text size="small" tone="muted">
				{label}
			</ui.text>
		</ui.column>
	);
}

function wayRow(
	icon: IconName,
	title: string,
	detail: string,
	toggle?: { checked: boolean; onChange: (v: boolean) => unknown; disabled?: boolean },
	onClick?: () => unknown,
	note?: { text: string; grant: Optional },
): Child {
	return (
		<ui.row align="center" gap="s3" style={{ minHeight: 44, padding: note ? "8 0" : undefined, borderBottom: "1px solid divider" }}>
			<ui.icon icon={icon} tone="muted" />
			<ui.column grow={1} style={{ minWidth: 0 }}>
				<ui.text style={line}>{title}</ui.text>
				{detail ? (
					<ui.text size="small" tone="muted" style={line}>
						{detail}
					</ui.text>
				) : null}
				{note ? (
					<ui.text size="small" tone="muted">
						{note.text}
					</ui.text>
				) : null}
				{note ? <ui.link label="Grant…" size="sm" href={grantHref(note.grant)} style={{ alignSelf: "flex-start" }} /> : null}
			</ui.column>
			{toggle ? (
				<ui.toggle tooltip={title} checked={toggle.checked} disabled={toggle.disabled} onChange={toggle.onChange} />
			) : onClick ? (
				<ui.iconButton icon="chevron-right" label={title} onClick={onClick} />
			) : null}
		</ui.row>
	);
}

function waysIn(b: Bot): Child {
	const ws = wakesOf(b.id).filter((w) => !w.paused);
	const fluxOn = flux.state === "on";
	const emberOn = configured("ember");
	const services = [fluxOn && "Flux", emberOn && "Ember"].filter(Boolean).join(" and ");
	// Without HTTP its webhook is off, whatever it kept: its address would take nothing.
	const hook = granted.http && !!b.hookKey;
	return (
		<ui.column>
			{wayRow(
				"at",
				"Mentions",
				granted.mentions ? `@${b.name} in any thread${services ? `, ${services}` : ""}` : `@${b.name} in ${services || "Flux and Ember"}`,
				{
					checked: b.outside,
					onChange: (v) => run(() => setOutside(bots.get(b.id)!, v, USER)),
				},
				undefined,
				granted.mentions ? undefined : { text: needs("mentions", `@${b.name} in a thread`), grant: "mentions" },
			)}
			{wayRow(
				"calendar",
				ws.length ? when(ws[0]!) : "Schedule",
				ws.length > 1 ? `and ${ws.length - 1} more` : ws.length ? ws[0]!.task.split("\n")[0]! : "Nothing wakes it yet",
				undefined,
				() => (view.tab = "Schedule"),
			)}
			{wayRow(
				"webhook",
				"Webhook",
				hook ? "POST to it from this computer" : "Off",
				{
					checked: hook,
					disabled: !granted.http,
					onChange: (v) => run(() => setWebhook(bots.get(b.id)!, v, USER)),
				},
				undefined,
				granted.http ? undefined : { text: needs("http", "A webhook"), grant: "http" },
			)}
			{hook ? (
				<ui.row align="center" gap="s2" style={{ marginTop: 10, padding: "8 8 8 12", borderRadius: "control", backgroundColor: "hover" }}>
					<ui.text mono size="small" tone="muted" style={{ ...line, flex: 1 }}>
						{hookUrl(b)}
					</ui.text>
					<ui.iconButton icon="copy" label="Copy the webhook's address" copy={hookUrl(b)} />
				</ui.row>
			) : null}
		</ui.column>
	);
}

function aside(b: Bot, compact: boolean): Child {
	const list = crew.get(b.id) ?? [];
	const weekAgo = Date.now() - 7 * 864e5;
	const asked = inbox.items.filter((i) => i.bud === b.id && i.kind === "question" && i.at > weekAgo).length;
	const w = worksAs(b);
	return (
		<ui.column gap="s5" style={compact ? undefined : { width: 300, flexShrink: 0 }}>
			<ui.column gap="s2">
				<ui.text size="small" tone="muted" weight={550}>
					Lately
				</ui.text>
				<ui.row gap="s2">
					{stat(list.length, list.length === 1 ? "crew thread" : "crew threads")}
					{stat(asked, asked === 1 ? "question this week" : "questions this week")}
				</ui.row>
			</ui.column>
			<ui.column gap="s1">
				<ui.text size="small" tone="muted" weight={550}>
					Ways in
				</ui.text>
				{waysIn(b)}
			</ui.column>
			<ui.column gap="s1">
				<ui.text size="small" tone="muted" weight={550}>
					Works as
				</ui.text>
				{wayRow(
					"sparkle",
					[(w.provider && session.providers.find((p) => p.id === w.provider)?.name) || w.provider || "Default agent", w.model]
						.filter(Boolean)
						.join(" · "),
					"Its thread's agent: switch it there",
				)}
				{wayRow("shield", APPROVAL_NAMES[w.approval || "ask"] ?? "Ask before acting", "What it may do without asking; its crew get no more")}
			</ui.column>
		</ui.column>
	);
}

function crewRow(m: Member, compact: boolean): Child {
	const s = standing(m);
	const icon: Child = standingMark(s.tone);
	return (
		<ui.pressable
			key={m.id}
			label={`${m.title}: ${s.label}`}
			onClick={() => ui.openThread(m.id)}
			style={{
				flexDirection: "row",
				alignItems: "flex-start",
				gap: 12,
				minHeight: compact ? 60 : 52,
				padding: "8 12",
				borderRadius: "button",
				hover: { backgroundColor: "hover" },
				active: { backgroundColor: "hover" },
			}}
		>
			<ui.box style={{ width: 20, height: compact ? 22 : 20, alignItems: "center", justifyContent: "center", flexShrink: 0 }}>{icon}</ui.box>
			<ui.column grow={1} style={{ minWidth: 0 }} gap="s1">
				<ui.text weight={500} style={{ ...line, fontSize: compact ? 16 : undefined }}>
					{m.title}
				</ui.text>
				<ui.row gap="s2" align="center">
					<ui.text size="small" style={{ color: s.tone === "muted" ? "text3" : s.tone }}>
						{s.label}
					</ui.text>
					{m.branch ? (
						<ui.text size="small" tone="muted" mono style={line}>
							{m.branch}
						</ui.text>
					) : null}
					{requestOpen(m) ? (
						<ui.text size="small" tone="green">
							{m.request ? "request open" : ""}
						</ui.text>
					) : null}
					<ui.text size="small" tone="muted">
						{age(Date.parse(m.updated) || Date.now())}
					</ui.text>
				</ui.row>
			</ui.column>
			<ui.icon icon="chevron-right" tone="muted" style={{ alignSelf: "center" }} />
		</ui.pressable>
	);
}

function crewTab(b: Bot, compact: boolean): Child {
	const list = crew.get(b.id) ?? [];
	const open = list.filter((m) => !m.archived);
	const done = list.filter((m) => m.archived);
	if (!list.length)
		return (
			<ui.column style={{ ...sunk, alignItems: "center", padding: 28 }}>
				<ui.icon icon="users" tone="muted" />
				<ui.text weight={600}>No crew yet</ui.text>
				<ui.text tone="muted" size="small" style={{ textAlign: "center", maxWidth: 360 }}>
					Ask {b.name} for something and it starts threads for it, each in a worktree of its own. You can give it a thread of yours from the thread's
					menu.
				</ui.text>
			</ui.column>
		);
	return (
		<ui.column gap="s4">
			{open.length ? (
				<ui.column gap="s1">
					<ui.text size="small" tone="muted" weight={550}>
						Open
					</ui.text>
					{open.map((m) => crewRow(m, compact))}
				</ui.column>
			) : null}
			{done.length ? (
				<ui.column gap="s1">
					<ui.text size="small" tone="muted" weight={550}>
						Done lately
					</ui.text>
					{done.map((m) => crewRow(m, compact))}
				</ui.column>
			) : null}
		</ui.column>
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
	const clear = () => set({ wakeID: "", wakeTask: "", wakeAt: "09:00", wakeDays: "Weekdays" });
	const ws = wakesOf(b.id);
	return (
		<ui.column gap="s4">
			{ws.length ? (
				<ui.column style={{ ...card, padding: 0, gap: 0 }}>
					{ws.map((w, i) => (
						<ui.row key={w.id} align="center" gap="s3" style={{ padding: "12 14", borderTop: i ? "1px solid divider" : undefined }}>
							<ui.icon icon="calendar" tone={w.paused ? "faint" : "muted"} />
							<ui.column grow={1} style={{ minWidth: 0 }} gap="s1">
								<ui.text weight={550} style={{ color: w.paused ? "text3" : "text" }}>
									{when(w)}
									{w.paused ? " · paused" : ""}
								</ui.text>
								<ui.text size="small" tone="muted" maxLines={2}>
									{w.task}
								</ui.text>
								{w.paused ? null : (
									<ui.text size="small" tone="muted">
										{wakeWords(nextRun(w)).replace("Wakes", "Next")}
									</ui.text>
								)}
							</ui.column>
							<ui.toggle tooltip={`${when(w)}: on`} checked={!w.paused} onChange={(v) => pauseWake(w.id, !v)} />
							<ui.iconButton
								icon="pencil"
								label="Edit schedule"
								onClick={() => set({ wakeID: w.id, wakeDays: w.days, wakeTask: w.task, wakeAt: w.at })}
							/>
							<ui.iconButton
								icon="trash"
								label="Remove"
								onClick={() => {
									removeWake(w.id, USER);
									if (activeID === w.id) clear();
								}}
							/>
						</ui.row>
					))}
				</ui.column>
			) : (
				<ui.text tone="muted">Nothing wakes {b.name} yet. It can set its own, or add one here.</ui.text>
			)}
			<ui.column style={{ ...sunk, gap: 10 }}>
				<ui.text weight={600}>{activeID ? "Edit schedule" : "New schedule"}</ui.text>
				<ui.field
					multiline
					value={task}
					placeholder={`What ${b.name} does when it wakes`}
					onChange={(v) => set({ wakeTask: v })}
					style={{ height: 84 }}
				/>
				<ui.text weight={500}>Repeat on</ui.text>
				<ui.row gap="s1" wrap>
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
									width: compact ? 36 : 42,
									height: 36,
									alignItems: "center",
									justifyContent: "center",
									borderRadius: "button",
									borderWidth: 1,
									borderColor: on ? "accent" : "border",
									backgroundColor: on ? "selected" : "bg",
									hover: { backgroundColor: "press" },
								}}
							>
								<ui.text weight={550} style={{ color: on ? "accent" : "text2" }}>
									{day.slice(0, 2)}
								</ui.text>
							</ui.pressable>
						);
					})}
				</ui.row>
				<ui.row gap="s2" align="center">
					<ui.text>Start time</ui.text>
					<ui.spacer />
					<ui.field value={at} placeholder="09:00" onChange={(v) => set({ wakeAt: v })} style={{ width: 90 }} />
					<ui.text tone="muted" size="small">
						Host time
					</ui.text>
				</ui.row>
				<ui.text tone="muted" size="small">
					{valid ? wakeWords(nextRun({ id: activeID, bud: b.id, task, days, at: at.trim() })) : "Select at least one day and enter a time as HH:MM."}
				</ui.text>
				<ui.row gap="s2" align="center">
					<ui.spacer />
					{activeID ? (
						<ui.button kind="ghost" onClick={clear}>
							Cancel
						</ui.button>
					) : null}
					{accentAction(
						activeID ? "Save schedule" : "Add schedule",
						() =>
							run(async () => {
								addWake(bots.get(b.id)!, { task: view.wakeTask, days: view.wakeDays, at: view.wakeAt.trim() }, USER, view.wakeID || undefined);
								clear();
							}),
						session.pending || !task.trim() || !valid,
					)}
				</ui.row>
			</ui.column>
		</ui.column>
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
			<ui.column key={key} style={{ padding: 16 }}>
				{editor(key, max, save, compact)}
			</ui.column>
		);
	// Past its most, what's typed stays and says so, as the editor's count does: not cut.
	const over = view.text.trim().length > max;
	return (
		<ui.column key={key} gap="s2" style={{ padding: "8 16" }}>
			<ui.row gap="s2" align="center">
				<ui.field autoFocus value={view.text} onChange={(v) => (view.text = v)} onSubmit={() => (over ? undefined : done())} style={{ flex: 1 }} />
				<ui.button kind="ghost" onClick={() => stopEdit()}>
					Cancel
				</ui.button>
				{accentAction("Save", done, session.pending || over)}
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

/** Its settings, in groups as a phone's Settings: who it is, its character, and how it ends. */
function settingsTab(b: Bot, p: Profile, compact: boolean): Child {
	const now = () => bots.get(b.id)!;
	return (
		<ui.column gap="s6">
			{group(
				"who",
				"",
				[
					textRow(b, "name", "Name", b.name, 28, (t) => setProfile(now(), { name: t }, USER), compact),
					textRow(b, "role", "Role", b.role, 36, (t) => setProfile(now(), { role: t }, USER), compact),
					textRow(b, "area", "What it owns", b.area, AREA_MAX, (t) => setArea(now(), t, USER), compact),
				],
				"What it owns is told to it as it changes, and every crew thread works within it.",
			)}
			{group(
				"look",
				"Look",
				[
					settingRow({
						label: "Character and outfit",
						lead: <Face p={p} b={b} size={28} still />,
						compact,
						onClick: () => openStudio(read(), String(p.id)),
					}),
				],
				"Its character, colours, face and extras, in its studio.",
			)}
			{group(
				"voice",
				"Voice",
				[
					choiceRow({
						label: "Personality",
						value: String(p.temper ?? "Curious"),
						options: TEMPERS.map((v) => ({ value: v, label: v })),
						set: (v) => run(async () => setPersona(String(p.id), { temper: v }, USER)),
						compact,
					}),
					choiceRow({
						label: "Tone",
						value: String(p.tone ?? "Direct"),
						options: TONES.map((v) => ({ value: v, label: v })),
						set: (v) => run(async () => setPersona(String(p.id), { tone: v }, USER)),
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
				"How it sounds, told to it with its rules. What it does is its drive's.",
			)}
			{group(
				"motion",
				"Motion",
				[
					choiceRow({
						label: "Animation",
						value: String(p.speed ?? 1),
						options: SPEEDS.map(([v, l]) => ({ value: String(v), label: l })),
						set: (v) => run(async () => setPersona(String(p.id), { speed: Number(v) }, USER)),
						compact,
					}),
					settingRow({
						label: "Celebrations",
						compact,
						toggle: { on: !!p.celebrate, set: (on) => run(async () => setPersona(String(p.id), { celebrate: on }, USER)) },
					}),
					settingRow({
						label: "Reaction sounds",
						compact,
						toggle: { on: !!p.sound, set: (on) => run(async () => setPersona(String(p.id), { sound: on }, USER)) },
					}),
					settingRow({
						label: "Follows the pointer",
						compact,
						toggle: { on: !!p.tracking, set: (on) => run(async () => setPersona(String(p.id), { tracking: on }, USER)) },
					}),
				],
				"How it moves in its thread and on the team.",
			)}
			{group(
				"end",
				"",
				[
					settingRow({
						label: "Make it a plain thread",
						tone: "accent",
						chevron: false,
						compact,
						onClick: () =>
							run(async () => {
								const ok = await ui.confirm({
									title: `Make ${b.name} a plain thread?`,
									text: "Its drive goes. Its conversation and its crew's threads stay, and you can start it again.",
									action: "Make it a thread",
								});
								if (ok) await demote(now(), USER);
							}),
					}),
					settingRow({
						label: `Delete ${b.name}`,
						tone: "red",
						chevron: false,
						compact,
						onClick: () =>
							run(async () => {
								const ok = await ui.confirm({
									title: `Delete ${b.name}?`,
									text: "Its character and drive go and its thread is archived. Its crew's threads stay, as threads of their own.",
									action: "Delete",
									danger: true,
								});
								if (ok) {
									await deleteBud(b.id, USER);
									go("team", "Team", true);
								}
							}),
					}),
				],
				"A plain thread keeps the conversation and lets its crew go; deleting it also archives its thread.",
			)}
		</ui.column>
	);
}

function header(b: Bot | undefined, p: Profile, compact: boolean): Child {
	const mood = moodOf(b);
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
		<ui.row align="center" gap="s5">
			<Face p={p} b={b} size={88} />
			<ui.column grow={1} gap="s1" style={{ minWidth: 0 }}>
				<ui.text weight={600} style={{ fontSize: 26, letterSpacing: "-.02em" }}>
					{p.name}
				</ui.text>
				<ui.row align="center" gap="s2">
					<ui.text tone="muted">{sub}</ui.text>
					{moodPill(mood, b)}
				</ui.row>
				{b && s.tone !== "muted" ? (
					<ui.text size="small" style={{ ...line, color: s.tone === "amber" ? "amber" : "text2" }}>
						{s.text}
					</ui.text>
				) : null}
			</ui.column>
			{b ? (
				<ui.row gap="s2">
					<ui.button kind="secondary" icon="color-palette" onClick={() => openStudio(read(), String(p.id))}>
						Change look
					</ui.button>
					{accentAction("Open thread", () => openBud(b), false, "message")}
				</ui.row>
			) : null}
		</ui.row>
	);
}

const memoryDraft = ui.store({ owner: "", id: "", text: "" }, { window: true });
function memories(b: Bot): Child {
	const list = b.memories ?? [];
	const active = memoryDraft.owner === b.id;
	const edit = active ? memoryDraft.id : "";
	const text = active ? memoryDraft.text : "";
	const start = (id = "", text = "") => Object.assign(memoryDraft, { owner: b.id, id, text });
	return (
		<ui.column gap="s3">
			<ui.text tone="muted">Decisions and recurring issues {b.name} will remember across conversations.</ui.text>
			<ui.field
				multiline
				key={b.id + edit}
				style={{ height: 76 }}
				placeholder="What should I remember?"
				value={text}
				onChange={(v) => start(edit, v)}
			/>
			<ui.row align="center" gap="s2">
				<ui.text size="small" tone={text.length > 360 ? "red" : "muted"}>
					{text.length + " / 360"}
				</ui.text>
				<ui.spacer />
				{edit ? (
					<ui.button kind="ghost" onClick={() => start()}>
						Cancel
					</ui.button>
				) : null}
				<ui.button
					kind="primary"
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
			{list.map((m) => (
				<ui.column key={m.id} gap="s1" style={{ borderTop: "1px solid divider", padding: "12 0" }}>
					<ui.text selectable style={{ lineHeight: 1.45 }}>
						{m.text}
					</ui.text>
					<ui.row align="center" gap="s2">
						<ui.text size="small" tone="muted">
							{"Learned " + new Date(m.at).toISOString().slice(0, 10) + (m.repeats > 1 ? " · Seen " + m.repeats + " times" : "")}
						</ui.text>
						<ui.spacer />
						<ui.iconButton icon="pencil" label="Edit memory" onClick={() => start(m.id, m.text)} />
						<ui.iconButton
							icon="trash"
							label="Forget memory"
							onClick={() =>
								run(async () => {
									if (await ui.confirm({ title: "Forget this memory?", text: m.text, action: "Forget", danger: true })) {
										remember(b, "", USER, m.id, true);
										if (edit === m.id) start();
									}
								})
							}
						/>
					</ui.row>
				</ui.column>
			))}
		</ui.column>
	);
}

function tabs(b: Bot, compact: boolean): Child {
	const n = (crew.get(b.id) ?? []).filter((m) => !m.archived).length;
	const list: Tab[] = ["Drive", "Crew", "Schedule", "Settings"];
	if (!compact)
		return (
			<ui.column style={{ width: 186, flexShrink: 0, gap: 4 }}>
				{(["Settings", "rules", "crewRules", "notes", "Memories", "Crew", "Schedule", "Permissions", "Connections"] as Tab[]).map((tab, i) => {
					const label = ["Profile", "Rules", "Crew rules", "Notes", "Memories", "Crew", "Schedule", "Permissions", "Connections"][i];
					const icon: IconName = (["user", "file-text", "users", "brain", "notebook", "users", "calendar", "shield", "puzzle"] as const)[i];
					return (
						<ui.pressable
							key={tab}
							label={label}
							checked={view.tab === tab}
							onClick={() => (view.tab = tab)}
							style={{
								flexDirection: "row",
								gap: 10,
								padding: "10 12",
								alignItems: "center",
								borderRadius: "button",
								hover: { backgroundColor: "hover" },
								checked: { backgroundColor: "selected" },
								transition: { colors: true, duration: 120 },
							}}
						>
							<ui.icon icon={icon} tone="muted" />
							<ui.text weight={500}>{label}</ui.text>
						</ui.pressable>
					);
				})}
			</ui.column>
		);
	// Swarm's own: a phone's segmented control, its thumb sliding, or the
	// desktop's underline tab row, its bar sliding; every tab of one
	// weight, so choosing one moves none.
	return (
		<ui.segmented
			key={compact ? "segmented" : "tabs"}
			label={`${b.name}'s page`}
			{...tabStyle(compact)}
			value={view.tab}
			options={list.map((t) => counted(t, t, t === "Crew" ? n : 0))}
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
		<ui.column style={{ ...card, padding: 20, gap: 14, maxWidth: 640 }}>
			<ui.text weight={600} style={{ fontSize: 17 }}>
				Start {p.name}
			</ui.text>
			<ui.text tone="muted" style={{ lineHeight: 1.5 }}>
				{p.name} starts a thread of its own, told what it owns. From then on it keeps that area: it runs crew threads for the work, in the project
				each is in, and asks you when it needs a call.
			</ui.text>
			<ui.column gap="s2">
				<ui.text weight={550}>Project</ui.text>
				<ui.select
					label="Project"
					kind="field"
					value={project}
					options={projectOptions()}
					onChange={(v) => Object.assign(view, { startFor: String(p.id), startProject: v })}
				/>
			</ui.column>
			<ui.column gap="s2">
				<ui.text weight={550}>What it owns</ui.text>
				<ui.field
					multiline
					value={area}
					placeholder="Everything about… Keep it… Tell me when…"
					onChange={(v) => Object.assign(view, { startFor: String(p.id), startArea: v })}
					style={{ height: 110 }}
				/>
			</ui.column>
			<ui.column gap="s2">
				<ui.text weight={550}>Works as</ui.text>
				<ui.row gap="s2" align="center" wrap>
					<ui.agentPicker
						provider={view.startProvider}
						value={view.startModel}
						effort={view.startEffort}
						onChange={(v) => Object.assign(view, { startProvider: v.provider, startModel: v.model ?? "", startEffort: v.effort ?? "" })}
					/>
					<ui.modePicker provider={view.startProvider} value={view.startApproval} onChange={(v) => (view.startApproval = v)} />
				</ui.row>
			</ui.column>
			<ui.row>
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
					"play",
					compact,
				)}
			</ui.row>
		</ui.column>
	);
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
			900,
		);
	if (!compact && view.tab !== "Drive") {
		const tab = view.tab;
		const content =
			tab === "Settings" ? (
				settingsTab(b, p, false)
			) : tab === "Crew" ? (
				crewTab(b, false)
			) : tab === "Schedule" ? (
				scheduleTab(b, false)
			) : tab === "Memories" ? (
				memories(b)
			) : tab === "Connections" ? (
				waysIn(b)
			) : tab === "Permissions" ? (
				<ui.column gap="s4">
					{wayRow(
						"shield",
						APPROVAL_NAMES[worksAs(b).approval || "ask"] ?? "Ask before acting",
						"Crew threads cannot exceed their Bud’s permissions.",
					)}
					<ui.text tone="muted">Change the approval mode in the thread composer.</ui.text>
					{accentAction("Open thread", () => openBud(b), false, "message")}
				</ui.column>
			) : (
				driveCard(b, tab, false)
			);
		return page(
			<>
				{header(b, p, false)}
				<ui.row gap="s6" style={{ alignItems: "flex-start" }}>
					{tabs(b, false)}
					<ui.column style={{ flex: 1, minWidth: 0, gap: 16 }}>
						<ui.text weight={600} style={{ fontSize: 20 }}>
							{tab === "Settings" ? "Profile" : tab === "crewRules" ? "Crew rules" : tab.charAt(0).toUpperCase() + tab.slice(1)}
						</ui.text>
						{content}
					</ui.column>
				</ui.row>
			</>,
			false,
			940,
		);
	}
	const body =
		view.tab === "Drive" ? (
			<ui.column gap="s4">
				{memories(b)}
				{(["rules", "crewRules", "notes"] as DriveFile[]).map((f) => driveCard(b, f, compact))}
			</ui.column>
		) : view.tab === "Crew" ? (
			crewTab(b, compact)
		) : view.tab === "Schedule" ? (
			scheduleTab(b, compact)
		) : (
			settingsTab(b, p, compact)
		);
	return page(
		<>
			{header(b, p, compact)}
			{compact ? (
				tabs(b, true)
			) : (
				<ui.row gap="s2">
					{(["Drive", "Crew", "Schedule", "Settings"] as Tab[]).map((t) => (
						<ui.button key={t} kind={view.tab === t ? "secondary" : "ghost"} onClick={() => (view.tab = t)}>
							{t}
						</ui.button>
					))}
				</ui.row>
			)}
			{compact || view.tab !== "Drive" ? (
				<ui.column gap="s5">
					{body}
					{compact && view.tab === "Drive" ? aside(b, true) : null}
				</ui.column>
			) : (
				<ui.row gap="s6" style={{ alignItems: "flex-start", media: [{ maxWidth: 760, style: { flexDirection: "column" } }] }}>
					<ui.column grow={1} style={{ minWidth: 0 }}>
						{body}
					</ui.column>
					{aside(b, false)}
				</ui.row>
			)}
		</>,
		compact,
		1100,
	);
}

/** The bar's end: nothing, as the page leads with Open its thread. */
export function budHead(_id: string, _compact: boolean): Child {
	return null;
}
