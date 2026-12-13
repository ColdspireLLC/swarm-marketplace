// The command line's hardware: a guest's drives (disks, mount points,
// CD/DVD drives, unused disks), its networks and its boot order, and the
// guest made a template, reset or deleted. What they change is worked out
// in hw.ts, which the page shares.
import { cliCommand, PluginCliError, type CommandIO } from "swarm";
import * as api from "./pve";
import type { Conn, Guest } from "./pve";
import * as hw from "./hw";

/** What cli.ts lends: its wrapper, its finding a guest, its following a task, and its shared options. */
export interface CliKit {
	guard: <I extends { options: Record<string, unknown> }>(fn: (input: I, io: CommandIO, need: () => Conn) => Promise<void | number>) => (input: I, io: CommandIO) => Promise<void | number>;
	guestOf: (c: Conn, what: string) => Promise<Guest>;
	runTask: (c: Conn, upid: string, done: string, wait: boolean, io: CommandIO) => Promise<number>;
	json: { readonly json: { readonly type: "boolean"; readonly description: string } };
	noWait: { readonly "no-wait": { readonly type: "boolean"; readonly description: string } };
	guestArg: { name: string; description: string; required: boolean };
}

const yesNo = (description: string) => ({ type: "enum" as const, values: ["yes", "no"], description });
const str = (description: string) => ({ type: "string" as const, description });
const flag = (v: unknown) => (v === undefined ? undefined : v === "yes");

/** A size given for a new disk (32, 32G, 1T), in whole GiB; NaN where it isn't one. */
export function gibOf(s: string): number {
	const t = s.trim();
	const b = /^\d+$/.test(t) ? Number(t) * 1024 ** 3 : api.sizeBytes(t);
	const g = b / 1024 ** 3;
	return Number.isFinite(g) && g >= 1 && Number.isInteger(g) ? g : NaN;
}

/** The storage a guest's new disk goes on: the one named, which must take its kind, else its node's first LVM, ZFS or Ceph one. */
async function storageFor(c: Conn, g: Guest, named: string | undefined, content: "images" | "rootdir"): Promise<string> {
	const stores = (await api.nodeStorages(c, g.node, content)).filter((s) => s.active !== 0);
	const storage = named ?? (stores.find((s) => /lvm|zfs|ceph|rbd/.test(s.type)) ?? stores[0])?.storage;
	if (!storage || !stores.some((s) => s.storage === storage)) throw new PluginCliError(`${g.node} has no storage ${storage ?? ""} for ${content === "rootdir" ? "containers" : "VM disks"}: ${stores.map((s) => s.storage).join(", ") || "none"}.`, { code: "no_storage" });
	return storage;
}

function driveOf(g: Guest, cfg: hw.Cfg, key: string, want?: (d: hw.Drive) => boolean): hw.Drive {
	const all = hw.drives(g.type, cfg);
	const d = all.find((x) => x.key === key);
	if (!d) throw new PluginCliError(`${api.guestName(g)} has no drive ${key}: ${all.map((x) => x.key).join(", ") || "none"}.`, { code: "no_disk" });
	if (want && !want(d)) throw new PluginCliError(`${key} isn't a disk or mount point: it's ${hw.driveWhat(d)}.`, { code: "wrong_drive" });
	return d;
}

const netOptions = {
	bridge: str("The bridge it joins (vmbr0)"),
	model: str("A VM's card: virtio (fastest), e1000, e1000e, vmxnet3 or rtl8139"),
	vlan: str("Its VLAN tag, 1 to 4094; \"\" for none"),
	firewall: yesNo("Whether the guest's firewall rules apply to it"),
	rate: str("A rate limit in MB/s; \"\" for none"),
	mac: str("Its MAC address; \"\" for one Proxmox makes"),
	mtu: str("Its MTU; \"\" for the bridge's"),
	name: str("A container's interface's name (eth1)"),
	ip: str("A container's IPv4: dhcp, or an address with its prefix (192.168.1.20/24)"),
	gw: str("A container's IPv4 gateway, with a static address"),
	ip6: str("A container's IPv6: auto, dhcp, or an address with its prefix"),
	gw6: str("A container's IPv6 gateway"),
};

