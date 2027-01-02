// New Bud and thread promotion share a window-local draft with the appearance studio.
import { ui, type Child, type IconName, type Style } from "swarm";
import { APPROVAL_NAMES, checkArea, checkName, checkRole, make, promote, USER } from "../bot/bots";
import { bots } from "../bot/store";
import { CAST, TEMPLATES, presetLook, lookOf, profileFor, template } from "../bot/templates";
import { modelName } from "../bot/text";
import { avatar, portraitMark } from "../avatar";
import { allLocked, openLookDraft, shuffleChanges } from "../customize";
import type { Profile } from "../team";
import { accentAction, go, openBud, page, projectOptions, run, session } from "./parts";

// The form a window is filling: its own, written only by what the user
// does. Until the first change, what it shows is the persona's (or the
// thread's) defaults, worked out as it renders; key says whose they are.
type Form = {
	key: string;
	template: string;
	name: string;
	role: string;
	project: string;
	area: string;
	look: number;
	/** The look is the user's pick: a role chosen after leaves it. */
	picked: boolean;
	/** Its looks are open to pick, under its face. */
	looks: boolean;
	/** Its role and what it owns are open to write, under the role's row. */
	writing: boolean;
	provider: string;
	model: string;
	effort: string;
	approval: string;
	/** Its look as the studio made it, over the persona's or the shuffled one; null until then. */
	custom: Profile | null;
};
const draft = ui.store<Form>(
	{
		key: "",
		template: "",
		name: "",
		role: "",
		project: "",
		area: "",
		look: -1,
		looks: false,
		picked: false,
		writing: false,
		provider: "",
		model: "",
		effort: "",
		approval: "ask",
		custom: null,
	},
	{ window: true },
);

/** The name a Bud has if the user gives it none, shown where they'd type it: one no Bud has. */
const NAMES = ["Juniper", "Hazel", "Basil", "Clover", "Poppy", "Sage", "Olive", "Nori", "Wren", "Moss", "Cleo", "Otto"];
const named = (name: string) => [...bots.values()].some((b) => b.name.toLowerCase() === name.toLowerCase());
const suggested = () => NAMES.find((n) => !named(n)) ?? "";
/** The name it will have: theirs, else its role's where no Bud has that, else one of ours. */
const nameOf = (f: Form) => f.name.trim() || defaultName(f.template);
function defaultName(id: string): string {
	const t = template(id);
	return t && !named(t.name) ? t.name : suggested();
}

/** A persona's fields: its role, what it owns and its look; its name is the form's where the user gives none (nameOf). */
function persona(id: string): Pick<Form, "template" | "name" | "role" | "area" | "look"> {
	const t = template(id);
	return {
		template: id,
		name: "",
		role: t?.role ?? "",
		area: t?.area ?? "",
		look: t ? t.look : CAST[0]!.look,
	};
}

/** What the form shows for key: the window's draft once the user changed it, else the defaults. */
function formOf(key: string, start: string): Form {
	if (draft.key === key) return draft;
	return {
		key,
		project: "",
		looks: false,
		picked: false,
		writing: false,
		provider: "",
		model: "",
		effort: "",
		approval: "ask",
		custom: null,
		...persona(start),
	};
}

/** Changes the form: the defaults written first, the first time. */
function edit(f: Form, patch: Partial<Form>) {
	if (draft.key !== f.key) Object.assign(draft, f);
	Object.assign(draft, patch);
}

function profile(f: Form): Profile {
	const t = template(f.template);
	const name = nameOf(f);
	// On its look alone: laid over another's, it would keep what that one wears.
	return f.custom ? { ...f.custom, name, role: f.role } : profileFor(name, f.role, t, f.look >= 0 ? f.look : undefined);
}

/** Its face, on a tile of its colour; pressed, as its badge says, it opens the looks to pick from under it. */
function face(f: Form): Child {
	const p = profile(f);
	const size = 76;
	const color = typeof p.color === "string" && /^#[0-9a-f]{6}$/i.test(p.color) ? (p.color as `#${string}`) : "#888888";
	return (
		<ui.pressable
			role="disclosure"
			label="Change its look"
			tooltip="Change its look"
			checked={f.looks}
			onClick={() => edit(f, { looks: !f.looks })}
			style={{
				width: size,
				height: size,
				position: "relative",
				alignItems: "center",
				justifyContent: "center",
				borderRadius: "card",
				backgroundColor: `color-mix(in srgb, ${color} 22%, transparent)`,
				hover: { backgroundColor: `color-mix(in srgb, ${color} 32%, transparent)` },
				transition: { colors: true, duration: 160 },
			}}
		>
			{avatar(p, 74, 0, true, 0, undefined, false)}
			<ui.box
				style={{
					position: "absolute",
					bottom: -5,
					right: -5,
					width: 20,
					height: 20,
					borderRadius: "full",
					backgroundColor: "raised",
					boxShadow: "0 0 0 1px border",
					alignItems: "center",
					justifyContent: "center",
				}}
			>
				<ui.icon icon="pencil" tone="muted" style={{ width: 11, height: 11 }} />
			</ui.box>
		</ui.pressable>
	);
}

