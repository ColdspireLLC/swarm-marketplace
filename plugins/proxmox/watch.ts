// Watching every server, whether the page shows or not, and telling the
// user what needs them as it happens: a backup that failed, a node gone
// offline (and back), a storage filling past its mark, a disk SMART says
// is failing, Ceph's health turning bad, a guest HA can't keep running.
// Proxmox has no events to follow: each server is asked every few minutes,
// and what was true at the last look is kept (storage), so each is told
// once as it becomes true, and nothing from before Swarm started is.
// Settings, Proxmox, Alerts turns each kind on or off.
import { storage, ui } from "swarm";
import * as api from "./pve";
import { connOf, servers } from "./servers";
import { driveName, driveTemps, hotMark, sampleOf, tempRows, withSample, type DriveTemp, type TempSample } from "./temps";
import { exporterSensors, nodeAddress } from "./exporter";

/** A node's temperatures over the last day, as the watch sampled them. */
export function tempHistory(server: string, node: string): TempSample[] {
	try {
		return storage.get<Record<string, Record<string, TempSample[]>>>("tempHistory")?.[server]?.[node] ?? [];
	} catch {
		return [];
	}
}

/** Keeps a sample of a node's temperatures, a day of them. */
export function keepSample(server: string, node: string, sample: TempSample) {
	if (!Object.keys(sample[1]).length) return;
	try {
		const all = storage.get<Record<string, Record<string, TempSample[]>>>("tempHistory") ?? {};
		all[server] = { ...(all[server] ?? {}), [node]: withSample(all[server]?.[node], sample) };
		storage.set("tempHistory", all);
	} catch {
		// Without storage, no history.
	}
}

/** How often each server is asked, and its disks: a test shortens them. */
export const WATCH = { every: 3 * 60_000, disksEvery: 30 * 60_000 };

/** What's told, as Settings has it: storage's mark is a fraction, 0 for none. */
export interface Alerts {
	backups: boolean;
	/** A drive past where it runs hot (hotMark). */
	hot: boolean;
	nodes: boolean;
	storage: number;
	disks: boolean;
	ceph: boolean;
	ha: boolean;
}

export const ALERTS_DEFAULT: Alerts = { backups: true, hot: true, nodes: true, storage: 0.9, disks: true, ceph: true, ha: true };

export function alerts(): Alerts {
	try {
		return { ...ALERTS_DEFAULT, ...(storage.get<Partial<Alerts>>("alerts") ?? {}) };
	} catch {
		return ALERTS_DEFAULT;
	}
}

export function setAlerts(a: Partial<Alerts>) {
	try {
		storage.set("alerts", { ...alerts(), ...a });
	} catch {
		// Without storage, the defaults.
	}
	ui.update();
}

/** What was true of a server at the last look: its last task's end, the nodes offline, the storages past the mark, the failing disks, Ceph's health, the HA services in error. */
interface Seen {
	tasks?: number;
	offline?: string[];
	full?: string[];
	disks?: string[];
	hot?: string[];
	disksAt?: number;
	ceph?: string;
	ha?: string[];
}

const seenHere = new Map<string, Seen>();

function seenOf(id: string): Seen | undefined {
	try {
		const kept = storage.get<Record<string, Seen>>("watchSeen")?.[id];
		if (kept) return kept;
		// What an earlier version kept: the backups' alone.
		const old = storage.get<Record<string, number>>("backupsSeen")?.[id];
		if (old !== undefined) return { tasks: old };
	} catch {
		// Without storage, for this run.
	}
	return seenHere.get(id);
}

function setSeen(id: string, s: Seen) {
	seenHere.set(id, s);
	try {
		storage.set("watchSeen", { ...(storage.get<Record<string, Seen>>("watchSeen") ?? {}), [id]: s });
	} catch {
		// Without storage, for this run only.
	}
}

const HREF = "swarm://plugin/proxmox";

/**
 * Tells the user: a notification (a toast in the window in front, the
 * system's while it's away, a push to the phones away). Swarm lets a plugin a few notifications at once and one a minute
 * after, so what one look finds is told together past three: the first
 * two, and how many more, which the page shows.
 */
function tellAll(texts: string[]) {
	if (!texts.length) return;
	if (texts.length <= 3) for (const t of texts) ui.notify(t, { title: "Proxmox", href: HREF });
	else ui.notify(`${texts.slice(0, 2).join(" ")} And ${texts.length - 2} more.`, { title: `Proxmox: ${texts.length} things need you`, href: HREF });
}

/** What this look found, told together as it ends. */
let told: string[] = [];
const tell = (text: string) => void told.push(text);

/** What's new in now that wasn't in was: none on a first look (was undefined). */
const fresh = (now: string[], was: string[] | undefined) => (was === undefined ? [] : now.filter((x) => !was.includes(x)));

/** Looks at each server once, and tells what became true since the last look. */
export async function checkAll() {
	told = [];
	try {
		await look();
	} finally {
		tellAll(told);
		told = [];
	}
}

