// A new guest, made from nothing as Proxmox's own wizard makes one, in a
// dialog: a container from a template, or a VM booting an ISO. It asks
// what matters (where, its name, a template or an ISO, cores, memory and
// a disk, its network) and takes Proxmox's defaults for the rest.
import { ui, type Child } from "swarm";
import * as api from "./pve";
import { conn, guests, nodes, PAGE, readOffer, runTask, state, type Offer } from "./store";
import { faint, problem, tabs } from "./view";
import { closeDialog, dialogButton, dialogFrame, showDialog } from "./dialog";
import { pickBone } from "./bones";

type Kind = "lxc" | "qemu";

interface Form {
	kind: Kind;
	node: string;
	vmid: string;
	name: string;
	template: string;
	iso: string;
	/** Windows' VirtIO drivers' ISO, or "". */
	drivers: string;
	ostype: api.NewVm["ostype"];
	cores: number;
	/** GiB. */
	memory: number;
	/** GiB. */
	disk: number;
	storage: string;
	bridge: string;
	password: string;
	sshKeys: string;
	start: boolean;
}

const hostOk = (s: string) => /^[a-zA-Z0-9]([a-zA-Z0-9.-]{0,61}[a-zA-Z0-9])?$/.test(s);
const vmidOk = (s: string) => /^\d+$/.test(s) && Number(s) >= 100 && Number(s) <= 999_999_999 && !guests().some((g) => g.vmid === Number(s));
const intIn = (n: number, lo: number, hi: number) => Number.isInteger(n) && n >= lo && n <= hi;
/** A kind's cores, memory (GiB) and disk (GiB) to start from. */
const sizes = (k: Kind) => (k === "lxc" ? { cores: 1, memory: 0.5, disk: 8 } : { cores: 2, memory: 2, disk: 32 });

const labelled = (label: string, child: Child, hint?: string, bad = false): Child => (
	<ui.box key={label} style={{ gap: 6, minWidth: 0, flex: 1 }}>
		<ui.text style={{ fontSize: "small", fontWeight: 500, color: "text2" }}>{label}</ui.text>
		{child}
		{hint ? <ui.text style={{ fontSize: "small", color: bad ? "red" : "text3" }}>{hint}</ui.text> : null}
	</ui.box>
);
const row = (...kids: Child[]): Child => <ui.box style={{ flexDirection: "row", gap: 12, flexWrap: "wrap" }}>{kids}</ui.box>;
const pick = { marginLeft: -8, alignSelf: "flex-start" as const, maxWidth: "100%" as const };

/** The storages of what was read that hold this kind's disk. */
const disksOf = (f: Form) => {
	const r = state.offers.get(f.node);
	return (f.kind === "lxc" ? r?.rootDisks : r?.imageDisks) ?? [];
};

/** Chooses what the form starts with, of what the node offers this kind: what was chosen, where it still can be. */
function settle(f: Form) {
	const r = state.offers.get(f.node);
	if (!r) return;
	if (!f.template || !r.templates.some((t) => t.volid === f.template)) f.template = r.templates.find((t) => /debian|ubuntu/i.test(t.volid))?.volid ?? r.templates[0]?.volid ?? "";
	if (f.iso && !r.isos.some((t) => t.volid === f.iso)) f.iso = "";
	if (f.drivers && !r.isos.some((t) => t.volid === f.drivers)) f.drivers = "";
	const d = disksOf(f);
	if (!d.some((s) => s.storage === f.storage)) f.storage = (d.find((s) => /lvm|zfs|ceph|rbd/.test(s.type)) ?? d[0])?.storage ?? "";
	if (!r.bridges.includes(f.bridge)) f.bridge = r.bridges.includes("vmbr0") ? "vmbr0" : r.bridges[0]!;
}

/**
 * The form on its node: it shows what the node offered last, at once,
 * and what it offers now as that's read (render settles on either,
 * keeping what was chosen where it still can be).
 */
function onNode(f: Form) {
	void readOffer(f.node);
}

/** Opens the dialog for a new container or VM, on node (else the first online). */
export function newGuest(kind: Kind, node?: string) {
	const online = nodes().filter((n) => n.status === "online").map((n) => n.node!);
	const f: Form = { kind, node: node && online.includes(node) ? node : online[0] ?? "", vmid: "", name: "", template: "", iso: "", drivers: "", ostype: "l26", ...sizes(kind), storage: "", bridge: "vmbr0", password: "", sshKeys: "", start: true };
	const c = conn();
	if (c) void api.nextId(c).then((id) => {
		if (!f.vmid) f.vmid = String(id);
		ui.update();
	}).catch(() => undefined);
	if (f.node) onNode(f);
	showDialog("new-guest", () => render(f, online));
}

