// A guest's Hardware tab, each part changed where it shows: its processor
// and memory; its disks (added, grown, moved, their options, detached,
// an unused one attached again or deleted), CD/DVD drives and a
// cloud-init drive; its networks; a VM's PCI devices and cloud-init; its
// options (start at boot and in what order, protection, the guest agent,
// boot order, OS type, machine, a container's features); its notes; and
// its firewall. And what ends a guest as it was: reset, made a template,
// deleted. Each change is a dialog, or asks first where it can't be
// undone; what hw.ts refuses says why in the dialog.
import { ui, type Child, type IconName } from "swarm";
import * as api from "./pve";
import type { Guest } from "./pve";
import * as hw from "./hw";
import { act, conn, nodes, readGuest, readOffer, runTask, state, type OpenedGuest } from "./store";
import { badge, faint, line, list, phone, problem, rowOf, sectionHead } from "./view";
import { closeDialog, confirmDialog, dialogButton, dialogFrame, showDialog } from "./dialog";
import { factBones, pickBone } from "./bones";
import { firewallSection } from "./cluster";

// ---- Pieces ----

const labelled = (label: string, child: Child, hint?: string, bad = false): Child => (
	<ui.box key={label} style={{ gap: 6, minWidth: 0 }}>
		<ui.text style={{ fontSize: "small", fontWeight: 500, color: "text2" }}>{label}</ui.text>
		{child}
		{hint ? <ui.text style={{ fontSize: "small", color: bad ? "red" : "text3" }}>{hint}</ui.text> : null}
	</ui.box>
);
/** Two fields side by side, each half; one over the other on a phone. */
const pair = (...kids: Child[]): Child => (
	<ui.box style={{ flexDirection: phone.on ? "column" : "row", gap: 12 }}>
		{kids.filter(Boolean).map((k, i) => (
			<ui.box key={i} style={phone.on ? { minWidth: 0 } : { flex: 1, minWidth: 0 }}>
				{k}
			</ui.box>
		))}
	</ui.box>
);
const note = (text: string, tone: "amber" | "text3" | "red" = "text3"): Child => <ui.text key={text} style={{ fontSize: "small", color: tone }}>{text}</ui.text>;
const intIn = (n: number, lo: number, hi: number) => Number.isInteger(n) && n >= lo && n <= hi;

/** A row of a section: its icon, what it is and its detail, its badges, and what acts on it. */
function hwRow(p: { key: string; icon: IconName; title: string; detail?: string; badges?: Child[]; end?: Child; dim?: boolean; mono?: boolean }): Child {
	return (
		<ui.box key={p.key} style={{ ...rowOf(), hover: {} }}>
			{/* On its first line beside two; beside one, in line with it. */}
			<ui.icon icon={p.icon} style={{ width: 15, height: 15, color: p.dim ? "text3" : "text2", flexShrink: 0, ...(p.detail ? { alignSelf: "flex-start", marginTop: 2 } : {}) }} />
			<ui.box style={{ flex: 1, minWidth: 0, gap: 2 }}>
				<ui.text style={{ fontWeight: 500, ...line, color: p.dim ? "text3" : "text" }} selectable>{p.title}</ui.text>
				{/* A phone's narrow row wraps what it says, rather than cut it short. */}
				{p.detail ? <ui.text style={{ ...faint, ...line, ...(phone.on ? { whiteSpace: "normal" } : {}), ...(p.mono ? { fontFamily: "mono", fontSize: 11 } : {}) }} selectable>{p.detail}</ui.text> : null}
			</ui.box>
			{p.badges}
			{p.end}
		</ui.box>
	);
}

/** A row's actions: a spinner while one of them runs. */
function rowMenu(o: OpenedGuest, key: string, tooltip: string, items: Child[]): Child {
	if (rowBusy(o, key)) return <ui.spinner />;
	const shown = items.filter(Boolean);
	if (!shown.length) return null;
	return (
		<ui.menu label="" icon="more" kind="ghost" tooltip={tooltip} disabled={!!o.busy}>
			{shown}
		</ui.menu>
	);
}

/** Whether a change to a row (its key) is under way. */
const rowBusy = (o: OpenedGuest, key: string) => o.busy.startsWith(`hw:${key}:`) || o.busy.startsWith(`hwl:${key}:`);

/**
 * Runs a change to a guest's hardware, and reads its configuration again:
 * busy names the row (its key) and what's under way; what runs long (a
 * task: a disk made, moved or grown) says so in the pane's strip, what's
 * quick only by its row's spinner.
 */
function change(g: Guest, o: OpenedGuest, key: string, words: string, start: (c: api.Conn) => Promise<unknown>, done: string, onOk?: () => void, long = false) {
	return act(g, o, `${long ? "hwl" : "hw"}:${key}:${words}`, async (c) => {
		const r = await start(c);
		return typeof r === "string" && /^UPID:/.test(r) ? r : null;
	}, done, () => readGuest(g, o), onOk);
}

/** What's under way, in words, for the pane's strip: a hardware change that runs long says its own. */
export const hwWorking = (busy: string) => (busy.startsWith("hwl:") ? busy.slice(4).split(/:(.*)/s)[1] ?? "" : "");

interface Submit {
	label: string;
	busy: string;
	disabled?: boolean;
	run: () => void;
	/** What runs long (a disk moved, made): the dialog closes as it starts, and the pane follows it. Else it stays, busy, until it's done or says why not. */
	long?: boolean;
	danger?: boolean;
}

/** A hardware dialog: drawn by render, its error under its fields while it stays open. */
function hwDialog(tag: string, o: OpenedGuest, render: () => { title: string; body: Child[]; submit: Submit } | null) {
	o.actErr = "";
	showDialog(tag, () => {
		const d = render();
		if (!d) return null;
		const s = d.submit;
		return dialogFrame({
			title: d.title,
			body: [...d.body, !s.long && o.actErr ? problem(o.actErr) : null],
			actions: [
				dialogButton("Cancel", () => closeDialog(tag), "ghost"),
				dialogButton(!s.long && o.busy ? s.busy : s.label, () => {
					o.actErr = "";
					s.run();
					if (s.long) closeDialog(tag);
				}, s.danger ? "danger" : "primary", !!s.disabled || !!o.busy),
			],
		});
	});
}

/** What the guest's node offers (storages, ISOs, bridges), as last read, and read anew as a dialog opens. */
const offerOf = (g: Guest) => state.offers.get(g.node);
const offerErr = (g: Guest) => state.offersErr.get(g.node);

const storageOption = (s: api.NodeStorage) => ({ value: s.storage, label: `${s.storage}${s.avail !== undefined ? ` (${api.bytes(s.avail)} free)` : ""}` });

// ---- Processor and memory ----

const CPU_TYPES = ["host", "x86-64-v2-AES", "x86-64-v3", "x86-64-v4", "kvm64", "qemu64"];

function resourcesDialog(g: Guest, o: OpenedGuest) {
	const cfg = o.config ?? {};
	const vm = g.type === "qemu";
	const mem0 = Number(cfg.memory ?? 512);
	const cur = cfg.balloon === undefined ? null : Number(cfg.balloon);
	// No floor set, or one at its memory: the floor follows its memory until it's changed.
	const follows = cur === null || cur === mem0;
	// A container with no cores set may use all its node's.
	const allCores0 = !vm && cfg.cores === undefined;
	const f = {
		sockets: Number(cfg.sockets ?? 1),
		allCores: allCores0,
		cores: Number(cfg.cores ?? (vm ? 1 : (nodes().find((n) => n.node === g.node)?.maxcpu ?? 1))),
		cpu: api.parseOpts(String(cfg.cpu ?? "")).head || (vm ? "kvm64" : ""),
		limit: Number(cfg.cpulimit ?? 0),
		// GiB, as they're shown; Proxmox keeps MiB.
		memory: api.gibOf(mem0),
		ballooning: vm && cur !== 0,
		floor: api.gibOf(cur || mem0),
		floorTouched: false,
		swap: api.gibOf(Number(cfg.swap ?? 512)),
	};
	const mib = (gib: number) => Math.round(gib * 1024);
	const cpu0 = f.cpu;
	hwDialog("hw-resources", o, () => {
		const most = nodes().find((n) => n.node === g.node)?.maxcpu ?? 512;
		const errs = [
			!f.allCores && !intIn(f.cores, 1, most) ? `Cores are 1 to ${most}, as ${g.node} has.` : "",
			vm && !intIn(f.sockets, 1, 4) ? "Sockets are 1 to 4." : "",
			!(f.limit >= 0 && f.limit <= most) ? `Its CPU limit is 0 (none) to ${most}.` : "",
			!intIn(mib(f.memory), 16, 16 * 1024 * 1024) ? "Memory is 16 MiB or more." : "",
			vm && f.ballooning && !(follows && !f.floorTouched) && !intIn(mib(f.floor), 16, mib(f.memory)) ? `The least it's given is 16 MiB to its memory, ${api.bytes(mib(f.memory) * 1048576)}.` : "",
			!vm && !intIn(mib(f.swap), 0, 16 * 1024 * 1024) ? "Swap is 0 or more." : "",
		].filter(Boolean);
		const ch: api.Changes = {};
		if (vm ? f.cores !== Number(cfg.cores ?? 1) : f.allCores !== allCores0 || (!f.allCores && f.cores !== Number(cfg.cores))) ch.cores = !vm && f.allCores ? 0 : f.cores;
		if (vm && f.sockets !== Number(cfg.sockets ?? 1)) ch.sockets = f.sockets;
		if (vm && f.cpu !== cpu0) ch.cpu = hw.cpuLine(String(cfg.cpu ?? ""), f.cpu);
		if (f.limit !== Number(cfg.cpulimit ?? 0)) ch.cpulimit = f.limit;
		const memory = mib(f.memory);
		if (memory !== mem0) ch.memory = memory;
		const floor = !f.ballooning ? 0 : follows && !f.floorTouched ? memory : mib(f.floor);
		if (vm) {
			if (!f.ballooning) {
				if (cur !== 0) ch.balloon = 0;
			} else if (floor === memory) {
				if (cur !== null && cur !== memory) ch.balloon = memory;
			} else if (floor !== cur) ch.balloon = floor;
		}
		if (!vm && mib(f.swap) !== Number(cfg.swap ?? 512)) ch.swap = mib(f.swap);
		const changed = Object.values(ch).some((v) => v !== undefined);
		const running = g.status === "running";
		return {
			title: `Processor and memory of ${api.guestName(g)}`,
			body: [
				!vm ? <ui.checkbox key="all" label={`All ${g.node}'s cores, as many as it has`} checked={f.allCores} onChange={(v) => void (f.allCores = v)} /> : null,
				vm || !f.allCores
					? pair(
							vm ? labelled("Sockets", <ui.number label="Sockets" value={f.sockets} min={1} max={4} step={1} onChange={(v) => void (f.sockets = v)} />) : null,
							labelled("Cores", <ui.number label="Cores" value={f.cores} min={1} max={most} step={1} onChange={(v) => void (f.cores = v)} />, vm && f.sockets > 1 ? `${f.cores * f.sockets} in all.` : undefined),
						)
					: null,
				vm
					? labelled("CPU type", <ui.select kind="field" label="CPU type" value={f.cpu} options={[...new Set([...CPU_TYPES, cpu0])].map((t) => ({ value: t, label: t === "host" ? "host (all the node's CPU has)" : t }))} onChange={(v) => void (f.cpu = v)} />, f.cpu === "host" ? "Fastest, but it can't move live to a node with another CPU." : "x86-64-v2-AES moves between most nodes; host is fastest.")
					: null,
				labelled("CPU limit", <ui.number label="CPU limit" value={f.limit} min={0} max={most} step={0.5} unit="cores" onChange={(v) => void (f.limit = v)} />, "0 for none: it may use all its cores."),
				labelled("Memory", <ui.number label="Memory" value={f.memory} min={0.25} step={0.25} unit="GiB" onChange={(v) => void (f.memory = v)} />),
				vm ? <ui.checkbox key="balloon" label="Give the node back memory it doesn't use (ballooning)" checked={f.ballooning} onChange={(v) => void (f.ballooning = v)} /> : null,
				vm && f.ballooning ? labelled("The least it's given", <ui.number label="The least it's given" value={follows && !f.floorTouched ? f.memory : f.floor} min={0.25} max={f.memory} step={0.25} unit="GiB" onChange={(v) => { f.floor = v; f.floorTouched = true; }} />, "Its memory when the node runs short; all of it otherwise.") : null,
				!vm ? labelled("Swap", <ui.number label="Swap" value={f.swap} min={0} step={0.25} unit="GiB" onChange={(v) => void (f.swap = v)} />) : null,
				...errs.map((e) => note(e, "red")),
				running && vm && changed ? note("It's running: new cores and memory take hold at its next start, unless hotplug is on for them.", "amber") : null,
			],
			submit: { label: "Save", busy: "Saving…", disabled: !changed || errs.length > 0, run: () => void change(g, o, "resources", "Saving", (c) => api.setConfig(c, g, ch), `Saved ${api.guestName(g)}'s processor and memory`, () => closeDialog("hw-resources")) },
		};
	});
}