/** Its looks: the cast, one in a press, a shuffle, and the studio for one of the user's own. A look changes what it looks like alone, never what's written. */
function looks(f: Form, compact: boolean, dialog: boolean): Child {
	const side = compact ? 42 : 36;
	const locked = allLocked(profile(f));
	const shuffle = () => {
		const now = profile(f);
		edit(f, { custom: { ...now, ...shuffleChanges(now) } });
	};
	const customize = () => {
		if (dialog) {
			modal.studio = true;
			ui.hideOverlay("new-bud");
		}
		openLookDraft(profile(f), nameOf(f), f.role, (look) => edit(f, { custom: look }));
	};
	const row = (
		<ui.row align="center" style={{ justifyContent: "center", gap: 2, paddingTop: 12, animation: { name: "fadeIn", duration: 120 } }}>
			{CAST.map(({ look, name }) => (
				<ui.pressable
					key={name}
					role="radio"
					label={name}
					tooltip={name}
					checked={f.look === look && !f.custom}
					onClick={() => edit(f, { look, custom: null, picked: true })}
					style={{
						width: side,
						height: side,
						borderRadius: "button",
						alignItems: "center",
						justifyContent: "center",
						hover: { backgroundColor: "hover" },
						checked: { backgroundColor: "selected" },
						transition: { colors: true, duration: 120 },
					}}
				>
					{avatar(presetLook(look), side - 2, 0, false)}
				</ui.pressable>
			))}
			{compact ? null : (
				<>
					<ui.iconButton label="Shuffle" icon="shuffle" disabled={locked} onClick={shuffle} style={{ width: side, height: side }} />
					<ui.iconButton label="Customize look" icon="sliders" onClick={customize} style={{ width: side, height: side }} />
				</>
			)}
		</ui.row>
	);
	if (!compact) return row;
	// A phone's six have the width to themselves: with the two after them, they ran past its edges.
	return (
		<>
			{row}
			<ui.row align="center" gap="s2" style={{ justifyContent: "center", paddingTop: 6 }}>
				<ui.button kind="ghost" size="sm" icon="shuffle" disabled={locked} onClick={shuffle}>
					Shuffle
				</ui.button>
				<ui.button kind="ghost" size="sm" icon="sliders" onClick={customize}>
					Customize look
				</ui.button>
			</ui.row>
		</>
	);
}

/** What a row is set to, quiet at its end: an icon, the words, and a small chevron. */
function value(text: string, icon?: IconName, more?: string, tone: "muted" | "amber" = "muted"): Child {
	return (
		<>
			{icon ? <ui.icon icon={icon} tone={tone} style={{ width: 13, height: 13, flexShrink: 0 }} /> : null}
			<ui.text tone={tone} maxLines={1} style={{ minWidth: 0, flexShrink: 1 }}>
				{text}
			</ui.text>
			{more ? (
				<ui.text tone="faint" style={{ flexShrink: 0 }}>
					{more}
				</ui.text>
			) : null}
			<ui.icon icon="chevron-down" tone="faint" style={{ width: 9, height: 9, flexShrink: 0 }} />
		</>
	);
}
/** What each permission is drawn with in Swarm's own picker. */
const APPROVAL_ICONS: { [k: string]: IconName } = { ask: "hand", edits: "pencil", auto: "wand", all: "zap" };
const VALUE: Style = { height: 28, gap: 6, padding: 0, backgroundColor: "transparent", minWidth: 0 };

/** One thing it's made with: its name, and what it's set to at the end; a line between two. */
function line(title: string, control: Child, compact: boolean, first = false): Child {
	return (
		<ui.row key={title} align="center" gap="s5" style={{ height: compact ? 48 : 40, borderTop: first ? undefined : "1px solid divider" }}>
			<ui.text weight={500} size={compact ? "prose" : undefined} style={{ flex: 1 }}>
				{title}
			</ui.text>
			<ui.row style={{ maxWidth: "72%", minWidth: 0, flexShrink: 0 }}>{control}</ui.row>
		</ui.row>
	);
}

