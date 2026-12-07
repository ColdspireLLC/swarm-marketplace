// swarm bots …: what the page does, on the command line, for the bots
// themselves, the other agents and the user's terminal; every command
// with --json. A bot's own commands (its drive, its crew) need no name
// from its thread: the bot is the thread's, or the one whose crew it's on.
import { cliCommand, defineCli, http, PluginCliError, type CliOption, type CliResult, type CommandIO } from "swarm";
import { adopt, AVATAR_CHOICES, BotError, deleteBot, demote, FILE_NAMES, fresh, lookup, make, release, rotateKey, setProfile, tell, threadInfo, writeDrive, APPROVALS, type Spec, type Who } from "./bots";
import { botIdOf, crew, hook, own, standing, type Member } from "./crew";
import { driveText } from "./context";
import { botOfThread, bots, DRIVE_MAX, type Bot, type DriveFile } from "./store";
import { TEMPLATES } from "./templates";
import { introduce } from "./connectors";
import { COLORS, describe, generate, INKS, retyped, shuffled, TYPES, type Avatar, type Part } from "./avatar";

const who = (io: CommandIO): Who => (io.user ? { user: true } : { user: false, thread: io.thread });

function fail(e: unknown): never {
	if (e instanceof BotError) throw new PluginCliError(e.message, { code: e.code, hint: e.hint });
	throw e;
}

/** The bot a command means: the one named, else this thread's (its own, or the one whose crew it's on), else the only one. */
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
	throw new PluginCliError(bots.size ? "Which bot? Name it." : "There are no bots yet.", { code: "missing", hint: bots.size ? `Bots: ${[...bots.values()].map((b) => b.name).join(", ")}.` : "Make one with swarm bots create, or on the Bots page." });
}

export const hookPath = "/hook";
/** Its webhook's address on this machine: what a script or a service here posts to. */
export const hookUrl = (b: Bot) => `${http.url(hookPath)}?bot=${encodeURIComponent(b.id)}&key=${b.hookKey}`;

const iso = (t: number) => new Date(t).toISOString();

/** A bot as --json prints it: never its webhook's key, which is the user's alone. */
function json(b: Bot, full: boolean) {
	const { hookKey, ...rest } = b;
	void hookKey;
	const o = own.get(b.id);
	const base = { ...rest, created: iso(b.created), updated: iso(b.updated), state: o ? standing(o).label : "", crew: (crew.get(b.id) ?? []).map(memberJson) };
	if (full) return base;
	const { rules, crewRules, notes, ...short } = base;
	void rules, void crewRules, void notes;
	return short;
}

const memberJson = (m: Member) => ({ ...m, standing: standing(m).label });

function memberLine(m: Member): string {
	return `${m.id}  ${standing(m).label.padEnd(16)} ${m.title}${m.request ? `  ${m.request}` : ""}`;
}

function detail(b: Bot): string {
	const o = own.get(b.id);
	const list = crew.get(b.id) ?? [];
	const open = list.filter((m) => !m.archived);
	const lines = [`${b.name}${b.role ? `, ${b.role}` : ""}  (${b.id})`, `Thread:   ${b.thread}${o ? `, ${standing(o).label.toLowerCase()}` : o === null ? ", gone" : ""}`, `Agent:    ${[b.provider || "the default agent", b.model, b.effort, b.approval && `approval ${b.approval}`].filter(Boolean).join(", ")}`];
	lines.push(open.length ? `Crew:     ${open.length} open` : "Crew:     none open");
	for (const m of list) lines.push("  " + memberLine(m));
	if (hook.missing) lines.push("", "Warning:  Bots isn't told of messages (its message hook isn't granted), so its bots aren't told who they are, nor their rules and notes. The user grants it in Settings > Plugins > Bots.");
	lines.push("", driveText(b));
	return lines.join("\n") + "\n";
}

const J: { [k: string]: CliOption } = { json: { type: "boolean", description: "Print JSON" } };

