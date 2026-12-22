// The command line: swarm stripe …, for agents and the user.
//
// Every command is test mode's unless it's given --live. Reading live is
// free; a live change from an agent asks the user in its thread first (a
// card above its composer, Allow or Deny) and goes on only once they allow
// it. The user's own terminal isn't asked. Keys never leave the plugin.
import { call, cliCommand, defineCli, PluginCliError, ui, type CliInput, type CommandIO } from "swarm";
import * as api from "./stripe";
import * as m from "./metrics";
import { actionsOf, refund } from "./actions";
import { forwardsOf, fwd, listen, NEEDS_HTTP, ok, replay, signingSecret, stop, type Delivery, type Forward } from "./forward";
import { changed, computeOverview, connOf, keys, knowProductsOf } from "./store";
import { trigger, TRIGGERS } from "./triggers";

const live = { live: { type: "boolean", description: "Live mode: real customers and money. Without it, test mode." } } as const;
const json = { json: { type: "boolean", description: "Print JSON, for a script or another command to read." } } as const;

function need(_io: CommandIO, input: CliInput): api.Conn {
	const mo: api.Mode = input.options.live ? "live" : "test";
	const c = connOf(mo);
	if (!c) {
		const other = connOf(mo === "live" ? "test" : "live");
		throw new PluginCliError(`Stripe has no ${mo} key.`, { code: "not_connected", hint: other ? (mo === "live" ? "Leave out --live for test mode, or ask the user for a live key in Settings, Stripe." : "Add --live for live mode, or ask the user for a test key in Settings, Stripe.") : "Ask the user to connect Stripe: Settings, Stripe." });
	}
	return c;
}

/** Wraps a command: Stripe's refusals as the CLI's errors. */
function guard(fn: (input: CliInput, io: CommandIO) => Promise<void | number>) {
	return async (input: CliInput, io: CommandIO) => {
		try {
			return await fn(input, io);
		} catch (e) {
			if (e instanceof api.StripeError && e.approval)
				throw new PluginCliError(`${e.message}${e.approval.url ? `\nThe user approves or rejects it here: ${e.approval.url}` : ""}`, { code: "approval_required", hint: `Tell the user it waits on them in Stripe, and don't run it again: each run asks anew. swarm stripe approval ${e.approval.id} says how it stands.` });
			if (e instanceof api.StripeError) throw new PluginCliError(e.message, { code: e.code || e.type || (e.status === 401 ? "unauthorized" : "stripe_error"), hint: e.param ? `About ${e.param}.` : "" });
			if (e instanceof Error && !(e as { code?: string }).code) throw new PluginCliError(e.message, { code: "failed" });
			throw e;
		}
	};
}

/**
 * A live change, allowed: in test mode, and from the user's own terminal,
 * at once; from an agent, once the user allows it in its thread.
 */
export async function allow(io: CommandIO, c: api.Conn, what: string): Promise<void> {
	if (c.mode === "test" || io.user) return;
	if (!io.thread) throw new PluginCliError("A live change needs the user's yes, and this command line has no thread to ask it in.", { code: "needs_user", hint: "Ask the user to run it in a terminal of Swarm's." });
	const shown = what.length > 400 ? `${what.slice(0, 400)}…` : what;
	const q = ui.ask<string>(io.thread, {
		title: "Live Stripe change",
		icon: "stripe:logo",
		render: ({ answer }) => ui.h(
			ui.box,
			{ style: { gap: 10 } },
			ui.h(ui.text, { style: { whiteSpace: "normal" } }, "The agent wants to:"),
			ui.h(ui.text, { selectable: true, style: { whiteSpace: "pre-wrap", fontFamily: "mono", fontSize: 12, padding: "6 8", borderRadius: "control", backgroundColor: "field" } }, shown),
			ui.h(ui.text, { style: { fontSize: "small", color: "amber", whiteSpace: "normal" } }, "This is live mode: a real customer and real money."),
			ui.h(
				ui.box,
				{ style: { flexDirection: "row", gap: 8 } },
				ui.h(ui.button, { kind: "primary", onClick: () => answer?.("allow") }, "Allow"),
				ui.h(ui.button, { kind: "secondary", onClick: () => answer?.("deny") }, "Deny"),
			),
		),
	});
	const abort = () => q.close();
	io.signal.addEventListener("abort", abort);
	io.print(`Waiting for the user to allow it in the thread: ${shown}`);
	const a = await q;
	io.signal.removeEventListener("abort", abort);
	if (a !== "allow") throw new PluginCliError("The user didn't allow the live change.", { code: "denied", hint: "Ask them what they'd like instead." });
}

// ---- Printing ----

const out = (io: CommandIO, input: CliInput, value: unknown, text: () => string | string[]) => {
	if (input.options.json) return io.print(JSON.stringify(value, null, 2));
	const t = text();
	io.print(Array.isArray(t) ? t.filter((l) => l !== "").join("\n") : t);
};

