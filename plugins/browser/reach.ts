// A thread on another computer: its agent works on a machine joined to
// Swarm, and its dev server listens on that machine's localhost, not
// this one's, where Chromium runs. Each of that machine's ports a page
// of the thread's is opened at is forwarded here (swarm.machines.forward),
// at the same number where it's free, so the address stays the one the
// agent knows; where it isn't, the page is at the port it got, which is
// kept, to be the same after a restart. The page reaches it through
// Swarm's guard, which knows the forwards, and nothing else here.
import swarm, { call, storage } from "swarm";
import { loopbackPort, withPort } from "./address";
import { PageError, placing, reaching } from "./browser";

/** Where a thread's agent works: its folder, and the machine it's on ("" this one). */
export type Place = { dir: string; machine: string };
const places = new Map<string, Place>();

export async function placeOf(thread: string): Promise<Place> {
	const known = places.get(thread);
	if (known) return known;
	try {
		const t = (await call("Threads", {})).find((x) => x.id === thread);
		const place = { dir: String(t?.dir ?? ""), machine: String(t?.machine ?? "") };
		if (place.dir) places.set(thread, place);
		return place;
	} catch {
		return { dir: "", machine: "" };
	}
}

placing.of = placeOf;

type Forward = { port: number; close(): void };
/** Each thread's forwards, by the machine's port. */
const open = new Map<string, Map<number, Forward>>();
/** In flight, so that two pages asking at once share one. */
const opening = new Map<string, Promise<Forward>>();

/** The ports each thread's pages were given here, by the machine's: asked for again after a restart. */
const keptPorts = (): Record<string, Record<string, number>> => (storage.get("ports") as Record<string, Record<string, number>> | undefined) ?? {};

/** A port of the thread's machine, here: the port here. */
export async function forward(thread: string, machine: string, port: number): Promise<number> {
	const mine = open.get(thread) ?? new Map<number, Forward>();
	open.set(thread, mine);
	const have = mine.get(port);
	if (have) return have.port;
	const machines = swarm.machines as typeof swarm.machines | undefined;
	if (typeof machines?.forward !== "function") throw new PageError("This thread works on another computer, whose localhost this Swarm can't yet reach for a plugin: update Swarm.");
	const key = `${thread}:${port}`;
	const local = keptPorts()[thread]?.[String(port)];
	const p: Promise<Forward> = opening.get(key) ?? machines.forward(machine, port, local ? { local } : {}).finally(() => opening.delete(key));
	opening.set(key, p);
	const f = await p;
	mine.set(port, f);
	if (f.port !== port) {
		const all = keptPorts();
		(all[thread] ??= {})[String(port)] = f.port;
		storage.set("ports", all);
	}
	return f.port;
}

/** The machine's port a port here stands for, for a thread: itself where it's the same number. */
function remoteOf(thread: string, local: number): number {
	for (const [remote, here] of Object.entries(keptPorts()[thread] ?? {})) if (here === local) return Number(remote);
	return local;
}

/**
 * An address as Chromium here reaches it, for a thread: one on
 * localhost is the thread's machine's, forwarded here, and has the
 * port it got.
 */
reaching.url = async (thread: string, url: string, machine: string): Promise<string> => {
	if (!machine) return url;
	// A file, or a page of the browser's own, is this computer's: its agent's is another.
	if (url && url !== "about:blank" && !/^https?:\/\/[^/]/i.test(url)) throw new PageError(`This thread works on another computer: its pages are at http and https addresses, not ${url}.`);
	const port = loopbackPort(url);
	if (port === null) return url;
	// An address of a page already here names the port here.
	const remote = remoteOf(thread, port);
	let here: number;
	try {
		here = await forward(thread, machine, remote);
	} catch (e) {
		if (e instanceof PageError) throw e;
		throw new PageError(`Couldn't reach localhost:${remote} on the thread's machine: ${e instanceof Error ? e.message : e}`);
	}
	return here === port ? url : withPort(url, here);
};

/** What to tell of a thread's ports that aren't here what they are there. */
export function reachNote(thread: string): string {
	const moved = [...(open.get(thread) ?? [])].filter(([remote, f]) => f.port !== remote);
	return moved.length ? `This thread works on another computer: ${moved.map(([remote, f]) => `its localhost:${remote} is localhost:${f.port} in the browser`).join(", ")}.` : "";
}

/** A thread is no more: its forwards close, and what was kept of it goes. */
export function unreach(thread: string) {
	for (const f of open.get(thread)?.values() ?? []) f.close();
	open.delete(thread);
	places.delete(thread);
	const all = keptPorts();
	if (all[thread]) {
		delete all[thread];
		storage.set("ports", all);
	}
}
