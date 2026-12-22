// What the plugin knows of Proxmox, read as the page needs it and kept
// current while it shows: the cluster's resources, its status, the recent
// tasks, and what's read of a guest or a node opened. The tasks started
// here are watched until they end, with a toast as each does.
import { ui } from "swarm";
import { openConsole, openScreen, type ConsoleOf, type OpenConsole } from "./console";
import { driveTemps, readSensors, sampleOf, tempRows, type DriveTemp, type Sensor, type SensorSource } from "./temps";
import { keepSample } from "./watch";
import { exporterSensors, nodeAddress } from "./exporter";
import { connOf, current, servers } from "./servers";
import * as api from "./pve";
import type { Address, Backup, BackupMode, ClusterStatus, Conn, Guest, GuestStatus, NodeStatus, NodeStorage, Point, Power, Resource, Snapshot, Task, Volume } from "./pve";

export const PAGE = "proxmox";
/** How old the resources are read again, while the page shows. */
export const STALE = 10_000;

/** The current server's Conn, or null with none. */
export function conn(): Conn | null {
	const s = current();
	return s ? connOf(s) : null;
}

export const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

export type Timeframe = "hour" | "day" | "week";

/** A form open over a guest's tabs: what it asks, as typed. */
export type GuestForm =
	| { kind: "backup"; storage: string; mode: BackupMode }
	| { kind: "clone"; newid: string; name: string; full: boolean; target: string }
	| { kind: "migrate"; target: string }
	/** Filled from its configuration once that's read: what it starts with is what Save compares against. Memory in GiB. */
	| { kind: "edit"; filled: boolean; name: string; cores: number; memory: number; onboot: boolean; tags: string }
	| { kind: "restore"; volid: string; asNew: boolean; newid: string };

/**
 * What a window has of a guest opened: what the user does there, which
 * another window (a phone beside a desktop) has its own of.
 */
export interface GuestPane {
	tab: "summary" | "console" | "hardware" | "snapshots" | "backups" | "tasks";
	/** What its graphs are over. */
	timeframe: Timeframe;
	/** The action it began, under way: its name. */
	busy: string;
	actErr: string;
	snapForm?: { name: string; description: string; vmstate: boolean };
	form?: GuestForm;
	/** Where a guest a form made opens (a clone, a restore as new): the page says, as it renders. */
	go?: (id: string) => void;
}

/**
 * What's read of a guest opened, which every window shows; and, through
 * it, the pane of the window acting now (windowFields).
 */
export interface OpenedGuest extends GuestPane {
	status?: GuestStatus;
	config?: Record<string, string | number>;
	configErr: string;
	/** Its graphs, over each timeframe a window showed them over. */
	rrd: Partial<Record<Timeframe, Point[]>>;
	addrs?: Address[];
	snaps?: Snapshot[];
	snapsErr: string;
	at: number;
	backups?: Backup[];
	backupsErr: string;
}

/** What a window has of a node opened, as GuestPane. */
export interface NodePane {
	tab: "summary" | "shell" | "guests" | "disks" | "syslog";
	/** The disk whose SMART shows. */
	openDisk: string;
	timeframe: Timeframe;
	/** Whether each sensor's tile shows under the temperatures' graph. */
	allTemps?: boolean;
	busy: string;
	actErr: string;
}

/** What's read of a node opened, as OpenedGuest. */
export interface OpenedNode extends NodePane {
	disks?: api.Disk[];
	disksErr: string;
	/** Each disk's SMART, as read, or why it couldn't be. */
	smart: Map<string, api.Smart | string>;
	status?: NodeStatus;
	statusErr: string;
	rrd: Partial<Record<Timeframe, Point[]>>;
	syslog?: string;
	syslogErr: string;
	/** Its temperatures, as last read: its sensors (or why not) and each disk's. */
	temps?: { sensors?: Sensor[]; source?: SensorSource; sensorsErr: string; disks: { devpath: string; model?: string; type?: string; c?: number }[]; at: number };
	tempsReading: boolean;
	at: number;
}

