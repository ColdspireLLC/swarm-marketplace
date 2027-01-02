// Buds as bots, after Capy's Captains: a long-lived agent with a name and
// a character that owns an area of a project. It is a thread of its own,
// which the user chats with; the threads it starts (swarm thread spawn)
// are its crew, Swarm's family telling it as each finishes or needs the
// user; and what it must remember is its drive (rules, crew rules,
// notes), given to it and its crew as their messages go (context.ts).
//
// What may do what: the user, anything. An agent may make a Bud (one no
// more able than itself) and tell one; a Bud changes its own drive, asks
// the user, and lets its crew go; giving a Bud a thread, and a Bud's name,
// look, webhook and end, are the user's. A Bud's thread, or its crew's,
// makes no Buds, so Buds can't breed. A command line Swarm can't vouch
// for only reads.
import { call, threads, type ThreadInfo } from "swarm";
import { botIdOf, forget, readNow, refreshBot } from "./crew";
import { userKey } from "./inbox";
import { openingPrompt, pending, reconsider } from "./context";
import { AREA_MAX, botOfThread, bots, DRIVE_MAX, find, MAX_BOTS, newKey, profileOf, remove, save, type Bot, type DriveFile } from "./store";
import { profileFor, template } from "./templates";
import { read, write, type Profile } from "../team";
import rulesText from "../rules.txt";
import { parseLook } from "../validation";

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

/** Metadata on a Bud's own thread: which Bud it is, kept with the thread. */
export const META = "bud";

export const APPROVALS = ["ask", "edits", "auto", "all"];
export const APPROVAL_NAMES: { [k: string]: string } = {
	ask: "Ask before acting",
	edits: "Auto-accept edits",
	auto: "Auto",
	all: "Full access",
};

/**
 * The most an agent's Bud may do unasked: no more than the agent that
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
	if (!b) throw new BotError(`No Bud ${ref}.`, "not_found", `Buds: ${[...bots.values()].map((x) => x.name).join(", ") || "none"}.`);
	return b;
}

function userOnly(who: Who, what: string) {
	if (!who.user) throw new BotError(`Only the user may ${what}.`, "forbidden", "Ask the user to, on the Buds page.");
}

function vouched(who: Who): asserts who is { user: false; thread: string } | { user: true } {
	if (!who.user && !who.thread)
		throw new BotError("Swarm can't tell which thread ran this: a command line it can't vouch for only reads.", "forbidden");
}

/** Whether thread is a Bud's own, or on a Bud's crew. */
export async function botish(thread: string): Promise<Bot | undefined> {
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
	role?: string;
	project?: string;
	/** Its look, as the studio made it; the template's, or one of its own from its name, when left out. */
	profile?: Profile;
	provider?: string;
	model?: string;
	effort?: string;
	approval?: string;
	template?: string;
	/** What it owns, told it as its first message; the template's when left out. */
	area?: string;
	webhook?: boolean;
	outside?: boolean;
}

/** The project a Bud's area is in: the one named, the asking thread's, or none: a Bud needs none, and starts its crew where the work is. */
export async function resolveProject(ref: string | undefined, who: Who): Promise<string> {
	const list = (await call("Projects", {})).filter((p) => !p.chats);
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
	return "";
}

/** NAME_MAX and ROLE_MAX are the profile's (rules.txt). */
export const NAME_MAX = 28;
export const ROLE_MAX = 36;

export function checkName(name: string, except?: string): string {
	const n = name.trim().replace(/\s+/g, " ");
	if (!n) throw new BotError("A Bud needs a name.", "missing");
	if (n.length > NAME_MAX) throw new BotError(`A name of ${NAME_MAX} characters at most.`);
	for (const p of read().profiles)
		if (String(p.id) !== except && p.name.trim().toLowerCase() === n.toLowerCase())
			throw new BotError(`There's a Bud called ${p.name} already.`, "exists");
	return n;
}

export function checkRole(role: string): string {
	const r = role.trim().replace(/\s+/g, " ");
	if (r.length > ROLE_MAX) throw new BotError(`A role of ${ROLE_MAX} characters at most.`);
	return r;
}

