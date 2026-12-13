// A guest's hardware, as its configuration has it and as it's changed:
// its drives (disks, mount points, CD/DVD drives, a cloud-init drive,
// unused disks), its networks, its boot order, PCI devices passed
// through, and the guest itself made a template or deleted. Both the
// page and the command line change hardware through here, so they say
// and refuse the same.
import * as api from "./pve";
import type { Conn, Guest, GuestType } from "./pve";

export type Cfg = Record<string, string | number>;

/** What the page or a command can't do, in words, with a code for scripts and a hint of what to do instead; notes are what was done before it stopped. */
export class HwError extends Error {
	constructor(
		message: string,
		readonly code: string,
		readonly hint?: string,
		readonly notes: string[] = [],
	) {
		super(message);
	}
}

// ---- A configuration line's options ----

/**
 * A disk's or network's line with options changed: each given is set,
 * or taken out where it's undefined; its first value, and the options
 * not named, stay as they were, in their order.
 */
export function withOpts(line: string, set: Record<string, string | undefined>, head?: string): string {
	const parts = String(line).split(",").filter(Boolean);
	let first = parts[0] !== undefined && (!parts[0].includes("=") || /^(virtio|e1000e?|vmxnet3|rtl8139|ne2k_pci|pcnet|i82551|i82557b|i82559er|ne2k_isa)=/i.test(parts[0])) ? parts.shift()! : "";
	if (head !== undefined) first = head;
	const kept: [string, string][] = parts.map((p) => {
		const eq = p.indexOf("=");
		return eq < 0 ? [p, ""] : [p.slice(0, eq), p.slice(eq + 1)];
	});
	for (const [k, v] of Object.entries(set)) {
		const at = kept.findIndex(([x]) => x === k);
		if (v === undefined) {
			if (at >= 0) kept.splice(at, 1);
		} else if (at >= 0) kept[at] = [k, v];
		else kept.push([k, v]);
	}
	return [first, ...kept.map(([k, v]) => `${k}=${v}`)].filter(Boolean).join(",");
}

/** A VM's CPU line with its type changed, its flags kept: old lines name it cputype=. */
export const cpuLine = (was: string, type: string) => (/(^|,)cputype=/.test(was) ? withOpts(was, { cputype: type }, "") : withOpts(was, {}, type));

/** A VM's guest agent line turned on or off, its options (fstrim_cloned_disks…) kept. */
export function agentLine(was: string, on: boolean): string {
	if (/(^|,)enabled=/.test(was)) return withOpts(was, { enabled: on ? "1" : "0" }, "");
	return withOpts(was, {}, on ? "1" : "0");
}

/** Whether a VM's guest agent line has it on. */
export const agentOn = (v: string | number | undefined) => {
	const s = String(v ?? "");
	return api.parseOpts(s).head === "1" || /(^|,)enabled=1/.test(s);
};

// ---- Drives ----

export type DriveKind = "root" | "disk" | "mount" | "cdrom" | "cloudinit" | "efi" | "tpm" | "unused";

/** A drive of a guest: what its configuration's line says. */
export interface Drive {
	key: string;
	kind: DriveKind;
	/** Its volume (local-lvm:vm-100-disk-0), a device's path, an ISO's volume, or none. */
	volume: string;
	/** The storage it's on; "" for a device passed through, or a drive with nothing in it. */
	storage: string;
	/** Its size in bytes; NaN where the line doesn't say. */
	size: number;
	opts: Record<string, string>;
	line: string;
}

/** Every drive of a guest: the root disk first, then its disks and mount points, CD/DVD drives, a cloud-init drive, EFI and TPM state, and its unused disks last. */
export function drives(type: GuestType, cfg: Cfg): Drive[] {
	const re = type === "lxc" ? /^(rootfs|mp\d+|unused\d+)$/ : /^(scsi\d+|virtio\d+|sata\d+|ide\d+|efidisk\d+|tpmstate\d+|unused\d+)$/;
	const rank: Record<DriveKind, number> = { root: 0, disk: 1, mount: 1, cdrom: 2, cloudinit: 3, efi: 4, tpm: 5, unused: 6 };
	return Object.keys(cfg)
		.filter((k) => re.test(k))
		.map((key) => {
			const line = String(cfg[key]);
			const { head, opts } = api.parseOpts(line);
			const volume = head || opts.volume || opts.file || "";
			const kind: DriveKind =
				key === "rootfs" ? "root"
				: /^mp/.test(key) ? "mount"
				: /^unused/.test(key) ? "unused"
				: /^efidisk/.test(key) ? "efi"
				: /^tpmstate/.test(key) ? "tpm"
				: /cloudinit/.test(volume) ? "cloudinit"
				: opts.media === "cdrom" ? "cdrom"
				: "disk";
			const storage = volume.includes(":") && !volume.startsWith("/") ? volume.split(":")[0]! : "";
			return { key, kind, volume: volume === "none" ? "" : volume, storage, size: api.sizeBytes(opts.size ?? ""), opts, line };
		})
		.sort((a, b) => rank[a.kind] - rank[b.kind] || a.key.localeCompare(b.key, undefined, { numeric: true }));
}