/**
 * One of Swarm's own pickers under a value of the form's: the picker takes
 * the press and opens its menu there, and the row reads as the others do.
 */
function picked(shown: Child, picker: Child): Child {
	return (
		<ui.row align="center" style={{ ...VALUE, position: "relative" }}>
			{shown}
			<ui.box style={{ position: "absolute", top: 0, right: 0, bottom: 0, alignItems: "flex-end", justifyContent: "center", opacity: 0 }}>
				{picker}
			</ui.box>
		</ui.row>
	);
}

/** The menu of the roles to start from: each brings its name, what it owns, its rules and its look. */
function roles(f: Form): Child {
	const start = (id: string) => {
		const had = template(f.template);
		const next = persona(id);
		// What the user wrote stays; what the last role filled in goes with it.
		const area = f.area.trim() && f.area !== had?.area ? f.area : next.area;
		edit(f, { ...next, name: f.name, area, look: f.picked ? f.look : next.look, custom: f.custom });
	};
	return (
		<ui.menu label={f.role.trim() ? `Role: ${f.role}` : "Choose a role"} kind="ghost" style={VALUE}>
			{value(f.role.trim() || "No role")}
			{TEMPLATES.map((t) => (
				<ui.item
					key={t.id}
					label={t.role}
					detail={t.blurb}
					mark={portraitMark(lookOf(t), 0)}
					checked={f.template === t.id}
					onClick={() => start(t.id)}
				/>
			))}
			<ui.separator />
			<ui.item label={f.role.trim() || f.area.trim() ? "Edit role…" : "Write your own…"} icon="pencil" onClick={() => edit(f, { writing: true })} />
		</ui.menu>
	);
}

function projects(f: Form): Child {
	const all = projectOptions();
	return (
		<ui.menu
			label={"Project: " + (all.find((o) => o.value === f.project)?.label ?? "No project")}
			kind="ghost"
			style={VALUE}
			search={all.length > 9 ? "Find a project" : undefined}
		>
			{value(all.find((o) => o.value === f.project)?.label ?? "No project", "folder")}
			{all.map((o) => (
				<ui.item
					key={o.value || "none"}
					label={o.label}
					icon="folder"
					checked={o.value === f.project}
					onClick={() => edit(f, { project: o.value })}
				/>
			))}
		</ui.menu>
	);
}

/** Why check refuses text, "" while it takes it: what's typed past a limit stays, and says so, rather than being cut. */
function problem(check: (text: string) => unknown, text: string): string {
	try {
		check(text);
		return "";
	} catch (e) {
		return e instanceof Error ? e.message : "";
	}
}

function nameError(f: Form): string {
	return f.name.trim() ? problem(checkName, f.name) : "";
}

function create(f: Form, thread: string, dialog: boolean) {
	return run(async () => {
		const project = f.project;
		const spec = {
			name: nameOf(f),
			role: f.role,
			project,
			area: f.area,
			template: template(f.template)?.id,
			profile: profile(f),
			provider: f.provider || undefined,
			model: f.model || undefined,
			effort: f.effort || undefined,
			approval: f.approval,
		};
		const b = thread ? await promote(thread, spec, USER) : await make(spec, USER);
		draft.key = "";
		if (dialog) ui.hideOverlay("new-bud");
		openBud(b);
		ui.toast(`${b.name} is starting`);
	});
}

/** Opens the form for making a thread a Bud, named as the thread is: from its menu, the user's click. */
export function startPromote(thread: string, title: string) {
	Object.assign(draft, formOf(thread + "|", "own"), { name: title.trim().slice(0, 28) });
}

