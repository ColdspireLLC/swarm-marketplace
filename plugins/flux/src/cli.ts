// `swarm flux …`: what agents (and people) read and update Flux with, as
// bb's `bb flux` (its src/server/cli.ts), the same commands, options and
// output. Run from an agent's shell, a command knows its thread
// (io.thread): an issue's key defaults to the thread's issue, a comment is
// its agent's, and start attaches the thread.
import { call, command, type CommandIO, type ThreadInfo } from "swarm";
import { agentLogo } from "./agentlogos";
import { MediaError, liftLocalMedia, uploadedLine, type Uploaded } from "./attach";
import type { CommentAgent } from "./agent";
import { changeLine } from "./changes";
import { describe } from "./client";
import type { Issue, IssuePatch, Label } from "./contract";
import { CLOSED_STATUSES, COLORS, PRIORITIES, PRIORITY_LABELS, PRIORITY_LEVEL, STATUS_DISPLAY_ORDER, STATUS_LABELS, parsePriority, parseStatus, type ColorName, type Priority, type Status } from "./flux";
import { issueContext, memberName, shortId, type Lookup } from "./prompt";
import { FluxNotFoundError, FluxNotReadyError, type Flux } from "./service";

export class CliError extends Error {
	constructor(message: string, readonly hint = "") {
		super(message);
	}
}

const STATUS_GLYPH: Record<Status, string> = { backlog: "◌", todo: "○", progress: "◐", review: "◑", complete: "●", canceled: "⊘" };
const PRIORITY_GLYPH: Record<Priority, string> = { urgent: "!!", high: "▲", medium: "■", low: "▼", none: "·" };
const STATUS_VALUES = "backlog, todo, progress, review, complete, canceled (aliases: in_progress, in_review, done, …)";

const pad = (v: string, w: number) => {
	const n = [...v].length;
	return n >= w ? v : v + " ".repeat(w - n);
};
const plural = (n: number, noun: string) => `${n} ${noun}${n === 1 ? "" : "s"}`;

// ---- Arguments ----

interface Spec {
	[name: string]: { type: "string" | "boolean" | "list"; short?: string; aliases?: string[] };
}

/** Parses argv by spec: --name value, --name=value, -s value, lists repeatable and comma-split. */
export function parse(argv: string[], spec: Spec) {
	const values: Record<string, string | boolean | string[] | undefined> = {};
	const positionals: string[] = [];
	const byName = new Map<string, string>();
	for (const [name, s] of Object.entries(spec)) {
		byName.set(`--${name}`, name);
		if (s.short) byName.set(`-${s.short}`, name);
		for (const a of s.aliases ?? []) byName.set(`--${a}`, name);
		if (s.type === "list") values[name] = [];
		if (s.type === "boolean") values[name] = false;
	}
	for (let i = 0; i < argv.length; i++) {
		const arg = argv[i]!;
		if (arg === "--") {
			positionals.push(...argv.slice(i + 1));
			break;
		}
		if (!arg.startsWith("-") || arg === "-") {
			positionals.push(arg);
			continue;
		}
		let [flag, inline] = arg.includes("=") ? [arg.slice(0, arg.indexOf("=")), arg.slice(arg.indexOf("=") + 1)] : [arg, undefined];
		const name = byName.get(flag!);
		if (!name) throw new CliError(`unknown option ${flag}`, "Run swarm flux help for the commands and their options.");
		const s = spec[name]!;
		if (s.type === "boolean") {
			values[name] = inline === undefined ? true : inline !== "false";
			continue;
		}
		const value = inline ?? argv[++i];
		if (value === undefined) throw new CliError(`${flag} takes a value`);
		if (s.type === "list") (values[name] as string[]).push(...value.split(",").map((v) => v.trim()).filter(Boolean));
		else values[name] = value;
	}
	return { values, positionals };
}

const str = (v: unknown) => (typeof v === "string" ? v : undefined);
const list = (v: unknown) => (Array.isArray(v) ? (v as string[]) : []);

// ---- The commands ----

export interface Context {
	thread: string;
	/** The Swarm project of the thread, "" for none. */
	project: string;
	agent: CommentAgent | null;
}

/** What a thread is, for its commands: its project, and its agent for comments. */
/**
 * A thread without its timeline, which can be tens of MB, past what a
 * plugin's memory takes: ThreadInfo, or from a Swarm before it the whole
 * thread's.
 */
