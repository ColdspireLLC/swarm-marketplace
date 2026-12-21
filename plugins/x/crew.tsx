// Crew: who's working on X for the user. The threads X started (a reply
// being written, a draft tightened, a growth Bud being made), the agents
// that left drafts, and a field to hand X work to a new thread. Any agent,
// a Bud too, helps through swarm x.
import { ui, type Child } from "swarm";
import { ago, agoText } from "./fmt";
import { crewTone, liveOf } from "./home";
import { startHelper } from "./post";
import { data } from "./store";
import { badge, faint, list, objRow, phone, sectionHead } from "./view";

const form = ui.store({ task: "", busy: false }, { window: true });

async function hand() {
	const task = form.task.trim();
	if (!task) return;
	form.busy = true;
	try {
		const t = await startHelper({ title: task.length > 60 ? task.slice(0, 57) + "…" : task, task, why: "Handed from X's Crew" });
		form.task = "";
		ui.toast("A thread is on it.", { action: "Open", href: `swarm://thread/${t}` });
	} catch (e) {
		ui.toast(`Couldn't start a thread: ${(e as Error).message}`);
	} finally {
		form.busy = false;
	}
}

const COMMANDS: [string, string][] = [
	["swarm x playbook", "Voice, goal, accounts: read before writing"],
	["swarm x opportunities", "What the last sweep found, best first"],
	["swarm x search \"agent ui\"", "Search X now, through Grok"],
	["swarm x draft \"…\" --image a.png", "A draft for the user to post"],
	["swarm x thread launch.md --at 15:00", "A thread, a post a paragraph"],
	["swarm x stats", "Followers, and how posts did"],
];

export function renderCrew(): Child {
	// The agents that left drafts lately, by their threads.
	const byThread = new Map<string, { name: string; n: number; last: string }>();
	for (const d of [...data.drafts, ...data.posted]) {
		if (!d.byThread) continue;
		const b = byThread.get(d.byThread) ?? { name: d.byName, n: 0, last: d.createdAt };
		b.n++;
		if (d.createdAt > b.last) b.last = d.createdAt;
		byThread.set(d.byThread, b);
	}
	const started = new Set(data.crew.map((c) => c.thread));
	const others = [...byThread.entries()].filter(([t]) => !started.has(t)).sort((a, b) => (a[1].last < b[1].last ? 1 : -1)).slice(0, 10);
	return (
		<ui.box style={{ gap: phone.on ? 20 : 16 }}>
			<ui.box style={{ gap: 10 }}>
				{sectionHead("Hand X work to an agent")}
				<ui.field key="task" multiline value={form.task} placeholder="Write a thread about running agents on real phones, with a clip from the simulator…" onChange={(v) => void (form.task = v)} />
				<ui.box style={{ flexDirection: "row", gap: 8, alignItems: "center" }}>
					<ui.button kind="primary" disabled={form.busy || !form.task.trim() || !data.playbook.allow.threads} onClick={() => void hand()}>{form.busy ? "Starting…" : "Start a thread"}</ui.button>
					<ui.text style={{ ...faint, whiteSpace: "normal", flex: 1 }}>{data.playbook.allow.threads ? "It's told the Playbook, and leaves drafts for you to post." : "The Playbook keeps X from starting threads."}</ui.text>
				</ui.box>
			</ui.box>
			<ui.box style={{ gap: 10 }}>
				{sectionHead(`Started from X${data.crew.length ? ` · ${data.crew.length}` : ""}`)}
				{data.crew.length ? (
					list(
						data.crew.map((c) => {
							const live = liveOf(c.thread);
							const t = crewTone(live);
							return objRow({ key: c.thread, icon: "terminal", title: live.title || c.title, sub: `${c.why} · ${agoText(c.startedAt)}`, label: c.title, onClick: live.status === "gone" ? undefined : () => ui.openThread(c.thread), end: [badge(t.tone, t.label)] });
						}),
					)
				) : (
					<ui.text style={{ color: "text2", whiteSpace: "normal" }}>Threads X starts show here: Draft a reply on an opportunity, Ask an agent to tighten a draft, or a task handed above.</ui.text>
				)}
			</ui.box>
			{others.length ? (
				<ui.box style={{ gap: 10 }}>
					{sectionHead("Agents that left drafts")}
					{list(others.map(([thread, b]) => objRow({ key: thread, icon: "robot", title: b.name || "A thread", sub: `${b.n} draft${b.n === 1 ? "" : "s"} · last ${agoText(b.last)}`, label: b.name, onClick: () => ui.openThread(thread) })))}
				</ui.box>
			) : null}
			<ui.box style={{ gap: 10 }}>
				{sectionHead("Any agent or Bud can help", <ui.text key="n" style={faint}>swarm x, in every thread</ui.text>)}
				{list(
					COMMANDS.map(([cmd, what]) => (
						<ui.box key={cmd} style={{ flexDirection: phone.on ? "column" : "row", gap: phone.on ? 2 : 12, padding: "s4 s5", alignItems: phone.on ? "flex-start" : "center" }}>
							<ui.text selectable style={{ fontFamily: "mono", fontSize: 12.5, width: phone.on ? undefined : 290, flexShrink: 0 }}>{cmd}</ui.text>
							<ui.text style={{ color: "text2", fontSize: "small" }}>{what}</ui.text>
						</ui.box>
					)),
				)}
				<ui.text style={{ ...faint, whiteSpace: "normal" }}>A Bud that owns growth on X reads each sweep, drafts replies, plans the week and reports how it went, asking you before anything that's yours. Make one in Buds, or turn on Make a growth Bud as X starts.</ui.text>
			</ui.box>
		</ui.box>
	);
}
