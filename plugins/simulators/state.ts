// What the plugin keeps: the pool of the agents' simulators (pool.ts), what
// each slot's simulator is, the last screenshot of each, the threads'
// titles, and where a slot's simulator runs.
import { call, settings, storage, ui } from "swarm";
import { osFits } from "./computers";
import { capOf, placeOf, rooms } from "./hosts";
import { Pool, type Slot } from "./pool";
import { parseKeep } from "./slimios";
import { IOS_CATEGORIES } from "./slimios";
import { ANDROID_KEEPABLE } from "./slimandroid";
import { joinedMachines, screenId, type Where } from "./where";

/** A slot's simulator, as last seen. */
export interface SimInfo {
	/** iOS: its UDID. */
	udid?: string;
	/** Android: its adb serial while it runs. */
	serial?: string;
	name: string;
	/** Running, as far as the plugin knows. */
	booted: boolean;
	/** Slim, and what slimming kept. */
	slim: boolean;
	/** What it's doing: booting, slimming… "" for nothing. */
	busy: string;
	/** Why it last failed. */
	problem?: string;
}

/** The redraw: bumped as the pool changes. */
export const view = ui.store({ v: 0 });

const SAVE = "pool";

export const pool = new Pool(
	{ rooms, cap: capOf, up: (s) => info(s).booted, fits: osFits },
	() => {
		view.v++;
		storage.set(SAVE, pool.save());
	},
);

export const key = (s: Pick<Slot, "platform" | "n">) => `${s.platform}:${s.n}`;
export const infos = ui.store(new Map<string, SimInfo>(), { shallow: true });
export const info = (s: Slot): SimInfo => infos.get(key(s)) ?? { name: s.platform === "ios" ? `Swarm agent ${s.n}` : `Swarm agent ${s.n} (Android)`, booted: false, slim: false, busy: "" };
export function setInfo(s: Slot, patch: Partial<SimInfo>) {
	infos.set(key(s), { ...info(s), ...patch });
}

/** A slot's last screenshot, for the panel. */
export const shots = ui.store(new Map<string, { data: Uint8Array; at: number }>(), { shallow: true });

export function restore() {
	const saved = storage.get<ReturnType<Pool["save"]>>(SAVE);
	if (Array.isArray(saved)) pool.restore(saved);
}

// ---- Where ----

/** Where a slot's simulator runs, from what Swarm last said of the computers. */
export const placed = (s: Pick<Slot, "host">): Where => placeOf(s.host);

/** Where a slot's simulator runs, the computers asked after again (each 30 s at most). */
export async function where(s: Pick<Slot, "host">): Promise<Where> {
	await joinedMachines();
	return placeOf(s.host);
}

/** The machine a computer of the list is to Swarm's screens: its id, "server" for Swarm's own; "" over ssh, where Swarm shows none. */
export const machineOf = (host: string) => (host.startsWith("ssh:") ? "" : host || "server");

/** The live view's link of a slot's simulator, where Swarm's window can show it. */
export function liveLink(s: Slot, title: string): string {
	const i = info(s);
	const machine = machineOf(s.host);
	if (!machine || !i.booted) return "";
	const serial = s.platform === "android" ? i.serial : i.udid;
	const id = serial ? screenId(machine, serial) : "";
	return id ? `swarm://screen/${encodeURIComponent(machine)}?screen=${encodeURIComponent(id)}&viewOnly=${encodeURIComponent(title)}` : "";
}

// ---- Settings ----

export const slimOn = () => settings.get("slim") !== false;
export const keepIOS = () => parseKeep(String(settings.get("keepIOS") ?? ""), IOS_CATEGORIES);
export const keepAndroid = () => parseKeep(String(settings.get("keepAndroid") ?? ""), ANDROID_KEEPABLE);

// ---- Titles ----

const titles = new Map<string, string>();

export async function learnTitles() {
	try {
		for (const t of await call("Threads", {})) titles.set(t.id, t.title);
	} catch {}
	view.v++;
}

export const title = (thread: string) => titles.get(thread) ?? `thread ${thread.slice(0, 6)}`;
/** A thread's title as a quote, for what's said: “Fix login”. */
export const quoted = (thread: string) => (titles.has(thread) ? `“${titles.get(thread)}”` : `thread ${thread.slice(0, 6)}`);

export const message = (e: unknown) => (e instanceof Error ? e.message : String(e));
