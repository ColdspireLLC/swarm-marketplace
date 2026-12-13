// Proxmox VE's API (/api2/json), as much of it as the plugin uses: the
// cluster's resources (nodes, VMs, containers, storage), a node's and a
// guest's status, configuration and graphs, the power actions, snapshots,
// and tasks with their logs.
//
// It's reached with an API token (Datacenter, Permissions, API Tokens),
// which needs no CSRF token, or a user's password: a ticket, which lives
// two hours and is renewed with itself each hour, so that a user with a
// second factor (TOTP) gives a code only when it has lapsed. Proxmox
// makes its own certificate as it's installed: the user trusts it once,
// by its fingerprint, and every fetch carries it (Swarm's
// init.certificate).

/** How the plugin signs in to a Proxmox: an API token, or a user's password and the ticket it gave. */
export type Auth =
	| { kind: "token"; /** USER@REALM!TOKENID, as root@pam!swarm. */ tokenId: string; secret: string }
	| { kind: "password"; /** USER@REALM, as root@pam. */ user: string; password: string; ticket: string; csrf: string; /** When the ticket was given, in ms. */ at: number };

/** A Proxmox to reach: its address, how to sign in, and the certificate trusted, if it's its own. */
export interface Conn {
	/** Its ID in the plugin's list of servers; "" for one being tried. */
	id: string;
	name: string;
	url: string;
	/** sha256:… of the certificate trusted in place of a certificate authority's, or "". */
	certificate: string;
	auth: Auth;
	/** Told a new ticket, to keep. */
	onTicket?: (ticket: string, csrf: string, at: number) => void;
}

/** What Proxmox said no to: its HTTP status (0 for none reached) and why; certificate is the one it showed, when that's why; code "tfa" when it wants a second factor. */
export class PveError extends Error {
	constructor(
		message: string,
		readonly status: number,
		readonly certificate = "",
		readonly code = "",
	) {
		super(message);
	}
}

/** Who the plugin is to Proxmox: a token's ID, or a user. */
export const whoOf = (a: Auth) => (a.kind === "token" ? a.tokenId : a.user);

/** A ticket lives two hours: renewed after one. */
const TICKET_RENEW = 60 * 60_000;
const TICKET_LIFE = 2 * 60 * 60_000 - 5 * 60_000;

/** A VM (qemu) or a container (lxc). */
export type GuestType = "qemu" | "lxc";

/** A row of /cluster/resources: a node, a guest, a storage, a pool or an SDN zone. */
export interface Resource {
	/** qemu/100, lxc/101, node/pve, storage/pve/local. */
	id: string;
	type: "qemu" | "lxc" | "node" | "storage" | "pool" | "sdn" | string;
	node?: string;
	vmid?: number;
	name?: string;
	/** A guest's running, stopped (paused shows in its qmpstatus); a node's online, offline; a storage's available. */
	status?: string;
	/** A fraction of maxcpu. */
	cpu?: number;
	maxcpu?: number;
	mem?: number;
	maxmem?: number;
	disk?: number;
	maxdisk?: number;
	uptime?: number;
	template?: number;
	/** Tags, ; separated. */
	tags?: string;
	hastate?: string;
	lock?: string;
	netin?: number;
	netout?: number;
	/** A storage's name, its plugin type (dir, lvmthin, zfspool, nfs…), what it holds, and whether it's shared. */
	storage?: string;
	plugintype?: string;
	content?: string;
	shared?: number;
	pool?: string;
}

/** A guest of the cluster, from its resource. */
export interface Guest extends Resource {
	type: GuestType;
	node: string;
	vmid: number;
}

export interface ClusterStatus {
	type: "cluster" | "node";
	name: string;
	quorate?: number;
	nodes?: number;
	online?: number;
	ip?: string;
	local?: number;
}

export interface NodeStatus {
	cpu?: number;
	wait?: number;
	cpuinfo?: { model?: string; cpus?: number; sockets?: number; cores?: number; mhz?: string };
	loadavg?: string[];
	memory?: { total: number; used: number; free?: number };
	swap?: { total: number; used: number; free?: number };
	rootfs?: { total: number; used: number; avail?: number };
	uptime?: number;
	pveversion?: string;
	kversion?: string;
}

export interface GuestStatus {
	status: string;
	qmpstatus?: string;
	uptime?: number;
	cpu?: number;
	cpus?: number;
	mem?: number;
	maxmem?: number;
	disk?: number;
	maxdisk?: number;
	netin?: number;
	netout?: number;
	agent?: number;
	lock?: string;
	ha?: { managed?: number; state?: string };
	name?: string;
}

/** A point of a graph (rrddata): whichever of these the guest or node has. */
export interface Point {
	time: number;
	cpu?: number;
	maxcpu?: number;
	mem?: number;
	maxmem?: number;
	memused?: number;
	memtotal?: number;
	netin?: number;
	netout?: number;
	diskread?: number;
	diskwrite?: number;
	iowait?: number;
	loadavg?: number;
}

export interface Snapshot {
	name: string;
	description?: string;
	snaptime?: number;
	vmstate?: number;
	parent?: string;
	running?: number;
}

export interface Task {
	upid: string;
	node: string;
	type: string;
	/** The guest's vmid, or what else it's of; "" for none. */
	id?: string;
	user?: string;
	starttime: number;
	endtime?: number;
	/** OK, or why it failed; none while it runs. */
	status?: string;
}

export interface TaskStatus {
	status: "running" | "stopped";
	exitstatus?: string;
	type?: string;
	id?: string;
	node?: string;
}

/** An address a guest has, from its agent (a VM) or itself (a container). */
export interface Address {
	iface: string;
	ip: string;
	v6: boolean;
}

/** The power actions, as the API names them. */
export type Power = "start" | "stop" | "shutdown" | "reboot" | "suspend" | "resume" | "reset";

/**
 * The address the API's under, from what the user gave. A bare host
 * (pve.local, 192.168.1.10) is Proxmox's own https on :8006; an address
 * with its scheme is taken as it is, as one behind a proxy on 443.
 */
export function baseOf(url: string): string {
	let u = url.trim().replace(/\/+$/, "").replace(/\/api2\/json$/, "");
	if (!u) return "";
	if (!/^https?:\/\//i.test(u)) {
		u = "https://" + u;
		try {
			const p = new URL(u);
			if (!p.port && p.pathname === "/") u = `https://${p.host}:8006`;
		} catch {
			// What urlProblem says.
		}
	}
	return u;
}

/** What's wrong with an address the user typed, or "". */
export function urlProblem(url: string): string {
	if (!url.trim()) return "Give Proxmox's address, as you open it in a browser: https://pve.local:8006.";
	try {
		const u = new URL(baseOf(url));
		if (u.protocol !== "https:" && u.protocol !== "http:") return "Proxmox's address starts with https://.";
	} catch {
		return `${url.trim()} isn't an address.`;
	}
	return "";
}

/** What an API token's ID looks like: USER@REALM!NAME. */
export function tokenIdProblem(id: string): string {
	if (!id.trim()) return "Give the API token's ID, as Proxmox shows it: root@pam!swarm.";
	if (!/^[^@!\s]+@[^@!\s]+![^@!\s]+$/.test(id.trim())) return `${id.trim()} isn't a token ID: it's USER@REALM!NAME, as root@pam!swarm.`;
	return "";
}

const plain = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** The headers that sign a request in: the token, or the ticket's cookie (and, but for GET, its CSRF token). */
export function authHeaders(c: Conn, method = "GET"): Record<string, string> {
	const a = c.auth;
	if (a.kind === "token") return { Authorization: `PVEAPIToken=${a.tokenId.trim()}=${a.secret.trim()}` };
	const h: Record<string, string> = { Cookie: `PVEAuthCookie=${encodeURIComponent(a.ticket)}` };
	if (method !== "GET") h.CSRFPreventionToken = a.csrf;
	return h;
}

/** A request's form: a list is its key once for each item, as Proxmox takes an array (agent/exec's command). */
export type Form = Record<string, string | number | boolean | string[] | undefined>;

const formOf = (form: Form) => {
	const p = new URLSearchParams();
	for (const [k, v] of Object.entries(form)) {
		if (v === undefined) continue;
		if (Array.isArray(v)) for (const x of v) p.append(k, x);
		else p.set(k, typeof v === "boolean" ? (v ? "1" : "0") : String(v));
	}
	return p.toString();
};

