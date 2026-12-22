---
name: stripe
description: "Read and act on the user's Stripe with `swarm stripe`: customers, subscriptions, invoices, payments, refunds, payouts, disputes, products and prices, Checkout sessions, events and webhook endpoints, and the dashboard's figures (volume, net, MRR, subscribers, churn, failed payments); refund, cancel, resume, finalize, void; and test a webhook handler by forwarding Stripe's test events to a dev server, triggering events (payments, declines, subscriptions, renewals, failed invoices, disputes) and replaying earlier ones. Use it for anything about Stripe, billing, payments or webhooks."
---

# Stripe

The user's Stripe account, connected in Swarm (its Stripe page, or
Settings, Stripe). Use `swarm stripe` for it, not Stripe's API with curl,
a Stripe CLI login or a key from the project's `.env`: the keys stay in
Swarm. `swarm stripe --help` lists the commands; add `--json` where a
script reads the output.

**Test mode unless `--live`.** Every command reads and acts in test mode;
add `--live` for the real account. Reading live is fine. A live change
(`act`, `refund`, a POST or DELETE through `api`) waits for the user to
press Allow in this thread, and fails with `denied` if they don't: say
what you'll change before you run it, and never retry a denied change
another way.

## Look

```sh
swarm stripe status                       # connected? which modes, this thread's forwards
swarm stripe show cus_123                 # any object by id: facts, links, actions it has
swarm stripe show sub_123 --json          # all of it
swarm stripe list subscriptions --status past_due --live
swarm stripe list invoices --customer cus_123
swarm stripe list events --type 'invoice.*' --since 24h
swarm stripe list payments --limit 100    # charges, failed ones too
swarm stripe search customers jane@example.com
swarm stripe search subscriptions 'status:"active" AND metadata["user_id"]:"42"'
swarm stripe metrics --range 30d --live   # volume, net, MRR, subscribers, churn, trials, why payments failed
swarm stripe balance --live
```

Lists: customers, subscriptions, invoices, payments (charges),
payment-intents, payouts, disputes, products, prices, events, checkout,
webhooks, coupons, refunds. Ids by prefix: `cus_` customer, `sub_`
subscription, `in_` invoice, `pi_` payment intent, `ch_` charge, `po_`
payout, `dp_` dispute, `prod_` product, `price_` price, `evt_` event,
`cs_` Checkout session, `we_` webhook endpoint.

To show the user an object, put it in your reply as a card:
`::stripe{id="sub_123"}` (add `mode="live"` for a live one). It opens on
Stripe's page when clicked.

## Act

```sh
swarm stripe act sub_123                  # the actions it has as it stands
swarm stripe act sub_123 cancel-at-end    # resume, cancel-now, resume-paused
swarm stripe act in_123 void              # finalize, send, pay, uncollectible, delete
swarm stripe act dp_123 accept            # lose the dispute: ask first
swarm stripe refund ch_123 --amount 500 --reason requested_by_customer   # 500 = $5.00
swarm stripe api POST /v1/customers/cus_123 -d 'metadata[plan]=pro'      # anything else
swarm stripe api GET /v1/subscription_items -d subscription=sub_123
```

Amounts are in the currency's smallest unit: cents for USD (`500` is
$5.00), whole yen for JPY. Each `refund` or `act … pay` command acts
once: before running one again after an error, `show` the payment or
invoice to see whether the first went through.

Stripe itself may hold a change for the user's approval (an account's
rules: a refund, a cancellation), in test mode too: the command fails
with `approval_required` and a link. Give the user the link, and don't
run it again, as each run asks anew; Stripe runs the change by itself
once they approve. `swarm stripe approval apreq_…` says how it stands.

## Test a webhook handler

Forward Stripe's test events to the dev server this thread runs, as
`stripe listen` does:

```sh
swarm stripe listen localhost:3000/webhooks/stripe        # prints the signing secret
swarm stripe listen localhost:3000/webhooks/stripe --events 'checkout.session.completed,invoice.*'
swarm stripe secret                                       # the signing secret again
```

Set the server's webhook secret (`STRIPE_WEBHOOK_SECRET`, or whatever the
code reads) to the signing secret once: it's the same for every thread
and every run. The forward lasts until the thread is archived or you
run `swarm stripe listen --stop`. Events go to the URL on Swarm's own
computer, so start the dev server first (`swarm terminal open` keeps it
where the user sees it). Without Stripe's Receive HTTP requests
permission, forwarding is off and `listen` says so: ask the user to grant
it, in Plugins, Stripe, Permissions.

Then make events happen and see what the server answered:

```sh
swarm stripe trigger --list
swarm stripe trigger invoice.payment_failed --wait     # makes it, waits for the server's answers
swarm stripe trigger customer.subscription.created --price price_123 --wait
swarm stripe trigger subscription.renewal --wait       # a test clock moved a period on
swarm stripe deliveries                                # each event, the server's status and answer
swarm stripe replay evt_123                            # an earlier event, signed as a new one
swarm stripe replay --type checkout.session.completed  # the latest of a type
```

Triggers make real test-mode objects (marked `swarm_trigger` in their
metadata), so the events are Stripe's own and the objects they name
exist. Use `--price` with the project's own price ids (`swarm stripe list
prices`) when the handler looks prices up. Stripe's API can't pay a
Checkout session: `trigger checkout.session.completed` prints a page to
pay with card 4242 4242 4242 4242 (the browser tool can), or replay an
earlier one.

A delivery that isn't 2xx shows the server's answer: fix the handler and
`swarm stripe replay` the same event until it passes. A 400 that says
the signature is wrong means the server isn't using the signing secret,
or reads a parsed body instead of the raw one.

## Don't

- Don't use a live key or `--live` to test: test mode exists for that.
- Don't change live subscriptions, refund, void or accept a dispute
  unless the user asked for that change; the Allow card is their check,
  not your permission.
- Don't print, copy or ask for Stripe keys: Swarm has them.
