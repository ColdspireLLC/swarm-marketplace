// Where a driver's programs run: on this computer, on a computer joined to
// Swarm (by its name or id: Swarm reaches it, nothing to set up), or over
// ssh to a target that's none of those. The phones' drivers run adb, curl
// and xcrun where the phones are plugged in.
import { call, process, type RunOptions } from "swarm";

export interface Where {
	/** A computer joined to Swarm, by its id. */
	machine?: string;
	/** An ssh target. */
	ssh?: string;
	/** What to call it in what's said. */
	label: string;
}

interface Joined {
	id: string;
	name: string;
	os?: string;
	connected: boolean;
	server?: boolean;
	pairing?: string;
}

let joined: { at: number; list: Joined[] } = { at: 0, list: [] };

/** The computers joined to Swarm, asked again each 30 s at most. */
export async function joinedMachines(): Promise<Joined[]> {
	if (Date.now() - joined.at > 30_000) {
		try {
			joined = { at: Date.now(), list: ((await call("Machines", {})) as Joined[]).filter((m) => m.id && !m.server && !m.pairing) };
		} catch {
			joined = { at: Date.now(), list: [] };
		}
	}
	return joined.list;
}

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

/** Where a setting says: "" for this computer, a joined machine, else an ssh target. */
export async function whereOf(target: string): Promise<Where> {
	const t = target.trim();
	if (!t) return { label: "this computer" };
	const m = (await joinedMachines()).find((x) => x.id === t || x.name.toLowerCase() === t.toLowerCase() || slug(x.name) === slug(t));
	if (m) return { machine: m.id, label: m.name };
	return { ssh: t, label: t };
}

const sh = (s: string) => "'" + s.replace(/'/g, "'\\''") + "'";

/** Runs a program there: Swarm's machine's PATH, or the ssh target's login shell. */
export function runAt(w: Where, program: string, args: string[], o: RunOptions = {}) {
	if (w.ssh) {
		const line = [program, ...args].map(sh).join(" ");
		return process.run("ssh", ["-o", "BatchMode=yes", "-o", "ConnectTimeout=10", w.ssh, `sh -lc ${sh(line)}`], o);
	}
	return process.run(program, args, { ...o, machine: w.machine });
}

// ---- Swarm's screens ----
// Swarm's window shows a device's screen (ui.screen, swarm://screen/…) by
// the id Swarm lists it by among its machine's screens (call("Machines",
// { screens: true })): opaque, found by the device's serial, an adb serial
// or an iPhone's UDID.

interface Listed {
	id: string;
	screens?: { id: string; serial?: string }[];
}

let screens: { at: number; ids: Map<string, string> } = { at: 0, ids: new Map() };
const screenKey = (machine: string, serial: string) => `${machine} ${serial.toLowerCase()}`;

/** The id of the screen of a device on a machine ("server" for Swarm's own computer), by its serial: "" where Swarm lists none. Swarm's asked again each 5 s at most. */
export async function screenIdOf(machine: string, serial: string): Promise<string> {
	if (Date.now() - screens.at > 5_000) {
		const ids = new Map<string, string>();
		try {
			for (const m of (await call("Machines", { screens: true })) as Listed[]) for (const s of m.screens ?? []) if (s.serial) ids.set(screenKey(m.id || "server", s.serial), s.id);
		} catch {
			// Swarm lists none: no live view.
		}
		screens = { at: Date.now(), ids };
	}
	return screens.ids.get(screenKey(machine, serial)) ?? "";
}

/** The link that opens a screen of Swarm's by its id on a machine ("server" for Swarm's own computer), its main display without one. */
export const screenLink = (machine: string, id?: string) => `swarm://screen/${encodeURIComponent(machine)}${id ? `?screen=${encodeURIComponent(id)}` : ""}`;
