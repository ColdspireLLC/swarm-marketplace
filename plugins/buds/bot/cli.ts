// swarm buds …: what the pages do, on the command line, for the Buds
// themselves, the other agents and the user's terminal; every command
// with --json. A Bud's own commands (its drive, its crew, asking the user)
// need no name from its thread: the Bud is the thread's, or the one whose
// crew it's on.
import { STATE_NAMES, stateOf } from "./doing";
import { cliCommand, defineCli, http, PluginCliError, type CliOption, type CliResult, type CommandIO } from "swarm";
import {
	adopt,
	promote,
	APPROVALS,
	BotError,
	deleteBud,
	demote,
	FILE_NAMES,
	fresh,
	lookup,
	make,
	release,
	setArea,
	setOutside,
	setProfile,
	setWebhook,
	start,
	tell,
	threadInfo,
	remember,
	writeDrive,
	type Spec,
	type Who,
} from "./bots";
import { botIdOf, crew, hook, own, standing, worksAs, type Member } from "./crew";
import { driveText } from "./context";
import { emberAddress, introduce } from "./connectors";
import { granted, needsHere } from "./grants";
import { AREA_MAX, botOfThread, bots, DRIVE_MAX, profileOf, type Bot, type DriveFile } from "./store";
import { TEMPLATES } from "./templates";
import { milestone, answer, ask, inbox, openQuestions, reopen, take, type Answered, type Item } from "./inbox";
import { addWake, removeWake, when, wakesOf } from "./schedules";
import { shared, updateNotes } from "../collaboration";
import { read } from "../team";
import { lookCode } from "../validation";

const who = (io: CommandIO): Who => (io.user ? { user: true } : { user: false, thread: io.thread });

function fail(e: unknown): never {
	if (e instanceof BotError) throw new PluginCliError(e.message, { code: e.code, hint: e.hint });
	if (e instanceof Error) throw new PluginCliError(e.message, { code: "invalid" });
	throw e;
}

/** The answers on their way to the Bud whose own agent asks, its now (take); none for anyone else. */
async function mine(io: CommandIO): Promise<Answered[]> {
	const b = !io.user && io.thread ? botOfThread(io.thread) : undefined;
	return b ? take(b) : [];
}

/** An answer as its own Bud's agent reads it: said here, or in the message on its way to it, never both. */
const answerFor = (a: Answered) => (a.coming ? "(answered: it's in the user's message that reaches you next)" : (a.item.answer ?? ""));

/** A question's answers, as --json says them. */
const answersJson = (q: Item) => ({ options: q.options ?? [], about: q.about ?? {}, recommended: q.recommended ?? [], multiple: !!q.multiple });

/** The Bud a command means: the one named, else this thread's (its own, or the one whose crew it's on), else the only one. */
async function which(ref: unknown, io: CommandIO): Promise<Bot> {
	if (typeof ref === "string" && ref) {
		try {
			return lookup(ref);
		} catch (e) {
			fail(e);
		}
	}
	if (io.thread) {
		const mine = botOfThread(io.thread) ?? bots.get(botIdOf(io.thread) ?? "");
		if (mine) return mine;
		const t = await threadInfo(io.thread);
		const boss = t?.parent ? botOfThread(t.parent) : undefined;
		if (boss) return boss;
	}
	if (bots.size === 1) return [...bots.values()][0]!;
	throw new PluginCliError(bots.size ? "Which Bud? Name it." : "There are no Buds yet.", {
		code: "missing",
		hint: bots.size ? `Buds: ${[...bots.values()].map((b) => b.name).join(", ")}.` : "Make one with swarm buds create, or on the Buds page.",
	});
}

export const hookPath = "/hook";
/** Its webhook's address on this machine: what a script or a service here posts to. */
export const hookUrl = (b: Bot) => `${http.url(hookPath)}?bud=${encodeURIComponent(b.id)}&key=${b.hookKey}`;

const iso = (t: number) => new Date(t).toISOString();

/** A Bud as --json prints it: never its webhook's key, which is the user's alone. */
function json(b: Bot, full: boolean) {
	const { hookKey, ...rest } = b;
	const o = own.get(b.id);
	const base = {
		...rest,
		// What it works as now: its thread's, switched there or not.
		...worksAs(b),
		webhook: !!hookKey,
		created: iso(b.created),
		updated: iso(b.updated),
		state: o ? standing(o).label : "",
		doing: STATE_NAMES[stateOf(b)],
		crew: (crew.get(b.id) ?? []).map(memberJson),
		schedule: wakesOf(b.id).map((w) => ({ id: w.id, when: when(w), task: w.task, paused: !!w.paused })),
		questions: openQuestions(b.id).map((q) => ({ id: q.id, question: q.title, ...answersJson(q) })),
	};
	if (full) return base;
	const { rules, crewRules, notes, memories, ...short } = base;
	void rules, void crewRules, void notes, void memories;
	return short;
}

