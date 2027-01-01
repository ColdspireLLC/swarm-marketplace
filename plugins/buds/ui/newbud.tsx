// New Bud and thread promotion share a window-local draft with the appearance studio.
import { ui, type Child } from "swarm";
import presets from "../presets.txt";
import { checkArea, checkName, checkRole, make, promote, USER } from "../bot/bots";
import { addWake } from "../bot/schedules";
import { bots } from "../bot/store";
import { grantHref, granted, type Optional } from "../bot/grants";
import { TEMPLATES, profileFor, template } from "../bot/templates";
import { avatar } from "../avatar";
import { allLocked, openLookDraft, shuffleChanges } from "../customize";
import type { Profile } from "../team";
import { accentAction, card, go, openBud, projectOptions, run, session } from "./parts";

const LOOKS = JSON.parse(presets) as Profile[];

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
	return { template: id, name: t && !taken ? t.name : "", role: t?.role ?? "", area: t?.area ?? "", look: t ? t.look : 17 };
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
	const preset = presetsForCreation.find(([index]) => index === f.look);
	return preset ? { ...base, ...LOOKS[f.look]!, extra: preset[2], accent: preset[3] } : f.look >= 0 ? { ...base, ...LOOKS[f.look]! } : base;
}

// These indices are the same stable look IDs used by personas. A preset
// changes appearance alone, never the name or instructions being edited.
const presetsForCreation = [
	[17, "Ember", 0, "#cc5537"],
	[18, "Clover", 4, "#87cc66"],
	[21, "Skipper", 7, "#668eed"],
	[52, "Pixel", 0, "#63b69a"],
	[39, "Royal", 10, "#edb848"],
	[43, "Comet", 0, "#737cdd"],
] as const;

function stage(f: Form, compact: boolean, dialog: boolean): Child {
	const p = profile(f);
	const size = compact ? 86 : 104;
	return (
		<ui.column gap="s3" style={{ alignItems: "center" }}>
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
				style={{ width: size, height: size, position: "relative", borderRadius: "full", hover: { backgroundColor: "hover" } }}
			>
				{avatar(p, size, 0, true, 0, undefined, false)}
				<ui.box
					style={{
						position: "absolute",
						bottom: 1,
						right: 0,
						width: 30,
						height: 30,
						borderRadius: "full",
						backgroundColor: "accent",
						borderWidth: 2,
						borderColor: "raised",
						alignItems: "center",
						justifyContent: "center",
					}}
				>
					<ui.icon icon="pencil" size="sm" style={{ color: "accentText" }} />
				</ui.box>
			</ui.pressable>
			<ui.row gap="s2" align="center" style={{ justifyContent: "center", flexWrap: "wrap" }}>
				{presetsForCreation.map(([index, title, extra, accent]) => {
					const selected = f.look === index && !f.custom;
					const look = { ...LOOKS[index]!, extra, accent };
					const side = compact ? 40 : 48;
					return (
						<ui.pressable
							key={title}
							role="radio"
							label={title}
							tooltip={title}
							checked={selected}
							onClick={() => edit(f, { look: index, custom: null })}
							style={{
								width: side,
								height: side,
								borderRadius: "button",
								alignItems: "center",
								justifyContent: "center",
								backgroundColor: "hover",
								borderWidth: 2,
								borderColor: selected ? "accent" : "transparent",
								hover: { backgroundColor: "press" },
							}}
						>
							{avatar(look, side - 6, 0, false)}
						</ui.pressable>
					);
				})}
			</ui.row>
		</ui.column>
	);
}

