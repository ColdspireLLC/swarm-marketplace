// The Backups view's schedules (Proxmox's backup jobs): each one's time
// in words, its guests, where to, how many it keeps, and whether it's on;
// turned on and off, made and changed in a dialog, deleted after asking,
// and run now. Under them, the guests no schedule backs up, each a click
// from its backups.
import { ui, type Child } from "swarm";
import * as api from "./pve";
import * as jobs from "./jobs";
import { conn, guests, message, openedGuest, readAllBackups, state, storages } from "./store";
import { current } from "./servers";
import { faint, line, list, phone, problem, rowOf, sectionHead, tabs } from "./view";
import { closeDialog, confirmDialog, dialogButton, dialogFrame, showDialog } from "./dialog";
import { rowBones } from "./bones";
import { doingIn, run, workStrip } from "./work";

/** The schedules and the guests none backs up, as last read, and of which server. */
const sched = {
	server: "",
	list: undefined as jobs.Job[] | undefined,
	err: "",
	none: undefined as { vmid: number | string; name?: string; type?: string }[] | undefined,
	noneErr: "",
	at: 0,
	reading: false,
};

/** How old what's read is, as the view shows, before it's read again. */
const STALE = 60_000;

export async function readJobs() {
	const c = conn();
	if (!c || sched.reading) return;
	const server = current()?.id ?? "";
	sched.reading = true;
	sched.at = Date.now();
	ui.update();
	const [l, n] = await Promise.allSettled([jobs.jobs(c), jobs.notBackedUp(c)]);
	if ((current()?.id ?? "") === server) {
		if (l.status === "fulfilled") {
			sched.list = l.value;
			sched.err = "";
		} else sched.err = message(l.reason);
		if (n.status === "fulfilled") {
			sched.none = n.value;
			sched.noneErr = "";
		} else sched.noneErr = message(n.reason);
	}
	sched.reading = false;
	ui.update();
}

/** Who a job backs up, in a sentence's middle: all guests, web and db. */
const whom = (j: jobs.Job) => {
	const w = jobs.guestsWords(j, state.list ?? []);
	return w.startsWith("All ") ? `a${w.slice(1)}` : w;
};
const next = (t: number | undefined) => (t ? new Date(t * 1000).toLocaleString(undefined, { weekday: "short", hour: "2-digit", minute: "2-digit" }) : "");

function toggle(j: jobs.Job, on: boolean) {
	j.enabled = on ? 1 : 0;
	void run("jobs", `Turning ${jobs.scheduleInSentence(j.schedule)} ${on ? "on" : "off"}`, async (c) => {
		await jobs.enableJob(c, j.id, on);
		return null;
	}, `Turned the schedule ${on ? "on" : "off"}`, readJobs);
}

/** Runs a job now, on each node with its guests; a mode that takes them down asks first. */
function runNow(j: jobs.Job) {
	const go = () =>
		void run(`job:${j.id}`, `Backing up ${whom(j)} to ${j.storage}`, async (c) => (await jobs.runJob(c, j, state.list ?? [])).map((s) => s.upid), `Backed up ${whom(j)} to ${j.storage}`, readAllBackups);
	if (j.mode === "stop" || j.mode === "suspend")
		return confirmDialog("Run it now?", j.mode === "stop" ? `Each guest it backs up is shut down while it's backed up, and started again after: what they serve is down a while.` : `Each guest it backs up is paused while it's backed up: what they serve stops a while.`, "Run now", go, { tone: "amber" });
	go();
}

function askDelete(j: jobs.Job) {
	confirmDialog(
		"Delete this schedule?",
		`${jobs.scheduleWords(j.schedule)}, ${whom(j)} to ${j.storage}: it stops running. The backups it made stay.`,
		"Delete schedule",
		() => void run("jobs", "Deleting the schedule", async (c) => {
			await jobs.deleteJob(c, j.id);
			return null;
		}, "Deleted the schedule", readJobs),
		{ keep: "Keep it" },
	);
}