export const state = {
	list: undefined as Resource[] | undefined,
	cluster: [] as ClusterStatus[],
	version: "",
	err: "",
	/** Why the certificate stopped the last read: the one Proxmox showed, for Settings to offer. */
	certificate: "",
	/** The current server's ticket lapsed and Proxmox wants a TOTP code to sign in again. */
	needsCode: false,
	reading: false,
	at: 0,
	tasks: undefined as Task[] | undefined,
	tasksErr: "",
	tasksAt: 0,
	guests: new Map<string, OpenedGuest>(),
	nodes: new Map<string, OpenedNode>(),
	/** Tasks started here, until they end: what they do, in words. */
	started: new Map<string, string>(),
	/** Every guest's backups, for the Backups view. */
	backups: undefined as Backup[] | undefined,
	backupsErr: "",
	backupsAt: 0,
	backupsReading: false,
	/** Each node's storages that take backups, as the Back up form offers them. */
	backupStores: new Map<string, NodeStorage[]>(),
	/** Why a node's couldn't be read, while none of its are known. */
	backupStoresErr: new Map<string, string>(),
	/** What each node offers a new guest, as last read: the New form opens with it, and reads it anew behind. */
	offers: new Map<string, Offer>(),
	/** Why a node's couldn't be read, while none is known. */
	offersErr: new Map<string, string>(),
	/** Disks of the online nodes that are failing or worn out, read every ten minutes, for the overview. */
	badDisks: [] as { node: string; devpath: string; label: string }[],
	/** Each online node's drives' temperatures, read with them, for the overview: its rows' hottest, and what runs hot. */
	driveTemps: new Map<string, DriveTemp[]>(),
	/** Each online node's sensors, where its node exporter answers: the overview's hottest considers its CPU too. */
	nodeSensors: new Map<string, Sensor[]>(),
	disksAt: 0,
	/** When the page last drew: it's kept current while it shows. */
	shownAt: 0,
	/** High availability: each part's state (quorum, the manager, each node's, each guest's) and the guests it manages. */
	ha: { status: undefined as api.HaStatus[] | undefined, resources: undefined as api.HaResource[] | undefined, err: "", at: 0 },
	/** Ceph's state and pools; none, where Proxmox says it isn't set up. */
	ceph: { status: undefined as api.CephStatus | undefined, pools: undefined as api.CephPool[] | undefined, err: "", none: false, at: 0 },
	/** Firewalls read: the datacenter's ("cluster") and each guest's (its id). */
	fw: new Map<string, FirewallState>(),
};

/** A firewall as read, and what's under way on it. */
export interface FirewallState {
	options?: api.FirewallOptions;
	rules?: api.FirewallRule[];
	err: string;
	busy: string;
	at: number;
}

/**
 * What the user does in the page, each window its own (window: a phone's
 * and a desktop's renders and handlers each read theirs, so a dialog or a
 * tab opened on one isn't on the other): the search, the log of the task
 * it opened, and what it has of each guest, node and storage opened. What
 * a render fills in (a pane), it fills in place: a render for no window,
 * before Swarm renders the page for each, then fills in no window's.
 */
export const looking = ui.store(
	{
		search: "",
		/** A task's log opened, in the Tasks view: its UPID and lines. */
		taskLog: { upid: "", text: "", err: "" },
		guests: new Map<string, GuestPane>(),
		nodes: new Map<string, NodePane>(),
		stores: new Map<string, StorePane>(),
	},
	{ window: true, shallow: true },
);

/** What a window has of a storage opened: why the action it began couldn't, and the volume it looks into before asking about it. */
export interface StorePane {
	actErr: string;
	checking: string;
}

/** Runs fn for every window, as the plugin's own doing: on a Swarm from before there's one copy, and fn runs as it is. */
export const everyWindow = <T>(fn: () => T): T => (typeof ui.forEveryWindow === "function" ? ui.forEveryWindow(fn) : fn());

/**
 * Gives o a pane's fields, which are each window's own: read and set,
 * they're the pane of the window acting now (a render's, a handler's and
 * what it awaits), by key in panes(), made from blank as first asked for.
 */
export function windowFields<P extends object>(o: object, panes: () => Map<string, P>, key: string, blank: () => P) {
	const pane = () => {
		const m = panes();
		let p = m.get(key);
		if (!p) m.set(key, (p = blank()));
		return p;
	};
	for (const k of Object.keys(blank()) as (keyof P)[]) Object.defineProperty(o, k, { get: () => pane()[k], set: (v: P[keyof P]) => void (pane()[k] = v), enumerable: true });
}

export const guests = (): Guest[] => (state.list ?? []).filter(api.isGuest);
export const nodes = () => (state.list ?? []).filter((r) => r.type === "node").sort((a, b) => (a.node ?? "").localeCompare(b.node ?? "", undefined, { numeric: true }));
export const storages = () => (state.list ?? []).filter((r) => r.type === "storage");
export const guestById = (id: string) => guests().find((g) => g.id === id);
export const nodeByName = (n: string) => nodes().find((r) => r.node === n);
export const clusterName = () => state.cluster.find((c) => c.type === "cluster")?.name ?? "";