const memberJson = (m: Member) => ({ ...m, standing: standing(m).label });

function memberLine(m: Member): string {
	return `${m.id}  ${standing(m).label.padEnd(16)} ${m.title}${m.request ? `  ${m.request}` : ""}`;
}

function detail(b: Bot): string {
	const o = own.get(b.id);
	const w = worksAs(b);
	const list = crew.get(b.id) ?? [];
	const open = list.filter((m) => !m.archived);
	const lines = [
		`${b.name}${b.role ? `, ${b.role}` : ""}  (${b.id})`,
		`Thread:   ${b.thread}${o ? `, ${standing(o).label.toLowerCase()}` : o === null ? ", gone" : ""}`,
		`Doing:    ${STATE_NAMES[stateOf(b)]}`,
		`Agent:    ${[w.provider || "the default agent", w.model, w.effort, w.approval && `approval ${w.approval}`].filter(Boolean).join(", ")}`,
	];
	if (b.area.trim()) lines.push(`Owns:     ${b.area.trim().split("\n").join("\n          ")}`);
	lines.push(open.length ? `Crew:     ${open.length} ${open.length === 1 ? "thread" : "threads"} open` : "Crew:     no threads open");
	for (const m of list) lines.push("  " + memberLine(m));
	const ws = wakesOf(b.id);
	if (ws.length) lines.push("Schedule:", ...ws.map((w) => `  ${w.id}  ${when(w)}${w.paused ? " (paused)" : ""}: ${w.task.split("\n")[0]}`));
	const qs = openQuestions(b.id);
	if (qs.length) lines.push("Asked the user:", ...qs.map((q) => `  ${q.title}`));
	if (hook.missing)
		lines.push(
			"",
			"Warning:  Buds isn't told of messages (its message hook isn't granted), so its Buds aren't told who they are, nor their rules and notes. The user grants it in Settings > Plugins > Buds.",
		);
	lines.push("", driveText(b));
	return lines.join("\n") + "\n";
}

const J: { [k: string]: CliOption } = { json: { type: "boolean", description: "Print JSON" } };
const BUD = { name: "bud", description: "Its name or id (this thread's Bud, or the only one, when left out)" };

function driveCommand(file: DriveFile) {
	return cliCommand({
		summary: `Print a Bud's ${FILE_NAMES[file]}, or change them: ${file === "rules" ? "how it works, what needs the user" : file === "crewRules" ? "what every crew thread is told" : "its plan, what's open and what's done"} (${DRIVE_MAX[file]} characters at most)`,
		positionals: [BUD],
		options: {
			set: { type: "string", description: "Replace them with this ('' empties them)" },
			append: { type: "string", description: "Add this line, or lines, at their end" },
			file: { type: "string", description: "Replace them with this file's text" },
			...J,
		},
		run: async ({ positionals, options }, io): Promise<CliResult> => {
			if (["set", "append", "file"].filter((k) => typeof options[k] === "string").length > 1)
				throw new PluginCliError("One of --set, --append or --file.", { code: "invalid" });
			const b = await which(positionals.bud, io);
			let text: string | undefined;
			let mode: "set" | "append" = "set";
			if (typeof options.file === "string") {
				const bytes = await io.readFile(options.file);
				if (!bytes) throw new PluginCliError(`No file ${options.file}.`, { code: "not_found" });
				text = new TextDecoder().decode(bytes);
			} else if (typeof options.append === "string") (text = options.append), (mode = "append");
			else if (typeof options.set === "string") text = options.set;
			const nb = text === undefined ? b : await writeDrive(b, file, text, mode, who(io)).catch(fail);
			if (options.json) return { stdout: JSON.stringify({ bud: nb.id, file: FILE_NAMES[file], text: nb[file] }) + "\n" };
			if (text !== undefined)
				return {
					stdout: `${mode === "append" ? "Added to" : "Wrote"} ${nb.name}'s ${FILE_NAMES[file]} (${nb[file].length}/${DRIVE_MAX[file]}).\n`,
				};
			return { stdout: nb[file].trim() ? nb[file].trimEnd() + "\n" : `${nb.name} has no ${FILE_NAMES[file]} yet.\n` };
		},
	});
}