export function checkArea(area: string): string {
	const a = area.trim();
	if (a.length > AREA_MAX) throw new BotError(`Say what it owns in ${AREA_MAX} characters at most.`);
	return a;
}

/** Adds a profile to the team, returning it with its id. */
function addProfile(p: Profile): Profile {
	const t = read();
	if (t.profiles.length >= MAX_BOTS) throw new BotError(`There are ${MAX_BOTS} Buds already: delete one first.`, "limit");
	const id = "bud-" + Date.now().toString(36) + Math.floor(Math.random() * 1e6).toString(36);
	const next = write({ revision: t.revision, profiles: [...t.profiles, { ...p, id }] });
	return next.profiles.find((q) => q.id === id)!;
}

/** Starts b's own thread, told who it is and what it owns. */
async function begin(b: Bot, from?: { id: string; title: string }): Promise<Bot> {
	pending.set(b.id, b);
	let th: { id: string };
	try {
		th = await threads.spawn({
			// A folder of its own, out of the sidebar: Buds shows it, and it
			// tells the user when it needs them as any thread does. What it
			// starts stays out of the sidebar with it.
			noProject: true,
			hidden: true,
			notify: true,
			provider: b.provider,
			model: b.model,
			effort: b.effort,
			approval: b.approval,
			title: b.name,
			prompt: openingPrompt(b, from),
			metadata: { [META]: b.id },
		});
	} catch (e) {
		const why = e instanceof Error ? e.message : String(e);
		if (b.approval === "all" && /Full access/.test(why))
			throw new BotError(
				"Buds may not start a thread at Full access.",
				"forbidden",
				'Grant Buds "Start threads at Full access" in Settings > Plugins, or choose Auto.',
			);
		throw e;
	} finally {
		pending.delete(b.id);
	}
	const started = { ...b, thread: th.id };
	save(started);
	refreshBot(started, 0);
	return started;
}

async function creatorOf(who: Who): Promise<ThreadInfo | null> {
	vouched(who);
	if (who.user) return null;
	if (await botish(who.thread))
		throw new BotError("A Bud, or a thread on a Bud's crew, can't make Buds.", "forbidden", "Ask the user to, on the Buds page.");
	const creator = await threadInfo(who.thread);
	if (!creator) throw new BotError("Couldn't read this thread.", "forbidden");
	return creator;
}

function record(id: string, spec: Spec, project: string, approval: string, who: Who, creator: ThreadInfo | null, name: string, role: string): Bot {
	const t = template(spec.template);
	const now = Date.now();
	return {
		id,
		name,
		role,
		project,
		thread: "",
		provider: spec.provider || undefined,
		model: spec.model || undefined,
		effort: spec.effort || undefined,
		approval,
		template: t?.id,
		area: checkArea(spec.area ?? t?.area ?? ""),
		rules: t?.rules ?? "",
		crewRules: t?.crewRules ?? "",
		notes: "",
		hookKey: spec.webhook ? newKey() : "",
		outside: spec.outside ?? true,
		origin: who.user ? "user" : "agent",
		creator: creator?.id,
		created: now,
		updated: now,
	};
}

/** Makes a Bud: its profile joins the team and its thread starts at once, told what it owns. */
export async function make(spec: Spec, who: Who): Promise<Bot> {
	const creator = await creatorOf(who);
	if (bots.size >= MAX_BOTS) throw new BotError(`There are ${MAX_BOTS} Buds already: delete one first.`, "limit");
	const t = template(spec.template);
	if (spec.template && !t) throw new BotError(`No persona ${spec.template}.`, "not_found");
	const name = checkName(spec.name ?? t?.name ?? "");
	const role = checkRole(spec.role ?? t?.role ?? "");
	const project = await resolveProject(spec.project, who);
	if (spec.approval && !APPROVALS.includes(spec.approval)) throw new BotError(`No approval ${spec.approval}: ${APPROVALS.join(", ")}.`);
	const approval = creator ? capApproval(spec.approval, creator, spec.provider || creator.provider) : spec.approval || "ask";
	const profile = addProfile({ ...(spec.profile ?? profileFor(name, role, t)), name, role });
	const b = record(String(profile.id), spec, project, approval, who, creator, name, role);
	try {
		return await begin(b);
	} catch (e) {
		// No Bud without its thread: the profile made for it goes too.
		const team = read();
		write({ revision: team.revision, profiles: team.profiles.filter((p) => p.id !== profile.id) });
		throw e;
	}
}