const LOOK_SAYS: { [k: string]: string } = {
	type: "Its avatar's body: bot-avatars' eighteen and Bots' forty more; what it had of its old one's own (a penguin's front, its beak) becomes the new one's",
	face: "Its eyes alone, or a mouth too",
	material: "Plush fur (fabric), plastic, clay (smooth), toon (crisp) or flat",
	fur: "Its fur's style, plush",
	tone: "How soft or vivid its colour is",
	marking: "Its markings, in a second colour: its type's own (a panda's patches), or a kind any body takes",
	mouth: "What its mouth has besides",
	ears: "Ears on its head",
	topper: "What stands on its head",
	nose: "Its nose or beak",
	cheeks: "A blush, freckles, both or neither",
	brows: "Brows over its eyes",
	hat: "What it wears on its head",
	glasses: "What it wears over its eyes",
};

/** Its avatar's flags: what isn't given stays as it was. */
const LOOK: { [k: string]: CliOption } = {
	...Object.fromEntries(AVATAR_CHOICES.map(([k, xs]) => [k, { type: "enum", values: xs.map((x) => x.id), description: LOOK_SAYS[k] ?? `Its avatar's ${k}` } as CliOption])),
	color: { type: "string", description: `Its avatar's colour: its type's own (own), ${COLORS.map((x) => x.id).join(", ")}, or one of its own as #rrggbb` },
	eyes: { type: "string", description: `Its eyes' ink: its own (own), ${INKS.map((x) => x.id).join(", ")}, or #rrggbb` },
	accent: { type: "string", description: `What it wears' colour: a soft black (own), ${COLORS.map((x) => x.id).join(", ")}, or #rrggbb` },
	mark: { type: "string", description: `Its markings' colour: its type's own, or one that shows on its colour (own), ${COLORS.map((x) => x.id).join(", ")}, or #rrggbb` },
	lashes: { type: "enum", values: ["on", "off"], description: "Lashes, or not" },
	headphones: { type: "enum", values: ["on", "off"], description: "It wears headphones, or not" },
	"bow-tie": { type: "enum", values: ["on", "off"], description: "It wears a bow tie, or not" },
	shuffle: { type: "boolean", description: "A new avatar of its own, made at random" },
	"shuffle-part": { type: "enum", values: ["shape", "colour", "head", "face", "wear"], description: "One part of its avatar made anew at random, the rest kept: its shape, colour and finish, ears and what's on its head, face, or what it wears" },
};

/** The avatar the flags make of was: was itself when they say nothing. */
function look(o: { [k: string]: unknown }, was: Avatar): Avatar {
	const s = (k: string) => (typeof o[k] === "string" ? (o[k] as string) : undefined);
	if (!Object.keys(LOOK).some((k) => o[k] !== undefined && !(k === "shuffle" && o[k] === false))) return was;
	const made = o.shuffle ? generate(String(Math.random()), Date.now()) : was;
	// Another body takes its own look with it, as in the studio; what's said besides is set after.
	const base = s("type") && s("type") !== made.type && TYPES.some((t) => t.id === s("type")) ? retyped(made, s("type") as Avatar["type"]) : made;
	const a = { ...(s("shuffle-part") ? shuffled(base, s("shuffle-part") as Part, Math.floor(Math.random() * 1e9)) : base) } as unknown as { [k: string]: unknown };
	for (const [k] of AVATAR_CHOICES) if (s(k)) a[k] = s(k);
	for (const k of ["color", "eyes", "accent", "mark"]) if (s(k) !== undefined) a[k] = s(k) === "own" ? "" : s(k);
	for (const [flag, k] of [["lashes", "lashes"], ["headphones", "headphones"], ["bow-tie", "bowTie"]] as const) if (s(flag)) a[k] = s(flag) === "on";
	return a as unknown as Avatar;
}
const BOT = { name: "bot", description: "Its name or id (this thread's bot, or the only one, when left out)" };

