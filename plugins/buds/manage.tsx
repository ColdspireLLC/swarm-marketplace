import { ui, settings, call, type Child, type IconName } from "swarm";
import { type Team, read, write, templates, duplicate, without } from "./team";
import { validate } from "./validation";
import { shared, updateNotes } from "./collaboration";
import { digest, assignmentOrder, isWorking, type Summary } from "./digest";
import { routines, routine, history } from "./work";
import { checkSlack, connections } from "./delivery";
import { avatar, enhancedUI } from "./avatar";
import { customize, openStudio } from "./customize";
import { allowedIds } from "./bindings";
import {
	accentAction,
	rowSkin,
	leadOf,
	page,
	heading,
	entry,
	go,
	session,
	refreshDirectory,
	projectPicker,
	options,
	sid,
	panel,
	run,
} from "./workspace";

// What a window has open, typed and chosen in these pages and the memory
// dialog: each window's own, so what's typed on a desktop isn't the phone's.
const local = ui.store(
	{
		searching: false,
		creating: false,
		expandedSetting: "",
		showGuide: false,
		expandedRequest: "",
		notes: undefined as ReturnType<typeof shared> | undefined,
		noteContext: undefined as { project: string; saved: () => void } | undefined,
		task: "",
		member: "",
		backup: "",
		search: "",
		status: "All",
		first: "",
		second: "",
		playing: true,
	},
	{ window: true, shallow: true },
);
function activityTime(value: number) {
	const d = new Date(value);
	const month = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][d.getMonth()];
	return (
		month +
		" " +
		d.getDate() +
		", " +
		(d.getHours() % 12 || 12) +
		":" +
		String(d.getMinutes()).padStart(2, "0") +
		(d.getHours() >= 12 ? " PM" : " AM")
	);
}
function showNotifications() {
	local.expandedSetting = "Team notifications";
	go("access", "Tools and access");
}
function toggleRoutine() {
	if (local.creating) local.task = "";
	local.creating = !local.creating;
}
export function compactAction(view: string, hasTeam: boolean) {
	if (view === "activity") return <ui.iconButton icon="bell" label="Notifications" onClick={showNotifications} />;
	if (view === "routines" && hasTeam)
		return <ui.iconButton icon={local.creating ? "x" : "plus"} label={local.creating ? "Cancel" : "New routine"} onClick={toggleRoutine} />;
	return <ui.iconButton icon="plus" label="Add Bud" onClick={() => go("add", "Add Bud")} />;
}
function sectionTitle(text: string) {
	return (
		<ui.text weight={600} style={{ fontSize: 16, marginTop: 10 }}>
			{text}
		</ui.text>
	);
}
function directoryPage(content: Child, compact: boolean, width = 760) {
	return page(<ui.column style={{ paddingTop: compact ? 0 : 21, gap: 14 }}>{content}</ui.column>, width);
}
function directoryRow(title: string, detail: string, meta: string, onClick: () => void, portrait: Child, expanded?: boolean) {
	return (
		<ui.column>
			<ui.pressable
				label={title}
				onClick={onClick}
				style={{ width: "100%", borderRadius: "button", padding: 6, hover: { backgroundColor: "hover" } }}
			>
				<ui.row gap="s4" align="center" style={{ width: "100%", minHeight: 50 }}>
					{portrait}
					<ui.column gap="s1" style={{ flex: 1, minWidth: 0 }}>
						<ui.text weight={550} maxLines={1} style={{ fontSize: 14 }}>
							{title}
						</ui.text>
						<ui.text tone="muted" maxLines={2}>
							{detail}
						</ui.text>
						{meta ? (
							<ui.text
								tone="muted"
								size="small"
								maxLines={1}
								style={{ display: "none", media: [{ maxWidth: 420, style: { display: "flex" } }] }}
							>
								{meta}
							</ui.text>
						) : null}
					</ui.column>
					{meta ? (
						<ui.text tone="muted" maxLines={1} style={{ maxWidth: "34%", media: [{ maxWidth: 420, style: { display: "none" } }] }}>
							{meta}
						</ui.text>
					) : null}
					<ui.icon icon={expanded ? "chevron-down" : "chevron-right"} tone="muted" />
				</ui.row>
			</ui.pressable>
			<ui.divider />
		</ui.column>
	);
}
export function manage(view: string, id: string, t: Team, compact: boolean, changed: (t: Team) => void) {
	const all = t.profiles;
	const lead = leadOf(t);
	const open = (id: string) => go("bud/" + id, all.find((p) => p.id === id)?.name);
	if (!all.length && ["new", "team", "welcome", "memory", "routines", "play"].includes(view))
		return page(
			<ui.column gap="s5" align="center" style={{ paddingTop: compact ? 12 : 74 }}>
				<ui.row align="end" justify="center" gap="s1">
					{[0, 2, 1, 3, 4].map((i) => (
						<ui.pressable
							key={i}
							label={"Start with " + templates[i].name}
							tooltip={String(templates[i].role)}
							onClick={() => go("add/" + i, "Add Bud")}
						>
							{avatar(templates[i], compact ? 54 : i === 1 ? 118 : 92)}
						</ui.pressable>
					))}
				</ui.row>
				<ui.text weight={650} style={{ fontSize: compact ? 23 : 28 }}>
					Create your first Bud
				</ui.text>
				<ui.text tone="muted">Start from scratch or pick a template to customize.</ui.text>
				<ui.row justify="center">
					<ui.button icon="plus" kind="primary" onClick={() => go("add", "Add Bud")}>
						Create a Bud
					</ui.button>
				</ui.row>
				<ui.column gap="s1" style={{ width: "100%", paddingTop: 16 }}>
					<ui.text size="small" weight={600} tone="muted">
						Starter templates
					</ui.text>
					{templates.map((q, i) => entry(String(q.role), String(q.instructions), () => go("add/" + i, "Add Bud"), "arrow-right", q))}
					<ui.divider />
					{entry("Restore a backup", "Import an existing team", () => go("backups"), "folder")}
				</ui.column>
			</ui.column>,
			600,
		);
	switch (view) {
		case "bud":
		case "add":
			return customize(t, view === "add" ? "add" : id, compact, changed, view === "add" && id ? templates[Number(id)] : undefined);
		case "welcome":
			return directoryPage(
				<>
					<ui.column gap="s4" align="center" style={{ paddingTop: compact ? 12 : 22, paddingBottom: 24 }}>
						<ui.row gap="s2" align="end" justify="center" wrap>
							{(lead ? [lead, ...all.filter((q) => q !== lead)] : [])
								.slice(0, 5)
								.map((p) => avatar(p, compact ? 50 : p === lead ? 120 : 102))}
						</ui.row>
						<ui.text weight={650} style={{ fontSize: 26 }}>
							Meet your team
						</ui.text>
						<ui.text tone="muted" style={{ fontSize: 15 }}>
							{"Start with " + lead?.name + " or choose a specialist for your project."}
						</ui.text>
					</ui.column>
					<ui.column>
						{directoryRow(
							"Make the team yours",
							"Choose names, roles, tools and appearances.",
							all.length + (all.length === 1 ? " Bud" : " Buds"),
							() => go("team"),
							<ui.icon icon="users" tone="muted" />,
						)}
						{directoryRow(
							"Set project preferences",
							"Choose who can use your team notes.",
							"",
							() => go("memory"),
							<ui.icon icon="brain" tone="muted" />,
						)}
						{directoryRow(
							"Review tools and access",
							"Check provider and delivery settings.",
							"",
							() => go("access"),
							<ui.icon icon="sliders" tone="muted" />,
						)}
					</ui.column>
					<ui.row style={{ marginTop: 12 }}>{accentAction("New request", () => go("new"), false, "arrow-right")}</ui.row>
				</>,
				compact,
				620,
			);
		case "team":
			return directoryPage(
				<>
					{heading(
						"Your team",
						<ui.row gap="s1" wrap>
							<ui.button kind="secondary" size="sm" onClick={() => go("welcome")}>
								Get started
							</ui.button>
							<ui.button kind="secondary" size="sm" onClick={() => ui.showOverlay("memory")}>
								Shared memory
							</ui.button>
							<ui.button kind="secondary" size="sm" onClick={() => go("backups")}>
								Backups
							</ui.button>
							<ui.button kind="secondary" size="sm" icon="play" onClick={() => go("play")}>
								Play together
							</ui.button>
						</ui.row>,
					)}
					<ui.column gap="s2">
						<ui.pressable
							label="Using your team in Swarm"
							onClick={() => {
								local.showGuide = !local.showGuide;
							}}
							style={{ flexDirection: "row", gap: 6, alignItems: "center", padding: 4 }}
						>
							<ui.box style={{ transform: local.showGuide ? "rotate(90deg)" : "rotate(0deg)" }}>
								<ui.icon size="sm" icon="chevron-right" />
							</ui.box>
							<ui.text weight={550} size="small">
								Using your team in Swarm
							</ui.text>
						</ui.pressable>
						{local.showGuide ? (
							<ui.text tone="muted">
								Select a portrait to customize it. Open a profile with the pencil, mention a Bud in a thread, or choose up to four teammates
								for a new request.
							</ui.text>
						) : null}
					</ui.column>
					<ui.box
						style={{
							display: "grid",
							gridTemplateColumns: compact ? 2 : 3,
							gap: 16,
							marginTop: compact ? 0 : 10,
							media: [{ maxWidth: 630, style: { gridTemplateColumns: 2 } }],
						}}
					>
						{all.map((p) => (
							<ui.column
								key={sid(p)}
								align="center"
								style={{ ...panel, gap: 10, padding: compact ? 12 : 17, borderRadius: 15, boxShadow: "0 2px 5px #00000006" }}
							>
								<ui.pressable
									label={"Edit " + p.name}
									key={sid(p)}
									onClick={() => openStudio(t, sid(p))}
									style={{
										width: "100%",
										borderRadius: "button",
										flexDirection: "column",
										alignItems: "center",
										gap: 7,
										hover: { transform: "scale(1.025)" },
										transition: { duration: 150 },
									}}
								>
									{avatar(p, compact ? 82 : 112, 0, all.length <= 8)}
									<ui.text weight={600}>{p.name}</ui.text>
									<ui.text tone="muted" size="small" maxLines={1}>
										{String(p.role || "Companion")}
									</ui.text>
								</ui.pressable>
								<ui.row justify="center" gap="s2">
									<ui.iconButton icon="pencil" label={"Profile " + p.name} onClick={() => open(sid(p))} />
									<ui.iconButton
										icon="copy"
										label={"Duplicate " + p.name}
										disabled={all.length >= 24}
										onClick={() =>
											run(async () => {
												changed(write({ revision: t.revision, profiles: duplicate(t, p) }));
											})
										}
									/>
									<ui.iconButton
										icon="trash"
										label={"Remove " + p.name}
										onClick={() =>
											run(async () => {
												if (
													await ui.confirm({
														title: "Remove " + p.name + "?",
														text: "This removes the profile, assignments and routine. Existing threads stay in Swarm.",
														action: "Remove",
														danger: true,
													})
												)
													changed(write({ revision: t.revision, profiles: without(t, sid(p)) }));
											})
										}
									/>
								</ui.row>
							</ui.column>
						))}
					</ui.box>
				</>,
				compact,
				810,
			);
		case "play": {
			const a = all.find((p) => p.id === local.first) || all[0],
				b = all.find((p) => p.id === local.second && p !== a) || all.find((p) => p !== a);
			if (!b) return page(entry("Add another Bud", "Choose a partner for catch.", () => go("add")));
			return page(
				<>
					{heading(
						"Play together",
						<ui.button
							onClick={() => {
								local.playing = !local.playing;
							}}
						>
							{local.playing ? "Pause" : "Play"}
						</ui.button>,
					)}
					<ui.row gap="s4" justify="center">
						<ui.select
							label="First Bud"
							options={options(all)}
							value={sid(a)}
							onChange={(v) => {
								local.first = v;
							}}
						/>
						<ui.select
							label="Second Bud"
							value={sid(b)}
							options={options(all.filter((p) => p !== a))}
							onChange={(v) => {
								local.second = v;
							}}
						/>
					</ui.row>
					<ui.row justify="center" align="center" style={{ paddingTop: 95 }}>
						{avatar(a, compact ? 110 : 185, 3, local.playing)}
						<ui.box
							style={{
								backgroundColor: "accent",
								width: 22,
								height: 22,
								borderRadius: "full",
								animation: local.playing
									? {
											keyframes: {
												from: { transform: "translate(-48px,0px)" },
												"50%": { transform: "translate(0px,-100px)" },
												to: { transform: "translate(48px,0px)" },
											},
											duration: 970,
											direction: "alternate",
											iterationCount: "infinite",
											easing: "ease-in-out",
										}
									: undefined,
							}}
						/>
						{avatar(b, compact ? 110 : 185, 11, local.playing)}
					</ui.row>
				</>,
			);
		}
		case "memory":
			return page(memory(t, false), 610);
		case "routines": {
			const bud = all.find((p) => p.id === local.member) || all[0];
			const scheduled = routines();
			const schedule = () =>
				run(async () => {
					const project = session.project,
						value = local.task.trim();
					if (!value || value.length > 2000 || !project) throw Error("Choose a project and a task of up to 2,000 characters.");
					if (
						!(await ui.confirm({
							title: "Schedule " + bud.name + "?",
							text:
								bud.checkin +
								" at " +
								bud.at +
								" on this host. Starts a new thread, uses provider quota and replaces this Bud’s previous routine.\n\n" +
								value,
							action: "Schedule",
						}))
					)
						return;
					if (!(await call("Projects", {})).some((p) => p.id === project && !p.chats)) throw Error("Choose a project.");
					routine(bud, project, value);
					local.creating = false;
					local.task = "";
				});
			return directoryPage(
				<>
					{compact
						? null
						: heading(
								"Routines",
								local.creating ? (
									<ui.button kind="secondary" onClick={toggleRoutine}>
										Cancel
									</ui.button>
								) : (
									accentAction("New routine", toggleRoutine, false, "plus")
								),
							)}
					{local.creating ? (
						<ui.column style={panel}>
							<ui.row gap="s3" align="center" wrap>
								{projectPicker(true)}
								<ui.spacer />
								<ui.select
									label="Teammate"
									kind="field"
									options={options(all)}
									value={sid(bud)}
									onChange={(v) => {
										local.member = v;
									}}
								/>
							</ui.row>
							<ui.row gap="s2" align="center" wrap>
								<ui.text tone="muted">
									{bud.checkin === "Off" ? "Choose check-in days and a time." : bud.checkin + " · " + bud.at + " local time"}
								</ui.text>
								<ui.button kind="ghost" icon="clock" onClick={() => openStudio(t, sid(bud), false, "Preferences")}>
									Edit schedule
								</ui.button>
							</ui.row>
							<ui.field
								value={local.task}
								multiline
								placeholder="What should this Bud do?"
								style={{ height: 94 }}
								onChange={(v) => {
									local.task = v;
								}}
							/>
							{accentAction("Schedule task", schedule, bud.checkin === "Off" || !local.task.trim() || !session.project || session.pending)}
						</ui.column>
					) : null}
					{!scheduled.length && !local.creating ? (
						<ui.column align="center" gap="s3" style={{ paddingTop: 64 }}>
							<ui.icon icon="calendar" tone="muted" />
							<ui.text weight={600} style={{ fontSize: 17 }}>
								No routines yet
							</ui.text>
							<ui.text tone="muted">Schedule a recurring task for a Bud in one of your projects.</ui.text>
						</ui.column>
					) : null}
					<ui.column style={{ paddingTop: compact ? 0 : 12 }}>
						{scheduled.map((r) => {
							const p = all.find((q) => q.id === r.bud);
							return p ? (
								<ui.column key={r.bud}>
									<ui.row align="center" gap="s4" style={{ paddingTop: compact ? 14 : 24, paddingBottom: compact ? 14 : 24 }}>
										{avatar(p, 46, 0, false)}
										<ui.column gap="s2" style={{ flex: 1, minWidth: 0 }}>
											<ui.text weight={600} style={{ fontSize: 15 }}>
												{p.name + " · " + r.days + " at " + r.at}
											</ui.text>
											<ui.text tone="muted" style={{ fontSize: 14 }} maxLines={3}>
												{r.task}
											</ui.text>
											<ui.text tone="accent" size="small">
												{(session.projects.find((j) => j.id === r.project)?.name || "Project") + " · " + (r.status || "Scheduled")}
											</ui.text>
										</ui.column>
										<ui.pressable
											label={"Stop routine for " + p.name}
											disabled={session.pending}
											onClick={() => routine(p, "", "")}
											style={{ padding: 10, borderRadius: "button", hover: { backgroundColor: "hover" } }}
										>
											<ui.text tone="red" weight={550}>
												Stop
											</ui.text>
										</ui.pressable>
									</ui.row>
									<ui.divider />
								</ui.column>
							) : null;
						})}
					</ui.column>
				</>,
				compact,
			);
		}
		case "access": {
			const config = connections();
			const edits = new Set(allowedIds());
			const setting = (title: string, description: string, summary: string, icon: IconName, content: Child) => {
				const expanded = local.expandedSetting === title;
				return (
					<ui.column>
						{directoryRow(
							title,
							description,
							summary,
							() => {
								local.expandedSetting = expanded ? "" : title;
							},
							<ui.icon icon={icon} tone="muted" />,
							expanded,
						)}
						{expanded ? (
							<ui.column gap="s3" style={{ padding: 14, backgroundColor: "hover", borderRadius: "card" }}>
								{content}
							</ui.column>
						) : null}
					</ui.column>
				);
			};
			const providers = session.providers.map((v) => v.name).join(", ");
			return directoryPage(
				<>
					{!compact ? heading("Tools and access") : null}
					<ui.text tone="muted" style={{ fontSize: 15, lineHeight: 1.55, maxWidth: 550 }}>
						Swarm manages provider access and plugin permissions. Choose a Bud below to edit its individual settings.
					</ui.text>
					{!enhancedUI ? (
						<ui.text tone="muted">Using vector portraits. Textures and pointer tracking need Swarm UI format 38.</ui.text>
					) : null}
					{sectionTitle("Workspace")}
					<ui.column>
						{setting(
							"Agent providers",
							providers || "Configure providers in Swarm settings.",
							session.projects.length + " project" + (session.projects.length === 1 ? "" : "s"),
							"bot",
							<>
								<ui.text>{providers || "No providers available"}</ui.text>
								<ui.row align="center" gap="s3" wrap>
									{projectPicker()}
									<ui.button icon="refresh" kind="secondary" onClick={refreshDirectory}>
										Refresh
									</ui.button>
								</ui.row>
							</>,
						)}
						{setting(
							"Slack",
							"Every post requires your confirmation.",
							config.channel || (config.hasToken ? "Choose channel" : "Not connected"),
							"message",
							<>
								<ui.text tone="muted">
									{config.channel
										? "Destination " + config.channel + ". Each post needs your approval."
										: config.hasToken
											? "Enter a Slack channel ID beginning with C or G in Buds settings."
											: "Add a bot token and channel ID in Buds settings and grant access to slack.com. You can always copy a draft."}
								</ui.text>
								{config.hasToken ? (
									<ui.button kind="soft" disabled={session.pending} onClick={() => run(async () => ui.toast((await checkSlack()).message))}>
										Check bot token
									</ui.button>
								) : null}
							</>,
						)}
						{setting(
							"Team notifications",
							"Change alerts for completed team requests.",
							config.notifications ? "On" : "Off",
							"bell",
							<ui.toggle
								label="Notify when a coordinated request finishes"
								checked={config.notifications}
								onChange={(v) => settings.set({ notifications: v })}
							/>,
						)}
					</ui.column>
					{sectionTitle("Teammates")}
					<ui.column>
						{all.map((p) =>
							directoryRow(
								p.name,
								[p.role, session.providers.find((v) => v.id === p.provider)?.name || p.provider || "Project default", p.model]
									.filter(Boolean)
									.join(" · "),
								edits.has(sid(p)) ? "Edits allowed" : "Ask first",
								() => open(sid(p)),
								avatar(p, 43, 0, false),
							),
						)}
						{!all.length ? entry("Add Bud", "Set up a teammate", () => go("add"), "plus") : null}
					</ui.column>
				</>,
				compact,
			);
		}
		case "backups": {
			const text = JSON.stringify({ version: 1, profiles: t.profiles });
			return page(
				<>
					{heading("Team backups")}
					<ui.text tone="muted">Backups contain profiles, instructions and private memory. Keep them private.</ui.text>
					<ui.row gap="s2">
						<ui.button icon="download" onClick={() => ui.saveFile("Buds-team.json", text)}>
							Save backup
						</ui.button>
						<ui.button icon="copy" onClick={() => ui.copy(text)}>
							Copy JSON
						</ui.button>
					</ui.row>
					<ui.divider />
					<ui.field
						multiline
						value={local.backup}
						placeholder="Paste a trusted Buds backup"
						onChange={(v) => {
							local.backup = v;
						}}
						style={{ height: 172 }}
					/>
					<ui.button
						kind="secondary"
						onClick={() =>
							run(async () => {
								if (local.backup.length > 500000) throw Error("This backup is too large.");
								const profiles: Team["profiles"] = JSON.parse(local.backup).profiles;
								validate(profiles);
								if (!profiles.length) throw Error("Choose a backup with at least one Bud.");
								const ids = new Map(profiles.map((p, i) => [p.id, "restore-" + (t.revision + 1) + "-" + i]));
								const next = profiles.map((p, i) => ({
									...p,
									id: "restore-" + (t.revision + 1) + "-" + i,
									partner: p.partner ? ids.get(p.partner) : "",
								}));
								if (
									!(await ui.confirm({
										title: "Replace your team?",
										text:
											"Restore " +
											profiles.length +
											" profiles and remove existing assignments, shared notes, edit permissions and routines. This cannot be undone.",
										action: "Replace team",
										danger: true,
									}))
								)
									return;
								changed(write({ revision: t.revision, profiles: next }));
								local.backup = "";
								go("team");
							})
						}
					>
						Restore team
					</ui.button>
				</>,
				620,
			);
		}
		case "activity":
			return activity(t, compact);
	}
}
const buckets = ["Needs you", "Working", "Review", "Done", "Other"] as const;
const sectionNames = {
	"Needs you": "Needs you",
	Working: "In progress",
	Review: "Ready for review",
	Done: "Completed",
	Other: "Other requests",
};
function activity(t: Team, compact: boolean) {
	const people = new Map(t.profiles.map((p) => [sid(p), p]));
	const projects = new Map(session.projects.map((p) => [p.id, p.name]));
	const query = local.search.trim().toLowerCase();
	const requests = digest(history());
	const matches = requests.filter(
		(r) =>
			!query ||
			[
				r.title,
				r.bucket,
				r.detail,
				projects.get(r.lead.project),
				...r.jobs.flatMap((j) => [people.get(j.bud)?.name, j.label, j.focus, j.stage]),
			]
				.join(" ")
				.toLowerCase()
				.includes(query),
	);
	const counts = (filter: string) => matches.filter((r) => filter === "All" || r.bucket === filter).length;
	const reset = () => {
		local.status = "All";
		local.search = "";
		local.searching = false;
	};
	const renderRow = (r: Summary) => {
		const p = people.get(r.owner.bud);
		const open = () => go("room/" + r.id, r.title);
		const expanded = r.id === local.expandedRequest;
		const name = p?.name || "Former teammate";
		const team = r.jobs.length > 1 ? name + " + " + (r.jobs.length - 1) : name;
		const info = [
			projects.get(r.lead.project),
			team,
			r.detail === "Finished" ? "" : r.detail,
			r.bucket === "Working" ? r.owner.progress : "",
		]
			.filter(Boolean)
			.join(" · ");
		const needs = r.bucket === "Needs you";
		const leadAction = r.blocked.find((j) => j.mode === 6);
		const button = leadAction
			? leadAction.label === "Waiting for approval"
				? "Review in thread"
				: "Respond"
			: needs
				? "Inspect"
				: r.bucket === "Review"
					? r.lead.planning
						? "Review plan"
						: "Review recap"
					: "";
		const children = r.jobs.slice().sort((a, b) => Number(r.blocked.includes(b)) - Number(r.blocked.includes(a)) || assignmentOrder(a, b));
		return (
			<ui.column key={r.id}>
				<ui.row align="center" gap="s2" style={{ paddingTop: 8, paddingBottom: 8 }}>
					<ui.pressable
						label={r.title}
						onClick={open}
						style={{
							flex: 1,
							minWidth: 0,
							flexDirection: "row",
							gap: 12,
							alignItems: "center",
							padding: 5,
							borderRadius: "button",
							hover: { backgroundColor: "hover" },
						}}
					>
						{p ? avatar(p, compact ? 38 : 46, 0, false) : <ui.icon icon="message" tone="muted" />}
						<ui.column gap="s1" style={{ flex: 1, minWidth: 0 }}>
							<ui.text weight={600} maxLines={2} style={{ fontSize: 15 }}>
								{r.title}
							</ui.text>
							<ui.text tone={needs ? "amber" : "muted"} maxLines={2} style={{ fontSize: 13 }}>
								{info}
							</ui.text>
							{!button ? (
								<ui.text
									size="small"
									tone="muted"
									style={{ display: compact ? "flex" : "none", media: [{ maxWidth: 550, style: { display: "flex" } }] }}
								>
									{activityTime(r.updated)}
								</ui.text>
							) : null}
						</ui.column>
					</ui.pressable>
					{button ? (
						<ui.button
							size="sm"
							kind={needs ? "primary" : "secondary"}
							onClick={() => (leadAction ? ui.openThread(leadAction.thread) : open())}
						>
							{compact && button !== "Respond" ? "Review" : button}
						</ui.button>
					) : !compact ? (
						<ui.text tone="muted" size="small" style={{ media: [{ maxWidth: 550, style: { display: "none" } }] }}>
							{activityTime(r.updated)}
						</ui.text>
					) : null}
					{r.jobs.length > 1 ? (
						<ui.iconButton
							label={(expanded ? "Hide threads for " : "Show threads for ") + r.title}
							icon={expanded ? "chevron-down" : "chevron-right"}
							onClick={() => {
								local.expandedRequest = expanded ? "" : r.id;
							}}
						/>
					) : (
						<ui.iconButton label={"Open " + r.title} icon="arrow-right" onClick={open} />
					)}
				</ui.row>
				{expanded && r.jobs.length > 1 ? (
					<ui.column
						style={{
							marginLeft: compact ? 14 : 54,
							media: [{ maxWidth: 550, style: { marginLeft: 10 } }],
							marginBottom: 10,
							paddingLeft: 10,
							borderRadius: 10,
							backgroundColor: "hover",
						}}
					>
						{children.map((j) => {
							const person = people.get(j.bud);
							const who = person?.name || "Former teammate";
							return (
								<ui.pressable
									key={j.thread}
									label={"Open work thread for " + who}
									onClick={() => ui.openThread(j.thread)}
									style={{ ...rowSkin, flexDirection: "row", alignItems: "center", gap: 10, padding: 7 }}
								>
									{person ? avatar(person, 31, 0, false) : null}
									<ui.column gap="s1" style={{ flex: 1, minWidth: 0 }}>
										<ui.text weight={550} maxLines={2}>
											{j.focus || who}
										</ui.text>
										<ui.text size="small" tone={r.blocked.includes(j) ? "amber" : "muted"} maxLines={2}>
											{[j.focus ? who : "", j.mode === 3 ? "Finished" : j.label, isWorking(j) ? j.progress : ""]
												.filter(Boolean)
												.join(" · ")}
										</ui.text>
									</ui.column>
									<ui.icon icon="arrow-right" size="sm" tone="muted" />
								</ui.pressable>
							);
						})}
					</ui.column>
				) : null}
				<ui.divider />
			</ui.column>
		);
	};
	return directoryPage(
		<>
			<ui.row align="center" gap="s2" wrap>
				<ui.text
					weight={600}
					style={{ fontSize: compact ? 18 : 24, letterSpacing: "-.025em", media: [{ maxWidth: 550, style: { fontSize: 19 } }] }}
				>
					Recent activity
				</ui.text>
				<ui.spacer />
				<ui.iconButton
					icon={local.searching ? "x" : "search"}
					label={local.searching ? "Clear activity search" : "Search activity"}
					onClick={() => {
						local.searching = !local.searching;
						local.search = "";
					}}
				/>
				{!compact ? (
					<ui.button kind="secondary" onClick={showNotifications}>
						Notifications
					</ui.button>
				) : null}
			</ui.row>
			{local.searching ? (
				<ui.search
					placeholder="Search recent work"
					value={local.search}
					onChange={(v) => {
						local.search = v;
					}}
				/>
			) : null}
			{requests.length ? (
				<ui.row align="center" gap="s1" wrap>
					{["All", ...buckets].map((filter) => {
						const count = counts(filter);
						const selected = local.status === filter;
						if (!count && !selected && filter !== "All") return null;
						return (
							<ui.pressable
								key={filter}
								label={"Filter " + filter}
								checked={selected}
								onClick={() => {
									local.status = filter;
									local.expandedRequest = "";
								}}
								style={{
									paddingLeft: 11,
									paddingRight: 11,
									height: 32,
									flexDirection: "row",
									gap: 7,
									alignItems: "center",
									borderRadius: "full",
									backgroundColor: selected ? "hover" : "transparent",
									hover: { backgroundColor: "hover" },
								}}
							>
								<ui.text size="small" weight={selected ? 600 : 450} tone={selected ? undefined : "muted"}>
									{filter}
								</ui.text>
								<ui.text size="small" tone={filter === "Needs you" ? "amber" : "muted"}>
									{String(count)}
								</ui.text>
							</ui.pressable>
						);
					})}
				</ui.row>
			) : null}
			{!requests.length ? (
				<ui.column align="center" gap="s3" style={{ paddingTop: 54 }}>
					{t.profiles.length ? avatar(leadOf(t), 94) : <ui.icon icon="bell" tone="muted" />}
					<ui.text weight={600} style={{ fontSize: 18 }}>
						No requests yet
					</ui.text>
					<ui.text tone="muted" style={{ textAlign: "center" }}>
						Requests, approvals and team recaps will appear here.
					</ui.text>
					<ui.button icon="compose" onClick={() => go("new", "New request")}>
						{t.profiles.length ? "New request" : "Get started"}
					</ui.button>
				</ui.column>
			) : !counts(local.status) ? (
				<ui.row gap="s3" align="center" wrap>
					<ui.text tone="muted">No matching work yet.</ui.text>
					<ui.button size="sm" kind="ghost" onClick={reset}>
						Reset filters
					</ui.button>
				</ui.row>
			) : null}
			{buckets.map((b) => {
				const list = matches.filter((r) => r.bucket === b);
				if (!list.length || (local.status !== "All" && local.status !== b)) return null;
				return (
					<ui.column key={b}>
						{sectionTitle(sectionNames[b])}
						{list.map(renderRow)}
					</ui.column>
				);
			})}
		</>,
		compact,
	);
}

