// The computers the simulators run on, as they stand: the user's list (the
// "computers" setting, computers.ts), where each is reached, and what it
// last said of itself. A plugin from before the list goes on with the older
// settings' Mac until the user changes the list. Looked at before a
// simulator starts, and while the page, the settings or a waiting thread
// needs it: never on a timer of its own.
import { process, settings, storage, ui } from "swarm";
import { sdk as findSdk, type Sdk } from "./android";
import { findComputer, olderComputers, osFits, parseComputers, parseProbe, PROBE, roomsOf, whyNot, type Computer, type Standing } from "./computers";
import { SimError } from "./devices";
import { runtimes as iosRuntimes } from "./ios";
import type { Platform, Room } from "./pool";
import { androidMemory } from "./slimandroid";
import { joinedKnown, joinedMachines, joinedNow, runAt, serverName, whereOf, type Where } from "./where";

export interface Host extends Standing {
	where: Where;
	/** What it runs, as Swarm says; undefined over ssh until it's looked at. */
	os?: "darwin" | "linux" | "windows";
	/** Its iOS runtimes' versions, newest first, once asked for. */
	runtimes?: string[];
}

/** The computers of the list, in its order. at: when they were last looked up, 0 never. */
export const fleet = ui.store({ at: 0, list: [] as Host[] });

const osOn = (w: Where): Host["os"] => (w.ssh ? undefined : ((w.machine ? joinedNow().find((m) => m.id === w.machine)?.os : process.platform) as Host["os"]));

/** Whether what's said names the computer: only with several is there a choice. */
export const several = () => fleet.list.length > 1;

/** A place's id in the list: Swarm's for a joined computer, "server", or "ssh:TARGET". */
export const idOf = (w: Where) => (w.ssh ? `ssh:${w.ssh}` : (w.machine ?? "server"));

/** Where a computer is reached, by its id, from what Swarm last said of the joined ones. */
export function placeOf(id: string, name = ""): Where {
	if (id === "server" || !id) return { label: serverName() };
	if (id.startsWith("ssh:")) return { ssh: id.slice(4), label: id.slice(4) };
	const m = joinedNow().find((x) => x.id === id);
	const known = name || fleet.list.find((c) => c.id === id)?.name;
	return m ? { machine: id, label: m.name, offline: !m.connected } : { machine: id, label: known || id, offline: true };
}

/** Its name as said: the Mac mini. */
export const labelOf = (id: string) => placeOf(id).label;

// ---- The list ----

const MAC = "mac";
const older = { ios: "", android: "" };
/** Where a platform's simulators ran before there was a list: what was kept then is there. */
export const olderHost = (p: Platform) => older[p];

/**
 * The older settings' computers: the Mac set, else this computer where
 * it's one, else the first joined Mac, which then stays the one (another
 * isn't used because this one is away). Android's, where iOS's are unless
 * set.
 */
async function fromOlder(): Promise<Computer[]> {
	const set = (k: string) => String(settings.get(k) ?? "").trim();
	const macs = (await joinedMachines()).filter((m) => m.os === "darwin");
	let ios: Where | null = null;
	if (set("iosHost")) ios = await whereOf(set("iosHost"));
	else if (process.platform === "darwin") ios = placeOf("server");
	else {
		const kept = storage.get<string>(MAC);
		const mac = macs.find((m) => m.id === kept) ?? macs.find((m) => m.connected) ?? macs[0];
		if (mac && mac.id !== kept) storage.set(MAC, mac.id);
		if (mac) ios = placeOf(mac.id);
		else if (kept && !joinedKnown()) ios = placeOf(kept);
	}
	const android = set("androidHost") ? await whereOf(set("androidHost")) : (ios ?? placeOf("server"));
	older.ios = ios ? idOf(ios) : "";
	older.android = idOf(android);
	const named = (w: Where) => ({ id: idOf(w), name: w.label });
	return olderComputers(ios && named(ios), named(android), { ios: Number(settings.get("iosAgents") ?? 0), android: Number(settings.get("androidAgents") ?? 0) });
}

/** Whether the user has a list of their own, over the older settings. */
export const listed = () => parseComputers(String(settings.get("computers") ?? "")) !== null;

let changing: Promise<unknown> = Promise.resolve();
/** Changes the list: what it adds up to now, as fn leaves it. One change after another, so that two at once both stay. */
export function changeList(fn: (list: Computer[]) => Computer[]): Promise<void> {
	const run = changing.then(() => changeNow(fn));
	changing = run.catch(() => {});
	return run;
}

