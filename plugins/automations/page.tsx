// The Automations page, one pane split by a line as the new shell has
// it: the list at its start, the automation opened beside it while
// there's room (alone in a narrow window), and its form in that place.
// The window's top row is the page's head, split as the page is: the
// list's title and New over the list, the opened one's name and its More
// over it. The list groups them by how they stand, a strip of each one's
// latest runs on its row; ideas to start from fill the pane beside it
// until there's one. Paths: "" the list, "a/ID" one, "new" and "edit/ID"
// the form.
import { ui, type Child, type Style } from "swarm";
import { describeCron, formatDuration, nextCron, parseCron, stamp } from "./cron";
import { EditError, rotateSecret, setEnabled } from "./edit";
import { draft, fill, Form, openForm } from "./form";
import { askAgent, IDEAS, type Idea } from "./ideas";
import { card, cardStyle, columnStyle, doing, empty, fact, faint, heading, insetLine, line, LIST, mark, NAV, paneStyle, phone, project, projectNames, relative, RUN, setPhone, upcoming, runMark, runTip, soft, state, STATE, strip, WIDE, type State } from "./parts";
import { start } from "./runner";
import { activeRun, automations, deliveries, remove, runs, type Automation, type Delivery, type Run } from "./store";
import { onSaid } from "./events";
import { addressOf, route as hookRoute } from "./hooks";
import { flux, FLUX_EVERY, fluxSaid } from "./flux";


const USER = { user: true } as const;

/** What the user has the list showing, its runs opened and the one they're deleting: each window's own. */
const view = ui.store({ search: "", folded: {} as { [group: string]: boolean }, open: {} as { [run: number]: boolean }, deleting: "", tab: {} as { [automation: string]: "runs" | "deliveries" }, shown: {} as { [automation: string]: boolean } }, { window: true });

/** Each event automation's address, as last asked (publicUrl is a promise): "" none, undefined not asked yet. */
const addresses = ui.store(new Map<string, { url: string; public: boolean } | null>(), { shallow: true });

const GROUPS: { name: string; states: State[] }[] = [
	{ name: "Needs a look", states: ["needs-look", "failing"] },
	{ name: "Active", states: ["running", "on"] },
	{ name: "Paused", states: ["paused"] },
	{ name: "Done", states: ["done"] },
];

const toggle = (a: Automation, on: boolean) => setEnabled(a, on, USER).catch((e) => ui.toast(e instanceof EditError ? e.message : String(e)));

function scheduleText(a: Automation): string {
	if (a.on) return onSaid(a);
	return a.cron ? describeCron(a.cron) : a.at ? `Once, ${stamp(a.at)}` : "Once";
}