function resourcesSection(g: Guest, o: OpenedGuest, cfg: hw.Cfg): Child {
	const vm = g.type === "qemu";
	const cores = Number(cfg.cores ?? 1) * Number(cfg.sockets ?? 1);
	const allCores = !vm && cfg.cores === undefined;
	const mem = Number(cfg.memory ?? 512);
	const cpuType = api.parseOpts(String(cfg.cpu ?? "")).head || (vm ? "kvm64" : "");
	const balloon = cfg.balloon === undefined ? undefined : Number(cfg.balloon);
	return (
		<ui.box style={{ gap: 8 }}>
			{sectionHead("Processor and memory", g.template ? null : <ui.button key="edit" size="sm" icon="pencil" disabled={!!o.busy} onClick={() => resourcesDialog(g, o)}>{phone.on ? "Edit" : "Edit processor and memory"}</ui.button>)}
			{list([
				hwRow({ key: "cpu", icon: "microchip", title: allCores ? `All ${g.node}'s cores` : `${cores} ${cores === 1 ? "core" : "cores"}${Number(cfg.sockets ?? 1) > 1 ? `, ${cfg.sockets} sockets` : ""}`, detail: [cpuType, cfg.cpulimit ? `limited to ${cfg.cpulimit}` : ""].filter(Boolean).join(" · ") || undefined }),
				hwRow({ key: "mem", icon: "ram", title: api.bytes(mem * 1048576), detail: [vm ? (balloon === 0 ? "no ballooning" : balloon !== undefined && balloon !== mem ? `ballooning down to ${api.bytes(balloon * 1048576)}` : "") : "", !vm ? `${api.bytes(Number(cfg.swap ?? 512) * 1048576)} swap` : ""].filter(Boolean).join(" · ") || undefined }),
			])}
		</ui.box>
	);
}

// ---- Drives ----

function addDiskDialog(g: Guest, o: OpenedGuest) {
	void readOffer(g.node);
	const lxc = g.type === "lxc";
	const f = { storage: "", gib: lxc ? 8 : 32, bus: "scsi" as hw.Bus, path: "", ssd: false, discard: true, iothread: true, backup: true };
	hwDialog("hw-add-disk", o, () => {
		const cfg = o.config ?? {};
		const r = offerOf(g);
		const stores = (lxc ? r?.rootDisks : r?.imageDisks) ?? [];
		if (stores.length && !stores.some((s) => s.storage === f.storage)) f.storage = (stores.find((s) => /lvm|zfs|ceph|rbd/.test(s.type)) ?? stores[0])!.storage;
		const slot = hw.freeSlot(cfg, lxc ? "mp" : f.bus);
		const ioOk = !lxc && hw.iothreadOk(cfg, f.bus);
		const errs = [
			!intIn(f.gib, 1, 1024 * 1024) ? "Its size is a whole number of GiB." : "",
			lxc && f.path && !hw.mountPathOk(f.path) ? "A path is absolute, as /mnt/data." : "",
			lxc && f.path && hw.drives("lxc", cfg).some((d) => d.opts.mp === f.path.trim()) ? `Something is mounted at ${f.path} already.` : "",
			!slot ? (lxc ? "Every mount point is taken." : `Every ${f.bus.toUpperCase()} slot is taken.`) : "",
		].filter(Boolean);
		const done = lxc ? `Added a mount point at ${f.path.trim()} to ${api.guestName(g)}` : `Added a ${f.gib} GiB disk to ${api.guestName(g)}`;
		return {
			title: lxc ? `Add a mount point to ${api.guestName(g)}` : `Add a disk to ${api.guestName(g)}`,
			body: [
				pair(
					labelled("Storage", r ? <ui.select kind="field" label="Storage" value={f.storage} options={stores.map(storageOption)} onChange={(v) => void (f.storage = v)} /> : pickBone(), r && !stores.length ? `${g.node} has no storage for ${lxc ? "containers" : "VM disks"}.` : undefined, !!r && !stores.length),
					labelled("Size", <ui.number label="Size" value={f.gib} min={1} step={1} unit="GiB" onChange={(v) => void (f.gib = v)} />),
				),
				offerErr(g) && !r ? problem(offerErr(g)!) : null,
				lxc
					? labelled("Mount it at", <ui.field key="mp" value={f.path} placeholder="/mnt/data" onChange={(v) => void (f.path = v)} />, slot ? `As ${slot}.` : undefined)
					: labelled("Bus", <ui.select kind="field" label="Bus" value={f.bus} options={[{ value: "scsi", label: "SCSI" }, { value: "virtio", label: "VirtIO block" }, { value: "sata", label: "SATA" }, { value: "ide", label: "IDE" }]} onChange={(v) => void (f.bus = v as hw.Bus)} />, slot ? `As ${slot}.` : undefined),
				!lxc && f.bus !== "virtio" ? <ui.checkbox key="ssd" label="Say it's an SSD" checked={f.ssd} onChange={(v) => void (f.ssd = v)} /> : null,
				!lxc ? <ui.checkbox key="discard" label="Pass TRIM on (discard), so thin storage frees what it deletes" checked={f.discard} onChange={(v) => void (f.discard = v)} /> : null,
				ioOk ? <ui.checkbox key="io" label="An I/O thread of its own" checked={f.iothread} onChange={(v) => void (f.iothread = v)} /> : null,
				<ui.checkbox key="backup" label="Include it in backups" checked={f.backup} onChange={(v) => void (f.backup = v)} />,
				...errs.map((e) => note(e, "red")),
				!lxc ? note("It's blank: partition and format it inside before it's used.") : null,
			],
			submit: {
				label: "Add",
				busy: "Adding…",
				long: !lxc,
				disabled: !r || !f.storage || errs.length > 0 || (lxc && !f.path.trim()),
				run: () => void change(g, o, slot ?? "new", lxc ? "Adding the mount point" : `Making ${slot}`, (c) => hw.addDisk(c, g, cfg, { storage: f.storage, gib: f.gib, bus: f.bus, path: f.path, ssd: f.ssd, discard: f.discard, iothread: f.iothread, backup: f.backup }).then((x) => x.upid), done, () => closeDialog("hw-add-disk"), !lxc),
			},
		};
	});
}

/** The drive as its guest's config has it now: the menu it was chosen from may have been drawn before the last change landed. */
const liveDrive = (g: Guest, o: OpenedGuest, shown: hw.Drive) => (o.config && hw.drives(g.type, o.config).find((x) => x.key === shown.key)) || shown;

