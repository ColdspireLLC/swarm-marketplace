// An object of Stripe's, opened beside a view: what it is and how it
// stands at its top, with what acts on it (Refund, Cancel, Void…), Open
// in Stripe, and Ask an agent; then its facts, what's related (a
// customer's subscriptions, payments and invoices; a subscription's next
// invoice; a payout's transactions…), each opening in its place; and its
// JSON. Live mode asks before every action; test mode before what can't be
// undone.
import { ui, type Child, type IconName } from "swarm";
import * as api from "./stripe";
import { actionsOf, type Action } from "./actions";
import { fwd, replay, stripeProjects } from "./forward";
import { changed, conn, mode, openedOf, PAGE, readObject, type Opened } from "./store";
import { badge, columnStyle, empty, fact, faint, idChip, jsonBox, line, list, loading, objRow, phone, problem, sectionHead, skeleton, top } from "./view";

const join = (base: string, id: string) => (id ? (base ? `${base}/r/${id}` : `r/${id}`) : base);

/** Opens another object in the pane, where this one was. */
const go = (base: string, id: string) => ui.navTo(PAGE, join(base, id), id && api.kindOf(id) ? { title: api.kindLabel[api.kindOf(id)!] } : undefined);

/** A related object's id as a link that opens it in the pane. */
function link(base: string, id: string | null | undefined, text?: string): Child {
	if (!id) return <ui.text style={{ color: "text3" }}>—</ui.text>;
	return (
		<ui.pressable key={`l-${id}`} label={`Open ${text ?? id}`} onClick={() => go(base, id)} style={{ flexShrink: 1, minWidth: 0, hover: { opacity: 0.8 } }}>
			<ui.text style={{ color: "accent", ...line }}>{text ?? id}</ui.text>
		</ui.pressable>
	);
}

/** A fact's value: wrapped where it's long (a decline's reason), monospace for an id. */
const plain = (t: string | number | null | undefined, mono = false): Child => <ui.text selectable style={{ flexShrink: 1, minWidth: 0, whiteSpace: "normal", ...(mono ? { fontFamily: "mono", fontSize: 12 } : {}) }}>{t === null || t === undefined || t === "" ? "—" : String(t)}</ui.text>;

const words = (s: string) => s.replace(/_/g, " ").replace(/^./, (x) => x.toUpperCase());

/** Facts in a card, those with no value left out. */
function facts(rows: [string, Child | false | null | undefined][]): Child {
	const shown = rows.filter(([, v]) => v !== false && v !== null && v !== undefined);
	return list(shown.map(([k, v]) => fact(k, v as Child)));
}

function metaRows(md: api.Meta | undefined): [string, Child][] {
	return Object.entries(md ?? {}).slice(0, 20).map(([k, v]) => [k, plain(v, true)]);
}

// ---- Acting ----

async function act(id: string, a: Action, o: Opened) {
	const c = conn();
	if (!c || o.busy) return;
	if (c.mode === "live" || a.danger) {
		const yes = await ui.confirm({
			title: `${a.title}?`,
			text: `This ${a.says}.${c.mode === "live" ? " This is live mode: a real customer, real money." : ""}`,
			action: a.title,
			danger: a.danger || c.mode === "live",
		});
		if (!yes) return;
	}
	o.busy = a.id;
	ui.update();
	try {
		await a.run(c);
		ui.toast(`${a.title}: done.`);
		changed(id);
		await readObject(id, true);
	} catch (e) {
		ui.toast(`${a.title} failed: ${e instanceof Error ? e.message : String(e)}`);
	}
	o.busy = "";
	ui.update();
}

/** A prompt for an agent on an object, in the first project that uses Stripe. */
function askAgent(kind: api.Kind, obj: any) {
	const m = mode();
	const what = `${api.kindLabel[kind].toLowerCase()} ${obj.id}`;
	const lines: { [k in api.Kind]?: string } = {
		dispute: `Help me respond to Stripe dispute ${obj.id} (${api.money(obj.amount, obj.currency)}, reason ${obj.reason}). Read it and its payment with \`swarm stripe show\`, look up the customer in our own data, and draft the evidence I should submit in Stripe's dashboard. Don't accept or close it.`,
		charge: obj.status === "failed" ? `Find out why Stripe payment ${obj.id} failed (${obj.failure_message ?? obj.failure_code ?? "no message"}) and whether our code handles it well. Read it with \`swarm stripe show ${obj.id}\`.` : undefined,
		subscription: obj.status === "past_due" ? `Stripe subscription ${obj.id} is past due. Read it with \`swarm stripe show ${obj.id}\`, check what our app does for a past-due customer, and tell me what you'd do. Don't change it in Stripe without asking.` : undefined,
		invoice: obj.status === "open" ? `Look into Stripe invoice ${obj.id}: why it's unpaid, and what our app shows the customer. Read it with \`swarm stripe show ${obj.id}\`.` : undefined,
		event: `Check that our webhook handler handles Stripe event ${obj.id} (${obj.type}) correctly. Read it with \`swarm stripe show ${obj.id}\`, find the handler, and if a thread forwards webhooks, send it again with \`swarm stripe replay ${obj.id}\`.`,
	};
	const prompt = lines[kind] ?? `Look into Stripe ${what} (${m} mode): read it with \`swarm stripe show ${obj.id}\` and tell me what you find.`;
	ui.prefill({ project: stripeProjects()[0], prompt });
}