function driveCommand(file: DriveFile) {
	return cliCommand({
		summary: `Print a bot's ${FILE_NAMES[file]}, or change them: ${file === "rules" ? "how it works, what needs the user" : file === "crewRules" ? "what every crew thread is told" : "its plan, what's open and what's done"} (${DRIVE_MAX[file]} characters at most)`,
		positionals: [BOT],
		options: {
			set: { type: "string", description: "Replace them with this ('' empties them)" },
			append: { type: "string", description: "Add this line, or lines, at their end" },
			file: { type: "string", description: "Replace them with this file's text" },
			...J,
		},
		run: async ({ positionals, options }, io): Promise<CliResult> => {
			if (["set", "append", "file"].filter((k) => typeof options[k] === "string").length > 1) throw new PluginCliError("One of --set, --append or --file.", { code: "invalid" });
			const b = await which(positionals.bot, io);
			let text: string | undefined;
			let mode: "set" | "append" = "set";
			if (typeof options.file === "string") {
				const bytes = await io.readFile(options.file);
				if (!bytes) throw new PluginCliError(`No file ${options.file}.`, { code: "not_found" });
				text = new TextDecoder().decode(bytes);
			} else if (typeof options.append === "string") ((text = options.append), (mode = "append"));
			else if (typeof options.set === "string") text = options.set;
			const nb = text === undefined ? b : await writeDrive(b, file, text, mode, who(io)).catch(fail);
			if (options.json) return { stdout: JSON.stringify({ bot: nb.id, file: FILE_NAMES[file], text: nb[file] }) + "\n" };
			if (text !== undefined) return { stdout: `${mode === "append" ? "Added to" : "Wrote"} ${nb.name}'s ${FILE_NAMES[file]} (${nb[file].length}/${DRIVE_MAX[file]}).\n` };
			return { stdout: nb[file].trim() ? nb[file].trimEnd() + "\n" : `${nb.name} has no ${FILE_NAMES[file]} yet.\n` };
		},
	});
}

