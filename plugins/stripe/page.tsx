// Stripe's page of the rail. Its sidebar has the views, as Stripe's
// dashboard does: Home (what needs you, the figures of a range and their
// charts, the balance and the latest payments), then Payments, Customers,
// Subscriptions, Invoices, the product catalog, Checkout, the balance and
// payouts, Disputes, and for developers the events and webhooks. An object
// opens beside the view (detail.tsx).
//
// The path is the view ("" for Home, "payments", "customers"…), then
// r/<id> for the object open: "customers/r/cus_123", or "r/pi_123" beside
// Home.
import { ui, type Child, type IconName, type RenderContext } from "swarm";
import * as api from "./stripe";
import * as m from "./metrics";
import { renderDetail } from "./detail";
import { fwd, isOurs, NEEDS_HTTP, ok, signingSecret } from "./forward";
import { settingsHref, setupCard } from "./settings";
import {
	accountName,
	conn,
	filterOf,
	findCustomers,
	foundHere,
	here,
	keys,
	knowProducts,
	listOf,
	looking,
	mode,
	navItems,
	overviewOf,
	PAGE,
	readAttention,
	readBalance,
	readList,
	readOverview,
	setFilter,
	setMode,
	syncNav,
	type Attention,
	type Overview,
} from "./store";
import { badge, chart, columnStyle, empty, faint, idChip, kpis, line, list, loading, more, objRow, pair, phone, problem, refresh, searchField, sectionHead, setPhone, shares, skeleton, chips, tabs, testMark } from "./view";

type View = "home" | "payments" | "customers" | "subscriptions" | "invoices" | "products" | "checkout" | "balance" | "disputes" | "events" | "webhooks";
const VIEWS: View[] = ["payments", "customers", "subscriptions", "invoices", "products", "checkout", "balance", "disputes", "events", "webhooks"];

export function parsePath(path: string): { view: View; base: string; open: string; mode?: api.Mode } {
	// A link that names its mode (a live notification's): live/r/dp_123.
	const named = /^(live|test)(?:\/|$)/.exec(path);
	if (named) path = path.slice(named[0].length);
	const mm = /^(.*?)(?:^|\/)r\/([^/]+)$/.exec(path);
	const base = mm ? mm[1]! : path;
	const open = mm ? decodeURIComponent(mm[2]!) : "";
	const first = base.split("/").filter(Boolean)[0] ?? "";
	const view = (VIEWS as string[]).includes(first) ? (first as View) : "home";
	return { view, base: view === "home" ? "" : view, open, mode: named ? (named[1] as api.Mode) : undefined };
}

const join = (base: string, open: string) => (open ? (base ? `${base}/r/${open}` : `r/${open}`) : base);
/** Opens an object beside the view; on a phone, as a page of its own, titled by what it is. */
export const openIn = (base: string, id: string) => ui.navTo(PAGE, join(base, id), id && api.kindOf(id) ? { title: api.kindLabel[api.kindOf(id)!] } : undefined);

/** Opens a view of Home's, a page over it on a phone, which Back returns from (a view's path is one of the sidebar's rows'). */
const goTo = (view: Exclude<View, "home">) => ui.navTo(PAGE, view, { title: TITLES[view] });

const TITLES: { [v in View]: string } = {
	home: "Home",
	payments: "Payments",
	customers: "Customers",
	subscriptions: "Subscriptions",
	invoices: "Invoices",
	products: "Product catalog",
	checkout: "Checkout sessions",
	balance: "Balance & payouts",
	disputes: "Disputes",
	events: "Events",
	webhooks: "Webhooks",
};

// ---- The bar ----

/** Test or live, switched where both keys are there. */
function modeSwitch(): Child {
	const k = keys();
	if (!k.test || !k.live) return null;
	return <ui.segmented key="mode" label="Mode" value={mode()} options={[{ value: "test", label: "Test" }, { value: "live", label: "Live" }]} onChange={(v) => setMode(v as api.Mode)} style={{ flexShrink: 0 }} />;
}

function readAll(view: View, force = true) {
	if (view === "home") {
		void readOverview(looking.range, force);
		void readAttention(force);
		void readBalance(force);
	} else if (view === "balance") {
		void readBalance(force);
		void readList("payouts", { force });
	} else void readList(view, { force });
}

const busy = (view: View) => (view === "home" ? !!overviewOf(looking.range).reading || here().attention.reading : view === "balance" ? here().balance.reading || listOf("payouts").reading : listOf(view).reading);

function titleBar(view: View): Child {
	const c = conn();
	return (
		<ui.box style={{ flex: 1, minWidth: 0, height: "100%", flexDirection: "row", gap: 6, alignItems: "center", paddingLeft: 16, paddingRight: 16 }}>
			<ui.text style={{ fontSize: 14, fontWeight: 600, ...line }}>{view === "home" ? accountName() : TITLES[view]}</ui.text>
			{/* Test mode says so beside the title, on every view, as Stripe's dashboard marks it. */}
			{c && mode() === "test" ? <ui.box style={{ marginLeft: 4, flexShrink: 0 }}>{testMark()}</ui.box> : null}
			<ui.spacer />
			{c ? modeSwitch() : null}
			{c ? refresh(busy(view), () => readAll(view)) : null}
			{c ? <ui.iconButton icon="external" label="Open Stripe's dashboard" href={api.dashboardUrl(mode())} /> : null}
			<ui.iconButton icon="settings" label="Stripe settings" href={settingsHref} />
		</ui.box>
	);
}

