// Live mode, watched while Swarm runs: the account's new events, read
// every minute, tell the user what they asked to hear of (a dispute, a
// failed payment or payout, a new subscriber, a cancellation), and what
// needs them is read again every five, for the rail's badge. Where it
// left off is kept, so a restart neither misses a day's events nor tells
// them twice; one off longer than a day starts from now.
import { settings, storage, ui } from "swarm";
import * as api from "./stripe";
import { changed, connOf, everyWindow, PAGE, readAttention, syncNav } from "./store";

export type NotifyKind = "problems" | "sales" | "cancels";

const kinds = () => new Set(String(settings.get("notify") ?? "problems,sales").split(",").filter(Boolean));

export const notifyOn = (k: NotifyKind) => kinds().has(k);

export function setNotify(k: NotifyKind, on: boolean) {
	const s = kinds();
	on ? s.add(k) : s.delete(k);
	settings.set({ notify: [...s].join(",") });
	ui.update();
}

/** How often the events are read, and what needs the user. */
export const EVERY = { events: 60_000, attention: 5 * 60_000 };

const TYPES = [
	"charge.dispute.created",
	"invoice.payment_failed",
	"payout.failed",
	"radar.early_fraud_warning.created",
	"customer.subscription.created",
	"customer.subscription.deleted",
	"customer.subscription.updated",
	"checkout.session.completed",
];

/** What an event tells the user, and of which kind; null for nothing. */
export function tell(e: api.StripeEvent): { kind: NotifyKind; title: string; text: string; id: string } | null {
	const o = e.data.object as any;
	const prev = e.data.previous_attributes as any;
	const who = (x: any) => x?.customer_email || x?.customer_details?.email || x?.billing_details?.email || x?.customer_name || "";
	switch (e.type) {
		case "charge.dispute.created":
			return { kind: "problems", title: "New dispute", text: `${api.money(o.amount, o.currency)}, ${String(o.reason ?? "").replace(/_/g, " ")}${o.evidence_details?.due_by ? `: respond within ${api.until(o.evidence_details.due_by)}` : ""}`, id: o.id };
		case "invoice.payment_failed":
			return { kind: "problems", title: "Payment failed", text: `${api.money(o.amount_due, o.currency)}${who(o) ? ` from ${who(o)}` : ""}${o.next_payment_attempt ? `, retrying ${api.date(o.next_payment_attempt)}` : ", no more retries"}`, id: o.id };
		case "payout.failed":
			return { kind: "problems", title: "Payout failed", text: `${api.money(o.amount, o.currency)}: ${o.failure_message ?? "the bank refused it"}`, id: o.id };
		case "radar.early_fraud_warning.created":
			return { kind: "problems", title: "Early fraud warning", text: `On payment ${o.charge}: refund it to head off a dispute.`, id: typeof o.charge === "string" ? o.charge : o.id };
		case "customer.subscription.created": {
			if (o.status === "incomplete" || o.status === "incomplete_expired") return null;
			const it = o.items?.data?.[0];
			return { kind: "sales", title: o.status === "trialing" ? "New trial" : "New subscriber", text: it ? `${api.productName(it.price.product) || it.price.nickname || "A plan"}, ${api.priceText(it.price, it.quantity ?? 1)}` : "A new subscription", id: o.id };
		}
		case "checkout.session.completed":
			if (o.mode !== "payment" || o.payment_status !== "paid") return null;
			return { kind: "sales", title: "New payment", text: `${api.money(o.amount_total, o.currency)}${who(o) ? ` from ${who(o)}` : ""}`, id: (o.payment_intent as string) || o.id };
		case "customer.subscription.deleted":
			return { kind: "cancels", title: "Subscription ended", text: o.cancellation_details?.feedback ? `Because: ${String(o.cancellation_details.feedback).replace(/_/g, " ")}` : "A subscriber left", id: o.id };
		case "customer.subscription.updated":
			if (prev && prev.cancel_at_period_end === false && o.cancel_at_period_end) return { kind: "cancels", title: "Subscription cancelling", text: `Ends ${api.date(o.items?.data?.[0]?.current_period_end ?? o.cancel_at)}`, id: o.id };
			return null;
	}
	return null;
}

let events: ReturnType<typeof setInterval> | undefined;
let attention: ReturnType<typeof setInterval> | undefined;
let reading = false;

/** The most events one look reads: a burst past it is told of in part, the newest kept for the next look. */
const MOST = 500;

async function poll() {
	const c = connOf("live");
	if (!c || reading) return;
	reading = true;
	try {
		const now = Math.floor(Date.now() / 1000);
		let since = storage.get<number>("eventsSince") ?? 0;
		// The ids already told of in the second it left off at: an event of that second listed late isn't missed, nor told twice.
		const told = new Set(storage.get<string[]>("eventsTold") ?? []);
		if (!since || now - since > 86400) {
			since = now - 60;
			told.clear();
		}
		const r = await api.all<api.StripeEvent>(c, "/v1/events", { "created[gte]": since, "types[]": TYPES }, MOST);
		// Oldest first, as they happened.
		const list = r.items.filter((e) => !told.has(e.id)).reverse();
		const on = kinds();
		for (const e of list) {
			const t = tell(e);
			if (t && on.has(t.kind)) ui.notify(t.text, { title: t.title, href: `swarm://plugin/${PAGE}/live/r/${t.id}` });
		}
		const last = list.length ? list[list.length - 1]!.created : since;
		const atLast = [...r.items.filter((e) => e.created === last).map((e) => e.id), ...(last === since ? [...told] : [])];
		storage.set("eventsSince", last);
		storage.set("eventsTold", [...new Set(atLast)]);
		if (list.length) {
			// What's shown of live mode is out of date.
			for (const id of list.map((e) => (e.data.object as { id?: string }).id).filter(Boolean)) changed(id as string, "live");
			void readAttention(true, "live");
		}
	} catch {
		// Stripe or the network away: the next minute tries again, from where it was.
	}
	reading = false;
}

/** The live mode's attention, for the badge: read in live mode whatever's shown. */
async function lookLive() {
	if (!connOf("live")) return;
	await readAttention(true, "live");
	syncNav();
}

/** Watches live mode, as the plugin's own doing for every window, whichever window's keys started it again. */
export function watch() {
	stopWatching();
	if (!connOf("live")) return;
	everyWindow(() => {
		events = setInterval(() => void poll(), EVERY.events);
		attention = setInterval(() => void lookLive(), EVERY.attention);
		void poll();
		void lookLive();
	});
}

export function stopWatching() {
	if (events) clearInterval(events);
	if (attention) clearInterval(attention);
	events = attention = undefined;
}