/**
 * Counts the servers shown, as forget() lets one go: a read begun on one that's done once another shows keeps nothing,
 * or the list would be the last server's guests while what's done on them goes to the new one (two homelabs' nodes are
 * both pve, and their vmids the same).
 */
let epoch = 0;

/** Reads the resources, the cluster's status and its version. */
export async function readList() {
	const c = conn();
	if (!c || state.reading) return;
	const mine = epoch;
	state.reading = true;
	state.at = Date.now();
	try {
		const [list, cluster, v] = await Promise.all([api.resources(c), api.clusterStatus(c).catch(() => state.cluster), state.version ? Promise.resolve({ version: state.version }) : api.version(c).catch(() => ({ version: "" }))]);
		if (mine !== epoch) return;
		state.list = list;
		state.cluster = cluster;
		state.version = v.version;
		state.err = "";
		state.certificate = "";
		state.needsCode = false;
		// Whether there's Ceph, and what HA manages, once: the sidebar names their views.
		if (!state.ceph.at) void readCeph();
		if (!state.ha.at) void readHa();
	} catch (e) {
		if (mine !== epoch) return;
		state.err = message(e);
		state.certificate = e instanceof api.PveError ? e.certificate : "";
		state.needsCode = e instanceof api.PveError && e.code === "tfa";
	}
	state.reading = false;
	syncNav();
	ui.update();
}

/** Reads what's stale as a view shows, and keeps it current while it does. */
export function fresh() {
	state.shownAt = Date.now();
	if (!conn()) return;
	if (!state.reading && (!state.list || Date.now() - state.at > STALE)) void readList();
	keepCurrent();
}

let timer: number | undefined;
let stopped = false;

/**
 * Reads again every STALE while the page has drawn lately: Proxmox has no
 * events to follow. What a window drew lately (a guest, a node, the tasks)
 * is read with it. Its own doing, for every window, whichever window's
 * render started it.
 */
function keepCurrent() {
	if (stopped || timer !== undefined) return;
	everyWindow(() => {
		timer = setTimeout(() => {
			timer = undefined;
			if (Date.now() - state.shownAt > 2 * STALE) return;
			void readList();
			const lately = drawnLately();
			for (const [id, o] of state.guests) {
				const g = guestById(id);
				const tfs = lately.get(`g\n${id}`);
				if (g && tfs) void readGuest(g, o, false, tfs);
			}
			for (const [node, o] of state.nodes) {
				const tfs = lately.get(`n\n${node}`);
				if (tfs) void readNode(node, o, false, tfs);
			}
			if (lately.has("tasks")) void readTasks();
			keepCurrent();
		}, STALE);
	});
}

/**
 * What the windows drew lately, by when: a guest opened and its graphs'
 * timeframe ("g\nqemu/100\nhour"), a node ("n\npve1\nday"), the tasks
 * ("tasks"). Each window shows its own, and what any drew is kept current.
 */
const drawn = new Map<string, number>();

/** Notes that a window draws what parts say (a guest, its id and timeframe; "tasks"). */
export const draw = (...parts: string[]) => void drawn.set(parts.join("\n"), Date.now());

/** What the windows drew lately: each guest's and node's timeframes, by "g\nid" and "n\nnode", and "tasks". What none drew lately is let go. */
export function drawnLately(): Map<string, Timeframe[]> {
	const out = new Map<string, Timeframe[]>();
	for (const [k, at] of drawn) {
		if (Date.now() - at > 2 * STALE) {
			drawn.delete(k);
			continue;
		}
		const parts = k.split("\n");
		const of = parts.slice(0, 2).join("\n");
		out.set(of, [...(out.get(of) ?? []), ...(parts[2] ? [parts[2] as Timeframe] : [])]);
	}
	return out;
}

export function stopAll() {
	stopped = true;
	if (timer !== undefined) clearTimeout(timer);
	timer = undefined;
}

export async function readTasks() {
	const c = conn();
	if (!c) return;
	const mine = epoch;
	state.tasksAt = Date.now();
	try {
		const ts = (await api.tasks(c)).sort((a, b) => b.starttime - a.starttime);
		if (mine !== epoch) return;
		state.tasks = ts;
		state.tasksErr = "";
	} catch (e) {
		if (mine !== epoch) return;
		state.tasksErr = message(e);
	}
	ui.update();
}

