// Events made to happen, in test mode, as Stripe's CLI triggers them: each
// a few requests that make Stripe do the real thing (a card charged, one
// declined, a subscription started or renewed), so the events that come are
// Stripe's own, with real objects behind them, and reach the thread's
// forward as any other. What's made is marked (metadata swarm_trigger) and
// stays in the test account, as the CLI's does.
import * as api from "./stripe";

export interface Made {
	/** What was made, by id, with what it is. */
	objects: { id: string; what: string }[];
	/** The events Stripe sends for it. */
	events: string[];
	/** What else to know: a page to open, a wait. */
	note?: string;
}

interface Ctx {
	c: api.Conn;
	price?: string;
	signal?: AbortSignal;
}

const meta = { swarm_trigger: "true" };

const post = <T>(x: Ctx, path: string, p: api.Params = {}) => api.req<T>(x.c, "POST", path, { metadata: meta, ...p }, { signal: x.signal });

async function customer(x: Ctx, pm?: string, extra: api.Params = {}): Promise<api.Customer> {
	return post<api.Customer>(x, "/v1/customers", {
		name: "Swarm test customer",
		email: `swarm+${Date.now().toString(36)}@example.com`,
		...(pm ? { payment_method: pm, invoice_settings: { default_payment_method: pm } } : {}),
		...extra,
	});
}

/** The price a trigger subscribes to: the one given, else Swarm's test plan, made the first time. */
async function price(x: Ctx): Promise<string> {
	if (x.price) return x.price;
	const found = await api.req<api.List<api.Price>>(x.c, "GET", "/v1/prices", { "lookup_keys[]": "swarm_trigger_monthly", limit: 1 });
	if (found.data[0]) return found.data[0].id;
	const p = await post<api.Price>(x, "/v1/prices", { currency: "usd", unit_amount: 800, recurring: { interval: "month" }, lookup_key: "swarm_trigger_monthly", product_data: { name: "Swarm test plan", metadata: meta } });
	return p.id;
}

async function subscribe(x: Ctx, cus: string, extra: api.Params = {}): Promise<api.Subscription> {
	return post<api.Subscription>(x, "/v1/subscriptions", { customer: cus, items: [{ price: await price(x) }], ...extra });
}

/** A payment, its card declined: Stripe answers 402, which is what was wanted. */
async function declined(x: Ctx, pm: string): Promise<string> {
	try {
		const pi = await post<api.PaymentIntent>(x, "/v1/payment_intents", { amount: 2000, currency: "usd", payment_method: pm, confirm: true, automatic_payment_methods: { enabled: true, allow_redirects: "never" }, description: "Swarm trigger: declined" });
		return pi.id;
	} catch (e) {
		if (e instanceof api.StripeError && e.status === 402) return "";
		throw e;
	}
}

async function paid(x: Ctx, pm = "pm_card_visa", amount = 2000): Promise<api.PaymentIntent> {
	return post<api.PaymentIntent>(x, "/v1/payment_intents", { amount, currency: "usd", payment_method: pm, confirm: true, automatic_payment_methods: { enabled: true, allow_redirects: "never" }, description: "Swarm trigger" });
}

/** Moves a test clock to a time, and waits for Stripe to bring its objects there. */
async function advance(x: Ctx, clock: string, to: number) {
	await api.req(x.c, "POST", `/v1/test_helpers/test_clocks/${clock}/advance`, { frozen_time: to }, { signal: x.signal });
	for (let i = 0; i < 60; i++) {
		await new Promise((r) => setTimeout(r, 2000));
		const c = await api.req<api.TestClock>(x.c, "GET", `/v1/test_helpers/test_clocks/${clock}`, {}, { signal: x.signal });
		if (c.status === "ready") return;
		if (c.status === "internal_failure") throw new Error("Stripe's test clock failed to advance.");
	}
	throw new Error("Stripe's test clock is still advancing after two minutes: its events come as it finishes.");
}

export interface Trigger {
	name: string;
	summary: string;
	run: (x: Ctx) => Promise<Made>;
}