async function look() {
	const a = alerts();
	for (const s of servers()) {
		const c = connOf(s);
		if (!c) continue;
		const was = seenOf(s.id);
		const next: Seen = { ...was };
		const where = servers().length > 1 ? ` (${s.name})` : "";

		// Backups that failed.
		try {
			const ended = (await api.tasks(c)).filter((t) => t.endtime);
			const latest = Math.max(0, ...ended.map((t) => t.endtime!));
			if (was?.tasks !== undefined && a.backups)
				for (const t of ended.filter((t) => t.type === "vzdump" && t.endtime! > was.tasks! && api.taskOk(t) === false))
					tell(`A backup ${t.id ? `of ${t.id} ` : ""}on ${s.name} failed: ${(t.status ?? "").replace(/^TASK ERROR:\s*/, "") || "see its log"}.`);
			next.tasks = Math.max(latest, was?.tasks ?? 0);
		} catch {
			continue; // Unreachable for now: the page says why, as it shows it.
		}

		// Nodes and storage, from the resources.
		let list: api.Resource[] = [];
		try {
			list = await api.resources(c);
		} catch {
			setSeen(s.id, next);
			continue;
		}
		const offline = list.filter((r) => r.type === "node" && r.status !== "online").map((r) => r.node!);
		if (a.nodes) {
			for (const n of fresh(offline, was?.offline)) tell(`${n} went offline${where}.`);
			if (was?.offline) for (const n of was.offline.filter((x) => !offline.includes(x) && list.some((r) => r.type === "node" && r.node === x))) tell(`${n} is back online${where}.`);
		}
		next.offline = offline;
		const mark = a.storage;
		const full = mark ? list.filter((r) => r.type === "storage" && r.status === "available" && (api.frac(r.disk, r.maxdisk) ?? 0) >= mark).map((r) => `${r.storage}@${r.node}`) : [];
		for (const k of fresh(full, was?.full)) {
			const [st, node] = k.split("@");
			const r = list.find((x) => x.type === "storage" && x.storage === st && x.node === node);
			tell(`${st} on ${node} is ${api.pct(api.frac(r?.disk, r?.maxdisk))} full${where}.`);
		}
		next.full = full;

		// Disks, less often: each one SMART says is failing, and each that runs hot.
		if ((a.disks || a.hot) && Date.now() - (was?.disksAt ?? 0) >= WATCH.disksEvery) {
			const bad: string[] = [];
			const hot: string[] = [];
			const temps = new Map<string, DriveTemp>();
			for (const n of list.filter((r) => r.type === "node" && r.status === "online")) {
				for (const d of await api.disks(c, n.node!).catch(() => [] as api.Disk[])) if (api.diskState(d).bad) bad.push(`${d.devpath}@${n.node}`);
				if (a.hot)
					for (const d of await driveTemps(c, n.node!).catch(() => [] as DriveTemp[]))
						if (d.c !== undefined && d.c >= hotMark(d)) {
							hot.push(`${d.devpath}@${n.node}`);
							temps.set(`${d.devpath}@${n.node}`, d);
						}
			}
			if (a.disks)
				for (const k of fresh(bad, was?.disks)) {
					const [dev, node] = k.split("@");
					tell(`${dev} on ${node}: SMART says it's failing or worn out${where}.`);
				}
			for (const k of fresh(hot, was?.hot)) {
				const d = temps.get(k)!;
				tell(`${driveName(d)} on ${k.split("@")[1]} is at ${Math.round(d.c!)} °C${where}.`);
			}
			next.disks = bad;
			next.hot = hot;
			next.disksAt = Date.now();
		}

		// Each node's temperatures, where its node exporter answers: a sample kept, a day of them.
		const cluster = await api.clusterStatus(c).catch(() => [] as api.ClusterStatus[]);
		for (const n of list.filter((r) => r.type === "node" && r.status === "online")) {
			const sensors = await exporterSensors(nodeAddress(c, n.node!, cluster));
			if (sensors) keepSample(s.id, n.node!, [Date.now(), sampleOf(tempRows(sensors, [], undefined))]);
		}

		// Ceph's health, where there's Ceph.
		if (a.ceph && was?.ceph !== "none") {
			try {
				const h = (await api.cephStatus(c)).health?.status ?? "";
				if (was?.ceph !== undefined && h !== was.ceph && (h === "HEALTH_ERR" || (h === "HEALTH_WARN" && was.ceph === "HEALTH_OK"))) tell(`Ceph on ${s.name} says ${h === "HEALTH_ERR" ? "it's in error" : "something needs a look"}.`);
				else if (was?.ceph && was.ceph !== "HEALTH_OK" && h === "HEALTH_OK") tell(`Ceph on ${s.name} is healthy again.`);
				next.ceph = h;
			} catch (e) {
				if (api.noCeph(e) || (e instanceof api.PveError && e.status === 403)) next.ceph = "none";
			}
		}

		// HA services in error.
		if (a.ha) {
			try {
				const errs = (await api.haStatus(c)).filter((x) => x.type === "service" && /error|fence/.test(x.state ?? "")).map((x) => x.sid ?? x.id);
				for (const sid of fresh(errs, was?.ha)) {
					const [kind, id] = sid.split(":");
					const g = list.find((r) => r.vmid === Number(id) && r.type === (kind === "vm" ? "qemu" : "lxc"));
					tell(`HA can't keep ${g?.name ?? sid} running on ${s.name}: it's in error.`);
				}
				next.ha = errs;
			} catch {
				// No HA here, or not allowed to see it.
			}
		}
		setSeen(s.id, next);
	}
}

let timer: number | undefined;
let stopped = false;

export function watchAll() {
	if (stopped || timer !== undefined) return;
	timer = setTimeout(() => {
		timer = undefined;
		void checkAll().finally(watchAll);
	}, WATCH.every);
}

export function stopWatching() {
	stopped = true;
	if (timer !== undefined) clearTimeout(timer);
	timer = undefined;
}