/** A drive's name, in words: "Disk scsi0", "Root disk", "Mount point mp0", "CD/DVD drive ide2". */
export function driveName(d: Drive): string {
	const words: Record<DriveKind, string> = { root: "Root disk", disk: "Disk", mount: "Mount point", cdrom: "CD/DVD drive", cloudinit: "Cloud-init drive", efi: "EFI disk", tpm: "TPM state", unused: "Unused disk" };
	return d.kind === "root" ? words.root : `${words[d.kind]} ${d.key}`;
}

/** What a drive is, in a sentence's words: "a CD/DVD drive", "an unused disk". */
export function driveWhat(d: Drive): string {
	const words: Record<DriveKind, string> = { root: "the root disk", disk: "a disk", mount: "a mount point", cdrom: "a CD/DVD drive", cloudinit: "a cloud-init drive", efi: "an EFI disk", tpm: "TPM state", unused: "an unused disk" };
	return words[d.kind];
}

/** What's set of a drive beyond its volume and size, in words. */
export function driveFlags(d: Drive): string[] {
	const o = d.opts;
	return [
		o.mp ? `at ${o.mp}` : "",
		o.iothread === "1" ? "I/O thread" : "",
		o.ssd === "1" ? "SSD" : "",
		o.discard === "on" ? "discard" : "",
		o.cache && o.cache !== "none" ? `cache ${o.cache}` : "",
		o.ro === "1" ? "read-only" : "",
		o.backup === "0" ? "not backed up" : "",
		o.replicate === "0" ? "not replicated" : "",
	].filter(Boolean);
}

/** Whether a drive is the host's own: a folder of it bind-mounted in a container, a disk or partition passed through to a VM. It's on no storage: it neither grows nor moves, and taking it out leaves it where it is. */
export const fromHost = (d: Drive) => d.volume.startsWith("/");

/** Whether a drive is one that grows, moves and is detached: a disk or mount point, the root disk too (grow and move only). */
export const isData = (d: Drive) => d.kind === "disk" || d.kind === "mount" || d.kind === "root";

/** How many of each bus a VM has, as Proxmox allows. */
export const BUSES = { scsi: 31, virtio: 16, sata: 6, ide: 4 } as const;
export type Bus = keyof typeof BUSES;

/** The first free slot of a kind: scsi1, mp0, net1, unused0; undefined where all are taken. */
export function freeSlot(cfg: Cfg, prefix: Bus | "mp" | "net" | "unused"): string | undefined {
	const most = prefix === "mp" || prefix === "unused" ? 256 : prefix === "net" ? 32 : BUSES[prefix];
	for (let i = 0; i < most; i++) if (cfg[`${prefix}${i}`] === undefined) return `${prefix}${i}`;
	return undefined;
}

/** A VM's disk's I/O thread works on VirtIO, and on SCSI with a controller of its own per disk (virtio-scsi-single). */
export const iothreadOk = (cfg: Cfg, bus: Bus) => bus === "virtio" || (bus === "scsi" && String(cfg.scsihw ?? "") === "virtio-scsi-single");

/** A mount point's path: absolute, not / itself, with nothing Proxmox's line would split on. */
export const mountPathOk = (p: string) => /^\/[^,;=\s]+$/.test(p.trim()) && p.trim() !== "/";

/** What a new disk is: where, how big (GiB), and how it's attached. */
export interface NewDisk {
	storage: string;
	gib: number;
	/** A VM's bus; a container's are mount points. */
	bus?: Bus;
	/** A mount point's path in the container. */
	path?: string;
	ssd?: boolean;
	discard?: boolean;
	iothread?: boolean;
	/** Left out of backups, where false. */
	backup?: boolean;
}

/**
 * Adds a disk: a VM's on a bus (its next free slot), a container's as a
 * mount point. A VM's is made by a task (its UPID); a container's at
 * once (null). The slot it took is said.
 */
export async function addDisk(c: Conn, g: Guest, cfg: Cfg, n: NewDisk): Promise<{ key: string; upid: string | null }> {
	if (!Number.isFinite(n.gib) || n.gib <= 0) throw new HwError(`${n.gib} isn't a size: a number of GiB.`, "bad_size");
	if (g.type === "lxc") {
		const path = (n.path ?? "").trim();
		if (!mountPathOk(path)) throw new HwError(`${path || "Nothing"} isn't a path to mount it at: an absolute one, as /mnt/data.`, "bad_path");
		if (drives("lxc", cfg).some((d) => d.opts.mp === path)) throw new HwError(`Something is mounted at ${path} already.`, "taken");
		const key = freeSlot(cfg, "mp");
		if (!key) throw new HwError(`${api.guestName(g)} has every mount point taken.`, "no_slot");
		const line = withOpts(`${n.storage}:${n.gib}`, { mp: path, backup: n.backup === false ? "0" : "1" });
		await api.req<null>(c, "PUT", `${api.guestPath(g)}/config`, { [key]: line });
		return { key, upid: null };
	}
	const bus = n.bus ?? "scsi";
	const key = freeSlot(cfg, bus);
	if (!key) throw new HwError(`${api.guestName(g)} has every ${bus.toUpperCase()} slot taken.`, "no_slot");
	const line = withOpts(`${n.storage}:${n.gib}`, {
		iothread: n.iothread && iothreadOk(cfg, bus) ? "1" : undefined,
		ssd: n.ssd && bus !== "virtio" ? "1" : undefined,
		discard: n.discard ? "on" : undefined,
		backup: n.backup === false ? "0" : undefined,
	});
	const upid = await api.req<string | null>(c, "POST", `${api.guestPath(g)}/config`, { [key]: line });
	return { key, upid };
}