/** One fetch, its answer's data or a PveError. */
async function send<T>(c: Conn, method: string, path: string, headers: Record<string, string>, form?: Form): Promise<{ status: number; data?: T; why?: string }> {
	const url = `${baseOf(c.url)}/api2/json${path}`;
	const h: Record<string, string> = { Accept: "application/json", ...headers };
	let body: string | undefined;
	if (form) {
		body = formOf(form);
		h["Content-Type"] = "application/x-www-form-urlencoded";
	}
	let res: Response;
	try {
		res = await fetch(url, { method, headers: h, body, timeout: 30_000, ...(c.certificate ? { certificate: c.certificate } : {}) });
	} catch (e) {
		const cert = (e as { certificate?: string }).certificate ?? "";
		if (cert) {
			const changed = /isn't the one trusted/.test(plain(e));
			throw new PveError(changed ? "Proxmox's certificate isn't the one you trusted: it may have made a new one, or someone may be in the way." : "Proxmox's certificate is its own, which no certificate authority signed.", 0, cert);
		}
		throw new PveError(`Proxmox didn't answer at ${baseOf(c.url)}: ${plain(e)}`, 0);
	}
	const text = await res.text();
	if (!res.ok) {
		// Proxmox says why in its status line; a parameter's in errors.
		let why = res.statusText || `HTTP ${res.status}`;
		try {
			const j = JSON.parse(text) as { errors?: Record<string, string>; message?: string };
			if (j.errors) why += ": " + Object.entries(j.errors).map(([k, v]) => `${k}: ${String(v).trim()}`).join("; ");
			else if (j.message) why = j.message.trim();
		} catch {
			// Not JSON.
		}
		return { status: res.status, why };
	}
	try {
		return { status: res.status, data: (JSON.parse(text) as { data: T }).data };
	} catch {
		throw new PveError(`Proxmox answered with something not JSON: ${text.slice(0, 120)}`, res.status);
	}
}

/** Sign-ins under way, by server and user: requests that need one at once wait for the same. */
const signingIn = new Map<string, Promise<void>>();

/**
 * Gets a password's Conn a ticket: renewed with the ticket it has while
 * that lives, else from the password, with otp, the TOTP code, where
 * Proxmox asks for a second factor (a PveError of code "tfa" without it).
 */
export function login(c: Conn, otp = "", fresh = false): Promise<void> {
	const a = c.auth;
	if (a.kind !== "password") return Promise.resolve();
	const key = `${baseOf(c.url)}\n${a.user}`;
	const was = signingIn.get(key);
	if (was && !otp) return was;
	const p = (async () => {
		const renew = !fresh && a.ticket && Date.now() - a.at < TICKET_LIFE;
		let r = await send<{ ticket: string; CSRFPreventionToken: string; NeedTFA?: number }>(c, "POST", "/access/ticket", {}, { username: a.user, password: renew ? a.ticket : a.password });
		if (r.status === 401 && renew) r = await send(c, "POST", "/access/ticket", {}, { username: a.user, password: a.password });
		if (r.status === 401) throw new PveError("Proxmox refused the user name or password.", 401);
		if (!r.data) throw new PveError(r.why ?? "Proxmox didn't sign in.", r.status);
		let d = r.data;
		if (d.NeedTFA) {
			if (!otp) throw new PveError("Proxmox asks for a code from your authenticator app.", 401, "", "tfa");
			const t = await send<{ ticket: string; CSRFPreventionToken: string }>(c, "POST", "/access/ticket", {}, { username: a.user, "tfa-challenge": d.ticket, password: `totp:${otp.replace(/\s+/g, "")}` });
			if (!t.data) throw new PveError("Proxmox didn't take that code: try the next one.", t.status, "", "tfa");
			d = { ...t.data };
		}
		a.ticket = d.ticket;
		a.csrf = d.CSRFPreventionToken;
		a.at = Date.now();
		c.onTicket?.(a.ticket, a.csrf, a.at);
	})().finally(() => signingIn.delete(key));
	signingIn.set(key, p);
	return p;
}

/** Asks Proxmox: GET, or POST/PUT/DELETE with a form. Its data, or a PveError. */
export async function req<T>(c: Conn, method: string, path: string, form?: Form): Promise<T> {
	const a = c.auth;
	if (a.kind === "password" && (!a.ticket || Date.now() - a.at > TICKET_RENEW)) await login(c);
	let r = await send<T>(c, method, path, authHeaders(c, method), form);
	// A ticket Proxmox no longer takes (it restarted, or it was taken back): once more, signed in again.
	if (r.status === 401 && a.kind === "password") {
		await login(c, "", true);
		r = await send<T>(c, method, path, authHeaders(c, method), form);
	}
	if (r.status === 401) throw new PveError(a.kind === "token" ? "Proxmox refused the token: check its ID and secret." : "Proxmox refused the user name or password.", 401);
	const why = r.why ?? "";
	if (r.status === 403 || /permission check failed/i.test(why)) throw new PveError(`${a.kind === "token" ? "The token" : a.user} may not do that: ${why}. Give ${a.kind === "token" ? "it" : "them"} the role in Proxmox, Datacenter, Permissions${a.kind === "token" ? " (or turn off its privilege separation)" : ""}.`, 403);
	if (r.data === undefined && r.why !== undefined) throw new PveError(why, r.status);
	return r.data as T;
}

export const enc = encodeURIComponent;
export const guestPath = (g: { node: string; type: GuestType; vmid: number }) => `/nodes/${enc(g.node)}/${g.type}/${g.vmid}`;

export const version = (c: Conn) => req<{ version: string; release?: string }>(c, "GET", "/version");
export const resources = (c: Conn) => req<Resource[]>(c, "GET", "/cluster/resources");
export const clusterStatus = (c: Conn) => req<ClusterStatus[]>(c, "GET", "/cluster/status");
export const tasks = (c: Conn) => req<Task[]>(c, "GET", "/cluster/tasks");
export const nodeStatus = (c: Conn, node: string) => req<NodeStatus>(c, "GET", `/nodes/${enc(node)}/status`);
export const nodeRrd = (c: Conn, node: string, timeframe = "hour") => req<Point[]>(c, "GET", `/nodes/${enc(node)}/rrddata?timeframe=${timeframe}&cf=AVERAGE`);
export const nodeSyslog = (c: Conn, node: string, limit = 300) => req<{ n: number; t: string }[]>(c, "GET", `/nodes/${enc(node)}/syslog?limit=${limit}`);
export const nodePower = (c: Conn, node: string, command: "reboot" | "shutdown") => req<null>(c, "POST", `/nodes/${enc(node)}/status`, { command });
export const guestStatus = (c: Conn, g: Guest) => req<GuestStatus>(c, "GET", `${guestPath(g)}/status/current`);
export const guestConfig = (c: Conn, g: Guest) => req<Record<string, string | number>>(c, "GET", `${guestPath(g)}/config`);
export const guestRrd = (c: Conn, g: Guest, timeframe = "hour") => req<Point[]>(c, "GET", `${guestPath(g)}/rrddata?timeframe=${timeframe}&cf=AVERAGE`);
/** Starts a power action: its task's UPID. */
export const power = (c: Conn, g: Guest, what: Power) => req<string>(c, "POST", `${guestPath(g)}/status/${what}`, {});
export const snapshots = (c: Conn, g: Guest) => req<Snapshot[]>(c, "GET", `${guestPath(g)}/snapshot`);
export const snapshot = (c: Conn, g: Guest, name: string, description: string, vmstate: boolean) =>
	req<string>(c, "POST", `${guestPath(g)}/snapshot`, { snapname: name, description: description || undefined, vmstate: g.type === "qemu" && vmstate ? true : undefined });
export const rollback = (c: Conn, g: Guest, name: string) => req<string>(c, "POST", `${guestPath(g)}/snapshot/${enc(name)}/rollback`, {});
export const deleteSnapshot = (c: Conn, g: Guest, name: string) => req<string>(c, "DELETE", `${guestPath(g)}/snapshot/${enc(name)}`);
export const taskStatus = (c: Conn, upid: string) => req<TaskStatus>(c, "GET", `/nodes/${enc(nodeOfUpid(upid))}/tasks/${enc(upid)}/status`);
/** What a VM's QEMU guest agent ran (agent/exec-status): exited is 1 once it's done. */
export interface ExecStatus {
	exited: number;
	exitcode?: number;
	signal?: number;
	"out-data"?: string;
	"err-data"?: string;
	"out-truncated"?: number;
	"err-truncated"?: number;
}
/** Starts a program in a VM through its QEMU guest agent, as root (SYSTEM on Windows): its pid there. */
export const agentExec = (c: Conn, g: Guest, command: string[]) => req<{ pid: number }>(c, "POST", `${guestPath(g)}/agent/exec`, { command });
export const agentExecStatus = (c: Conn, g: Guest, pid: number) => req<ExecStatus>(c, "GET", `${guestPath(g)}/agent/exec-status?pid=${pid}`);
export const taskLog = (c: Conn, upid: string, limit = 1000) => req<{ n: number; t: string }[]>(c, "GET", `/nodes/${enc(nodeOfUpid(upid))}/tasks/${enc(upid)}/log?start=0&limit=${limit}`);

/** A guest's addresses: a VM's from its guest agent (none without one), a container's from itself. Loopback and link-local left out. */
export async function addresses(c: Conn, g: Guest): Promise<Address[]> {
	const out: Address[] = [];
	const keep = (ip: string) => ip && !/^127\.|^::1$|^fe80:/i.test(ip);
	if (g.type === "qemu") {
		const r = await req<{ result?: { name: string; "ip-addresses"?: { "ip-address": string; "ip-address-type": string }[] }[] }>(c, "GET", `${guestPath(g)}/agent/network-get-interfaces`);
		for (const i of r.result ?? []) for (const a of i["ip-addresses"] ?? []) if (keep(a["ip-address"])) out.push({ iface: i.name, ip: a["ip-address"], v6: a["ip-address-type"] === "ipv6" });
	} else {
		const r = await req<{ name: string; inet?: string; inet6?: string }[]>(c, "GET", `${guestPath(g)}/interfaces`);
		for (const i of r ?? []) {
			const v4 = i.inet?.split("/")[0] ?? "";
			const v6 = i.inet6?.split("/")[0] ?? "";
			if (keep(v4)) out.push({ iface: i.name, ip: v4, v6: false });
			if (keep(v6)) out.push({ iface: i.name, ip: v6, v6: true });
		}
	}
	return out;
}