function way(title: string, detail: string, checked: boolean, onChange: (v: boolean) => void, compact: boolean, grant?: Optional): Child {
	return (
		<ui.row align="center" gap="s3" style={{ ...card, padding: "10 12", gap: 10, minHeight: compact ? 56 : 52 }}>
			<ui.column grow={1} style={{ minWidth: 0 }}>
				<ui.text weight={550}>{title}</ui.text>
				<ui.text size="small" tone="muted" maxLines={3}>
					{detail}
				</ui.text>
				{grant ? <ui.link label="Grant…" size="sm" href={grantHref(grant)} style={{ alignSelf: "flex-start" }} /> : null}
			</ui.column>
			<ui.toggle tooltip={title} checked={checked} disabled={grant === "http"} onChange={onChange} />
		</ui.row>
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
		width: 448,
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
	const project = f.project;
	// While Create runs, the Bud it's making is there before the page moves to it: not another of that name.
	const err = session.pending ? "" : nameError(f);
	const roleErr = problem(checkRole, f.role);
	const areaErr = problem(checkArea, f.area);
	const ready = !!f.name.trim() && !err && !roleErr && !areaErr && !session.pending;

	const advanced = f.advanced || !!areaErr;
	const content = (
		<ui.column gap="s4" style={{ width: "100%" }}>
			{compact ? null : (
				<ui.row align="center">
					<ui.text style={{ fontSize: 20 }} weight={600}>
						{thread ? "Make this thread a Bud" : "New Bud"}
					</ui.text>
					<ui.spacer />
					<ui.iconButton icon="x" label="Close New Bud" onClick={cancel} />
				</ui.row>
			)}
			{stage(f, compact, dialog)}
			<ui.column gap="s2">
				<ui.text weight={550}>Name</ui.text>
				<ui.field value={f.name} placeholder="Juniper" onChange={(name) => set({ name })} />
				{err ? (
					<ui.text size="small" tone="red">
						{err}
					</ui.text>
				) : null}
			</ui.column>
			<ui.column gap="s2">
				<ui.row align="center" gap="s2">
					<ui.text weight={550}>Role</ui.text>
					<ui.text tone="muted" size="small">
						Optional
					</ui.text>
				</ui.row>
				<ui.field value={f.role} placeholder="Onboarding" onChange={(role) => set({ role })} />
				{roleErr ? (
					<ui.text size="small" tone="red">
						{roleErr}
					</ui.text>
				) : null}
			</ui.column>
			{thread ? null : (
				<ui.column gap="s3">
					<ui.row align="center" gap="s2">
						<ui.icon icon="folder" tone="muted" />
						<ui.text>Project</ui.text>
						<ui.spacer />
						<ui.select
							label="Project"
							value={project}
							options={projectOptions()}
							onChange={(project) => set({ project })}
							style={{ maxWidth: "65%" }}
						/>
					</ui.row>
					<ui.row align="center" gap="s2" wrap>
						<ui.icon icon="shield" tone="muted" />
						<ui.text>Permissions</ui.text>
						<ui.spacer />
						<ui.modePicker provider={f.provider} value={f.approval} onChange={(approval) => set({ approval })} />
					</ui.row>
				</ui.column>
			)}
			<ui.row align="center">
				<ui.button kind="ghost" icon={advanced ? "chevron-down" : "chevron-right"} onClick={() => set({ advanced: !advanced })}>
					More options
				</ui.button>
				<ui.spacer />
				<ui.iconButton
					label="Shuffle"
					icon="refresh"
					disabled={allLocked(profile(f))}
					onClick={() => {
						const p = profile(f);
						set({ custom: { ...p, ...shuffleChanges(p) } });
					}}
				/>
			</ui.row>
			{advanced ? (
				<ui.column gap="s3">
					<ui.select
						label="Persona"
						kind="field"
						value={f.template}
						options={[{ value: "own", label: "Your own" }, ...TEMPLATES.map((t) => ({ value: t.id, label: t.role }))]}
						onChange={(id) => set({ ...persona(id), name: f.name || persona(id).name, look: f.look })}
					/>
					<ui.text weight={550}>What it owns</ui.text>
					<ui.field
						multiline
						value={f.area}
						placeholder="What should this Bud look after?"
						onChange={(area) => set({ area })}
						style={{ height: 84 }}
					/>
					{areaErr ? <ui.text tone="red">{areaErr}</ui.text> : null}
					{thread ? null : (
						<ui.agentPicker
							provider={f.provider}
							value={f.model}
							effort={f.effort}
							onChange={(v) => set({ provider: v.provider, model: v.model ?? "", effort: v.effort ?? "" })}
						/>
					)}
					{way(
						"Mentions",
						// In threads it needs mentions granted, which its page says once it's made.
						granted.mentions ? `@${f.name || "name"} in threads, Flux and Ember` : `@${f.name || "name"} in Flux and Ember`,
						f.outside,
						(v) => set({ outside: v }),
						compact,
					)}
					{way("Schedule", "Weekdays at 9:00, look over its area", f.wake, (v) => set({ wake: v }), compact)}
					{way(
						"Webhook",
						granted.http ? "POST to it from this computer" : "Needs Buds' HTTP permission",
						f.webhook && granted.http,
						(v) => set({ webhook: v }),
						compact,
						granted.http ? undefined : "http",
					)}
				</ui.column>
			) : (
				<ui.text tone="muted" size="small">
					{f.area || "Teach your Bud rules in chat and add a schedule later."}
				</ui.text>
			)}
			<ui.row align="center" gap="s2">
				<ui.spacer />
				{compact ? null : (
					<ui.button kind="ghost" onClick={cancel}>
						Cancel
					</ui.button>
				)}
				{accentAction("Create " + (f.name.trim() || "Bud"), () => create(f, thread, dialog), !ready, undefined, compact)}
			</ui.row>
		</ui.column>
	);
	if (dialog) return <ui.column style={{ padding: 22, overflowY: "auto", flexShrink: 1, minHeight: 0 }}>{content}</ui.column>;
	return (
		<ui.scroll style={{ flex: 1, minHeight: 0 }}>
			<ui.column style={{ alignItems: "center", padding: compact ? "8 16 24" : "24 16" }}>
				<ui.column
					style={
						compact ? { width: "100%" } : { ...card, backgroundColor: "raised", borderRadius: "panel", padding: 24, width: "100%", maxWidth: 446 }
					}
				>
					{content}
				</ui.column>
			</ui.column>
		</ui.scroll>
	);
}