/** A system chosen: Windows takes 4 GiB and 64 GiB at least, and virtio-win's ISO where the node has one. */
function pickSystem(f: Form, sys: Form["ostype"]) {
	f.ostype = sys;
	if (!api.windows(sys)) return;
	f.memory = Math.max(f.memory, 4);
	f.disk = Math.max(f.disk, 64);
	if (!f.drivers) f.drivers = state.offers.get(f.node)?.isos.find((t) => /virtio-win/i.test(t.volid))?.volid ?? "";
}

/** What its disks take of the storage chosen, where that's more than it has free: thin storage takes it, and fills as it's written; thick refuses. */
function room(f: Form, disks: api.NodeStorage[], win: boolean): Child {
	const s = disks.find((d) => d.storage === f.storage);
	if (s?.avail === undefined) return null;
	// A Windows VM's EFI disk and TPM are a few MiB beside it.
	const want = f.disk * 1024 ** 3 + (win ? 8 * 1048576 : 0);
	if (want <= s.avail) return null;
	const thin = /^(lvmthin|zfspool|rbd|dir|nfs|cifs|glusterfs|btrfs)$/.test(s.type);
	return (
		<ui.text key="room" style={{ fontSize: "small", color: thin ? "amber" : "red" }}>
			{thin ? `${s.storage} has ${api.bytes(s.avail)} free: the disk is made, but the storage fills once more than that is written to it.` : `${s.storage} has ${api.bytes(s.avail)} free: Proxmox refuses a ${f.disk} GiB disk there.`}
		</ui.text>
	);
}