/**
 * A phone's head, at the end of its bar: one button, as wide as the drawer's
 * button or Back across from it, so the bar's centred title has the width
 * between them. Test or live, Refresh and the rest are in its menu; test
 * mode says so in a band over the page (testBand).
 */
function phoneHead(view: View): Child {
	const c = conn();
	const k = keys();
	return (
		<ui.menu label="" icon="more" kind="ghost" tooltip="More">
			{c && k.test && k.live ? <ui.item label="Test mode" checked={mode() === "test"} onClick={() => setMode("test")} /> : null}
			{c && k.test && k.live ? <ui.item label="Live mode" checked={mode() === "live"} onClick={() => setMode("live")} /> : null}
			{c ? <ui.item icon="refresh" label="Refresh" onClick={() => readAll(view)} /> : null}
			{c ? <ui.item icon="external" label="Open Stripe's dashboard" href={api.dashboardUrl(mode())} /> : null}
			<ui.item icon="settings" label="Stripe settings" href={settingsHref} />
		</ui.menu>
	);
}

/** Test mode's band, over a phone's page, as Stripe's app marks it: the bar has no room for it beside the title. */
const testBand = (): Child => (
	<ui.box key="test-band" style={{ flexDirection: "row", flexShrink: 0, alignItems: "center", justifyContent: "center", gap: 6, height: 26, backgroundColor: "color-mix(in srgb, amber 16%, transparent)" }}>
		<ui.icon icon="flask" style={{ width: 13, height: 13, color: "amber", flexShrink: 0 }} />
		<ui.text style={{ fontSize: "small", fontWeight: 500, color: "amber" }}>Test mode</ui.text>
	</ui.box>
);

// ---- Home ----

function attentionRows(a: Attention, base: string): Child[] {
	const rows: Child[] = [];
	const row = (key: string, icon: IconName, tone: "red" | "amber", title: string, sub: string, go: () => unknown) =>
		objRow({ key, icon, iconTone: tone, title, sub, label: title, onClick: go, end: [<ui.icon key="chev" icon="chevron-right" style={{ width: 14, height: 14, color: "text3", flexShrink: 0 }} />] });
	for (const d of a.disputes.slice(0, 3)) {
		const due = d.evidence_details?.due_by;
		rows.push(row(d.id, "gavel", "red", `Dispute of ${api.money(d.amount, d.currency)} needs a response`, `${d.reason.replace(/_/g, " ")}${due ? ` · respond within ${api.until(due)}` : ""}`, () => openIn(base, d.id)));
	}
	if (a.disputes.length > 3) rows.push(row("more-disputes", "gavel", "red", `${a.disputes.length - 3} more disputes need a response`, "", () => goTo("disputes")));
	if (a.pastDue.length)
		rows.push(
			row("pastdue", "subscription", "red", `${a.pastDue.length} subscription${a.pastDue.length === 1 ? "" : "s"} past due`, a.pastDue.slice(0, 3).map((s) => api.customerLabel(s.customer)).join(", ") + (a.pastDue.length > 3 ? "…" : ""), () => {
				setFilter("subscriptions", "past_due");
				goTo("subscriptions");
			}),
		);
	if (a.overdue.length)
		rows.push(
			row("overdue", "invoice", "amber", `${a.overdue.length} invoice${a.overdue.length === 1 ? "" : "s"} unpaid`, `${api.money(a.overdue.reduce((s, i) => s + i.amount_remaining, 0), a.overdue[0]!.currency)} owed`, () => {
				setFilter("invoices", "open");
				goTo("invoices");
			}),
		);
	for (const p of a.payouts) rows.push(row(p.id, "bank-statement", "red", `Payout of ${api.money(p.amount, p.currency)} failed`, p.failure_message ?? api.date(p.created), () => openIn(base, p.id)));
	for (const e of a.endpoints) rows.push(row(e.id, "webhook", "amber", "Webhook endpoint disabled", e.url, () => openIn("webhooks", e.id)));
	return rows;
}

const pctText = (f: number | undefined) => (f === undefined ? "—" : f === 0 || f === 1 ? `${f * 100}%` : `${(f * 100).toFixed(f > 0.995 || f < 0.1 ? 1 : 0)}%`);

