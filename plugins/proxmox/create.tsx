// A new guest, made from nothing as Proxmox's own wizard makes one, in a
// dialog: a container from a template, or a VM booting an ISO. It asks
// what matters (where, its name, a template or an ISO, cores, memory and
// a disk, its network) and takes Proxmox's defaults for the rest.
import { ui, type Child } from "swarm";
import * as api from "./pve";
import type { NodeStorage, Volume } from "./pve";
import { conn, guests, nodes, PAGE, runTask } from "./store";
import { faint, problem, tabs } from "./view";
import { closeDialog, dialogButton, dialogFrame, showDialog } from "./dialog";
import { bone } from "./bones";

type Kind = "lxc" | "qemu";

interface Form {
	kind: Kind;
	node: string;
	vmid: string;
	name: string;
	template: string;
	iso: string;
	ostype: api.NewVm["ostype"];
	cores: string;
	memory: string;
	disk: string;
	storage: string;
	bridge: string;
	password: string;
	sshKeys: string;
	start: boolean;
	/** What the node offers, as read; why not, if it couldn't be. */
	read?: { node: string; templates: Volume[]; isos: Volume[]; disks: NodeStorage[]; bridges: string[] };
	readErr: string;
}

const hostOk = (s: string) => /^[a-zA-Z0-9]([a-zA-Z0-9.-]{0,61}[a-zA-Z0-9])?$/.test(s);
const vmidOk = (s: string) => /^\d+$/.test(s) && Number(s) >= 100 && Number(s) <= 999_999_999 && !guests().some((g) => g.vmid === Number(s));
const intIn = (s: string, lo: number, hi: number) => /^\d+$/.test(s.trim()) && Number(s) >= lo && Number(s) <= hi;

const labelled = (label: string, child: Child, hint?: string, bad = false): Child => (
	<ui.box key={label} style={{ gap: 6, minWidth: 0, flex: 1 }}>
		<ui.text style={{ fontSize: "small", fontWeight: 500, color: "text2" }}>{label}</ui.text>
		{child}
		{hint ? <ui.text style={{ fontSize: "small", color: bad ? "red" : "text3" }}>{hint}</ui.text> : null}
	</ui.box>
);
const row = (...kids: Child[]): Child => <ui.box style={{ flexDirection: "row", gap: 12, flexWrap: "wrap" }}>{kids}</ui.box>;
const pick = { marginLeft: -8, alignSelf: "flex-start" as const, maxWidth: "100%" as const };

/** Reads what a node offers a new guest: its templates and ISOs, the storages a disk can be on, its bridges. */
async function readNode(f: Form) {
	const c = conn();
	if (!c) return;
	const node = f.node;
	f.read = undefined;
	f.readErr = "";
	ui.update();
	try {
		const [tStores, iStores, disks, bridges] = await Promise.all([
			api.nodeStorages(c, node, "vztmpl"),
			api.nodeStorages(c, node, "iso"),
			api.nodeStorages(c, node, f.kind === "lxc" ? "rootdir" : "images"),
			api.bridges(c, node).catch(() => ["vmbr0"]),
		]);
		const content = async (stores: NodeStorage[], kind: "vztmpl" | "iso") => (await Promise.all(stores.filter((s) => s.active !== 0).map((s) => api.storageContent(c, node, s.storage, kind).catch(() => [] as Volume[])))).flat().sort((a, b) => api.volumeName(a.volid).localeCompare(api.volumeName(b.volid)));
		const [templates, isos] = await Promise.all([content(tStores, "vztmpl"), content(iStores, "iso")]);
		if (f.node !== node) return;
		const d = disks.filter((s) => s.active !== 0);
		f.read = { node, templates, isos, disks: d, bridges: bridges.length ? bridges : ["vmbr0"] };
		if (!f.template || !templates.some((t) => t.volid === f.template)) f.template = templates.find((t) => /debian|ubuntu/i.test(t.volid))?.volid ?? templates[0]?.volid ?? "";
		if (f.iso && !isos.some((t) => t.volid === f.iso)) f.iso = "";
		if (!d.some((s) => s.storage === f.storage)) f.storage = (d.find((s) => /lvm|zfs|ceph|rbd/.test(s.type)) ?? d[0])?.storage ?? "";
		if (!f.read.bridges.includes(f.bridge)) f.bridge = f.read.bridges.includes("vmbr0") ? "vmbr0" : f.read.bridges[0]!;
	} catch (e) {
		if (f.node === node) f.readErr = e instanceof Error ? e.message : String(e);
	}
	ui.update();
}

