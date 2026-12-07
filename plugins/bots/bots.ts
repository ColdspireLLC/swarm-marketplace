// Bots, after Capy's Captains: a long-lived agent with a name and an avatar
// that owns an area of a project. It is a thread of its own, which the
// user chats with; the threads it starts (swarm thread spawn) are its
// crew, Swarm's family telling it as each finishes or needs the user; and
// what it must remember is its drive (rules, crew rules, notes), given
// to it and its crew as their messages go (context.ts), not a chat it
// has to keep.
//
// What may do what: the user, anything. An agent may make a bot (one no
// more able than itself, as an automation's), and tell one; a bot changes
// its own drive and lets its crew go; giving a bot a thread, and a bot's
// name, avatar, key and end, are the user's. A bot's thread, or its crew's,
// makes no bots, so bots can't breed. A command line Swarm can't vouch for
// only reads.
import { call, threads, type ThreadInfo } from "swarm";
import { avatarOf, BROWS, CHEEKS, COLORS, EARS, FACES, FURS, generate, GLASSES, HATS, INKS, isHex, MATERIALS, NOSES, TONES, TOPPERS, TYPES, type Avatar, MARKINGS, MOUTHS, NECKS } from "./avatar";
import { botIdOf, forget, readNow, refreshBot } from "./crew";
import { openingPrompt, pending, reconsider } from "./context";
import { botOfThread, bots, DRIVE_MAX, find, MAX_BOTS, newId, newKey, remove, save, type Bot, type DriveFile } from "./store";
import { template } from "./templates";

export class BotError extends Error {
	constructor(
		message: string,
		readonly code = "invalid",
		readonly hint?: string,
	) {
		super(message);
	}
}

/** Who acts: the user, or an agent (thread "" for a command line Swarm can't vouch for). */
export type Who = { user: true } | { user: false; thread: string };
export const USER: Who = { user: true };

/** Metadata on a bot's own thread: which bot it is, kept with the thread. */
export const META = "bot";

export const APPROVALS = ["ask", "edits", "auto", "all"];

/**
 * The most an agent's bot may do unasked: no more than the agent that
 * made it. Across agents an Auto gives Auto-accept edits, as core's
 * ChildApproval holds the threads an agent starts.
 */
export function capApproval(want: string | undefined, parent: { approval: string; provider: string }, provider: string | undefined): string {
	let most = APPROVALS.indexOf(parent.approval);
	if (most < 0) most = 0;
	if (parent.approval === "auto" && provider && provider !== parent.provider) most = APPROVALS.indexOf("edits");
	const w = want ? APPROVALS.indexOf(want) : most;
	return APPROVALS[Math.min(w < 0 ? most : w, most)]!;
}

export async function threadInfo(id: string): Promise<ThreadInfo | null> {
	try {
		return await call("ThreadInfo", { thread: id });
	} catch {
		return null;
	}
}

export function lookup(ref: string): Bot {
	const b = find(ref);
	if (!b) throw new BotError(`No bot ${ref}.`, "not_found", `Bots: ${[...bots.values()].map((x) => x.name).join(", ") || "none"}.`);
	return b;
}

function userOnly(who: Who, what: string) {
	if (!who.user) throw new BotError(`Only the user may ${what}.`, "forbidden", "Ask the user to, on the Bots page.");
}

function vouched(who: Who): asserts who is { user: false; thread: string } | { user: true } {
	if (!who.user && !who.thread) throw new BotError("Swarm can't tell which thread ran this: a command line it can't vouch for only reads.", "forbidden");
}

/** Whether thread is a bot's own, or on a bot's crew. */
async function botish(thread: string): Promise<Bot | undefined> {
	const own = botOfThread(thread);
	if (own) return own;
	const id = botIdOf(thread);
	if (id) return bots.get(id);
	const t = await threadInfo(thread);
	return t?.parent ? botOfThread(t.parent) : undefined;
}

/** That who may change b's drive or let its crew go: the user, or b's own thread. */
function selfOrUser(b: Bot, who: Who, what: string) {
	vouched(who);
	if (who.user || who.thread === b.thread) return;
	throw new BotError(`Only ${b.name} itself or the user may ${what}.`, "forbidden");
}

export interface Spec {
	name?: string;
	project?: string;
	avatar?: Avatar;
	role?: string;
	provider?: string;
	model?: string;
	effort?: string;
	approval?: string;
	template?: string;
	/** What it's for, told it as its first message; the template's when left out. */
	purpose?: string;
}

