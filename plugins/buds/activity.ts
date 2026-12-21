import type { Team } from "./team";
// Send visual settings only. Never expose task text, commands, paths, profile notes or past outfits.
export function visualTeam(team: Team) {
	const keys =
		"name shape color accent eyes extra frames ink rim audioGear audioColor charm charmColor finish neck neckColor detail mark crest tail temper speed celebrate tracking mouth brows rightEye pattern coat offsetX offsetY angle scale sound".split(
			" ",
		);
	return team.profiles.map((p) => Object.fromEntries(keys.filter((key) => Object.hasOwn(p, key)).map((key) => [key, p[key]])));
}
export function due(r: { at: string; days: string; last?: string }, now: Date) {
	const day = now.getDay(),
		date = [now.getFullYear(), now.getMonth() + 1, now.getDate()].join("-");
	const time = [now.getHours(), now.getMinutes()].map((x) => String(x).padStart(2, "0")).join(":");
	const days = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
	return r.last !== date &&
		time === r.at &&
		(r.days === "Daily" || (r.days === "Weekdays" && day > 0 && day < 6) || r.days === days[day])
		? date
		: "";
}
