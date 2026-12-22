// Webhooks, forwarded to a thread's dev server, as Stripe's CLI listens:
//
// - Stripe sends test mode's events to one endpoint of the account's, made
//   as forwarding first starts, at this Swarm's public address (Coldspire's
//   relay: no port open, wherever Swarm runs). It's on while a forward is,
//   and off while none is.
// - Each event, its signature checked, goes to each thread's forward that
//   takes its type: POSTed to its URL on this computer (localhost), signed
//   again with the forwarding secret, as Stripe signs one. That secret is
//   the same for every forward and stays: the dev server's
//   STRIPE_WEBHOOK_SECRET is set once.
// - A forward lives with its thread: archived or deleted, it goes, and the
//   endpoint turns off with the last one.
// - Replays send an event Stripe already has (up to 30 days old) to a
//   thread's forward, signed the same, for the handler's other paths.
//
// What each delivery did (the server's status, its answer's start, how
// long) is kept for the last 30 of each forward, while Swarm runs.
import { call, http, on, settings, storage, ui } from "swarm";
import * as api from "./stripe";
import { connOf, keys, message, syncNav } from "./store";
import { sign, takes, verify } from "./sign";

export { sign, takes, verify };

export interface Forward {
	id: string;
	thread: string;
	project: string;
	url: string;
	/** Event types it takes: "*" for all, or names, with invoice.* for a kind. */
	events: string[];
	created: number;
}

export interface Delivery {
	event: string;
	type: string;
	at: number;
	/** The dev server's status; 0 for none (it wasn't reached). */
	status: number;
	ms: number;
	error: string;
	/** The start of its answer. */
	body: string;
	replay?: boolean;
}

/** The endpoint Stripe sends to, and the secrets: kept in the keychain. */
interface Kept {
	endpoint?: string;
	/** The endpoint's signing secret, which Stripe signs its events with. */
	secret?: string;
	url?: string;
	account?: string;
	/** What forwarded events are signed with: the dev server's STRIPE_WEBHOOK_SECRET. */
	signing?: string;
}

function kept(): Kept {
	try {
		return JSON.parse(String(settings.get("forwarding") || "{}")) ?? {};
	} catch {
		return {};
	}
}

const keep = (k: Kept) => settings.set({ forwarding: JSON.stringify(k) });

