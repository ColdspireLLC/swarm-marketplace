// What the plugin holds: the keys and the mode shown, and what it read of
// Stripe in each mode (the dashboard's figures, the lists, the objects
// opened), each with when it was read, whether it's being read and what
// went wrong. What's held is bounded: a page of each list as it's read
// (more as the user asks), the last 40 objects opened, and the figures of
// the ranges shown, never every object of an account.
import { settings, ui } from "swarm";
import * as api from "./stripe";
import * as m from "./metrics";

export const PAGE = "stripe";

/** The keys, and what they're of: kept in the keychain, as one secret. */
export interface Keys {
	test?: string;
	live?: string;
	account?: { id: string; name: string; country?: string; currency?: string };
}

export function keys(): Keys {
	try {
		const k = JSON.parse(String(settings.get("keys") || "{}"));
		return k && typeof k === "object" ? k : {};
	} catch {
		return {};
	}
}

export function saveKeys(k: Keys) {
	settings.set({ keys: JSON.stringify(k) });
}

const STRIPE = "https://api.stripe.com";

/**
 * Where a key's requests go: Stripe's API. Only the tests' own keys go to
 * another address (apiBase, a fake Stripe on this computer), so whatever
 * changes that setting, a real key never goes anywhere but Stripe.
 */
export function baseFor(key: string): string {
	const set = String(settings.get("apiBase") || STRIPE);
	return set === STRIPE || /FakeKeyForSwarmTests/.test(key) ? set : STRIPE;
}

/** The mode shown: the one chosen where its key is there, else the one that is. */
export function mode(): api.Mode {
	const k = keys();
	const chosen = settings.get("mode") === "live" ? "live" : "test";
	if (k[chosen]) return chosen;
	return k.test ? "test" : k.live ? "live" : chosen;
}

export function connOf(mo: api.Mode): api.Conn | null {
	const key = keys()[mo];
	return key ? { key, mode: mo, base: baseFor(key) } : null;
}

/** The connection of the mode shown, null with no key for it. */
export const conn = () => connOf(mode());

export function setMode(mo: api.Mode) {
	if (mo === mode()) return;
	settings.set({ mode: mo });
	syncNav();
	ui.update();
}

export const accountName = () => keys().account?.name || "Stripe";
export const currency = () => keys().account?.currency ?? "";

/** A refusal as a line to show. */
export const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

// ---- What's read, by mode ----

export interface Slot<T> {
	value?: T;
	reading: boolean;
	err: string;
	at: number;
}

const slot = <T>(): Slot<T> => ({ reading: false, err: "", at: 0 });

export interface ListState<T> extends Slot<T[]> {
	more: boolean;
	truncated?: boolean;
	/** The filter it's read with (a status), "" for all. */
	filter: string;
}

export interface Overview {
	range: m.Range;
	volume: m.Volume;
	payments: m.Payments;
	recurring: m.Recurring;
	customers: { series: number[]; total: number; prev: number };
	buckets: m.Bucket[];
	/** Something was too much to read whole: the figures are of the newest so many. */
	truncated: string[];
	recent: api.Charge[];
}

export interface Opened {
	obj?: any;
	/** What's read beside it: a customer's subscriptions, an invoice's preview… */
	related: { [k: string]: unknown };
	reading: boolean;
	err: string;
	at: number;
}

/** What a window has of an object opened: what the user does there, which another window (a phone beside a desktop) has its own of. */
export interface Pane {
	/** Its JSON shown. */
	raw: boolean;
	/** The action it began, under way. */
	busy: string;
}

/** The customers' search, read of Stripe's search, for what's typed; and the timer of its typing. */
export type Found = Slot<api.Customer[]> & { q: string; typing?: ReturnType<typeof setTimeout> };

export interface Side {
	overview: Map<m.Range, Slot<Overview>>;
	balance: Slot<api.Balance>;
	attention: Slot<Attention>;
	/** By name, and the filter where Stripe filters it (listOf): one for each filter a window shows. */
	lists: Map<string, ListState<any>>;
	opened: Map<string, Opened>;
}