// ---- The kinds ----

function customerBody(c: api.Customer, r: any, base: string): Child {
	const pm = c.invoice_settings?.default_payment_method;
	const subs = (r.subs ?? []) as api.Subscription[];
	const charges = (r.charges ?? []) as api.Charge[];
	const invoices = (r.invoices ?? []) as api.Invoice[];
	const methods = (r.methods ?? []) as api.PaymentMethod[];
	return [
		facts([
			["Email", c.email ? plain(c.email) : null],
			["Phone", c.phone ? plain(c.phone) : null],
			["Since", plain(api.date(c.created, true))],
			["Country", c.address?.country ? plain([c.address.city, c.address.country].filter(Boolean).join(", ")) : null],
			["Balance", c.balance ? plain(`${api.money(-c.balance, c.currency ?? "usd")} ${c.balance < 0 ? "credit" : "owed"}`) : null],
			["Pays with", pm && typeof pm === "object" ? plain(api.cardText(pm.card) || pm.type) : null],
			["Test clock", c.test_clock ? plain(c.test_clock, true) : null],
			["Description", c.description ? plain(c.description) : null],
			...metaRows(c.metadata),
		]),
		subs.length ? sectionHead("Subscriptions") : null,
		subs.length ? list(subs.map((s) => miniSub(s, base))) : null,
		charges.length ? sectionHead("Payments") : null,
		charges.length ? list(charges.slice(0, 10).map((ch) => miniCharge(ch, base))) : null,
		invoices.length ? sectionHead("Invoices") : null,
		invoices.length ? list(invoices.slice(0, 10).map((i) => miniInvoice(i, base))) : null,
		methods.length ? sectionHead("Payment methods") : null,
		methods.length ? list(methods.map((p) => objRow({ key: p.id, icon: "credit-card", title: api.cardText(p.card) || p.type, sub: p.card ? `Expires ${p.card.exp_month}/${p.card.exp_year}` : "", label: api.cardText(p.card), onClick: () => ui.copy(p.id) }))) : null,
	];
}

function miniSub(s: api.Subscription, base: string): Child {
	const st = api.subStatus(s.status, s.cancel_at_period_end || !!s.cancel_at);
	const it = s.items.data[0];
	return objRow({ key: s.id, icon: "subscription", title: it ? `${api.productName(it.price.product) || it.price.nickname || it.price.id}` : s.id, sub: [it ? api.priceText(it.price, it.quantity ?? 1) : "", subWhen(s)].filter(Boolean).join(" · "), end: [badge(st.tone, st.label)], label: s.id, onClick: () => go(base, s.id) });
}

function miniCharge(c: api.Charge, base: string): Child {
	const st = api.chargeStatus(c);
	return objRow({ key: c.id, icon: c.status === "failed" ? "alert-circle" : "credit-card", iconTone: c.status === "failed" ? "red" : "text2", title: c.description || api.cardText(c.payment_method_details?.card) || c.id, sub: api.date(c.created, true), amount: api.money(c.amount, c.currency), end: [badge(st.tone, st.label)], label: c.id, onClick: () => go(base, c.id) });
}

function miniInvoice(i: api.Invoice, base: string): Child {
	const st = api.invoiceStatus(i);
	return objRow({ key: i.id, icon: "invoice", title: i.number ?? i.id, sub: api.date(i.created), amount: api.money(i.total, i.currency), end: [badge(st.tone, st.label)], label: i.id, onClick: () => go(base, i.id) });
}

function subWhen(s: api.Subscription): string {
	const end = s.items.data[0]?.current_period_end;
	if (s.status === "canceled") return `Canceled ${api.date(s.ended_at ?? s.canceled_at)}`;
	if (s.status === "trialing" && s.trial_end) return `Trial ends ${api.date(s.trial_end)}`;
	if (s.status === "paused") return "Paused";
	if (s.cancel_at) return `Cancels ${api.date(s.cancel_at)}`;
	if (s.cancel_at_period_end && end) return `Cancels ${api.date(end)}`;
	return end ? `Renews ${api.date(end)}` : "";
}

