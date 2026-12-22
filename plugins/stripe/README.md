# Stripe

A Stripe account in Swarm, test and live mode, through Stripe's API at
version `2025-03-31.basil` (named on every request, so objects are the
shape the plugin reads whatever the account's own version is).

- **Its page** (the rail's Stripe), with a sidebar as Stripe's dashboard:
  - **Home**: what needs you (disputes to answer, subscriptions past due,
    unpaid invoices, failed payouts, a webhook endpoint Stripe turned
    off); the balance and the next payout; the figures of 7 days, 30
    days, 3 months or 12 months against the range before (gross and net
    volume, MRR, paying subscribers, new customers, payment success),
    each with a sparkline; charts of volume, payments and subscribers;
    MRR by plan, trial conversion, and why payments failed; the latest
    payments. `metrics.ts` counts them, of the balance's transactions,
    the charges, every subscription and the new customers (the newest
    5,000 / 3,000 at most, which it says when it stops short).
  - **Payments, Customers, Subscriptions, Invoices, Product catalog,
    Checkout, Balance & payouts, Disputes, Events, Webhooks**: each a
    list, a page of 50 and more as asked, filtered by status and
    searched (Customers by Stripe's search; an id opens it).
  - **An object**, opened beside a list (`detail.tsx`): its facts and
    what's related, each a link; its actions (`actions.ts`), asked about
    in live mode and when they can't be undone; Ask an agent; its JSON.
  - **Test or live**, switched in the bar where both keys are there;
    test mode is marked beside the title, in amber, as Stripe's is.
- **Settings** (`settings.tsx`): the keys, tried before they're kept and
  checked to be of one account; what notifies you in live mode; the
  forwarding secret, and a new one.
- **In a thread** (`context.tsx`, `forward.ts`): webhooks forwarded to its
  dev server, as `stripe listen` does. One endpoint of the account's, at
  this Swarm's public address (`swarm.http.publicUrl`, Coldspire's
  relay), takes every test event; each, its signature checked, is POSTed
  to each forward that takes its type, signed again with the forwarding
  secret (`Stripe-Signature: t=…,v1=…`, as Stripe's libraries check it).
  The endpoint's on while a forward is. A forward goes with its thread,
  archived or deleted. The row above the composer shows it, its last
  deliveries, a few triggers and the secret; a project that forwarded
  once is offered the same URL in its next thread, and its agent is told.
  Forwarding needs HTTP (`http`), which is optional: without it, it's
  off and says so where it would start (`fwd.routed`); the rest of Stripe
  runs. Swarm starts Stripe again as HTTP is granted.
- **For agents** (`cli.ts`, `triggers.ts`, `skills/stripe`): `swarm stripe`,
  test mode unless `--live`. A live change from an agent (`act`,
  `refund`, a POST or DELETE through `api`) waits for the user's Allow in
  its thread (`ui.ask`); the user's own terminal isn't asked. Triggers
  are test mode's alone. `::stripe{id=…}` shows an object as a card
  (`directive.tsx`).
- **Watching** (`watch.ts`): live mode's new events every minute, as
  notifications of what the user chose; what needs them every five, for
  the rail's badge.

## Bounds

What it holds is bounded by what's shown: a page of each list (more as
the user asks), the last 40 objects opened, the figures of the ranges
looked at, 30 deliveries a forward, the last 50 directive cards, the
names of 2,000 products, the projects of the last 100 threads asked of.

## Tests

`swarm plugin test .` runs `stripe.test.ts` (a window, the CLI and
forwarding, against `fake.ts`'s Stripe) and `metrics.fake.test.ts` (the
figures, money and the forwards' event types).
