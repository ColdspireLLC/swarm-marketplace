// What changes a guest beyond its power: its backups (back up now,
// restore, delete), a clone, a move to another node, and its settings
// (name, cores, memory, start at boot, tags). Each is a form over the
// dialog, or a question before what can't be undone.
import { ui, type Child } from "swarm";
import * as api from "./pve";
import type { Backup, Guest } from "./pve";
import { act, storages, conn, guests, nodes, openedGuest, readAllBackups, readBackupStores, readGuest, readGuestBackups, state, TASK_POLL, type GuestForm, type OpenedGuest } from "./store";
import { tabs, badge, faint, line, list, meter, phone, problem, refresh, rowOf, sectionHead } from "./view";
import { closeDialog, confirmDialog, dialogButton, dialogFrame, showDialog } from "./dialog";
import { bone, pickBone, rowBones } from "./bones";
import { scheduleSections } from "./schedules";

/** Nodes online, other than this one: where a guest can move or be cloned to. */
export const otherNodes = (node: string) => nodes().filter((n) => n.status === "online" && n.node !== node).map((n) => n.node!);

const hostOk = (s: string) => /^[a-zA-Z0-9]([a-zA-Z0-9.-]{0,61}[a-zA-Z0-9])?$/.test(s);
const vmidOk = (s: string) => /^\d+$/.test(s) && Number(s) >= 100 && Number(s) <= 999_999_999 && !guests().some((g) => g.vmid === Number(s));

/** Where a guest a form made opens (a clone, a restore as new): the page says, as it renders. */
let goTo: (id: string) => void = () => undefined;
export const setGo = (go: (id: string) => void) => void (goTo = go);

/** Opens a form over a guest, in a dialog, with what it starts from. */
export function openForm(g: Guest, o: OpenedGuest, kind: GuestForm["kind"], volid = "") {
	openFormState(g, o, kind, volid);
	showDialog("form", () => guestForm(g, o, (id) => goTo(id)), () => void (o.form = undefined));
}

function openFormState(g: Guest, o: OpenedGuest, kind: GuestForm["kind"], volid: string) {
	o.actErr = "";
	const c = conn();
	if (kind === "backup") {
		void readBackupStores(g.node);
		o.form = { kind, storage: "", mode: "snapshot" };
	} else if (kind === "clone") {
		const f: GuestForm = { kind, newid: "", name: `${g.name ?? g.vmid}-clone`, full: !g.template, target: g.node };
		o.form = f;
		if (c) void api.nextId(c).then((id) => {
			if (o.form === f && !f.newid) f.newid = String(id);
			ui.update();
		}).catch(() => undefined);
	} else if (kind === "migrate") {
		o.form = { kind, target: otherNodes(g.node)[0] ?? "" };
	} else if (kind === "edit") {
		o.form = { kind, filled: false, name: "", cores: 1, memory: 0, onboot: false, tags: "" };
		fillEdit(g, o);
		if (!o.config) void readGuest(g, o);
	} else {
		const f: GuestForm = { kind, volid, asNew: true, newid: "" };
		o.form = f;
		if (c) void api.nextId(c).then((id) => {
			if (o.form === f && !f.newid) f.newid = String(id);
			ui.update();
		}).catch(() => undefined);
	}
}

/**
 * Fills the Edit form from its configuration, once that's read: before, its cores and "start when its node starts" would
 * be guesses, and Save would send them as changes.
 */
function fillEdit(g: Guest, o: OpenedGuest) {
	const f = o.form;
	const cfg = o.config;
	if (f?.kind !== "edit" || f.filled || !cfg) return;
	Object.assign(f, { filled: true, name: g.name ?? "", cores: Number(cfg.cores ?? coresAll(g)), memory: api.gibOf(Number(cfg.memory ?? 512)), onboot: String(cfg.onboot ?? "0") === "1", tags: api.tagsOf(g).join(" ") });
}

/** A guest's cores where its configuration says none: a VM has 1; a container may use all its node's. */
const coresAll = (g: Guest) => (g.type === "lxc" ? (nodes().find((n) => n.node === g.node)?.maxcpu ?? g.maxcpu ?? 1) : 1);

/** Closes a guest's form, as its action ends well. */
const close = (o: OpenedGuest) => () => {
	o.form = undefined;
	closeDialog("form");
};

