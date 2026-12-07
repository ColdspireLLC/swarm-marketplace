// A Stripe the tests run against: an account's worth of made-up objects
// (customers, subscriptions in each state, payments that succeeded,
// failed, were refunded and disputed, invoices, payouts, events), times
// relative to now, answered as Stripe's API answers, and the changes the
// plugin makes kept so a test can see them. Not part of the plugin.
import type { Reply, Request, T } from "swarm/test";

// Made-up keys, put together here rather than spelled out: spelled out,
// they're the shape of Stripe's, and GitHub refuses a push that has one.
const fake = (kind: string, mode: string) => [kind, mode, "51FakeKeyForSwarmTests0000000000"].join("_");
export const TEST_KEY = fake("sk", "test");
export const LIVE_KEY = fake("rk", "live");

const DAY = 86400;

export function fixtures(now = Math.floor(Date.now() / 1000)) {
	const ago = (d: number) => now - Math.round(d * DAY);
	const price = (id: string, amount: number, interval: "month" | "year" | null, product = "prod_pro") => ({ id, object: "price", active: true, currency: "usd", unit_amount: amount, product, recurring: interval ? { interval, interval_count: 1 } : null, type: interval ? "recurring" : "one_time", created: ago(400), lookup_key: null, nickname: null });
	const monthly = price("price_monthly", 800, "month");
	const yearly = price("price_yearly", 8000, "year");
	const lifetime = price("price_lifetime", 19900, null);
	const products = [{ id: "prod_pro", object: "product", name: "Pro", active: true, description: "Everything, synced", default_price: monthly, created: ago(400), metadata: {} }];
	const names = ["Ada Lovelace", "Grace Hopper", "Alan Turing", "Katherine Johnson", "Linus Pauling", "Mary Jackson"];
	const customers = names.map((name, i) => ({ id: `cus_${i + 1}`, object: "customer", name, email: `${name.split(" ")[0]!.toLowerCase()}@example.com`, created: ago([60, 100, 3, 40, 70, 19][i]!), balance: 0, currency: "usd", delinquent: i === 3, metadata: { user_id: String(1000 + i) }, invoice_settings: { default_payment_method: null } }));
	const item = (p: typeof monthly, start: number) => ({ id: `si_${p.id}_${start}`, price: p, quantity: 1, current_period_start: start, current_period_end: start + (p.recurring?.interval === "year" ? 365 : 30) * DAY });
	const sub = (id: string, cus: number, status: string, p: typeof monthly, started: number, extra: object = {}) => ({ id, object: "subscription", status, customer: customers[cus - 1], items: { data: [item(p, Math.max(started, ago(20)))] }, created: started, start_date: started, cancel_at_period_end: false, cancel_at: null, canceled_at: null, ended_at: null, trial_end: null, trial_start: null, currency: "usd", collection_method: "charge_automatically", latest_invoice: null, discounts: [], metadata: {}, livemode: false, ...extra });
	const subscriptions = [
		sub("sub_active", 1, "active", monthly, ago(60)),
		sub("sub_yearly", 2, "active", yearly, ago(100), { discounts: [{ id: "di_1", coupon: { id: "half", name: "Half off", percent_off: 50, amount_off: null, currency: null, duration: "forever" }, end: null }] }),
		sub("sub_trial", 3, "trialing", monthly, ago(3), { trial_start: ago(3), trial_end: ago(-11) }),
		sub("sub_pastdue", 4, "past_due", monthly, ago(40)),
		sub("sub_canceled", 5, "canceled", monthly, ago(70), { ended_at: ago(10), canceled_at: ago(10), cancellation_details: { reason: "cancellation_requested", feedback: "too_expensive", comment: null } }),
		sub("sub_paused", 6, "paused", monthly, ago(19), { trial_start: ago(19), trial_end: ago(5) }),
	];
	const card = (last4: string, brand = "visa") => ({ type: "card", card: { brand, last4, exp_month: 4, exp_year: 2029, country: "US" } });
	const charge = (id: string, cus: number, amount: number, days: number, extra: object = {}) => ({ id, object: "charge", amount, amount_captured: amount, amount_refunded: 0, currency: "usd", status: "succeeded", paid: true, captured: true, refunded: false, disputed: false, created: ago(days), customer: customers[cus - 1], description: amount === 19900 ? "Pro, for life" : "Subscription update", failure_code: null, failure_message: null, outcome: { network_status: "approved_by_network", risk_level: "normal", risk_score: 12, seller_message: "Payment complete.", type: "authorized" }, payment_intent: `pi_${id.slice(3)}`, payment_method_details: card("4242"), billing_details: { email: customers[cus - 1]!.email, name: customers[cus - 1]!.name }, receipt_url: "https://pay.stripe.com/receipts/x", balance_transaction: `txn_${id.slice(3)}`, refunds: { data: [] }, metadata: {}, livemode: false, ...extra });
	const charges = [
		charge("ch_life", 2, 19900, 1.2),
		charge("ch_m1", 1, 800, 2.5),
		charge("ch_decl", 4, 800, 3.1, { status: "failed", paid: false, failure_code: "card_declined", failure_message: "Your card has insufficient funds.", outcome: { type: "issuer_declined", reason: "insufficient_funds", risk_level: "normal", seller_message: "The bank returned the decline code `insufficient_funds`." }, balance_transaction: null }),
		charge("ch_refd", 5, 800, 6, { refunded: true, amount_refunded: 800 }),
		charge("ch_disp", 1, 4900, 9, { disputed: true, description: "Team plan" }),
		charge("ch_decl2", 4, 800, 11, { status: "failed", paid: false, failure_code: "card_declined", failure_message: "Your card was declined.", outcome: { type: "issuer_declined", reason: "generic_decline", risk_level: "normal" }, balance_transaction: null }),
		charge("ch_old", 2, 8000, 45),
	];
	const fee = (a: number) => Math.round(a * 0.029) + 30;
	const txns = [
		...charges.filter((c) => c.status === "succeeded").map((c) => ({ id: `txn_${c.id.slice(3)}`, amount: c.amount, fee: fee(c.amount), net: c.amount - fee(c.amount), currency: "usd", type: "charge", reporting_category: "charge", created: c.created, source: c.id, description: c.description })),
		{ id: "txn_refund", amount: -800, fee: 0, net: -800, currency: "usd", type: "refund", reporting_category: "refund", created: ago(5.5), source: "re_1", description: "Refund" },
		{ id: "txn_payout", amount: -12000, fee: 0, net: -12000, currency: "usd", type: "payout", reporting_category: "payout", created: ago(7), source: "po_paid", description: "STRIPE PAYOUT" },
	];
	const disputes = [{ id: "dp_1", object: "dispute", amount: 4900, currency: "usd", status: "needs_response", reason: "fraudulent", charge: charges[4], payment_intent: "pi_disp", created: ago(2), evidence_details: { due_by: ago(-3), has_evidence: false, submission_count: 0 }, is_charge_refundable: false, livemode: false }];
	const invoice = (id: string, cus: number, status: string, total: number, days: number, extra: object = {}) => ({ id, object: "invoice", number: `ACME-${id.slice(3).toUpperCase()}`, status, customer: customers[cus - 1]!.id, customer_email: customers[cus - 1]!.email, customer_name: customers[cus - 1]!.name, currency: "usd", total, subtotal: total, amount_due: total, amount_paid: status === "paid" ? total : 0, amount_remaining: status === "paid" ? 0 : total, created: ago(days), due_date: null, period_start: ago(days + 30), period_end: ago(days), hosted_invoice_url: "https://invoice.stripe.com/i/x", invoice_pdf: "https://pay.stripe.com/invoice/x/pdf", billing_reason: "subscription_cycle", collection_method: "charge_automatically", attempt_count: status === "open" ? 3 : 1, next_payment_attempt: null, lines: { data: [{ id: `il_${id}`, description: "1 × Pro (at $8.00 / month)", amount: total, currency: "usd", quantity: 1, period: { start: ago(days), end: ago(days - 30) } }] }, parent: { subscription_details: { subscription: "sub_active" } }, status_transitions: { paid_at: status === "paid" ? ago(days) : null }, livemode: false, ...extra });
	const invoices = [invoice("in_due", 4, "open", 800, 3.1), invoice("in_paid", 1, "paid", 800, 2.5), invoice("in_draft", 3, "draft", 800, 0.5, { attempt_count: 0 })];
	const payouts = [
		{ id: "po_next", object: "payout", amount: 20870, currency: "usd", arrival_date: ago(-2), created: ago(0.5), status: "pending", method: "standard", automatic: true, failure_message: null },
		{ id: "po_paid", object: "payout", amount: 12000, currency: "usd", arrival_date: ago(5), created: ago(7), status: "paid", method: "standard", automatic: true, failure_message: null },
	];
	const events = [
		{ id: "evt_paid", object: "event", type: "invoice.paid", created: ago(2.5), livemode: false, api_version: "2025-03-31.basil", pending_webhooks: 0, data: { object: invoices[1] }, request: { id: null } },
		{ id: "evt_fail", object: "event", type: "invoice.payment_failed", created: ago(3.1), livemode: false, api_version: "2025-03-31.basil", pending_webhooks: 1, data: { object: invoices[0] }, request: { id: null } },
		{ id: "evt_checkout", object: "event", type: "checkout.session.completed", created: ago(1.2), livemode: false, api_version: "2025-03-31.basil", pending_webhooks: 0, data: { object: { id: "cs_test_1", object: "checkout.session", mode: "payment", status: "complete", payment_status: "paid", amount_total: 19900, currency: "usd" } }, request: { id: "req_1" } },
	];
	const endpoints = [{ id: "we_app", object: "webhook_endpoint", url: "https://api.example.com/stripe/webhook", status: "enabled", enabled_events: ["checkout.session.completed", "customer.subscription.updated", "invoice.paid"], api_version: "2025-03-31.basil", description: null, metadata: {}, created: ago(300), livemode: false }];
	const sessions = [{ id: "cs_test_1", object: "checkout.session", status: "complete", payment_status: "paid", mode: "payment", amount_total: 19900, currency: "usd", customer: "cus_2", customer_details: { email: "grace@example.com", name: "Grace Hopper" }, created: ago(1.2), url: null, livemode: false }];
	return { customers, subscriptions, charges, txns, disputes, invoices, payouts, events, endpoints, sessions, products, prices: [monthly, yearly, lifetime], account: { id: "acct_fake", object: "account", settings: { dashboard: { display_name: "Acme Software" } }, business_profile: { name: "Acme Software" }, country: "US", default_currency: "usd" }, balance: { object: "balance", available: [{ amount: 34120, currency: "usd" }], pending: [{ amount: 20870, currency: "usd" }] } };
}

