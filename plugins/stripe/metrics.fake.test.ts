import { expect, test } from "swarm/testing";

// The figures the dashboard and swarm stripe metrics show: what an
// account's owner reads as their business, so each rule is held here.
test("MRR: yearly as a twelfth, discounts off, quantities counted; trials and paused ones not", async () => {
	const m = await import("./metrics");
	const { fixtures } = await import("./fake");
	const { noteProducts } = await import("./stripe");
	const now = Math.floor(Date.now() / 1000);
	const d = fixtures(now);
	noteProducts(d.products as never);
	const bs = m.buckets("30d", now);
	const r = m.recurring(d.subscriptions as never, bs, "usd");
	// $8 + $8 (past due still owes) + $80 / 12 at half off.
	expect(Math.round(r.mrr)).toBe(800 + 800 + Math.round(8000 / 12 / 2));
	expect(r).toMatchObject({ active: 2, pastDue: 1, trialing: 1, paused: 1, ended: 1 });
	// The paused one's trial ended in the range without a card: it didn't convert.
	expect(r.trialsEnded).toBe(1);
	expect(r.converted).toBe(0);
	// The line ends where the figure is: today's paying subscribers.
	expect(r.series[r.series.length - 1]).toBe(r.active + r.pastDue);
	// One product at two prices: each named by how often it bills.
	expect(r.plans.map((p) => p.name).sort()).toEqual(["Pro, monthly", "Pro, yearly"]);

	const sub = d.subscriptions[0]!;
	expect(m.subMonthly({ ...sub, items: { data: [{ ...sub.items.data[0]!, quantity: 3 }] } } as never)).toBe(2400);
	const weekly = { ...sub.items.data[0]!.price, recurring: { interval: "week", interval_count: 2 } };
	expect(Math.round(m.subMonthly({ ...sub, items: { data: [{ ...sub.items.data[0]!, price: weekly }] } } as never))).toBe(Math.round((800 * 52) / 12 / 2));
});

test("volume and payments: the range's money against the range before, refunds and fees off, failures by reason", async () => {
	const m = await import("./metrics");
	const { fixtures } = await import("./fake");
	const now = Math.floor(Date.now() / 1000);
	const d = fixtures(now);
	const bs = m.buckets("30d", now);
	const { prev } = m.span("30d", now);
	const v = m.volume(d.txns as never, bs, prev, "usd");
	expect(v.total.gross).toBe(19900 + 800 + 800 + 4900);
	expect(v.total.refunds).toBe(800);
	// The payout is money moving to the bank, not the business's net.
	expect(v.total.net).toBe(d.txns.filter((t) => t.reporting_category !== "payout" && t.created >= bs[0]!.start).reduce((a, t) => a + t.net, 0));
	expect(v.prev.gross).toBe(8000);
	expect(m.changeText(m.change(v.total.gross, v.prev.gross))).toBe("+230%");
	expect(v.gross.reduce((a, b) => a + b, 0)).toBe(v.total.gross);

	const p = m.payments(d.charges as never, bs, prev);
	expect(p.total).toMatchObject({ succeeded: 4, failed: 2, refunded: 1, disputed: 1 });
	expect(p.reasons).toEqual([
		{ reason: "Insufficient funds", count: 1 },
		{ reason: "Declined", count: 1 },
	]);
	expect(m.changeText(m.change(0, 0))).toBe("");
	expect(m.changeText(m.change(5, 0))).toBe("New");
});

test("buckets: a day each for 7 and 30 days, a week for 3 months, a month for 12, ending now", async () => {
	const m = await import("./metrics");
	const now = Date.UTC(2026, 2, 15, 12) / 1000;
	for (const [range, n] of [["7d", 7], ["30d", 30], ["90d", 13], ["12m", 12]] as const) {
		const bs = m.buckets(range, now);
		expect(bs).toHaveLength(n);
		expect(bs[bs.length - 1]!.end).toBe(now);
		// Each starts where the one before it ends, across a change of the clocks too.
		for (let i = 1; i < bs.length; i++) expect(bs[i]!.start).toBe(m.dayStart(bs[i]!.start));
		for (let i = 1; i < bs.length; i++) expect(bs[i - 1]!.end).toBe(bs[i]!.start);
	}
	expect(m.buckets("12m", now)[0]!.label).toBe("Apr");
});

test("money reads as people read it, in each currency's own units", async () => {
	const { money, keyKind, encode } = await import("./stripe");
	expect(money(123450, "usd")).toBe("$1,234.50");
	expect(money(-800, "usd")).toBe("-$8.00");
	expect(money(500, "jpy")).toBe("¥500");
	expect(money(1234, "kwd")).toBe("1.234 KWD");
	expect(money(1240000, "usd", { short: true })).toBe("$12.4K");
	expect(money(800, "usd", { short: true })).toBe("$8");
	expect(money(250000000, "eur", { short: true })).toBe("€2.5M");
	expect(keyKind("pk_live_abcdefghijkl").problem).toContain("publishable");
	expect(keyKind("rk_live_abcdefghijkl")).toMatchObject({ mode: "live", restricted: true, problem: "" });
	expect(encode({ items: [{ price: "p_1" }], metadata: { a: "x y" }, cancel_at: null, skip: undefined })).toBe("items%5B0%5D%5Bprice%5D=p_1&metadata%5Ba%5D=x%20y&cancel_at=");
	// A key named with [] takes each of an array as itself, as Stripe reads expand[] and types[].
	expect(encode({ "expand[]": ["customer", "latest_invoice"] })).toBe("expand%5B%5D=customer&expand%5B%5D=latest_invoice");
});

test("a forward takes the event types it was given, a kind of them by invoice.*", async () => {
	const { takes } = await import("./sign");
	const f = { events: ["invoice.*", "checkout.session.completed"] };
	expect(takes(f, "invoice.payment_failed")).toBe(true);
	expect(takes(f, "checkout.session.completed")).toBe(true);
	expect(takes(f, "checkout.session.expired")).toBe(false);
	expect(takes({ events: ["*"] }, "anything.at_all")).toBe(true);
});