function growDialog(g: Guest, o: OpenedGuest, shown: hw.Drive) {
	const GiB = 1024 ** 3;
	// Grown by so much, or to a size: the size it ends at, the math done. Its size to start from is the one it has as the dialog first draws.
	const f = { how: "by" as "by" | "to", by: 8, to: 0 };
	void readOffer(g.node);
	hwDialog("hw-grow", o, () => {
		const d = liveDrive(g, o, shown);
		const known = Number.isFinite(d.size);
		if (!f.to) f.to = known ? Math.ceil(d.size / GiB) + 8 : 8;
		const to = f.how === "to";
		const n = to ? f.to : f.by;
		const want = `${to ? "" : "+"}${n}G`;
		const grow = api.growth(d.size, want);
		const ok = intIn(n, 1, 1024 * 1024) && !("error" in grow);
		const end = "error" in grow ? NaN : grow.bytes;
		const hint = "error" in grow ? (intIn(n, 1, 1024 * 1024) ? `It's ${api.bytes(d.size)} already: say a bigger size.` : undefined) : !known ? undefined : to ? `${api.bytes(end - d.size)} more than its ${api.bytes(d.size)}.` : `From ${api.bytes(d.size)} to ${api.bytes(end)}.`;
		const label = to ? "Its new size" : "Grow it by";
		// More than its storage has free: thin storage takes it, and fills
		// once that much is written; thick storage refuses it.
		const r = offerOf(g);
		const store = ((g.type === "lxc" ? r?.rootDisks : r?.imageDisks) ?? []).find((s) => s.storage === d.storage);
		const short = ok && known && store?.avail !== undefined && end - d.size > store.avail;
		const thin = /^(lvmthin|zfspool|rbd|dir|nfs|cifs|glusterfs|btrfs)$/.test(store?.type ?? "");
		const room = short ? note(thin ? `${d.storage} has ${api.bytes(store!.avail)} free: the disk grows, but the storage fills once more than that is written to it.` : `${d.storage} has ${api.bytes(store!.avail)} free: Proxmox refuses to grow it past that.`, thin ? "amber" : "red") : null;
		return {
			title: `Grow ${d.kind === "root" ? "the root disk" : d.key}`,
			body: [
				<ui.segmented key="how" label="Grow it" value={f.how} options={[{ value: "by", label: "By an amount" }, { value: "to", label: "To a size" }]} onChange={(v) => void (f.how = v as typeof f.how)} style={{ alignSelf: "flex-start" }} />,
				// Whole GiB, any of them: the arrows step one.
				labelled(label, <ui.number key={f.how} label={to ? `${d.key}'s new size` : `Grow ${d.key} by`} value={n} min={to && known ? Math.floor(d.size / GiB) + 1 : 1} step={1} unit="GiB" onChange={(v) => void (to ? (f.to = v) : (f.by = v))} />, hint, !ok && !!hint),
				room,
				note("A disk only grows: it can't be made smaller after."),
				g.type === "qemu" ? note("Its partition and filesystem grow too where cloud-init's growpart runs, at its next boot; else grow them inside it (growpart, resize2fs).") : note("Its filesystem grows with it."),
			],
			submit: { label: "Grow", busy: "Growing…", disabled: !ok, run: () => void change(g, o, d.key, `Growing ${d.key}`, (c) => api.resizeDisk(c, g, d.key, want), `Grew ${api.guestName(g)}'s ${d.key} ${to ? "to" : "by"} ${n} GiB`, () => closeDialog("hw-grow"), true) },
		};
	});
}

function moveDialog(g: Guest, o: OpenedGuest, shown: hw.Drive) {
	void readOffer(g.node);
	const lxc = g.type === "lxc";
	const f = { storage: "", del: true };
	hwDialog("hw-move", o, () => {
		const d = liveDrive(g, o, shown);
		const r = offerOf(g);
		const stores = ((lxc ? r?.rootDisks : r?.imageDisks) ?? []).filter((s) => s.storage !== d.storage);
		if (stores.length && !stores.some((s) => s.storage === f.storage)) f.storage = stores[0]!.storage;
		const stopped = !(lxc && g.status === "running");
		return {
			title: `Move ${hw.driveName(d)}`,
			body: [
				labelled("To", r ? <ui.select kind="field" label="To" value={f.storage} options={stores.map(storageOption)} onChange={(v) => void (f.storage = v)} /> : pickBone(), r && !stores.length ? `${g.node} has no other storage for it.` : `From ${d.storage}${Number.isFinite(d.size) ? `, ${api.bytes(d.size)}` : ""}.`, !!r && !stores.length),
				<ui.checkbox key="del" label={`Delete the copy left on ${d.storage}`} checked={f.del} onChange={(v) => void (f.del = v)} />,
				!f.del ? note("It's kept as an unused disk, to attach again or delete.") : null,
				!stopped ? note(`${api.guestName(g)} is running: a container's volumes move only while it's stopped.`, "red") : g.type === "qemu" && g.status === "running" ? note("It moves as the VM runs.") : null,
			],
			submit: { label: "Move", busy: "Moving…", long: true, disabled: !r || !f.storage || !stopped, run: () => void change(g, o, d.key, `Moving ${d.key} to ${f.storage}`, (c) => hw.moveDisk(c, g, d, f.storage, !f.del), `Moved ${api.guestName(g)}'s ${d.key} to ${f.storage}`, undefined, true) },
		};
	});
}

function diskOptionsDialog(g: Guest, o: OpenedGuest, shown: hw.Drive) {
	const d0 = liveDrive(g, o, shown);
	const lxc = g.type === "lxc";
	const bus = d0.key.replace(/\d+$/, "") as hw.Bus;
	const was = { backup: d0.opts.backup !== "0", ssd: d0.opts.ssd === "1", discard: d0.opts.discard === "on", iothread: d0.opts.iothread === "1", cache: (d0.opts.cache ?? "none") as NonNullable<hw.DiskOptions["cache"]>, readOnly: d0.opts.ro === "1", path: d0.opts.mp ?? "" };
	const f = { ...was };
	hwDialog("hw-disk-options", o, () => {
		const d = liveDrive(g, o, shown);
		const cfg = o.config ?? {};
		const o2: hw.DiskOptions = {};
		if (f.backup !== was.backup) o2.backup = f.backup;
		if (!lxc) {
			if (f.ssd !== was.ssd) o2.ssd = f.ssd;
			if (f.discard !== was.discard) o2.discard = f.discard;
			if (f.iothread !== was.iothread) o2.iothread = f.iothread;
			if (f.cache !== was.cache) o2.cache = f.cache;
		} else {
			if (f.readOnly !== was.readOnly) o2.readOnly = f.readOnly;
			if (d.kind === "mount" && f.path.trim() !== was.path) o2.path = f.path;
		}
		let err = "";
		try {
			if (Object.keys(o2).length) hw.diskLine(g, cfg, d, o2);
		} catch (e) {
			err = e instanceof Error ? e.message : String(e);
		}
		return {
			title: `Options of ${hw.driveName(d)}`,
			body: [
				lxc && d.kind === "mount" ? labelled("Mounted at", <ui.field key="mp" value={f.path} placeholder="/mnt/data" onChange={(v) => void (f.path = v)} />) : null,
				<ui.checkbox key="backup" label="Include it in backups" checked={f.backup} onChange={(v) => void (f.backup = v)} />,
				lxc ? <ui.checkbox key="ro" label="Read-only" checked={f.readOnly} onChange={(v) => void (f.readOnly = v)} /> : null,
				!lxc && bus !== "virtio" ? <ui.checkbox key="ssd" label="Say it's an SSD" checked={f.ssd} onChange={(v) => void (f.ssd = v)} /> : null,
				!lxc ? <ui.checkbox key="discard" label="Pass TRIM on (discard)" checked={f.discard} onChange={(v) => void (f.discard = v)} /> : null,
				!lxc && hw.iothreadOk(cfg, bus) ? <ui.checkbox key="io" label="An I/O thread of its own" checked={f.iothread} onChange={(v) => void (f.iothread = v)} /> : null,
				!lxc
					? labelled("Cache", <ui.select kind="field" label="Cache" value={f.cache} options={[{ value: "none", label: "None (safest)" }, { value: "writeback", label: "Write back (faster; a power cut can lose the last writes)" }, { value: "writethrough", label: "Write through" }, { value: "directsync", label: "Direct sync" }, { value: "unsafe", label: "Unsafe (fastest; for scratch disks)" }]} onChange={(v) => void (f.cache = v as typeof f.cache)} />)
					: null,
				err ? note(err, "red") : null,
				!lxc && g.status === "running" && Object.keys(o2).length ? note("It's running: these take hold at its next start.", "amber") : null,
			],
			submit: { label: "Save", busy: "Saving…", disabled: !Object.keys(o2).length || !!err, run: () => void change(g, o, d.key, `Saving ${d.key}`, (c) => hw.setDiskOptions(c, g, cfg, d, o2), `Saved ${api.guestName(g)}'s ${d.key}`, () => closeDialog("hw-disk-options")) },
		};
	});
}

function attachDialog(g: Guest, o: OpenedGuest, shown: hw.Drive) {
	const lxc = g.type === "lxc";
	const f = { bus: "scsi" as hw.Bus, path: "" };
	hwDialog("hw-attach", o, () => {
		const d = liveDrive(g, o, shown);
		const cfg = o.config ?? {};
		const slot = hw.freeSlot(cfg, lxc ? "mp" : f.bus);
		const bad = lxc && !!f.path && !hw.mountPathOk(f.path);
		return {
			title: `Attach ${d.volume}`,
			body: [
				lxc
					? labelled("Mount it at", <ui.field key="mp" value={f.path} placeholder="/mnt/data" onChange={(v) => void (f.path = v)} />, bad ? "A path is absolute, as /mnt/data." : slot ? `As ${slot}.` : undefined, bad)
					: labelled("Bus", <ui.select kind="field" label="Bus" value={f.bus} options={[{ value: "scsi", label: "SCSI" }, { value: "virtio", label: "VirtIO block" }, { value: "sata", label: "SATA" }, { value: "ide", label: "IDE" }]} onChange={(v) => void (f.bus = v as hw.Bus)} />, slot ? `As ${slot}.` : `Every ${f.bus.toUpperCase()} slot is taken.`, !slot),
			],
			submit: { label: "Attach", busy: "Attaching…", disabled: !slot || (lxc && (!f.path.trim() || bad)), run: () => void change(g, o, d.key, `Attaching ${d.key}`, (c) => hw.attachUnused(c, g, cfg, d, { bus: f.bus, path: f.path }), `Attached ${d.volume} as ${slot}`, () => closeDialog("hw-attach")) },
		};
	});
}

