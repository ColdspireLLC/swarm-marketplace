// The command line: swarm proxmox …, for the agents and the user.
import { cliCommand, defineCli, PluginCliError, type CommandIO } from "swarm";
import * as api from "./pve";
import type { Conn, Guest, Power, Resource } from "./pve";
import { connOf, current, serverNamed, servers } from "./servers";
import { TASK_POLL } from "./store";
import * as exec from "./exec";
import { addCloudInitDrive, agentLine, cpuLine, HwError, passThrough, pciShown, pciTable, withOpts } from "./hw";
import { hardwareCommands } from "./clihw";
import { diskTemp, readSensors, tempRows, type Sensor, type SensorSource } from "./temps";
import { storageCommands } from "./clistorage";

/** The server a command names (--server), else the one shown: how to reach it, or null when there's none. */
function connFor(server: unknown): Conn | null {
	if (!servers().length) return null;
	const s = serverNamed(server ? String(server) : undefined);
	if (!s) throw new PluginCliError(`No server is ${server}: ${servers().map((x) => x.name).join(", ")}.`, { code: "no_server", hint: "swarm proxmox servers" });
	return connOf(s);
}

function needFor(server: unknown): Conn {
	const c = connFor(server);
	if (!c) throw new PluginCliError("Proxmox isn't connected.", { code: "not_connected", hint: "Connect it in Swarm: open the Proxmox page, or Settings, Proxmox." });
	return c;
}

export const json = { json: { type: "boolean", description: "Print JSON, for a script or another command to read." } } as const;
const guestArg = { name: "guest", description: "A VM's or container's vmid or name", required: true };

/** Wraps a command's run: need is its server's Conn (--server's), and Proxmox's refusals are the CLI's errors. */
export function guard<I extends { options: Record<string, unknown> }>(fn: (input: I, io: CommandIO, need: () => Conn) => Promise<void | number>) {
	return async (input: I, io: CommandIO) => {
		try {
			return await fn(input, io, () => needFor(input.options.server));
		} catch (e) {
			if (e instanceof HwError) {
				for (const n of e.notes) io.print(n);
				throw new PluginCliError(e.message, { code: e.code, hint: e.hint });
			}
			if (e instanceof api.PveError) {
				const code = e.certificate ? "certificate" : e.status === 401 ? "unauthorized" : e.status === 403 ? "forbidden" : e.status === 404 ? "not_found" : "proxmox_error";
				throw new PluginCliError(e.message, { code, hint: e.certificate ? "Trust its certificate in Swarm: Settings, Proxmox." : e.code === "tfa" ? "Sign in again in Swarm: Settings, Proxmox." : undefined });
			}
			throw e;
		}
	};
}

/** The ID of the server a command names (--server), else the one shown. */
const serverIdOf = (server: unknown) => serverNamed(server ? String(server) : undefined)?.id ?? "";

async function guestOf(c: Conn, what: string): Promise<Guest> {
	return api.findGuest(await api.resources(c), what);
}

const guestJson = (g: Guest) => ({
	vmid: g.vmid,
	name: g.name ?? null,
	type: g.type === "qemu" ? "vm" : "container",
	node: g.node,
	status: api.guestState(g).label.toLowerCase(),
	template: !!g.template,
	tags: api.tagsOf(g),
	cpu: g.cpu ?? null,
	cpus: g.maxcpu ?? null,
	memory: g.mem ?? null,
	maxMemory: g.maxmem ?? null,
	disk: g.maxdisk ?? null,
	uptime: g.uptime ?? null,
});

const guestLine = (g: Guest) => {
	const s = api.guestState(g);
	return [String(g.vmid).padEnd(6), (g.name ?? "").padEnd(22), (g.type === "qemu" ? "VM" : "CT").padEnd(3), s.label.padEnd(9), g.node.padEnd(10), s.running ? `CPU ${api.pct(g.cpu)}, ${api.bytes(g.mem)} of ${api.bytes(g.maxmem)}` : "", api.tagsOf(g).length ? `[${api.tagsOf(g).join(", ")}]` : ""].join(" ").trimEnd();
};

/** Starts a task, and waits for it unless told not to: its exit code, 0 when it ended well. */
export async function runTask(c: Conn, upid: string, done: string, wait: boolean, io: CommandIO): Promise<number> {
	if (!wait) {
		io.print(`Started: ${upid}`);
		return 0;
	}
	const exit = await api.waitTask(c, upid, io.signal, TASK_POLL.every);
	if (api.taskOk({ status: exit })) {
		io.print(exit === "OK" ? `${done}.` : `${done}, with ${exit.toLowerCase()}.`);
		return 0;
	}
	io.print(`Failed: ${exit}`);
	io.print(`Its log: swarm proxmox task-log ${upid}`);
	return 1;
}

export const noWait = { "no-wait": { type: "boolean", description: "Return once Proxmox has started it, with its task's UPID, not once it's done." } } as const;

function powerCommand(what: Power, summary: string, done: string, vmOnly = false) {
	return cliCommand({
		summary,
		positionals: [guestArg],
		options: noWait,
		run: guard(async ({ positionals, options }, io, need) => {
			const c = need();
			const g = await guestOf(c, positionals.guest as string);
			if (vmOnly && g.type !== "qemu") throw new PluginCliError(`${api.guestName(g)} is a container: only a VM pauses.`, { code: "container" });
			const upid = await api.power(c, g, what);
			return runTask(c, upid, `${api.guestName(g)} (${g.vmid}) ${done}`, !options["no-wait"], io);
		}),
	});
}

/** A firewall's rule at a position, read now: what it is, and the digest that keeps a change to it from landing on another. */
async function ruleAt(c: Conn, of: api.FirewallOf, pos: number): Promise<api.FirewallRule> {
	const rules = await api.firewallRules(c, of);
	const r = rules.find((x) => x.pos === pos);
	if (!r) throw new PluginCliError(`No rule is at ${pos}: ${rules.length ? `0 to ${rules.length - 1}` : "it has none"}.`, { code: "no_rule" });
	return r;
}

/** A firewall a command names: a guest's, or the datacenter's (none named, or "datacenter"). */
async function fwOf(c: Conn, what: string | undefined): Promise<api.FirewallOf> {
	if (!what || what === "datacenter" || what === "cluster") return { kind: "cluster" };
	return { kind: "guest", g: await guestOf(c, what) };
}

