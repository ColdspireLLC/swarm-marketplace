// Events: the route a service sends them to (/event?a=ID, on this machine
// and, where the user has public addresses on, on the internet through
// Swarm's relay), each checked against its automation's secret, or a Flux
// issue's change that flux.ts asked Flux for; then filtered by its
// conditions, held while it's paused, gathered within its window, and
// run. Every one is noted as a delivery, with what came of it.
import { http, type HTTPRequest } from "swarm";
import { eventPrompt, failing, gitlabEvent, signed, webhookEvent, windowSaid, type Event } from "./events";
import { start } from "./runner";
import { activeRun, addDelivery, automations, deliveries, updateDelivery, type Automation, type Delivery } from "./store";

export const EVENT_PATH = "/event";

/** Whether Swarm gave the plugin its route: http granted. */
export const route = { on: false, error: "" };

/** Each sender's request ids lately taken: a retry isn't run twice. */
const seen = new Map<string, number>();

/** Each automation's event waiting out its window, to run with the latest. */
const pending = new Map<string, { delivery: Delivery; timer: number }>();

const answer = (status: number, body = "") => ({ status, headers: { "content-type": "text/plain" }, body });

/** Where a service sends an automation's events: on the internet where Swarm's public addresses are on, else on this machine alone. */
export async function addressOf(a: Automation): Promise<{ url: string; public: boolean } | null> {
	if (!route.on) return null;
	const q = `?a=${encodeURIComponent(a.id)}`;
	const pub = await http.publicUrl(EVENT_PATH).catch(() => null);
	if (pub) return { url: pub + q, public: true };
	try {
		return { url: http.url(EVENT_PATH) + q, public: false };
	} catch {
		return null;
	}
}

function once(key: string): boolean {
	if (!key) return true;
	const now = Date.now();
	for (const [k, at] of seen) if (now - at > 3_600_000) seen.delete(k);
	if (seen.has(key)) return false;
	seen.set(key, now);
	return true;
}

const from = (a: Automation) => (a.on === "gitlab" ? "GitLab" : a.on === "flux" ? "Flux" : "a webhook");

/** A request to the route: whose it is, whether it's signed, and what comes of it. Answered at once; the run starts after. */
export async function receive(req: HTTPRequest) {
	const id = new URLSearchParams(req.query).get("a") ?? "";
	const a = automations.get(id);
	// A Flux automation asks Flux (flux.ts): nothing is sent to it.
	if (!a || !a.on || a.on === "flux") return answer(404, "No such automation");
	const body = req.body ?? "";
	if (!(await signed(a.on, a.secret ?? "", req.headers, body))) {
		await addDelivery({ automation: a.id, at: Date.now(), outcome: "refused", title: `A request without ${a.on === "gitlab" ? "GitLab's token" : "its signature"}`, said: "Turned away" });
		return answer(401, "Not signed with this automation's secret");
	}
	if (!once(req.headers["x-gitlab-event-uuid"] || req.headers["x-github-delivery"] || req.headers["x-request-id"] || "")) return answer(200, "Had it already");
	let ev: Event;
	if (a.on === "gitlab") {
		let parsed: unknown;
		try {
			parsed = JSON.parse(body);
		} catch {
			return answer(400, "Not JSON");
		}
		ev = gitlabEvent(parsed);
	} else ev = webhookEvent(req.headers, body);
	void take(a, ev).catch((e) => console.error(`${a.name}: ${e instanceof Error ? e.message : e}`));
	return answer(202, "Taken");
}

/** Each automation's events, taken one after another: one that comes while the last is being noted waits for it, so that its window sees them in turn. */
const chains = new Map<string, Promise<unknown>>();

/** What comes of a signed event: filtered, held, waiting out the window, or run, each automation's in the order they came. */
export function take(a: Automation, ev: Event, now = Date.now()): Promise<unknown> {
	const next = (chains.get(a.id) ?? Promise.resolve()).then(() => takeNow(automations.get(a.id) ?? a, ev, now));
	const kept = next.catch(() => {});
	chains.set(a.id, kept);
	void kept.then(() => chains.get(a.id) === kept && chains.delete(a.id));
	return next;
}