/**
 * A form's dialog. What runs long (a backup, a clone, a move, a restore)
 * closes it as it starts, and the guest's pane follows it; what's quick
 * (an edit) keeps it open, busy, until it's done or says why not.
 */
function formCard(title: string, children: Child[], submit: { label: string; busy: string; disabled: boolean; run: () => void; stay?: boolean }, o: OpenedGuest): Child {
	return dialogFrame({
		title,
		body: [...children, submit.stay && o.actErr ? problem(o.actErr) : null],
		actions: [
			dialogButton("Cancel", () => closeDialog("form"), "ghost"),
			dialogButton(submit.stay && o.busy ? submit.busy : submit.label, () => {
				if (!submit.stay) o.actErr = "";
				submit.run();
				if (!submit.stay) closeDialog("form");
			}, "primary", submit.disabled || !!o.busy),
		],
	});
}

const labelled = (label: string, child: Child, hint?: string): Child => (
	<ui.box key={label} style={{ gap: 6 }}>
		<ui.text style={{ fontSize: "small", fontWeight: 500, color: "text2" }}>{label}</ui.text>
		{child}
		{hint ? <ui.text style={{ fontSize: "small", color: "text3" }}>{hint}</ui.text> : null}
	</ui.box>
);

/** A select at the start of its line, its words in line with its label. */
const pick = { alignSelf: "flex-start" as const, marginLeft: -8 };

const fieldError = (text: string): Child => <ui.text style={{ fontSize: "small", color: "red" }}>{text}</ui.text>;