async function changeNow(fn: (list: Computer[]) => Computer[]) {
	const now = parseComputers(String(settings.get("computers") ?? "")) ?? (await fromOlder());
	const next = fn(now.map(({ id, name, ios, android, onPower }) => ({ id, name, ios, android, onPower })));
	settings.set({ computers: JSON.stringify(next) });
	await refreshHosts();
}

/** The computers that could be added: joined to Swarm, or its own, a Mac or Linux (what runs there is a shell's), and not in the list. */
export async function addable(): Promise<{ id: string; name: string; os?: string }[]> {
	const own = process.platform === "darwin" || process.platform === "linux" ? [{ id: "server", name: serverName(), os: process.platform as string }] : [];
	const joined = (await joinedMachines()).filter((m) => m.os === "darwin" || m.os === "linux").map((m) => ({ id: m.id, name: m.name, os: m.os }));
	return [...own, ...joined].filter((m) => !fleet.list.some((h) => h.id === m.id));
}

/** How one starts out when it's added: one simulator for agents, and none on its battery. */
export const startWith = (m: { id: string; name: string; os?: string }): Computer => ({ id: m.id, name: m.name, ios: m.os === "linux" ? 0 : 1, android: m.os === "linux" ? 1 : 0, onPower: true });

// ---- Looking at them ----

/** The memory one more simulator takes, in MB. */
export function needOf(p: Platform): number {
	const slim = settings.get("slim") !== false;
	return p === "ios" ? (slim ? 1024 : 3072) : androidMemory(settings.get("androidMemory"));
}

export const sdkSettings = () => [String(settings.get("androidSdk") ?? ""), String(settings.get("androidImage") ?? "")] as const;
/** The Android SDK there, with an image to make agents' emulators of. */
export const sdkOn = (w: Where): Promise<Sdk> => findSdk(w, ...sdkSettings());

const RUNTIMES_MS = 10 * 60_000;
const runtimesAt = new Map<string, number>();
const looking = new Map<string, Promise<void>>();

/** Looks at one: its memory, disk, power; its Android SDK where agents may have emulators there. */
async function look(h: Host): Promise<void> {
	const said: Partial<Host> = { problem: undefined, androidProblem: undefined };
	try {
		const r = await runAt(h.where, "sh", ["-c", PROBE], { timeout: 15_000 });
		// Too busy to say in time isn't away: it goes by what it said last.
		if (r.code === 0 && !r.timedOut) said.probe = parseProbe(r.stdout, Date.now());
		else if (!r.timedOut) said.problem = (r.stderr.trim() || `exit ${r.code}`).split("\n").pop()!;
		if (h.android > 0 && !said.problem) {
			try {
				await sdkOn(h.where);
			} catch (e) {
				said.androidProblem = /no Android SDK/.test(String(e)) ? "has no Android SDK with an emulator" : /no system image/.test(String(e)) ? "has no Android system image to make emulators of" : undefined;
			}
		}
	} catch (e) {
		said.problem = e instanceof Error ? e.message : String(e);
	}
	patch(h.id, said);
}

function patch(id: string, p: Partial<Host>) {
	fleet.list = fleet.list.map((h) => (h.id === id ? { ...h, ...p } : h));
}

/** The iOS versions a Mac has, asked again each 10 minutes at most: a second or more. */
async function lookRuntimes(h: Host) {
	if (h.runtimes && Date.now() - (runtimesAt.get(h.id) ?? 0) < RUNTIMES_MS) return;
	if (h.probe?.os === "linux") return;
	try {
		const v = [...new Set((await iosRuntimes(h.where)).map((r) => r.version))].sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));
		runtimesAt.set(h.id, Date.now());
		patch(h.id, { runtimes: v });
	} catch {}
}

const watchers: (() => void)[] = [];
/** Runs fn each time they've been looked up. */
export const onHosts = (fn: () => void) => void watchers.push(fn);

/** The longest a call waits for a look: one asleep mustn't hold the others' simulators. */
const LOOK_WAIT = 12_000;

/**
 * Looks the list up again, and at each computer last looked at more than
 * probe ms ago (0: now; left out, none); runtimes, their iOS versions too.
 */