/** A line for an object of a list. */
export function lineOf(o: any): string {
	const k = api.kindOf(o.id ?? "");
	switch (k) {
		case "customer":
			return `${o.id}  ${o.name || "—"}  ${o.email ?? ""}  since ${api.date(o.created)}${o.delinquent ? "  DELINQUENT" : ""}`;
		case "subscription": {
			const it = o.items?.data?.[0];
			return `${o.id}  ${api.subStatus(o.status, o.cancel_at_period_end || !!o.cancel_at).label}  ${api.customerLabel(o.customer)}  ${it ? `${api.productName(it.price.product) || it.price.id} ${api.priceText(it.price, it.quantity ?? 1)}` : ""}  ${it?.current_period_end ? `period ends ${api.date(it.current_period_end)}` : ""}`;
		}
		case "invoice":
			return `${o.id}  ${o.number ?? "draft"}  ${api.invoiceStatus(o).label}  ${api.money(o.total, o.currency)}  ${o.customer_email ?? api.idOf(o.customer)}  ${api.date(o.created)}`;
		case "charge":
			return `${o.id}  ${api.chargeStatus(o).label}  ${api.money(o.amount, o.currency)}  ${api.customerLabel(o.customer, o.billing_details?.email ?? "")}  ${o.status === "failed" ? m.failReason(o) : o.description ?? ""}  ${api.date(o.created, true)}`;
		case "payment_intent":
			return `${o.id}  ${o.status}  ${api.money(o.amount, o.currency)}  ${o.description ?? ""}  ${api.date(o.created, true)}`;
		case "payout":
			return `${o.id}  ${api.payoutStatus(o).label}  ${api.money(o.amount, o.currency)}  arrives ${api.date(o.arrival_date)}`;
		case "dispute":
			return `${o.id}  ${api.disputeStatus(o).label}  ${api.money(o.amount, o.currency)}  ${o.reason}  charge ${api.idOf(o.charge)}${o.evidence_details?.due_by ? `  due ${api.date(o.evidence_details.due_by, true)}` : ""}`;
		case "product":
			return `${o.id}  ${o.name}${o.active ? "" : "  (archived)"}${typeof o.default_price === "object" && o.default_price ? `  ${api.priceText(o.default_price)}  ${o.default_price.id}` : ""}`;
		case "price":
			return `${o.id}  ${api.priceText(o)}  ${api.productName(o.product)}${o.lookup_key ? `  lookup ${o.lookup_key}` : ""}${o.active ? "" : "  (archived)"}`;
		case "event":
			return `${o.id}  ${o.type}  ${o.data?.object?.id ?? ""}  ${api.date(o.created, true)}${o.pending_webhooks ? `  ${o.pending_webhooks} pending` : ""}`;
		case "checkout_session":
			return `${o.id}  ${api.sessionStatus(o).label}  ${o.mode}  ${o.amount_total !== null ? api.money(o.amount_total, o.currency) : ""}  ${o.customer_details?.email ?? o.customer_email ?? ""}  ${api.date(o.created, true)}`;
		case "webhook_endpoint":
			return `${o.id}  ${o.status}  ${o.url}  ${o.enabled_events?.includes("*") ? "every event" : (o.enabled_events ?? []).join(",")}`;
		case "refund":
			return `${o.id}  ${o.status}  ${api.money(o.amount, o.currency)}  ${o.charge ?? ""}  ${api.date(o.created)}`;
		default:
			return `${o.id}  ${o.object ?? ""}${o.name ? `  ${o.name}` : ""}`;
	}
}

