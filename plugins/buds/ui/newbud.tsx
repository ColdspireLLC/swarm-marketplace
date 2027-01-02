// New Bud and thread promotion share a window-local draft with the appearance studio.
import { ui, type Child } from "swarm";
import { checkArea, checkName, checkRole, make, promote, USER } from "../bot/bots";
import { addWake } from "../bot/schedules";
import { bots } from "../bot/store";
import { grantHref, granted, type Optional } from "../bot/grants";
import { CAST, TEMPLATES, presetLook, lookOf, profileFor, template } from "../bot/templates";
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
	advanced: boolean;
	/** Its role and what it owns are open to write, under the role's row. */
	writing: boolean;
	outside: boolean;
	webhook: boolean;
	wake: boolean;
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
		advanced: false,
		writing: false,
		outside: true,
		webhook: false,
		wake: false,
		provider: "",
		model: "",
		effort: "",
		approval: "ask",
		custom: null,
	},
	{ window: true },
);

/** A persona's fields: its name (unless a Bud has it already), role, what it owns and its look. */
function persona(id: string): Pick<Form, "template" | "name" | "role" | "area" | "look"> {
	const t = template(id);
	const taken = t && [...bots.values()].some((b) => b.name.toLowerCase() === t.name.toLowerCase());
	return { template: id, name: t && !taken ? t.name : "", role: t?.role ?? "", area: t?.area ?? "", look: t ? t.look : CAST[0]!.look };
}