const modal = ui.store({ start: "", studio: false }, { window: true });
export function openNew(compact: boolean, start = "") {
	if (compact) return go(start ? "new/" + start : "new", "New Bud");
	modal.start = start;
	ui.showOverlay("new-bud");
}
export function returnToDraft() {
	if (!modal.studio) return;
	modal.studio = false;
	ui.showOverlay("new-bud");
}
export function registerNew() {
	ui.overlay({
		id: "new-bud",
		title: "New Bud",
		width: 408,
		bare: true,
		onClose: () => {
			if (!modal.studio) draft.key = "";
		},
		render: () => newBud(false, modal.start, "", true),
	});
}
export function newBud(compact: boolean, start?: string, thread = "", dialog = false): Child {
	const cancel = () => {
		draft.key = "";
		if (dialog) ui.hideOverlay("new-bud");
		else go("team", "Team", true);
	};
	const f = formOf(thread + "|" + (start ?? ""), start || "own");
	const set = (patch: Partial<Form>) => edit(f, patch);
	// While Create runs, the Bud it's making is there before the page moves to it: not another of that name.
	const err = session.pending ? "" : nameError(f);
	const roleErr = problem(checkRole, f.role);
	const areaErr = problem(checkArea, f.area);
	const ready = !!nameOf(f) && !err && !roleErr && !areaErr && !session.pending;

	const wrong = (text: string) =>
		text ? (
			<ui.text size="small" tone="red">
				{text}
			</ui.text>
		) : null;
	// A role too long is open to fix, wherever it came from.
	const writing = f.writing || !!roleErr || !!areaErr;
	// None picked is the first agent installed here, which only Swarm knows.
	const agent = session.providers.find((p) => p.id === f.provider);
	const content = (
		<ui.column style={{ width: "100%" }}>
			{compact ? null : (
				<ui.row align="center">
					<ui.text weight={500}>{thread ? "Make this thread a Bud" : "New Bud"}</ui.text>
					<ui.spacer />
					<ui.iconButton icon="x" label="Close New Bud" onClick={cancel} style={{ marginRight: -7 }} />
				</ui.row>
			)}
			{/* Who it is comes first: its face, and its name typed right under it. */}
			<ui.column style={{ alignItems: "center", padding: compact ? "8 0 16" : "14 0 18" }}>
				{face(f)}
				{f.looks ? looks(f, compact, dialog) : null}
				<ui.field
					value={f.name}
					placeholder={defaultName(f.template) || "Name"}
					autoFocus={!compact}
					onChange={(name) => set({ name })}
					onSubmit={() => (ready ? create(f, thread, dialog) : undefined)}
					style={{
						width: "100%",
						height: 32,
						marginTop: 14,
						padding: 0,
						fontSize: "display",
						fontWeight: 400,
						textAlign: "center",
						backgroundColor: "transparent",
						border: "none",
						boxShadow: "none",
					}}
				/>
				{wrong(err)}
			</ui.column>
			{line("Role", roles(f), compact, true)}
			{writing ? (
				<ui.column style={{ gap: 8, paddingBottom: 14, animation: { name: "fadeIn", duration: 120 } }}>
					<ui.field value={f.role} placeholder="Its role, as Onboarding" onChange={(role) => set({ role })} style={{ width: "100%" }} />
					{wrong(roleErr)}
					<ui.field
						multiline
						value={f.area}
						placeholder="What should it look after?"
						onChange={(area) => set({ area })}
						style={{ height: compact ? 96 : 72, width: "100%" }}
					/>
					{wrong(areaErr)}
				</ui.column>
			) : null}
			{thread
				? null
				: [
						line("Project", projects(f), compact),
						line(
							"Model",
							picked(
								value(modelName(f.model) || agent?.name || "Default", "bot", f.effort ? f.effort.replace(/^./, (c) => c.toUpperCase()) : undefined),
								<ui.agentPicker
									provider={f.provider}
									value={f.model}
									effort={f.effort}
									onChange={(v) => set({ provider: v.provider, model: v.model ?? "", effort: v.effort ?? "" })}
								/>,
							),
							compact,
						),
						line(
							"Permissions",
							picked(
								value(
									APPROVAL_NAMES[f.approval] ?? "Ask before acting",
									APPROVAL_ICONS[f.approval] ?? "hand",
									undefined,
									f.approval === "all" ? "amber" : "muted",
								),
								<ui.modePicker provider={f.provider} value={f.approval} onChange={(approval) => set({ approval })} />,
							),
							compact,
						),
					]}
		</ui.column>
	);
	const foot = (
		<ui.row align="center" style={{ paddingTop: compact ? 20 : 22 }}>
			{compact ? null : <ui.spacer />}
			{accentAction("Create Bud", () => create(f, thread, dialog), !ready, undefined, compact)}
		</ui.row>
	);
	// However much is open over it, Create stays in sight.
	if (dialog)
		return (
			<ui.column style={{ flexShrink: 1, minHeight: 0 }}>
				<ui.column style={{ padding: "16 18 0", overflowY: "auto", flexShrink: 1, minHeight: 0 }}>{content}</ui.column>
				<ui.column style={{ padding: "0 18 16", flexShrink: 0 }}>{foot}</ui.column>
			</ui.column>
		);
	return page(
		<ui.column>
			{content}
			{foot}
		</ui.column>,
		compact,
	);
}