export function registerCli() {
	const commands: Record<string, ReturnType<typeof cliCommand>> = {
			servers: cliCommand({
				summary: "The Proxmox servers Swarm knows, and which one commands act on unless --server names another",
				options: json,
				run: guard(async ({ options }, io) => {
					const cur = current();
					const rows = servers().map((s) => ({ id: s.id, name: s.name, url: api.baseOf(s.url), as: s.who, current: s.id === cur?.id }));
					if (options.json) return io.print(JSON.stringify(rows));
					if (!rows.length) return io.print("None: connect one in Swarm, Settings, Proxmox.");
					for (const r of rows) io.print(`${r.current ? "*" : " "} ${r.name.padEnd(16)} ${r.url}  as ${r.as}`);
				}),
			}),
			status: cliCommand({
				summary: "Whether Proxmox is connected, its version, and how its nodes and guests stand",
				options: json,
				run: guard(async ({ options }, io, need) => {
					const c = connFor(options.server);
					if (!c) {
						if (options.json) return io.print(JSON.stringify({ connected: false }));
						return io.print("Not connected: connect it in Swarm, Settings, Proxmox.");
					}
					const [v, list, cluster] = await Promise.all([api.version(c), api.resources(c), api.clusterStatus(c).catch(() => [])]);
					const nodes = list.filter((r) => r.type === "node");
					const guests = list.filter(api.isGuest).filter((g) => !g.template);
					const name = cluster.find((x) => x.type === "cluster")?.name ?? null;
					const out = { connected: true, url: api.baseOf(c.url), version: v.version, cluster: name, nodes: { online: nodes.filter((n) => n.status === "online").length, total: nodes.length }, guests: { running: guests.filter((g) => g.status === "running").length, total: guests.length } };
					if (options.json) return io.print(JSON.stringify(out));
					io.print(`Connected to ${out.url}, Proxmox VE ${v.version}${name ? `, cluster ${name}` : ""}.`);
					io.print(`${out.nodes.online} of ${out.nodes.total} nodes online; ${out.guests.running} of ${out.guests.total} VMs and containers running.`);
				}),
			}),
			list: cliCommand({
				summary: "Every VM and container: vmid, name, type, state, node, use",
				options: {
					...json,
					node: { type: "string", description: "Only those on this node" },
					running: { type: "boolean", description: "Only those running" },
					stopped: { type: "boolean", description: "Only those not running" },
				},
				run: guard(async ({ options }, io, need) => {
					const c = need();
					let gs = (await api.resources(c)).filter(api.isGuest).sort((a, b) => a.vmid - b.vmid);
					if (options.node) gs = gs.filter((g) => g.node === options.node);
					if (options.running) gs = gs.filter((g) => g.status === "running");
					if (options.stopped) gs = gs.filter((g) => g.status !== "running");
					if (options.json) return io.print(JSON.stringify(gs.map(guestJson)));
					if (!gs.length) return io.print("No VMs or containers.");
					for (const g of gs) io.print(guestLine(g));
				}),
			}),
			show: cliCommand({
				summary: "A guest's state, use, addresses, hardware and snapshots",
				positionals: [guestArg],
				options: json,
				run: guard(async ({ positionals, options }, io, need) => {
					const c = need();
					const g = await guestOf(c, positionals.guest as string);
					const [st, cfg, snaps, addrs] = await Promise.all([
						api.guestStatus(c, g),
						api.guestConfig(c, g).catch(() => ({}) as Record<string, string | number>),
						api.snapshots(c, g).catch(() => []),
						g.status === "running" ? api.addresses(c, g).catch(() => []) : Promise.resolve([]),
					]);
					const snapList = snaps.filter((s) => s.name !== "current");
					const hw = api.configRows(g.type, cfg);
					if (options.json) return io.print(JSON.stringify({ ...guestJson(g), status: api.guestState(g, st.qmpstatus).label.toLowerCase(), addresses: addrs.map((a) => a.ip), hardware: Object.fromEntries(hw.map((r) => [r.label, r.value])), macs: api.macs(g.type, cfg), snapshots: snapList.map((s) => ({ name: s.name, description: s.description ?? "", time: s.snaptime ?? null, memory: !!s.vmstate })) }));
					const s = api.guestState(g, st.qmpstatus);
					io.print(`${api.guestName(g)} (${g.vmid}), ${api.kindOf(g.type)} on ${g.node}: ${s.label}${s.running ? `, up ${api.uptime(st.uptime)}` : ""}`);
					if (s.running) io.print(`CPU ${api.pct(st.cpu)} of ${st.cpus ?? g.maxcpu} cores; memory ${api.bytes(st.mem)} of ${api.bytes(st.maxmem)}`);
					if (addrs.length) io.print(`Addresses: ${[...addrs.filter((a) => !a.v6), ...addrs.filter((a) => a.v6)].map((a) => a.ip).join(", ")}`);
					else if (s.running && g.type === "qemu") {
						const m = api.macs(g.type, cfg);
						io.print(`No addresses: its guest agent isn't answering (install qemu-guest-agent in it).${m.length ? ` On the LAN, it's MAC ${m.map((x) => x.mac).join(", ")}: ip neigh | grep -i ${m[0]!.mac}` : ""}`);
					}
					if (api.tagsOf(g).length) io.print(`Tags: ${api.tagsOf(g).join(", ")}`);
					for (const r of hw) io.print(`  ${r.label}: ${r.value}`);
					io.print(snapList.length ? `Snapshots: ${snapList.map((x) => x.name).join(", ")}` : "No snapshots.");
					if (g.type === "qemu") io.print(exec.refusal(serverIdOf(options.server), g) ? "Agents may not run commands in it (swarm proxmox exec)." : "Agents may run commands in it (swarm proxmox exec).");
				}),
			}),
			start: powerCommand("start", "Start a guest", "started"),
			shutdown: powerCommand("shutdown", "Shut a guest down, as its power button would", "shut down"),
			reboot: powerCommand("reboot", "Reboot a guest", "rebooted"),
			stop: powerCommand("stop", "Stop a guest at once, as pulling its plug: prefer shutdown", "stopped"),
			suspend: powerCommand("suspend", "Pause a VM", "paused", true),
			resume: powerCommand("resume", "Resume a paused VM", "resumed", true),
			snapshots: cliCommand({
				summary: "A guest's snapshots",
				positionals: [guestArg],
				options: json,
				run: guard(async ({ positionals, options }, io, need) => {
					const c = need();
					const g = await guestOf(c, positionals.guest as string);
					const snaps = (await api.snapshots(c, g)).filter((s) => s.name !== "current").sort((a, b) => (a.snaptime ?? 0) - (b.snaptime ?? 0));
					if (options.json) return io.print(JSON.stringify(snaps.map((s) => ({ name: s.name, description: s.description ?? "", time: s.snaptime ?? null, memory: !!s.vmstate, parent: s.parent ?? null }))));
					if (!snaps.length) return io.print(`${api.guestName(g)} has no snapshots.`);
					for (const s of snaps) io.print(`${s.name.padEnd(24)} ${s.snaptime ? new Date(s.snaptime * 1000).toISOString().replace("T", " ").slice(0, 16) : ""}${s.vmstate ? "  with memory" : ""}${s.description?.trim() ? `  ${s.description.trim().split("\n")[0]}` : ""}`);
				}),
			}),
			snapshot: cliCommand({
				summary: "Take a snapshot of a guest",
				positionals: [guestArg, { name: "name", description: "Its name: a letter, then letters, digits, - or _", required: true }],
				options: { ...noWait, description: { type: "string", description: "What it's before" }, memory: { type: "boolean", description: "A running VM's memory too, so a rollback resumes it running" } },
				run: guard(async ({ positionals, options }, io, need) => {
					const c = need();
					const g = await guestOf(c, positionals.guest as string);
					const name = positionals.name as string;
					if (!/^[A-Za-z][A-Za-z0-9_-]{1,39}$/.test(name)) throw new PluginCliError(`${name} isn't a snapshot's name: a letter, then letters, digits, - or _, 2 to 40 of them.`, { code: "bad_name" });
					const upid = await api.snapshot(c, g, name, (options.description as string) ?? "", !!options.memory);
					return runTask(c, upid, `Took snapshot ${name} of ${api.guestName(g)}`, !options["no-wait"], io);
				}),
			}),
			rollback: cliCommand({
				summary: "Roll a guest back to a snapshot: what changed since is lost",
				positionals: [guestArg, { name: "name", description: "The snapshot", required: true }],
				options: noWait,
				run: guard(async ({ positionals, options }, io, need) => {
					const c = need();
					const g = await guestOf(c, positionals.guest as string);
					const upid = await api.rollback(c, g, positionals.name as string);
					return runTask(c, upid, `Rolled ${api.guestName(g)} back to ${positionals.name}`, !options["no-wait"], io);
				}),
			}),
			"delete-snapshot": cliCommand({
				summary: "Delete a guest's snapshot",
				positionals: [guestArg, { name: "name", description: "The snapshot", required: true }],
				options: noWait,
				run: guard(async ({ positionals, options }, io, need) => {
					const c = need();
					const g = await guestOf(c, positionals.guest as string);
					const upid = await api.deleteSnapshot(c, g, positionals.name as string);
					return runTask(c, upid, `Deleted snapshot ${positionals.name} of ${api.guestName(g)}`, !options["no-wait"], io);
				}),
			}),
			backups: cliCommand({
				summary: "Backups, newest first: a guest's, or every guest's last one",
				positionals: [{ name: "guest", description: "A vmid or name; every guest's last backup when left out" }],
				options: json,
				run: guard(async ({ positionals, options }, io, need) => {
					const c = need();
					const list = await api.resources(c);
					const online = list.filter((r) => r.type === "node" && r.status === "online").map((r) => r.node!);
					if (positionals.guest) {
						const g = api.findGuest(list, positionals.guest as string);
						const bs = await api.backups(c, [g.node], g.vmid);
						if (options.json) return io.print(JSON.stringify(bs.map((b) => ({ volid: b.volid, storage: b.storage, time: b.ctime ?? null, size: b.size ?? null, notes: b.notes ?? "", protected: !!b.protected, verified: b.verification?.state ?? null }))));
						if (!bs.length) return io.print(`No backups of ${api.guestName(g)} on ${g.node}'s storage.`);
						for (const b of bs) io.print(`${b.ctime ? new Date(b.ctime * 1000).toISOString().replace("T", " ").slice(0, 16) : "".padEnd(16)}  ${api.bytes(b.size).padEnd(9)} ${b.storage.padEnd(12)} ${b.volid}`);
						return;
					}
					const bs = await api.backups(c, online);
					const rows = list.filter(api.isGuest).filter((g) => !g.template).sort((a, b) => a.vmid - b.vmid).map((g) => {
						const mine = bs.filter((b) => b.vmid === g.vmid);
						return { vmid: g.vmid, name: g.name ?? null, backups: mine.length, last: mine[0]?.ctime ?? null, lastStorage: mine[0]?.storage ?? null };
					});
					if (options.json) return io.print(JSON.stringify(rows));
					for (const r of rows) io.print(`${String(r.vmid).padEnd(6)} ${(r.name ?? "").padEnd(22)} ${r.last ? `last ${api.ago(r.last)} on ${r.lastStorage}, ${r.backups} in all` : "never backed up"}`);
				}),
			}),
			backup: cliCommand({
				summary: "Back a guest up now",
				positionals: [guestArg],
				options: {
					...noWait,
					storage: { type: "string", description: "The storage to back up to; its node's Proxmox Backup Server, else its first that takes backups, when left out" },
					mode: { type: "enum", values: ["snapshot", "suspend", "stop"], default: "snapshot", description: "snapshot keeps it running; suspend pauses it; stop shuts it down and starts it again" },
				},
				run: guard(async ({ positionals, options }, io, need) => {
					const c = need();
					const g = await guestOf(c, positionals.guest as string);
					const stores = await api.nodeStorages(c, g.node, "backup");
					const store = options.storage ? stores.find((s) => s.storage === options.storage) : (stores.find((s) => s.type === "pbs") ?? stores[0]);
					if (!store) throw new PluginCliError(options.storage ? `${g.node} has no storage ${options.storage} that takes backups: ${stores.map((s) => s.storage).join(", ") || "none"}.` : `No storage of ${g.node} takes backups.`, { code: "no_storage" });
					const upid = await api.backupNow(c, g, store.storage, (options.mode as api.BackupMode) ?? "snapshot", store.type === "pbs");
					return runTask(c, upid, `Backed up ${api.guestName(g)} to ${store.storage}`, !options["no-wait"], io);
				}),
			}),
			clone: cliCommand({
				summary: "Clone a guest, or make a new one from a template",
				positionals: [guestArg],
				options: {
					...noWait,
					name: { type: "string", description: "The new guest's name" },
					vmid: { type: "number", description: "Its vmid; the next free one when left out" },
					linked: { type: "boolean", description: "From a template: share its disks, not copy them" },
					node: { type: "string", description: "The node to make it on" },
				},
				run: guard(async ({ positionals, options }, io, need) => {
					const c = need();
					const g = await guestOf(c, positionals.guest as string);
					if (options.linked && !g.template) throw new PluginCliError("Only a template's clone can be linked.", { code: "not_template" });
					const id = (options.vmid as number | undefined) ?? (await api.nextId(c));
					const upid = await api.clone(c, g, id, (options.name as string) ?? "", !options.linked, options.node as string | undefined, TASK_POLL.every);
					const done = `Made ${options.name ?? id} (${id}) from ${api.guestName(g)}`;
					// Null: a running container's copy, followed to its end already.
					const code = upid ? await runTask(c, upid, done, !options["no-wait"], io) : (io.print(`${done}.`), 0);
					if (code === 0 && !options["no-wait"]) io.print(`It's stopped: swarm proxmox start ${id}`);
					return code;
				}),
			}),
			migrate: cliCommand({
				summary: "Move a guest to another node: a running VM live, a running container by restarting it there",
				positionals: [guestArg, { name: "node", description: "The node to move it to", required: true }],
				options: noWait,
				run: guard(async ({ positionals, options }, io, need) => {
					const c = need();
					const g = await guestOf(c, positionals.guest as string);
					const target = positionals.node as string;
					if (target === g.node) return io.print(`${api.guestName(g)} is on ${target} already.`);
					const upid = await api.migrate(c, g, target, g.status === "running");
					return runTask(c, upid, `Moved ${api.guestName(g)} to ${target}`, !options["no-wait"], io);
				}),
			}),
			set: cliCommand({
				summary: "Change a guest's name, CPU, memory, swap, start at boot and order, protection, guest agent, OS type, a container's features, notes or tags",
				positionals: [guestArg],
				options: {
					name: { type: "string", description: "Its new name" },
					cores: { type: "number", description: "How many cores (per socket for a VM); 0 for a container takes its limit off, to use all its node's" },
					memory: { type: "number", description: "Its memory, in MiB" },
					"min-memory": { type: "number", description: "A VM's memory floor, in MiB: ballooning gives the host back memory down to it, no further; 0 turns ballooning off" },
					onboot: { type: "enum", values: ["yes", "no"], description: "Whether it starts as its node does" },
					tags: { type: "string", description: "Its tags, separated by commas or spaces, in place of those it has; \"\" for none" },
					machine: { type: "string", description: "A VM's machine: q35 (PCI-Express passthrough needs it) or i440fx; it takes hold at its next start" },
					sockets: { type: "number", description: "A VM's sockets: its cores are cores × sockets" },
					"cpu-type": { type: "string", description: "A VM's CPU type: host (all the node's CPU has, but no live moves between unlike nodes), x86-64-v2-AES, x86-64-v3, kvm64…" },
					"cpu-limit": { type: "number", description: "A ceiling on its CPU, in cores (1.5); 0 for none" },
					swap: { type: "number", description: "A container's swap, in MiB" },
					protection: { type: "enum", values: ["yes", "no"], description: "Whether Proxmox refuses to delete it or its disks" },
					agent: { type: "enum", values: ["yes", "no"], description: "Whether Proxmox talks to the QEMU guest agent in a VM (for its addresses, a clean shutdown, exec)" },
					"start-order": { type: "number", description: "Where it starts among the guests that start at boot (1 first); 0 for any order" },
					"start-delay": { type: "number", description: "Seconds to wait after it starts before the next one does" },
					ostype: { type: "string", description: "What it runs: l26 (Linux), win11, win10, other… for a VM; debian, ubuntu, alpine… for a container" },
					nesting: { type: "enum", values: ["yes", "no"], description: "Whether a container may run containers (Docker) or systemd's sandboxing in it" },
					keyctl: { type: "enum", values: ["yes", "no"], description: "Whether an unprivileged container may use the kernel's keyring (Docker needs it)" },
					fuse: { type: "enum", values: ["yes", "no"], description: "Whether a container may mount FUSE filesystems" },
					notes: { type: "string", description: "Its notes, in Markdown, in place of those it has; \"\" for none" },
				},
				run: guard(async ({ positionals, options }, io, need) => {
					const c = need();
					const g = await guestOf(c, positionals.guest as string);
					const ch: api.Changes = {};
					if (options.name !== undefined) ch.name = options.name as string;
					if (options.cores !== undefined) {
						const n = options.cores as number;
						if (!Number.isInteger(n) || n < (g.type === "lxc" ? 0 : 1)) throw new PluginCliError(g.type === "lxc" ? "Cores are a whole number: 0 for all its node's." : "Cores are a whole number, 1 or more.", { code: "bad_cores" });
						ch.cores = n;
					}
					if (options.memory !== undefined) ch.memory = options.memory as number;
					if (options["min-memory"] !== undefined) {
						if (g.type !== "qemu") throw new PluginCliError(`${api.guestName(g)} is a container: only a VM balloons.`, { code: "container" });
						const most = ch.memory ?? Math.round((g.maxmem ?? 0) / 1048576);
						const min = options["min-memory"] as number;
						if (min < 0 || (most && min > most)) throw new PluginCliError(`Its memory floor is 0 to its memory, ${most} MiB.`, { code: "bad_value" });
						ch.balloon = min;
					}
					if (options.onboot !== undefined) ch.onboot = options.onboot === "yes";
					const vmOnly = (o: string) => {
						if (options[o] !== undefined && g.type !== "qemu") throw new PluginCliError(`${api.guestName(g)} is a container: --${o} is a VM's.`, { code: "container" });
					};
					const ctOnly = (o: string) => {
						if (options[o] !== undefined && g.type !== "lxc") throw new PluginCliError(`${api.guestName(g)} is a VM: --${o} is a container's.`, { code: "vm" });
					};
					["sockets", "cpu-type", "agent"].forEach(vmOnly);
					["swap", "nesting", "keyctl", "fuse"].forEach(ctOnly);
					const cfgNow = Object.keys(options).some((k) => ["cpu-type", "agent", "start-order", "start-delay", "nesting", "keyctl", "fuse"].includes(k) && options[k] !== undefined) ? await api.guestConfig(c, g) : {};
					if (options.sockets !== undefined) {
						if (!Number.isInteger(options.sockets) || (options.sockets as number) < 1 || (options.sockets as number) > 4) throw new PluginCliError("Sockets are 1 to 4.", { code: "bad_value" });
						ch.sockets = options.sockets as number;
					}
					if (options["cpu-type"] !== undefined) {
						const t = String(options["cpu-type"]);
						if (!/^[A-Za-z0-9_.-]+$/.test(t)) throw new PluginCliError(`${t} isn't a CPU type: host, x86-64-v2-AES, kvm64…`, { code: "bad_value" });
						ch.cpu = cpuLine(String(cfgNow.cpu ?? ""), t);
					}
					if (options["cpu-limit"] !== undefined) {
						const l = options["cpu-limit"] as number;
						if (!(l >= 0 && l <= 128)) throw new PluginCliError("Its CPU limit is 0 (none) to 128 cores.", { code: "bad_value" });
						ch.cpulimit = l;
					}
					if (options.swap !== undefined) {
						if (!Number.isInteger(options.swap) || (options.swap as number) < 0) throw new PluginCliError("Swap is a whole number of MiB, 0 or more.", { code: "bad_value" });
						ch.swap = options.swap as number;
					}
					if (options.protection !== undefined) ch.protection = options.protection === "yes";
					if (options.agent !== undefined) ch.agent = agentLine(String(cfgNow.agent ?? ""), options.agent === "yes");
					if (options["start-order"] !== undefined || options["start-delay"] !== undefined) {
						const st = String(cfgNow.startup ?? "");
						const order = options["start-order"] as number | undefined;
						const up = options["start-delay"] as number | undefined;
						if (order !== undefined && !(Number.isInteger(order) && order >= 0)) throw new PluginCliError("Its start order is a whole number: 1 first, 0 for any.", { code: "bad_value" });
						if (up !== undefined && !(Number.isInteger(up) && up >= 0)) throw new PluginCliError("Its start delay is a whole number of seconds.", { code: "bad_value" });
						ch.startup = withOpts(st ? (st.includes("=") ? st : `order=${st}`) : "", { ...(order !== undefined ? { order: order ? String(order) : undefined } : {}), ...(up !== undefined ? { up: up ? String(up) : undefined } : {}) }, "");
					}
					if (options.ostype !== undefined) {
						const t = String(options.ostype);
						if (!api.osTypes(g.type).some((o) => o.value === t)) throw new PluginCliError(`${t} isn't an OS type for a ${g.type === "qemu" ? "VM" : "container"}: ${api.osTypes(g.type).map((o) => o.value).join(", ")}.`, { code: "bad_value" });
						ch.ostype = t;
					}
					if (options.nesting !== undefined || options.keyctl !== undefined || options.fuse !== undefined) {
						const set: Record<string, string | undefined> = {};
						for (const f of ["nesting", "keyctl", "fuse"]) if (options[f] !== undefined) set[f] = options[f] === "yes" ? "1" : undefined;
						ch.features = withOpts(String(cfgNow.features ?? ""), set, "");
					}
					if (options.notes !== undefined) ch.description = String(options.notes);
					if (options.tags !== undefined) ch.tags = String(options.tags).split(/[\s,;]+/).filter(Boolean);
					const machine = options.machine as string | undefined;
					if (machine !== undefined) {
						if (g.type !== "qemu") throw new PluginCliError(`${api.guestName(g)} is a container: only a VM has a machine type.`, { code: "container" });
						if (!/^(q35|i440fx|pc|pc-(q35|i440fx)-\d+\.\d+(\+pve\d+)?)$/.test(machine)) throw new PluginCliError(`${machine} isn't a machine: q35 or i440fx (or a versioned one, pc-q35-9.0).`, { code: "bad_value" });
					}
					if (!Object.keys(ch).length && machine === undefined) throw new PluginCliError("Say what to change: --name, --cores, --sockets, --cpu-type, --cpu-limit, --memory, --min-memory, --swap, --onboot, --start-order, --start-delay, --protection, --agent, --ostype, --nesting, --keyctl, --fuse, --notes, --tags or --machine.", { code: "nothing" });
					const bad = (ch.tags ?? []).find((t) => !api.tagOk(t));
					if (bad) throw new PluginCliError(`${bad} isn't a tag: letters, digits and - _ + .`, { code: "bad_tag" });
					if (Object.keys(ch).length) await api.setConfig(c, g, ch);
					if (machine !== undefined) await api.setMachine(c, g, machine);
					io.print(`Changed ${api.guestName(g)}.`);
					if (machine !== undefined && g.status === "running") io.print("It's running: its machine changes when it's next shut down and started (a reboot from inside it isn't enough).");
					if (g.type === "qemu" && g.status === "running" && (ch.cores !== undefined || ch.memory !== undefined)) io.print("It's running: new cores and memory take hold at its next start, unless hotplug is on for them.");
				}),
			}),
			"resize-disk": cliCommand({
				summary: "Grow a guest's disk: by +SIZE, or to SIZE. Disks only grow",
				positionals: [guestArg, { name: "size", description: "+100G to add that much, or 512G for the size it ends at (K, M, G or T)", required: true }],
				options: {
					...noWait,
					disk: { type: "string", description: "Which disk (scsi0, virtio1, rootfs, mp0…); its boot disk when left out" },
				},
				run: guard(async ({ positionals, options }, io, need) => {
					const c = need();
					const g = await guestOf(c, positionals.guest as string);
					const disks = api.dataDisks(g.type, await api.guestConfig(c, g));
					if (!disks.length) throw new PluginCliError(`${api.guestName(g)} has no disk to grow.`, { code: "no_disk" });
					const key = (options.disk as string | undefined) ?? disks[0]!.key;
					const d = disks.find((x) => x.key === key);
					if (!d) throw new PluginCliError(`${api.guestName(g)} has no disk ${key}: ${disks.map((x) => x.key).join(", ")}.`, { code: "no_disk" });
					const grow = api.growth(d.size, String(positionals.size));
					if ("error" in grow) throw new PluginCliError(grow.error, { code: "bad_size" });
					const upid = await api.resizeDisk(c, g, d.key, grow.size);
					const done = `Grew ${api.guestName(g)}'s ${d.key} to ${api.bytes(grow.bytes)}`;
					const code = upid ? await runTask(c, upid, done, !options["no-wait"], io) : (io.print(`${done}.`), 0);
					if (code === 0 && !options["no-wait"] && g.type === "qemu") io.print("Its partition and filesystem grow too where cloud-init's growpart runs, at its next boot; else grow them inside it (growpart, resize2fs).");
					return code;
				}),
			}),
			"cloud-init": cliCommand({
				summary: "A VM's cloud-init: its user, SSH keys, password, network and DNS; with no options, what it has",
				positionals: [guestArg],
				options: {
					...json,
					user: { type: "string", description: "The user it makes, and logs in as" },
					"ssh-key": { type: "string", description: "An SSH public key to let in, beside those it has" },
					"remove-ssh-key": { type: "string", description: "Take out the keys with this in them (a comment, or part of a key)" },
					password: { type: "string", description: "The user's password (Proxmox keeps it hashed)" },
					ip: { type: "string", description: "Its first network: dhcp, or ADDRESS/BITS with ,gw=GATEWAY" },
					dns: { type: "string", description: "Its DNS servers, separated by spaces" },
					"search-domain": { type: "string", description: "Its DNS search domain" },
					upgrade: { type: "enum", values: ["yes", "no"], description: "Whether it upgrades its packages at first boot" },
					regenerate: { type: "boolean", description: "Rebuild its cloud-init drive now, not at its next start (a running VM still reads it as it boots)" },
					"add-drive": { type: "string", description: "Give it a cloud-init drive, on this storage, where it has none" },
				},
				run: guard(async ({ positionals, options }, io, need) => {
					const c = need();
					const g = await guestOf(c, positionals.guest as string);
					if (g.type !== "qemu") throw new PluginCliError(`${api.guestName(g)} is a container: cloud-init is a VM's. A container takes its user's SSH key when it's made.`, { code: "container" });
					let cfg = await api.guestConfig(c, g);
					if (options["add-drive"] !== undefined) {
						const key = await addCloudInitDrive(c, g, cfg, String(options["add-drive"]));
						io.print(`Gave ${api.guestName(g)} a cloud-init drive, ${key} on ${options["add-drive"]}.`);
						cfg = await api.guestConfig(c, g);
					}
					const ci = api.cloudInitOf(cfg);
					const ch: api.CloudInitChanges = {};
					if (options.user !== undefined) {
						if (!/^[a-z_][a-z0-9_-]*\$?$/i.test(String(options.user))) throw new PluginCliError(`${options.user} isn't a user name.`, { code: "bad_value" });
						ch.user = String(options.user);
					}
					if (options.password !== undefined) ch.password = String(options.password);
					if (options.ip !== undefined) {
						const ip = String(options.ip).trim();
						ch.ip = ip === "dhcp" ? "ip=dhcp" : /^ip6?=/.test(ip) ? ip : `ip=${ip}`;
					}
					if (options.dns !== undefined) ch.dns = String(options.dns);
					if (options["search-domain"] !== undefined) ch.search = String(options["search-domain"]);
					if (options.upgrade !== undefined) ch.upgrade = options.upgrade === "yes";
					let keys = ci.keys;
					if (options["remove-ssh-key"] !== undefined) {
						const what = String(options["remove-ssh-key"]);
						const left = keys.filter((k) => !k.includes(what));
						if (left.length === keys.length) throw new PluginCliError(`No key of ${api.guestName(g)}'s has ${what} in it.`, { code: "no_key" });
						keys = left;
						ch.keys = keys;
					}
					if (options["ssh-key"] !== undefined) {
						const add = String(options["ssh-key"]).split("\n").map((k) => k.trim()).filter(Boolean);
						const bad = add.find((k) => !api.sshKeyOk(k));
						if (!add.length || bad) throw new PluginCliError(`That isn't an SSH public key: ${(bad ?? "").slice(0, 40)}… Pass the .pub file's line (ssh-ed25519 AAAA… comment).`, { code: "bad_key" });
						const body = (k: string) => k.split(/\s+/).slice(0, 2).join(" ");
						keys = [...keys, ...add.filter((k) => !keys.some((x) => body(x) === body(k)))];
						ch.keys = keys;
					}
					const changing = Object.keys(ch).length > 0;
					if (changing) {
						if (!ci.drive) io.print(`${api.guestName(g)} has no cloud-init drive: these are kept, but nothing reads them until it has one (Hardware, Add, CloudInit Drive).`);
						await api.setCloudInit(c, g, ch);
					}
					if (options.regenerate) await api.regenerateCloudInit(c, g);
					const now = changing ? api.cloudInitOf(api.withCloudInit(cfg, ch)) : ci;
					if (options.json) return io.print(JSON.stringify({ vmid: g.vmid, ...now, password: now.password }));
					if (changing) io.print(`Changed ${api.guestName(g)}'s cloud-init.`);
					else if (options.regenerate) io.print(`Rebuilt ${api.guestName(g)}'s cloud-init drive.`);
					if (!changing || options.regenerate) {
						io.print(`  Drive: ${now.drive ? "yes" : "none (Hardware, Add, CloudInit Drive)"}`);
					}
					io.print(`  User: ${now.user ?? "the image's default"}`);
					io.print(`  Password: ${now.password ? "set" : "none"}`);
					io.print(now.keys.length ? `  SSH keys:\n${now.keys.map((k) => `    ${k.split(/\s+/)[0]} …${k.split(/\s+/)[1]?.slice(-12) ?? ""} ${k.split(/\s+/).slice(2).join(" ")}`.trimEnd()).join("\n")}` : "  SSH keys: none");
					io.print(`  Network: ${now.ip ?? "the image's default"}`);
					if (now.dns || now.search) io.print(`  DNS: ${[now.dns, now.search ? `search ${now.search}` : ""].filter(Boolean).join(", ")}`);
					if (changing && g.status === "running") io.print("It's running: cloud-init reads these as it next boots (swarm proxmox reboot).");
					else if (changing) io.print("It reads these as it next starts.");
				}),
			}),
			"pci-devices": cliCommand({
				summary: "A node's PCI devices to pass through: GPUs and the rest, their mapping, and the VMs that have each",
				options: {
					...json,
					node: { type: "string", description: "The node; the first online when left out" },
				},
				run: guard(async ({ options }, io, need) => {
					const c = need();
					const res = await api.resources(c);
					const node = (options.node as string | undefined) ?? res.find((r) => r.type === "node" && r.status === "online")?.node;
					if (!node) throw new PluginCliError("No node is online.", { code: "no_node" });
					const rows = await pciTable(c, node, res);
					if (options.json) return io.print(JSON.stringify(rows));
					// Bridges' and the IOMMU's own (no group) can't be passed through; disks', networks', audio and USB only matter in use.
					const shown = rows.filter(pciShown);
					for (const r of [...shown.filter((x) => x.gpu), ...shown.filter((x) => !x.gpu)]) {
						io.print(`${r.id}  ${[r.vendor_name, r.device_name].filter(Boolean).join(" ")}${r.gpu ? " [GPU]" : ""}  IOMMU group ${r.iommugroup}${r.mapping ? `, mapping ${r.mapping}` : ""}${r.usedBy.length ? `, in ${r.usedBy.join(", ")}` : ""}`);
					}
					if (shown.length < rows.length) io.print(`(${rows.length - shown.length} more left out: disk, network, audio and USB controllers, and those in no IOMMU group; --json lists every one)`);
				}),
			}),
			"pci-add": cliCommand({
				summary: "Pass a node's PCI device (a GPU…) through to a VM, by its address or mapping: it takes hold at the VM's next start",
				positionals: [guestArg, { name: "device", description: "Its address (c4:00.0, from pci-devices) or a mapping's name", required: true }],
				options: {
					pcie: { type: "boolean", description: "As PCI-Express (needs the q35 machine: set --machine q35)" },
					"primary-gpu": { type: "boolean", description: "As the VM's primary GPU (x-vga): Proxmox's emulated display goes, and its console with it" },
					"all-functions": { type: "boolean", description: "Every function of the device (a GPU's audio beside it), not just the one named" },
					mapping: { type: "string", description: "The name to give a new mapping of it; made from the device's name when left out" },
					"without-rom": { type: "boolean", description: "Attach it though another VM passes it with a ROM file this can't set (starting it without may take the host down)" },
				},
				run: guard(async ({ positionals, options }, io, need) => {
					const c = need();
					const g = await guestOf(c, positionals.guest as string);
					const p = await passThrough(c, g, String(positionals.device), { pcie: !!options.pcie, primary: !!options["primary-gpu"], allFunctions: !!options["all-functions"], mapping: options.mapping as string | undefined, withoutRom: !!options["without-rom"] });
					if (p.already) return io.print(`${api.guestName(g)} has ${p.mapping} already.`);
					io.print(`${p.made ? `Mapped it as ${p.mapping}, and passed` : `Passed ${p.mapping}`} through to ${api.guestName(g)} as ${p.slot}.`);
					if (p.holders.length) io.print(`${p.holders.map((o) => `${api.guestName(o)} (${o.vmid}, ${o.status})`).join(", ")} ${p.holders.length === 1 ? "has" : "have"} it too: only one of them can run at once.`);
					io.print(`It takes hold when ${api.guestName(g)} next starts${g.status === "running" ? ": shut it down and start it (a reboot from inside it isn't enough)" : ""}. A VM with a PCI device holds all its memory, and can't move to another node while it runs.`);
					if (options["primary-gpu"]) io.print("As its primary GPU, Proxmox's console shows nothing: reach it over SSH or its own remote desktop.");
				}),
			}),
			"pci-remove": cliCommand({
				summary: "Take a passed-through PCI device out of a VM: its slot (hostpci0), mapping or address",
				positionals: [guestArg, { name: "device", description: "Its slot (hostpci0), mapping's name or address", required: true }],
				run: guard(async ({ positionals }, io, need) => {
					const c = need();
					const g = await guestOf(c, positionals.guest as string);
					const slots = api.pciSlots(await api.guestConfig(c, g));
					const what = String(positionals.device);
					const addr = api.pciAddress(what);
					const x = slots.find((s) => s.key === what || s.mapping === what || (addr && s.path === addr));
					if (!x) throw new PluginCliError(slots.length ? `${api.guestName(g)} has no ${what}: ${slots.map((s) => `${s.key} (${s.mapping ?? s.path})`).join(", ")}.` : `${api.guestName(g)} has no PCI device.`, { code: "no_device" });
					await api.removePci(c, g, x.key);
					io.print(`Took ${x.mapping ?? x.path ?? x.key} out of ${api.guestName(g)}${g.status === "running" ? ": it goes when it's next shut down and started" : ""}.`);
				}),
			}),
			nodes: cliCommand({
				summary: "The cluster's nodes: state, uptime, CPU and memory",
				options: json,
				run: guard(async ({ options }, io, need) => {
					const c = need();
					const nodes = (await api.resources(c)).filter((r) => r.type === "node").sort((a, b) => (a.node ?? "").localeCompare(b.node ?? ""));
					if (options.json) return io.print(JSON.stringify(nodes.map((n) => ({ node: n.node, status: n.status, uptime: n.uptime ?? null, cpu: n.cpu ?? null, cpus: n.maxcpu ?? null, memory: n.mem ?? null, maxMemory: n.maxmem ?? null, disk: n.disk ?? null, maxDisk: n.maxdisk ?? null }))));
					for (const n of nodes) io.print(`${(n.node ?? "").padEnd(12)} ${api.nodeState(n).label.padEnd(8)} ${n.status === "online" ? `up ${api.uptime(n.uptime)}, CPU ${api.pct(n.cpu)} of ${n.maxcpu}, memory ${api.bytes(n.mem)} of ${api.bytes(n.maxmem)}` : ""}`.trimEnd());
				}),
			}),
			storage: cliCommand({
				summary: "Each storage of each node, and how full it is",
				options: json,
				run: guard(async ({ options }, io, need) => {
					const c = need();
					const ss = (await api.resources(c)).filter((r: Resource) => r.type === "storage");
					if (options.json) return io.print(JSON.stringify(ss.map((s) => ({ storage: s.storage, node: s.node, type: s.plugintype ?? null, content: (s.content ?? "").split(",").filter(Boolean), shared: !!s.shared, status: s.status, used: s.disk ?? null, total: s.maxdisk ?? null }))));
					for (const s of ss) io.print(`${(s.storage ?? "").padEnd(16)} ${(s.node ?? "").padEnd(10)} ${(s.plugintype ?? "").padEnd(9)} ${s.status === "available" ? `${api.pct(api.frac(s.disk, s.maxdisk))} of ${api.bytes(s.maxdisk)}` : (s.status ?? "")}`);
				}),
			}),
			tasks: cliCommand({
				summary: "The cluster's recent tasks, newest first",
				options: {
					...json,
					guest: { type: "string", description: "Only this guest's (a vmid or name)" },
					failed: { type: "boolean", description: "Only those that failed" },
					limit: { type: "number", description: "How many at most (20)", default: 20 },
				},
				run: guard(async ({ options }, io, need) => {
					const c = need();
					let ts = (await api.tasks(c)).sort((a, b) => b.starttime - a.starttime);
					if (options.guest) {
						const g = await guestOf(c, options.guest as string);
						ts = ts.filter((t) => t.id === String(g.vmid));
					}
					if (options.failed) ts = ts.filter((t) => api.taskOk(t) === false);
					ts = ts.slice(0, Number(options.limit ?? 20));
					if (options.json) return io.print(JSON.stringify(ts.map((t) => ({ upid: t.upid, node: t.node, type: t.type, what: api.taskLabel(t.type), id: t.id || null, user: t.user ?? null, start: t.starttime, end: t.endtime ?? null, status: t.status ?? "running" }))));
					if (!ts.length) return io.print("No tasks.");
					for (const t of ts) io.print(`${new Date(t.starttime * 1000).toISOString().replace("T", " ").slice(0, 19)}  ${(api.taskLabel(t.type) + (t.id ? ` ${t.id}` : "")).padEnd(24)} ${(t.status ?? "running").padEnd(8)} ${t.node}  ${t.upid}`);
				}),
			}),
			create: cliCommand({
				summary: "Make a new container from a template, or a VM booting an ISO",
				positionals: [
					{ name: "kind", description: "container or vm", required: true },
					{ name: "name", description: "Its name (a host's name: letters, digits, - and .)", required: true },
				],
				options: {
					...noWait,
					template: { type: "string", description: "A container's template: its volume ID, or part of its file name (debian-12); swarm proxmox templates lists them" },
					iso: { type: "string", description: "A VM's ISO to boot: its volume ID, or part of its file name" },
					ostype: { type: "enum", values: ["l26", "win11", "win10", "other"], description: "A VM's system: Linux, Windows 11 or 10, or other; Windows when its ISO's name says so, else Linux. Windows boots by UEFI, with a TPM for 11" },
					drivers: { type: "string", description: "A Windows VM's VirtIO drivers' ISO, in a second CD/DVD drive: its volume ID or part of its file name; virtio-win's where the node has it" },
					node: { type: "string", description: "The node to make it on; the first online when left out" },
					vmid: { type: "number", description: "Its vmid; the next free one when left out" },
					cores: { type: "number", description: "Cores; 1 for a container, 2 for a VM when left out" },
					memory: { type: "number", description: "Memory in MiB; 512 for a container, 2048 for a VM when left out" },
					disk: { type: "number", description: "Its disk in GiB; 8 for a container, 32 for a VM when left out" },
					storage: { type: "string", description: "Where its disk goes; the node's first LVM, ZFS or Ceph storage when left out" },
					bridge: { type: "string", default: "vmbr0", description: "The bridge its network joins, by DHCP" },
					password: { type: "string", description: "A container's root password (5 characters at least)" },
					"ssh-key": { type: "string", description: "A container's root SSH public key, in place of or beside a password" },
					start: { type: "boolean", description: "Start it once it's made" },
				},
				run: guard(async ({ positionals, options }, io, need) => {
					const c = need();
					const kind = String(positionals.kind);
					if (kind !== "container" && kind !== "vm") throw new PluginCliError(`${kind} isn't a kind: container or vm.`, { code: "bad_kind" });
					const name = String(positionals.name);
					if (!/^[a-zA-Z0-9]([a-zA-Z0-9.-]{0,61}[a-zA-Z0-9])?$/.test(name)) throw new PluginCliError(`${name} isn't a host's name: letters, digits, - and .`, { code: "bad_name" });
					const list = await api.resources(c);
					const online = list.filter((r) => r.type === "node" && r.status === "online").map((r) => r.node!);
					const node = (options.node as string | undefined) ?? online[0];
					if (!node || !online.includes(node)) throw new PluginCliError(node ? `${node} isn't online: ${online.join(", ") || "none is"}.` : "No node is online.", { code: "no_node" });
					const lxc = kind === "container";
					const stores = (await api.nodeStorages(c, node, lxc ? "rootdir" : "images")).filter((s) => s.active !== 0);
					const storage = (options.storage as string | undefined) ?? (stores.find((s) => /lvm|zfs|ceph|rbd/.test(s.type)) ?? stores[0])?.storage;
					if (!storage || !stores.some((s) => s.storage === storage)) throw new PluginCliError(`${node} has no storage ${storage ?? ""} for ${lxc ? "containers" : "VM disks"}: ${stores.map((s) => s.storage).join(", ") || "none"}.`, { code: "no_storage" });
					const find = async (content: "vztmpl" | "iso", what: string) => {
						const vols = (await Promise.all((await api.nodeStorages(c, node, content)).map((s) => api.storageContent(c, node, s.storage, content).catch(() => [] as api.Volume[])))).flat();
						const hit = vols.find((v) => v.volid === what) ?? vols.find((v) => api.volumeName(v.volid).includes(what));
						if (!hit) throw new PluginCliError(`No ${content === "iso" ? "ISO" : "template"} on ${node} is ${what}: ${vols.map((v) => api.volumeName(v.volid)).join(", ") || "none"}.`, { code: "not_found" });
						return hit.volid;
					};
					const vmid = (options.vmid as number | undefined) ?? (await api.nextId(c));
					const base = { vmid, cores: (options.cores as number | undefined) ?? (lxc ? 1 : 2), memory: (options.memory as number | undefined) ?? (lxc ? 512 : 2048), storage, disk: (options.disk as number | undefined) ?? (lxc ? 8 : 32), bridge: (options.bridge as string) ?? "vmbr0", start: !!options.start };
					let upid: string;
					if (lxc) {
						if (!options.template) throw new PluginCliError("Give its template: --template debian-12 (swarm proxmox templates lists them).", { code: "no_template" });
						const pw = options.password as string | undefined;
						if (!pw && !options["ssh-key"]) throw new PluginCliError("Give its root password (--password) or SSH key (--ssh-key): it can't be logged into otherwise.", { code: "no_login" });
						if (pw && pw.length < 5) throw new PluginCliError("Its password needs 5 characters at least.", { code: "bad_password" });
						upid = await api.createContainer(c, node, { ...base, hostname: name, template: await find("vztmpl", String(options.template)), password: pw, sshKeys: options["ssh-key"] as string | undefined });
					} else {
						const iso = options.iso ? await find("iso", String(options.iso)) : "";
						const ostype = (options.ostype as api.NewVm["ostype"] | undefined) ?? api.isoSystem(iso) ?? "l26";
						let drivers = "";
						if (options.drivers) drivers = await find("iso", String(options.drivers));
						else if (api.windows(ostype)) drivers = await find("iso", "virtio-win").catch(() => "");
						upid = await api.createVm(c, node, { ...base, name, iso, ostype, drivers });
						if (api.windows(ostype) && !drivers) io.print("No VirtIO drivers' ISO: Windows' setup can't see its disk without them. Download virtio-win's ISO, then: swarm proxmox cdrom " + name + " virtio-win --add");
					}
					return runTask(c, upid, `Made ${name} (${vmid}) on ${node}${options.start ? ", and started it" : ""}`, !options["no-wait"], io);
				}),
			}),
			templates: cliCommand({
				summary: "The container templates and ISOs a node has, for create",
				options: { ...json, node: { type: "string", description: "The node; the first online when left out" } },
				run: guard(async ({ options }, io, need) => {
					const c = need();
					const node = (options.node as string | undefined) ?? (await api.resources(c)).find((r) => r.type === "node" && r.status === "online")?.node;
					if (!node) throw new PluginCliError("No node is online.", { code: "no_node" });
					const of = async (content: "vztmpl" | "iso") => (await Promise.all((await api.nodeStorages(c, node, content)).map((s) => api.storageContent(c, node, s.storage, content).catch(() => [] as api.Volume[])))).flat();
					const [templates, isos] = await Promise.all([of("vztmpl"), of("iso")]);
					if (options.json) return io.print(JSON.stringify({ node, templates: templates.map((v) => v.volid), isos: isos.map((v) => v.volid) }));
					io.print(`Templates on ${node}:${templates.length ? "" : " none"}`);
					for (const v of templates) io.print(`  ${v.volid}`);
					io.print(`ISOs on ${node}:${isos.length ? "" : " none"}`);
					for (const v of isos) io.print(`  ${v.volid}`);
				}),
			}),
			firewall: cliCommand({
				summary: "A guest's firewall, or the datacenter's: on or off, and its rules by position",
				positionals: [{ name: "guest", description: "A vmid or name; the datacenter's when left out" }],
				options: json,
				run: guard(async ({ positionals, options }, io, need) => {
					const c = need();
					const of = await fwOf(c, positionals.guest as string | undefined);
					const [o, rules] = await Promise.all([api.firewallOptions(c, of), api.firewallRules(c, of)]);
					if (options.json) return io.print(JSON.stringify({ enabled: o.enable === 1, policyIn: o.policy_in ?? null, policyOut: o.policy_out ?? null, rules }));
					io.print(`${of.kind === "cluster" ? "The datacenter's firewall" : `${api.guestName(of.g)}'s firewall`} is ${o.enable === 1 ? "on" : "off"}${o.policy_in ? `; incoming ${o.policy_in}, outgoing ${o.policy_out ?? "ACCEPT"}` : ""}.`);
					if (!rules.length) io.print("No rules.");
					for (const r of rules.sort((a, b) => a.pos - b.pos)) io.print(`${String(r.pos).padStart(3)}  ${r.enable ? "on " : "off"}  ${api.ruleText(r)}${r.comment ? `  # ${r.comment}` : ""}`);
				}),
			}),
			"firewall-set": cliCommand({
				summary: "Turn a firewall on or off, or one of its rules",
				positionals: [
					{ name: "state", description: "on or off", required: true },
					{ name: "guest", description: "A vmid or name; the datacenter's when left out" },
				],
				options: { rule: { type: "number", description: "The rule's position, as firewall lists them; the firewall itself when left out" } },
				run: guard(async ({ positionals, options }, io, need) => {
					const c = need();
					const on = String(positionals.state);
					if (on !== "on" && on !== "off") throw new PluginCliError(`${on} isn't on or off.`, { code: "bad_state" });
					const of = await fwOf(c, positionals.guest as string | undefined);
					if (options.rule !== undefined) await api.setRule(c, of, await ruleAt(c, of, options.rule as number), on === "on");
					else await api.setFirewall(c, of, on === "on");
					io.print(`Turned ${options.rule !== undefined ? `rule ${options.rule}` : "the firewall"} ${on}.`);
				}),
			}),
			"firewall-add": cliCommand({
				summary: "Add a rule to a guest's firewall, or the datacenter's",
				positionals: [{ name: "guest", description: "A vmid or name; the datacenter's when left out" }],
				options: {
					direction: { type: "enum", values: ["in", "out"], default: "in", description: "Incoming or outgoing" },
					action: { type: "enum", values: ["ACCEPT", "DROP", "REJECT"], default: "ACCEPT", description: "Allow, drop or reject" },
					proto: { type: "string", description: "tcp, udp or icmp; any when left out" },
					port: { type: "string", description: "Its port(s): 22, 80,443, 8000:8080" },
					from: { type: "string", description: "Where from: an address or a network (192.168.1.0/24); anywhere when left out" },
					comment: { type: "string", description: "What it's for" },
				},
				run: guard(async ({ positionals, options }, io, need) => {
					const c = need();
					const of = await fwOf(c, positionals.guest as string | undefined);
					const port = (options.port as string | undefined) ?? "";
					if (!api.portsOk(port)) throw new PluginCliError(`${port} isn't a port: 22, 80,443 or 8000:8080.`, { code: "bad_port" });
					if (port && !options.proto) throw new PluginCliError("A port needs its protocol: --proto tcp or udp.", { code: "no_proto" });
					await api.addRule(c, of, { type: (options.direction as "in" | "out") ?? "in", action: (options.action as "ACCEPT" | "DROP" | "REJECT") ?? "ACCEPT", proto: options.proto as string | undefined, dport: port, source: options.from as string | undefined, comment: options.comment as string | undefined });
					io.print("Added the rule.");
				}),
			}),
			"firewall-delete": cliCommand({
				summary: "Delete a firewall rule by its position",
				positionals: [
					{ name: "pos", description: "The rule's position, as firewall lists them", required: true },
					{ name: "guest", description: "A vmid or name; the datacenter's when left out" },
				],
				run: guard(async ({ positionals }, io, need) => {
					const c = need();
					const of = await fwOf(c, positionals.guest as string | undefined);
					const pos = Number(positionals.pos);
					if (!Number.isInteger(pos) || pos < 0) throw new PluginCliError(`${positionals.pos} isn't a rule's position.`, { code: "bad_pos" });
					const r = await ruleAt(c, of, pos);
					await api.deleteRule(c, of, r);
					io.print(`Deleted rule ${pos}: ${api.ruleText(r)}${r.comment ? ` # ${r.comment}` : ""}. Those after it moved up one: list them again before deleting another by its position.`);
				}),
			}),
			ha: cliCommand({
				summary: "High availability: quorum, the manager, each node's, and the guests it keeps running",
				options: json,
				run: guard(async ({ options }, io, need) => {
					const c = need();
					const [st, res, list] = await Promise.all([api.haStatus(c), api.haResources(c), api.resources(c)]);
					if (options.json) return io.print(JSON.stringify({ status: st, resources: res }));
					const q = st.find((s) => s.type === "quorum");
					const m = st.find((s) => s.type === "master");
					io.print(`Quorum: ${q ? (q.quorate === 0 ? "no" : "yes") : "unknown"}. Manager: ${m?.node ?? "none"}.`);
					for (const l of st.filter((s) => s.type === "lrm")) io.print(`  ${(l.node ?? l.id).padEnd(12)} ${l.status ?? ""}`);
					if (!res.length) return io.print("It manages no guests.");
					io.print("Guests:");
					for (const r of res) {
						const s = st.find((x) => x.type === "service" && x.sid === r.sid);
						const [k, id] = r.sid.split(":");
						const g = list.find((x) => x.vmid === Number(id) && x.type === (k === "vm" ? "qemu" : "lxc"));
						io.print(`  ${r.sid.padEnd(8)} ${(g?.name ?? "").padEnd(20)} ${(s?.state ?? r.state ?? "").padEnd(10)} ${s?.node ?? ""}${r.state && s?.state && r.state !== s.state ? ` (wanted ${r.state})` : ""}`.trimEnd());
					}
				}),
			}),
			"ha-add": cliCommand({
				summary: "Have HA keep a guest running: started on another node if its own fails",
				positionals: [guestArg],
				run: guard(async ({ positionals }, io, need) => {
					const c = need();
					const g = await guestOf(c, positionals.guest as string);
					await api.haAdd(c, g);
					io.print(`HA keeps ${api.guestName(g)} running.`);
				}),
			}),
			"ha-remove": cliCommand({
				summary: "Stop HA managing a guest",
				positionals: [guestArg],
				run: guard(async ({ positionals }, io, need) => {
					const c = need();
					const g = await guestOf(c, positionals.guest as string);
					await api.haRemove(c, g);
					io.print(`HA no longer manages ${api.guestName(g)}.`);
				}),
			}),
			"ha-set": cliCommand({
				summary: "What HA keeps a guest at: started, stopped, disabled or ignored",
				positionals: [guestArg, { name: "state", description: "started, stopped, disabled or ignored", required: true }],
				run: guard(async ({ positionals }, io, need) => {
					const c = need();
					const g = await guestOf(c, positionals.guest as string);
					const st = String(positionals.state);
					if (!["started", "stopped", "disabled", "ignored"].includes(st)) throw new PluginCliError(`${st} isn't a state: started, stopped, disabled or ignored.`, { code: "bad_state" });
					await api.haSet(c, g, st as "started");
					io.print(`HA keeps ${api.guestName(g)} ${st}.`);
				}),
			}),
			ceph: cliCommand({
				summary: "Ceph's health, OSDs, monitors, space and pools",
				options: json,
				run: guard(async ({ options }, io, need) => {
					const c = need();
					let s: api.CephStatus;
					try {
						s = await api.cephStatus(c);
					} catch (e) {
						if (api.noCeph(e)) return io.print("Ceph isn't set up here.");
						throw e;
					}
					const node = (await api.resources(c)).find((r) => r.type === "node" && r.status === "online")?.node;
					const pools = node ? await api.cephPools(c, node).catch(() => []) : [];
					if (options.json) return io.print(JSON.stringify({ status: s, pools }));
					const o = api.osds(s);
					io.print(`Health: ${s.health?.status ?? "unknown"}. OSDs ${o.up} up and ${o.in} in of ${o.total}. Monitors: ${s.monmap?.mons?.length ?? s.quorum_names?.length ?? 0}.`);
					for (const [name, ch] of Object.entries(s.health?.checks ?? {})) io.print(`  ${ch.severity ?? ""} ${name}: ${ch.summary?.message ?? ""}`);
					io.print(`Space: ${api.bytes(s.pgmap?.bytes_used)} of ${api.bytes(s.pgmap?.bytes_total)} used.`);
					for (const p of pools) io.print(`  ${p.pool_name.padEnd(16)} ${api.pct(p.percent_used).padStart(5)}  ${api.bytes(p.bytes_used)}, ${p.size ?? "?"} copies`);
				}),
			}),
			temps: cliCommand({
				summary: "A node's temperatures: its sensors (CPU, board, NVMe), read through its shell, and each disk's, from its SMART",
				options: { ...json, node: { type: "string", description: "The node; each online one when left out" } },
				run: guard(async ({ options }, io, need) => {
					const c = need();
					const online = (await api.resources(c)).filter((r) => r.type === "node" && r.status === "online").map((r) => r.node!);
					const nodes = options.node ? [String(options.node)] : online;
					const cluster = await api.clusterStatus(c).catch(() => [] as api.ClusterStatus[]);
					const all: { node: string; cpu?: string; source?: SensorSource; sensors: Sensor[]; sensorsErr?: string; disks: { devpath: string; model?: string; type?: string; c?: number }[] }[] = [];
					for (const node of nodes) {
						let sensors: Sensor[] = [];
						let sensorsErr: string | undefined;
						let source: SensorSource | undefined;
						try {
							({ sensors, source } = await readSensors(c, node, cluster));
						} catch (e) {
							sensorsErr = e instanceof Error ? e.message : String(e);
						}
						const disks = await Promise.all((await api.disks(c, node).catch(() => [] as api.Disk[])).map(async (d) => ({ devpath: d.devpath, model: d.model, type: d.type, c: diskTemp(await api.smart(c, node, d.devpath).catch(() => undefined)) })));
						const cpu = (await api.nodeStatus(c, node).catch(() => undefined))?.cpuinfo?.model;
						all.push({ node, cpu, source, sensors, sensorsErr, disks });
					}
					if (options.json) return io.print(JSON.stringify(all));
					for (const n of all) {
						io.print(`${n.node}:${n.source === "exporter" ? " (sensors from its node exporter)" : ""}`);
						for (const r of tempRows(n.sensors, n.disks, n.cpu)) io.print(`  ${`${r.title} (${r.sub})`.padEnd(48)} ${r.c.toFixed(0).padStart(4)} °C${r.crit ? `  critical at ${r.crit.toFixed(0)}` : ""}`);
						if (n.sensorsErr) io.print(`  The CPU's and board's sensors: ${n.sensorsErr}${/log in/.test(n.sensorsErr) ? ` Or install prometheus-node-exporter on ${n.node}: Swarm reads them from it on port 9100.` : ""}`);
					}
				}),
			}),
			exec: cliCommand({
				summary: "Run a program in a VM the user allowed, through its QEMU guest agent, as root (SYSTEM on Windows): its output, and its exit code as this one's. Not by a shell: -- sh -c '…' for pipes. Past --timeout it goes on in the VM, and this exits 124",
				positionals: [guestArg, { name: "command", description: "The program and its arguments, after --", required: true, variadic: true }],
				options: { ...json, timeout: { type: "duration", description: "How long to wait for it to end, as 30s or 10m; 5m when left out" } },
				run: guard(async ({ positionals, options }, io, need) => {
					const c = need();
					const server = serverIdOf(options.server);
					const g = await guestOf(c, positionals.guest as string);
					const command = positionals.command as string[];
					const why = exec.refusal(server, g);
					if (why && !(io.user && g.type === "qemu")) throw new PluginCliError(why, { code: g.type === "qemu" ? "not_allowed" : "container", hint: g.type === "qemu" ? "Ask the user: they allow it on the VM's page in Swarm (Proxmox, the VM, Summary), or with swarm proxmox exec-allow in a terminal of Swarm's." : undefined });
					if (g.status !== "running") throw new PluginCliError(`${api.guestName(g)} isn't running.`, { code: "not_running" });
					let ran: exec.Ran;
					try {
						ran = await exec.run(c, server, g, command, io.thread, (options.timeout as number | undefined) ?? 5 * 60_000, io.signal);
					} catch (e) {
						if (e instanceof api.PveError && /guest agent is not running|No QEMU guest agent/i.test(e.message)) throw new PluginCliError(`${api.guestName(g)}'s QEMU guest agent isn't answering.`, { code: "no_agent", hint: "Install qemu-guest-agent in the VM and turn on its Guest agent option in Proxmox (Options), then start the VM again." });
						if (e instanceof api.PveError && e.status === 403) throw new PluginCliError(`${e.message}`, { code: "forbidden", hint: "The token needs VM.GuestAgent.Unrestricted on this VM (VM.Monitor before Proxmox VE 9): give it on a pool of the VMs agents may use, not the whole datacenter." });
						throw e;
					}
					const code = ran.exit ?? (io.signal.aborted ? 130 : 124);
					if (options.json) {
						io.print(JSON.stringify({ vmid: g.vmid, command, exit: ran.exit, done: ran.exit !== null, stdout: ran.stdout, stderr: ran.stderr, truncated: ran.truncated }));
						return code;
					}
					if (ran.stdout) io.write(ran.stdout.endsWith("\n") ? ran.stdout : ran.stdout + "\n");
					if (ran.stderr) io.error(ran.stderr.replace(/\n$/, ""));
					if (ran.truncated) io.error("Its output was cut short: the guest agent keeps only so much.");
					if (ran.exit === null && !io.signal.aborted) io.error(`Still running after ${Math.round(((options.timeout as number | undefined) ?? 5 * 60_000) / 1000)} s: it goes on in the VM.`);
					return code;
				}),
			}),
			"exec-allow": cliCommand({
				summary: "Let agents run commands in a VM (swarm proxmox exec): the user's, from a terminal of Swarm's",
				positionals: [guestArg],
				run: guard(async ({ positionals, options }, io, need) => {
					if (!io.user) throw new PluginCliError("Only the user allows agents to run commands in a VM.", { code: "user_only", hint: "Ask the user: they allow it on the VM's page in Swarm (Proxmox, the VM, Summary)." });
					const c = need();
					const g = await guestOf(c, positionals.guest as string);
					if (g.type !== "qemu") throw new PluginCliError(exec.refusal(serverIdOf(options.server), g), { code: "container" });
					exec.allow(serverIdOf(options.server), g, true);
					io.print(`Agents may run commands in ${api.guestName(g)} (${g.vmid}), as root.`);
				}),
			}),
			"exec-deny": cliCommand({
				summary: "Stop agents running commands in a VM",
				positionals: [guestArg],
				run: guard(async ({ positionals, options }, io, need) => {
					const c = need();
					const g = await guestOf(c, positionals.guest as string);
					exec.allow(serverIdOf(options.server), g, false);
					io.print(`Agents may no longer run commands in ${api.guestName(g)} (${g.vmid}).`);
				}),
			}),
			"exec-log": cliCommand({
				summary: "The commands run in VMs, newest first: by which thread, and how each ended",
				options: { ...json, guest: { type: "string", description: "Only this VM's (a vmid or name)" }, limit: { type: "number", description: "How many at most (20)", default: 20 } },
				run: guard(async ({ options }, io, need) => {
					const server = serverIdOf(options.server);
					let rs = exec.runs().filter((r) => r.server === server);
					if (options.guest) {
						const g = await guestOf(need(), options.guest as string);
						rs = rs.filter((r) => r.vmid === g.vmid);
					}
					rs = rs.slice(0, options.limit as number);
					if (options.json) return io.print(JSON.stringify(rs.map(({ server: _, ...r }) => r)));
					if (!rs.length) return io.print("None.");
					for (const r of rs) io.print(`${new Date(r.at).toISOString().replace("T", " ").slice(0, 19)}  ${`${r.name || r.vmid} (${r.vmid})`.padEnd(20)} ${(r.exit === null ? "—" : `exit ${r.exit}`).padEnd(8)} ${r.thread ? `thread ${r.thread}` : "you"}: ${exec.shown(r.command)}`);
				}),
			}),
			"task-log": cliCommand({
				summary: "A task's log",
				positionals: [{ name: "upid", description: "The task's UPID, as tasks and the actions print it", required: true }],
				run: guard(async ({ positionals, options }, io, need) => {
					const c = need();
					const upid = positionals.upid as string;
					if (!/^UPID:/.test(upid)) throw new PluginCliError(`${upid} isn't a task's UPID: they start UPID:.`, { code: "bad_upid", hint: "swarm proxmox tasks" });
					for (const l of await api.taskLog(c, upid)) io.print(l.t);
				}),
			}),
			...hardwareCommands({ guard, guestOf, runTask, json, noWait, guestArg }),
			...storageCommands(),
	};
	// Every command acts on the server --server names, else the one shown.
	for (const c of Object.values(commands)) c.options = { ...c.options, server: { type: "string", description: "The server, by its name in Swarm; the one shown in Swarm when left out (swarm proxmox servers)" } };
	defineCli({
		summary: "Your Proxmox VE: its nodes, VMs and containers; start, shut down, reboot and stop them; new ones, snapshots, backups, clones, moves and settings; firewalls, high availability and Ceph; tasks with their logs; and commands run in the VMs the user allowed. GUEST is a vmid or a name; --server picks one of several servers.",
		commands,
	});
}