function figures(o: Overview, base: string, open: string): Child {
	const v = o.volume;
	const p = o.payments;
	const r = o.recurring;
	const cur = v.currency;
	const short = (x: number) => api.money(x, cur, { short: true });
	const labels = o.buckets.map((b) => b.label);
	const rangeWord = m.RANGES.find((x) => x.value === o.range)!.label.toLowerCase();
	const mrrChange = m.change(r.mrr, r.mrrBefore);
	return (
		<ui.box style={{ gap: phone.on ? 12 : 16 }}>
			{kpis([
				{ label: "Gross volume", value: api.money(v.total.gross, cur, { short: true }), change: m.changeText(m.change(v.total.gross, v.prev.gross)), sub: `${api.count(p.total.succeeded)} payment${p.total.succeeded === 1 ? "" : "s"}`, spark: v.gross, sparkKind: "bars", sparkColor: "accent", tooltip: `Money taken in the last ${rangeWord}, before refunds and fees; the change is against the ${rangeWord} before.` },
				{ label: "Net volume", value: api.money(v.total.net, cur, { short: true }), change: m.changeText(m.change(v.total.net, v.prev.net)), sub: [`${api.money(v.total.fees, cur, { short: true })} fees`, v.total.disputes ? `${api.money(v.total.disputes, cur, { short: true })} disputed` : "", v.total.refunds || !v.total.disputes ? `${api.money(v.total.refunds, cur, { short: true })} refunded` : ""].filter(Boolean).join(" · "), spark: v.net, sparkKind: "bars", sparkColor: "green", tooltip: "Gross volume less refunds, disputes and Stripe's fees: what's left for you." },
				{ label: "MRR", value: api.money(Math.round(r.mrr), r.currency, { short: true }), change: m.changeText(mrrChange), sub: `${api.money(Math.round(r.mrr * 12), r.currency, { short: true })} a year · ${api.money(Math.round(r.arpu), r.currency, { short: true })} each`, spark: r.mrrSeries, sparkColor: "violet", tooltip: "Monthly recurring revenue: what the subscriptions paying now bring a month, yearly ones as a twelfth, discounts off. The change and the line are at today's prices.", onClick: () => goTo("subscriptions") },
				{ label: "Subscribers", value: api.count(r.active + r.pastDue), change: m.changeText(m.change(r.series[r.series.length - 1] ?? 0, r.atStart)), sub: [r.trialing ? `${r.trialing} trialing` : "", r.pastDue ? `${r.pastDue} past due` : "", r.cancelling ? `${r.cancelling} cancelling` : ""].filter(Boolean).join(" · ") || `${r.started} new · ${r.ended} ended`, spark: r.series, sparkColor: "accent", onClick: () => goTo("subscriptions") },
				{ label: "New customers", value: api.count(o.customers.total), change: m.changeText(m.change(o.customers.total, o.customers.prev)), sub: `in the last ${rangeWord}`, spark: o.customers.series, sparkKind: "bars", sparkColor: "accent", onClick: () => goTo("customers") },
				{ label: "Payment success", value: pctText(p.rate), sub: p.total.failed ? `${api.count(p.total.failed)} failed${p.reasons[0] ? ` · mostly ${p.reasons[0].reason.toLowerCase()}` : ""}` : p.rate === undefined ? "No payments tried" : "None failed", share: p.rate ?? 0, shareTone: p.rate !== undefined && p.rate < 0.8 ? "red" : p.rate !== undefined && p.rate < 0.95 ? "amber" : "green", tone: p.rate !== undefined && p.rate < 0.8 ? "red" : p.rate !== undefined && p.rate < 0.95 ? "amber" : undefined, onClick: () => goTo("payments") },
			])}
			{chart("volume", {
				title: "Gross volume",
				value: api.money(v.total.gross, cur),
				change: m.changeText(m.change(v.total.gross, v.prev.gross)),
				sub: v.others.length ? `In ${cur.toUpperCase()}; there's money in ${v.others.map((x) => x.toUpperCase()).join(", ")} too.` : undefined,
				labels,
				kind: "bars",
				// Each bar is the day's gross: what's left of it for you, and what fees, refunds and disputes took.
				series: [
					{ name: "Net", values: v.net.map((x, i) => Math.max(0, Math.min(x, v.gross[i] ?? 0))), color: "accent", format: short },
					{ name: "Fees, refunds and disputes", values: v.gross.map((g, i) => Math.max(0, g - Math.max(0, v.net[i] ?? 0))), color: "color-mix(in srgb, accent 35%, transparent)", format: short },
				],
			})}
			{pair(
				chart("payments", {
					title: "Payments",
					value: api.count(p.total.succeeded + p.total.failed),
					sub: p.rate === undefined ? "None in this range" : `${pctText(p.rate)} succeeded`,
					labels,
					kind: "bars",
					whole: true,
					height: phone.on ? 100 : 120,
					series: [
						{ name: "Succeeded", values: p.succeeded, color: "green", format: (x) => api.count(x) },
						{ name: "Failed", values: p.failed, color: "red", format: (x) => api.count(x) },
					],
				}),
				chart("subscribers", {
					title: "Subscribers",
					value: api.count(r.series[r.series.length - 1] ?? 0),
					change: m.changeText(m.change(r.series[r.series.length - 1] ?? 0, r.atStart)),
					sub: r.churn !== undefined ? `${pctText(r.churn)} churned this ${o.range === "12m" ? "year" : "range"}` : undefined,
					labels,
					kind: "area",
					whole: true,
					height: phone.on ? 100 : 120,
					series: [{ name: "Subscribers", values: r.series, color: "violet", format: (x) => api.count(Math.round(x)) }],
				}),
			)}
			{r.plans.length || p.reasons.length || r.trialsEnded
				? pair(
						r.plans.length
							? shares("plans", "MRR by plan", r.plans.slice(0, 6).map((pl) => ({ key: pl.key, name: pl.name, value: api.money(Math.round(pl.mrr), r.currency, { short: true }), amount: pl.mrr, sub: `${api.count(pl.subscribers)} subscriber${pl.subscribers === 1 ? "" : "s"}${pl.price ? ` · ${pl.price}` : ""}`, color: "violet" as const })))
							: null,
						<ui.box style={{ gap: 12 }}>
							{r.trialsEnded
								? shares(
										"trials",
										"Trials",
										[{ key: "conv", name: "Converted to paying", value: `${r.converted} of ${r.trialsEnded}`, amount: r.converted / r.trialsEnded, sub: `${pctText(r.converted / r.trialsEnded)} of the trials that ended in the last ${rangeWord}${r.paused ? `; ${r.paused} paused without a card` : ""}`, color: "green" as const }],
										{ whole: true },
									)
								: null}
							{p.reasons.length ? shares("reasons", "Why payments failed", p.reasons.slice(0, 5).map((x) => ({ key: x.reason, name: x.reason, value: api.count(x.count), amount: x.count, color: "red" as const }))) : null}
						</ui.box>,
					)
				: null}
			{o.truncated.length ? <ui.text style={{ ...faint, whiteSpace: "normal" }}>{`The figures are of ${o.truncated.join(", ")}: there's more than the dashboard reads.`}</ui.text> : null}
			{recentPayments(o.recent, base, open)}
		</ui.box>
	);
}