async function resolveProject(ref: string | undefined, who: Who): Promise<string> {
	const list = await call("Projects", {});
	if (ref) {
		const r = ref.toLowerCase();
		const p = list.find((x) => x.id === ref) ?? list.find((x) => x.name.toLowerCase() === r);
		if (!p) throw new BotError(`No project ${ref}.`, "not_found", `Projects: ${list.map((x) => x.name).join(", ") || "none"}.`);
		return p.id;
	}
	if (!who.user && who.thread) {
		const t = await threadInfo(who.thread);
		if (t?.project) return t.project;
	}
	if (list.length === 1) return list[0]!.id;
	throw new BotError("Which project? Say --project.", "missing", `Projects: ${list.map((x) => x.name).join(", ") || "none"}.`);
}

function checkName(name: string, except?: string): string {
	const n = name.trim().replace(/\s+/g, " ");
	if (!n) throw new BotError("A bot needs a name: --name.", "missing");
	if (n.length > 40) throw new BotError("A name of 40 characters at most.");
	for (const b of bots.values()) if (b.id !== except && b.name.toLowerCase() === n.toLowerCase()) throw new BotError(`There's a bot called ${b.name} already.`, "exists");
	return n;
}

function checkRole(role: string): string {
	const r = role.trim().replace(/\s+/g, " ");
	if (r.length > 60) throw new BotError("A role of 60 characters at most.");
	return r;
}

/** The avatar's choices and what each may be: what the CLI and checkAvatar tell an agent. */
export const AVATAR_CHOICES: [keyof Avatar, { id: string }[]][] = [
	["type", TYPES],
	["face", FACES],
	["material", MATERIALS],
	["fur", FURS],
	["tone", TONES],
	["marking", MARKINGS],
	["ears", EARS],
	["topper", TOPPERS],
	["nose", NOSES],
	["cheeks", CHEEKS],
	["brows", BROWS],
	["mouth", MOUTHS],
	["hat", HATS],
	["glasses", GLASSES],
	["neck", NECKS],
];

function checkAvatar(a: Avatar): Avatar {
	const o = a as unknown as { [k: string]: unknown };
	const colourOk = (v: unknown, among: { id: string }[]) => v === undefined || v === "" || (typeof v === "string" && (isHex(v) || among.some((c) => c.id === v)));
	const bad = AVATAR_CHOICES.some(([k, xs]) => (k === "type" || o[k] !== undefined) && !xs.some((x) => x.id === o[k])) || !colourOk(o.color, COLORS) || !colourOk(o.eyes, INKS) || !colourOk(o.accent, COLORS) || !colourOk(o.mark, COLORS);
	if (bad) throw new BotError("That avatar won't do.", "invalid", AVATAR_CHOICES.map(([k, xs]) => `${k}: ${xs.map((x) => x.id).join(", ")}`).join(". ") + `. Colours (color, accent, mark): its own (""), ${COLORS.map((c) => c.id).join(", ")}, or #rrggbb. Eyes: its own (""), ${INKS.map((c) => c.id).join(", ")}, or #rrggbb.`);
	return avatarOf(a);
}