/** Starts a Bud that has a profile and no thread yet (one from before Buds were bots, or one made a thread again). */
export async function start(id: string, spec: Spec, who: Who): Promise<Bot> {
	userOnly(who, "start a Bud");
	const p = profileOf(id);
	if (!p) throw new BotError("That Bud is gone.", "not_found");
	if (bots.has(id)) throw new BotError(`${p.name} has started already.`, "exists");
	const project = await resolveProject(spec.project, who);
	const b = record(id, spec, project, spec.approval || "ask", who, null, p.name, String(p.role ?? ""));
	return begin(b);
}

/** Makes a Bud of a thread the user has: a Bud of its own thread, told of the thread, which goes on its crew with what it started. */
export async function promote(thread: string, spec: Spec, who: Who): Promise<Bot> {
	userOnly(who, "make a Bud of a thread");
	if (bots.size >= MAX_BOTS) throw new BotError(`There are ${MAX_BOTS} Buds already: delete one first.`, "limit");
	if (botOfThread(thread)) throw new BotError("That thread is a Bud already.", "exists");
	const t = await threadInfo(thread);
	if (!t) throw new BotError(`No thread ${thread}.`, "not_found");
	if (t.archived) throw new BotError("That thread is archived: unarchive it first.");
	const tp = template(spec.template);
	const name = checkName(spec.name || tp?.name || t.title.slice(0, NAME_MAX) || "Bud");
	const role = checkRole(spec.role ?? tp?.role ?? "");
	const profile = addProfile({ ...(spec.profile ?? profileFor(name, role, tp)), name, role });
	const b = record(
		String(profile.id),
		{ ...spec, provider: spec.provider || t.provider, model: spec.model || t.model },
		t.project,
		t.approval,
		who,
		null,
		name,
		role,
	);
	let started: Bot;
	try {
		started = await begin(b, { id: t.id, title: t.title });
	} catch (e) {
		const team = read();
		write({ revision: team.revision, profiles: team.profiles.filter((p) => p.id !== profile.id) });
		throw e;
	}
	await adopt(started, t.id, who).catch(() => {});
	return started;
}

/** Its name and role: the user's. A new name renames its thread. */
export async function setProfile(b: Bot, p: { name?: string; role?: string; look?: string }, who: Who): Promise<Bot> {
	userOnly(who, `change ${b.name}'s profile`);
	const look = p.look === undefined ? {} : parseLook(p.look);
	const t = read();
	const name = p.name !== undefined ? checkName(p.name, b.id) : b.name;
	const role = p.role !== undefined ? checkRole(p.role) : b.role;
	write({ revision: t.revision, profiles: t.profiles.map((q) => (q.id === b.id ? { ...q, ...look, name, role } : q)) });
	const next = { ...b, name, role, updated: Date.now() };
	save(next);
	if (name !== b.name && b.thread) await call("Rename", { thread: b.thread, text: name }).catch(() => {});
	return next;
}

/** How a Bud sounds and moves, as its Settings set it: its profile's, the user's alone. */
export type Persona = {
	temper?: string;
	tone?: string;
	instructions?: string;
	speed?: number;
	celebrate?: boolean;
	sound?: boolean;
	tracking?: boolean;
};

const rulesSpec = JSON.parse(rulesText) as {
	choices: Record<string, string[]>;
	text: Record<string, number>;
	numbers: Record<string, number[]>;
};

