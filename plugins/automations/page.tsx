// The Automations page, as Swarm's Pull requests page is laid out: the
// list in one island, the automation opened beside it while there's room
// (alone in a narrow window), and its form in that place. The list groups
// them by how they stand, a strip of each one's latest runs on its row,
// and offers ideas to start from. Paths: "" the list, "a/ID" one,
// "new" and "edit/ID" the form.
import { ui, type Child, type Style } from "swarm";
import { describeCron, formatDuration, nextCron, parseCron, stamp } from "./cron";
import { EditError, setEnabled } from "./edit";
import { draft, fill, Form, openForm } from "./form";
import { askAgent, IDEAS, type Idea } from "./ideas";
import { card, cardStyle, column, columnStyle, doing, empty, fact, faint, heading, insetLine, line, mark, NAV, phone, project, projectNames, relative, RUN, setPhone, upcoming, runMark, runTip, soft, state, STATE, strip, title, top, type State } from "./parts";
import { start } from "./runner";
import { activeRun, automations, remove, runs, type Automation, type Run } from "./store";

const USER = { user: true } as const;

const view = ui.store({ search: "", folded: {} as { [group: string]: boolean }, open: {} as { [run: number]: boolean }, deleting: "" });

const GROUPS: { name: string; states: State[] }[] = [
	{ name: "Needs a look", states: ["failing"] },
	{ name: "Active", states: ["running", "on"] },
	{ name: "Paused", states: ["paused"] },
	{ name: "Done", states: ["done"] },
];

const toggle = (a: Automation, on: boolean) => setEnabled(a, on, USER).catch((e) => ui.toast(e instanceof EditError ? e.message : String(e)));

function scheduleText(a: Automation): string {
	return a.cron ? describeCron(a.cron) : a.at ? `Once, ${stamp(a.at)}` : "Once";
}

function nextText(a: Automation): string {
	const s = state(a);
	if (s === "running") return "running now";
	if (s === "done") return a.at ? `ran ${relative(a.at)}` : "ran";
	if (!a.enabled) return "paused";
	return a.nextAt ? `next ${upcoming(a.nextAt)}` : "";
}

// The list.

/** Search shows once there are this many: over a few, it's only in the way. */
const SEARCH_FROM = 8;

function row(a: Automation, chosen: boolean, divided: boolean): Child {
	const s = state(a);
	const many = projectNames.size > 1;
	if (phone.on) return phoneRow(a, chosen, divided, s, many);
	return (
		<ui.pressable
			key={a.id}
			label={a.name}
			checked={chosen}
			onClick={() => ui.navTo(NAV, chosen ? "" : "a/" + a.id, { title: a.name })}
			style={{ minHeight: 60, width: "100%", flexDirection: "row", gap: 12, alignItems: "center", padding: "8 8 8 12", borderTop: divided ? "1px solid divider" : undefined, hover: { backgroundColor: "hover" }, checked: { backgroundColor: "selected" }, transition: { duration: 110, colors: true } }}>
			{mark(a, 16, 26)}
			<ui.box style={{ flexGrow: 1, flexShrink: 1, minWidth: 0, gap: 3 }}>
				<ui.text style={{ fontWeight: 500, ...line }}>{a.name}</ui.text>
				<ui.box style={{ flexDirection: "row", gap: 6, alignItems: "center", overflow: "hidden" }}>
					{many ? project(a.project) : null}
					<ui.text style={{ ...faint, ...line, color: s === "failing" ? "red" : "text3" }}>{[scheduleText(a), s === "failing" ? a.lastError : nextText(a)].filter(Boolean).join(" · ")}</ui.text>
				</ui.box>
			</ui.box>
			{strip(runs.get(a.id) ?? [])}
			<ui.iconButton key="run" icon="play" label={`Run ${a.name} now`} disabled={s === "running"} onClick={() => void start(a, "manual")} style={{ opacity: 0, groupHover: { opacity: 1 }, focus: { opacity: 1 } }} />
			{s === "done" ? <ui.box style={{ width: 32 }} /> : <ui.toggle checked={a.enabled} tooltip={a.enabled ? `On: pause ${a.name}` : `Paused: resume ${a.name}`} onChange={(v) => toggle(a, v)} />}
		</ui.pressable>
	);
}

/**
 * A row on a phone: Run now, which shows on a desktop's hover, is on the
 * automation's page a tap away; its strip of runs and its switch stay.
 */
