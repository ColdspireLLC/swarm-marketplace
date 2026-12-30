// New Bud: give an area to a Bud. The character on its stage (shuffled
// among the looks, seen at rest, at work, needing you or done) beside the
// form: a persona to start from, its name and project, what it owns, how
// work reaches it, and what it may do. A phone stacks the stage over the
// form, with Create at the bottom.
import { ui, type Child } from "swarm";
import presets from "../presets.txt";
import { checkArea, checkName, checkRole, make, promote, USER } from "../bot/bots";
import { addWake } from "../bot/schedules";
import { bots } from "../bot/store";
import { grantHref, granted, type Optional } from "../bot/grants";
import { TEMPLATES, lookOf, profileFor, template } from "../bot/templates";
import { avatar } from "../avatar";
import { allLocked, openLookDraft, shuffleChanges } from "../customize";
import type { Profile } from "../team";
import { accentAction, card, go, goBud, line, projectOptions, run, session, type Mood } from "./parts";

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
	mood: Mood | "done";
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
		mood: "working",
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
	return { template: id, name: t && !taken ? t.name : "", role: t?.role ?? "", area: t?.area ?? "", look: t ? t.look : -1 };
}

/** What the form shows for key: the window's draft once the user changed it, else the defaults. */
function formOf(key: string, start: string): Form {
	if (draft.key === key) return draft;
	return {
		key,
		project: "",
		mood: "working",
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
	return f.look >= 0 ? { ...base, ...LOOKS[f.look]! } : base;
}

const MOODS: [Mood | "done", string][] = [
	["resting", "Sleeping"],
	["working", "Working"],
	["needs", "Needs you"],
	["done", "Done"],
];

function stage(f: Form, compact: boolean): Child {
	const p = profile(f);
	const size = compact ? 128 : 200;
	const pose = f.mood === "done" ? 3 : f.mood === "working" ? 5 : f.mood === "needs" ? 6 : 7;
	return (
		<ui.column
			style={{
				...(compact ? { height: 220 } : { width: 400, flexShrink: 0, alignSelf: "stretch" }),
				borderRadius: "panel",
				backgroundColor: "hover",
				alignItems: "center",
				justifyContent: "center",
				gap: 10,
				position: "relative",
				media: [{ maxWidth: 1000, style: compact ? {} : { width: 320 } }],
			}}
		>
			<ui.box style={{ width: size, height: size }}>{avatar(p, size, pose, true, 0, undefined, false)}</ui.box>
			{compact ? null : (
				<>
					<ui.text weight={600} style={{ fontSize: 22, letterSpacing: "-.01em", marginTop: 6 }}>
						{f.name || "Your Bud"}
					</ui.text>
					<ui.text tone="muted" style={line}>
						{f.role || "Give it a role"}
					</ui.text>
					<ui.segmented
						label="Preview"
						value={f.mood}
						options={MOODS.map(([v, l]) => ({ value: v, label: l }))}
						onChange={(v) => edit(f, { mood: v as Mood })}
						style={{ marginTop: 8 }}
					/>
				</>
			)}
			<ui.row
				gap="s2"
				style={
					compact
						? { position: "absolute", bottom: 10, right: 10 }
						: { position: "absolute", bottom: 16, left: 0, right: 0, justifyContent: "center" }
				}
			>
				<ui.button
					kind="secondary"
					icon="refresh"
					tooltip={compact ? "Shuffle" : undefined}
					disabled={allLocked(p)}
					onClick={() => {
						if (f.custom) {
							edit(f, { custom: { ...p, ...shuffleChanges(p) } });
							return;
						}
						let next = Math.floor(Math.random() * LOOKS.length);
						if (LOOKS[next]!.shape === p.shape) next = (next + 1) % LOOKS.length;
						edit(f, { look: next, custom: null });
					}}
				>
					{compact ? "" : "Shuffle"}
				</ui.button>
				<ui.button
					kind="secondary"
					icon="color-palette"
					onClick={() => openLookDraft(profile(f), f.name || "Your Bud", f.role, (look) => edit(f, { custom: look }))}
				>
					{compact ? "Customize" : "Customize look"}
				</ui.button>
			</ui.row>
		</ui.column>
	);
}

function personas(f: Form, compact: boolean): Child {
	return (
		<ui.column gap="s2">
			<ui.row gap="s2" align="center">
				<ui.text weight={550}>Start from</ui.text>
				<ui.text size="small" tone="muted">
					you can change everything
				</ui.text>
			</ui.row>
			<ui.box
				style={
					compact
						? { display: "flex", flexDirection: "row", gap: 8, overflowX: "auto", margin: "0 -16", padding: "0 16 2" }
						: {
								display: "grid",
								gridTemplateColumns: "repeat(3, 1fr)",
								gap: 8,
								media: [
									{ minWidth: 900, style: { gridTemplateColumns: "repeat(5, 1fr)" } },
									{ maxWidth: 560, style: { gridTemplateColumns: "repeat(2, 1fr)" } },
								],
							}
				}
			>
				{[
					...TEMPLATES.map((t) => ({ id: t.id, title: t.role, sub: t.blurb, p: lookOf(t) as Profile | undefined })),
					{ id: "own", title: "Your own", sub: "Start blank", p: undefined },
				].map((x) => {
					const on = f.template === x.id;
					return (
						<ui.pressable
							key={x.id}
							label={x.title}
							role="radio"
							checked={on}
							onClick={() =>
								edit(f, { ...persona(x.id), look: x.id === "own" ? Math.floor(Math.random() * LOOKS.length) : persona(x.id).look, custom: null })
							}
							style={{
								flexDirection: "column",
								alignItems: "center",
								justifyContent: "center",
								gap: 6,
								padding: "10 8",
								width: compact ? 96 : undefined,
								minHeight: compact ? 96 : 92,
								flexShrink: 0,
								borderRadius: "card",
								borderWidth: on ? 2 : 1,
								borderColor: on ? "text" : "border",
								hover: { backgroundColor: "hover" },
								transition: { duration: 120, colors: true },
							}}
						>
							{x.p ? <ui.box style={{ width: 36, height: 36 }}>{avatar(x.p, 36, 0, false)}</ui.box> : <ui.icon icon="plus" tone="muted" />}
							<ui.text weight={600} size="small" maxLines={2} style={{ maxWidth: "100%", textAlign: "center", lineHeight: 1.25 }} tooltip={x.sub}>
								{x.title}
							</ui.text>
						</ui.pressable>
					);
				})}
			</ui.box>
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

function create(f: Form, thread: string, compact: boolean) {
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
		goBud(b.id, b.name, true);
		ui.toast(`${b.name} is starting`);
	});
}

/** Opens the form for making a thread a Bud, named as the thread is: from its menu, the user's click. */
export function startPromote(thread: string, title: string) {
	Object.assign(draft, formOf(thread + "|", "own"), { name: title.trim().slice(0, 28) });
}

export function newBud(compact: boolean, start?: string, thread = ""): Child {
	const f = formOf(thread + "|" + (start ?? ""), start || (thread ? "own" : TEMPLATES[0]!.id));
	const set = (patch: Partial<Form>) => edit(f, patch);
	const project = f.project;
	// While Create runs, the Bud it's making is there before the page moves to it: not another of that name.
	const err = session.pending ? "" : nameError(f);
	const roleErr = problem(checkRole, f.role);
	const areaErr = problem(checkArea, f.area);
	const ready = !!f.name.trim() && !err && !roleErr && !areaErr && !session.pending;
	const field = (label: string, value: string, set: (v: string) => void, placeholder: string, extra?: Child) => (
		<ui.column gap="s2" style={compact ? { width: "100%" } : { flex: 1, minWidth: 0 }}>
			<ui.text weight={550}>{label}</ui.text>
			<ui.field value={value} placeholder={placeholder} onChange={set} style={{ width: "100%" }} />
			{extra}
		</ui.column>
	);
	const footer = (
		<ui.row gap="s2" align="center" wrap style={{ borderTop: compact ? undefined : "1px solid divider", paddingTop: compact ? 0 : 16, marginRight: compact ? 0 : 16 }}>
			<ui.spacer />
			{compact ? null : (
				<>
					<ui.button kind="ghost" onClick={() => go("team", "Team", true)}>
						Cancel
					</ui.button>
					{accentAction("Create " + (f.name.trim() || "Bud"), () => create(f, thread, false), !ready)}
				</>
			)}
		</ui.row>
	);
	const form = (
		<ui.column gap={compact ? "s5" : "s5"} style={{ flex: 1, minWidth: 0 }}>
			{compact ? null : (
				<ui.column gap="s1">
					<ui.text weight={600} style={{ fontSize: 22, letterSpacing: "-.015em" }}>
						{thread ? "Make this thread a Bud" : "Give an area to a Bud"}
					</ui.text>
					<ui.text tone="muted" style={{ lineHeight: 1.5 }}>
						{thread
							? "Its conversation, folder and threads stay. From now on it keeps an area: it runs its own crew, remembers how you like things, and asks only when it needs you."
							: "It keeps that area from now on: runs its own crew, remembers how you like things, and asks only when it needs you."}
					</ui.text>
				</ui.column>
			)}
			{personas(f, compact)}
			<ui.row gap="s4" wrap={compact} style={compact ? { flexDirection: "column", alignItems: "stretch" } : { alignItems: "flex-start" }}>
				{field(
					"Name",
					f.name,
					(v) => set({ name: v }),
					"Juniper",
					err ? (
						<ui.text size="small" tone="red">
							{err}
						</ui.text>
					) : null,
				)}
				{field(
					"Role",
					f.role,
					(v) => set({ role: v }),
					"Onboarding",
					roleErr ? (
						<ui.text size="small" tone="red">
							{roleErr}
						</ui.text>
					) : null,
				)}
			</ui.row>
			{thread ? null : (
				<ui.column gap="s2">
					<ui.text weight={550}>Project</ui.text>
					<ui.select
						label="Project"
						kind="field"
						value={project}
						options={projectOptions()}
						onChange={(v) => set({ project: v })}
					/>
				</ui.column>
			)}
			<ui.column gap="s2">
				<ui.text weight={550}>What it owns</ui.text>
				<ui.field
					multiline
					value={f.area}
					placeholder="Everything about… Keep it… Tell me when…"
					onChange={(v) => set({ area: v })}
					style={{ height: compact ? 120 : 76 }}
				/>
				{areaErr ? (
					<ui.text size="small" tone="red">
						{areaErr}
					</ui.text>
				) : null}
			</ui.column>

			{thread ? null : (
				<ui.column gap="s2">
					<ui.row gap="s2" align="center">
						<ui.text weight={550}>Works as</ui.text>
						<ui.text size="small" tone="muted">
							its agent, and what it may do without asking
						</ui.text>
					</ui.row>
					<ui.row gap="s2" align="center" wrap>
						<ui.agentPicker
							provider={f.provider}
							value={f.model}
							effort={f.effort}
							onChange={(v) => set({ provider: v.provider, model: v.model ?? "", effort: v.effort ?? "" })}
						/>
						<ui.modePicker provider={f.provider} value={f.approval} onChange={(v) => set({ approval: v })} />
					</ui.row>
				</ui.column>
			)}
			<ui.column gap="s2">
				<ui.row gap="s2" align="center">
					<ui.text weight={550}>Ways in</ui.text>
					<ui.text size="small" tone="muted">
						how work reaches it
					</ui.text>
				</ui.row>
				<ui.box
					style={{
						display: "grid",
						gridTemplateColumns: compact ? "1fr" : "repeat(3, 1fr)",
						gap: 8,
						media: compact ? undefined : [{ maxWidth: 1100, style: { gridTemplateColumns: "1fr 1fr" } }],
					}}
				>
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
				</ui.box>
			</ui.column>
		</ui.column>
	);
	if (compact)
		return (
			<ui.column style={{ flex: 1, minHeight: 0 }}>
				<ui.column style={{ flex: 1, minHeight: 0, overflowY: "auto", padding: "8 16 20", gap: 20 }}>
					{stage(f, true)}
					{form}
				</ui.column>
				<ui.column style={{ padding: "12 16 16", borderTop: "1px solid divider" }}>
					{accentAction("Create " + (f.name.trim() || "Bud"), () => create(f, thread, true), !ready, undefined, true)}
				</ui.column>
			</ui.column>
		);
	return (
		<ui.row style={{ flex: 1, minHeight: 0, alignItems: "stretch", gap: 32, padding: "16 24 24 16" }}>
			{stage(f, false)}
			<ui.column style={{ flex: 1, minWidth: 0, minHeight: 0 }}>
				<ui.column style={{ flex: 1, minHeight: 0, overflowY: "auto", padding: "12 16 16 0" }}>{form}</ui.column>
				{footer}
			</ui.column>
		</ui.row>
	);
}
