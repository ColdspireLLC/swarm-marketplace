// What acts on Stripe, for the page and the command line alike: each
// action's request, what it says it does (for the question before it), and
// whether it's one to ask about. In live mode every one is asked about:
// the page asks the user with Swarm's dialog; an agent's command asks them
// in its thread (cli.ts), and goes on only once they allow it.
import * as api from "./stripe";

export interface Action {
	id: string;
	/** As a button or menu item says it. */
	title: string;
	/** What it does, for the question before it. */
	says: string;
	/** Can't be undone: asked about even in test mode. */
	danger?: boolean;
	run: (c: api.Conn) => Promise<unknown>;
}

/** A key of one press or command: Stripe does it once however the request is retried, and two meant apart stay two. */
const key = () => `swarm-${crypto.randomUUID()}`;

/** The actions an object has, as it stands. */
export function actionsOf(obj: any): Action[] {
	const id: string = obj?.id ?? "";
	const kind = api.kindOf(id);
	const out: Action[] = [];
	if (kind === "subscription") {
		const s = obj as api.Subscription;
		const live = s.status !== "canceled" && s.status !== "incomplete_expired";
		if (live && !s.cancel_at_period_end && !s.cancel_at)
			out.push({ id: "cancel-at-end", title: "Cancel at period end", says: `cancels ${id} when its current period ends; it stays active until then`, run: (c) => api.req(c, "POST", `/v1/subscriptions/${id}`, { cancel_at_period_end: true }) });
		if (live && (s.cancel_at_period_end || s.cancel_at))
			out.push({ id: "resume", title: "Don't cancel", says: `keeps ${id} going past its period's end, as it was`, run: (c) => api.req(c, "POST", `/v1/subscriptions/${id}`, s.cancel_at_period_end ? { cancel_at_period_end: false } : { cancel_at: null }) });
		if (s.status === "paused") out.push({ id: "resume-paused", title: "Resume", says: `resumes ${id}, billing it from now`, run: (c) => api.req(c, "POST", `/v1/subscriptions/${id}/resume`, { billing_cycle_anchor: "now" }) });
		if (live) out.push({ id: "cancel-now", title: "Cancel now", says: `cancels ${id} at once, without a refund of what's left of its period`, danger: true, run: (c) => api.req(c, "DELETE", `/v1/subscriptions/${id}`) });
	}
	if (kind === "invoice") {
		const i = obj as api.Invoice;
		if (i.status === "draft") {
			out.push({ id: "finalize", title: "Finalize", says: `finalizes draft invoice ${id}, so it can be paid`, run: (c) => api.req(c, "POST", `/v1/invoices/${id}/finalize`, { auto_advance: true }) });
			out.push({ id: "delete", title: "Delete draft", says: `deletes draft invoice ${id}`, danger: true, run: (c) => api.req(c, "DELETE", `/v1/invoices/${id}`) });
		}
		if (i.status === "open") {
			if (i.collection_method === "send_invoice") out.push({ id: "send", title: "Send", says: `emails invoice ${i.number ?? id} to ${i.customer_email ?? "its customer"}`, run: (c) => api.req(c, "POST", `/v1/invoices/${id}/send`) });
			out.push({ id: "pay", title: "Charge now", says: `charges invoice ${i.number ?? id}'s ${api.money(i.amount_remaining, i.currency)} to the customer's payment method now`, run: (c) => api.req(c, "POST", `/v1/invoices/${id}/pay`, {}, { idempotencyKey: key() }) });
			out.push({ id: "uncollectible", title: "Mark uncollectible", says: `marks invoice ${i.number ?? id} uncollectible: no more attempts to collect it`, danger: true, run: (c) => api.req(c, "POST", `/v1/invoices/${id}/mark_uncollectible`) });
			out.push({ id: "void", title: "Void", says: `voids invoice ${i.number ?? id}: it can't be paid or changed after`, danger: true, run: (c) => api.req(c, "POST", `/v1/invoices/${id}/void`) });
		}
	}
	if (kind === "charge" || kind === "payment_intent") {
		const ch: api.Charge | undefined = kind === "charge" ? obj : typeof obj.latest_charge === "object" ? obj.latest_charge : undefined;
		if (ch && ch.status === "succeeded" && !ch.refunded && ch.amount_refunded < ch.amount && !ch.disputed) {
			const left = ch.amount - ch.amount_refunded;
			out.push({ id: "refund", title: ch.amount_refunded ? `Refund the rest (${api.money(left, ch.currency)})` : `Refund ${api.money(left, ch.currency)}`, says: `refunds ${api.money(left, ch.currency)} of ${ch.id} to ${api.customerLabel(ch.customer as api.Customer | null, ch.billing_details?.email || "the customer")}`, danger: true, run: (c) => refund(c, ch.id) });
		}
		if (kind === "payment_intent" && ["requires_payment_method", "requires_confirmation", "requires_action", "requires_capture", "processing"].includes(obj.status))
			out.push({ id: "cancel-pi", title: "Cancel payment", says: `cancels payment ${id}`, danger: true, run: (c) => api.req(c, "POST", `/v1/payment_intents/${id}/cancel`) });
		if (ch && ch.status === "succeeded" && ch.captured === false) out.push({ id: "capture", title: "Capture", says: `captures ${api.money(ch.amount, ch.currency)} of ${ch.id}`, run: (c) => (ch.payment_intent ? api.req(c, "POST", `/v1/payment_intents/${api.idOf(ch.payment_intent)}/capture`) : api.req(c, "POST", `/v1/charges/${ch.id}/capture`)) });
	}
	if (kind === "dispute" && api.disputeOpen(obj)) out.push({ id: "accept", title: "Accept dispute", says: `accepts dispute ${id}: the ${api.money(obj.amount, obj.currency)} is lost, and it can't be contested after`, danger: true, run: (c) => api.req(c, "POST", `/v1/disputes/${id}/close`) });
	if (kind === "product") {
		out.push(obj.active ? { id: "archive", title: "Archive", says: `archives product ${obj.name}: it can't be bought again until it's restored`, run: (c) => api.req(c, "POST", `/v1/products/${id}`, { active: false }) } : { id: "restore", title: "Restore", says: `restores product ${obj.name}`, run: (c) => api.req(c, "POST", `/v1/products/${id}`, { active: true }) });
	}
	if (kind === "price") out.push(obj.active ? { id: "archive", title: "Archive", says: `archives price ${id}`, run: (c) => api.req(c, "POST", `/v1/prices/${id}`, { active: false }) } : { id: "restore", title: "Restore", says: `restores price ${id}`, run: (c) => api.req(c, "POST", `/v1/prices/${id}`, { active: true }) });
	if (kind === "webhook_endpoint" && obj.metadata?.swarm !== "forwarding")
		out.push(obj.status === "disabled" ? { id: "enable", title: "Enable", says: `turns webhook endpoint ${obj.url} back on`, run: (c) => api.req(c, "POST", `/v1/webhook_endpoints/${id}`, { disabled: false }) } : { id: "disable", title: "Disable", says: `stops Stripe sending events to ${obj.url}`, danger: true, run: (c) => api.req(c, "POST", `/v1/webhook_endpoints/${id}`, { disabled: true }) });
	return out;
}

/** Refunds a charge, the whole of what's left or amount of it. */
export function refund(c: api.Conn, charge: string, amount?: number, reason?: string) {
	return api.req<api.Refund>(c, "POST", "/v1/refunds", { charge, amount, reason, metadata: { refunded_from: "swarm" } }, { idempotencyKey: key() });
}