/**
 * Moves a disk to another storage, by a task: a running VM's as it runs;
 * a container's only while it's stopped. The copy it leaves behind is
 * deleted unless keep, then an unused disk.
 */
export function moveDisk(c: Conn, g: Guest, d: Drive, storage: string, keep = false): Promise<string> {
	if (fromHost(d)) throw new HwError(`${d.key} is the host's ${d.volume}, on no storage: it can't be moved.`, "from_host");
	if (d.storage === storage) throw new HwError(`${driveName(d)} is on ${storage} already.`, "same_storage");
	if (g.type === "lxc") {
		if (g.status === "running") throw new HwError(`${api.guestName(g)} is running: a container's volumes move only while it's stopped.`, "running");
		return api.req<string>(c, "POST", `${api.guestPath(g)}/move_volume`, { volume: d.key, storage, delete: keep ? 0 : 1 });
	}
	return api.req<string>(c, "POST", `${api.guestPath(g)}/move_disk`, { disk: d.key, storage, delete: keep ? 0 : 1 });
}

/** Detaches a disk or mount point: it stays on its storage as an unused disk, to attach again or delete; the host's own (fromHost) stays where it is, and only the guest's use of it goes. */
export function detachDrive(c: Conn, g: Guest, d: Drive): Promise<null> {
	if (d.kind === "root") throw new HwError("A container's root disk can't be detached.", "root");
	if (!isData(d)) throw new HwError(`${d.key} isn't a disk.`, "not_disk");
	return api.req<null>(c, "PUT", `${api.guestPath(g)}/config`, { delete: d.key });
}

/** Takes out a drive that holds no data of its: a CD/DVD drive, a cloud-init drive. */
export function removeDrive(c: Conn, g: Guest, d: Drive): Promise<null> {
	if (d.kind !== "cdrom" && d.kind !== "cloudinit") throw new HwError(`${d.key} holds data: detach it instead.`, "holds_data");
	return api.req<null>(c, "PUT", `${api.guestPath(g)}/config`, { delete: d.key });
}

/** Deletes an unused disk: its volume is gone from its storage. */
export function deleteUnused(c: Conn, g: Guest, d: Drive): Promise<null> {
	if (d.kind !== "unused") throw new HwError(`${d.key} isn't an unused disk: detach it first, and it becomes one.`, "not_unused");
	return api.req<null>(c, "PUT", `${api.guestPath(g)}/config`, { delete: d.key });
}

/** Attaches an unused disk again: a VM's on a bus, a container's at a path. The slot it took is said. */
export async function attachUnused(c: Conn, g: Guest, cfg: Cfg, d: Drive, o: { bus?: Bus; path?: string }): Promise<string> {
	if (d.kind !== "unused") throw new HwError(`${d.key} isn't an unused disk.`, "not_unused");
	if (g.type === "lxc") {
		const path = (o.path ?? "").trim();
		if (!mountPathOk(path)) throw new HwError(`${path || "Nothing"} isn't a path to mount it at: an absolute one, as /mnt/data.`, "bad_path");
		const key = freeSlot(cfg, "mp");
		if (!key) throw new HwError(`${api.guestName(g)} has every mount point taken.`, "no_slot");
		await api.req<null>(c, "PUT", `${api.guestPath(g)}/config`, { [key]: `${d.volume},mp=${path}` });
		return key;
	}
	const bus = o.bus ?? "scsi";
	const key = freeSlot(cfg, bus);
	if (!key) throw new HwError(`${api.guestName(g)} has every ${bus.toUpperCase()} slot taken.`, "no_slot");
	await api.req<null>(c, "PUT", `${api.guestPath(g)}/config`, { [key]: withOpts(d.volume, { iothread: iothreadOk(cfg, bus) ? "1" : undefined }) });
	return key;
}

/** What can be changed of a disk's options: a VM's (ssd, discard, iothread, cache, backup), a mount point's (path, read-only, backup). */
export interface DiskOptions {
	backup?: boolean;
	ssd?: boolean;
	discard?: boolean;
	iothread?: boolean;
	cache?: "none" | "writeback" | "writethrough" | "directsync" | "unsafe";
	readOnly?: boolean;
	path?: string;
}

export const CACHES = ["none", "writeback", "writethrough", "directsync", "unsafe"] as const;

