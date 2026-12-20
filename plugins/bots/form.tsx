// The form that makes a bot, or a bot of a thread you have, in one column
// that fits a laptop's screen: its look on a stage, the personas to start
// from under it, its name and role, what it's for (its first message), and
// where and how it works: its project, agent and permission.
// Who it is and how it works it's told by itself; what it's for, it
// writes into its rules.
import { ui, type Child, type IconName, type Style } from "swarm";
import { describe, generate, tint, type Avatar } from "./avatar";
import { BotError, make, promote, USER } from "./bots";
import { openDraftLook, readyLook } from "./look";
import { BotAvatar, columnStyle, faint, NAV, phone, projectNames, soft, stageWash, top, wash } from "./parts";
import { TEMPLATES, template } from "./templates";

interface Draft {
	template: string;
	name: string;
	role: string;
	avatar: Avatar;
	/** Whether the user chose its avatar: until then a blank bot's follows its name. */
	styled: boolean;
	project: string;
	provider: string;
	model: string;
	effort: string;
	approval: string;
	purpose: string;
	/** The thread it makes a bot of, with its title; none for a new one. */
	thread: string;
	threadTitle: string;
	error: string;
	saving: boolean;
}

const blank = (): Draft => ({ template: "", name: "", role: "", avatar: generate(""), styled: false, project: [...projectNames.keys()][0] ?? "", provider: "", model: "", effort: "", approval: "auto", purpose: "", thread: "", threadTitle: "", error: "", saving: false });

/** The form as it's filled: each window's own (window), so one open on a desktop isn't on the phone. */
export const draft = ui.store<Draft>(blank(), { window: true });

/** Opens the form: anew, from a template, or to make a bot of a thread. */
export function openForm(o: { template?: string; thread?: { id: string; title: string; project: string } } = {}) {
	Object.assign(draft, blank());
	if (o.template) pick(o.template);
	if (o.thread) Object.assign(draft, { thread: o.thread.id, threadTitle: o.thread.title, project: o.thread.project, name: draft.name || o.thread.title.slice(0, 40) });
	ui.navTo(NAV, "new", { title: o.thread ? "Make it a bot" : "New bot" });
}

/** The thread a bot is made of, once it's read: its name and project. */
export function fillThread(t: { id: string; title: string; project: string }) {
	if (draft.thread !== t.id) return;
	Object.assign(draft, { threadTitle: t.title, project: t.project, name: draft.name || t.title.slice(0, 40) });
}

function pick(id: string) {
	const t = template(id);
	const was = template(draft.template);
	draft.template = t?.id ?? "";
	// What the user typed stays; what the last template filled in follows the new one.
	if (!draft.name || draft.name === was?.name) draft.name = t?.name ?? "";
	if (!draft.role || draft.role === was?.role) draft.role = t?.role ?? "";
	if (!draft.purpose || draft.purpose === was?.purpose) draft.purpose = t?.purpose ?? "";
	if (!draft.styled) draft.avatar = t ? { ...t.avatar } : generate(draft.name);
}

function rename(v: string) {
	draft.name = v;
	// A blank bot's avatar is its name's own until the user styles it.
	if (!draft.styled && !draft.template) draft.avatar = generate(v);
}

async function submit() {
	if (draft.saving) return;
	draft.saving = true;
	try {
		const spec = { name: draft.name, role: draft.role, avatar: draft.avatar, project: draft.project || undefined, provider: draft.provider, model: draft.model, effort: draft.effort, approval: draft.approval, template: draft.template || undefined, purpose: draft.purpose };
		const b = draft.thread ? await promote(draft.thread, spec, USER) : await make(spec, USER);
		draft.error = "";
		ui.navTo(NAV, "b/" + b.id, { title: b.name, replace: true });
		ui.toast(draft.thread ? `${b.name} is a bot now` : `Made ${b.name}`);
	} catch (e) {
		draft.error = e instanceof BotError ? e.message : String(e);
	}
	draft.saving = false;
}

function labelled(label: string, children: Child, hint?: string): Child {
	return (
		<ui.box style={{ gap: 6 }}>
			<ui.text style={{ fontSize: "small", fontWeight: 500, color: "text2" }}>{label}</ui.text>
			{children}
			{hint ? <ui.text style={{ fontSize: "small", color: "text3" }}>{hint}</ui.text> : null}
		</ui.box>
	);
}

/** A persona to start from: its avatar, named on hover, ringed in its colour while chosen. */
function persona(id: string, name: string, role: string, avatar: Avatar): Child {
	const on = draft.template === id;
	const hex = tint(avatar);
	const side = phone.on ? 40 : 34;
	return (
		<ui.pressable
			key={id || "blank"}
			label={`${name}, ${role}`}
			tooltip={`${name} · ${role}`}
			role="radio"
			checked={on}
			onClick={() => pick(id)}
			style={{ width: side + 6, height: side + 6, borderRadius: side, alignItems: "center", justifyContent: "center", border: on ? `2px solid ${hex}` as Style["border"] : "2px solid transparent", hover: { backgroundColor: "hover" }, transition: { duration: 140, colors: true } }}>
			<ui.box style={{ width: side, height: side, borderRadius: side, backgroundColor: wash(hex, 20), alignItems: "center", justifyContent: "center", overflow: "hidden" }}>
				<BotAvatar avatar={avatar} size={side - 4} still bare />
			</ui.box>
		</ui.pressable>
	);
}