/** What needs the user: disputes to answer, subscriptions past due, invoices overdue, payouts that failed, an endpoint Stripe turned off. */
export interface Attention {
	disputes: api.Dispute[];
	pastDue: api.Subscription[];
	overdue: api.Invoice[];
	payouts: api.Payout[];
	nextPayouts: api.Payout[];
	endpoints: api.WebhookEndpoint[];
}

const side = (): Side => ({ overview: new Map(), balance: slot(), attention: slot(), lists: new Map(), opened: new Map() });
const found = (): { [k in api.Mode]: Found } => ({ test: { ...slot(), q: "" }, live: { ...slot(), q: "" } });

export const state = {
	sides: { test: side(), live: side() } as { [k in api.Mode]: Side },
	/** The account's check as the page opens: its name, and the key still good. */
	checked: { test: 0, live: 0 } as { [k in api.Mode]: number },
};

/**
 * What the user does in the page, each window its own (window: a phone's
 * and a desktop's renders and handlers each read theirs, so what's chosen
 * or typed on one isn't on the other): the dashboard's range, each view's
 * search and each list's filter, the customers its search found in each
 * mode, and what it has of each object opened. What a render fills in, it
 * fills in place (found, panes): a render for no window, before Swarm
 * renders the page for each, then fills in no window's.
 */
export const looking = ui.store(
	{
		range: "30d" as m.Range,
		searches: {} as { [view: string]: string },
		filters: {} as { [list: string]: string },
		found: found(),
		panes: new Map<string, Pane>(),
	},
	{ window: true, shallow: true },
);

export const here = () => state.sides[mode()];

/** Runs fn for every window, as the plugin's own doing: on a Swarm from before there's one copy, and fn runs as it is. */
export const everyWindow = <T>(fn: () => T): T => (typeof ui.forEveryWindow === "function" ? ui.forEveryWindow(fn) : fn());

/** Forgets what was read: the keys changed. What every window found and had of objects goes with it. */
export function forget() {
	state.sides = { test: side(), live: side() };
	everyWindow(() => {
		looking.found = found();
		looking.panes = new Map();
	});
	productsRead = { test: 0, live: 0 };
	productsReading = {};
	api.productNames.clear();
	state.checked = { test: 0, live: 0 };
}

/** How long what's read stays fresh before a look at it reads it again. */
export const STALE = 120_000;

const fresh = (s: { at: number; reading: boolean }) => s.reading || Date.now() - s.at < STALE;

async function fill<T>(s: Slot<T>, read: () => Promise<T>, force = false): Promise<void> {
	if (s.reading || (!force && s.at && Date.now() - s.at < STALE)) return;
	s.reading = true;
	ui.update();
	try {
		s.value = await read();
		s.err = "";
	} catch (e) {
		s.err = message(e);
	}
	s.reading = false;
	s.at = Date.now();
	ui.update();
	syncNav();
}

// ---- The dashboard ----

/** The most of a kind the dashboard reads for its figures: past it, they're of the newest so many, and say so. */
export const MAX = { txns: 5000, charges: 3000, subs: 3000, customers: 3000 };

export function overviewOf(range: m.Range): Slot<Overview> {
	const s = here().overview;
	let o = s.get(range);
	if (!o) s.set(range, (o = slot()));
	return o;
}

/**
 * Every subscription the figures need, read by status: those that are
 * there (active, past due, trialing, paused, unpaid) each whole up to the
 * most, then the canceled ones, newest first. Read as one list of every
 * status, a big account's oldest paying subscriptions would be the ones
 * cut, and its MRR low.
 */
async function readSubscriptions(c: api.Conn, signal?: AbortSignal): Promise<{ items: api.Subscription[]; truncated: boolean }> {
	const statuses = ["active", "past_due", "trialing", "paused", "unpaid", "canceled"];
	const lists = await Promise.all(statuses.map((status) => api.all<api.Subscription>(c, "/v1/subscriptions", { status, "expand[]": "data.discounts" }, MAX.subs, signal)));
	return { items: lists.flatMap((l) => l.items), truncated: lists.some((l) => l.truncated) };
}