async function takeNow(a: Automation, ev: Event, now: number) {
	const note = (outcome: Delivery["outcome"], said: string) => addDelivery({ automation: a.id, at: now, outcome, title: ev.title, said });
	if (a.on === "gitlab" && a.events?.length && !a.events.includes(ev.kind)) return note("filtered", `Not one of its events: ${ev.kind.replace(/_/g, " ")}`);
	const no = failing(ev, a.conditions ?? []);
	if (no) return note("filtered", `No condition matched: ${no.field}`);
	if (!a.enabled) return note("held", "Paused at the time");
	if (a.needsOK) return note("held", "Held for your OK: Edit and Save it to allow it to run");
	const prompt = eventPrompt(a.prompt ?? "", ev, from(a));
	// Started after it's noted, outside the line: the next event needn't wait for a thread to start.
	if (!a.coalesceMs) return void run(a, await addDelivery({ automation: a.id, at: now, outcome: "waiting", title: ev.title, said: "Starting…", prompt })).catch((e) => console.error(`${a.name}: ${e instanceof Error ? e.message : e}`));
	// Within its window: the one waiting came with this one, which waits in its place, the window going on from the first.
	const was = pending.get(a.id);
	const d = await addDelivery({ automation: a.id, at: now, outcome: "waiting", title: ev.title, said: `Runs with the latest within ${windowSaid(a.coalesceMs)}`, prompt });
	if (was) {
		clearTimeout(was.timer);
		await updateDelivery(was.delivery, { outcome: "coalesced", said: `Came with ${ev.name ?? ev.title} within ${windowSaid(a.coalesceMs)}` });
	}
	const due = (was ? was.delivery.at : now) + a.coalesceMs;
	pending.set(a.id, { delivery: d, timer: setTimeout(() => void windowEnded(a.id), Math.max(0, due - Date.now())) });
}

async function windowEnded(id: string) {
	const p = pending.get(id);
	pending.delete(id);
	const a = automations.get(id);
	// Deleted meanwhile, or no longer taking events: what waited goes with it.
	if (!p || !a?.on) return;
	await run(a, p.delivery);
}

/** Runs a delivery's prompt: a run started, or held where its last run is still going. */
async function run(a: Automation, d: Delivery) {
	const prompt = d.prompt ?? a.prompt ?? "";
	const going = activeRun(a.id);
	const r = await start(a, "event", prompt);
	if (going || r.status === "skipped") return updateDelivery(d, { outcome: "held", said: r.summary ?? "Its last run was still going", run: r.id });
	if (r.status === "failed") return updateDelivery(d, { outcome: "ran", said: `Failed: ${r.summary ?? ""}`, run: r.id, thread: r.thread });
	return updateDelivery(d, { outcome: "ran", said: a.target ? "Told its thread" : "Started a thread", run: r.id, thread: r.thread });
}

/** As the plugin starts: an event that waited out its window across a restart runs now, the latest of each. */
export async function settleWaiting() {
	for (const a of automations.values()) {
		const waiting = (deliveries.get(a.id) ?? []).filter((d) => d.outcome === "waiting");
		if (!waiting.length) continue;
		const [latest, ...older] = waiting;
		for (const d of older) await updateDelivery(d, { outcome: "coalesced", said: `Came with ${latest!.title}` });
		if (a.enabled && !a.needsOK) await run(a, latest!);
		else await updateDelivery(latest!, { outcome: "held", said: "Paused at the time" });
	}
}

/** Its route, as the plugin starts: where http isn't granted, events can't reach it, which the page says. */
export function registerRoute() {
	try {
		http.route("POST", EVENT_PATH, receive, { auth: "none" });
		route.on = true;
	} catch (e) {
		route.error = e instanceof Error ? e.message : String(e);
	}
}