export function registerCli() {
	defineCli({
		summary: "Bots: long-lived agents that own an area of a project, run threads of their own (their crew) for the work, and keep rules and notes on how it's done. From a bot's thread, or its crew's, the bot needn't be named.",
		commands: {
			list: cliCommand({
				summary: "The bots: each one's thread, how it stands and its crew",
				options: J,
				run: async ({ options }) => {
					const list = [...bots.values()].sort((a, b) => a.name.localeCompare(b.name));
					await Promise.all(list.map(fresh));
					if (options.json) return { stdout: JSON.stringify(list.map((b) => json(b, false)), null, 2) + "\n" };
					if (!list.length) return { stdout: "No bots.\n" };
					return {
						stdout:
							list
								.map((b) => {
									const open = (crew.get(b.id) ?? []).filter((m) => !m.archived).length;
									const o = own.get(b.id);
									return `${b.id}  ${b.name}  thread ${b.thread}${o ? `  [${standing(o).label.toLowerCase()}]` : ""}  ${open ? `${open} crew open` : "no crew open"}`;
								})
								.join("\n") + "\n",
					};
				},
			}),
			show: cliCommand({
				summary: "One bot: its thread, its crew, and its drive (rules, crew rules and notes)",
				positionals: [BOT],
				options: J,
				run: async ({ positionals, options }, io) => {
					const b = await which(positionals.bot, io);
					await fresh(b);
					if (options.json) return { stdout: JSON.stringify(json(b, true), null, 2) + "\n" };
					return { stdout: detail(b) };
				},
			}),
			templates: cliCommand({
				summary: "The bots to start from, for create --template",
				options: J,
				run: ({ options }) => {
					if (options.json) return { stdout: JSON.stringify(TEMPLATES.map(({ id, name, blurb }) => ({ id, name, blurb })), null, 2) + "\n" };
					return { stdout: TEMPLATES.map((t) => `${t.id.padEnd(10)} ${t.name}: ${t.blurb}`).join("\n") + "\n" };
				},
			}),
			create: cliCommand({
				summary: "Make a bot: its thread starts at once, told what it's for. From a thread, it's that thread's project's and may do no more than its agent",
				options: {
					name: { type: "string", description: "What it's called (the template's name when left out)" },
					project: { type: "string", description: "Its project, by id or name (this thread's, else the only one)" },
					template: { type: "string", description: "Start from one: swarm bots templates lists them" },
					purpose: { type: "string", description: "What it's for, its first message (the template's when left out)" },
					role: { type: "string", description: "What it does, in a few words, under its name (the template's when left out)" },
					...LOOK,
					provider: { type: "string", description: "Its agent: claude, codex… (the default agent when left out)" },
					model: { type: "string", description: "Its model" },
					effort: { type: "string", description: "Its reasoning effort" },
					approval: { type: "enum", values: APPROVALS, description: "What it may do without asking (auto when the user makes it; an agent's at most its own). Its crew get no more" },
					...J,
				},
				run: async ({ options }, io): Promise<CliResult> => {
					const s = (k: string) => (typeof options[k] === "string" ? (options[k] as string) : undefined);
					const t = TEMPLATES.find((x) => x.id === s("template"));
					const base = t?.avatar ?? generate(s("name") ?? "");
					const avatar = look(options, base);
					const spec: Spec = { name: s("name"), project: s("project"), template: s("template"), purpose: s("purpose"), role: s("role"), avatar: avatar === base ? undefined : avatar, provider: s("provider"), model: s("model"), effort: s("effort"), approval: s("approval") };
					const b = await make(spec, who(io)).catch(fail);
					if (options.json) return { stdout: JSON.stringify(json(b, false), null, 2) + "\n" };
					return { stdout: `Made ${b.name} (${b.id}): its thread is ${b.thread}.\n` };
				},
			}),
			tell: cliCommand({
				summary: "Tell a bot something: from a thread, it's that thread's agent asking, and the bot answers the thread",
				positionals: [{ name: "bot", required: true, description: "Its name or id" }, { name: "text", variadic: true, description: "What to tell it" }],
				options: { file: { type: "string", description: "Tell it this file's text instead" }, ...J },
				run: async ({ positionals, options }, io) => {
					const b = await which(positionals.bot, io);
					let text = Array.isArray(positionals.text) ? positionals.text.join(" ") : String(positionals.text ?? "");
					if (typeof options.file === "string") {
						const bytes = await io.readFile(options.file);
						if (!bytes) throw new PluginCliError(`No file ${options.file}.`, { code: "not_found" });
						text = new TextDecoder().decode(bytes);
					}
					const told = await tell(b, text, who(io)).catch(fail);
					if (options.json) return { stdout: JSON.stringify({ bot: b.id, thread: b.thread, ...told }) + "\n" };
					return { stdout: `Told ${b.name}${told.queued ? ": it'll read it when its turn ends" : ""}.\n` };
				},
			}),
			profile: cliCommand({
				summary: "Change a bot's name, role or avatar (the user's alone); --shuffle makes it a new avatar, --shuffle-part one part of it",
				positionals: [BOT],
				options: { name: { type: "string", description: "A new name" }, role: { type: "string", description: "What it does, in a few words ('' for none)" }, ...LOOK, ...J },
				run: async ({ positionals, options }, io) => {
					const b = await which(positionals.bot, io);
					const avatar = look(options, b.avatar);
					const nb = await setProfile(b, { name: typeof options.name === "string" ? options.name : undefined, role: typeof options.role === "string" ? options.role : undefined, avatar: avatar === b.avatar ? undefined : avatar }, who(io)).catch(fail);
					if (options.json) return { stdout: JSON.stringify(json(nb, false), null, 2) + "\n" };
					return { stdout: `${nb.name}${nb.role ? `, ${nb.role}` : ""}: ${describe(nb.avatar).replace(/^A/, "a")}.\n` };
				},
			}),
			introduce: cliCommand({
				summary: "Have a bot post in Ember's channel, as itself (the user's alone): a reply to it or to anything it posts, or @NAME in the channel, asks it",
				positionals: [BOT],
				options: J,
				run: async ({ positionals, options }, io) => {
					if (!io.user) throw new PluginCliError("Posting in Ember is the user's.", { code: "forbidden" });
					const b = await which(positionals.bot, io);
					await introduce(b).catch((e) => {
						throw new PluginCliError(e instanceof Error ? e.message : String(e), { code: "failed" });
					});
					return { stdout: options.json ? JSON.stringify({ ok: true }) + "\n" : `${b.name} posted in Ember.\n` };
				},
			}),
			rules: driveCommand("rules"),
			"crew-rules": driveCommand("crewRules"),
			notes: driveCommand("notes"),
			crew: cliCommand({
				summary: "A bot's crew: the threads it runs, open ones first, and its last few done",
				positionals: [BOT],
				options: J,
				run: async ({ positionals, options }, io) => {
					const b = await which(positionals.bot, io);
					await fresh(b);
					const list = crew.get(b.id) ?? [];
					if (options.json) return { stdout: JSON.stringify(list.map(memberJson), null, 2) + "\n" };
					return { stdout: list.length ? list.map(memberLine).join("\n") + "\n" : `${b.name} has no crew.\n` };
				},
			}),
			adopt: cliCommand({
				summary: "Give a bot a thread of its project for its crew (the user's alone): it hears from it as from the threads it starts",
				positionals: [{ name: "bot", required: true, description: "Its name or id" }, { name: "thread", required: true, description: "The thread's id" }],
				options: J,
				run: async ({ positionals, options }, io) => {
					const b = await which(positionals.bot, io);
					await adopt(b, String(positionals.thread), who(io)).catch(fail);
					return { stdout: options.json ? JSON.stringify({ ok: true }) + "\n" : `Gave ${b.name} thread ${positionals.thread}.\n` };
				},
			}),
			release: cliCommand({
				summary: "Let a thread go from a bot's crew: it's a thread of its own again",
				positionals: [{ name: "thread", required: true, description: "The thread's id" }],
				options: { bot: { type: "string", description: "The bot (this thread's when left out)" }, ...J },
				run: async ({ positionals, options }, io) => {
					const b = await which(options.bot, io);
					await release(b, String(positionals.thread), who(io)).catch(fail);
					return { stdout: options.json ? JSON.stringify({ ok: true }) + "\n" : `${b.name} let thread ${positionals.thread} go.\n` };
				},
			}),
			webhook: cliCommand({
				summary: "A bot's webhook (the user's alone): what's POSTed to it is told the bot",
				positionals: [BOT],
				options: { rotate: { type: "boolean", description: "A new address: the old one stops working" }, ...J },
				run: async ({ positionals, options }, io) => {
					if (!io.user) throw new PluginCliError("A bot's webhook is the user's: its address is a key.", { code: "forbidden" });
					let b = await which(positionals.bot, io);
					if (options.rotate) b = await rotateKey(b, who(io)).catch(fail);
					return { stdout: options.json ? JSON.stringify({ bot: b.id, url: hookUrl(b) }) + "\n" : `${hookUrl(b)}\n` };
				},
			}),
			demote: cliCommand({
				summary: "Turn a bot back into a thread (the user's alone): its drive goes; its conversation and crew stay",
				positionals: [{ name: "bot", required: true, description: "Its name or id" }],
				options: { yes: { type: "boolean", required: true, description: "Yes, do it" }, ...J },
				run: async ({ positionals, options }, io) => {
					const b = await which(positionals.bot, io);
					await demote(b, who(io)).catch(fail);
					return { stdout: options.json ? JSON.stringify({ ok: true, id: b.id }) + "\n" : `${b.name} is a thread again.\n` };
				},
			}),
			delete: cliCommand({
				summary: "Delete a bot (the user's alone): its drive goes and its thread is archived; its crew stay, as threads of their own",
				positionals: [{ name: "bot", required: true, description: "Its name or id" }],
				options: { yes: { type: "boolean", required: true, description: "Yes, delete it" }, ...J },
				run: async ({ positionals, options }, io) => {
					const b = await which(positionals.bot, io);
					await deleteBot(b, who(io)).catch(fail);
					return { stdout: options.json ? JSON.stringify({ ok: true, id: b.id }) + "\n" : `Deleted ${b.name}.\n` };
				},
			}),
		},
	});
}

