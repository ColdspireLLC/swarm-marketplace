// The Playbook: what every agent and Bud reads before it writes for the
// user. Rules of voice, a goal, who the user's audience is and what they
// offer, and what agents may do without asking. Kept in storage, as JSON.
import { storage } from "swarm";
import { commas } from "./fmt";
import { mine, zoneName } from "./zone";

export interface Rule {
	id: string;
	/** do: what to do; dont: what never to. */
	kind: "do" | "dont";
	title: string;
	detail: string;
	/** Who added it: "you", or the thread's agent that did, by name. */
	by: string;
	at: string;
}

export interface Goal {
	account: string;
	followers: number;
	/** YYYY-MM-DD. */
	by: string;
}

export interface Allow {
	/** Sweep at its times through Grok. */
	sweep: boolean;
	/** Agents schedule drafts on the calendar (else they stay unscheduled). */
	schedule: boolean;
	/** Draft a reply, Quote and the like start threads to write them. */
	threads: boolean;
	/** Agents change the Playbook without asking (else each change asks the user in its thread). */
	playbook: boolean;
}

export interface Playbook {
	about: string;
	rules: Rule[];
	goal: Goal | null;
	allow: Allow;
	/** The user's time zone, as "America/New_York": "" for their window's. */
	timeZone: string;
	/** Hours of the day sweeps run at, in that zone: 7 and 13 to start. */
	sweepAt: number[];
	/** Whether the first run's setup is done. */
	started: boolean;
}

const KEY = "playbook";

const DEFAULT: Playbook = {
	about: "",
	rules: [
		{ id: "r1", kind: "do", title: "Plain and specific", detail: "Say what changed and what it's like to use, with a number when there is one.", by: "you", at: "" },
		{ id: "r2", kind: "do", title: "Show the thing", detail: "A clip or a screenshot from real use, never a mock-up.", by: "you", at: "" },
		{ id: "r3", kind: "dont", title: "No hype, hashtags or bait", detail: "No \"game-changer\", strings of emoji, hashtags or engagement bait. Never call a feature out before it ships.", by: "you", at: "" },
	],
	goal: null,
	allow: { sweep: true, schedule: true, threads: true, playbook: false },
	timeZone: "",
	sweepAt: [7, 13],
	started: false,
};

export function playbook(): Playbook {
	const v = storage.get<Partial<Playbook>>(KEY);
	return { ...DEFAULT, ...(v ?? {}), allow: { ...DEFAULT.allow, ...(v?.allow ?? {}) } };
}

export function savePlaybook(ch: Partial<Playbook>): Playbook {
	const next = { ...playbook(), ...ch };
	storage.set(KEY, next);
	mine.picked = next.timeZone;
	return next;
}

export const ruleId = () => `r${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;

/** The Playbook as text: what swarm x playbook prints, and what a thread X starts is told. */
export function playbookText(p = playbook(), accounts: { handle: string; note: string; followers: number | null }[] = []): string {
	const lines: string[] = [];
	if (p.about) lines.push(`About: ${p.about}`, "");
	if (accounts.length) {
		lines.push("Accounts:");
		for (const a of accounts) lines.push(`- @${a.handle}${a.followers != null ? ` (${commas(a.followers)} followers)` : ""}${a.note ? `: ${a.note}` : ""}`);
		lines.push("");
	}
	if (p.goal) lines.push(`Goal: ${commas(p.goal.followers)} followers on @${p.goal.account} by ${p.goal.by}`, "");
	lines.push(`Times: the user's, in ${zoneName()}`, "");
	const dos = p.rules.filter((r) => r.kind === "do");
	const donts = p.rules.filter((r) => r.kind === "dont");
	if (dos.length) lines.push("Do:", ...dos.map((r) => `- ${r.title}${r.detail ? `: ${r.detail}` : ""}`), "");
	if (donts.length) lines.push("Don't:", ...donts.map((r) => `- ${r.title}${r.detail ? `: ${r.detail}` : ""}`), "");
	lines.push(
		"What agents may do without asking:",
		`- Schedule drafts: ${p.allow.schedule ? "yes" : "no, leave them unscheduled"}`,
		`- Change this Playbook: ${p.allow.playbook ? "yes" : "no, each change asks the user"}`,
		"- Post: never. The user posts every draft.",
	);
	return lines.join("\n").trim();
}