/** Reads a task's log, into the window's (looking). */
export async function readTaskLog(upid: string) {
	const c = conn();
	if (!c) return;
	looking.taskLog = { upid, text: "", err: "" };
	ui.update();
	try {
		const lines = await api.taskLog(c, upid);
		if (looking.taskLog.upid === upid) looking.taskLog.text = lines.map((l) => l.t).join("\n");
	} catch (e) {
		if (looking.taskLog.upid === upid) looking.taskLog.err = message(e);
	}
	ui.update();
}

// ---- A guest opened ----

export function openedGuest(g: Guest): OpenedGuest {
	let o = state.guests.get(g.id);
	if (!o) {
		o = { configErr: "", rrd: {}, snapsErr: "", backupsErr: "", at: 0 } as OpenedGuest;
		windowFields<GuestPane>(o, () => looking.guests, g.id, () => ({ tab: "summary", timeframe: "hour", busy: "", actErr: "", snapForm: undefined, form: undefined, go: undefined }));
		state.guests.set(g.id, o);
	}
	return o;
}

/** Reads a guest's status, its configuration and its graphs, over the window's timeframe or those given; its addresses as it runs. */
export async function readGuest(g: Guest, o: OpenedGuest, all = true, tfs = [o.timeframe]) {
	const c = conn();
	if (!c) return;
	o.at = Date.now();
	const jobs: Promise<unknown>[] = [
		api.guestStatus(c, g).then((s) => void (o.status = s)).catch(() => undefined),
		...tfs.map((tf) =>
			api.guestRrd(c, g, tf).then(
				(r) => void (o.rrd[tf] = r),
				// None to draw: "No data yet", not a spinner for ever.
				() => void (o.rrd[tf] = []),
			),
		),
	];
	if (all || !o.config)
		jobs.push(
			api.guestConfig(c, g).then((cfg) => {
				o.config = cfg;
				o.configErr = "";
			}).catch((e) => void (o.configErr = message(e))),
		);
	if (g.status === "running" && (all || !o.addrs)) jobs.push(api.addresses(c, g).then((a) => void (o.addrs = a)).catch(() => void (o.addrs ??= [])));
	await Promise.all(jobs);
	ui.update();
}

export async function readSnapshots(g: Guest, o: OpenedGuest) {
	const c = conn();
	if (!c) return;
	try {
		o.snaps = (await api.snapshots(c, g)).filter((s) => s.name !== "current").sort((a, b) => (b.snaptime ?? 0) - (a.snaptime ?? 0));
		o.snapsErr = "";
	} catch (e) {
		o.snapsErr = message(e);
	}
	ui.update();
}

const powerWords: Record<Power, [string, string]> = {
	start: ["Starting", "started"],
	stop: ["Stopping", "stopped"],
	shutdown: ["Shutting down", "shut down"],
	reboot: ["Rebooting", "rebooted"],
	suspend: ["Pausing", "paused"],
	resume: ["Resuming", "resumed"],
	reset: ["Resetting", "reset"],
};

/**
 * Runs an action on a guest that starts a task, follows it to its end,
 * and reads again what it changed: busy names it while it runs; onOk
 * runs as it ends well (a form closes, the page goes to what it made),
 * then done is the toast, last, so that what comes after it starts from
 * where the action left the page.
 */
export async function act(g: Guest, o: OpenedGuest, busy: string, start: (c: Conn) => Promise<string | null>, done: string, after?: () => Promise<unknown>, onOk?: () => void) {
	const c = conn();
	if (!c || o.busy) return false;
	o.busy = busy;
	o.actErr = "";
	ui.update();
	let ok = false;
	try {
		const upid = await start(c);
		if (upid) await follow(c, upid, busy);
		ok = true;
	} catch (e) {
		o.actErr = message(e);
	}
	o.busy = "";
	await readList();
	await Promise.all([readGuest(g, o, false), after?.()]);
	if (ok) {
		onOk?.();
		ui.toast(`${done}.`);
	}
	return ok;
}

/** Runs a power action on a guest, and follows its task to its end. */
export function press(g: Guest, o: OpenedGuest, what: Power) {
	return act(g, o, what, (c) => api.power(c, g, what), `${api.guestName(g)} ${powerWords[what][1]}`);
}

/** Takes, rolls back to or deletes a snapshot, following its task. */
export async function snapAction(g: Guest, o: OpenedGuest, what: "take" | "rollback" | "delete", name: string, description = "", vmstate = false) {
	const done = what === "take" ? `Took snapshot ${name} of ${api.guestName(g)}` : what === "rollback" ? `Rolled ${api.guestName(g)} back to ${name}` : `Deleted snapshot ${name} of ${api.guestName(g)}`;
	await act(
		g,
		o,
		`${what}:${name}`,
		(c) => (what === "take" ? api.snapshot(c, g, name, description, vmstate) : what === "rollback" ? api.rollback(c, g, name) : api.deleteSnapshot(c, g, name)),
		done,
		() => readSnapshots(g, o),
		() => void (what === "take" && (o.snapForm = undefined)),
	);
}

