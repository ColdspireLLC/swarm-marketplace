import { pruneNotes } from "./collaboration";
import { storage } from "swarm";
import defaults from "./defaults.txt";

const key = "team.v1";
export type Profile = Record<string, unknown> & { name: string };
export type Team = { revision: number; profiles: Profile[] };
import { validate } from "./validation";
// Through 0.12.3, assignments could reference implicit profiles without a team
// record. Keep their identities on upgrade, but never populate a clean install.
export function migrateTeam() {
	if (storage.get(key)) return;
	const referenced = new Set<string>();
	for (const k of ["assignments.v1", "jobs.v1", "routines.v1", "shared.v1", "allowEdits.v1"]) {
		for (const row of storage.get<(string | { ids?: string[]; id?: string; bud?: string })[]>(k) || []) {
			for (const id of typeof row === "string" ? [row] : row.ids || [row.id, row.bud]) if (id) referenced.add(id);
		}
	}
	const profiles = templates.map((p, i) => ({ ...p, id: "original-" + i })).filter((p) => referenced.has(p.id));
	if (profiles.length) storage.set(key, { revision: 1, profiles });
}
export const templates = JSON.parse(defaults) as Profile[];
// Assign identities once when older teams first load, independent of display names.
export function read(): Team {
	const t: Team = storage.get<Team>(key) ?? { revision: 0, profiles: [] };
	t.profiles.forEach((p, i) => {
		p.id ??= "original-" + i;
	});
	return t;
}
export function write(team: Team): Team {
	if (team.revision !== read().revision) throw new Error("Profiles changed elsewhere. Load the latest team before saving.");
	if (Array.isArray(team.profiles))
		team.profiles.forEach((p, i) => {
			if (p && typeof p === "object" && p.id === undefined) p.id = "new-" + (team.revision + 1) + "-" + i;
		});
	validate(team.profiles);
	const next = { revision: team.revision + 1, profiles: team.profiles };
	storage.set(key, next);
	pruneNotes(next);
	return next;
}
export function without(t: Team, id: string) {
	return t.profiles.filter((q) => q.id !== id).map((q) => (q.partner === id ? { ...q, partner: "" } : q));
}
export function duplicate(t: Team, p: Profile) {
	const names = new Set(t.profiles.map((q) => q.name.toLowerCase()));
	const { id, ...rest } = p;
	let i = 1;
	while (true) {
		const suffix = i === 1 ? " copy" : " copy " + i;
		const name = p.name.slice(0, 28 - suffix.length).trimEnd() + suffix;
		if (!names.has(name.toLowerCase())) return [...t.profiles, { ...rest, name }];
		i++;
	}
}
export function remember(id: string, text: string) {
	const t = read(),
		p = t.profiles.find((p) => p.id === id);
	if (!p || !text.trim()) throw Error("Choose a Bud and some text.");
	const memory = [p.memory, text.trim()].filter(Boolean).join("\n");
	if (memory.length > 1000) throw Error("Memory is full. Shorten the selection or edit Behavior first.");
	p.memory = memory;
	return write(t);
}