function subscriptionBody(s: api.Subscription, r: any, base: string): Child {
	const it = s.items.data;
	const up = r.upcoming as api.Invoice | undefined;
	const invoices = (r.invoices ?? []) as api.Invoice[];
	const pm = s.default_payment_method;
	const discounts = (s.discounts ?? []).filter((d): d is api.Discount => typeof d === "object" && !!d.coupon);
	return [
		facts([
			["Customer", link(base, api.idOf(s.customer), api.customerLabel(s.customer))],
			...it.map((x, i): [string, Child] => [i ? "" : it.length > 1 ? "Items" : "Plan", plain(`${api.productName(x.price.product) || x.price.nickname || x.price.id} · ${api.priceText(x.price, x.quantity ?? 1)}${(x.quantity ?? 1) > 1 ? ` (${x.quantity}×)` : ""}`)]),
			["Started", plain(api.date(s.start_date, true))],
			["Period", it[0]?.current_period_start ? plain(`${api.date(it[0].current_period_start)} to ${api.date(it[0].current_period_end)}`) : null],
			["Trial", s.trial_end ? plain(`${s.trial_start ? api.date(s.trial_start) : ""} to ${api.date(s.trial_end)}`) : null],
			["Next", plain(subWhen(s))],
			["Pays with", pm && typeof pm === "object" ? plain(api.cardText(pm.card) || pm.type) : s.collection_method === "send_invoice" ? plain("Invoices sent by email") : null],
			["Discount", discounts.length ? plain(discounts.map((d) => d.coupon!.name || (d.coupon!.percent_off ? `${d.coupon!.percent_off}% off` : `${api.money(d.coupon!.amount_off, d.coupon!.currency)} off`)).join(", ")) : null],
			["Canceled because", s.cancellation_details?.reason ? plain([s.cancellation_details.reason.replace(/_/g, " "), s.cancellation_details.feedback?.replace(/_/g, " "), s.cancellation_details.comment].filter(Boolean).join(" · ")) : null],
			["Latest invoice", s.latest_invoice ? link(base, api.idOf(s.latest_invoice as api.Invoice), typeof s.latest_invoice === "object" ? `${s.latest_invoice.number ?? s.latest_invoice.id} · ${api.invoiceStatus(s.latest_invoice).label}` : undefined) : null],
			["Test clock", s.test_clock ? plain(s.test_clock, true) : null],
			...metaRows(s.metadata),
		]),
		up ? sectionHead("Next invoice") : null,
		up
			? list([
					objRow({ key: "up", icon: "calendar", title: api.money(up.amount_due, up.currency), sub: `On ${api.date(up.next_payment_attempt ?? up.period_end ?? it[0]?.current_period_end)}${up.lines?.data.length ? ` · ${up.lines.data.map((l) => l.description).filter(Boolean).slice(0, 2).join(", ")}` : ""}`, label: "Next invoice" }),
				])
			: null,
		invoices.length ? sectionHead("Invoices") : null,
		invoices.length ? list(invoices.map((i) => miniInvoice(i, base))) : null,
	];
}

function invoiceBody(i: api.Invoice, base: string): Child {
	const sub = i.parent?.subscription_details?.subscription;
	return [
		facts([
			["Customer", link(base, api.idOf(i.customer as api.Customer | null), i.customer_name || i.customer_email || api.customerLabel(i.customer as api.Customer | null))],
			["Number", i.number ? plain(i.number, true) : null],
			["Created", plain(api.date(i.created, true))],
			["Due", i.due_date ? plain(api.date(i.due_date)) : null],
			["Period", i.period_start && i.period_end && i.period_end !== i.period_start ? plain(`${api.date(i.period_start)} to ${api.date(i.period_end)}`) : null],
			["Why", i.billing_reason ? plain(i.billing_reason.replace(/_/g, " ").replace(/^./, (x) => x.toUpperCase())) : null],
			["Amount due", plain(api.money(i.amount_due, i.currency))],
			["Paid", i.amount_paid ? plain(`${api.money(i.amount_paid, i.currency)}${i.status_transitions?.paid_at ? ` on ${api.date(i.status_transitions.paid_at)}` : ""}`) : null],
			["Left to pay", i.amount_remaining && i.status === "open" ? plain(api.money(i.amount_remaining, i.currency)) : null],
			["Attempts", i.attempt_count ? plain(`${i.attempt_count}${i.next_payment_attempt ? `, next ${api.date(i.next_payment_attempt, true)}` : ", no more planned"}`) : null],
			["Subscription", sub ? link(base, api.idOf(sub as api.Subscription)) : null],
			["Error", i.last_finalization_error?.message ? plain(i.last_finalization_error.message) : null],
		]),
		i.lines?.data.length ? sectionHead("Lines") : null,
		i.lines?.data.length
			? list(
					i.lines.data.map((l) => (
						<ui.box key={l.id} style={{ flexDirection: "row", gap: 10, alignItems: "baseline", padding: phone.on ? "10 14" : "s4 s5" }}>
							<ui.box style={{ flex: 1, minWidth: 0, gap: 2 }}>
								<ui.text style={{ whiteSpace: "normal" }}>{l.description ?? "Line"}</ui.text>
								{l.period && l.period.end !== l.period.start ? <ui.text style={faint}>{`${api.date(l.period.start)} to ${api.date(l.period.end)}`}</ui.text> : null}
							</ui.box>
							{l.quantity && l.quantity > 1 ? <ui.text style={faint}>{`${l.quantity}×`}</ui.text> : null}
							<ui.text style={{ fontWeight: 500, flexShrink: 0 }}>{api.money(l.amount, l.currency)}</ui.text>
						</ui.box>
					)),
				)
			: null,
		i.hosted_invoice_url || i.invoice_pdf ? (
			<ui.box style={{ flexDirection: "row", gap: 8, flexWrap: "wrap" }}>
				{i.hosted_invoice_url ? <ui.button size="sm" icon="external" href={i.hosted_invoice_url}>Invoice page</ui.button> : null}
				{i.invoice_pdf ? <ui.button size="sm" icon="download" href={i.invoice_pdf}>PDF</ui.button> : null}
			</ui.box>
		) : null,
	];
}

