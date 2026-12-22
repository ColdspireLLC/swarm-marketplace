import { expect, test } from "swarm/test";
import { connect, form, LIVE_KEY, stripe, TEST_KEY } from "./fake";

/** Stripe-Signature for a body, as Stripe signs it. */
async function sign(secret: string, body: string, t = Math.floor(Date.now() / 1000)) {
	const enc = new TextEncoder();
	const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
	const sig = new Uint8Array(await crypto.subtle.sign("HMAC", key, enc.encode(`${t}.${body}`)));
	return `t=${t},v1=${[...sig].map((x) => x.toString(16).padStart(2, "0")).join("")}`;
}

// The flow a user goes through, in one window: Connect on the page, Home's
// figures and what needs them, a list and its search, an object opened
// beside it, and a live action asked about before it's done. A window
// takes some seconds.
test("the page: connect, Home's figures, a list, an object and a live action", async (t) => {
	const s = await stripe(t);
	await t.set("apiBase", s.url);
	const w = await t.window();
	await w.resize(1440, 960);
	await w.click("Stripe");
	await w.see("Connect Stripe");
	await w.click("sk_test_… or rk_test_…");
	await w.type(TEST_KEY);
	await w.click("Connect");
	await w.see("Connected to Acme Software.");

	// Home: what needs the user first, then the figures. MRR is the monthly
	// plan twice ($16) and the yearly one at half off ($80 / 12 / 2): the
	// trial, the paused and the canceled ones don't count.
	await w.see("Needs you");
	await w.see("Dispute of $49.00 needs a response");
	await w.see("1 subscription past due");
	await w.see("MRR");
	await w.see("$19.33");
	await w.see("Gross volume");
	await w.see("Why payments failed");
	await w.see("Insufficient funds");
	await w.see("Converted to paying");
	await w.screenshot("stripe-home");
	await w.dark(true);
	await w.screenshot("stripe-home-dark");
	await w.dark(false);

	// Subscriptions, filtered: the past-due one.
	await w.click("Subscriptions");
	await w.see("Katherine Johnson");
	await w.click("Past due");
	await w.gone("Ada Lovelace");
	await w.screenshot("stripe-subscriptions");

	// A customer found by Stripe's search, opened beside the list.
	await w.click("Customers");
	await w.click("Search customers by name or email, or an id");
	await w.type("ada");
	await w.gone("Grace Hopper");
	await w.click("Ada Lovelace");
	await w.see("Since");
	await w.see("Subscriptions");
	await w.see("Visa •••• 4242");
	await w.screenshot("stripe-customer");

	// Its subscription, from the customer: canceling at the period's end
	// asks first in live mode, and only then reaches Stripe.
	await t.set("keys", JSON.stringify({ live: LIVE_KEY, test: TEST_KEY, account: { id: "acct_fake", name: "Acme Software", currency: "usd" } }));
	await t.set("mode", "live");
	await w.click("Pro");
	// In live mode every action asks: its button says so.
	await w.see("Cancel at period end…");
	await w.screenshot("stripe-subscription");
	await w.click("Cancel at period end…");
	await w.see("This is live mode: a real customer, real money.", { what: "the question" });
	expect(s.requests.some((r) => r.method === "POST" && r.path === "/v1/subscriptions/sub_active")).toBe(false);
	await w.screenshot("stripe-confirm");
	await w.click("Cancel at period end");
	await t.until(() => s.requests.find((r) => r.method === "POST" && r.path === "/v1/subscriptions/sub_active"), { what: "the cancel" });
	expect(form(s.requests.find((r) => r.method === "POST" && r.path === "/v1/subscriptions/sub_active")!.body).cancel_at_period_end).toBe("true");
	await w.see("Don't cancel");

	// Every request named the API version the plugin reads.
	expect(s.requests.every((r) => r.headers["stripe-version"] === "2025-03-31.basil")).toBe(true);
});

test("a live change from an agent waits for the user's Allow in its thread; test mode and the user's own terminal don't", async (t) => {
	const s = await stripe(t);
	await connect(t, s.url);
	const th = await t.thread("say on it");
	await th.idle();
	const w = await t.window();
	await w.show(th);
	const posts = () => s.requests.filter((r) => r.method === "POST" && r.path === "/v1/subscriptions/sub_active");

	// Denied: nothing reaches Stripe, and the agent's told.
	const denied = t.runIn(th, "act", "sub_active", "cancel-at-end", "--live");
	await w.see("Live Stripe change");
	await w.screenshot("stripe-allow");
	await w.click("Deny");
	await w.gone("Live Stripe change");
	const d = await denied;
	expect(d.code).not.toBe(0);
	expect(d.stderr).toContain("didn't allow");
	expect(posts()).toHaveLength(0);

	// Allowed: it goes.
	const allowed = t.runIn(th, "act", "sub_active", "cancel-at-end", "--live");
	await w.see("Live Stripe change");
	await w.click("Allow");
	await w.gone("Live Stripe change");
	const a = await allowed;
	expect(a.code).toBe(0);
	expect(a.stdout).toContain("Done: Cancel at period end.");
	expect(posts()).toHaveLength(1);

	// Test mode isn't asked about, nor is the user's own terminal.
	expect((await t.runIn(th, "act", "sub_active", "resume")).code).toBe(0);
	expect((await t.run("act", "sub_active", "cancel-at-end", "--live")).code).toBe(0);
	expect(posts()).toHaveLength(3);
	expect(await w.has("Live Stripe change")).toBe(false);

	// What can't be done as it stands says what can.
	const bad = await t.runIn(th, "act", "in_paid", "void");
	expect(bad.stderr).toContain("can't void");
});

