// Stripe's API: requests (form-encoded in, JSON out), its errors, its
// lists page by page, the objects the plugin reads, and how they read:
// money, times, statuses, and the dashboard's address of each.
//
// Every request names the API version below, so the objects are the shape
// this file expects whatever the account's own version is. A webhook's
// events are the account's: forwarding passes them on as they came.

export const API_VERSION = "2025-03-31.basil";

export type Mode = "test" | "live";

/** What a request goes with: the key, its mode, and the API's address. */
export interface Conn {
	key: string;
	mode: Mode;
	base: string;
}

/** A refusal of Stripe's: its type, code and message, as its API gives them. */
export class StripeError extends Error {
	constructor(
		message: string,
		readonly status: number,
		readonly type = "",
		readonly code = "",
		readonly param = "",
		readonly requestId = "",
		readonly declineCode = "",
		/** Set where Stripe held the request for a person's approval (code approval_required). */
		readonly approval?: Approval,
	) {
		super(message);
	}
}

/** The API version Stripe's approval requests are read at (/v2/core/approval_requests). */
export const APPROVALS_VERSION = "2026-08-26.preview";

/**
 * A request Stripe holds until a person approves it in the dashboard: an
 * account's rules name what a key needs approval for (a refund, a
 * cancellation). Approved, Stripe runs it by itself.
 */
export interface Approval {
	id: string;
	/** refund.create, subscription.cancel… */
	action?: string;
	rule?: string;
	/** requires_review, approved, rejected, expired, executed… */
	status?: string;
	url?: string;
	/** When it lapses unapproved, seconds since 1970. */
	expires?: number;
}

/** An approval request as it stands. */
export async function approval(c: Conn, id: string): Promise<Approval> {
	const a = await req<{ id: string; action?: string; rule?: { name?: string } | null; status?: string; dashboard_url?: string; expires_at?: string }>(c, "GET", `/v2/core/approval_requests/${encodeURIComponent(id)}`, {}, { version: APPROVALS_VERSION });
	const t = a.expires_at ? Date.parse(a.expires_at) : NaN;
	return { id: a.id, action: a.action, rule: a.rule?.name ?? undefined, status: a.status, url: a.dashboard_url, expires: isNaN(t) ? undefined : Math.floor(t / 1000) };
}

