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
import { accentAction, go, labelled, openBud, page, projectOptions, row, rows, run, session } from "./parts";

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

/** Its face, pressed to open the studio, as its badge says; under it the cast, a look in one press, and a shuffle. A look changes what it looks like alone, never what's written. */
function stage(f: Form, compact: boolean, dialog: boolean): Child {
	const p = profile(f);
	const size = 112;
	const side = compact ? 38 : 42;
	return (
		<ui.column style={{ alignItems: "center", gap: 4 }}>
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
			<ui.row align="center" style={{ justifyContent: "center", gap: 2, flexWrap: "wrap" }}>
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
							checked: { backgroundColor: "selected", boxShadow: "inset 0 0 0 1px border" },
							transition: { colors: true, duration: 120 },
						}}
					>
						{avatar(presetLook(look), side, 0, false)}
					</ui.pressable>
				))}
				<ui.iconButton
					label="Shuffle"
					icon="shuffle"
					disabled={allLocked(p)}
					onClick={() => {
						const now = profile(f);
						edit(f, { custom: { ...now, ...shuffleChanges(now) } });
					}}
					style={{ width: side, height: side }}
				/>
			</ui.row>
		</ui.column>
	);
}
function way(title: string, detail: string, checked: boolean, onChange: (v: boolean) => void, compact: boolean, grant?: Optional): Child {
	return row({
		title,
		compact,
		detail: grant ? (
			<ui.column gap="s1">
				<ui.text size="small" tone="muted">
					{detail}
				</ui.text>
				<ui.link label="Grant…" size="sm" href={grantHref(grant)} style={{ alignSelf: "flex-start" }} />
			</ui.column>
		) : (
			detail
		),
		end: <ui.toggle tooltip={title} checked={checked} disabled={grant === "http"} onChange={onChange} />,
	});
}

/** The roles there are to start from, each with its name, what it owns, its rules and its look. */
function roles(f: Form): Child {
	return (
		<ui.menu label="Start from a role" kind="ghost" size="sm" style={{ marginRight: -8 }}>
			{TEMPLATES.map((t) => (
				<ui.item
					key={t.id}
					label={t.role}
					detail={t.blurb}
					mark={portraitMark(lookOf(t), 0)}
					checked={f.template === t.id}
					onClick={() => {
						const had = template(f.template);
						const next = persona(t.id);
						// What the user wrote stays; what the last role filled in goes with it.
						const mine = <K extends "name" | "area">(k: K) => (f[k].trim() && f[k] !== had?.[k] ? f[k] : next[k]);
						edit(f, { ...next, name: mine("name"), area: mine("area"), custom: f.custom });
					}}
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
		width: 480,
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
	const fields = [
		labelled(
			"Name",
			<ui.column gap="s2">
				<ui.field value={f.name} placeholder="Juniper" onChange={(name) => set({ name })} style={{ width: "100%" }} />
				{wrong(err)}
			</ui.column>,
		),
		labelled(
			"Role (optional)",
			<ui.column gap="s2">
				<ui.field value={f.role} placeholder="Onboarding" onChange={(role) => set({ role })} style={{ width: "100%" }} />
				{wrong(roleErr)}
			</ui.column>,
		),
	];
	const content = (
		<ui.column style={{ width: "100%", gap: 14 }}>
			{compact ? null : (
				<ui.column gap="s2">
					<ui.row align="center">
						<ui.text size="title" weight={600}>
							{thread ? "Make this thread a Bud" : "New Bud"}
						</ui.text>
						<ui.spacer />
						{roles(f)}
					</ui.row>
					<ui.text tone="muted">It owns an area of your work, and asks when it needs you.</ui.text>
				</ui.column>
			)}
			{stage(f, compact, dialog)}
			{compact ? <ui.row style={{ justifyContent: "center" }}>{roles(f)}</ui.row> : null}
			{compact ? (
				fields
			) : (
				<ui.row style={{ gap: 10, alignItems: "flex-start" }}>
					{fields.map((x, i) => (
						<ui.box key={String(i)} style={{ flex: 1, minWidth: 0 }}>
							{x}
						</ui.box>
					))}
				</ui.row>
			)}
			{labelled(
				"What it owns (optional)",
				<ui.column gap="s2">
					<ui.field
						multiline
						value={f.area}
						placeholder="What should it look after?"
						onChange={(area) => set({ area })}
						style={{ height: compact ? 96 : 72, width: "100%" }}
					/>
					{wrong(areaErr)}
				</ui.column>,
			)}
			{thread ? null : (
				// As the composer's foot has them: where, which agent, what it may do.
				<ui.row align="center" wrap style={{ gap: 4, margin: compact ? 0 : "-4 -6 0" }}>
					<ui.select
						label="Project"
						value={f.project}
						options={projectOptions()}
						onChange={(project) => set({ project })}
						style={{ maxWidth: 180 }}
					/>
					<ui.agentPicker
						provider={f.provider}
						value={f.model}
						effort={f.effort}
						onChange={(v) => set({ provider: v.provider, model: v.model ?? "", effort: v.effort ?? "" })}
					/>
					<ui.modePicker provider={f.provider} value={f.approval} onChange={(approval) => set({ approval })} />
				</ui.row>
			)}
			{f.advanced
				? rows(
						[
							way(
								"Mentions",
								// In threads it needs mentions granted, which its page says once it's made.
								granted.mentions ? `@${f.name || "name"} in threads, Flux and Ember` : `@${f.name || "name"} in Flux and Ember`,
								f.outside,
								(v) => set({ outside: v }),
								compact,
							),
							way("Schedule", "Weekdays at 9:00, look over its area", f.wake, (v) => set({ wake: v }), compact),
							way(
								"Webhook",
								granted.http ? "POST to it from this computer" : "Needs Buds' HTTP permission",
								f.webhook && granted.http,
								(v) => set({ webhook: v }),
								compact,
								granted.http ? undefined : "http",
							),
						],
						compact,
					)
				: null}
			<ui.row align="center" gap="s2">
				<ui.button
					kind="ghost"
					size="sm"
					icon={f.advanced ? "chevron-down" : "chevron-right"}
					onClick={() => set({ advanced: !f.advanced })}
					style={{ marginLeft: -8 }}
				>
					More options
				</ui.button>
				<ui.spacer />
				{compact ? null : (
					<ui.button kind="ghost" onClick={cancel} style={{ backgroundColor: "hover", color: "text", hover: { backgroundColor: "press" } }}>
						Cancel
					</ui.button>
				)}
				{compact ? null : accentAction("Create " + (f.name.trim() || "Bud"), () => create(f, thread, dialog), !ready)}
			</ui.row>
			{compact ? accentAction("Create " + (f.name.trim() || "Bud"), () => create(f, thread, dialog), !ready, undefined, true) : null}
		</ui.column>
	);
	if (dialog) return <ui.column style={{ padding: 16, overflowY: "auto", flexShrink: 1, minHeight: 0 }}>{content}</ui.column>;
	return page(content, compact);
}
