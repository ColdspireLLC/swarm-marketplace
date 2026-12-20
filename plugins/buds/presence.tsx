import { pruneNotes } from "./collaboration";
import { progress, reaction, history, job, review, syncJobs, routines, routine, track, forget, sampleJob, stateOf } from "./work";
import { enhancedUI, avatar } from "./avatar";
import { call, on, ui } from "swarm";
import { read, type Team } from "./team";

import { face, toolKind, type State } from "./activity";
import { setApproval, editsAllowed, assigned, bind, bound } from "./bindings";
import { capabilities, launch } from "./agents";

// What's typed in a thread's panel, what it says back, and whether what it
// began is starting: each window's own, by surface and thread, the last few.
const typed = ui.store(new Map<string, { task: string; note: string; creating: boolean }>(), { window: true, shallow: true });
class Surface {
	thread = "";
	project = "";
	private mine() {
		const key = (this.sidebar ? "side\n" : "panel\n") + this.thread;
		let t = typed.get(key);
		if (!t) {
			typed.set(key, (t = { task: "", note: "", creating: false }));
			if (typed.size > 16) typed.delete(typed.keys().next().value!);
		}
		return t;
	}
	get task() {
		return this.mine().task;
	}
	set task(v: string) {
		this.mine().task = v;
	}
	get note() {
		return this.mine().note;
	}
	set note(v: string) {
		this.mine().note = v;
	}
	get creating() {
		return this.mine().creating;
	}
	set creating(v: boolean) {
		this.mine().creating = v;
	}