/** A drive's line with its options changed. A default (backed up, no cache, not read-only) is written by leaving it out, as Proxmox does. */
export function diskLine(g: Guest, cfg: Cfg, d: Drive, o: DiskOptions): string {
	const set: Record<string, string | undefined> = {};
	const flag = (v: boolean | undefined, on: string) => (v === undefined ? undefined : v ? on : null);
	const put = (k: string, v: string | null | undefined) => {
		if (v === undefined) return;
		set[k] = v === null ? undefined : v;
	};
	if (o.backup !== undefined) put("backup", o.backup ? null : "0");
	if (g.type === "lxc") {
		if (o.readOnly !== undefined) put("ro", flag(o.readOnly, "1"));
		if (o.path !== undefined) {
			if (d.kind !== "mount") throw new HwError("Only a mount point has a path: the root disk is /.", "root");
			if (!mountPathOk(o.path)) throw new HwError(`${o.path} isn't a path to mount it at: an absolute one, as /mnt/data.`, "bad_path");
			const path = o.path.trim();
			if (drives("lxc", cfg).some((x) => x.key !== d.key && x.opts.mp === path)) throw new HwError(`Something is mounted at ${o.path} already.`, "taken");
			put("mp", o.path.trim());
		}
	} else {
		const bus = d.key.replace(/\d+$/, "") as Bus;
		if (o.ssd !== undefined) {
			if (bus === "virtio" && o.ssd) throw new HwError("A VirtIO disk can't say it's an SSD: SCSI, SATA and IDE can.", "bad_option");
			put("ssd", flag(o.ssd, "1"));
		}
		if (o.discard !== undefined) put("discard", flag(o.discard, "on"));
		if (o.iothread !== undefined) {
			if (o.iothread && !iothreadOk(cfg, bus)) throw new HwError("An I/O thread needs VirtIO, or SCSI on the VirtIO SCSI single controller.", "bad_option");
			put("iothread", flag(o.iothread, "1"));
		}
		if (o.cache !== undefined) put("cache", o.cache === "none" ? null : o.cache);
	}
	return withOpts(d.line, set);
}

/** Sets a drive's options. A running VM takes most at its next start. */
export const setDiskOptions = (c: Conn, g: Guest, cfg: Cfg, d: Drive, o: DiskOptions) => api.req<null>(c, "PUT", `${api.guestPath(g)}/config`, { [d.key]: diskLine(g, cfg, d, o) });

// ---- CD/DVD drives and cloud-init ----

/** A CD/DVD drive's line: an ISO in it, or none. */
export const cdromLine = (iso: string) => `${iso || "none"},media=cdrom`;

/**
 * Puts an ISO in a VM's CD/DVD drive, or takes it out (""): a drive is added where it has none, or where add says to beside
 * those it has (ide2 where it's free, else its first free IDE, then SATA). The drive's key is said.
 */
export async function setCdrom(c: Conn, g: Guest, cfg: Cfg, iso: string, key?: string, add = false): Promise<string> {
	if (g.type !== "qemu") throw new HwError(`${api.guestName(g)} is a container: only a VM has a CD/DVD drive.`, "container");
	const cds = drives("qemu", cfg).filter((d) => d.kind === "cdrom");
	let k = add ? undefined : (key ?? cds[0]?.key);
	if (k && !cds.some((d) => d.key === k)) throw new HwError(`${api.guestName(g)} has no CD/DVD drive ${k}${cds.length ? `: ${cds.map((d) => d.key).join(", ")}` : ""}.`, "no_drive");
	if (!k) {
		if (!iso) throw new HwError(`${api.guestName(g)} has no CD/DVD drive to empty.`, "no_drive");
		const free = cfg.ide2 === undefined ? "ide2" : (freeSlot(cfg, "ide") ?? freeSlot(cfg, "sata"));
		if (!free) throw new HwError(`${api.guestName(g)} has no IDE or SATA slot free for a CD/DVD drive.`, "no_slot");
		k = free;
	}
	await api.req<null>(c, "PUT", `${api.guestPath(g)}/config`, { [k]: cdromLine(iso) });
	return k;
}

/** Adds a cloud-init drive to a VM, on a storage: its first free IDE slot (ide2 where it's free), else SCSI. */
export async function addCloudInitDrive(c: Conn, g: Guest, cfg: Cfg, storage: string): Promise<string> {
	if (g.type !== "qemu") throw new HwError(`${api.guestName(g)} is a container: cloud-init is a VM's.`, "container");
	if (drives("qemu", cfg).some((d) => d.kind === "cloudinit")) throw new HwError(`${api.guestName(g)} has a cloud-init drive already.`, "exists");
	const k = (cfg.ide2 === undefined ? "ide2" : undefined) ?? freeSlot(cfg, "ide") ?? freeSlot(cfg, "scsi");
	if (!k) throw new HwError(`${api.guestName(g)} has no slot free for a cloud-init drive.`, "no_slot");
	await api.req<null>(c, "PUT", `${api.guestPath(g)}/config`, { [k]: `${storage}:cloudinit` });
	return k;
}

// ---- Networks ----

export const MODELS = [
	{ value: "virtio", label: "VirtIO (fastest)" },
	{ value: "e1000", label: "Intel E1000" },
	{ value: "e1000e", label: "Intel E1000E" },
	{ value: "vmxnet3", label: "VMware vmxnet3" },
	{ value: "rtl8139", label: "Realtek RTL8139" },
];