/** The figures of a range, read and counted: the dashboard's, and swarm stripe metrics'. */
export async function computeOverview(c: api.Conn, range: m.Range, signal?: AbortSignal): Promise<Overview> {
	const now = Date.now() / 1000;
	const bs = m.buckets(range, now);
	const { prev } = m.span(range, now);
	const since = { "created[gte]": Math.floor(prev) };
	const [txns, , charges, subs, custs] = await Promise.all([
		api.all<api.BalanceTransaction>(c, "/v1/balance_transactions", since, MAX.txns, signal),
		readProducts(c, signal),
		api.all<api.Charge>(c, "/v1/charges", { ...since, "expand[]": "data.customer" }, MAX.charges, signal),
		readSubscriptions(c, signal),
		api.all<api.Customer>(c, "/v1/customers", since, MAX.customers, signal),
	]);
	const cur = currency();
	const truncated = [txns.truncated ? `the newest ${api.count(MAX.txns)} transactions` : "", charges.truncated ? `the newest ${api.count(MAX.charges)} payments` : "", subs.truncated ? `the newest ${api.count(MAX.subs)} subscriptions of a status` : "", custs.truncated ? `the newest ${api.count(MAX.customers)} customers` : ""].filter(Boolean);
	return {
		range,
		buckets: bs,
		volume: m.volume(txns.items, bs, prev, cur),
		payments: m.payments(charges.items, bs, prev),
		recurring: m.recurring(subs.items, bs, cur),
		customers: m.customers(custs.items, bs, prev),
		truncated,
		recent: charges.items.slice(0, 8),
	};
}

export function readOverview(range: m.Range, force = false) {
	const c = conn();
	if (!c) return;
	return fill(overviewOf(range), () => computeOverview(c, range), force);
}

export function readBalance(force = false) {
	const c = conn();
	if (!c) return;
	return fill(here().balance, () => api.req<api.Balance>(c, "GET", "/v1/balance"), force);
}

export function readAttention(force = false, mo: api.Mode = mode()) {
	const c = connOf(mo);
	if (!c) return;
	return fill(
		state.sides[mo].attention,
		async () => {
			const list = <T>(path: string, p: api.Params = {}) => api.req<api.List<T>>(c, "GET", path, { limit: 100, ...p }).then((r) => r.data);
			const weekAgo = Math.floor(Date.now() / 1000) - 14 * 86400;
			const [disputes, pastDue, open, payouts, endpoints] = await Promise.all([
				list<api.Dispute>("/v1/disputes"),
				list<api.Subscription>("/v1/subscriptions", { status: "past_due", "expand[]": "data.customer" }),
				list<api.Invoice>("/v1/invoices", { status: "open" }),
				list<api.Payout>("/v1/payouts", { limit: 20 }),
				list<api.WebhookEndpoint>("/v1/webhook_endpoints").catch(() => [] as api.WebhookEndpoint[]),
			]);
			const now = Date.now() / 1000;
			return {
				disputes: disputes.filter(api.disputeOpen),
				pastDue,
				overdue: open.filter((i) => (i.due_date && i.due_date < now) || ((i.attempt_count ?? 0) > 0 && !i.next_payment_attempt)),
				payouts: payouts.filter((p) => p.status === "failed" && p.created > weekAgo),
				nextPayouts: payouts.filter((p) => p.status === "pending" || p.status === "in_transit").sort((a, b) => a.arrival_date - b.arrival_date),
				endpoints: endpoints.filter((e) => e.status === "disabled" && e.metadata?.swarm !== "forwarding"),
			};
		},
		force,
	);
}

/** How many things need the user, for the rail's badge. */
export function attentionCount(): number {
	const a = state.sides.live.attention.value;
	if (!a) return 0;
	return a.disputes.length + a.pastDue.length + a.overdue.length + a.payouts.length + a.endpoints.length;
}

/** Every product's name, for the rows that name a plan by its product's id. */
export async function readProducts(c: api.Conn, signal?: AbortSignal) {
	try {
		api.noteProducts((await api.all<api.Product>(c, "/v1/products", {}, 2000, signal)).items);
	} catch {
		// Not allowed to read products: the ids show.
	}
}

let productsRead = { test: 0, live: 0 };
let productsReading: { [k in api.Mode]?: Promise<void> } = {};