/** How long a task's status may go unread (the link down, Proxmox restarting its API) before following it gives up: the task runs on. */
export const TASK_UNREAD = { ms: 120_000 };

/** Waits for a task to end: its exit status, OK or why it failed. A read that fails is tried again, for TASK_UNREAD, unless Proxmox refused it. */
export async function waitTask(c: Conn, upid: string, signal?: AbortSignal, every = 1000): Promise<string> {
	let failing = 0;
	for (;;) {
		if (signal?.aborted) throw new PveError("Stopped waiting.", 0);
		try {
			const s = await taskStatus(c, upid);
			failing = 0;
			if (s.status === "stopped") return s.exitstatus ?? "OK";
		} catch (e) {
			// Refused (signed out, no right to it, no such task): asking again won't change it.
			const refused = e instanceof PveError && e.status >= 400 && e.status < 500 && e.status !== 408 && e.status !== 429;
			failing ||= Date.now();
			if (refused || Date.now() - failing >= TASK_UNREAD.ms) throw e;
		}
		await new Promise((done) => setTimeout(done, every));
	}
}

// ---- What's worked out from its answers ----

/** UPID:node:pid:pstart:starttime:type:id:user: */
export function nodeOfUpid(upid: string): string {
	return upid.split(":")[1] ?? "";
}

export const isGuest = (r: Resource): r is Guest => (r.type === "qemu" || r.type === "lxc") && r.vmid !== undefined && !!r.node;
export const guestName = (g: { name?: string; vmid: number }) => g.name || `${g.vmid}`;
export const kindOf = (t: string) => (t === "qemu" ? "VM" : t === "lxc" ? "Container" : t);

export type Tone = "green" | "amber" | "red" | "muted";

/** A guest's state, as a badge says it. */
export function guestState(g: { status?: string; template?: number; lock?: string; hastate?: string }, qmp?: string): { label: string; tone: Tone; running: boolean } {
	if (g.template) return { label: "Template", tone: "muted", running: false };
	if (g.lock) return { label: lockLabel(g.lock), tone: "amber", running: g.status === "running" };
	if (qmp === "paused" || qmp === "suspended") return { label: "Paused", tone: "amber", running: false };
	if (g.status === "running") return { label: "Running", tone: "green", running: true };
	if (g.status === "stopped") return { label: "Stopped", tone: "muted", running: false };
	if (g.status === "paused") return { label: "Paused", tone: "amber", running: false };
	return { label: g.status ? cap(g.status) : "Unknown", tone: "red", running: false };
}

function lockLabel(lock: string): string {
	const known: Record<string, string> = { backup: "Backing up", snapshot: "Snapshotting", rollback: "Rolling back", migrate: "Migrating", clone: "Cloning", create: "Creating", "snapshot-delete": "Deleting snapshot", suspending: "Suspending", suspended: "Suspended", disk: "Disk busy", mounted: "Mounted" };
	return known[lock] ?? `Locked: ${lock}`;
}

