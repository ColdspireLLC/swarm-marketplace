// The form that makes a bot, or a bot of a thread you have: who it starts
// as (a persona of the templates, or one of its own), its name, role and
// avatar, its project and agent, and what it's for, its first message.
// Who it is and how it works it's told by itself; what it's for, it
// writes into its rules.
import { ui, type Child } from "swarm";
import { describe, generate, tint, type Avatar } from "./avatar";
import { BotError, make, promote, USER } from "./bots";
import { openDraftLook, readyLook } from "./look";
import { SIZES } from "./render";
import { BotAvatar, columnStyle, faint, line, NAV, phone, projectNames, soft, title, top, wash } from "./parts";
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

export const draft = ui.store<Draft>(blank());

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

function section(name: string, ...children: Child[]): Child {
	return (
		<ui.box key={name || "first"} style={{ gap: 14, paddingTop: name ? 20 : 0, borderTop: name ? "1px solid divider" : undefined }}>
			{name ? <ui.text style={{ fontWeight: 600 }}>{name}</ui.text> : null}
			{children}
		</ui.box>
	);
}

/** A persona to start from, as a card that's chosen or not: its avatar, name and role. */
function persona(id: string, name: string, role: string, avatar: Avatar): Child {
	const on = draft.template === id;
	return (
		<ui.pressable
			key={id || "blank"}
			label={`${name}, ${role}`}
			checked={on}
			onClick={() => pick(id)}
			style={{ position: "relative", alignItems: "center", gap: 6, padding: "14 6 12 6", borderRadius: 14, flexBasis: "30%", flexGrow: 1, minWidth: 96, backgroundColor: on ? wash(tint(avatar), 26) : "field", hover: { backgroundColor: on ? wash(tint(avatar), 26) : wash(tint(avatar), 8) }, transition: { duration: 140, colors: true } }}>
			<BotAvatar avatar={avatar} size={SIZES.pick} mood={on ? "working" : "idle"} />
			<ui.box style={{ alignItems: "center", gap: 1, alignSelf: "stretch" }}>
				<ui.text style={{ fontWeight: 500, ...line, textAlign: "center" }}>{name}</ui.text>
				<ui.text style={{ ...faint, ...line, textAlign: "center" }}>{role}</ui.text>
			</ui.box>
		</ui.pressable>
	);
}

/** Its look: the character, what it is, and the studio to change it in (or a shuffle). */
function lookCard(): Child {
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
	return (
		<ui.box key="look" style={{ flexDirection: "row", gap: 14, alignItems: "center", padding: "10 14 10 10", borderRadius: 18, backgroundColor: wash(tint(d.avatar), 12), transition: { duration: 220, colors: true } }}>
			<ui.pressable label="Customize its look" tooltip="Customize" onClick={customize} style={{ borderRadius: 14, padding: 4, hover: { opacity: 0.9 } }}>
				<BotAvatar avatar={d.avatar} size={SIZES.card} hold="form" />
			</ui.pressable>
			<ui.box style={{ flexGrow: 1, flexShrink: 1, minWidth: 0, gap: 2 }}>
				<ui.text style={{ fontWeight: 600, ...line }}>{d.name.trim() || "Your bot"}</ui.text>
				<ui.text style={{ ...soft, whiteSpace: "normal" }}>{describe(d.avatar)}</ui.text>
			</ui.box>
			<ui.box style={{ flexDirection: phone.on ? "column" : "row", gap: 6, flexShrink: 0 }}>
				<ui.iconButton icon="dice" label="Shuffle its look" onClick={() => ((d.avatar = generate(d.name || "bot", Math.floor(Math.random() * 1e9))), (d.styled = true))} />
				<ui.button kind="secondary" size="sm" icon="wand" onClick={customize}>
					Customize
				</ui.button>
			</ui.box>
		</ui.box>
	);
}