function phoneRow(a: Automation, chosen: boolean, divided: boolean, s: State, many: boolean): Child {
	return (
		<ui.box key={a.id}>
			{insetLine(divided, 44)}
			<ui.pressable label={a.name} checked={chosen} onClick={() => ui.navTo(NAV, chosen ? "" : "a/" + a.id, { title: a.name })} style={{ minHeight: 64, width: "100%", flexDirection: "row", gap: 12, alignItems: "center", padding: "10 12 10 14", active: { backgroundColor: "hover" }, transition: { duration: 110, colors: true } }}>
				{mark(a, 18, 22)}
				<ui.box style={{ flexGrow: 1, flexShrink: 1, minWidth: 0, gap: 4 }}>
					<ui.text style={{ fontWeight: 500, ...line }}>{a.name}</ui.text>
					<ui.text style={{ ...faint, ...line, color: s === "failing" ? "red" : "text3" }}>{[many ? projectNames.get(a.project) : "", scheduleText(a), s === "failing" ? a.lastError : nextText(a)].filter(Boolean).join(" · ")}</ui.text>
				</ui.box>
				{strip(runs.get(a.id) ?? [], 6)}
				{s === "done" ? null : <ui.toggle checked={a.enabled} tooltip={a.enabled ? `On: pause ${a.name}` : `Paused: resume ${a.name}`} onChange={(v) => toggle(a, v)} />}
			</ui.pressable>
		</ui.box>
	);
}

function matches(a: Automation): boolean {
	const q = view.search.trim().toLowerCase();
	if (!q) return true;
	return [a.name, a.prompt, a.script, projectNames.get(a.project)].some((x) => x?.toLowerCase().includes(q));
}

function ideaCard(i: Idea): Child {
	return (
		<ui.pressable
			key={i.id}
			label={`${i.title}: ${i.blurb}`}
			onClick={() => openForm({ idea: i })}
			style={{ ...cardStyle(), flexDirection: "column", alignItems: "stretch", flexGrow: 1, flexBasis: phone.on ? "100%" : 0, minWidth: 220, gap: 8, padding: 14, hover: { backgroundColor: "color-mix(in srgb, text 8%, transparent)" }, transition: { duration: 110, colors: true } }}>
			<ui.box style={{ flexDirection: "row", gap: 8, alignItems: "center" }}>
				<ui.icon icon={i.icon} style={{ width: 16, height: 16, color: "text2", flexShrink: 0, alignSelf: "flex-start", marginTop: 2 }} />
				<ui.text style={{ fontWeight: 500, ...line }}>{i.title}</ui.text>
				<ui.spacer />
				<ui.iconButton icon="sparkle" label={`Ask an agent to set up ${i.title}`} onClick={() => ui.prefill({ prompt: askAgent(i.blurb.charAt(0).toLowerCase() + i.blurb.slice(1)) })} style={phone.on ? undefined : { opacity: 0, groupHover: { opacity: 1 }, focus: { opacity: 1 } }} />
			</ui.box>
			<ui.text style={soft}>{i.blurb}</ui.text>
			<ui.box style={{ flexDirection: "row", gap: 6, alignItems: "center" }}>
				<ui.tag tone="muted" icon={i.mode === "script" ? "terminal" : "bot"}>
					{i.mode === "script" ? "Script" : "Agent"}
				</ui.tag>
				<ui.text style={faint}>{describeCron(i.cron)}</ui.text>
			</ui.box>
		</ui.pressable>
	);
}

function ideas(): Child {
	return (
		<ui.box key="ideas" style={{ gap: 8 }}>
			{heading("Ideas to start from")}
			<ui.box style={{ flexDirection: phone.on ? "column" : "row", flexWrap: phone.on ? "nowrap" : "wrap", gap: 10 }}>{IDEAS.map(ideaCard)}</ui.box>
		</ui.box>
	);
}

/** New's menu: a button on a desktop's page; on a phone, a plus at the end of Swarm's bar over the page (the nav's head). */
function newMenu(): Child {
	const items = newItems();
	if (phone.on) {
		return (
			<ui.menu wide label="New automation" tooltip="New automation" style={{ width: 36, height: 36, alignItems: "center", justifyContent: "center", flexShrink: 0, borderRadius: "full", color: "text" }}>
				<ui.icon icon="plus" style={{ width: 22, height: 22, color: "currentColor" }} />
				{items}
			</ui.menu>
		);
	}
	return (
		<ui.menu wide label="New" icon="plus" kind="primary" size="sm" tooltip="New automation">
			{items}
		</ui.menu>
	);
}