const s = (o: { [k: string]: unknown }, k: string) => (typeof o[k] === "string" ? (o[k] as string) : undefined);

export function registerCli() {
	defineCli({
		summary:
			"Buds: animated, long-lived agents that each own an area of your work, run threads of their own (their crew) for the work, keep rules and notes on how it's done, and ask the user when they need a call. From a Bud's thread, or its crew's, the Bud needn't be named.",
		commands: {
			list: cliCommand({
				summary: "The Buds: each one's thread, how it stands and its crew",
				options: J,
				run: async ({ options }) => {
					const list = [...bots.values()].sort((a, b) => a.name.localeCompare(b.name));
					await Promise.all(list.map(fresh));
					const waiting = read().profiles.filter((p) => !bots.has(String(p.id)));
					if (options.json)
						return {
							stdout:
								JSON.stringify(
									{ buds: list.map((b) => json(b, false)), notStarted: waiting.map((p) => ({ id: p.id, name: p.name, role: p.role })) },
									null,
									2,
								) + "\n",
						};
					if (!list.length && !waiting.length) return { stdout: "No Buds.\n" };
					const lines = list.map((b) => {
						const open = (crew.get(b.id) ?? []).filter((m) => !m.archived).length;
						const o = own.get(b.id);
						return `${b.id}  ${b.name}  thread ${b.thread}${o ? `  [${standing(o).label.toLowerCase()}]` : ""}  ${open ? `${open} crew ${open === 1 ? "thread" : "threads"} open` : "no crew threads open"}`;
					});
					for (const p of waiting) lines.push(`${p.id}  ${p.name}  (not started: the user starts it on its page)`);
					return { stdout: lines.join("\n") + "\n" };
				},
			}),
			show: cliCommand({
				summary: "One Bud: its thread, what it owns, its crew, its schedule and its drive (rules, crew rules and notes)",
				positionals: [BUD],
				options: J,
				run: async ({ positionals, options }, io) => {
					const b = await which(positionals.bud, io);
					await fresh(b);
					if (options.json) return { stdout: JSON.stringify(json(b, true), null, 2) + "\n" };
					return { stdout: detail(b) };
				},
			}),
			personas: cliCommand({
				summary: "The Buds to start from, for create --persona",
				options: J,
				run: ({ options }) => {
					if (options.json)
						return {
							stdout:
								JSON.stringify(
									TEMPLATES.map(({ id, name, role, blurb }) => ({ id, name, role, blurb })),
									null,
									2,
								) + "\n",
						};
					return { stdout: TEMPLATES.map((t) => `${t.id.padEnd(11)} ${t.name}, ${t.role}: ${t.blurb}`).join("\n") + "\n" };
				},
			}),
			create: cliCommand({
				summary:
					"Make a Bud: its thread starts at once, told what it owns. From a thread, it's that thread's project's and may do no more than its agent",
				options: {
					name: { type: "string", description: "What it's called, 28 characters at most (the persona's name when left out)" },
					project: {
						type: "string",
						description: "Its project, by id or name (this thread's, else none: a Bud needs none, and starts its crew where the work is)",
					},
					persona: { type: "string", description: "Start from one: swarm buds personas lists them" },
					owns: {
						type: "string",
						description: `What it owns, its first message, ${AREA_MAX} characters at most (the persona's when left out)`,
					},
					role: { type: "string", description: "What it does, in a few words, under its name (the persona's when left out)" },
					provider: { type: "string", description: "Its agent: claude, codex… (the default agent when left out)" },
					model: { type: "string", description: "Its model" },
					effort: { type: "string", description: "Its reasoning effort" },
					approval: {
						type: "enum",
						values: APPROVALS,
						description: "What it may do without asking (ask when the user makes it; an agent's at most its own). Its crew get no more",
					},
					...J,
				},
				run: async ({ options }, io): Promise<CliResult> => {
					const spec: Spec = {
						name: s(options, "name"),
						project: s(options, "project"),
						template: s(options, "persona"),
						area: s(options, "owns"),
						role: s(options, "role"),
						provider: s(options, "provider"),
						model: s(options, "model"),
						effort: s(options, "effort"),
						approval: s(options, "approval"),
					};
					const b = await make(spec, who(io)).catch(fail);
					if (options.json) return { stdout: JSON.stringify(json(b, false), null, 2) + "\n" };
					return { stdout: `Made ${b.name} (${b.id}): its thread is ${b.thread}.\n` };
				},
			}),
			promote: cliCommand({
				summary:
					"Make a Bud of a thread you have (the user's alone): its conversation, folder and threads stay, and the threads it started are its crew",
				positionals: [{ name: "thread", required: true, description: "The thread's id" }],
				options: {
					name: { type: "string", description: "What it's called (the thread's title when left out)" },
					role: { type: "string", description: "What it does, in a few words" },
					persona: { type: "string", description: "Start from one: swarm buds personas lists them" },
					owns: { type: "string", description: "What it owns" },

					...J,
				},
				run: async ({ positionals, options }, io) => {
					const b = await promote(
						String(positionals.thread),
						{
							name: s(options, "name"),
							role: s(options, "role"),
							template: s(options, "persona"),
							area: s(options, "owns"),
						},
						who(io),
					).catch(fail);
					return { stdout: options.json ? JSON.stringify(json(b, false)) + "\n" : `${b.name} is a Bud now: its thread is ${b.thread}.\n` };
				},
			}),
			start: cliCommand({
				summary: "Start a Bud that has no thread yet (the user's alone): its thread starts, told what it owns",
				positionals: [{ name: "bud", required: true, description: "Its name or id" }],
				options: {
					project: { type: "string", description: "Its project, by id or name (none when left out)" },
					owns: { type: "string", description: "What it owns" },
					approval: { type: "enum", values: APPROVALS, description: "What it may do without asking (ask when left out)" },
					...J,
				},
				run: async ({ positionals, options }, io) => {
					const ref = String(positionals.bud).toLowerCase();
					const p = read().profiles.find((q) => q.id === positionals.bud || q.name.toLowerCase() === ref);
					if (!p) throw new PluginCliError(`No Bud ${positionals.bud}.`, { code: "not_found" });
					const b = await start(
						String(p.id),
						{ project: s(options, "project"), area: s(options, "owns"), approval: s(options, "approval") },
						who(io),
					).catch(fail);
					return { stdout: options.json ? JSON.stringify(json(b, false)) + "\n" : `Started ${b.name}: its thread is ${b.thread}.\n` };
				},
			}),
			tell: cliCommand({
				summary: "Tell a Bud something: from a thread, it's that thread's agent asking, and the Bud answers the thread",
				positionals: [
					{ name: "bud", required: true, description: "Its name or id" },
					{ name: "text", variadic: true, description: "What to tell it" },
				],
				options: { file: { type: "string", description: "Tell it this file's text instead" }, ...J },
				run: async ({ positionals, options }, io) => {
					const b = await which(positionals.bud, io);
					let text = Array.isArray(positionals.text) ? positionals.text.join(" ") : String(positionals.text ?? "");
					if (typeof options.file === "string") {
						const bytes = await io.readFile(options.file);
						if (!bytes) throw new PluginCliError(`No file ${options.file}.`, { code: "not_found" });
						text = new TextDecoder().decode(bytes);
					}
					// Swarm's that pass a message on as the thread that ran the command.
					const relay = (io as { tell?: (thread: string, text: string) => Promise<{ item: number; queued: boolean }> }).tell?.bind(io);
					const source = io.thread ? botOfThread(io.thread) : undefined;
					const told = await tell(b, text, who(io), undefined, relay).catch(fail);
					if (source && source.id !== b.id) milestone(b, "handoff", source.name + " → " + b.name, text.slice(0, 500), source.name);
					if (options.json) return { stdout: JSON.stringify({ bud: b.id, thread: b.thread, ...told }) + "\n" };
					return { stdout: `Told ${b.name}${told.queued ? ": it'll read it once it can, as its turn ends at the latest" : ""}.\n` };
				},
			}),
			ask: cliCommand({
				summary:
					"Ask the user something, as a Bud, from its own thread: it shows in your thread, on Buds' Team page and in its Inbox, with the answers to pick from, yours recommended; the answer comes as a message. End your turn after",
				options: {
					question: { type: "string", required: true, description: "The question, one line, 300 characters at most" },
					context: { type: "string", description: "A line or two the user needs to decide, 600 characters at most" },
					option: {
						type: "string",
						repeatable: true,
						description:
							'An answer the user picks, "LABEL" or "LABEL | what it means": the label a few words (80 characters at most), what it means a line (200). Give two to four, or none for a free answer',
					},
					recommend: {
						type: "string",
						repeatable: true,
						description:
							"The label of the answer you would pick, shown first and marked so; needed with --option. \"none\" only where it's the user's taste alone",
					},
					multiple: { type: "boolean", description: "The user may pick several of the answers" },
					...J,
				},
				run: async ({ options }, io) => {
					if (!io.thread) throw new PluginCliError("Only a Bud asks, from its own thread.", { code: "forbidden" });
					const b = botOfThread(io.thread);
					if (!b)
						throw new PluginCliError("Only a Bud asks, from its own thread: a crew thread tells its Bud, which asks.", {
							code: "forbidden",
						});
					const item = (() => {
						try {
							return ask(b, {
								question: String(options.question),
								context: s(options, "context"),
								options: options.option as string[] | undefined,
								recommend: options.recommend as string[] | undefined,
								multiple: options.multiple === true,
							});
						} catch (e) {
							fail(e);
						}
					})();
					return {
						stdout: options.json
							? JSON.stringify({ id: item.id }) + "\n"
							: `Asked: it shows in your thread, where you asked it, and on Buds' Team page. End your turn: the answer comes to you as a message.\n`,
					};
				},
			}),
			questions: cliCommand({
				summary: "The questions the Buds asked the user that wait for an answer; first, for a Bud, the answers it hasn't had yet",
				options: J,
				run: async ({ options }, io) => {
					const got = await mine(io);
					const qs = openQuestions();
					if (options.json) {
						const q = (i: Item) => ({ id: i.id, bud: bots.get(i.bud)?.name, question: i.title, context: i.detail, ...answersJson(i) });
						return { stdout: JSON.stringify([...got.map((a) => ({ ...q(a.item), answer: answerFor(a) })), ...qs.map(q)], null, 2) + "\n" };
					}
					const lines = [
						// First: an agent often reads the first lines alone.
						...got.map((a) =>
							a.coming ? `${a.item.id}  ${a.item.title}  ${answerFor(a)}` : `${a.item.id}  The user answered "${a.item.title}": ${answerFor(a)}`,
						),
						...qs.map(
							(q) =>
								`${q.id}  ${bots.get(q.bud)?.name}: ${q.title}${q.options ? `  [${q.options.map((o) => (q.recommended?.includes(o) ? `${o} (recommended)` : o)).join(" | ")}]` : ""}`,
						),
					];
					return { stdout: (lines.length ? lines.join("\n") : "No questions wait.") + "\n" };
				},
			}),
			reopen: cliCommand({
				summary: "Open a question of yours again, as a Bud, that what the user wrote in your thread didn't answer",
				positionals: [{ name: "id", required: true, description: "The question's id, as you were told with the user's message" }],
				options: J,
				run: ({ positionals, options }, io) => {
					const b = io.thread ? botOfThread(io.thread) : undefined;
					if (!b) throw new PluginCliError("Only a Bud opens its question again, from its own thread.", { code: "forbidden" });
					const q = (() => {
						try {
							return reopen(b, String(positionals.id));
						} catch (e) {
							fail(e);
						}
					})();
					return { stdout: options.json ? JSON.stringify({ id: q.id }) + "\n" : `Open again: ${q.title}\n` };
				},
			}),
			answer: cliCommand({
				summary: "Answer a Bud's question (the user's alone)",
				positionals: [
					{ name: "id", required: true, description: "The question's id: swarm buds questions" },
					{ name: "text", variadic: true, required: true, description: "The answer" },
				],
				options: J,
				run: async ({ positionals, options }, io) => {
					if (!io.user) throw new PluginCliError("Answering a Bud's question is the user's.", { code: "forbidden" });
					const text = Array.isArray(positionals.text) ? positionals.text.join(" ") : String(positionals.text ?? "");
					await answer(String(positionals.id), text).catch(fail);
					return { stdout: options.json ? JSON.stringify({ ok: true }) + "\n" : "Answered.\n" };
				},
			}),
			inbox: cliCommand({
				summary: "What the Buds told the user lately: questions, replies, and what reached them from outside",
				options: J,
				run: async ({ options }, io) => {
					const got = new Map((await mine(io)).map((a) => [a.item.id, a]));
					const items = inbox.items.map(({ by: _b, typed: _t, ...i }) => {
						const a = got.get(i.id);
						return { ...i, answer: a ? answerFor(a) : i.answer, bud: bots.get(i.bud)?.name ?? i.bud, at: iso(i.at) };
					});
					if (options.json) return { stdout: JSON.stringify(items, null, 2) + "\n" };
					if (!items.length) return { stdout: "Nothing yet.\n" };
					return {
						stdout:
							items
								.map(
									(i) =>
										`${i.at.slice(0, 16).replace("T", " ")}  ${i.bud.padEnd(12)} ${i.kind.padEnd(9)} ${i.title}${i.answer ? `  → ${i.answer}` : ""}`,
								)
								.join("\n") + "\n",
					};
				},
			}),
			look: cliCommand({
				summary: "Print the appearance code of a Bud, without its settings or history",
				positionals: [BUD],
				options: J,
				run: async ({ positionals, options }, io) => {
					const b = await which(positionals.bud, io);
					const p = profileOf(b);
					if (!p) throw new PluginCliError("This Bud has no profile.");
					const code = lookCode(p);
					return { stdout: (options.json ? JSON.stringify({ code }) : code) + "\n" };
				},
			}),
			profile: cliCommand({
				summary: "Change a Bud's name, role or appearance (the user's alone)",
				positionals: [BUD],
				options: {
					name: { type: "string", description: "A new name" },
					look: { type: "string", description: "An appearance code from Copy look or buds look" },
					role: { type: "string", description: "What it does, in a few words ('' for none)" },
					...J,
				},
				run: async ({ positionals, options }, io) => {
					const b = await which(positionals.bud, io);
					const nb = await setProfile(b, { look: s(options, "look"), name: s(options, "name"), role: s(options, "role") }, who(io)).catch(fail);
					return {
						stdout: options.json ? JSON.stringify(json(nb, false), null, 2) + "\n" : `${nb.name}${nb.role ? `, ${nb.role}` : ""}.\n`,
					};
				},
			}),
			owns: cliCommand({
				summary: `Print what a Bud owns, or change it (${AREA_MAX} characters at most)`,
				positionals: [BUD],
				options: { set: { type: "string", description: "What it owns now" }, ...J },
				run: async ({ positionals, options }, io) => {
					const b = await which(positionals.bud, io);
					const nb = typeof options.set === "string" ? await setArea(b, options.set, who(io)).catch(fail) : b;
					if (options.json) return { stdout: JSON.stringify({ bud: nb.id, owns: nb.area }) + "\n" };
					return { stdout: nb.area.trim() ? nb.area.trimEnd() + "\n" : `${nb.name} owns nothing in words yet.\n` };
				},
			}),
			remember: cliCommand({
				summary: "List a Bud's individual memories, record one or change one by id",
				positionals: [BUD],
				options: {
					text: { type: "string", description: "A decision or observation, up to 360 characters" },
					edit: { type: "string", description: "Replace the memory with this id" },
					forget: { type: "string", description: "Delete the memory with this id" },
					...J,
				},
				run: async ({ positionals, options }, io) => {
					const b = await which(positionals.bud, io);
					const edit = s(options, "edit"),
						forget = s(options, "forget"),
						text = s(options, "text");
					if (
						(edit !== undefined && (!edit || text === undefined)) ||
						(forget !== undefined && (!forget || text !== undefined || edit !== undefined))
					)
						throw new PluginCliError("Use --text with optional --edit ID, or --forget ID.", { code: "invalid" });
					try {
						const items =
							text === undefined && forget === undefined
								? (b.memories ?? [])
								: remember(b, text ?? "", who(io), edit ?? forget, forget !== undefined);
						return {
							stdout: options.json
								? JSON.stringify(items) + "\n"
								: items.map((m) => m.id + " · " + new Date(m.at).toISOString().slice(0, 10) + " · " + m.text + "\n").join("") || "No memories yet.\n",
						};
					} catch (e) {
						return fail(e);
					}
				},
			}),
			rules: driveCommand("rules"),
			"crew-rules": driveCommand("crewRules"),
			notes: driveCommand("notes"),
			crew: cliCommand({
				summary: "A Bud's crew: the threads it runs, open ones first, and its last few done",
				positionals: [BUD],
				options: J,
				run: async ({ positionals, options }, io) => {
					const b = await which(positionals.bud, io);
					await fresh(b);
					const list = crew.get(b.id) ?? [];
					if (options.json) return { stdout: JSON.stringify(list.map(memberJson), null, 2) + "\n" };
					return { stdout: list.length ? list.map(memberLine).join("\n") + "\n" : `${b.name} has no crew.\n` };
				},
			}),
			adopt: cliCommand({
				summary: "Give a Bud a thread for its crew (the user's alone): it hears from it as from the threads it starts",
				positionals: [
					{ name: "bud", required: true, description: "Its name or id" },
					{ name: "thread", required: true, description: "The thread's id" },
				],
				options: J,
				run: async ({ positionals, options }, io) => {
					const b = await which(positionals.bud, io);
					await adopt(b, String(positionals.thread), who(io)).catch(fail);
					return { stdout: options.json ? JSON.stringify({ ok: true }) + "\n" : `Gave ${b.name} thread ${positionals.thread}.\n` };
				},
			}),
			release: cliCommand({
				summary: "Let a thread go from a Bud's crew: it's a thread of its own again",
				positionals: [{ name: "thread", required: true, description: "The thread's id" }],
				options: { bud: { type: "string", description: "The Bud (this thread's when left out)" }, ...J },
				run: async ({ positionals, options }, io) => {
					const b = await which(options.bud, io);
					await release(b, String(positionals.thread), who(io)).catch(fail);
					return { stdout: options.json ? JSON.stringify({ ok: true }) + "\n" : `${b.name} let thread ${positionals.thread} go.\n` };
				},
			}),
			schedule: cliCommand({
				summary:
					"A Bud's schedule: what wakes it on its own. With --task, --days and --at, add a wake; with --remove, take one away (the Bud itself or the user)",
				positionals: [BUD],
				options: {
					task: { type: "string", description: `What it's told when it wakes, ${2000} characters at most` },
					days: { type: "string", description: "Daily, Weekdays (default), or day names like Monday,Thursday" },
					edit: { type: "string", description: "Replace this schedule’s task, days and time" },
					at: { type: "string", description: "The time, HH:MM, 24-hour, this computer's" },
					remove: { type: "string", description: "A wake's id, to take it away" },
					...J,
				},
				run: async ({ positionals, options }, io) => {
					const b = await which(positionals.bud, io);
					if (typeof options.edit === "string" && (!options.edit || !options.task || !options.days || options.remove !== undefined))
						throw new PluginCliError("Use --edit ID with --task, --days and --at.", { code: "missing" });
					if (typeof options.remove === "string") {
						try {
							removeWake(options.remove, who(io));
						} catch (e) {
							fail(e);
						}
					} else if (typeof options.task === "string") {
						if (typeof options.at !== "string") throw new PluginCliError("Say when: --at HH:MM.", { code: "missing" });
						try {
							addWake(b, { task: options.task, days: s(options, "days") ?? "Weekdays", at: options.at }, who(io), s(options, "edit"));
						} catch (e) {
							fail(e);
						}
					}
					const ws = wakesOf(b.id);
					if (options.json)
						return {
							stdout:
								JSON.stringify(
									ws.map((w) => ({ id: w.id, days: w.days, at: w.at, task: w.task, paused: !!w.paused })),
									null,
									2,
								) + "\n",
						};
					return {
						stdout: ws.length
							? ws.map((w) => `${w.id}  ${when(w)}${w.paused ? " (paused)" : ""}: ${w.task.split("\n")[0]}`).join("\n") + "\n"
							: `Nothing wakes ${b.name}.\n`,
					};
				},
			}),
			memory: cliCommand({
				summary: "Read or change the team memory for a project, or for the Buds in none: notes every Bud you list there is given",
				options: {
					project: { type: "string", description: "The project's id; the Buds in no project's when left out" },
					buds: { type: "string", description: "The Buds that get it, by name, comma-separated" },
					text: { type: "string", stdin: true, description: "The notes, 2,000 characters at most" },
					...J,
				},
				run: async ({ options }, io) => {
					const project = typeof options.project === "string" ? options.project : "";
					if (typeof options.text === "string" || typeof options.buds === "string") {
						if (!io.user) throw new PluginCliError("Team memory is the user's to change.", { code: "forbidden" });
						const now = shared(project);
						const ids =
							typeof options.buds === "string"
								? options.buds
										.split(",")
										.map((n) => n.trim())
										.filter(Boolean)
										.map((n) => String(lookup(n).id))
								: now.ids;
						await updateNotes(read(), { project, text: typeof options.text === "string" ? options.text : now.text, ids }).catch(fail);
					}
					const n = shared(project);
					if (options.json) return { stdout: JSON.stringify({ project, text: n.text, buds: n.ids.map((id) => profileOf(id)?.name ?? id) }) + "\n" };
					return {
						stdout: n.text.trim()
							? `${n.text.trim()}\n\nFor: ${n.ids.map((id) => profileOf(id)?.name ?? id).join(", ")}\n`
							: project
								? "No team memory for that project.\n"
								: "No team memory for the Buds in no project.\n",
					};
				},
			}),
			webhook: cliCommand({
				summary: "A Bud's webhook (the user's alone): what's POSTed to it is told the Bud",
				positionals: [BUD],
				options: {
					on: { type: "boolean", description: "Turn it on (a new address)" },
					off: { type: "boolean", description: "Turn it off" },
					rotate: { type: "boolean", description: "A new address: the old one stops working" },
					...J,
				},
				run: async ({ positionals, options }, io) => {
					if (!io.user) throw new PluginCliError("A Bud's webhook is the user's: its address is a key.", { code: "forbidden" });
					let b = await which(positionals.bud, io);
					// Off needs nothing; on, or its address, needs the route.
					if (!options.off && !granted.http) throw new PluginCliError(needsHere("http", "A Bud's webhook"), { code: "missing" });
					if (options.off) b = await setWebhook(b, false, who(io)).catch(fail);
					else if (options.on || options.rotate) b = await setWebhook(b, true, who(io)).catch(fail);
					if (!b.hookKey)
						return {
							stdout: options.json ? JSON.stringify({ bud: b.id, url: null }) + "\n" : `${b.name}'s webhook is off: --on turns it on.\n`,
						};
					return { stdout: options.json ? JSON.stringify({ bud: b.id, url: hookUrl(b) }) + "\n" : `${hookUrl(b)}\n` };
				},
			}),
			outside: cliCommand({
				summary: "Whether @NAME in Flux or Ember asks a Bud (the user's alone)",
				positionals: [BUD],
				options: { on: { type: "boolean" }, off: { type: "boolean" }, ...J },
				run: async ({ positionals, options }, io) => {
					let b = await which(positionals.bud, io);
					if (options.on || options.off) b = await setOutside(b, !!options.on, who(io)).catch(fail);
					return {
						stdout: options.json
							? JSON.stringify({ bud: b.id, outside: b.outside }) + "\n"
							: `${b.name} ${b.outside ? "is" : "isn't"} asked from Flux and Ember.\n`,
					};
				},
			}),
			introduce: cliCommand({
				summary:
					"Have a Bud post in Ember's channel, as itself (the user's alone): a reply to it or to anything it posts, or @NAME in the channel, asks it",
				positionals: [BUD],
				options: J,
				run: async ({ positionals, options }, io) => {
					if (!io.user) throw new PluginCliError("Posting in Ember is the user's.", { code: "forbidden" });
					const b = await which(positionals.bud, io);
					await introduce(b).catch((e) => {
						throw new PluginCliError(e instanceof Error ? e.message : String(e), { code: "failed" });
					});
					return { stdout: options.json ? JSON.stringify({ ok: true }) + "\n" : `${b.name} posted in Ember.\n` };
				},
			}),
			ember: cliCommand({
				summary:
					"The address Ember's webhook posts replies and mentions to, its callback URL (the user's alone): Ember's webhook and secret must be set in Buds' settings first",
				options: J,
				run: async ({ options }, io) => {
					if (!io.user) throw new PluginCliError("Ember's address is the user's to give.", { code: "forbidden" });
					if (!granted.http) throw new PluginCliError(needsHere("http", "Ember"), { code: "missing" });
					const url = await emberAddress().catch((e) => {
						throw new PluginCliError(e instanceof Error ? e.message : String(e), { code: "missing" });
					});
					if (!url)
						throw new PluginCliError(
							"No address yet: set Ember's webhook and signing secret in Buds' settings, and turn public addresses on in Swarm.",
							{ code: "missing" },
						);
					return { stdout: options.json ? JSON.stringify({ url }) + "\n" : url + "\n" };
				},
			}),
			demote: cliCommand({
				summary:
					"Turn a Bud back into a plain thread (the user's alone): its drive goes; its conversation and crew stay, and its character waits to be started again",
				positionals: [{ name: "bud", required: true, description: "Its name or id" }],
				options: { yes: { type: "boolean", required: true, description: "Yes, do it" }, ...J },
				run: async ({ positionals, options }, io) => {
					const b = await which(positionals.bud, io);
					await demote(b, who(io)).catch(fail);
					return { stdout: options.json ? JSON.stringify({ ok: true, id: b.id }) + "\n" : `${b.name} is a thread again.\n` };
				},
			}),
			delete: cliCommand({
				summary: "Delete a Bud (the user's alone): its character and drive go and its thread is archived; its crew stay, as threads of their own",
				positionals: [{ name: "bud", required: true, description: "Its name or id" }],
				options: { yes: { type: "boolean", required: true, description: "Yes, delete it" }, ...J },
				run: async ({ positionals, options }, io) => {
					const ref = String(positionals.bud).toLowerCase();
					const p = read().profiles.find((q) => q.id === positionals.bud || q.name.toLowerCase() === ref);
					if (!p) throw new PluginCliError(`No Bud ${positionals.bud}.`, { code: "not_found" });
					await deleteBud(String(p.id), who(io)).catch(fail);
					return { stdout: options.json ? JSON.stringify({ ok: true, id: p.id }) + "\n" : `Deleted ${p.name}.\n` };
				},
			}),
		},
	});
}