/** A network of a guest, as its line says. */
export interface Net {
	key: string;
	/** A VM's card's model. */
	model?: string;
	/** A container's interface's name, as eth0. */
	name?: string;
	mac: string;
	bridge: string;
	/** Its VLAN, or "". */
	tag: string;
	firewall: boolean;
	/** Its rate limit, in MB/s, or "". */
	rate: string;
	/** Disconnected, as its cable pulled. */
	linkDown: boolean;
	/** A container's addresses: dhcp, an address with its prefix, auto (IPv6), manual, or "". */
	ip: string;
	gw: string;
	ip6: string;
	gw6: string;
	mtu: string;
	line: string;
}

export function nets(type: GuestType, cfg: Cfg): Net[] {
	return Object.keys(cfg)
		.filter((k) => /^net\d+$/.test(k))
		.sort(api.diskOrder)
		.map((key) => {
			const line = String(cfg[key]);
			const { head, opts } = api.parseOpts(line);
			const [model, mac] = type === "qemu" ? head.split("=") : [undefined, opts.hwaddr];
			return {
				key,
				model: type === "qemu" ? model : undefined,
				name: type === "lxc" ? opts.name : undefined,
				mac: (mac ?? "").toLowerCase(),
				bridge: opts.bridge ?? "",
				tag: opts.tag ?? "",
				firewall: opts.firewall === "1",
				rate: opts.rate ?? "",
				linkDown: opts.link_down === "1",
				ip: opts.ip ?? "",
				gw: opts.gw ?? "",
				ip6: opts.ip6 ?? "",
				gw6: opts.gw6 ?? "",
				mtu: opts.mtu ?? "",
				line,
			};
		});
}

/** What a network is to be: what's left out stays as it was (a new one's, as Proxmox would make it). */
export interface NetSpec {
	model?: string;
	name?: string;
	/** Its MAC; "" for one Proxmox makes. */
	mac?: string;
	bridge?: string;
	tag?: string;
	firewall?: boolean;
	rate?: string;
	linkDown?: boolean;
	ip?: string;
	gw?: string;
	ip6?: string;
	gw6?: string;
	mtu?: string;
}

export const macOk = (m: string) => /^([0-9a-f]{2}:){5}[0-9a-f]{2}$/i.test(m.trim()) && !(parseInt(m.trim().slice(0, 2), 16) & 1);
export const vlanOk = (t: string) => /^\d+$/.test(t.trim()) && Number(t) >= 1 && Number(t) <= 4094;
export const rateOk = (r: string) => /^\d+(\.\d+)?$/.test(r.trim()) && Number(r) > 0;
/** An IPv4 address with its prefix: 192.168.1.20/24. */
export const cidr4Ok = (s: string) => {
	const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})\/(\d{1,2})$/.exec(s.trim());
	return !!m && m.slice(1, 5).every((x) => Number(x) <= 255) && Number(m[5]) <= 32;
};
export const ip4Ok = (s: string) => /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.test(s.trim()) && s.trim().split(".").every((x) => Number(x) <= 255);
export const cidr6Ok = (s: string) => /^[0-9a-f:]+\/\d{1,3}$/i.test(s.trim()) && s.includes(":");
export const ip6Ok = (s: string) => /^[0-9a-f:]+$/i.test(s.trim()) && s.includes(":");
export const ifaceOk = (s: string) => /^[a-z][a-z0-9_.-]{0,14}$/i.test(s.trim());

/** Why a network spec won't do, in words; "" when it will. */
export function netProblem(type: GuestType, s: NetSpec): string {
	if (s.mac && !macOk(s.mac)) return `${s.mac} isn't a MAC address a card can have: six pairs of hex digits, the first even (bc:24:11:12:34:56).`;
	if (s.tag && !vlanOk(s.tag)) return `${s.tag} isn't a VLAN: 1 to 4094.`;
	if (s.rate && !rateOk(s.rate)) return `${s.rate} isn't a rate: a number of MB/s.`;
	if (s.mtu && !(/^\d+$/.test(s.mtu) && Number(s.mtu) >= 576 && Number(s.mtu) <= 65520)) return `${s.mtu} isn't an MTU: 576 to 65520.`;
	if (s.model && !MODELS.some((m) => m.value === s.model)) return `${s.model} isn't a card: ${MODELS.map((m) => m.value).join(", ")}.`;
	if (type === "lxc") {
		if (s.name !== undefined && !ifaceOk(s.name)) return `${s.name || "Nothing"} isn't an interface's name: as eth0.`;
		if (s.ip && !["dhcp", "manual"].includes(s.ip) && !cidr4Ok(s.ip)) return `${s.ip} isn't an IPv4 address: dhcp, or one with its prefix (192.168.1.20/24).`;
		if (s.gw && !ip4Ok(s.gw)) return `${s.gw} isn't a gateway's address.`;
		if (s.gw && !cidr4Ok(s.ip ?? "")) return "A gateway goes with a static address.";
		if (s.ip6 && !["dhcp", "auto", "manual"].includes(s.ip6) && !cidr6Ok(s.ip6)) return `${s.ip6} isn't an IPv6 address: auto, dhcp, or one with its prefix.`;
		if (s.gw6 && !ip6Ok(s.gw6)) return `${s.gw6} isn't an IPv6 gateway's address.`;
	}
	return "";
}