test("reading: show, list, search and the dashboard's figures", async (t) => {
	const s = await stripe(t);
	await connect(t, s.url, ["test"]);
	const show = await t.run("show", "sub_yearly");
	expect(show.stdout).toContain("sub_yearly  Active  Grace Hopper");
	expect(show.stdout).toContain("MRR: $3.33");
	expect(show.stdout).toContain("actions: swarm stripe act sub_yearly cancel-at-end|cancel-now");

	const lst = await t.run("list", "payments");
	expect(lst.stdout).toContain("ch_decl  Failed  $8.00  Katherine Johnson  Insufficient funds");

	const m = await t.run("metrics", "--json");
	const fig = JSON.parse(m.stdout);
	expect(fig.recurring.mrr).toBe(1933);
	expect(fig.recurring).toMatchObject({ active: 2, pastDue: 1, trialing: 1, paused: 1, ended: 1, trialsEnded: 1, converted: 0 });
	expect(fig.payments).toMatchObject({ succeeded: 4, failed: 2 });
	// Gross is the four payments of the last 30 days; the 45-day-old one is the range before's.
	expect(fig.volume.gross).toBe(19900 + 800 + 800 + 4900);

	const live = await t.run("show", "cus_1", "--live");
	expect(live.stderr).toContain("Stripe has no live key.");
	const missing = await t.run("show", "cus_nope");
	expect(missing.stderr).toContain("There's no customer cus_nope in test mode.");
});

test("webhooks forward to the thread's dev server, signed with the forwarding secret, and stop as it's archived", async (t) => {
	const s = await stripe(t);
	await connect(t, s.url, ["test"]);
	await t.set("forwarding", JSON.stringify({ signing: "whsec_forwarding", secret: "whsec_fake_endpoint", endpoint: "we_swarm", account: "acct_fake" }));
	const got: { body: string; sig: string }[] = [];
	const dev = await t.server((req) => {
		got.push({ body: req.body, sig: req.headers["stripe-signature"] ?? "" });
		return req.body.includes("payment_failed") ? { status: 500, body: "handler threw: no such user" } : { status: 200, body: "ok" };
	});
	const th = await t.thread("say on it");
	await th.idle();

	// HTTP is optional, as the install dialog leaves it: Stripe runs without it, and forwarding says what it needs.
	// Granted, Swarm starts Stripe again, and it forwards (SWARM-508).
	await t.revoke("http");
	const off = await t.runIn(th, "listen", `${dev.url}/webhooks/stripe`);
	expect(off.code).toBe(1);
	expect(off.stderr).toContain("Forwarding webhooks needs Stripe's Receive HTTP requests permission");
	expect((await t.runIn(th, "status")).stdout).toContain("needs Stripe's Receive HTTP requests permission");
	await t.grant("http");

	// Tests have no public address: the forward starts, and says Stripe can't reach it yet.
	const l = await t.runIn(th, "listen", `${dev.url}/webhooks/stripe`);
	expect(l.code).toBe(0);
	expect(l.stdout).toContain("Signing secret: whsec_forwarding");
	expect(l.stderr).toContain("Stripe can't reach Swarm");

	// Stripe's event, signed with the endpoint's secret, reaches the dev server signed with the forwarding one.
	const ev = JSON.stringify({ id: "evt_new", object: "event", type: "invoice.paid", livemode: false, created: 1, data: { object: { id: "in_paid" } } });
	const r = await t.http("POST", "/webhook", { headers: { "Stripe-Signature": await sign("whsec_fake_endpoint", ev), "Content-Type": "application/json" }, body: ev });
	expect(r.status).toBe(200);
	await t.until(() => got.length === 1, { what: "the forwarded event" });
	expect(got[0]!.body).toBe(ev);
	const [, ts] = /t=(\d+)/.exec(got[0]!.sig)!;
	expect(got[0]!.sig).toBe(await sign("whsec_forwarding", ev, Number(ts)));

	// One not signed by Stripe, or live mode's, goes nowhere.
	expect((await t.http("POST", "/webhook", { headers: { "Stripe-Signature": await sign("whsec_other", ev) }, body: ev })).status).toBe(400);
	expect((await t.http("POST", "/webhook", { headers: { "Stripe-Signature": await sign("whsec_fake_endpoint", ev, Math.floor(Date.now() / 1000) - 400) }, body: ev })).status).toBe(400);
	const liveEv = JSON.stringify({ id: "evt_live", type: "invoice.paid", livemode: true, data: { object: {} } });
	expect((await t.http("POST", "/webhook", { headers: { "Stripe-Signature": await sign("whsec_fake_endpoint", liveEv) }, body: liveEv })).status).toBe(200);
	await t.idle();
	expect(got).toHaveLength(1);

	// A replay of an earlier event: the server's failure is told, with what it said.
	const rp = await t.runIn(th, "replay", "--type", "invoice.payment_failed");
	expect(rp.code).toBe(1);
	expect(rp.stdout).toContain("500  invoice.payment_failed  evt_fail");
	expect(rp.stdout).toContain("handler threw: no such user");
	const dl = await t.runIn(th, "deliveries");
	expect(dl.stdout).toContain("(replayed)");
	expect(dl.stdout).toContain("200  invoice.paid  evt_new");

	// Archived, its forward goes: nothing more reaches the server.
	await t.call("Archive", { thread: th.id });
	await t.until(async () => (await t.runIn(th, "deliveries")).stdout.includes("This thread forwards no webhooks"), { what: "the forward to stop" });
	await t.http("POST", "/webhook", { headers: { "Stripe-Signature": await sign("whsec_fake_endpoint", ev) }, body: ev });
	await t.idle();
	expect(got).toHaveLength(2);
});