	controls(thread: string, team: Team) {
		const project = this.project;
		const bud = assigned(team, thread, project);
		const start = async () => {
			if (!bud || this.creating || this.thread !== thread) return;
			const task = this.task;
			this.creating = true;
			this.note = "";
			ui.update();
			try {
				const id = await launch(bud, project, task, { edits: editsAllowed(bud) });
				if (thread === this.thread && this.task === task) this.task = "";
				ui.openThread(id);
			} catch (e) {
				if (this.thread === thread) this.note = e instanceof Error ? e.message : String(e);
			} finally {
				this.creating = false;
				ui.update();
			}
		};
		const partner = team.profiles.find((p) => p.id === bud?.partner);
		const check = bud && routines().find((q) => q.bud === bud.id);

		const choices = team.profiles.map((p) => ({ value: String(p.id), label: p.name }));
		const assign = (scope: "thread" | "project", id: string) => {
			try {
				const t = read();
				bind(scope, scope === "thread" ? thread : project, id, t);
				syncJobs(t);
				void sampleJob(thread);

				this.note = "";
				refreshBuds();
			} catch (err) {
				this.note = String(err);
				ui.update();
			}
		};
		return (
			<ui.column gap="s2" style={{ padding: 12 }}>
				<ui.row gap="s2" align="center">
					<ui.text tone="muted">Thread</ui.text>
					<ui.select
						label="Thread Bud"
						grow={1}
						value={bound("thread", thread)}
						options={[{ value: "", label: project ? "Use project" : "Unassigned" }, ...choices]}
						onChange={(id) => assign("thread", id)}
					/>
				</ui.row>
				{project ? (
					<ui.row gap="s2" align="center">
						<ui.text tone="muted">Project</ui.text>
						<ui.select
							label="Project Bud"
							grow={1}
							value={bound("project", project)}
							options={[{ value: "", label: "Unassigned" }, ...choices]}
							onChange={(id) => assign("project", id)}
						/>
					</ui.row>
				) : null}
				{bud ? <ui.text tone="muted">{bud.name + " · " + (bud.role || "Companion")}</ui.text> : null}
				{bud && project ? (
					<ui.column gap="s2">
						<ui.field
							key={thread}
							value={this.task}
							onSubmit={(v) => {
								this.task = v;
								return start();
							}}
							placeholder={"New task for " + bud.name}
							onChange={(v) => {
								this.task = v;
							}}
						/>
						<ui.row align="center" gap="s1">
							<ui.select
								label="New thread permissions"
								grow={1}
								value={editsAllowed(bud) ? "edits" : "ask"}
								options={[
									{ value: "ask", label: "Ask before acting" },
									{ value: "edits", label: "Allow edits" },
								]}
								onChange={async (v) => {
									if (
										v === "edits" &&
										!(await ui.confirm({
											title: "Allow edits for " + bud.name + "?",
											text: "New interactive threads started with this Bud can make edits without asking first. This applies across projects. Reviews and scheduled runs still ask.",
											action: "Allow edits",
										}))
									)
										return;
									if (read().profiles.some((q) => q.id === bud.id)) setApproval(bud, v);
									ui.update();
								}}
							/>
							<ui.button kind="secondary" icon="plus" disabled={this.creating} onClick={start}>
								{this.creating ? "Starting…" : "Start thread" + (bud.model ? " · " + String(bud.model).slice(0, 18) : "")}
							</ui.button>
						</ui.row>
						<ui.row gap="s1" style={{ flexWrap: "wrap" }}>
							{partner ? (
								<ui.button
									size="sm"
									kind="ghost"
									icon="users"
									disabled={this.creating}
									onClick={async () => {
										if (
											this.creating ||
											!(await ui.confirm({
												title: "Ask " + partner.name + " to review?",
												text: "Share the last completed reply (up to 4,000 characters) with a new thread in this project. It uses the partner’s model and may incur usage.",
												action: "Start review",
											}))
										)
											return;
										if (this.thread !== thread || this.creating) return;
										this.creating = true;
										ui.update();
										try {
											const id = await review(thread, String(partner.id));
											ui.openThread(id);
										} catch (e) {
											this.note = String(e);
										} finally {
											this.creating = false;
											ui.update();
										}
									}}
								>
									{"Review with " + partner.name}
								</ui.button>
							) : null}
							{check || bud.checkin !== "Off" ? (
								<ui.button
									icon="clock"
									kind="ghost"
									size="sm"
									onClick={async () => {
										const task = this.task.trim();
										if (check) {
											routine(bud, "", "");
											this.note = "Check-in stopped.";
											ui.update();
											return;
										}
										if (!task) {
											this.note = "Enter a task for this check-in.";
											ui.update();
											return;
										}
										if (
											!(await ui.confirm({
												title: "Schedule " + bud.name + "?",
												text:
													bud.checkin +
													" at " +
													bud.at +
													" on the Swarm host. Starts a new thread in this project and uses provider quota.\n\n" +
													task,
												action: "Schedule",
											}))
										)
											return;
										try {
											routine(bud, project, task);
											this.note = "Scheduled. Manage check-ins in Activity.";
										} catch (e) {
											this.note = String(e);
										}
										ui.update();
									}}
								>
									{check ? "Stop check-in" : "Schedule task"}
								</ui.button>
							) : null}
						</ui.row>
					</ui.column>
				) : null}
				{this.note ? <ui.text>{this.note}</ui.text> : null}
			</ui.column>
		);
	}
	shown = false;

	busy = false;
	last = "";
	toolId = 0;
	kind = "";
	generation = 0;
	constructor(readonly sidebar: boolean) {}
	reset() {
		this.generation++;
		this.toolId = 0;
		this.kind = "";
		this.busy = false;
		this.mode = 0;
		this.last = "";
	}
	mode = 0;