/** The products' names of a mode, read once and again after ten minutes; a read under way is shared. */
export function knowProductsOf(c: api.Conn): Promise<void> {
	if (Date.now() - productsRead[c.mode] < 600_000) return productsReading[c.mode] ?? Promise.resolve();
	productsRead[c.mode] = Date.now();
	return (productsReading[c.mode] = readProducts(c));
}

/** The shown mode's products' names, for the page: it draws again once they're read. */
export function knowProducts() {
	const c = conn();
	if (!c || Date.now() - productsRead[c.mode] < 600_000) return;
	void knowProductsOf(c).then(() => ui.update());
}

// ---- Lists ----

/** A list the page shows: where it's read, what's expanded, and how a filter and a search narrow it. */
export interface ListDef {
	path: string;
	params?: (filter: string) => api.Params;
	/** Its filters are the page's own, over what's read: one read serves them all. */
	own?: boolean;
}

export const LISTS: { [name: string]: ListDef } = {
	payments: { path: "/v1/charges", own: true, params: () => ({ "expand[]": "data.customer" }) },
	customers: { path: "/v1/customers" },
	subscriptions: { path: "/v1/subscriptions", params: (f) => ({ status: f || "all", "expand[]": "data.customer" }) },
	invoices: { path: "/v1/invoices", params: (f) => (f ? { status: f } : {}) },
	payouts: { path: "/v1/payouts" },
	disputes: { path: "/v1/disputes" },
	products: { path: "/v1/products", params: (f) => ({ "expand[]": "data.default_price", ...(f === "archived" ? { active: false } : f === "" ? {} : { active: true }) }) },
	events: { path: "/v1/events", params: (f) => (f ? { type: f } : {}) },
	checkout: { path: "/v1/checkout/sessions", params: (f) => (f ? { status: f } : {}) },
	webhooks: { path: "/v1/webhook_endpoints" },
	coupons: { path: "/v1/coupons" },
};

/** A page of a list. */
export const PAGE_SIZE = 50;

/** A list's filter, as the window acting now chose it (a status), "" for all. */
export const filterOf = (name: string) => looking.filters[name] ?? (name === "products" ? "active" : "");

/** The list read for the window acting now: its filter's where Stripe filters it, each kept as read, as a window shows another filter. */
export function listOf<T = any>(name: string): ListState<T> {
	const l = here().lists;
	const filter = LISTS[name]?.own ? "" : filterOf(name);
	const key = filter ? `${name}\n${filter}` : name;
	let s = l.get(key);
	if (!s) l.set(key, (s = { ...slot<any[]>(), more: false, filter }));
	return s as ListState<T>;
}

/** Reads a list's first page (again), or the next one with more. */
export async function readList(name: string, opts: { force?: boolean; more?: boolean } = {}) {
	const c = conn();
	const def = LISTS[name];
	if (!c || !def) return;
	const s = listOf(name);
	if (s.reading) return;
	if (!opts.force && !opts.more && s.at && fresh(s)) return;
	s.reading = true;
	ui.update();
	try {
		const after = opts.more && s.value?.length ? s.value[s.value.length - 1].id : undefined;
		const r = await api.req<api.List<any>>(c, "GET", def.path, { ...(def.params?.(s.filter) ?? {}), limit: PAGE_SIZE, starting_after: after });
		s.value = opts.more ? [...(s.value ?? []), ...r.data] : r.data;
		s.more = r.has_more;
		s.err = "";
	} catch (e) {
		s.err = message(e);
	}
	s.reading = false;
	s.at = Date.now();
	ui.update();
}

/** Shows a list with another filter, in the window acting now: as it was last read with it, and read again. */
export function setFilter(name: string, filter: string) {
	if (filterOf(name) === filter) return;
	looking.filters[name] = filter;
	if (LISTS[name]?.own) return ui.update();
	void readList(name, { force: true });
}

/** How long the search waits for the typing to stop before it asks Stripe. */
export const SEARCH_WAIT = 300;

/** The customers the window acting now found, in the mode shown. */
export const foundHere = () => looking.found[mode()];