function balanceCard(): Child {
	const b = here().balance.value;
	const a = here().attention.value;
	if (!b) return null;
	const next = a?.nextPayouts[0];
	const avail = b.available.filter((x) => x.amount || b.available.length === 1);
	return kpis(
		[
		...avail.slice(0, 2).map((x) => ({ label: `Available${avail.length > 1 ? ` (${x.currency.toUpperCase()})` : ""}`, value: api.money(x.amount, x.currency), sub: "To pay out", onClick: () => goTo("balance") })),
		...b.pending.filter((x) => x.amount || b.pending.length === 1).slice(0, 1).map((x) => ({ label: "Pending", value: api.money(x.amount, x.currency), sub: "On its way", onClick: () => goTo("balance") })),
		next ? { label: "Next payout", value: api.money(next.amount, next.currency), sub: `Arrives ${api.date(next.arrival_date)}`, onClick: () => ui.navTo(PAGE, `balance/r/${next.id}`) } : { label: "Next payout", value: "—", sub: "None scheduled" },
		],
		// Three figures, one row, on a phone too.
		{ plain: true, per: 3 },
	);
}

function recentPayments(charges: api.Charge[], base: string, open: string): Child {
	if (!charges.length) return null;
	return (
		<ui.box style={{ gap: 6 }}>
			{sectionHead("Latest payments", <ui.button key="all" kind="ghost" size="sm" onClick={() => goTo("payments")}>View all</ui.button>)}
			{list(charges.map((c) => chargeRow(c, base, open)))}
		</ui.box>
	);
}

/**
 * A phone's way to the other views, which a desktop's sidebar lists: a row
 * each, as a phone's settings are. Only on a Swarm before UI format 46,
 * whose phone drawer lists the places alone: from 45 it has the sidebar.
 */
function browse(): Child {
	return (
		<ui.box style={{ gap: 6 }}>
			{sectionHead("Browse")}
			{list(
				navItems()
					.filter((it) => it.id !== "home")
					.map((it) =>
						objRow({
							key: it.id,
							icon: it.icon,
							title: it.title,
							label: it.title,
							onClick: () => ui.navTo(PAGE, it.path, { title: it.title }),
							end: [...(it.badge ? [<ui.text key="b" style={{ ...faint, color: "red" }}>{it.badge}</ui.text>] : []), <ui.icon key="c" icon="chevron-right" style={{ width: 14, height: 14, color: "text3", flexShrink: 0 }} />],
						}),
					),
			)}
		</ui.box>
	);
}

/** The range the figures are of: 7 days to 12 months. */
const range = (): Child =>
	tabs("range", "Range", looking.range, m.RANGES, (v) => {
		looking.range = v as m.Range;
		void readOverview(looking.range);
		ui.update();
	}, { fill: phone.on });

function home(base: string, open: string): Child {
	const o = overviewOf(looking.range);
	const a = here().attention.value;
	const att = a ? attentionRows(a, base) : [];
	return (
		<ui.box style={{ gap: phone.on ? 16 : 20 }}>
			{att.length ? (
				<ui.box style={{ gap: 6 }}>
					{sectionHead("Needs you")}
					{list(att)}
				</ui.box>
			) : null}
			{here().balance.value ? (
				<ui.box style={{ gap: 6 }}>
					{sectionHead("Balance")}
					{balanceCard()}
				</ui.box>
			) : null}
			<ui.box style={{ gap: phone.on ? 10 : 6, marginBottom: phone.on ? -4 : -8 }}>
				{phone.on ? sectionHead("Overview") : sectionHead("Overview", <ui.text key="vs" style={{ ...faint, marginRight: 8 }}>{`against the ${m.RANGES.find((x) => x.value === looking.range)!.label} before`}</ui.text>, range())}
				{phone.on ? range() : null}
			</ui.box>
			{o.err && !o.value ? problem(o.err) : null}
			{o.value ? figures(o.value, base, open) : o.err ? null : homeBones()}
			{o.value && o.err ? problem(o.err) : null}
			{phone.on && ui.format < 46 ? browse() : null}
		</ui.box>
	);
}