async function threadInfo(thread: string): Promise<ThreadInfo> {
	try {
		return await call("ThreadInfo", { thread });
	} catch {
		const d = await call("Thread", { thread });
		return { ...d.info, machine: d.thread?.machine ?? "" };
	}
}

async function context(io: CommandIO): Promise<Context> {
	if (!io.thread) return { thread: "", project: "", agent: null };
	try {
		const d = { info: await threadInfo(io.thread) };
		const names: Record<string, string> = { claude: "Claude Code", grok: "Grok Build", fake: "Demo agent" };
		return {
			thread: io.thread,
			project: d.info.project,
			// Its mark too, so Flux, and bb, draw the agent as Swarm does.
			agent: { name: names[d.info.provider] ?? d.info.provider, provider: d.info.provider, threadId: io.thread, ...agentLogo(d.info.provider) },
		};
	} catch {
		return { thread: io.thread, project: "", agent: null };
	}
}

function statusOrThrow(v: string): Status {
	const s = parseStatus(v);
	if (!s) throw new CliError(`unknown status "${v}"`, `Use one of: ${STATUS_VALUES}.`);
	return s;
}

function priorityOrThrow(v: string): Priority {
	const p = parsePriority(v);
	if (!p) throw new CliError(`unknown priority "${v}"`, `Use one of: ${PRIORITIES.join(", ")}.`);
	return p;
}

export function issueLine(issue: Issue, names: Lookup): string {
	const assignees = issue.assigneeIds
		.map((id) => names.members.find((m) => m.id === id)?.username)
		.filter(Boolean)
		.map((u) => `@${u}`)
		.join(" ");
	const labels = issue.labelIds
		.map((id) => names.labels.find((l) => l.id === id)?.name)
		.filter(Boolean)
		.map((n) => `[${n}]`)
		.join(" ");
	const subs = issue.subIssueCount ? ` (${issue.subIssueDoneCount}/${issue.subIssueCount})` : "";
	const agents = issue.threadIds.length ? " ⚡" : "";
	return [pad(issue.key, 9), `${STATUS_GLYPH[issue.status]} ${pad(STATUS_LABELS[issue.status], 11)}`, pad(PRIORITY_GLYPH[issue.priority], 2), `${issue.title}${subs}${agents}`, assignees, labels].filter(Boolean).join("  ");
}

export const USAGE = `swarm flux — Read and update Flux issues

Issue keys look like ABC-12. Run from an agent's thread attached to an
issue, commands that take a key default to that issue.

Commands:
  swarm flux status             The Flux connection, workspace, and signed-in account
  swarm flux list               Issues, open ones first, grouped by status
  swarm flux show [ISSUE]       An issue with its description, sub-issues, and comments
  swarm flux create             Create an issue (--start to attach this thread to it)
  swarm flux update [ISSUE]     Change an issue's status, priority, assignees, labels, title, description, due date, or parent
  swarm flux comment [ISSUE]    Comment on an issue in Markdown; @username notifies people
                                (--edit ID --body MD to change one of yours, --delete ID to remove it;
                                show prints each comment's ID)
  swarm flux comments           The comments new since --since CURSOR, oldest first, and the cursor past
                                them; without --since, a cursor for now
  swarm flux start ISSUE        Attach this thread to an issue and move it to In Progress
  swarm flux detach [ISSUE]     Detach this thread from an issue
  swarm flux projects           Flux projects and the Swarm projects they're linked to
  swarm flux link KEY           Link a Flux project to this thread's Swarm project (--none to unlink)
  swarm flux labels [create NAME [--color C]]  Workspace labels, or make one
  swarm flux members            Workspace members and their @usernames
  swarm flux open [ISSUE]       Print an issue's link in Flux

Pictures and videos: in --description and --body, a Markdown image whose
address is a file's path, not a URL, uploads that file to Flux and shows
it there: ![The fixed sign-in](shots/sign-in.png), ![](\$TMPDIR/flow.mp4).
PNG, JPEG, GIF or WebP up to 25 MB; MP4, MOV or WebM up to 1 GB.

Every connected workspace stays synced, the one selected in the window or
not. Every command takes --json, and --flux NAME (a workspace's name or
slug) to use one; \`swarm flux status\` lists them. Without it, a command
uses the workspace of this thread's issue, else the one whose project is
linked to this Swarm project, else the selected one; an issue or project
key from another workspace is found there.`;