/** Customers by name or email, as Stripe's search finds them; an email exactly where search isn't on for the account. */
export function findCustomers(q: string) {
	const f = foundHere();
	q = q.trim();
	if (f.q === q) return;
	f.q = q;
	if (f.typing) clearTimeout(f.typing);
	if (!q) {
		f.value = undefined;
		f.reading = false;
		return ui.update();
	}
	f.reading = true;
	f.typing = setTimeout(() => void searchNow(q), SEARCH_WAIT);
}

async function searchNow(q: string) {
	const c = conn();
	const f = foundHere();
	if (!c || f.q !== q) return;
	const esc = q.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
	try {
		let found: api.Customer[];
		try {
			found = await api.search<api.Customer>(c, "/v1/customers/search", `name~"${esc}" OR email~"${esc}"`, 50);
		} catch (e) {
			if (!(e instanceof api.StripeError) || e.status !== 400) throw e;
			found = (await api.req<api.List<api.Customer>>(c, "GET", "/v1/customers", { email: q, limit: 50 })).data;
		}
		if (f.q === q) {
			f.value = found;
			f.err = "";
		}
	} catch (e) {
		if (f.q === q) f.err = message(e);
	}
	if (f.q === q) f.reading = false;
	ui.update();
}

// ---- Objects ----

/** The objects opened that stay held: the latest, the rest let go. */
const KEEP = 40;

export function openedOf(id: string): Opened {
	const o = here().opened;
	let s = o.get(id);
	if (s) {
		// The latest last, so the oldest goes first.
		o.delete(id);
		o.set(id, s);
		return s;
	}
	s = { related: {}, reading: false, err: "", at: 0 };
	o.set(id, s);
	while (o.size > KEEP) o.delete(o.keys().next().value!);
	return s;
}

/** What the window acting now has of an object opened: the last KEEP it opened, as opened's. */
export function paneOf(id: string): Pane {
	const ps = looking.panes;
	let p = ps.get(id);
	if (p) ps.delete(id);
	else p = { raw: false, busy: "" };
	ps.set(id, p);
	while (ps.size > KEEP) ps.delete(ps.keys().next().value!);
	return p;
}

/** What's expanded as an object's read, by its kind. */
const EXPAND: Partial<{ [k in api.Kind]: string[] }> = {
	customer: ["invoice_settings.default_payment_method"],
	subscription: ["customer", "latest_invoice", "default_payment_method", "discounts"],
	invoice: ["customer"],
	payment_intent: ["latest_charge", "latest_charge.balance_transaction", "customer"],
	charge: ["customer", "balance_transaction", "refunds"],
	dispute: ["charge"],
	product: ["default_price"],
	price: ["product"],
	checkout_session: ["line_items", "customer"],
};

/** Reads an object, and what its page shows beside it. */
export async function readObject(id: string, force = false) {
	const c = conn();
	const kind = api.kindOf(id);
	const o = openedOf(id);
	if (!c) return;
	if (!kind) {
		// Said once: a render that asks again changes nothing.
		const err = `${id} isn't an id the page opens.`;
		if (o.err !== err) {
			o.err = err;
			ui.update();
		}
		return;
	}
	if (o.reading || (!force && o.at && Date.now() - o.at < STALE)) return;
	o.reading = true;
	ui.update();
	try {
		const obj = await api.req<any>(c, "GET", `${api.pathOf[kind]}/${encodeURIComponent(id)}`, { "expand[]": EXPAND[kind] });
		const related = await relatedOf(c, kind, obj);
		o.obj = obj;
		o.related = related;
		o.err = "";
	} catch (e) {
		o.err = e instanceof api.StripeError && e.status === 404 ? `There's no ${api.kindLabel[kind].toLowerCase()} ${id} in ${c.mode} mode.` : message(e);
	}
	o.reading = false;
	o.at = Date.now();
	ui.update();
}