function newItems(): Child[] {
	return [
		<ui.item key="blank" icon="plus" label="Blank automation" detail="A schedule, and a prompt or a script" onClick={() => openForm()} />,
		<ui.item key="ask" icon="sparkle" label="Ask an agent to set one up" detail="Describe it in a new thread" onClick={() => ui.prefill({ prompt: askAgent("") })} />,
		<ui.separator key="sep" />,
		<ui.heading key="ideas">From an idea</ui.heading>,
		...IDEAS.map((i) => <ui.item key={i.id} icon={i.icon} label={i.title} detail={describeCron(i.cron)} onClick={() => openForm({ idea: i })} />),
	];
}

function list(open: string): Child {
	const all = [...automations.values()];
	const shown = all.filter(matches);
	const groups = GROUPS.map((g) => ({ ...g, items: shown.filter((a) => g.states.includes(state(a))).sort((x, y) => (x.nextAt ?? Infinity) - (y.nextAt ?? Infinity) || x.name.localeCompare(y.name)) }));
	let body: Child;
	if (!all.length) {
		body = (
			<ui.box style={{ gap: 24 }}>
				{empty("clock", "No automations yet", "Have an agent work on a prompt, or a script check on something, every morning, every hour, or once at a time you pick.")}
				{ideas()}
			</ui.box>
		);
	} else if (!shown.length) {
		body = empty("search", "No automation matches");
	} else {
		const first = groups.findIndex((g) => g.items.length);
		body = (
			<ui.box style={{ gap: 4 }}>
				{groups.map((g, gi) => {
					if (!g.items.length) return null;
					const folded = !!view.folded[g.name];
					return [
						<ui.pressable
							key={"head-" + g.name}
							label={g.name}
							checked={!folded}
							onClick={() => void (view.folded[g.name] = !folded)}
							style={{ flexDirection: "row", height: phone.on ? 36 : 28, gap: 4, alignItems: "center", paddingLeft: 4, paddingRight: phone.on ? 8 : 4, borderRadius: "control", alignSelf: "flex-start", marginTop: gi > first ? (phone.on ? 12 : 16) : 0, hover: { backgroundColor: "hover" } }}>
							<ui.icon icon={folded ? "chevron-right" : "chevron-down"} style={{ width: 12, height: 12, color: "text3" }} />
							<ui.text style={phone.on ? { fontSize: "small", fontWeight: 500, color: g.name === "Needs a look" ? "red" : "text3", whiteSpace: "nowrap" } : { fontSize: "small", fontWeight: 600, color: g.name === "Needs a look" ? "red" : "text2", whiteSpace: "nowrap" }}>{g.name}</ui.text>
							<ui.text style={faint}>{String(g.items.length)}</ui.text>
						</ui.pressable>,
						folded ? null : (
							<ui.box key={"rows-" + g.name} style={cardStyle()}>
								{g.items.map((a, i) => row(a, a.id === open, i > 0))}
							</ui.box>
						),
					];
				})}
			</ui.box>
		);
	}
	return (
		<ui.box style={{ flexGrow: 1, minHeight: 0 }}>
			{phone.on ? null : <ui.box dragWindow style={top} />}
			<ui.box style={{ ...columnStyle(), flexShrink: 0, paddingBottom: 12, paddingTop: phone.on ? 8 : 0, gap: 10 }}>
				{/* A phone's bar has the title, and New at its end (the nav's head). */}
				{phone.on ? null : <ui.box style={{ flexDirection: "row", minHeight: 28, gap: 8, alignItems: "center" }}>
					<ui.box style={{ flexDirection: "row", gap: 6, alignItems: "baseline", flexShrink: 1, minWidth: 0 }}>
						<ui.text style={title}>Automations</ui.text>
						{all.length ? <ui.text style={{ fontSize: "body", color: "text3", whiteSpace: "nowrap" }}>{String(all.length)}</ui.text> : null}
					</ui.box>
					<ui.spacer />
					{newMenu()}
				</ui.box>}
				{all.length >= SEARCH_FROM || view.search ? (
					<ui.search key="search" value={view.search} placeholder="Search automations" onChange={(v) => (view.search = v)} />
				) : null}
			</ui.box>
			<ui.scroll key="list" style={{ flexGrow: 1 }}>
				<ui.box style={{ ...columnStyle(), paddingBottom: phone.on ? 32 : 24 }}>{body}</ui.box>
			</ui.scroll>
		</ui.box>
	);
}

// One automation.

const sameDay = (x: number, y: number) => new Date(x).toDateString() === new Date(y).toDateString();

