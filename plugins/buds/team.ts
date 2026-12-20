import { files, imageOption } from "./attachments";
import { checkSlack, connections, receipts } from "./delivery";
import { conversation, changes, messageTeam, handoff } from "./conversation";
import { pruneNotes, shared, updateNotes } from "./collaboration";
import { members, propose, follow, dispatch, stopWork, recap, synthesize } from "./requests";
import { digest } from "./digest";
import { history, markReviewed, review, routine, routines, sampleJob, syncJobs } from "./work";
import { editsAllowed, setApproval, assigned, bind, links, prune, brief } from "./bindings";
import { launch } from "./agents";
import { call, storage, PluginCliError, defineCli } from "swarm";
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
	prune(next);
	pruneNotes(next);
	syncJobs(next);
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
export function commands(changed: (next: Team) => void) {
	const find = (name: unknown) => {
		const bud = read().profiles.find((v) => v.name.trim().toLowerCase() === String(name).trim().toLowerCase());
		if (!bud) throw new PluginCliError("Unknown bot.", { code: "name" });
		return bud;
	};
	const user = (io: { user: boolean }) => {
		if (!io.user) throw new PluginCliError("Only the user can manage Buds profiles and assignments.", { code: "user" });
	};
	const name = [{ name: "name", required: true }];
	defineCli({
		summary: "Manage Buds profiles, threads and project assignments.",
		commands: {
			conversation: {
				summary: "Read the latest messages and activity in a Buds conversation",
				options: { thread: { type: "string", required: true }, file: { type: "string" } },
				run: async ({ options: o }, io) => {
					user(io);
					const id = String(o.thread);
					return { stdout: JSON.stringify(o.file ? await changes(id, String(o.file)) : await conversation(id)) + "\n" };
				},
			},
			message: {
				summary: "Send a follow-up to selected members of one request",
				options: {
					image: imageOption,
					thread: { type: "string", required: true },
					names: { type: "string", required: true },
					task: { type: "string", required: true, stdin: true },
				},
				run: async ({ options: o }, io) => {
					user(io);
					const id = String(o.thread);
					const targets = String(o.names)
						.split(",")
						.map((n) => {
							const bud = String(find(n.trim()).id),
								row = members(id).find((j) => j.bud === bud);
							if (!row) throw Error("Choose a member of this request.");
							return { thread: row.thread, bud };
						});
					return { stdout: JSON.stringify(await messageTeam(id, targets, String(o.task), await files(io, o.image))) + "\n" };
				},
			},
			handoff: {
				summary: "Give a Bud a completed reply and a new task",
				positionals: name,
				options: { thread: { type: "string", required: true }, task: { type: "string", required: true, stdin: true } },
				run: async ({ positionals, options: o }, io) => {
					user(io);
					return {
						stdout: JSON.stringify(await handoff(String(o.thread), String(find(positionals.name).id), String(o.task))) + "\n",
					};
				},
			},
			shared: {
				summary: "Read or update shared project notes",
				options: {
					project: { type: "string", required: true },
					names: { type: "string" },
					text: { type: "string", stdin: true },
					clear: { type: "boolean" },
				},
				run: async ({ options: o }, io) => {
					user(io);
					const project = String(o.project);
					const result =
						o.clear || o.text !== undefined
							? await updateNotes(read(), {
									project,
									ids: o.clear
										? []
										: String(o.names || "")
												.split(",")
												.map((n) => String(find(n.trim()).id)),
									text: o.clear ? "" : String(o.text),
								})
							: shared(project);
					return { stdout: JSON.stringify(result) + "\n" };
				},
			},
			plan: {
				summary: "Ask a Bud to propose assignments for review",
				positionals: name,
				options: { project: { type: "string", required: true }, task: { type: "string", required: true, stdin: true } },
				run: async ({ positionals, options: o }, io) => {
					user(io);
					return {
						stdout: JSON.stringify(await propose(String(find(positionals.name).id), String(o.project), String(o.task))) + "\n",
					};
				},
			},
			reply: {
				summary: "Follow up on an assigned thread",
				positionals: name,
				options: { thread: { type: "string", required: true }, task: { type: "string", required: true, stdin: true } },
				run: async ({ positionals, options: o }, io) => {
					user(io);
					return {
						stdout: JSON.stringify(await follow(String(o.thread), String(find(positionals.name).id), String(o.task))) + "\n",
					};
				},
			},
			connections: {
				summary: "Read delivery setup and receipts. Use --check-slack to verify the token without posting",
				options: { "check-slack": { type: "boolean" } },
				run: async ({ options }, io) => {
					user(io);
					const slack = options["check-slack"] ? await checkSlack() : undefined;
					return { stdout: JSON.stringify({ ...connections(), slack, receipts: receipts() }) + "\n" };
				},
			},
			request: {
				summary: "Give a shared task to up to four Buds",
				options: {
					image: imageOption,
					project: { type: "string", required: true },
					task: { type: "string", required: true, stdin: true },
					names: { type: "string", required: true },
					lead: { type: "string" },
					verifier: { type: "string" },
					worktrees: { type: "boolean" },
					focus: { type: "string" },
				},
				run: async ({ options: o }, io) => {
					user(io);
					const ids = String(o.names)
						.split(",")
						.map((n) => String(find(n.trim()).id));
					return {
						stdout:
							JSON.stringify(
								await dispatch({
									pictures: await files(io, o.image),
									ids,
									project: String(o.project),
									task: String(o.task),
									lead: o.lead ? String(find(String(o.lead)).id) : undefined,
									verifier: o.verifier ? String(find(String(o.verifier)).id) : undefined,
									isolated: !!o.worktrees,
									focus: o.focus ? String(o.focus).split("|") : undefined,
								}),
							) + "\n",
					};
				},
			},
			recap: {
				summary: "Read the results or ask a Bud to combine them",
				options: { thread: { type: "string", required: true }, combine: { type: "string" } },
				run: async ({ options: o }, io) => {
					user(io);
					const id = String(o.thread);
					return {
						stdout: JSON.stringify(o.combine ? { id: await synthesize(id, String(find(o.combine).id)) } : await recap(id)) + "\n",
					};
				},
			},
			stop: {
				summary: "Stop a Buds request thread or its group",
				options: { thread: { type: "string", required: true }, group: { type: "boolean" } },
				run: async ({ options: o }, io) => {
					user(io);
					return { stdout: JSON.stringify(await stopWork(String(o.thread), !!o.group)) + "\n" };
				},
			},
			current: {
				summary: "Read the active Bud and its granted profile preferences",
				options: { thread: { type: "string" } },
				run: async ({ options }, io) => {
					const thread = io.user ? String(options.thread || "") : io.thread;
					if (!thread) throw new PluginCliError("Specify a thread.", { code: "thread" });
					const info = await call("ThreadInfo", { thread });
					const p = assigned(read(), thread, info.project);
					return { stdout: JSON.stringify(p ? { id: p.id, name: p.name, role: p.role } : null) + "\n" };
				},
			},
			templates: {
				summary: "Read optional starter profiles for creating a Bud",
				run: (_, io) => {
					user(io);
					return { stdout: JSON.stringify(templates) + "\n" };
				},
			},
			list: {
				summary: "Export the team and revision",
				run: (_, io) => {
					user(io);
					return { stdout: JSON.stringify(read()) + "\n" };
				},
			},
			save: {
				summary: "Save a validated team with its current revision",
				options: { team: { type: "string", required: true, stdin: true } },
				run: ({ options }, io) => {
					user(io);
					try {
						const t = write(JSON.parse(String(options.team)));
						changed(t);
						return { stdout: JSON.stringify(t) + "\n" };
					} catch (e) {
						throw new PluginCliError(e instanceof Error ? e.message : "Invalid team.", { code: "team" });
					}
				},
			},
			brief: {
				summary: "Print a saved working brief",
				positionals: name,
				run: ({ positionals }, io) => {
					user(io);
					return { stdout: brief(find(positionals.name)) + "\n" };
				},
			},
			approval: {
				summary: "Read or set permissions for a Bud's new interactive tasks",
				positionals: name,
				options: { mode: { type: "string" } },
				run: ({ positionals, options }, io) => {
					user(io);
					const p = find(positionals.name);
					if (options.mode) {
						setApproval(p, String(options.mode));
						changed(read());
					}
					return { stdout: (editsAllowed(p) ? "edits" : "ask") + "\n" };
				},
			},
			history: {
				summary: "Recent assigned work, optionally grouped by request",
				options: { requests: { type: "boolean" } },
				run: ({ options }, io) => {
					user(io);
					const list = history();
					return {
						stdout:
							JSON.stringify(
								options.requests
									? digest(list).map(({ id, title, updated, bucket, detail, done, jobs, blocked }) => ({
											id,
											title,
											updated,
											bucket,
											detail,
											done,
											threads: jobs.map((j) => j.thread),
											blocked: blocked.map((j) => j.thread),
										}))
									: list,
							) + "\n",
					};
				},
			},
			reviewed: {
				summary: "Mark a planning reply or recap reviewed, or reopen it in Activity",
				options: { thread: { type: "string", required: true }, reopen: { type: "boolean" } },
				run: ({ options }, io) => {
					user(io);
					const row = members(String(options.thread))[0];
					markReviewed(row.group || row.thread, !options.reopen);
					return { stdout: JSON.stringify({ reviewed: !options.reopen }) + "\n" };
				},
			},
			remember: {
				summary: "Add a note to a saved profile",
				positionals: name,
				options: { text: { type: "string", required: true, stdin: true } },
				run: ({ options, positionals }, io) => {
					user(io);
					changed(remember(String(find(positionals.name).id), String(options.text)));
					return { stdout: "Saved\n" };
				},
			},
			review: {
				summary: "Send the latest completed reply to the assigned partner in a new thread",
				options: { thread: { type: "string", required: true } },
				run: async ({ options }, io) => {
					user(io);
					const id = await review(String(options.thread));
					return { stdout: JSON.stringify({ id }) + "\n" };
				},
			},
			routines: {
				summary: "List active check-ins",
				run: (_, io) => {
					user(io);
					return { stdout: JSON.stringify(routines()) + "\n" };
				},
			},
			routine: {
				summary: "Schedule the saved check-in or disable it",
				positionals: name,
				options: { project: { type: "string" }, task: { type: "string", stdin: true }, clear: { type: "boolean" } },
				constraints: [{ exactlyOne: ["project", "clear"] }],
				run: ({ positionals, options }, io) => {
					user(io);
					routine(find(positionals.name), String(options.project || ""), String(options.task || ""));
					return { stdout: "Updated\n" };
				},
			},
			assignments: {
				summary: "List thread and project bindings",
				run: (_, io) => {
					user(io);
					return { stdout: JSON.stringify(links()) + "\n" };
				},
			},
			assign: {
				summary: "Assign a Bud or pass --clear to inherit",
				options: {
					thread: { type: "string" },
					project: { type: "string" },
					name: { type: "string" },
					clear: { type: "boolean" },
				},
				constraints: [{ exactlyOne: ["thread", "project"] }, { exactlyOne: ["name", "clear"] }],
				run: async ({ options }, io) => {
					user(io);
					const t = read(),
						scope = options.thread ? "thread" : "project";
					bind(scope, String(options[scope]), options.clear ? "" : String(find(options.name).id), t);
					syncJobs(t);
					if (scope === "thread") await sampleJob(String(options.thread));
					changed(t);
					return { stdout: JSON.stringify(links()) + "\n" };
				},
			},
			start: {
				summary: "Start an assigned thread with the Bud’s provider and model",
				positionals: name,
				options: { project: { type: "string", required: true }, task: { type: "string", required: true, stdin: true } },
				run: async ({ positionals, options }, io) => {
					user(io);
					const bud = find(positionals.name);
					const id = await launch(bud, String(options.project), String(options.task), { edits: editsAllowed(bud) });
					changed(read());
					return { stdout: JSON.stringify({ id }) + "\n" };
				},
			},
		},
	});
}