function homeBones(): Child {
	return (
		<ui.box style={{ gap: 12 }}>
			{kpis(["Gross volume", "Net volume", "MRR", "Subscribers", "New customers", "Payment success"].map((label) => ({ label, value: "…" })))}
			<ui.card padding="s0">{skeleton([30, 0, 90, 70, 80, 60])}</ui.card>
		</ui.box>
	);
}

// ---- Rows ----

function chargeRow(c: api.Charge, base: string, open: string): Child {
	const s = api.chargeStatus(c);
	const who = api.customerLabel(c.customer as api.Customer | null, c.billing_details?.name || c.billing_details?.email || c.receipt_email || "");
	return objRow({
		key: c.id,
		icon: c.status === "failed" ? "alert-circle" : c.refunded ? "money-refund" : "credit-card",
		iconTone: c.status === "failed" ? "red" : "text2",
		title: who || c.description || c.id,
		sub: [c.status === "failed" ? m.failReason(c) : c.description, api.cardText(c.payment_method_details?.card), api.date(c.created, true)].filter(Boolean).join(" · "),
		amount: api.money(c.amount, c.currency),
		end: [badge(s.tone, s.label)],
		checked: open === c.id,
		label: `${api.money(c.amount, c.currency)} from ${who || "a customer"}, ${s.label}`,
		onClick: () => openIn(base, open === c.id ? "" : c.id),
	});
}

function customerRow(c: api.Customer, base: string, open: string): Child {
	return objRow({
		key: c.id,
		icon: "user",
		title: c.name || c.email || c.id,
		sub: [c.name ? c.email : "", `Since ${api.date(c.created)}`, c.delinquent ? "Delinquent" : ""].filter(Boolean).join(" · "),
		end: c.delinquent ? [badge("red", "Delinquent")] : c.test_clock ? [badge("muted", "Test clock")] : [],
		checked: open === c.id,
		label: c.name || c.email || c.id,
		onClick: () => openIn(base, open === c.id ? "" : c.id),
	});
}

function subRow(s: api.Subscription, base: string, open: string): Child {
	const st = api.subStatus(s.status, s.cancel_at_period_end || !!s.cancel_at);
	const it = s.items.data[0];
	const what = it ? `${api.productName(it.price.product) || it.price.nickname || ""}${it ? ` ${api.priceText(it.price, it.quantity ?? 1)}` : ""}`.trim() : "";
	return objRow({
		key: s.id,
		icon: "subscription",
		title: api.customerLabel(s.customer),
		sub: [what, api.subWhen(s)].filter(Boolean).join(" · "),
		end: [badge(st.tone, st.label)],
		checked: open === s.id,
		label: `${api.customerLabel(s.customer)}, ${st.label}`,
		onClick: () => openIn(base, open === s.id ? "" : s.id),
	});
}

export function invoiceRow(i: api.Invoice, base: string, open: string): Child {
	const st = api.invoiceStatus(i);
	return objRow({
		key: i.id,
		icon: "invoice",
		title: i.customer_name || i.customer_email || api.customerLabel(i.customer as api.Customer | null) || i.id,
		sub: [i.number, i.status === "open" && i.due_date ? `Due ${api.date(i.due_date)}` : api.date(i.created), i.billing_reason === "subscription_cycle" ? "Renewal" : i.billing_reason === "subscription_create" ? "First invoice" : ""].filter(Boolean).join(" · "),
		amount: api.money(i.total, i.currency),
		end: [badge(st.tone, st.label)],
		checked: open === i.id,
		label: `Invoice ${i.number ?? i.id}, ${api.money(i.total, i.currency)}, ${st.label}`,
		onClick: () => openIn(base, open === i.id ? "" : i.id),
	});
}

function productRow(p: api.Product, base: string, open: string): Child {
	const price = typeof p.default_price === "object" && p.default_price ? api.priceText(p.default_price) : "";
	return objRow({
		key: p.id,
		icon: "tag",
		title: p.name,
		sub: [price, p.description].filter(Boolean).join(" · "),
		end: p.active ? [] : [badge("muted", "Archived")],
		checked: open === p.id,
		label: p.name,
		onClick: () => openIn(base, open === p.id ? "" : p.id),
	});
}

function sessionRow(s: api.CheckoutSession, base: string, open: string): Child {
	const st = api.sessionStatus(s);
	return objRow({
		key: s.id,
		icon: "cart-shopping",
		title: s.customer_details?.email || s.customer_email || s.customer_details?.name || api.customerLabel(s.customer as api.Customer | null) || "No email yet",
		sub: [s.mode === "subscription" ? "Subscription" : s.mode === "setup" ? "Setup" : "Payment", api.date(s.created, true)].join(" · "),
		amount: s.amount_total !== null && s.amount_total !== undefined ? api.money(s.amount_total, s.currency) : undefined,
		end: [badge(st.tone, st.label)],
		checked: open === s.id,
		label: `Checkout session, ${st.label}`,
		onClick: () => openIn(base, open === s.id ? "" : s.id),
	});
}