/** The summary's first line: when it runs next (and the times after, faint), or how it stands. */
function nextRow(a: Automation): Child[] {
	const s = state(a);
	if (s === "running") {
		const r = activeRun(a.id)!;
		return [<ui.text key="t" style={{ color: "accent", fontWeight: 500 }}>Running now</ui.text>, <ui.text key="s" style={faint}>{`started ${relative(r.started)}`}</ui.text>];
	}
	if (s === "done") return [<ui.text key="t">{a.at ? `Ran once, ${stamp(a.at)}` : "Ran once"}</ui.text>];
	if (!a.enabled) return [<ui.text key="t" style={{ color: "text2" }}>Paused</ui.text>, <ui.text key="s" style={faint}>resume it to run on its schedule</ui.text>];
	if (!a.nextAt) return [<ui.text key="t">Not scheduled</ui.text>];
	const later: number[] = [];
	if (a.cron) {
		const c = parseCron(a.cron);
		for (let t = a.nextAt, i = 0; i < 2; i++) {
			const n = nextCron(c, t);
			if (n === null) break;
			later.push(n);
			t = n;
		}
	}
	return [
		<ui.text key="t" style={{ fontWeight: 500 }}>{stamp(a.nextAt)}</ui.text>,
		<ui.text key="r" style={{ color: "text2", whiteSpace: "nowrap" }}>{relative(a.nextAt)}</ui.text>,
		later.length ? <ui.text key="l" style={{ ...faint, ...line }}>{`then ${later.map((t) => (sameDay(t, a.nextAt!) ? stamp(t).slice(-5) : stamp(t))).join(", ")}`}</ui.text> : null,
	];
}

function summary(a: Automation): Child {
	const agentish = a.mode === "agent" || !!a.prompt;
	const rows: [string, Child[]][] = [
		["Next run", nextRow(a)],
		["Schedule", [<ui.text key="w">{scheduleText(a)}</ui.text>, a.cron && describeCron(a.cron) !== a.cron ? <ui.text key="c" style={{ ...faint, fontFamily: "mono" }}>{a.cron}</ui.text> : null]],
		["Does", [<ui.icon key="i" icon={a.mode === "script" ? "terminal" : "bot"} style={{ width: 14, height: 14, color: "text2" }} />, <ui.text key="t">{doing(a)}</ui.text>]],
	];
	if (agentish) {
		rows.push(["Agent", [a.provider ? <ui.icon key="i" icon={`agent:${a.provider}`} style={{ width: 14, height: 14 }} /> : null, <ui.text key="t" style={line}>{[a.provider ? a.provider.charAt(0).toUpperCase() + a.provider.slice(1) : "The default agent", a.model, a.effort].filter(Boolean).join(" · ")}</ui.text>]]);
		rows.push(["Permission", [<ui.text key="t">{({ ask: "Ask first", edits: "Accept edits", auto: "Auto", all: "Full access" } as { [k: string]: string })[a.approval ?? ""] ?? "The agent's default"}</ui.text>]]);
	}
	if (a.target) rows.push(["Thread", [<ui.link key="l" label="Open the thread it re-prompts" onClick={() => ui.openThread(a.target!)} />]]);
	if (a.mode === "script") rows.push(["Limit", [<ui.text key="t">{`Stops after ${formatDuration(a.timeoutMs ?? 120_000)}`}</ui.text>]]);
	if (a.origin === "agent") rows.push(["Made by", [<ui.text key="t">An agent</ui.text>, a.creator ? <ui.link key="l" label="Open its thread" onClick={() => ui.openThread(a.creator!)} /> : null]]);
	return <ui.box style={cardStyle()}>{rows.map(([k, v], i) => fact(k, i > 0, ...v))}</ui.box>;
}

/** The runs as bars, oldest at the left: their height their time taken, their colour how they ended. */
function chart(list: Run[]): Child {
	const shown = list.slice(0, 40).reverse();
	const took = (r: Run) => Math.max(1000, (r.ended ?? Date.now()) - r.started);
	const most = Math.log(Math.max(...shown.map(took)) + 1);
	return (
		<ui.box label="Its runs over time" style={{ ...cardStyle(), flexDirection: "row", gap: 3, alignItems: "flex-end", height: 72, padding: "12 12 10 12" }}>
			{shown.map((r) => {
				const tone = RUN[r.status].tone;
				const h = r.status === "skipped" ? 6 : 10 + 40 * (Math.log(took(r) + 1) / most);
				return <ui.box key={r.id} tooltip={runTip(r)} style={{ flexGrow: 1, maxWidth: 14, minWidth: 3, height: h, borderRadius: 3, backgroundColor: (r.status === "skipped" ? "divider" : tone === "muted" ? "text3" : tone) as Style["backgroundColor"] }} />;
			})}
		</ui.box>
	);
}