/** A network's line from a spec, over the line it had (or a new one's). */
export function netLine(type: GuestType, was: string | undefined, s: NetSpec): string {
	const str = (v: string | undefined) => (v === undefined ? undefined : v.trim() || null);
	const set: Record<string, string | undefined> = {};
	const put = (k: string, v: string | null | undefined) => {
		if (v === undefined) return;
		set[k] = v === null ? undefined : v;
	};
	put("bridge", str(s.bridge));
	put("tag", str(s.tag));
	put("firewall", s.firewall === undefined ? undefined : s.firewall ? "1" : null);
	put("rate", str(s.rate));
	put("link_down", s.linkDown === undefined ? undefined : s.linkDown ? "1" : null);
	put("mtu", str(s.mtu));
	if (type === "qemu") {
		const { head } = api.parseOpts(was ?? "");
		const [model0, mac0] = was ? head.split("=") : ["virtio", ""];
		const model = s.model ?? model0 ?? "virtio";
		const mac = s.mac === undefined ? (mac0 ?? "") : s.mac.trim().toUpperCase();
		return withOpts(was ?? "", set, mac ? `${model}=${mac}` : model);
	}
	put("name", str(s.name));
	put("hwaddr", s.mac === undefined ? undefined : s.mac.trim() ? s.mac.trim().toUpperCase() : null);
	put("ip", str(s.ip));
	put("gw", str(s.gw));
	put("ip6", str(s.ip6));
	put("gw6", str(s.gw6));
	if (!was) {
		// A container's network as Proxmox's wizard makes one: veth, by DHCP.
		const line = withOpts(`name=${s.name?.trim() || "eth0"}`, { bridge: "vmbr0", ...set });
		return line.includes("ip=") ? line : `${line},ip=dhcp`;
	}
	return withOpts(was, set, "");
}

/** The next free interface name of a container: eth1 beside eth0. */
export function nextIface(cfg: Cfg): string {
	const used = new Set(nets("lxc", cfg).map((n) => n.name));
	for (let i = 0; ; i++) if (!used.has(`eth${i}`)) return `eth${i}`;
}

/** Adds a network, in the next free slot: the key it took. */
export async function addNet(c: Conn, g: Guest, cfg: Cfg, s: NetSpec): Promise<string> {
	const key = freeSlot(cfg, "net");
	if (!key) throw new HwError(`${api.guestName(g)} has every network slot taken.`, "no_slot");
	const spec = g.type === "lxc" ? { ...s, name: s.name?.trim() || nextIface(cfg) } : s;
	if (g.type === "lxc" && nets("lxc", cfg).some((n) => n.name === spec.name)) throw new HwError(`${api.guestName(g)} has an interface ${spec.name} already.`, "taken");
	const why = netProblem(g.type, spec);
	if (why) throw new HwError(why, "bad_value");
	await api.req<null>(c, "PUT", `${api.guestPath(g)}/config`, { [key]: netLine(g.type, undefined, { bridge: "vmbr0", firewall: true, ...spec }) });
	return key;
}

/** Changes a network, as a spec says. */
export async function setNet(c: Conn, g: Guest, cfg: Cfg, key: string, s: NetSpec): Promise<void> {
	const n = nets(g.type, cfg).find((x) => x.key === key);
	if (!n) throw new HwError(`${api.guestName(g)} has no network ${key}${nets(g.type, cfg).length ? `: ${nets(g.type, cfg).map((x) => x.key).join(", ")}` : ""}.`, "no_net");
	const name = s.name?.trim();
	if (g.type === "lxc" && name !== undefined && nets("lxc", cfg).some((x) => x.key !== key && x.name === name)) throw new HwError(`${api.guestName(g)} has an interface ${s.name} already.`, "taken");
	const why = netProblem(g.type, s);
	if (why) throw new HwError(why, "bad_value");
	await api.req<null>(c, "PUT", `${api.guestPath(g)}/config`, { [key]: netLine(g.type, n.line, s) });
}

export function removeNet(c: Conn, g: Guest, cfg: Cfg, key: string): Promise<null> {
	if (!nets(g.type, cfg).some((x) => x.key === key)) throw new HwError(`${api.guestName(g)} has no network ${key}.`, "no_net");
	return api.req<null>(c, "PUT", `${api.guestPath(g)}/config`, { delete: key });
}

/** A network in words: "VirtIO on vmbr0, VLAN 10, firewall, 50 MB/s". */
export function netWords(type: GuestType, n: Net): string {
	const model = type === "qemu" ? (MODELS.find((m) => m.value === n.model)?.label.replace(/ \(.*\)$/, "") ?? n.model) : n.name;
	const addr = type === "lxc" ? [n.ip ? (n.ip === "dhcp" ? "DHCP" : n.ip) : "", n.ip6 && n.ip6 !== "manual" ? (n.ip6 === "auto" ? "IPv6 auto" : n.ip6 === "dhcp" ? "DHCPv6" : n.ip6) : ""].filter(Boolean).join(", ") : "";
	return [`${model}${n.bridge ? ` on ${n.bridge}` : ""}`, n.tag ? `VLAN ${n.tag}` : "", addr, n.firewall ? "firewall" : "", n.rate ? `${n.rate} MB/s` : "", n.mtu ? `MTU ${n.mtu}` : ""].filter(Boolean).join(", ");
}