/** The form open over a guest, if one is. go opens a guest made by it (a clone, a restore as new). */
export function guestForm(g: Guest, o: OpenedGuest, go: (id: string) => void): Child {
	const f = o.form;
	if (!f) return null;
	const name = api.guestName(g);
	const running = g.status === "running";
	if (f.kind === "backup") {
		const stores = state.backupStores.get(g.node);
		if (stores && stores.length && !stores.some((s) => s.storage === f.storage)) f.storage = stores.find((s) => s.type === "pbs")?.storage ?? stores[0]!.storage;
		const store = stores?.find((s) => s.storage === f.storage);
		// Read yet, or not: the form is whole from the first, a bone where the storage will be.
		const read = stores !== undefined;
		const readErr = state.backupStoresErr.get(g.node);
		return formCard(
			`Back up ${name}`,
			readErr
				? [problem(`Couldn't read where ${g.node} backs up to: ${readErr}`)]
				: read && !stores.length
					? [problem(`No storage of ${g.node} takes backups: give one the Backup content in Proxmox, Datacenter, Storage.`)]
					: [
						labelled("To", read ? <ui.select style={pick} label="Storage" value={f.storage} options={stores.map((s) => ({ value: s.storage, label: `${s.storage}${s.total ? ` (${api.bytes(s.avail)} free)` : ""}` }))} onChange={(v) => void (f.storage = v)} /> : pickBone()),
						labelled(
							"Mode",
							<ui.select
								style={pick}
								label="Mode"
								value={f.mode}
								options={[
									{ value: "snapshot", label: "Snapshot: it keeps running" },
									{ value: "suspend", label: "Suspend: paused while it's copied" },
									{ value: "stop", label: "Stop: shut down, then started again" },
								]}
								onChange={(v) => void (f.mode = v as api.BackupMode)}
							/>,
							store?.type === "pbs" ? "To Proxmox Backup Server: only what changed since the last one is sent." : read ? "Compressed with zstd." : " ",
						),
					],
			{ label: "Start backup", busy: "Backing up…", disabled: !store, run: () => void act(g, o, "backup", (c) => api.backupNow(c, g, f.storage, f.mode, store?.type === "pbs"), `Backed up ${name} to ${f.storage}`, () => readGuestBackups(g, o), close(o)) },
			o,
		);
	}
	if (f.kind === "clone") {
		const targets = [g.node, ...otherNodes(g.node)];
		const idErr = f.newid && !vmidOk(f.newid) ? (guests().some((x) => x.vmid === Number(f.newid)) ? `${f.newid} is taken.` : "A vmid is a number from 100.") : "";
		const nameErr = f.name && !hostOk(f.name) ? "A name is letters, digits, - and ., as a host's." : "";
		return formCard(
			g.template ? `New guest from ${name}` : `Clone ${name}`,
			[
				<ui.box key="row" style={{ flexDirection: phone.on ? "column" : "row", gap: 12 }}>
					<ui.box style={{ width: phone.on ? undefined : 120 }}>{labelled("vmid", <ui.field key="newid" value={f.newid} placeholder="Next free" onChange={(v) => void (f.newid = v.trim())} />)}</ui.box>
					<ui.box style={{ flex: 1, minWidth: 0 }}>{labelled("Name", <ui.field key="clonename" value={f.name} placeholder={`${g.name ?? g.vmid}-clone`} onChange={(v) => void (f.name = v.trim())} />)}</ui.box>
				</ui.box>,
				idErr ? fieldError(idErr) : null,
				nameErr ? fieldError(nameErr) : null,
				targets.length > 1 ? labelled("On", <ui.select style={pick} label="Node" value={f.target} options={targets.map((n) => ({ value: n, label: n === g.node ? `${n} (where it is)` : n }))} onChange={(v) => void (f.target = v)} />) : null,
				g.template
					? <ui.checkbox key="full" label="A full copy, apart from the template's disks" checked={f.full} onChange={(v) => void (f.full = v)} />
					: <ui.text key="full" style={{ fontSize: "small", color: "text3" }}>{running && g.type === "lxc" ? "A full copy of its disks, from a snapshot taken for it as it runs and deleted after: it takes as long as copying them." : `A full copy of its disks${running ? ", taken as it runs" : ""}: it takes as long as copying them.`}</ui.text>,
			],
			{
				label: g.template ? "Create" : "Clone",
				busy: g.template ? "Creating…" : "Cloning…",
				disabled: !vmidOk(f.newid) || !!nameErr,
				run: () => {
					const id = Number(f.newid);
					void act(g, o, "clone", (c) => api.clone(c, g, id, f.name, f.full, f.target, TASK_POLL.every), `${g.template ? "Created" : "Cloned to"} ${f.name || id} (${id})`, undefined, () => {
						o.form = undefined;
						go(`${g.type}/${id}`);
					});
				},
			},
			o,
		);
	}
	if (f.kind === "migrate") {
		const targets = otherNodes(g.node);
		return formCard(
			`Move ${name} to another node`,
			[
				labelled("To", <ui.select style={pick} label="Node" value={f.target} options={targets.map((n) => ({ value: n, label: n }))} onChange={(v) => void (f.target = v)} />),
				<ui.text key="how" style={{ fontSize: "small", color: "text3" }}>
					{running ? (g.type === "qemu" ? "It moves as it runs: its memory, then its local disks, are copied over while it keeps serving." : "It stops, moves, and starts again there.") : "Its configuration and local disks are copied over."}
				</ui.text>,
			],
			{ label: "Move", busy: "Moving…", disabled: !f.target, run: () => void act(g, o, "migrate", (c) => api.migrate(c, g, f.target, running), `Moved ${name} to ${f.target}`, undefined, close(o)) },
			o,
		);
	}
	if (f.kind === "edit") {
		fillEdit(g, o);
		const cfg = o.config ?? {};
		const maxCores = nodes().find((n) => n.node === g.node)?.maxcpu ?? 512;
		const cores = f.cores;
		const mem = Math.round(f.memory * 1024);
		const tags = f.tags.split(/[\s,;]+/).filter(Boolean);
		const errs = [
			f.name && !hostOk(f.name) ? "A name is letters, digits, - and ., as a host's." : "",
			!Number.isInteger(cores) || cores < 1 || cores > maxCores ? `Cores are 1 to ${maxCores}, as ${g.node} has.` : "",
			mem < 16 ? "Memory is 16 MiB or more." : "",
			tags.some((t) => !api.tagOk(t)) ? "A tag is letters, digits and - _ + ." : "",
		].filter(Boolean);
		const ch: api.Changes = {};
		if (f.name && f.name !== (g.name ?? "")) ch.name = f.name;
		if (cores !== Number(cfg.cores ?? coresAll(g))) ch.cores = cores;
		if (mem !== Number(cfg.memory ?? 512)) ch.memory = mem;
		if (f.onboot !== (String(cfg.onboot ?? "0") === "1")) ch.onboot = f.onboot;
		if (tags.join(";") !== api.tagsOf(g).join(";")) ch.tags = tags;
		const changed = f.filled && Object.keys(ch).length > 0;
		return formCard(
			`Edit ${name}`,
			!f.filled
				? [o.configErr ? problem(o.configErr) : <ui.box key="bones" style={{ gap: 12 }}>{rowBones([46, 38], {})}</ui.box>]
				: [
				labelled("Name", <ui.field key="editname" value={f.name} placeholder={String(g.vmid)} onChange={(v) => void (f.name = v.trim())} />),
				<ui.box key="res" style={{ flexDirection: phone.on ? "column" : "row", gap: 12 }}>
					<ui.box style={{ flex: 1 }}>{labelled("Cores", <ui.number label="Cores" value={cores} min={1} max={maxCores} step={1} onChange={(v) => void (f.cores = v)} />)}</ui.box>
					<ui.box style={{ flex: 1 }}>{labelled("Memory", <ui.number label="Memory" value={f.memory} min={0.25} step={0.25} unit="GiB" onChange={(v) => void (f.memory = v)} />)}</ui.box>
				</ui.box>,
				labelled("Tags", <ui.field key="tags" value={f.tags} placeholder="prod web" onChange={(v) => void (f.tags = v)} />, "Separated by spaces."),
				<ui.checkbox key="onboot" label="Start it when its node starts" checked={f.onboot} onChange={(v) => void (f.onboot = v)} />,
				...errs.map((e) => fieldError(e)),
				running && g.type === "qemu" && (ch.cores !== undefined || ch.memory !== undefined) ? <ui.text key="pending" style={{ fontSize: "small", color: "amber" }}>It's running: new cores and memory take hold at its next start, unless hotplug is on for them.</ui.text> : null,
			],
			{
				label: "Save",
				busy: "Saving…",
				disabled: !changed || errs.length > 0,
				stay: true,
				run: () => void act(g, o, "edit", (c) => api.setConfig(c, g, ch).then(() => null), `Saved ${f.name || name}`, () => readGuest(g, o), close(o)),
			},
			o,
		);
	}
	// Restore.
	const b = o.backups?.find((x) => x.volid === f.volid);
	if (!b) return null;
	const storage = g.type === "lxc" ? api.rootStorage(o.config) : undefined;
	const idErr = f.asNew && f.newid && !vmidOk(f.newid) ? (guests().some((x) => x.vmid === Number(f.newid)) ? `${f.newid} is taken.` : "A vmid is a number from 100.") : "";
	return formCard(
		`Restore the backup of ${api.backupWhen(b)}`,
		[
			tabs("how", "Restore", f.asNew ? "new" : "over", [{ value: "new", label: "As a new guest" }, { value: "over", label: `Over ${name}` }], (v) => void (f.asNew = v === "new"), { fill: true }),
			f.asNew
				? labelled("vmid", <ui.field key="restoreid" value={f.newid} placeholder="Next free" onChange={(v) => void (f.newid = v.trim())} />, `A copy of ${name} as it was then, beside it, with new MAC addresses.`)
				: <ui.text key="over" style={{ fontSize: "small", color: running ? "red" : "amber" }}>{running ? `${name} is running: shut it down first.` : `${name}'s disks and configuration are replaced by the backup's: what changed since is lost.`}</ui.text>,
			idErr ? fieldError(idErr) : null,
		],
		{
			label: f.asNew ? "Restore" : `Replace ${name}`,
			busy: "Restoring…",
			disabled: f.asNew ? !vmidOk(f.newid) : running,
			run: () => {
				const id = f.asNew ? Number(f.newid) : g.vmid;
				void act(g, o, "restore", (c) => api.restore(c, g.node, g.type, b.volid, id, { force: !f.asNew, unique: f.asNew, storage }), f.asNew ? `Restored ${name} as ${id}` : `Restored ${name}`, () => readGuest(g, o), () => {
					o.form = undefined;
					if (f.asNew) go(`${g.type}/${id}`);
				});
			},
		},
		o,
	);
}