/** What an approval's status means for whoever asked. */
export function approvalText(a: Approval): string {
	const what = a.action ? a.action.replace(/[._]/g, " ") : "the change";
	const s = a.status ?? "requires_review";
	if (s === "requires_review" || s === "pending") return `Stripe is holding ${what} for approval${a.rule ? ` (the account's rule "${a.rule}")` : ""}: once it's approved in Stripe's dashboard, Stripe runs it by itself${a.expires ? `; unapproved, it lapses ${date(a.expires, true)}` : ""}.`;
	return `Stripe's approval of ${what} is ${s.replace(/_/g, " ")}.`;
}

/** What a key is: sk_test_, rk_live_, a publishable key (no use here), or not one. */
export function keyKind(key: string): { mode?: Mode; restricted: boolean; problem: string } {
	const k = key.trim();
	if (!k) return { restricted: false, problem: "" };
	if (/^pk_(test|live)_/.test(k)) return { restricted: false, problem: "That's a publishable key (pk_…). Give a secret key (sk_…) or a restricted key (rk_…)." };
	const m = /^(sk|rk)_(test|live)_[A-Za-z0-9]{10,}$/.exec(k);
	if (!m) return { restricted: false, problem: "That isn't a Stripe secret key: it starts sk_test_, sk_live_, rk_test_ or rk_live_." };
	return { mode: m[2] as Mode, restricted: m[1] === "rk", problem: "" };
}

/** A key as it's safe to show: its start and its last four. */
export const keyHint = (key: string) => (key.length > 16 ? `${key.slice(0, key.indexOf("_", 3) + 1)}…${key.slice(-4)}` : "");

export type Params = { [key: string]: unknown };

/**
 * Params as Stripe takes them: a[b]=1, a[0]=x, nested to any depth; an array
 * under a key ending [] (expand[]) as that key once for each. undefined
 * is left out; null sends "" (which unsets a field, as Stripe reads it).
 */
export function encode(params: Params, prefix = ""): string {
	const out: string[] = [];
	const add = (k: string, v: unknown) => {
		if (v === undefined) return;
		if (v === null) return out.push(`${encodeURIComponent(k)}=`);
		if (Array.isArray(v)) {
			// expand[]=a&expand[]=b, as Stripe documents a key named with []; items[0][price]=… for the rest.
			v.forEach((x, i) => add(k.endsWith("[]") ? k : `${k}[${i}]`, x));
			return;
		}
		if (typeof v === "object") {
			for (const [kk, vv] of Object.entries(v as Params)) add(`${k}[${kk}]`, vv);
			return;
		}
		out.push(`${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`);
	};
	for (const [k, v] of Object.entries(params)) add(prefix ? `${prefix}[${k}]` : k, v);
	return out.join("&");
}

/** How long a request may take before it's given up on. */
export const TIMEOUT = 30_000;

/** A request of Stripe's API: a GET's params in the query, a POST's in its body. */
export async function req<T>(c: Conn, method: "GET" | "POST" | "DELETE", path: string, params: Params = {}, opts: { idempotencyKey?: string; signal?: AbortSignal; version?: string } = {}): Promise<T> {
	const body = encode(params);
	const url = `${c.base.replace(/\/+$/, "")}${path.startsWith("/") ? path : "/" + path}${method !== "POST" && body ? (path.includes("?") ? "&" : "?") + body : ""}`;
	const headers: { [k: string]: string } = { Authorization: `Bearer ${c.key}`, "Stripe-Version": opts.version ?? API_VERSION };
	if (method === "POST") headers["Content-Type"] = "application/x-www-form-urlencoded";
	if (opts.idempotencyKey) headers["Idempotency-Key"] = opts.idempotencyKey;
	const timeout = AbortSignal.timeout(TIMEOUT);
	const signal = opts.signal ? AbortSignal.any([opts.signal, timeout]) : timeout;
	let res: Response;
	try {
		res = await fetch(url, { method, headers, body: method === "POST" ? body : undefined, signal });
	} catch (e) {
		if (timeout.aborted) throw new StripeError("Stripe didn't answer in 30 seconds.", 0, "timeout");
		throw new StripeError(`Couldn't reach Stripe: ${e instanceof Error ? e.message : String(e)}`, 0, "network");
	}
	const text = await res.text();
	let json: any;
	try {
		json = text ? JSON.parse(text) : {};
	} catch {
		throw new StripeError(`Stripe answered ${res.status} with something that isn't JSON.`, res.status, "api_error", "", "", res.headers.get("request-id") ?? "");
	}
	if (!res.ok) {
		const e = json?.error ?? {};
		if (e.code === "approval_required" && e.approval_request_id) {
			// Held for a person: what it waits on, and where they approve it.
			let a: Approval = { id: e.approval_request_id };
			try {
				a = await approval(c, e.approval_request_id);
			} catch {
				// The key may not read it: its id is enough to find it by.
			}
			throw new StripeError(approvalText(a), res.status, e.type ?? "", e.code, "", res.headers.get("request-id") ?? "", "", a);
		}
		throw new StripeError(errorText(res.status, e), res.status, e.type ?? "", e.code ?? "", e.param ?? "", res.headers.get("request-id") ?? "", e.decline_code ?? "");
	}
	return json as T;
}

function errorText(status: number, e: { message?: string; type?: string; code?: string }): string {
	if (status === 401) return "Stripe refused the key: it was rolled or deleted. Give a new one in Settings, Stripe.";
	if (status === 403 || e.code === "secret_key_required") return e.message ? `The key may not do that: ${e.message}` : "The key may not do that: a restricted key needs that permission.";
	if (status === 429) return "Stripe says too many requests at once: try again in a moment.";
	return e.message || `Stripe answered ${status}.`;
}

export interface List<T> {
	object: "list" | "search_result";
	data: T[];
	has_more: boolean;
	next_page?: string | null;
	total_count?: number;
}

/**
 * Every item of a list, page by page, up to max: the newest first, as
 * Stripe lists them. truncated says it stopped at max with more to read.
 */
export async function all<T extends { id: string }>(c: Conn, path: string, params: Params = {}, max = 1000, signal?: AbortSignal): Promise<{ items: T[]; truncated: boolean }> {
	const items: T[] = [];
	let after: string | undefined;
	for (;;) {
		const page = await req<List<T>>(c, "GET", path, { ...params, limit: Math.min(100, max - items.length), starting_after: after }, { signal });
		items.push(...page.data);
		if (!page.has_more || !page.data.length) return { items, truncated: false };
		if (items.length >= max) return { items, truncated: true };
		after = page.data[page.data.length - 1]!.id;
	}
}

/** A search's results (customers, charges, subscriptions…), up to max. */
export async function search<T>(c: Conn, path: string, query: string, max = 100): Promise<T[]> {
	const out: T[] = [];
	let page: string | undefined;
	for (;;) {
		const r = await req<List<T>>(c, "GET", path, { query, limit: Math.min(100, max - out.length), page });
		out.push(...r.data);
		if (!r.has_more || !r.next_page || out.length >= max) return out;
		page = r.next_page;
	}
}

// ---- The objects ----

export type Meta = { [k: string]: string };

export interface Account {
	id: string;
	business_profile?: { name?: string | null; url?: string | null } | null;
	settings?: { dashboard?: { display_name?: string | null } } | null;
	email?: string | null;
	country?: string;
	default_currency?: string;
	charges_enabled?: boolean;
	payouts_enabled?: boolean;
}

export interface Card {
	brand?: string;
	last4?: string;
	exp_month?: number;
	exp_year?: number;
	country?: string | null;
	funding?: string;
	wallet?: { type?: string } | null;
}

export interface Customer {
	id: string;
	object: "customer";
	email?: string | null;
	name?: string | null;
	phone?: string | null;
	description?: string | null;
	created: number;
	balance?: number;
	currency?: string | null;
	delinquent?: boolean | null;
	deleted?: boolean;
	address?: { country?: string | null; city?: string | null } | null;
	metadata?: Meta;
	test_clock?: string | null;
	invoice_settings?: { default_payment_method?: string | PaymentMethod | null } | null;
}

export interface PaymentMethod {
	id: string;
	type: string;
	card?: Card;
	billing_details?: { email?: string | null; name?: string | null };
	created: number;
}

export interface Price {
	id: string;
	object: "price";
	active: boolean;
	currency: string;
	unit_amount: number | null;
	unit_amount_decimal?: string | null;
	nickname?: string | null;
	lookup_key?: string | null;
	product: string | Product;
	recurring?: { interval: "day" | "week" | "month" | "year"; interval_count: number; usage_type?: string } | null;
	type: "one_time" | "recurring";
	billing_scheme?: string;
	tiers_mode?: string | null;
	created: number;
	metadata?: Meta;
}

export interface Product {
	id: string;
	object: "product";
	name: string;
	active: boolean;
	description?: string | null;
	default_price?: string | Price | null;
	created: number;
	updated?: number;
	metadata?: Meta;
	images?: string[];
}

export interface Coupon {
	id: string;
	name?: string | null;
	percent_off?: number | null;
	amount_off?: number | null;
	currency?: string | null;
	duration: "once" | "repeating" | "forever";
	duration_in_months?: number | null;
}

export interface Discount {
	id: string;
	coupon?: Coupon;
	end?: number | null;
}

export interface SubscriptionItem {
	id: string;
	price: Price;
	quantity?: number;
	current_period_start?: number;
	current_period_end?: number;
}

export type SubStatus = "incomplete" | "incomplete_expired" | "trialing" | "active" | "past_due" | "canceled" | "unpaid" | "paused";

export interface Subscription {
	id: string;
	object: "subscription";
	status: SubStatus;
	customer: string | Customer;
	items: { data: SubscriptionItem[] };
	created: number;
	start_date: number;
	cancel_at_period_end: boolean;
	cancel_at?: number | null;
	canceled_at?: number | null;
	ended_at?: number | null;
	trial_end?: number | null;
	trial_start?: number | null;
	currency: string;
	collection_method?: string;
	latest_invoice?: string | Invoice | null;
	default_payment_method?: string | PaymentMethod | null;
	discounts?: (string | Discount)[];
	cancellation_details?: { reason?: string | null; feedback?: string | null; comment?: string | null } | null;
	pause_collection?: { behavior?: string } | null;
	metadata?: Meta;
	test_clock?: string | null;
	livemode: boolean;
}

export type InvoiceStatus = "draft" | "open" | "paid" | "uncollectible" | "void";

export interface InvoiceLine {
	id: string;
	description?: string | null;
	amount: number;
	currency: string;
	quantity?: number | null;
	period?: { start: number; end: number };
	pricing?: { price_details?: { price?: string; product?: string } } | null;
}

export interface Invoice {
	id: string;
	object: "invoice";
	number?: string | null;
	status: InvoiceStatus | null;
	customer: string | Customer | null;
	customer_email?: string | null;
	customer_name?: string | null;
	currency: string;
	total: number;
	subtotal?: number;
	amount_due: number;
	amount_paid: number;
	amount_remaining: number;
	created: number;
	due_date?: number | null;
	period_start?: number;
	period_end?: number;
	hosted_invoice_url?: string | null;
	invoice_pdf?: string | null;
	billing_reason?: string | null;
	collection_method?: string;
	attempt_count?: number;
	attempted?: boolean;
	next_payment_attempt?: number | null;
	description?: string | null;
	lines?: { data: InvoiceLine[]; has_more?: boolean };
	parent?: { subscription_details?: { subscription?: string | Subscription | null } | null } | null;
	status_transitions?: { paid_at?: number | null; finalized_at?: number | null; voided_at?: number | null };
	last_finalization_error?: { message?: string } | null;
	livemode: boolean;
}

export interface Outcome {
	network_status?: string | null;
	reason?: string | null;
	risk_level?: string;
	risk_score?: number;
	seller_message?: string | null;
	type?: string;
}

export interface Charge {
	id: string;
	object: "charge";
	amount: number;
	amount_captured?: number;
	amount_refunded: number;
	currency: string;
	status: "succeeded" | "pending" | "failed";
	paid: boolean;
	captured?: boolean;
	refunded: boolean;
	disputed: boolean;
	created: number;
	customer?: string | Customer | null;
	description?: string | null;
	failure_code?: string | null;
	failure_message?: string | null;
	outcome?: Outcome | null;
	payment_intent?: string | null;
	payment_method_details?: { type?: string; card?: Card } | null;
	billing_details?: { email?: string | null; name?: string | null } | null;
	receipt_url?: string | null;
	receipt_email?: string | null;
	balance_transaction?: string | BalanceTransaction | null;
	refunds?: { data: Refund[] } | null;
	metadata?: Meta;
	calculated_statement_descriptor?: string | null;
	livemode: boolean;
}

export interface PaymentIntent {
	id: string;
	object: "payment_intent";
	amount: number;
	amount_received?: number;
	currency: string;
	status: "requires_payment_method" | "requires_confirmation" | "requires_action" | "processing" | "requires_capture" | "canceled" | "succeeded";
	customer?: string | Customer | null;
	description?: string | null;
	created: number;
	latest_charge?: string | Charge | null;
	last_payment_error?: { message?: string; code?: string; decline_code?: string } | null;
	metadata?: Meta;
	livemode: boolean;
}

export interface Refund {
	id: string;
	amount: number;
	currency: string;
	status: string;
	reason?: string | null;
	created: number;
	charge?: string | null;
	payment_intent?: string | null;
}

export interface BalanceTransaction {
	id: string;
	amount: number;
	fee: number;
	net: number;
	currency: string;
	type: string;
	reporting_category: string;
	created: number;
	available_on?: number;
	status?: string;
	description?: string | null;
	source?: string | null;
}

export interface Balance {
	available: { amount: number; currency: string }[];
	pending: { amount: number; currency: string }[];
	instant_available?: { amount: number; currency: string }[];
}

export interface Payout {
	id: string;
	object: "payout";
	amount: number;
	currency: string;
	arrival_date: number;
	created: number;
	status: "paid" | "pending" | "in_transit" | "canceled" | "failed";
	method?: string;
	type?: string;
	description?: string | null;
	failure_message?: string | null;
	automatic?: boolean;
	statement_descriptor?: string | null;
}

export interface Dispute {
	id: string;
	object: "dispute";
	amount: number;
	currency: string;
	status: "warning_needs_response" | "warning_under_review" | "warning_closed" | "needs_response" | "under_review" | "won" | "lost" | "prevented";
	reason: string;
	charge: string | Charge;
	payment_intent?: string | null;
	created: number;
	evidence_details?: { due_by?: number | null; has_evidence?: boolean; submission_count?: number } | null;
	is_charge_refundable?: boolean;
	livemode: boolean;
}

export interface CheckoutSession {
	id: string;
	object: "checkout.session";
	status: "open" | "complete" | "expired" | null;
	payment_status: "paid" | "unpaid" | "no_payment_required";
	mode: "payment" | "subscription" | "setup";
	amount_total?: number | null;
	currency?: string | null;
	customer?: string | Customer | null;
	customer_details?: { email?: string | null; name?: string | null } | null;
	customer_email?: string | null;
	created: number;
	expires_at?: number;
	url?: string | null;
	subscription?: string | null;
	payment_intent?: string | null;
	invoice?: string | null;
	client_reference_id?: string | null;
	metadata?: Meta;
	livemode: boolean;
}

export interface StripeEvent {
	id: string;
	object: "event";
	type: string;
	created: number;
	livemode: boolean;
	api_version?: string | null;
	pending_webhooks: number;
	data: { object: { id?: string; object?: string; [k: string]: unknown }; previous_attributes?: { [k: string]: unknown } };
	request?: { id?: string | null; idempotency_key?: string | null } | null;
}

export interface WebhookEndpoint {
	id: string;
	object: "webhook_endpoint";
	url: string;
	status: "enabled" | "disabled";
	enabled_events: string[];
	api_version?: string | null;
	description?: string | null;
	metadata?: Meta;
	created: number;
	livemode: boolean;
	/** Only as it's made. */
	secret?: string;
}

export interface TestClock {
	id: string;
	status: "ready" | "advancing" | "internal_failure";
	frozen_time: number;
	name?: string | null;
}

// ---- Reading them ----

/** Currencies Stripe counts in whole units, with no cents. */
const ZERO_DECIMAL = new Set(["bif", "clp", "djf", "gnf", "jpy", "kmf", "krw", "mga", "pyg", "rwf", "ugx", "vnd", "vuv", "xaf", "xof", "xpf"]);
const THREE_DECIMAL = new Set(["bhd", "jod", "kwd", "omr", "tnd"]);

/** The minor units in one of a currency: 100 for USD's cents, 1 for JPY. */
export const unit = (currency: string) => (ZERO_DECIMAL.has(currency.toLowerCase()) ? 1 : THREE_DECIMAL.has(currency.toLowerCase()) ? 1000 : 100);

const SYMBOLS: { [c: string]: string } = { USD: "$", EUR: "€", GBP: "£", JPY: "¥", CNY: "¥", INR: "₹", KRW: "₩", AUD: "A$", CAD: "CA$", NZD: "NZ$", HKD: "HK$", SGD: "S$", MXN: "MX$", BRL: "R$", CHF: "CHF ", SEK: "SEK ", NOK: "NOK ", DKK: "DKK ", PLN: "zł ", ILS: "₪", TRY: "₺", ZAR: "R " };

/** Digits in threes: 1234567 → 1,234,567. */
export function grouped(n: number, digits = 0): string {
	const fixed = Math.abs(n).toFixed(digits);
	const [whole, frac] = fixed.split(".");
	const w = whole!.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
	return `${n < 0 && Number(fixed) !== 0 ? "-" : ""}${w}${frac ? "." + frac : ""}`;
}

/** A count as people read it: 1,234. */
export const count = (n: number) => grouped(n);

/**
 * An amount in a currency's minor units as a person reads it: $1,234.50,
 * ¥500, €9.00; short, $12.4K past ten thousand and no cents on a round
 * amount. (Plugins have no Intl: this is it, for the currencies people use.)
 */
export function money(amount: number | null | undefined, currency: string | null | undefined, opts: { short?: boolean; sign?: boolean } = {}): string {
	if (amount === null || amount === undefined || !isFinite(amount)) return "—";
	const cur = (currency || "usd").toUpperCase();
	const u = unit(cur);
	const v = amount / u;
	const digits = u === 1 ? 0 : u === 1000 ? 3 : 2;
	const sym = SYMBOLS[cur];
	let body: string;
	const a = Math.abs(v);
	if (opts.short && a >= 1_000_000) body = `${grouped(a / 1_000_000, a >= 10_000_000 ? 0 : 1)}M`;
	else if (opts.short && a >= 10_000) body = `${grouped(a / 1000, a >= 100_000 ? 0 : 1)}K`;
	else body = grouped(a, opts.short && Number.isInteger(a) ? 0 : digits);
	body = body.replace(/\.0([KM])$/, "$1");
	const text = sym ? `${sym}${body}` : `${body} ${cur}`;
	return v < 0 ? `-${text}` : opts.sign && v > 0 ? `+${text}` : text;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export const monthName = (m: number) => MONTHS[m]!;

/** A time of day: 3:05 PM. */
export function clock(d: Date): string {
	const h = d.getHours();
	return `${h % 12 || 12}:${String(d.getMinutes()).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
}

/** Seconds since 1970 (Stripe's times) as a date: Dec 7, Dec 7, 2025 in another year, and its time with withTime. */
export function date(t: number | null | undefined, withTime = false): string {
	if (!t) return "—";
	const d = new Date(t * 1000);
	const day = `${MONTHS[d.getMonth()]} ${d.getDate()}${d.getFullYear() === new Date().getFullYear() ? "" : `, ${d.getFullYear()}`}`;
	return withTime ? `${day}, ${clock(d)}` : day;
}

/** How long ago a time was: just now, 5m ago, 3h ago, 2d ago, then its date. */
export function ago(t: number | null | undefined, now = Date.now()): string {
	if (!t) return "";
	const s = Math.round(now / 1000 - t);
	if (s < 0) return `in ${until(t, now)}`;
	if (s < 45) return "just now";
	if (s < 3600) return `${Math.max(1, Math.round(s / 60))}m ago`;
	if (s < 86400) return `${Math.round(s / 3600)}h ago`;
	if (s < 7 * 86400) return `${Math.round(s / 86400)}d ago`;
	return date(t);
}

/** How long until a time: 3h, 2 days. */
export function until(t: number, now = Date.now()): string {
	const s = Math.max(0, Math.round(t - now / 1000));
	if (s < 3600) return `${Math.max(1, Math.round(s / 60))}m`;
	if (s < 86400) return `${Math.round(s / 3600)}h`;
	const d = Math.round(s / 86400);
	return `${d} day${d === 1 ? "" : "s"}`;
}

export type Tone = "green" | "amber" | "red" | "muted" | "accent";

export const subStatus = (s: SubStatus, cancelling = false): { label: string; tone: Tone } =>
	cancelling && (s === "active" || s === "trialing")
		? { label: "Cancels", tone: "amber" }
		: ({
				active: { label: "Active", tone: "green" },
				trialing: { label: "Trial", tone: "accent" },
				past_due: { label: "Past due", tone: "red" },
				unpaid: { label: "Unpaid", tone: "red" },
				incomplete: { label: "Incomplete", tone: "amber" },
				incomplete_expired: { label: "Expired", tone: "muted" },
				canceled: { label: "Canceled", tone: "muted" },
				paused: { label: "Paused", tone: "muted" },
			} as const)[s] ?? { label: s, tone: "muted" };

/** Where a subscription is, as a row says it: renews, cancels, its trial ends, or why it isn't going. */
export function subWhen(s: Subscription): string {
	const end = s.items.data[0]?.current_period_end;
	if (s.status === "canceled") return `Canceled ${date(s.ended_at ?? s.canceled_at)}`;
	if (s.status === "incomplete") return "Waiting on its first payment";
	if (s.status === "incomplete_expired") return "Its first payment never came";
	if (s.status === "unpaid") return "Unpaid: retries are over";
	if (s.status === "trialing" && s.trial_end) return `Trial ends ${date(s.trial_end)}`;
	if (s.status === "paused") return s.trial_end ? `Paused since its trial ended ${date(s.trial_end)}` : "Paused";
	if (s.cancel_at) return `Cancels ${date(s.cancel_at)}`;
	if (s.cancel_at_period_end && end) return `Cancels ${date(end)}`;
	return end ? `Renews ${date(end)}` : "";
}

export const invoiceStatus = (i: Invoice): { label: string; tone: Tone } => {
	if (i.status === "open" && i.due_date && i.due_date * 1000 < Date.now()) return { label: "Overdue", tone: "red" };
	if (i.status === "open" && (i.attempt_count ?? 0) > 0 && !i.next_payment_attempt) return { label: "Failed", tone: "red" };
	if (i.status === "open" && (i.attempt_count ?? 0) > 0) return { label: "Retrying", tone: "amber" };
	return ({ draft: { label: "Draft", tone: "muted" }, open: { label: "Open", tone: "accent" }, paid: { label: "Paid", tone: "green" }, uncollectible: { label: "Uncollectible", tone: "red" }, void: { label: "Void", tone: "muted" } } as const)[i.status ?? "draft"] ?? { label: String(i.status), tone: "muted" };
};

export const chargeStatus = (c: Charge): { label: string; tone: Tone } => {
	if (c.disputed) return { label: "Disputed", tone: "red" };
	if (c.refunded) return { label: "Refunded", tone: "muted" };
	if (c.amount_refunded > 0) return { label: "Partly refunded", tone: "amber" };
	if (c.status === "failed") return { label: c.outcome?.type === "blocked" ? "Blocked" : "Failed", tone: "red" };
	if (c.status === "pending") return { label: "Pending", tone: "amber" };
	if (c.captured === false) return { label: "Uncaptured", tone: "amber" };
	return { label: "Succeeded", tone: "green" };
};

export const payoutStatus = (p: Payout): { label: string; tone: Tone } =>
	({ paid: { label: "Paid", tone: "green" }, pending: { label: "Pending", tone: "accent" }, in_transit: { label: "In transit", tone: "accent" }, canceled: { label: "Canceled", tone: "muted" }, failed: { label: "Failed", tone: "red" } } as const)[p.status] ?? { label: p.status, tone: "muted" };

export const disputeStatus = (d: Dispute): { label: string; tone: Tone } =>
	({
		warning_needs_response: { label: "Inquiry: respond", tone: "red" },
		needs_response: { label: "Needs response", tone: "red" },
		warning_under_review: { label: "Inquiry in review", tone: "amber" },
		under_review: { label: "In review", tone: "amber" },
		warning_closed: { label: "Inquiry closed", tone: "muted" },
		won: { label: "Won", tone: "green" },
		lost: { label: "Lost", tone: "red" },
		prevented: { label: "Prevented", tone: "green" },
	} as const)[d.status] ?? { label: d.status, tone: "muted" };

/** Whether a dispute waits on the user's evidence. */
export const disputeOpen = (d: Dispute) => d.status === "needs_response" || d.status === "warning_needs_response";

export const sessionStatus = (s: CheckoutSession): { label: string; tone: Tone } =>
	s.status === "complete" ? { label: s.payment_status === "unpaid" ? "Complete, unpaid" : "Complete", tone: s.payment_status === "unpaid" ? "amber" : "green" } : s.status === "expired" ? { label: "Expired", tone: "muted" } : { label: "Open", tone: "accent" };

/** A price as it reads: $8.00 / month, $80.00 / year, $199.00 once. */
export function priceText(p: Price, quantity = 1): string {
	const amount = p.unit_amount ?? (p.unit_amount_decimal ? Number(p.unit_amount_decimal) : null);
	if (amount === null) return p.billing_scheme === "tiered" ? "Tiered" : "Custom";
	const m = money(amount * quantity, p.currency);
	if (!p.recurring) return `${m} once`;
	const n = p.recurring.interval_count;
	return `${m} / ${n === 1 ? p.recurring.interval : `${n} ${p.recurring.interval}s`}`;
}

/** A price's monthly worth, in minor units: a year's a twelfth, a week's 52/12. */
export function monthly(p: Price, quantity = 1): number {
	// Metered: what it brings goes by use, which a price doesn't say; left out, as tiered ones are.
	if (!p.recurring || p.unit_amount === null || p.recurring.usage_type === "metered") return 0;
	const per = { day: 365 / 12, week: 52 / 12, month: 1, year: 1 / 12 }[p.recurring.interval] ?? 1;
	return (p.unit_amount * quantity * per) / Math.max(1, p.recurring.interval_count);
}

/** Products' names by id, as they're read: a list's price names its product by id alone (Stripe won't expand it that deep). */
export const productNames = new Map<string, string>();

export const productName = (p: string | Product | null | undefined) => (p && typeof p === "object" ? p.name : p ? productNames.get(p) ?? p : "");

/** Notes the names of products read. */
export function noteProducts(list: Product[]) {
	for (const p of list) if (p?.id && p.name) productNames.set(p.id, p.name);
	// Bounded: an account with thousands of products keeps the latest 2,000.
	while (productNames.size > 2000) productNames.delete(productNames.keys().next().value!);
}

export const idOf = (x: string | { id: string } | null | undefined): string => (x ? (typeof x === "string" ? x : x.id) : "");

/** A customer's name for a row: their name, else email, else id. */
export const customerLabel = (c: Customer | string | null | undefined, fallback = ""): string => (c && typeof c === "object" ? c.name || c.email || c.id : fallback || c || "");

export function cardText(card?: Card | null): string {
	if (!card) return "";
	const brand = card.brand ? card.brand[0]!.toUpperCase() + card.brand.slice(1) : "Card";
	return `${card.wallet?.type ? `${card.wallet.type.replace(/_/g, " ")} · ` : ""}${brand} •••• ${card.last4 ?? "????"}`;
}

/** What kind of object an id is, by its prefix. */
export type Kind = "customer" | "subscription" | "invoice" | "payment_intent" | "charge" | "payout" | "dispute" | "product" | "price" | "event" | "checkout_session" | "webhook_endpoint" | "refund" | "coupon" | "payment_method" | "balance_transaction" | "test_clock";

export function kindOf(id: string): Kind | undefined {
	const p = /^([a-z]+(?:_[a-z]+)?)_[A-Za-z0-9]/.exec(id)?.[1];
	if (!p) return undefined;
	const by: { [p: string]: Kind } = {
		cus: "customer",
		sub: "subscription",
		in: "invoice",
		pi: "payment_intent",
		ch: "charge",
		py: "charge",
		po: "payout",
		dp: "dispute",
		du: "dispute",
		prod: "product",
		price: "price",
		plan: "price",
		evt: "event",
		cs_test: "checkout_session",
		cs_live: "checkout_session",
		we: "webhook_endpoint",
		re: "refund",
		pyr: "refund",
		pm: "payment_method",
		card: "payment_method",
		txn: "balance_transaction",
		clock: "test_clock",
	};
	return by[p] ?? (id.startsWith("cs_") ? "checkout_session" : undefined);
}

/** Where an object of a kind is read: /v1/customers/cus_…. */
export const pathOf: { [k in Kind]: string } = {
	customer: "/v1/customers",
	subscription: "/v1/subscriptions",
	invoice: "/v1/invoices",
	payment_intent: "/v1/payment_intents",
	charge: "/v1/charges",
	payout: "/v1/payouts",
	dispute: "/v1/disputes",
	product: "/v1/products",
	price: "/v1/prices",
	event: "/v1/events",
	checkout_session: "/v1/checkout/sessions",
	webhook_endpoint: "/v1/webhook_endpoints",
	refund: "/v1/refunds",
	coupon: "/v1/coupons",
	payment_method: "/v1/payment_methods",
	balance_transaction: "/v1/balance_transactions",
	test_clock: "/v1/test_helpers/test_clocks",
};

/** The dashboard's page of an object, in its mode. */
export function dashboardUrl(mode: Mode, id = ""): string {
	const root = `https://dashboard.stripe.com${mode === "test" ? "/test" : ""}`;
	if (!id) return root;
	const k = kindOf(id);
	const page: Partial<{ [k in Kind]: string }> = {
		customer: "customers",
		subscription: "subscriptions",
		invoice: "invoices",
		payment_intent: "payments",
		charge: "payments",
		payout: "payouts",
		dispute: "disputes",
		product: "products",
		price: "prices",
		event: "events",
		checkout_session: "checkout/sessions",
		webhook_endpoint: "webhooks",
		coupon: "coupons",
		test_clock: "test-clocks",
	};
	const p = k ? page[k] : undefined;
	return p ? `${root}/${p}/${id}` : `${root}/search?query=${encodeURIComponent(id)}`;
}

export const kindLabel: { [k in Kind]: string } = {
	customer: "Customer",
	subscription: "Subscription",
	invoice: "Invoice",
	payment_intent: "Payment",
	charge: "Payment",
	payout: "Payout",
	dispute: "Dispute",
	product: "Product",
	price: "Price",
	event: "Event",
	checkout_session: "Checkout session",
	webhook_endpoint: "Webhook endpoint",
	refund: "Refund",
	coupon: "Coupon",
	payment_method: "Payment method",
	balance_transaction: "Balance transaction",
	test_clock: "Test clock",
};

/** An event's type as words: invoice.payment_failed → Invoice payment failed. */
export function eventText(type: string): string {
	const s = type.replace(/^customer\.subscription\./, "subscription.").replace(/[._]/g, " ");
	return s[0]!.toUpperCase() + s.slice(1);
}

/** An event's tone: failures red, money in green. */
export function eventTone(type: string): Tone {
	if (/failed|dispute\.created|fraud|uncollectible|payment_action_required/.test(type)) return "red";
	if (/succeeded|\.paid$|completed|dispute\.closed|subscription\.created/.test(type)) return "green";
	if (/deleted|canceled|refunded|expired/.test(type)) return "amber";
	return "muted";
}