	flush() {
		ui.update();
	}
	sync() {
		if (this.shown) this.sample();
	}
	tool(thread: string, id: number, kind: string, status: string) {
		if (!this.shown || thread !== this.thread || !thread) return;
		if (status === "in_progress" || status === "pending") {
			if (id === this.toolId && kind === this.kind) return;
			this.toolId = id;
			this.kind = kind;
		} else if (id === this.toolId) {
			this.toolId = 0;
			this.kind = "";
		} else return;
		if (this.busy && !((kind === "build" || kind === "test") && (status === "failed" || status === "completed"))) this.sample();
	}
	update(thread: string, state: State) {
		if (!this.shown || thread !== this.thread || !thread) return;
		this.generation++;
		if (
			((state.asking || state.status === "waiting") && !state.waiting && !state.lastStop) ||
			(state.status === "idle" && this.busy && !state.lastStop)
		) {
			this.sample();
			return;
		}
		const [n, text] = face(state, this.busy, this.kind);
		if (state.status === "idle") {
			this.kind = "";
			this.toolId = 0;
		}
		this.busy = [2, 4, 5, 6, 8, 9].includes(n);
		if (text === this.last || (!text && this.last === "Done!" && state.status === "idle")) {
			return;
		}
		this.last = text;
		this.mode = n;
		void this.flush();
	}
	sample() {
		if (!this.shown || !this.thread) return;
		const thread = this.thread,
			id = ++this.generation;
		void Promise.resolve()
			.then(() => call("ThreadInfo", { thread }))
			.then((info) => {
				if (this.generation !== id) return;
				if (this.project !== info.project) {
					this.project = info.project;

					ui.update();
				}
				const bud = assigned(read(), thread, info.project);
				if (bud) {
					track(thread, info.project, info.title, String(bud.id));
					stateOf(thread, info, this.kind);
				}
				this.update(thread, { status: info.status, waiting: info.waiting, lastStop: info.lastStop || "none" });
			})
			.catch(() => {
				if (id === this.generation) {
					this.last = "";
					this.mode = 0;
					void this.flush();
				}
			});
	}

	render(thread: string) {
		if (!this.shown || thread !== this.thread) {
			this.reset();
			this.thread = thread;
			this.project = job(thread)?.project || "";
			this.task = "";
			this.note = "";
			this.shown = true;
			this.sample();
		}
		const t = read(),
			p = assigned(t, thread, this.project) || t.profiles[0];
		if (!p)
			return (
				<ui.button icon="plus" onClick={() => ui.navTo("buds", "add")}>
					Create a Bud
				</ui.button>
			);
		return (
			<ui.column trackPointer={enhancedUI || undefined} align="center" gap="s2" padding="s3" style={{ minWidth: 180 }}>
				<ui.pressable label={"Customize " + p.name} onClick={() => ui.navTo("buds", "bud/" + p.id)}>
					{avatar(p, this.sidebar ? 128 : 174, this.mode)}
				</ui.pressable>
				<ui.text weight={600}>{p.name}</ui.text>
				<ui.text tone="muted">{this.last || String(p.role || "Ready")}</ui.text>
			</ui.column>
		);
	}
	view(thread: string) {
		const body = this.render(thread);
		if (this.sidebar || !thread) return body;
		return (
			<ui.column style={{ flex: 1, overflowY: "auto" }}>
				{body}
				{this.controls(thread, read())}
			</ui.column>
		);
	}
}
// Each thread's panel and companion, by thread, the last few shown: two
// windows on different threads (a phone beside a desktop) each have theirs.
const panels = new Map<string, Surface>(),
	sides = new Map<string, Surface>();