// ---- Backups ----

/** A guest's backups, on every storage its node reaches. */
export async function readGuestBackups(g: Guest, o: OpenedGuest) {
	const c = conn();
	if (!c) return;
	try {
		o.backups = await api.backups(c, [g.node], g.vmid);
		o.backupsErr = "";
	} catch (e) {
		o.backupsErr = message(e);
	}
	ui.update();
}

/** Every guest's backups, on every storage the online nodes reach. */
export async function readAllBackups() {
	const c = conn();
	if (!c || state.backupsReading) return;
	state.backupsReading = true;
	state.backupsAt = Date.now();
	ui.update();
	try {
		state.backups = await api.backups(c, nodes().filter((n) => n.status === "online").map((n) => n.node!));
		state.backupsErr = "";
	} catch (e) {
		state.backupsErr = message(e);
	}
	state.backupsReading = false;
	ui.update();
}

/**
 * Reads once at a time what's kept by node and shown from what was read
 * last: the read lands in keep, for the server it was asked of alone,
 * and why it failed in errs only while nothing of the node is known (what
 * was read before is better than an error over it).
 */
async function readKept<T>(reading: Set<string>, keep: Map<string, T>, errs: Map<string, string>, node: string, read: (c: Conn) => Promise<T>) {
	const c = conn();
	const server = current()?.id;
	if (!c || reading.has(node)) return;
	reading.add(node);
	errs.delete(node);
	ui.update();
	try {
		const got = await read(c);
		if (current()?.id === server) keep.set(node, got);
	} catch (e) {
		if (current()?.id === server && !keep.has(node)) errs.set(node, message(e));
	} finally {
		reading.delete(node);
	}
	ui.update();
}

const readingStores = new Set<string>();
/** The storages a node backs up to: shown as last read, and read anew each time the Back up form opens. */
export const readBackupStores = (node: string) => readKept(readingStores, state.backupStores, state.backupStoresErr, node, async (c) => (await api.nodeStorages(c, node, "backup")).filter((s) => s.active !== 0));

/** What a node offers a new guest: its templates and ISOs, the storages a container's disk (rootDisks) and a VM's (imageDisks) can be on, its bridges. */
export interface Offer {
	templates: Volume[];
	isos: Volume[];
	rootDisks: NodeStorage[];
	imageDisks: NodeStorage[];
	bridges: string[];
}

const readingOffers = new Set<string>();
/**
 * Reads what a node offers a new guest, for a container and a VM at
 * once, so choosing the other reads nothing. Kept by node: the form
 * opens with what was read last, whole, while this reads it anew.
 */
export const readOffer = (node: string) =>
	readKept(readingOffers, state.offers, state.offersErr, node, async (c) => {
		const [tStores, iStores, rootDisks, imageDisks, bridges] = await Promise.all([
			api.nodeStorages(c, node, "vztmpl"),
			api.nodeStorages(c, node, "iso"),
			api.nodeStorages(c, node, "rootdir"),
			api.nodeStorages(c, node, "images"),
			api.bridges(c, node).catch(() => ["vmbr0"]),
		]);
		const on = (s: NodeStorage) => s.active !== 0;
		const content = async (stores: NodeStorage[], kind: "vztmpl" | "iso") => (await Promise.all(stores.filter(on).map((s) => api.storageContent(c, node, s.storage, kind).catch(() => [] as Volume[])))).flat().sort((a, b) => api.volumeName(a.volid).localeCompare(api.volumeName(b.volid)));
		const [templates, isos] = await Promise.all([content(tStores, "vztmpl"), content(iStores, "iso")]);
		return { templates, isos, rootDisks: rootDisks.filter(on), imageDisks: imageDisks.filter(on), bridges: bridges.length ? bridges : ["vmbr0"] };
	});

/** Follows a task started here to its end: an error that says why, when it failed. */
async function follow(c: Conn, upid: string, doing: string) {
	state.started.set(upid, doing);
	syncNav();
	ui.update();
	try {
		const exit = await api.waitTask(c, upid, undefined, TASK_POLL.every);
		if (!api.taskOk({ status: exit })) throw new Error(exit);
	} finally {
		state.started.delete(upid);
		syncNav();
		if (drawnLately().has("tasks")) void readTasks();
	}
}

/** How often a task started here is asked after: a test shortens it. */
export const TASK_POLL = { every: 1000 };