/** A run on a phone: when over what it said, its thread a tap at its end; its output opens under it. */
function phoneRunRow(r: Run, divided: boolean): Child {
	const out = [r.stdout, r.stderr].filter((x) => x?.trim()).join("\n").trim();
	const more = !!out && out !== (r.summary ?? "").trim();
	const opened = !!view.open[r.id];
	const took = r.ended ? formatDuration(Math.max(1000, r.ended - r.started)) : "";
	return (
		<ui.box key={r.id}>
			{insetLine(divided, 40)}
			<ui.pressable label={`${RUN[r.status].label}: ${r.summary ?? ""}`} checked={opened} onClick={() => void (more && (view.open[r.id] = !opened))} style={{ flexDirection: "row", minHeight: 56, gap: 12, alignItems: "center", padding: "8 6 8 14" }}>
				{runMark(r)}
				<ui.box style={{ flexGrow: 1, flexShrink: 1, minWidth: 0, gap: 3 }}>
					<ui.text style={{ fontWeight: 500, ...line }}>{[stamp(r.started), took, r.trigger === "manual" ? "by hand" : r.trigger === "retry" ? "a retry" : ""].filter(Boolean).join(" · ")}</ui.text>
					<ui.text style={{ ...line, fontSize: "small", color: r.status === "failed" ? "red" : "text2" }}>{r.summary ?? (r.status === "running" ? "Running…" : RUN[r.status].label)}</ui.text>
				</ui.box>
				{r.thread ? <ui.iconButton icon="message" label="Open its thread" onClick={() => ui.openThread(r.thread!)} /> : null}
				{more ? <ui.icon icon={opened ? "chevron-down" : "chevron-right"} style={{ width: 12, height: 12, color: "text3", marginRight: 6 }} /> : null}
			</ui.pressable>
			{opened && more ? (
				<ui.box style={{ padding: "0 14 12 14" }}>
					<ui.text selectable style={{ fontFamily: "mono", fontSize: "small", color: "text2", backgroundColor: "bg", borderRadius: "card", padding: 10, whiteSpace: "pre-wrap" }}>
						{out}
					</ui.text>
				</ui.box>
			) : null}
		</ui.box>
	);
}

function runRow(r: Run, divided: boolean): Child {
	if (phone.on) return phoneRunRow(r, divided);
	const out = [r.stdout, r.stderr].filter((x) => x?.trim()).join("\n").trim();
	const more = !!out && out !== (r.summary ?? "").trim();
	const opened = !!view.open[r.id];
	const took = r.ended ? formatDuration(Math.max(1000, r.ended - r.started)) : "";
	return (
		<ui.box key={r.id} style={{ borderTop: divided ? "1px solid divider" : undefined }}>
			<ui.pressable
				label={`${RUN[r.status].label}: ${r.summary ?? ""}`}
				disabled={!more}
				checked={opened}
				onClick={() => void (view.open[r.id] = !opened)}
				style={{ flexDirection: "row", minHeight: 40, gap: 10, alignItems: "center", padding: "6 8 6 12", hover: more ? { backgroundColor: "hover" } : undefined }}>
				{runMark(r)}
				<ui.text tooltip={relative(r.started)} style={{ fontWeight: 500, whiteSpace: "nowrap", flexShrink: 0, width: 118 }}>{stamp(r.started)}</ui.text>
				<ui.text style={{ ...line, flexGrow: 1, fontSize: "small", color: r.status === "failed" ? "red" : "text2" }}>{r.summary ?? (r.status === "running" ? "Running…" : RUN[r.status].label)}</ui.text>
				{r.trigger !== "schedule" ? <ui.icon icon={r.trigger === "manual" ? "hand" : "refresh"} tooltip={r.trigger === "manual" ? "Run by hand" : "A retry"} style={{ width: 12, height: 12, color: "text3", flexShrink: 0 }} /> : null}
				{took ? <ui.text style={{ ...faint, width: 40, textAlign: "right" }}>{took}</ui.text> : null}
				{r.thread ? <ui.iconButton icon="message" label="Open its thread" onClick={() => ui.openThread(r.thread!)} /> : <ui.box style={{ width: 28 }} />}
				{more ? <ui.icon icon={opened ? "chevron-down" : "chevron-right"} style={{ width: 12, height: 12, color: "text3" }} /> : <ui.box style={{ width: 12 }} />}
			</ui.pressable>
			{opened && more ? (
				<ui.box style={{ padding: "0 12 12 36" }}>
					<ui.text selectable style={{ fontFamily: "mono", fontSize: "small", color: "text2", backgroundColor: "bg", borderRadius: "card", padding: 10 }}>
						{out}
					</ui.text>
				</ui.box>
			) : null}
		</ui.box>
	);
}

