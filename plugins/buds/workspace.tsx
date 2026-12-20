import { paperclip, strip, type Picture } from "./attachments";
import { digest, isWorking, requestTitle } from "./digest";
import { mentions } from "./activity";
import { ui, type Child, type IconName, type Style } from "swarm";
import { directory, dispatch, propose } from "./requests";
import { history, job, markReviewed, type Job } from "./work";
import { read, type Profile, type Team } from "./team";
import { enhancedUI, avatar, portraitMark } from "./avatar";
import { editsAllowed } from "./bindings";

export const go = (path: string, title?: string, replace = false) => ui.navTo("buds", path, { title, replace });
export const sid = (p: Profile) => String(p.id);
export const options = (profiles: Profile[]) => profiles.map((p) => ({ value: sid(p), label: p.name }));
export const leadOf = (t: Team) => t.profiles.find((p) => p.role === "Team lead") || t.profiles[0];
export const label = requestTitle;
export const panel: Style = { borderRadius: "card", borderWidth: 1, borderColor: "border", padding: 16, gap: 12 };
export const rowSkin: Style = {
	width: "100%",
	padding: 10,
	borderRadius: "button",
	hover: { backgroundColor: "hover" },
	minHeight: 40,
};
export function page(content: Child, width = 740) {
	return (
		<ui.column
			trackPointer={enhancedUI || undefined}
			style={{ flex: 1, minHeight: 0, overflowY: "auto", alignItems: "center", padding: 18 }}
		>
			<ui.column style={{ width: "100%", maxWidth: width, gap: 16, paddingBottom: 26 }}>{content}</ui.column>
		</ui.column>
	);
}
export function heading(title: string, right?: Child) {
	return (
		<ui.row gap="s2" align="center" wrap>
			<ui.text weight={600} style={{ fontSize: 24, letterSpacing: "-.025em" }}>
				{title}
			</ui.text>
			<ui.spacer />
			{right}
		</ui.row>
	);
}
export function accentAction(label: string, onClick: () => unknown, disabled = false, icon?: IconName, fit = false) {
	return (
		<ui.pressable
			label={label}
			disabled={disabled}
			onClick={onClick}
			style={{
				flexDirection: "row",
				gap: 6,
				backgroundColor: "accent",
				borderRadius: "button",
				height: 38,
				paddingLeft: 14,
				paddingRight: 14,
				...(icon || fit ? {} : { width: "100%" }),
				alignItems: "center",
				justifyContent: "center",
				opacity: disabled ? 0.5 : 1,
				hover: { opacity: 0.9 },
			}}
		>
			{icon ? <ui.icon icon={icon} style={{ color: "accentText" }} /> : null}
			<ui.text weight={600} style={{ color: "accentText" }}>
				{label}
			</ui.text>
		</ui.pressable>
	);
}
export function entry(title: string, subtitle: string, run: () => unknown, icon: IconName = "arrow-right", bud?: Profile) {
	return (
		<ui.pressable label={title} onClick={run} style={rowSkin}>
			<ui.row align="center" gap="s4" style={{ width: "100%" }}>
				{bud ? avatar(bud, 40, 0, false) : <ui.icon icon={icon} tone="muted" />}
				<ui.column grow={1} style={{ minWidth: 0 }} gap="s1">
					<ui.text weight={550} maxLines={1}>
						{title}
					</ui.text>
					{subtitle ? (
						<ui.text tone="muted" size="small" maxLines={2}>
							{subtitle}
						</ui.text>
					) : null}
				</ui.column>
				<ui.icon icon="arrow-right" tone="muted" />
			</ui.row>
		</ui.pressable>
	);
}
function indicator(shape: string) {
	return "data:image/svg+xml;base64," + btoa('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 14 14">' + shape + "</svg>");
}
const dot = indicator('<circle cx="7" cy="7" r="3.5" fill="#a6a6a6"/>');
const diamond = indicator(
	'<circle cx="7" cy="7" r="7" fill="#b87a00" opacity="0.12"/><path d="M7 1.5 12.5 7 7 12.5 1.5 7Z" fill="#b87a00"/>',
);
const activeDot = indicator('<circle cx="7" cy="7" r="4" fill="#1489d0"/>');
export function age(updated: number) {
	const mins = Math.floor((Date.now() - updated) / 60000);
	return mins < 1 ? "now" : mins < 60 ? mins + "m" : mins < 1440 ? Math.floor(mins / 60) + "h" : Math.floor(mins / 1440) + "d";
}
// Older hosts keep their standard title, search field and section list.
export const sidebarControls = ui.format >= 40;
export function nav(t: Team): Parameters<typeof ui.navItems>[1] {
	const result: Parameters<typeof ui.navItems>[1] = [];
	const active = new Map<string, string>();
	const requests = digest(history());
	const needs = requests.filter((r) => r.bucket === "Needs you");
	for (const j of history()) if ((isWorking(j) || j.mode === 6) && (!active.has(j.bud) || j.mode === 6)) active.set(j.bud, j.label);
	// Keep older blocked requests reachable even after newer work arrives.
	const recent = [...needs, ...requests.filter((r) => r.bucket !== "Needs you")].slice(0, 8);
	for (const r of recent) {
		const key = "room/" + r.id;
		const owner = t.profiles.find((p) => p.id === r.owner.bud)?.name || "";
		const active = r.bucket === "Working",
			blocked = r.bucket === "Needs you",
			review = r.bucket === "Review";
		const detail =
			blocked || active
				? [owner, r.detail].filter(Boolean).join(" · ")
				: review || r.reviewed
					? r.detail
					: [owner + (r.jobs.length > 1 ? " + " + (r.jobs.length - 1) : ""), r.bucket === "Other" ? r.detail : ""]
							.filter(Boolean)
							.join(" · ");
		result.push({
			id: key,
			path: key,
			section: "Recent requests",
			...(sidebarControls ? { minHeight: 52 } : {}),
			title: r.title.split("\n")[0],
			detail: enhancedUI ? detail : undefined,
			mark: blocked || review ? diamond : active ? activeDot : dot,
			badge: age(r.updated),
		});
	}
	if (!t.profiles.length) result.push({ id: "team", title: "Manage team", path: "team", section: "Team", icon: "users" });
	const lead = leadOf(t);
	for (const p of lead ? [lead, ...t.profiles.filter((p) => p !== lead)] : []) {
		const key = "bud/" + sid(p);
		result.push({
			id: key,
			path: key,
			section: "Team",
			title: p.name,
			mark: portraitMark(p),
			markSize: enhancedUI ? 32 : undefined,
			...(sidebarControls ? { minHeight: 42 } : {}),
			initial: p.name.slice(0, 1),
			badge: (active.get(sid(p)) || String(p.role || "")).slice(0, 19),
		});
	}
	for (const [id, title, icon] of [
		["activity", "Activity", "bell"],
		["access", "Tools and access", "settings"],
		["memory", "Team memory", "brain"],
		["routines", "Routines", "clock"],
	] as const)
		result.push({
			id,
			title,
			icon,
			path: id,
			...(id === "activity" && needs.length ? { badge: String(needs.length) } : {}),
			...(sidebarControls ? { bottom: true, minHeight: 33 } : { section: "Workspace" }),
		});
	return result;
}
// The project a window chose, its checkout choice, and whether its own
// action is under way: each window's own, so a project chosen on a desktop
// isn't the phone's.
const chosen = ui.store({ project: "", pending: false, checkout: undefined as boolean | undefined }, { window: true });
export const session = {
	projects: [] as Awaited<ReturnType<typeof directory>>["projects"],
	providers: [] as Awaited<ReturnType<typeof directory>>["providers"],
	// The window's project: the one it chose while Swarm has it, else the first.
	get project() {
		const id = chosen.project;
		return this.projects.some((p) => p.id === id) ? id : this.projects[0]?.id || "";
	},
	set project(id: string) {
		chosen.project = id;
	},
	get pending() {
		return chosen.pending;
	},
	set pending(v: boolean) {
		chosen.pending = v;
	},
};
export async function refreshDirectory() {
	const { projects, providers } = await directory();
	Object.assign(session, { projects, providers });
	ui.update();
}
export const projectPicker = (field = false) =>
	session.projects.length ? (
		<ui.select
			label="Project"
			kind={field ? "field" : undefined}
			value={session.project}
			options={session.projects.map((p) => ({ value: p.id, label: p.name }))}
			onChange={(v) => {
				session.project = v;
				chosen.checkout = undefined;
			}}
		/>
	) : (
		<ui.button kind="ghost" icon="refresh" onClick={refreshDirectory}>
			Refresh projects
		</ui.button>
	);