// ---- A node opened ----

export function openedNode(node: string): OpenedNode {
	let o = state.nodes.get(node);
	if (!o) {
		o = { statusErr: "", rrd: {}, syslogErr: "", disksErr: "", smart: new Map(), at: 0, tempsReading: false } as OpenedNode;
		windowFields<NodePane>(o, () => looking.nodes, node, () => ({ tab: "summary", openDisk: "", timeframe: "hour", allTemps: false, busy: "", actErr: "" }));
		state.nodes.set(node, o);
	}
	return o;
}

/** Reads a node's status and its graphs, over the window's timeframe or those given. */
export async function readNode(node: string, o: OpenedNode, _all = true, tfs = [o.timeframe]) {
	const c = conn();
	if (!c) return;
	o.at = Date.now();
	await Promise.all([
		api.nodeStatus(c, node).then((s) => {
			o.status = s;
			o.statusErr = "";
		}).catch((e) => void (o.statusErr = message(e))),
		...tfs.map((tf) =>
			api.nodeRrd(c, node, tf).then(
				(r) => void (o.rrd[tf] = r),
				() => void (o.rrd[tf] = []),
			),
		),
	]);
	ui.update();
}

export async function readDisks(node: string, o: OpenedNode) {
	const c = conn();
	if (!c) return;
	try {
		o.disks = (await api.disks(c, node)).sort((a, b) => a.devpath.localeCompare(b.devpath, undefined, { numeric: true }));
		o.disksErr = "";
	} catch (e) {
		o.disksErr = message(e);
	}
	ui.update();
}

/** Every online node's disks, for those failing or worn out. A node it may not read is left out. */
export async function readBadDisks() {
	const c = conn();
	if (!c) return;
	state.disksAt = Date.now();
	const bad: typeof state.badDisks = [];
	await Promise.all(
		nodes()
			.filter((x) => x.status === "online")
			.map(async (n) => {
				const [ds, temps, sensors] = await Promise.all([api.disks(c, n.node!).catch(() => [] as api.Disk[]), driveTemps(c, n.node!).catch(() => [] as DriveTemp[]), exporterSensors(nodeAddress(c, n.node!, state.cluster))]);
				if (sensors) state.nodeSensors.set(n.node!, sensors);
				else state.nodeSensors.delete(n.node!);
				for (const d of ds) {
					const st = api.diskState(d);
					if (st.bad) bad.push({ node: n.node!, devpath: d.devpath, label: st.label });
				}
				state.driveTemps.set(n.node!, temps);
			}),
	);
	state.badDisks = bad;
	ui.update();
}

export async function readSmart(node: string, o: OpenedNode, disk: string) {
	const c = conn();
	if (!c) return;
	try {
		o.smart.set(disk, await api.smart(c, node, disk));
	} catch (e) {
		o.smart.set(disk, message(e));
	}
	ui.update();
}

export async function readSyslog(node: string, o: OpenedNode) {
	const c = conn();
	if (!c) return;
	try {
		o.syslog = (await api.nodeSyslog(c, node, 500)).map((l) => l.t).join("\n");
		o.syslogErr = "";
	} catch (e) {
		o.syslogErr = message(e);
	}
	ui.update();
}

export async function nodePower(node: string, o: OpenedNode, command: "reboot" | "shutdown") {
	const c = conn();
	if (!c || o.busy) return;
	o.busy = command;
	o.actErr = "";
	ui.update();
	try {
		await api.nodePower(c, node, command);
		ui.toast(command === "reboot" ? `${node} is rebooting.` : `${node} is shutting down.`);
	} catch (e) {
		o.actErr = message(e);
	}
	o.busy = "";
	void readList();
}

// ---- Consoles ----

/** The consoles open, by what they're of (lxc/101, qemu/100, node/pve1), as their pages show them; the ones opening. */
export const consoles = new Map<string, OpenConsole>();
export const opening = new Set<string>();

export const consoleKey = (of: ConsoleOf) => (of.kind === "node" ? `node/${of.node}` : `${of.kind}/${of.vmid}`);

/** A guest's console open: its screen, else its terminal. */
export const consoleOf = (g: { type: string; vmid: number }) => consoles.get(`screen/${g.vmid}`) ?? consoles.get(`${g.type}/${g.vmid}`);