/** ui.confirm, where Swarm has it (UI format 26): the question as Swarm's own dialog, which the window draws. */
const ask = ui.format >= 26 ? (ui as { confirm?: (c: { title: string; text?: string; action: string; cancel?: string; danger?: boolean }) => Promise<boolean> }).confirm : undefined;

/** Asks before an automation is deleted: Swarm's own dialog (ui.confirm), or on a Swarm from before that, the card on its page. */
function askDelete(a: Automation) {
	if (!ask) return void (view.deleting = a.id);
	const n = (runs.get(a.id) ?? []).length;
	void ask({ title: `Delete ${a.name}?`, text: `It and its ${n === 1 ? "run" : `${n} runs`} go; the threads it started stay.`, action: "Delete", cancel: "Keep it", danger: true }).then(async (yes) => {
		if (!yes) return;
		await remove(a.id);
		ui.navTo(NAV, "");
		ui.toast(`Deleted ${a.name}`);
	});
}

function moreMenu(a: Automation): Child {
	return (
		<ui.menu label={phone.on ? "" : "More"} icon="more" kind={phone.on ? "secondary" : "ghost"} size={phone.on ? "md" : "sm"} tooltip="More">
			<ui.item icon="pencil" label="Edit" onClick={() => openForm({ a })} />
			<ui.item icon="copy" label="Duplicate" onClick={() => openForm({ a, copy: true })} />
			<ui.item icon="copy" label="Copy its id" detail={a.id} onClick={() => (ui.copy(a.id), ui.toast("Copied its id"))} />
			<ui.separator />
			<ui.item icon="trash" label="Delete…" danger onClick={() => askDelete(a)} />
		</ui.menu>
	);
}

/** A phone's actions: Run now the row's width, Edit and Pause halves of the row under it, the rest in its menu. */
function phoneActions(a: Automation, s: State): Child {
	return (
		<ui.box style={{ gap: 8 }}>
			<ui.button kind="primary" icon="play" disabled={s === "running"} onClick={() => void start(a, "manual")} style={{ width: "100%" }}>
				{s === "running" ? "Running…" : "Run now"}
			</ui.button>
			<ui.box style={{ flexDirection: "row", gap: 8, alignItems: "center" }}>
				<ui.button kind="secondary" icon="pencil" onClick={() => openForm({ a })} style={{ flex: 1 }}>
					Edit
				</ui.button>
				{s === "done" ? null : (
					<ui.button kind="secondary" icon={a.enabled ? "pause" : "play"} onClick={() => toggle(a, !a.enabled)} style={{ flex: 1 }}>
						{a.enabled ? "Pause" : "Resume"}
					</ui.button>
				)}
				{moreMenu(a)}
			</ui.box>
		</ui.box>
	);
}