function chargeBody(c: api.Charge, r: any, base: string, pi?: api.PaymentIntent): Child {
	const bt = typeof c.balance_transaction === "object" ? c.balance_transaction : undefined;
	const refunds = c.refunds?.data ?? [];
	const disputes = (r.disputes ?? []) as api.Dispute[];
	const o = c.outcome;
	return [
		facts([
			["Customer", c.customer ? link(base, api.idOf(c.customer as api.Customer), api.customerLabel(c.customer as api.Customer, c.billing_details?.email ?? "")) : c.billing_details?.email ? plain(c.billing_details.email) : null],
			["Description", c.description ? plain(c.description) : null],
			["Paid with", c.payment_method_details?.card ? plain(`${api.cardText(c.payment_method_details.card)} · ${c.payment_method_details.card.exp_month}/${c.payment_method_details.card.exp_year}${c.payment_method_details.card.country ? ` · ${c.payment_method_details.card.country}` : ""}`) : c.payment_method_details?.type ? plain(c.payment_method_details.type) : null],
			["When", plain(api.date(c.created, true))],
			["Failed because", c.status === "failed" ? plain([c.failure_message, o?.seller_message].filter(Boolean).join(" ") || c.failure_code) : null],
			["Risk", o?.risk_level ? <ui.box style={{ flexDirection: "row", gap: 6, alignItems: "center" }}>{badge(o.risk_level === "highest" ? "red" : o.risk_level === "elevated" ? "amber" : "green", o.risk_level === "normal" ? "Normal" : o.risk_level === "elevated" ? "Elevated" : o.risk_level === "highest" ? "Highest" : o.risk_level)}{o.risk_score !== undefined ? <ui.text style={faint}>{`Score ${o.risk_score}`}</ui.text> : null}</ui.box> : null],
			["Fee", bt ? plain(`${api.money(bt.fee, bt.currency)} · ${api.money(bt.net, bt.currency)} net`) : null],
			["Refunded", c.amount_refunded ? plain(api.money(c.amount_refunded, c.currency)) : null],
			["Statement", c.calculated_statement_descriptor ? plain(c.calculated_statement_descriptor, true) : null],
			["Payment", pi ? null : c.payment_intent ? plain(c.payment_intent, true) : null],
			["Invoice", r.invoice ? link(base, r.invoice) : null],
			["Receipt", c.receipt_url ? <ui.link href={c.receipt_url}>Receipt</ui.link> : null],
			...metaRows({ ...(pi?.metadata ?? {}), ...(c.metadata ?? {}) }),
		]),
		refunds.length ? sectionHead("Refunds") : null,
		refunds.length ? list(refunds.map((x) => objRow({ key: x.id, icon: "money-refund", title: api.money(x.amount, x.currency), sub: [x.reason?.replace(/_/g, " "), api.date(x.created, true)].filter(Boolean).join(" · "), end: [badge(x.status === "succeeded" ? "green" : x.status === "failed" ? "red" : "amber", x.status)], label: x.id, onClick: () => ui.copy(x.id) }))) : null,
		disputes.length ? sectionHead("Disputes") : null,
		disputes.length ? list(disputes.map((d) => objRow({ key: d.id, icon: "gavel", title: d.reason.replace(/_/g, " "), amount: api.money(d.amount, d.currency), end: [badge(api.disputeStatus(d).tone, api.disputeStatus(d).label)], label: d.id, onClick: () => go(base, d.id) }))) : null,
	];
}

