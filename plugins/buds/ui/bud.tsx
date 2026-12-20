// A Bud's page: who it is and how it stands, its drive (rules, crew rules
// and notes, which it writes and the user edits), its crew, what wakes it,
// how work reaches it, and its settings. A Bud not started yet shows how
// to start it. A phone stacks it, its tabs a segmented control.
import { stateOf } from "../bot/doing";
import { ui, type Child, type IconName } from "swarm";
import {
	APPROVAL_NAMES,
	APPROVALS,
	deleteBud,
	demote,
	setArea,
	setOutside,
	setProfile,
	setWebhook,
	start,
	USER,
	writeDrive,
	FILE_NAMES,
} from "../bot/bots";
import { crew, standing, requestOpen, type Member } from "../bot/crew";
import { hookUrl } from "../bot/cli";
import { configured, flux } from "../bot/connectors";
import { AREA_MAX, DRIVE_MAX, bots, profileOf, type Bot, type DriveFile } from "../bot/store";
import { addWake, DAYS, pauseWake, removeWake, when, wakesOf, nextRun } from "../bot/schedules";
import { inbox } from "../bot/inbox";
import { openStudio } from "../customize";
import { read, type Profile } from "../team";
import {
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
	run,
	session,
	statusLine,
	sunk,
	wakeWords,
} from "./parts";

type Tab = "Drive" | "Crew" | "Schedule" | "Settings";
// The tab, the file being edited (as "BUD:FILE") and what's typed: each
// window's own, written only by what the user does, never as it renders.
const view = ui.store(
	{
		tab: "Drive" as Tab,
		editing: "",
		text: "",
		wakeDays: "Weekdays",
		wakeAt: "09:00",
		wakeTask: "",
		startFor: "",
		startProject: "",
		startArea: "",
		startApproval: "ask",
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
				{editing
					? editor(f, DRIVE_MAX[f], (t) => writeDrive(bots.get(b.id)!, f, t, "set", USER), compact)
					: driveBody(b[f], EMPTY[f], compact)}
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
): Child {
	return (
		<ui.row align="center" gap="s3" style={{ minHeight: 44, borderBottom: "1px solid divider" }}>
			<ui.icon icon={icon} tone="muted" />
			<ui.column grow={1} style={{ minWidth: 0 }}>
				<ui.text style={line}>{title}</ui.text>
				{detail ? (
					<ui.text size="small" tone="muted" style={line}>
						{detail}
					</ui.text>
				) : null}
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
	return (
		<ui.column>
			{wayRow("at", "Mentions", `@${b.name} in any thread${services ? `, ${services}` : ""}`, {
				checked: b.outside,
				onChange: (v) => run(() => setOutside(bots.get(b.id)!, v, USER)),
			})}
			{wayRow(
				"calendar",
				ws.length ? when(ws[0]!) : "Schedule",
				ws.length > 1 ? `and ${ws.length - 1} more` : ws.length ? ws[0]!.task.split("\n")[0]! : "Nothing wakes it yet",
				undefined,
				() => (view.tab = "Schedule"),
			)}
			{wayRow("webhook", "Webhook", b.hookKey ? "POST to it from this computer" : "Off", {
				checked: !!b.hookKey,
				onChange: (v) => run(() => setWebhook(bots.get(b.id)!, v, USER)),
			})}
			{b.hookKey ? (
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
					[session.providers.find((p) => p.id === b.provider)?.name || "Default agent", b.model].filter(Boolean).join(" · "),
					"Set as it started",
				)}
				{wayRow(
					"shield",
					APPROVAL_NAMES[b.approval || "ask"] ?? "Ask before acting",
					"What it may do without asking; its crew get no more",
				)}
			</ui.column>
		</ui.column>
	);
}

function crewRow(m: Member, compact: boolean): Child {
	const s = standing(m);
	const icon: Child =
		s.tone === "accent" ? (
			<ui.spinner tone="accent" style={{ width: 16, height: 16 }} />
		) : (
			<ui.icon
				icon={s.tone === "amber" ? "alert-circle" : s.tone === "red" ? "alert" : "check-circle"}
				style={{ color: s.tone === "muted" ? "text3" : s.tone }}
			/>
		);
	return (
		<ui.pressable
			key={m.id}
			label={`${m.title}: ${s.label}`}
			onClick={() => ui.openThread(m.id)}
			style={{
				flexDirection: "row",
				alignItems: "center",
				gap: 12,
				minHeight: compact ? 60 : 52,
				padding: "8 12",
				borderRadius: "button",
				hover: { backgroundColor: "hover" },
				active: { backgroundColor: "hover" },
			}}
		>
			<ui.box style={{ width: 20, alignItems: "center" }}>{icon}</ui.box>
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
			<ui.icon icon="chevron-right" tone="muted" />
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
					Ask {b.name} for something and it starts threads for it, each in a worktree of its own. You can give it a thread of yours from the
					thread's menu.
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
							<ui.iconButton icon="trash" label="Remove" onClick={() => removeWake(w.id, USER)} />
						</ui.row>
					))}
				</ui.column>
			) : (
				<ui.text tone="muted">Nothing wakes {b.name} yet. It can set its own, or add one here.</ui.text>
			)}
			<ui.column style={{ ...sunk, gap: 10 }}>
				<ui.text weight={600}>Wake it</ui.text>
				<ui.row gap="s2" wrap>
					<ui.select
						label="Days"
						kind="field"
						value={view.wakeDays}
						options={DAYS.map((d) => ({ value: d, label: d }))}
						onChange={(v) => (view.wakeDays = v)}
						style={{ minWidth: 150, flex: compact ? 1 : undefined }}
					/>
					<ui.field
						value={view.wakeAt}
						placeholder="09:00"
						onChange={(v) => (view.wakeAt = v)}
						style={{ width: compact ? undefined : 90, flex: compact ? 1 : undefined, height: compact ? 44 : 36 }}
					/>
				</ui.row>
				<ui.field
					multiline
					value={view.wakeTask}
					placeholder={`What ${b.name} does when it wakes`}
					onChange={(v) => (view.wakeTask = v)}
					style={{ height: 80 }}
				/>
				<ui.row>
					{accentAction(
						"Add",
						() =>
							run(async () => {
								addWake(bots.get(b.id)!, { task: view.wakeTask, days: view.wakeDays, at: view.wakeAt.trim() }, USER);
								view.wakeTask = "";
							}),
						session.pending || !view.wakeTask.trim(),
						"plus",
						compact,
					)}
				</ui.row>
			</ui.column>
		</ui.column>
	);
}