async function relatedOf(c: api.Conn, kind: api.Kind, obj: any): Promise<{ [k: string]: unknown }> {
	const list = <T>(path: string, p: api.Params) =>
		api.req<api.List<T>>(c, "GET", path, { limit: 20, ...p }).then(
			(r) => r.data,
			() => [] as T[],
		);
	if (kind === "customer") {
		const [subs, invoices, charges, methods] = await Promise.all([
			list<api.Subscription>("/v1/subscriptions", { customer: obj.id, status: "all" }),
			list<api.Invoice>("/v1/invoices", { customer: obj.id }),
			list<api.Charge>("/v1/charges", { customer: obj.id }),
			list<api.PaymentMethod>(`/v1/customers/${obj.id}/payment_methods`, {}),
		]);
		return { subs, invoices, charges, methods };
	}
	if (kind === "subscription") {
		const live = obj.status !== "canceled" && obj.status !== "incomplete_expired";
		const [invoices, upcoming] = await Promise.all([
			list<api.Invoice>("/v1/invoices", { subscription: obj.id, limit: 12 }),
			live && !obj.pause_collection ? api.req<api.Invoice>(c, "POST", "/v1/invoices/create_preview", { subscription: obj.id }).catch(() => undefined) : Promise.resolve(undefined),
		]);
		return { invoices, upcoming };
	}
	if (kind === "payout") return { txns: await list<api.BalanceTransaction>("/v1/balance_transactions", { payout: obj.id, limit: 50, "expand[]": "data.source" }) };
	if (kind === "product") return { prices: await list<api.Price>("/v1/prices", { product: obj.id, limit: 50 }) };
	if (kind === "event") return {};
	if (kind === "charge" || kind === "payment_intent") {
		const charge = kind === "charge" ? obj : obj.latest_charge;
		const pi = kind === "charge" ? obj.payment_intent : obj.id;
		const [disputes, invoice] = await Promise.all([
			charge?.disputed ? list<api.Dispute>("/v1/disputes", { charge: charge.id }) : Promise.resolve([] as api.Dispute[]),
			pi ? list<any>("/v1/invoice_payments", { "payment[type]": "payment_intent", "payment[payment_intent]": typeof pi === "string" ? pi : pi.id, limit: 1 }) : Promise.resolve([]),
		]);
		return { disputes, invoice: (invoice[0] as { invoice?: string } | undefined)?.invoice };
	}
	return {};
}

/** Forgets what's read of an object and the lists it's in, after it changed: the next look reads them again. */
export function changed(id: string, mo: api.Mode = mode()) {
	const s = state.sides[mo];
	const o = s.opened.get(id);
	if (o) o.at = 0;
	for (const l of s.lists.values()) l.at = 0;
	for (const v of s.overview.values()) v.at = 0;
	s.attention.at = 0;
	s.balance.at = 0;
}

// ---- The rail ----

export function navItems() {
	const a = here().attention.value;
	const open = a?.disputes.length ?? 0;
	return [
		{ id: "home", title: "Home", icon: "house" as const, path: "" },
		{ id: "payments", title: "Payments", icon: "credit-card" as const, path: "payments" },
		{ id: "customers", title: "Customers", icon: "users" as const, path: "customers" },
		{ id: "subscriptions", title: "Subscriptions", icon: "subscription" as const, path: "subscriptions", badge: a?.pastDue.length ? String(a.pastDue.length) : undefined },
		{ id: "invoices", title: "Invoices", icon: "invoice" as const, path: "invoices", badge: a?.overdue.length ? String(a.overdue.length) : undefined },
		{ id: "products", title: "Product catalog", icon: "tag" as const, path: "products" },
		{ id: "checkout", title: "Checkout", icon: "cart-shopping" as const, path: "checkout" },
		{ id: "balance", title: "Balance & payouts", icon: "bank-statement" as const, path: "balance" },
		{ id: "disputes", title: "Disputes", icon: "gavel" as const, path: "disputes", badge: open ? String(open) : undefined },
		{ id: "events", title: "Events", icon: "list" as const, path: "events", section: "Developers" },
		{ id: "webhooks", title: "Webhooks", icon: "webhook" as const, path: "webhooks", section: "Developers" },
	];
}

export function syncNav() {
	try {
		ui.navItems(PAGE, conn() ? navItems() : [{ id: "setup", title: "Connect Stripe", icon: "plus", path: "" }]);
		const n = attentionCount();
		ui.navBadge(PAGE, n ? { text: String(n) } : null);
	} catch {
		// The page is registered a moment later.
	}
}