export async function refreshHosts(o: { probe?: number; runtimes?: boolean } = {}): Promise<Host[]> {
	await joinedMachines();
	const list = parseComputers(String(settings.get("computers") ?? ""));
	// The older settings' places are looked up either way: what was kept before the list is there.
	const old = await fromOlder();
	fleet.list = (list ?? old).map((c) => {
		const was = fleet.list.find((h) => h.id === c.id);
		const w = placeOf(c.id, c.name);
		return { ...c, name: w.label, where: w, os: osOn(w), offline: !!w.offline, probe: was?.probe, problem: was?.problem, androidProblem: c.android > 0 ? was?.androidProblem : undefined, runtimes: was?.runtimes };
	});
	fleet.at = Date.now();
	if (o.probe !== undefined || o.runtimes) {
		const each = fleet.list
			.filter((h) => !h.offline)
			.map(async (h) => {
				if (o.probe !== undefined && Date.now() - (h.probe?.at ?? 0) >= o.probe) {
					if (!looking.has(h.id)) looking.set(h.id, look(h).finally(() => looking.delete(h.id)));
					await looking.get(h.id);
				}
				if (o.runtimes) await lookRuntimes(fleet.list.find((x) => x.id === h.id) ?? h);
			});
		let timer: ReturnType<typeof setTimeout> | undefined;
		await Promise.race([Promise.all(each), new Promise((r) => (timer = setTimeout(r, LOOK_WAIT)))]);
		clearTimeout(timer);
	}
	for (const fn of watchers) fn();
	return fleet.list;
}

// ---- For the pool ----

export const rooms = (p: Platform): Room[] => roomsOf(fleet.list, p, needOf(p));
/** How many a platform may have on a computer: 0 for one that's off the list, once the list is known. */
export const capOf = (p: Platform, host: string): number => {
	if (!fleet.at || !joinedKnown()) return Infinity;
	const h = fleet.list.find((x) => x.id === host);
	return h ? (p === "ios" ? h.ios : h.android) : 0;
};
export const capAll = (p: Platform) => fleet.list.reduce((n, h) => n + (p === "ios" ? h.ios : h.android), 0);

const WHAT: Record<Platform, string> = { ios: "iOS simulators", android: "Android emulators" };

/** Why a computer of the list has none of a platform's just now, said; "" where it does. */
export function whyNotOn(h: Host, p: Platform): string {
	return whyNot(h, p, needOf(p)).why;
}

/**
 * The computers an agent's call may use: the one it names, those with the
 * iOS version it names; undefined for any. An error, said to the agent,
 * where none could.
 */
export async function hostsFor(p: Platform, o: { computer?: string; os?: string }): Promise<string[] | undefined> {
	const cap = (h: Host) => (p === "ios" ? h.ios : h.android);
	let list = fleet.list.filter((h) => cap(h) > 0);
	if (!list.length) {
		if (p === "ios" && !fleet.list.some((h) => h.probe?.os !== "linux")) throw new SimError("iOS simulators need a Mac: join one to Swarm (swarm machine), and add it in the Simulators plugin's settings.");
		if (p === "ios" && !older.ios && !listed()) throw new SimError("iOS simulators need a Mac: join one to Swarm (swarm machine), or add one over ssh in the Simulators plugin's settings.");
		throw new SimError(`No ${WHAT[p]} for agents: the Simulators settings have 0 on every computer.`);
	}
	if (o.computer) {
		const h = findComputer(list, o.computer);
		if (!h) throw new SimError(`No computer ${o.computer} for agents' ${WHAT[p]}: ${list.map((x) => x.name).join(", ")}.`);
		list = [h];
	}
	if (o.os) {
		if (p !== "ios") throw new SimError("os is an iOS version: Android's emulators are all of the image the user set.");
		await refreshHosts({ runtimes: true });
		const now = list.map((x) => fleet.list.find((h) => h.id === x.id) ?? x);
		const has = now.filter((h) => h.runtimes?.some((v) => osFits(v, o.os!)));
		if (!has.length) throw new SimError(`No iOS ${o.os.replace(/^ios\s*/i, "")} runtime on ${now.map((h) => `${h.name} (${h.runtimes?.length ? h.runtimes.join(", ") : h.offline ? "not connected" : "none known"})`).join(" or ")}.`);
		list = has;
	}
	const usable = new Set(rooms(p).map((r) => r.host));
	if (!list.some((h) => usable.has(h.id))) {
		const said = list.map((h) => `${h.name} ${whyNotOn(fleet.list.find((x) => x.id === h.id) ?? h, p)}`).join("; ");
		throw new SimError(`No agent ${p === "ios" ? "iOS simulator" : "Android emulator"} can start just now: ${said}. Tell the user, who can see to it (Settings, Machines; the Simulators plugin's settings). Don't try another way meanwhile.`);
	}
	return o.computer || o.os ? list.map((h) => h.id) : undefined;
}
