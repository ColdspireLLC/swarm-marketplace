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
export const week = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
export function repeatDays(days: string): string[] {
	if (days === "Daily") return week;
	if (days === "Weekdays") return week.slice(0, 5);
	return days
		.split(",")
		.map((d) => d.trim())
		.filter(Boolean);
}
export function runsOn(days: string, day: number) {
	return repeatDays(days).includes(week[(day + 6) % 7]!);
}
export function due(r: { at: string; days: string; last?: string }, now: Date) {
	const day = now.getDay(),
		date = [now.getFullYear(), now.getMonth() + 1, now.getDate()].join("-");
	const time = [now.getHours(), now.getMinutes()].map((x) => String(x).padStart(2, "0")).join(":");
	return r.last !== date && time === r.at && runsOn(r.days, day) ? date : "";
}