/** Opens a console, shown where its guest or node is; fail says why it couldn't. One a guest has open already is shown again. */
export async function startConsole(of: ConsoleOf, fail: (why: string) => void, shown?: () => void) {
	const c = conn();
	const key = consoleKey(of);
	if (!c || opening.has(key)) return;
	if (consoles.has(key)) return shown?.();
	opening.add(key);
	ui.update();
	try {
		const ended = () => {
			if (consoles.get(key) === open) consoles.delete(key);
			ui.update();
		};
		const open: OpenConsole = await (of.kind === "screen" ? openScreen(c, of, ended) : openConsole(c, of, ended));
		consoles.set(key, open);
		shown?.();
	} catch (e) {
		fail(/permission check failed|may not/i.test(message(e)) ? `${message(e)} A console needs VM.Console (Sys.Console for a node's shell).` : message(e));
	}
	opening.delete(key);
	ui.update();
}

// ---- The sidebar ----

/** The page's rows in the sidebar: the overview, the guests, each node, storage, tasks. */
export function navItems() {
	const list = guests();
	const running = list.filter((g) => g.status === "running" && !g.template).length;
	return [
		{ id: "overview", title: "Overview", icon: "house" as const, path: "" },
		{ id: "guests", title: "VMs & containers", icon: "cubes" as const, path: "guests", badge: list.length ? `${running}/${list.filter((g) => !g.template).length}` : undefined },
		{ id: "tasks", title: "Tasks", icon: "tasks" as const, path: "tasks", badge: state.started.size ? String(state.started.size) : undefined },
		{ id: "backups", title: "Backups", icon: "archive" as const, path: "backups" },
		{ id: "storage", title: "Storage", icon: "hard-drive" as const, path: "storage" },
		{ id: "firewall", title: "Firewall", icon: "shield" as const, path: "firewall" },
		// High availability where there's a cluster to fail over in, or guests it already manages.
		...(clusterName() || state.ha.resources?.length ? [{ id: "ha", title: "High availability", icon: "life-ring" as const, path: "ha", badge: haTrouble() ? "!" : undefined }] : []),
		...(state.ceph.status ? [{ id: "ceph", title: "Ceph", icon: "database" as const, path: "ceph", badge: api.cephHealth(state.ceph.status).tone === "green" ? undefined : api.cephHealth(state.ceph.status).label }] : []),
		...nodes().map((n) => ({ id: "n-" + n.node, title: n.node ?? "", icon: "server" as const, path: `n/${encodeURIComponent(n.node ?? "")}`, section: "Nodes", badge: n.status !== "online" ? "Offline" : undefined })),
		// With more than one, each server: choosing one shows it.
		...(servers().length > 1 ? servers().map((s) => ({ id: "s-" + s.id, title: s.name, icon: "house-cloud" as const, path: `server/${s.id}`, section: "Servers", badge: s.id === current()?.id ? "Shown" : undefined })) : []),
	];
}

export function syncNav() {
	try {
		// Not connected yet, the sidebar says what the page does.
		ui.navItems(PAGE, conn() ? navItems() : [{ id: "setup", title: "Connect Proxmox", icon: "plus", path: "" }]);
		ui.navBadge(PAGE, state.started.size ? { text: String(state.started.size) } : null);
	} catch {
		// The page is registered a moment later.
	}
}

export function forget() {
	epoch++;
	// What's being read is the last server's: the new one's read starts at once.
	state.reading = false;
	state.list = undefined;
	state.cluster = [];
	state.version = "";
	state.err = "";
	state.certificate = "";
	state.needsCode = false;
	state.tasks = undefined;
	state.guests.clear();
	state.nodes.clear();
	state.backups = undefined;
	state.backupStores.clear();
	state.backupStoresErr.clear();
	state.offers.clear();
	state.offersErr.clear();
	state.badDisks = [];
	state.driveTemps.clear();
	state.nodeSensors.clear();
	state.disksAt = 0;
	state.ha = { status: undefined, resources: undefined, err: "", at: 0 };
	state.ceph = { status: undefined, pools: undefined, err: "", none: false, at: 0 };
	state.fw.clear();
	state.started.clear();
	// What every window had of the last server's guests, nodes and storages.
	everyWindow(() => {
		looking.guests = new Map();
		looking.nodes = new Map();
		looking.stores = new Map();
		looking.taskLog = { upid: "", text: "", err: "" };
	});
	// Another server's consoles: closed.
	for (const c of consoles.values()) c.close();
	consoles.clear();
	syncNav();
}

// ---- High availability, Ceph, firewalls ----

/** An HA service in error, or a cluster without quorum. */
export const haTrouble = () => (state.ha.status ?? []).some((s) => (s.type === "service" && /error|fence/i.test(s.state ?? s.status ?? "")) || (s.type === "quorum" && s.quorate === 0));