function detail(a: Automation | undefined): Child {
	const close = () => ui.navTo(NAV, "");
	if (!a)
		return (
			<ui.box style={{ flexGrow: 1 }}>
				{phone.on ? null : (
					<ui.box dragWindow style={{ ...top, justifyContent: "flex-end" }}>
						<ui.iconButton icon="x" label="Close" onClick={close} />
					</ui.box>
				)}
				{empty("clock", "That automation was deleted")}
			</ui.box>
		);
	const s = state(a);
	const rs = runs.get(a.id) ?? [];
	const count = (st: Run["status"]) => rs.filter((r) => r.status === st).length;
	// A phone's buttons are a finger's size.
	const size = phone.on ? "md" : "sm";
	return (
		<ui.box style={{ flexGrow: 1, minHeight: 0 }}>
			{/* A phone's bar has Back, which closes it. */}
			{phone.on ? null : (
				<ui.box dragWindow style={{ ...top, justifyContent: "flex-end" }}>
					<ui.iconButton icon="x" label="Close" onClick={close} />
				</ui.box>
			)}
			<ui.scroll key={"a-" + a.id} style={{ flexGrow: 1 }}>
				<ui.box style={{ ...columnStyle(), gap: 16, paddingBottom: phone.on ? 32 : 24, paddingTop: phone.on ? 8 : 0 }}>
					<ui.box style={{ flexDirection: "row", gap: 12, alignItems: "flex-start" }}>
						{mark(a, 20, 28)}
						<ui.box style={{ flexGrow: 1, flexShrink: 1, minWidth: 0, gap: 2 }}>
							<ui.box style={{ flexDirection: "row", gap: 8, alignItems: "center" }}>
								<ui.text style={{ ...title, ...line }}>{a.name}</ui.text>
								{s === "on" ? null : <ui.tag tone={STATE[s].tone}>{STATE[s].label}</ui.tag>}
							</ui.box>
							{project(a.project)}
						</ui.box>
					</ui.box>
					{phone.on ? phoneActions(a, s) : (
					<ui.box style={{ flexDirection: "row", gap: 6, alignItems: "center" }}>
						<ui.button kind="primary" size="sm" icon="play" disabled={s === "running"} onClick={() => void start(a, "manual")}>
							{s === "running" ? "Running…" : "Run now"}
						</ui.button>
						<ui.button kind="secondary" size="sm" icon="pencil" onClick={() => openForm({ a })}>
							Edit
						</ui.button>
						{s === "done" ? null : (
							<ui.button kind="secondary" size="sm" icon={a.enabled ? "pause" : "play"} onClick={() => toggle(a, !a.enabled)}>
								{a.enabled ? "Pause" : "Resume"}
							</ui.button>
						)}
						<ui.spacer />
						{moreMenu(a)}
					</ui.box>
					)}
					{view.deleting === a.id ? (
						<ui.card tone="red" icon="trash" title={`Delete ${a.name}?`}>
							<ui.text style={soft}>{`It and its ${rs.length === 1 ? "run" : `${rs.length} runs`} go; the threads it started stay.`}</ui.text>
							<ui.box style={{ flexDirection: "row", gap: 6, marginTop: 8 }}>
								<ui.button kind="danger" size={size} onClick={async () => (await remove(a.id), (view.deleting = ""), close(), ui.toast(`Deleted ${a.name}`))} style={phone.on ? { flex: 1 } : undefined}>
									Delete
								</ui.button>
								<ui.button kind={phone.on ? "secondary" : "ghost"} size={size} onClick={() => void (view.deleting = "")} style={phone.on ? { flex: 1 } : undefined}>
									Keep it
								</ui.button>
							</ui.box>
						</ui.card>
					) : null}
					{a.lastError ? (
						// Swarm's own error row: the red's soft fill, its icon at the top beside what it says.
						<ui.box style={{ flexDirection: "row", gap: "s4", alignItems: "flex-start", padding: "s4 s5", borderRadius: "card", backgroundColor: "redSoft" }}>
							<ui.icon icon="alert-circle" style={{ width: 15, height: 15, color: "red", flexShrink: 0, marginTop: 2 }} />
							<ui.box style={{ flex: 1, minWidth: 0, gap: 2 }}>
								<ui.text style={{ fontWeight: 500 }}>{a.failures > 1 ? `Failed ${a.failures} times in a row` : "Its last run failed"}</ui.text>
								<ui.text selectable>{a.lastError}</ui.text>
								{a.retryAt ? <ui.text style={soft}>{`Trying again ${relative(a.retryAt)}.`}</ui.text> : null}
							</ui.box>
						</ui.box>
					) : null}
					{summary(a)}
					{a.mode === "script" ? (
						<ui.box style={{ gap: 8 }}>
							{heading("Script", <ui.tag tone="muted">{a.interpreter ?? "sh"}</ui.tag>)}
							<ui.box>
								<ui.source text={a.script ?? ""} language={a.interpreter === "node" ? "javascript" : a.interpreter === "python3" ? "python" : "bash"} />
							</ui.box>
						</ui.box>
					) : null}
					{a.prompt ? (
						<ui.box style={{ gap: 8 }}>
							{heading(a.mode === "script" ? "Then an agent is told" : "Prompt")}
							<ui.box style={{ ...cardStyle(), padding: "10 14" }}>
								<ui.markdown>{a.prompt}</ui.markdown>
							</ui.box>
						</ui.box>
					) : null}
					<ui.box style={{ gap: 8 }}>
						{heading("Runs", rs.length ? <ui.text style={faint}>{[`${rs.length}`, count("ok") && `${count("ok")} done`, count("failed") && `${count("failed")} failed`, count("skipped") && `${count("skipped")} skipped`].filter(Boolean).join(" · ")}</ui.text> : null)}
						{rs.length ? (
							<ui.box style={{ gap: 8 }}>
								{rs.length >= 5 ? chart(rs) : null}
								<ui.box style={cardStyle()}>{rs.slice(0, 25).map((r, i) => runRow(r, i > 0))}</ui.box>
							</ui.box>
						) : (
							<ui.box style={cardStyle()}>{empty("history", "No runs yet", a.enabled && a.nextAt ? `Its first runs ${upcoming(a.nextAt)}.` : "Run it now to try it.")}</ui.box>
						)}
					</ui.box>
				</ui.box>
			</ui.scroll>
		</ui.box>
	);
}