function jobRow(j: jobs.Job): Child {
	const on = jobs.jobOn(j);
	const words = jobs.scheduleWords(j.schedule);
	const said = jobs.scheduleInSentence(j.schedule);
	const running = doingIn(`job:${j.id}`).length > 0;
	const keep = jobs.keepWords(jobs.parseKeep(j["prune-backups"]));
	return (
		<ui.box key={j.id} style={{ ...rowOf(), hover: {} }}>
			<ui.icon icon="calendar" style={{ width: 15, height: 15, color: on ? "text2" : "text3", flexShrink: 0, alignSelf: "flex-start", marginTop: 2 }} />
			<ui.box style={{ flex: 1, minWidth: 0, gap: 2 }}>
				<ui.text style={{ fontWeight: 500, ...line, color: on ? "text" : "text3" }}>{words}</ui.text>
				{/* A phone's narrow row wraps what it backs up, where and how many it keeps, rather than cut it short. */}
				<ui.text style={{ ...faint, ...line, ...(phone.on ? { whiteSpace: "normal" } : {}) }}>{[jobs.guestsWords(j, state.list ?? []), `to ${j.storage ?? "?"}`, jobs.modeWords(j.mode).toLowerCase(), keep.replace(/^Keeps /, "keeps ")].join(" · ")}</ui.text>
				{j.comment ? <ui.text style={{ ...faint, ...line }}>{j.comment}</ui.text> : null}
			</ui.box>
			{running ? <ui.spinner /> : on && j["next-run"] && !phone.on ? <ui.text style={faint}>{`Next ${next(j["next-run"])}`}</ui.text> : null}
			<ui.toggle tooltip={`${on ? "Turn off" : "Turn on"} ${said}`} checked={on} onChange={(v) => toggle(j, v)} />
			<ui.menu label="" icon="more" kind="ghost" tooltip={`Act on ${said}`}>
				<ui.item icon="play" label="Run now" disabled={running} onClick={() => runNow(j)} />
				<ui.item icon="pencil" label="Edit…" onClick={() => jobDialog(j)} />
				<ui.separator />
				<ui.item icon="trash" label="Delete…" danger onClick={() => askDelete(j)} />
			</ui.menu>
		</ui.box>
	);
}

/** The Backups view's schedules, and the guests none backs up. */
export function scheduleSections(open: string, openIn: (id: string) => void): Child {
	const server = current()?.id ?? "";
	if (sched.server !== server) {
		Object.assign(sched, { server, list: undefined, err: "", none: undefined, noneErr: "", at: 0 });
	}
	if (!sched.reading && (!sched.at || Date.now() - sched.at > STALE)) void readJobs();
	const byId = new Map(guests().map((g) => [g.vmid, g]));
	const left = (sched.none ?? []).map((x) => byId.get(Number(x.vmid))).filter((g): g is api.Guest => !!g).sort((a, b) => a.vmid - b.vmid);
	return (
		<ui.box style={{ gap: 18 }}>
			<ui.box style={{ gap: 6 }}>
				{sectionHead("Schedules", <ui.button key="new" size="sm" icon="plus" disabled={!sched.list} onClick={() => jobDialog()}>New schedule</ui.button>)}
				{workStrip("jobs")}
				{sched.err && !sched.list ? problem(sched.err) : null}
				{!sched.list && !sched.err ? rowBones([44, 36], { badge: false }) : null}
				{sched.list && !sched.list.length ? <ui.text style={{ fontSize: "small", color: "text2", paddingLeft: phone.on ? 4 : 0 }}>No backups run on a schedule yet.</ui.text> : null}
				{sched.list?.length ? list(sched.list.map(jobRow)) : null}
			</ui.box>
			{left.length ? (
				<ui.box style={{ gap: 6 }}>
					{sectionHead("Not in any schedule")}
					{list(
						left.map((g) => (
							<ui.pressable
								key={g.id}
								label={`${api.guestName(g)}, in no schedule`}
								checked={open === g.id}
								onClick={() => {
									openedGuest(g).tab = "backups";
									openIn(g.id);
								}}
								style={rowOf()}
							>
								<ui.icon icon={g.type === "qemu" ? "monitor" : "box"} style={{ width: 15, height: 15, color: "text2", flexShrink: 0, alignSelf: "flex-start", marginTop: 2 }} />
								<ui.box style={{ flex: 1, minWidth: 0, gap: 2 }}>
									<ui.text style={{ fontWeight: 500, ...line }}>{api.guestName(g)}</ui.text>
									<ui.text style={{ ...faint, ...line }}>{[String(g.vmid), g.node, g.template ? "template" : ""].filter(Boolean).join(" · ")}</ui.text>
								</ui.box>
								<ui.icon icon="chevron-right" style={{ width: 14, height: 14, color: "text3", flexShrink: 0 }} />
							</ui.pressable>
						)),
					)}
				</ui.box>
			) : sched.noneErr && sched.list ? (
				<ui.text style={{ ...faint, whiteSpace: "normal" }}>{`Which guests no schedule backs up couldn't be read: ${sched.noneErr}`}</ui.text>
			) : null}
		</ui.box>
	);
}

// ---- A schedule made or changed ----