function payoutBody(p: api.Payout, r: any, base: string): Child {
	const txns = (r.txns ?? []) as api.BalanceTransaction[];
	return [
		facts([
			["Arrives", plain(api.date(p.arrival_date))],
			["Made", plain(api.date(p.created, true))],
			["How", plain(`${p.method === "instant" ? "Instant" : "Standard"}${p.automatic ? ", automatic" : ", by hand"}`)],
			["Statement", p.statement_descriptor ? plain(p.statement_descriptor, true) : null],
			["Failed because", p.failure_message ? plain(p.failure_message) : null],
		]),
		txns.length ? sectionHead(`In this payout${txns.length >= 50 ? " (the first 50)" : ""}`) : null,
		txns.length
			? list(
					txns.filter((t) => t.type !== "payout").map((t) => {
						const src = t.source as unknown;
						const id = typeof src === "string" ? src : (src as { id?: string } | null)?.id;
						return objRow({ key: t.id, icon: t.amount < 0 ? "money-refund" : "credit-card", title: t.description || t.type.replace(/_/g, " "), sub: `${api.date(t.created)} · ${api.money(t.fee, t.currency)} fee`, amount: api.money(t.net, t.currency), label: t.id, onClick: () => (id ? go(base, id) : ui.copy(t.id)) });
					}),
				)
			: null,
	];
}

function disputeBody(d: api.Dispute, base: string): Child {
	const ch = typeof d.charge === "object" ? d.charge : undefined;
	const due = d.evidence_details?.due_by;
	return [
		api.disputeOpen(d) ? (
			<ui.card padding="s5 s6" gap="s3" tone="red" style={{ backgroundColor: "redSoft" }}>
				<ui.text style={{ fontWeight: 500 }}>{due ? `Respond within ${api.until(due)}, by ${api.date(due, true)}` : "This dispute needs a response"}</ui.text>
				<ui.text style={{ fontSize: "small", color: "text2", whiteSpace: "normal" }}>Submit evidence in Stripe's dashboard, or accept it to lose the amount and close it. An agent can draft the evidence from your own records.</ui.text>
				<ui.box style={{ flexDirection: "row", gap: 8 }}>
					<ui.button size="sm" kind="dangerSolid" icon="external" href={api.dashboardUrl(mode(), d.id)}>Respond in Stripe</ui.button>
					<ui.button size="sm" icon="sparkle" onClick={() => askAgent("dispute", d)}>Draft with an agent</ui.button>
				</ui.box>
			</ui.card>
		) : null,
		facts([
			["Reason", plain(words(d.reason))],
			["Payment", link(base, api.idOf(d.charge), ch ? `${api.money(ch.amount, ch.currency)} · ${api.cardText(ch.payment_method_details?.card)}` : undefined)],
			["Customer", ch?.customer ? link(base, api.idOf(ch.customer as api.Customer), api.customerLabel(ch.customer as api.Customer, ch.billing_details?.email ?? "")) : ch?.billing_details?.email ? plain(ch.billing_details.email) : null],
			["Opened", plain(api.date(d.created, true))],
			["Evidence", plain(d.evidence_details?.submission_count ? `Submitted ${d.evidence_details.submission_count}×` : d.evidence_details?.has_evidence ? "Saved, not submitted" : "None yet")],
		]),
	];
}

function productBody(p: api.Product, r: any, base: string): Child {
	const prices = (r.prices ?? []) as api.Price[];
	return [
		facts([
			["Description", p.description ? plain(p.description) : null],
			["Made", plain(api.date(p.created, true))],
			...metaRows(p.metadata),
		]),
		prices.length ? sectionHead("Prices") : null,
		prices.length ? list(prices.map((x) => objRow({ key: x.id, icon: "tag", title: api.priceText(x), sub: [x.nickname, x.lookup_key ? `lookup ${x.lookup_key}` : "", x.id === api.idOf(p.default_price as api.Price) ? "Default" : ""].filter(Boolean).join(" · "), end: x.active ? [] : [badge("muted", "Archived")], label: x.id, onClick: () => go(base, x.id) }))) : null,
	];
}

function priceBody(p: api.Price, base: string): Child {
	return facts([
		["Product", link(base, api.idOf(p.product as api.Product), api.productName(p.product as api.Product))],
		["Price", plain(api.priceText(p))],
		["Nickname", p.nickname ? plain(p.nickname) : null],
		["Lookup key", p.lookup_key ? plain(p.lookup_key, true) : null],
		["Made", plain(api.date(p.created, true))],
		...metaRows(p.metadata),
	]);
}