function payoutRow(p: api.Payout, base: string, open: string): Child {
	const st = api.payoutStatus(p);
	return objRow({
		key: p.id,
		icon: "bank-statement",
		title: api.money(p.amount, p.currency),
		sub: [p.status === "paid" ? `Arrived ${api.date(p.arrival_date)}` : `Arrives ${api.date(p.arrival_date)}`, p.method === "instant" ? "Instant" : "", p.failure_message].filter(Boolean).join(" · "),
		end: [badge(st.tone, st.label)],
		checked: open === p.id,
		label: `Payout of ${api.money(p.amount, p.currency)}, ${st.label}`,
		onClick: () => openIn(base, open === p.id ? "" : p.id),
	});
}

function disputeRow(d: api.Dispute, base: string, open: string): Child {
	const st = api.disputeStatus(d);
	const due = d.evidence_details?.due_by;
	return objRow({
		key: d.id,
		icon: "gavel",
		iconTone: api.disputeOpen(d) ? "red" : "text2",
		title: d.reason.replace(/_/g, " ").replace(/^./, (x) => x.toUpperCase()),
		sub: [api.date(d.created), api.disputeOpen(d) && due ? `Respond within ${api.until(due)}` : ""].filter(Boolean).join(" · "),
		amount: api.money(d.amount, d.currency),
		end: [badge(st.tone, st.label)],
		checked: open === d.id,
		label: `Dispute of ${api.money(d.amount, d.currency)}, ${st.label}`,
		onClick: () => openIn(base, open === d.id ? "" : d.id),
	});
}

function eventRow(e: api.StripeEvent, base: string, open: string): Child {
	const obj = e.data.object;
	const tone = api.eventTone(e.type);
	return objRow({
		key: e.id,
		icon: tone === "red" ? "alert-circle" : tone === "green" ? "check-circle" : "bolt",
		iconTone: tone === "muted" ? "text3" : tone,
		title: <ui.text style={{ fontFamily: "mono", fontSize: 12.5, ...line }}>{e.type}</ui.text>,
		sub: [obj.id, api.date(e.created, true), e.pending_webhooks ? `${e.pending_webhooks} webhook${e.pending_webhooks === 1 ? "" : "s"} pending` : ""].filter(Boolean).join(" · "),
		checked: open === e.id,
		label: `${api.eventText(e.type)}, ${api.ago(e.created)}`,
		onClick: () => openIn(base, open === e.id ? "" : e.id),
	});
}