/** An object as lines of facts, the ones an agent reads it for. */
function factsOf(o: any): string[] {
	const k = api.kindOf(o.id ?? "");
	const lines = [lineOf(o)];
	const add = (label: string, v: unknown) => v !== undefined && v !== null && v !== "" && lines.push(`  ${label}: ${v}`);
	if (k === "subscription") {
		for (const it of o.items.data) add("item", `${it.price.id} ${api.priceText(it.price, it.quantity ?? 1)} (${api.productName(it.price.product) || it.price.product})`);
		add("customer", api.idOf(o.customer));
		add("started", api.date(o.start_date, true));
		if (o.trial_end) add("trial ends", api.date(o.trial_end, true));
		if (o.cancel_at_period_end) add("cancels", "at its period's end");
		if (o.cancel_at) add("cancels at", api.date(o.cancel_at, true));
		add("latest invoice", api.idOf(o.latest_invoice));
		add("MRR", api.money(Math.round(m.subMonthly(o)), o.currency));
	}
	if (k === "invoice") {
		add("customer", api.idOf(o.customer));
		add("amount due", api.money(o.amount_due, o.currency));
		add("paid", api.money(o.amount_paid, o.currency));
		add("billing reason", o.billing_reason);
		add("subscription", api.idOf(o.parent?.subscription_details?.subscription));
		if (o.attempt_count) add("attempts", `${o.attempt_count}${o.next_payment_attempt ? `, next ${api.date(o.next_payment_attempt, true)}` : ""}`);
		for (const l of o.lines?.data ?? []) add("line", `${l.description ?? ""} ${api.money(l.amount, l.currency)}`);
		add("page", o.hosted_invoice_url);
	}
	if (k === "charge" || k === "payment_intent") {
		const ch = k === "charge" ? o : typeof o.latest_charge === "object" ? o.latest_charge : undefined;
		if (k === "payment_intent") add("latest charge", api.idOf(o.latest_charge));
		if (ch) {
			add("card", api.cardText(ch.payment_method_details?.card));
			add("customer", api.idOf(ch.customer));
			add("failure", ch.failure_message);
			add("outcome", ch.outcome ? `${ch.outcome.type} ${ch.outcome.risk_level ?? ""} ${ch.outcome.seller_message ?? ""}`.trim() : "");
			if (ch.amount_refunded) add("refunded", api.money(ch.amount_refunded, ch.currency));
			if (typeof ch.balance_transaction === "object" && ch.balance_transaction) add("fee", `${api.money(ch.balance_transaction.fee, ch.currency)}, net ${api.money(ch.balance_transaction.net, ch.currency)}`);
		}
		if (k === "payment_intent") add("error", o.last_payment_error?.message);
	}
	if (k === "customer") add("default payment method", api.idOf(o.invoice_settings?.default_payment_method));
	if (k === "event") lines.push(JSON.stringify(o.data, null, 2));
	for (const [key, v] of Object.entries(o.metadata ?? {})) add(`metadata.${key}`, v);
	lines.push(`  dashboard: ${api.dashboardUrl(o.livemode ? "live" : "test", o.id)}`);
	return lines;
}

// ---- Lists ----

const KINDS: { [k: string]: { path: string; status?: string; expand?: string[] } } = {
	customers: { path: "/v1/customers" },
	subscriptions: { path: "/v1/subscriptions", status: "all", expand: ["data.customer"] },
	invoices: { path: "/v1/invoices" },
	payments: { path: "/v1/charges", expand: ["data.customer"] },
	charges: { path: "/v1/charges", expand: ["data.customer"] },
	"payment-intents": { path: "/v1/payment_intents" },
	payouts: { path: "/v1/payouts" },
	disputes: { path: "/v1/disputes" },
	products: { path: "/v1/products", expand: ["data.default_price"] },
	prices: { path: "/v1/prices", expand: ["data.product"] },
	events: { path: "/v1/events" },
	checkout: { path: "/v1/checkout/sessions" },
	webhooks: { path: "/v1/webhook_endpoints" },
	coupons: { path: "/v1/coupons" },
	refunds: { path: "/v1/refunds" },
};

/** The forward a command runs for: this thread's, which it says it can't do without. */
function threadOf(io: CommandIO): string {
	if (!io.thread) throw new PluginCliError("Forwarding goes to a thread's dev server, and this command line isn't a thread's.", { code: "no_thread", hint: "Run it from a thread's shell." });
	return io.thread;
}

function deliveryLine(d: Delivery): string {
	return `${new Date(d.at).toISOString().slice(11, 19)}  ${d.status || "—"}  ${d.type}  ${d.event}  ${d.ms}ms${d.replay ? "  (replayed)" : ""}${d.error ? `  ${d.error}` : !ok(d) && d.body ? `  ${d.body.replace(/\s+/g, " ").slice(0, 200)}` : ""}`;
}

/** Waits for a forward to deliver events of these types made since, up to a time; what came. */
async function waitFor(io: CommandIO, thread: string, types: string[], since: number, ms: number): Promise<Delivery[]> {
	const end = Date.now() + ms;
	const want = new Set(types);
	for (;;) {
		const got = forwardsOf(thread).flatMap((f) => fwd.deliveries.get(f.id) ?? []).filter((d) => d.at >= since && want.has(d.type));
		if (new Set(got.map((d) => d.type)).size >= want.size || Date.now() > end || io.signal.aborted) return got;
		await new Promise((r) => setTimeout(r, 500));
	}
}

