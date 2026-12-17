import { storage } from "swarm";
import type { Profile, Team } from "./team";

type Scope = "thread" | "project";
type Link = { scope: Scope; target: string; id: string };
const key = "assignments.v1";
export const links = () => storage.get<Link[]>(key) ?? [];
export const bound = (scope: Scope, target: string) =>
	(target && links().find((l) => l.scope === scope && l.target === target)?.id) || "";
export function assigned(team: Team, thread: string, project: string) {
	const id = bound("thread", thread) || bound("project", project);
	return id ? team.profiles.find((p) => p.id === id) : undefined;
}
export function bind(scope: Scope, target: string, id: string, team: Team) {
	if (!target || target.length > 180 || !["project", "thread"].includes(scope)) throw Error("Choose an assignment target.");
	const next = links().filter((l) => l.scope !== scope || l.target !== target);
	if (id) {
		if (!team.profiles.some((p) => p.id === id)) throw Error("Unknown Bud.");
		if (next.length >= 512) throw Error("Remove an assignment before adding another.");
		next.push({ scope, target, id });
	}
	storage.set(key, next);
}
export function prune(team: Team) {
	const all = links(),
		ids = new Set(team.profiles.map((p) => p.id));
	const keep = all.filter((l) => ids.has(l.id));
	const access = storage.get<string[]>(editKey) || [];
	if (access.some((id) => !ids.has(id)))
		storage.set(
			editKey,
			access.filter((id) => ids.has(id)),
		);
	if (keep.length !== all.length) storage.set(key, keep);
}
export function brief(p: Profile) {
	return [
		p.name.trim() + (p.role ? " · " + p.role : ""),
		p.instructions,
		p.memory,
		"Tone: " + p.tone,
		p.temper && "Personality: " + p.temper,
		p.tools && "Preferred tools: " + p.tools,
		p.rules,
		p.checkin !== "Off" && "Check-in preference: " + p.checkin + " at " + p.at + " local time",
	]
		.filter(Boolean)
		.join("\n\n");
}
export function choices(p?: Profile) {
	if (!p) return { tools: [], skills: [] };
	const tools: string[] = [],
		skills: string[] = [];
	if (p.plan) skills.push("buds-plan");
	if (p.review) skills.push("buds-review");
	if (p.signal) tools.push("signal");
	if (p.consult && p.partner) tools.push("consult");
	return { tools, skills, instructions: brief(p) };
}

// Launch permissions belong to the user's installation. A team backup can
// never opt a restored profile into automatic edits.
const editKey = "allowEdits.v1";
export const allowedIds = () => storage.get<string[]>(editKey) || [];
export function editsAllowed(p: Profile) {
	return allowedIds().includes(String(p.id));
}
export function setApproval(p: Profile, mode: string) {
	if (mode !== "ask" && mode !== "edits") throw Error("Choose ask or edits.");
	const ids = new Set(storage.get<string[]>(editKey) || []);
	if (mode === "edits") ids.add(String(p.id));
	else ids.delete(String(p.id));
	storage.set(editKey, Array.from(ids));
}
