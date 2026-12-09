// What Bots keeps: each bot, its drive (its rules, its crew's rules and
// its notes) and its webhook's key, in the plugin's SQLite database as one
// JSON column, so a field added later needs no migration; mirrored in a
// tracked store the page renders from. What its threads are doing isn't
// kept: it's read from Swarm as it changes (crew.ts).
import { storage, ui } from "swarm";
import { avatarOf, type Avatar } from "./avatar";

export interface Bot {
	id: string;
	name: string;
	/** Its avatar: a 3D character, its look (avatar.ts). */
	avatar: Avatar;
	/** What it does, in a few words, under its name: "Feature lead", "Keeps the apps healthy". */
	role: string;
	project: string;
	/** Its own thread: chatting with the bot is chatting with it. */
	thread: string;
	provider?: string;
	model?: string;
	effort?: string;
	approval?: string;
	/** The template it started from, if any. */
	template?: string;
	/** Its drive: how it works (its own), what every crew thread is told, and its plan and working notes. */
	rules: string;
	crewRules: string;
	notes: string;
	/** The key its webhook takes. */
	hookKey: string;
	/** Who made it: the user, or the agent of creator. */
	origin: "user" | "agent";
	creator?: string;
	created: number;
	updated: number;
}

export type DriveFile = "rules" | "crewRules" | "notes";

/** The most each file of a drive keeps: it's given to the agents, so it stays short. */
export const DRIVE_MAX: { [f in DriveFile]: number } = { rules: 8000, crewRules: 6000, notes: 12000 };
export const MAX_BOTS = 50;

export const bots = ui.store(new Map<string, Bot>());

const db = () => storage.database();

/** The database's tables, made once, in order: a statement's place is its id, so new ones go at the end. The avatars' pictures (render.ts) are kept here too. */
let migrated: Promise<void> | null = null;
export function database() {
	migrated ??= db().migrate([`CREATE TABLE bots (id TEXT PRIMARY KEY, data TEXT NOT NULL)`, `CREATE TABLE pictures (key TEXT PRIMARY KEY, png TEXT NOT NULL, used INTEGER NOT NULL, size INTEGER NOT NULL)`, `CREATE INDEX pictures_used ON pictures (used)`, `CREATE TABLE piles (key TEXT PRIMARY KEY, data TEXT NOT NULL, used INTEGER NOT NULL, size INTEGER NOT NULL)`]);
	return migrated.then(db);
}

/** Told after each change to what's kept: the sidebar's rows and badges follow it. */
export const listeners: Array<() => void> = [];
const changed = () => listeners.forEach((f) => f());

export async function load() {
	await database();
	bots.clear();
	for (const row of await db().all(`SELECT data FROM bots`)) {
		const b = JSON.parse(String(row.data)) as Bot;
		// One kept before the 3D characters is given the nearest.
		b.avatar = avatarOf(b.avatar);
		bots.set(b.id, b);
	}
	changed();
}

export async function save(b: Bot) {
	bots.set(b.id, { ...b });
	changed();
	await db().exec(`INSERT INTO bots (id, data) VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET data = excluded.data`, [b.id, JSON.stringify(b)]);
}

export async function remove(id: string) {
	bots.delete(id);
	changed();
	await db().exec(`DELETE FROM bots WHERE id = ?`, [id]);
}

function token(prefix: string, n: number): string {
	const chars = "abcdefghijkmnpqrstuvwxyz23456789";
	let s = prefix;
	for (let i = 0; i < n; i++) s += chars[Math.floor(Math.random() * chars.length)];
	return s;
}

export function newId(): string {
	for (;;) {
		const s = token("bot_", 6);
		if (!bots.has(s)) return s;
	}
}

export const newKey = () => token("", 32);

/** The bot whose own thread this is. */
export function botOfThread(thread: string): Bot | undefined {
	for (const b of bots.values()) if (b.thread === thread) return b;
	return undefined;
}

/** A bot by id, by name (case aside), or by a unique start of either. */
export function find(ref: string): Bot | undefined {
	const all = [...bots.values()];
	const r = ref.trim().toLowerCase().replace(/^@/, "");
	return (
		bots.get(ref) ??
		all.find((b) => b.name.toLowerCase() === r) ??
		(() => {
			const hits = all.filter((b) => b.id.startsWith(r) || b.name.toLowerCase().startsWith(r) || b.name.toLowerCase().split(/\s+/).includes(r));
			return hits.length === 1 ? hits[0] : undefined;
		})()
	);
}

