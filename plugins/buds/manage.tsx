import { ui, settings, call } from "swarm";
import { type Team, read, write } from "./team";
import { validate } from "./validation";
import { shared, updateNotes } from "./collaboration";
import { routines, routine, history } from "./work";
import { checkSlack, connections } from "./delivery";
import { avatar, enhancedUI } from "./avatar";
import { customize } from "./customize";
import { page, heading, entry, go, session, refreshDirectory, projectPicker, options, sid, panel, run, label } from "./workspace";

// What's typed and chosen in these pages: each window's own (window), so
// what's typed on a desktop isn't on the phone. One object (f) changed in
// place: a render that fills it in for no window, before Swarm renders the
// page for each, fills in no window's.
const typed = ui.store(
	{
		f: {
			notes: undefined as ReturnType<typeof shared> | undefined,
			task: "",
			member: "",
			backup: "",
			search: "",
			status: "All",
			first: "",
			second: "",
			playing: true,
		},
	},
	{ window: true, shallow: true },
);
export function manage(view: string, id: string, t: Team, compact: boolean, changed: (t: Team) => void) {
	const f = typed.f;
	const all = t.profiles;
	const open = (id: string) => go("bud/" + id, all.find((p) => p.id === id)?.name);
	switch (view) {
		case "bud":
		case "add":
			return customize(t, view === "add" ? "add" : id, compact, changed);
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
							<ui.button kind="ghost" onClick={() => go("memory")}>
								Shared memory
							</ui.button>
							<ui.button kind="ghost" onClick={() => go("backups")}>
								Backups
							</ui.button>
							<ui.button kind="ghost" icon="play" onClick={() => go("play")}>
								Play together
							</ui.button>
						</ui.row>,
					)}
					<ui.row wrap gap="s4" justify="center">
						{all.map((p) => (
							<ui.pressable
								label={"Edit " + p.name}
								key={sid(p)}
								onClick={() => open(sid(p))}
								style={{
									...panel,
									width: compact ? 142 : 213,
									flexDirection: "column",
									alignItems: "center",
									gap: 5,
									hover: { backgroundColor: "hover" },
								}}
							>
								{avatar(p, compact ? 82 : 124, 0, all.length <= 8)}
								<ui.text weight={600}>{p.name}</ui.text>
								<ui.text tone="muted" size="small" maxLines={1}>
									{String(p.role || "Companion")}
								</ui.text>
							</ui.pressable>
						))}
					</ui.row>
				</>,
			);
		case "play": {
			const a = all.find((p) => p.id === f.first) || all[0],
				b = all.find((p) => p.id === f.second && p !== a) || all.find((p) => p !== a);
			if (!b) return page(entry("Add another Bud", "Choose a partner for catch.", () => go("add")));
			return page(
				<>
					{heading(
						"Play together",
						<ui.button
							onClick={() => {
								f.playing = !f.playing;
							}}
						>
							{f.playing ? "Pause" : "Play"}
						</ui.button>,
					)}
					<ui.row gap="s4" justify="center">
						<ui.select
							label="First Bud"
							options={options(all)}
							value={sid(a)}
							onChange={(v) => {
								f.first = v;
							}}
						/>
						<ui.select
							label="Second Bud"
							value={sid(b)}
							options={options(all.filter((p) => p !== a))}
							onChange={(v) => {
								f.second = v;
							}}
						/>
					</ui.row>
					<ui.row justify="center" align="center" style={{ paddingTop: 95 }}>
						{avatar(a, compact ? 110 : 185, 3, f.playing)}
						<ui.box
							style={{
								backgroundColor: "accent",
								width: 22,
								height: 22,
								borderRadius: "full",
								animation: f.playing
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
						{avatar(b, compact ? 110 : 185, 11, f.playing)}
					</ui.row>
				</>,
			);
		}
		case "memory": {
			if (f.notes?.project !== session.project) f.notes = shared(session.project);
			const d = f.notes;
			return page(
				<>
					{heading("Team memory", projectPicker())}
					<ui.text tone="muted">
						Only selected Buds receive these notes in new sessions for this project. Leave the text empty to clear them.
					</ui.text>
					<ui.field
						key={d.project}
						multiline
						value={d.text}
						placeholder="Project preferences"
						onChange={(v) => {
							d.text = v;
						}}
						style={{ height: 164 }}
					/>
					<ui.text tone={d.text.length > 2000 ? "red" : "muted"} size="small">
						{d.text.length + " / 2,000"}
					</ui.text>
					{all.map((p) => (
						<ui.row key={sid(p)} gap="s3" align="center">
							{avatar(p, 40, 0, false)}
							<ui.checkbox
								label={"Share with " + p.name}
								checked={d.ids.includes(sid(p))}
								onChange={(v) => {
									d.ids = v ? [...d.ids, sid(p)] : d.ids.filter((id) => id !== p.id);
								}}
							/>
							<ui.text tone="muted">{String(p.role)}</ui.text>
						</ui.row>
					))}
					<ui.row gap="s3">
						<ui.button
							kind="primary"
							disabled={session.pending || !d.project}
							onClick={() =>
								run(async () => {
									await updateNotes(read(), { ...d });
									f.notes = undefined;
									ui.toast("Team memory saved");
								})
							}
						>
							Save shared memory
						</ui.button>
						<ui.button
							kind="ghost"
							onClick={() => {
								f.notes = undefined;
							}}
						>
							Reload
						</ui.button>
					</ui.row>
				</>,
				610,
			);
		}
		case "routines": {
			const bud = all.find((p) => p.id === f.member) || all[0];
			const schedule = () =>
				run(async () => {
					const project = session.project,
						value = f.task.trim();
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
					f.task = "";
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
									f.member = v;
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
							value={f.task}
							multiline
							placeholder="What should this Bud do?"
							style={{ height: 94 }}
							onChange={(v) => {
								f.task = v;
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
					<ui.text tone="muted">
						{session.providers.map((v) => v.name).join(", ") || "Configure providers in Swarm settings."}
					</ui.text>
					<ui.divider />
					<ui.row align="center" wrap gap="s2">
						<ui.text weight={600}>Slack</ui.text>
						<ui.spacer />
						{config.hasToken ? (
							<ui.button
								kind="soft"
								disabled={session.pending}
								onClick={() => run(async () => ui.toast((await checkSlack()).message))}
							>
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
						entry(
							p.name,
							String(p.provider || "Project default") + " · " + String(p.model || p.role),
							() => open(sid(p)),
							"users",
							p,
						),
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
						value={f.backup}
						placeholder="Paste a trusted Buds backup"
						onChange={(v) => {
							f.backup = v;
						}}
						style={{ height: 172 }}
					/>
					<ui.button
						kind="secondary"
						onClick={() =>
							run(async () => {
								if (f.backup.length > 500000) throw Error("This backup is too large.");
								const profiles: Team["profiles"] = JSON.parse(f.backup).profiles;
								validate(profiles);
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
								f.backup = "";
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
					(label(r) + " " + r.label + " " + r.focus).toLowerCase().includes(f.search.toLowerCase()) &&
					(f.status === "All" ||
						(f.status === "Needs you"
							? [6, 10].includes(r.mode)
							: f.status === "Done"
								? r.mode === 3
								: [2, 4, 5, 8, 9].includes(r.mode))),
			);
			return page(
				<>
					{heading(
						"Activity",
						<ui.select
							label="Filter"
							value={f.status}
							options={["All", "Working", "Needs you", "Done"].map((value) => ({ value, label: value }))}
							onChange={(v) => {
								f.status = v;
							}}
						/>,
					)}
					<ui.search
						placeholder="Search recent work"
						value={f.search}
						onChange={(v) => {
							f.search = v;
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
