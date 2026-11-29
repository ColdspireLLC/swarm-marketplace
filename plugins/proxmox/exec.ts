// Commands run in a VM through its QEMU guest agent (swarm proxmox exec):
// as root there, so only in the VMs the user allowed, each by its server,
// vmid and name. That list is kept in the plugin's storage, not its
// settings: an agent may set a plugin's settings (swarm plugin set), and
// none of its own reaches the storage. The user changes it on a VM's page,
// in Settings, or with exec-allow from a terminal of Swarm's (io.user).
// What ran is kept too, the last RUNS_KEPT of them, for the user to look
// back on.
import { storage, ui } from "swarm";
import * as api from "./pve";
import type { Conn, Guest } from "./pve";

/** A VM agents may run commands in: its name when it was allowed, and when. */
export interface Allowed {
	name: string;
	at: number;
}

/** A command run: where, by which thread ("" for the user), and how it ended. */
export interface Run {
	server: string;
	vmid: number;
	name: string;
	thread: string;
	command: string[];
	/** Its exit code; null when it ran past its time, or the command line went first. */
	exit: number | null;
	at: number;
	ms: number;
}

export const RUNS_KEPT = 200;

/** How often a command still running is asked about: a test shortens it. */
export const EXEC_POLL = { every: 500 };

type AllowedBy = Record<string, Record<string, Allowed>>;

function read<T>(key: string, empty: T): T {
	try {
		return storage.get<T>(key) ?? empty;
	} catch {
		return empty;
	}
}

function write(key: string, v: unknown) {
	try {
		storage.set(key, v);
	} catch {
		// Without storage, nothing is allowed, nor kept.
	}
	ui.update();
}

/** The VMs of a server agents may run commands in, by vmid. */
export const allowedOn = (server: string): Record<string, Allowed> => read<AllowedBy>("agentExec", {})[server] ?? {};

/**
 * Why agents may not run commands in g, "" when they may: it's allowed,
 * under the name it has now. A VM renamed, or a vmid given to a new one,
 * isn't the one the user allowed.
 */
export function refusal(server: string, g: Guest): string {
	if (g.type !== "qemu") return `${api.guestName(g)} is a container: Proxmox's API runs commands only in VMs, through their QEMU guest agent.`;
	const a = allowedOn(server)[String(g.vmid)];
	if (!a) return `Agents may not run commands in ${api.guestName(g)} (${g.vmid}): the user hasn't allowed it.`;
	if (a.name !== (g.name ?? "")) return `Agents may not run commands in ${api.guestName(g)} (${g.vmid}): the user allowed it as ${a.name || "a VM with no name"}, and its name has changed since.`;
	return "";
}

export function allow(server: string, g: Guest, on: boolean) {
	const all = read<AllowedBy>("agentExec", {});
	const mine = { ...(all[server] ?? {}) };
	if (on) mine[String(g.vmid)] = { name: g.name ?? "", at: Date.now() };
	else delete mine[String(g.vmid)];
	write("agentExec", { ...all, [server]: mine });
}

/** Stops agents running commands in a VM by its vmid alone: one that's gone, from Settings. */
export function disallow(server: string, vmid: number) {
	const all = read<AllowedBy>("agentExec", {});
	const mine = { ...(all[server] ?? {}) };
	delete mine[String(vmid)];
	write("agentExec", { ...all, [server]: mine });
}

export const runs = (): Run[] => read<Run[]>("agentExecRuns", []);

export const runsIn = (server: string, vmid: number) => runs().filter((r) => r.server === server && r.vmid === vmid);

function record(r: Run) {
	write("agentExecRuns", [r, ...runs()].slice(0, RUNS_KEPT));
}

/** A command as a shell would take it back: each word quoted where it needs to be. */
export function shown(command: string[]): string {
	return command.map((w) => (/^[\w@%+=:,./-]+$/.test(w) ? w : `'${w.replace(/'/g, `'\\''`)}'`)).join(" ");
}

export interface Ran {
	exit: number | null;
	stdout: string;
	stderr: string;
	truncated: boolean;
	signal?: number;
}

const sleep = (ms: number, signal?: AbortSignal) =>
	new Promise<void>((done) => {
		const t = setTimeout(done, ms);
		signal?.addEventListener("abort", () => (clearTimeout(t), done()), { once: true });
	});

/**
 * Runs command in g through its guest agent and waits up to timeout ms
 * for it to end; it's kept among the runs either way. One that runs past
 * its time goes on in the VM: the agent can't stop it.
 */
export async function run(c: Conn, server: string, g: Guest, command: string[], thread: string, timeout: number, signal?: AbortSignal): Promise<Ran> {
	const start = Date.now();
	let out: Ran = { exit: null, stdout: "", stderr: "", truncated: false };
	try {
		const { pid } = await api.agentExec(c, g, command);
		while (!signal?.aborted) {
			const s = await api.agentExecStatus(c, g, pid);
			if (s.exited) {
				out = { exit: s.exitcode ?? (s.signal ? 128 + s.signal : 0), stdout: s["out-data"] ?? "", stderr: s["err-data"] ?? "", truncated: !!(s["out-truncated"] || s["err-truncated"]), signal: s.signal };
				break;
			}
			if (Date.now() - start >= timeout) break;
			await sleep(EXEC_POLL.every, signal);
		}
	} finally {
		record({ server, vmid: g.vmid, name: g.name ?? "", thread, command, exit: out.exit, at: start, ms: Date.now() - start });
		console.info(`exec in ${api.guestName(g)} (${g.vmid}) by ${thread ? `thread ${thread}` : "the user"}: ${shown(command)} -> ${out.exit ?? "not done"}`);
	}
	return out;
}
