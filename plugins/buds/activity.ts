import type { Team } from "./team";
import rules from "./rules.txt";
const keys = [
	...new Set<string>([
		"name",
		"temper",
		"speed",
		"celebrate",
		"tracking",
		"sound",
		...JSON.parse(rules).look,
		...Object.keys(JSON.parse(rules).appearance),
	]),
];
// Send visual settings only. Never expose task text, commands, paths, profile notes or past outfits.
export function visualTeam(team: Team) {
	return team.profiles.map((p) => Object.fromEntries(keys.filter((key) => Object.hasOwn(p, key)).map((key) => [key, p[key]])));
}
export function due(r: { at: string; days: string; last?: string }, now: Date) {
	const day = now.getDay(),
		date = [now.getFullYear(), now.getMonth() + 1, now.getDate()].join("-");
	const time = [now.getHours(), now.getMinutes()].map((x) => String(x).padStart(2, "0")).join(":");
	const days = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
	return r.last !== date && time === r.at && (r.days === "Daily" || (r.days === "Weekdays" && day > 0 && day < 6) || r.days === days[day])
		? date
		: "";
}