// ---- The Backups tab ----

function backupRow(g: Guest, o: OpenedGuest, b: Backup): Child {
	const busy = o.busy === `delete-backup:${b.volid}`;
	const verified = b.verification?.state;
	return (
		<ui.box key={b.volid} style={{ minWidth: 0 }}>
			<ui.box style={{ ...rowOf(), hover: {} }}>
				<ui.icon icon="archive" style={{ width: 15, height: 15, color: "text2", flexShrink: 0, alignSelf: "flex-start", marginTop: 2 }} />
				<ui.box style={{ flex: 1, minWidth: 0, gap: 2 }}>
					<ui.text style={{ fontWeight: 500, ...line }}>{api.backupWhen(b)}</ui.text>
					<ui.text style={{ ...faint, ...line }}>{[b.storage, api.bytes(b.size), api.ago(b.ctime), b.notes?.trim() ?? ""].filter(Boolean).join(" · ")}</ui.text>
				</ui.box>
				{b.protected ? badge("muted", "Protected") : null}
				{verified === "failed" ? badge("red", "Verify failed") : verified === "ok" ? badge("green", "Verified") : null}
				{busy ? (
					<ui.spinner />
				) : (
					<ui.menu label="" icon="more" kind="ghost" tooltip={`Act on the backup of ${api.backupWhen(b)}`}>
						<ui.item icon="undo" label="Restore…" onClick={() => openForm(g, o, "restore", b.volid)} />
						<ui.item icon="copy" label="Copy its volume ID" onClick={() => ui.copy(b.volid)} />
						<ui.separator />
						<ui.item icon="trash" label="Delete…" danger disabled={!!b.protected} onClick={() =>
								confirmDialog(`Delete the backup of ${api.backupWhen(b)}?`, `It's gone from ${b.storage}, and can't be restored after.`, "Delete backup", () => void act(g, o, `delete-backup:${b.volid}`, (c) => api.deleteBackup(c, b), "Deleted the backup", () => readGuestBackups(g, o)), { keep: "Keep it" })
							}
						/>
					</ui.menu>
				)}
			</ui.box>
		</ui.box>
	);
}