/** Stripe's form body as an object of its keys, as sent: a[b]=1 stays "a[b]". */
export function form(body: string): { [k: string]: string } {
	const out: { [k: string]: string } = {};
	for (const kv of body.split("&").filter(Boolean)) {
		const [k, v = ""] = kv.split("=");
		out[decodeURIComponent(k!)] = decodeURIComponent(v.replace(/\+/g, " "));
	}
	return out;
}

/** Every value of a key given more than once: types[]=a&types[]=b. */
export function values(text: string, key: string): string[] {
	return text
		.split("&")
		.filter(Boolean)
		.map((kv) => kv.split("="))
		.filter(([k]) => decodeURIComponent(k!) === key)
		.map(([, v = ""]) => decodeURIComponent(v));
}

/** A fake Stripe: its address, what it was asked, and its data, which its changes go into. */
export async function stripe(t: T) {
	const d = fixtures();
	let endpointSecret = "whsec_fake_endpoint";
	const byId = (id: string) => [...d.customers, ...d.subscriptions, ...d.charges, ...d.disputes, ...d.invoices, ...d.payouts, ...d.events, ...d.endpoints, ...d.sessions, ...d.products, ...d.prices].find((o) => o.id === id);
	const srv = await t.server((req: Request): Reply => {
		const auth = req.headers["authorization"];
		if (auth !== `Bearer ${TEST_KEY}` && auth !== `Bearer ${LIVE_KEY}`) return { status: 401, json: { error: { type: "invalid_request_error", message: "Invalid API Key provided." } } };
		const p = req.path;
		// A key Stripe wouldn't read (expand[][0]): refused, as Stripe refuses what it can't parse.
		for (const k of [...Object.keys(form(req.query)), ...Object.keys(form(req.body))]) if (k.includes("][") && /\[\]\[/.test(k)) return { status: 400, json: { error: { type: "invalid_request_error", message: `Invalid array: ${k}` } } };
		const q = form(req.query);
		const b = form(req.body);
		// created[gt] and created[gte], as Stripe's lists filter by them.
		const list = (data: { created?: number; [k: string]: unknown }[]) => ({ object: "list", url: p, has_more: false, data: data.filter((o) => (!q["created[gte]"] || (o.created ?? 0) >= Number(q["created[gte]"])) && (!q["created[gt]"] || (o.created ?? 0) > Number(q["created[gt]"]))) });
		if (req.method === "GET") {
			if (p === "/v1/account") return { json: d.account };
			if (p === "/v1/balance") return { json: d.balance };
			if (p === "/v1/balance_transactions") return { json: list(d.txns) };
			if (p === "/v1/charges") return { json: list(q.customer ? d.charges.filter((c) => c.customer?.id === q.customer) : d.charges) };
			if (p === "/v1/customers") return { json: list(d.customers) };
			if (p === "/v1/customers/search") return { json: { object: "search_result", data: d.customers.filter((c) => `${c.name} ${c.email}`.toLowerCase().includes((/"([^"]+)"/.exec(q.query ?? "")?.[1] ?? "").toLowerCase())), has_more: false } };
			if (p === "/v1/subscriptions") return { json: list(d.subscriptions.filter((s) => (!q.status || q.status === "all" ? true : s.status === q.status) && (!q.customer || s.customer?.id === q.customer))) };
			if (p === "/v1/disputes") return { json: list(d.disputes) };
			if (p === "/v1/invoices") return { json: list(d.invoices.filter((i) => (!q.status || i.status === q.status) && (!q.customer || i.customer === q.customer))) };
			if (p === "/v1/payouts") return { json: list(d.payouts) };
			if (p === "/v1/events") {
				const types = values(req.query, "types[]");
				return { json: list(d.events.filter((e) => (!q.type || e.type === q.type) && (!types.length || types.includes(e.type)))) };
			}
			if (p === "/v1/webhook_endpoints") return { json: list(d.endpoints) };
			if (p === "/v1/products") return { json: list(d.products) };
			if (p === "/v1/prices") return { json: list(d.prices) };
			if (p === "/v1/checkout/sessions") return { json: list(d.sessions) };
			if (p === "/v1/invoice_payments") return { json: list([]) };
			if (/^\/v1\/customers\/[^/]+\/payment_methods$/.test(p)) return { json: list([{ id: "pm_1", type: "card", created: 0, ...{ card: { brand: "visa", last4: "4242", exp_month: 4, exp_year: 2029 } } }]) };
			const id = decodeURIComponent(p.split("/").pop() ?? "");
			const o = byId(id);
			if (o) return { json: o };
			return { status: 404, json: { error: { type: "invalid_request_error", code: "resource_missing", message: `No such object: '${id}'` } } };
		}
		if (req.method === "POST") {
			if (p === "/v1/invoices/create_preview") return { json: { ...d.invoices[1], id: "upcoming", status: "draft", next_payment_attempt: Math.floor(Date.now() / 1000) + 10 * DAY } };
			if (p === "/v1/webhook_endpoints") {
				const e = { id: "we_swarm", object: "webhook_endpoint", url: b.url, status: "enabled", enabled_events: ["*"], metadata: { swarm: "forwarding" }, created: 0, livemode: false, secret: endpointSecret };
				d.endpoints.push(e as never);
				return { json: e };
			}
			if (p === "/v1/refunds") return { json: { id: "re_new", object: "refund", amount: Number(b.amount ?? 800), currency: "usd", status: "succeeded", charge: b.charge, created: 0 } };
			const m = /^\/v1\/subscriptions\/([^/]+)$/.exec(p);
			if (m) {
				const s = d.subscriptions.find((x) => x.id === m[1]);
				if (!s) return { status: 404, json: { error: { message: "No such subscription" } } };
				if (b.cancel_at_period_end) s.cancel_at_period_end = b.cancel_at_period_end === "true";
				return { json: s };
			}
			const w = /^\/v1\/webhook_endpoints\/([^/]+)$/.exec(p);
			if (w) {
				const e = d.endpoints.find((x) => x.id === w[1]);
				if (!e) return { status: 404, json: { error: { message: "No such webhook endpoint" } } };
				if (b.url) e.url = b.url;
				if (b.disabled) e.status = b.disabled === "true" ? "disabled" : "enabled";
				return { json: e };
			}
		}
		return { status: 404, json: { error: { type: "invalid_request_error", message: `Unrecognized request URL (${req.method}: ${p}).` } } };
	});
	return {
		url: srv.url,
		requests: srv.requests,
		data: d,
		setEndpointSecret: (s: string) => void (endpointSecret = s),
	};
}

/** Connects the plugin to the fake: its keys and its address, as Settings would keep them. */
export async function connect(t: T, url: string, modes: ("test" | "live")[] = ["test", "live"]) {
	await t.set("apiBase", url);
	await t.set("keys", JSON.stringify({ test: modes.includes("test") ? TEST_KEY : undefined, live: modes.includes("live") ? LIVE_KEY : undefined, account: { id: "acct_fake", name: "Acme Software", country: "US", currency: "usd" } }));
}
