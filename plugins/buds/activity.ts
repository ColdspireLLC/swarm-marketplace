import type { Team } from "./team";
// Send visual settings only. Never expose task text, commands, paths, profile notes or past outfits.
export function visualTeam(team: Team) {
	const keys =
		"name shape color accent eyes extra frames ink rim neck neckColor detail mark crest tail temper speed celebrate tracking mouth brows rightEye pattern coat offsetX offsetY angle scale sound".split(
			" ",
		);
	return team.profiles.map((p) => Object.fromEntries(keys.filter((key) => Object.hasOwn(p, key)).map((key) => [key, p[key]])));
}
export type State = { status: string; waiting?: string; lastStop?: string; asking?: boolean; running?: boolean };
// Inspect a bounded prefix in the plugin and discard it immediately.
export function toolKind(kind: string, input = "", title = "") {
	if (kind !== "execute") return kind;
	const command = input.slice(0, 512).trim();
	if (/^(?:go build|cargo build|dotnet build|(?:bun|npm|pnpm|yarn)(?: run)? build|make build|tsc)(?:\s|$)/i.test(command))
		return "build";
	if (
		/(?:^|[;&|]\s*|\s)(?:(?:go|cargo|dotnet|bun|yarn|pnpm|npm(?: run)?)\s+(?:test|vitest)|(?:pytest|jest|vitest|ctest|unittest|mocha)|node --test|swarm plugin test|make (?:check|test))\b/i.test(
			command,
		) ||
		/\brunning tests\b/i.test(title.slice(0, 100))
	)
		return "test";
	if (/^(?:cat|head|tail|less|more|bat|ls|sed -n|git (?:show|diff|log|status))\b/.test(command)) return "read";
	if (/^(?:rg|grep|find|git grep)\b/.test(command)) return "search";
	return kind;
}
export function face(s: State, wasBusy: boolean, kind = ""): [number, string] {
	if (s.waiting || s.asking || s.status === "waiting")
		return [6, s.waiting === "permission" ? "Waiting for approval" : "Your input is needed"];
	if (s.status === "error" || (s.status === "idle" && s.lastStop === "error")) return [10, "Something went wrong"];
	if (s.running || s.status === "running" || s.status === "starting") {
		if (kind === "search" || kind === "fetch") return [4, "Researching"];
		if (kind === "read" || kind === "list") return [8, "Reading files"];
		if (kind === "typing") return [5, "Writing a reply"];
		if (kind === "build") return [5, "Building"];
		if (kind === "test") return [9, "Running tests"];
		if (kind === "edit" || kind === "execute") return [5, kind === "edit" ? "Editing" : "Running a command"];
		return [2, "Thinking"];
	}
	if (s.status === "idle" && wasBusy && s.lastStop === "end_turn") return [3, "Done!"];
	return [0, ""];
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

// Agent output can only suggest work. Validate it before offering a preview.
export function proposedTasks(reply: string, profiles: { id: unknown; name: string }[]) {
	try {
		const data = JSON.parse(
			reply
				.trim()
				.replace(/^```(?:json)?\s*/i, "")
				.replace(/\s*```$/, ""),
		);
		if (!Array.isArray(data) || !data.length || data.length > 4) return;
		const tasks: { id: string; focus: string }[] = [];
		for (const item of data) {
			const who = profiles.find((p) => p.name === item?.name);
			if (
				!who ||
				tasks.some((t) => t.id === who.id) ||
				typeof item.focus !== "string" ||
				!item.focus.trim() ||
				item.focus.length > 300
			)
				return;
			tasks.push({ id: String(who.id), focus: item.focus.trim() });
		}
		return tasks;
	} catch {
		return;
	}
}

// Match complete handles, longest first, so @Ada Lovelace only addresses
// one person even if another teammate is named Ada.
export function mentions(text: string, profiles: Team["profiles"]) {
	if (!text.includes("@")) return [];
	const names = profiles
		.map((p) => ({ id: String(p.id), token: "@" + p.name.toLowerCase() }))
		.sort((a, b) => b.token.length - a.token.length);
	const value = " " + text.toLowerCase().replace(/\s/g, " ") + " ";
	const ids = new Set<string>();
	for (let i = 1; i < value.length; i++) {
		if (value[i] !== "@" || !/[ (]/.test(value[i - 1])) continue;
		const found = names.find(({ token }) => value.startsWith(token, i) && /[ ,.;:!?)]/.test(value[i + token.length]));
		if (found) {
			ids.add(found.id);
			i += found.token.length - 1;
		}
	}
	return [...ids];
}