/** Changes how the Bud of profile id sounds and moves, each value checked as the studio checks it. */
export function setPersona(id: string, patch: Persona, who: Who) {
	userOnly(who, "change how a Bud sounds and moves");
	const t = read();
	const p = t.profiles.find((q) => String(q.id) === id);
	if (!p) throw new BotError("That Bud is gone.", "not_found");
	const next: Profile = { ...p };
	for (const k of ["temper", "tone"] as const)
		if (patch[k] !== undefined) {
			if (!rulesSpec.choices[k]?.includes(patch[k]!)) throw new BotError(`No ${k} ${patch[k]}.`);
			next[k] = patch[k];
		}
	if (patch.instructions !== undefined) {
		const max = rulesSpec.text.instructions ?? 2000;
		if (patch.instructions.length > max) throw new BotError(`Say how it talks in ${max} characters at most.`);
		next.instructions = patch.instructions.trim();
	}
	if (patch.speed !== undefined) {
		const [lo, hi] = rulesSpec.numbers.speed ?? [0.25, 2];
		next.speed = Math.min(hi!, Math.max(lo!, patch.speed));
	}
	for (const k of ["celebrate", "sound", "tracking"] as const) if (patch[k] !== undefined) next[k] = !!patch[k];
	write({ revision: t.revision, profiles: t.profiles.map((q) => (String(q.id) === id ? next : q)) });
	return next;
}

/** What it owns: the user's, or its own thread's. */
export async function setArea(b: Bot, area: string, who: Who): Promise<Bot> {
	selfOrUser(b, who, `change what ${b.name} owns`);
	const next = { ...b, area: checkArea(area), updated: Date.now() };
	save(next);
	return next;
}

// One owner, the same permissions as its private drive. A repeat keeps
// the original date and moves the observation to the front.
export function remember(b: Bot, text: string, who: Who, edit?: string, remove = false) {
	selfOrUser(b, who, "edit " + b.name + "'s memories");
	const current = bots.get(b.id);
	if (!current) throw new BotError("Bud no longer exists.");
	const list = current.memories ?? [];
	const value = text.trim();
	if (!remove && (!value || value.length > 360)) throw new BotError("Enter a memory of 1 to 360 characters.");
	const same = list.find((x) => x.text.toLowerCase() === value.toLowerCase());
	const old = edit ? list.find((x) => x.id === edit) : same;
	if ((edit || remove) && !old) throw new BotError("Memory no longer exists.");
	if (edit && same && same.id !== edit && !remove) throw new BotError("Already remembered.");
	if (!old && list.length >= 24) throw new BotError("Edit or forget a memory before adding another. This Bud has 24.");
	const now = Date.now();
	const memories = list.filter((x) => x.id !== old?.id);
	if (!remove)
		memories.unshift({
			id: old?.id ?? now.toString(36) + Math.random().toString(36).slice(2, 8),
			at: old?.at ?? now,
			updated: now,
			text: value,
			repeats: old ? (edit ? old.repeats : old.repeats + 1) : 1,
		});
	save({ ...current, memories, updated: now });
	return memories;
}

export const FILE_NAMES: { [f in DriveFile]: string } = { rules: "rules", crewRules: "crew rules", notes: "notes" };

/** Writes one file of b's drive, or adds to its end. */
export async function writeDrive(b: Bot, file: DriveFile, text: string, mode: "set" | "append", who: Who): Promise<Bot> {
	selfOrUser(b, who, `change ${b.name}'s ${FILE_NAMES[file]}`);
	const now = b[file];
	const next = mode === "append" ? (now.trimEnd() ? `${now.trimEnd()}\n${text.trim()}` : text.trim()) : text.trim();
	if (next.length > DRIVE_MAX[file])
		throw new BotError(
			`${b.name}'s ${FILE_NAMES[file]} would be ${next.length} characters: ${DRIVE_MAX[file]} at most.`,
			"too_long",
			"Keep them short: what to do, not what was done. Cut what's done or stale.",
		);
	const nb = { ...b, [file]: next, updated: Date.now() };
	save(nb);
	return nb;
}