function netSpec(g: Guest, o: Record<string, unknown>): hw.NetSpec {
	const s = (k: string) => (o[k] === undefined ? undefined : String(o[k]));
	if (g.type === "lxc" && o.model !== undefined) throw new PluginCliError(`${api.guestName(g)} is a container: its networks have no model.`, { code: "container" });
	if (g.type === "qemu") for (const k of ["name", "ip", "gw", "ip6", "gw6"]) if (o[k] !== undefined) throw new PluginCliError(`${api.guestName(g)} is a VM: --${k} is a container's (a VM sets its addresses inside, or by cloud-init).`, { code: "vm" });
	return { bridge: s("bridge"), model: s("model"), tag: s("vlan"), firewall: flag(o.firewall), rate: s("rate"), mac: s("mac"), mtu: s("mtu"), name: s("name"), ip: s("ip"), gw: s("gw"), ip6: s("ip6"), gw6: s("gw6"), linkDown: o.link === undefined ? undefined : o.link === "down" };
}

const driveJson = (d: hw.Drive) => ({ key: d.key, kind: d.kind, volume: d.volume || null, storage: d.storage || null, size: Number.isFinite(d.size) ? d.size : null, options: d.opts });

export function hardwareCommands(k: CliKit): Record<string, ReturnType<typeof cliCommand>> {
	const { guard, guestOf, runTask, json, noWait, guestArg } = k;
	const diskArg = { name: "disk", description: "The drive: scsi0, virtio1, rootfs, mp0, unused0…", required: true };
	return {
		disks: cliCommand({
			summary: "A guest's drives: disks, mount points, CD/DVD drives, cloud-init, EFI and TPM state, and unused disks",
			positionals: [guestArg],
			options: json,
			run: guard(async ({ positionals, options }, io, need) => {
				const c = need();
				const g = await guestOf(c, positionals.guest as string);
				const ds = hw.drives(g.type, await api.guestConfig(c, g));
				if (options.json) return io.print(JSON.stringify(ds.map(driveJson)));
				if (!ds.length) return io.print(`${api.guestName(g)} has no drives.`);
				for (const d of ds) io.print(`${d.key.padEnd(10)} ${hw.driveName(d).replace(` ${d.key}`, "").padEnd(17)} ${(d.volume || "empty").padEnd(36)} ${Number.isFinite(d.size) ? api.bytes(d.size) : ""}${hw.driveFlags(d).length ? `  ${hw.driveFlags(d).join(", ")}` : ""}`.trimEnd());
			}),
		}),
		"disk-add": cliCommand({
			summary: "Add a disk to a VM, or a mount point to a container",
			positionals: [guestArg, { name: "size", description: "Its size: 32 or 32G for GiB, 1T", required: true }],
			options: {
				...noWait,
				storage: { type: "string", description: "Where it goes; the node's first LVM, ZFS or Ceph storage when left out" },
				bus: { type: "enum", values: ["scsi", "virtio", "sata", "ide"], description: "A VM's bus; scsi when left out" },
				path: { type: "string", description: "Where a container mounts it (/mnt/data)" },
				ssd: { type: "boolean", description: "A VM's disk says it's an SSD (not on VirtIO)" },
				discard: { type: "boolean", description: "A VM's disk passes TRIM on, freeing thin storage" },
				"no-iothread": { type: "boolean", description: "Without an I/O thread of its own (VirtIO and SCSI single have one by default)" },
				"no-backup": { type: "boolean", description: "Leave it out of backups" },
			},
			run: guard(async ({ positionals, options }, io, need) => {
				const c = need();
				const g = await guestOf(c, positionals.guest as string);
				const gib = gibOf(String(positionals.size));
				if (!Number.isFinite(gib)) throw new PluginCliError(`${positionals.size} isn't a size: a whole number of GiB (32, 32G, 1T).`, { code: "bad_size" });
				if (g.type === "lxc" && !options.path) throw new PluginCliError("Say where the container mounts it: --path /mnt/data.", { code: "no_path" });
				if (g.type === "qemu" && options.path) throw new PluginCliError(`${api.guestName(g)} is a VM: it mounts its disks itself, so no --path.`, { code: "vm" });
				const cfg = await api.guestConfig(c, g);
				const storage = await storageFor(c, g, options.storage as string | undefined, g.type === "lxc" ? "rootdir" : "images");
				const r = await hw.addDisk(c, g, cfg, { storage, gib, bus: options.bus as hw.Bus | undefined, path: options.path as string | undefined, ssd: !!options.ssd, discard: !!options.discard, iothread: !options["no-iothread"], backup: !options["no-backup"] });
				const done = `Added ${g.type === "lxc" ? `mount point ${r.key} at ${options.path}` : `disk ${r.key}`}, ${gib} GiB on ${storage}, to ${api.guestName(g)}`;
				const code = r.upid ? await runTask(c, r.upid, done, !options["no-wait"], io) : (io.print(`${done}.`), 0);
				if (code === 0 && g.type === "qemu") io.print("Inside it, partition and format it before it's used (it's a blank disk).");
				return code;
			}),
		}),
		"disk-move": cliCommand({
			summary: "Move a guest's disk to another storage: a running VM's as it runs, a container's while it's stopped",
			positionals: [guestArg, diskArg, { name: "storage", description: "The storage it moves to", required: true }],
			options: { ...noWait, keep: { type: "boolean", description: "Keep the copy it leaves behind, as an unused disk" } },
			run: guard(async ({ positionals, options }, io, need) => {
				const c = need();
				const g = await guestOf(c, positionals.guest as string);
				const d = driveOf(g, await api.guestConfig(c, g), String(positionals.disk), hw.isData);
				const storage = await storageFor(c, g, String(positionals.storage), g.type === "lxc" ? "rootdir" : "images");
				const upid = await hw.moveDisk(c, g, d, storage, !!options.keep);
				return runTask(c, upid, `Moved ${api.guestName(g)}'s ${d.key} from ${d.storage} to ${storage}${options.keep ? ", the old copy kept as an unused disk" : ""}`, !options["no-wait"], io);
			}),
		}),
		"disk-set": cliCommand({
			summary: "Change a disk's options: backed up or not, SSD, discard, I/O thread, cache; a mount point's path or read-only",
			positionals: [guestArg, diskArg],
			options: {
				backup: yesNo("Whether backups include it"),
				ssd: yesNo("A VM's disk says it's an SSD"),
				discard: yesNo("A VM's disk passes TRIM on"),
				iothread: yesNo("A VM's disk has an I/O thread of its own"),
				cache: { type: "enum", values: [...hw.CACHES], description: "A VM's disk's cache: none (safest), writeback (faster, a power cut can lose the last writes)…" },
				"read-only": yesNo("A container's mount point is read-only"),
				path: { type: "string", description: "Where a container mounts it" },
			},
			run: guard(async ({ positionals, options }, io, need) => {
				const c = need();
				const g = await guestOf(c, positionals.guest as string);
				const cfg = await api.guestConfig(c, g);
				const d = driveOf(g, cfg, String(positionals.disk), hw.isData);
				const vmOnly = ["ssd", "discard", "iothread", "cache"].filter((x) => options[x] !== undefined);
				const ctOnly = ["read-only", "path"].filter((x) => options[x] !== undefined);
				if (g.type === "lxc" && vmOnly.length) throw new PluginCliError(`${api.guestName(g)} is a container: --${vmOnly[0]} is a VM's.`, { code: "container" });
				if (g.type === "qemu" && ctOnly.length) throw new PluginCliError(`${api.guestName(g)} is a VM: --${ctOnly[0]} is a container's.`, { code: "vm" });
				const o: hw.DiskOptions = { backup: flag(options.backup), ssd: flag(options.ssd), discard: flag(options.discard), iothread: flag(options.iothread), cache: options.cache as hw.DiskOptions["cache"], readOnly: flag(options["read-only"]), path: options.path as string | undefined };
				if (Object.values(o).every((v) => v === undefined)) throw new PluginCliError("Say what to change: --backup, --ssd, --discard, --iothread, --cache, --read-only or --path.", { code: "nothing" });
				await hw.setDiskOptions(c, g, cfg, d, o);
				io.print(`Changed ${api.guestName(g)}'s ${d.key}.`);
				if (g.status === "running" && g.type === "qemu") io.print("It's running: some of these take hold at its next start.");
			}),
		}),
		"disk-detach": cliCommand({
			summary: "Detach a disk or mount point: it stays on its storage as an unused disk, to attach again or delete",
			positionals: [guestArg, diskArg],
			run: guard(async ({ positionals }, io, need) => {
				const c = need();
				const g = await guestOf(c, positionals.guest as string);
				const d = driveOf(g, await api.guestConfig(c, g), String(positionals.disk));
				await hw.detachDrive(c, g, d);
				io.print(hw.fromHost(d) ? `Took ${d.key} out of ${api.guestName(g)}: the host's ${d.volume} stays as it is.` : `Detached ${d.key} from ${api.guestName(g)}: ${d.volume} is kept as an unused disk.`);
				if (g.status === "running") io.print("It's running: it lets go of it when it can (a VM's when it's next stopped, unless it hotplugs disks).");
			}),
		}),
		"disk-attach": cliCommand({
			summary: "Attach an unused disk again: a VM's on a bus, a container's at a path",
			positionals: [guestArg, { name: "disk", description: "The unused disk: unused0", required: true }],
			options: { bus: { type: "enum", values: ["scsi", "virtio", "sata", "ide"], description: "A VM's bus; scsi when left out" }, path: { type: "string", description: "Where a container mounts it" } },
			run: guard(async ({ positionals, options }, io, need) => {
				const c = need();
				const g = await guestOf(c, positionals.guest as string);
				const cfg = await api.guestConfig(c, g);
				const d = driveOf(g, cfg, String(positionals.disk));
				if (g.type === "lxc" && !options.path) throw new PluginCliError("Say where the container mounts it: --path /mnt/data.", { code: "no_path" });
				const key = await hw.attachUnused(c, g, cfg, d, { bus: options.bus as hw.Bus | undefined, path: options.path as string | undefined });
				io.print(`Attached ${d.volume} to ${api.guestName(g)} as ${key}${g.type === "lxc" ? ` at ${options.path}` : ""}.`);
			}),
		}),
		"disk-delete": cliCommand({
			summary: "Delete an unused disk: its volume is gone from its storage, for good",
			positionals: [guestArg, { name: "disk", description: "The unused disk: unused0 (detach a disk first)", required: true }],
			run: guard(async ({ positionals }, io, need) => {
				const c = need();
				const g = await guestOf(c, positionals.guest as string);
				const d = driveOf(g, await api.guestConfig(c, g), String(positionals.disk));
				await hw.deleteUnused(c, g, d);
				io.print(`Deleted ${d.volume}.`);
			}),
		}),
		cdrom: cliCommand({
			summary: "Put an ISO in a VM's CD/DVD drive (one's added where it has none, or with --add beside those it has), or eject it",
			positionals: [guestArg, { name: "iso", description: "The ISO: its volume ID or part of its file name (swarm proxmox templates lists them), or eject", required: true }],
			options: { drive: { type: "string", description: "Which drive (ide2); its first when left out" }, add: { type: "boolean", description: "Add a drive for it, beside those it has (a second ISO: Windows' VirtIO drivers)" } },
			run: guard(async ({ positionals, options }, io, need) => {
				const c = need();
				const g = await guestOf(c, positionals.guest as string);
				const what = String(positionals.iso);
				let iso = "";
				if (what !== "eject") {
					const isos = (await Promise.all((await api.nodeStorages(c, g.node, "iso")).filter((s) => s.active !== 0).map((s) => api.storageContent(c, g.node, s.storage, "iso").catch(() => [] as api.Volume[])))).flat();
					const hit = isos.find((v) => v.volid === what) ?? isos.find((v) => api.volumeName(v.volid).includes(what));
					if (!hit) throw new PluginCliError(`No ISO on ${g.node} is ${what}: ${isos.map((v) => api.volumeName(v.volid)).join(", ") || "none"}.`, { code: "not_found" });
					iso = hit.volid;
				}
				if (options.add && !iso) throw new PluginCliError("An added drive holds an ISO: give it, not eject.", { code: "bad_iso" });
				if (options.add && options.drive) throw new PluginCliError("Give --drive or --add, not both.", { code: "bad_options" });
				const key = await hw.setCdrom(c, g, await api.guestConfig(c, g), iso, options.drive as string | undefined, !!options.add);
				io.print(iso ? `Put ${api.volumeName(iso)} in ${api.guestName(g)}'s ${key}.` : `Ejected ${api.guestName(g)}'s ${key}.`);
			}),
		}),
		"drive-remove": cliCommand({
			summary: "Take out a VM's CD/DVD drive or cloud-init drive",
			positionals: [guestArg, { name: "drive", description: "The drive: ide2…", required: true }],
			run: guard(async ({ positionals }, io, need) => {
				const c = need();
				const g = await guestOf(c, positionals.guest as string);
				const d = driveOf(g, await api.guestConfig(c, g), String(positionals.drive));
				await hw.removeDrive(c, g, d);
				io.print(`Took ${hw.driveName(d).toLowerCase()} out of ${api.guestName(g)}.`);
			}),
		}),
		networks: cliCommand({
			summary: "A guest's networks: card, bridge, VLAN, MAC, firewall, rate limit, a container's addresses",
			positionals: [guestArg],
			options: json,
			run: guard(async ({ positionals, options }, io, need) => {
				const c = need();
				const g = await guestOf(c, positionals.guest as string);
				const ns = hw.nets(g.type, await api.guestConfig(c, g));
				if (options.json) return io.print(JSON.stringify(ns.map(({ line: _, ...n }) => n)));
				if (!ns.length) return io.print(`${api.guestName(g)} has no networks.`);
				for (const n of ns) io.print(`${n.key.padEnd(6)} ${hw.netWords(g.type, n)}${n.mac ? `, MAC ${n.mac}` : ""}${n.linkDown ? ", disconnected" : ""}`);
			}),
		}),
		"net-add": cliCommand({
			summary: "Add a network to a guest: on vmbr0 with its firewall on, unless told otherwise",
			positionals: [guestArg],
			options: netOptions,
			run: guard(async ({ positionals, options }, io, need) => {
				const c = need();
				const g = await guestOf(c, positionals.guest as string);
				const s = netSpec(g, options);
				const key = await hw.addNet(c, g, await api.guestConfig(c, g), Object.fromEntries(Object.entries(s).filter(([, v]) => v !== undefined)) as hw.NetSpec);
				io.print(`Added ${key} to ${api.guestName(g)}, on ${s.bridge || "vmbr0"}.`);
			}),
		}),
		"net-set": cliCommand({
			summary: "Change a guest's network: its bridge, VLAN, card, MAC, firewall, rate, a container's addresses; --link down disconnects it",
			positionals: [guestArg, { name: "net", description: "The network: net0…", required: true }],
			options: { ...netOptions, link: { type: "enum", values: ["up", "down"], description: "Connect it, or disconnect it as its cable pulled" } },
			run: guard(async ({ positionals, options }, io, need) => {
				const c = need();
				const g = await guestOf(c, positionals.guest as string);
				const s = netSpec(g, options);
				if (Object.values(s).every((v) => v === undefined)) throw new PluginCliError("Say what to change: --bridge, --vlan, --model, --mac, --firewall, --rate, --mtu, --link, or a container's --name, --ip, --gw, --ip6, --gw6.", { code: "nothing" });
				await hw.setNet(c, g, await api.guestConfig(c, g), String(positionals.net), s);
				io.print(`Changed ${api.guestName(g)}'s ${positionals.net}.`);
			}),
		}),
		"net-remove": cliCommand({
			summary: "Take a network out of a guest",
			positionals: [guestArg, { name: "net", description: "The network: net0…", required: true }],
			run: guard(async ({ positionals }, io, need) => {
				const c = need();
				const g = await guestOf(c, positionals.guest as string);
				await hw.removeNet(c, g, await api.guestConfig(c, g), String(positionals.net));
				io.print(`Took ${positionals.net} out of ${api.guestName(g)}.`);
			}),
		}),
		"boot-order": cliCommand({
			summary: "The devices a VM boots from, in order; given devices, it boots from those, in that order",
			positionals: [guestArg, { name: "devices", description: "Its disks, drives and networks, first first: scsi0 ide2 net0", variadic: true }],
			options: json,
			run: guard(async ({ positionals, options }, io, need) => {
				const c = need();
				const g = await guestOf(c, positionals.guest as string);
				if (g.type !== "qemu") throw new PluginCliError(`${api.guestName(g)} is a container: it boots from its root disk.`, { code: "container" });
				const cfg = await api.guestConfig(c, g);
				const want = ((positionals.devices as string[] | undefined) ?? []).flatMap((d) => d.split(/[,;\s]+/)).filter(Boolean);
				if (!want.length) {
					const bs = hw.bootables(cfg);
					if (options.json) return io.print(JSON.stringify({ order: bs.filter((b) => b.on).map((b) => b.key), off: bs.filter((b) => !b.on).map((b) => b.key) }));
					io.print(`${api.guestName(g)} boots from: ${bs.filter((b) => b.on).map((b) => b.key).join(", ") || "nothing"}`);
					if (bs.some((b) => !b.on)) io.print(`Not from: ${bs.filter((b) => !b.on).map((b) => b.key).join(", ")}`);
					return;
				}
				await api.setConfig(c, g, { boot: hw.bootLine(cfg, want) });
				io.print(`${api.guestName(g)} boots from ${want.join(", ")}${g.status === "running" ? ", from its next start" : ""}.`);
			}),
		}),
		reset: cliCommand({
			summary: "Reset a VM at once, as its reset button: it doesn't shut down, and what wasn't written is lost. Prefer reboot",
			positionals: [guestArg],
			options: noWait,
			run: guard(async ({ positionals, options }, io, need) => {
				const c = need();
				const g = await guestOf(c, positionals.guest as string);
				if (g.type !== "qemu") throw new PluginCliError(`${api.guestName(g)} is a container: reboot it.`, { code: "container" });
				if (g.status !== "running") throw new PluginCliError(`${api.guestName(g)} isn't running.`, { code: "not_running" });
				return runTask(c, await api.power(c, g, "reset"), `${api.guestName(g)} (${g.vmid}) reset`, !options["no-wait"], io);
			}),
		}),
		template: cliCommand({
			summary: "Make a stopped guest a template: it can't run again, but new guests are cloned from it",
			positionals: [guestArg],
			options: noWait,
			run: guard(async ({ positionals, options }, io, need) => {
				const c = need();
				const g = await guestOf(c, positionals.guest as string);
				const upid = await hw.makeTemplate(c, g);
				const done = `Made ${api.guestName(g)} (${g.vmid}) a template`;
				return upid ? runTask(c, upid, done, !options["no-wait"], io) : (io.print(`${done}.`), 0);
			}),
		}),
		destroy: cliCommand({
			summary: "Delete a stopped guest and its disks, for good: it's taken out of backup jobs, replication and HA too",
			positionals: [guestArg],
			options: {
				...noWait,
				"keep-jobs": { type: "boolean", description: "Leave it in backup jobs, replication and HA" },
				"keep-unreferenced": { type: "boolean", description: "Keep disks of its vmid its configuration doesn't name" },
			},
			run: guard(async ({ positionals, options }, io, need) => {
				const c = need();
				const g = await guestOf(c, positionals.guest as string);
				const why = hw.destroyRefusal(g, await api.guestConfig(c, g));
				if (why) throw new PluginCliError(why, { code: /protected/.test(why) ? "protected" : "running", hint: /protected/.test(why) ? `swarm proxmox set ${g.vmid} --protection no (ask the user first)` : `swarm proxmox shutdown ${g.vmid}` });
				const upid = await hw.destroy(c, g, { purge: !options["keep-jobs"], unreferenced: !options["keep-unreferenced"] });
				return runTask(c, upid, `Deleted ${api.guestName(g)} (${g.vmid})`, !options["no-wait"], io);
			}),
		}),
	};
}