/** Its look on a stage of its colour: the character, what it is, and the studio to change it in (or a shuffle). */
function stage(): Child {
	const d = draft;
	const customize = () =>
		openDraftLook({ name: d.name, role: d.role, avatar: d.avatar }, (o) => {
			if (o.name !== d.name) d.name = o.name;
			d.role = o.role;
			d.avatar = o.avatar;
			d.styled = true;
		});
	// Its studio opens from here: its picture there made ahead.
	readyLook(d.avatar);
	const hex = tint(d.avatar);
	const h = phone.on ? 168 : 188;
	const size = phone.on ? 128 : 148;
	return (
		<ui.box key="stage" style={{ height: h, borderRadius: 20, backgroundImage: stageWash(hex), position: "relative", overflow: "hidden", transition: { duration: 220, colors: true } }}>
			<ui.box style={{ position: "absolute", left: "50%", marginLeft: -Math.round(size * 0.36), top: h - size - 22 + Math.round(size * 0.9), width: Math.round(size * 0.72), height: 12, borderRadius: 12, backgroundColor: "rgba(0,0,0,0.12)" }} />
			<ui.pressable label="Customize its look" onClick={customize} style={{ position: "absolute", left: "50%", marginLeft: -size / 2, top: h - size - 22, width: size, height: size }}>
				<BotAvatar avatar={d.avatar} size={size} hold="form" bare />
			</ui.pressable>
			<ui.box style={{ position: "absolute", left: 12, bottom: 12, flexDirection: "row", gap: 6 }}>
				<ui.button kind="secondary" size="sm" icon="wand" onClick={customize}>
					Customize
				</ui.button>
				<ui.iconButton icon="dice" label="Shuffle its look" tooltip="Shuffle its look" onClick={() => ((d.avatar = generate(d.name || "bot", Math.floor(Math.random() * 1e9))), (d.styled = true))} style={{ width: 28, height: 28, borderRadius: 14, backgroundColor: "raised", border: "1px solid border" }} />
			</ui.box>
			{phone.on ? null : <ui.text style={{ position: "absolute", right: 14, bottom: 18, maxWidth: 220, fontSize: "small", color: "text2", textAlign: "right" }}>{describe(d.avatar)}</ui.text>}
		</ui.box>
	);
}

/** A line of the card that says where it works and how: its icon, its name, its control. */
function setting(icon: IconName, name: string, control: Child, divided: boolean): Child {
	return (
		<ui.box key={name} style={{ flexDirection: "row", gap: 10, alignItems: "center", minHeight: 44, padding: "4 10 4 14", borderTop: divided ? "1px solid divider" : undefined }}>
			<ui.icon icon={icon} style={{ width: 14, height: 14, color: "text2", flexShrink: 0 }} />
			<ui.text style={{ color: "text2", width: phone.on ? 88 : 96, flexShrink: 0 }}>{name}</ui.text>
			<ui.box style={{ flexDirection: "row", flexGrow: 1, flexShrink: 1, minWidth: 0, justifyContent: "flex-end" }}>{control}</ui.box>
		</ui.box>
	);
}