/** The count of failing ones, on the page's row. */
export function syncNav() {
	const failing = [...automations.values()].filter((a) => state(a) === "failing").length;
	ui.navBadge(NAV, failing ? { text: String(failing) } : null);
}

/** A bone of the page's shape while it comes: a line or a mark still to come. */
const bone = (width: number | `${number}%`, height = 10, style?: Style): Child => (
	<ui.box style={{ width, height, flexShrink: 0, borderRadius: 4, backgroundColor: "hover", animation: { name: "shimmer" }, ...style }} />
);

/** The page's shape before Swarm has its first render (ui.nav's skeleton): the list's island as list() lays it out, its title and New, then groups of rows in cards. */
function pageBones(): Child {
	return (
		<ui.box style={{ flexDirection: "row", flexGrow: 1, minHeight: 0, gap: 6, alignItems: "stretch" }}>
			<ui.island key="list" style={{ flexGrow: 1, flexShrink: 1, flexBasis: 0, minWidth: 0, minHeight: 0 }}>
				<ui.box style={{ flexGrow: 1, minHeight: 0 }}>
					<ui.box style={top} />
					<ui.box style={{ ...column, flexShrink: 0, paddingBottom: 12 }}>
						<ui.box style={{ flexDirection: "row", minHeight: 28, alignItems: "center" }}>
							{bone(140, 18)}
							<ui.spacer />
							{bone(62, 24)}
						</ui.box>
					</ui.box>
					<ui.box style={{ ...column, gap: 4, overflow: "hidden" }}>
						{[[58], [44, 66]].map((rows, g) => [
							<ui.box key={"head-" + g} style={{ flexDirection: "row", height: 28, alignItems: "center", paddingLeft: 4, marginTop: g ? 16 : 0 }}>
								{bone(84)}
							</ui.box>,
							<ui.box key={"rows-" + g} style={card}>
								{rows.map((w, i) => (
									<ui.box key={i} style={{ minHeight: 60, flexDirection: "row", gap: 12, alignItems: "center", padding: "8 14 8 12", borderTop: i ? "1px solid divider" : undefined }}>
										{bone(16, 16, { marginLeft: 5, marginRight: 5 })}
										<ui.box style={{ flexGrow: 1, flexShrink: 1, minWidth: 0, gap: 8 }}>
											{bone(`${w / 2}%`)}
											{bone(`${w}%`)}
										</ui.box>
										{bone(40, 12)}
										{bone(30, 18, { borderRadius: 9, marginLeft: 36 })}
									</ui.box>
								))}
							</ui.box>,
						])}
					</ui.box>
				</ui.box>
			</ui.island>
		</ui.box>
	);
}

export function registerPage() {
	ui.nav({
		id: NAV,
		title: "Automations",
		icon: "clock",
		islands: true,
		skeleton: pageBones(),
		// On a phone, New is a plus at the end of the bar over the page.
		head: true,
		render: ({ args }) => {
			setPhone(args);
			const path = String(args.path || "");
			if (args.slot === "head") return phone.on && path === "" ? newMenu() : null;
			let side: Child = null;
			let open = "";
			if (path === "new") side = Form();
			else if (path.startsWith("edit/")) {
				const a = automations.get(path.slice(5));
				if (a && ui.untracked(() => draft.id) !== a.id) ui.untracked(() => fill({ a }));
				side = a ? Form() : detail(undefined);
				open = a?.id ?? "";
			} else if (path.startsWith("a/")) {
				open = path.slice(2);
				side = detail(automations.get(open));
			}
			return (
				<ui.box style={{ flexDirection: "row", flexGrow: 1, minHeight: 0, gap: 6, alignItems: "stretch" }}>
					<ui.island key="list" style={{ flexGrow: 1, flexShrink: 1, flexBasis: 0, minWidth: 0, minHeight: 0, display: side ? "none" : "flex", media: [{ minWidth: 900, style: { display: "flex" } }] }}>
						{list(open)}
					</ui.island>
					{side ? (
						<ui.island key="side" style={{ flexGrow: 1, flexShrink: 1, flexBasis: 0, minWidth: 0, minHeight: 0, media: [{ minWidth: 900, style: { flexGrow: 0, flexBasis: "56%" } }] }}>
							{side}
						</ui.island>
					) : null}
				</ui.box>
			);
		},
	});
	ui.command({ id: "new-automation", title: "New automation", icon: "clock", palette: true, run: () => openForm() });
}
