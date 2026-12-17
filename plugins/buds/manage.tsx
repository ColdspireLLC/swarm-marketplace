import { ui, settings, call } from "swarm";
import { type Team, read, write, templates, duplicate, without } from "./team";
import { validate } from "./validation";
import { shared, updateNotes } from "./collaboration";
import { routines, routine, history } from "./work";
import { checkSlack, connections } from "./delivery";
import { avatar, enhancedUI } from "./avatar";
import { customize, openStudio } from "./customize";
import { page, heading, entry, go, session, refreshDirectory, projectPicker, options, sid, panel, run, label } from "./workspace";

let showGuide = false;
let notes: ReturnType<typeof shared> | undefined,
	task = "",
	member = "",
	backup = "",
	search = "",
	status = "All",
	first = "",
	second = "",
	playing = true;
export function manage(view: string, id: string, t: Team, compact: boolean, changed: (t: Team) => void) {
	const all = t.profiles;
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
			return page(
				<>
					<ui.row gap="s1" justify="center">
						{all.slice(0, 5).map((p) => avatar(p, compact ? 52 : 92))}
					</ui.row>
					{heading("Meet your team")}
					{entry("Make the team yours", "Choose names, roles, tools and appearances.", () => go("team"), "users")}
					{entry("Set project preferences", "Choose who can use your team notes.", () => go("memory"), "brain")}
					{entry("Review tools and access", "Check provider and delivery settings.", () => go("access"), "sliders")}
					<ui.button kind="primary" onClick={() => go("new")}>
						New request
					</ui.button>
				</>,
				580,
			);
		case "team":
			return page(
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
								showGuide = !showGuide;
							}}
							style={{ flexDirection: "row", gap: 6, alignItems: "center", padding: 4 }}
						>
							<ui.box style={{ transform: showGuide ? "rotate(90deg)" : "rotate(0deg)" }}>
								<ui.icon size="sm" icon="chevron-right" />
							</ui.box>
							<ui.text weight={550} size="small">
								Using your team in Swarm
							</ui.text>
						</ui.pressable>
						{showGuide ? (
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
							gap: 14,
							media: [{ maxWidth: 630, style: { gridTemplateColumns: 2 } }],
						}}
					>
						{all.map((p) => (
							<ui.column key={sid(p)} align="center" style={{ ...panel, gap: 8, padding: 15, boxShadow: "0 2px 5px #00000006" }}>
								<ui.pressable
									label={"Edit " + p.name}
									key={sid(p)}
									onClick={() => openStudio(t, sid(p))}
									style={{
										width: "100%",
										borderRadius: "button",
										flexDirection: "column",
										alignItems: "center",
										gap: 5,
										hover: { backgroundColor: "hover" },
									}}
								>
									{avatar(p, compact ? 82 : 116, 0, all.length <= 8)}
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
				840,
			);
		case "play": {
			const a = all.find((p) => p.id === first) || all[0],
				b = all.find((p) => p.id === second && p !== a) || all.find((p) => p !== a);
			if (!b) return page(entry("Add another Bud", "Choose a partner for catch.", () => go("add")));
			return page(
				<>
					{heading(
						"Play together",
						<ui.button
							onClick={() => {
								playing = !playing;
							}}
						>
							{playing ? "Pause" : "Play"}
						</ui.button>,
					)}
					<ui.row gap="s4" justify="center">
						<ui.select
							label="First Bud"
							options={options(all)}
							value={sid(a)}
							onChange={(v) => {
								first = v;
							}}
						/>
						<ui.select
							label="Second Bud"
							value={sid(b)}
							options={options(all.filter((p) => p !== a))}
							onChange={(v) => {
								second = v;
							}}
						/>
					</ui.row>
					<ui.row justify="center" align="center" style={{ paddingTop: 95 }}>
						{avatar(a, compact ? 110 : 185, 3, playing)}
						<ui.box
							style={{
								backgroundColor: "accent",
								width: 22,
								height: 22,
								borderRadius: "full",
								animation: playing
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
						{avatar(b, compact ? 110 : 185, 11, playing)}
					</ui.row>
				</>,
			);
		}
		case "memory":
			return page(memory(t, false), 610);
		case "routines": {
			const bud = all.find((p) => p.id === member) || all[0];
			const schedule = () =>
				run(async () => {
					const project = session.project,
						value = task.trim();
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
					task = "";
				});
			return page(
				<>
					{heading("Routines", projectPicker())}
					{routines().map((r) => {
						const p = all.find((q) => q.id === r.bud);
						return p ? (
							<ui.row key={r.bud} align="center" gap="s3">
								{avatar(p, 42, 0, false)}
								<ui.column grow={1} gap="s1">
									<ui.text weight={600}>{p.name + " · " + r.days + " at " + r.at}</ui.text>
									<ui.text maxLines={3}>{r.task}</ui.text>
									<ui.text size="small" tone="muted">
										{(session.projects.find((j) => j.id === r.project)?.name || "Project") + " · " + r.status}
									</ui.text>
								</ui.column>
								<ui.button kind="danger" onClick={() => routine(p, "", "")}>
									Stop
								</ui.button>
							</ui.row>
						) : null;
					})}
					<ui.column style={panel}>
						<ui.row gap="s3" align="center" wrap>
							<ui.text weight={600}>New routine</ui.text>
							<ui.spacer />
							<ui.select
								label="Teammate"
								options={options(all)}
								value={sid(bud)}
								onChange={(v) => {
									member = v;
								}}
							/>
						</ui.row>
						<ui.row gap="s2" align="center" wrap>
							<ui.text tone="muted">
								{bud.checkin === "Off" ? "Set a check-in time under Preferences." : bud.checkin + " · " + bud.at + " local time"}
							</ui.text>
							<ui.button kind="ghost" icon="clock" onClick={() => open(sid(bud))}>
								Edit profile
							</ui.button>
						</ui.row>
						<ui.field
							value={task}
							multiline
							placeholder="What should this Bud do?"
							style={{ height: 94 }}
							onChange={(v) => {
								task = v;
							}}
						/>
						<ui.button kind="primary" disabled={bud.checkin === "Off" || session.pending} onClick={schedule}>
							Schedule task
						</ui.button>
					</ui.column>
				</>,
			);
		}
		case "access": {
			const config = connections();
			return page(
				<>
					{heading(
						"Tools and access",
						<ui.button icon="refresh" kind="ghost" onClick={refreshDirectory}>
							Refresh
						</ui.button>,
					)}
					{!enhancedUI ? (
						<ui.text tone="muted">Using vector portraits. Textures and pointer tracking need Swarm UI format 38.</ui.text>
					) : null}
					<ui.text weight={600}>Agent providers</ui.text>
					<ui.text tone="muted">{session.providers.map((v) => v.name).join(", ") || "Configure providers in Swarm settings."}</ui.text>
					<ui.divider />
					<ui.row align="center" wrap gap="s2">
						<ui.text weight={600}>Slack</ui.text>
						<ui.spacer />
						{config.hasToken ? (
							<ui.button kind="soft" disabled={session.pending} onClick={() => run(async () => ui.toast((await checkSlack()).message))}>
								Check bot token
							</ui.button>
						) : null}
					</ui.row>
					<ui.text tone="muted">
						{config.channel
							? "Destination " + config.channel + ". Each post needs your approval."
							: config.hasToken
								? "Enter a Slack channel ID beginning with C or G in Buds settings."
								: "Optional. Add a bot token and channel ID in Buds settings and grant access to slack.com. You can always copy a draft."}
					</ui.text>
					<ui.toggle
						label="Notify when a coordinated request finishes"
						checked={config.notifications}
						onChange={(v) => settings.set({ notifications: v })}
					/>
					<ui.divider />
					{all.map((p) =>
						entry(p.name, String(p.provider || "Project default") + " · " + String(p.model || p.role), () => open(sid(p)), "users", p),
					)}
				</>,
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
						value={backup}
						placeholder="Paste a trusted Buds backup"
						onChange={(v) => {
							backup = v;
						}}
						style={{ height: 172 }}
					/>
					<ui.button
						kind="secondary"
						onClick={() =>
							run(async () => {
								if (backup.length > 500000) throw Error("This backup is too large.");
								const profiles: Team["profiles"] = JSON.parse(backup).profiles;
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
								backup = "";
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
		case "activity": {
			const matches = history().filter(
				(r) =>
					(label(r) + " " + r.label + " " + r.focus).toLowerCase().includes(search.toLowerCase()) &&
					(status === "All" ||
						(status === "Needs you" ? [6, 10].includes(r.mode) : status === "Done" ? r.mode === 3 : [2, 4, 5, 8, 9].includes(r.mode))),
			);
			return page(
				<>
					{heading(
						"Activity",
						<ui.select
							label="Filter"
							value={status}
							options={["All", "Working", "Needs you", "Done"].map((value) => ({ value, label: value }))}
							onChange={(v) => {
								status = v;
							}}
						/>,
					)}
					<ui.search
						placeholder="Search recent work"
						value={search}
						onChange={(v) => {
							search = v;
						}}
					/>
					{!matches.length ? <ui.text tone="muted">No matching work yet.</ui.text> : null}
					{matches.map((r) => {
						const p = all.find((q) => q.id === r.bud);
						return entry(
							r.focus || label(r),
							[p?.name, r.label, r.progress, r.stage].filter(Boolean).join(" · "),
							() => go("room/" + (r.group || r.thread), label(r)),
							"message",
							p,
						);
					})}
				</>,
			);
		}
	}
}

let noteContext: { project: string; saved: () => void } | undefined;
export function openMemory(project: string, saved: () => void) {
	noteContext = { project, saved };
	ui.showOverlay("memory");
}
function memory(t: Team, dialog: boolean) {
	const project = (dialog && noteContext?.project) || session.project;
	if (notes?.project !== project) notes = shared(project);
	const d = notes;
	return (
		<ui.column gap="s3" style={{ minHeight: 0, overflowY: "auto" }}>
			{dialog ? (
				<>
					<ui.text tone="muted" size="small">
						Project
					</ui.text>
					{noteContext ? (
						<ui.text weight={550}>{session.projects.find((q) => q.id === project)?.name || "Current project"}</ui.text>
					) : (
						projectPicker()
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
								backgroundColor: selected ? "selected" : "hover",
								hover: { backgroundColor: "selected" },
							}}
						>
							{avatar(p, 32, 0, false)}
							<ui.text weight={selected ? 600 : 450}>{p.name}</ui.text>
							{selected ? <ui.icon icon="check" size="sm" /> : null}
						</ui.pressable>
					);
				})}
			</ui.row>
			<ui.button
				kind="primary"
				style={{ width: "100%" }}
				disabled={session.pending || !d.project || d.text.length > 2000}
				onClick={() =>
					run(async () => {
						await updateNotes(read(), { ...d });
						notes = undefined;
						if (dialog) {
							noteContext?.saved();
							noteContext = undefined;
							ui.hideOverlay("memory");
						}
						ui.toast("Team memory saved");
					})
				}
			>
				Save shared memory
			</ui.button>
			{dialog ? null : (
				<ui.button
					kind="ghost"
					onClick={() => {
						notes = undefined;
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
		onClose: () => {
			noteContext = undefined;
			notes = undefined;
		},
		render: () => memory(read(), true),
	});
}