/** Makes a bot: its thread starts at once, told who it is and what it's for. */
export async function make(spec: Spec, who: Who): Promise<Bot> {
	vouched(who);
	if (bots.size >= MAX_BOTS) throw new BotError(`There are ${MAX_BOTS} bots already: delete one first.`, "limit");
	let creator: ThreadInfo | null = null;
	if (!who.user) {
		if (await botish(who.thread)) throw new BotError("A bot, or a thread on a bot's crew, can't make bots.", "forbidden", "Ask the user to, on the Bots page.");
		creator = await threadInfo(who.thread);
		if (!creator) throw new BotError("Couldn't read this thread.", "forbidden");
	}
	const t = template(spec.template);
	if (spec.template && !t) throw new BotError(`No template ${spec.template}.`, "not_found");
	const name = checkName(spec.name ?? t?.name ?? "");
	const project = await resolveProject(spec.project, who);
	if (spec.approval && !APPROVALS.includes(spec.approval)) throw new BotError(`No approval ${spec.approval}: ${APPROVALS.join(", ")}.`);
	const approval = creator ? capApproval(spec.approval, creator, spec.provider || creator.provider) : spec.approval || "auto";
	const now = Date.now();
	const b: Bot = {
		id: newId(),
		name,
		avatar: checkAvatar(spec.avatar ?? t?.avatar ?? generate(name)),
		role: checkRole(spec.role ?? t?.role ?? ""),
		project,
		thread: "",
		provider: spec.provider || undefined,
		model: spec.model || undefined,
		effort: spec.effort || undefined,
		approval,
		template: t?.id,
		rules: t?.rules ?? "",
		crewRules: t?.crewRules ?? "",
		notes: "",
		hookKey: newKey(),
		origin: who.user ? "user" : "agent",
		creator: creator?.id,
		created: now,
		updated: now,
	};
	const purpose = spec.purpose?.trim() || t?.purpose || "";
	pending.set(b.id, b);
	let th: { id: string };
	try {
		th = await threads.spawn({
		project,
		provider: b.provider,
		model: b.model,
		effort: b.effort,
		approval,
		// Its own worktree: it reads the code to plan, and never touches the user's checkout.
		worktree: true,
		title: name,
		prompt: openingPrompt(b, purpose),
		metadata: { [META]: b.id },
		});
	} catch (e) {
		const why = e instanceof Error ? e.message : String(e);
		// A bot at Full access takes Bots' grant to start such threads; the user's to give.
		if (approval === "all" && /Full access/.test(why)) throw new BotError("Bots may not start a thread at Full access.", "forbidden", "Grant Bots \"Start threads at Full access\" in Settings > Plugins, or make the bot at Auto.");
		throw e;
	} finally {
		pending.delete(b.id);
	}
	b.thread = th.id;
	await save(b);
	refreshBot(b, 0);
	return b;
}

/** Makes a bot of a thread the user has: its conversation, folder and threads stay, and it's told it's a bot now. */
export async function promote(thread: string, spec: Spec, who: Who): Promise<Bot> {
	userOnly(who, "make a bot of a thread");
	if (bots.size >= MAX_BOTS) throw new BotError(`There are ${MAX_BOTS} bots already: delete one first.`, "limit");
	if (botOfThread(thread)) throw new BotError("That thread is a bot already.", "exists");
	const t = await threadInfo(thread);
	if (!t) throw new BotError(`No thread ${thread}.`, "not_found");
	if (t.archived) throw new BotError("That thread is archived: unarchive it first.");
	const tp = template(spec.template);
	const now = Date.now();
	const b: Bot = {
		id: newId(),
		name: checkName(spec.name || t.title || "Bot"),
		avatar: checkAvatar(spec.avatar ?? tp?.avatar ?? generate(spec.name || t.title || "Bot")),
		role: checkRole(spec.role ?? tp?.role ?? ""),
		project: t.project,
		thread: t.id,
		provider: t.provider,
		model: t.model,
		approval: t.approval,
		template: tp?.id,
		rules: tp?.rules ?? "",
		crewRules: tp?.crewRules ?? "",
		notes: "",
		hookKey: newKey(),
		origin: "user",
		created: now,
		updated: now,
	};
	await save(b);
	await threads.setMetadata(t.id, { set: { [META]: b.id } }).catch(() => {});
	await call("Tell", { thread: t.id, text: openingPrompt(b, spec.purpose?.trim() || tp?.purpose || "", true) });
	refreshBot(b, 0);
	return b;
}

/** Its name, role and avatar: the user's. A new name renames its thread. */
export async function setProfile(b: Bot, p: { name?: string; role?: string; avatar?: Avatar }, who: Who): Promise<Bot> {
	userOnly(who, `change ${b.name}'s name, role or avatar`);
	const next = { ...b, updated: Date.now() };
	if (p.name !== undefined) next.name = checkName(p.name, b.id);
	if (p.role !== undefined) next.role = checkRole(p.role);
	if (p.avatar) next.avatar = checkAvatar(p.avatar);
	await save(next);
	if (next.name !== b.name) await call("Rename", { thread: b.thread, text: next.name }).catch(() => {});
	return next;
}

export const FILE_NAMES: { [f in DriveFile]: string } = { rules: "rules", crewRules: "crew rules", notes: "notes" };