function textSetting(
	bud: string,
	key: "area" | "name" | "role",
	title: string,
	value: string,
	max: number,
	save: (t: string) => Promise<unknown>,
	compact: boolean,
	multi = false,
): Child {
	const editing = view.editing === bud + ":" + key;
	return (
		<ui.column gap="s2" key={key}>
			<ui.row align="center">
				<ui.text weight={550}>{title}</ui.text>
				<ui.spacer />
				{editing ? null : (
					<ui.button
						kind="ghost"
						size="sm"
						onClick={() => {
							view.editing = bud + ":" + key;
							view.text = value;
						}}
					>
						Edit
					</ui.button>
				)}
			</ui.row>
			{editing ? (
				multi ? (
					editor(key, max, save, compact)
				) : (
					<ui.row gap="s2" align="center">
						<ui.field
							autoFocus
							value={view.text}
							onChange={(v) => (view.text = v)}
							onSubmit={() =>
								run(async () => {
									await save(view.text);
									stopEdit();
								})
							}
							style={{ flex: 1, height: compact ? 44 : 36 }}
						/>
						<ui.button kind="ghost" onClick={() => stopEdit()}>
							Cancel
						</ui.button>
						{accentAction("Save", () =>
							run(async () => {
								await save(view.text);
								stopEdit();
							}),
						)}
					</ui.row>
				)
			) : (
				<ui.text tone={value ? "default" : "muted"} style={{ lineHeight: 1.5 }}>
					{value || "Not set"}
				</ui.text>
			)}
		</ui.column>
	);
}