export function openMemory(project: string, saved: () => void) {
	local.noteContext = { project, saved };
	ui.showOverlay("memory");
}
function memory(t: Team, dialog: boolean) {
	const project = (dialog && local.noteContext?.project) || session.project;
	if (local.notes?.project !== project) local.notes = shared(project);
	const d = local.notes;
	return (
		<ui.column gap="s4" style={{ minHeight: 0, flexShrink: 1 }}>
			<ui.column gap="s4" style={{ minHeight: 0, flexShrink: 1, overflowY: "auto", paddingTop: 12, gap: 14 }}>
				{dialog ? (
					<>
						<ui.text tone="muted" size="small">
							Project
						</ui.text>
						{local.noteContext ? (
							<ui.text weight={550}>{session.projects.find((q) => q.id === project)?.name || "Current project"}</ui.text>
						) : (
							projectPicker(true)
						)}
					</>
				) : (
					heading("Team memory", projectPicker())
				)}
				<ui.text tone="muted">
					Only selected Buds receive these notes in new sessions for this project. Private profile notes stay separate.
				</ui.text>
				<ui.row align="center">
					<ui.text weight={550}>Shared preferences</ui.text>
					<ui.spacer />
					<ui.text tone={d.text.length > 2000 ? "red" : "muted"} size="small">
						{d.text.length + " / 2,000"}
					</ui.text>
				</ui.row>
				<ui.field
					key={d.project}
					multiline
					value={d.text}
					placeholder="Project preferences"
					onChange={(v) => {
						d.text = v;
					}}
					style={{ height: 134 }}
				/>
				<ui.row gap="s2" wrap>
					{t.profiles.map((p) => {
						const selected = d.ids.includes(sid(p));
						return (
							<ui.pressable
								key={sid(p)}
								label={"Share with " + p.name}
								role="checkbox"
								checked={selected}
								tooltip={String(p.role || p.name)}
								onClick={() => {
									d.ids = selected ? d.ids.filter((id) => id !== p.id) : [...d.ids, sid(p)];
								}}
								style={{
									flexDirection: "row",
									alignItems: "center",
									gap: 6,
									padding: 6,
									paddingRight: 12,
									borderRadius: "button",
									backgroundColor: selected ? "accentSoft" : "hover",
									borderWidth: 1,
									borderColor: selected ? "accent" : "transparent",
									transition: { colors: true, duration: 130 },
									minHeight: 40,
									maxWidth: "100%",
									hover: { backgroundColor: selected ? "accentSoft" : "selected" },
								}}
							>
								{avatar(p, 32, 0, false)}
								<ui.text weight={selected ? 600 : 450} maxLines={1} style={{ flexShrink: 1, minWidth: 0 }}>
									{p.name}
								</ui.text>
								{selected ? <ui.icon icon="check" tone="accent" size="sm" /> : null}
							</ui.pressable>
						);
					})}
				</ui.row>
			</ui.column>
			{accentAction(
				"Save shared memory",
				() =>
					run(async () => {
						await updateNotes(read(), { ...d });
						local.notes = undefined;
						if (dialog) {
							local.noteContext?.saved();
							local.noteContext = undefined;
							ui.hideOverlay("memory");
						}
						ui.toast("Team memory saved");
					}),
				session.pending || !d.project || d.text.length > 2000,
			)}
			{dialog ? null : (
				<ui.button
					kind="ghost"
					onClick={() => {
						local.notes = undefined;
					}}
				>
					Reload
				</ui.button>
			)}
		</ui.column>
	);
}
export function registerMemory() {
	ui.overlay({
		id: "memory",
		title: "Team memory",
		width: 480,
		radius: 18,
		onClose: () => {
			local.noteContext = undefined;
			local.notes = undefined;
		},
		render: () => memory(read(), true),
	});
}