function render(f: Form, online: string[]): Child {
	settle(f);
	const r = state.offers.get(f.node);
	const readErr = state.offersErr.get(f.node);
	const lxc = f.kind === "lxc";
	const mib = Math.round(f.memory * 1024);
	const win = !lxc && api.windows(f.ostype);
	const errs = {
		vmid: f.vmid && !vmidOk(f.vmid) ? (guests().some((g) => g.vmid === Number(f.vmid)) ? `${f.vmid} is taken.` : "A number from 100.") : "",
		name: f.name && !hostOk(f.name) ? "Letters, digits, - and ., as a host's name." : "",
		cores: !intIn(f.cores, 1, 512) ? "1 or more." : "",
		memory: !intIn(mib, 16, 4_194_304) ? "16 MiB or more." : "",
		disk: !intIn(f.disk, 1, 131_072) ? "A whole number of GiB, 1 or more." : "",
		password: lxc && f.password && f.password.length < 5 ? "5 characters at least." : "",
	};
	const ready = !!r && vmidOk(f.vmid) && !!f.name && hostOk(f.name) && !errs.cores && !errs.memory && !errs.disk && !!f.storage && (!lxc || (!!f.template && (f.password.length >= 5 || !!f.sshKeys.trim())));
	const set = (k: "vmid" | "name" | "password" | "sshKeys") => (v: string) => void (f[k] = v);
	const create = () => {
		if (!ready) return;
		const vmid = Number(f.vmid);
		const name = f.name.trim();
		const node = f.node;
		const base = { vmid, cores: f.cores, memory: mib, storage: f.storage, disk: f.disk, bridge: f.bridge, start: f.start };
		closeDialog("new-guest");
		void runTask(
			lxc ? `Creating container ${name}` : `Creating VM ${name}`,
			(c) => (lxc ? api.createContainer(c, node, { ...base, hostname: name, template: f.template, password: f.password || undefined, sshKeys: f.sshKeys }) : api.createVm(c, node, { ...base, name, iso: f.iso, ostype: f.ostype, drivers: win ? f.drivers : "" })),
			`Created ${name} (${vmid})${f.start ? ", and started it" : ""}`,
		).then((ok) => ok && ui.navTo(PAGE, `guests/g/${f.kind}-${vmid}`, { title: name }));
	};
	const body: Child[] = [
		tabs("kind", "What", f.kind, [{ value: "lxc", label: "Container" }, { value: "qemu", label: "Virtual machine" }], (v) => {
			f.kind = v as Kind;
			Object.assign(f, sizes(f.kind));
			settle(f);
		}, { fill: true }),
		row(
			labelled("Name", <ui.field key="name" autoFocus value={f.name} placeholder={lxc ? "app" : "web"} onChange={set("name")} onSubmit={create} />, errs.name || undefined, !!errs.name),
			<ui.box key="vmidbox" style={{ width: 110 }}>{labelled("vmid", <ui.field key="vmid" value={f.vmid} placeholder="Next free" onChange={set("vmid")} onSubmit={create} />, errs.vmid || undefined, !!errs.vmid)}</ui.box>,
		),
		online.length > 1 ? labelled("Node", <ui.select label="Node" value={f.node} options={online.map((n) => ({ value: n, label: n }))} onChange={(v) => { f.node = v; onNode(f); }} style={pick} />) : null,
	];
	// The whole form from the first, a bone where a choice is still being
	// read: it's the size it will be as it opens, and what doesn't wait
	// (the name, cores, memory, the password) is there to fill in at once.
	const disks = disksOf(f);
	const choice = (label: string, of: (r: Offer) => Child, hint?: string, wide = 150): Child => labelled(label, r ? of(r) : pickBone(wide), hint);
	if (readErr) body.push(problem(`Couldn't read what ${f.node} offers: ${readErr}`));
	if (lxc)
		body.push(
			r && !r.templates.length
				? problem(`${f.node} has no container templates: download one in Storage (a storage that holds them, Templates from Proxmox).`)
				: choice("Template", (r) => <ui.select label="Template" value={f.template} options={r.templates.map((t) => ({ value: t.volid, label: api.volumeName(t.volid) }))} onChange={(v) => void (f.template = v)} style={pick} />, undefined, 240),
		);
	else
		body.push(
			row(
				choice("Boot from", (r) => <ui.select label="ISO" value={f.iso} options={[{ value: "", label: "No ISO yet" }, ...r.isos.map((t) => ({ value: t.volid, label: api.volumeName(t.volid) }))]} onChange={(v) => { f.iso = v; const sys = api.isoSystem(v); if (sys) pickSystem(f, sys); }} style={pick} />, r && !r.isos.length ? "No ISOs on its storage: download one in Storage, or boot it from the network." : undefined, 110),
				labelled("System", <ui.select label="System" value={f.ostype} options={[{ value: "l26", label: "Linux" }, { value: "win11", label: "Windows 11" }, { value: "win10", label: "Windows 10" }, { value: "other", label: "Other" }]} onChange={(v) => pickSystem(f, v as Form["ostype"])} style={pick} />),
			),
			win
				? choice(
						"Windows' VirtIO drivers",
						(r) => <ui.select label="Drivers ISO" value={f.drivers} options={[{ value: "", label: "None" }, ...r.isos.map((t) => ({ value: t.volid, label: api.volumeName(t.volid) }))]} onChange={(v) => void (f.drivers = v)} style={pick} />,
						f.drivers ? "In a second CD/DVD drive: Windows' setup sees the disk once it loads the driver from it (vioscsi)." : "Windows' setup can't see a VirtIO disk without them: download virtio-win's ISO in Storage.",
						110,
					)
				: null,
		);
	body.push(
		row(
			labelled("Cores", <ui.number label="Cores" value={f.cores} min={1} max={512} step={1} onChange={(v) => void (f.cores = v)} />, errs.cores || undefined, !!errs.cores),
			labelled("Memory", <ui.number label="Memory" value={f.memory} min={0.25} step={0.25} unit="GiB" onChange={(v) => void (f.memory = v)} />, errs.memory || undefined, !!errs.memory),
			labelled("Disk", <ui.number label="Disk" value={f.disk} min={1} max={131_072} step={1} unit="GiB" onChange={(v) => void (f.disk = v)} />, errs.disk || undefined, !!errs.disk),
		),
		r && !disks.length
			? problem(`No storage of ${f.node} holds ${lxc ? "containers" : "VM disks"}.`)
			: row(
					choice("Disk on", () => <ui.select label="Storage" value={f.storage} options={disks.map((s) => ({ value: s.storage, label: `${s.storage}${s.avail !== undefined ? ` (${api.bytes(s.avail)} free)` : ""}` }))} onChange={(v) => void (f.storage = v)} style={pick} />),
					choice("Network", (r) => <ui.select label="Bridge" value={f.bridge} options={r.bridges.map((b) => ({ value: b, label: b }))} onChange={(v) => void (f.bridge = v)} style={pick} />, "By DHCP.", 60),
				),
		room(f, disks, win),
	);
	if (lxc)
		body.push(
			labelled("Root password", <ui.field key="password" secret value={f.password} placeholder="5 characters at least" onChange={set("password")} onSubmit={create} />, errs.password || undefined, !!errs.password),
			labelled("SSH keys", <ui.field key="ssh" value={f.sshKeys} placeholder="ssh-ed25519 AAAA… (optional, or in place of a password)" onChange={set("sshKeys")} onSubmit={create} style={{ fontFamily: "mono" }} />),
		);
	body.push(<ui.checkbox key="start" label="Start it once it's made" checked={f.start} onChange={(v) => void (f.start = v)} />);
	if (lxc) body.push(<ui.text key="unpriv" style={faint}>Unprivileged, with nesting on, as Proxmox makes one by default.</ui.text>);
	return dialogFrame({
		title: lxc ? "New container" : "New virtual machine",
		body,
		actions: [dialogButton("Cancel", () => closeDialog("new-guest"), "ghost"), dialogButton("Create", create, "primary", !ready)],
	});
}
