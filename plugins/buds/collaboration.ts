import { call, storage } from "swarm";
import type { Team } from "./team";

type Notes = { project: string; text: string; ids: string[] };
const key = "shared.v1";
const entries = () => storage.get<Notes[]>(key) || [];

export function shared(project: string): Notes {
	return entries().find((n) => n.project === project) || { project, text: "", ids: [] };
}
export function pruneNotes(team: Team, removed?: string) {
	const ids = new Set(team.profiles.map((p) => p.id));
	const notes = entries()
		.filter((n) => n.project !== removed)
		.map((n) => ({ ...n, ids: n.ids.filter((id) => ids.has(id)) }))
		.filter((n) => n.ids.length);
	storage.set(key, notes);
}
export async function updateNotes(team: Team, note: Notes) {
	if (typeof note.text !== "string" || note.text.length > 2000) throw Error("Keep shared notes under 2,000 characters.");
	if (!Array.isArray(note.ids) || note.ids.length > 24 || note.ids.some((id) => !team.profiles.some((p) => p.id === id)))
		throw Error("Check the list of Buds.");
	const text = note.text.trim();
	if (text && !note.ids.length) throw Error("Select who can use these notes.");
	// "" is the Buds in no project's: a Bud needs none.
	if (note.project && !(await call("Projects", {})).some((p) => p.id === note.project && !p.chats)) throw Error("Choose an available project.");
	const all = entries().filter((n) => n.project !== note.project);
	if (text) {
		if (all.length >= 64) throw Error("Clear a project's notes to make room.");
		all.push({ project: note.project, ids: [...new Set(note.ids)], text });
	}
	storage.set(key, all);
	return shared(note.project);
}