export function registerCli() {
	defineCli({
		summary: "Stripe, in test mode unless --live: read customers, subscriptions, invoices, payments, payouts, disputes, events and the dashboard's figures; act on them (live changes ask the user first); forward webhooks to this thread's dev server, trigger test events and replay them.",
		commands: {
			status: cliCommand({
				summary: "Whether Stripe's connected, its account, and this thread's webhook forwards",
				options: json,
				run: guard(async (input, io) => {
					const k = keys();
					const mine = io.thread ? forwardsOf(io.thread) : [];
					const v = { account: k.account ?? null, test: !!k.test, live: !!k.live, forwarding: { endpoint: fwd.routed ? fwd.endpoint.status || "none" : "needs-http", secret: k.test ? signingSecret() : null, thisThread: mine.map((f) => ({ url: f.url, events: f.events })) } };
					out(io, input, v, () => [
						k.test || k.live ? `Connected to ${k.account?.name ?? "Stripe"}${k.account ? ` (${k.account.id})` : ""}: ${[k.test ? "test" : "", k.live ? "live" : ""].filter(Boolean).join(" and ")} mode.` : "Not connected: ask the user to connect Stripe in Settings, Stripe.",
						!k.live ? "No live key: --live won't work." : "",
						mine.length ? `This thread forwards webhooks to ${mine.map((f) => f.url).join(", ")}; their signing secret is ${signingSecret()}.` : !fwd.routed ? NEEDS_HTTP : k.test ? "This thread forwards no webhooks: swarm stripe listen URL starts." : "",
					]);
				}),
			}),
			show: cliCommand({
				summary: "An object by its id (cus_, sub_, in_, pi_, ch_, po_, dp_, prod_, price_, evt_, cs_, we_…): its facts, or with --json all of it",
				positionals: [{ name: "id", required: true }],
				options: { ...live, ...json, expand: { type: "string", repeatable: true, description: "Fields to expand, as Stripe's expand[]" } },
				run: guard(async (input, io) => {
					const c = need(io, input);
					const id = String(input.positionals.id);
					const kind = api.kindOf(id);
					if (!kind) throw new PluginCliError(`${id} isn't an id of Stripe's.`, { code: "bad_id" });
					const expand = (input.options.expand as string[] | undefined)?.length ? (input.options.expand as string[]) : kind === "subscription" ? ["customer", "latest_invoice"] : kind === "payment_intent" ? ["latest_charge", "latest_charge.balance_transaction"] : kind === "charge" ? ["balance_transaction", "customer"] : kind === "dispute" ? ["charge"] : kind === "price" ? ["product"] : undefined;
					let o: any;
					try {
						[o] = await Promise.all([api.req<any>(c, "GET", `${api.pathOf[kind]}/${encodeURIComponent(id)}`, { "expand[]": expand }), kind === "subscription" || kind === "customer" ? knowProductsOf(c) : undefined]);
					} catch (e) {
						if (e instanceof api.StripeError && e.status === 404) throw new PluginCliError(`There's no ${api.kindLabel[kind].toLowerCase()} ${id} in ${c.mode} mode.`, { code: "not_found", hint: c.mode === "test" ? "Add --live if it's live mode's." : "Leave out --live if it's test mode's." });
						throw e;
					}
					out(io, input, o, () => {
						const acts = actionsOf(o).map((a) => a.id);
						return [...factsOf(o), acts.length ? `  actions: swarm stripe act ${id} ${acts.join("|")}${c.mode === "live" ? " --live" : ""}` : ""];
					});
				}),
			}),
			list: cliCommand({
				summary: `A list, newest first: ${Object.keys(KINDS).join(", ")}`,
				positionals: [{ name: "kind", required: true }],
				options: {
					...live,
					...json,
					limit: { type: "number", default: 20, description: "How many, 1 to 1000 (default 20)" },
					status: { type: "string", description: "A status, where the kind has them: subscriptions (active, past_due, trialing, canceled, paused, all), invoices (draft, open, paid, uncollectible, void), checkout (open, complete, expired)" },
					customer: { type: "string", description: "A customer's: cus_…" },
					type: { type: "string", description: "Events of a type, or a kind of them: invoice.*" },
					since: { type: "string", description: "Made since: an ISO date, or 7d, 24h" },
				},
				run: guard(async (input, io) => {
					const c = need(io, input);
					const name = String(input.positionals.kind);
					const def = KINDS[name];
					if (!def) throw new PluginCliError(`No list ${name}.`, { code: "bad_kind", hint: `One of: ${Object.keys(KINDS).join(", ")}` });
					const o = input.options;
					const since = o.since ? sinceOf(String(o.since)) : undefined;
					const params: api.Params = {
						"expand[]": def.expand,
						status: o.status ?? def.status,
						customer: o.customer,
						type: o.type,
						"created[gte]": since,
					};
					const limit = Math.max(1, Math.min(1000, Number(o.limit) || 20));
					const [r] = await Promise.all([api.all<any>(c, def.path, params, limit, io.signal), name === "subscriptions" ? knowProductsOf(c) : undefined]);
					out(io, input, r.items, () => (r.items.length ? [...r.items.map(lineOf), r.truncated ? `… more: --limit ${Math.min(1000, limit * 2)}` : ""] : `None in ${c.mode} mode.`));
				}),
			}),
			search: cliCommand({
				summary: "Search with Stripe's query language: customers, charges, subscriptions, invoices, payment-intents, products, prices. A plain word or email searches customers by name and email.",
				positionals: [
					{ name: "kind", required: true, description: "customers, charges, subscriptions, invoices, payment-intents, products or prices" },
					{ name: "query", required: true, variadic: true, description: `Stripe's query: email:"a@b.com", status:"active", metadata["user_id"]:"42"; or plain text for customers` },
				],
				options: { ...live, ...json, limit: { type: "number", default: 20, description: "How many, 1 to 100" } },
				run: guard(async (input, io) => {
					const c = need(io, input);
					const kind = String(input.positionals.kind).replace("payment-intents", "payment_intents");
					if (!["customers", "charges", "subscriptions", "invoices", "payment_intents", "products", "prices"].includes(kind)) throw new PluginCliError(`Stripe can't search ${kind}.`, { code: "bad_kind" });
					let q = (input.positionals.query as string[]).join(" ");
					if (kind === "customers" && !/[:~]/.test(q)) q = `name~"${q.replace(/"/g, '\\"')}" OR email~"${q.replace(/"/g, '\\"')}"`;
					const found = await api.search<any>(c, `/v1/${kind}/search`, q, Math.max(1, Math.min(100, Number(input.options.limit) || 20)));
					out(io, input, found, () => (found.length ? found.map(lineOf) : "Nothing found. (Search lags new objects by about a minute.)"));
				}),
			}),
			metrics: cliCommand({
				summary: "The dashboard's figures over a range: volume, net, MRR, subscribers, churn, new customers, payments and why they failed",
				options: { ...live, ...json, range: { type: "enum", values: ["7d", "30d", "90d", "12m"], default: "30d", description: "7d, 30d (default), 90d or 12m" } },
				run: guard(async (input, io) => {
					const c = need(io, input);
					const range = String(input.options.range) as m.Range;
					const o = await computeOverview(c, range, io.signal);
					const { volume: v, payments: p, recurring: r, customers: cu } = o;
					const value = { range, mode: c.mode, volume: { currency: v.currency, ...v.total, prev: v.prev, byBucket: o.buckets.map((b, i) => ({ start: b.start, label: b.label, gross: v.gross[i], net: v.net[i] })) }, payments: { ...p.total, rate: p.rate, reasons: p.reasons, prev: p.prev }, recurring: { currency: r.currency, mrr: Math.round(r.mrr), mrrBefore: Math.round(r.mrrBefore), active: r.active, trialing: r.trialing, pastDue: r.pastDue, cancelling: r.cancelling, paused: r.paused, started: r.started, ended: r.ended, churn: r.churn, trialsEnded: r.trialsEnded, converted: r.converted, plans: r.plans }, newCustomers: { total: cu.total, prev: cu.prev }, truncated: o.truncated };
					const pct = (x?: number) => (x === undefined ? "—" : x === 0 || x === 1 ? `${x * 100}%` : `${(x * 100).toFixed(1)}%`);
					out(io, input, value, () => [
						`${c.mode === "live" ? "Live" : "Test"} mode, the last ${m.RANGES.find((x) => x.value === range)!.label} (change against the range before):`,
						`Gross volume ${api.money(v.total.gross, v.currency)} (${m.changeText(m.change(v.total.gross, v.prev.gross))}), net ${api.money(v.total.net, v.currency)} after ${api.money(v.total.fees, v.currency)} fees${v.total.disputes ? `, ${api.money(v.total.disputes, v.currency)} disputed` : ""} and ${api.money(v.total.refunds, v.currency)} refunded${v.others.length ? `; also money in ${v.others.join(", ")}` : ""}.`,
						`MRR ${api.money(Math.round(r.mrr), r.currency)} (${m.changeText(m.change(r.mrr, r.mrrBefore))}), ${r.active} active, ${r.trialing} trialing, ${r.pastDue} past due, ${r.cancelling} cancelling, ${r.paused} paused; ${r.started} started and ${r.ended} ended, churn ${pct(r.churn)}.`,
						r.trialsEnded ? `Trials: ${r.converted} of ${r.trialsEnded} that ended converted (${pct(r.converted / r.trialsEnded)}).` : "",
						...r.plans.slice(0, 5).map((pl) => `  ${pl.name}: ${api.money(Math.round(pl.mrr), r.currency)} MRR, ${pl.subscribers} subscriber${pl.subscribers === 1 ? "" : "s"}`),
						`Payments: ${p.total.succeeded} succeeded, ${p.total.failed} failed (${pct(p.rate)} success)${p.reasons.length ? `; failed for ${p.reasons.slice(0, 3).map((x) => `${x.reason.toLowerCase()} ${x.count}`).join(", ")}` : ""}.`,
						`New customers: ${cu.total} (${m.changeText(m.change(cu.total, cu.prev))}).`,
						o.truncated.length ? `The figures are of ${o.truncated.join(", ")}: there was more.` : "",
					]);
				}),
			}),
			balance: cliCommand({
				summary: "The balance, available and pending, and the next payouts",
				options: { ...live, ...json },
				run: guard(async (input, io) => {
					const c = need(io, input);
					const [b, payouts] = await Promise.all([api.req<api.Balance>(c, "GET", "/v1/balance"), api.req<api.List<api.Payout>>(c, "GET", "/v1/payouts", { limit: 5 })]);
					out(io, input, { balance: b, payouts: payouts.data }, () => [`Available: ${b.available.map((x) => api.money(x.amount, x.currency)).join(", ")}`, `Pending: ${b.pending.map((x) => api.money(x.amount, x.currency)).join(", ")}`, ...payouts.data.map(lineOf)]);
				}),
			}),
			act: cliCommand({
				summary: "Act on an object: cancel-at-end, resume, cancel-now (subscriptions); finalize, send, pay, void, uncollectible (invoices); refund, capture (payments); accept (disputes); archive, restore (products, prices). Without an action, lists the ones it has.",
				positionals: [{ name: "id", required: true }, { name: "action" }],
				options: { ...live, ...json },
				run: guard(async (input, io) => {
					const c = need(io, input);
					const id = String(input.positionals.id);
					const kind = api.kindOf(id);
					if (!kind) throw new PluginCliError(`${id} isn't an id of Stripe's.`, { code: "bad_id" });
					const [obj] = await Promise.all([api.req<any>(c, "GET", `${api.pathOf[kind]}/${encodeURIComponent(id)}`, kind === "payment_intent" ? { "expand[]": "latest_charge" } : kind === "subscription" ? { "expand[]": "customer" } : {}), kind === "subscription" ? knowProductsOf(c) : undefined]);
					const acts = actionsOf(obj);
					const which = input.positionals.action as string | undefined;
					if (!which) return out(io, input, acts.map((a) => ({ id: a.id, title: a.title, does: a.says })), () => (acts.length ? acts.map((a) => `${a.id}: ${a.says}`) : `${id} has nothing to do as it stands.`));
					const a = acts.find((x) => x.id === which);
					if (!a) throw new PluginCliError(`${id} can't ${which} as it stands.`, { code: "bad_action", hint: acts.length ? `It can: ${acts.map((x) => x.id).join(", ")}` : "" });
					await allow(io, c, `${a.title.toLowerCase()}: this ${a.says}`);
					const r = await a.run(c);
					changed(id, c.mode);
					// What Stripe answers names its customer by id: the name read before it says who.
					const after = r && typeof r === "object" && (r as { id?: string }).id === id ? { ...(r as object), ...(typeof obj.customer === "object" && obj.customer ? { customer: obj.customer } : {}) } : obj;
					out(io, input, r, () => `Done: ${a.title}. ${lineOf(after)}`);
				}),
			}),
			refund: cliCommand({
				summary: "Refund a payment (ch_ or pi_), all that's left of it or --amount of it, in the currency's minor units (cents)",
				positionals: [{ name: "payment", required: true }],
				options: { ...live, ...json, amount: { type: "number", description: "Minor units: 500 is $5.00. Left out, all that's left." }, reason: { type: "enum", values: ["duplicate", "fraudulent", "requested_by_customer"], description: "Why, as Stripe keeps it" } },
				run: guard(async (input, io) => {
					const c = need(io, input);
					let id = String(input.positionals.payment);
					if (id.startsWith("pi_")) {
						const pi = await api.req<api.PaymentIntent>(c, "GET", `/v1/payment_intents/${id}`);
						if (!pi.latest_charge) throw new PluginCliError(`${id} has no charge to refund.`, { code: "nothing_to_refund" });
						id = api.idOf(pi.latest_charge as string);
					}
					const ch = await api.req<api.Charge>(c, "GET", `/v1/charges/${id}`);
					const amount = input.options.amount === undefined ? undefined : Number(input.options.amount);
					const left = ch.amount - ch.amount_refunded;
					if (amount !== undefined && (amount <= 0 || amount > left)) throw new PluginCliError(`Refund 1 to ${left} (${api.money(left, ch.currency)} is left).`, { code: "bad_amount" });
					await allow(io, c, `refund ${api.money(amount ?? left, ch.currency)} of ${ch.id} (${api.money(ch.amount, ch.currency)} from ${api.customerLabel(ch.customer as string, ch.billing_details?.email ?? "a customer")})`);
					const r = await refund(c, ch.id, amount, input.options.reason as string | undefined);
					changed(ch.id, c.mode);
					out(io, input, r, () => `Refunded ${api.money(r.amount, r.currency)}: ${r.id} (${r.status}).`);
				}),
			}),
			api: cliCommand({
				summary: "Any request of Stripe's API, for what the other commands don't do: GET reads; POST and DELETE change (live ones ask the user)",
				positionals: [{ name: "method", required: true, description: "GET, POST or DELETE" }, { name: "path", required: true, description: "/v1/…" }],
				options: { ...live, data: { type: "string", short: "d", repeatable: true, description: "A param, key=value, as curl -d: metadata[plan]=pro, items[0][price]=price_123" } },
				run: guard(async (input, io) => {
					const c = need(io, input);
					const method = String(input.positionals.method).toUpperCase();
					if (method !== "GET" && method !== "POST" && method !== "DELETE") throw new PluginCliError("The method is GET, POST or DELETE.", { code: "bad_method" });
					const path = String(input.positionals.path);
					if (!/^\/v[12]\//.test(path)) throw new PluginCliError("The path is Stripe's API's: /v1/….", { code: "bad_path" });
					// key=value pairs, sent as they are: Stripe reads a[b][c] itself.
					const pairs = ((input.options.data as string[] | undefined) ?? []).map((d) => {
						const i = d.indexOf("=");
						if (i < 1) throw new PluginCliError(`${d} isn't key=value.`, { code: "bad_param" });
						return [d.slice(0, i), d.slice(i + 1)] as const;
					});
					if (method !== "GET") await allow(io, c, [`${method} ${path}`, ...pairs.map(([k, v]) => `  ${k}=${v.length > 120 ? v.slice(0, 120) + "…" : v}`)].join("\n"));
					const r = await api.req<unknown>(c, method, path, Object.fromEntries(pairs), path.startsWith("/v2/") ? { version: api.APPROVALS_VERSION } : {});
					io.print(JSON.stringify(r, null, 2));
				}),
			}),
			listen: cliCommand({
				summary: "Forward test mode's webhook events to this thread's dev server, signed as Stripe signs them; prints the signing secret for its STRIPE_WEBHOOK_SECRET. --stop stops.",
				positionals: [{ name: "url", description: "localhost:PORT/path, as the server takes Stripe's webhooks" }],
				options: { ...json, events: { type: "string", description: "Event types, by commas: checkout.session.completed,invoice.* (default: every one)" }, stop: { type: "boolean", description: "Stop forwarding (to url, or every forward of this thread)" } },
				run: guard(async (input, io) => {
					const thread = threadOf(io);
					const url = input.positionals.url as string | undefined;
					if (input.options.stop) {
						const n = await stop(thread, url);
						return out(io, input, { stopped: n }, () => (n ? `Stopped ${n} forward${n === 1 ? "" : "s"}.` : "This thread forwarded nothing."));
					}
					if (!url) throw new PluginCliError("Give the dev server's webhook URL: swarm stripe listen localhost:3000/webhooks/stripe", { code: "no_url" });
					const events = input.options.events ? String(input.options.events).split(",").map((s) => s.trim()).filter(Boolean) : ["*"];
					let project = "";
					try {
						const info = await call("ThreadInfo", { thread });
						project = info.project;
						if (info.machine) io.error(`Note: this thread runs on ${info.machine}; events go to ${url} on Swarm's own computer, not that one.`);
					} catch {
						// Its project unknown: nothing's remembered for its next thread.
					}
					const { forward: f, warn } = await listen(thread, project, url, events);
					const secret = signingSecret();
					if (warn) io.error(`${warn}\nUntil then, Stripe's own events don't reach the server; swarm stripe replay still does.`);
					out(io, input, { url: f.url, events: f.events, secret }, () => [
						`Forwarding ${f.events.includes("*") ? "every test event" : f.events.join(", ")} to ${f.url}.`,
						`Signing secret: ${secret}`,
						"Set the server's STRIPE_WEBHOOK_SECRET (or what it calls it) to that secret; it stays the same for every thread, so set it once.",
						"It forwards until this thread is archived or you run swarm stripe listen --stop. swarm stripe trigger EVENT makes events; swarm stripe deliveries shows what the server answered.",
					]);
				}),
			}),
			deliveries: cliCommand({
				summary: "What this thread's dev server answered to the events forwarded to it, newest first",
				options: { ...json, limit: { type: "number", default: 15, description: "How many, up to 30" } },
				run: guard(async (input, io) => {
					const thread = threadOf(io);
					const list = forwardsOf(thread).flatMap((f) => (fwd.deliveries.get(f.id) ?? []).map((d) => ({ ...d, url: f.url }))).sort((a, b) => b.at - a.at).slice(0, Math.min(30, Number(input.options.limit) || 15));
					out(io, input, list, () => (forwardsOf(thread).length ? (list.length ? list.map(deliveryLine) : "Nothing forwarded yet: swarm stripe trigger EVENT makes an event.") : fwd.routed ? "This thread forwards no webhooks: swarm stripe listen URL starts." : NEEDS_HTTP));
				}),
			}),
			trigger: cliCommand({
				summary: "Make an event happen in test mode, with real objects behind it (a payment, a decline, a subscription, a renewal…); --list lists them",
				positionals: [{ name: "event", description: "payment_intent.succeeded, invoice.payment_failed, customer.subscription.created, subscription.renewal…" }],
				options: { ...json, list: { type: "boolean", description: "List the events it makes" }, price: { type: "string", description: "The price a subscription's made with (default: Swarm's $8/month test plan)" }, wait: { type: "boolean", description: "Wait (up to 60 seconds) for this thread's dev server to get the events, and print what it answered" } },
				run: guard(async (input, io) => {
					if (input.options.list || !input.positionals.event) return out(io, input, TRIGGERS.map((t) => ({ name: t.name, summary: t.summary })), () => TRIGGERS.map((t) => `${t.name.padEnd(38)} ${t.summary}`));
					const c = connOf("test");
					if (!c) throw new PluginCliError("Triggers need a test-mode key.", { code: "not_connected", hint: "Ask the user for one in Settings, Stripe." });
					const since = Date.now();
					const made = await trigger(c, String(input.positionals.event), { price: input.options.price as string | undefined, signal: io.signal });
					let got: Delivery[] = [];
					const thread = io.thread;
					if (input.options.wait && thread && forwardsOf(thread).length) got = await waitFor(io, thread, made.events.filter((e) => forwardsOf(thread).some((f) => f.events.includes("*") || f.events.includes(e) || f.events.some((x) => x.endsWith(".*") && e.startsWith(x.slice(0, -1))))), since, 60_000);
					out(io, input, { ...made, deliveries: got }, () => [
						`Made ${made.objects.map((o) => `${o.what} ${o.id}`).join(", ") || "it"}.`,
						`Stripe sends: ${made.events.join(", ")}.`,
						made.note ?? "",
						thread && forwardsOf(thread).length ? (input.options.wait ? (got.length ? ["Your dev server got:", ...got.map(deliveryLine)].join("\n") : "Nothing reached the dev server in 60 seconds: swarm stripe deliveries shows what has since.") : "They're forwarded to this thread's dev server as they come: swarm stripe deliveries shows what it answered.") : io.thread ? "This thread forwards no webhooks, so they reach only your other endpoints: swarm stripe listen URL forwards them here." : "",
					]);
				}),
			}),
			replay: cliCommand({
				summary: "Send an event Stripe already has (up to 30 days old) to this thread's dev server again, signed as a new one: by its id, or the latest of --type",
				positionals: [{ name: "event", description: "evt_…" }],
				options: { ...json, type: { type: "string", description: "The latest event of this type, in place of an id" }, url: { type: "string", description: "Only this forward of the thread's" } },
				run: guard(async (input, io) => {
					const thread = threadOf(io);
					let id = input.positionals.event as string | undefined;
					if (!id) {
						if (!input.options.type) throw new PluginCliError("Give an event's id, or --type for the latest of a type.", { code: "no_event" });
						const c = connOf("test");
						if (!c) throw new PluginCliError("Replays need a test-mode key.", { code: "not_connected" });
						const r = await api.req<api.List<api.StripeEvent>>(c, "GET", "/v1/events", { type: input.options.type, limit: 1 });
						if (!r.data[0]) throw new PluginCliError(`There's no ${input.options.type} event in the last 30 days of test mode.`, { code: "not_found", hint: "swarm stripe trigger --list makes some" });
						id = r.data[0].id;
					}
					const done = await replay(thread, id, input.options.url as string | undefined);
					out(io, input, done.map((d) => ({ url: d.forward.url, ...d.delivery })), () => done.map((d) => `${d.forward.url}: ${deliveryLine(d.delivery)}`));
					return done.every((d) => ok(d.delivery)) ? 0 : 1;
				}),
			}),
			approval: cliCommand({
				summary: "How an approval request stands: a change Stripe held for the user's approval in its dashboard (the id is in the error that said so)",
				positionals: [{ name: "id", required: true, description: "apreq_…" }],
				options: { ...live, ...json },
				run: guard(async (input, io) => {
					const c = need(io, input);
					const a = await api.approval(c, String(input.positionals.id));
					out(io, input, a, () => [api.approvalText(a), a.url ? `In Stripe: ${a.url}` : ""]);
				}),
			}),
			secret: cliCommand({
				summary: "The signing secret forwarded events carry: the dev server's STRIPE_WEBHOOK_SECRET",
				run: guard(async (_input, io) => {
					if (!connOf("test")) throw new PluginCliError("Forwarding needs a test-mode key.", { code: "not_connected" });
					io.print(signingSecret());
				}),
			}),
		},
	});
}

/** A --since: an ISO date, or 7d, 24h, 30m ago; seconds since 1970. */
export function sinceOf(s: string): number {
	const rel = /^(\d+)\s*([dhm])$/.exec(s.trim());
	if (rel) return Math.floor(Date.now() / 1000) - Number(rel[1]) * { d: 86400, h: 3600, m: 60 }[rel[2] as "d" | "h" | "m"];
	const t = Date.parse(s);
	if (isNaN(t)) throw new PluginCliError(`${s} isn't a time: give an ISO date, or 7d, 24h.`, { code: "bad_since" });
	return Math.floor(t / 1000);
}

export type { Forward };