export function Form(): Child {
	const d = draft;
	const promoting = !!d.thread;
	const close = () => ui.navTo(NAV, "", { replace: true });
	const projects = [...projectNames].map(([value, label]) => ({ value, label }));
	const t = template(d.template);
	const sentence = promoting
		? `${d.threadTitle || "The thread"} becomes ${d.name || "a bot"}: its conversation stays, the threads it started become its crew, and it's told what it's for.`
		: `${d.name || "The bot"} starts in a thread of its own, in its own worktree${projectNames.size > 1 && projectNames.get(d.project) ? ` of ${projectNames.get(d.project)}` : ""}, and is told what it's for.`;
	return (
		<ui.box style={{ flexGrow: 1, minHeight: 0 }}>
			{phone.on ? null : (
				<ui.box dragWindow style={{ ...top, justifyContent: "flex-end" }}>
					<ui.iconButton icon="x" label="Close" onClick={close} />
				</ui.box>
			)}
			<ui.scroll style={{ flexGrow: 1 }}>
				<ui.box style={{ ...columnStyle(), gap: 20, paddingBottom: 32, paddingTop: phone.on ? 12 : 0 }}>
					{phone.on ? null : <ui.text style={title}>{promoting ? "Make it a bot" : "New bot"}</ui.text>}
					{section(
						"",
						labelled(
							"Start from",
							<ui.box key="personas" style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
								{persona("", "Your own", "Blank", d.template ? generate(d.name) : d.avatar)}
								{TEMPLATES.map((x) => persona(x.id, x.name, x.role, x.avatar))}
							</ui.box>,
							t ? t.blurb : "A bot of your own: tell it what it's for.",
						),
					)}
					{section(
						"Identity",
						<ui.box key="who" style={{ flexDirection: phone.on ? "column" : "row", gap: 10 }}>
							<ui.box style={phone.on ? {} : { flexGrow: 1, flexBasis: 0 }}>{labelled("Name", <ui.field key="name" value={d.name} placeholder="Atlas, Scout, Nova…" autoFocus onChange={rename} />)}</ui.box>
							<ui.box style={phone.on ? {} : { flexGrow: 1.4, flexBasis: 0 }}>{labelled("Role", <ui.field key="role" value={d.role} placeholder="Keeps the apps healthy" onChange={(v) => (d.role = v)} />)}</ui.box>
						</ui.box>,
						lookCard(),
					)}
					{section(
						"Work",
						!promoting && projects.length > 1 ? labelled("Project", <ui.select key="project" value={d.project} options={projects} onChange={(v) => (d.project = v)} />) : null,
						labelled(
							"What it's for",
							<ui.field key="purpose" multiline value={d.purpose} placeholder="Own the iOS and Android apps: triage crash reports, fix what's clear, and keep me posted on releases." onChange={(v) => (d.purpose = v)} style={{ minHeight: 96 }} />,
							"Its first message. It writes this into its rules and plans from it; tell it more as you go.",
						),
						promoting ? null : (
							<ui.box key="agent" style={{ gap: 6 }}>
								<ui.box style={{ flexDirection: "row", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
									<ui.agentPicker provider={d.provider} value={d.model} effort={d.effort} onChange={(v) => ((d.provider = v.provider), (d.model = v.model), (d.effort = v.effort ?? ""))} />
									<ui.modePicker provider={d.provider} value={d.approval} onChange={(v) => (d.approval = v)} />
								</ui.box>
								<ui.text style={{ ...faint, whiteSpace: "normal" }}>Its crew start with its agent, and may do no more without asking than it may.</ui.text>
							</ui.box>
						),
					)}
				</ui.box>
			</ui.scroll>
			<ui.box style={{ borderTop: "1px solid divider", flexShrink: 0 }}>
				<ui.box style={{ ...columnStyle(), flexDirection: phone.on ? "column" : "row", gap: phone.on ? 10 : 12, alignItems: phone.on ? "stretch" : "center", paddingTop: 12, paddingBottom: 12 }}>
					<ui.box style={{ flexDirection: "row", gap: 10, alignItems: "center", flexGrow: 1, flexShrink: 1, minWidth: 0 }}>
						<BotAvatar avatar={d.avatar} size={SIZES.chip} />
						{d.error ? <ui.text style={{ fontSize: "small", color: "red", flexShrink: 1 }}>{d.error}</ui.text> : <ui.text style={{ ...soft, flexShrink: 1 }}>{sentence}</ui.text>}
					</ui.box>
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
