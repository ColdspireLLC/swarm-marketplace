// What makes a Bud a bot: its own thread, the area it owns, its drive
// (its rules, its crew's rules and its notes) and its webhook's key. Its
// identity, a name, a role and a look, is its profile in the team
// (team.ts), which the studio edits; a profile without a record here is a
// Bud not started yet. What its threads are doing isn't kept: it's read
// from Swarm as it changes (crew.ts).
import { call, storage, ui } from "swarm";
import { read, type Profile } from "../team";

export interface Bot {
	/** Its profile's id. */
	id: string;
	/** Its profile's name and role, mirrored here for what reads a bot alone (the command line, its context). */
	name: string;
	role: string;
	project: string;
	/** Its own thread: chatting with the Bud is chatting with it. */
	thread: string;
	provider?: string;
	model?: string;
	effort?: string;
	approval?: string;
	/** The persona it started from, if any. */
	template?: string;
	/** What it owns, in the user's words: the area it keeps. */
	area: string;
	/** Its drive: how it works (its own), what every crew thread is told, and its plan and working notes. */
	rules: string;
	crewRules: string;
	notes: string;
	/** The key its webhook takes; "" while its webhook is off. */
	hookKey: string;
	/** Whether a mention of it in Flux or Ember asks it. */
	outside: boolean;
	/** Whether any thread may ask it, though it may do more without asking than that thread. */
	threads: boolean;
	/** Who made it: the user, or the agent of creator. */
	origin: "user" | "agent";
	creator?: string;
	created: number;
	updated: number;
}

export type DriveFile = "rules" | "crewRules" | "notes";

/** The most each file of a drive keeps: it's given to the agents, so it stays short. */
export const DRIVE_MAX: { [f in DriveFile]: number } = { rules: 8000, crewRules: 6000, notes: 12000 };
export const AREA_MAX = 2000;
export const MAX_BOTS = 24;

const KEY = "bots.v1";

export const bots = ui.store(new Map<string, Bot>());

/** Told after each change to what's kept: the sidebar's rows and badges follow it. */
export const listeners: Array<() => void> = [];
const changed = () => listeners.forEach((f) => f());

export function load() {
	bots.clear();
	const profiles = new Map(read().profiles.map((p) => [String(p.id), p]));
	for (const b of storage.get<Bot[]>(KEY) ?? []) {
		const p = profiles.get(b.id);
		// A record whose profile went goes with it.
		if (!p) continue;
		bots.set(b.id, { ...b, outside: b.outside ?? true, threads: b.threads ?? true, area: b.area ?? "", name: p.name, role: String(p.role ?? "") });
	}
	changed();
}

function persist() {
	storage.set(KEY, [...bots.values()]);
}

export function save(b: Bot) {
	bots.set(b.id, { ...b });
	persist();
	changed();
}

export function remove(id: string) {
	if (!bots.delete(id)) return;
	persist();
	changed();
}

/** The team changed: names and roles follow their profiles, and a Bud whose profile went goes. */
export function syncProfiles() {
	const profiles = new Map(read().profiles.map((p) => [String(p.id), p]));
	let moved = false;
	for (const b of [...bots.values()]) {
		const p = profiles.get(b.id);
		if (!p) {
			bots.delete(b.id);
			moved = true;
		} else if (p.name !== b.name || String(p.role ?? "") !== b.role) {
			bots.set(b.id, { ...b, name: p.name, role: String(p.role ?? "") });
			// Renamed in its studio: its thread takes the new name, as a rename on its page does.
			if (p.name !== b.name && b.thread) void call("Rename", { thread: b.thread, text: p.name }).catch(() => {});
			moved = true;
		}
	}
	if (moved) {
		persist();
		changed();
	}
}

function token(n: number): string {
	const chars = "abcdefghijkmnpqrstuvwxyz23456789";
	let s = "";
	for (let i = 0; i < n; i++) s += chars[Math.floor(Math.random() * chars.length)];
	return s;
}

export const newKey = () => token(32);

/** A Bud's profile: its name, role and look. */
export const profileOf = (b: Bot | string): Profile | undefined => {
	const id = typeof b === "string" ? b : b.id;
	return read().profiles.find((p) => String(p.id) === id);
};

/** The Bud whose own thread this is. */
export function botOfThread(thread: string): Bot | undefined {
	for (const b of bots.values()) if (b.thread === thread) return b;
	return undefined;
}

/** A Bud by id, by name (case aside), or by a unique start of either. */
/** A Bud's name as a mention's item: lower case, a dash for each run of anything a mention's item can't hold. */
export function mentionId(name: string): string {
	return (
		name
			.trim()
			.toLowerCase()
			.replace(/[^a-z0-9._-]+/g, "-")
			.replace(/^[^a-z0-9]+|-+$/g, "")
			.slice(0, 64) || "bud"
	);
}

export function find(ref: string): Bot | undefined {
	const all = [...bots.values()];
	const r = ref.trim().toLowerCase().replace(/^@/, "");
	return (
		bots.get(ref) ??
		all.find((b) => b.name.toLowerCase() === r) ??
		all.find((b) => mentionId(b.name) === r) ??
		(() => {
			const hits = all.filter(
				(b) => b.id.startsWith(r) || b.name.toLowerCase().startsWith(r) || b.name.toLowerCase().split(/\s+/).includes(r),
			);
			return hits.length === 1 ? hits[0] : undefined;
		})()
	);
}
