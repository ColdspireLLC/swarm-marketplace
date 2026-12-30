// The issues created, and those whose labels changed, that other plugins
// follow from a cursor they keep (rpc's changes, `swarm flux changes`):
// each noted as it comes new to the copy (pulled, or taken from this
// plugin's own push), kept by since.ts, and read with what the issue is
// now. Plain, with no packages, so its tests call it as it is.
import type { Arrival } from "./since";

export type ChangeKind = "created" | "labelled";

/** An issue's change, as it's kept: by the sync version it was written at. */
export interface IssueArrival extends Arrival {
	issue: string;
	kind: ChangeKind;
	/** The labels it was given and those taken off, by id. Created: all it has. */
	added: string[];
	removed: string[];
	/** The member who made it, where that's known: an issue's creator, or this account for its own change. Flux's sync doesn't say who changed an issue. */
	by: string | null;
	at: string;
}

/** An issue's change, as `changes` answers it. */
export interface IssueChange {
	/** The change's own, to tell one given twice. */
	id: string;
	kind: ChangeKind;
	issue: {
		id: string;
		key: string;
		title: string;
		url: string;
		project: { key: string; name: string };
		status: string;
		priority: string;
		labels: string[];
	};
	/** The labels given and taken off, by name. */
	added: string[];
	removed: string[];
	by: { id: string; username: string; name: string } | null;
	at: string;
}

/** The most changes one call answers: a backlog drains over several. */
export const CHANGES_PAGE = 50;

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const labelsOf = (b: Record<string, unknown> | undefined) => (b && Array.isArray(b.labelIds) ? b.labelIds.filter((x): x is string => typeof x === "string") : []);

/**
 * What a write to an item did that `changes` tells: an issue that wasn't
 * there is created, one whose labels differ is labelled; anything else,
 * or an item that isn't an issue, nothing.
 */
export function issueChange(before: Record<string, unknown> | undefined, after: Record<string, unknown> | undefined): { kind: ChangeKind; added: string[]; removed: string[] } | null {
	if (!after || after.type !== "issue") return null;
	const now = labelsOf(after);
	if (!before || before.type !== "issue") return { kind: "created", added: now, removed: [] };
	const was = labelsOf(before);
	const added = now.filter((l) => !was.includes(l));
	const removed = was.filter((l) => !now.includes(l));
	return added.length || removed.length ? { kind: "labelled", added, removed } : null;
}

/** The arrival a change is kept as: its id the issue's and the version, so a write noted twice is noted once. */
export function arrivalOf(issue: string, v: number, change: NonNullable<ReturnType<typeof issueChange>>, by: string | null, at: string): IssueArrival {
	return { id: `${issue}@${v}`, v, issue, ...change, by, at };
}

/** What a caller gave changes, checked: the cursor it keeps, and a project's key to keep to. */
export function changesInput(input: unknown): { since?: string; project?: string } {
	const o = isObject(input) ? input : {};
	const out: { since?: string; project?: string } = {};
	if (o.since !== undefined && o.since !== null && o.since !== "") {
		if (typeof o.since !== "string") throw new Error("since is the cursor a call of changes gave, a string.");
		out.since = o.since;
	}
	if (o.project !== undefined && o.project !== null && o.project !== "") {
		if (typeof o.project !== "string") throw new Error("project is a Flux project's key, such as ABC.");
		out.project = o.project.trim();
	}
	return out;
}

/** A change in a line: "ABC-12 created, labels bug, customer", "ABC-12 labelled design" or "ABC-12 unlabelled bug". */
export function changeLine(c: IssueChange): string {
	if (c.kind === "created") return `${c.issue.key} created${c.issue.labels.length ? `, label${c.issue.labels.length === 1 ? "" : "s"} ${c.issue.labels.join(", ")}` : ""}`;
	const parts = [c.added.length ? `labelled ${c.added.join(", ")}` : "", c.removed.length ? `unlabelled ${c.removed.join(", ")}` : ""].filter(Boolean);
	return `${c.issue.key} ${parts.join(", ")}`;
}
