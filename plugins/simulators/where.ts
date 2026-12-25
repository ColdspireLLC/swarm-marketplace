// Where the simulators' programs run: on this computer, on a computer
// joined to Swarm (by its name or id: Swarm reaches it, nothing to set
// up), or over ssh to a target that's none of those. From test-machines.
import { call, process, ui, type RunOptions } from "swarm";

export interface Where {
	/** A computer joined to Swarm, by its id. */
	machine?: string;
	/** An ssh target. */
	ssh?: string;
	/** What to call it in what's said. */
	label: string;
	/** A joined computer that isn't connected to Swarm just now. */
	offline?: boolean;
}

interface Joined {
	id: string;
	name: string;
	os?: string;
	connected: boolean;
	server?: boolean;
	pairing?: string;
}

let joined: { at: number; list: Joined[]; server: string; known: boolean } = { at: 0, list: [], server: "", known: false };

/** The computers joined to Swarm, asked again each 30 s at most; as last said where Swarm doesn't say. */
export async function joinedMachines(): Promise<Joined[]> {
	if (Date.now() - joined.at > 30_000) {
		try {
			const all = (await call("Machines", {})) as Joined[];
			joined = { at: Date.now(), list: all.filter((m) => m.id && !m.server && !m.pairing), server: all.find((m) => m.server)?.name ?? "", known: true };
		} catch {
			joined = { ...joined, at: Date.now() };
		}
	}
	return joined.list;
}

/** The computers joined, as last asked. */
export const joinedNow = () => joined.list;
/** Whether Swarm has said which are joined: one missing from the list has left only then. */
export const joinedKnown = () => joined.known;
/** What Swarm's own computer is called. */
export const serverName = () => joined.server || "this computer";

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

/** Where a setting says: "" for this computer, a joined machine, else an ssh target. */
export async function whereOf(target: string): Promise<Where> {
	const t = target.trim();
	if (!t) return { label: serverName() };
	const m = (await joinedMachines()).find((x) => x.id === t || x.name.toLowerCase() === t.toLowerCase() || slug(x.name) === slug(t));
	if (m) return { machine: m.id, label: m.name, offline: !m.connected };
	return { ssh: t, label: t };
}

export const sh = (s: string) => "'" + s.replace(/'/g, "'\\''") + "'";

/** Runs a program there: Swarm's machine's PATH, or the ssh target's login shell. */
export function runAt(w: Where, program: string, args: string[], o: RunOptions = {}) {
	if (w.ssh) {
		const line = [program, ...args].map(sh).join(" ");
		return process.run("ssh", ["-o", "BatchMode=yes", "-o", "ConnectTimeout=10", w.ssh, `sh -lc ${sh(line)}`], o);
	}
	return process.run(program, args, { ...o, machine: w.machine });
}

// ---- Swarm's screens ----
// A device's screen in Swarm's window (ui.screen, swarm://screen/…) goes by
// the id Swarm lists it by among its machine's screens (call("Machines",
// { screens: true })): opaque, found by the device's serial, an adb serial
// or a simulator's or an iPhone's UDID.

interface Listed {
	id: string;
	screens?: { id: string; serial?: string; keys?: string[] }[];
}

/** The screens' ids by machine ("server" for Swarm's own computer) and serial, as Swarm last listed them. */
export const screenIds = ui.store(new Map<string, string>(), { shallow: true });
/** Each screen's own keys by name, as Swarm last listed them (its device's buttons), by the same key. */
const screenKeysOf = new Map<string, string[]>();
let screensListed = { at: 0, busy: false };
const screenKey = (machine: string, serial: string) => `${machine} ${serial.toLowerCase()}`;

async function listScreens() {
	if (screensListed.busy) return;
	screensListed.busy = true;
	try {
		const ms = (await call("Machines", { screens: true })) as Listed[];
		const next = new Map<string, string>();
		screenKeysOf.clear();
		for (const m of ms)
			for (const s of m.screens ?? []) {
				if (!s.serial) continue;
				next.set(screenKey(m.id || "server", s.serial), s.id);
				screenKeysOf.set(screenKey(m.id || "server", s.serial), s.keys ?? []);
			}
		if (next.size !== screenIds.size || [...next].some(([k, id]) => screenIds.get(k) !== id)) {
			screenIds.clear();
			for (const [k, id] of next) screenIds.set(k, id);
		}
	} catch {
		// Swarm lists none: no live view.
	} finally {
		screensListed = { at: Date.now(), busy: false };
	}
}

/**
 * The id of the screen of a device on a machine ("server" for Swarm's own
 * computer), by its serial, for ui.screen: "" until Swarm lists it. Asks
 * Swarm again each 5 s at most while it doesn't, each 30 s while it does.
 */
export function screenId(machine: string, serial: string): string {
	const id = screenIds.get(screenKey(machine, serial));
	if (!screensListed.busy && Date.now() - screensListed.at > (id ? 30_000 : 5_000)) void listScreens();
	return id ?? "";
}

/**
 * The id of a device's screen, as screenId, for driving it now
 * (swarm.machines.screen): asks Swarm afresh when it isn't known, or not
 * lately (a rebooted simulator's screen gets a new id). "" where Swarm
 * lists no such screen.
 */
export async function screenIdNow(machine: string, serial: string): Promise<string> {
	const k = screenKey(machine, serial);
	if (screenIds.get(k) && Date.now() - screensListed.at < 30_000) return screenIds.get(k)!;
	for (let i = 0; screensListed.busy && i < 100; i++) await new Promise((r) => setTimeout(r, 50));
	await listScreens();
	return screenIds.get(k) ?? "";
}

/** The keys Swarm presses on a device's screen by name, as it lists them: none until it does. */
export function screenKeys(machine: string, serial: string): string[] {
	return screenId(machine, serial) ? (screenKeysOf.get(screenKey(machine, serial)) ?? []) : [];
}