const labelled = (label: string, child: Child, hint?: string, bad = false): Child => (
	<ui.box key={label} style={{ gap: 6, minWidth: 0 }}>
		<ui.text style={{ fontSize: "small", fontWeight: 500, color: "text2" }}>{label}</ui.text>
		{child}
		{hint ? <ui.text style={{ fontSize: "small", color: bad ? "red" : "text3" }}>{hint}</ui.text> : null}
	</ui.box>
);
const row = (key: string, ...kids: Child[]): Child => <ui.box key={key} style={{ flexDirection: "row", gap: 12, flexWrap: "wrap" }}>{kids}</ui.box>;
/** Cells in rows of so many, each an equal share of its row's width. */
function grid(key: string, cells: Child[], per: number, gap = 12): Child {
	const rows: Child[] = [];
	for (let i = 0; i < cells.length; i += per)
		rows.push(
			<ui.box key={`${key}${i}`} style={{ flexDirection: "row", gap }}>
				{Array.from({ length: per }, (_, j) => <ui.box key={j} style={{ flex: 1, flexBasis: 0, minWidth: 0 }}>{cells[i + j] ?? null}</ui.box>)}
			</ui.box>,
		);
	return <ui.box key={key} style={{ gap: 6 }}>{rows}</ui.box>;
}
const pick = { marginLeft: -8, alignSelf: "flex-start" as const, maxWidth: "100%" as const };

/** The storages backups can go to, each once: a Proxmox Backup Server's first. */
function backupTargets(): { name: string; pbs: boolean; label: string }[] {
	const out = new Map<string, { name: string; pbs: boolean; nodes: string[]; shared: boolean }>();
	for (const s of storages().filter((x) => (x.content ?? "").split(",").includes("backup"))) {
		const had = out.get(s.storage!);
		if (had) had.nodes.push(s.node!);
		else out.set(s.storage!, { name: s.storage!, pbs: s.plugintype === "pbs", nodes: [s.node!], shared: !!s.shared });
	}
	return [...out.values()]
		.sort((a, b) => Number(b.pbs) - Number(a.pbs) || a.name.localeCompare(b.name))
		.map((s) => ({ name: s.name, pbs: s.pbs, label: s.pbs ? `${s.name} (Proxmox Backup Server)` : s.shared ? s.name : `${s.name} (${s.nodes.join(", ")})` }));
}