function settingsTab(b: Bot, p: Profile, compact: boolean): Child {
	return (
		<ui.column gap="s5">
			{textSetting(b.id, "area", "What it owns", b.area, AREA_MAX, (t) => setArea(bots.get(b.id)!, t, USER), compact, true)}
			{textSetting(b.id, "name", "Name", b.name, 28, (t) => setProfile(bots.get(b.id)!, { name: t }, USER), compact)}
			{textSetting(b.id, "role", "Role", b.role, 36, (t) => setProfile(bots.get(b.id)!, { role: t }, USER), compact)}
			<ui.column gap="s2">
				<ui.text weight={550}>Look, voice and motion</ui.text>
				<ui.text tone="muted">Its character, outfit and expressions, its tone and instructions, in its studio.</ui.text>
				<ui.row gap="s2" wrap>
					<ui.button kind="secondary" icon="palette" onClick={() => openStudio(read(), String(p.id))}>
						Change look
					</ui.button>
					<ui.button kind="secondary" icon="sliders" onClick={() => openStudio(read(), String(p.id), false, "Behavior")}>
						Voice and behavior
					</ui.button>
				</ui.row>
			</ui.column>
			<ui.column gap="s2" style={{ borderTop: "1px solid divider", paddingTop: 16 }}>
				<ui.text weight={550}>End</ui.text>
				<ui.text tone="muted">A plain thread keeps the conversation and lets its crew go; deleting it also archives its thread.</ui.text>
				<ui.row gap="s2" wrap>
					<ui.button
						kind="secondary"
						onClick={() =>
							run(async () => {
								const ok = await ui.confirm({
									title: `Make ${b.name} a plain thread?`,
									text: "Its drive goes. Its conversation and its crew's threads stay, and you can start it again.",
									action: "Make it a thread",
								});
								if (ok) await demote(bots.get(b.id)!, USER);
							})
						}
					>
						Make it a plain thread
					</ui.button>
					<ui.button
						kind="danger"
						onClick={() =>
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
							})
						}
					>
						Delete {b.name}
					</ui.button>
				</ui.row>
			</ui.column>
		</ui.column>
	);
}

function header(b: Bot | undefined, p: Profile, compact: boolean): Child {
	const mood = moodOf(b);
	const s = statusLine(b, p);
	const sub = b
		? [b.role || "Bud", projectName(b.project) && `in ${projectName(b.project)}`].filter(Boolean).join(" ")
		: String(p.role || "Bud");
	if (compact)
		return (
			<ui.column style={{ alignItems: "center", gap: 6, paddingTop: 8 }}>
				<Face p={p} size={96} mood={mood} state={b ? stateOf(b) : undefined} />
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
					<ui.row style={{ width: "100%", paddingTop: 8 }}>
						{accentAction("Open its thread", () => openBud(b), false, "message", true)}
					</ui.row>
				) : null}
			</ui.column>
		);
	return (
		<ui.row align="center" gap="s5">
			<Face p={p} size={88} mood={mood} state={b ? stateOf(b) : undefined} />
			<ui.column grow={1} gap="s1" style={{ minWidth: 0 }}>
				<ui.text weight={600} style={{ fontSize: 26, letterSpacing: "-.02em" }}>
					{p.name}
				</ui.text>
				<ui.row align="center" gap="s2">
					<ui.text tone="muted">{sub}</ui.text>
					{moodPill(mood)}
				</ui.row>
				{b && s.tone !== "muted" ? (
					<ui.text size="small" style={{ ...line, color: s.tone === "amber" ? "amber" : "text2" }}>
						{s.text}
					</ui.text>
				) : null}
			</ui.column>
			{b ? (
				<ui.row gap="s2">
					<ui.button kind="secondary" icon="palette" onClick={() => openStudio(read(), String(p.id))}>
						Change look
					</ui.button>
					{accentAction("Open thread", () => openBud(b), false, "message")}
				</ui.row>
			) : null}
		</ui.row>
	);
}