/** The forwarding secret, made the first time it's asked for: whsec_ and 32 random bytes, as Stripe's. */
export function signingSecret(): string {
	const k = kept();
	if (k.signing) return k.signing;
	const b = crypto.getRandomValues(new Uint8Array(32));
	k.signing = "whsec_" + [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
	keep(k);
	return k.signing;
}

/** A new forwarding secret, in place of the one there was. */
export function newSigningSecret(): string {
	const k = kept();
	delete k.signing;
	keep(k);
	return signingSecret();
}

export const fwd = {
	list: [] as Forward[],
	deliveries: new Map<string, Delivery[]>(),
	counts: new Map<string, { ok: number; failed: number }>(),
	/** The endpoint as it stands: on, off, or what went wrong making it. */
	endpoint: { status: "" as "" | "on" | "off" | "error", err: "", url: "" },
	/** Forwards being sent to right now, by id. */
	sending: new Set<string>(),
	/**
	 * Whether Stripe takes Stripe's events: it may receive HTTP, which is
	 * optional, as it started. Off, forwarding is, and says what it needs;
	 * Swarm starts Stripe again as HTTP is granted or taken back, so it
	 * holds while Stripe runs.
	 */
	routed: true,
};

/** What forwarding says without HTTP, where it would start. */
export const NEEDS_HTTP = "Forwarding webhooks needs Stripe's Receive HTTP requests permission: grant it in Plugins, Stripe, Permissions.";

/** The last a forward's deliveries keep. */
const KEEP = 30;

/** What a project's forward was, offered again in its next thread. */
export interface Remembered {
	url: string;
	events: string[];
}

export function remembered(project: string): Remembered | undefined {
	return (storage.get<{ [p: string]: Remembered }>("projects") ?? {})[project];
}

/** The projects that forwarded webhooks: they use Stripe. */
export const stripeProjects = () => Object.keys(storage.get<{ [p: string]: Remembered }>("projects") ?? {});

function remember(project: string, r: Remembered) {
	if (!project) return;
	const all = storage.get<{ [p: string]: Remembered }>("projects") ?? {};
	all[project] = r;
	storage.set("projects", all);
}

const save = () => storage.set("forwards", fwd.list);

/** A forward's URL, checked: on this computer, http or https, with a port. */
export function urlProblem(raw: string): string {
	let u: URL;
	try {
		u = new URL(/^https?:\/\//.test(raw) ? raw : `http://${raw}`);
	} catch {
		return `${raw} isn't an address: give one as localhost:3000/webhooks/stripe.`;
	}
	if (!["localhost", "127.0.0.1", "[::1]"].includes(u.hostname)) return `Forwarding goes to this computer's dev servers only: give localhost:PORT/path, not ${u.hostname}.`;
	return "";
}

/** A forward's URL as it's kept: http://localhost:3000/path. */
export const normalUrl = (raw: string) => {
	const u = new URL(/^https?:\/\//.test(raw) ? raw : `http://${raw}`);
	return u.toString();
};

export const forwardsOf = (thread: string) => fwd.list.filter((f) => f.thread === thread);

// ---- The endpoint ----

/** The test key: forwarding is test mode's. */
function testConn(): api.Conn {
	const c = connOf("test");
	if (!c) throw new Error("Forwarding needs a test-mode key: give one in Settings, Stripe.");
	return c;
}

async function publicUrl(): Promise<string> {
	let u: string | null;
	try {
		u = await http.publicUrl("/webhook");
	} catch (e) {
		throw new Error(`Stripe can't reach Swarm: ${message(e)}. Grant Stripe "Take requests from the internet" in Settings, Plugins.`);
	}
	if (!u) throw new Error("Stripe can't reach Swarm: Swarm's public addresses are off, or Coldspire's relay can't be reached. Turn them on in Settings, General, and try again.");
	return u;
}

/**
 * What changes the endpoint, one after another: two threads starting at
 * once make one endpoint, and a stop racing a start doesn't turn it off
 * under the start.
 */
let chain: Promise<unknown> = Promise.resolve();
function serial<T>(fn: () => Promise<T>): Promise<T> {
	const next = chain.then(fn, fn);
	chain = next.catch(() => undefined);
	return next;
}

/** Makes sure Stripe sends test events to this Swarm: the endpoint there, at its address, on. */
export const ensureEndpoint = () => serial(ensureNow);

async function ensureNow(): Promise<void> {
	const c = testConn();
	const url = await publicUrl();
	const k = kept();
	const account = keys().account?.id ?? "";
	let ep: api.WebhookEndpoint | undefined;
	if (k.endpoint && k.account === account) {
		try {
			ep = await api.req<api.WebhookEndpoint>(c, "GET", `/v1/webhook_endpoints/${k.endpoint}`);
		} catch (e) {
			if (!(e instanceof api.StripeError) || e.status !== 404) throw e;
		}
	}
	if (ep && k.secret) {
		if (ep.url !== url || ep.status !== "enabled") ep = await api.req<api.WebhookEndpoint>(c, "POST", `/v1/webhook_endpoints/${ep.id}`, { url, disabled: false });
	} else {
		ep = await api.req<api.WebhookEndpoint>(c, "POST", "/v1/webhook_endpoints", {
			url,
			"enabled_events[]": "*",
			description: "Swarm: forwards test events to threads' dev servers. Swarm turns it on and off; delete it to stop.",
			metadata: { swarm: "forwarding" },
		});
		k.secret = ep.secret;
	}
	k.endpoint = ep.id;
	k.url = url;
	k.account = account;
	keep(k);
	fwd.endpoint = { status: "on", err: "", url };
}

/** Turns the endpoint off while nothing forwards, so Stripe sends nothing it would only drop. */
const pause = () => serial(() => (fwd.list.length ? Promise.resolve() : disable()));

/** Turns the endpoint off as Swarm stops: on again as it starts, where a forward is. */
export const suspend = () => serial(disable);

async function disable() {
	const k = kept();
	const c = connOf("test");
	if (!k.endpoint || !c) return;
	try {
		await api.req(c, "POST", `/v1/webhook_endpoints/${k.endpoint}`, { disabled: true });
		fwd.endpoint = { status: "off", err: "", url: k.url ?? "" };
	} catch (e) {
		// Gone already: made again as forwarding next starts.
		if (e instanceof api.StripeError && e.status === 404) fwd.endpoint = { status: "off", err: "", url: "" };
	}
	ui.update();
}

// ---- Forwards ----

/**
 * Starts forwarding test events to url, for a thread; the same url again
 * changes its events. Where Stripe can't reach Swarm (public addresses off,
 * the relay away), the forward still starts, replays reach it, and warn
 * says why Stripe's own events won't yet.
 */
export async function listen(thread: string, project: string, url: string, events: string[] = ["*"]): Promise<{ forward: Forward; warn: string }> {
	if (!fwd.routed) throw new Error(NEEDS_HTTP);
	const p = urlProblem(url);
	if (p) throw new Error(p);
	testConn();
	const u = normalUrl(url);
	let warn = "";
	try {
		await ensureEndpoint();
	} catch (e) {
		if (e instanceof api.StripeError) throw e;
		warn = message(e);
		fwd.endpoint = { status: "error", err: warn, url: "" };
	}
	signingSecret();
	let f = fwd.list.find((x) => x.thread === thread && x.url === u);
	if (f) f.events = events;
	else {
		f = { id: `fw_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, thread, project, url: u, events, created: Date.now() };
		fwd.list.push(f);
	}
	save();
	remember(project, { url: u, events });
	ui.update();
	syncNav();
	return { forward: f, warn };
}

/** Stops a thread's forwards (one url's, or all of them); the endpoint turns off with the last. */
export async function stop(thread: string, url?: string): Promise<number> {
	const u = url ? normalUrl(url) : undefined;
	const gone = fwd.list.filter((f) => f.thread === thread && (!u || f.url === u));
	if (!gone.length) return 0;
	fwd.list = fwd.list.filter((f) => !gone.includes(f));
	for (const f of gone) {
		fwd.deliveries.delete(f.id);
		fwd.counts.delete(f.id);
	}
	save();
	ui.update();
	if (!fwd.list.length) await pause();
	return gone.length;
}

// ---- Delivering ----

/** How long a dev server has to answer: Stripe's own. */
const DELIVERY_TIMEOUT = 20_000;

/** Sends an event's body to a forward, signed, and keeps what happened. */
export async function deliver(f: Forward, body: string, ev: { id: string; type: string }, replay = false): Promise<Delivery> {
	const started = Date.now();
	const d: Delivery = { event: ev.id, type: ev.type, at: started, status: 0, ms: 0, error: "", body: "", replay };
	fwd.sending.add(f.id);
	ui.update();
	try {
		const res = await fetch(f.url, {
			method: "POST",
			headers: { "Content-Type": "application/json; charset=utf-8", "Stripe-Signature": await sign(signingSecret(), body), "User-Agent": "Stripe/1.0 (+https://stripe.com/docs/webhooks)" },
			body,
			signal: AbortSignal.timeout(DELIVERY_TIMEOUT),
		});
		d.status = res.status;
		d.body = (await res.text()).slice(0, 600);
	} catch (e) {
		const m = message(e);
		d.error = /abort|timeout/i.test(m) ? `No answer in ${DELIVERY_TIMEOUT / 1000} seconds.` : /refused|connect/i.test(m) ? `Nothing answers at ${f.url}: is the dev server running?` : m;
	}
	d.ms = Date.now() - started;
	fwd.sending.delete(f.id);
	// It was stopped while this was sent: keep nothing of it.
	if (!fwd.list.includes(f)) return d;
	const list = fwd.deliveries.get(f.id) ?? [];
	list.unshift(d);
	if (list.length > KEEP) list.length = KEEP;
	fwd.deliveries.set(f.id, list);
	const n = fwd.counts.get(f.id) ?? { ok: 0, failed: 0 };
	ok(d) ? n.ok++ : n.failed++;
	fwd.counts.set(f.id, n);
	ui.update();
	return d;
}

export const ok = (d: Delivery) => d.status >= 200 && d.status < 300;

/** Stripe's request to the public route: checked, then passed to each forward that takes it. */
async function onWebhook(req: { headers: { [k: string]: string }; body?: string }) {
	const body = req.body ?? "";
	const header = Object.entries(req.headers).find(([k]) => k.toLowerCase() === "stripe-signature")?.[1] ?? "";
	const k = kept();
	if (!k.secret || !(await verify(header, body, k.secret))) return { status: 400, body: "bad signature" };
	let ev: api.StripeEvent;
	try {
		ev = JSON.parse(body);
	} catch {
		return { status: 400, body: "not JSON" };
	}
	if (ev.livemode) return { status: 200, body: "live events aren't forwarded" };
	if (!connOf("test")) return { status: 200, body: "forwarding is off: no test key" };
	for (const f of fwd.list) if (takes(f, ev.type)) void deliver(f, body, ev);
	return { status: 200, headers: { "Content-Type": "application/json" }, body: '{"received":true}' };
}

/** Sends an event Stripe has to a thread's forwards (or one url's), signed as a new one is. */
export async function replay(thread: string, eventId: string, url?: string): Promise<{ forward: Forward; delivery: Delivery }[]> {
	const targets = forwardsOf(thread).filter((f) => !url || f.url === normalUrl(url));
	if (!fwd.routed) throw new Error(NEEDS_HTTP);
	if (!targets.length) throw new Error(url ? `This thread doesn't forward to ${url}.` : "This thread forwards no webhooks: start with swarm stripe listen URL.");
	const ev = await api.req<api.StripeEvent>(testConn(), "GET", `/v1/events/${encodeURIComponent(eventId)}`);
	const body = JSON.stringify(ev, null, 2);
	return Promise.all(targets.map(async (f) => ({ forward: f, delivery: await deliver(f, body, ev, true) })));
}

// ---- With Swarm ----

/** The threads gone: their forwards go, and the endpoint off with the last. */
async function sweep() {
	if (!fwd.list.length) return;
	let threads: { id: string; archived?: boolean }[];
	try {
		threads = await call("Threads", {});
	} catch {
		return;
	}
	const alive = new Set(threads.filter((t) => !t.archived).map((t) => t.id));
	for (const t of new Set(fwd.list.map((f) => f.thread))) if (!alive.has(t)) await stop(t);
}

export async function startForwarding() {
	try {
		http.route("POST", "/webhook", onWebhook, { auth: "none" });
	} catch (e) {
		if (!/ may not .*: grant it in Plugins/.test(message(e))) throw e;
		// The forwards kept wait for HTTP: none is shown as forwarding while nothing can reach it.
		fwd.routed = false;
		return;
	}
	fwd.list = (storage.get<Forward[]>("forwards") ?? []).filter((f) => f && f.id && f.thread && f.url);
	on("event", (e) => {
		if ((e.type === "thread.archived" || e.type === "thread.deleted") && e.thread && forwardsOf(e.thread).length) void stop(e.thread);
	});
	await sweep();
	if (fwd.list.length) {
		try {
			await ensureEndpoint();
		} catch (e) {
			fwd.endpoint = { status: "error", err: message(e), url: "" };
		}
	} else if (kept().endpoint) fwd.endpoint = { status: "off", err: "", url: kept().url ?? "" };
	ui.update();
}

/** Whether forwarding's endpoint is this one: the page leaves it out of the account's own. */
export const isOurs = (e: api.WebhookEndpoint) => e.id === kept().endpoint || e.metadata?.swarm === "forwarding";

/**
 * Deletes the endpoint in Stripe, with the test key it was made with, and
 * forgets it: the test key's going, or the account's changing. Nothing's
 * left sending to a Swarm that would refuse it.
 */
export const retireEndpoint = () =>
	serial(async () => {
		const k = kept();
		const c = connOf("test");
		if (k.endpoint && c) {
			try {
				await api.req(c, "DELETE", `/v1/webhook_endpoints/${k.endpoint}`);
			} catch {
				// Gone already, or the key no longer reaches it: Stripe turns an endpoint that fails off itself.
			}
		}
		forgetEndpoint();
	});

/** Stops every forward: the test key's gone. */
export function stopAll() {
	fwd.list = [];
	fwd.deliveries.clear();
	fwd.counts.clear();
	save();
	ui.update();
}

/** Forgets the endpoint, for another account's keys. */
function forgetEndpoint() {
	const k = kept();
	delete k.endpoint;
	delete k.secret;
	delete k.url;
	delete k.account;
	keep(k);
	fwd.endpoint = { status: "", err: "", url: "" };
}