export async function readHa() {
	const c = conn();
	if (!c) return;
	state.ha.at = Date.now();
	try {
		const [status, resources] = await Promise.all([api.haStatus(c), api.haResources(c)]);
		state.ha.status = status;
		state.ha.resources = resources;
		state.ha.err = "";
	} catch (e) {
		state.ha.err = message(e);
	}
	syncNav();
	ui.update();
}

/** Ceph's state, and its pools from a node online; a Proxmox without Ceph has none, quietly. */
export async function readCeph() {
	const c = conn();
	if (!c) return;
	state.ceph.at = Date.now();
	try {
		state.ceph.status = await api.cephStatus(c);
		const n = nodes().find((x) => x.status === "online");
		state.ceph.pools = n ? await api.cephPools(c, n.node!).catch(() => state.ceph.pools) : state.ceph.pools;
		state.ceph.err = "";
		state.ceph.none = false;
	} catch (e) {
		if (api.noCeph(e) || (e instanceof api.PveError && e.status === 403)) {
			state.ceph.none = true;
			state.ceph.status = undefined;
		} else state.ceph.err = message(e);
	}
	syncNav();
	ui.update();
}

export const fwKey = (of: api.FirewallOf) => (of.kind === "cluster" ? "cluster" : of.g.id);

export function firewallOf(of: api.FirewallOf): FirewallState {
	let f = state.fw.get(fwKey(of));
	if (!f) {
		f = { err: "", busy: "", at: 0 };
		state.fw.set(fwKey(of), f);
	}
	return f;
}

export async function readFirewall(of: api.FirewallOf) {
	const c = conn();
	if (!c) return;
	const f = firewallOf(of);
	f.at = Date.now();
	try {
		const [options, rules] = await Promise.all([api.firewallOptions(c, of), api.firewallRules(c, of)]);
		f.options = options;
		f.rules = rules.sort((a, b) => a.pos - b.pos);
		f.err = "";
	} catch (e) {
		f.err = message(e);
	}
	ui.update();
}

/** Changes a firewall (turns it on or off, a rule on or off, adds or deletes one), then reads it again. */
export async function fwAct(of: api.FirewallOf, busy: string, run: (c: Conn) => Promise<unknown>, done: string) {
	const c = conn();
	const f = firewallOf(of);
	if (!c || f.busy) return false;
	f.busy = busy;
	f.err = "";
	ui.update();
	let ok = false;
	try {
		await run(c);
		ok = true;
	} catch (e) {
		f.err = message(e);
	}
	f.busy = "";
	await readFirewall(of);
	if (ok) ui.toast(`${done}.`);
	return ok;
}

/** What's under way outside a guest opened: a new guest made, an HA change. Its name, while it is. */
export const busy = { what: "", err: "" };

/**
 * Runs what starts a task (or answers at once, null), follows it to its
 * end, reads the resources again, and tells how it went: true if well.
 */
export async function runTask(what: string, start: (c: Conn) => Promise<string | null>, done: string, after?: () => Promise<unknown>) {
	const c = conn();
	if (!c || busy.what) return false;
	busy.what = what;
	busy.err = "";
	ui.update();
	let ok = false;
	try {
		const upid = await start(c);
		if (upid) await follow(c, upid, what);
		ok = true;
	} catch (e) {
		busy.err = message(e);
		ui.toast(`${what} failed: ${busy.err}`);
	}
	busy.what = "";
	await readList();
	await after?.();
	if (ok) ui.toast(`${done}.`);
	ui.update();
	return ok;
}

/**
 * Reads a node's temperatures: its sensors through its shell (a Shell task
 * in Proxmox's log, so as its page opens and as asked) and each disk's
 * SMART, together.
 */
export async function readTemps(node: string, o: OpenedNode) {
	const c = conn();
	if (!c || o.tempsReading) return;
	o.tempsReading = true;
	ui.update();
	const [sensors, disks] = await Promise.all([
		readSensors(c, node, state.cluster).then((r) => ({ s: r.sensors, source: r.source, err: "" }), (e) => ({ s: undefined, source: undefined, err: message(e) })),
		driveTemps(c, node).catch(() => [] as DriveTemp[]),
	]);
	o.temps = { sensors: sensors.s, source: sensors.source, sensorsErr: sensors.err, disks, at: Date.now() };
	// Its exporter's reading is a sample of the day's graph too.
	const s = current();
	if (s && sensors.source === "exporter" && sensors.s) keepSample(s.id, node, [Date.now(), sampleOf(tempRows(sensors.s, [], undefined))]);
	o.tempsReading = false;
	ui.update();
}