function endpointRow(e: api.WebhookEndpoint, base: string, open: string): Child {
	return objRow({
		key: e.id,
		icon: "webhook",
		title: e.url.replace(/^https?:\/\//, ""),
		sub: [e.enabled_events.includes("*") ? "Every event" : `${e.enabled_events.length} event${e.enabled_events.length === 1 ? "" : "s"}`, e.api_version ?? "", e.description ?? ""].filter(Boolean).join(" · "),
		end: [badge(e.status === "enabled" ? "green" : "muted", e.status === "enabled" ? "Enabled" : "Disabled")],
		checked: open === e.id,
		label: e.url,
		onClick: () => openIn(base, open === e.id ? "" : e.id),
	});
}

// ---- The lists ----

const FILTERS: { [v: string]: { value: string; label: string }[] } = {
	payments: [
		{ value: "", label: "All" },
		{ value: "succeeded", label: "Succeeded" },
		{ value: "refunded", label: "Refunded" },
		{ value: "disputed", label: "Disputed" },
		{ value: "failed", label: "Failed" },
	],
	subscriptions: [
		{ value: "", label: "All" },
		{ value: "active", label: "Active" },
		{ value: "trialing", label: "Trialing" },
		{ value: "past_due", label: "Past due" },
		{ value: "paused", label: "Paused" },
		{ value: "canceled", label: "Canceled" },
	],
	invoices: [
		{ value: "", label: "All" },
		{ value: "draft", label: "Draft" },
		{ value: "open", label: "Open" },
		{ value: "paid", label: "Paid" },
		{ value: "uncollectible", label: "Uncollectible" },
		{ value: "void", label: "Void" },
	],
	products: [
		{ value: "active", label: "Active" },
		{ value: "archived", label: "Archived" },
		{ value: "", label: "All" },
	],
	checkout: [
		{ value: "", label: "All" },
		{ value: "open", label: "Open" },
		{ value: "complete", label: "Complete" },
		{ value: "expired", label: "Expired" },
	],
};

/** Payments' filters are the page's own, over what's read: Stripe's list of charges filters none of them. */
const paymentShown = (c: api.Charge, f: string) => !f || (f === "succeeded" ? c.status === "succeeded" && !c.refunded && !c.disputed : f === "refunded" ? c.amount_refunded > 0 : f === "disputed" ? c.disputed : c.status === "failed");

/** Whether a row has the search's text: in its id, names, email, description or amount. */
function hasText(o: any, q: string): boolean {
	if (!q) return true;
	const parts = [o.id, o.name, o.email, o.description, o.number, o.customer_email, o.customer_name, o.type, o.url, o.reason, o.billing_details?.email, o.billing_details?.name, o.customer?.email, o.customer?.name, o.customer_details?.email, o.data?.object?.id, typeof o.amount === "number" ? api.money(o.amount, o.currency) : "", typeof o.total === "number" ? api.money(o.total, o.currency) : ""];
	return parts.some((p) => typeof p === "string" && p.toLowerCase().includes(q));
}

/** A list's filters: tabs over it on a desktop, a strip of chips under its search on a phone. */
function filterTabs(view: View): Child {
	const filters = FILTERS[view];
	if (!filters) return null;
	const set = (v: string) => setFilter(view, v);
	return phone.on ? chips(`${view}-filter`, "Show", filterOf(view), filters, set) : tabs(`${view}-filter`, "Show", filterOf(view), filters, set);
}

/** A view's search: each its own, and each window's (looking), kept while Swarm runs. */
const searchOf = (view: View) => looking.searches[view] ?? "";

function listView(view: View, base: string, open: string): Child {
	// Balance's list is its payouts.
	const name = view === "balance" ? "payouts" : view;
	const s = listOf(name);
	const typed = searchOf(view);
	const q = typed.trim().toLowerCase();
	let items = (s.value ?? []) as any[];
	if (view === "payments") items = items.filter((c) => paymentShown(c, filterOf(view)));
	if (view === "webhooks") items = items.filter((e) => !isOurs(e));
	// An id searched for opens.
	const looksLikeId = api.kindOf(typed.trim());
	items = items.filter((o) => hasText(o, q));
	let found: Child = null;
	if (view === "customers" && q) {
		const f = foundHere();
		void findCustomers(typed);
		const extra = (f.value ?? []).filter((c) => !items.some((x) => x.id === c.id));
		items = [...items, ...extra];
		if (f.reading) found = loading("Searching Stripe…");
		else if (f.err) found = problem(f.err);
	}
	const row = (o: any) =>
		view === "payments" ? chargeRow(o, base, open) : view === "customers" ? customerRow(o, base, open) : view === "subscriptions" ? subRow(o, base, open) : view === "invoices" ? invoiceRow(o, base, open) : view === "products" ? productRow(o, base, open) : view === "checkout" ? sessionRow(o, base, open) : view === "disputes" ? disputeRow(o, base, open) : view === "events" ? eventRow(o, base, open) : view === "webhooks" ? endpointRow(o, base, open) : payoutRow(o, base, open);
	const noun = view === "balance" ? "payouts" : TITLES[view].toLowerCase();
	return (
		<ui.box style={{ gap: 12 }}>
			{phone.on ? null : filterTabs(view)}
			{view === "events" ? eventFilter() : null}
			{view === "webhooks" ? forwarding() : null}
			{view === "webhooks" ? sectionHead("Your endpoints") : null}
			{looksLikeId && !items.some((o) => o.id === typed.trim()) ? (
				objRow({ key: "open-id", icon: "search", title: `Open ${typed.trim()}`, sub: api.kindLabel[looksLikeId], label: `Open ${typed.trim()}`, onClick: () => openIn(base, typed.trim()) })
			) : null}
			{s.err ? problem(s.err) : null}
			{!s.value && s.reading ? <ui.card padding="s0">{skeleton([60, 40, 0, 70, 50, 0, 55, 35])}</ui.card> : null}
			{s.value && !items.length && !found
				? empty(view === "webhooks" ? "webhook" : "search", q ? `Nothing matches ${typed.trim()}` : `No ${noun}${filterOf(view) ? ` ${FILTERS[view]?.find((f) => f.value === filterOf(view))?.label.toLowerCase() ?? ""}` : ""} in ${mode()} mode`, q ? (s.more ? "Only what's loaded is searched: load more, or search by id." : "") : view === "webhooks" ? "Add an endpoint in Stripe's dashboard; forwarding to a thread's dev server is above." : "")
				: null}
			{items.length ? list(items.map(row)) : null}
			{found}
			{s.more ? more(s.reading, () => void readList(name, { more: true })) : null}
		</ui.box>
	);
}

/** The events' type filter: a type, or a kind of them (invoice.*). */
function eventFilter(): Child {
	const filter = filterOf("events");
	const common = ["", "checkout.session.*", "customer.subscription.*", "invoice.*", "payment_intent.*", "charge.*", "customer.*"];
	return (
		<ui.box style={{ flexDirection: "row", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
			<ui.select label="Type" value={common.includes(filter) ? filter : "custom"} options={[...common.map((c) => ({ value: c, label: c || "Every type" })), ...(common.includes(filter) ? [] : [{ value: "custom", label: filter }])]} onChange={(v) => v !== "custom" && setFilter("events", v)} />
		</ui.box>
	);
}

/** Forwarding, on the webhooks' view: each thread's forward, how its deliveries went, and the secret its server checks. */
function forwarding(): Child {
	const e = fwd.endpoint;
	const hasTest = !!keys().test;
	return (
		<ui.box style={{ gap: 6 }}>
			{sectionHead("Forwarding to dev servers")}
			<ui.card padding="s5 s6" gap="s4">
				<ui.text style={{ fontSize: "small", color: "text2", whiteSpace: "normal" }}>
					{!fwd.routed
						? NEEDS_HTTP
						: hasTest
						? "Test events reach a thread's dev server as they happen, signed with the secret below, as Stripe's CLI forwards them. A thread starts with swarm stripe listen localhost:PORT/path, or Forward webhooks above its composer; its forward stops as it's archived."
						: "Forwarding sends test events to a thread's dev server. Give a test-mode key in Settings, Stripe, to start."}
				</ui.text>
				{hasTest && fwd.routed ? (
					<ui.box style={{ flexDirection: "row", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
						<ui.text style={faint}>Signing secret</ui.text>
						{idChip(signingSecret())}
						<ui.text style={{ ...faint, ...line }}>{e.status === "on" ? "· Stripe sends to Swarm now" : e.status === "off" ? "· Off while nothing forwards" : ""}</ui.text>
					</ui.box>
				) : null}
				{e.status === "error" ? problem(e.err) : null}
			</ui.card>
			{fwd.list.length
				? list(
						fwd.list.map((f) => {
							const last = fwd.deliveries.get(f.id)?.[0];
							const n = fwd.counts.get(f.id);
							return objRow({
								key: f.id,
								icon: "outward-flow",
								iconTone: last && !ok(last) ? "red" : "text2",
								title: f.url.replace(/^https?:\/\//, ""),
								sub: [f.events.includes("*") ? "Every event" : f.events.join(", "), n ? `${n.ok} delivered${n.failed ? `, ${n.failed} failed` : ""}` : "Nothing yet", last ? `last ${api.ago(Math.floor(last.at / 1000))}: ${last.status || last.error}` : ""].filter(Boolean).join(" · "),
								end: [<ui.iconButton key="t" icon="thread" label="Open its thread" onClick={() => ui.openThread(f.thread)} />],
								label: `Forward to ${f.url}`,
								onClick: () => ui.openThread(f.thread),
							});
						}),
					)
				: null}
		</ui.box>
	);
}

function balanceView(base: string, open: string): Child {
	const b = here().balance;
	const cards = balanceCard();
	return (
		<ui.box style={{ gap: 16 }}>
			{b.err ? problem(b.err) : null}
			{cards ?? (b.reading ? loading("Reading the balance…") : null)}
			<ui.box style={{ gap: 6 }}>
				{sectionHead("Payouts")}
				{listView("balance", base, open)}
			</ui.box>
		</ui.box>
	);
}

// ---- The page ----

function board(view: View, base: string, open: string): Child {
	const c = conn();
	if (!c) return <ui.scroll style={{ flexGrow: 1, minHeight: 0 }}><ui.box style={{ ...columnStyle(), paddingTop: 32, paddingBottom: 32 }}>{setupCard("page")}</ui.box></ui.scroll>;
	readAll(view, false);
	knowProducts();
	const search = view !== "home" && view !== "balance";
	const inner = view === "home" ? home(base, open) : view === "balance" ? balanceView(base, open) : listView(view, base, open);
	return (
		<ui.box style={{ flexGrow: 1, minHeight: 0 }}>
			{search ? (
				<ui.box style={{ ...columnStyle(), flexShrink: 0, gap: 10, paddingTop: phone.on ? 8 : 20, paddingBottom: 12 }}>
					{searchField(`search-${view}`, searchOf(view), view === "customers" ? "Search customers by name or email, or an id" : `Search ${TITLES[view].toLowerCase()}, or an id`, (v) => {
						looking.searches[view] = v;
						ui.update();
					})}
					{phone.on ? filterTabs(view) : null}
				</ui.box>
			) : (
				<ui.box style={{ height: phone.on ? 8 : 20, flexShrink: 0 }} />
			)}
			<ui.scroll style={{ flexGrow: 1, minHeight: 0 }}>
				<ui.box style={{ ...columnStyle(), gap: phone.on ? 20 : 16, paddingBottom: phone.on ? 32 : 24 }}>{inner}</ui.box>
			</ui.scroll>
		</ui.box>
	);
}

export function renderPage({ args }: RenderContext): Child {
	setPhone(args);
	const { view, base, open, mode: named } = parsePath(args.path ?? "");
	// Opened in a mode (a live notification's link): shown in it, where its key is there.
	if (named && named !== mode() && keys()[named]) setMode(named);
	if (args.slot === "head") return phone.on ? phoneHead(view) : titleBar(view);
	if (args.slot) return null;
	syncNav();
	const band = phone.on && conn() && mode() === "test" ? testBand() : null;
	const page = (
		<ui.box key="page" style={{ flexDirection: "row", flexGrow: 1, minHeight: 0, alignItems: "stretch" }}>
			<ui.box key="list" style={{ flexGrow: 1, flexShrink: 1, flexBasis: 0, minWidth: 0, minHeight: 0, display: open ? "none" : "flex", media: [{ minWidth: 900, style: { display: "flex" } }] }}>
				{board(view, base, open)}
			</ui.box>
			{open ? <ui.box key="split" style={{ width: 1, flexShrink: 0, backgroundColor: "divider", display: "none", media: [{ minWidth: 900, style: { display: "flex" } }] }} /> : null}
			{open ? (
				<ui.box key="detail" style={{ flexGrow: 1, flexShrink: 1, flexBasis: 0, minWidth: 0, minHeight: 0, media: [{ minWidth: 900, style: { flexGrow: 0, flexBasis: "52%" } }] }}>
					{renderDetail(open, base)}
				</ui.box>
			) : null}
		</ui.box>
	);
	return <ui.box style={{ flexGrow: 1, minHeight: 0 }}>{[band, page]}</ui.box>;
}