/** Which connection holds what, by id, for a command that doesn't say --flux. */
export interface Owners {
	/** The one a thread's issues are in, which a command run from that thread uses. */
	ofThread(thread: string): string | undefined;
	/** The one an issue key is in, used when the one in use hasn't it. */
	ofIssue(ref: string): string | undefined;
	/** The one with a Flux project by key or name, used when the one in use hasn't it. */
	ofProject?(ref: string): string | undefined;
	/** The one with a project linked to a Swarm project, which a command run from its threads uses. */
	ofSwarmProject?(project: string): string | undefined;
	/** Every connection set up, for status to list. */
	all?(): Flux[];
	/** The active one's id. */
	active?(): string;
}

/** resolve finds a connection by name, the active one for none. */
export function registerCli(resolve: (name?: string) => Flux, owners: Owners = { ofThread: () => undefined, ofIssue: () => undefined }) {
	let picked: string | undefined;
	/** Whether the command said --flux, so stays on it. */
	let chosen = false;
	const flux: Flux = new Proxy({} as Flux, {
		get(_target, prop) {
			const current = resolve(picked);
			const value = Reflect.get(current, prop, current) as unknown;
			return typeof value === "function" ? (value as (...args: unknown[]) => unknown).bind(current) : value;
		},
	});
	const json = (io: CommandIO, v: unknown) => io.print(JSON.stringify(v, null, 2));

	/** Runs a command, Flux's errors said as the command line's. */
	// Markdown from the command line with the files its images name by path
	// uploaded to Flux, their URLs in the paths' place (attach.ts).
	const withMedia = async (markdown: string, io: CommandIO, entity: "issue_image" | "comment_image"): Promise<{ markdown: string; uploaded: Uploaded[] }> => {
		try {
			return await liftLocalMedia(markdown, io, (send, type, name) => flux.uploadSent(send, type, name, entity));
		} catch (e) {
			if (e instanceof MediaError) throw new CliError(e.message, e.hint);
			throw e;
		}
	};

	const guarded = (name: string, fn: (args: string[], io: CommandIO, ctx: Context) => Promise<void | number>) => {
		command(name, async (args, io) => {
			try {
				const taken = takeFlux(args);
				picked = taken.name;
				chosen = picked !== undefined;
				args = taken.args;
				const ctx = await context(io);
				if (!chosen && ctx.thread) picked = owners.ofThread(ctx.thread);
				if (!chosen && !picked && ctx.project) picked = owners.ofSwarmProject?.(ctx.project);
				if (name !== "status") await flux.whenReady();
				return await fn(args, io, ctx);
			} catch (e) {
				if (e instanceof CliError) {
					io.error(`Error: ${e.message}${e.hint ? `\n${e.hint}` : ""}`);
					return 2;
				}
				if (e instanceof FluxNotReadyError) io.error(`Error: ${e.message}\nSet Flux's URL and an API token in Settings, Plugins, Flux, then run swarm flux status.`);
				else if (e instanceof FluxNotFoundError) io.error(`Error: ${e.message}`);
				else io.error(`Error: ${describe(e)}`);
				return 1;
			} finally {
				picked = undefined;
				chosen = false;
			}
		});
	};

function takeFlux(args: string[]): { name?: string; args: string[] } {
	const rest: string[] = [];
	let name: string | undefined;
	for (let i = 0; i < args.length; i++) {
		const arg = args[i]!;
		if (arg === "--flux" || arg === "--connection") {
			name = args[++i];
			if (!name) throw new CliError("--flux takes the connection's name");
			continue;
		}
		if (arg.startsWith("--flux=")) {
			name = arg.slice("--flux=".length);
			continue;
		}
		rest.push(arg);
	}
	return { name, args: rest };
}

	const lookup = (): Lookup => ({ baseUrl: flux.baseUrl, members: flux.memberList(), labels: flux.labels(), projects: flux.projects() });

	/** An issue by key, in the connection in use, else in the one that has it unless --flux said which. */
	const issueByRef = (ref: string): Issue => {
		if (!chosen && !flux.findIssue(ref)) {
			const owner = owners.ofIssue(ref);
			if (owner) picked = owner;
		}
		return flux.requireIssue(ref);
	};

	const issueFromArg = (ref: string | undefined, ctx: Context): Issue => {
		if (ref) return issueByRef(ref);
		const attached = ctx.thread ? flux.issuesOfThread(ctx.thread) : [];
		if (attached.length === 1) return attached[0]!;
		throw new CliError(attached.length > 1 ? `this thread is attached to ${attached.map((i) => i.key).join(", ")}; say which one` : "missing issue key", "Pass an issue key such as ABC-12.");
	};

	/** One of an issue's comments by its id, or the start of it as `show` prints it. */
	const commentOf = (issue: Issue, ref: string) => {
		const want = ref.trim().toLowerCase();
		const hint = `Run \`swarm flux show ${issue.key}\` for its comments' ids.`;
		if (!want) throw new CliError("which comment?", hint);
		const comments = flux.comments(issue.id);
		const exact = comments.find((c) => c.id.toLowerCase() === want);
		if (exact) return exact;
		const found = comments.filter((c) => c.id.toLowerCase().startsWith(want));
		if (found.length === 1) return found[0]!;
		throw new CliError(found.length ? `"${ref}" is the start of several comments on ${issue.key}` : `no comment "${ref}" on ${issue.key}`, hint);
	};

	const projectFromOption = (v: string | undefined, ctx: Context) => {
		if (v) {
			if (!chosen && !flux.findProject(v)) picked = owners.ofProject?.(v) ?? picked;
			const p = flux.findProject(v);
			if (!p) throw new CliError(`no Flux project "${v}"`, "Run `swarm flux projects` to list project keys.");
			return p;
		}
		return ctx.project ? flux.projectOfSwarm(ctx.project) : null;
	};

	const memberIds = (values: string[]) =>
		values.map((v) => {
			if (v.toLowerCase() === "none") return "";
			const m = flux.findMember(v);
			if (!m) throw new CliError(`no workspace member "${v}"`, "Run `swarm flux members` for usernames; `me` means you.");
			return m.id;
		});

	const labelIds = (values: string[], hint = "Run `swarm flux labels` to list labels.") =>
		values.map((v) => {
			const l = flux.findLabel(v);
			if (!l) throw new CliError(`no label "${v}"`, hint);
			return l.id;
		});

	const addedLabelIds = async (values: string[], create: boolean) => {
		if (!create) return { ids: labelIds(values, "Run `swarm flux labels` to list labels, or add --create-labels to create it."), created: [] as Label[] };
		const ids: string[] = [];
		const created: Label[] = [];
		for (const v of values) {
			let l = flux.findLabel(v);
			if (!l) {
				l = await flux.createLabel(v);
				created.push(l);
			}
			ids.push(l.id);
		}
		return { ids, created };
	};
	const createdLine = (created: Label[]) => (created.length ? [`Created ${created.length === 1 ? "label" : "labels"} ${created.map((l) => l.name).join(", ")}.`] : []);

	command("help", (_a, io) => io.print(USAGE));

	guarded("status", async (args, io) => {
		const c = flux.connection();
		const others = (owners.all?.() ?? []).filter((f) => f.id !== c.id).map((f) => ({ id: f.id, state: f.state, workspace: f.workspace, active: f.id === owners.active?.() }));
		if (args.includes("--json")) return json(io, { ...c, others });
		const lines = [`Flux: ${c.state}${c.message ? ` — ${c.message}` : ""}`];
		if (c.baseUrl) lines.push(`Server: ${c.baseUrl}`);
		if (c.workspace) lines.push(`Workspace: ${c.workspace.name}`);
		if (c.me) lines.push(`Signed in as: ${c.me.name} (@${c.me.username})`);
		lines.push(`Issues synced: ${c.issueCount}`);
		if (c.pending.length) {
			lines.push("Waiting to send:");
			for (const item of c.pending) lines.push(`  ${item.label}`);
		}
		if (others.length) {
			lines.push("", "Other workspaces (pass --flux NAME to use one; an issue key or project key finds its own):");
			for (const o of others) lines.push(`  ${pad(o.workspace?.name ?? o.id, 20)} --flux ${o.workspace?.slug || o.id}  ${o.state}${o.active ? "  (active in the window)" : ""}`);
		}
		io.print(lines.join("\n"));
	});

	guarded("list", async (args, io, ctx) => {
		const { values: o } = parse(args, {
			project: { type: "string" },
			status: { type: "list" },
			assignee: { type: "list", aliases: ["assigned"] },
			label: { type: "list" },
			priority: { type: "list" },
			search: { type: "string", short: "q", aliases: ["query"] },
			all: { type: "boolean" },
			"all-projects": { type: "boolean" },
			limit: { type: "string" },
			json: { type: "boolean" },
		});
		const project = o["all-projects"] ? null : projectFromOption(str(o.project), ctx);
		const statuses = new Set(list(o.status).map(statusOrThrow));
		const priorities = new Set(list(o.priority).map(priorityOrThrow));
		const assignees = new Set(memberIds(list(o.assignee)));
		const labels = labelIds(list(o.label));
		const needle = str(o.search)?.trim().toLowerCase();
		const limit = Math.min(Math.max(Number(str(o.limit) ?? 50) || 50, 1), 500);
		let issues = flux.issues().filter((i) => {
			if (project && i.projectId !== project.id) return false;
			if (statuses.size > 0) {
				if (!statuses.has(i.status)) return false;
			} else if (!o.all && CLOSED_STATUSES.has(i.status)) return false;
			if (priorities.size > 0 && !priorities.has(i.priority)) return false;
			if (assignees.size > 0) {
				const unassigned = assignees.has("") && i.assigneeIds.length === 0;
				if (!unassigned && !i.assigneeIds.some((id) => assignees.has(id))) return false;
			}
			if (labels.some((id) => !i.labelIds.includes(id))) return false;
			if (needle && !i.key.toLowerCase().includes(needle) && !i.title.toLowerCase().includes(needle)) return false;
			return true;
		});
		issues.sort((a, b) => STATUS_DISPLAY_ORDER.indexOf(a.status) - STATUS_DISPLAY_ORDER.indexOf(b.status) || PRIORITY_LEVEL[b.priority] - PRIORITY_LEVEL[a.priority] || b.updatedAt.localeCompare(a.updatedAt));
		const total = issues.length;
		issues = issues.slice(0, limit);
		if (o.json) return json(io, { issues, total, project: project?.key ?? null });
		if (total === 0) return io.print(project ? `No matching issues in ${project.key}.${o.all ? "" : " Add --all to include closed ones."}` : "No matching issues.");
		const names = lookup();
		const lines = [project ? `${project.name} (${project.key})` : "All projects", "", ...issues.map((i) => issueLine(i, names))];
		if (total > issues.length) lines.push("", `…and ${total - issues.length} more. Raise --limit or narrow the filters.`);
		io.print(lines.join("\n"));
	});

	guarded("show", async (args, io, ctx) => {
		const { values: o, positionals } = parse(args, { json: { type: "boolean" } });
		const issue = issueFromArg(positionals[0], ctx);
		const detail = flux.detail(issue.id);
		if (o.json) return json(io, detail);
		io.print(issueContext(detail, lookup()) + (issue.threadIds.length ? `\n\nSwarm threads: ${issue.threadIds.join(", ")}` : ""));
	});

	guarded("create", async (args, io, ctx) => {
		const { values: o } = parse(args, {
			title: { type: "string", short: "t" },
			project: { type: "string" },
			description: { type: "string", short: "d", aliases: ["body"] },
			status: { type: "string" },
			priority: { type: "string" },
			assignee: { type: "list", aliases: ["assign", "assignees"] },
			label: { type: "list" },
			"create-labels": { type: "boolean", aliases: ["create-label"] },
			parent: { type: "string" },
			start: { type: "boolean" },
			json: { type: "boolean" },
		});
		const title = str(o.title)?.trim();
		if (!title) throw new CliError("--title is required", 'swarm flux create --title "…" [--project KEY]');
		// Checked before the issue exists, so a failed --start doesn't leave one behind.
		if (o.start && !ctx.thread) throw new CliError("not running in a Swarm thread", "Run this from an agent's thread, or leave out --start.");
		if (o["create-labels"] && list(o.label).length === 0) throw new CliError("--create-labels needs --label");
		const parent = str(o.parent) ? issueByRef(str(o.parent)!) : null;
		const project = projectFromOption(str(o.project), ctx) ?? (parent ? flux.projects().find((p) => p.id === parent.projectId) ?? null : null);
		if (!project) throw new CliError("which project?", "Add --project <KEY>. `swarm flux projects` lists them; `swarm flux link KEY` makes one this Swarm project's default.");
		const status = str(o.status) ? statusOrThrow(str(o.status)!) : undefined;
		const priority = str(o.priority) ? priorityOrThrow(str(o.priority)!) : undefined;
		const assigneeIds = memberIds(list(o.assignee)).filter(Boolean);
		const labels = await addedLabelIds(list(o.label), !!o["create-labels"]);
		const description = str(o.description) === undefined ? null : await withMedia(str(o.description)!, io, "issue_image");
		const created = await flux.createIssue({ projectId: project.id, title, descriptionMarkdown: description?.markdown, status, priority, assigneeIds, labelIds: labels.ids, parentId: parent?.id ?? null });
		const issue = o.start ? await flux.attach(created.id, ctx.thread, true) : created;
		if (o.json) return json(io, issue);
		const attached = o.start ? [`Attached this thread to it (${STATUS_LABELS[issue.status]}).`] : [];
		io.print([...createdLine(labels.created), ...uploadedLine(description?.uploaded ?? []), `Created ${issue.key} · ${issue.title}`, flux.issueUrl(issue), ...attached].join("\n"));
	});

	guarded("update", async (args, io, ctx) => {
		const { values: o, positionals } = parse(args, {
			status: { type: "string", short: "s" },
			priority: { type: "string", short: "p" },
			title: { type: "string" },
			description: { type: "string", short: "d" },
			assign: { type: "list", aliases: ["assignee", "add-assignee"] },
			unassign: { type: "list", aliases: ["remove-assignee"] },
			"add-label": { type: "list", aliases: ["label"] },
			"create-labels": { type: "boolean", aliases: ["create-label"] },
			"remove-label": { type: "list" },
			due: { type: "string" },
			parent: { type: "string" },
			json: { type: "boolean" },
		});
		const issue = issueFromArg(positionals[0], ctx);
		const patch: IssuePatch = {};
		const desc = str(o.description);
		if (str(o.status)) patch.status = statusOrThrow(str(o.status)!);
		if (str(o.priority)) patch.priority = priorityOrThrow(str(o.priority)!);
		if (str(o.title)) patch.title = str(o.title)!.trim();
		if (list(o.assign).length || list(o.unassign).length) {
			const clearAll = list(o.unassign).some((v) => v.toLowerCase() === "all");
			const removed = new Set(memberIds(list(o.unassign).filter((v) => v.toLowerCase() !== "all")));
			patch.assigneeIds = [...(clearAll ? [] : issue.assigneeIds.filter((id) => !removed.has(id))), ...memberIds(list(o.assign)).filter(Boolean)];
		}
		const due = str(o.due);
		if (due) {
			if (due.toLowerCase() === "none") patch.dueDate = null;
			else if (/^\d{4}-\d{2}-\d{2}$/.test(due)) patch.dueDate = due;
			else throw new CliError(`invalid due date "${due}"`, "Use YYYY-MM-DD or `none`.");
		}
		if (str(o.parent)) patch.parentId = str(o.parent)!.toLowerCase() === "none" ? null : flux.requireIssue(str(o.parent)!).id;
		let created: Label[] = [];
		if (list(o["add-label"]).length || list(o["remove-label"]).length) {
			const removed = new Set(labelIds(list(o["remove-label"])));
			const added = await addedLabelIds(list(o["add-label"]), !!o["create-labels"]);
			created = added.created;
			patch.labelIds = [...issue.labelIds.filter((id) => !removed.has(id)), ...added.ids];
		}
		if (Object.keys(patch).length === 0 && desc === undefined) {
			throw new CliError("nothing to change", "Give --status, --priority, --title, --description, --assign, --unassign, --add-label, --remove-label, --due or --parent.");
		}
		const description = desc === undefined ? null : await withMedia(desc, io, "issue_image");
		if (description) await flux.replaceDescription(issue.id, description.markdown);
		const updated = Object.keys(patch).length ? await flux.updateIssue(issue.id, patch) : flux.issue(issue.id)!;
		if (o.json) return json(io, updated);
		const names = lookup();
		const changes = [
			desc !== undefined && "description",
			patch.status && `status → ${STATUS_LABELS[updated.status]}`,
			patch.priority && `priority → ${PRIORITY_LABELS[updated.priority]}`,
			patch.title && `title → ${updated.title}`,
			patch.assigneeIds && `assignees → ${updated.assigneeIds.length ? updated.assigneeIds.map((id) => memberName(names, id)).join(", ") : "none"}`,
			patch.labelIds && `labels → ${updated.labelIds.map((id) => flux.labels().find((l) => l.id === id)?.name).filter(Boolean).join(", ") || "none"}`,
			patch.dueDate !== undefined && `due → ${updated.dueDate ?? "none"}`,
			patch.parentId !== undefined && `parent → ${updated.parentId ? flux.issue(updated.parentId)?.key : "none"}`,
		].filter(Boolean);
		io.print([...createdLine(created), ...uploadedLine(description?.uploaded ?? []), `Updated ${updated.key}: ${changes.join("; ")}`].join("\n"));
	});

	guarded("comment", async (args, io, ctx) => {
		const { values: o, positionals } = parse(args, { body: { type: "string", short: "b", aliases: ["message", "text"] }, m: { type: "string" }, edit: { type: "string" }, delete: { type: "string" }, json: { type: "boolean" } });
		const issue = issueFromArg(positionals[0], ctx);
		const body = str(o.body) ?? str(o.m) ?? "";
		if (str(o.edit) !== undefined && str(o.delete) !== undefined) throw new CliError("--edit or --delete, not both");
		if (str(o.delete) !== undefined) {
			const comment = commentOf(issue, str(o.delete)!);
			await flux.deleteComment(comment.id);
			if (o.json) return json(io, { deleted: comment.id });
			return io.print(`Deleted comment ${shortId(comment.id)} on ${issue.key}.`);
		}
		if (!body.trim()) throw new CliError("comment body is empty", str(o.edit) !== undefined ? 'swarm flux comment ABC-12 --edit ID --body "…"' : 'swarm flux comment ABC-12 --body "…"');
		if (str(o.edit) !== undefined) {
			const comment = commentOf(issue, str(o.edit)!);
			const text = await withMedia(body, io, "comment_image");
			await flux.updateComment(comment.id, text.markdown);
			const edited = flux.comments(issue.id).find((c) => c.id === comment.id) ?? comment;
			if (o.json) return json(io, edited);
			return io.print([...uploadedLine(text.uploaded), `Edited comment ${shortId(comment.id)} on ${issue.key}. ${flux.issueUrl(issue)}`].join("\n"));
		}
		const text = await withMedia(body, io, "comment_image");
		const comment = await flux.addComment(issue.id, text.markdown, ctx.agent);
		if (o.json) return json(io, comment);
		io.print([...uploadedLine(text.uploaded), `Commented on ${issue.key} (${comment.markdown.length} characters). ${flux.issueUrl(issue)}`].join("\n"));
	});

	// What other plugins follow with rpc's comments (rpc.ts), for a script to.
	guarded("comments", async (args, io) => {
		const { values: o } = parse(args, { since: { type: "string" }, json: { type: "boolean" } });
		const got = flux.newComments(str(o.since) || undefined);
		if (o.json) return json(io, got);
		const lines = got.comments.map((c) => {
			const who = c.author ? `${c.author.name} (@${c.author.username})` : "Someone";
			const text = c.markdown.replace(/\s+/g, " ").trim();
			return `${pad(c.issue.key, 9)} ${c.agent ? `${c.agent.name} for ${who}` : who}: ${text.length > 100 ? `${text.slice(0, 99)}…` : text}`;
		});
		if (!str(o.since)) lines.push("No comments before now are given: pass this cursor as --since to read the ones that come after it.");
		else if (!lines.length) lines.push("No new comments.");
		lines.push(`Cursor: ${got.cursor}`);
		io.print(lines.join("\n"));
	});

	// What other plugins follow with rpc's changes (changes.ts), for a script to.
	guarded("changes", async (args, io) => {
		const { values: o } = parse(args, { since: { type: "string" }, project: { type: "string" }, json: { type: "boolean" } });
		const got = flux.issueChanges(str(o.since) || undefined, str(o.project) || undefined);
		if (o.json) return json(io, got);
		const lines = got.changes.map((c) => {
			const title = c.issue.title.length > 80 ? `${c.issue.title.slice(0, 79)}…` : c.issue.title;
			return `${changeLine(c)}${c.by ? ` by @${c.by.username}` : ""}: ${title}`;
		});
		if (!str(o.since)) lines.push("No changes before now are given: pass this cursor as --since to read the ones that come after it.");
		else if (!lines.length) lines.push("No issues created or relabelled.");
		else if (got.more) lines.push("More since: pass this cursor as --since again.");
		lines.push(`Cursor: ${got.cursor}`);
		io.print(lines.join("\n"));
	});

	guarded("start", async (args, io, ctx) => {
		const { values: o, positionals } = parse(args, { "keep-status": { type: "boolean" }, json: { type: "boolean" } });
		if (!ctx.thread) throw new CliError("not running in a Swarm thread", "Run this from an agent's thread, or attach from the thread's Flux panel.");
		if (!positionals[0]) throw new CliError("missing issue key", "Pass an issue key such as ABC-12.");
		const issue = issueByRef(positionals[0]);
		const updated = await flux.attach(issue.id, ctx.thread, !o["keep-status"]);
		if (o.json) return json(io, updated);
		io.print(`Attached this thread to ${updated.key} (${STATUS_LABELS[updated.status]}). Run \`swarm flux show\` to read it.`);
	});

	guarded("detach", async (args, io, ctx) => {
		const { values: o, positionals } = parse(args, { thread: { type: "string" } });
		const thread = str(o.thread) ?? ctx.thread;
		if (!thread) throw new CliError("which thread?", "Run this from the thread, or pass --thread ID.");
		if (!chosen && thread !== ctx.thread) picked = owners.ofThread(thread) ?? picked;
		const issue = positionals[0] ? issueByRef(positionals[0]) : issueFromArg(undefined, { ...ctx, thread });
		flux.detach(issue.id, thread);
		io.print(`Detached ${thread} from ${issue.key}.`);
	});

	guarded("projects", async (args, io) => {
		const projects = flux.projects();
		if (args.includes("--json")) return json(io, { projects });
		const issues = flux.issues();
		io.print(
			projects
				.map((p) => {
					const open = issues.filter((i) => i.projectId === p.id && !CLOSED_STATUSES.has(i.status)).length;
					return `${pad(p.key, 6)} ${pad(p.name, 28)} ${pad(`${open} open`, 9)} ${p.swarmProjectId ? `→ ${p.swarmProjectId}` : ""}`.trimEnd();
				})
				.join("\n") || "No projects.",
		);
	});

	guarded("link", async (args, io, ctx) => {
		const { values: o, positionals } = parse(args, { project: { type: "string" }, none: { type: "boolean" } });
		if (positionals[0] && !chosen && !flux.findProject(positionals[0])) picked = owners.ofProject?.(positionals[0]) ?? picked;
		const p = positionals[0] ? flux.findProject(positionals[0]) : null;
		if (!p) throw new CliError(positionals[0] ? `no Flux project "${positionals[0]}"` : "which Flux project?", "Run `swarm flux projects` to list project keys.");
		if (o.none) {
			flux.link(p.id, null);
			return io.print(`Unlinked ${p.key}.`);
		}
		const swarmProject = str(o.project) ?? ctx.project;
		if (!swarmProject) throw new CliError("which Swarm project?", "Run this from a thread of the project, or pass --project ID.");
		flux.link(p.id, swarmProject);
		io.print(`Linked ${p.key} to ${swarmProject}.`);
	});

	guarded("labels", async (args, io) => {
		const { values: o, positionals } = parse(args, { color: { type: "string" }, json: { type: "boolean" } });
		if (positionals[0] === "create" || positionals[0] === "new" || positionals[0] === "add") {
			const name = positionals.slice(1).join(" ").trim();
			if (!name) throw new CliError("label name is empty");
			if (name.includes(",")) throw new CliError(`label name "${name}" has a comma`, "--label splits on commas, so it couldn't name this label.");
			const color = str(o.color);
			if (color && !(COLORS as readonly string[]).includes(color)) throw new CliError(`unknown color "${color}"`, `Use one of: ${COLORS.join(", ")}.`);
			const existing = flux.findLabel(name);
			const label = existing ?? (await flux.createLabel(name, color as ColorName | undefined));
			if (o.json) return json(io, { label, created: !existing });
			return io.print(existing ? `Label ${label.name} already exists (${label.color}).` : `Created label ${label.name} (${label.color}).`);
		}
		const labels = flux.labels();
		if (o.json) return json(io, { labels });
		io.print(labels.length ? labels.map((l) => l.name).join("\n") : "No labels.");
	});

	guarded("members", async (args, io) => {
		const members = flux.memberList();
		if (args.includes("--json")) return json(io, { members });
		io.print(members.map((m) => `${pad(`@${m.username}`, 20)} ${m.name}${m.id === flux.me?.id ? " (you)" : ""}`).join("\n"));
	});

	guarded("open", async (args, io, ctx) => {
		const issue = issueFromArg(args.find((a) => !a.startsWith("-")), ctx);
		io.print(flux.issueUrl(issue));
	});
}