export async function run(fn: () => Promise<unknown>) {
	if (session.pending) return;
	session.pending = true;
	ui.update();
	try {
		await fn();
	} catch (e) {
		ui.toast(e instanceof Error ? e.message : String(e));
	} finally {
		session.pending = false;
		ui.update();
	}
}
// The request a window is typing: each window's own.
const draft = ui.store({ completion: 0, pictures: [] as Picture[], task: "", ids: [] as string[] }, { window: true, shallow: true });
// Reviewing a proposed plan or a typed mention must not change the composer.
// What the review dialog is open for: each window's own.
const review = ui.store(
	{
		proposal: undefined as Job | undefined,
		plan: false,
		pictures: [] as Picture[],
		fromHome: false,
		task: "",
		ids: [] as string[],
		focus: [] as string[],
		isolated: false,
		lead: "",
		verifier: "",
		auto: false,
		project: "",
		revision: 0,
	},
	{ window: true, shallow: true },
);
const starters = [
	[
		"Prepare release notes",
		"Check the release, draft an announcement and verify the details.",
		"Draft release notes for the latest changes. Check what shipped and let me review the announcement before it goes out.",
		"Team lead",
		"Research",
		"Writing",
		"QA",
	],
	[
		"Reproduce a bug",
		"Share the issue and the steps to verify it.",
		"Reproduce this issue, explain the cause and propose a fix. Steps to reproduce: ",
		"QA",
		"Engineering",
	],
	[
		"Triage open issues",
		"Group duplicates and flag the highest priorities.",
		"Triage our open issues. Group duplicates, rank by impact and propose next steps.",
		"Research",
		"Planning",
	],
];
function selectRoles(t: Team, roles: string[]) {
	const ids = roles
		.map((role) => t.profiles.find((p) => p.role === role))
		.filter((p): p is Profile => !!p)
		.map(sid);
	return [...new Set(ids.length ? ids : [sid(leadOf(t))])];
}
export function compose(ids: string[], task = "") {
	chosen.checkout = undefined;
	draft.ids = ids;
	draft.task = task;
	draft.pictures = [];
	go("new", "New request");
}
export function prepare(
	t: Team,
	ids: string[],
	task: string,
	options: {
		focus?: string[];
		project: string;
		separate?: boolean;
		pictures?: Picture[];
		proposal?: Job;
	},
) {
	const { focus, project, separate, pictures, proposal } = options;
	const origin = proposal ? job(proposal.thread) : undefined;
	if (proposal && (!origin || origin.updated !== proposal.updated || origin.bud !== proposal.bud || origin.mode !== 3))
		return ui.toast("This plan changed. Review the latest assignments before starting.");
	const crew = ids.map((id) => t.profiles.find((p) => p.id === id));
	if (!project) return ui.toast("Choose a project first.");
	if (!task.trim() || task.length > 6000) return ui.toast("Enter a request of up to 6,000 characters.");
	if (!ids.length || ids.length > 4 || crew.some((p) => !p)) return ui.toast("Pick one to four Buds.");
	const lead = crew.find((p) => p?.role === "Team lead"),
		check = crew.find((p) => p !== lead && /qa|verif|review/i.test(String(p?.role)));
	const first = lead ? sid(lead) : ids[0];
	Object.assign(review, {
		proposal: origin,
		plan: false,
		ids,
		task,
		project,
		revision: t.revision,
		pictures: pictures || [],
		fromHome: pictures !== undefined,
		focus: focus || crew.map((p) => (crew.length > 1 ? String(p?.role || "") : "")),
		lead: first,
		verifier: check ? sid(check) : ids.find((id) => id !== first),
		auto: !!lead && !!check && ids.length > 2 && task.length <= 4000,
		isolated: (separate ?? ids.length > 1) && !session.projects.find((p) => p.id === project)?.noGit,
	});
	ui.showOverlay("review");
}
export function started(result: { threads: string[]; warning?: string }) {
	if (result.warning) ui.toast(result.warning);
	const [thread] = result.threads;
	if (thread) {
		const item = history().find((j) => j.thread === thread || j.group === thread);
		go("room/" + thread, item ? label(item).split("\n")[0] : "Conversation", true);
	}
}
export function sendButton(label: string, submit: () => unknown, disabled = false) {
	return (
		<ui.pressable
			label={label}
			tooltip={label}
			disabled={disabled}
			onClick={submit}
			style={{
				width: 34,
				height: 34,
				borderRadius: "full",
				backgroundColor: disabled ? "text3" : "accent",
				opacity: disabled ? 0.4 : 1,
				alignItems: "center",
				justifyContent: "center",
				hover: { opacity: 0.85 },
				active: { opacity: 0.7 },
			}}
		>
			<ui.box style={{ transform: "rotate(-90deg)" }}>
				<ui.icon icon="arrow-right" style={{ color: "accentText" }} />
			</ui.box>
		</ui.pressable>
	);
}
export function home(t: Team, compact: boolean) {
	const lead = leadOf(t),
		all = t.profiles;
	if (draft.ids.some((id) => !all.some((p) => p.id === id))) draft.ids = [];
	const others = all.filter((p) => p !== lead).slice(0, 4);
	others.splice(Math.floor(others.length / 2), 0, lead);
	const tagged = mentions(draft.task, all);
	const recipients = (tags: string[]) => (tags.length ? [...new Set([...draft.ids, ...tags])] : draft.ids.length ? draft.ids : [sid(lead)]);
	const picked = recipients(tagged);
	const canBranch = session.projects.some((p) => p.id === session.project && !p.noGit);
	const people = picked.map((id) => all.find((p) => sid(p) === id)!);
	const toggle = (p: Profile) => {
		const id = sid(p);
		if (tagged.includes(id)) return ui.toast("Remove @" + p.name + " from the request to unmention this Bud.");
		const explicit = tagged.length ? draft.ids : picked;
		if (picked.includes(id)) {
			const remaining = explicit.filter((v) => v !== id);
			// Removing the last added teammate restores the implicit lead. A later
			// @mention must not silently add the lead as a second recipient.
			draft.ids = !tagged.length && remaining.length === 1 && remaining[0] === sid(lead) ? [] : remaining;
		} else if (picked.length < 4) draft.ids = [...explicit, id];
		else ui.toast("Choose up to four Buds.");
	};
	const submit = () => {
		if (session.pending || !draft.task.trim()) return;
		prepare(t, recipients(mentions(draft.task, all)), draft.task, {
			project: session.project,
			separate: chosen.checkout,
			pictures: draft.pictures,
		});
	};
	const token = /(?:^|\s)@([^@\s]*)$/u.exec(draft.task);
	const suggestions =
		token && !all.some((p) => p.name.toLowerCase() === token[1].toLowerCase())
			? all.filter((p) => p.name.toLowerCase().startsWith(token[1].toLowerCase())).slice(0, 5)
			: [];
	const complete = (p: Profile) => {
		draft.completion++;
		draft.task = draft.task.slice(0, draft.task.lastIndexOf("@")) + "@" + p.name + " ";
	};
	return page(
		<>
			<ui.column
				align="center"
				gap="s3"
				style={{ paddingTop: compact ? 8 : 72, paddingBottom: 18, media: [{ maxWidth: 620, style: { paddingTop: 8 } }] }}
			>
				<ui.row align="end" justify="center" gap="s1" wrap>
					{others.map((p, i) => (
						<ui.pressable
							key={sid(p)}
							label={"Select " + p.name}
							role="checkbox"
							checked={picked.includes(sid(p))}
							style={{
								borderRadius: 18,
								backgroundColor: (draft.ids.length || tagged.length) && picked.includes(sid(p)) ? "hover" : "transparent",
								hover: { backgroundColor: "hover" },
							}}
							tooltip={p.name + " · " + p.role}
							onClick={() => toggle(p)}
						>
							{avatar(
								p,
								p === lead ? (compact ? 68 : 132) : compact ? 49 : 100,
								tagged.includes(sid(p)) ? 1 : picked.includes(sid(p)) && (draft.ids.length || draft.task.trim()) ? 12 : 0,
								true,
								i < others.indexOf(lead) ? 1 : -1,
							)}
						</ui.pressable>
					))}
				</ui.row>
				<ui.text
					weight={650}
					style={{ fontSize: compact ? 22 : 26, letterSpacing: "-.025em", media: [{ maxWidth: 500, style: { fontSize: 21 } }] }}
				>
					What should we work on?
				</ui.text>
				<ui.text tone="muted" style={{ fontSize: 15 }}>
					{people.length > 1
						? people.length + " Buds selected. Review their assignments before they start."
						: people[0] !== lead
							? "Send this request to " + people[0].name + " or add a teammate."
							: all.length > 1
								? lead.name + " can split up the work and bring it together."
								: "Send a task to " + lead.name + " or add a teammate to work together."}
				</ui.text>
			</ui.column>
			<ui.column style={{ ...panel, padding: 14, paddingLeft: 17, borderRadius: 19, boxShadow: "0 4px 16px #00000009" }}>
				{strip(draft.pictures, (i) => (draft.pictures = draft.pictures.filter((_, n) => n !== i)))}
				<ui.field
					multiline
					key={"request-" + draft.completion}
					autoFocus={draft.completion > 0}
					keys={suggestions.length ? ["Enter", "Tab"] : ["Enter"]}
					onKeyDown={() => (suggestions.length ? complete(suggestions[0]) : submit())}
					onSubmit={(v) => {
						draft.task = v;
						suggestions.length ? complete(suggestions[0]) : submit();
					}}
					placeholder="Ask for anything, or @mention a teammate…"
					value={draft.task}
					onChange={(v) => {
						draft.task = v;
					}}
					style={{ minHeight: 63, fontSize: 15, maxHeight: 176, boxShadow: "none", borderWidth: 0, backgroundColor: "transparent" }}
				/>
				{suggestions.length ? (
					<ui.row gap="s1" wrap>
						{suggestions.map((p, i) => (
							<ui.button key={sid(p)} size="sm" kind="soft" onClick={() => complete(p)}>
								{"@" + p.name + (i === 0 ? "   ⇥" : "")}
							</ui.button>
						))}
					</ui.row>
				) : null}
				<ui.row gap="s2" align="center" wrap>
					{people.map((p) => (
						<ui.pressable
							key={sid(p)}
							label={
								tagged.includes(sid(p))
									? "Mentioned " + p.name
									: picked.length === 1 && p === lead
										? "Team lead " + p.name
										: "Remove " + p.name
							}
							onClick={() => {
								if (!tagged.includes(sid(p)) && picked.length === 1 && p === lead) go("bud/" + sid(p), p.name);
								else toggle(p);
							}}
							style={{ backgroundColor: "hover", borderRadius: "full", padding: 4, paddingRight: 9 }}
						>
							<ui.row align="center" gap="s1">
								{avatar(p, 26, 0, false)}
								<ui.text size="small" weight={550}>
									{p.name}
								</ui.text>
								{tagged.includes(sid(p)) ? (
									<ui.icon icon="at" tone="muted" size="sm" />
								) : picked.length === 1 && p === lead ? (
									<ui.icon icon="chevron-right" size="sm" tone="muted" />
								) : (
									<ui.icon icon="x" tone="muted" size="sm" />
								)}
							</ui.row>
						</ui.pressable>
					))}
					{people.length < Math.min(4, all.length) ? (
						<ui.menu label="" tooltip="Add teammate" kind="ghost" icon="at">
							{all
								.filter((p) => !picked.includes(sid(p)))
								.map((p) => (
									<ui.item key={sid(p)} mark={portraitMark(p)} label={p.name} detail={String(p.role || "")} onClick={() => toggle(p)} />
								))}
						</ui.menu>
					) : null}
					{paperclip(draft, session.pending)}
					{canBranch ? (
						<ui.menu label="" tooltip="Worktree options" kind="ghost" icon="branch">
							<ui.item
								label="Automatic"
								detail="Separate worktrees for a group"
								checked={chosen.checkout === undefined}
								onClick={() => {
									chosen.checkout = undefined;
								}}
							/>
							<ui.item
								label="New worktree per Bud"
								checked={chosen.checkout === true}
								onClick={() => {
									chosen.checkout = true;
								}}
							/>
							<ui.item
								label="Current checkout"
								checked={chosen.checkout === false}
								onClick={() => {
									chosen.checkout = false;
								}}
							/>
						</ui.menu>
					) : null}
					<ui.spacer />
					{picked.length > 4 ? <ui.text tone="amber">Choose up to four Buds.</ui.text> : null}
					{sendButton("Review request", submit, !draft.task.trim() || session.pending || picked.length > 4)}
				</ui.row>
			</ui.column>
			{compact ? (
				<ui.row align="center" gap="s2">
					<ui.icon icon="folder" tone="muted" />
					{projectPicker()}
				</ui.row>
			) : null}
			<ui.column style={{ gap: 8, padding: 10 }}>
				<ui.row align="center">
					<ui.text tone="muted" size="small" weight={550}>
						Try a request
					</ui.text>
					<ui.spacer />
					<ui.button kind="ghost" size="sm" onClick={() => go("welcome")}>
						Get started
					</ui.button>
				</ui.row>
				{starters.map(([title, subtitle, task, ...roles]) =>
					entry(
						title,
						subtitle,
						() => {
							draft.ids = selectRoles(t, roles);
							draft.task = task;
						},
						"sparkle",
						all.find((p) => p.role === roles[0]) || lead,
					),
				)}
			</ui.column>
		</>,
		670,
	);
}
export function assignment(t: Team) {
	if (!review.ids.length || review.ids.some((id) => !t.profiles.some((p) => p.id === id)) || review.revision !== t.revision)
		return page(
			entry("Refresh assignments", "The team changed. Review the request again.", () => {
				ui.hideOverlay("review");
				go("new");
			}),
		);
	const team = review.ids.map((id) => t.profiles.find((p) => p.id === id)!);
	const project = session.projects.find((p) => p.id === review.project);
	const canPlan = review.fromHome && team.length === 1 && t.profiles.length > 1 && !review.pictures.length && review.task.length <= 4000;
	const plan = canPlan && review.plan;
	const assignments = team
		.map((p, i) => {
			const order = !review.auto ? 0 : sid(p) === review.lead ? 2 : sid(p) === review.verifier ? 1 : 0;
			return { p, i, order, limit: order ? 180 : 300 };
		})
		.sort((a, b) => a.order - b.order);
	const tooLong = !plan && assignments.find(({ i, limit }) => (review.focus[i] || "").trim().length > limit);
	const conflict = review.auto && review.lead === review.verifier;
	const specialists = assignments.filter((a) => !a.order).map((a) => a.p.name);
	const who = (id: string) => team.find((p) => sid(p) === id)?.name;
	const available = t.profiles.filter((p) => !review.ids.includes(sid(p)));
	const replaceAssignment = (i: number, replacement?: Profile) => {
		if (session.pending) return;
		const old = review.ids[i];
		const added = replacement ? sid(replacement) : "";
		if (replacement) {
			if (!old) {
				review.focus.push(String(replacement.role || ""));
				if (team.length === 1) review.isolated = !!project && !project.noGit;
			}
			review.ids[i] = added;
		} else {
			review.ids.splice(i, 1);
			review.focus.splice(i, 1);
		}
		if (review.lead === old) review.lead = added || review.ids.find((id) => id !== review.verifier) || review.ids[0];
		if (review.verifier === old || !review.ids.includes(review.verifier))
			review.verifier = added || review.ids.find((id) => id !== review.lead) || "";
		if (review.ids.length < 3) review.auto = false;
	};
	const begin = () =>
		run(async () => {
			if (read().revision !== review.revision) throw Error("Check assignments after the team changed.");
			const source = review.proposal;
			if (source && job(source.thread) !== source) throw Error("This plan changed. Review the latest assignments before starting.");
			const result: { threads: string[]; warning?: string } = plan
				? await propose(review.ids[0], review.project, review.task)
				: await dispatch({
						...review,
						ids: review.ids.slice(),
						focus: review.focus.slice(),
						lead: review.auto ? review.lead : undefined,
						verifier: review.auto ? review.verifier : undefined,
					});
			ui.hideOverlay("review");
			if (review.fromHome) {
				draft.ids = [];
				draft.task = "";
				draft.pictures = [];
				chosen.checkout = undefined;
			}
			// A successfully launched plan has already been reviewed. Don't
			// acknowledge a different reply that arrived while threads were starting.
			if (!result.warning && source?.planning && job(source.thread) === source) markReviewed(source.thread, true, [source]);
			review.proposal = undefined;
			review.ids = [];
			review.task = "";
			review.pictures = [];
			started(result);
		});
	return (
		<ui.column style={{ gap: 14, flexShrink: 1, minHeight: 0 }}>
			<ui.column
				style={{ paddingTop: 12, gap: 14, overflowY: "auto", flexShrink: 1, minHeight: 0, media: [{ maxWidth: 420, style: { gap: 8 } }] }}
			>
				<ui.text tone="muted">Check each assignment before starting work.</ui.text>
				<ui.box style={{ ...panel, backgroundColor: "hover", borderWidth: 0 }}>
					<ui.text>{review.task}</ui.text>
					{strip(review.pictures)}
					{review.pictures.length ? (
						<ui.text tone="muted" size="small">
							{review.auto
								? "Pictures go to the specialists. The verifier and lead receive text excerpts."
								: "Pictures go to all selected Buds."}
						</ui.text>
					) : null}
				</ui.box>
				{canPlan ? (
					<ui.column gap="s2">
						<ui.checkbox
							checked={plan}
							label={"Ask " + team[0].name + " to divide the work"}
							onChange={(v) => {
								review.plan = v;
							}}
						/>
						{plan ? (
							<ui.text tone="muted">
								{team[0].name + " will propose assignments in one planning thread. You can edit the plan before starting any work."}
							</ui.text>
						) : null}
					</ui.column>
				) : null}
				{!plan
					? assignments.map(({ p, i, order }) => (
							<ui.row align="center" gap="s3" key={sid(p)}>
								{avatar(p, 44, 0, false)}
								<ui.column style={{ width: "37%", minWidth: 0, media: [{ maxWidth: 415, style: { width: "32%" } }] }}>
									<ui.row align="center">
										<ui.text weight={600} maxLines={1} style={{ minWidth: 0, flexShrink: 1 }}>
											{p.name}
										</ui.text>
										{review.proposal && (available.length || team.length > 1) ? (
											<ui.menu label="" icon="chevron-down" tooltip={"Change assignment for " + p.name} kind="ghost">
												{available.map((q) => (
													<ui.item
														key={sid(q)}
														mark={portraitMark(q)}
														label={"Assign to " + q.name}
														detail={String(q.role || "")}
														onClick={() => replaceAssignment(i, q)}
													/>
												))}
												{team.length > 1 ? <ui.item label={"Remove " + p.name} icon="x" onClick={() => replaceAssignment(i)} /> : null}
											</ui.menu>
										) : null}
									</ui.row>
									<ui.text tone="muted" size="small" maxLines={2}>
										{[order === 2 ? "Recap" : order === 1 ? "Verification" : p.role, p.model || p.provider || "Project default"]
											.filter(Boolean)
											.join(" · ")}
									</ui.text>
								</ui.column>
								<ui.field
									placeholder={p.name + " focus (optional)"}
									grow={1}
									style={{ minWidth: 0, height: 40, backgroundColor: "hover", borderRadius: "control" }}
									value={review.focus[i]}
									onChange={(v) => {
										review.focus[i] = v;
									}}
								/>
							</ui.row>
						))
					: null}
				{review.proposal && team.length < 4 && available.length ? (
					<ui.menu icon="plus" kind="ghost" label="Add assignment">
						{available.map((q) => (
							<ui.item
								key={sid(q)}
								mark={portraitMark(q)}
								label={"Add " + q.name}
								detail={String(q.role || "")}
								onClick={() => replaceAssignment(team.length, q)}
							/>
						))}
					</ui.menu>
				) : null}
				{team.length >= 3 && review.task.length <= 4000 ? (
					<ui.column gap="s3" style={{ ...panel, backgroundColor: "hover", borderWidth: 0 }}>
						<ui.checkbox
							checked={review.auto}
							label="Verify and combine automatically"
							onChange={(v) => {
								review.auto = v;
							}}
						/>
						{review.auto ? (
							<>
								<ui.box
									style={{
										display: "grid",
										gridTemplateColumns: 2,
										gap: 12,
										media: [{ maxWidth: 310, style: { gridTemplateColumns: 1 } }],
									}}
								>
									{(["lead", "verifier"] as const).map((key) => {
										const title = key === "lead" ? "Team lead" : "Verifier";
										return (
											<ui.column key={key} gap="s2" style={{ minWidth: 0 }}>
												<ui.text size="small" weight={550}>
													{title}
												</ui.text>
												<ui.select
													label={title}
													kind="field"
													options={options(team)}
													value={review[key]}
													onChange={(v) => {
														review[key] = v;
													}}
												/>
											</ui.column>
										);
									})}
								</ui.box>
								{!conflict ? (
									<ui.text tone="muted">
										{specialists.join(" and ") +
											(specialists.length === 1 ? " starts first. " : " work in parallel. ") +
											who(review.verifier) +
											" verifies the replies. " +
											who(review.lead) +
											" writes the recap. Reply excerpts pass between their selected providers."}
									</ui.text>
								) : null}
							</>
						) : null}
					</ui.column>
				) : null}
			</ui.column>
			<ui.text tone="muted">
				{(project?.name || "Project") +
					" · " +
					(!plan && team.length === 1 && editsAllowed(team[0]) ? "Edits allowed" : "Ask first") +
					" · Each thread uses provider quota."}
			</ui.text>
			{!plan && !project?.noGit ? (
				<ui.checkbox
					label={review.auto ? "Separate specialist worktrees" : "New worktree per Bud"}
					checked={review.isolated}
					onChange={(v) => {
						review.isolated = v;
					}}
				/>
			) : null}
			{team.length > 1 && !review.isolated ? <ui.text tone="amber">Edits in a shared checkout can conflict.</ui.text> : null}
			{tooLong ? <ui.text tone="red">{"Shorten " + tooLong.p.name + "’s focus to " + tooLong.limit + " characters."}</ui.text> : null}
			{conflict ? <ui.text tone="red">Choose a different verifier and team lead.</ui.text> : null}
			{accentAction(
				plan ? "Create plan" : team.length === 1 ? "Start thread" : "Start " + team.length + " threads",
				begin,
				session.pending || !!tooLong || conflict,
			)}
		</ui.column>
	);
}