/** Puts an ISO in a CD/DVD drive: the one given, or a new one where key is undefined. */
function isoDialog(g: Guest, o: OpenedGuest, shown?: hw.Drive) {
	void readOffer(g.node);
	const f = { iso: (shown && liveDrive(g, o, shown).volume) ?? "" };
	hwDialog("hw-iso", o, () => {
		const d = shown && liveDrive(g, o, shown);
		const r = offerOf(g);
		const isos = r?.isos ?? [];
		if (isos.length && !isos.some((v) => v.volid === f.iso)) f.iso = isos[0]!.volid;
		return {
			title: d ? `Put an ISO in ${d.key}` : `Add a CD/DVD drive to ${api.guestName(g)}`,
			body: [
				labelled("ISO", r ? <ui.select kind="field" label="ISO" value={f.iso} options={isos.map((v) => ({ value: v.volid, label: `${api.volumeName(v.volid)}${v.size ? ` (${api.bytes(v.size)})` : ""}` }))} onChange={(v) => void (f.iso = v)} /> : pickBone(260), r && !isos.length ? `${g.node} has no ISO images: upload one in Proxmox, or download one to its storage.` : undefined, !!r && !isos.length),
				offerErr(g) && !r ? problem(offerErr(g)!) : null,
				g.status === "running" ? note(d ? "It shows in the VM at once, as a disc put in." : "The drive is added at its next start: a running VM takes no new IDE or SATA drive.") : null,
			],
			submit: { label: d ? "Put it in" : "Add drive", busy: "Saving…", disabled: !f.iso, run: () => void change(g, o, d?.key ?? "cdrom", "Saving", (c) => hw.setCdrom(c, g, o.config ?? {}, f.iso, d?.key, !d), d ? `Put ${api.volumeName(f.iso)} in ${d.key}` : `Added a CD/DVD drive with ${api.volumeName(f.iso)}`, () => closeDialog("hw-iso")) },
		};
	});
}

function cloudInitDriveDialog(g: Guest, o: OpenedGuest) {
	void readOffer(g.node);
	const f = { storage: "" };
	hwDialog("hw-ci-drive", o, () => {
		const r = offerOf(g);
		const stores = r?.imageDisks ?? [];
		if (stores.length && !stores.some((s) => s.storage === f.storage)) f.storage = (stores.find((s) => /lvm|zfs|ceph|rbd/.test(s.type)) ?? stores[0])!.storage;
		return {
			title: `Add a cloud-init drive to ${api.guestName(g)}`,
			body: [
				labelled("Storage", r ? <ui.select kind="field" label="Storage" value={f.storage} options={stores.map(storageOption)} onChange={(v) => void (f.storage = v)} /> : pickBone()),
				note("A cloud image reads its user, SSH keys and network from it as it boots: set them under Cloud-init, once it's added."),
			],
			submit: { label: "Add drive", busy: "Adding…", disabled: !f.storage, run: () => void change(g, o, "cloudinit", "Adding the cloud-init drive", (c) => hw.addCloudInitDrive(c, g, o.config ?? {}, f.storage), `Gave ${api.guestName(g)} a cloud-init drive`, () => closeDialog("hw-ci-drive")) },
		};
	});
}

const driveIcon = (d: hw.Drive) => (d.kind === "cdrom" ? "compact-disk" : d.kind === "cloudinit" ? "cloud" : d.kind === "efi" || d.kind === "tpm" ? "lock" : "hard-drive");

