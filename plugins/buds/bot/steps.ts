// A Bud's states and what each step of its work shows it doing: plain
// data and a rule, without the runtime, so a test reads them as they are.

/** The states, by their place in the studio's list: each one shown, as it means. */
export const STATE = {
	idle: 0,
	listening: 1,
	thinking: 2,
	done: 3,
	researching: 4,
	coding: 5,
	waiting: 6,
	sleeping: 7,
	reading: 8,
	testing: 9,
	error: 10,
	excited: 11,
	curious: 12,
	surprised: 13,
	relieved: 14,
	confused: 15,
} as const;

/** The states' names, as the studio lists them. */
export const STATE_NAMES = [
	"Idle",
	"Listening",
	"Thinking",
	"Done",
	"Researching",
	"Coding",
	"Waiting",
	"Sleeping",
	"Reading",
	"Testing",
	"Error",
	"Excited",
	"Curious",
	"Surprised",
	"Relieved",
	"Confused",
];

/**
 * What a step of the agent's work shows it doing, while the step runs:
 * reading, coding, testing or researching for a tool of that kind; its
 * own Swarm commands (its drive, its crew) are thinking, as is all
 * between its steps.
 */
/** A command that runs tests, as the common runners are called. */
const TESTS =
	/\b(test|tests|spec|unittest|vitest|jest|mocha|pytest|rspec|phpunit|ctest)\b|\b(go|cargo|npm|pnpm|yarn|bun|deno|swift|dotnet|mvn|gradle|make|mix|zig)( run)? test\b|-m (unittest|pytest)\b|\bci\/[\w.-]+\.sh\b/i;

export function stepState(kind: string, tool?: { Kind?: string; Title?: string; Input?: string; Summary?: string }): number | undefined {
	switch (kind) {
		case "user":
			return STATE.listening;
		case "thought":
			return STATE.thinking;
		case "assistant":
			return STATE.thinking;
		case "tool": {
			const k = tool?.Kind ?? "";
			const said = `${tool?.Title ?? ""} ${tool?.Input ?? ""} ${tool?.Summary ?? ""}`;
			if (k === "read") return STATE.reading;
			if (k === "edit" || k === "delete" || k === "move") return STATE.coding;
			if (k === "search" || k === "fetch") return STATE.researching;
			if (k === "execute") {
				const cmd = `${tool?.Input ?? ""}`.trim() || said.trim();
				if (/^(swarm|git (status|log|diff|show|branch|fetch))\b/.test(cmd)) return STATE.thinking;
				return TESTS.test(said) ? STATE.testing : STATE.coding;
			}
			return STATE.thinking;
		}
	}
	return undefined;
}