function eventBody(e: api.StripeEvent, base: string, o: Opened): Child {
	const obj = e.data.object;
	const prev = e.data.previous_attributes;
	const threads = [...new Set(fwd.list.map((f) => f.thread))];
	return [
		facts([
			["Object", obj.id ? link(base, obj.id, `${obj.object ?? ""} ${obj.id}`.trim()) : null],
			["When", plain(api.date(e.created, true))],
			["API version", e.api_version ? plain(e.api_version, true) : null],
			["Request", e.request?.id ? plain(e.request.id, true) : plain("Stripe's own (no request)")],
			["Webhooks", plain(e.pending_webhooks ? `${e.pending_webhooks} not delivered yet` : "Delivered")],
		]),
		prev ? sectionHead("What changed") : null,
		prev ? jsonBox(`prev-${e.id}`, prev, 240) : null,
		!e.livemode && threads.length ? sectionHead("Send to a dev server") : null,
		!e.livemode && threads.length
			? list(
					fwd.list.map((f) =>
						objRow({
							key: f.id,
							icon: "outward-flow",
							title: f.url.replace(/^https?:\/\//, ""),
							sub: "Send this event again, signed as a new one",
							end: [<ui.button key="go" size="sm" disabled={!!o.busy} onClick={() => void sendAgain(e.id, f.thread, f.url, o)}>{o.busy === `send:${f.url}` ? "Sending…" : "Send"}</ui.button>],
							label: `Send to ${f.url}`,
							onClick: () => void sendAgain(e.id, f.thread, f.url, o),
						}),
					),
				)
			: null,
	];
}

async function sendAgain(id: string, thread: string, url: string, o: Opened) {
	o.busy = `send:${url}`;
	ui.update();
	try {
		const [r] = await replay(thread, id, url);
		ui.toast(r ? (r.delivery.status ? `Sent: ${url} answered ${r.delivery.status}.` : `Not delivered: ${r.delivery.error}`) : "Sent.");
	} catch (e) {
		ui.toast(e instanceof Error ? e.message : String(e));
	}
	o.busy = "";
	ui.update();
}

function sessionBody(s: api.CheckoutSession, base: string): Child {
	const items = ((s as unknown as { line_items?: { data: { id: string; description?: string; amount_total: number; currency: string; quantity?: number }[] } }).line_items?.data ?? []);
	return [
		facts([
			["Customer", s.customer ? link(base, api.idOf(s.customer as api.Customer), s.customer_details?.email || api.customerLabel(s.customer as api.Customer)) : s.customer_details?.email ? plain(s.customer_details.email) : null],
			["Kind", plain(s.mode === "subscription" ? "Subscription" : s.mode === "setup" ? "Setup" : "Payment")],
			["Paid", plain(s.payment_status.replace(/_/g, " "))],
			["Made", plain(api.date(s.created, true))],
			["Expires", s.status === "open" && s.expires_at ? plain(api.date(s.expires_at, true)) : null],
			["Subscription", s.subscription ? link(base, s.subscription) : null],
			["Payment", s.payment_intent ? link(base, s.payment_intent) : null],
			["Invoice", s.invoice ? link(base, s.invoice) : null],
			["Reference", s.client_reference_id ? plain(s.client_reference_id, true) : null],
			["Page", s.status === "open" && s.url ? <ui.link href={s.url}>Open the checkout page</ui.link> : null],
			...metaRows(s.metadata),
		]),
		items.length ? sectionHead("Items") : null,
		items.length ? list(items.map((l) => objRow({ key: l.id, icon: "tag", title: l.description ?? "Item", sub: l.quantity && l.quantity > 1 ? `${l.quantity}×` : "", amount: api.money(l.amount_total, l.currency), label: l.description ?? l.id }))) : null,
	];
}

function endpointBody(e: api.WebhookEndpoint): Child {
	return [
		facts([
			["URL", plain(e.url)],
			["API version", plain(e.api_version ?? "The account's")],
			["Made", plain(api.date(e.created, true))],
			["Description", e.description ? plain(e.description) : null],
		]),
		sectionHead(e.enabled_events.includes("*") ? "Every event" : `${e.enabled_events.length} events`),
		e.enabled_events.includes("*") ? null : list(e.enabled_events.map((t) => <ui.box key={t} style={{ padding: phone.on ? "10 14" : "s3 s5" }}><ui.text style={{ fontFamily: "mono", fontSize: 12 }}>{t}</ui.text></ui.box>)),
	];
}

// ---- The pane ----

const ICONS: Partial<{ [k in api.Kind]: IconName }> = { customer: "user", subscription: "subscription", invoice: "invoice", payment_intent: "credit-card", charge: "credit-card", payout: "bank-statement", dispute: "gavel", product: "tag", price: "tag", event: "bolt", checkout_session: "cart-shopping", webhook_endpoint: "webhook", refund: "money-refund" };

/** What an object's head says: its title, its state, and a line under. */
function headOf(kind: api.Kind, obj: any): { title: string; status?: { label: string; tone: api.Tone }; sub: string } {
	switch (kind) {
		case "customer":
			return { title: obj.name || obj.email || obj.id, sub: obj.name && obj.email ? obj.email : "", status: obj.delinquent ? { label: "Delinquent", tone: "red" } : undefined };
		case "subscription": {
			const it = obj.items.data[0];
			return { title: api.customerLabel(obj.customer), sub: it ? `${api.productName(it.price.product) || it.price.nickname || ""} · ${api.priceText(it.price, it.quantity ?? 1)}` : "", status: api.subStatus(obj.status, obj.cancel_at_period_end || !!obj.cancel_at) };
		}
		case "invoice":
			return { title: api.money(obj.total, obj.currency), sub: [obj.number, obj.customer_email].filter(Boolean).join(" · "), status: api.invoiceStatus(obj) };
		case "charge":
			return { title: api.money(obj.amount, obj.currency), sub: api.customerLabel(obj.customer, obj.billing_details?.email ?? ""), status: api.chargeStatus(obj) };
		case "payment_intent": {
			const ch = typeof obj.latest_charge === "object" ? obj.latest_charge : undefined;
			return { title: api.money(obj.amount, obj.currency), sub: api.customerLabel(obj.customer, ch?.billing_details?.email ?? ""), status: ch ? api.chargeStatus(ch) : { label: obj.status.replace(/_/g, " "), tone: obj.status === "succeeded" ? "green" : obj.status === "canceled" ? "muted" : "amber" } };
		}
		case "payout":
			return { title: api.money(obj.amount, obj.currency), sub: `Arrives ${api.date(obj.arrival_date)}`, status: api.payoutStatus(obj) };
		case "dispute":
			return { title: api.money(obj.amount, obj.currency), sub: `${words(obj.reason)} dispute`, status: api.disputeStatus(obj) };
		case "product":
			return { title: obj.name, sub: typeof obj.default_price === "object" && obj.default_price ? api.priceText(obj.default_price) : "", status: obj.active ? undefined : { label: "Archived", tone: "muted" } };
		case "price":
			return { title: api.priceText(obj), sub: api.productName(obj.product), status: obj.active ? undefined : { label: "Archived", tone: "muted" } };
		case "event":
			return { title: obj.type, sub: api.ago(obj.created), status: { label: api.eventText(obj.type), tone: api.eventTone(obj.type) } };
		case "checkout_session":
			return { title: obj.amount_total !== null && obj.amount_total !== undefined ? api.money(obj.amount_total, obj.currency) : "Checkout", sub: obj.customer_details?.email ?? "", status: api.sessionStatus(obj) };
		case "webhook_endpoint":
			return { title: obj.url.replace(/^https?:\/\//, ""), sub: "", status: { label: obj.status === "enabled" ? "Enabled" : "Disabled", tone: obj.status === "enabled" ? "green" : "muted" } };
		default:
			return { title: obj.id, sub: "" };
	}
}

function body(kind: api.Kind, obj: any, o: Opened, base: string): Child {
	const r = o.related as any;
	switch (kind) {
		case "customer":
			return customerBody(obj, r, base);
		case "subscription":
			return subscriptionBody(obj, r, base);
		case "invoice":
			return invoiceBody(obj, base);
		case "charge":
			return chargeBody(obj, r, base);
		case "payment_intent":
			return typeof obj.latest_charge === "object" && obj.latest_charge ? chargeBody(obj.latest_charge, r, base, obj) : facts([["Status", plain(obj.status.replace(/_/g, " "))], ["Made", plain(api.date(obj.created, true))], ["Error", obj.last_payment_error?.message ? plain(obj.last_payment_error.message) : null]]);
		case "payout":
			return payoutBody(obj, r, base);
		case "dispute":
			return disputeBody(obj, base);
		case "product":
			return productBody(obj, r, base);
		case "price":
			return priceBody(obj, base);
		case "event":
			return eventBody(obj, base, o);
		case "checkout_session":
			return sessionBody(obj, base);
		case "webhook_endpoint":
			return endpointBody(obj);
		default:
			return facts(Object.entries(obj).filter(([, v]) => v === null || typeof v !== "object").slice(0, 24).map(([k, v]) => [k, plain(v as string, k === "id")]));
	}
}

export function renderDetail(id: string, base: string): Child {
	const kind = api.kindOf(id);
	const close = <ui.iconButton key="close" icon="x" label="Close" onClick={() => ui.navTo(PAGE, base)} />;
	if (!kind)
		return (
			<ui.box style={{ flexGrow: 1 }}>
				<ui.box style={top}>
					<ui.spacer />
					<ui.iconButton icon="external" label="Open in Stripe" href={api.dashboardUrl(mode(), id)} />
					{close}
				</ui.box>
				{empty("search", "This page doesn't open these", `${id} opens in Stripe's dashboard.`, <ui.button size="sm" icon="external" href={api.dashboardUrl(mode(), id)}>Open in Stripe</ui.button>)}
			</ui.box>
		);
	const o = openedOf(id);
	void readObject(id);
	const obj = o.obj;
	const head = obj ? headOf(kind, obj) : undefined;
	const actions = obj ? actionsOf(obj) : [];
	const primary = actions.filter((a) => !a.danger).slice(0, 2);
	const rest = actions.filter((a) => !primary.includes(a));
	return (
		<ui.box style={{ flexGrow: 1, minHeight: 0 }}>
			<ui.box style={top}>
				{/* A phone's bar has what it is, and Back: here, its id. */}
				{phone.on ? null : <ui.icon icon={ICONS[kind] ?? "cube"} style={{ width: 15, height: 15, color: "text2", flexShrink: 0 }} />}
				{phone.on ? null : <ui.text style={{ ...faint, color: "text2", fontWeight: 500, flexShrink: 0 }}>{api.kindLabel[kind]}</ui.text>}
				{idChip(id)}
				<ui.spacer />
				{o.reading && obj ? <ui.spinner /> : null}
				<ui.iconButton icon="external" label="Open in Stripe" href={api.dashboardUrl(mode(), id)} />
				{obj ? (
					<ui.menu label="" icon="more" kind="ghost" tooltip="More">
						{rest.map((a) => <ui.item key={a.id} label={`${a.title}…`} danger={a.danger} disabled={!!o.busy} onClick={() => void act(id, a, o)} />)}
						<ui.item icon="sparkle" label="Ask an agent" detail="A new thread on it" onClick={() => askAgent(kind, obj)} />
						<ui.item icon="copy" label="Copy ID" onClick={() => { ui.copy(id); ui.toast(`Copied ${id}.`); }} />
						<ui.item icon="code" label={o.raw ? "Hide JSON" : "Show JSON"} onClick={() => { o.raw = !o.raw; ui.update(); }} />
						<ui.item icon="refresh" label="Read again" onClick={() => void readObject(id, true)} />
					</ui.menu>
				) : null}
				{phone.on ? null : close}
			</ui.box>
			<ui.divider />
			<ui.scroll style={{ flexGrow: 1, minHeight: 0 }}>
				<ui.box style={{ ...columnStyle(), maxWidth: 720, gap: 14, paddingTop: 16, paddingBottom: 28 }}>
					{o.err ? problem(o.err) : null}
					{!obj && o.reading ? <ui.card padding="s0">{skeleton([40, 25, 0, 70, 60, 80, 50])}</ui.card> : null}
					{!obj && !o.reading && !o.err ? loading() : null}
					{head ? (
						<ui.box style={{ gap: 4 }}>
							<ui.box style={{ flexDirection: "row", gap: 10, alignItems: "center", minWidth: 0, flexWrap: "wrap" }}>
								<ui.text selectable style={{ fontSize: kind === "event" ? 16 : 22, fontWeight: 600, letterSpacing: -0.3, fontFamily: kind === "event" ? "mono" : undefined, ...line }}>{head.title}</ui.text>
								{head.status ? badge(head.status.tone, head.status.label) : null}
								{obj.livemode === false && mode() === "live" ? badge("amber", "Test") : null}
							</ui.box>
							{head.sub ? <ui.text style={{ color: "text2", ...line }}>{head.sub}</ui.text> : null}
						</ui.box>
					) : null}
					{primary.length ? (
						<ui.box style={{ flexDirection: "row", gap: 8, flexWrap: "wrap" }}>
							{primary.map((a) => (
								<ui.button key={a.id} size="sm" kind="secondary" disabled={!!o.busy} onClick={() => void act(id, a, o)}>
									{o.busy === a.id ? "Working…" : mode() === "live" || a.danger ? `${a.title}…` : a.title}
								</ui.button>
							))}
						</ui.box>
					) : null}
					{obj ? body(kind, obj, o, base) : null}
					{obj && o.raw ? sectionHead("JSON") : null}
					{obj && o.raw ? jsonBox(`json-${id}`, obj) : null}
				</ui.box>
			</ui.scroll>
		</ui.box>
	);
}