// ---- Boot order ----

/** What a VM can boot from: its disks, CD/DVD drives and networks, in the order it boots, then those it doesn't. */
export function bootables(cfg: Cfg): { key: string; on: boolean }[] {
	const order = api.bootOrder("qemu", cfg);
	const all = [...drives("qemu", cfg).filter((d) => d.kind === "disk" || d.kind === "cdrom").map((d) => d.key), ...nets("qemu", cfg).map((n) => n.key)];
	return [...order.filter((k) => all.includes(k)).map((key) => ({ key, on: true })), ...all.filter((k) => !order.includes(k)).map((key) => ({ key, on: false }))];
}

/** A VM's boot line: order=scsi0;ide2;net0. Each must be a disk, a CD/DVD drive or a network of it. */
export function bootLine(cfg: Cfg, order: string[]): string {
	const all = bootables(cfg).map((b) => b.key);
	const bad = order.find((k) => !all.includes(k));
	if (bad) throw new HwError(`${bad} isn't a device it can boot from: ${all.join(", ") || "it has none"}.`, "bad_device");
	if (new Set(order).size !== order.length) throw new HwError("A device is in the order once.", "bad_device");
	return `order=${order.join(";")}`;
}

// ---- The guest itself ----

/** Deletes a guest and its disks. purge takes it out of backup jobs, replication and HA too; unreferenced deletes the disks of its vmid its configuration doesn't name. */
export function destroy(c: Conn, g: Guest, o: { purge: boolean; unreferenced: boolean }): Promise<string> {
	const q = [o.purge ? "purge=1" : "", o.unreferenced ? "destroy-unreferenced-disks=1" : ""].filter(Boolean).join("&");
	return api.req<string>(c, "DELETE", `${api.guestPath(g)}${q ? `?${q}` : ""}`);
}

/** Why a guest can't be deleted now, in words; "" when it can. */
export function destroyRefusal(g: Guest, cfg: Cfg | undefined): string {
	if (String(cfg?.protection ?? "0") === "1") return `${api.guestName(g)} is protected: turn its protection off first.`;
	if (g.status === "running") return `${api.guestName(g)} is running: shut it down first.`;
	return "";
}

/** Makes a guest a template, which can't run again but is cloned from: its UPID, or null where it's done at once. */
export function makeTemplate(c: Conn, g: Guest): Promise<string | null> {
	if (g.template) throw new HwError(`${api.guestName(g)} is a template already.`, "template");
	if (g.status === "running") throw new HwError(`${api.guestName(g)} is running: shut it down first.`, "running");
	return api.req<string | null>(c, "POST", `${api.guestPath(g)}/template`, {});
}

// ---- PCI passthrough ----

/** A node's PCI device, with the mapping that is it and the VMs that have it. */
export interface PciRow extends api.PciDevice {
	gpu: boolean;
	mapping: string | null;
	usedBy: string[];
}

/** A node's PCI devices, each with its mapping and the VMs that have it. */
export async function pciTable(c: Conn, node: string, list?: api.Resource[]): Promise<PciRow[]> {
	const res = list ?? (await api.resources(c));
	const vms = res.filter((r): r is Guest => r.type === "qemu" && r.node === node && !r.template) as Guest[];
	const [devs, maps, cfgs] = await Promise.all([
		api.hostPci(c, node),
		api.pciMappings(c).catch(() => [] as api.PciMapping[]),
		Promise.all(vms.map((g) => api.guestConfig(c, g).catch(() => ({}) as Cfg))),
	]);
	return devs.map((d) => {
		const mapping = api.mappingFor(maps, node, d.id) ?? api.mappingFor(maps, node, d.id.replace(/\.\d$/, ""));
		const usedBy = vms.filter((_, i) => api.pciSlots(cfgs[i]!).some((x) => (x.path && (x.path === d.id || d.id.startsWith(`${x.path}.`))) || (x.mapping && x.mapping === mapping))).map((g) => `${api.guestName(g)} (${g.vmid})`);
		return { ...d, gpu: /^0x03/.test(d.class), mapping: mapping ?? null, usedBy };
	});
}

/** Whether a device is one worth offering: in an IOMMU group, and a GPU, mapped, in use, or not a disk's, network's, audio or USB controller. */
export const pciShown = (r: PciRow) => r.iommugroup >= 0 && (r.gpu || !!r.mapping || r.usedBy.length > 0 || !/^0x0(1|2|4|c)/.test(r.class));

export interface PassOptions {
	pcie?: boolean;
	primary?: boolean;
	allFunctions?: boolean;
	/** The name of a new mapping; made from the device's when left out. */
	mapping?: string;
	/** Attach it though another VM passes it with a ROM file this can't set. */
	withoutRom?: boolean;
}

/** What passing a device through did: the slot and mapping, whether the mapping was made, and the other VMs that have it. */
export interface Passed {
	slot: string;
	mapping: string;
	made: boolean;
	holders: Guest[];
	/** It had it already: nothing changed. */
	already: boolean;
}