/** Opens the dialog for a new container or VM, on node (else the first online). */
export function newGuest(kind: Kind, node?: string) {
	const online = nodes().filter((n) => n.status === "online").map((n) => n.node!);
	const f: Form = { kind, node: node && online.includes(node) ? node : online[0] ?? "", vmid: "", name: "", template: "", iso: "", ostype: "l26", cores: kind === "lxc" ? "1" : "2", memory: kind === "lxc" ? "512" : "2048", disk: kind === "lxc" ? "8" : "32", storage: "", bridge: "vmbr0", password: "", sshKeys: "", start: true, readErr: "" };
	const c = conn();
	if (c) void api.nextId(c).then((id) => {
		if (!f.vmid) f.vmid = String(id);
		ui.update();
	}).catch(() => undefined);
	if (f.node) void readNode(f);
	showDialog("new-guest", () => render(f, online));
}

function render(f: Form, online: string[]): Child {
	const r = f.read;
	const lxc = f.kind === "lxc";
	const errs = {
		vmid: f.vmid && !vmidOk(f.vmid) ? (guests().some((g) => g.vmid === Number(f.vmid)) ? `${f.vmid} is taken.` : "A number from 100.") : "",
		name: f.name && !hostOk(f.name) ? "Letters, digits, - and ., as a host's name." : "",
		cores: f.cores && !intIn(f.cores, 1, 512) ? "1 or more." : "",
		memory: f.memory && !intIn(f.memory, 16, 4_194_304) ? "In MiB, 16 or more." : "",
		disk: f.disk && !intIn(f.disk, 1, 131_072) ? "In GiB, 1 or more." : "",
		password: lxc && f.password && f.password.length < 5 ? "5 characters at least." : "",
	};
	const ready = !!r && vmidOk(f.vmid) && !!f.name && hostOk(f.name) && intIn(f.cores, 1, 512) && intIn(f.memory, 16, 4_194_304) && intIn(f.disk, 1, 131_072) && !!f.storage && (!lxc || (!!f.template && (f.password.length >= 5 || !!f.sshKeys.trim())));
	const set = (k: "vmid" | "name" | "cores" | "memory" | "disk" | "password" | "sshKeys") => (v: string) => void (f[k] = v);
	const create = () => {
		if (!ready) return;
		const vmid = Number(f.vmid);
		const name = f.name.trim();
		const node = f.node;
		const base = { vmid, cores: Number(f.cores), memory: Number(f.memory), storage: f.storage, disk: Number(f.disk), bridge: f.bridge, start: f.start };
		closeDialog("new-guest");
		void runTask(
			lxc ? `Creating container ${name}` : `Creating VM ${name}`,
			(c) => (lxc ? api.createContainer(c, node, { ...base, hostname: name, template: f.template, password: f.password || undefined, sshKeys: f.sshKeys }) : api.createVm(c, node, { ...base, name, iso: f.iso, ostype: f.ostype })),
			`Created ${name} (${vmid})${f.start ? ", and started it" : ""}`,
		).then((ok) => ok && ui.navTo(PAGE, `guests/g/${f.kind}-${vmid}`, { title: name }));
	};
	const body: Child[] = [
		tabs("kind", "What", f.kind, [{ value: "lxc", label: "Container" }, { value: "qemu", label: "Virtual machine" }], (v) => {
			f.kind = v as Kind;
			f.cores = f.kind === "lxc" ? "1" : "2";
			f.memory = f.kind === "lxc" ? "512" : "2048";
			f.disk = f.kind === "lxc" ? "8" : "32";
			void readNode(f);
		}, { fill: true }),
		row(
			labelled("Name", <ui.field key="name" autoFocus value={f.name} placeholder={lxc ? "app" : "web"} onChange={set("name")} onSubmit={create} />, errs.name || undefined, !!errs.name),
			<ui.box key="vmidbox" style={{ width: 110 }}>{labelled("vmid", <ui.field key="vmid" value={f.vmid} placeholder="Next free" onChange={set("vmid")} onSubmit={create} />, errs.vmid || undefined, !!errs.vmid)}</ui.box>,
		),
		online.length > 1 ? labelled("Node", <ui.select label="Node" value={f.node} options={online.map((n) => ({ value: n, label: n }))} onChange={(v) => { f.node = v; void readNode(f); }} style={pick} />) : null,
	];
	if (f.readErr) body.push(problem(f.readErr));
	else if (!r) body.push(<ui.box key="bones" style={{ gap: 14 }}>{[bone("30%", 9), bone("100%", 30, { borderRadius: 6 }), bone("40%", 9), bone("100%", 30, { borderRadius: 6 })]}</ui.box>);
	else {
		if (lxc)
			body.push(
				r.templates.length
					? labelled("Template", <ui.select label="Template" value={f.template} options={r.templates.map((t) => ({ value: t.volid, label: api.volumeName(t.volid) }))} onChange={(v) => void (f.template = v)} style={pick} />)
					: problem(`${f.node} has no container templates: download one in Proxmox, under a storage's CT Templates, Templates.`),
			);
		else
			body.push(
				row(
					labelled("Boot from", <ui.select label="ISO" value={f.iso} options={[{ value: "", label: "No ISO yet" }, ...r.isos.map((t) => ({ value: t.volid, label: api.volumeName(t.volid) }))]} onChange={(v) => { f.iso = v; if (/win/i.test(v)) f.ostype = "win11"; }} style={pick} />, r.isos.length ? undefined : "No ISOs on its storage: upload one in Proxmox, or boot it from the network."),
					labelled("System", <ui.select label="System" value={f.ostype} options={[{ value: "l26", label: "Linux" }, { value: "win11", label: "Windows 11" }, { value: "win10", label: "Windows 10" }, { value: "other", label: "Other" }]} onChange={(v) => void (f.ostype = v as Form["ostype"])} style={pick} />),
				),
			);
		body.push(
			row(
				labelled("Cores", <ui.field key="cores" value={f.cores} onChange={set("cores")} onSubmit={create} />, errs.cores || undefined, !!errs.cores),
				labelled("Memory, MiB", <ui.field key="memory" value={f.memory} onChange={set("memory")} onSubmit={create} />, errs.memory || undefined, !!errs.memory),
				labelled("Disk, GiB", <ui.field key="disk" value={f.disk} onChange={set("disk")} onSubmit={create} />, errs.disk || undefined, !!errs.disk),
			),
			r.disks.length
				? row(
						labelled("Disk on", <ui.select label="Storage" value={f.storage} options={r.disks.map((s) => ({ value: s.storage, label: `${s.storage}${s.avail !== undefined ? ` (${api.bytes(s.avail)} free)` : ""}` }))} onChange={(v) => void (f.storage = v)} style={pick} />),
						labelled("Network", <ui.select label="Bridge" value={f.bridge} options={r.bridges.map((b) => ({ value: b, label: b }))} onChange={(v) => void (f.bridge = v)} style={pick} />, "By DHCP."),
					)
				: problem(`No storage of ${f.node} holds ${lxc ? "containers" : "VM disks"}.`),
		);
		if (lxc)
			body.push(
				labelled("Root password", <ui.field key="password" secret value={f.password} placeholder="5 characters at least" onChange={set("password")} onSubmit={create} />, errs.password || undefined, !!errs.password),
				labelled("SSH keys", <ui.field key="ssh" value={f.sshKeys} placeholder="ssh-ed25519 AAAA… (optional, or in place of a password)" onChange={set("sshKeys")} onSubmit={create} style={{ fontFamily: "mono" }} />),
			);
		body.push(<ui.checkbox key="start" label="Start it once it's made" checked={f.start} onChange={(v) => void (f.start = v)} />);
		if (lxc) body.push(<ui.text key="unpriv" style={faint}>Unprivileged, with nesting on, as Proxmox makes one by default.</ui.text>);
	}
	return dialogFrame({
		title: lxc ? "New container" : "New virtual machine",
		icon: lxc ? "box" : "monitor",
		body,
		actions: [dialogButton("Cancel", () => closeDialog("new-guest"), "ghost"), dialogButton("Create", create, "primary", !ready)],
	});
}