function nextText(a: Automation): string {
	const s = state(a);
	if (s === "running") return "running now";
	if (s === "done") return a.at ? `ran ${relative(a.at)}` : "ran";
	if (!a.enabled) return "paused";
	if (a.on) return "takes events";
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
			style={{ minHeight: 58, width: "100%", flexDirection: "row", gap: 12, alignItems: "center", padding: "10 12", borderTop: divided ? "1px solid divider" : undefined, hover: { backgroundColor: "hover" }, checked: { backgroundColor: "hover" }, transition: { duration: 110, colors: true } }}>
			{mark(a, 16, 20)}
			<ui.box style={{ flexGrow: 1, flexShrink: 1, minWidth: 0, gap: 2 }}>
				<ui.text style={{ fontWeight: 500, ...line }}>{a.name}</ui.text>
				<ui.box style={{ flexDirection: "row", gap: 6, alignItems: "center", overflow: "hidden" }}>
					{many ? project(a.project) : null}
					<ui.text style={{ ...faint, ...line, color: s === "failing" ? "red" : s === "needs-look" ? "amber" : "text3" }}>{[scheduleText(a), s === "failing" ? a.lastError : s === "needs-look" ? "Needs your OK — Edit and Save it" : nextText(a)].filter(Boolean).join(" · ")}</ui.text>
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
					<ui.text style={{ ...faint, ...line, color: s === "failing" ? "red" : s === "needs-look" ? "amber" : "text3" }}>{[many ? projectNames.get(a.project) : "", scheduleText(a), s === "failing" ? a.lastError : s === "needs-look" ? "Needs your OK — Edit and Save it" : nextText(a)].filter(Boolean).join(" · ")}</ui.text>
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
			style={{ ...cardStyle(), flexDirection: "column", alignItems: "stretch", flexGrow: 1, flexBasis: phone.on ? "100%" : 0, minWidth: 220, gap: 8, padding: 14, hover: { backgroundColor: phone.on ? "color-mix(in srgb, text 8%, transparent)" : "hover" }, transition: { duration: 110, colors: true } }}>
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
			<ui.menu wide label="New automation" tooltip="New automation" style={{ width: 36, height: 36, alignItems: "center", justifyContent: "center", flexShrink: 0, borderRadius: "button", color: "text" }}>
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
		<ui.item key="blank" icon="plus" label="Blank automation" detail="A schedule or an event, and a prompt or a script" onClick={() => openForm()} />,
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
		const none = empty("clock", "No automations yet", "Have an agent work on a prompt, or a script check on something, every morning, every hour, or once at a time you pick.");
		// A desktop's ideas fill the pane beside the list (beside()).
		body = phone.on ? (
			<ui.box style={{ gap: 24 }}>
				{none}
				{ideas()}
			</ui.box>
		) : (
			none
		);
	} else if (!shown.length) {
		body = empty("search", "No automation matches");
	} else {
		const first = groups.findIndex((g) => g.items.length);
		body = (
			<ui.box style={{ gap: phone.on ? 4 : 6 }}>
				{groups.map((g, gi) => {
					if (!g.items.length) return null;
					const folded = !!view.folded[g.name];
					const red = g.name === "Needs a look";
					return [
						<ui.pressable
							key={"head-" + g.name}
							label={g.name}
							checked={!folded}
							onClick={() => void (view.folded[g.name] = !folded)}
							style={
								phone.on
									? { flexDirection: "row", height: 36, gap: 4, alignItems: "center", paddingLeft: 4, paddingRight: 8, borderRadius: "control", alignSelf: "flex-start", marginTop: gi > first ? 12 : 0, hover: { backgroundColor: "hover" } }
									: { flexDirection: "row", height: 24, gap: 6, alignItems: "center", paddingLeft: 2, paddingRight: 4, borderRadius: "control", alignSelf: "flex-start", marginTop: gi > first ? 10 : 0 }
							}>
							{phone.on ? <ui.icon icon={folded ? "chevron-right" : "chevron-down"} style={{ width: 12, height: 12, color: "text3" }} /> : null}
							<ui.text style={{ fontSize: "small", fontWeight: 500, color: red ? "red" : phone.on ? "text3" : "text2", whiteSpace: "nowrap" }}>{g.name}</ui.text>
							<ui.text style={faint}>{String(g.items.length)}</ui.text>
							{/* A desktop's: the fold's chevron as the sidebar's sections have it, shown on hover, or while folded. */}
							{phone.on ? null : <ui.icon icon={folded ? "chevron-right" : "chevron-down"} style={{ width: 11, height: 11, color: "text3", opacity: folded ? 1 : 0, groupHover: { opacity: 1 } }} />}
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
	// A desktop's list: its title and New are the page's head, over it.
	const col: Style = phone.on ? columnStyle() : { width: "100%", paddingLeft: 22, paddingRight: 22 };
	const searching = all.length >= SEARCH_FROM || !!view.search;
	return (
		<ui.box style={{ flexGrow: 1, minHeight: 0 }}>
			{searching ? (
				<ui.box style={{ ...col, flexShrink: 0, paddingTop: phone.on ? 8 : 16 }}>
					<ui.search key="search" value={view.search} placeholder="Search automations" onChange={(v) => (view.search = v)} />
				</ui.box>
			) : null}
			<ui.scroll key="list" style={{ flexGrow: 1 }}>
				<ui.box style={{ ...col, paddingTop: phone.on ? (searching ? 12 : 20) : searching ? 12 : 16, paddingBottom: phone.on ? 32 : 22 }}>{body}</ui.box>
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
		<ui.text key="t" style={{ fontWeight: 500, whiteSpace: "nowrap" }}>{stamp(a.nextAt)}</ui.text>,
		<ui.text key="r" style={{ color: "text2", whiteSpace: "nowrap" }}>{relative(a.nextAt)}</ui.text>,
		later.length ? <ui.text key="l" style={{ ...faint, ...line }}>{`then ${later.map((t) => (sameDay(t, a.nextAt!) ? stamp(t).slice(-5) : stamp(t))).join(", ")}`}</ui.text> : null,
	];
}

function summary(a: Automation): Child {
	const agentish = a.mode === "agent" || !!a.prompt;
	const rows: [string, Child[]][] = [
		// A phone says its project under its name.
		...(phone.on ? [] : [["Project", [<ui.projectIcon key="i" project={a.project} />, <ui.text key="t" style={line}>{projectNames.get(a.project) ?? "A project"}</ui.text>]] as [string, Child[]]]),
		...(a.on
			? [["When", [<ui.text key="w" style={line}>{onSaid(a)}</ui.text>, a.enabled ? null : <ui.text key="p" style={faint}>paused: what's sent is held</ui.text>]] as [string, Child[]]]
			: [
					["Next run", nextRow(a)] as [string, Child[]],
					["Schedule", [<ui.text key="w">{scheduleText(a)}</ui.text>, a.cron && describeCron(a.cron) !== a.cron ? <ui.text key="c" style={{ ...faint, fontFamily: "mono" }}>{a.cron}</ui.text> : null]] as [string, Child[]],
				]),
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

/** A run on a desktop: when, over what it said, how long it took and who started it; its thread at its end, and its output opens under it. */
function runRow(r: Run, divided: boolean): Child {
	if (phone.on) return phoneRunRow(r, divided);
	const out = [r.stdout, r.stderr].filter((x) => x?.trim()).join("\n").trim();
	const more = !!out && out !== (r.summary ?? "").trim();
	const opened = !!view.open[r.id];
	const took = r.ended ? formatDuration(Math.max(1000, r.ended - r.started)) : "";
	const said = r.summary ?? (r.status === "running" ? "Running…" : RUN[r.status].label);
	return (
		<ui.box key={r.id} style={{ borderTop: divided ? "1px solid divider" : undefined }}>
			<ui.pressable
				label={`${RUN[r.status].label}: ${r.summary ?? ""}`}
				disabled={!more}
				checked={opened}
				onClick={() => void (view.open[r.id] = !opened)}
				style={{ flexDirection: "row", minHeight: 56, gap: 12, alignItems: "center", padding: "9 12", hover: more ? { backgroundColor: "hover" } : undefined }}>
				<ui.box style={{ width: 16, height: 18, alignSelf: "flex-start", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>{runMark(r)}</ui.box>
				<ui.box style={{ flexGrow: 1, flexShrink: 1, minWidth: 0, gap: 2 }}>
					<ui.text tooltip={relative(r.started)} style={{ fontWeight: 500, ...line }}>{stamp(r.started)}</ui.text>
					<ui.text style={{ ...line, fontSize: "small", color: r.status === "failed" ? "red" : "text3" }}>{[said, took, r.trigger === "manual" ? "by hand" : r.trigger === "retry" ? "a retry" : ""].filter(Boolean).join(" · ")}</ui.text>
				</ui.box>
				{r.thread ? <ui.iconButton icon="message" label="Open its thread" onClick={() => ui.openThread(r.thread!)} /> : null}
				{more ? <ui.icon icon={opened ? "chevron-down" : "chevron-right"} style={{ width: 14, height: 14, color: "text3", flexShrink: 0 }} /> : null}
			</ui.pressable>
			{opened && more ? (
				<ui.box style={{ padding: "0 12 12 40" }}>
					<ui.text selectable style={{ fontFamily: "mono", fontSize: "small", color: "text2", backgroundColor: "color-mix(in srgb, text 4%, transparent)", borderRadius: "card", padding: 10 }}>
						{out}
					</ui.text>
				</ui.box>
			) : null}
		</ui.box>
	);
}

const OUTCOME: { [o in Delivery["outcome"]]: { label: string; tone: "green" | "muted" | "amber" | "red" | "accent" } } = {
	ran: { label: "Ran", tone: "green" },
	filtered: { label: "Filtered", tone: "muted" },
	coalesced: { label: "Coalesced", tone: "muted" },
	held: { label: "Held", tone: "amber" },
	refused: { label: "Refused", tone: "red" },
	waiting: { label: "Waiting", tone: "accent" },
};

const timeOf = (t: number) => {
	const d = new Date(t);
	const hm = `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
	return sameDay(t, Date.now()) ? hm : stamp(t);
};

/** An event sent to it: when, what it was over what came of it, and how it ended; its thread at its end. */
function deliveryRow(d: Delivery, divided: boolean): Child {
	const o = OUTCOME[d.outcome];
	return (
		<ui.box key={d.id} label={`${o.label}: ${d.title}`} style={{ flexDirection: "row", gap: 10, alignItems: "center", padding: phone.on ? "10 14" : "9 12", minHeight: phone.on ? 56 : 50, borderTop: divided && !phone.on ? "1px solid divider" : undefined }}>
			{phone.on ? null : <ui.text tooltip={stamp(d.at)} style={{ width: 64, flexShrink: 0, fontFamily: "mono", fontSize: "small", color: "text3" }}>{timeOf(d.at)}</ui.text>}
			<ui.box style={{ flexGrow: 1, flexShrink: 1, minWidth: 0, gap: 1 }}>
				<ui.text style={line}>{d.title}</ui.text>
				<ui.text style={{ ...line, fontSize: "small", color: "text2" }}>{phone.on ? `${timeOf(d.at)} · ${d.said}` : d.said}</ui.text>
			</ui.box>
			{d.thread ? <ui.iconButton icon="message" label="Open its thread" onClick={() => ui.openThread(d.thread!)} /> : null}
			<ui.tag tone={o.tone}>{o.label}</ui.tag>
		</ui.box>
	);
}

/** Where a service sends its events, and the secret they're signed with, with Rotate. */
function hookCard(a: Automation): Child {
	if (!addresses.has(a.id)) {
		addresses.set(a.id, null);
		void addressOf(a).then((at) => addresses.set(a.id, at));
	}
	const at = addresses.get(a.id);
	const shown = !!view.shown[a.id];
	const secret = a.secret ?? "";
	const value = (text: string, mono = true) => <ui.text selectable style={{ ...line, fontFamily: mono ? "mono" : undefined, fontSize: "small" }}>{text}</ui.text>;
	const rows: [string, Child[]][] = [
		[
			"Address",
			at
				? [value(at.url), <ui.iconButton key="c" icon="copy" label="Copy the address" copy={at.url} />]
				: [<ui.text key="t" style={soft}>{hookRoute.on ? "Looking…" : "None: Automations isn't granted HTTP, in Plugins"}</ui.text>],
		],
		[a.on === "gitlab" ? "Secret token" : "Secret", [value(shown ? secret : "•".repeat(24)), <ui.iconButton key="e" icon={shown ? "eye-off" : "eye"} label={shown ? "Hide the secret" : "Show the secret"} onClick={() => (view.shown[a.id] = !shown)} />, <ui.iconButton key="c" icon="copy" label="Copy the secret" copy={secret} />, <ui.button key="r" kind="ghost" size="sm" onClick={() => void rotateSecret(a, USER).then(() => ui.toast("A new secret: give it to the service")).catch((e) => ui.toast(e instanceof Error ? e.message : String(e)))}>Rotate</ui.button>]],
		["Signed", [<ui.text key="s" style={{ ...soft, ...line }}>{a.on === "gitlab" ? "GitLab sends the secret as its X-Gitlab-Token" : "X-Hub-Signature-256: sha256= its HMAC-SHA256 of the body, in hex"}</ui.text>]],
	];
	return (
		<ui.box style={{ gap: 8 }}>
			{heading(a.on === "gitlab" ? "GitLab's webhook" : "The webhook")}
			<ui.box style={cardStyle()}>{rows.map(([k, v], i) => fact(k, i > 0, ...v))}</ui.box>
			{at && !at.public ? <ui.text style={{ fontSize: "small", color: "text3" }}>On this computer alone: turn public addresses on in Settings, General, for a service on the internet.</ui.text> : null}
		</ui.box>
	);
}

/** Where a Flux automation's issues come from: Flux, asked every minute, or why it can't be. */
function fluxCard(): Child {
	const why = fluxSaid();
	const rows: [string, Child[]][] = [
		[
			"From",
			why
				? [<ui.icon key="i" icon="alert" style={{ width: 14, height: 14, color: "amber", flexShrink: 0 }} />, <ui.text key="t" style={{ fontSize: "small", color: "text2", flexShrink: 1 }}>{why}</ui.text>]
				: [<ui.text key="t" style={line}>{flux.state === "on" ? `Flux's plugin, asked every ${FLUX_EVERY === 60_000 ? "minute" : `${Math.round(FLUX_EVERY / 60_000)} minutes`} for the issues created and labelled` : "Asking Flux…"}</ui.text>],
		],
		["Asked", [<ui.text key="t" style={{ ...soft, ...line }}>{flux.lookedAt ? relative(flux.lookedAt).replace(/^./, (c) => c.toUpperCase()) : "Not yet"}</ui.text>]],
	];
	return (
		<ui.box style={{ gap: 8 }}>
			{heading("Flux")}
			<ui.box style={cardStyle()}>{rows.map(([k, v], i) => fact(k, i > 0, ...v))}</ui.box>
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

/** Its menu: on a desktop the quiet More at the end of its head; on a phone beside its buttons. */
function moreMenu(a: Automation): Child {
	return (
		<ui.menu label="" icon="more" kind={phone.on ? "secondary" : "ghost"} size={phone.on ? "md" : "sm"} tooltip="More">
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

/** A desktop's actions, in the pane under its head: Run now, Edit, and Pause or Resume. */
function actions(a: Automation, s: State): Child {
	return (
		<ui.box style={{ flexDirection: "row", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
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
		</ui.box>
	);
}

function detail(a: Automation | undefined): Child {
	const close = () => ui.navTo(NAV, "");
	if (!a) return <ui.box style={{ flexGrow: 1, paddingTop: phone.on ? 0 : 22 }}>{empty("clock", "That automation was deleted")}</ui.box>;
	const s = state(a);
	const rs = runs.get(a.id) ?? [];
	const count = (st: Run["status"]) => rs.filter((r) => r.status === st).length;
	// A phone's buttons are a finger's size.
	const size = phone.on ? "md" : "sm";
	return (
		<ui.box style={{ flexGrow: 1, minHeight: 0 }}>
			<ui.scroll key={"a-" + a.id} style={{ flexGrow: 1 }}>
				<ui.box style={{ ...paneStyle(), gap: 16, paddingBottom: phone.on ? 32 : 24, paddingTop: phone.on ? 8 : 22 }}>
					{/* A desktop's name and More are the page's head, over the pane (head()); a phone's bar has its name, and Back. */}
					{phone.on ? (
						<ui.box style={{ flexDirection: "row", gap: 12, alignItems: "flex-start" }}>
							{mark(a, 20, 28)}
							<ui.box style={{ flexGrow: 1, flexShrink: 1, minWidth: 0, gap: 2 }}>
								<ui.box style={{ flexDirection: "row", gap: 8, alignItems: "center" }}>
									<ui.text style={{ fontSize: "display", fontWeight: 600, ...line }}>{a.name}</ui.text>
									{s === "on" ? null : <ui.tag tone={STATE[s].tone}>{STATE[s].label}</ui.tag>}
								</ui.box>
								{project(a.project)}
							</ui.box>
						</ui.box>
					) : null}
					{phone.on ? phoneActions(a, s) : actions(a, s)}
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
					{a.needsOK ? (
						// Held for the user's OK: an agent's automation from before this was kept, that tells or scripts (SWARM-540). Edit and Save is the one OK.
						<ui.box style={{ flexDirection: "row", gap: "s4", alignItems: "flex-start", padding: "s4 s5", borderRadius: "card", backgroundColor: "amberSoft" }}>
							<ui.icon icon="alert-circle" style={{ width: 15, height: 15, color: "amber", flexShrink: 0, marginTop: 2 }} />
							<ui.box style={{ flex: 1, minWidth: 0, gap: 2 }}>
								<ui.text style={{ fontWeight: 500 }}>Needs a look before it runs</ui.text>
								<ui.text>An agent set this up before Swarm kept track of who did. It {a.mode === "script" ? "runs a script" : a.target ? "messages another thread" : "runs on a computer that isn't its agent's"}, so it won't run until you've seen it. Edit and Save it to allow it.</ui.text>
							</ui.box>
						</ui.box>
					) : null}
					{a.lastError && !a.needsOK ? (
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
							{heading(a.mode === "script" ? "Then an agent is told" : a.on ? "Ask the agent" : "Prompt")}
							<ui.box style={{ ...cardStyle(), padding: "10 14" }}>
								<ui.markdown>{a.prompt}</ui.markdown>
							</ui.box>
						</ui.box>
					) : null}
					{a.on === "flux" ? fluxCard() : a.on ? hookCard(a) : null}
					{a.on ? (
						<ui.segmented
							label="Runs or deliveries"
							kind="tabs"
							value={view.tab[a.id] ?? "deliveries"}
							options={[
								{ value: "runs", label: "Runs" },
								{ value: "deliveries", label: "Deliveries" },
							]}
							onChange={(v) => (view.tab[a.id] = v as "runs" | "deliveries")}
							style={{ alignSelf: "flex-start" }}
						/>
					) : null}
					{a.on && (view.tab[a.id] ?? "deliveries") === "deliveries" ? (
						(deliveries.get(a.id) ?? []).length ? (
							<ui.box style={cardStyle()}>{(deliveries.get(a.id) ?? []).slice(0, 25).map((d, i) => deliveryRow(d, i > 0))}</ui.box>
						) : (
							<ui.box style={cardStyle()}>{empty("history", a.on === "flux" ? "No issues yet" : "Nothing sent yet", a.on === "flux" ? "An issue created or labelled in Flux shows here, with what came of it." : a.on === "gitlab" ? "Add the address and secret token above to the project's webhooks in GitLab." : "Give the service the address above, and sign what it sends with the secret.")}</ui.box>
						)
					) : (
					<ui.box style={{ gap: 8 }}>
						{heading("Runs", rs.length ? <ui.text style={faint}>{[`${rs.length}`, count("ok") && `${count("ok")} done`, count("failed") && `${count("failed")} failed`, count("skipped") && `${count("skipped")} skipped`].filter(Boolean).join(" · ")}</ui.text> : null)}
						{rs.length ? (
							<ui.box style={{ gap: 8 }}>
								{rs.length >= 5 ? chart(rs) : null}
								<ui.box style={cardStyle()}>{rs.slice(0, 25).map((r, i) => runRow(r, i > 0))}</ui.box>
							</ui.box>
						) : (
							<ui.box style={cardStyle()}>{empty("history", "No runs yet", a.on ? "It runs as an event comes that passes its conditions." : a.enabled && a.nextAt ? `Its first runs ${upcoming(a.nextAt)}.` : "Run it now to try it.")}</ui.box>
						)}
					</ui.box>
					)}
				</ui.box>
			</ui.scroll>
		</ui.box>
	);
}

/** The pane beside the list while none is opened: ideas to start from while there are none, else what opening one shows. */
function beside(): Child {
	const style: Style = { flexGrow: 1, minHeight: 0, display: "none", media: [{ minWidth: WIDE, style: { display: "flex" } }] };
	if (automations.size)
		return (
			<ui.box style={{ ...style, justifyContent: "center" }}>
				{empty("clock", "Open an automation", "Its schedule, what it does and its runs show here.")}
			</ui.box>
		);
	return (
		<ui.scroll style={style}>
			<ui.box style={{ ...paneStyle(), paddingTop: 22, paddingBottom: 24 }}>{ideas()}</ui.box>
		</ui.scroll>
	);
}

/** The count of ones that want the user — failing, or held for an OK — on the page's row. */
export function syncNav() {
	const want = [...automations.values()].filter((a) => state(a) === "failing" || state(a) === "needs-look").length;
	ui.navBadge(NAV, want ? { text: String(want) } : null);
}

/** A bone of the page's shape while it comes: a line or a mark still to come. */
const bone = (width: number | `${number}%`, height = 10, style?: Style): Child => (
	<ui.box style={{ width, height, flexShrink: 0, borderRadius: 4, backgroundColor: "hover", animation: { name: "shimmer" }, ...style }} />
);

/** The page's shape before Swarm has its first render (ui.nav's skeleton), under its head: the list as list() lays it out, groups of rows in cards, and the pane beside it. */
function pageBones(): Child {
	return (
		<ui.box style={{ flexDirection: "row", flexGrow: 1, minHeight: 0, borderTop: "1px solid divider" }}>
			<ui.box style={{ width: LIST, flexShrink: 0, minHeight: 0, borderRight: "1px solid divider", paddingLeft: 22, paddingRight: 22, paddingTop: 16, gap: 6, overflow: "hidden" }}>
				{[[58], [44, 66]].map((rows, g) => [
					<ui.box key={"head-" + g} style={{ flexDirection: "row", height: 24, alignItems: "center", paddingLeft: 2, marginTop: g ? 10 : 0 }}>
						{bone(84)}
					</ui.box>,
					<ui.box key={"rows-" + g} style={card}>
						{rows.map((w, i) => (
							<ui.box key={i} style={{ minHeight: 58, flexDirection: "row", gap: 12, alignItems: "center", padding: "10 12", borderTop: i ? "1px solid divider" : undefined }}>
								{bone(16, 16)}
								<ui.box style={{ flexGrow: 1, flexShrink: 1, minWidth: 0, gap: 8 }}>
									{bone(`${w / 2}%`)}
									{bone(`${w}%`)}
								</ui.box>
								{bone(28, 12)}
								{bone(34, 20, { borderRadius: 10 })}
							</ui.box>
						))}
					</ui.box>,
				])}
			</ui.box>
		</ui.box>
	);
}

/** What a path opens: the list alone, an automation, or the form. */
type Route = { kind: "list" | "a" | "new" | "edit"; open: string; a?: Automation };

function route(path: string): Route {
	if (path === "new") return { kind: "new", open: "" };
	if (path.startsWith("edit/")) {
		const a = automations.get(path.slice(5));
		return a ? { kind: "edit", open: a.id, a } : { kind: "a", open: "" };
	}
	if (path.startsWith("a/")) return { kind: "a", open: path.slice(2), a: automations.get(path.slice(2)) };
	return { kind: "list", open: "" };
}

/**
 * The page's head, the window's top row, split as the page under it is: the
 * list's title, its count and New over the list; over the pane beside it,
 * the automation opened, its icon and name, and its More, or the form's
 * title. Narrow, where the opened one takes the list's place, the list's
 * name leads its head, a way back to it. The head's media read the page's
 * width, so it splits where the page does.
 */
function head(r: Route): Child {
	const opened = r.kind !== "list";
	const side: Style = { flexGrow: 1, flexShrink: 1, minWidth: 0, alignSelf: "stretch", flexDirection: "row", alignItems: "center", gap: 8, paddingLeft: 22, paddingRight: 6 };
	const title: Style = { fontSize: "prose", fontWeight: 600, ...line };
	const back = opened ? (
		<ui.pressable
			key="back"
			label="Back to Automations"
			tooltip="Back to Automations"
			onClick={() => ui.navTo(NAV, r.kind === "edit" ? "a/" + r.open : "")}
			style={{ flexDirection: "row", gap: 6, alignItems: "center", flexShrink: 0, height: 28, padding: "0 6", marginLeft: -6, borderRadius: "control", color: "text2", hover: { backgroundColor: "hover", color: "text" }, media: [{ minWidth: WIDE, style: { display: "none" } }] }}>
			<ui.text style={{ fontSize: "prose", color: "currentColor", whiteSpace: "nowrap" }}>Automations</ui.text>
			<ui.icon icon="chevron-right" style={{ width: 12, height: 12, color: "text3" }} />
		</ui.pressable>
	) : null;
	let over: Child = <ui.box key="side" dragWindow style={side} />;
	if (r.kind === "new" || r.kind === "edit")
		over = (
			<ui.box key="side" dragWindow style={side}>
				{back}
				<ui.text style={title}>{r.a ? `Edit ${r.a.name}` : "New automation"}</ui.text>
			</ui.box>
		);
	else if (r.a) {
		const s = state(r.a);
		over = (
			<ui.box key="side" dragWindow style={side}>
				{back}
				<ui.box style={{ flexShrink: 0 }}>{mark(r.a, 18, 20)}</ui.box>
				<ui.text style={title}>{r.a.name}</ui.text>
				{s === "on" ? null : <ui.tag tone={STATE[s].tone}>{STATE[s].label}</ui.tag>}
				<ui.spacer />
				{moreMenu(r.a)}
			</ui.box>
		);
	} else if (opened) over = <ui.box key="side" dragWindow style={side}>{back}</ui.box>;
	const n = automations.size;
	return (
		<ui.box style={{ flexDirection: "row", flexGrow: 1, minWidth: 0, alignSelf: "stretch" }}>
			<ui.box
				key="list"
				dragWindow
				style={{ width: LIST, flexShrink: 0, flexDirection: "row", alignItems: "center", gap: 8, paddingLeft: 22, paddingRight: 12, borderRight: "1px solid divider", display: opened ? "none" : "flex", media: [{ minWidth: WIDE, style: { display: "flex" } }] }}>
				<ui.text style={{ fontSize: "prose", fontWeight: 600, whiteSpace: "nowrap" }}>Automations</ui.text>
				{n ? <ui.text style={{ color: "text3", whiteSpace: "nowrap" }}>{String(n)}</ui.text> : null}
				<ui.spacer />
				{newMenu()}
			</ui.box>
			{over}
		</ui.box>
	);
}

export function registerPage() {
	ui.nav({
		id: NAV,
		title: "Automations",
		icon: "clock",
		// The window's top row is its head (head()), split as the page is.
		fill: true,
		bare: true,
		skeleton: pageBones(),
		render: ({ args }) => {
			setPhone(args);
			const path = String(args.path || "");
			const r = route(path);
			// On a phone, New is a plus at the end of the bar over the list.
			if (args.slot === "head") return phone.on ? (path === "" ? newMenu() : null) : head(r);
			if (r.kind === "edit" && ui.untracked(() => draft.id) !== r.a!.id) ui.untracked(() => fill({ a: r.a! }));
			const side: Child = r.kind === "new" || r.kind === "edit" ? Form() : r.kind === "a" ? detail(r.a) : null;
			// A phone's page is one or the other, each a page of its own.
			if (phone.on) return <ui.box style={{ flexGrow: 1, minHeight: 0 }}>{side ?? list("")}</ui.box>;
			return (
				<ui.box style={{ flexDirection: "row", flexGrow: 1, minHeight: 0, borderTop: "1px solid divider" }}>
					<ui.box key="list" style={{ width: LIST, flexShrink: 0, minHeight: 0, borderRight: "1px solid divider", display: side ? "none" : "flex", media: [{ minWidth: WIDE, style: { display: "flex" } }] }}>
						{list(r.open)}
					</ui.box>
					<ui.box key="side" style={{ flexGrow: 1, flexShrink: 1, flexBasis: 0, minWidth: 0, minHeight: 0 }}>
						{side ?? beside()}
					</ui.box>
				</ui.box>
			);
		},
	});
	ui.command({ id: "new-automation", title: "New automation", icon: "clock", palette: true, run: () => openForm() });
}