export function backupsTab(g: Guest, o: OpenedGuest): Child {
	if (o.backups === undefined && !o.backupsErr) void readGuestBackups(g, o);
	return (
		<ui.box style={{ gap: 12 }}>
			{sectionHead(
				"Backups",
				refresh(false, () => void readGuestBackups(g, o)),
				o.form?.kind === "backup" || g.template ? null : <ui.button key="now" size="sm" icon="archive" onClick={() => openForm(g, o, "backup")}>Back up now</ui.button>,
			)}
			{o.backupsErr ? problem(o.backupsErr) : o.backups === undefined ? rowBones([52, 46], { badge: true }) : !o.backups.length ? <ui.text style={{ color: "text3", padding: 12 }}>{`No backups of ${api.guestName(g)} on ${g.node}'s storage.`}</ui.text> : list(o.backups.map((b) => backupRow(g, o, b)))}
		</ui.box>
	);
}

// ---- The Backups view: each guest's last backup ----

const DAY = 86400;

export function backupsView(open: string, openIn: (id: string) => void): Child {
	if (!state.backups && !state.backupsErr) {
		if (!state.backupsReading) void readAllBackups();
		return (
			<ui.box style={{ gap: 14 }}>
				{bone(220, 9)}
				{rowBones([30, 40, 26, 46, 34], { badge: true })}
			</ui.box>
		);
	}
	if (state.backupsErr && !state.backups) return problem(state.backupsErr);
	const all = state.backups ?? [];
	const now = Date.now() / 1000;
	const q = state.search.trim().toLowerCase();
	const rows = guests()
		.filter((g) => !g.template && (!q || [g.name ?? "", String(g.vmid), g.node, g.tags ?? ""].some((s) => s.toLowerCase().includes(q))))
		.map((g) => {
			const mine = all.filter((b) => b.vmid === g.vmid);
			return { g, mine, last: mine[0], size: mine.reduce((a, b) => a + (b.size ?? 0), 0) };
		})
		.sort((a, b) => (a.last?.ctime ?? 0) - (b.last?.ctime ?? 0) || a.g.vmid - b.g.vmid);
	const none = rows.filter((r) => !r.last).length;
	const old = rows.filter((r) => r.last && now - (r.last.ctime ?? 0) > 7 * DAY).length;
	const row = ({ g, mine, last, size }: (typeof rows)[number]) => {
		const age = last ? now - (last.ctime ?? 0) : Infinity;
		return (
			<ui.pressable
				key={g.id}
				label={`${api.guestName(g)}, ${last ? `last backed up ${api.ago(last.ctime)}` : "never backed up"}`}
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
					<ui.text style={{ ...faint, ...line }}>{last ? [`${mine.length} ${mine.length === 1 ? "backup" : "backups"}`, api.bytes(size), [...new Set(mine.map((b) => b.storage))].join(", ")].join(" · ") : `${g.vmid} · ${g.node}`}</ui.text>
				</ui.box>
				{badge(!last ? "amber" : age > 7 * DAY ? "amber" : "green", !last ? "Never" : api.ago(last.ctime))}
			</ui.pressable>
		);
	};
	return (
		<ui.box style={{ gap: 18 }}>
			{state.backupsErr ? problem(state.backupsErr) : null}
			{q ? null : backupStores(all)}
			{q ? null : scheduleSections(open, openIn)}
			<ui.box style={{ gap: 6 }}>
				{sectionHead("Guests")}
				<ui.text style={{ fontSize: "small", color: "text2", paddingLeft: phone.on ? 4 : 0, paddingBottom: 2 }}>
					{none || old ? [none ? `${none} never backed up` : "", old ? `${old} not in the last week` : ""].filter(Boolean).join(", ") + "." : "Every guest was backed up in the last week."}
				</ui.text>
				{rows.length ? list(rows.map(row)) : <ui.text style={{ color: "text3", textAlign: "center", padding: 24 }}>{q ? `Nothing matches ${state.search.trim()}.` : "No VMs or containers yet."}</ui.text>}
			</ui.box>
		</ui.box>
	);
}