/** Gives b a thread of its project for its crew: b hears from it as from one it started. The user's alone. */
export async function adopt(b: Bot, thread: string, who: Who) {
	userOnly(who, `give ${b.name} a thread`);
	const t = await threadInfo(thread);
	if (!t) throw new BotError(`No thread ${thread}.`, "not_found");
	if (t.id === b.thread) throw new BotError(`That's ${b.name}'s own thread.`);
	if (botOfThread(t.id)) throw new BotError("A Bud can't be on another Bud's crew.");
	if (t.archived) throw new BotError("That thread is archived: unarchive it first.");
	if (t.parent === b.thread) return;
	await call("SetParent", { thread: t.id, text: b.thread, value: "" });
	reconsider(t.id);
	await call("Tell", {
		thread: b.thread,
		text: `[Buds: the user gave you thread ${t.id} ("${t.title}") for your crew. You'll hear from it as from the threads you start; read where it stands with \`swarm thread show ${t.id}\`.]`,
	}).catch(() => {});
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

/** What a command passes a thread's message on with, as the thread that ran it (Swarm's io.tell). */
type Relay = (thread: string, text: string) => Promise<{ item: number; queued: boolean }>;

/** Tells b something: from the user, a plugin's route, or another thread's agent, which it answers. */
export async function tell(b: Bot, text: string, who: Who, via?: string, relay?: Relay) {
	vouched(who);
	const body = text.trim();
	if (!body) throw new BotError("Say what to tell it.", "missing");
	const own = await threadInfo(b.thread);
	if (!own) throw new BotError(`${b.name}'s thread is gone: start it again from its page.`, "gone");
	if (own.archived) await call("Unarchive", { thread: b.thread });
	if (!who.user && who.thread && who.thread !== b.thread && relay) {
		// As the asking thread's own message: Swarm holds it to what that
		// thread may message, and lets the Bud answer it even where the Bud
		// may do less without asking.
		return relay(b.thread, body).catch((e: unknown) => {
			const why = e instanceof Error ? e.message : String(e);
			if (/may do more without asking/.test(why))
				throw new BotError(
					`${b.name} may do more without asking than this thread, so only the user can ask it something. Once ${b.name} messages this thread, you may answer it.`,
					"forbidden",
				);
			throw e;
		});
	}
	if (!who.user && who.thread && who.thread !== b.thread) {
		const from = await threadInfo(who.thread);
		const note = `[Buds: thread ${who.thread} ("${from?.title ?? ""}") asks you this, its agent, not the user. Answer it with \`swarm thread tell ${who.thread} "…"\` once you have something; don't send acknowledgements.]\n\n`;
		return call("Tell", { thread: b.thread, text: note + body });
	}
	// The user's own, from a terminal or the page: named so, as what it answers is for them.
	if (who.user && !via) return call("Tell", { thread: b.thread, text: body, key: userKey() });
	return call("Tell", { thread: b.thread, text: via ? `[Buds: ${via}]\n\n${body}` : body });
}

/** Its webhook on or off; on again (or rotate) gives it a new address. The user's alone: its address is a key. */
export async function setWebhook(b: Bot, on: boolean, who: Who): Promise<Bot> {
	userOnly(who, `change ${b.name}'s webhook`);
	const nb = { ...b, hookKey: on ? newKey() : "", updated: Date.now() };
	save(nb);
	return nb;
}

/** Whether a mention of it in Flux or Ember asks it. The user's. */
export async function setOutside(b: Bot, on: boolean, who: Who): Promise<Bot> {
	userOnly(who, `change who may ask ${b.name}`);
	const nb = { ...b, outside: on, updated: Date.now() };
	save(nb);
	return nb;
}

/** It's a thread again: its drive goes, its conversation and crew stay, and its profile waits to be started again. */
export async function demote(b: Bot, who: Who) {
	userOnly(who, `turn ${b.name} back into a thread`);
	remove(b.id);
	forget(b);
	if (b.thread) await threads.setMetadata(b.thread, { remove: [META] }).catch(() => {});
}

/** It goes: its profile and drive, and its thread archived. Its crew's threads stay, as threads of their own. */
export async function deleteBud(id: string, who: Who) {
	userOnly(who, "delete a Bud");
	const b = bots.get(id);
	if (b) {
		await demote(b, who);
		if (b.thread) await call("Archive", { thread: b.thread }).catch(() => {});
	}
	const t = read();
	if (t.profiles.some((p) => p.id === id)) write({ revision: t.revision, profiles: t.profiles.filter((p) => p.id !== id) });
}

/** Reads b's crew now, for an answer that says where it stands. */
export const fresh = (b: Bot) => readNow(b);