export function nodeState(n: { status?: string }): { label: string; tone: Tone; online: boolean } {
	if (n.status === "online") return { label: "Online", tone: "green", online: true };
	if (n.status === "offline") return { label: "Offline", tone: "red", online: false };
	return { label: n.status ? cap(n.status) : "Unknown", tone: "amber", online: false };
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Tags as a list. */
export const tagsOf = (r: { tags?: string }) => (r.tags ?? "").split(/[;,\s]+/).filter(Boolean);

/** A task's type, in words. */
export function taskLabel(type: string): string {
	const map: Record<string, string> = {
		qmstart: "Start", qmstop: "Stop", qmshutdown: "Shutdown", qmreboot: "Reboot", qmsuspend: "Suspend", qmresume: "Resume", qmpause: "Pause",
		qmsnapshot: "Snapshot", qmrollback: "Rollback", qmdelsnapshot: "Delete snapshot", qmclone: "Clone", qmigrate: "Migrate", qmcreate: "Create", qmdestroy: "Destroy", qmconfig: "Configure", qmmove: "Move disk", qmrestore: "Restore",
		vzstart: "Start", vzstop: "Stop", vzshutdown: "Shutdown", vzreboot: "Reboot", vzsuspend: "Suspend", vzresume: "Resume",
		vzsnapshot: "Snapshot", vzrollback: "Rollback", vzdelsnapshot: "Delete snapshot", vzclone: "Clone", vzmigrate: "Migrate", vzcreate: "Create", vzdestroy: "Destroy", vzrestore: "Restore",
		vzdump: "Backup", startall: "Start all", stopall: "Stop all", migrateall: "Migrate all", aptupdate: "Update package lists", imgcopy: "Copy image", download: "Download", srvreload: "Reload service", srvrestart: "Restart service", spiceproxy: "SPICE console", vncproxy: "Console", vncshell: "Shell", termproxy: "Shell", zfscreate: "Create ZFS pool", lvmcreate: "Create LVM", dircreate: "Create directory", diskinit: "Initialize disk", reboot: "Reboot node", shutdown: "Shut down node",
	};
	return map[type] ?? type;
}

/** Whether a task ended well: none while it runs. */
export const taskOk = (t: { status?: string }) => (t.status === undefined ? undefined : t.status === "OK" || /^WARNINGS/.test(t.status));

/** MiB as GiB to show in a field, to four places: 1000 MiB is 0.9766 GiB, which is 1000 again as Math.round(gib * 1024), as any MiB is. */
export const gibOf = (mib: number) => Math.round((mib / 1024) * 10000) / 10000;

export function bytes(n: number | undefined): string {
	if (n === undefined || !isFinite(n)) return "—";
	const u = ["B", "KiB", "MiB", "GiB", "TiB", "PiB"];
	let i = 0;
	let v = n;
	while (v >= 1024 && i < u.length - 1) {
		v /= 1024;
		i++;
	}
	return `${v >= 100 || i === 0 ? Math.round(v) : v.toFixed(1)} ${u[i]}`;
}

export function rate(n: number | undefined): string {
	return n === undefined ? "—" : `${bytes(n)}/s`;
}

export const pct = (f: number | undefined) => (f === undefined || !isFinite(f) ? "—" : `${(f * 100).toFixed(f < 0.1 ? 1 : 0)}%`);
export const frac = (used?: number, total?: number) => (used !== undefined && total ? used / total : undefined);

export function uptime(s: number | undefined): string {
	if (!s) return "—";
	const d = Math.floor(s / 86400);
	const h = Math.floor((s % 86400) / 3600);
	const m = Math.floor((s % 3600) / 60);
	if (d) return `${d}d ${h}h`;
	if (h) return `${h}h ${m}m`;
	return `${m}m`;
}

export function ago(t: number | undefined, now = Date.now()): string {
	if (!t) return "";
	const s = Math.max(0, Math.round(now / 1000 - t));
	if (s < 60) return "just now";
	if (s < 3600) return `${Math.floor(s / 60)}m ago`;
	if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
	return `${Math.floor(s / 86400)}d ago`;
}

export function took(t: { starttime: number; endtime?: number }): string {
	if (!t.endtime) return "";
	const s = t.endtime - t.starttime;
	return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${s % 60}s`;
}

/**
 * The guest a vmid or whole name names: one, or a PveError naming those it could be. Never part of a name: what names a guest
 * names the one to stop, roll back or destroy, and "test" mustn't be test-db because it's the only one with test in its name.
 */
export function findGuest(list: Resource[], what: string): Guest {
	const guests = list.filter(isGuest);
	const w = what.trim();
	if (/^\d+$/.test(w)) {
		const g = guests.find((x) => x.vmid === Number(w));
		if (g) return g;
	}
	const exact = guests.filter((g) => g.name === w);
	if (exact.length === 1) return exact[0]!;
	if (exact.length > 1) throw new PveError(`${exact.length} guests are named ${w}: give the vmid, one of ${exact.map((g) => g.vmid).join(", ")}.`, 0);
	const near = guests.filter((g) => (g.name ?? "").toLowerCase().includes(w.toLowerCase()));
	if (near.length) throw new PveError(`No VM or container is named ${w}: it could be ${near.map((g) => `${g.name} (${g.vmid})`).join(", ")}. Give its vmid or whole name.`, 404);
	throw new PveError(`No VM or container is ${w}.`, 404);
}

/** The link that opens a guest's console in Proxmox's own page: noVNC for a VM, xterm.js for a container. */
export function consoleUrl(c: Conn, g: Guest): string {
	const q = g.type === "qemu" ? `console=kvm&novnc=1&vmid=${g.vmid}&vmname=${enc(g.name ?? "")}&node=${enc(g.node)}&resize=off` : `console=lxc&xtermjs=1&vmid=${g.vmid}&vmname=${enc(g.name ?? "")}&node=${enc(g.node)}`;
	return `${baseOf(c.url)}/?${q}`;
}

export const nodeShellUrl = (c: Conn, node: string) => `${baseOf(c.url)}/?console=shell&xtermjs=1&vmid=0&node=${enc(node)}`;
export const guestUrl = (c: Conn, g: Guest) => `${baseOf(c.url)}/#v1:0:=${g.type}%2F${g.vmid}:4:::::::`;
export const nodeUrl = (c: Conn, node: string) => `${baseOf(c.url)}/#v1:0:=node%2F${enc(node)}:4:::::::`;

/** A disk or network line of a guest's configuration (scsi0, net0…), parsed: its first value and its options. */
export function parseOpts(v: string): { head: string; opts: Record<string, string> } {
	const parts = String(v).split(",");
	const opts: Record<string, string> = {};
	let head = "";
	parts.forEach((p, i) => {
		const eq = p.indexOf("=");
		if (eq < 0) {
			if (i === 0) head = p;
			return;
		}
		if (i === 0 && !head) head = p;
		opts[p.slice(0, eq)] = p.slice(eq + 1);
	});
	return { head, opts };
}

/** What a guest's configuration says, as rows to show: CPU, memory, disks, networks, and the rest that matters. */
export function configRows(type: GuestType, cfg: Record<string, string | number>): { label: string; value: string }[] {
	const rows: { label: string; value: string }[] = [];
	const s = (k: string) => (cfg[k] === undefined ? "" : String(cfg[k]));
	const cores = Number(cfg.cores ?? 1) * Number(cfg.sockets ?? 1);
	// A container with no cores set may use all its node's.
	const all = type === "lxc" && cfg.cores === undefined;
	rows.push({ label: "CPU", value: `${all ? "All its node's cores" : `${cores} ${cores === 1 ? "core" : "cores"}`}${cfg.sockets && Number(cfg.sockets) > 1 ? ` (${cfg.sockets} sockets)` : ""}${s("cpu") ? `, ${parseOpts(s("cpu")).head}` : ""}${s("cpulimit") ? `, limit ${s("cpulimit")}` : ""}` });
	const mem = Number(cfg.memory ?? 512);
	rows.push({ label: "Memory", value: `${bytes(mem * 1024 * 1024)}${type === "qemu" && cfg.balloon !== undefined && Number(cfg.balloon) > 0 && Number(cfg.balloon) !== mem ? `, ballooning from ${bytes(Number(cfg.balloon) * 1024 * 1024)}` : ""}${type === "lxc" && cfg.swap !== undefined ? `, ${bytes(Number(cfg.swap) * 1024 * 1024)} swap` : ""}` });
	const diskKeys = Object.keys(cfg).filter((k) => /^(rootfs|mp\d+|scsi\d+|virtio\d+|sata\d+|ide\d+|efidisk\d+|tpmstate\d+|unused\d+)$/.test(k)).sort(diskOrder);
	for (const k of diskKeys) {
		const { head, opts } = parseOpts(s(k));
		if (opts.media === "cdrom") {
			rows.push({ label: `CD/DVD (${k})`, value: head === "none" ? "Empty" : head });
			continue;
		}
		if (/^unused/.test(k)) {
			rows.push({ label: `Unused disk (${k})`, value: head });
			continue;
		}
		if (/cloudinit/.test(head)) {
			rows.push({ label: `Cloud-init drive (${k})`, value: head });
			continue;
		}
		rows.push({ label: k === "rootfs" ? "Root disk" : /^mp/.test(k) ? `Mount point (${k})` : `Disk (${k})`, value: [head, opts.size, opts.mp ? `at ${opts.mp}` : "", opts.backup === "0" ? "not backed up" : "", opts.ro === "1" ? "read-only" : ""].filter(Boolean).join(", ") });
	}
	for (const k of Object.keys(cfg).filter((k) => /^net\d+$/.test(k)).sort(diskOrder)) {
		const { head, opts } = parseOpts(s(k));
		const model = type === "qemu" ? head.split("=")[0] : opts.name;
		const mac = type === "qemu" ? head.split("=")[1] : opts.hwaddr;
		rows.push({ label: `Network (${k})`, value: [model, opts.bridge ? `on ${opts.bridge}` : "", opts.tag ? `VLAN ${opts.tag}` : "", opts.ip ? `IP ${opts.ip}` : "", opts.firewall === "1" ? "firewall" : "", opts.rate ? `${opts.rate} MB/s` : "", opts.link_down === "1" ? "disconnected" : "", mac ? `MAC ${mac.toLowerCase()}` : ""].filter(Boolean).join(", ") });
	}
	for (const k of Object.keys(cfg).filter((k) => /^hostpci\d+$/.test(k)).sort(diskOrder)) {
		const { head, opts } = parseOpts(s(k));
		const dev = opts.mapping ? `mapping ${opts.mapping}` : head || opts.host || "";
		rows.push({ label: `PCI device (${k})`, value: [dev, opts.pcie === "1" ? "PCI-Express" : "", opts["x-vga"] === "1" ? "primary GPU" : "", opts.rombar === "0" ? "no ROM-Bar" : "", opts.romfile ? `ROM ${opts.romfile}` : ""].filter(Boolean).join(", ") });
	}
	if (type === "qemu" && s("machine")) rows.push({ label: "Machine", value: s("machine") });
	if (s("ostype")) rows.push({ label: "OS type", value: osLabel(s("ostype")) });
	if (type === "qemu" && s("bios")) rows.push({ label: "BIOS", value: s("bios") === "ovmf" ? "UEFI (OVMF)" : "SeaBIOS" });
	if (type === "qemu") rows.push({ label: "Guest agent", value: parseOpts(s("agent")).head === "1" || /enabled=1/.test(s("agent")) ? "On" : "Off" });
	if (type === "lxc") rows.push({ label: "Unprivileged", value: s("unprivileged") === "1" ? "Yes" : "No" });
	if (type === "lxc" && s("features")) rows.push({ label: "Features", value: s("features").split(",").filter((f) => /=1$/.test(f)).map((f) => f.replace(/=1$/, "")).join(", ") || "None" });
	if (type === "qemu" && bootOrder(type, cfg).length) rows.push({ label: "Boot order", value: bootOrder(type, cfg).join(", ") });
	rows.push({ label: "Start at boot", value: s("onboot") === "1" ? "Yes" : "No" });
	if (s("startup")) rows.push({ label: "Start order", value: startupWords(s("startup")) });
	rows.push({ label: "Protection", value: s("protection") === "1" ? "On: it can't be deleted" : "Off" });
	return rows;
}

export function diskOrder(a: string, b: string): number {
	const order = (k: string) => (k === "rootfs" ? 0 : /^efidisk/.test(k) ? 9 : /^tpm/.test(k) ? 10 : /^unused/.test(k) ? 11 : 1);
	return order(a) - order(b) || a.localeCompare(b, undefined, { numeric: true });
}

/** The devices a VM boots from, in order (scsi0, ide2, net0), from its boot line, new (order=) or old (cdn and bootdisk). */
export function bootOrder(type: GuestType, cfg: Record<string, string | number>): string[] {
	if (type !== "qemu") return [];
	const b = String(cfg.boot ?? "");
	if (/order=/.test(b)) return (parseOpts(b).opts.order ?? "").split(";").filter((k) => k && cfg[k] !== undefined);
	// Before Proxmox 6.3: c the disk (bootdisk), d the CD, n the networks.
	const out: string[] = [];
	for (const ch of b || "cdn") {
		if (ch === "c" && cfg.bootdisk && cfg[String(cfg.bootdisk)] !== undefined) out.push(String(cfg.bootdisk));
		if (ch === "d") out.push(...Object.keys(cfg).filter((k) => /^(ide|sata|scsi)\d+$/.test(k) && /media=cdrom/.test(String(cfg[k]))).sort(diskOrder));
		if (ch === "n") out.push(...Object.keys(cfg).filter((k) => /^net\d+$/.test(k)).sort(diskOrder));
	}
	return out;
}

/** A startup line in words: "1st, 30 s before the next, 60 s to shut down". */
export function startupWords(v: string): string {
	const o = parseOpts(v.includes("=") ? v : `order=${v}`).opts;
	return [o.order !== undefined ? `order ${o.order}` : "", o.up ? `${o.up} s before the next starts` : "", o.down ? `${o.down} s to shut down` : ""].filter(Boolean).join(", ") || "Any order";
}

/** The OS types a guest can say it runs, as Proxmox lists them. */
export const osTypes = (type: GuestType): { value: string; label: string }[] =>
	(type === "qemu" ? ["l26", "win11", "win10", "win8", "win7", "l24", "solaris", "other"] : ["debian", "ubuntu", "alpine", "centos", "fedora", "archlinux", "nixos", "opensuse", "unmanaged"]).map((v) => ({ value: v, label: osLabel(v) }));

function osLabel(t: string): string {
	const map: Record<string, string> = { l26: "Linux 2.6 – 6.x", l24: "Linux 2.4", win11: "Windows 11/2022/2025", win10: "Windows 10/2016/2019", win8: "Windows 8/2012", win7: "Windows 7/2008 R2", other: "Other", solaris: "Solaris", debian: "Debian", ubuntu: "Ubuntu", alpine: "Alpine", centos: "CentOS", fedora: "Fedora", archlinux: "Arch Linux", nixos: "NixOS", opensuse: "openSUSE", unmanaged: "Unmanaged" };
	return map[t] ?? t;
}

// ---- Backups, clones, migrations, configuration ----

/** A backup, as a storage lists it. */
export interface Backup {
	/** local:backup/vzdump-qemu-100-2026_11_25-04_00_01.vma.zst, or pbs:backup/vm/100/2026-11-25T04:00:01Z. */
	volid: string;
	vmid?: number;
	size?: number;
	ctime?: number;
	format?: string;
	/** qemu or lxc. */
	subtype?: string;
	notes?: string;
	protected?: number;
	verification?: { state?: string };
	/** Which storage, and a node it's read from. */
	storage: string;
	node: string;
}

/** A storage of a node: what it holds and how full it is. */
export interface NodeStorage {
	storage: string;
	type: string;
	content: string;
	active?: number;
	enabled?: number;
	shared?: number;
	avail?: number;
	total?: number;
	used?: number;
}

export type BackupMode = "snapshot" | "suspend" | "stop";

export const nextId = async (c: Conn) => Number(await req<string | number>(c, "GET", "/cluster/nextid"));
export const nodeStorages = (c: Conn, node: string, content?: string) => req<NodeStorage[]>(c, "GET", `/nodes/${enc(node)}/storage${content ? `?content=${content}&enabled=1` : ""}`);

/** A storage's backups, of one guest or every one. */
export async function storageBackups(c: Conn, node: string, storage: string, vmid?: number): Promise<Backup[]> {
	const list = await req<Omit<Backup, "storage" | "node">[]>(c, "GET", `/nodes/${enc(node)}/storage/${enc(storage)}/content?content=backup${vmid ? `&vmid=${vmid}` : ""}`);
	return list.map((b) => ({ ...b, vmid: b.vmid !== undefined ? Number(b.vmid) : vmidOfVolid(b.volid), storage, node }));
}

/**
 * Every backup the nodes given can reach, of one guest or all, newest
 * first: each storage that holds backups, once, though a shared one
 * (Proxmox Backup Server, NFS) shows on every node.
 */
export async function backups(c: Conn, nodes: string[], vmid?: number): Promise<Backup[]> {
	const seen = new Set<string>();
	const out: Backup[] = [];
	for (const node of nodes) {
		const stores = (await nodeStorages(c, node, "backup").catch(() => [] as NodeStorage[])).filter((s) => s.active !== 0);
		for (const s of stores) {
			if (s.shared && seen.has(`store:${s.storage}`)) continue;
			seen.add(`store:${s.storage}`);
			for (const b of await storageBackups(c, node, s.storage, vmid).catch(() => [] as Backup[])) {
				if (seen.has(b.volid)) continue;
				seen.add(b.volid);
				out.push(b);
			}
		}
	}
	return out.sort((a, b) => (b.ctime ?? 0) - (a.ctime ?? 0));
}

/** The vmid a backup's name says, where its storage doesn't. */
export function vmidOfVolid(volid: string): number | undefined {
	const m = /vzdump-(?:qemu|lxc|openvz)-(\d+)-/.exec(volid) ?? /backup\/(?:vm|ct)\/(\d+)\//.exec(volid);
	return m ? Number(m[1]) : undefined;
}

/** Backs a guest up now, to a storage: its task's UPID. Proxmox Backup Server compresses on its own. */
export const backupNow = (c: Conn, g: Guest, storage: string, mode: BackupMode, pbs: boolean, notes = "{{guestname}}") =>
	req<string>(c, "POST", `/nodes/${enc(g.node)}/vzdump`, { vmid: g.vmid, storage, mode, compress: pbs ? undefined : "zstd", "notes-template": notes || undefined, remove: 0 });

/**
 * Restores a backup: over the guest of its vmid (force, which must be
 * stopped), or as a new guest of a new vmid. A container needs a storage
 * for its root disk; a VM's disks go back where they were.
 */
export function restore(c: Conn, node: string, type: GuestType, volid: string, vmid: number, opts: { force?: boolean; storage?: string; unique?: boolean }) {
	if (type === "qemu") return req<string>(c, "POST", `/nodes/${enc(node)}/qemu`, { vmid, archive: volid, force: opts.force || undefined, unique: opts.unique || undefined, storage: opts.storage || undefined });
	return req<string>(c, "POST", `/nodes/${enc(node)}/lxc`, { vmid, ostemplate: volid, restore: 1, force: opts.force || undefined, unique: opts.unique || undefined, storage: opts.storage || undefined });
}

/** Deletes a backup: a task's UPID, or null where Proxmox does it at once. */
export const deleteBackup = (c: Conn, b: Backup) => req<string | null>(c, "DELETE", `/nodes/${enc(b.node)}/storage/${enc(b.storage)}/content/${enc(b.volid)}`);

/**
 * Clones a guest to a new vmid: a full copy, or linked to a template's disks; its task's UPID, or null once it's done.
 * Proxmox copies a running container only from a snapshot: one is taken for it, the copy made from it, and it's deleted
 * after, all followed here (every is how often its tasks are read).
 */
export async function clone(c: Conn, g: Guest, newid: number, name: string, full: boolean, target?: string, every = 1000): Promise<string | null> {
	const form = { newid, [g.type === "qemu" ? "name" : "hostname"]: name || undefined, full: full ? 1 : 0, target: target && target !== g.node ? target : undefined };
	if (g.type !== "lxc" || g.status !== "running" || g.template) return req<string>(c, "POST", `${guestPath(g)}/clone`, form);
	const snap = `clone-${newid}`;
	const must = async (upid: string | null, what: string) => {
		const exit = upid ? await waitTask(c, upid, undefined, every) : "OK";
		if (exit !== "OK") throw new PveError(`${what}: ${exit}`, 0);
	};
	await must(await req<string | null>(c, "POST", `${guestPath(g)}/snapshot`, { snapname: snap, description: `For clone ${newid}: deleted once it's made.` }), `Couldn't take a snapshot to copy ${guestName(g)} from as it runs`);
	try {
		await must(await req<string>(c, "POST", `${guestPath(g)}/clone`, { ...form, snapname: snap }), `Couldn't clone ${guestName(g)}`);
	} finally {
		await must(await req<string | null>(c, "DELETE", `${guestPath(g)}/snapshot/${enc(snap)}`), `Cloned, but couldn't delete its snapshot ${snap}`).catch(() => undefined);
	}
	return null;
}

/** Moves a guest to another node: a running VM live, a running container by restarting it there. */
export const migrate = (c: Conn, g: Guest, target: string, running: boolean) =>
	req<string>(c, "POST", `${guestPath(g)}/migrate`, g.type === "qemu" ? { target, online: running ? 1 : undefined, "with-local-disks": 1 } : { target, restart: running ? 1 : undefined });

/** What can be changed of a guest here. A string given empty ("") takes the setting out, back to Proxmox's default. */
export interface Changes {
	/** Cores: per socket for a VM; 0 takes a container's off, so it may use all its node's. */
	cores?: number;
	/** A VM's sockets: its cores are cores × sockets. */
	sockets?: number;
	/** A VM's CPU line: its type, and its flags (x86-64-v2-AES, host, kvm64,flags=+aes). */
	cpu?: string;
	/** A ceiling on its CPU, in cores (1.5); 0 for none. */
	cpulimit?: number;
	memory?: number;
	/** A VM's memory floor, in MiB, that ballooning gives back no further than; 0 turns ballooning off. */
	balloon?: number;
	/** A container's swap, in MiB. */
	swap?: number;
	onboot?: boolean;
	/** Proxmox refuses to delete it, or its disks, while it's on. */
	protection?: boolean;
	/** When it starts among the others, as its node does: order=1,up=30,down=60. */
	startup?: string;
	/** A VM's QEMU guest agent line: enabled=1, and its options. */
	agent?: string;
	/** The order a VM boots from its devices: order=scsi0;ide2;net0. */
	boot?: string;
	/** A container's features: nesting=1,keyctl=1. */
	features?: string;
	ostype?: string;
	/** Its notes, Markdown. */
	description?: string;
	tags?: string[];
	name?: string;
}

/** Changes a guest's configuration. A running VM takes cores and memory at its next start, unless it hotplugs them. */
export function setConfig(c: Conn, g: Guest, ch: Changes) {
	const vm = g.type === "qemu";
	const form: Record<string, string | number | boolean | undefined> = {
		cores: ch.cores,
		sockets: vm ? ch.sockets : undefined,
		cpu: vm ? ch.cpu : undefined,
		cpulimit: ch.cpulimit,
		memory: ch.memory,
		balloon: vm ? ch.balloon : undefined,
		swap: vm ? undefined : ch.swap,
		onboot: ch.onboot,
		protection: ch.protection,
		startup: ch.startup,
		agent: vm ? ch.agent : undefined,
		boot: vm ? ch.boot : undefined,
		features: vm ? undefined : ch.features,
		ostype: ch.ostype,
		description: ch.description,
		tags: ch.tags ? ch.tags.join(";") : undefined,
		[vm ? "name" : "hostname"]: ch.name || undefined,
	};
	const del: string[] = [];
	if (ch.tags && !ch.tags.length) {
		form.tags = undefined;
		del.push("tags");
	}
	if (ch.cpulimit === 0) {
		form.cpulimit = undefined;
		del.push("cpulimit");
	}
	// A container's cores taken off: it may use all its node's.
	if (!vm && ch.cores === 0) {
		form.cores = undefined;
		del.push("cores");
	}
	for (const k of ["cpu", "startup", "agent", "boot", "features", "description", "ostype"] as const) {
		if (form[k] === "") {
			form[k] = undefined;
			del.push(k);
		}
	}
	if (del.length) form.delete = del.join(",");
	return req<null>(c, "PUT", `${guestPath(g)}/config`, form);
}

// ---- Disks' sizes ----

const UNITS: Record<string, number> = { "": 1, K: 1024, M: 1024 ** 2, G: 1024 ** 3, T: 1024 ** 4 };

/** A size as Proxmox writes one (32G, 512M, 1T, or bytes), in bytes; NaN when it isn't one. */
export function sizeBytes(s: string): number {
	const m = /^(\d+(?:\.\d+)?)([KMGT]?)i?B?$/i.exec(String(s).trim());
	return m ? Number(m[1]) * UNITS[m[2]!.toUpperCase()]! : NaN;
}

/** The disks of a guest that hold data (not CD/DVD drives, cloud-init, EFI or TPM state), the boot disk first. */
export function dataDisks(type: GuestType, cfg: Record<string, string | number>): { key: string; volume: string; size: number }[] {
	// Not a host's folder bind-mounted, nor a device passed through: those are on no storage, to grow.
	const keys = Object.keys(cfg).filter((k) => (type === "lxc" ? /^(rootfs|mp\d+)$/ : /^(scsi|virtio|sata|ide)\d+$/).test(k));
	const disks = keys
		.map((key) => ({ key, ...parseOpts(String(cfg[key])) }))
		.filter((d) => d.opts.media !== "cdrom" && d.head !== "none" && !/cloudinit/.test(d.head) && !d.head.startsWith("/"))
		.map((d) => ({ key: d.key, volume: d.head, size: sizeBytes(d.opts.size ?? "") }));
	const order = String(cfg.boot ?? "").replace(/^order=/, "").split(";");
	const rank = (k: string) => (k === "rootfs" ? -1 : order.includes(k) ? order.indexOf(k) : 99);
	return disks.sort((a, b) => rank(a.key) - rank(b.key) || a.key.localeCompare(b.key, undefined, { numeric: true }));
}

/**
 * The size to give resize for a disk of `current` bytes asked to be `want` (+10G, or 64G): Proxmox's
 * form of it, and the size it ends at; an error's words when it'd shrink or isn't a size. Disks only grow.
 */
export function growth(current: number, want: string): { size: string; bytes: number } | { error: string } {
	const w = want.trim();
	const rel = w.startsWith("+");
	const n = sizeBytes(w.replace(/^\+/, ""));
	if (!Number.isFinite(n) || n <= 0) return { error: `${want} isn't a size: say +100G to add, or 512G for the size it ends at (K, M, G or T).` };
	const end = rel ? current + n : n;
	if (!rel && Number.isFinite(current) && end <= current) return { error: `It's ${bytes(current)} already: a disk only grows, so say a bigger size, or +SIZE to add.` };
	return { size: w.toUpperCase().replace(/I?B$/, ""), bytes: end };
}

/** Grows a guest's disk: its task's UPID, or null where Proxmox does it at once (before 8). */
export const resizeDisk = (c: Conn, g: Guest, disk: string, size: string) => req<string | null>(c, "PUT", `${guestPath(g)}/resize`, { disk, size });

// ---- Cloud-init ----

/** A VM's cloud-init settings, from its configuration. */
export interface CloudInit {
	/** Whether it has a cloud-init drive at all. */
	drive: boolean;
	user?: string;
	password: boolean;
	keys: string[];
	ip?: string;
	dns?: string;
	search?: string;
	upgrade?: boolean;
}

export function cloudInitOf(cfg: Record<string, string | number>): CloudInit {
	const drive = Object.keys(cfg).some((k) => /^(ide|scsi|sata)\d+$/.test(k) && /cloudinit/.test(String(cfg[k])));
	let raw = cfg.sshkeys === undefined ? "" : String(cfg.sshkeys);
	try {
		raw = decodeURIComponent(raw);
	} catch {
		// Not encoded: as it is.
	}
	return {
		drive,
		user: cfg.ciuser === undefined ? undefined : String(cfg.ciuser),
		password: cfg.cipassword !== undefined && String(cfg.cipassword) !== "",
		keys: raw.split("\n").map((k) => k.trim()).filter(Boolean),
		ip: cfg.ipconfig0 === undefined ? undefined : String(cfg.ipconfig0),
		dns: cfg.nameserver === undefined ? undefined : String(cfg.nameserver),
		search: cfg.searchdomain === undefined ? undefined : String(cfg.searchdomain),
		upgrade: cfg.ciupgrade === undefined ? undefined : String(cfg.ciupgrade) === "1",
	};
}

/** Whether a line is an SSH public key Proxmox would take. */
export const sshKeyOk = (k: string) => /^(ssh-(ed25519|rsa|dss)|ecdsa-sha2-nistp(256|384|521)|sk-(ssh-ed25519|ecdsa-sha2-nistp256)@openssh\.com) [A-Za-z0-9+/=]+( .*)?$/.test(k.trim());

/** What to change of a VM's cloud-init. keys are the whole list it ends with. */
export interface CloudInitChanges {
	user?: string;
	password?: string;
	keys?: string[];
	ip?: string;
	dns?: string;
	search?: string;
	upgrade?: boolean;
}

/**
 * Changes a VM's cloud-init. Proxmox wants sshkeys URL-encoded inside the form (each space %20, not +),
 * so it's encoded once here and again by the form.
 */
export function setCloudInit(c: Conn, g: Guest, ch: CloudInitChanges) {
	const form: Form = {
		ciuser: ch.user,
		cipassword: ch.password,
		ipconfig0: ch.ip,
		nameserver: ch.dns,
		searchdomain: ch.search,
		ciupgrade: ch.upgrade,
	};
	const del: string[] = [];
	if (ch.keys) {
		if (ch.keys.length) form.sshkeys = encodeURIComponent(ch.keys.join("\n"));
		else del.push("sshkeys");
	}
	// One given empty goes back to the image's own.
	for (const k of ["ciuser", "ipconfig0", "nameserver", "searchdomain"]) {
		if (form[k] === "") {
			form[k] = undefined;
			del.push(k);
		}
	}
	if (del.length) form.delete = del.join(",");
	return req<null>(c, "PUT", `${guestPath(g)}/config`, form);
}

/** A configuration as it is once changes are made to its cloud-init: to show what it has now. */
export function withCloudInit(cfg: Record<string, string | number>, ch: CloudInitChanges): Record<string, string | number> {
	const out = { ...cfg };
	if (ch.user !== undefined) out.ciuser = ch.user;
	if (ch.password !== undefined) out.cipassword = "**********";
	if (ch.keys) out.sshkeys = encodeURIComponent(ch.keys.join("\n"));
	if (ch.ip !== undefined) out.ipconfig0 = ch.ip;
	if (ch.dns !== undefined) out.nameserver = ch.dns;
	if (ch.search !== undefined) out.searchdomain = ch.search;
	if (ch.upgrade !== undefined) out.ciupgrade = ch.upgrade ? 1 : 0;
	return out;
}

/** Rebuilds a VM's cloud-init drive from its settings now (Proxmox 7.2 on), rather than at its next start. */
export const regenerateCloudInit = (c: Conn, g: Guest) => req<null>(c, "PUT", `${guestPath(g)}/cloudinit`, {});

// ---- Networks' MAC addresses ----

/** Each network of a VM or container, with its MAC address: how to find one on the LAN without its guest agent. */
export function macs(type: GuestType, cfg: Record<string, string | number>): { key: string; mac: string; bridge: string }[] {
	return Object.keys(cfg)
		.filter((k) => /^net\d+$/.test(k))
		.sort(diskOrder)
		.map((key) => {
			const { head, opts } = parseOpts(String(cfg[key]));
			const mac = type === "qemu" ? (head.split("=")[1] ?? "") : (opts.hwaddr ?? "");
			return { key, mac: mac.toLowerCase(), bridge: opts.bridge ?? "" };
		})
		.filter((n) => n.mac);
}

/** The storage a container's root disk is on, from its configuration (local-lvm:vm-101-disk-0,size=8G). */
export const rootStorage = (cfg: Record<string, string | number> | undefined) => (cfg?.rootfs ? String(cfg.rootfs).split(":")[0] : undefined);

/** A backup's name, in words: when it was taken. */
export const backupWhen = (b: Backup) => (b.ctime ? new Date(b.ctime * 1000).toLocaleString() : b.volid.split("/").pop() ?? b.volid);

/** Whether a tag is one Proxmox takes: letters, digits and - _ + . */
export const tagOk = (t: string) => /^[a-z0-9_][a-z0-9_\-+.]*$/i.test(t);

// ---- A node's disks ----

/** A disk of a node, as Proxmox lists it. */
export interface Disk {
	devpath: string;
	model?: string;
	serial?: string;
	vendor?: string;
	size?: number;
	/** ssd, hdd, nvme, usb, unknown. */
	type?: string;
	/** What SMART says: PASSED, OK, FAILED, UNKNOWN. */
	health?: string;
	/** An SSD's life left, in percent; N/A for none. */
	wearout?: number | string;
	/** What's on it: LVM, ZFS, partitions, mounted… */
	used?: string;
	rpm?: number;
}

export interface Smart {
	health?: string;
	/** ata: attributes; text: NVMe's and the like, as smartctl prints it. */
	type?: string;
	attributes?: { id?: string | number; name: string; value?: string | number; worst?: string | number; threshold?: string | number; raw?: string; fail?: string }[];
	text?: string;
}

export const disks = (c: Conn, node: string) => req<Disk[]>(c, "GET", `/nodes/${enc(node)}/disks/list`);
export const smart = (c: Conn, node: string, disk: string) => req<Smart>(c, "GET", `/nodes/${enc(node)}/disks/smart?disk=${enc(disk)}`);

/** A disk's state, as a badge says it: failing SMART, worn, or well. */
export function diskState(d: Disk): { label: string; tone: Tone; bad: boolean } {
	const h = (d.health ?? "").toUpperCase();
	if (h && h !== "PASSED" && h !== "OK" && h !== "UNKNOWN") return { label: "Failing", tone: "red", bad: true };
	const left = typeof d.wearout === "number" ? d.wearout : Number.NaN;
	if (left <= 10) return { label: `${100 - left}% worn`, tone: "red", bad: true };
	if (left <= 25) return { label: `${100 - left}% worn`, tone: "amber", bad: false };
	if (h === "UNKNOWN" || !h) return { label: "Not known", tone: "muted", bad: false };
	return { label: "Healthy", tone: "green", bad: false };
}

// ---- New guests ----

/** What a storage holds of one kind: a container's templates (vztmpl), ISO images (iso). */
export interface Volume {
	volid: string;
	size?: number;
	format?: string;
}

export const storageContent = (c: Conn, node: string, storage: string, content: "vztmpl" | "iso") => req<Volume[]>(c, "GET", `/nodes/${enc(node)}/storage/${enc(storage)}/content?content=${content}`);

/** A node's bridges, which a new guest's network joins. */
export const bridges = async (c: Conn, node: string) => (await req<{ iface: string; active?: number; type?: string }[]>(c, "GET", `/nodes/${enc(node)}/network?type=any_bridge`)).map((b) => b.iface).sort();

/** The volume's file name, for a list: debian-12-standard_12.7-1_amd64.tar.zst. */
export const volumeName = (volid: string) => volid.replace(/^[^:]*:(?:[^/]*\/)?/, "");

export interface NewContainer {
	vmid: number;
	hostname: string;
	template: string;
	password?: string;
	sshKeys?: string;
	cores: number;
	/** MiB. */
	memory: number;
	storage: string;
	/** GiB. */
	disk: number;
	bridge: string;
	start: boolean;
}

/** Makes a container: unprivileged, nesting on (as Proxmox's own wizard does), its network by DHCP. */
export const createContainer = (c: Conn, node: string, n: NewContainer) =>
	req<string>(c, "POST", `/nodes/${enc(node)}/lxc`, {
		vmid: n.vmid,
		hostname: n.hostname,
		ostemplate: n.template,
		password: n.password || undefined,
		"ssh-public-keys": n.sshKeys?.trim() || undefined,
		cores: n.cores,
		memory: n.memory,
		swap: 512,
		rootfs: `${n.storage}:${n.disk}`,
		net0: `name=eth0,bridge=${n.bridge},ip=dhcp,ip6=auto,firewall=1`,
		unprivileged: 1,
		features: "nesting=1",
		start: n.start ? 1 : undefined,
	});

export interface NewVm {
	vmid: number;
	name: string;
	/** An ISO's volume ID, or "" for none. */
	iso: string;
	ostype: "l26" | "win11" | "win10" | "other";
	cores: number;
	/** MiB. */
	memory: number;
	storage: string;
	/** GiB. */
	disk: number;
	bridge: string;
	start: boolean;
	/** Windows' VirtIO drivers' ISO (virtio-win), in a second CD/DVD drive, or "" for none. */
	drivers?: string;
}

/** Whether a VM's system is Windows, which boots by UEFI and wants VirtIO's drivers from an ISO. */
export const windows = (ostype: string) => /^win/.test(ostype);

/** The system an ISO's file name says it installs: Windows 10 or 11, else undefined. */
export function isoSystem(volid: string): NewVm["ostype"] | undefined {
	const n = volumeName(volid).toLowerCase();
	if (/virtio/.test(n) || !/(^|[^a-z])win(dows)?([^a-z]|$)|windows/.test(n)) return undefined;
	return /win(dows)?[ _.-]?10|w10/.test(n) ? "win10" : "win11";
}

/**
 * Makes a VM as Proxmox's wizard would by default: VirtIO SCSI, its disk with an I/O thread, a VirtIO network, the guest agent on.
 * Windows as the wizard makes it too: UEFI (OVMF) on q35 with an EFI disk, and a TPM for Windows 11, which its setup refuses to install without.
 */
export function createVm(c: Conn, node: string, n: NewVm) {
	const win = windows(n.ostype);
	return req<string>(c, "POST", `/nodes/${enc(node)}/qemu`, {
		vmid: n.vmid,
		name: n.name,
		ostype: n.ostype,
		cores: n.cores,
		sockets: 1,
		memory: n.memory,
		cpu: "x86-64-v2-AES",
		scsihw: "virtio-scsi-single",
		scsi0: `${n.storage}:${n.disk},iothread=1`,
		ide2: n.iso ? `${n.iso},media=cdrom` : "none,media=cdrom",
		ide0: win && n.drivers ? `${n.drivers},media=cdrom` : undefined,
		bios: win ? "ovmf" : undefined,
		machine: win ? "q35" : undefined,
		efidisk0: win ? `${n.storage}:1,efitype=4m,pre-enrolled-keys=1` : undefined,
		tpmstate0: n.ostype === "win11" ? `${n.storage}:1,version=v2.0` : undefined,
		net0: `virtio,bridge=${n.bridge},firewall=1`,
		boot: "order=scsi0;ide2;net0",
		agent: 1,
		start: n.start ? 1 : undefined,
	});
}

// ---- Firewall ----

/** Where a firewall's rules are: the datacenter's, or a guest's. */
export type FirewallOf = { kind: "cluster" } | { kind: "guest"; g: Guest };

// ---- PCI passthrough ----

/** A node's PCI device, as Proxmox lists them (bridges and memory controllers left out). */
export interface PciDevice {
	id: string;
	class: string;
	vendor: string;
	device: string;
	vendor_name?: string;
	device_name?: string;
	subsystem_vendor?: string;
	subsystem_device?: string;
	iommugroup: number;
}

/** A PCI resource mapping: a name for a device on each node, which a token may pass through where it may not pass a raw one. */
export interface PciMapping {
	id: string;
	description?: string;
	map: string[];
}

export const hostPci = (c: Conn, node: string) => req<PciDevice[]>(c, "GET", `/nodes/${enc(node)}/hardware/pci`);
export const pciMappings = (c: Conn) => req<PciMapping[]>(c, "GET", "/cluster/mapping/pci");

/** A PCI address as Proxmox writes it (0000:c4:00.0) from one given short (c4:00.0); "" when it isn't one. */
export function pciAddress(s: string): string {
	const m = /^(?:([0-9a-f]{4}):)?([0-9a-f]{2}):([0-9a-f]{2})(?:\.([0-7]))?$/i.exec(s.trim());
	return m ? `${m[1] ?? "0000"}:${m[2]}:${m[3]}${m[4] !== undefined ? `.${m[4]}` : ""}`.toLowerCase() : "";
}

const hex = (s: string | undefined) => (s ?? "").replace(/^0x/i, "").toLowerCase();

/** The name of the mapping that is a node's device at a path, if one is. */
export function mappingFor(maps: PciMapping[], node: string, path: string): string | undefined {
	return maps.find((m) => (m.map ?? []).some((e) => {
		const o = parseOpts(e).opts;
		return o.node === node && o.path?.toLowerCase() === path;
	}))?.id;
}

/** A mapping's name made from a device's: radeon-610m, from "Raphael [Radeon 610M]"; Proxmox wants a letter first. */
export function mappingName(d: PciDevice | undefined, path: string): string {
	const words = (d?.device_name ?? "").replace(/.*\[(.+)\].*/, "$1");
	const slug = words.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 32);
	return /^[a-z]/.test(slug) ? slug : `pci-${path.replace(/[:.]/g, "-")}`;
}

/** Makes a mapping of a node's device: a token with Mapping.Modify may, where only root@pam may pass a raw one through. */
export function addPciMapping(c: Conn, name: string, node: string, path: string, d: PciDevice | undefined) {
	const entry = [`node=${node}`, `path=${path}`, d ? `id=${hex(d.vendor)}:${hex(d.device)}` : "", d?.subsystem_vendor && d.subsystem_device ? `subsystem-id=${hex(d.subsystem_vendor)}:${hex(d.subsystem_device)}` : "", d ? `iommugroup=${d.iommugroup}` : ""].filter(Boolean).join(",");
	return req<null>(c, "POST", "/cluster/mapping/pci", { id: name, map: [entry], description: d?.device_name ? `${d.vendor_name ?? ""} ${d.device_name}`.trim().slice(0, 200) : undefined });
}

/** A VM's passed-through devices: each slot (hostpci0…), with its mapping or raw path. */
export function pciSlots(cfg: Record<string, string | number>): { key: string; mapping?: string; path?: string; value: string }[] {
	return Object.keys(cfg)
		.filter((k) => /^hostpci\d+$/.test(k))
		.sort(diskOrder)
		.map((key) => {
			const { head, opts } = parseOpts(String(cfg[key]));
			const raw = opts.host ?? (head.includes("=") ? "" : head);
			return { key, mapping: opts.mapping, path: raw ? pciAddress(raw.split(";")[0]!) || raw : undefined, value: String(cfg[key]) };
		});
}

/** The first free hostpci slot of a VM (Proxmox has 16). */
export function freePciSlot(cfg: Record<string, string | number>): string | undefined {
	for (let i = 0; i < 16; i++) if (cfg[`hostpci${i}`] === undefined) return `hostpci${i}`;
	return undefined;
}

/** Passes a mapped device through to a VM, in a slot; pcie needs the q35 machine. x-vga makes it the primary GPU. */
export const setPci = (c: Conn, g: Guest, slot: string, mapping: string, o: { pcie?: boolean; primary?: boolean }) =>
	req<null>(c, "PUT", `${guestPath(g)}/config`, { [slot]: [`mapping=${mapping}`, o.pcie ? "pcie=1" : "", o.primary ? "x-vga=1" : ""].filter(Boolean).join(",") });

export const removePci = (c: Conn, g: Guest, slot: string) => req<null>(c, "PUT", `${guestPath(g)}/config`, { delete: slot });

/** Sets a VM's machine type (q35, i440fx, or a versioned one): pending until it's stopped and started. */
export const setMachine = (c: Conn, g: Guest, machine: string) =>
	req<null>(c, "PUT", `${guestPath(g)}/config`, machine === "i440fx" ? { delete: "machine" } : { machine });

/** Whether a VM's machine is q35, which PCI-Express passthrough needs. */
export const isQ35 = (cfg: Record<string, string | number>) => /q35/.test(String(cfg.machine ?? ""));

export interface FirewallRule {
	pos: number;
	type: "in" | "out" | "group" | string;
	action: string;
	enable?: number;
	macro?: string;
	proto?: string;
	dport?: string;
	sport?: string;
	source?: string;
	dest?: string;
	iface?: string;
	comment?: string;
	/** The rules' digest as this was read: a change sent with it is refused once they've changed since, as positions move. */
	digest?: string;
}

export interface FirewallOptions {
	enable?: number;
	policy_in?: string;
	policy_out?: string;
}

const fwBase = (of: FirewallOf) => (of.kind === "cluster" ? "/cluster/firewall" : `${guestPath(of.g)}/firewall`);
export const firewallRules = (c: Conn, of: FirewallOf) => req<FirewallRule[]>(c, "GET", `${fwBase(of)}/rules`);
export const firewallOptions = (c: Conn, of: FirewallOf) => req<FirewallOptions>(c, "GET", `${fwBase(of)}/options`);
export const setFirewall = (c: Conn, of: FirewallOf, enable: boolean) => req<null>(c, "PUT", `${fwBase(of)}/options`, { enable: enable ? 1 : 0 });
/** Turns a rule on or off, by its position: refused where the rules changed since it was read (its digest). */
export const setRule = (c: Conn, of: FirewallOf, r: Pick<FirewallRule, "pos" | "digest">, enable: boolean) => req<null>(c, "PUT", `${fwBase(of)}/rules/${r.pos}`, { enable: enable ? 1 : 0, digest: r.digest });
/** Deletes a rule, by its position: refused where the rules changed since it was read (its digest), so it's never the one moved into its place. */
export const deleteRule = (c: Conn, of: FirewallOf, r: Pick<FirewallRule, "pos" | "digest">) => req<null>(c, "DELETE", `${fwBase(of)}/rules/${r.pos}${r.digest ? `?digest=${enc(r.digest)}` : ""}`);
export const addRule = (c: Conn, of: FirewallOf, r: { type: "in" | "out"; action: "ACCEPT" | "DROP" | "REJECT"; proto?: string; dport?: string; source?: string; comment?: string }) =>
	req<null>(c, "POST", `${fwBase(of)}/rules`, { type: r.type, action: r.action, enable: 1, proto: r.proto || undefined, dport: r.dport || undefined, source: r.source || undefined, comment: r.comment || undefined });

/** A rule in a line: "In ACCEPT tcp 22 from 10.0.0.0/8". */
export function ruleText(r: FirewallRule): string {
	const what = r.macro ? r.macro : [r.proto, r.dport ? `port ${r.dport}` : ""].filter(Boolean).join(" ") || "any";
	return [r.type === "group" ? `Group ${r.action}` : `${r.type === "in" ? "In" : "Out"} ${r.action}`, r.type === "group" ? "" : what, r.source ? `from ${r.source}` : "", r.dest ? `to ${r.dest}` : "", r.iface ? `on ${r.iface}` : ""].filter(Boolean).join(" ");
}

/** A port or range Proxmox takes: 22, 8000:8080, 80,443. */
export const portsOk = (p: string) => !p.trim() || /^\d{1,5}(:\d{1,5})?(,\d{1,5}(:\d{1,5})?)*$/.test(p.trim());

// ---- High availability ----

export interface HaStatus {
	id: string;
	type: "quorum" | "master" | "lrm" | "service" | string;
	status?: string;
	node?: string;
	sid?: string;
	state?: string;
	quorate?: number;
}

export interface HaResource {
	sid: string;
	state?: string;
	group?: string;
	max_restart?: number;
	max_relocate?: number;
	comment?: string;
}

export const haStatus = (c: Conn) => req<HaStatus[]>(c, "GET", "/cluster/ha/status/current");
export const haResources = (c: Conn) => req<HaResource[]>(c, "GET", "/cluster/ha/resources");
export const haSid = (g: { type: GuestType; vmid: number }) => `${g.type === "qemu" ? "vm" : "ct"}:${g.vmid}`;
export const haAdd = (c: Conn, g: Guest) => req<null>(c, "POST", "/cluster/ha/resources", { sid: haSid(g), state: "started" });
export const haRemove = (c: Conn, g: Guest) => req<null>(c, "DELETE", `/cluster/ha/resources/${enc(haSid(g))}`);
/** A managed guest's state as HA keeps it: started, stopped, disabled, ignored. */
export const haSet = (c: Conn, g: Guest, state: "started" | "stopped" | "disabled" | "ignored") => req<null>(c, "PUT", `/cluster/ha/resources/${enc(haSid(g))}`, { state });

// ---- Ceph ----

export interface CephStatus {
	health?: { status?: string; checks?: Record<string, { severity?: string; summary?: { message?: string } }> };
	pgmap?: { bytes_used?: number; bytes_total?: number; bytes_avail?: number; read_bytes_sec?: number; write_bytes_sec?: number; num_pgs?: number };
	osdmap?: { num_osds?: number; num_up_osds?: number; num_in_osds?: number; osdmap?: { num_osds?: number; num_up_osds?: number; num_in_osds?: number } };
	monmap?: { mons?: { name: string }[] };
	quorum_names?: string[];
}

export interface CephPool {
	pool_name: string;
	size?: number;
	min_size?: number;
	pg_num?: number;
	bytes_used?: number;
	percent_used?: number;
}

export const cephStatus = (c: Conn) => req<CephStatus>(c, "GET", "/cluster/ceph/status");
export const cephPools = (c: Conn, node: string) => req<CephPool[]>(c, "GET", `/nodes/${enc(node)}/ceph/pool`);

/** OSDs, up and in, whichever way the Ceph version nests them. */
export function osds(s: CephStatus): { total: number; up: number; in: number } {
	const m = s.osdmap?.osdmap ?? s.osdmap ?? {};
	return { total: m.num_osds ?? 0, up: m.num_up_osds ?? 0, in: m.num_in_osds ?? 0 };
}

/** HEALTH_OK, HEALTH_WARN, HEALTH_ERR as a word and a tone. */
export function cephHealth(s: CephStatus | undefined): { label: string; tone: Tone } {
	const h = s?.health?.status ?? "";
	return h === "HEALTH_OK" ? { label: "Healthy", tone: "green" } : h === "HEALTH_WARN" ? { label: "Warning", tone: "amber" } : h === "HEALTH_ERR" ? { label: "Error", tone: "red" } : { label: h || "Unknown", tone: "muted" };
}

/** Whether Proxmox said Ceph isn't set up here (not an error to show: Ceph's view just isn't there). */
export const noCeph = (e: unknown) => e instanceof PveError && (e.status === 501 || ((e.status === 500 || e.status === 595) && /ceph|not installed|no such file|rados|binary not installed|not initialized|got timeout/i.test(e.message)));