function driveRow(g: Guest, o: OpenedGuest, d: hw.Drive, boot: string[]): Child {
	const name = api.guestName(g);
	const t = !!g.template;
	const items: Child[] = [];
	// Copying is with what only looks, above the line, away from what can't be undone.
	const copy = d.volume ? <ui.item key="copy" icon="copy" label="Copy its volume ID" onClick={() => ui.copy(d.volume)} /> : null;
	if (isDataKind(d) && hw.fromHost(d) && !t) {
		// The host's own: it neither grows nor moves, and taking it out leaves it there.
		const what = g.type === "lxc" ? "folder" : "device";
		items.push(<ui.item key="opts" icon="sliders" label="Options…" onClick={() => diskOptionsDialog(g, o, d)} />, <ui.item key="copy" icon="copy" label="Copy its path" onClick={() => ui.copy(d.volume)} />);
		items.push(
			<ui.separator key="sep" />,
			<ui.item key="detach" icon="disconnected" label="Remove…" onClick={() => confirmDialog(`Remove ${d.key} from ${name}?`, `The host's ${what} ${d.volume} stays as it is, with what's in it: only ${name}'s ${g.type === "lxc" ? "mount of it" : "use of it"} goes.${g.status === "running" ? " It's running: it lets go of it when it can." : ""}`, "Remove", () => void change(g, o, d.key, `Removing ${d.key}`, (c) => hw.detachDrive(c, g, d), `Took ${d.key} out of ${name}`), { tone: "amber", keep: "Keep it" })} />,
		);
	} else if (isDataKind(d) && !t) {
		items.push(<ui.item key="grow" icon="up" label="Grow…" onClick={() => growDialog(g, o, d)} />);
		items.push(<ui.item key="move" icon="arrow-right" label="Move to another storage…" onClick={() => moveDialog(g, o, d)} />);
		if (d.kind !== "root") items.push(<ui.item key="opts" icon="sliders" label="Options…" onClick={() => diskOptionsDialog(g, o, d)} />);
		items.push(copy);
		if (d.kind !== "root")
			items.push(
				<ui.separator key="sep" />,
				<ui.item key="detach" icon="disconnected" label="Detach…" onClick={() => confirmDialog(`Detach ${d.key} from ${name}?`, `${d.volume} stays on ${d.storage} as an unused disk, to attach again or delete.${boot[0] === d.key ? ` ${name} boots from it: it won't start until it has another to boot from.` : ""}${g.status === "running" ? " It's running: it lets go of it when it can." : ""}`, "Detach", () => void change(g, o, d.key, `Detaching ${d.key}`, (c) => hw.detachDrive(c, g, d), `Detached ${d.key}; it's kept as an unused disk`), { tone: "amber", keep: "Keep it attached" })} />,
			);
	}
	if (d.kind === "cdrom") {
		items.push(<ui.item key="iso" icon="compact-disk" label={d.volume ? "Change ISO…" : "Put an ISO in…"} onClick={() => isoDialog(g, o, d)} />);
		items.push(copy);
		if (d.volume) items.push(<ui.item key="eject" icon="up-circle" label="Eject" onClick={() => void change(g, o, d.key, `Ejecting ${d.key}`, (c) => hw.setCdrom(c, g, o.config ?? {}, "", d.key), `Ejected ${d.key}`)} />);
		items.push(<ui.separator key="sep" />, <ui.item key="rm" icon="trash" label="Remove the drive…" onClick={() => confirmDialog(`Take ${d.key} out of ${name}?`, "The CD/DVD drive goes; any ISO in it stays on its storage.", "Remove drive", () => void change(g, o, d.key, `Removing ${d.key}`, (c) => hw.removeDrive(c, g, d), `Took ${d.key} out`), { tone: "amber" })} />);
	}
	if (d.kind === "cloudinit" || d.kind === "efi" || d.kind === "tpm" || (t && d.kind !== "cdrom")) items.push(copy);
	if (d.kind === "cloudinit" && !t) items.push(<ui.separator key="sep" />, <ui.item key="rm" icon="trash" label="Remove the drive…" onClick={() => confirmDialog(`Take the cloud-init drive out of ${name}?`, "Its cloud-init settings are kept, but nothing reads them until it has a drive again.", "Remove drive", () => void change(g, o, d.key, `Removing ${d.key}`, (c) => hw.removeDrive(c, g, d), "Took the cloud-init drive out"), { tone: "amber" })} />);
	if (d.kind === "unused" && !t) {
		items.push(<ui.item key="attach" icon="plug" label="Attach…" onClick={() => attachDialog(g, o, d)} />, copy);
		items.push(<ui.separator key="sep" />, <ui.item key="del" icon="trash" label="Delete…" danger onClick={() => confirmDialog(`Delete ${d.volume}?`, `It's gone from ${d.storage || "its storage"}, with what's on it, and can't be had back.`, "Delete disk", () => void change(g, o, d.key, `Deleting ${d.key}`, (c) => hw.deleteUnused(c, g, d), `Deleted ${d.volume}`), { keep: "Keep it" })} />);
	}
	const size = Number.isFinite(d.size) ? api.bytes(d.size) : "";
	const host = hw.fromHost(d);
	const title = d.kind === "cdrom" ? `${hw.driveName(d)}` : `${hw.driveName(d)}${size ? `, ${size}` : ""}`;
	const detail = d.kind === "cdrom" ? (d.volume ? api.volumeName(d.volume) : "Empty") : [host ? `The host's ${d.volume}` : d.volume, ...hw.driveFlags(d)].filter(Boolean).join(" · ");
	return hwRow({
		key: d.key,
		icon: driveIcon(d),
		title,
		detail,
		dim: d.kind === "unused",
		badges: [boot[0] === d.key ? <ui.box key="boot">{badge("muted", "Boots")}</ui.box> : null, d.kind === "unused" ? <ui.box key="unused">{badge("amber", "Unused")}</ui.box> : null],
		end: rowMenu(o, d.key, `Act on ${d.key}`, items),
	});
}

const isDataKind = (d: hw.Drive) => hw.isData(d);

function drivesSection(g: Guest, o: OpenedGuest, cfg: hw.Cfg): Child {
	const ds = hw.drives(g.type, cfg);
	const vm = g.type === "qemu";
	const boot = api.bootOrder(g.type, cfg);
	const hasCi = ds.some((d) => d.kind === "cloudinit");
	const add = g.template ? null : vm ? (
		<ui.menu key="add" label={phone.on ? "Add" : "Add drive"} icon="plus" size="sm" kind="secondary" tooltip="Add a disk, a CD/DVD drive or a cloud-init drive" disabled={!!o.busy}>
			<ui.item icon="hard-drive" label="Disk…" onClick={() => addDiskDialog(g, o)} />
			<ui.item icon="compact-disk" label="CD/DVD drive…" onClick={() => isoDialog(g, o)} />
			{hasCi ? null : <ui.item icon="cloud" label="Cloud-init drive…" onClick={() => cloudInitDriveDialog(g, o)} />}
		</ui.menu>
	) : (
		<ui.button key="add" size="sm" icon="plus" disabled={!!o.busy} onClick={() => addDiskDialog(g, o)}>{phone.on ? "Add" : "Add mount point"}</ui.button>
	);
	return (
		<ui.box style={{ gap: 8 }}>
			{sectionHead(vm ? "Disks and drives" : "Disks", add)}
			{ds.length ? list(ds.map((d) => driveRow(g, o, d, boot))) : <ui.text style={{ ...faint, whiteSpace: "normal", paddingLeft: 2 }}>No disks.</ui.text>}
			{g.template ? note("A template's disks are the base of its clones: they're changed in a clone, not here.") : null}
		</ui.box>
	);
}

// ---- Networks ----

type NetForm = { model: string; name: string; bridge: string; tag: string; firewall: boolean; rate: string; mac: string; connected: boolean; ip: "dhcp" | "static" | "none"; ipAddr: string; gw: string; ip6: "auto" | "dhcp" | "static" | "none"; ip6Addr: string; gw6: string };

function netDialog(g: Guest, o: OpenedGuest, n?: hw.Net) {
	void readOffer(g.node);
	const lxc = g.type === "lxc";
	const cfg0 = o.config ?? {};
	const ipMode = (v: string): NetForm["ip"] => (v === "dhcp" ? "dhcp" : v && v !== "manual" ? "static" : n ? "none" : "dhcp");
	const ip6Mode = (v: string): NetForm["ip6"] => (v === "auto" || v === "dhcp" ? v : v && v !== "manual" ? "static" : n ? "none" : "auto");
	const f: NetForm = {
		model: n?.model ?? "virtio",
		name: n?.name ?? (lxc ? hw.nextIface(cfg0) : ""),
		bridge: n?.bridge ?? "vmbr0",
		tag: n?.tag ?? "",
		firewall: n ? n.firewall : true,
		rate: n?.rate ?? "",
		mac: n?.mac ?? "",
		connected: n ? !n.linkDown : true,
		ip: ipMode(n?.ip ?? ""),
		ipAddr: n && n.ip !== "dhcp" && n.ip !== "manual" ? n.ip : "",
		gw: n?.gw ?? "",
		ip6: ip6Mode(n?.ip6 ?? ""),
		ip6Addr: n && !["auto", "dhcp", "manual"].includes(n.ip6) ? n.ip6 : "",
		gw6: n?.gw6 ?? "",
	};
	const tag = "hw-net";
	hwDialog(tag, o, () => {
		const cfg = o.config ?? {};
		const r = offerOf(g);
		const bridges = [...new Set([...(r?.bridges ?? []), f.bridge].filter(Boolean))];
		const spec: hw.NetSpec = { bridge: f.bridge, tag: f.tag, firewall: f.firewall, rate: f.rate, mac: f.mac, linkDown: n ? !f.connected : undefined };
		if (!lxc) spec.model = f.model;
		else {
			spec.name = f.name;
			spec.ip = f.ip === "dhcp" ? "dhcp" : f.ip === "static" ? f.ipAddr : "";
			spec.gw = f.ip === "static" ? f.gw : "";
			spec.ip6 = f.ip6 === "static" ? f.ip6Addr : f.ip6 === "none" ? "" : f.ip6;
			spec.gw6 = f.ip6 === "static" ? f.gw6 : "";
		}
		// Unchanged MAC: left as it is (a new one's made by Proxmox where it's empty).
		if (n && f.mac === n.mac) delete spec.mac;
		const why = hw.netProblem(g.type, spec) || (lxc && f.ip === "static" && !f.ipAddr ? "Give its address, with its prefix (192.168.1.20/24)." : "") || (lxc && f.ip6 === "static" && !f.ip6Addr ? "Give its IPv6 address, with its prefix." : "") || (lxc && hw.nets("lxc", cfg).some((x) => x.key !== n?.key && x.name === f.name.trim()) ? `It has an interface ${f.name} already.` : "");
		const changed = !n || hw.netLine(g.type, n.line, spec) !== n.line;
		const slot = n?.key ?? hw.freeSlot(cfg, "net");
		const words = n ? `Saved ${n.key}` : `Added ${slot ?? "a network"} to ${api.guestName(g)}`;
		return {
			title: n ? `${n.key} of ${api.guestName(g)}` : `Add a network to ${api.guestName(g)}`,
			body: [
				pair(
					lxc ? labelled("Name", <ui.field key="name" value={f.name} placeholder="eth0" onChange={(v) => void (f.name = v)} />) : labelled("Card", <ui.select kind="field" label="Card" value={f.model} options={hw.MODELS} onChange={(v) => void (f.model = v)} />),
					labelled("Bridge", r ? <ui.select kind="field" label="Bridge" value={f.bridge} options={bridges.map((b) => ({ value: b, label: b }))} onChange={(v) => void (f.bridge = v)} /> : pickBone(90)),
				),
				pair(labelled("VLAN", <ui.field key="vlan" value={f.tag} placeholder="None" onChange={(v) => void (f.tag = v.trim())} />), labelled("Rate limit", <ui.field key="rate" value={f.rate} placeholder="None (MB/s)" onChange={(v) => void (f.rate = v.trim())} />)),
				lxc
					? [
							labelled("IPv4", <ui.segmented key="ip" label="IPv4" value={f.ip} options={[{ value: "dhcp", label: "DHCP" }, { value: "static", label: "Static" }, { value: "none", label: "None" }]} onChange={(v) => void (f.ip = v as NetForm["ip"])} />),
							f.ip === "static" ? pair(labelled("Address", <ui.field key="ipaddr" value={f.ipAddr} placeholder="192.168.1.20/24" onChange={(v) => void (f.ipAddr = v.trim())} />), labelled("Gateway", <ui.field key="gw" value={f.gw} placeholder="192.168.1.1" onChange={(v) => void (f.gw = v.trim())} />)) : null,
							labelled("IPv6", <ui.segmented key="ip6" label="IPv6" value={f.ip6} options={[{ value: "auto", label: "Auto" }, { value: "dhcp", label: "DHCP" }, { value: "static", label: "Static" }, { value: "none", label: "None" }]} onChange={(v) => void (f.ip6 = v as NetForm["ip6"])} />),
							f.ip6 === "static" ? pair(labelled("IPv6 address", <ui.field key="ip6addr" value={f.ip6Addr} placeholder="2001:db8::20/64" onChange={(v) => void (f.ip6Addr = v.trim())} />), labelled("IPv6 gateway", <ui.field key="gw6" value={f.gw6} placeholder="2001:db8::1" onChange={(v) => void (f.gw6 = v.trim())} />)) : null,
						]
					: null,
				labelled("MAC address", <ui.field key="mac" value={f.mac} placeholder="Made by Proxmox" onChange={(v) => void (f.mac = v.trim())} />),
				<ui.checkbox key="fw" label="Its firewall rules apply" checked={f.firewall} onChange={(v) => void (f.firewall = v)} />,
				n ? <ui.checkbox key="link" label="Connected" checked={f.connected} onChange={(v) => void (f.connected = v)} /> : null,
				why ? note(why, "red") : null,
				n && !f.connected && !n.linkDown ? note("As its cable pulled: what reaches it over this network can't, until it's connected again.", "amber") : null,
			],
			submit: { label: n ? "Save" : "Add", busy: "Saving…", disabled: !!why || !changed || !slot, run: () => void change(g, o, slot ?? "net", "Saving", (c) => (n ? hw.setNet(c, g, cfg, n.key, spec) : hw.addNet(c, g, cfg, spec)), words, () => closeDialog(tag)) },
		};
	});
}

function netsSection(g: Guest, o: OpenedGuest, cfg: hw.Cfg): Child {
	const ns = hw.nets(g.type, cfg);
	const name = api.guestName(g);
	return (
		<ui.box style={{ gap: 8 }}>
			{sectionHead("Networks", <ui.button key="add" size="sm" icon="plus" disabled={!!o.busy} onClick={() => netDialog(g, o)}>{phone.on ? "Add" : "Add network"}</ui.button>)}
			{ns.length
				? list(
						ns.map((n) =>
							hwRow({
								key: n.key,
								icon: "sitemap",
								title: `${n.key}, ${hw.netWords(g.type, n)}`,
								detail: n.mac ? `MAC ${n.mac}` : undefined,
								mono: true,
								dim: n.linkDown,
								badges: n.linkDown ? [<ui.box key="down">{badge("amber", "Disconnected")}</ui.box>] : undefined,
								end: rowMenu(o, n.key, `Act on ${n.key}`, [
									<ui.item key="edit" icon="pencil" label="Edit…" onClick={() => netDialog(g, o, n)} />,
									n.linkDown
										? <ui.item key="link" icon="plug" label="Connect" onClick={() => void change(g, o, n.key, `Connecting ${n.key}`, (c) => hw.setNet(c, g, cfg, n.key, { linkDown: false }), `Connected ${n.key}`)} />
										: <ui.item key="link" icon="disconnected" label="Disconnect…" onClick={() => confirmDialog(`Disconnect ${n.key} of ${name}?`, "As its cable pulled: what reaches it over this network can't, until it's connected again.", "Disconnect", () => void change(g, o, n.key, `Disconnecting ${n.key}`, (c) => hw.setNet(c, g, cfg, n.key, { linkDown: true }), `Disconnected ${n.key}`), { tone: "amber", keep: "Keep it connected" })} />,
									n.mac ? <ui.item key="mac" icon="copy" label="Copy its MAC" onClick={() => ui.copy(n.mac)} /> : null,
									<ui.separator key="sep" />,
									<ui.item key="rm" icon="trash" label="Remove…" danger onClick={() => confirmDialog(`Remove ${n.key} from ${name}?`, `${hw.netWords(g.type, n)}: it goes at once${g.status === "running" ? ", and what reaches it over this network can't" : ""}.`, "Remove", () => void change(g, o, n.key, `Removing ${n.key}`, (c) => hw.removeNet(c, g, cfg, n.key), `Removed ${n.key}`), { keep: "Keep it" })} />,
								]),
							}),
						),
					)
				: <ui.text style={{ ...faint, whiteSpace: "normal", paddingLeft: 2 }}>No networks: it can't be reached.</ui.text>}
		</ui.box>
	);
}

// ---- PCI devices ----

/** Each node's PCI devices, as last read, for the Add dialog. */
const pciRows = new Map<string, { rows?: hw.PciRow[]; err: string; reading: boolean }>();

async function readPci(node: string) {
	const c = conn();
	const p = pciRows.get(node) ?? { err: "", reading: false };
	pciRows.set(node, p);
	if (!c || p.reading) return;
	p.reading = true;
	ui.update();
	try {
		p.rows = await hw.pciTable(c, node, state.list);
		p.err = "";
	} catch (e) {
		p.err = /permission|may not/i.test(String(e)) ? `${e instanceof Error ? e.message : e} Its devices need Sys.Audit on the node.` : e instanceof Error ? e.message : String(e);
	}
	p.reading = false;
	ui.update();
}

function pciDialog(g: Guest, o: OpenedGuest) {
	void readPci(g.node);
	const f = { device: "", all: true, pcie: true, primary: false, withoutRom: false, q35: false, romAsked: false };
	hwDialog("hw-pci", o, () => {
		const cfg = o.config ?? {};
		const p = pciRows.get(g.node);
		const shown = (p?.rows ?? []).filter(hw.pciShown);
		const choices = [...shown.filter((r) => r.gpu), ...shown.filter((r) => !r.gpu)];
		if (choices.length && !choices.some((r) => r.id === f.device)) f.device = choices[0]!.id;
		const dev = choices.find((r) => r.id === f.device);
		const q35 = api.isQ35(cfg);
		if (/needs_rom|ROM file/.test(o.actErr)) f.romAsked = true;
		const label = (r: hw.PciRow) => `${r.device_name ?? r.device}${r.gpu ? " (GPU)" : ""} · ${r.id}${r.usedBy.length ? ` · in ${r.usedBy.join(", ")}` : ""}`;
		return {
			title: `Pass a PCI device through to ${api.guestName(g)}`,
			body: [
				labelled("Device", p?.rows ? <ui.select kind="field" label="Device" value={f.device} options={choices.map((r) => ({ value: r.id, label: label(r) }))} onChange={(v) => void (f.device = v)} /> : pickBone(280), p?.rows && !choices.length ? `${g.node} has no device to pass through: its IOMMU may be off (intel_iommu=on or amd_iommu=on).` : dev ? `${dev.vendor_name ?? ""}, IOMMU group ${dev.iommugroup}${dev.mapping ? `, mapping ${dev.mapping}` : ""}.` : undefined, !!p?.rows && !choices.length),
				p?.err ? problem(p.err) : null,
				<ui.checkbox key="all" label="Every function of it (a GPU's audio beside it)" checked={f.all} onChange={(v) => void (f.all = v)} />,
				<ui.checkbox key="pcie" label="As PCI-Express" checked={f.pcie} onChange={(v) => void (f.pcie = v)} />,
				f.pcie && !q35 ? <ui.checkbox key="q35" label="Switch its machine to q35, which PCI-Express needs" checked={f.q35} onChange={(v) => void (f.q35 = v)} /> : null,
				dev?.gpu ? <ui.checkbox key="primary" label="As its primary GPU (Proxmox's console then shows nothing)" checked={f.primary} onChange={(v) => void (f.primary = v)} /> : null,
				f.romAsked ? <ui.checkbox key="rom" label="Attach it without the ROM file (starting it may take the host down)" checked={f.withoutRom} onChange={(v) => void (f.withoutRom = v)} /> : null,
				dev?.usedBy.length ? note(`${dev.usedBy.join(", ")} ${dev.usedBy.length === 1 ? "has" : "have"} it too: only one of them can run at once.`, "amber") : null,
				note(`It takes hold when it next starts. A VM with a PCI device holds all its memory, and can't move to another node while it runs.`),
			],
			submit: {
				label: "Pass it through",
				busy: "Passing through…",
				disabled: !dev || (f.pcie && !q35 && !f.q35),
				run: () => {
					const addr = f.all ? dev!.id.replace(/\.\d$/, "") : dev!.id;
					void change(g, o, "pci", "Passing it through", async (c) => {
						if (f.pcie && !q35 && f.q35) await api.setMachine(c, g, "q35");
						try {
							await hw.passThrough(c, g, addr, { pcie: f.pcie, primary: f.primary, allFunctions: f.all, withoutRom: f.withoutRom });
						} catch (e) {
							if (e instanceof hw.HwError && e.notes.length) throw new Error(`${e.notes.join(" ")} ${e.message}`);
							throw e;
						}
						void readPci(g.node);
					}, `Passed ${dev!.device_name ?? dev!.id} through to ${api.guestName(g)}`, () => closeDialog("hw-pci"));
				},
			},
		};
	});
}

function pciSection(g: Guest, o: OpenedGuest, cfg: hw.Cfg): Child {
	const slots = api.pciSlots(cfg);
	const name = api.guestName(g);
	return (
		<ui.box style={{ gap: 8 }}>
			{sectionHead("PCI devices", g.template ? null : <ui.button key="add" size="sm" icon="plus" disabled={!!o.busy} onClick={() => pciDialog(g, o)}>Pass through</ui.button>)}
			{slots.length
				? list(
						slots.map((s) => {
							const { opts } = api.parseOpts(s.value);
							return hwRow({
								key: s.key,
								icon: "circuits",
								title: `${s.key}, ${s.mapping ? `mapping ${s.mapping}` : (s.path ?? s.value)}`,
								detail: [opts.pcie === "1" ? "PCI-Express" : "", opts["x-vga"] === "1" ? "primary GPU" : "", opts.rombar === "0" ? "no ROM-Bar" : "", opts.romfile ? `ROM ${opts.romfile}` : ""].filter(Boolean).join(" · ") || undefined,
								end: rowMenu(o, s.key, `Act on ${s.key}`, [<ui.item key="rm" icon="trash" label="Take it out…" danger onClick={() => confirmDialog(`Take ${s.mapping ?? s.path ?? s.key} out of ${name}?`, `It goes${g.status === "running" ? " when it's next shut down and started" : ""}: the device is the node's again.`, "Take it out", () => void change(g, o, s.key, `Taking ${s.key} out`, (c) => api.removePci(c, g, s.key), `Took ${s.mapping ?? s.key} out of ${name}`), { tone: "amber" })} />]),
							});
						}),
					)
				: <ui.text style={{ ...faint, whiteSpace: "normal", paddingLeft: 2 }}>None passed through.</ui.text>}
		</ui.box>
	);
}

// ---- Cloud-init ----

function cloudInitDialog(g: Guest, o: OpenedGuest) {
	const ci = api.cloudInitOf(o.config ?? {});
	const ipc = api.parseOpts(ci.ip ?? "").opts;
	const f = { user: ci.user ?? "", password: "", ip: (ipc.ip && ipc.ip !== "dhcp" ? "static" : ipc.ip === "dhcp" ? "dhcp" : "default") as "dhcp" | "static" | "default", ipAddr: ipc.ip && ipc.ip !== "dhcp" ? ipc.ip : "", gw: ipc.gw ?? "", dns: ci.dns ?? "", search: ci.search ?? "", upgrade: ci.upgrade ?? true, keys: ci.keys.join("\n") };
	const was = { ...f };
	hwDialog("hw-ci", o, () => {
		const keys = f.keys.split("\n").map((k) => k.trim()).filter(Boolean);
		const badKey = keys.find((k) => !api.sshKeyOk(k));
		const errs = [
			f.user && !/^[a-z_][a-z0-9_-]*\$?$/i.test(f.user) ? `${f.user} isn't a user name.` : "",
			f.ip === "static" && !hw.cidr4Ok(f.ipAddr) ? "Its address goes with its prefix: 192.168.1.20/24." : "",
			f.ip === "static" && f.gw && !hw.ip4Ok(f.gw) ? `${f.gw} isn't a gateway's address.` : "",
			badKey ? `That isn't an SSH public key: ${badKey.slice(0, 40)}… Paste a .pub file's line (ssh-ed25519 AAAA… comment).` : "",
		].filter(Boolean);
		const ch: api.CloudInitChanges = {};
		if (f.user !== was.user) ch.user = f.user;
		if (f.password) ch.password = f.password;
		if (f.ip !== was.ip || f.ipAddr !== was.ipAddr || f.gw !== was.gw) ch.ip = f.ip === "default" ? "" : hw.withOpts(ci.ip ?? "", { ip: f.ip === "dhcp" ? "dhcp" : f.ipAddr, gw: f.ip === "static" && f.gw ? f.gw : undefined }, "");
		if (f.dns !== was.dns) ch.dns = f.dns;
		// What's typed stays as typed (domains apart by spaces); its ends are trimmed as it's saved.
		const search = f.search.trim();
		if (search !== was.search) ch.search = search;
		if (f.upgrade !== was.upgrade) ch.upgrade = f.upgrade;
		if (f.keys !== was.keys) ch.keys = keys;
		const changed = Object.keys(ch).length > 0;
		return {
			title: `Cloud-init of ${api.guestName(g)}`,
			body: [
				pair(labelled("User", <ui.field key="user" value={f.user} placeholder="The image's default" onChange={(v) => void (f.user = v.trim())} />), labelled("Password", <ui.field key="pw" secret value={f.password} placeholder={ci.password ? "Unchanged" : "None"} onChange={(v) => void (f.password = v)} />)),
				labelled("SSH keys", <ui.field key="keys" multiline value={f.keys} placeholder="ssh-ed25519 AAAA… you@laptop" onChange={(v) => void (f.keys = v)} style={{ minHeight: 96, maxHeight: 160 }} />, "One per line: each may log in as its user."),
				labelled("Network", <ui.segmented key="ip" label="Network" value={f.ip} options={[{ value: "dhcp", label: "DHCP" }, { value: "static", label: "Static" }, { value: "default", label: "Image's default" }]} onChange={(v) => void (f.ip = v as typeof f.ip)} />),
				f.ip === "static" ? pair(labelled("Address", <ui.field key="ipaddr" value={f.ipAddr} placeholder="192.168.1.20/24" onChange={(v) => void (f.ipAddr = v.trim())} />), labelled("Gateway", <ui.field key="gw" value={f.gw} placeholder="192.168.1.1" onChange={(v) => void (f.gw = v.trim())} />)) : null,
				pair(labelled("DNS servers", <ui.field key="dns" value={f.dns} placeholder="The node's" onChange={(v) => void (f.dns = v)} />), labelled("Search domain", <ui.field key="search" value={f.search} placeholder="The node's" onChange={(v) => void (f.search = v)} />)),
				<ui.checkbox key="upgrade" label="Upgrade its packages at first boot" checked={f.upgrade} onChange={(v) => void (f.upgrade = v)} />,
				...errs.map((e) => note(e, "red")),
				changed ? note(g.status === "running" ? "It's running: it reads these as it next boots." : "It reads these as it next starts.") : null,
			],
			submit: { label: "Save", busy: "Saving…", disabled: !changed || errs.length > 0, run: () => void change(g, o, "cloud-init", "Saving cloud-init", (c) => api.setCloudInit(c, g, ch), `Saved ${api.guestName(g)}'s cloud-init`, () => closeDialog("hw-ci")) },
		};
	});
}

function cloudInitSection(g: Guest, o: OpenedGuest, cfg: hw.Cfg): Child {
	const ci = api.cloudInitOf(cfg);
	const name = api.guestName(g);
	const body = (k: string) => k.split(/\s+/);
	return (
		<ui.box style={{ gap: 8 }}>
			{sectionHead(
				"Cloud-init",
				<ui.iconButton key="regen" icon="refresh" label="Rebuild its drive now" busy={rowBusy(o, "cloud-init-drive")} disabled={!!o.busy} onClick={() => void change(g, o, "cloud-init-drive", "Rebuilding the cloud-init drive", (c) => api.regenerateCloudInit(c, g), `Rebuilt ${name}'s cloud-init drive`)} />,
				<ui.button key="edit" size="sm" icon="pencil" disabled={!!o.busy} onClick={() => cloudInitDialog(g, o)}>{phone.on ? "Edit" : "Edit cloud-init"}</ui.button>,
			)}
			{list([
				hwRow({ key: "ci-user", icon: "key", title: ci.user ?? "The image's default user", detail: ci.password ? "A password is set" : "No password: SSH keys only" }),
				...ci.keys.map((k, i) =>
					hwRow({
						key: `ci-key-${i}`,
						icon: "key",
						title: body(k).slice(2).join(" ") || `${body(k)[0]} key`,
						detail: `${body(k)[0]} …${body(k)[1]?.slice(-16) ?? ""}`,
						mono: true,
						end: rowMenu(o, `ci-key-${i}`, "Act on this key", [<ui.item key="rm" icon="trash" label="Remove…" danger onClick={() => confirmDialog("Remove this SSH key?", `${body(k).slice(2).join(" ") || "It"} can no longer log in to ${name} from its next boot.`, "Remove key", () => void change(g, o, `ci-key-${i}`, "Removing the key", (c) => api.setCloudInit(c, g, { keys: ci.keys.filter((x) => x !== k) }), "Removed the key"), { keep: "Keep it" })} />]),
					}),
				),
				hwRow({ key: "ci-net", icon: "globe", title: ci.ip ? (/ip=dhcp/.test(ci.ip) ? "DHCP" : (api.parseOpts(ci.ip).opts.ip ?? ci.ip)) : "The image's default network", detail: [api.parseOpts(ci.ip ?? "").opts.gw ? `gateway ${api.parseOpts(ci.ip ?? "").opts.gw}` : "", ci.dns ? `DNS ${ci.dns}` : "", ci.search ? `search ${ci.search}` : "", ci.upgrade === false ? "no upgrade at first boot" : ""].filter(Boolean).join(" · ") || undefined }),
			])}
		</ui.box>
	);
}

// ---- Options ----

function bootDialog(g: Guest, o: OpenedGuest) {
	const list0 = hw.bootables(o.config ?? {});
	const items = list0.map((b) => ({ ...b }));
	hwDialog("hw-boot", o, () => {
		const cfg = o.config ?? {};
		const order = items.filter((b) => b.on).map((b) => b.key);
		const changed = order.join(";") !== list0.filter((b) => b.on).map((b) => b.key).join(";");
		const move = (i: number, by: number) => {
			const j = i + by;
			if (j < 0 || j >= items.length) return;
			[items[i], items[j]] = [items[j]!, items[i]!];
			ui.update();
		};
		const what = (k: string) => {
			const d = hw.drives("qemu", cfg).find((x) => x.key === k);
			if (d) return d.kind === "cdrom" ? (d.volume ? api.volumeName(d.volume) : "CD/DVD, empty") : [d.volume, Number.isFinite(d.size) ? api.bytes(d.size) : ""].filter(Boolean).join(", ");
			const n = hw.nets("qemu", cfg).find((x) => x.key === k);
			return n ? `network, ${hw.netWords("qemu", n)}` : "";
		};
		return {
			title: `What ${api.guestName(g)} boots from`,
			body: [
				list(
					items.map((b, i) => (
						<ui.box key={b.key} style={{ ...rowOf(), hover: {} }}>
							<ui.checkbox label="" tooltip={`Boot from ${b.key}`} checked={b.on} onChange={(v) => void (b.on = v)} />
							<ui.box style={{ flex: 1, minWidth: 0, gap: 2 }}>
								<ui.text style={{ fontWeight: 500, color: b.on ? "text" : "text3" }}>{b.key}</ui.text>
								<ui.text style={{ ...faint, ...line }}>{what(b.key)}</ui.text>
							</ui.box>
							<ui.iconButton icon="up" label={`Move ${b.key} up`} disabled={i === 0} onClick={() => move(i, -1)} />
							<ui.iconButton icon="down" label={`Move ${b.key} down`} disabled={i === items.length - 1} onClick={() => move(i, 1)} />
						</ui.box>
					)),
				),
				note("It tries the ticked ones, top first."),
				!order.length ? note("With none ticked, it boots from nothing.", "red") : null,
			],
			submit: { label: "Save", busy: "Saving…", disabled: !changed || !order.length, run: () => void change(g, o, "boot", "Saving the boot order", (c) => api.setConfig(c, g, { boot: hw.bootLine(cfg, order) }), `${api.guestName(g)} boots from ${order.join(", ")}`, () => closeDialog("hw-boot")) },
		};
	});
}

function optionsDialog(g: Guest, o: OpenedGuest) {
	const cfg0 = o.config ?? {};
	const vm = g.type === "qemu";
	const st = api.parseOpts(String(cfg0.startup ?? "").includes("=") ? String(cfg0.startup ?? "") : `order=${cfg0.startup ?? ""}`).opts;
	const feats = api.parseOpts(String(cfg0.features ?? "")).opts;
	const machine0 = String(cfg0.machine ?? "") || "i440fx";
	const was = { ostype: String(cfg0.ostype ?? (vm ? "other" : "unmanaged")), order: Number(st.order ?? 0) || 0, up: Number(st.up ?? 0) || 0, down: Number(st.down ?? 0) || 0, machine: /q35/.test(machine0) ? "q35" : "i440fx", nesting: feats.nesting === "1", keyctl: feats.keyctl === "1", fuse: feats.fuse === "1" };
	const f = { ...was };
	hwDialog("hw-options", o, () => {
		const cfg = o.config ?? {};
		const ch: api.Changes = {};
		if (f.ostype !== was.ostype) ch.ostype = f.ostype;
		if (f.order !== was.order || f.up !== was.up || f.down !== was.down) ch.startup = hw.withOpts(String(cfg.startup ?? "").includes("=") ? String(cfg.startup) : "", { order: f.order ? String(f.order) : undefined, up: f.up ? String(f.up) : undefined, down: f.down ? String(f.down) : undefined }, "");
		if (!vm && (f.nesting !== was.nesting || f.keyctl !== was.keyctl || f.fuse !== was.fuse)) ch.features = hw.withOpts(String(cfg.features ?? ""), { nesting: f.nesting ? "1" : undefined, keyctl: f.keyctl ? "1" : undefined, fuse: f.fuse ? "1" : undefined }, "");
		const machine = vm && f.machine !== was.machine ? f.machine : undefined;
		const changed = Object.keys(ch).length > 0 || machine !== undefined;
		const errs = [!intIn(f.order, 0, 9999) ? "Its start order is a whole number: 1 first, 0 for any." : "", !intIn(f.up, 0, 86400) || !intIn(f.down, 0, 86400) ? "Delays are whole seconds." : ""].filter(Boolean);
		return {
			title: `Options of ${api.guestName(g)}`,
			body: [
				labelled("It runs", <ui.select kind="field" label="It runs" value={f.ostype} options={[...api.osTypes(g.type), ...(api.osTypes(g.type).some((x) => x.value === was.ostype) ? [] : [{ value: was.ostype, label: was.ostype }])]} onChange={(v) => void (f.ostype = v)} />, "Proxmox tunes what it emulates for it."),
				pair(
					labelled("Start order", <ui.number label="Start order" value={f.order} min={0} step={1} onChange={(v) => void (f.order = v)} />, "1 first; 0 for any."),
					labelled("Wait after", <ui.number label="Wait after" value={f.up} min={0} step={5} unit="s" onChange={(v) => void (f.up = v)} />, "Before the next starts."),
				),
				labelled("Time to shut down", <ui.number label="Time to shut down" value={f.down} min={0} step={30} unit="s" onChange={(v) => void (f.down = v)} />, "As its node shuts down, before it's stopped; 0 for Proxmox's own."),
				vm ? labelled("Machine", <ui.select kind="field" label="Machine" value={f.machine} options={[{ value: "q35", label: "q35 (PCI-Express)" }, { value: "i440fx", label: "i440fx" }]} onChange={(v) => void (f.machine = v)} />, machine && g.status === "running" ? "It changes when it's next shut down and started." : machine && /windows|win/.test(String(cfg.ostype ?? "")) ? "Windows may see new hardware, and ask to be activated again." : undefined) : null,
				!vm ? <ui.checkbox key="nest" label="Nesting: containers (Docker) and systemd's sandboxing in it" checked={f.nesting} onChange={(v) => void (f.nesting = v)} /> : null,
				!vm ? <ui.checkbox key="keyctl" label="keyctl: the kernel's keyring (Docker in an unprivileged one needs it)" checked={f.keyctl} onChange={(v) => void (f.keyctl = v)} /> : null,
				!vm ? <ui.checkbox key="fuse" label="FUSE filesystems" checked={f.fuse} onChange={(v) => void (f.fuse = v)} /> : null,
				!vm && g.status === "running" && (f.nesting !== was.nesting || f.keyctl !== was.keyctl || f.fuse !== was.fuse) ? note("It's running: its features change at its next start.", "amber") : null,
				...errs.map((e) => note(e, "red")),
			],
			submit: {
				label: "Save",
				busy: "Saving…",
				disabled: !changed || errs.length > 0,
				run: () =>
					void change(g, o, "options", "Saving", async (c) => {
						if (Object.keys(ch).length) await api.setConfig(c, g, ch);
						if (machine) await api.setMachine(c, g, machine);
					}, `Saved ${api.guestName(g)}'s options`, () => closeDialog("hw-options")),
			},
		};
	});
}

function optionsSection(g: Guest, o: OpenedGuest, cfg: hw.Cfg): Child {
	const vm = g.type === "qemu";
	const s = (k: string) => (cfg[k] === undefined ? "" : String(cfg[k]));
	const name = api.guestName(g);
	const toggle = (key: string, tooltip: string, on: boolean, set: (v: boolean) => api.Changes, done: (v: boolean) => string): Child =>
		rowBusy(o, key) ? <ui.spinner /> : <ui.toggle tooltip={tooltip} checked={on} disabled={!!o.busy} onChange={(v) => void change(g, o, key, "Saving", (c) => api.setConfig(c, g, set(v)), done(v))} />;
	const boot = vm ? hw.bootables(cfg).filter((b) => b.on).map((b) => b.key) : [];
	const feats = s("features").split(",").filter((x) => /=1$/.test(x)).map((x) => x.replace(/=1$/, ""));
	const agent = hw.agentOn(cfg.agent);
	return (
		<ui.box style={{ gap: 8 }}>
			{sectionHead("Options", <ui.button key="edit" size="sm" icon="pencil" disabled={!!o.busy} onClick={() => optionsDialog(g, o)}>{phone.on ? "Edit" : "Edit options"}</ui.button>)}
			{list([
				hwRow({ key: "onboot", icon: "play", title: "Start when its node starts", detail: s("startup") ? api.startupWords(s("startup")) : undefined, end: g.template ? undefined : toggle("onboot", `Start ${name} when its node starts`, s("onboot") === "1", (v) => ({ onboot: v }), (v) => (v ? `${name} starts with its node` : `${name} no longer starts with its node`)) }),
				hwRow({ key: "protection", icon: "shield", title: "Protection", detail: s("protection") === "1" ? "On: it and its disks can't be deleted." : "Off: it can be deleted.", end: toggle("protection", `Protect ${name} from being deleted`, s("protection") === "1", (v) => ({ protection: v }), (v) => (v ? `Protected ${name}` : `${name} is no longer protected`)) }),
				vm ? hwRow({ key: "agent", icon: "terminal", title: "QEMU guest agent", detail: agent ? "On: Proxmox asks it for addresses and shuts it down cleanly." : "Off.", end: toggle("agent", `Talk to ${name}'s QEMU guest agent`, agent, (v) => ({ agent: hw.agentLine(s("agent"), v) }), (v) => (v ? `Turned the guest agent on${g.status === "running" ? ": from its next start" : ""}` : "Turned the guest agent off")) }) : null,
				vm ? hwRow({ key: "boot", icon: "boot", title: "Boot order", detail: boot.join(", ") || "Nothing", end: g.template ? undefined : <ui.button size="sm" kind="ghost" disabled={!!o.busy} onClick={() => bootDialog(g, o)}>Change</ui.button> }) : null,
				hwRow({ key: "os", icon: "cube", title: "OS type", detail: [api.osTypes(g.type).find((x) => x.value === (s("ostype") || (vm ? "other" : "unmanaged")))?.label ?? s("ostype"), vm ? (s("bios") === "ovmf" ? "UEFI (OVMF)" : "SeaBIOS") : s("unprivileged") === "1" ? "unprivileged" : "privileged", vm ? `machine ${s("machine") || "i440fx"}` : feats.length ? `features: ${feats.join(", ")}` : "no features"].filter(Boolean).join(" · ") }),
			])}
		</ui.box>
	);
}

// ---- Notes ----

function notesDialog(g: Guest, o: OpenedGuest) {
	const was = String(o.config?.description ?? "");
	const f = { text: was };
	hwDialog("hw-notes", o, () => ({
		title: `Notes of ${api.guestName(g)}`,
		body: [<ui.field key="notes" multiline autoFocus value={f.text} placeholder="What it is, what it serves, how to reach it" onChange={(v) => void (f.text = v)} style={{ minHeight: 180, maxHeight: "44vh" }} />, note("Markdown, as Proxmox shows them.")],
		submit: { label: "Save", busy: "Saving…", disabled: f.text === was, run: () => void change(g, o, "notes", "Saving the notes", (c) => api.setConfig(c, g, { description: f.text.trim() ? f.text : "" }), `Saved ${api.guestName(g)}'s notes`, () => closeDialog("hw-notes")) },
	}));
}

function notesSection(g: Guest, o: OpenedGuest, cfg: hw.Cfg): Child {
	const desc = String(cfg.description ?? "").trim();
	return (
		<ui.box style={{ gap: 6 }}>
			{sectionHead("Notes", <ui.button key="edit" size="sm" icon="pencil" disabled={!!o.busy} onClick={() => notesDialog(g, o)}>{phone.on ? (desc ? "Edit" : "Add") : desc ? "Edit notes" : "Add notes"}</ui.button>)}
			{desc ? (
				<ui.card padding="s4 s5">
					<ui.markdown text={desc} />
				</ui.card>
			) : (
				<ui.text style={{ ...faint, whiteSpace: "normal", paddingLeft: 2 }}>None.</ui.text>
			)}
		</ui.box>
	);
}

// ---- The tab ----

export function hardwareTab(g: Guest, o: OpenedGuest): Child {
	const fw = g.template ? null : firewallSection({ kind: "guest", g });
	if (o.configErr && !o.config) return <ui.box style={{ gap: 14 }}>{[problem(o.configErr), fw]}</ui.box>;
	if (!o.config) return factBones([20, 24, 34, 52, 60, 18, 26, 22]);
	const cfg = o.config;
	const vm = g.type === "qemu";
	const ci = vm && hw.drives("qemu", cfg).some((d) => d.kind === "cloudinit");
	return (
		<ui.box style={{ gap: 18 }}>
			{resourcesSection(g, o, cfg)}
			{drivesSection(g, o, cfg)}
			{netsSection(g, o, cfg)}
			{ci ? cloudInitSection(g, o, cfg) : null}
			{vm ? pciSection(g, o, cfg) : null}
			{optionsSection(g, o, cfg)}
			{notesSection(g, o, cfg)}
			{fw}
		</ui.box>
	);
}

// ---- The guest itself ----

/** Resets a running VM, after asking: as its reset button. */
export function askReset(g: Guest, press: () => void) {
	confirmDialog(`Reset ${api.guestName(g)} at once?`, "As its reset button: it doesn't shut down, and what wasn't written to its disks is lost. Reboot asks it first.", "Reset", press, { keep: "Keep it running" });
}

/** Makes a guest a template, after asking: it can't run again. */
export function askTemplate(g: Guest, o: OpenedGuest) {
	confirmDialog(
		`Make ${api.guestName(g)} a template?`,
		`It can't be started again, nor made a guest again: new guests are cloned from it instead. Its disks become the base its linked clones share.`,
		"Make it a template",
		() => void change(g, o, "template", "Making it a template", (c) => hw.makeTemplate(c, g), `Made ${api.guestName(g)} a template`, undefined, true),
		{ tone: "amber", keep: "Keep it a guest" },
	);
}

/**
 * Deletes a guest, after its name's typed: it and its disks are gone, from
 * backup jobs, replication and HA too unless kept. gone opens what's
 * beside it, once it is.
 */
export function deleteDialog(g: Guest, o: OpenedGuest, gone: () => void) {
	const name = api.guestName(g);
	const f = { typed: "", purge: true, unreferenced: true };
	showDialog("hw-delete", () => {
		const why = hw.destroyRefusal(g, o.config);
		const ok = !why && f.typed.trim() === name;
		const go = () => {
			if (!ok) return;
			closeDialog("hw-delete");
			void runTask(`Deleting ${name}`, (c) => hw.destroy(c, g, { purge: f.purge, unreferenced: f.unreferenced }), `Deleted ${name} (${g.vmid})`).then((done) => done && gone());
		};
		return dialogFrame({
			title: `Delete ${name}?`,
			body: [
				<ui.text key="what" style={{ color: "text2" }}>{`${api.kindOf(g.type)} ${g.vmid} and its disks are gone for good, with what's on them. Its backups stay where they're kept.`}</ui.text>,
				why ? problem(why) : null,
				why ? null : labelled(`Type ${name} to delete it`, <ui.field key="typed" autoFocus value={f.typed} placeholder={name} onChange={(v) => void (f.typed = v)} onSubmit={go} />),
				why ? null : <ui.checkbox key="purge" label="Take it out of backup jobs, replication and HA too" checked={f.purge} onChange={(v) => void (f.purge = v)} />,
				why ? null : <ui.checkbox key="unref" label={`Delete disks of vmid ${g.vmid} it doesn't name, too`} checked={f.unreferenced} onChange={(v) => void (f.unreferenced = v)} />,
			],
			actions: [dialogButton("Keep it", () => closeDialog("hw-delete"), "ghost"), dialogButton(phone.on ? "Delete" : `Delete ${name}`, go, "danger", !ok)],
		});
	});
}