function tabs(b: Bot, compact: boolean): Child {
	const n = (crew.get(b.id) ?? []).filter((m) => !m.archived).length;
	const list: Tab[] = ["Drive", "Crew", "Schedule", "Settings"];
	if (compact)
		return (
			<ui.row style={{ padding: 3, gap: 3, borderRadius: "control", backgroundColor: "hover" }}>
				{list.map((t) => {
					const on = view.tab === t;
					return (
						<ui.pressable
							key={t}
							role="tab"
							label={t}
							checked={on}
							onClick={() => (view.tab = t)}
							style={{
								flex: 1,
								height: 40,
								alignItems: "center",
								justifyContent: "center",
								borderRadius: "button",
								backgroundColor: on ? "bg" : "transparent",
								checked: { backgroundColor: "bg" },
							}}
						>
							<ui.text weight={on ? 600 : 450} style={{ color: on ? "text" : "text2" }}>
								{t === "Crew" && n ? `Crew ${n}` : t}
							</ui.text>
						</ui.pressable>
					);
				})}
			</ui.row>
		);

	return (
		<ui.row gap="s1" style={{ borderBottom: "1px solid divider" }}>
			{list.map((t) => {
				const on = view.tab === t;
				return (
					<ui.pressable
						key={t}
						role="tab"
						label={t}
						checked={on}
						onClick={() => (view.tab = t)}
						style={{
							flexDirection: "row",
							gap: 6,
							alignItems: "center",
							height: 38,
							padding: "0 10",
							borderBottom: on ? "2px solid text" : "2px solid transparent",
							marginBottom: -1,
							checked: { backgroundColor: "transparent" },
							hover: { backgroundColor: "hover" },
						}}
					>
						<ui.text weight={on ? 600 : 450} style={{ color: on ? "text" : "text2" }}>
							{t}
						</ui.text>
						{t === "Crew" && n ? (
							<ui.text size="small" tone="muted">
								{String(n)}
							</ui.text>
						) : null}
					</ui.pressable>
				);
			})}
		</ui.row>
	);
}

/** Starting a Bud that has no thread: its project, what it owns, and what it may do. */
function startForm(p: Profile, compact: boolean): Child {
	const mine = view.startFor === String(p.id);
	const area = mine ? view.startArea : "";
	const project = (mine && view.startProject) || session.project;
	return (
		<ui.column style={{ ...card, padding: 20, gap: 14, maxWidth: 640 }}>
			<ui.text weight={600} style={{ fontSize: 17 }}>
				Start {p.name}
			</ui.text>
			<ui.text tone="muted" style={{ lineHeight: 1.5 }}>
				{p.name} starts a thread of its own in the project you choose, told what it owns. From then on it keeps that area: it runs crew
				threads for the work and asks you when it needs a call.
			</ui.text>
			<ui.column gap="s2">
				<ui.text weight={550}>Project</ui.text>
				<ui.select
					label="Project"
					kind="field"
					value={project}
					options={session.projects.map((q) => ({ value: q.id, label: q.name }))}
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
			<ui.text weight={550}>What it may do without asking</ui.text>
			<ui.select
				label="What it may do"
				kind="field"
				value={view.startApproval}
				options={APPROVALS.filter((a) => a !== "all").map((a) => ({ value: a, label: APPROVAL_NAMES[a]! }))}
				onChange={(v) => (view.startApproval = v)}
			/>
			<ui.row>
				{accentAction(
					"Start " + p.name,
					() =>
						run(async () => {
							const b = await start(String(p.id), { project, area, approval: view.startApproval }, USER);
							view.startArea = "";
							view.startFor = "";
							ui.toast(`${b.name} is starting`);
						}),
					session.pending || !project,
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
	const body =
		view.tab === "Drive" ? (
			<ui.column gap="s4">{(["rules", "crewRules", "notes"] as DriveFile[]).map((f) => driveCard(b, f, compact))}</ui.column>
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
			{tabs(b, compact)}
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