/** A new schedule, or was changed: when, which guests, where to, how, how many it keeps. */
function jobDialog(was?: jobs.Job) {
	const d = jobs.draftOf(was);
	const p = jobs.presetOf(d.schedule);
	const f = { preset: p.preset, day: p.preset === "weekly" ? p.day : ("sun" as jobs.Day), time: p.preset === "custom" ? "02:00" : p.time, text: p.preset === "custom" ? p.text : d.schedule };
	const targets = backupTargets();
	if (was?.storage && !targets.some((t) => t.name === was.storage)) targets.push({ name: was.storage, pbs: false, label: was.storage });
	if (!d.storage) d.storage = targets[0]?.name ?? "";
	const all = guests().slice().sort((a, b) => a.vmid - b.vmid);
	showDialog("job", () => {
		d.schedule = jobs.scheduleOf(f);
		const timeBad = f.preset !== "custom" && !jobs.timeOk(f.time);
		const why = timeBad ? "A time: 02:00." : jobs.draftProblem(d);
		const words = jobs.scheduleWords(d.schedule);
		const save = () => {
			if (why) return;
			const form = jobs.jobForm(d, was, targets.find((t) => t.name === d.storage)?.pbs ?? false);
			closeDialog("job");
			void run("jobs", was ? "Saving the schedule" : "Adding the schedule", async (c) => {
				if (was) await jobs.setJob(c, was.id, form);
				else await jobs.addJob(c, form);
				return null;
			}, was ? "Saved the schedule" : "Added the schedule", readJobs);
		};
		const when =
			f.preset === "custom"
				? labelled("Calendar event", <ui.field key="text" value={f.text} placeholder="mon..fri 21:00" onChange={(v) => void (f.text = v)} onSubmit={save} style={{ fontFamily: "mono" }} />, f.text.trim() && words !== f.text.trim() ? `${words}.` : "As Proxmox writes one: mon..fri 21:00, */6:00, sat 03:30.")
				: row(
						"when",
						f.preset === "weekly" ? <ui.box key="day" style={{ width: 150, flexShrink: 0 }}>{labelled("On", <ui.select label="Day" value={f.day} options={(Object.keys(jobs.DAY_NAMES) as jobs.Day[]).map((x) => ({ value: x, label: `${jobs.DAY_NAMES[x]}s` }))} onChange={(v) => void (f.day = v as jobs.Day)} style={pick} />)}</ui.box> : null,
						<ui.box key="at" style={{ width: 120 }}>{labelled("At", <ui.field key="time" value={f.time} placeholder="02:00" onChange={(v) => void (f.time = v)} onSubmit={save} />, timeBad ? "A time: 02:00." : undefined, timeBad)}</ui.box>,
						timeBad ? null : <ui.box key="words" style={{ flex: 1, minWidth: 120, justifyContent: "flex-end", paddingBottom: 8 }}><ui.text style={faint}>{`${words}.`}</ui.text></ui.box>,
					);
		const keepNumber = (k: keyof jobs.Draft["keep"], label: string) => (
			<ui.box key={k} style={{ minWidth: 0 }}>
				{labelled(label, <ui.number label={`Keep ${label.toLowerCase()}`} value={d.keep[k]} min={0} max={9999} step={1} onChange={(v) => void (d.keep[k] = Math.max(0, Math.floor(v || 0)))} />)}
			</ui.box>
		);
		const whichOptions = [{ value: "all", label: "All guests" }, { value: "some", label: "Some" }, ...(was?.pool ? [{ value: "pool", label: `Pool ${was.pool}` }] : [])];
		return dialogFrame({
			title: was ? "Change the schedule" : "New backup schedule",
			body: [
				tabs("preset", "When", f.preset, [{ value: "daily", label: "Every day" }, { value: "weekly", label: "Once a week" }, { value: "custom", label: "Custom" }], (v) => {
					if (v === "custom" && f.preset !== "custom") f.text = jobs.scheduleOf(f);
					f.preset = v as typeof f.preset;
				}, { fill: true }),
				when,
				labelled(
					"Back up",
					<ui.box key="which" style={{ gap: 10 }}>
						{tabs("which", "Which guests", d.which, whichOptions, (v) => void (d.which = v as jobs.Draft["which"]), { fill: true })}
						{d.which === "some" ? (
							grid(
								"guests",
								all.map((g) => <ui.checkbox key={g.id} label={`${api.guestName(g)} (${g.vmid})`} checked={d.vmids.includes(g.vmid)} onChange={(v) => void (d.vmids = v ? [...d.vmids, g.vmid] : d.vmids.filter((x) => x !== g.vmid))} />),
								phone.on ? 1 : 2,
							)
						) : null}
					</ui.box>,
					d.which === "all" && was?.exclude ? `Not ${was.exclude.split(",").map((id) => api.guestName(all.find((g) => g.vmid === Number(id)) ?? { vmid: Number(id) })).join(", ")}, as before.` : undefined,
				),
				grid(
					"where",
					[labelled("To", targets.length ? <ui.select label="Storage" value={d.storage} options={targets.map((t) => ({ value: t.name, label: t.label }))} onChange={(v) => void (d.storage = v)} style={pick} /> : <ui.text style={{ color: "text2" }}>No storage takes backups.</ui.text>),
					labelled("Mode", <ui.select label="Mode" value={d.mode} options={[{ value: "snapshot", label: "Snapshot: they keep running" }, { value: "suspend", label: "Suspend: each paused a while" }, { value: "stop", label: "Stop: each shut down a while" }]} onChange={(v) => void (d.mode = v as api.BackupMode)} style={pick} />)],
					phone.on ? 1 : 2,
				),
				labelled(
					"Keep",
					grid("keep", [keepNumber("last", "Last"), keepNumber("daily", "Daily"), keepNumber("weekly", "Weekly"), keepNumber("monthly", "Monthly")], phone.on ? 2 : 4),
					d.keep.last || d.keep.daily || d.keep.weekly || d.keep.monthly ? `${jobs.keepWords({ "keep-last": d.keep.last, "keep-daily": d.keep.daily, "keep-weekly": d.keep.weekly, "keep-monthly": d.keep.monthly })}; older ones are deleted.` : "None set: the storage's own retention.",
				),
				labelled("Notes", <ui.field key="notes" value={d.notes} placeholder="{{guestname}}" onChange={(v) => void (d.notes = v)} onSubmit={save} />, "Each backup's: {{guestname}}, {{vmid}}, {{node}} and {{cluster}} are filled in."),
				labelled("Comment", <ui.field key="comment" value={d.comment} placeholder="What it's for (optional)" onChange={(v) => void (d.comment = v)} onSubmit={save} />),
			],
			actions: [dialogButton("Cancel", () => closeDialog("job"), "ghost"), dialogButton(was ? "Save" : "Add schedule", save, "primary", !!why)],
		});
	});
}