/** What the form shows for key: the window's draft once the user changed it, else the defaults. */
function formOf(key: string, start: string): Form {
	if (draft.key === key) return draft;
	return {
		key,
		project: "",
		advanced: false,
		writing: false,
		outside: true,
		webhook: false,
		wake: false,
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
	const base = profileFor(f.name || t?.name || "Bud", f.role, t);
	if (f.custom) return { ...f.custom, name: base.name, role: base.role };
	return f.look >= 0 ? { ...base, ...presetLook(f.look) } : base;
}

/** Its face, pressed to open the studio, as its badge says. */
function face(f: Form, dialog: boolean): Child {
	const p = profile(f);
	const size = 116;
	return (
		<ui.pressable
			label="Customize look"
			tooltip="Customize look"
			onClick={() => {
				if (dialog) {
					modal.studio = true;
					ui.hideOverlay("new-bud");
				}
				openLookDraft(p, f.name || "Your Bud", f.role, (look) => edit(f, { custom: look }));
			}}
			style={{ width: size, height: size, position: "relative", borderRadius: "full", hover: { opacity: 0.9 } }}
		>
			{avatar(p, size, 0, true, 0, undefined, false)}
			<ui.box
				style={{
					position: "absolute",
					bottom: 10,
					right: 8,
					width: 26,
					height: 26,
					borderRadius: "full",
					backgroundColor: "raised",
					boxShadow: "0 0 0 1px border, 0 1px 3px rgba(0,0,0,0.12)",
					alignItems: "center",
					justifyContent: "center",
				}}
			>
				<ui.icon icon="pencil" size="sm" tone="muted" />
			</ui.box>
		</ui.pressable>
	);
}

/** The cast, a look in one press, and a shuffle. A look changes what it looks like alone, never what's written. */
function cast(f: Form, compact: boolean): Child {
	const side = compact ? 44 : 40;
	return (
		<ui.row align="center" style={{ justifyContent: "center", gap: 2 }}>
			{CAST.map(({ look, name }) => (
				<ui.pressable
					key={name}
					role="radio"
					label={name}
					tooltip={name}
					checked={f.look === look && !f.custom}
					onClick={() => edit(f, { look, custom: null })}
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
			<ui.iconButton
				label="Shuffle"
				icon="shuffle"
				disabled={allLocked(profile(f))}
				onClick={() => {
					const now = profile(f);
					edit(f, { custom: { ...now, ...shuffleChanges(now) } });
				}}
				style={{ width: side, height: side }}
			/>
		</ui.row>
	);
}

/** One thing it's made with: its name, and what it's set to at the end. */
function line(title: string, control: Child, compact: boolean, detail?: Child): Child {
	return (
		<ui.row key={title} align="center" gap="s4" style={{ minHeight: compact ? 50 : 40, padding: detail ? "8 0" : 0, borderTop: "1px solid divider" }}>
			<ui.column grow={1} style={{ minWidth: 0, flexShrink: 1, gap: 1 }}>
				<ui.text size={compact ? "prose" : undefined}>{title}</ui.text>
				{detail}
			</ui.column>
			{control}
		</ui.row>
	);
}

function way(title: string, detail: string, checked: boolean, onChange: (v: boolean) => void, compact: boolean, grant?: Optional): Child {
	return line(
		title,
		<ui.toggle tooltip={title} checked={checked} disabled={grant === "http"} onChange={onChange} />,
		compact,
		<>
			<ui.text size="small" tone="muted">
				{detail}
			</ui.text>
			{grant ? <ui.link label="Grant…" size="sm" href={grantHref(grant)} style={{ alignSelf: "flex-start" }} /> : null}
		</>,
	);
}

/** What the role's row says, and the menu of the roles to start from: each brings its name, what it owns, its rules and its look. */
function roles(f: Form, compact: boolean): Child {
	const start = (id: string) => {
		const had = template(f.template);
		const next = persona(id);
		// What the user wrote stays; what the last role filled in goes with it.
		const mine = <K extends "name" | "area">(k: K) => (f[k].trim() && f[k] !== had?.[k] ? f[k] : next[k]);
		edit(f, { ...next, name: mine("name"), area: mine("area"), custom: f.custom });
	};
	return (
		<ui.menu
			label={f.role.trim() ? `Role: ${f.role}` : "Choose a role"}
			kind="ghost"
			style={{ height: 24, gap: 4, padding: "0 8", borderRadius: "button", backgroundColor: compact ? "hover" : undefined }}
		>
			<ui.text size="caption" weight={500} tone="muted">
				{f.role.trim() || "Choose a role"}
			</ui.text>
			{/* The way its menu opens, as the pickers under it: up, in a dialog. */}
			<ui.icon icon="chevron-down" tone="faint" style={{ width: 11, height: 11, transform: compact ? undefined : "rotate(180deg)" }} />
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
			name: f.name,
			role: f.role,
			project,
			area: f.area,
			template: template(f.template)?.id,
			profile: profile(f),
			provider: f.provider || undefined,
			model: f.model || undefined,
			effort: f.effort || undefined,
			approval: f.approval,
			webhook: f.webhook && granted.http,
			outside: f.outside,
		};
		const b = thread ? await promote(thread, spec, USER) : await make(spec, USER);
		if (f.wake)
			addWake(
				b,
				{
					days: "Weekdays",
					at: "09:00",
					task: "Look over what you own: what changed since yesterday, what's open, and what needs me. Plan the day in your notes.",
				},
				USER,
			);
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
		width: 420,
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
	const ready = !!f.name.trim() && !err && !roleErr && !areaErr && !session.pending;

	const wrong = (text: string) =>
		text ? (
			<ui.text size="small" tone="red">
				{text}
			</ui.text>
		) : null;
	// A picker's words end at the rows' edge, its own padding past it; a phone's have a fill, which ends there itself.
	const flush = (control: Child): Child => <ui.box style={{ marginRight: compact ? 0 : -8, flexShrink: 0, maxWidth: "70%" }}>{control}</ui.box>;
	// A role too long is open to fix, wherever it came from.
	const writing = f.writing || !!roleErr || !!areaErr;
	const label = "Create " + (f.name.trim() || "Bud");
	const content = (
		<ui.column style={{ width: "100%" }}>
			{compact ? null : (
				<ui.row align="center">
					<ui.text weight={600}>{thread ? "Make this thread a Bud" : "New Bud"}</ui.text>
					<ui.spacer />
					<ui.iconButton icon="x" label="Close New Bud" onClick={cancel} style={{ marginRight: -6 }} />
				</ui.row>
			)}
			{/* Who it is comes first: its face, and its name typed right under it. */}
			<ui.column style={{ alignItems: "center", gap: 2, padding: compact ? "4 0 18" : "0 0 16" }}>
				{face(f, dialog)}
				<ui.field
					value={f.name}
					placeholder="Name your Bud"
					autoFocus={!compact}
					onChange={(name) => set({ name })}
					onSubmit={() => (ready ? create(f, thread, dialog) : undefined)}
					style={{
						width: "100%",
						height: 36,
						padding: 0,
						fontSize: "display",
						fontWeight: f.name ? 600 : 500,
						textAlign: "center",
						backgroundColor: "transparent",
						border: "none",
						boxShadow: "none",
					}}
				/>
				{wrong(err)}
				<ui.box style={{ height: 6 }} />
				{cast(f, compact)}
			</ui.column>
			{line("Role", flush(roles(f, compact)), compact)}
			{writing ? (
				<ui.column style={{ gap: 8, paddingBottom: 12, animation: { name: "fadeIn", duration: 120 } }}>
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
						line(
							"Project",
							flush(
								<ui.select
									label="Project"
									value={f.project}
									options={projectOptions()}
									onChange={(project) => set({ project })}
									style={{ maxWidth: 220 }}
								/>,
							),
							compact,
						),
						line(
							"Model",
							flush(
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
							flush(<ui.modePicker provider={f.provider} value={f.approval} onChange={(approval) => set({ approval })} />),
							compact,
						),
					]}
			{f.advanced
				? [
						way(
							"Mentions",
							// In threads it needs mentions granted, which its page says once it's made.
							granted.mentions ? `@${f.name || "name"} in threads, Flux and Ember` : `@${f.name || "name"} in Flux and Ember`,
							f.outside,
							(v) => set({ outside: v }),
							compact,
						),
						way("Schedule", "Weekdays at 09:00, look over its area", f.wake, (v) => set({ wake: v }), compact),
						way(
							"Webhook",
							granted.http ? "POST to it from this computer" : "Needs Buds' HTTP permission",
							f.webhook && granted.http,
							(v) => set({ webhook: v }),
							compact,
							granted.http ? undefined : "http",
						),
					]
				: null}
		</ui.column>
	);
	const foot = (
		<>
			<ui.row align="center" gap="s2" style={{ paddingTop: 12, borderTop: "1px solid divider" }}>
				<ui.button kind="ghost" size="sm" onClick={() => set({ advanced: !f.advanced })} style={{ marginLeft: -8 }}>
					{f.advanced ? "Fewer options" : "More options"}
				</ui.button>
				<ui.spacer />
				{compact ? null : accentAction(label, () => create(f, thread, dialog), !ready)}
			</ui.row>
			{compact ? <ui.box style={{ paddingTop: 12 }}>{accentAction(label, () => create(f, thread, dialog), !ready, undefined, true)}</ui.box> : null}
		</>
	);
	// However much is open over it, Create stays in sight.
	if (dialog)
		return (
			<ui.column style={{ flexShrink: 1, minHeight: 0 }}>
				<ui.column style={{ padding: "16 16 0", overflowY: "auto", flexShrink: 1, minHeight: 0 }}>{content}</ui.column>
				<ui.column style={{ padding: "0 16 16", flexShrink: 0 }}>{foot}</ui.column>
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