export const TRIGGERS: Trigger[] = [
	{
		name: "payment_intent.succeeded",
		summary: "A card payment of $20.00 that succeeds",
		run: async (x) => {
			const pi = await paid(x);
			return { objects: [{ id: pi.id, what: "payment" }], events: ["payment_intent.created", "charge.succeeded", "payment_intent.succeeded"] };
		},
	},
	{
		name: "payment_intent.payment_failed",
		summary: "A card payment that's declined",
		run: async (x) => {
			const id = await declined(x, "pm_card_chargeDeclined");
			return { objects: id ? [{ id, what: "payment" }] : [], events: ["payment_intent.created", "charge.failed", "payment_intent.payment_failed"] };
		},
	},
	{
		name: "charge.refunded",
		summary: "A payment, then refunded in full",
		run: async (x) => {
			const pi = await paid(x);
			const r = await post<api.Refund>(x, "/v1/refunds", { payment_intent: pi.id });
			return { objects: [{ id: pi.id, what: "payment" }, { id: r.id, what: "refund" }], events: ["charge.succeeded", "payment_intent.succeeded", "refund.created", "charge.refunded"] };
		},
	},
	{
		name: "charge.dispute.created",
		summary: "A payment the cardholder disputes",
		run: async (x) => {
			const pi = await paid(x, "pm_card_createDispute");
			return { objects: [{ id: pi.id, what: "payment" }], events: ["charge.succeeded", "charge.dispute.created"], note: "The dispute comes a few seconds after the payment." };
		},
	},
	{
		name: "customer.created",
		summary: "A new customer",
		run: async (x) => {
			const c = await customer(x);
			return { objects: [{ id: c.id, what: "customer" }], events: ["customer.created"] };
		},
	},
	{
		name: "customer.updated",
		summary: "A customer, then their name changed",
		run: async (x) => {
			const c = await customer(x);
			await post(x, `/v1/customers/${c.id}`, { name: "Swarm test customer (renamed)" });
			return { objects: [{ id: c.id, what: "customer" }], events: ["customer.created", "customer.updated"] };
		},
	},
	{
		name: "customer.deleted",
		summary: "A customer, then deleted",
		run: async (x) => {
			const c = await customer(x);
			await api.req(x.c, "DELETE", `/v1/customers/${c.id}`, {}, { signal: x.signal });
			return { objects: [{ id: c.id, what: "customer" }], events: ["customer.created", "customer.deleted"] };
		},
	},
	{
		name: "customer.subscription.created",
		summary: "A customer with a card subscribes, and the first invoice is paid",
		run: async (x) => {
			const c = await customer(x, "pm_card_visa");
			const s = await subscribe(x, c.id);
			return { objects: [{ id: c.id, what: "customer" }, { id: s.id, what: "subscription" }], events: ["customer.created", "customer.subscription.created", "invoice.created", "invoice.finalized", "invoice.paid", "invoice.payment_succeeded", "payment_intent.succeeded"] };
		},
	},
	{
		name: "customer.subscription.updated",
		summary: "A subscription, then set to cancel at its period's end",
		run: async (x) => {
			const c = await customer(x, "pm_card_visa");
			const s = await subscribe(x, c.id);
			await post(x, `/v1/subscriptions/${s.id}`, { cancel_at_period_end: true });
			return { objects: [{ id: s.id, what: "subscription" }], events: ["customer.subscription.created", "invoice.paid", "customer.subscription.updated"] };
		},
	},
	{
		name: "customer.subscription.deleted",
		summary: "A subscription, then canceled at once",
		run: async (x) => {
			const c = await customer(x, "pm_card_visa");
			const s = await subscribe(x, c.id);
			await api.req(x.c, "DELETE", `/v1/subscriptions/${s.id}`, {}, { signal: x.signal });
			return { objects: [{ id: s.id, what: "subscription" }], events: ["customer.subscription.created", "invoice.paid", "customer.subscription.deleted"] };
		},
	},
	{
		name: "customer.subscription.trial_will_end",
		summary: "A subscription whose trial ends in two days",
		run: async (x) => {
			const c = await customer(x, "pm_card_visa");
			const s = await subscribe(x, c.id, { trial_end: Math.floor(Date.now() / 1000) + 2 * 86400 });
			return { objects: [{ id: s.id, what: "subscription" }], events: ["customer.subscription.created", "customer.subscription.trial_will_end"], note: "Stripe sends trial_will_end a moment after the subscription's made, as its trial ends within three days." };
		},
	},
	{
		name: "invoice.payment_failed",
		summary: "A subscription whose card is declined on its first invoice",
		run: async (x) => {
			const c = await customer(x, "pm_card_chargeCustomerFail");
			const s = await subscribe(x, c.id, { payment_behavior: "allow_incomplete" });
			return { objects: [{ id: c.id, what: "customer" }, { id: s.id, what: "subscription" }], events: ["customer.subscription.created", "invoice.created", "invoice.finalized", "invoice.payment_failed", "payment_intent.payment_failed"] };
		},
	},
	{
		name: "invoice.payment_action_required",
		summary: "A subscription whose card asks for 3-D Secure",
		run: async (x) => {
			const c = await customer(x, "pm_card_authenticationRequired");
			const s = await subscribe(x, c.id, { payment_behavior: "allow_incomplete" });
			return { objects: [{ id: s.id, what: "subscription" }], events: ["customer.subscription.created", "invoice.payment_action_required", "payment_intent.requires_action"] };
		},
	},
	{
		name: "subscription.renewal",
		summary: "A subscription on a test clock, moved a month on: it renews and its new invoice is paid",
		run: async (x) => {
			const now = Math.floor(Date.now() / 1000);
			const clock = await api.req<api.TestClock>(x.c, "POST", "/v1/test_helpers/test_clocks", { frozen_time: now, name: "Swarm renewal" }, { signal: x.signal });
			const c = await customer(x, "pm_card_visa", { test_clock: clock.id });
			const s = await subscribe(x, c.id);
			const p = await api.req<api.Price>(x.c, "GET", `/v1/prices/${s.items.data[0]!.price.id}`, {}, { signal: x.signal });
			const days = { day: 1, week: 7, month: 31, year: 366 }[p.recurring?.interval ?? "month"] * (p.recurring?.interval_count ?? 1);
			await advance(x, clock.id, now + (days + 1) * 86400);
			return { objects: [{ id: clock.id, what: "test clock" }, { id: s.id, what: "subscription" }], events: ["invoice.upcoming", "invoice.created", "invoice.finalized", "invoice.paid", "customer.subscription.updated"], note: "The clock stays in the test account; delete it in the dashboard's test clocks to clean up its customer." };
		},
	},
	{
		name: "checkout.session.completed",
		summary: "A Checkout session to pay with a test card: its completed event comes once it's paid",
		run: async (x) => {
			const s = await post<api.CheckoutSession>(x, "/v1/checkout/sessions", {
				mode: "payment",
				line_items: [{ quantity: 1, price_data: { currency: "usd", unit_amount: 2000, product_data: { name: "Swarm test checkout" } } }],
				success_url: "https://example.com/success",
			});
			return {
				objects: [{ id: s.id, what: "checkout session" }],
				events: ["checkout.session.completed"],
				note: `Stripe's API can't pay a Checkout session: open ${s.url} (the browser tool can) and pay with card 4242 4242 4242 4242, any future date and CVC. Or send an earlier one again: swarm stripe replay --type checkout.session.completed.`,
			};
		},
	},
];

export const triggerOf = (name: string) => TRIGGERS.find((t) => t.name === name || t.name.replace(/^customer\./, "") === name);

export async function trigger(c: api.Conn, name: string, opts: { price?: string; signal?: AbortSignal } = {}): Promise<Made> {
	if (c.mode !== "test") throw new Error("Triggers are test mode's: they make real charges.");
	const t = triggerOf(name);
	if (!t) throw new Error(`No trigger ${name}: swarm stripe trigger --list lists them.`);
	return t.run({ c, price: opts.price, signal: opts.signal });
}