/**
 * Passes a node's PCI device through to a VM, by a mapping (made from its
 * address where there's none: a token may pass a mapping, where only
 * root@pam may pass a raw device). Refuses, with what to do, where
 * another VM passes it with a ROM file only root@pam may set, unless
 * withoutRom: without it an integrated GPU's start can take the host down.
 */
export async function passThrough(c: Conn, g: Guest, what: string, o: PassOptions): Promise<Passed> {
	if (g.type !== "qemu") throw new HwError(`${api.guestName(g)} is a container: only a VM takes a PCI device.`, "container");
	const cfg = await api.guestConfig(c, g);
	if (o.pcie && !api.isQ35(cfg)) throw new HwError(`${api.guestName(g)}'s machine isn't q35, which PCI-Express needs.`, "not_q35", `swarm proxmox set ${g.vmid} --machine q35`);
	const slot = api.freePciSlot(cfg);
	if (!slot) throw new HwError(`${api.guestName(g)} has every PCI slot taken.`, "no_slot");
	const maps = await api.pciMappings(c).catch((e) => {
		throw e instanceof api.PveError && e.status === 501 ? new HwError("This Proxmox has no PCI mappings: they came in Proxmox VE 8.0. Pass the device through in Proxmox, as root@pam.", "too_old") : e;
	});
	let mapping = maps.find((m) => m.id === what)?.id;
	// The device's path on this node: from its mapping, or the address given.
	let devPath = maps.find((m) => m.id === what)?.map.map((e) => api.parseOpts(e).opts).find((x) => x.node === g.node)?.path?.toLowerCase();
	let made = false;
	if (!mapping) {
		const addr = api.pciAddress(what);
		if (!addr) throw new HwError(`${what} is neither a PCI address (c4:00.0) nor a mapping (${maps.map((m) => m.id).join(", ") || "there are none"}).`, "bad_device", "swarm proxmox pci-devices");
		const full = addr.includes(".") ? addr : `${addr}.0`;
		const path = o.allFunctions ? full.replace(/\.\d$/, "") : full;
		devPath = path;
		const dev = (await api.hostPci(c, g.node)).find((d) => d.id === full);
		if (!dev) throw new HwError(`${g.node} has no PCI device ${full}.`, "bad_device", `swarm proxmox pci-devices --node ${g.node}`);
		mapping = api.mappingFor(maps, g.node, path);
		if (!mapping) {
			const name = o.mapping ?? api.mappingName(dev, path);
			if (!/^[a-z][a-z0-9_-]+$/i.test(name)) throw new HwError(`${name} isn't a mapping's name: a letter, then letters, digits, - or _.`, "bad_value");
			if (maps.some((m) => m.id === name)) throw new HwError(`There's a mapping ${name} already, of another device: name this one with --mapping.`, "taken");
			await api.addPciMapping(c, name, g.node, path, dev);
			mapping = name;
			made = true;
		}
	}
	if (api.pciSlots(cfg).some((x) => x.mapping === mapping)) return { slot: api.pciSlots(cfg).find((x) => x.mapping === mapping)!.key, mapping, made, holders: [], already: true };
	// Who else has it: only one of them can run at once; and how they pass it, before this one does.
	const others = (await api.resources(c)).filter((r): r is Guest => r.type === "qemu" && r.node === g.node && r.vmid !== g.vmid && !r.template) as Guest[];
	const cfgs = await Promise.all(others.map((x) => api.guestConfig(c, x).catch(() => ({}) as Cfg)));
	const same = (p?: string) => !!p && !!devPath && (p === devPath || p.startsWith(`${devPath}.`) || devPath.startsWith(`${p}.`));
	const holders = others.filter((_, i) => api.pciSlots(cfgs[i]!).some((x) => x.mapping === mapping || same(x.path)));
	// A ROM file the device works with elsewhere: only root@pam may set one. Without it QEMU reads the device's own,
	// which an integrated GPU may not have: its start can hang the host, every guest with it. So not without a yes.
	const roms = holders.flatMap((h) => api.pciSlots(cfgs[others.indexOf(h)]!).filter((x) => x.mapping === mapping || same(x.path)).map((x) => ({ vm: h, slot: x, rom: api.parseOpts(x.value).opts.romfile })).filter((x) => x.rom));
	if (roms.length && !o.withoutRom) {
		const how = roms.map((x) => `${x.slot.path ?? x.slot.mapping} with ROM ${x.rom}`).join(", ");
		const first = roms[0]!.vm;
		throw new HwError(
			`${api.guestName(first)} (${first.vmid}) passes it ${how}, and only root@pam may set a ROM file. Without one, starting ${api.guestName(g)} can take the host down with every guest on it: pass it through in Proxmox as root@pam, as ${api.guestName(first)} has it (its BIOS too: ${String(cfgs[others.indexOf(first)]!.bios ?? "seabios")}).`,
			"needs_rom",
			"--without-rom attaches it anyway: ask the user first",
			made ? [`Mapped it as ${mapping}, for root@pam or a later try.`] : [],
		);
	}
	await api.setPci(c, g, slot, mapping, { pcie: !!o.pcie, primary: !!o.primary });
	return { slot, mapping, made, holders, already: false };
}