/** Writes one file of b's drive, or adds to its end. */
export async function writeDrive(b: Bot, file: DriveFile, text: string, mode: "set" | "append", who: Who): Promise<Bot> {
	selfOrUser(b, who, `change ${b.name}'s ${FILE_NAMES[file]}`);
	const now = b[file];
	const next = mode === "append" ? (now.trimEnd() ? `${now.trimEnd()}\n${text.trim()}` : text.trim()) : text.trim();
	if (next.length > DRIVE_MAX[file]) throw new BotError(`${b.name}'s ${FILE_NAMES[file]} would be ${next.length} characters: ${DRIVE_MAX[file]} at most.`, "too_long", "Keep them short: what to do, not what was done. Cut what's done or stale.");
	const nb = { ...b, [file]: next, updated: Date.now() };
	await save(nb);
	return nb;
}

/** Gives b a thread of its project for its crew: b hears from it as from one it started. The user's alone. */
export async function adopt(b: Bot, thread: string, who: Who) {
	userOnly(who, `give ${b.name} a thread`);
	const t = await threadInfo(thread);
	if (!t) throw new BotError(`No thread ${thread}.`, "not_found");
	if (t.id === b.thread) throw new BotError(`That's ${b.name}'s own thread.`);
	if (botOfThread(t.id)) throw new BotError("A bot can't be on another bot's crew.");
	if (t.project !== b.project) throw new BotError(`That thread isn't in ${b.name}'s project.`);
	if (t.archived) throw new BotError("That thread is archived: unarchive it first.");
	if (t.parent === b.thread) return;
	await call("SetParent", { thread: t.id, text: b.thread, value: "" });
	reconsider(t.id);
	await call("Tell", { thread: b.thread, text: `[Bots: the user gave you thread ${t.id} ("${t.title}") for your crew. You'll hear from it as from the threads you start; read where it stands with \`swarm thread show ${t.id}\`.]` }).catch(() => {});
	refreshBot(b, 0);
}

/** Lets a thread go from b's crew: it's a thread of its own again. */
export async function release(b: Bot, thread: string, who: Who) {
	selfOrUser(b, who, `let ${b.name}'s crew go`);
	const t = await threadInfo(thread);
	if (!t || t.parent !== b.thread) throw new BotError(`Thread ${thread} isn't on ${b.name}'s crew.`, "not_found");
	await call("SetParent", { thread: t.id, text: "", value: "" });
	reconsider(t.id);
	refreshBot(b, 0);
}

/** Tells b something: from the user, a plugin's route, or another thread's agent, which it answers. */
export async function tell(b: Bot, text: string, who: Who, via?: string) {
	vouched(who);
	const body = text.trim();
	if (!body) throw new BotError("Say what to tell it.", "missing");
	const own = await threadInfo(b.thread);
	if (!own) throw new BotError(`${b.name}'s thread is gone: delete the bot, or make it again.`, "gone");
	if (own.archived) await call("Unarchive", { thread: b.thread });
	if (!who.user && who.thread && who.thread !== b.thread) {
		const from = await threadInfo(who.thread);
		const note = `[Bots: thread ${who.thread} ("${from?.title ?? ""}") asks you this, its agent, not the user. Answer it with \`swarm thread tell ${who.thread} "…"\` once you have something; don't send acknowledgements.]\n\n`;
		return call("Tell", { thread: b.thread, text: note + body });
	}
	return call("Tell", { thread: b.thread, text: via ? `[Bots: ${via}]\n\n${body}` : body });
}

/** A new key for its webhook: the old address stops working. */
export async function rotateKey(b: Bot, who: Who): Promise<Bot> {
	userOnly(who, `change ${b.name}'s webhook`);
	const nb = { ...b, hookKey: newKey(), updated: Date.now() };
	await save(nb);
	return nb;
}

/** It's a thread again: its drive goes, its conversation and crew stay. */
export async function demote(b: Bot, who: Who) {
	userOnly(who, `turn ${b.name} back into a thread`);
	await remove(b.id);
	forget(b);
	await threads.setMetadata(b.thread, { remove: [META] }).catch(() => {});
}

/** It goes: its drive, and its thread archived. Its crew's threads stay, as threads of their own. */
export async function deleteBot(b: Bot, who: Who) {
	userOnly(who, `delete ${b.name}`);
	await demote(b, who);
	await call("Archive", { thread: b.thread }).catch(() => {});
}

/** Reads b's crew now, for an answer that says where it stands. */
export const fresh = (b: Bot) => readNow(b);
