// An agent's ::stripe{id="cus_123"} in its reply: the object as a card,
// read as it shows (live mode with mode="live"), with its state, a line of
// what it is, and a click that opens it on Stripe's page. What's read is
// kept for the last 50 shown.
import { ui, type Child } from "swarm";
import * as api from "./stripe";
import { connOf, message, PAGE, setMode } from "./store";
import { badge, faint, line } from "./view";

/** The cards kept: more than a reply shows at once, so a long one doesn't read its cards again as it renders. */
const KEEP = 200;
/** How long a card that failed waits before it's read again: a key added since shows. */
const RETRY = 30_000;
const cache = new Map<string, { obj?: any; err?: string; reading: boolean; at: number }>();

/** Lets every card go: the keys changed. */
export const forgetCards = () => cache.clear();

function read(mo: api.Mode, id: string) {
	const key = `${mo}:${id}`;
	const hit = cache.get(key);
	if (hit && !(hit.err && Date.now() - hit.at > RETRY)) {
		// The latest last, so the oldest goes first.
		cache.delete(key);
		cache.set(key, hit);
		return hit;
	}
	const s = { reading: true, at: Date.now() } as { obj?: any; err?: string; reading: boolean; at: number };
	cache.set(key, s);
	while (cache.size > KEEP) cache.delete(cache.keys().next().value!);
	const c = connOf(mo);
	const kind = api.kindOf(id);
	if (!c || !kind) {
		s.reading = false;
		s.err = !kind ? `${id} isn't an id of Stripe's.` : `Stripe has no ${mo} key.`;
		return s;
	}
	void api
		.req<any>(c, "GET", `${api.pathOf[kind]}/${encodeURIComponent(id)}`, kind === "subscription" ? { "expand[]": "customer" } : kind === "payment_intent" ? { "expand[]": "latest_charge" } : {})
		.then((o) => (s.obj = o))
		.catch((e) => (s.err = message(e)))
		.finally(() => {
			s.reading = false;
			s.at = Date.now();
			ui.update();
		});
	return s;
}

/** What a card says of an object: its title, a line under, and its state. */
function said(o: any): { title: string; sub: string; status?: { label: string; tone: api.Tone } } {
	const k = api.kindOf(o.id);
	if (k === "customer") return { title: o.name || o.email || o.id, sub: [o.name ? o.email : "", `since ${api.date(o.created)}`].filter(Boolean).join(" · ") };
	if (k === "subscription") {
		const it = o.items.data[0];
		return { title: `${api.customerLabel(o.customer)}`, sub: it ? `${api.productName(it.price.product) || it.price.id} · ${api.priceText(it.price, it.quantity ?? 1)}` : "", status: api.subStatus(o.status, o.cancel_at_period_end || !!o.cancel_at) };
	}
	if (k === "invoice") return { title: `${api.money(o.total, o.currency)} invoice`, sub: [o.number, o.customer_email].filter(Boolean).join(" · "), status: api.invoiceStatus(o) };
	if (k === "charge") return { title: `${api.money(o.amount, o.currency)} payment`, sub: [o.billing_details?.email, api.date(o.created, true)].filter(Boolean).join(" · "), status: api.chargeStatus(o) };
	if (k === "payment_intent") return { title: `${api.money(o.amount, o.currency)} payment`, sub: api.date(o.created, true), status: typeof o.latest_charge === "object" && o.latest_charge ? api.chargeStatus(o.latest_charge) : { label: o.status.replace(/_/g, " "), tone: o.status === "succeeded" ? "green" : "muted" } };
	if (k === "payout") return { title: `${api.money(o.amount, o.currency)} payout`, sub: `arrives ${api.date(o.arrival_date)}`, status: api.payoutStatus(o) };
	if (k === "dispute") return { title: `${api.money(o.amount, o.currency)} dispute`, sub: o.reason.replace(/_/g, " "), status: api.disputeStatus(o) };
	if (k === "product") return { title: o.name, sub: "Product", status: o.active ? undefined : { label: "Archived", tone: "muted" } };
	if (k === "price") return { title: api.priceText(o), sub: "Price" };
	if (k === "event") return { title: o.type, sub: api.date(o.created, true), status: { label: api.eventText(o.type), tone: api.eventTone(o.type) } };
	if (k === "checkout_session") return { title: "Checkout session", sub: o.customer_details?.email ?? "", status: api.sessionStatus(o) };
	return { title: o.id, sub: o.object ?? "" };
}

export function registerDirective() {
	ui.directive({
		name: "stripe",
		render: ({ args }) => {
			const id = String(args.id ?? "").trim();
			const mo: api.Mode = args.mode === "live" ? "live" : "test";
			const s = read(mo, id);
			const kind = api.kindOf(id);
			const body: Child = s.obj
				? (() => {
						const t = said(s.obj);
						return (
							<ui.box style={{ flex: 1, minWidth: 0, gap: 2 }}>
								<ui.box style={{ flexDirection: "row", gap: 8, alignItems: "center", minWidth: 0 }}>
									<ui.text style={{ fontWeight: 500, ...line }}>{t.title}</ui.text>
									{t.status ? badge(t.status.tone, t.status.label) : null}
									{mo === "test" ? <ui.text style={{ ...faint, color: "amber", flexShrink: 0 }}>Test</ui.text> : null}
								</ui.box>
								<ui.text style={{ ...faint, ...line }}>{t.sub ? `${t.sub} · ${id}` : id}</ui.text>
							</ui.box>
						);
					})()
				: (
					<ui.box style={{ flex: 1, minWidth: 0, gap: 2 }}>
						<ui.text style={{ fontWeight: 500, ...line }}>{kind ? api.kindLabel[kind] : "Stripe"}</ui.text>
						<ui.text style={{ ...faint, ...line, color: s.err ? "red" : "text3" }}>{s.err ?? (s.reading ? `Reading ${id}…` : id)}</ui.text>
					</ui.box>
				);
			return (
				<ui.pressable
					label={`Open ${id} on Stripe's page`}
					onClick={() => {
						setMode(mo);
						ui.navTo(PAGE, `${mo}/r/${id}`);
					}}
					style={{ flexDirection: "row", gap: 10, alignItems: "center", padding: "s4 s5", borderRadius: "card", backgroundColor: "raised", boxShadow: "0 0 0 1px edge", hover: { backgroundColor: "color-mix(in srgb, text 4%, raised)" }, transition: { duration: 120, colors: true }, maxWidth: 520 }}
				>
					<ui.icon icon="stripe:logo" style={{ width: 16, height: 16, color: "#635bff", flexShrink: 0 }} />
					{body}
					<ui.icon icon="chevron-right" style={{ width: 14, height: 14, color: "text3", flexShrink: 0 }} />
				</ui.pressable>
			);
		},
	});
}
