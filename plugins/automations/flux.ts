// A Flux issue as an event: Flux's plugin tells other plugins of the
// issues created and relabelled (its rpc changes, from a cursor the caller
// keeps), and while any automation is set off by one, this asks it every
// minute, keeping one cursor for them all across a restart. Each change is
// taken by each Flux automation as a webhook's event is (hooks.ts's take):
// its kinds and conditions, held while paused, gathered within its window,
// and run. Where Flux isn't there, or Automations may not ask it, the card
// says so.
import { rpc, storage, ui } from "swarm";
import { failing, MAX_EVENT, type Event } from "./events";
import { take } from "./hooks";
import { automations, type Automation } from "./store";

/** How often Flux is asked: what changed since, a page at a time. */
export const FLUX_EVERY = 60_000;
/** The most pages one look drains: a backlog past it waits for the next. */
const MAX_PAGES = 20;
const CURSOR = "fluxCursor";

/** What Flux says of a change (its plugin's changes.ts). */
export interface FluxChange {
	id: string;
	kind: string;
	issue: { id: string; key: string; title: string; url: string; project: { key: string; name: string }; status: string; priority: string; labels: string[] };
	added: string[];
	removed: string[];
	by: { id: string; username: string; name: string } | null;
	at: string;
}

/** How Automations stands with Flux: on, or why it can't ask it; and when it last did. */
export const flux = ui.store({ state: "idle" as "idle" | "on" | "missing" | "refused" | "old" | "offline", said: "", lookedAt: 0 });

/** What the card says of Flux, where it can't be asked. */
export function fluxSaid(): string {
	switch (flux.state) {
		case "missing":
			return "Flux's plugin isn't running here: install it from the marketplace, or turn it on, in Settings, Plugins.";
		case "refused":
			return "Automations may not ask Flux: tick Call flux in Settings, Plugins, Automations.";
		case "old":
			return "This Flux doesn't tell other plugins of new or labelled issues: update it in Settings, Plugins.";
		case "offline":
			return flux.said || "Flux isn't connected.";
		default:
			return "";
	}
}

const str = (v: unknown) => (typeof v === "string" ? v : "");
const list = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);

/** A change as an event: what it was in a line ("CONDUISH-88 created, label bug"), the fields conditions and {{…}} read, and the whole of it to quote. */
export function fluxEvent(c: FluxChange): Event {
	const labels = list(c.issue?.labels);
	const added = list(c.added);
	const removed = list(c.removed);
	const key = str(c.issue?.key);
	const title =
		c.kind === "created"
			? `${key} created${labels.length ? `, label${labels.length === 1 ? "" : "s"} ${labels.join(", ")}` : ""}`
			: `${key} ${[added.length ? `labelled ${added.join(", ")}` : "", removed.length ? `unlabelled ${removed.join(", ")}` : ""].filter(Boolean).join(", ")}`;
	const fields: Event["fields"] = {
		key,
		title: str(c.issue?.title),
		project: str(c.issue?.project?.key),
		label: labels,
		added,
		removed,
		who: str(c.by?.username),
		status: str(c.issue?.status),
		priority: str(c.issue?.priority),
		url: str(c.issue?.url),
	};
	const text = JSON.stringify(c, null, 1);
	return { title, name: key, kind: c.kind, fields, text: text.length > MAX_EVENT ? text.slice(0, MAX_EVENT) + "\n… (cut short)" : text };
}

/**
 * Whether a Flux automation takes a change at all: one of its kinds, in
 * its project. What isn't is no delivery of its: a workspace's every
 * other issue would push its own out of the list. Taken (true), its other
 * conditions still filter, as a webhook's do.
 */
export function fluxTakes(a: Automation, ev: Event): boolean {
	// A label taken off alone isn't labelled.
	if (ev.kind !== "created" && !(ev.kind === "labelled" && (ev.fields.added as string[]).length)) return false;
	if (a.events?.length && !a.events.includes(ev.kind)) return false;
	return !failing(ev, (a.conditions ?? []).filter((c) => c.field === "project"));
}

const fluxAutomations = () => [...automations.values()].filter((a) => a.on === "flux");

let timer: ReturnType<typeof setTimeout> | null = null;
let looking: Promise<void> | null = null;
/** Whether it asks Flux: a Flux automation was there when last told, or at start, where a cursor is kept. */
let asking = true;

/** After any change to what's kept: asks Flux while a Flux automation is there; none, it stops, and its cursor goes, so the next starts from then. */
export function syncFlux() {
	if (fluxAutomations().length) {
		asking = true;
		if (!timer && !looking) void look();
		return;
	}
	if (!asking || looking) return;
	asking = false;
	if (timer) clearTimeout(timer);
	timer = null;
	storage.delete(CURSOR);
	flux.state = "idle";
}

/** Asks Flux now: what changed since its cursor, each taken by each Flux automation; then again in a minute. */
export function look(): Promise<void> {
	if (looking) return looking;
	if (timer) clearTimeout(timer);
	timer = null;
	looking = lookNow().finally(() => {
		looking = null;
		flux.lookedAt = Date.now();
		if (fluxAutomations().length) timer = setTimeout(() => void look(), FLUX_EVERY);
		else syncFlux();
	});
	return looking;
}

/** Asks Flux how it stands, for the form, before any automation keeps a cursor: no change is taken, none kept. */
export async function probeFlux() {
	if (looking || fluxAutomations().length) return;
	try {
		await rpc.call("flux", "changes", {});
		flux.state = "on";
		flux.said = "";
	} catch (e) {
		said(e);
	}
}

function said(e: unknown) {
	const text = e instanceof Error ? e.message : String(e);
	flux.said = text;
	flux.state = /may not call flux/i.test(text) ? "refused" : /no plugin "?flux"? is running/i.test(text) ? "missing" : /has no handler/i.test(text) ? "old" : "offline";
}

async function lookNow() {
	if (!fluxAutomations().length) return;
	try {
		let cursor = storage.get<string>(CURSOR) ?? null;
		for (let page = 0; page < MAX_PAGES && fluxAutomations().length; page++) {
			const r = (await rpc.call("flux", "changes", cursor ? { since: cursor } : {})) as { cursor?: unknown; changes?: unknown; more?: unknown } | null;
			if (!r || typeof r.cursor !== "string" || !Array.isArray(r.changes)) throw new Error("Flux answered changes with something else.");
			for (const c of r.changes as FluxChange[]) {
				if (!c || typeof c !== "object" || !c.issue) continue;
				const ev = fluxEvent(c);
				// Each automation's in turn: its window sees them in their order.
				for (const a of fluxAutomations()) if (fluxTakes(a, ev)) await take(a, ev);
			}
			// Past what's taken, once it's noted: a restart before it takes them again, not never.
			cursor = r.cursor;
			storage.set(CURSOR, cursor);
			if (r.more !== true) break;
		}
		flux.state = "on";
		flux.said = "";
	} catch (e) {
		said(e);
	}
}