/**
 * Where the backups are kept: each storage that takes them (a Proxmox
 * Backup Server's datastore, a directory, an NFS share), how full it is,
 * how many it holds and its newest, and any whose verification failed.
 */
function backupStores(all: Backup[]): Child {
	const seen = new Set<string>();
	const stores = storages().filter((s) => (s.content ?? "").split(",").includes("backup") && s.status === "available" && !seen.has(s.shared ? s.storage! : `${s.node}/${s.storage}`) && (seen.add(s.shared ? s.storage! : `${s.node}/${s.storage}`), true));
	if (!stores.length) return null;
	return (
		<ui.box style={{ gap: 6 }}>
			{sectionHead("Where they're kept")}
			{list(
				stores.map((s) => {
					const mine = all.filter((b) => b.storage === s.storage && (s.shared || b.node === s.node));
					const failed = mine.filter((b) => b.verification?.state === "failed").length;
					const newest = mine.reduce((a, b) => Math.max(a, b.ctime ?? 0), 0);
					const f = api.frac(s.disk, s.maxdisk);
					const pbs = s.plugintype === "pbs";
					return (
						<ui.box key={s.id} style={{ ...rowOf(), hover: {} }}>
							<ui.icon icon={pbs ? "vault" : "hard-drive"} style={{ width: 15, height: 15, color: "text2", flexShrink: 0, alignSelf: "flex-start", marginTop: 2 }} />
							<ui.box style={{ flex: 1, minWidth: 0, gap: 2 }}>
								<ui.text style={{ fontWeight: 500, ...line }}>{s.storage}</ui.text>
								<ui.text style={{ ...faint, ...line, ...(phone.on ? { whiteSpace: "normal" } : {}) }}>{[pbs ? "Proxmox Backup Server" : s.plugintype, s.shared ? "shared" : s.node, `${mine.length} ${mine.length === 1 ? "backup" : "backups"}`, newest ? `newest ${api.ago(newest)}` : ""].filter(Boolean).join(" · ")}</ui.text>
							</ui.box>
							{failed ? badge("red", `${failed} failed verify`) : null}
							<ui.box style={{ width: phone.on ? 70 : 130, gap: 4, flexShrink: 0 }}>
								<ui.text style={{ ...faint, textAlign: "right" }}>{phone.on ? api.pct(f) : `${api.pct(f)} · ${api.bytes(s.maxdisk)}`}</ui.text>
								{meter(f)}
							</ui.box>
						</ui.box>
					);
				}),
			)}
		</ui.box>
	);
}