export function Form(): Child {
	const d = draft;
	const promoting = !!d.thread;
	const close = () => ui.navTo(NAV, "", { replace: true });
	const projects = [...projectNames].map(([value, label]) => ({ value, label }));
	const sentence = promoting
		? `${d.threadTitle || "The thread"} becomes ${d.name || "a bot"}: its conversation stays, the threads it started become its crew, and it's told what it's for.`
		: `${d.name || "The bot"} starts in a thread of its own, in its own worktree${projectNames.size > 1 && projectNames.get(d.project) ? ` of ${projectNames.get(d.project)}` : ""}, and is told what it's for.`;
	const rows: Child[] = [];
	if (!promoting && projects.length > 1) rows.push(setting("folder", "Project", <ui.select key="project" value={d.project} options={projects} onChange={(v) => (d.project = v)} />, rows.length > 0));
	if (!promoting) {
		rows.push(setting("robot", "Agent", <ui.agentPicker key="agent" provider={d.provider} value={d.model} effort={d.effort} onChange={(v) => ((d.provider = v.provider), (d.model = v.model), (d.effort = v.effort ?? ""))} />, rows.length > 0));
		rows.push(setting("hand", "Permission", <ui.modePicker key="mode" provider={d.provider} value={d.approval} onChange={(v) => (d.approval = v)} />, rows.length > 0));
	}
	return (
		<ui.box style={{ flexGrow: 1, minHeight: 0 }}>
			{phone.on ? null : (
				<ui.box dragWindow style={top}>
					<ui.link label="Bots" size="sm" onClick={close} />
					<ui.icon icon="chevron-right" style={{ width: 12, height: 12, color: "text3" }} />
					<ui.text style={{ fontSize: "small", fontWeight: 500 }}>{promoting ? "Make it a bot" : "New bot"}</ui.text>
					<ui.spacer />
					<ui.iconButton icon="x" label="Close" onClick={close} />
				</ui.box>
			)}
			<ui.scroll style={{ flexGrow: 1 }}>
				<ui.box style={{ ...(phone.on ? columnStyle() : { width: "100%", maxWidth: 640, alignSelf: "center", paddingLeft: 20, paddingRight: 20 }), gap: 16, paddingBottom: 24, paddingTop: phone.on ? 12 : 4 }}>
					{stage()}
					<ui.box style={{ flexDirection: "row", gap: phone.on ? 6 : 8, alignItems: "center", flexWrap: "wrap" }}>
						<ui.text style={{ ...faint, marginRight: 4 }}>Start from</ui.text>
						{TEMPLATES.map((x) => persona(x.id, x.name, x.role, x.avatar))}
						<ui.pressable key="blank" label="Your own, blank" tooltip="Your own · Blank" role="radio" checked={!d.template} onClick={() => pick("")} style={{ width: (phone.on ? 40 : 34) + 6, height: (phone.on ? 40 : 34) + 6, borderRadius: 40, alignItems: "center", justifyContent: "center", border: !d.template ? "2px solid borderStrong" : "2px solid transparent", hover: { backgroundColor: "hover" } }}>
							<ui.box style={{ width: phone.on ? 40 : 34, height: phone.on ? 40 : 34, borderRadius: 40, border: "1.5px solid borderStrong", alignItems: "center", justifyContent: "center" }}>
								<ui.icon icon="plus" style={{ width: 14, height: 14, color: "text2" }} />
							</ui.box>
						</ui.pressable>
					</ui.box>
					<ui.box key="who" style={{ flexDirection: phone.on ? "column" : "row", gap: 12 }}>
						<ui.box style={phone.on ? {} : { flexGrow: 1, flexBasis: 0 }}>{labelled("Name", <ui.field key="name" value={d.name} placeholder="Atlas, Scout, Nova…" autoFocus onChange={rename} />)}</ui.box>
						<ui.box style={phone.on ? {} : { flexGrow: 1, flexBasis: 0 }}>{labelled("Role", <ui.field key="role" value={d.role} placeholder="Keeps the apps healthy" onChange={(v) => (d.role = v)} />)}</ui.box>
					</ui.box>
					{labelled(
						"What it's for",
						<ui.field key="purpose" multiline value={d.purpose} placeholder="Own the iOS and Android apps: triage crash reports, fix what's clear, and keep me posted on releases." onChange={(v) => (d.purpose = v)} style={{ minHeight: 84 }} />,
						"Its first message. It writes this into its rules and plans from it; tell it more as you go.",
					)}
					{rows.length ? (
						<ui.box key="settings" style={{ gap: 6 }}>
							<ui.box style={{ borderRadius: 12, border: "1px solid border" }}>{rows}</ui.box>
							<ui.text style={{ ...faint, whiteSpace: "normal" }}>Its crew start with its agent, and may do no more without asking than it may.</ui.text>
						</ui.box>
					) : null}
				</ui.box>
			</ui.scroll>
			<ui.box style={{ ...(phone.on ? columnStyle() : { width: "100%", maxWidth: 640, alignSelf: "center", paddingLeft: 20, paddingRight: 20 }), flexShrink: 0 }}>
				<ui.box style={{ flexDirection: phone.on ? "column" : "row", gap: phone.on ? 10 : 12, alignItems: phone.on ? "stretch" : "center", paddingTop: 12, paddingBottom: 12, borderTop: "1px solid divider" }}>
					{d.error ? <ui.text style={{ fontSize: "small", color: "red", flexShrink: 1, flexGrow: 1 }}>{d.error}</ui.text> : <ui.text style={{ ...soft, flexShrink: 1, flexGrow: 1 }}>{sentence}</ui.text>}
					<ui.box style={{ flexDirection: "row", gap: 8 }}>
						<ui.button kind={phone.on ? "secondary" : "ghost"} size={phone.on ? "md" : "sm"} onClick={close} style={phone.on ? { flex: 1 } : undefined}>
							Cancel
						</ui.button>
						<ui.button kind="primary" size={phone.on ? "md" : "sm"} disabled={d.saving || !d.name.trim()} onClick={() => submit()} style={phone.on ? { flex: 1 } : undefined}>
							{promoting ? "Make it a bot" : `Make ${d.name.trim() || "it"}`}
						</ui.button>
					</ui.box>
				</ui.box>
			</ui.box>
		</ui.box>
	);
}