function surfaceOf(all: Map<string, Surface>, sidebar: boolean, thread: string) {
	let s = all.get(thread);
	if (s) all.delete(thread);
	else s = new Surface(sidebar);
	all.set(thread, s);
	if (all.size > 4) all.delete(all.keys().next().value!);
	return s;
}
const surfaces = () => [...panels.values(), ...sides.values()];
export function refreshBuds() {
	for (const s of surfaces()) s.sync();
	ui.update();
}
export function presence() {
	const feedback = (thread: string, n: number, text: string) => {
		reaction(thread, n, text);
		for (const surface of surfaces())
			if (surface.thread === thread && surface.shown) {
				surface.last = text;
				surface.mode = n;
				void surface.flush();
			}
	};
	capabilities(feedback);
	ui.panel({ id: "buddy", title: "Buds", icon: "paw", render: ({ thread }) => surfaceOf(panels, false, thread).view(thread) });
	ui.sidebarFooter({
		id: "companion",
		title: "Buds companion",
		icon: "paw",
		popover: ({ thread }) => surfaceOf(sides, true, thread).render(thread),
	});
	try {
		on("event", (e) => {
			if (e.thread && (e.type === "thread.archived" || e.type === "thread.deleted")) forget(e.thread);
			if (e.type === "project.removed") {
				pruneNotes(read(), e.data.ID);
				for (const item of history()) if (item.project === e.data.ID) forget(item.thread);
				for (const p of read().profiles) if (routines().some((r) => r.project === e.data.ID && r.bud === p.id)) routine(p, "", "");
			}
			if (e.type === "project.removed" && bound("project", e.data.ID)) bind("project", e.data.ID, "", read());
			if (!e.thread) return;
			if (e.type === "plan.updated") progress(e.thread, e.data.Entries || []);
			if (e.type === "item.added" && e.data.Item?.plan) progress(e.thread, e.data.Item.plan);
			if (e.type === "thread.ran") progress(e.thread, []);
			if (e.type === "turn.ended" || e.type === "thread.renamed" || e.type === "thread.titled") {
				if (job(e.thread)) void sampleJob(e.thread);
			}
			if ((e.type === "thread.created" || e.type === "thread.forked") && e.data.Thread) {
				const t = e.data.Thread,
					id = bound("project", t.projectId);
				if (id) track(t.id, t.projectId, t.title, id);
			}
			// Assistant item boundaries are enough. Ignore token deltas and content.
			if (e.type === "item.added" && e.data.Item?.kind === "assistant") {
				if (job(e.thread)) stateOf(e.thread, { status: "running" }, "typing");
				for (const surface of surfaces()) surface.tool(e.thread, e.data.Item.id, "typing", "in_progress");
			}
			if (e.type === "item.done") {
				for (const surface of surfaces()) if (surface.kind === "typing") surface.tool(e.thread, e.data.ID, "typing", "completed");
			}
			const tool = e.type === "item.added" ? e.data.Item?.tool : e.type === "tool.updated" ? e.data.Call : undefined;
			if (tool && job(e.thread)) {
				const kind = toolKind(tool.Kind, tool.Input, tool.Title);
				if (tool.Status === "pending" || tool.Status === "in_progress") stateOf(e.thread, { status: "running" }, kind);
				if (tool.Status === "failed" || tool.Status === "completed") {
					if (kind === "test" || kind === "build") {
						const failed = tool.Status === "failed",
							message = (kind === "test" ? "Tests" : "Build") + (failed ? " failed" : " passed");
						feedback(e.thread, failed ? 10 : 3, message);
					} else void sampleJob(e.thread);
				}
			}

			if (e.type === "thread.deleted" && e.thread && bound("thread", e.thread)) bind("thread", e.thread, "", read());

			const panel = panels.get(e.thread),
				side = sides.get(e.thread);
			if (!panel && !side) return;
			if (e.type === "item.added" && e.data.Item?.tool) {
				const { id, tool } = e.data.Item;
				panel?.tool(e.thread, id, toolKind(tool.Kind, tool.Input, tool.Title), tool.Status);
				side?.tool(e.thread, id, toolKind(tool.Kind, tool.Input, tool.Title), tool.Status);
			} else if (e.type === "tool.updated") {
				const { ID, Call } = e.data;
				panel?.tool(e.thread, ID, toolKind(Call.Kind, Call.Input, Call.Title), Call.Status);
				side?.tool(e.thread, ID, toolKind(Call.Kind, Call.Input, Call.Title), Call.Status);
			}
		});
		on("live", ({ thread, live }) => {
			const row = job(thread);
			if (row) {
				if (live.status === "idle" || live.asking || live.status === "waiting") {
					if (live.status === "idle" ? [2, 4, 5, 6, 8, 9].includes(row.mode) : row.mode !== 6) void sampleJob(thread);
				} else if (!(live.running && [4, 5, 8, 9].includes(row.mode))) stateOf(thread, live);
			}
			panels.get(thread)?.update(thread, live);
			sides.get(thread)?.update(thread, live);
		});
		on("attention", ({ thread }) => {
			if (job(thread)) void sampleJob(thread);
			panels.get(thread)?.sample();
			sides.get(thread)?.sample();
		});
	} catch {
		/* Optional read access. The characters still work without it. */
	}
}
