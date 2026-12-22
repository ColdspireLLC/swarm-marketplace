// main.tsx
import { settings as settings4, ui as ui11 } from "swarm";

// cli.ts
import { call as call2, cliCommand, defineCli, PluginCliError, ui as ui3 } from "swarm";

// stripe.ts
var API_VERSION = "2025-03-31.basil";
var StripeError = class extends Error {
  constructor(message2, status, type = "", code = "", param = "", requestId = "", declineCode = "", approval2) {
    super(message2);
    this.status = status;
    this.type = type;
    this.code = code;
    this.param = param;
    this.requestId = requestId;
    this.declineCode = declineCode;
    this.approval = approval2;
  }
  status;
  type;
  code;
  param;
  requestId;
  declineCode;
  approval;
};
var APPROVALS_VERSION = "2026-08-26.preview";
async function approval(c, id) {
  const a = await req(c, "GET", `/v2/core/approval_requests/${encodeURIComponent(id)}`, {}, { version: APPROVALS_VERSION });
  const t = a.expires_at ? Date.parse(a.expires_at) : NaN;
  return { id: a.id, action: a.action, rule: a.rule?.name ?? void 0, status: a.status, url: a.dashboard_url, expires: isNaN(t) ? void 0 : Math.floor(t / 1e3) };
}
function approvalText(a) {
  const what = a.action ? a.action.replace(/[._]/g, " ") : "the change";
  const s = a.status ?? "requires_review";
  if (s === "requires_review" || s === "pending") return `Stripe is holding ${what} for approval${a.rule ? ` (the account's rule "${a.rule}")` : ""}: once it's approved in Stripe's dashboard, Stripe runs it by itself${a.expires ? `; unapproved, it lapses ${date(a.expires, true)}` : ""}.`;
  return `Stripe's approval of ${what} is ${s.replace(/_/g, " ")}.`;
}
function keyKind(key2) {
  const k = key2.trim();
  if (!k) return { restricted: false, problem: "" };
  if (/^pk_(test|live)_/.test(k)) return { restricted: false, problem: "That's a publishable key (pk_…). Give a secret key (sk_…) or a restricted key (rk_…)." };
  const m = /^(sk|rk)_(test|live)_[A-Za-z0-9]{10,}$/.exec(k);
  if (!m) return { restricted: false, problem: "That isn't a Stripe secret key: it starts sk_test_, sk_live_, rk_test_ or rk_live_." };
  return { mode: m[2], restricted: m[1] === "rk", problem: "" };
}
var keyHint = (key2) => key2.length > 16 ? `${key2.slice(0, key2.indexOf("_", 3) + 1)}…${key2.slice(-4)}` : "";
function encode(params, prefix = "") {
  const out2 = [];
  const add = (k, v) => {
    if (v === void 0) return;
    if (v === null) return out2.push(`${encodeURIComponent(k)}=`);
    if (Array.isArray(v)) {
      v.forEach((x, i) => add(k.endsWith("[]") ? k : `${k}[${i}]`, x));
      return;
    }
    if (typeof v === "object") {
      for (const [kk, vv] of Object.entries(v)) add(`${k}[${kk}]`, vv);
      return;
    }
    out2.push(`${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`);
  };
  for (const [k, v] of Object.entries(params)) add(prefix ? `${prefix}[${k}]` : k, v);
  return out2.join("&");
}
var TIMEOUT = 3e4;
async function req(c, method, path, params = {}, opts = {}) {
  const body2 = encode(params);
  const url = `${c.base.replace(/\/+$/, "")}${path.startsWith("/") ? path : "/" + path}${method !== "POST" && body2 ? (path.includes("?") ? "&" : "?") + body2 : ""}`;
  const headers = { Authorization: `Bearer ${c.key}`, "Stripe-Version": opts.version ?? API_VERSION };
  if (method === "POST") headers["Content-Type"] = "application/x-www-form-urlencoded";
  if (opts.idempotencyKey) headers["Idempotency-Key"] = opts.idempotencyKey;
  const timeout = AbortSignal.timeout(TIMEOUT);
  const signal = opts.signal ? AbortSignal.any([opts.signal, timeout]) : timeout;
  let res;
  try {
    res = await fetch(url, { method, headers, body: method === "POST" ? body2 : void 0, signal });
  } catch (e) {
    if (timeout.aborted) throw new StripeError("Stripe didn't answer in 30 seconds.", 0, "timeout");
    throw new StripeError(`Couldn't reach Stripe: ${e instanceof Error ? e.message : String(e)}`, 0, "network");
  }
  const text = await res.text();
  let json2;
  try {
    json2 = text ? JSON.parse(text) : {};
  } catch {
    throw new StripeError(`Stripe answered ${res.status} with something that isn't JSON.`, res.status, "api_error", "", "", res.headers.get("request-id") ?? "");
  }
  if (!res.ok) {
    const e = json2?.error ?? {};
    if (e.code === "approval_required" && e.approval_request_id) {
      let a = { id: e.approval_request_id };
      try {
        a = await approval(c, e.approval_request_id);
      } catch {
      }
      throw new StripeError(approvalText(a), res.status, e.type ?? "", e.code, "", res.headers.get("request-id") ?? "", "", a);
    }
    throw new StripeError(errorText(res.status, e), res.status, e.type ?? "", e.code ?? "", e.param ?? "", res.headers.get("request-id") ?? "", e.decline_code ?? "");
  }
  return json2;
}
function errorText(status, e) {
  if (status === 401) return "Stripe refused the key: it was rolled or deleted. Give a new one in Settings, Stripe.";
  if (status === 403 || e.code === "secret_key_required") return e.message ? `The key may not do that: ${e.message}` : "The key may not do that: a restricted key needs that permission.";
  if (status === 429) return "Stripe says too many requests at once: try again in a moment.";
  return e.message || `Stripe answered ${status}.`;
}
async function all(c, path, params = {}, max = 1e3, signal) {
  const items = [];
  let after;
  for (; ; ) {
    const page = await req(c, "GET", path, { ...params, limit: Math.min(100, max - items.length), starting_after: after }, { signal });
    items.push(...page.data);
    if (!page.has_more || !page.data.length) return { items, truncated: false };
    if (items.length >= max) return { items, truncated: true };
    after = page.data[page.data.length - 1].id;
  }
}
async function search(c, path, query, max = 100) {
  const out2 = [];
  let page;
  for (; ; ) {
    const r = await req(c, "GET", path, { query, limit: Math.min(100, max - out2.length), page });
    out2.push(...r.data);
    if (!r.has_more || !r.next_page || out2.length >= max) return out2;
    page = r.next_page;
  }
}
var ZERO_DECIMAL = /* @__PURE__ */ new Set(["bif", "clp", "djf", "gnf", "jpy", "kmf", "krw", "mga", "pyg", "rwf", "ugx", "vnd", "vuv", "xaf", "xof", "xpf"]);
var THREE_DECIMAL = /* @__PURE__ */ new Set(["bhd", "jod", "kwd", "omr", "tnd"]);
var unit = (currency2) => ZERO_DECIMAL.has(currency2.toLowerCase()) ? 1 : THREE_DECIMAL.has(currency2.toLowerCase()) ? 1e3 : 100;
var SYMBOLS = { USD: "$", EUR: "€", GBP: "£", JPY: "¥", CNY: "¥", INR: "₹", KRW: "₩", AUD: "A$", CAD: "CA$", NZD: "NZ$", HKD: "HK$", SGD: "S$", MXN: "MX$", BRL: "R$", CHF: "CHF ", SEK: "SEK ", NOK: "NOK ", DKK: "DKK ", PLN: "zł ", ILS: "₪", TRY: "₺", ZAR: "R " };
function grouped(n, digits = 0) {
  const fixed = Math.abs(n).toFixed(digits);
  const [whole, frac] = fixed.split(".");
  const w = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `${n < 0 && Number(fixed) !== 0 ? "-" : ""}${w}${frac ? "." + frac : ""}`;
}
var count = (n) => grouped(n);
function money(amount, currency2, opts = {}) {
  if (amount === null || amount === void 0 || !isFinite(amount)) return "—";
  const cur = (currency2 || "usd").toUpperCase();
  const u = unit(cur);
  const v = amount / u;
  const digits = u === 1 ? 0 : u === 1e3 ? 3 : 2;
  const sym = SYMBOLS[cur];
  let body2;
  const a = Math.abs(v);
  if (opts.short && a >= 1e6) body2 = `${grouped(a / 1e6, a >= 1e7 ? 0 : 1)}M`;
  else if (opts.short && a >= 1e4) body2 = `${grouped(a / 1e3, a >= 1e5 ? 0 : 1)}K`;
  else body2 = grouped(a, opts.short && Number.isInteger(a) ? 0 : digits);
  body2 = body2.replace(/\.0([KM])$/, "$1");
  const text = sym ? `${sym}${body2}` : `${body2} ${cur}`;
  return v < 0 ? `-${text}` : opts.sign && v > 0 ? `+${text}` : text;
}
var MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
var monthName = (m) => MONTHS[m];
function clock(d) {
  const h = d.getHours();
  return `${h % 12 || 12}:${String(d.getMinutes()).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
}
function date(t, withTime = false) {
  if (!t) return "—";
  const d = new Date(t * 1e3);
  const day = `${MONTHS[d.getMonth()]} ${d.getDate()}${d.getFullYear() === (/* @__PURE__ */ new Date()).getFullYear() ? "" : `, ${d.getFullYear()}`}`;
  return withTime ? `${day}, ${clock(d)}` : day;
}
function ago(t, now = Date.now()) {
  if (!t) return "";
  const s = Math.round(now / 1e3 - t);
  if (s < 0) return `in ${until(t, now)}`;
  if (s < 45) return "just now";
  if (s < 3600) return `${Math.max(1, Math.round(s / 60))}m ago`;
  if (s < 86400) return `${Math.round(s / 3600)}h ago`;
  if (s < 7 * 86400) return `${Math.round(s / 86400)}d ago`;
  return date(t);
}
function until(t, now = Date.now()) {
  const s = Math.max(0, Math.round(t - now / 1e3));
  if (s < 3600) return `${Math.max(1, Math.round(s / 60))}m`;
  if (s < 86400) return `${Math.round(s / 3600)}h`;
  const d = Math.round(s / 86400);
  return `${d} day${d === 1 ? "" : "s"}`;
}
var subStatus = (s, cancelling = false) => cancelling && (s === "active" || s === "trialing") ? { label: "Cancels", tone: "amber" } : {
  active: { label: "Active", tone: "green" },
  trialing: { label: "Trial", tone: "accent" },
  past_due: { label: "Past due", tone: "red" },
  unpaid: { label: "Unpaid", tone: "red" },
  incomplete: { label: "Incomplete", tone: "amber" },
  incomplete_expired: { label: "Expired", tone: "muted" },
  canceled: { label: "Canceled", tone: "muted" },
  paused: { label: "Paused", tone: "muted" }
}[s] ?? { label: s, tone: "muted" };
function subWhen(s) {
  const end = s.items.data[0]?.current_period_end;
  if (s.status === "canceled") return `Canceled ${date(s.ended_at ?? s.canceled_at)}`;
  if (s.status === "incomplete") return "Waiting on its first payment";
  if (s.status === "incomplete_expired") return "Its first payment never came";
  if (s.status === "unpaid") return "Unpaid: retries are over";
  if (s.status === "trialing" && s.trial_end) return `Trial ends ${date(s.trial_end)}`;
  if (s.status === "paused") return s.trial_end ? `Paused since its trial ended ${date(s.trial_end)}` : "Paused";
  if (s.cancel_at) return `Cancels ${date(s.cancel_at)}`;
  if (s.cancel_at_period_end && end) return `Cancels ${date(end)}`;
  return end ? `Renews ${date(end)}` : "";
}
var invoiceStatus = (i) => {
  if (i.status === "open" && i.due_date && i.due_date * 1e3 < Date.now()) return { label: "Overdue", tone: "red" };
  if (i.status === "open" && (i.attempt_count ?? 0) > 0 && !i.next_payment_attempt) return { label: "Failed", tone: "red" };
  if (i.status === "open" && (i.attempt_count ?? 0) > 0) return { label: "Retrying", tone: "amber" };
  return { draft: { label: "Draft", tone: "muted" }, open: { label: "Open", tone: "accent" }, paid: { label: "Paid", tone: "green" }, uncollectible: { label: "Uncollectible", tone: "red" }, void: { label: "Void", tone: "muted" } }[i.status ?? "draft"] ?? { label: String(i.status), tone: "muted" };
};
var chargeStatus = (c) => {
  if (c.disputed) return { label: "Disputed", tone: "red" };
  if (c.refunded) return { label: "Refunded", tone: "muted" };
  if (c.amount_refunded > 0) return { label: "Partly refunded", tone: "amber" };
  if (c.status === "failed") return { label: c.outcome?.type === "blocked" ? "Blocked" : "Failed", tone: "red" };
  if (c.status === "pending") return { label: "Pending", tone: "amber" };
  if (c.captured === false) return { label: "Uncaptured", tone: "amber" };
  return { label: "Succeeded", tone: "green" };
};
var payoutStatus = (p) => ({ paid: { label: "Paid", tone: "green" }, pending: { label: "Pending", tone: "accent" }, in_transit: { label: "In transit", tone: "accent" }, canceled: { label: "Canceled", tone: "muted" }, failed: { label: "Failed", tone: "red" } })[p.status] ?? { label: p.status, tone: "muted" };
var disputeStatus = (d) => ({
  warning_needs_response: { label: "Inquiry: respond", tone: "red" },
  needs_response: { label: "Needs response", tone: "red" },
  warning_under_review: { label: "Inquiry in review", tone: "amber" },
  under_review: { label: "In review", tone: "amber" },
  warning_closed: { label: "Inquiry closed", tone: "muted" },
  won: { label: "Won", tone: "green" },
  lost: { label: "Lost", tone: "red" },
  prevented: { label: "Prevented", tone: "green" }
})[d.status] ?? { label: d.status, tone: "muted" };
var disputeOpen = (d) => d.status === "needs_response" || d.status === "warning_needs_response";
var sessionStatus = (s) => s.status === "complete" ? { label: s.payment_status === "unpaid" ? "Complete, unpaid" : "Complete", tone: s.payment_status === "unpaid" ? "amber" : "green" } : s.status === "expired" ? { label: "Expired", tone: "muted" } : { label: "Open", tone: "accent" };
function priceText(p, quantity = 1) {
  const amount = p.unit_amount ?? (p.unit_amount_decimal ? Number(p.unit_amount_decimal) : null);
  if (amount === null) return p.billing_scheme === "tiered" ? "Tiered" : "Custom";
  const m = money(amount * quantity, p.currency);
  if (!p.recurring) return `${m} once`;
  const n = p.recurring.interval_count;
  return `${m} / ${n === 1 ? p.recurring.interval : `${n} ${p.recurring.interval}s`}`;
}
function monthly(p, quantity = 1) {
  if (!p.recurring || p.unit_amount === null || p.recurring.usage_type === "metered") return 0;
  const per = { day: 365 / 12, week: 52 / 12, month: 1, year: 1 / 12 }[p.recurring.interval] ?? 1;
  return p.unit_amount * quantity * per / Math.max(1, p.recurring.interval_count);
}
var productNames = /* @__PURE__ */ new Map();
var productName = (p) => p && typeof p === "object" ? p.name : p ? productNames.get(p) ?? p : "";
function noteProducts(list2) {
  for (const p of list2) if (p?.id && p.name) productNames.set(p.id, p.name);
  while (productNames.size > 2e3) productNames.delete(productNames.keys().next().value);
}
var idOf = (x) => x ? typeof x === "string" ? x : x.id : "";
var customerLabel = (c, fallback = "") => c && typeof c === "object" ? c.name || c.email || c.id : fallback || c || "";
function cardText(card) {
  if (!card) return "";
  const brand = card.brand ? card.brand[0].toUpperCase() + card.brand.slice(1) : "Card";
  return `${card.wallet?.type ? `${card.wallet.type.replace(/_/g, " ")} · ` : ""}${brand} •••• ${card.last4 ?? "????"}`;
}
function kindOf(id) {
  const p = /^([a-z]+(?:_[a-z]+)?)_[A-Za-z0-9]/.exec(id)?.[1];
  if (!p) return void 0;
  const by = {
    cus: "customer",
    sub: "subscription",
    in: "invoice",
    pi: "payment_intent",
    ch: "charge",
    py: "charge",
    po: "payout",
    dp: "dispute",
    du: "dispute",
    prod: "product",
    price: "price",
    plan: "price",
    evt: "event",
    cs_test: "checkout_session",
    cs_live: "checkout_session",
    we: "webhook_endpoint",
    re: "refund",
    pyr: "refund",
    pm: "payment_method",
    card: "payment_method",
    txn: "balance_transaction",
    clock: "test_clock"
  };
  return by[p] ?? (id.startsWith("cs_") ? "checkout_session" : void 0);
}
var pathOf = {
  customer: "/v1/customers",
  subscription: "/v1/subscriptions",
  invoice: "/v1/invoices",
  payment_intent: "/v1/payment_intents",
  charge: "/v1/charges",
  payout: "/v1/payouts",
  dispute: "/v1/disputes",
  product: "/v1/products",
  price: "/v1/prices",
  event: "/v1/events",
  checkout_session: "/v1/checkout/sessions",
  webhook_endpoint: "/v1/webhook_endpoints",
  refund: "/v1/refunds",
  coupon: "/v1/coupons",
  payment_method: "/v1/payment_methods",
  balance_transaction: "/v1/balance_transactions",
  test_clock: "/v1/test_helpers/test_clocks"
};
function dashboardUrl(mode2, id = "") {
  const root = `https://dashboard.stripe.com${mode2 === "test" ? "/test" : ""}`;
  if (!id) return root;
  const k = kindOf(id);
  const page = {
    customer: "customers",
    subscription: "subscriptions",
    invoice: "invoices",
    payment_intent: "payments",
    charge: "payments",
    payout: "payouts",
    dispute: "disputes",
    product: "products",
    price: "prices",
    event: "events",
    checkout_session: "checkout/sessions",
    webhook_endpoint: "webhooks",
    coupon: "coupons",
    test_clock: "test-clocks"
  };
  const p = k ? page[k] : void 0;
  return p ? `${root}/${p}/${id}` : `${root}/search?query=${encodeURIComponent(id)}`;
}
var kindLabel = {
  customer: "Customer",
  subscription: "Subscription",
  invoice: "Invoice",
  payment_intent: "Payment",
  charge: "Payment",
  payout: "Payout",
  dispute: "Dispute",
  product: "Product",
  price: "Price",
  event: "Event",
  checkout_session: "Checkout session",
  webhook_endpoint: "Webhook endpoint",
  refund: "Refund",
  coupon: "Coupon",
  payment_method: "Payment method",
  balance_transaction: "Balance transaction",
  test_clock: "Test clock"
};
function eventText(type) {
  const s = type.replace(/^customer\.subscription\./, "subscription.").replace(/[._]/g, " ");
  return s[0].toUpperCase() + s.slice(1);
}
function eventTone(type) {
  if (/failed|dispute\.created|fraud|uncollectible|payment_action_required/.test(type)) return "red";
  if (/succeeded|\.paid$|completed|dispute\.closed|subscription\.created/.test(type)) return "green";
  if (/deleted|canceled|refunded|expired/.test(type)) return "amber";
  return "muted";
}

// metrics.ts
var RANGES = [
  { value: "7d", label: "7 days" },
  { value: "30d", label: "30 days" },
  { value: "90d", label: "3 months" },
  { value: "12m", label: "12 months" }
];
var DAY = 86400;
function dayStart(t) {
  const d = new Date(t * 1e3);
  d.setHours(0, 0, 0, 0);
  return Math.floor(d.getTime() / 1e3);
}
function buckets(range2, now = Date.now() / 1e3) {
  const out2 = [];
  if (range2 === "12m") {
    const d = new Date(now * 1e3);
    for (let i = 11; i >= 0; i--) {
      const s = new Date(d.getFullYear(), d.getMonth() - i, 1);
      const e = new Date(d.getFullYear(), d.getMonth() - i + 1, 1);
      out2.push({ start: s.getTime() / 1e3, end: Math.min(now, e.getTime() / 1e3), label: `${monthName(s.getMonth())}${s.getMonth() === 0 ? ` ${s.getFullYear()}` : ""}` });
    }
    return out2;
  }
  const today = dayStart(now);
  if (range2 === "90d") {
    const dow = (new Date(today * 1e3).getDay() + 6) % 7;
    const thisWeek = today - dow * DAY;
    for (let i = 12; i >= 0; i--) {
      const s = dayStartNear(thisWeek - i * 7 * DAY);
      out2.push({ start: s, end: Math.min(now, dayStartNear(s + 7 * DAY + 3600)), label: date(s) });
    }
    return out2;
  }
  const n = range2 === "7d" ? 7 : 30;
  for (let i = n - 1; i >= 0; i--) {
    const s = dayStartNear(today - i * DAY);
    out2.push({ start: s, end: Math.min(now, dayStartNear(s + DAY + 3600)), label: date(s) });
  }
  return out2;
}
var dayStartNear = (t) => dayStart(t + 3 * 3600);
function span(range2, now = Date.now() / 1e3) {
  const b = buckets(range2, now);
  const start2 = b[0].start;
  const len = now - start2;
  return { start: start2, prev: Math.floor(start2 - len) };
}
function at(bs, t) {
  if (t < bs[0].start || t >= bs[bs.length - 1].end + 1) return -1;
  let lo = 0;
  let hi = bs.length - 1;
  while (lo < hi) {
    const mid = lo + hi + 1 >> 1;
    if (bs[mid].start <= t) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}
var change = (now, before) => before > 0 ? (now - before) / before : now > 0 ? void 0 : NaN;
function mainCurrency(amounts, preferred = "") {
  if (preferred && amounts.has(preferred)) return preferred;
  let best = preferred || "usd";
  let most = -1;
  for (const [c, v] of amounts) if (Math.abs(v) > most) [best, most] = [c, Math.abs(v)];
  return best;
}
var NOT_NET = /* @__PURE__ */ new Set(["payout", "payout_reversal", "transfer", "transfer_reversal", "topup", "topup_reversal", "connect_collection_transfer"]);
function volume(txns, bs, prevStart, preferred = "") {
  const by = /* @__PURE__ */ new Map();
  for (const t of txns) if (t.reporting_category === "charge") by.set(t.currency, (by.get(t.currency) ?? 0) + t.amount);
  const currency2 = mainCurrency(by, preferred);
  const z = () => bs.map(() => 0);
  const v = { currency: currency2, others: [...by.keys()].filter((c) => c !== currency2), gross: z(), refunds: z(), fees: z(), net: z(), total: { gross: 0, refunds: 0, fees: 0, net: 0, disputes: 0 }, prev: { gross: 0, net: 0 } };
  const start2 = bs[0].start;
  for (const t of txns) {
    if (t.currency !== currency2 || NOT_NET.has(t.reporting_category)) continue;
    if (t.created < start2) {
      if (t.created >= prevStart) {
        if (t.reporting_category === "charge") v.prev.gross += t.amount;
        v.prev.net += t.net;
      }
      continue;
    }
    const i = at(bs, t.created);
    if (i < 0) continue;
    if (t.reporting_category === "charge") {
      v.gross[i] += t.amount;
      v.total.gross += t.amount;
    } else if (t.reporting_category === "refund" || t.reporting_category === "refund_failure") {
      v.refunds[i] += -t.amount;
      v.total.refunds += -t.amount;
    } else if (t.reporting_category === "dispute" || t.reporting_category === "dispute_reversal") v.total.disputes += -t.amount;
    v.fees[i] += t.fee;
    v.total.fees += t.fee;
    v.net[i] += t.net;
    v.total.net += t.net;
  }
  return v;
}
function failReason(c) {
  const code = c.outcome?.reason || c.failure_code || "";
  const words2 = {
    insufficient_funds: "Insufficient funds",
    card_declined: "Declined",
    generic_decline: "Declined",
    expired_card: "Expired card",
    incorrect_cvc: "Wrong CVC",
    incorrect_number: "Wrong number",
    processing_error: "Processing error",
    do_not_honor: "Do not honor",
    lost_card: "Lost card",
    stolen_card: "Stolen card",
    fraudulent: "Fraudulent",
    highest_risk_level: "Blocked: high risk",
    elevated_risk_level: "Blocked: elevated risk",
    authentication_required: "Needs authentication",
    card_velocity_exceeded: "Too many attempts"
  };
  return words2[code] ?? (code ? code.replace(/_/g, " ").replace(/^./, (x) => x.toUpperCase()) : c.outcome?.type === "blocked" ? "Blocked" : "Failed");
}
function payments(charges, bs, prevStart) {
  const z = () => bs.map(() => 0);
  const p = { succeeded: z(), failed: z(), total: { succeeded: 0, failed: 0, refunded: 0, disputed: 0 }, prev: { succeeded: 0, failed: 0 }, reasons: [] };
  const reasons = /* @__PURE__ */ new Map();
  const start2 = bs[0].start;
  for (const c of charges) {
    if (c.status === "pending") continue;
    const ok2 = c.status === "succeeded";
    if (c.created < start2) {
      if (c.created >= prevStart) ok2 ? p.prev.succeeded++ : p.prev.failed++;
      continue;
    }
    const i = at(bs, c.created);
    if (i < 0) continue;
    if (ok2) {
      p.succeeded[i]++;
      p.total.succeeded++;
      if (c.refunded) p.total.refunded++;
      if (c.disputed) p.total.disputed++;
    } else {
      p.failed[i]++;
      p.total.failed++;
      const r = failReason(c);
      reasons.set(r, (reasons.get(r) ?? 0) + 1);
    }
  }
  const tried = p.total.succeeded + p.total.failed;
  p.rate = tried ? p.total.succeeded / tried : void 0;
  p.reasons = [...reasons].map(([reason, count2]) => ({ reason, count: count2 })).sort((a, b) => b.count - a.count);
  return p;
}
var paying = (s) => s.status === "active" || s.status === "past_due";
function billingMonths(s) {
  const r = s.items.data[0]?.price.recurring;
  if (!r) return 1;
  return ({ day: 12 / 365, week: 12 / 52, month: 1, year: 12 }[r.interval] ?? 1) * Math.max(1, r.interval_count);
}
function subMonthly(s) {
  let v = 0;
  for (const it of s.items.data) v += monthly(it.price, it.quantity ?? 1);
  for (const d of s.discounts ?? []) {
    if (typeof d === "string" || !d.coupon) continue;
    if (d.end && d.end * 1e3 < Date.now()) continue;
    if (d.coupon.percent_off) v *= 1 - d.coupon.percent_off / 100;
    else if (d.coupon.amount_off && d.coupon.currency === s.currency) v = Math.max(0, v - d.coupon.amount_off / billingMonths(s));
  }
  return v;
}
function every(p) {
  const r = p.recurring;
  if (!r) return "";
  if (r.interval_count === 1) return { day: "daily", week: "weekly", month: "monthly", year: "yearly" }[r.interval];
  return `every ${r.interval_count} ${r.interval}s`;
}
var liveAt = (s, t) => s.start_date <= t && (!s.ended_at || s.ended_at > t) && s.status !== "incomplete" && s.status !== "incomplete_expired" && s.status !== "unpaid";
function recurring(subs, bs, preferred = "") {
  const by = /* @__PURE__ */ new Map();
  for (const s of subs) if (paying(s)) by.set(s.currency, (by.get(s.currency) ?? 0) + subMonthly(s));
  const currency2 = mainCurrency(by, preferred);
  const mine = subs.filter((s) => s.currency === currency2);
  const start2 = bs[0].start;
  const r = { currency: currency2, others: [...by.keys()].filter((c) => c !== currency2), mrr: 0, mrrBefore: 0, active: 0, trialing: 0, pastDue: 0, cancelling: 0, paused: 0, trialsEnded: 0, converted: 0, atStart: 0, series: [], mrrSeries: [], started: 0, ended: 0, plans: [], arpu: 0 };
  const plans = /* @__PURE__ */ new Map();
  for (const s of mine) {
    const m = subMonthly(s);
    if (paying(s)) {
      r.mrr += m;
      s.status === "past_due" ? r.pastDue++ : r.active++;
      if (s.cancel_at_period_end || s.cancel_at) r.cancelling++;
      const it = s.items.data[0];
      if (it) {
        const key2 = s.items.data.length > 1 ? s.items.data.map((x) => x.price.id).join("+") : it.price.id;
        const name = s.items.data.map((x) => productName(x.price.product) || x.price.nickname || x.price.id).join(" + ");
        const p = plans.get(key2) ?? { key: key2, name, price: s.items.data.length > 1 ? "" : priceText(it.price, it.quantity ?? 1), every: s.items.data.length > 1 ? "" : every(it.price), subscribers: 0, mrr: 0 };
        p.subscribers++;
        p.mrr += m;
        plans.set(key2, p);
      }
    } else if (s.status === "trialing") r.trialing++;
    else if (s.status === "paused") r.paused++;
    if (s.trial_end && s.trial_end >= start2 && s.trial_end * 1e3 <= Date.now()) {
      r.trialsEnded++;
      if (s.status === "active" || s.ended_at && s.ended_at > s.trial_end + 86400 && s.status === "canceled") r.converted++;
    }
    if (s.start_date >= start2 && s.status !== "incomplete" && s.status !== "incomplete_expired") r.started++;
    if (s.ended_at && s.ended_at >= start2 && s.status !== "incomplete_expired") r.ended++;
    if (payingAt(s, start2)) r.mrrBefore += m;
  }
  for (const b of bs) {
    const t = b.end;
    let n = 0;
    let m = 0;
    for (const s of mine) {
      if (!payingAt(s, t)) continue;
      n++;
      m += subMonthly(s);
    }
    r.series.push(n);
    r.mrrSeries.push(m);
  }
  const there = mine.filter((s) => payingAt(s, start2)).length;
  r.atStart = there;
  r.churn = there ? mine.filter((s) => payingAt(s, start2) && s.ended_at && s.ended_at >= start2).length / there : void 0;
  r.plans = [...plans.values()].sort((a, b) => b.mrr - a.mrr);
  const twins = new Set(r.plans.filter((p) => r.plans.some((o) => o !== p && o.name === p.name)));
  for (const p of twins) if (p.every) p.name = `${p.name}, ${p.every}`;
  r.arpu = r.active + r.pastDue ? r.mrr / (r.active + r.pastDue) : 0;
  return r;
}
var payingAt = (s, t) => liveAt(s, t) && (!s.trial_end || s.trial_end <= t) && !(s.status === "paused" && (s.trial_end ?? 0) <= t);
function customers(list2, bs, prevStart) {
  const series = bs.map(() => 0);
  let total = 0;
  let prev = 0;
  const start2 = bs[0].start;
  for (const c of list2) {
    if (c.created < start2) {
      if (c.created >= prevStart) prev++;
      continue;
    }
    const i = at(bs, c.created);
    if (i >= 0) {
      series[i]++;
      total++;
    }
  }
  return { series, total, prev };
}
function changeText(c) {
  if (c === void 0) return "New";
  if (!isFinite(c)) return "";
  const pct = Math.abs(c * 100);
  const t = pct >= 100 ? pct.toFixed(0) : pct >= 10 ? pct.toFixed(0) : pct.toFixed(1);
  return c > 0 ? `+${t}%` : c < 0 ? `−${t}%` : "0%";
}

// actions.ts
var key = () => `swarm-${crypto.randomUUID()}`;
function actionsOf(obj) {
  const id = obj?.id ?? "";
  const kind = kindOf(id);
  const out2 = [];
  if (kind === "subscription") {
    const s = obj;
    const live2 = s.status !== "canceled" && s.status !== "incomplete_expired";
    if (live2 && !s.cancel_at_period_end && !s.cancel_at)
      out2.push({ id: "cancel-at-end", title: "Cancel at period end", says: `cancels ${id} when its current period ends; it stays active until then`, run: (c) => req(c, "POST", `/v1/subscriptions/${id}`, { cancel_at_period_end: true }) });
    if (live2 && (s.cancel_at_period_end || s.cancel_at))
      out2.push({ id: "resume", title: "Don't cancel", says: `keeps ${id} going past its period's end, as it was`, run: (c) => req(c, "POST", `/v1/subscriptions/${id}`, s.cancel_at_period_end ? { cancel_at_period_end: false } : { cancel_at: null }) });
    if (s.status === "paused") out2.push({ id: "resume-paused", title: "Resume", says: `resumes ${id}, billing it from now`, run: (c) => req(c, "POST", `/v1/subscriptions/${id}/resume`, { billing_cycle_anchor: "now" }) });
    if (live2) out2.push({ id: "cancel-now", title: "Cancel now", says: `cancels ${id} at once, without a refund of what's left of its period`, danger: true, run: (c) => req(c, "DELETE", `/v1/subscriptions/${id}`) });
  }
  if (kind === "invoice") {
    const i = obj;
    if (i.status === "draft") {
      out2.push({ id: "finalize", title: "Finalize", says: `finalizes draft invoice ${id}, so it can be paid`, run: (c) => req(c, "POST", `/v1/invoices/${id}/finalize`, { auto_advance: true }) });
      out2.push({ id: "delete", title: "Delete draft", says: `deletes draft invoice ${id}`, danger: true, run: (c) => req(c, "DELETE", `/v1/invoices/${id}`) });
    }
    if (i.status === "open") {
      if (i.collection_method === "send_invoice") out2.push({ id: "send", title: "Send", says: `emails invoice ${i.number ?? id} to ${i.customer_email ?? "its customer"}`, run: (c) => req(c, "POST", `/v1/invoices/${id}/send`) });
      out2.push({ id: "pay", title: "Charge now", says: `charges invoice ${i.number ?? id}'s ${money(i.amount_remaining, i.currency)} to the customer's payment method now`, run: (c) => req(c, "POST", `/v1/invoices/${id}/pay`, {}, { idempotencyKey: key() }) });
      out2.push({ id: "uncollectible", title: "Mark uncollectible", says: `marks invoice ${i.number ?? id} uncollectible: no more attempts to collect it`, danger: true, run: (c) => req(c, "POST", `/v1/invoices/${id}/mark_uncollectible`) });
      out2.push({ id: "void", title: "Void", says: `voids invoice ${i.number ?? id}: it can't be paid or changed after`, danger: true, run: (c) => req(c, "POST", `/v1/invoices/${id}/void`) });
    }
  }
  if (kind === "charge" || kind === "payment_intent") {
    const ch = kind === "charge" ? obj : typeof obj.latest_charge === "object" ? obj.latest_charge : void 0;
    if (ch && ch.status === "succeeded" && !ch.refunded && ch.amount_refunded < ch.amount && !ch.disputed) {
      const left = ch.amount - ch.amount_refunded;
      out2.push({ id: "refund", title: ch.amount_refunded ? `Refund the rest (${money(left, ch.currency)})` : `Refund ${money(left, ch.currency)}`, says: `refunds ${money(left, ch.currency)} of ${ch.id} to ${customerLabel(ch.customer, ch.billing_details?.email || "the customer")}`, danger: true, run: (c) => refund(c, ch.id) });
    }
    if (kind === "payment_intent" && ["requires_payment_method", "requires_confirmation", "requires_action", "requires_capture", "processing"].includes(obj.status))
      out2.push({ id: "cancel-pi", title: "Cancel payment", says: `cancels payment ${id}`, danger: true, run: (c) => req(c, "POST", `/v1/payment_intents/${id}/cancel`) });
    if (ch && ch.status === "succeeded" && ch.captured === false) out2.push({ id: "capture", title: "Capture", says: `captures ${money(ch.amount, ch.currency)} of ${ch.id}`, run: (c) => ch.payment_intent ? req(c, "POST", `/v1/payment_intents/${idOf(ch.payment_intent)}/capture`) : req(c, "POST", `/v1/charges/${ch.id}/capture`) });
  }
  if (kind === "dispute" && disputeOpen(obj)) out2.push({ id: "accept", title: "Accept dispute", says: `accepts dispute ${id}: the ${money(obj.amount, obj.currency)} is lost, and it can't be contested after`, danger: true, run: (c) => req(c, "POST", `/v1/disputes/${id}/close`) });
  if (kind === "product") {
    out2.push(obj.active ? { id: "archive", title: "Archive", says: `archives product ${obj.name}: it can't be bought again until it's restored`, run: (c) => req(c, "POST", `/v1/products/${id}`, { active: false }) } : { id: "restore", title: "Restore", says: `restores product ${obj.name}`, run: (c) => req(c, "POST", `/v1/products/${id}`, { active: true }) });
  }
  if (kind === "price") out2.push(obj.active ? { id: "archive", title: "Archive", says: `archives price ${id}`, run: (c) => req(c, "POST", `/v1/prices/${id}`, { active: false }) } : { id: "restore", title: "Restore", says: `restores price ${id}`, run: (c) => req(c, "POST", `/v1/prices/${id}`, { active: true }) });
  if (kind === "webhook_endpoint" && obj.metadata?.swarm !== "forwarding")
    out2.push(obj.status === "disabled" ? { id: "enable", title: "Enable", says: `turns webhook endpoint ${obj.url} back on`, run: (c) => req(c, "POST", `/v1/webhook_endpoints/${id}`, { disabled: false }) } : { id: "disable", title: "Disable", says: `stops Stripe sending events to ${obj.url}`, danger: true, run: (c) => req(c, "POST", `/v1/webhook_endpoints/${id}`, { disabled: true }) });
  return out2;
}
function refund(c, charge, amount, reason) {
  return req(c, "POST", "/v1/refunds", { charge, amount, reason, metadata: { refunded_from: "swarm" } }, { idempotencyKey: key() });
}

// forward.ts
import { call, http, on, settings as settings2, storage, ui as ui2 } from "swarm";

// store.ts
import { settings, ui } from "swarm";
var PAGE = "stripe";
function keys() {
  try {
    const k = JSON.parse(String(settings.get("keys") || "{}"));
    return k && typeof k === "object" ? k : {};
  } catch {
    return {};
  }
}
function saveKeys(k) {
  settings.set({ keys: JSON.stringify(k) });
}
var STRIPE = "https://api.stripe.com";
function baseFor(key2) {
  const set = String(settings.get("apiBase") || STRIPE);
  return set === STRIPE || /FakeKeyForSwarmTests/.test(key2) ? set : STRIPE;
}
function mode() {
  const k = keys();
  const chosen = settings.get("mode") === "live" ? "live" : "test";
  if (k[chosen]) return chosen;
  return k.test ? "test" : k.live ? "live" : chosen;
}
function connOf(mo) {
  const key2 = keys()[mo];
  return key2 ? { key: key2, mode: mo, base: baseFor(key2) } : null;
}
var conn = () => connOf(mode());
function setMode(mo) {
  if (mo === mode()) return;
  settings.set({ mode: mo });
  syncNav();
  ui.update();
}
var accountName = () => keys().account?.name || "Stripe";
var currency = () => keys().account?.currency ?? "";
var message = (e) => e instanceof Error ? e.message : String(e);
var slot = () => ({ reading: false, err: "", at: 0 });
var side = () => ({ overview: /* @__PURE__ */ new Map(), balance: slot(), attention: slot(), lists: /* @__PURE__ */ new Map(), opened: /* @__PURE__ */ new Map() });
var found = () => ({ test: { ...slot(), q: "" }, live: { ...slot(), q: "" } });
var state = {
  sides: { test: side(), live: side() },
  /** The account's check as the page opens: its name, and the key still good. */
  checked: { test: 0, live: 0 }
};
var looking = ui.store(
  {
    range: "30d",
    searches: {},
    filters: {},
    found: found(),
    panes: /* @__PURE__ */ new Map()
  },
  { window: true, shallow: true }
);
var here = () => state.sides[mode()];
var everyWindow = (fn) => typeof ui.forEveryWindow === "function" ? ui.forEveryWindow(fn) : fn();
function forget() {
  state.sides = { test: side(), live: side() };
  everyWindow(() => {
    looking.found = found();
    looking.panes = /* @__PURE__ */ new Map();
  });
  productsRead = { test: 0, live: 0 };
  productsReading = {};
  productNames.clear();
  state.checked = { test: 0, live: 0 };
}
var STALE = 12e4;
var fresh = (s) => s.reading || Date.now() - s.at < STALE;
async function fill(s, read2, force = false) {
  if (s.reading || !force && s.at && Date.now() - s.at < STALE) return;
  s.reading = true;
  ui.update();
  try {
    s.value = await read2();
    s.err = "";
  } catch (e) {
    s.err = message(e);
  }
  s.reading = false;
  s.at = Date.now();
  ui.update();
  syncNav();
}
var MAX = { txns: 5e3, charges: 3e3, subs: 3e3, customers: 3e3 };
function overviewOf(range2) {
  const s = here().overview;
  let o = s.get(range2);
  if (!o) s.set(range2, o = slot());
  return o;
}
async function readSubscriptions(c, signal) {
  const statuses = ["active", "past_due", "trialing", "paused", "unpaid", "canceled"];
  const lists = await Promise.all(statuses.map((status) => all(c, "/v1/subscriptions", { status, "expand[]": "data.discounts" }, MAX.subs, signal)));
  return { items: lists.flatMap((l) => l.items), truncated: lists.some((l) => l.truncated) };
}
async function computeOverview(c, range2, signal) {
  const now = Date.now() / 1e3;
  const bs = buckets(range2, now);
  const { prev } = span(range2, now);
  const since = { "created[gte]": Math.floor(prev) };
  const [txns, , charges, subs, custs] = await Promise.all([
    all(c, "/v1/balance_transactions", since, MAX.txns, signal),
    readProducts(c, signal),
    all(c, "/v1/charges", { ...since, "expand[]": "data.customer" }, MAX.charges, signal),
    readSubscriptions(c, signal),
    all(c, "/v1/customers", since, MAX.customers, signal)
  ]);
  const cur = currency();
  const truncated = [txns.truncated ? `the newest ${count(MAX.txns)} transactions` : "", charges.truncated ? `the newest ${count(MAX.charges)} payments` : "", subs.truncated ? `the newest ${count(MAX.subs)} subscriptions of a status` : "", custs.truncated ? `the newest ${count(MAX.customers)} customers` : ""].filter(Boolean);
  return {
    range: range2,
    buckets: bs,
    volume: volume(txns.items, bs, prev, cur),
    payments: payments(charges.items, bs, prev),
    recurring: recurring(subs.items, bs, cur),
    customers: customers(custs.items, bs, prev),
    truncated,
    recent: charges.items.slice(0, 8)
  };
}
function readOverview(range2, force = false) {
  const c = conn();
  if (!c) return;
  return fill(overviewOf(range2), () => computeOverview(c, range2), force);
}
function readBalance(force = false) {
  const c = conn();
  if (!c) return;
  return fill(here().balance, () => req(c, "GET", "/v1/balance"), force);
}
function readAttention(force = false, mo = mode()) {
  const c = connOf(mo);
  if (!c) return;
  return fill(
    state.sides[mo].attention,
    async () => {
      const list2 = (path, p = {}) => req(c, "GET", path, { limit: 100, ...p }).then((r) => r.data);
      const weekAgo = Math.floor(Date.now() / 1e3) - 14 * 86400;
      const [disputes, pastDue, open, payouts, endpoints] = await Promise.all([
        list2("/v1/disputes"),
        list2("/v1/subscriptions", { status: "past_due", "expand[]": "data.customer" }),
        list2("/v1/invoices", { status: "open" }),
        list2("/v1/payouts", { limit: 20 }),
        list2("/v1/webhook_endpoints").catch(() => [])
      ]);
      const now = Date.now() / 1e3;
      return {
        disputes: disputes.filter(disputeOpen),
        pastDue,
        overdue: open.filter((i) => i.due_date && i.due_date < now || (i.attempt_count ?? 0) > 0 && !i.next_payment_attempt),
        payouts: payouts.filter((p) => p.status === "failed" && p.created > weekAgo),
        nextPayouts: payouts.filter((p) => p.status === "pending" || p.status === "in_transit").sort((a, b) => a.arrival_date - b.arrival_date),
        endpoints: endpoints.filter((e) => e.status === "disabled" && e.metadata?.swarm !== "forwarding")
      };
    },
    force
  );
}
function attentionCount() {
  const a = state.sides.live.attention.value;
  if (!a) return 0;
  return a.disputes.length + a.pastDue.length + a.overdue.length + a.payouts.length + a.endpoints.length;
}
async function readProducts(c, signal) {
  try {
    noteProducts((await all(c, "/v1/products", {}, 2e3, signal)).items);
  } catch {
  }
}
var productsRead = { test: 0, live: 0 };
var productsReading = {};
function knowProductsOf(c) {
  if (Date.now() - productsRead[c.mode] < 6e5) return productsReading[c.mode] ?? Promise.resolve();
  productsRead[c.mode] = Date.now();
  return productsReading[c.mode] = readProducts(c);
}
function knowProducts() {
  const c = conn();
  if (!c || Date.now() - productsRead[c.mode] < 6e5) return;
  void knowProductsOf(c).then(() => ui.update());
}
var LISTS = {
  payments: { path: "/v1/charges", own: true, params: () => ({ "expand[]": "data.customer" }) },
  customers: { path: "/v1/customers" },
  subscriptions: { path: "/v1/subscriptions", params: (f) => ({ status: f || "all", "expand[]": "data.customer" }) },
  invoices: { path: "/v1/invoices", params: (f) => f ? { status: f } : {} },
  payouts: { path: "/v1/payouts" },
  disputes: { path: "/v1/disputes" },
  products: { path: "/v1/products", params: (f) => ({ "expand[]": "data.default_price", ...f === "archived" ? { active: false } : f === "" ? {} : { active: true } }) },
  events: { path: "/v1/events", params: (f) => f ? { type: f } : {} },
  checkout: { path: "/v1/checkout/sessions", params: (f) => f ? { status: f } : {} },
  webhooks: { path: "/v1/webhook_endpoints" },
  coupons: { path: "/v1/coupons" }
};
var PAGE_SIZE = 50;
var filterOf = (name) => looking.filters[name] ?? (name === "products" ? "active" : "");
function listOf(name) {
  const l = here().lists;
  const filter = LISTS[name]?.own ? "" : filterOf(name);
  const key2 = filter ? `${name}
${filter}` : name;
  let s = l.get(key2);
  if (!s) l.set(key2, s = { ...slot(), more: false, filter });
  return s;
}
async function readList(name, opts = {}) {
  const c = conn();
  const def = LISTS[name];
  if (!c || !def) return;
  const s = listOf(name);
  if (s.reading) return;
  if (!opts.force && !opts.more && s.at && fresh(s)) return;
  s.reading = true;
  ui.update();
  try {
    const after = opts.more && s.value?.length ? s.value[s.value.length - 1].id : void 0;
    const r = await req(c, "GET", def.path, { ...def.params?.(s.filter) ?? {}, limit: PAGE_SIZE, starting_after: after });
    s.value = opts.more ? [...s.value ?? [], ...r.data] : r.data;
    s.more = r.has_more;
    s.err = "";
  } catch (e) {
    s.err = message(e);
  }
  s.reading = false;
  s.at = Date.now();
  ui.update();
}
function setFilter(name, filter) {
  if (filterOf(name) === filter) return;
  looking.filters[name] = filter;
  if (LISTS[name]?.own) return ui.update();
  void readList(name, { force: true });
}
var SEARCH_WAIT = 300;
var foundHere = () => looking.found[mode()];
function findCustomers(q) {
  const f = foundHere();
  q = q.trim();
  if (f.q === q) return;
  f.q = q;
  if (f.typing) clearTimeout(f.typing);
  if (!q) {
    f.value = void 0;
    f.reading = false;
    return ui.update();
  }
  f.reading = true;
  f.typing = setTimeout(() => void searchNow(q), SEARCH_WAIT);
}
async function searchNow(q) {
  const c = conn();
  const f = foundHere();
  if (!c || f.q !== q) return;
  const esc = q.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
  try {
    let found2;
    try {
      found2 = await search(c, "/v1/customers/search", `name~"${esc}" OR email~"${esc}"`, 50);
    } catch (e) {
      if (!(e instanceof StripeError) || e.status !== 400) throw e;
      found2 = (await req(c, "GET", "/v1/customers", { email: q, limit: 50 })).data;
    }
    if (f.q === q) {
      f.value = found2;
      f.err = "";
    }
  } catch (e) {
    if (f.q === q) f.err = message(e);
  }
  if (f.q === q) f.reading = false;
  ui.update();
}
var KEEP = 40;
function openedOf(id) {
  const o = here().opened;
  let s = o.get(id);
  if (s) {
    o.delete(id);
    o.set(id, s);
    return s;
  }
  s = { related: {}, reading: false, err: "", at: 0 };
  o.set(id, s);
  while (o.size > KEEP) o.delete(o.keys().next().value);
  return s;
}
function paneOf(id) {
  const ps = looking.panes;
  let p = ps.get(id);
  if (p) ps.delete(id);
  else p = { raw: false, busy: "" };
  ps.set(id, p);
  while (ps.size > KEEP) ps.delete(ps.keys().next().value);
  return p;
}
var EXPAND = {
  customer: ["invoice_settings.default_payment_method"],
  subscription: ["customer", "latest_invoice", "default_payment_method", "discounts"],
  invoice: ["customer"],
  payment_intent: ["latest_charge", "latest_charge.balance_transaction", "customer"],
  charge: ["customer", "balance_transaction", "refunds"],
  dispute: ["charge"],
  product: ["default_price"],
  price: ["product"],
  checkout_session: ["line_items", "customer"]
};
async function readObject(id, force = false) {
  const c = conn();
  const kind = kindOf(id);
  const o = openedOf(id);
  if (!c) return;
  if (!kind) {
    const err = `${id} isn't an id the page opens.`;
    if (o.err !== err) {
      o.err = err;
      ui.update();
    }
    return;
  }
  if (o.reading || !force && o.at && Date.now() - o.at < STALE) return;
  o.reading = true;
  ui.update();
  try {
    const obj = await req(c, "GET", `${pathOf[kind]}/${encodeURIComponent(id)}`, { "expand[]": EXPAND[kind] });
    const related = await relatedOf(c, kind, obj);
    o.obj = obj;
    o.related = related;
    o.err = "";
  } catch (e) {
    o.err = e instanceof StripeError && e.status === 404 ? `There's no ${kindLabel[kind].toLowerCase()} ${id} in ${c.mode} mode.` : message(e);
  }
  o.reading = false;
  o.at = Date.now();
  ui.update();
}
async function relatedOf(c, kind, obj) {
  const list2 = (path, p) => req(c, "GET", path, { limit: 20, ...p }).then(
    (r) => r.data,
    () => []
  );
  if (kind === "customer") {
    const [subs, invoices, charges, methods] = await Promise.all([
      list2("/v1/subscriptions", { customer: obj.id, status: "all" }),
      list2("/v1/invoices", { customer: obj.id }),
      list2("/v1/charges", { customer: obj.id }),
      list2(`/v1/customers/${obj.id}/payment_methods`, {})
    ]);
    return { subs, invoices, charges, methods };
  }
  if (kind === "subscription") {
    const live2 = obj.status !== "canceled" && obj.status !== "incomplete_expired";
    const [invoices, upcoming] = await Promise.all([
      list2("/v1/invoices", { subscription: obj.id, limit: 12 }),
      live2 && !obj.pause_collection ? req(c, "POST", "/v1/invoices/create_preview", { subscription: obj.id }).catch(() => void 0) : Promise.resolve(void 0)
    ]);
    return { invoices, upcoming };
  }
  if (kind === "payout") return { txns: await list2("/v1/balance_transactions", { payout: obj.id, limit: 50, "expand[]": "data.source" }) };
  if (kind === "product") return { prices: await list2("/v1/prices", { product: obj.id, limit: 50 }) };
  if (kind === "event") return {};
  if (kind === "charge" || kind === "payment_intent") {
    const charge = kind === "charge" ? obj : obj.latest_charge;
    const pi = kind === "charge" ? obj.payment_intent : obj.id;
    const [disputes, invoice] = await Promise.all([
      charge?.disputed ? list2("/v1/disputes", { charge: charge.id }) : Promise.resolve([]),
      pi ? list2("/v1/invoice_payments", { "payment[type]": "payment_intent", "payment[payment_intent]": typeof pi === "string" ? pi : pi.id, limit: 1 }) : Promise.resolve([])
    ]);
    return { disputes, invoice: invoice[0]?.invoice };
  }
  return {};
}
function changed(id, mo = mode()) {
  const s = state.sides[mo];
  const o = s.opened.get(id);
  if (o) o.at = 0;
  for (const l of s.lists.values()) l.at = 0;
  for (const v of s.overview.values()) v.at = 0;
  s.attention.at = 0;
  s.balance.at = 0;
}
function navItems() {
  const a = here().attention.value;
  const open = a?.disputes.length ?? 0;
  return [
    { id: "home", title: "Home", icon: "house", path: "" },
    { id: "payments", title: "Payments", icon: "credit-card", path: "payments" },
    { id: "customers", title: "Customers", icon: "users", path: "customers" },
    { id: "subscriptions", title: "Subscriptions", icon: "subscription", path: "subscriptions", badge: a?.pastDue.length ? String(a.pastDue.length) : void 0 },
    { id: "invoices", title: "Invoices", icon: "invoice", path: "invoices", badge: a?.overdue.length ? String(a.overdue.length) : void 0 },
    { id: "products", title: "Product catalog", icon: "tag", path: "products" },
    { id: "checkout", title: "Checkout", icon: "cart-shopping", path: "checkout" },
    { id: "balance", title: "Balance & payouts", icon: "bank-statement", path: "balance" },
    { id: "disputes", title: "Disputes", icon: "gavel", path: "disputes", badge: open ? String(open) : void 0 },
    { id: "events", title: "Events", icon: "list", path: "events", section: "Developers" },
    { id: "webhooks", title: "Webhooks", icon: "webhook", path: "webhooks", section: "Developers" }
  ];
}
function syncNav() {
  try {
    ui.navItems(PAGE, conn() ? navItems() : [{ id: "setup", title: "Connect Stripe", icon: "plus", path: "" }]);
    const n = attentionCount();
    ui.navBadge(PAGE, n ? { text: String(n) } : null);
  } catch {
  }
}

// sign.ts
var takes = (f, type) => f.events.some((e) => e === "*" || e === type || e.endsWith(".*") && type.startsWith(e.slice(0, -1)));
var enc = new TextEncoder();
async function hmac(secret, text) {
  const key2 = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", key2, enc.encode(text)));
  return [...sig].map((x) => x.toString(16).padStart(2, "0")).join("");
}
async function sign(secret, body2, t = Math.floor(Date.now() / 1e3)) {
  return `t=${t},v1=${await hmac(secret, `${t}.${body2}`)}`;
}
var TOLERANCE = 300;
async function verify(header, body2, secret, now = Math.floor(Date.now() / 1e3)) {
  const parts = header.split(",").map((p) => p.trim().split("="));
  const t = Number(parts.find(([k]) => k === "t")?.[1]);
  const sigs = parts.filter(([k]) => k === "v1").map(([, v]) => v ?? "");
  if (!t || !sigs.length || Math.abs(now - t) > TOLERANCE) return false;
  const want = await hmac(secret, `${t}.${body2}`);
  return sigs.some((s) => s.length === want.length && [...s].reduce((d, ch, i) => d | ch.charCodeAt(0) ^ want.charCodeAt(i), 0) === 0);
}

// forward.ts
function kept() {
  try {
    return JSON.parse(String(settings2.get("forwarding") || "{}")) ?? {};
  } catch {
    return {};
  }
}
var keep = (k) => settings2.set({ forwarding: JSON.stringify(k) });
function signingSecret() {
  const k = kept();
  if (k.signing) return k.signing;
  const b = crypto.getRandomValues(new Uint8Array(32));
  k.signing = "whsec_" + [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
  keep(k);
  return k.signing;
}
function newSigningSecret() {
  const k = kept();
  delete k.signing;
  keep(k);
  return signingSecret();
}
var fwd = {
  list: [],
  deliveries: /* @__PURE__ */ new Map(),
  counts: /* @__PURE__ */ new Map(),
  /** The endpoint as it stands: on, off, or what went wrong making it. */
  endpoint: { status: "", err: "", url: "" },
  /** Forwards being sent to right now, by id. */
  sending: /* @__PURE__ */ new Set(),
  /**
   * Whether Stripe takes Stripe's events: it may receive HTTP, which is
   * optional, as it started. Off, forwarding is, and says what it needs;
   * Swarm starts Stripe again as HTTP is granted or taken back, so it
   * holds while Stripe runs.
   */
  routed: true
};
var NEEDS_HTTP = "Forwarding webhooks needs Stripe's Receive HTTP requests permission: grant it in Plugins, Stripe, Permissions.";
var KEEP2 = 30;
function remembered(project) {
  return (storage.get("projects") ?? {})[project];
}
var stripeProjects = () => Object.keys(storage.get("projects") ?? {});
function remember(project, r) {
  if (!project) return;
  const all2 = storage.get("projects") ?? {};
  all2[project] = r;
  storage.set("projects", all2);
}
var save = () => storage.set("forwards", fwd.list);
function urlProblem(raw) {
  let u;
  try {
    u = new URL(/^https?:\/\//.test(raw) ? raw : `http://${raw}`);
  } catch {
    return `${raw} isn't an address: give one as localhost:3000/webhooks/stripe.`;
  }
  if (!["localhost", "127.0.0.1", "[::1]"].includes(u.hostname)) return `Forwarding goes to this computer's dev servers only: give localhost:PORT/path, not ${u.hostname}.`;
  return "";
}
var normalUrl = (raw) => {
  const u = new URL(/^https?:\/\//.test(raw) ? raw : `http://${raw}`);
  return u.toString();
};
var forwardsOf = (thread) => fwd.list.filter((f) => f.thread === thread);
function testConn() {
  const c = connOf("test");
  if (!c) throw new Error("Forwarding needs a test-mode key: give one in Settings, Stripe.");
  return c;
}
async function publicUrl() {
  let u;
  try {
    u = await http.publicUrl("/webhook");
  } catch (e) {
    throw new Error(`Stripe can't reach Swarm: ${message(e)}. Grant Stripe "Take requests from the internet" in Settings, Plugins.`);
  }
  if (!u) throw new Error("Stripe can't reach Swarm: Swarm's public addresses are off, or Coldspire's relay can't be reached. Turn them on in Settings, General, and try again.");
  return u;
}
var chain = Promise.resolve();
function serial(fn) {
  const next = chain.then(fn, fn);
  chain = next.catch(() => void 0);
  return next;
}
var ensureEndpoint = () => serial(ensureNow);
async function ensureNow() {
  const c = testConn();
  const url = await publicUrl();
  const k = kept();
  const account = keys().account?.id ?? "";
  let ep;
  if (k.endpoint && k.account === account) {
    try {
      ep = await req(c, "GET", `/v1/webhook_endpoints/${k.endpoint}`);
    } catch (e) {
      if (!(e instanceof StripeError) || e.status !== 404) throw e;
    }
  }
  if (ep && k.secret) {
    if (ep.url !== url || ep.status !== "enabled") ep = await req(c, "POST", `/v1/webhook_endpoints/${ep.id}`, { url, disabled: false });
  } else {
    ep = await req(c, "POST", "/v1/webhook_endpoints", {
      url,
      "enabled_events[]": "*",
      description: "Swarm: forwards test events to threads' dev servers. Swarm turns it on and off; delete it to stop.",
      metadata: { swarm: "forwarding" }
    });
    k.secret = ep.secret;
  }
  k.endpoint = ep.id;
  k.url = url;
  k.account = account;
  keep(k);
  fwd.endpoint = { status: "on", err: "", url };
}
var pause = () => serial(() => fwd.list.length ? Promise.resolve() : disable());
var suspend = () => serial(disable);
async function disable() {
  const k = kept();
  const c = connOf("test");
  if (!k.endpoint || !c) return;
  try {
    await req(c, "POST", `/v1/webhook_endpoints/${k.endpoint}`, { disabled: true });
    fwd.endpoint = { status: "off", err: "", url: k.url ?? "" };
  } catch (e) {
    if (e instanceof StripeError && e.status === 404) fwd.endpoint = { status: "off", err: "", url: "" };
  }
  ui2.update();
}
async function listen(thread, project, url, events2 = ["*"]) {
  if (!fwd.routed) throw new Error(NEEDS_HTTP);
  const p = urlProblem(url);
  if (p) throw new Error(p);
  testConn();
  const u = normalUrl(url);
  let warn = "";
  try {
    await ensureEndpoint();
  } catch (e) {
    if (e instanceof StripeError) throw e;
    warn = message(e);
    fwd.endpoint = { status: "error", err: warn, url: "" };
  }
  signingSecret();
  let f = fwd.list.find((x) => x.thread === thread && x.url === u);
  if (f) f.events = events2;
  else {
    f = { id: `fw_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, thread, project, url: u, events: events2, created: Date.now() };
    fwd.list.push(f);
  }
  save();
  remember(project, { url: u, events: events2 });
  ui2.update();
  syncNav();
  return { forward: f, warn };
}
async function stop(thread, url) {
  const u = url ? normalUrl(url) : void 0;
  const gone = fwd.list.filter((f) => f.thread === thread && (!u || f.url === u));
  if (!gone.length) return 0;
  fwd.list = fwd.list.filter((f) => !gone.includes(f));
  for (const f of gone) {
    fwd.deliveries.delete(f.id);
    fwd.counts.delete(f.id);
  }
  save();
  ui2.update();
  if (!fwd.list.length) await pause();
  return gone.length;
}
var DELIVERY_TIMEOUT = 2e4;
async function deliver(f, body2, ev, replay2 = false) {
  const started = Date.now();
  const d = { event: ev.id, type: ev.type, at: started, status: 0, ms: 0, error: "", body: "", replay: replay2 };
  fwd.sending.add(f.id);
  ui2.update();
  try {
    const res = await fetch(f.url, {
      method: "POST",
      headers: { "Content-Type": "application/json; charset=utf-8", "Stripe-Signature": await sign(signingSecret(), body2), "User-Agent": "Stripe/1.0 (+https://stripe.com/docs/webhooks)" },
      body: body2,
      signal: AbortSignal.timeout(DELIVERY_TIMEOUT)
    });
    d.status = res.status;
    d.body = (await res.text()).slice(0, 600);
  } catch (e) {
    const m = message(e);
    d.error = /abort|timeout/i.test(m) ? `No answer in ${DELIVERY_TIMEOUT / 1e3} seconds.` : /refused|connect/i.test(m) ? `Nothing answers at ${f.url}: is the dev server running?` : m;
  }
  d.ms = Date.now() - started;
  fwd.sending.delete(f.id);
  if (!fwd.list.includes(f)) return d;
  const list2 = fwd.deliveries.get(f.id) ?? [];
  list2.unshift(d);
  if (list2.length > KEEP2) list2.length = KEEP2;
  fwd.deliveries.set(f.id, list2);
  const n = fwd.counts.get(f.id) ?? { ok: 0, failed: 0 };
  ok(d) ? n.ok++ : n.failed++;
  fwd.counts.set(f.id, n);
  ui2.update();
  return d;
}
var ok = (d) => d.status >= 200 && d.status < 300;
async function onWebhook(req2) {
  const body2 = req2.body ?? "";
  const header = Object.entries(req2.headers).find(([k2]) => k2.toLowerCase() === "stripe-signature")?.[1] ?? "";
  const k = kept();
  if (!k.secret || !await verify(header, body2, k.secret)) return { status: 400, body: "bad signature" };
  let ev;
  try {
    ev = JSON.parse(body2);
  } catch {
    return { status: 400, body: "not JSON" };
  }
  if (ev.livemode) return { status: 200, body: "live events aren't forwarded" };
  if (!connOf("test")) return { status: 200, body: "forwarding is off: no test key" };
  for (const f of fwd.list) if (takes(f, ev.type)) void deliver(f, body2, ev);
  return { status: 200, headers: { "Content-Type": "application/json" }, body: '{"received":true}' };
}
async function replay(thread, eventId, url) {
  const targets = forwardsOf(thread).filter((f) => !url || f.url === normalUrl(url));
  if (!fwd.routed) throw new Error(NEEDS_HTTP);
  if (!targets.length) throw new Error(url ? `This thread doesn't forward to ${url}.` : "This thread forwards no webhooks: start with swarm stripe listen URL.");
  const ev = await req(testConn(), "GET", `/v1/events/${encodeURIComponent(eventId)}`);
  const body2 = JSON.stringify(ev, null, 2);
  return Promise.all(targets.map(async (f) => ({ forward: f, delivery: await deliver(f, body2, ev, true) })));
}
async function sweep() {
  if (!fwd.list.length) return;
  let threads;
  try {
    threads = await call("Threads", {});
  } catch {
    return;
  }
  const alive = new Set(threads.filter((t) => !t.archived).map((t) => t.id));
  for (const t of new Set(fwd.list.map((f) => f.thread))) if (!alive.has(t)) await stop(t);
}
async function startForwarding() {
  try {
    http.route("POST", "/webhook", onWebhook, { auth: "none" });
  } catch (e) {
    if (!/ may not .*: grant it in Plugins/.test(message(e))) throw e;
    fwd.routed = false;
    return;
  }
  fwd.list = (storage.get("forwards") ?? []).filter((f) => f && f.id && f.thread && f.url);
  on("event", (e) => {
    if ((e.type === "thread.archived" || e.type === "thread.deleted") && e.thread && forwardsOf(e.thread).length) void stop(e.thread);
  });
  await sweep();
  if (fwd.list.length) {
    try {
      await ensureEndpoint();
    } catch (e) {
      fwd.endpoint = { status: "error", err: message(e), url: "" };
    }
  } else if (kept().endpoint) fwd.endpoint = { status: "off", err: "", url: kept().url ?? "" };
  ui2.update();
}
var isOurs = (e) => e.id === kept().endpoint || e.metadata?.swarm === "forwarding";
var retireEndpoint = () => serial(async () => {
  const k = kept();
  const c = connOf("test");
  if (k.endpoint && c) {
    try {
      await req(c, "DELETE", `/v1/webhook_endpoints/${k.endpoint}`);
    } catch {
    }
  }
  forgetEndpoint();
});
function stopAll() {
  fwd.list = [];
  fwd.deliveries.clear();
  fwd.counts.clear();
  save();
  ui2.update();
}
function forgetEndpoint() {
  const k = kept();
  delete k.endpoint;
  delete k.secret;
  delete k.url;
  delete k.account;
  keep(k);
  fwd.endpoint = { status: "", err: "", url: "" };
}

// triggers.ts
var meta = { swarm_trigger: "true" };
var post = (x, path, p = {}) => req(x.c, "POST", path, { metadata: meta, ...p }, { signal: x.signal });
async function customer(x, pm, extra = {}) {
  return post(x, "/v1/customers", {
    name: "Swarm test customer",
    email: `swarm+${Date.now().toString(36)}@example.com`,
    ...pm ? { payment_method: pm, invoice_settings: { default_payment_method: pm } } : {},
    ...extra
  });
}
async function price(x) {
  if (x.price) return x.price;
  const found2 = await req(x.c, "GET", "/v1/prices", { "lookup_keys[]": "swarm_trigger_monthly", limit: 1 });
  if (found2.data[0]) return found2.data[0].id;
  const p = await post(x, "/v1/prices", { currency: "usd", unit_amount: 800, recurring: { interval: "month" }, lookup_key: "swarm_trigger_monthly", product_data: { name: "Swarm test plan", metadata: meta } });
  return p.id;
}
async function subscribe(x, cus, extra = {}) {
  return post(x, "/v1/subscriptions", { customer: cus, items: [{ price: await price(x) }], ...extra });
}
async function declined(x, pm) {
  try {
    const pi = await post(x, "/v1/payment_intents", { amount: 2e3, currency: "usd", payment_method: pm, confirm: true, automatic_payment_methods: { enabled: true, allow_redirects: "never" }, description: "Swarm trigger: declined" });
    return pi.id;
  } catch (e) {
    if (e instanceof StripeError && e.status === 402) return "";
    throw e;
  }
}
async function paid(x, pm = "pm_card_visa", amount = 2e3) {
  return post(x, "/v1/payment_intents", { amount, currency: "usd", payment_method: pm, confirm: true, automatic_payment_methods: { enabled: true, allow_redirects: "never" }, description: "Swarm trigger" });
}
async function advance(x, clock2, to) {
  await req(x.c, "POST", `/v1/test_helpers/test_clocks/${clock2}/advance`, { frozen_time: to }, { signal: x.signal });
  for (let i = 0; i < 60; i++) {
    await new Promise((r) => setTimeout(r, 2e3));
    const c = await req(x.c, "GET", `/v1/test_helpers/test_clocks/${clock2}`, {}, { signal: x.signal });
    if (c.status === "ready") return;
    if (c.status === "internal_failure") throw new Error("Stripe's test clock failed to advance.");
  }
  throw new Error("Stripe's test clock is still advancing after two minutes: its events come as it finishes.");
}
var TRIGGERS = [
  {
    name: "payment_intent.succeeded",
    summary: "A card payment of $20.00 that succeeds",
    run: async (x) => {
      const pi = await paid(x);
      return { objects: [{ id: pi.id, what: "payment" }], events: ["payment_intent.created", "charge.succeeded", "payment_intent.succeeded"] };
    }
  },
  {
    name: "payment_intent.payment_failed",
    summary: "A card payment that's declined",
    run: async (x) => {
      const id = await declined(x, "pm_card_chargeDeclined");
      return { objects: id ? [{ id, what: "payment" }] : [], events: ["payment_intent.created", "charge.failed", "payment_intent.payment_failed"] };
    }
  },
  {
    name: "charge.refunded",
    summary: "A payment, then refunded in full",
    run: async (x) => {
      const pi = await paid(x);
      const r = await post(x, "/v1/refunds", { payment_intent: pi.id });
      return { objects: [{ id: pi.id, what: "payment" }, { id: r.id, what: "refund" }], events: ["charge.succeeded", "payment_intent.succeeded", "refund.created", "charge.refunded"] };
    }
  },
  {
    name: "charge.dispute.created",
    summary: "A payment the cardholder disputes",
    run: async (x) => {
      const pi = await paid(x, "pm_card_createDispute");
      return { objects: [{ id: pi.id, what: "payment" }], events: ["charge.succeeded", "charge.dispute.created"], note: "The dispute comes a few seconds after the payment." };
    }
  },
  {
    name: "customer.created",
    summary: "A new customer",
    run: async (x) => {
      const c = await customer(x);
      return { objects: [{ id: c.id, what: "customer" }], events: ["customer.created"] };
    }
  },
  {
    name: "customer.updated",
    summary: "A customer, then their name changed",
    run: async (x) => {
      const c = await customer(x);
      await post(x, `/v1/customers/${c.id}`, { name: "Swarm test customer (renamed)" });
      return { objects: [{ id: c.id, what: "customer" }], events: ["customer.created", "customer.updated"] };
    }
  },
  {
    name: "customer.deleted",
    summary: "A customer, then deleted",
    run: async (x) => {
      const c = await customer(x);
      await req(x.c, "DELETE", `/v1/customers/${c.id}`, {}, { signal: x.signal });
      return { objects: [{ id: c.id, what: "customer" }], events: ["customer.created", "customer.deleted"] };
    }
  },
  {
    name: "customer.subscription.created",
    summary: "A customer with a card subscribes, and the first invoice is paid",
    run: async (x) => {
      const c = await customer(x, "pm_card_visa");
      const s = await subscribe(x, c.id);
      return { objects: [{ id: c.id, what: "customer" }, { id: s.id, what: "subscription" }], events: ["customer.created", "customer.subscription.created", "invoice.created", "invoice.finalized", "invoice.paid", "invoice.payment_succeeded", "payment_intent.succeeded"] };
    }
  },
  {
    name: "customer.subscription.updated",
    summary: "A subscription, then set to cancel at its period's end",
    run: async (x) => {
      const c = await customer(x, "pm_card_visa");
      const s = await subscribe(x, c.id);
      await post(x, `/v1/subscriptions/${s.id}`, { cancel_at_period_end: true });
      return { objects: [{ id: s.id, what: "subscription" }], events: ["customer.subscription.created", "invoice.paid", "customer.subscription.updated"] };
    }
  },
  {
    name: "customer.subscription.deleted",
    summary: "A subscription, then canceled at once",
    run: async (x) => {
      const c = await customer(x, "pm_card_visa");
      const s = await subscribe(x, c.id);
      await req(x.c, "DELETE", `/v1/subscriptions/${s.id}`, {}, { signal: x.signal });
      return { objects: [{ id: s.id, what: "subscription" }], events: ["customer.subscription.created", "invoice.paid", "customer.subscription.deleted"] };
    }
  },
  {
    name: "customer.subscription.trial_will_end",
    summary: "A subscription whose trial ends in two days",
    run: async (x) => {
      const c = await customer(x, "pm_card_visa");
      const s = await subscribe(x, c.id, { trial_end: Math.floor(Date.now() / 1e3) + 2 * 86400 });
      return { objects: [{ id: s.id, what: "subscription" }], events: ["customer.subscription.created", "customer.subscription.trial_will_end"], note: "Stripe sends trial_will_end a moment after the subscription's made, as its trial ends within three days." };
    }
  },
  {
    name: "invoice.payment_failed",
    summary: "A subscription whose card is declined on its first invoice",
    run: async (x) => {
      const c = await customer(x, "pm_card_chargeCustomerFail");
      const s = await subscribe(x, c.id, { payment_behavior: "allow_incomplete" });
      return { objects: [{ id: c.id, what: "customer" }, { id: s.id, what: "subscription" }], events: ["customer.subscription.created", "invoice.created", "invoice.finalized", "invoice.payment_failed", "payment_intent.payment_failed"] };
    }
  },
  {
    name: "invoice.payment_action_required",
    summary: "A subscription whose card asks for 3-D Secure",
    run: async (x) => {
      const c = await customer(x, "pm_card_authenticationRequired");
      const s = await subscribe(x, c.id, { payment_behavior: "allow_incomplete" });
      return { objects: [{ id: s.id, what: "subscription" }], events: ["customer.subscription.created", "invoice.payment_action_required", "payment_intent.requires_action"] };
    }
  },
  {
    name: "subscription.renewal",
    summary: "A subscription on a test clock, moved a month on: it renews and its new invoice is paid",
    run: async (x) => {
      const now = Math.floor(Date.now() / 1e3);
      const clock2 = await req(x.c, "POST", "/v1/test_helpers/test_clocks", { frozen_time: now, name: "Swarm renewal" }, { signal: x.signal });
      const c = await customer(x, "pm_card_visa", { test_clock: clock2.id });
      const s = await subscribe(x, c.id);
      const p = await req(x.c, "GET", `/v1/prices/${s.items.data[0].price.id}`, {}, { signal: x.signal });
      const days = { day: 1, week: 7, month: 31, year: 366 }[p.recurring?.interval ?? "month"] * (p.recurring?.interval_count ?? 1);
      await advance(x, clock2.id, now + (days + 1) * 86400);
      return { objects: [{ id: clock2.id, what: "test clock" }, { id: s.id, what: "subscription" }], events: ["invoice.upcoming", "invoice.created", "invoice.finalized", "invoice.paid", "customer.subscription.updated"], note: "The clock stays in the test account; delete it in the dashboard's test clocks to clean up its customer." };
    }
  },
  {
    name: "checkout.session.completed",
    summary: "A Checkout session to pay with a test card: its completed event comes once it's paid",
    run: async (x) => {
      const s = await post(x, "/v1/checkout/sessions", {
        mode: "payment",
        line_items: [{ quantity: 1, price_data: { currency: "usd", unit_amount: 2e3, product_data: { name: "Swarm test checkout" } } }],
        success_url: "https://example.com/success"
      });
      return {
        objects: [{ id: s.id, what: "checkout session" }],
        events: ["checkout.session.completed"],
        note: `Stripe's API can't pay a Checkout session: open ${s.url} (the browser tool can) and pay with card 4242 4242 4242 4242, any future date and CVC. Or send an earlier one again: swarm stripe replay --type checkout.session.completed.`
      };
    }
  }
];
var triggerOf = (name) => TRIGGERS.find((t) => t.name === name || t.name.replace(/^customer\./, "") === name);
async function trigger(c, name, opts = {}) {
  if (c.mode !== "test") throw new Error("Triggers are test mode's: they make real charges.");
  const t = triggerOf(name);
  if (!t) throw new Error(`No trigger ${name}: swarm stripe trigger --list lists them.`);
  return t.run({ c, price: opts.price, signal: opts.signal });
}

// cli.ts
var live = { live: { type: "boolean", description: "Live mode: real customers and money. Without it, test mode." } };
var json = { json: { type: "boolean", description: "Print JSON, for a script or another command to read." } };
function need(_io, input) {
  const mo = input.options.live ? "live" : "test";
  const c = connOf(mo);
  if (!c) {
    const other = connOf(mo === "live" ? "test" : "live");
    throw new PluginCliError(`Stripe has no ${mo} key.`, { code: "not_connected", hint: other ? mo === "live" ? "Leave out --live for test mode, or ask the user for a live key in Settings, Stripe." : "Add --live for live mode, or ask the user for a test key in Settings, Stripe." : "Ask the user to connect Stripe: Settings, Stripe." });
  }
  return c;
}
function guard(fn) {
  return async (input, io) => {
    try {
      return await fn(input, io);
    } catch (e) {
      if (e instanceof StripeError && e.approval)
        throw new PluginCliError(`${e.message}${e.approval.url ? `
The user approves or rejects it here: ${e.approval.url}` : ""}`, { code: "approval_required", hint: `Tell the user it waits on them in Stripe, and don't run it again: each run asks anew. swarm stripe approval ${e.approval.id} says how it stands.` });
      if (e instanceof StripeError) throw new PluginCliError(e.message, { code: e.code || e.type || (e.status === 401 ? "unauthorized" : "stripe_error"), hint: e.param ? `About ${e.param}.` : "" });
      if (e instanceof Error && !e.code) throw new PluginCliError(e.message, { code: "failed" });
      throw e;
    }
  };
}
async function allow(io, c, what) {
  if (c.mode === "test" || io.user) return;
  if (!io.thread) throw new PluginCliError("A live change needs the user's yes, and this command line has no thread to ask it in.", { code: "needs_user", hint: "Ask the user to run it in a terminal of Swarm's." });
  const shown = what.length > 400 ? `${what.slice(0, 400)}…` : what;
  const q = ui3.ask(io.thread, {
    title: "Live Stripe change",
    icon: "stripe:logo",
    render: ({ answer }) => ui3.h(
      ui3.box,
      { style: { gap: 10 } },
      ui3.h(ui3.text, { style: { whiteSpace: "normal" } }, "The agent wants to:"),
      ui3.h(ui3.text, { selectable: true, style: { whiteSpace: "pre-wrap", fontFamily: "mono", fontSize: 12, padding: "6 8", borderRadius: "control", backgroundColor: "field" } }, shown),
      ui3.h(ui3.text, { style: { fontSize: "small", color: "amber", whiteSpace: "normal" } }, "This is live mode: a real customer and real money."),
      ui3.h(
        ui3.box,
        { style: { flexDirection: "row", gap: 8 } },
        ui3.h(ui3.button, { kind: "primary", onClick: () => answer?.("allow") }, "Allow"),
        ui3.h(ui3.button, { kind: "secondary", onClick: () => answer?.("deny") }, "Deny")
      )
    )
  });
  const abort = () => q.close();
  io.signal.addEventListener("abort", abort);
  io.print(`Waiting for the user to allow it in the thread: ${shown}`);
  const a = await q;
  io.signal.removeEventListener("abort", abort);
  if (a !== "allow") throw new PluginCliError("The user didn't allow the live change.", { code: "denied", hint: "Ask them what they'd like instead." });
}
var out = (io, input, value, text) => {
  if (input.options.json) return io.print(JSON.stringify(value, null, 2));
  const t = text();
  io.print(Array.isArray(t) ? t.filter((l) => l !== "").join("\n") : t);
};
function lineOf(o) {
  const k = kindOf(o.id ?? "");
  switch (k) {
    case "customer":
      return `${o.id}  ${o.name || "—"}  ${o.email ?? ""}  since ${date(o.created)}${o.delinquent ? "  DELINQUENT" : ""}`;
    case "subscription": {
      const it = o.items?.data?.[0];
      return `${o.id}  ${subStatus(o.status, o.cancel_at_period_end || !!o.cancel_at).label}  ${customerLabel(o.customer)}  ${it ? `${productName(it.price.product) || it.price.id} ${priceText(it.price, it.quantity ?? 1)}` : ""}  ${it?.current_period_end ? `period ends ${date(it.current_period_end)}` : ""}`;
    }
    case "invoice":
      return `${o.id}  ${o.number ?? "draft"}  ${invoiceStatus(o).label}  ${money(o.total, o.currency)}  ${o.customer_email ?? idOf(o.customer)}  ${date(o.created)}`;
    case "charge":
      return `${o.id}  ${chargeStatus(o).label}  ${money(o.amount, o.currency)}  ${customerLabel(o.customer, o.billing_details?.email ?? "")}  ${o.status === "failed" ? failReason(o) : o.description ?? ""}  ${date(o.created, true)}`;
    case "payment_intent":
      return `${o.id}  ${o.status}  ${money(o.amount, o.currency)}  ${o.description ?? ""}  ${date(o.created, true)}`;
    case "payout":
      return `${o.id}  ${payoutStatus(o).label}  ${money(o.amount, o.currency)}  arrives ${date(o.arrival_date)}`;
    case "dispute":
      return `${o.id}  ${disputeStatus(o).label}  ${money(o.amount, o.currency)}  ${o.reason}  charge ${idOf(o.charge)}${o.evidence_details?.due_by ? `  due ${date(o.evidence_details.due_by, true)}` : ""}`;
    case "product":
      return `${o.id}  ${o.name}${o.active ? "" : "  (archived)"}${typeof o.default_price === "object" && o.default_price ? `  ${priceText(o.default_price)}  ${o.default_price.id}` : ""}`;
    case "price":
      return `${o.id}  ${priceText(o)}  ${productName(o.product)}${o.lookup_key ? `  lookup ${o.lookup_key}` : ""}${o.active ? "" : "  (archived)"}`;
    case "event":
      return `${o.id}  ${o.type}  ${o.data?.object?.id ?? ""}  ${date(o.created, true)}${o.pending_webhooks ? `  ${o.pending_webhooks} pending` : ""}`;
    case "checkout_session":
      return `${o.id}  ${sessionStatus(o).label}  ${o.mode}  ${o.amount_total !== null ? money(o.amount_total, o.currency) : ""}  ${o.customer_details?.email ?? o.customer_email ?? ""}  ${date(o.created, true)}`;
    case "webhook_endpoint":
      return `${o.id}  ${o.status}  ${o.url}  ${o.enabled_events?.includes("*") ? "every event" : (o.enabled_events ?? []).join(",")}`;
    case "refund":
      return `${o.id}  ${o.status}  ${money(o.amount, o.currency)}  ${o.charge ?? ""}  ${date(o.created)}`;
    default:
      return `${o.id}  ${o.object ?? ""}${o.name ? `  ${o.name}` : ""}`;
  }
}
function factsOf(o) {
  const k = kindOf(o.id ?? "");
  const lines = [lineOf(o)];
  const add = (label, v) => v !== void 0 && v !== null && v !== "" && lines.push(`  ${label}: ${v}`);
  if (k === "subscription") {
    for (const it of o.items.data) add("item", `${it.price.id} ${priceText(it.price, it.quantity ?? 1)} (${productName(it.price.product) || it.price.product})`);
    add("customer", idOf(o.customer));
    add("started", date(o.start_date, true));
    if (o.trial_end) add("trial ends", date(o.trial_end, true));
    if (o.cancel_at_period_end) add("cancels", "at its period's end");
    if (o.cancel_at) add("cancels at", date(o.cancel_at, true));
    add("latest invoice", idOf(o.latest_invoice));
    add("MRR", money(Math.round(subMonthly(o)), o.currency));
  }
  if (k === "invoice") {
    add("customer", idOf(o.customer));
    add("amount due", money(o.amount_due, o.currency));
    add("paid", money(o.amount_paid, o.currency));
    add("billing reason", o.billing_reason);
    add("subscription", idOf(o.parent?.subscription_details?.subscription));
    if (o.attempt_count) add("attempts", `${o.attempt_count}${o.next_payment_attempt ? `, next ${date(o.next_payment_attempt, true)}` : ""}`);
    for (const l of o.lines?.data ?? []) add("line", `${l.description ?? ""} ${money(l.amount, l.currency)}`);
    add("page", o.hosted_invoice_url);
  }
  if (k === "charge" || k === "payment_intent") {
    const ch = k === "charge" ? o : typeof o.latest_charge === "object" ? o.latest_charge : void 0;
    if (k === "payment_intent") add("latest charge", idOf(o.latest_charge));
    if (ch) {
      add("card", cardText(ch.payment_method_details?.card));
      add("customer", idOf(ch.customer));
      add("failure", ch.failure_message);
      add("outcome", ch.outcome ? `${ch.outcome.type} ${ch.outcome.risk_level ?? ""} ${ch.outcome.seller_message ?? ""}`.trim() : "");
      if (ch.amount_refunded) add("refunded", money(ch.amount_refunded, ch.currency));
      if (typeof ch.balance_transaction === "object" && ch.balance_transaction) add("fee", `${money(ch.balance_transaction.fee, ch.currency)}, net ${money(ch.balance_transaction.net, ch.currency)}`);
    }
    if (k === "payment_intent") add("error", o.last_payment_error?.message);
  }
  if (k === "customer") add("default payment method", idOf(o.invoice_settings?.default_payment_method));
  if (k === "event") lines.push(JSON.stringify(o.data, null, 2));
  for (const [key2, v] of Object.entries(o.metadata ?? {})) add(`metadata.${key2}`, v);
  lines.push(`  dashboard: ${dashboardUrl(o.livemode ? "live" : "test", o.id)}`);
  return lines;
}
var KINDS = {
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
  refunds: { path: "/v1/refunds" }
};
function threadOf(io) {
  if (!io.thread) throw new PluginCliError("Forwarding goes to a thread's dev server, and this command line isn't a thread's.", { code: "no_thread", hint: "Run it from a thread's shell." });
  return io.thread;
}
function deliveryLine(d) {
  return `${new Date(d.at).toISOString().slice(11, 19)}  ${d.status || "—"}  ${d.type}  ${d.event}  ${d.ms}ms${d.replay ? "  (replayed)" : ""}${d.error ? `  ${d.error}` : !ok(d) && d.body ? `  ${d.body.replace(/\s+/g, " ").slice(0, 200)}` : ""}`;
}
async function waitFor(io, thread, types, since, ms) {
  const end = Date.now() + ms;
  const want = new Set(types);
  for (; ; ) {
    const got = forwardsOf(thread).flatMap((f) => fwd.deliveries.get(f.id) ?? []).filter((d) => d.at >= since && want.has(d.type));
    if (new Set(got.map((d) => d.type)).size >= want.size || Date.now() > end || io.signal.aborted) return got;
    await new Promise((r) => setTimeout(r, 500));
  }
}
function registerCli() {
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
            mine.length ? `This thread forwards webhooks to ${mine.map((f) => f.url).join(", ")}; their signing secret is ${signingSecret()}.` : !fwd.routed ? NEEDS_HTTP : k.test ? "This thread forwards no webhooks: swarm stripe listen URL starts." : ""
          ]);
        })
      }),
      show: cliCommand({
        summary: "An object by its id (cus_, sub_, in_, pi_, ch_, po_, dp_, prod_, price_, evt_, cs_, we_…): its facts, or with --json all of it",
        positionals: [{ name: "id", required: true }],
        options: { ...live, ...json, expand: { type: "string", repeatable: true, description: "Fields to expand, as Stripe's expand[]" } },
        run: guard(async (input, io) => {
          const c = need(io, input);
          const id = String(input.positionals.id);
          const kind = kindOf(id);
          if (!kind) throw new PluginCliError(`${id} isn't an id of Stripe's.`, { code: "bad_id" });
          const expand = input.options.expand?.length ? input.options.expand : kind === "subscription" ? ["customer", "latest_invoice"] : kind === "payment_intent" ? ["latest_charge", "latest_charge.balance_transaction"] : kind === "charge" ? ["balance_transaction", "customer"] : kind === "dispute" ? ["charge"] : kind === "price" ? ["product"] : void 0;
          let o;
          try {
            [o] = await Promise.all([req(c, "GET", `${pathOf[kind]}/${encodeURIComponent(id)}`, { "expand[]": expand }), kind === "subscription" || kind === "customer" ? knowProductsOf(c) : void 0]);
          } catch (e) {
            if (e instanceof StripeError && e.status === 404) throw new PluginCliError(`There's no ${kindLabel[kind].toLowerCase()} ${id} in ${c.mode} mode.`, { code: "not_found", hint: c.mode === "test" ? "Add --live if it's live mode's." : "Leave out --live if it's test mode's." });
            throw e;
          }
          out(io, input, o, () => {
            const acts = actionsOf(o).map((a) => a.id);
            return [...factsOf(o), acts.length ? `  actions: swarm stripe act ${id} ${acts.join("|")}${c.mode === "live" ? " --live" : ""}` : ""];
          });
        })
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
          since: { type: "string", description: "Made since: an ISO date, or 7d, 24h" }
        },
        run: guard(async (input, io) => {
          const c = need(io, input);
          const name = String(input.positionals.kind);
          const def = KINDS[name];
          if (!def) throw new PluginCliError(`No list ${name}.`, { code: "bad_kind", hint: `One of: ${Object.keys(KINDS).join(", ")}` });
          const o = input.options;
          const since = o.since ? sinceOf(String(o.since)) : void 0;
          const params = {
            "expand[]": def.expand,
            status: o.status ?? def.status,
            customer: o.customer,
            type: o.type,
            "created[gte]": since
          };
          const limit = Math.max(1, Math.min(1e3, Number(o.limit) || 20));
          const [r] = await Promise.all([all(c, def.path, params, limit, io.signal), name === "subscriptions" ? knowProductsOf(c) : void 0]);
          out(io, input, r.items, () => r.items.length ? [...r.items.map(lineOf), r.truncated ? `… more: --limit ${Math.min(1e3, limit * 2)}` : ""] : `None in ${c.mode} mode.`);
        })
      }),
      search: cliCommand({
        summary: "Search with Stripe's query language: customers, charges, subscriptions, invoices, payment-intents, products, prices. A plain word or email searches customers by name and email.",
        positionals: [
          { name: "kind", required: true, description: "customers, charges, subscriptions, invoices, payment-intents, products or prices" },
          { name: "query", required: true, variadic: true, description: `Stripe's query: email:"a@b.com", status:"active", metadata["user_id"]:"42"; or plain text for customers` }
        ],
        options: { ...live, ...json, limit: { type: "number", default: 20, description: "How many, 1 to 100" } },
        run: guard(async (input, io) => {
          const c = need(io, input);
          const kind = String(input.positionals.kind).replace("payment-intents", "payment_intents");
          if (!["customers", "charges", "subscriptions", "invoices", "payment_intents", "products", "prices"].includes(kind)) throw new PluginCliError(`Stripe can't search ${kind}.`, { code: "bad_kind" });
          let q = input.positionals.query.join(" ");
          if (kind === "customers" && !/[:~]/.test(q)) q = `name~"${q.replace(/"/g, '\\"')}" OR email~"${q.replace(/"/g, '\\"')}"`;
          const found2 = await search(c, `/v1/${kind}/search`, q, Math.max(1, Math.min(100, Number(input.options.limit) || 20)));
          out(io, input, found2, () => found2.length ? found2.map(lineOf) : "Nothing found. (Search lags new objects by about a minute.)");
        })
      }),
      metrics: cliCommand({
        summary: "The dashboard's figures over a range: volume, net, MRR, subscribers, churn, new customers, payments and why they failed",
        options: { ...live, ...json, range: { type: "enum", values: ["7d", "30d", "90d", "12m"], default: "30d", description: "7d, 30d (default), 90d or 12m" } },
        run: guard(async (input, io) => {
          const c = need(io, input);
          const range2 = String(input.options.range);
          const o = await computeOverview(c, range2, io.signal);
          const { volume: v, payments: p, recurring: r, customers: cu } = o;
          const value = { range: range2, mode: c.mode, volume: { currency: v.currency, ...v.total, prev: v.prev, byBucket: o.buckets.map((b, i) => ({ start: b.start, label: b.label, gross: v.gross[i], net: v.net[i] })) }, payments: { ...p.total, rate: p.rate, reasons: p.reasons, prev: p.prev }, recurring: { currency: r.currency, mrr: Math.round(r.mrr), mrrBefore: Math.round(r.mrrBefore), active: r.active, trialing: r.trialing, pastDue: r.pastDue, cancelling: r.cancelling, paused: r.paused, started: r.started, ended: r.ended, churn: r.churn, trialsEnded: r.trialsEnded, converted: r.converted, plans: r.plans }, newCustomers: { total: cu.total, prev: cu.prev }, truncated: o.truncated };
          const pct = (x) => x === void 0 ? "—" : x === 0 || x === 1 ? `${x * 100}%` : `${(x * 100).toFixed(1)}%`;
          out(io, input, value, () => [
            `${c.mode === "live" ? "Live" : "Test"} mode, the last ${RANGES.find((x) => x.value === range2).label} (change against the range before):`,
            `Gross volume ${money(v.total.gross, v.currency)} (${changeText(change(v.total.gross, v.prev.gross))}), net ${money(v.total.net, v.currency)} after ${money(v.total.fees, v.currency)} fees${v.total.disputes ? `, ${money(v.total.disputes, v.currency)} disputed` : ""} and ${money(v.total.refunds, v.currency)} refunded${v.others.length ? `; also money in ${v.others.join(", ")}` : ""}.`,
            `MRR ${money(Math.round(r.mrr), r.currency)} (${changeText(change(r.mrr, r.mrrBefore))}), ${r.active} active, ${r.trialing} trialing, ${r.pastDue} past due, ${r.cancelling} cancelling, ${r.paused} paused; ${r.started} started and ${r.ended} ended, churn ${pct(r.churn)}.`,
            r.trialsEnded ? `Trials: ${r.converted} of ${r.trialsEnded} that ended converted (${pct(r.converted / r.trialsEnded)}).` : "",
            ...r.plans.slice(0, 5).map((pl) => `  ${pl.name}: ${money(Math.round(pl.mrr), r.currency)} MRR, ${pl.subscribers} subscriber${pl.subscribers === 1 ? "" : "s"}`),
            `Payments: ${p.total.succeeded} succeeded, ${p.total.failed} failed (${pct(p.rate)} success)${p.reasons.length ? `; failed for ${p.reasons.slice(0, 3).map((x) => `${x.reason.toLowerCase()} ${x.count}`).join(", ")}` : ""}.`,
            `New customers: ${cu.total} (${changeText(change(cu.total, cu.prev))}).`,
            o.truncated.length ? `The figures are of ${o.truncated.join(", ")}: there was more.` : ""
          ]);
        })
      }),
      balance: cliCommand({
        summary: "The balance, available and pending, and the next payouts",
        options: { ...live, ...json },
        run: guard(async (input, io) => {
          const c = need(io, input);
          const [b, payouts] = await Promise.all([req(c, "GET", "/v1/balance"), req(c, "GET", "/v1/payouts", { limit: 5 })]);
          out(io, input, { balance: b, payouts: payouts.data }, () => [`Available: ${b.available.map((x) => money(x.amount, x.currency)).join(", ")}`, `Pending: ${b.pending.map((x) => money(x.amount, x.currency)).join(", ")}`, ...payouts.data.map(lineOf)]);
        })
      }),
      act: cliCommand({
        summary: "Act on an object: cancel-at-end, resume, cancel-now (subscriptions); finalize, send, pay, void, uncollectible (invoices); refund, capture (payments); accept (disputes); archive, restore (products, prices). Without an action, lists the ones it has.",
        positionals: [{ name: "id", required: true }, { name: "action" }],
        options: { ...live, ...json },
        run: guard(async (input, io) => {
          const c = need(io, input);
          const id = String(input.positionals.id);
          const kind = kindOf(id);
          if (!kind) throw new PluginCliError(`${id} isn't an id of Stripe's.`, { code: "bad_id" });
          const [obj] = await Promise.all([req(c, "GET", `${pathOf[kind]}/${encodeURIComponent(id)}`, kind === "payment_intent" ? { "expand[]": "latest_charge" } : kind === "subscription" ? { "expand[]": "customer" } : {}), kind === "subscription" ? knowProductsOf(c) : void 0]);
          const acts = actionsOf(obj);
          const which = input.positionals.action;
          if (!which) return out(io, input, acts.map((a2) => ({ id: a2.id, title: a2.title, does: a2.says })), () => acts.length ? acts.map((a2) => `${a2.id}: ${a2.says}`) : `${id} has nothing to do as it stands.`);
          const a = acts.find((x) => x.id === which);
          if (!a) throw new PluginCliError(`${id} can't ${which} as it stands.`, { code: "bad_action", hint: acts.length ? `It can: ${acts.map((x) => x.id).join(", ")}` : "" });
          await allow(io, c, `${a.title.toLowerCase()}: this ${a.says}`);
          const r = await a.run(c);
          changed(id, c.mode);
          const after = r && typeof r === "object" && r.id === id ? { ...r, ...typeof obj.customer === "object" && obj.customer ? { customer: obj.customer } : {} } : obj;
          out(io, input, r, () => `Done: ${a.title}. ${lineOf(after)}`);
        })
      }),
      refund: cliCommand({
        summary: "Refund a payment (ch_ or pi_), all that's left of it or --amount of it, in the currency's minor units (cents)",
        positionals: [{ name: "payment", required: true }],
        options: { ...live, ...json, amount: { type: "number", description: "Minor units: 500 is $5.00. Left out, all that's left." }, reason: { type: "enum", values: ["duplicate", "fraudulent", "requested_by_customer"], description: "Why, as Stripe keeps it" } },
        run: guard(async (input, io) => {
          const c = need(io, input);
          let id = String(input.positionals.payment);
          if (id.startsWith("pi_")) {
            const pi = await req(c, "GET", `/v1/payment_intents/${id}`);
            if (!pi.latest_charge) throw new PluginCliError(`${id} has no charge to refund.`, { code: "nothing_to_refund" });
            id = idOf(pi.latest_charge);
          }
          const ch = await req(c, "GET", `/v1/charges/${id}`);
          const amount = input.options.amount === void 0 ? void 0 : Number(input.options.amount);
          const left = ch.amount - ch.amount_refunded;
          if (amount !== void 0 && (amount <= 0 || amount > left)) throw new PluginCliError(`Refund 1 to ${left} (${money(left, ch.currency)} is left).`, { code: "bad_amount" });
          await allow(io, c, `refund ${money(amount ?? left, ch.currency)} of ${ch.id} (${money(ch.amount, ch.currency)} from ${customerLabel(ch.customer, ch.billing_details?.email ?? "a customer")})`);
          const r = await refund(c, ch.id, amount, input.options.reason);
          changed(ch.id, c.mode);
          out(io, input, r, () => `Refunded ${money(r.amount, r.currency)}: ${r.id} (${r.status}).`);
        })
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
          const pairs = (input.options.data ?? []).map((d) => {
            const i = d.indexOf("=");
            if (i < 1) throw new PluginCliError(`${d} isn't key=value.`, { code: "bad_param" });
            return [d.slice(0, i), d.slice(i + 1)];
          });
          if (method !== "GET") await allow(io, c, [`${method} ${path}`, ...pairs.map(([k, v]) => `  ${k}=${v.length > 120 ? v.slice(0, 120) + "…" : v}`)].join("\n"));
          const r = await req(c, method, path, Object.fromEntries(pairs), path.startsWith("/v2/") ? { version: APPROVALS_VERSION } : {});
          io.print(JSON.stringify(r, null, 2));
        })
      }),
      listen: cliCommand({
        summary: "Forward test mode's webhook events to this thread's dev server, signed as Stripe signs them; prints the signing secret for its STRIPE_WEBHOOK_SECRET. --stop stops.",
        positionals: [{ name: "url", description: "localhost:PORT/path, as the server takes Stripe's webhooks" }],
        options: { ...json, events: { type: "string", description: "Event types, by commas: checkout.session.completed,invoice.* (default: every one)" }, stop: { type: "boolean", description: "Stop forwarding (to url, or every forward of this thread)" } },
        run: guard(async (input, io) => {
          const thread = threadOf(io);
          const url = input.positionals.url;
          if (input.options.stop) {
            const n = await stop(thread, url);
            return out(io, input, { stopped: n }, () => n ? `Stopped ${n} forward${n === 1 ? "" : "s"}.` : "This thread forwarded nothing.");
          }
          if (!url) throw new PluginCliError("Give the dev server's webhook URL: swarm stripe listen localhost:3000/webhooks/stripe", { code: "no_url" });
          const events2 = input.options.events ? String(input.options.events).split(",").map((s) => s.trim()).filter(Boolean) : ["*"];
          let project = "";
          try {
            const info = await call2("ThreadInfo", { thread });
            project = info.project;
            if (info.machine) io.error(`Note: this thread runs on ${info.machine}; events go to ${url} on Swarm's own computer, not that one.`);
          } catch {
          }
          const { forward: f, warn } = await listen(thread, project, url, events2);
          const secret = signingSecret();
          if (warn) io.error(`${warn}
Until then, Stripe's own events don't reach the server; swarm stripe replay still does.`);
          out(io, input, { url: f.url, events: f.events, secret }, () => [
            `Forwarding ${f.events.includes("*") ? "every test event" : f.events.join(", ")} to ${f.url}.`,
            `Signing secret: ${secret}`,
            "Set the server's STRIPE_WEBHOOK_SECRET (or what it calls it) to that secret; it stays the same for every thread, so set it once.",
            "It forwards until this thread is archived or you run swarm stripe listen --stop. swarm stripe trigger EVENT makes events; swarm stripe deliveries shows what the server answered."
          ]);
        })
      }),
      deliveries: cliCommand({
        summary: "What this thread's dev server answered to the events forwarded to it, newest first",
        options: { ...json, limit: { type: "number", default: 15, description: "How many, up to 30" } },
        run: guard(async (input, io) => {
          const thread = threadOf(io);
          const list2 = forwardsOf(thread).flatMap((f) => (fwd.deliveries.get(f.id) ?? []).map((d) => ({ ...d, url: f.url }))).sort((a, b) => b.at - a.at).slice(0, Math.min(30, Number(input.options.limit) || 15));
          out(io, input, list2, () => forwardsOf(thread).length ? list2.length ? list2.map(deliveryLine) : "Nothing forwarded yet: swarm stripe trigger EVENT makes an event." : fwd.routed ? "This thread forwards no webhooks: swarm stripe listen URL starts." : NEEDS_HTTP);
        })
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
          const made = await trigger(c, String(input.positionals.event), { price: input.options.price, signal: io.signal });
          let got = [];
          const thread = io.thread;
          if (input.options.wait && thread && forwardsOf(thread).length) got = await waitFor(io, thread, made.events.filter((e) => forwardsOf(thread).some((f) => f.events.includes("*") || f.events.includes(e) || f.events.some((x) => x.endsWith(".*") && e.startsWith(x.slice(0, -1))))), since, 6e4);
          out(io, input, { ...made, deliveries: got }, () => [
            `Made ${made.objects.map((o) => `${o.what} ${o.id}`).join(", ") || "it"}.`,
            `Stripe sends: ${made.events.join(", ")}.`,
            made.note ?? "",
            thread && forwardsOf(thread).length ? input.options.wait ? got.length ? ["Your dev server got:", ...got.map(deliveryLine)].join("\n") : "Nothing reached the dev server in 60 seconds: swarm stripe deliveries shows what has since." : "They're forwarded to this thread's dev server as they come: swarm stripe deliveries shows what it answered." : io.thread ? "This thread forwards no webhooks, so they reach only your other endpoints: swarm stripe listen URL forwards them here." : ""
          ]);
        })
      }),
      replay: cliCommand({
        summary: "Send an event Stripe already has (up to 30 days old) to this thread's dev server again, signed as a new one: by its id, or the latest of --type",
        positionals: [{ name: "event", description: "evt_…" }],
        options: { ...json, type: { type: "string", description: "The latest event of this type, in place of an id" }, url: { type: "string", description: "Only this forward of the thread's" } },
        run: guard(async (input, io) => {
          const thread = threadOf(io);
          let id = input.positionals.event;
          if (!id) {
            if (!input.options.type) throw new PluginCliError("Give an event's id, or --type for the latest of a type.", { code: "no_event" });
            const c = connOf("test");
            if (!c) throw new PluginCliError("Replays need a test-mode key.", { code: "not_connected" });
            const r = await req(c, "GET", "/v1/events", { type: input.options.type, limit: 1 });
            if (!r.data[0]) throw new PluginCliError(`There's no ${input.options.type} event in the last 30 days of test mode.`, { code: "not_found", hint: "swarm stripe trigger --list makes some" });
            id = r.data[0].id;
          }
          const done = await replay(thread, id, input.options.url);
          out(io, input, done.map((d) => ({ url: d.forward.url, ...d.delivery })), () => done.map((d) => `${d.forward.url}: ${deliveryLine(d.delivery)}`));
          return done.every((d) => ok(d.delivery)) ? 0 : 1;
        })
      }),
      approval: cliCommand({
        summary: "How an approval request stands: a change Stripe held for the user's approval in its dashboard (the id is in the error that said so)",
        positionals: [{ name: "id", required: true, description: "apreq_…" }],
        options: { ...live, ...json },
        run: guard(async (input, io) => {
          const c = need(io, input);
          const a = await approval(c, String(input.positionals.id));
          out(io, input, a, () => [approvalText(a), a.url ? `In Stripe: ${a.url}` : ""]);
        })
      }),
      secret: cliCommand({
        summary: "The signing secret forwarded events carry: the dev server's STRIPE_WEBHOOK_SECRET",
        run: guard(async (_input, io) => {
          if (!connOf("test")) throw new PluginCliError("Forwarding needs a test-mode key.", { code: "not_connected" });
          io.print(signingSecret());
        })
      })
    }
  });
}
function sinceOf(s) {
  const rel = /^(\d+)\s*([dhm])$/.exec(s.trim());
  if (rel) return Math.floor(Date.now() / 1e3) - Number(rel[1]) * { d: 86400, h: 3600, m: 60 }[rel[2]];
  const t = Date.parse(s);
  if (isNaN(t)) throw new PluginCliError(`${s} isn't a time: give an ISO date, or 7d, 24h.`, { code: "bad_since" });
  return Math.floor(t / 1e3);
}

// context.tsx
import { agents, call as call3, ui as ui5 } from "swarm";

// view.tsx
import { ui as ui4 } from "swarm";
import { jsx, jsxs } from "swarm/jsx-runtime";
var phone = { on: false };
var setPhone = (args) => void (phone.on = args.compact === "1");
var phoneCard = { backgroundColor: "color-mix(in srgb, text 5%, transparent)", borderRadius: "panel" };
var faint = { fontSize: "small", color: "text3", whiteSpace: "nowrap" };
var line = { flexShrink: 1, minWidth: 0, textOverflow: "ellipsis", whiteSpace: "nowrap" };
var desktopColumn = { maxWidth: 760, width: "100%", alignSelf: "center", paddingLeft: 32, paddingRight: 32 };
var phoneColumn = { width: "100%", paddingLeft: 16, paddingRight: 16 };
var columnStyle = () => phone.on ? phoneColumn : desktopColumn;
var top = { flexDirection: "row", height: 44, flexShrink: 0, alignItems: "center", gap: 6, paddingLeft: 12, paddingRight: 8 };
var heading = { fontSize: "small", fontWeight: 600, color: "text2" };
var desktopRow = { flexDirection: "row", width: "100%", gap: 10, alignItems: "center", padding: "s4 s5", hover: { backgroundColor: "hover" }, checked: { backgroundColor: "selected" }, transition: { duration: 120, colors: true } };
var phoneRow = { flexDirection: "row", width: "100%", gap: 12, alignItems: "center", minHeight: 56, padding: "10 14", active: { backgroundColor: "hover" }, checked: { backgroundColor: "selected" }, transition: { duration: 120, colors: true } };
var rowOf = () => phone.on ? phoneRow : desktopRow;
var badge = (tone, label) => /* @__PURE__ */ jsx(ui4.tag, { tone, style: { flexShrink: 0 }, children: label });
var dot = (tone, label, live2 = false) => /* @__PURE__ */ jsx(ui4.box, { label, style: { width: 6, height: 6, borderRadius: 3, flexShrink: 0, backgroundColor: tone === "muted" ? "text3" : tone, ...live2 ? { animation: { name: "pulse" } } : {} } });
function empty(icon, title, sub = "", action) {
  return /* @__PURE__ */ jsxs(ui4.box, { style: { marginTop: "auto", marginBottom: "auto", alignSelf: "center", maxWidth: 340, padding: 16, gap: 6, alignItems: "center" }, children: [
    /* @__PURE__ */ jsx(ui4.icon, { icon, style: { width: 22, height: 22, color: "text3", marginBottom: 4 } }),
    /* @__PURE__ */ jsx(ui4.text, { style: { fontWeight: 500, textAlign: "center" }, children: title }),
    sub ? /* @__PURE__ */ jsx(ui4.text, { style: { fontSize: "small", color: "text2", textAlign: "center" }, children: sub }) : null,
    action ? /* @__PURE__ */ jsx(ui4.box, { style: { marginTop: 8 }, children: action }) : null
  ] });
}
function skeleton(widths) {
  const bar = { height: 10, borderRadius: 4, backgroundColor: "hover", animation: { name: "shimmer", duration: 1400, iterationCount: "infinite" } };
  return /* @__PURE__ */ jsx(ui4.box, { style: { flexGrow: 1, overflow: "hidden", padding: 12, gap: 12 }, children: widths.map((w, i) => w ? /* @__PURE__ */ jsx(ui4.box, { style: { ...bar, width: `${w}%` } }, i) : /* @__PURE__ */ jsx(ui4.box, { style: { height: 10 } }, i)) });
}
function loading(what = "Loading…", big = false) {
  return /* @__PURE__ */ jsxs(ui4.box, { style: { flexDirection: "row", gap: 8, alignItems: "center", justifyContent: "center", padding: big ? 48 : 20, ...big ? { flexGrow: 1 } : {} }, children: [
    /* @__PURE__ */ jsx(ui4.spinner, {}),
    /* @__PURE__ */ jsx(ui4.text, { style: { fontSize: "small", color: "text3" }, children: what })
  ] });
}
var refresh = (reading2, run, label = "Refresh") => /* @__PURE__ */ jsx(ui4.iconButton, { icon: "refresh", label, busy: reading2, onClick: run });
var list = (items) => phone.on ? /* @__PURE__ */ jsx(ui4.box, { style: phoneCard, children: items.flatMap((row, i) => i === 0 ? [row] : [/* @__PURE__ */ jsx(ui4.box, { style: { height: 1, marginLeft: 14, backgroundColor: "divider" } }, `line-${i}`), row]) }) : /* @__PURE__ */ jsx(ui4.card, { padding: "s0", gap: "s0", children: items.flatMap((row, i) => i === 0 ? [row] : [/* @__PURE__ */ jsx(ui4.divider, {}, `line-${i}`), row]) });
function problem(text) {
  return /* @__PURE__ */ jsxs(ui4.box, { style: { flexDirection: "row", gap: "s4", alignItems: "flex-start", padding: "s4 s5", borderRadius: "card", backgroundColor: "redSoft" }, children: [
    /* @__PURE__ */ jsx(ui4.icon, { icon: "alert-circle", style: { width: 15, height: 15, color: "red", flexShrink: 0 } }),
    /* @__PURE__ */ jsx(ui4.text, { style: { flex: 1, minWidth: 0 }, selectable: true, children: text })
  ] });
}
var searchField = (key2, value, placeholder, set) => /* @__PURE__ */ jsx(ui4.search, { value, placeholder, onChange: set }, key2);
var phoneHeading = { fontSize: "small", fontWeight: 500, color: "text3", paddingLeft: 4 };
var sectionHead = (title, ...end) => /* @__PURE__ */ jsxs(ui4.box, { style: { flexDirection: "row", alignItems: "center", minHeight: phone.on ? 28 : 24, gap: 4 }, children: [
  /* @__PURE__ */ jsx(ui4.text, { style: phone.on ? phoneHeading : heading, children: title }),
  /* @__PURE__ */ jsx(ui4.spacer, {}),
  end
] });
var fact = (label, value) => phone.on ? /* @__PURE__ */ jsxs(ui4.box, { style: { gap: 4, padding: "10 14", minHeight: 52, justifyContent: "center" }, children: [
  /* @__PURE__ */ jsx(ui4.text, { style: faint, children: label }),
  /* @__PURE__ */ jsx(ui4.box, { style: { minWidth: 0, flexDirection: "row", gap: 6, alignItems: "center", flexWrap: "wrap" }, children: value })
] }, label) : /* @__PURE__ */ jsxs(ui4.box, { style: { flexDirection: "row", gap: 12, alignItems: "center", minHeight: 30, padding: "0 s5" }, children: [
  /* @__PURE__ */ jsx(ui4.text, { style: { ...faint, width: 120, flexShrink: 0 }, children: label }),
  /* @__PURE__ */ jsx(ui4.box, { style: { flex: 1, minWidth: 0, flexDirection: "row", gap: 6, alignItems: "center", flexWrap: "wrap", paddingTop: 4, paddingBottom: 4 }, children: value })
] }, label);
function meter(f, tone) {
  const v = f === void 0 || !isFinite(f) ? 0 : Math.max(0, Math.min(1, f));
  const t = tone ?? (v >= 0.9 ? "red" : v >= 0.8 ? "amber" : "accent");
  return /* @__PURE__ */ jsx(ui4.box, { style: { height: 6, borderRadius: 3, backgroundColor: "hover", overflow: "hidden", width: "100%" }, children: /* @__PURE__ */ jsx(ui4.box, { style: { width: `${Math.round(v * 1e3) / 10}%`, height: "100%", borderRadius: 3, backgroundColor: t } }) });
}
function niceTop(v, binary = false) {
  if (!(v > 0) || !isFinite(v)) return 1;
  if (binary && v >= 1024) {
    const k = 1024 ** Math.floor(Math.log(v) / Math.log(1024));
    return niceTop(v / k) * k;
  }
  const p = Math.pow(10, Math.floor(Math.log10(v)));
  for (const m of [1, 2, 2.5, 5, 10]) if (v <= m * p * 1.0001) return m * p;
  return 10 * p;
}
function smoothPath(xs, ys) {
  const n = xs.length;
  if (n < 2) return "";
  const f = (v) => (Math.round(v * 10) / 10).toString();
  if (n === 2) return `M${f(xs[0])} ${f(ys[0])}L${f(xs[1])} ${f(ys[1])}`;
  const d = [];
  for (let i = 0; i < n - 1; i++) d.push((ys[i + 1] - ys[i]) / (xs[i + 1] - xs[i] || 1));
  const m = [d[0]];
  for (let i = 1; i < n - 1; i++) m.push(d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2);
  m.push(d[n - 2]);
  for (let i = 0; i < n - 1; i++) {
    if (d[i] === 0) {
      m[i] = 0;
      m[i + 1] = 0;
      continue;
    }
    const a = m[i] / d[i];
    const b = m[i + 1] / d[i];
    const h = a * a + b * b;
    if (h > 9) {
      const t = 3 / Math.sqrt(h);
      m[i] = t * a * d[i];
      m[i + 1] = t * b * d[i];
    }
  }
  let out2 = `M${f(xs[0])} ${f(ys[0])}`;
  for (let i = 0; i < n - 1; i++) {
    const dx = (xs[i + 1] - xs[i]) / 3;
    out2 += `C${f(xs[i] + dx)} ${f(ys[i] + m[i] * dx)} ${f(xs[i + 1] - dx)} ${f(ys[i + 1] - m[i + 1] * dx)} ${f(xs[i + 1])} ${f(ys[i + 1])}`;
  }
  return out2;
}
function tabs(key2, label, value, options, onChange, opts = {}) {
  if (phone.on || opts.fill)
    return /* @__PURE__ */ jsx(ui4.box, { style: { flexDirection: "row", width: "100%" }, children: /* @__PURE__ */ jsx(ui4.segmented, { label, value, options, onChange, style: { flexGrow: 1 } }) }, key2);
  return /* @__PURE__ */ jsx(ui4.segmented, { label, value, options, onChange, style: { alignSelf: "flex-start" } }, key2);
}
function chips(key2, label, value, options, onChange) {
  return /* @__PURE__ */ jsx(ui4.box, { label, role: "tablist", style: { flexDirection: "row", gap: 8, flexShrink: 0, overflowX: "auto", overflowY: "hidden", marginLeft: -16, marginRight: -16, paddingLeft: 16, paddingRight: 16 }, children: options.map((o) => {
    const on2 = o.value === value;
    return /* @__PURE__ */ jsx(ui4.pressable, { label: o.label, role: "tab", checked: on2, onClick: () => onChange(o.value), style: { height: 34, flexShrink: 0, paddingLeft: 14, paddingRight: 14, justifyContent: "center", borderRadius: "full", color: on2 ? "text" : "text2", backgroundColor: on2 ? "color-mix(in srgb, text 14%, transparent)" : "color-mix(in srgb, text 5%, transparent)", active: { backgroundColor: "color-mix(in srgb, text 18%, transparent)" }, transition: { duration: 120, colors: true } }, children: /* @__PURE__ */ jsx(ui4.text, { style: { fontWeight: on2 ? 600 : 400, color: "currentColor" }, maxLines: 1, children: o.label }) }, o.value || "all");
  }) }, key2);
}
var changeTone = (k) => !k.change || k.change === "0%" || k.change === "New" ? "text3" : (k.change.startsWith("+") ? k.good !== false : k.good === false) ? "green" : "red";
var SPARK_H = 30;
function spark(values, color, kind = "line") {
  const W = 160;
  const H = SPARK_H;
  const max = Math.max(0, ...values);
  const n = values.length;
  const flat = n < 2 || max <= 0;
  const y = (v) => H - 1.5 - Math.max(0, v) / (max || 1) * (H - 5);
  return /* @__PURE__ */ jsx(
    ui4.canvas,
    {
      label: "",
      width: W,
      height: H,
      fit: "stretch",
      style: { width: "100%", height: H, marginTop: 8 },
      draw: (g) => {
        g.line(0, H - 1, W, H - 1, { stroke: "divider", lineWidth: 1 });
        if (flat) return;
        if (kind === "bars") {
          const slot2 = W / n;
          const bw = Math.max(1.5, slot2 * 0.6);
          values.forEach((v, i) => {
            if (v > 0) g.rect(slot2 * i + (slot2 - bw) / 2, y(v), bw, H - 1 - y(v), color, { radius: Math.min(1.5, bw / 2) });
          });
          return;
        }
        const xs = values.map((_, i) => i / (n - 1) * W);
        const d = smoothPath(xs, values.map(y));
        g.path(`${d}L${W} ${H - 1}L0 ${H - 1}Z`, { fill: `linear-gradient(180deg, color-mix(in srgb, ${color} 20%, transparent), color-mix(in srgb, ${color} 0%, transparent))` });
        g.path(d, { stroke: color, lineWidth: 1.5 });
      }
    }
  );
}
function kpis(items, opts = {}) {
  const per = opts.per ?? (phone.on ? 2 : 3);
  const pad = phone.on ? per > 2 ? "12 10" : "12 14" : "14 18";
  const big = phone.on ? per > 2 ? 17 : 19 : 22;
  const cell = (k) => {
    const body2 = /* @__PURE__ */ jsxs(ui4.box, { style: { gap: 3, minWidth: 0, flex: 1 }, children: [
      /* @__PURE__ */ jsx(ui4.text, { style: { ...faint, ...line, color: "text2", fontWeight: 500 }, children: k.label }),
      /* @__PURE__ */ jsxs(ui4.box, { style: { flexDirection: "row", gap: 6, alignItems: "baseline", minWidth: 0 }, children: [
        /* @__PURE__ */ jsx(ui4.text, { style: { fontSize: big, fontWeight: 600, letterSpacing: -0.4, color: k.tone ?? "text", flexShrink: 0, fontVariantNumeric: "tabular-nums" }, children: k.value }),
        k.change ? /* @__PURE__ */ jsx(ui4.text, { style: { fontSize: "small", fontWeight: 500, color: changeTone(k), flexShrink: 0 }, children: k.change }) : null
      ] }),
      /* @__PURE__ */ jsx(ui4.text, { style: { ...faint, ...line }, children: k.sub || " " }),
      opts.plain ? null : k.share !== void 0 ? /* @__PURE__ */ jsx(ui4.box, { style: { height: SPARK_H, marginTop: 8, justifyContent: "flex-end", paddingBottom: 1 }, children: meter(k.share, k.shareTone ?? "green") }) : spark(k.spark ?? [], k.sparkColor ?? "accent", k.sparkKind)
    ] });
    const style = { flex: 1, flexBasis: 0, minWidth: 0, padding: pad };
    return k.onClick ? /* @__PURE__ */ jsx(ui4.pressable, { label: `${k.label}: ${k.value}`, tooltip: k.tooltip, onClick: k.onClick, style: { ...style, hover: { backgroundColor: "hover" }, active: { backgroundColor: "hover" }, transition: { duration: 120, colors: true } }, children: body2 }, k.label) : /* @__PURE__ */ jsx(ui4.box, { tooltip: k.tooltip, style, children: body2 }, k.label);
  };
  const rows = [];
  for (let i = 0; i < items.length; i += per) {
    const row = items.slice(i, i + per);
    if (i) rows.push(/* @__PURE__ */ jsx(ui4.box, { style: { height: 1, flexShrink: 0, backgroundColor: "divider" } }, `h${i}`));
    rows.push(
      /* @__PURE__ */ jsx(ui4.box, { style: { flexDirection: "row", alignItems: "stretch" }, children: Array.from({ length: per }, (_, j) => [
        j ? /* @__PURE__ */ jsx(ui4.box, { style: { width: 1, flexShrink: 0, alignSelf: "stretch", backgroundColor: "divider" } }, `v${j}`) : null,
        row[j] ? cell(row[j]) : /* @__PURE__ */ jsx(ui4.box, { style: { flex: 1, flexBasis: 0 } }, `pad${j}`)
      ]) }, `k${i}`)
    );
  }
  return phone.on ? /* @__PURE__ */ jsx(ui4.box, { style: phoneCard, children: rows }) : /* @__PURE__ */ jsx(ui4.card, { padding: "s0", gap: "s0", style: { overflow: "hidden" }, children: rows });
}
function chart(key2, o) {
  const n = o.labels.length;
  const H = o.height ?? (phone.on ? 110 : 150);
  const stacked = o.kind === "bars";
  const sums = o.labels.map((_, i) => stacked ? o.series.reduce((a, s) => a + Math.max(0, s.values[i] ?? 0), 0) : Math.max(...o.series.map((s) => s.values[i] ?? 0)));
  const empty2 = sums.every((v) => v === 0);
  let top2 = niceTop(Math.max(0, ...sums));
  if (o.whole) {
    top2 = Math.max(2, Math.ceil(Math.max(...sums) * 1.25));
    if (top2 % 2) top2 += 1;
  }
  const fmt = o.series[0]?.format ?? String;
  const marks = [top2, top2 / 2].map(fmt);
  const L = Math.ceil(Math.max(...marks.map((m) => m.length)) * 5.6 + 8);
  const W = 600;
  const T = 6;
  const B = H - 1;
  const y = (v) => B - Math.max(0, Math.min(v, top2)) / top2 * (B - T);
  const k = { label: o.title, value: o.value, change: o.change, good: o.good };
  return /* @__PURE__ */ jsxs(ui4.card, { padding: phone.on ? "s5 s5 s4" : "s5 s6 s4", gap: "s4", style: { minWidth: 0 }, children: [
    /* @__PURE__ */ jsxs(ui4.box, { style: { flexDirection: "row", gap: 12, alignItems: "flex-start" }, children: [
      /* @__PURE__ */ jsxs(ui4.box, { style: { flex: 1, minWidth: 0, gap: 3 }, children: [
        /* @__PURE__ */ jsx(ui4.text, { style: { ...faint, fontWeight: 500, color: "text2" }, children: o.title }),
        /* @__PURE__ */ jsxs(ui4.box, { style: { flexDirection: "row", gap: 8, alignItems: "baseline" }, children: [
          /* @__PURE__ */ jsx(ui4.text, { style: { fontSize: 22, fontWeight: 600, letterSpacing: -0.3 }, children: o.value }),
          o.change ? /* @__PURE__ */ jsx(ui4.text, { style: { fontSize: "small", fontWeight: 500, color: changeTone(k) }, children: o.change }) : null
        ] }),
        o.sub ? /* @__PURE__ */ jsx(ui4.text, { style: { ...faint, ...line }, children: o.sub }) : null
      ] }),
      o.series.length > 1 ? /* @__PURE__ */ jsx(ui4.box, { style: { flexDirection: "row", gap: 12, flexWrap: "wrap", justifyContent: "flex-end", flexShrink: 1, marginTop: 2 }, children: o.series.map((s) => /* @__PURE__ */ jsxs(ui4.box, { style: { flexDirection: "row", gap: 5, alignItems: "center" }, children: [
        /* @__PURE__ */ jsx(ui4.box, { style: { width: 8, height: 8, borderRadius: stacked ? 2 : 4, backgroundColor: s.color } }),
        /* @__PURE__ */ jsx(ui4.text, { style: faint, children: s.name })
      ] }, s.name)) }) : null
    ] }),
    n < 2 ? null : /* @__PURE__ */ jsxs(ui4.box, { style: { gap: 6 }, children: [
      /* @__PURE__ */ jsxs(ui4.box, { style: { flexDirection: "row" }, children: [
        /* @__PURE__ */ jsx(ui4.box, { style: { width: L, height: H, flexShrink: 0, position: "relative" }, children: (empty2 ? [0] : [top2, top2 / 2, 0]).map((v, i, all2) => /* @__PURE__ */ jsx(ui4.text, { style: { position: "absolute", right: 8, top: y(v) - 7, fontSize: 10, lineHeight: 1.4, color: "text3", whiteSpace: "nowrap" }, children: i < all2.length - 1 ? marks[i] : fmt(0) }, i)) }),
        /* @__PURE__ */ jsx(
          ui4.canvas,
          {
            label: `${o.title}: ${o.value}`,
            width: W,
            height: H,
            fit: "stretch",
            style: { flex: 1, minWidth: 0, height: H },
            onHit: o.onClick ? (id) => o.onClick(Number(id.slice(1))) : void 0,
            draw: (g) => {
              if (!empty2) for (const f of [1, 0.5]) g.line(0, y(top2 * f), W, y(top2 * f), { stroke: "divider", lineWidth: 1, opacity: 0.7 });
              g.line(0, B, W, B, { stroke: "divider", lineWidth: 1 });
              const slot2 = W / n;
              const tip = (i) => ({
                title: o.labels[i],
                value: o.series.length > 1 && stacked ? fmt(sums[i]) : void 0,
                rows: o.series.map((s) => ({ label: s.name, value: s.format(s.values[i] ?? 0), color: s.color }))
              });
              if (stacked) {
                const bw = Math.max(2, Math.min(28, slot2 * 0.62));
                for (let i = 0; i < n; i++) {
                  const cx = slot2 * i + slot2 / 2;
                  g.mark(`b${i}`, { grow: { y: B } });
                  let base = B;
                  o.series.forEach((s, j) => {
                    const v = Math.max(0, s.values[i] ?? 0);
                    if (!v) return;
                    const h = B - y(v);
                    const last = o.series.slice(j + 1).every((t) => !(t.values[i] ?? 0));
                    g.rect(cx - bw / 2, base - h, bw, h, s.color, { radius: last ? Math.min(3, bw / 3) : 0 });
                    base -= h;
                  });
                  g.mark(null);
                  g.hit(`b${i}`, slot2 * i, 0, slot2, H, tip(i));
                }
              } else {
                const x = (i) => slot2 * i + slot2 / 2;
                for (const s of o.series) {
                  const xs = s.values.map((_, i) => x(i));
                  const ys = s.values.map((v) => y(v));
                  const d = smoothPath(xs, ys);
                  g.path(`${d}L${xs[xs.length - 1]} ${B}L${xs[0]} ${B}Z`, { fill: `linear-gradient(180deg, color-mix(in srgb, ${s.color} 24%, transparent), color-mix(in srgb, ${s.color} 2%, transparent))` });
                  g.path(d, { stroke: s.color, lineWidth: 1.75 });
                  const li = s.values.length - 1;
                  g.circle(x(li), y(s.values[li] ?? 0), 4.5, { fill: s.color, opacity: 0.2 });
                  g.circle(x(li), y(s.values[li] ?? 0), 2.5, { fill: s.color });
                }
                for (let i = 0; i < n; i++) g.hit(`b${i}`, slot2 * i, 0, slot2, H, tip(i));
              }
              if (empty2) g.text(W / 2, H / 2, "Nothing in this range", { fill: "text3" }, { size: 12, align: "center", baseline: "middle" });
            }
          },
          `${key2}-c`
        )
      ] }),
      /* @__PURE__ */ jsxs(ui4.box, { style: { flexDirection: "row", paddingLeft: L }, children: [
        /* @__PURE__ */ jsx(ui4.text, { style: { ...faint, fontSize: 10 }, children: o.labels[0] }),
        /* @__PURE__ */ jsx(ui4.spacer, {}),
        phone.on ? null : /* @__PURE__ */ jsx(ui4.text, { style: { ...faint, fontSize: 10 }, children: o.labels[Math.floor((n - 1) / 2)] }),
        phone.on ? null : /* @__PURE__ */ jsx(ui4.spacer, {}),
        /* @__PURE__ */ jsx(ui4.text, { style: { ...faint, fontSize: 10 }, children: o.labels[n - 1] })
      ] })
    ] })
  ] }, key2);
}
function pair(a, b) {
  if (phone.on) return /* @__PURE__ */ jsxs(ui4.box, { style: { gap: 12 }, children: [
    a,
    b
  ] });
  return /* @__PURE__ */ jsxs(ui4.box, { style: { flexDirection: "row", gap: 12, alignItems: "stretch" }, children: [
    /* @__PURE__ */ jsx(ui4.box, { style: { flex: 1, flexBasis: 0, minWidth: 0 }, children: a }),
    /* @__PURE__ */ jsx(ui4.box, { style: { flex: 1, flexBasis: 0, minWidth: 0 }, children: b })
  ] });
}
function shares(key2, title, rows, opts = {}) {
  const max = opts.whole ? 1 : Math.max(1, ...rows.map((r) => r.amount));
  return /* @__PURE__ */ jsxs(ui4.card, { padding: phone.on ? "s5 s5 s5" : "s5 s6 s6", gap: "s5", style: { minWidth: 0 }, children: [
    /* @__PURE__ */ jsx(ui4.text, { style: { ...faint, fontWeight: 500, color: "text2" }, children: title }),
    rows.map((r) => /* @__PURE__ */ jsxs(ui4.box, { label: `${r.name}: ${r.value}`, style: { gap: 6, minWidth: 0 }, children: [
      /* @__PURE__ */ jsxs(ui4.box, { style: { flexDirection: "row", gap: 8, alignItems: "baseline", minWidth: 0 }, children: [
        /* @__PURE__ */ jsx(ui4.text, { style: { fontWeight: 500, ...line }, children: r.name }),
        /* @__PURE__ */ jsx(ui4.spacer, {}),
        /* @__PURE__ */ jsx(ui4.text, { style: { fontWeight: 500, flexShrink: 0, fontVariantNumeric: "tabular-nums" }, children: r.value })
      ] }),
      meter(r.amount / max, r.color ?? "accent"),
      r.sub ? /* @__PURE__ */ jsx(ui4.text, { style: { fontSize: "small", color: "text3", whiteSpace: "normal" }, children: r.sub }) : null
    ] }, r.key))
  ] }, key2);
}
var idChip = (id) => /* @__PURE__ */ jsxs(ui4.pressable, { label: `Copy ${id}`, tooltip: "Copy", onClick: () => {
  ui4.copy(id);
  ui4.toast(`Copied ${id}.`);
}, style: { flexDirection: "row", gap: 4, alignItems: "center", padding: "1 6", borderRadius: 4, backgroundColor: "color-mix(in srgb, text 5%, transparent)", hover: { backgroundColor: "hover" }, flexShrink: 1, minWidth: 0 }, children: [
  /* @__PURE__ */ jsx(ui4.text, { style: { fontFamily: "mono", fontSize: 11.5, color: "text2", ...line }, children: id }),
  /* @__PURE__ */ jsx(ui4.icon, { icon: "copy", style: { width: 11, height: 11, color: "text3", flexShrink: 0 } })
] }, `id-${id}`);
var JSON_MAX = 2e5;
function jsonBox(key2, obj, height = 420) {
  let text = JSON.stringify(obj, null, 2) ?? "";
  if (text.length > JSON_MAX) text = text.slice(0, JSON_MAX) + "\n… (cut: copy it from Stripe's dashboard)";
  return /* @__PURE__ */ jsxs(ui4.box, { style: { position: "relative", minWidth: 0 }, children: [
    /* @__PURE__ */ jsx(ui4.source, { text, language: "json", style: { maxHeight: height, minHeight: 80 } }, "src"),
    /* @__PURE__ */ jsx(ui4.box, { style: { position: "absolute", top: 6, right: 6, flexDirection: "row", gap: 2, padding: 2, borderRadius: "panel", backgroundColor: "overlay", border: "1px solid border", boxShadow: "0 8px 24px rgba(0,0,0,0.12), 0 2px 6px rgba(0,0,0,0.06)" }, children: /* @__PURE__ */ jsx(ui4.iconButton, { icon: "copy", label: "Copy the JSON", onClick: () => {
      ui4.copy(text);
      ui4.toast("Copied the JSON.");
    }, style: { width: 24, height: 24 } }) })
  ] }, key2);
}
var testMark = () => /* @__PURE__ */ jsx(ui4.tag, { tone: "amber", icon: "flask", style: { flexShrink: 0 }, children: "Test mode" });
function objRow(o) {
  const inner = [
    // On the first line of a row of two; centred beside a row of one.
    o.icon ? /* @__PURE__ */ jsx(ui4.icon, { icon: o.icon, style: { width: 15, height: 15, color: o.iconTone ?? "text2", flexShrink: 0, ...o.sub ? { alignSelf: "flex-start", marginTop: 2 } : {} } }, "i") : null,
    /* @__PURE__ */ jsxs(ui4.box, { style: { flex: 1, minWidth: 0, gap: 2 }, children: [
      typeof o.title === "string" ? /* @__PURE__ */ jsx(ui4.text, { style: { fontWeight: 500, ...line }, children: o.title }) : o.title,
      o.sub ? /* @__PURE__ */ jsx(ui4.text, { style: { ...faint, ...line }, children: o.sub }) : null
    ] }, "t"),
    o.amount ? /* @__PURE__ */ jsx(ui4.text, { style: { fontWeight: 500, flexShrink: 0, fontVariantNumeric: "tabular-nums" }, children: o.amount }, "a") : null,
    ...o.end ?? []
  ];
  if (!o.onClick) return /* @__PURE__ */ jsx(ui4.box, { label: o.label, style: { ...rowOf(), hover: void 0 }, children: inner }, o.key);
  return /* @__PURE__ */ jsx(ui4.pressable, { label: o.label, checked: o.checked, onClick: o.onClick, style: rowOf(), children: inner }, o.key);
}
var more = (reading2, run) => /* @__PURE__ */ jsx(ui4.box, { style: { alignItems: "center", paddingTop: 4 }, children: /* @__PURE__ */ jsx(ui4.button, { kind: "ghost", size: "sm", disabled: reading2, onClick: run, children: reading2 ? "Loading…" : "Load more" }) });

// context.tsx
import { jsx as jsx2, jsxs as jsxs2 } from "swarm/jsx-runtime";
var projects = /* @__PURE__ */ new Map();
var asking = /* @__PURE__ */ new Set();
function projectOf(thread) {
  const p = projects.get(thread);
  if (p !== void 0 || asking.has(thread)) return p ?? "";
  asking.add(thread);
  void call3("ThreadInfo", { thread }).then((t) => projects.set(thread, t.project)).catch(() => projects.set(thread, "")).finally(() => {
    asking.delete(thread);
    ui5.update();
  });
  return "";
}
function trim() {
  while (projects.size > 100) projects.delete(projects.keys().next().value);
}
var lastOf = (fs) => fs.map((f) => fwd.deliveries.get(f.id)?.[0]).filter((d) => !!d).sort((a, b) => b.at - a.at)[0];
var shortUrl = (u) => u.replace(/^https?:\/\//, "").replace(/^(localhost|127\.0\.0\.1|\[::1\])/, "");
var typed = ui5.store(/* @__PURE__ */ new Map(), { window: true, shallow: true });
var busy = ui5.store(/* @__PURE__ */ new Set(), { window: true, shallow: true });
async function start(thread, url) {
  if (busy.has(thread)) return;
  busy.add(thread);
  ui5.update();
  try {
    const r = remembered(projectOf(thread));
    const { warn } = await listen(thread, projectOf(thread), url, r?.url === url ? r.events : ["*"]);
    typed.delete(thread);
    ui5.toast(warn || `Forwarding test events to ${shortUrl(url)}. Its signing secret is copied: set the server's STRIPE_WEBHOOK_SECRET to it.`);
    ui5.copy(signingSecret());
  } catch (e) {
    ui5.toast(message(e));
  }
  busy.delete(thread);
  ui5.update();
}
async function fire(name) {
  const c = connOf("test");
  if (!c) return;
  try {
    const made = await trigger(c, name);
    ui5.toast(made.note ?? `Made ${made.objects.map((o) => o.id).join(", ")}: its events are on their way.`);
  } catch (e) {
    ui5.toast(message(e));
  }
}
var QUICK = [
  { name: "payment_intent.succeeded", title: "Payment succeeded" },
  { name: "payment_intent.payment_failed", title: "Payment declined" },
  { name: "customer.subscription.created", title: "New subscription" },
  { name: "invoice.payment_failed", title: "Invoice payment failed" },
  { name: "customer.subscription.deleted", title: "Subscription canceled" },
  { name: "subscription.renewal", title: "Subscription renews" }
];
function deliveryRow(d) {
  return /* @__PURE__ */ jsxs2(ui5.box, { style: { flexDirection: "row", gap: 8, alignItems: "center", minHeight: 24 }, children: [
    dot(ok(d) ? "green" : "red", ok(d) ? "Delivered" : "Failed"),
    /* @__PURE__ */ jsx2(ui5.text, { style: { fontFamily: "mono", fontSize: 12, ...line, flex: 1 }, children: d.type }),
    /* @__PURE__ */ jsx2(ui5.text, { style: { ...faint, color: ok(d) ? "text3" : "red", flexShrink: 0 }, children: d.status ? `${d.status} · ${d.ms}ms` : d.error }),
    /* @__PURE__ */ jsx2(ui5.text, { style: { ...faint, flexShrink: 0 }, children: ago(Math.floor(d.at / 1e3)) })
  ] }, `${d.event}-${d.at}`);
}
function registerContext() {
  ui5.context({
    id: "stripe",
    title: "Stripe",
    icon: "stripe:logo",
    group: "stripe",
    summary: ({ thread }) => {
      if (!connOf("test")) return null;
      trim();
      const fs = forwardsOf(thread);
      if (!fs.length && !stripeProjects().includes(projectOf(thread))) return null;
      if (!fs.length) return /* @__PURE__ */ jsx2(ui5.text, { style: { ...line, color: "text2" }, children: "Webhooks not forwarded" });
      const last = lastOf(fs);
      return /* @__PURE__ */ jsxs2(ui5.box, { label: `Webhooks to ${fs.map((f) => f.url).join(", ")}`, style: { flexDirection: "row", gap: 6, alignItems: "center", minWidth: 0 }, children: [
        /* @__PURE__ */ jsx2(ui5.text, { style: { ...line, fontWeight: 500 }, children: `Webhooks → ${shortUrl(fs[0].url)}` }),
        fs.length > 1 ? /* @__PURE__ */ jsx2(ui5.text, { style: { ...faint, flexShrink: 0 }, children: `+${fs.length - 1}` }) : null,
        last && !ok(last) ? /* @__PURE__ */ jsx2(ui5.text, { style: { color: "red", flexShrink: 0, whiteSpace: "nowrap" }, children: last.status ? `${last.status} on ${last.type}` : "Not delivered" }) : last ? /* @__PURE__ */ jsx2(ui5.text, { style: { ...faint, ...line }, children: `${last.type} ${ago(Math.floor(last.at / 1e3))}` }) : null
      ] });
    },
    badge: ({ thread }) => {
      const fs = forwardsOf(thread);
      if (!fs.length) return null;
      if (fs.some((f) => fwd.sending.has(f.id))) return dot("accent", "Sending an event", true);
      const last = lastOf(fs);
      if (fwd.endpoint.status === "error") return dot("red", fwd.endpoint.err);
      return last ? dot(ok(last) ? "green" : "red", ok(last) ? "Last event delivered" : "Last event failed") : dot("muted", "Waiting for events");
    },
    action: ({ thread }) => {
      if (!connOf("test")) return null;
      const fs = forwardsOf(thread);
      if (fs.length) return /* @__PURE__ */ jsx2(ui5.iconButton, { icon: "stop", label: "Stop forwarding webhooks", onClick: () => void stop(thread) });
      const r = fwd.routed ? remembered(projectOf(thread)) : void 0;
      return r ? /* @__PURE__ */ jsx2(ui5.iconButton, { icon: "play", label: `Forward webhooks to ${shortUrl(r.url)}`, disabled: busy.has(thread), onClick: () => void start(thread, r.url) }) : null;
    },
    details: ({ thread }) => {
      const fs = forwardsOf(thread);
      if (!fs.length && !fwd.routed) return /* @__PURE__ */ jsx2(ui5.text, { style: { fontSize: "small", color: "text2", whiteSpace: "normal" }, children: NEEDS_HTTP });
      if (!fs.length) {
        const r = remembered(projectOf(thread));
        const url = typed.get(thread) ?? r?.url ?? "";
        return /* @__PURE__ */ jsxs2(ui5.box, { style: { gap: 8 }, children: [
          /* @__PURE__ */ jsx2(ui5.text, { style: { fontSize: "small", color: "text2", whiteSpace: "normal" }, children: "Forward Stripe's test events to this thread's dev server, signed as Stripe signs them. Its agent can start it too: swarm stripe listen URL." }),
          /* @__PURE__ */ jsxs2(ui5.box, { style: { flexDirection: "row", gap: 8, alignItems: "center" }, children: [
            /* @__PURE__ */ jsx2(ui5.field, { value: url, placeholder: "localhost:3000/webhooks/stripe", onChange: (v) => void typed.set(thread, v), onSubmit: (v) => void start(thread, v), style: { flex: 1, fontFamily: "mono" } }, `fw-${thread}`),
            /* @__PURE__ */ jsx2(ui5.button, { size: "sm", kind: "primary", disabled: busy.has(thread) || !url.trim(), onClick: () => void start(thread, typed.get(thread) ?? url), children: busy.has(thread) ? "Starting…" : "Forward" })
          ] })
        ] });
      }
      return /* @__PURE__ */ jsxs2(ui5.box, { style: { gap: 10 }, children: [
        fwd.endpoint.status === "error" ? /* @__PURE__ */ jsx2(ui5.text, { style: { color: "red", whiteSpace: "normal" }, children: fwd.endpoint.err }) : null,
        fs.map((f) => {
          const ds = (fwd.deliveries.get(f.id) ?? []).slice(0, 5);
          const n = fwd.counts.get(f.id);
          return /* @__PURE__ */ jsxs2(ui5.box, { style: { gap: 4 }, children: [
            /* @__PURE__ */ jsxs2(ui5.box, { style: { flexDirection: "row", gap: 8, alignItems: "center" }, children: [
              /* @__PURE__ */ jsx2(ui5.text, { style: { fontFamily: "mono", fontSize: 12, fontWeight: 500, ...line, flex: 1 }, children: f.url }),
              /* @__PURE__ */ jsx2(ui5.text, { style: { ...faint, flexShrink: 0 }, children: n ? `${n.ok} delivered${n.failed ? `, ${n.failed} failed` : ""}` : f.events.includes("*") ? "Every event" : f.events.join(", ") }),
              /* @__PURE__ */ jsx2(ui5.iconButton, { icon: "x", label: `Stop forwarding to ${f.url}`, onClick: () => void stop(thread, f.url) })
            ] }),
            ds.length ? ds.map(deliveryRow) : /* @__PURE__ */ jsx2(ui5.text, { style: faint, children: "Waiting for an event: trigger one below, or do it in your app." })
          ] }, f.id);
        }),
        /* @__PURE__ */ jsxs2(ui5.box, { style: { flexDirection: "row", gap: 8, alignItems: "center", flexWrap: "wrap" }, children: [
          /* @__PURE__ */ jsx2(ui5.menu, { label: "Trigger", icon: "bolt", kind: "secondary", size: "sm", children: QUICK.map((q) => /* @__PURE__ */ jsx2(ui5.item, { label: q.title, detail: q.name, onClick: () => void fire(q.name) }, q.name)) }),
          /* @__PURE__ */ jsx2(ui5.button, { size: "sm", kind: "ghost", icon: "copy", onClick: () => {
            ui5.copy(signingSecret());
            ui5.toast("Copied the signing secret: the server's STRIPE_WEBHOOK_SECRET.");
          }, children: "Signing secret" }),
          /* @__PURE__ */ jsx2(ui5.spacer, {}),
          /* @__PURE__ */ jsx2(ui5.iconButton, { icon: "external", label: "Events in Stripe's page", href: `swarm://plugin/${PAGE}/events` })
        ] })
      ] });
    }
  });
  agents.instructions(({ thread, project }) => {
    if (!connOf("test") && !connOf("live")) return null;
    const fs = forwardsOf(thread);
    if (fs.length) return `This thread forwards Stripe's test webhooks to ${fs.map((f) => f.url).join(", ")}, signed with ${signingSecret()} (the server's STRIPE_WEBHOOK_SECRET). \`swarm stripe trigger EVENT --wait\` makes one and shows what the server answered; the stripe skill says more.`;
    const r = remembered(project);
    if (!r) return null;
    if (!fwd.routed) return "This project uses Stripe. Forwarding its test webhooks to a dev server needs Stripe's Receive HTTP requests permission, granted in Plugins, Stripe, Permissions.";
    return `This project uses Stripe. To test its webhooks, forward test events to its dev server with \`swarm stripe listen ${shortUrl(r.url).replace(/^:/, "localhost:")}\` (as last time), signed with ${signingSecret()}; the stripe skill says more.`;
  });
}

// directive.tsx
import { ui as ui6 } from "swarm";
import { jsx as jsx3, jsxs as jsxs3 } from "swarm/jsx-runtime";
var KEEP3 = 200;
var RETRY = 3e4;
var cache = /* @__PURE__ */ new Map();
var forgetCards = () => cache.clear();
function read(mo, id) {
  const key2 = `${mo}:${id}`;
  const hit = cache.get(key2);
  if (hit && !(hit.err && Date.now() - hit.at > RETRY)) {
    cache.delete(key2);
    cache.set(key2, hit);
    return hit;
  }
  const s = { reading: true, at: Date.now() };
  cache.set(key2, s);
  while (cache.size > KEEP3) cache.delete(cache.keys().next().value);
  const c = connOf(mo);
  const kind = kindOf(id);
  if (!c || !kind) {
    s.reading = false;
    s.err = !kind ? `${id} isn't an id of Stripe's.` : `Stripe has no ${mo} key.`;
    return s;
  }
  void req(c, "GET", `${pathOf[kind]}/${encodeURIComponent(id)}`, kind === "subscription" ? { "expand[]": "customer" } : kind === "payment_intent" ? { "expand[]": "latest_charge" } : {}).then((o) => s.obj = o).catch((e) => s.err = message(e)).finally(() => {
    s.reading = false;
    s.at = Date.now();
    ui6.update();
  });
  return s;
}
function said(o) {
  const k = kindOf(o.id);
  if (k === "customer") return { title: o.name || o.email || o.id, sub: [o.name ? o.email : "", `since ${date(o.created)}`].filter(Boolean).join(" · ") };
  if (k === "subscription") {
    const it = o.items.data[0];
    return { title: `${customerLabel(o.customer)}`, sub: it ? `${productName(it.price.product) || it.price.id} · ${priceText(it.price, it.quantity ?? 1)}` : "", status: subStatus(o.status, o.cancel_at_period_end || !!o.cancel_at) };
  }
  if (k === "invoice") return { title: `${money(o.total, o.currency)} invoice`, sub: [o.number, o.customer_email].filter(Boolean).join(" · "), status: invoiceStatus(o) };
  if (k === "charge") return { title: `${money(o.amount, o.currency)} payment`, sub: [o.billing_details?.email, date(o.created, true)].filter(Boolean).join(" · "), status: chargeStatus(o) };
  if (k === "payment_intent") return { title: `${money(o.amount, o.currency)} payment`, sub: date(o.created, true), status: typeof o.latest_charge === "object" && o.latest_charge ? chargeStatus(o.latest_charge) : { label: o.status.replace(/_/g, " "), tone: o.status === "succeeded" ? "green" : "muted" } };
  if (k === "payout") return { title: `${money(o.amount, o.currency)} payout`, sub: `arrives ${date(o.arrival_date)}`, status: payoutStatus(o) };
  if (k === "dispute") return { title: `${money(o.amount, o.currency)} dispute`, sub: o.reason.replace(/_/g, " "), status: disputeStatus(o) };
  if (k === "product") return { title: o.name, sub: "Product", status: o.active ? void 0 : { label: "Archived", tone: "muted" } };
  if (k === "price") return { title: priceText(o), sub: "Price" };
  if (k === "event") return { title: o.type, sub: date(o.created, true), status: { label: eventText(o.type), tone: eventTone(o.type) } };
  if (k === "checkout_session") return { title: "Checkout session", sub: o.customer_details?.email ?? "", status: sessionStatus(o) };
  return { title: o.id, sub: o.object ?? "" };
}
function registerDirective() {
  ui6.directive({
    name: "stripe",
    render: ({ args }) => {
      const id = String(args.id ?? "").trim();
      const mo = args.mode === "live" ? "live" : "test";
      const s = read(mo, id);
      const kind = kindOf(id);
      const body2 = s.obj ? (() => {
        const t = said(s.obj);
        return /* @__PURE__ */ jsxs3(ui6.box, { style: { flex: 1, minWidth: 0, gap: 2 }, children: [
          /* @__PURE__ */ jsxs3(ui6.box, { style: { flexDirection: "row", gap: 8, alignItems: "center", minWidth: 0 }, children: [
            /* @__PURE__ */ jsx3(ui6.text, { style: { fontWeight: 500, ...line }, children: t.title }),
            t.status ? badge(t.status.tone, t.status.label) : null,
            mo === "test" ? /* @__PURE__ */ jsx3(ui6.text, { style: { ...faint, color: "amber", flexShrink: 0 }, children: "Test" }) : null
          ] }),
          /* @__PURE__ */ jsx3(ui6.text, { style: { ...faint, ...line }, children: t.sub ? `${t.sub} · ${id}` : id })
        ] });
      })() : /* @__PURE__ */ jsxs3(ui6.box, { style: { flex: 1, minWidth: 0, gap: 2 }, children: [
        /* @__PURE__ */ jsx3(ui6.text, { style: { fontWeight: 500, ...line }, children: kind ? kindLabel[kind] : "Stripe" }),
        /* @__PURE__ */ jsx3(ui6.text, { style: { ...faint, ...line, color: s.err ? "red" : "text3" }, children: s.err ?? (s.reading ? `Reading ${id}…` : id) })
      ] });
      return /* @__PURE__ */ jsxs3(
        ui6.pressable,
        {
          label: `Open ${id} on Stripe's page`,
          onClick: () => {
            setMode(mo);
            ui6.navTo(PAGE, `${mo}/r/${id}`);
          },
          style: { flexDirection: "row", gap: 10, alignItems: "center", padding: "s4 s5", borderRadius: "card", backgroundColor: "raised", boxShadow: "0 0 0 1px edge", hover: { backgroundColor: "color-mix(in srgb, text 4%, raised)" }, transition: { duration: 120, colors: true }, maxWidth: 520 },
          children: [
            /* @__PURE__ */ jsx3(ui6.icon, { icon: "stripe:logo", style: { width: 16, height: 16, color: "#635bff", flexShrink: 0 } }),
            body2,
            /* @__PURE__ */ jsx3(ui6.icon, { icon: "chevron-right", style: { width: 14, height: 14, color: "text3", flexShrink: 0 } })
          ]
        }
      );
    }
  });
}

// page.tsx
import { ui as ui10 } from "swarm";

// detail.tsx
import { ui as ui7 } from "swarm";
import { jsx as jsx4, jsxs as jsxs4 } from "swarm/jsx-runtime";
var join = (base, id) => id ? base ? `${base}/r/${id}` : `r/${id}` : base;
var go = (base, id) => ui7.navTo(PAGE, join(base, id), id && kindOf(id) ? { title: kindLabel[kindOf(id)] } : void 0);
function link(base, id, text) {
  if (!id) return /* @__PURE__ */ jsx4(ui7.text, { style: { color: "text3" }, children: "—" });
  return /* @__PURE__ */ jsx4(ui7.pressable, { label: `Open ${text ?? id}`, onClick: () => go(base, id), style: { flexShrink: 1, minWidth: 0, hover: { opacity: 0.8 } }, children: /* @__PURE__ */ jsx4(ui7.text, { style: { color: "accent", ...line }, children: text ?? id }) }, `l-${id}`);
}
var plain = (t, mono = false) => /* @__PURE__ */ jsx4(ui7.text, { selectable: true, style: { flexShrink: 1, minWidth: 0, whiteSpace: "normal", ...mono ? { fontFamily: "mono", fontSize: 12 } : {} }, children: t === null || t === void 0 || t === "" ? "—" : String(t) });
var words = (s) => s.replace(/_/g, " ").replace(/^./, (x) => x.toUpperCase());
function facts(rows) {
  const shown = rows.filter(([, v]) => v !== false && v !== null && v !== void 0);
  return list(shown.map(([k, v]) => fact(k, v)));
}
function metaRows(md) {
  return Object.entries(md ?? {}).slice(0, 20).map(([k, v]) => [k, plain(v, true)]);
}
async function act(id, a, o) {
  const c = conn();
  if (!c || o.busy) return;
  if (c.mode === "live" || a.danger) {
    const yes = await ui7.confirm({
      title: `${a.title}?`,
      text: `This ${a.says}.${c.mode === "live" ? " This is live mode: a real customer, real money." : ""}`,
      action: a.title,
      danger: a.danger || c.mode === "live"
    });
    if (!yes) return;
  }
  o.busy = a.id;
  ui7.update();
  try {
    await a.run(c);
    ui7.toast(`${a.title}: done.`);
    changed(id);
    await readObject(id, true);
  } catch (e) {
    if (e instanceof StripeError && e.approval) ui7.toast(e.message, e.approval.url ? { action: "Review in Stripe", href: e.approval.url } : void 0);
    else ui7.toast(`${a.title} failed: ${e instanceof Error ? e.message : String(e)}`);
  }
  o.busy = "";
  ui7.update();
}
function askAgent(kind, obj) {
  const m = mode();
  const what = `${kindLabel[kind].toLowerCase()} ${obj.id}`;
  const lines = {
    dispute: `Help me respond to Stripe dispute ${obj.id} (${money(obj.amount, obj.currency)}, reason ${obj.reason}). Read it and its payment with \`swarm stripe show\`, look up the customer in our own data, and draft the evidence I should submit in Stripe's dashboard. Don't accept or close it.`,
    charge: obj.status === "failed" ? `Find out why Stripe payment ${obj.id} failed (${obj.failure_message ?? obj.failure_code ?? "no message"}) and whether our code handles it well. Read it with \`swarm stripe show ${obj.id}\`.` : void 0,
    subscription: obj.status === "past_due" ? `Stripe subscription ${obj.id} is past due. Read it with \`swarm stripe show ${obj.id}\`, check what our app does for a past-due customer, and tell me what you'd do. Don't change it in Stripe without asking.` : void 0,
    invoice: obj.status === "open" ? `Look into Stripe invoice ${obj.id}: why it's unpaid, and what our app shows the customer. Read it with \`swarm stripe show ${obj.id}\`.` : void 0,
    event: `Check that our webhook handler handles Stripe event ${obj.id} (${obj.type}) correctly. Read it with \`swarm stripe show ${obj.id}\`, find the handler, and if a thread forwards webhooks, send it again with \`swarm stripe replay ${obj.id}\`.`
  };
  const prompt = lines[kind] ?? `Look into Stripe ${what} (${m} mode): read it with \`swarm stripe show ${obj.id}\` and tell me what you find.`;
  ui7.prefill({ project: stripeProjects()[0], prompt });
}
function customerBody(c, r, base) {
  const pm = c.invoice_settings?.default_payment_method;
  const subs = r.subs ?? [];
  const charges = r.charges ?? [];
  const invoices = r.invoices ?? [];
  const methods = r.methods ?? [];
  return [
    facts([
      ["Email", c.email ? plain(c.email) : null],
      ["Phone", c.phone ? plain(c.phone) : null],
      ["Since", plain(date(c.created, true))],
      ["Country", c.address?.country ? plain([c.address.city, c.address.country].filter(Boolean).join(", ")) : null],
      ["Balance", c.balance ? plain(`${money(-c.balance, c.currency ?? "usd")} ${c.balance < 0 ? "credit" : "owed"}`) : null],
      ["Pays with", pm && typeof pm === "object" ? plain(cardText(pm.card) || pm.type) : null],
      ["Test clock", c.test_clock ? plain(c.test_clock, true) : null],
      ["Description", c.description ? plain(c.description) : null],
      ...metaRows(c.metadata)
    ]),
    subs.length ? sectionHead("Subscriptions") : null,
    subs.length ? list(subs.map((s) => miniSub(s, base))) : null,
    charges.length ? sectionHead("Payments") : null,
    charges.length ? list(charges.slice(0, 10).map((ch) => miniCharge(ch, base))) : null,
    invoices.length ? sectionHead("Invoices") : null,
    invoices.length ? list(invoices.slice(0, 10).map((i) => miniInvoice(i, base))) : null,
    methods.length ? sectionHead("Payment methods") : null,
    methods.length ? list(methods.map((p) => objRow({ key: p.id, icon: "credit-card", title: cardText(p.card) || p.type, sub: p.card ? `Expires ${p.card.exp_month}/${p.card.exp_year}` : "", label: cardText(p.card), onClick: () => ui7.copy(p.id) }))) : null
  ];
}
function miniSub(s, base) {
  const st = subStatus(s.status, s.cancel_at_period_end || !!s.cancel_at);
  const it = s.items.data[0];
  return objRow({ key: s.id, icon: "subscription", title: it ? `${productName(it.price.product) || it.price.nickname || it.price.id}` : s.id, sub: [it ? priceText(it.price, it.quantity ?? 1) : "", subWhen(s)].filter(Boolean).join(" · "), end: [badge(st.tone, st.label)], label: s.id, onClick: () => go(base, s.id) });
}
function miniCharge(c, base) {
  const st = chargeStatus(c);
  return objRow({ key: c.id, icon: c.status === "failed" ? "alert-circle" : "credit-card", iconTone: c.status === "failed" ? "red" : "text2", title: c.description || cardText(c.payment_method_details?.card) || c.id, sub: date(c.created, true), amount: money(c.amount, c.currency), end: [badge(st.tone, st.label)], label: c.id, onClick: () => go(base, c.id) });
}
function miniInvoice(i, base) {
  const st = invoiceStatus(i);
  return objRow({ key: i.id, icon: "invoice", title: i.number ?? i.id, sub: date(i.created), amount: money(i.total, i.currency), end: [badge(st.tone, st.label)], label: i.id, onClick: () => go(base, i.id) });
}
function subscriptionBody(s, r, base) {
  const it = s.items.data;
  const up = r.upcoming;
  const invoices = r.invoices ?? [];
  const pm = s.default_payment_method;
  const discounts = (s.discounts ?? []).filter((d) => typeof d === "object" && !!d.coupon);
  return [
    facts([
      ["Customer", link(base, idOf(s.customer), customerLabel(s.customer))],
      ...it.map((x, i) => [i ? "" : it.length > 1 ? "Items" : "Plan", plain(`${productName(x.price.product) || x.price.nickname || x.price.id} · ${priceText(x.price, x.quantity ?? 1)}${(x.quantity ?? 1) > 1 ? ` (${x.quantity}×)` : ""}`)]),
      ["Started", plain(date(s.start_date, true))],
      ["Period", it[0]?.current_period_start ? plain(`${date(it[0].current_period_start)} to ${date(it[0].current_period_end)}`) : null],
      ["Trial", s.trial_end ? plain(`${s.trial_start ? date(s.trial_start) : ""} to ${date(s.trial_end)}`) : null],
      ["Next", plain(subWhen(s))],
      ["Pays with", pm && typeof pm === "object" ? plain(cardText(pm.card) || pm.type) : s.collection_method === "send_invoice" ? plain("Invoices sent by email") : null],
      ["Discount", discounts.length ? plain(discounts.map((d) => d.coupon.name || (d.coupon.percent_off ? `${d.coupon.percent_off}% off` : `${money(d.coupon.amount_off, d.coupon.currency)} off`)).join(", ")) : null],
      ["Canceled because", s.cancellation_details?.reason ? plain([s.cancellation_details.reason.replace(/_/g, " "), s.cancellation_details.feedback?.replace(/_/g, " "), s.cancellation_details.comment].filter(Boolean).join(" · ")) : null],
      ["Latest invoice", s.latest_invoice ? link(base, idOf(s.latest_invoice), typeof s.latest_invoice === "object" ? `${s.latest_invoice.number ?? s.latest_invoice.id} · ${invoiceStatus(s.latest_invoice).label}` : void 0) : null],
      ["Test clock", s.test_clock ? plain(s.test_clock, true) : null],
      ...metaRows(s.metadata)
    ]),
    up ? sectionHead("Next invoice") : null,
    up ? list([
      objRow({ key: "up", icon: "calendar", title: money(up.amount_due, up.currency), sub: `On ${date(up.next_payment_attempt ?? up.period_end ?? it[0]?.current_period_end)}${up.lines?.data.length ? ` · ${up.lines.data.map((l) => l.description).filter(Boolean).slice(0, 2).join(", ")}` : ""}`, label: "Next invoice" })
    ]) : null,
    invoices.length ? sectionHead("Invoices") : null,
    invoices.length ? list(invoices.map((i) => miniInvoice(i, base))) : null
  ];
}
function invoiceBody(i, base) {
  const sub = i.parent?.subscription_details?.subscription;
  return [
    facts([
      ["Customer", link(base, idOf(i.customer), i.customer_name || i.customer_email || customerLabel(i.customer))],
      ["Number", i.number ? plain(i.number, true) : null],
      ["Created", plain(date(i.created, true))],
      ["Due", i.due_date ? plain(date(i.due_date)) : null],
      ["Period", i.period_start && i.period_end && i.period_end !== i.period_start ? plain(`${date(i.period_start)} to ${date(i.period_end)}`) : null],
      ["Why", i.billing_reason ? plain(i.billing_reason.replace(/_/g, " ").replace(/^./, (x) => x.toUpperCase())) : null],
      ["Amount due", plain(money(i.amount_due, i.currency))],
      ["Paid", i.amount_paid ? plain(`${money(i.amount_paid, i.currency)}${i.status_transitions?.paid_at ? ` on ${date(i.status_transitions.paid_at)}` : ""}`) : null],
      ["Left to pay", i.amount_remaining && i.status === "open" ? plain(money(i.amount_remaining, i.currency)) : null],
      ["Attempts", i.attempt_count ? plain(`${i.attempt_count}${i.next_payment_attempt ? `, next ${date(i.next_payment_attempt, true)}` : ", no more planned"}`) : null],
      ["Subscription", sub ? link(base, idOf(sub)) : null],
      ["Error", i.last_finalization_error?.message ? plain(i.last_finalization_error.message) : null]
    ]),
    i.lines?.data.length ? sectionHead("Lines") : null,
    i.lines?.data.length ? list(
      i.lines.data.map((l) => /* @__PURE__ */ jsxs4(ui7.box, { style: { flexDirection: "row", gap: 10, alignItems: "baseline", padding: phone.on ? "10 14" : "s4 s5" }, children: [
        /* @__PURE__ */ jsxs4(ui7.box, { style: { flex: 1, minWidth: 0, gap: 2 }, children: [
          /* @__PURE__ */ jsx4(ui7.text, { style: { whiteSpace: "normal" }, children: l.description ?? "Line" }),
          l.period && l.period.end !== l.period.start ? /* @__PURE__ */ jsx4(ui7.text, { style: faint, children: `${date(l.period.start)} to ${date(l.period.end)}` }) : null
        ] }),
        l.quantity && l.quantity > 1 ? /* @__PURE__ */ jsx4(ui7.text, { style: faint, children: `${l.quantity}×` }) : null,
        /* @__PURE__ */ jsx4(ui7.text, { style: { fontWeight: 500, flexShrink: 0 }, children: money(l.amount, l.currency) })
      ] }, l.id))
    ) : null,
    i.hosted_invoice_url || i.invoice_pdf ? /* @__PURE__ */ jsxs4(ui7.box, { style: { flexDirection: "row", gap: 8, flexWrap: "wrap" }, children: [
      i.hosted_invoice_url ? /* @__PURE__ */ jsx4(ui7.button, { size: "sm", icon: "external", href: i.hosted_invoice_url, children: "Invoice page" }) : null,
      i.invoice_pdf ? /* @__PURE__ */ jsx4(ui7.button, { size: "sm", icon: "download", href: i.invoice_pdf, children: "PDF" }) : null
    ] }) : null
  ];
}
function chargeBody(c, r, base, pi) {
  const bt = typeof c.balance_transaction === "object" ? c.balance_transaction : void 0;
  const refunds = c.refunds?.data ?? [];
  const disputes = r.disputes ?? [];
  const o = c.outcome;
  return [
    facts([
      ["Customer", c.customer ? link(base, idOf(c.customer), customerLabel(c.customer, c.billing_details?.email ?? "")) : c.billing_details?.email ? plain(c.billing_details.email) : null],
      ["Description", c.description ? plain(c.description) : null],
      ["Paid with", c.payment_method_details?.card ? plain(`${cardText(c.payment_method_details.card)} · ${c.payment_method_details.card.exp_month}/${c.payment_method_details.card.exp_year}${c.payment_method_details.card.country ? ` · ${c.payment_method_details.card.country}` : ""}`) : c.payment_method_details?.type ? plain(c.payment_method_details.type) : null],
      ["When", plain(date(c.created, true))],
      ["Failed because", c.status === "failed" ? plain([c.failure_message, o?.seller_message].filter(Boolean).join(" ") || c.failure_code) : null],
      ["Risk", o?.risk_level ? /* @__PURE__ */ jsxs4(ui7.box, { style: { flexDirection: "row", gap: 6, alignItems: "center" }, children: [
        badge(o.risk_level === "highest" ? "red" : o.risk_level === "elevated" ? "amber" : "green", o.risk_level === "normal" ? "Normal" : o.risk_level === "elevated" ? "Elevated" : o.risk_level === "highest" ? "Highest" : o.risk_level),
        o.risk_score !== void 0 ? /* @__PURE__ */ jsx4(ui7.text, { style: faint, children: `Score ${o.risk_score}` }) : null
      ] }) : null],
      ["Fee", bt ? plain(`${money(bt.fee, bt.currency)} · ${money(bt.net, bt.currency)} net`) : null],
      ["Refunded", c.amount_refunded ? plain(money(c.amount_refunded, c.currency)) : null],
      ["Statement", c.calculated_statement_descriptor ? plain(c.calculated_statement_descriptor, true) : null],
      ["Payment", pi ? null : c.payment_intent ? plain(c.payment_intent, true) : null],
      ["Invoice", r.invoice ? link(base, r.invoice) : null],
      ["Receipt", c.receipt_url ? /* @__PURE__ */ jsx4(ui7.link, { href: c.receipt_url, children: "Receipt" }) : null],
      ...metaRows({ ...pi?.metadata ?? {}, ...c.metadata ?? {} })
    ]),
    refunds.length ? sectionHead("Refunds") : null,
    refunds.length ? list(refunds.map((x) => objRow({ key: x.id, icon: "money-refund", title: money(x.amount, x.currency), sub: [x.reason?.replace(/_/g, " "), date(x.created, true)].filter(Boolean).join(" · "), end: [badge(x.status === "succeeded" ? "green" : x.status === "failed" ? "red" : "amber", x.status)], label: x.id, onClick: () => ui7.copy(x.id) }))) : null,
    disputes.length ? sectionHead("Disputes") : null,
    disputes.length ? list(disputes.map((d) => objRow({ key: d.id, icon: "gavel", title: d.reason.replace(/_/g, " "), amount: money(d.amount, d.currency), end: [badge(disputeStatus(d).tone, disputeStatus(d).label)], label: d.id, onClick: () => go(base, d.id) }))) : null
  ];
}
function payoutBody(p, r, base) {
  const txns = r.txns ?? [];
  return [
    facts([
      ["Arrives", plain(date(p.arrival_date))],
      ["Made", plain(date(p.created, true))],
      ["How", plain(`${p.method === "instant" ? "Instant" : "Standard"}${p.automatic ? ", automatic" : ", by hand"}`)],
      ["Statement", p.statement_descriptor ? plain(p.statement_descriptor, true) : null],
      ["Failed because", p.failure_message ? plain(p.failure_message) : null]
    ]),
    txns.length ? sectionHead(`In this payout${txns.length >= 50 ? " (the first 50)" : ""}`) : null,
    txns.length ? list(
      txns.filter((t) => t.type !== "payout").map((t) => {
        const src = t.source;
        const id = typeof src === "string" ? src : src?.id;
        return objRow({ key: t.id, icon: t.amount < 0 ? "money-refund" : "credit-card", title: t.description || t.type.replace(/_/g, " "), sub: `${date(t.created)} · ${money(t.fee, t.currency)} fee`, amount: money(t.net, t.currency), label: t.id, onClick: () => id ? go(base, id) : ui7.copy(t.id) });
      })
    ) : null
  ];
}
function disputeBody(d, base) {
  const ch = typeof d.charge === "object" ? d.charge : void 0;
  const due = d.evidence_details?.due_by;
  return [
    disputeOpen(d) ? /* @__PURE__ */ jsxs4(ui7.card, { padding: "s5 s6", gap: "s3", tone: "red", style: { backgroundColor: "redSoft" }, children: [
      /* @__PURE__ */ jsx4(ui7.text, { style: { fontWeight: 500 }, children: due ? `Respond within ${until(due)}, by ${date(due, true)}` : "This dispute needs a response" }),
      /* @__PURE__ */ jsx4(ui7.text, { style: { fontSize: "small", color: "text2", whiteSpace: "normal" }, children: "Submit evidence in Stripe's dashboard, or accept it to lose the amount and close it. An agent can draft the evidence from your own records." }),
      /* @__PURE__ */ jsxs4(ui7.box, { style: { flexDirection: "row", gap: 8 }, children: [
        /* @__PURE__ */ jsx4(ui7.button, { size: "sm", kind: "dangerSolid", icon: "external", href: dashboardUrl(mode(), d.id), children: "Respond in Stripe" }),
        /* @__PURE__ */ jsx4(ui7.button, { size: "sm", icon: "sparkle", onClick: () => askAgent("dispute", d), children: "Draft with an agent" })
      ] })
    ] }) : null,
    facts([
      ["Reason", plain(words(d.reason))],
      ["Payment", link(base, idOf(d.charge), ch ? `${money(ch.amount, ch.currency)} · ${cardText(ch.payment_method_details?.card)}` : void 0)],
      ["Customer", ch?.customer ? link(base, idOf(ch.customer), customerLabel(ch.customer, ch.billing_details?.email ?? "")) : ch?.billing_details?.email ? plain(ch.billing_details.email) : null],
      ["Opened", plain(date(d.created, true))],
      ["Evidence", plain(d.evidence_details?.submission_count ? `Submitted ${d.evidence_details.submission_count}×` : d.evidence_details?.has_evidence ? "Saved, not submitted" : "None yet")]
    ])
  ];
}
function productBody(p, r, base) {
  const prices = r.prices ?? [];
  return [
    facts([
      ["Description", p.description ? plain(p.description) : null],
      ["Made", plain(date(p.created, true))],
      ...metaRows(p.metadata)
    ]),
    prices.length ? sectionHead("Prices") : null,
    prices.length ? list(prices.map((x) => objRow({ key: x.id, icon: "tag", title: priceText(x), sub: [x.nickname, x.lookup_key ? `lookup ${x.lookup_key}` : "", x.id === idOf(p.default_price) ? "Default" : ""].filter(Boolean).join(" · "), end: x.active ? [] : [badge("muted", "Archived")], label: x.id, onClick: () => go(base, x.id) }))) : null
  ];
}
function priceBody(p, base) {
  return facts([
    ["Product", link(base, idOf(p.product), productName(p.product))],
    ["Price", plain(priceText(p))],
    ["Nickname", p.nickname ? plain(p.nickname) : null],
    ["Lookup key", p.lookup_key ? plain(p.lookup_key, true) : null],
    ["Made", plain(date(p.created, true))],
    ...metaRows(p.metadata)
  ]);
}
function eventBody(e, base, o) {
  const obj = e.data.object;
  const prev = e.data.previous_attributes;
  const threads = [...new Set(fwd.list.map((f) => f.thread))];
  return [
    facts([
      ["Object", obj.id ? link(base, obj.id, `${obj.object ?? ""} ${obj.id}`.trim()) : null],
      ["When", plain(date(e.created, true))],
      ["API version", e.api_version ? plain(e.api_version, true) : null],
      ["Request", e.request?.id ? plain(e.request.id, true) : plain("Stripe's own (no request)")],
      ["Webhooks", plain(e.pending_webhooks ? `${e.pending_webhooks} not delivered yet` : "Delivered")]
    ]),
    prev ? sectionHead("What changed") : null,
    prev ? jsonBox(`prev-${e.id}`, prev, 240) : null,
    !e.livemode && threads.length ? sectionHead("Send to a dev server") : null,
    !e.livemode && threads.length ? list(
      fwd.list.map(
        (f) => objRow({
          key: f.id,
          icon: "outward-flow",
          title: f.url.replace(/^https?:\/\//, ""),
          sub: "Send this event again, signed as a new one",
          end: [/* @__PURE__ */ jsx4(ui7.button, { size: "sm", disabled: !!o.busy, onClick: () => void sendAgain(e.id, f.thread, f.url, o), children: o.busy === `send:${f.url}` ? "Sending…" : "Send" }, "go")],
          label: `Send to ${f.url}`,
          onClick: () => void sendAgain(e.id, f.thread, f.url, o)
        })
      )
    ) : null
  ];
}
async function sendAgain(id, thread, url, o) {
  o.busy = `send:${url}`;
  ui7.update();
  try {
    const [r] = await replay(thread, id, url);
    ui7.toast(r ? r.delivery.status ? `Sent: ${url} answered ${r.delivery.status}.` : `Not delivered: ${r.delivery.error}` : "Sent.");
  } catch (e) {
    ui7.toast(e instanceof Error ? e.message : String(e));
  }
  o.busy = "";
  ui7.update();
}
function sessionBody(s, base) {
  const items = s.line_items?.data ?? [];
  return [
    facts([
      ["Customer", s.customer ? link(base, idOf(s.customer), s.customer_details?.email || customerLabel(s.customer)) : s.customer_details?.email ? plain(s.customer_details.email) : null],
      ["Kind", plain(s.mode === "subscription" ? "Subscription" : s.mode === "setup" ? "Setup" : "Payment")],
      ["Paid", plain(s.payment_status.replace(/_/g, " "))],
      ["Made", plain(date(s.created, true))],
      ["Expires", s.status === "open" && s.expires_at ? plain(date(s.expires_at, true)) : null],
      ["Subscription", s.subscription ? link(base, s.subscription) : null],
      ["Payment", s.payment_intent ? link(base, s.payment_intent) : null],
      ["Invoice", s.invoice ? link(base, s.invoice) : null],
      ["Reference", s.client_reference_id ? plain(s.client_reference_id, true) : null],
      ["Page", s.status === "open" && s.url ? /* @__PURE__ */ jsx4(ui7.link, { href: s.url, children: "Open the checkout page" }) : null],
      ...metaRows(s.metadata)
    ]),
    items.length ? sectionHead("Items") : null,
    items.length ? list(items.map((l) => objRow({ key: l.id, icon: "tag", title: l.description ?? "Item", sub: l.quantity && l.quantity > 1 ? `${l.quantity}×` : "", amount: money(l.amount_total, l.currency), label: l.description ?? l.id }))) : null
  ];
}
function endpointBody(e) {
  return [
    facts([
      ["URL", plain(e.url)],
      ["API version", plain(e.api_version ?? "The account's")],
      ["Made", plain(date(e.created, true))],
      ["Description", e.description ? plain(e.description) : null]
    ]),
    sectionHead(e.enabled_events.includes("*") ? "Every event" : `${e.enabled_events.length} events`),
    e.enabled_events.includes("*") ? null : list(e.enabled_events.map((t) => /* @__PURE__ */ jsx4(ui7.box, { style: { padding: phone.on ? "10 14" : "s3 s5" }, children: /* @__PURE__ */ jsx4(ui7.text, { style: { fontFamily: "mono", fontSize: 12 }, children: t }) }, t)))
  ];
}
var ICONS = { customer: "user", subscription: "subscription", invoice: "invoice", payment_intent: "credit-card", charge: "credit-card", payout: "bank-statement", dispute: "gavel", product: "tag", price: "tag", event: "bolt", checkout_session: "cart-shopping", webhook_endpoint: "webhook", refund: "money-refund" };
function headOf(kind, obj) {
  switch (kind) {
    case "customer":
      return { title: obj.name || obj.email || obj.id, sub: obj.name && obj.email ? obj.email : "", status: obj.delinquent ? { label: "Delinquent", tone: "red" } : void 0 };
    case "subscription": {
      const it = obj.items.data[0];
      return { title: customerLabel(obj.customer), sub: it ? `${productName(it.price.product) || it.price.nickname || ""} · ${priceText(it.price, it.quantity ?? 1)}` : "", status: subStatus(obj.status, obj.cancel_at_period_end || !!obj.cancel_at) };
    }
    case "invoice":
      return { title: money(obj.total, obj.currency), sub: [obj.number, obj.customer_email].filter(Boolean).join(" · "), status: invoiceStatus(obj) };
    case "charge":
      return { title: money(obj.amount, obj.currency), sub: customerLabel(obj.customer, obj.billing_details?.email ?? ""), status: chargeStatus(obj) };
    case "payment_intent": {
      const ch = typeof obj.latest_charge === "object" ? obj.latest_charge : void 0;
      return { title: money(obj.amount, obj.currency), sub: customerLabel(obj.customer, ch?.billing_details?.email ?? ""), status: ch ? chargeStatus(ch) : { label: obj.status.replace(/_/g, " "), tone: obj.status === "succeeded" ? "green" : obj.status === "canceled" ? "muted" : "amber" } };
    }
    case "payout":
      return { title: money(obj.amount, obj.currency), sub: `Arrives ${date(obj.arrival_date)}`, status: payoutStatus(obj) };
    case "dispute":
      return { title: money(obj.amount, obj.currency), sub: `${words(obj.reason)} dispute`, status: disputeStatus(obj) };
    case "product":
      return { title: obj.name, sub: typeof obj.default_price === "object" && obj.default_price ? priceText(obj.default_price) : "", status: obj.active ? void 0 : { label: "Archived", tone: "muted" } };
    case "price":
      return { title: priceText(obj), sub: productName(obj.product), status: obj.active ? void 0 : { label: "Archived", tone: "muted" } };
    case "event":
      return { title: obj.type, sub: ago(obj.created), status: { label: eventText(obj.type), tone: eventTone(obj.type) } };
    case "checkout_session":
      return { title: obj.amount_total !== null && obj.amount_total !== void 0 ? money(obj.amount_total, obj.currency) : "Checkout", sub: obj.customer_details?.email ?? "", status: sessionStatus(obj) };
    case "webhook_endpoint":
      return { title: obj.url.replace(/^https?:\/\//, ""), sub: "", status: { label: obj.status === "enabled" ? "Enabled" : "Disabled", tone: obj.status === "enabled" ? "green" : "muted" } };
    default:
      return { title: obj.id, sub: "" };
  }
}
function body(kind, obj, o, p, base) {
  const r = o.related;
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
      return typeof obj.latest_charge === "object" && obj.latest_charge ? chargeBody(obj.latest_charge, r, base, obj) : facts([["Status", plain(obj.status.replace(/_/g, " "))], ["Made", plain(date(obj.created, true))], ["Error", obj.last_payment_error?.message ? plain(obj.last_payment_error.message) : null]]);
    case "payout":
      return payoutBody(obj, r, base);
    case "dispute":
      return disputeBody(obj, base);
    case "product":
      return productBody(obj, r, base);
    case "price":
      return priceBody(obj, base);
    case "event":
      return eventBody(obj, base, p);
    case "checkout_session":
      return sessionBody(obj, base);
    case "webhook_endpoint":
      return endpointBody(obj);
    default:
      return facts(Object.entries(obj).filter(([, v]) => v === null || typeof v !== "object").slice(0, 24).map(([k, v]) => [k, plain(v, k === "id")]));
  }
}
function renderDetail(id, base) {
  const kind = kindOf(id);
  const close = phone.on ? null : /* @__PURE__ */ jsx4(ui7.iconButton, { icon: "x", label: "Close", onClick: () => ui7.navTo(PAGE, base) }, "close");
  if (!kind)
    return /* @__PURE__ */ jsxs4(ui7.box, { style: { flexGrow: 1 }, children: [
      /* @__PURE__ */ jsxs4(ui7.box, { style: top, children: [
        /* @__PURE__ */ jsx4(ui7.spacer, {}),
        /* @__PURE__ */ jsx4(ui7.iconButton, { icon: "external", label: "Open in Stripe", href: dashboardUrl(mode(), id) }),
        close
      ] }),
      empty("search", "This page doesn't open these", `${id} opens in Stripe's dashboard.`, /* @__PURE__ */ jsx4(ui7.button, { size: "sm", icon: "external", href: dashboardUrl(mode(), id), children: "Open in Stripe" }))
    ] });
  const o = openedOf(id);
  const p = paneOf(id);
  void readObject(id);
  const obj = o.obj;
  const head = obj ? headOf(kind, obj) : void 0;
  const actions = obj ? actionsOf(obj) : [];
  const primary = actions.filter((a) => !a.danger).slice(0, 2);
  const rest = actions.filter((a) => !primary.includes(a));
  return /* @__PURE__ */ jsxs4(ui7.box, { style: { flexGrow: 1, minHeight: 0 }, children: [
    /* @__PURE__ */ jsxs4(ui7.box, { style: top, children: [
      phone.on ? null : /* @__PURE__ */ jsx4(ui7.icon, { icon: ICONS[kind] ?? "cube", style: { width: 15, height: 15, color: "text2", flexShrink: 0 } }),
      phone.on ? null : /* @__PURE__ */ jsx4(ui7.text, { style: { ...faint, color: "text2", fontWeight: 500, flexShrink: 0 }, children: kindLabel[kind] }),
      idChip(id),
      /* @__PURE__ */ jsx4(ui7.spacer, {}),
      o.reading && obj ? /* @__PURE__ */ jsx4(ui7.spinner, {}) : null,
      /* @__PURE__ */ jsx4(ui7.iconButton, { icon: "external", label: "Open in Stripe", href: dashboardUrl(mode(), id) }),
      obj ? /* @__PURE__ */ jsxs4(ui7.menu, { label: "", icon: "more", kind: "ghost", tooltip: "More", children: [
        rest.map((a) => /* @__PURE__ */ jsx4(ui7.item, { label: `${a.title}…`, danger: a.danger, disabled: !!p.busy, onClick: () => void act(id, a, p) }, a.id)),
        /* @__PURE__ */ jsx4(ui7.item, { icon: "sparkle", label: "Ask an agent", detail: "A new thread on it", onClick: () => askAgent(kind, obj) }),
        /* @__PURE__ */ jsx4(ui7.item, { icon: "copy", label: "Copy ID", onClick: () => {
          ui7.copy(id);
          ui7.toast(`Copied ${id}.`);
        } }),
        /* @__PURE__ */ jsx4(ui7.item, { icon: "code", label: p.raw ? "Hide JSON" : "Show JSON", onClick: () => {
          p.raw = !p.raw;
          ui7.update();
        } }),
        /* @__PURE__ */ jsx4(ui7.item, { icon: "refresh", label: "Read again", onClick: () => void readObject(id, true) })
      ] }) : null,
      phone.on ? null : close
    ] }),
    /* @__PURE__ */ jsx4(ui7.divider, {}),
    /* @__PURE__ */ jsx4(ui7.scroll, { style: { flexGrow: 1, minHeight: 0 }, children: /* @__PURE__ */ jsxs4(ui7.box, { style: { ...columnStyle(), maxWidth: 720, gap: 14, paddingTop: 16, paddingBottom: 28 }, children: [
      o.err ? problem(o.err) : null,
      !obj && o.reading ? /* @__PURE__ */ jsx4(ui7.card, { padding: "s0", children: skeleton([40, 25, 0, 70, 60, 80, 50]) }) : null,
      !obj && !o.reading && !o.err ? loading() : null,
      head ? /* @__PURE__ */ jsxs4(ui7.box, { style: { gap: 4 }, children: [
        /* @__PURE__ */ jsxs4(ui7.box, { style: { flexDirection: "row", gap: 10, alignItems: "center", minWidth: 0, flexWrap: "wrap" }, children: [
          /* @__PURE__ */ jsx4(ui7.text, { selectable: true, style: { fontSize: kind === "event" ? 16 : 22, fontWeight: 600, letterSpacing: -0.3, fontFamily: kind === "event" ? "mono" : void 0, ...line }, children: head.title }),
          head.status ? badge(head.status.tone, head.status.label) : null,
          obj.livemode === false && mode() === "live" ? badge("amber", "Test") : null
        ] }),
        head.sub ? /* @__PURE__ */ jsx4(ui7.text, { style: { color: "text2", ...line }, children: head.sub }) : null
      ] }) : null,
      primary.length ? /* @__PURE__ */ jsx4(ui7.box, { style: { flexDirection: "row", gap: 8, flexWrap: "wrap" }, children: primary.map((a) => /* @__PURE__ */ jsx4(ui7.button, { size: "sm", kind: "secondary", disabled: !!p.busy, onClick: () => void act(id, a, p), children: p.busy === a.id ? "Working…" : mode() === "live" || a.danger ? `${a.title}…` : a.title }, a.id)) }) : null,
      obj ? body(kind, obj, o, p, base) : null,
      obj && p.raw ? sectionHead("JSON") : null,
      obj && p.raw ? jsonBox(`json-${id}`, obj) : null
    ] }) })
  ] });
}

// settings.tsx
import { ui as ui9 } from "swarm";

// watch.ts
import { settings as settings3, storage as storage2, ui as ui8 } from "swarm";
var kinds = () => new Set(String(settings3.get("notify") ?? "problems,sales").split(",").filter(Boolean));
var notifyOn = (k) => kinds().has(k);
function setNotify(k, on2) {
  const s = kinds();
  on2 ? s.add(k) : s.delete(k);
  settings3.set({ notify: [...s].join(",") });
  ui8.update();
}
var EVERY = { events: 6e4, attention: 5 * 6e4 };
var TYPES = [
  "charge.dispute.created",
  "invoice.payment_failed",
  "payout.failed",
  "radar.early_fraud_warning.created",
  "customer.subscription.created",
  "customer.subscription.deleted",
  "customer.subscription.updated",
  "checkout.session.completed"
];
function tell(e) {
  const o = e.data.object;
  const prev = e.data.previous_attributes;
  const who = (x) => x?.customer_email || x?.customer_details?.email || x?.billing_details?.email || x?.customer_name || "";
  switch (e.type) {
    case "charge.dispute.created":
      return { kind: "problems", title: "New dispute", text: `${money(o.amount, o.currency)}, ${String(o.reason ?? "").replace(/_/g, " ")}${o.evidence_details?.due_by ? `: respond within ${until(o.evidence_details.due_by)}` : ""}`, id: o.id };
    case "invoice.payment_failed":
      return { kind: "problems", title: "Payment failed", text: `${money(o.amount_due, o.currency)}${who(o) ? ` from ${who(o)}` : ""}${o.next_payment_attempt ? `, retrying ${date(o.next_payment_attempt)}` : ", no more retries"}`, id: o.id };
    case "payout.failed":
      return { kind: "problems", title: "Payout failed", text: `${money(o.amount, o.currency)}: ${o.failure_message ?? "the bank refused it"}`, id: o.id };
    case "radar.early_fraud_warning.created":
      return { kind: "problems", title: "Early fraud warning", text: `On payment ${o.charge}: refund it to head off a dispute.`, id: typeof o.charge === "string" ? o.charge : o.id };
    case "customer.subscription.created": {
      if (o.status === "incomplete" || o.status === "incomplete_expired") return null;
      const it = o.items?.data?.[0];
      return { kind: "sales", title: o.status === "trialing" ? "New trial" : "New subscriber", text: it ? `${productName(it.price.product) || it.price.nickname || "A plan"}, ${priceText(it.price, it.quantity ?? 1)}` : "A new subscription", id: o.id };
    }
    case "checkout.session.completed":
      if (o.mode !== "payment" || o.payment_status !== "paid") return null;
      return { kind: "sales", title: "New payment", text: `${money(o.amount_total, o.currency)}${who(o) ? ` from ${who(o)}` : ""}`, id: o.payment_intent || o.id };
    case "customer.subscription.deleted":
      return { kind: "cancels", title: "Subscription ended", text: o.cancellation_details?.feedback ? `Because: ${String(o.cancellation_details.feedback).replace(/_/g, " ")}` : "A subscriber left", id: o.id };
    case "customer.subscription.updated":
      if (prev && prev.cancel_at_period_end === false && o.cancel_at_period_end) return { kind: "cancels", title: "Subscription cancelling", text: `Ends ${date(o.items?.data?.[0]?.current_period_end ?? o.cancel_at)}`, id: o.id };
      return null;
  }
  return null;
}
var events;
var attention;
var reading = false;
var MOST = 500;
async function poll() {
  const c = connOf("live");
  if (!c || reading) return;
  reading = true;
  try {
    const now = Math.floor(Date.now() / 1e3);
    let since = storage2.get("eventsSince") ?? 0;
    const told = new Set(storage2.get("eventsTold") ?? []);
    if (!since || now - since > 86400) {
      since = now - 60;
      told.clear();
    }
    const r = await all(c, "/v1/events", { "created[gte]": since, "types[]": TYPES }, MOST);
    const list2 = r.items.filter((e) => !told.has(e.id)).reverse();
    const on2 = kinds();
    for (const e of list2) {
      const t = tell(e);
      if (t && on2.has(t.kind)) ui8.notify(t.text, { title: t.title, href: `swarm://plugin/${PAGE}/live/r/${t.id}` });
    }
    const last = list2.length ? list2[list2.length - 1].created : since;
    const atLast = [...r.items.filter((e) => e.created === last).map((e) => e.id), ...last === since ? [...told] : []];
    storage2.set("eventsSince", last);
    storage2.set("eventsTold", [...new Set(atLast)]);
    if (list2.length) {
      for (const id of list2.map((e) => e.data.object.id).filter(Boolean)) changed(id, "live");
      void readAttention(true, "live");
    }
  } catch {
  }
  reading = false;
}
async function lookLive() {
  if (!connOf("live")) return;
  await readAttention(true, "live");
  syncNav();
}
function watch() {
  stopWatching();
  if (!connOf("live")) return;
  everyWindow(() => {
    events = setInterval(() => void poll(), EVERY.events);
    attention = setInterval(() => void lookLive(), EVERY.attention);
    void poll();
    void lookLive();
  });
}
function stopWatching() {
  if (events) clearInterval(events);
  if (attention) clearInterval(attention);
  events = attention = void 0;
}

// settings.tsx
import { jsx as jsx5, jsxs as jsxs5 } from "swarm/jsx-runtime";
var settingsHref = `swarm://settings/${PAGE}/${PAGE}`;
var forms = ui9.store({ by: {} }, { window: true, shallow: true });
var formOf = (where) => forms.by[where] ??= { test: "", live: "", busy: false, error: "" };
async function check(key2) {
  const kk = keyKind(key2);
  if (kk.problem) throw new Error(kk.problem);
  const c = { key: key2.trim(), mode: kk.mode, base: baseFor(key2.trim()) };
  try {
    const a = await req(c, "GET", "/v1/account");
    return { mode: kk.mode, account: { id: a.id, name: a.settings?.dashboard?.display_name || a.business_profile?.name || a.email || a.id, country: a.country, currency: a.default_currency } };
  } catch (e) {
    if (!(e instanceof StripeError) || e.status !== 403) throw e;
    await req(c, "GET", "/v1/balance");
    return { mode: kk.mode };
  }
}
async function connect(where) {
  const f = formOf(where);
  if (f.busy) return;
  const now = keys();
  const test = f.test.trim();
  const live2 = f.live.trim();
  if (!test && !live2) {
    f.error = "Give a key: a test key to try things, a live key to see your business.";
    return ui9.update();
  }
  f.busy = true;
  f.error = "";
  ui9.update();
  try {
    const next = { ...now };
    for (const [want, key2] of [["test", test], ["live", live2]]) {
      if (!key2) continue;
      const r = await check(key2);
      if (r.mode !== want) throw new Error(`That's a ${r.mode} key (${keyHint(key2)}): give it as the ${r.mode} key.`);
      const other = want === "test" ? live2 ? void 0 : next.live : next.test;
      if (r.account && next.account && r.account.id !== next.account.id && other && (want === "live" || !live2)) throw new Error(`That key is of another account (${r.account.name}) than the ${want === "test" ? "live" : "test"} key's (${next.account.name}). Both keys must be of one account.`);
      next[want] = key2;
      if (r.account) next.account = r.account;
    }
    const switched = !!now.account?.id && next.account?.id !== now.account.id;
    if (switched || test && now.test && test !== now.test) await retireEndpoint();
    saveKeys(next);
    if (fwd.list.length) void ensureEndpoint().catch(() => void 0);
    forget();
    if (live2 && !test) setMode("live");
    else if (test && !live2) setMode("test");
    f.test = "";
    f.live = "";
    ui9.toast(`Connected to ${next.account?.name ?? "Stripe"}.`);
    syncNav();
  } catch (e) {
    f.error = message(e);
  }
  f.busy = false;
  ui9.update();
}
async function removeKey(which) {
  const k = keys();
  const yes = await ui9.confirm({ title: `Remove the ${which} key?`, text: `Swarm forgets ${keyHint(k[which] ?? "")}. ${which === "test" ? "Webhook forwarding stops." : "The live dashboard and its notifications stop."} The key itself stays good in Stripe: roll it there if it leaked.`, action: "Remove", danger: true });
  if (!yes) return;
  if (which === "test") {
    await retireEndpoint();
    stopAll();
  }
  delete k[which];
  if (!k.test && !k.live) delete k.account;
  saveKeys(k);
  forget();
  syncNav();
  ui9.update();
}
function keyField(where, which) {
  const f = formOf(where);
  const kept2 = keys()[which];
  return /* @__PURE__ */ jsxs5(ui9.box, { style: { gap: 6 }, children: [
    /* @__PURE__ */ jsxs5(ui9.box, { style: { flexDirection: "row", alignItems: "center", gap: 8 }, children: [
      /* @__PURE__ */ jsx5(ui9.text, { style: { fontWeight: 500 }, children: which === "test" ? "Test key" : "Live key" }),
      kept2 ? /* @__PURE__ */ jsx5(ui9.text, { style: { ...faint, fontFamily: "mono" }, children: keyHint(kept2) }) : null,
      /* @__PURE__ */ jsx5(ui9.spacer, {}),
      kept2 ? /* @__PURE__ */ jsx5(ui9.button, { size: "sm", kind: "ghost", onClick: () => void removeKey(which), children: "Remove" }) : null
    ] }),
    /* @__PURE__ */ jsx5(ui9.field, { secret: true, value: f[which], placeholder: kept2 ? "Paste a new one to change it" : which === "test" ? "sk_test_… or rk_test_…" : "rk_live_… (a restricted key) or sk_live_…", onChange: (v) => void (f[which] = v), onSubmit: () => void connect(where), style: { fontFamily: "mono" } }, `${where}-${which}`)
  ] }, which);
}
function setupCard(where) {
  const f = formOf(where);
  const k = keys();
  return /* @__PURE__ */ jsxs5(ui9.card, { padding: phone.on ? "s5" : "s6", gap: "s5", style: { width: "100%", maxWidth: where === "page" ? 520 : void 0, alignSelf: "center" }, children: [
    where === "page" ? /* @__PURE__ */ jsxs5(ui9.box, { style: { gap: 6, alignItems: "flex-start" }, children: [
      /* @__PURE__ */ jsx5(ui9.icon, { icon: "stripe:logo", style: { width: 28, height: 28, color: "#635bff", marginBottom: 4 } }),
      /* @__PURE__ */ jsx5(ui9.text, { style: { fontSize: 17, fontWeight: 600 }, children: "Connect Stripe" }),
      /* @__PURE__ */ jsx5(ui9.text, { style: { color: "text2", whiteSpace: "normal" }, children: "Your revenue, subscribers and payments here, every customer and invoice a click away, and webhooks forwarded to each thread's dev server. Agents get the same through swarm stripe, never seeing the key." })
    ] }) : null,
    keyField(where, "test"),
    keyField(where, "live"),
    /* @__PURE__ */ jsx5(ui9.text, { style: { fontSize: "small", color: "text2", whiteSpace: "normal" }, children: "From Stripe's dashboard: Developers, API keys. For live, make a restricted key: Read on everything shows the dashboard; Write on Subscriptions, Invoices, Refunds and Disputes lets you act from here. Keys stay in your keychain, and agents never see them; live changes always ask you first." }),
    f.error ? problem(f.error) : null,
    /* @__PURE__ */ jsxs5(ui9.box, { style: { flexDirection: "row", gap: 8, alignItems: "center" }, children: [
      /* @__PURE__ */ jsx5(ui9.button, { kind: "primary", disabled: f.busy, onClick: () => void connect(where), children: f.busy ? "Checking…" : k.test || k.live ? "Save" : "Connect" }),
      /* @__PURE__ */ jsx5(ui9.button, { kind: "ghost", icon: "external", href: "https://dashboard.stripe.com/apikeys", children: "Get keys" })
    ] })
  ] });
}
function notifications() {
  const opts = [
    { key: "problems", title: "Problems", detail: "A dispute, a failed payment or payout, an early fraud warning" },
    { key: "sales", title: "Sales", detail: "A new subscriber, a payment" },
    { key: "cancels", title: "Cancellations", detail: "A subscription cancelled or set to cancel" }
  ];
  return list(
    opts.map((o) => /* @__PURE__ */ jsxs5(ui9.box, { style: { flexDirection: "row", alignItems: "center", gap: 12, padding: phone.on ? "10 14" : "s4 s5" }, children: [
      /* @__PURE__ */ jsxs5(ui9.box, { style: { flex: 1, minWidth: 0, gap: 2 }, children: [
        /* @__PURE__ */ jsx5(ui9.text, { style: { fontWeight: 500 }, children: o.title }),
        /* @__PURE__ */ jsx5(ui9.text, { style: { ...faint, ...line }, children: o.detail })
      ] }),
      /* @__PURE__ */ jsx5(ui9.toggle, { tooltip: `Notify me of ${o.title.toLowerCase()}`, checked: notifyOn(o.key), onChange: (v) => setNotify(o.key, v) })
    ] }, o.key))
  );
}
async function newSecret() {
  const yes = await ui9.confirm({ title: "Make a new signing secret?", text: "Forwarded events are signed with the new one from now on: each dev server's STRIPE_WEBHOOK_SECRET needs it, or it refuses them.", action: "Make a new one", danger: true });
  if (!yes) return;
  newSigningSecret();
  ui9.update();
}
function settingsPage({ args }) {
  setPhone(args);
  const k = keys();
  return /* @__PURE__ */ jsxs5(ui9.box, { style: { gap: 20 }, children: [
    k.account ? /* @__PURE__ */ jsxs5(ui9.box, { style: { gap: 6 }, children: [
      sectionHead("Account"),
      list([
        fact("Account", /* @__PURE__ */ jsx5(ui9.text, { style: line, children: k.account.name })),
        fact("ID", idChip(k.account.id)),
        k.account.currency ? fact("Currency", /* @__PURE__ */ jsx5(ui9.text, { children: k.account.currency.toUpperCase() })) : null,
        fact("Shown", /* @__PURE__ */ jsx5(ui9.text, { children: mode() === "live" ? "Live mode" : "Test mode" }))
      ].filter(Boolean))
    ] }) : null,
    /* @__PURE__ */ jsxs5(ui9.box, { style: { gap: 6 }, children: [
      sectionHead("Keys"),
      setupCard("settings")
    ] }),
    /* @__PURE__ */ jsxs5(ui9.box, { style: { gap: 6 }, children: [
      sectionHead("Tell me as it happens"),
      /* @__PURE__ */ jsx5(ui9.text, { style: { fontSize: "small", color: "text2", whiteSpace: "normal" }, children: "In live mode, Swarm looks at your account's events every minute while it runs, and notifies you of these." }),
      notifications()
    ] }),
    /* @__PURE__ */ jsxs5(ui9.box, { style: { gap: 6 }, children: [
      sectionHead("Webhook forwarding"),
      list([
        fact("Signing secret", idChip(signingSecret())),
        fact("Endpoint", /* @__PURE__ */ jsx5(ui9.text, { style: { ...line, color: "text2" }, children: fwd.endpoint.status === "on" ? "On: Stripe sends test events to Swarm" : fwd.endpoint.status === "off" ? "Off while nothing forwards" : fwd.endpoint.status === "error" ? fwd.endpoint.err : "Made as forwarding first starts" })),
        fact("Forwarding", /* @__PURE__ */ jsx5(ui9.text, { style: { color: "text2" }, children: fwd.list.length ? `${fwd.list.length} forward${fwd.list.length === 1 ? "" : "s"} now` : "None now" }))
      ]),
      /* @__PURE__ */ jsx5(ui9.text, { style: { fontSize: "small", color: "text2", whiteSpace: "normal" }, children: "Set each dev server's STRIPE_WEBHOOK_SECRET to the signing secret once: it stays the same for every thread." }),
      /* @__PURE__ */ jsx5(ui9.box, { style: { flexDirection: "row" }, children: /* @__PURE__ */ jsx5(ui9.button, { size: "sm", kind: "ghost", onClick: () => void newSecret(), children: "Make a new secret…" }) })
    ] })
  ] });
}

// page.tsx
import { jsx as jsx6, jsxs as jsxs6 } from "swarm/jsx-runtime";
var VIEWS = ["payments", "customers", "subscriptions", "invoices", "products", "checkout", "balance", "disputes", "events", "webhooks"];
function parsePath(path) {
  const named = /^(live|test)(?:\/|$)/.exec(path);
  if (named) path = path.slice(named[0].length);
  const mm = /^(.*?)(?:^|\/)r\/([^/]+)$/.exec(path);
  const base = mm ? mm[1] : path;
  const open = mm ? decodeURIComponent(mm[2]) : "";
  const first = base.split("/").filter(Boolean)[0] ?? "";
  const view = VIEWS.includes(first) ? first : "home";
  return { view, base: view === "home" ? "" : view, open, mode: named ? named[1] : void 0 };
}
var join2 = (base, open) => open ? base ? `${base}/r/${open}` : `r/${open}` : base;
var openIn = (base, id) => ui10.navTo(PAGE, join2(base, id), id && kindOf(id) ? { title: kindLabel[kindOf(id)] } : void 0);
var goTo = (view) => ui10.navTo(PAGE, view, { title: TITLES[view] });
var TITLES = {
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
  webhooks: "Webhooks"
};
function modeSwitch() {
  const k = keys();
  if (!k.test || !k.live) return null;
  return /* @__PURE__ */ jsx6(ui10.segmented, { label: "Mode", value: mode(), options: [{ value: "test", label: "Test" }, { value: "live", label: "Live" }], onChange: (v) => setMode(v), style: { flexShrink: 0 } }, "mode");
}
function readAll(view, force = true) {
  if (view === "home") {
    void readOverview(looking.range, force);
    void readAttention(force);
    void readBalance(force);
  } else if (view === "balance") {
    void readBalance(force);
    void readList("payouts", { force });
  } else void readList(view, { force });
}
var busy2 = (view) => view === "home" ? !!overviewOf(looking.range).reading || here().attention.reading : view === "balance" ? here().balance.reading || listOf("payouts").reading : listOf(view).reading;
function titleBar(view) {
  const c = conn();
  return /* @__PURE__ */ jsxs6(ui10.box, { style: { flex: 1, minWidth: 0, height: "100%", flexDirection: "row", gap: 6, alignItems: "center", paddingLeft: 16, paddingRight: 16 }, children: [
    /* @__PURE__ */ jsx6(ui10.text, { style: { fontSize: 14, fontWeight: 600, ...line }, children: view === "home" ? accountName() : TITLES[view] }),
    c && mode() === "test" ? /* @__PURE__ */ jsx6(ui10.box, { style: { marginLeft: 4, flexShrink: 0 }, children: testMark() }) : null,
    /* @__PURE__ */ jsx6(ui10.spacer, {}),
    c ? modeSwitch() : null,
    c ? refresh(busy2(view), () => readAll(view)) : null,
    c ? /* @__PURE__ */ jsx6(ui10.iconButton, { icon: "external", label: "Open Stripe's dashboard", href: dashboardUrl(mode()) }) : null,
    /* @__PURE__ */ jsx6(ui10.iconButton, { icon: "settings", label: "Stripe settings", href: settingsHref })
  ] });
}
function phoneHead(view) {
  const c = conn();
  const k = keys();
  return /* @__PURE__ */ jsxs6(ui10.menu, { label: "", icon: "more", kind: "ghost", tooltip: "More", children: [
    c && k.test && k.live ? /* @__PURE__ */ jsx6(ui10.item, { label: "Test mode", checked: mode() === "test", onClick: () => setMode("test") }) : null,
    c && k.test && k.live ? /* @__PURE__ */ jsx6(ui10.item, { label: "Live mode", checked: mode() === "live", onClick: () => setMode("live") }) : null,
    c ? /* @__PURE__ */ jsx6(ui10.item, { icon: "refresh", label: "Refresh", onClick: () => readAll(view) }) : null,
    c ? /* @__PURE__ */ jsx6(ui10.item, { icon: "external", label: "Open Stripe's dashboard", href: dashboardUrl(mode()) }) : null,
    /* @__PURE__ */ jsx6(ui10.item, { icon: "settings", label: "Stripe settings", href: settingsHref })
  ] });
}
var testBand = () => /* @__PURE__ */ jsxs6(ui10.box, { style: { flexDirection: "row", flexShrink: 0, alignItems: "center", justifyContent: "center", gap: 6, height: 26, backgroundColor: "color-mix(in srgb, amber 16%, transparent)" }, children: [
  /* @__PURE__ */ jsx6(ui10.icon, { icon: "flask", style: { width: 13, height: 13, color: "amber", flexShrink: 0 } }),
  /* @__PURE__ */ jsx6(ui10.text, { style: { fontSize: "small", fontWeight: 500, color: "amber" }, children: "Test mode" })
] }, "test-band");
function attentionRows(a, base) {
  const rows = [];
  const row = (key2, icon, tone, title, sub, go2) => objRow({ key: key2, icon, iconTone: tone, title, sub, label: title, onClick: go2, end: [/* @__PURE__ */ jsx6(ui10.icon, { icon: "chevron-right", style: { width: 14, height: 14, color: "text3", flexShrink: 0 } }, "chev")] });
  for (const d of a.disputes.slice(0, 3)) {
    const due = d.evidence_details?.due_by;
    rows.push(row(d.id, "gavel", "red", `Dispute of ${money(d.amount, d.currency)} needs a response`, `${d.reason.replace(/_/g, " ")}${due ? ` · respond within ${until(due)}` : ""}`, () => openIn(base, d.id)));
  }
  if (a.disputes.length > 3) rows.push(row("more-disputes", "gavel", "red", `${a.disputes.length - 3} more disputes need a response`, "", () => goTo("disputes")));
  if (a.pastDue.length)
    rows.push(
      row("pastdue", "subscription", "red", `${a.pastDue.length} subscription${a.pastDue.length === 1 ? "" : "s"} past due`, a.pastDue.slice(0, 3).map((s) => customerLabel(s.customer)).join(", ") + (a.pastDue.length > 3 ? "…" : ""), () => {
        setFilter("subscriptions", "past_due");
        goTo("subscriptions");
      })
    );
  if (a.overdue.length)
    rows.push(
      row("overdue", "invoice", "amber", `${a.overdue.length} invoice${a.overdue.length === 1 ? "" : "s"} unpaid`, `${money(a.overdue.reduce((s, i) => s + i.amount_remaining, 0), a.overdue[0].currency)} owed`, () => {
        setFilter("invoices", "open");
        goTo("invoices");
      })
    );
  for (const p of a.payouts) rows.push(row(p.id, "bank-statement", "red", `Payout of ${money(p.amount, p.currency)} failed`, p.failure_message ?? date(p.created), () => openIn(base, p.id)));
  for (const e of a.endpoints) rows.push(row(e.id, "webhook", "amber", "Webhook endpoint disabled", e.url, () => openIn("webhooks", e.id)));
  return rows;
}
var pctText = (f) => f === void 0 ? "—" : f === 0 || f === 1 ? `${f * 100}%` : `${(f * 100).toFixed(f > 0.995 || f < 0.1 ? 1 : 0)}%`;
function figures(o, base, open) {
  const v = o.volume;
  const p = o.payments;
  const r = o.recurring;
  const cur = v.currency;
  const short = (x) => money(x, cur, { short: true });
  const labels = o.buckets.map((b) => b.label);
  const rangeWord = RANGES.find((x) => x.value === o.range).label.toLowerCase();
  const mrrChange = change(r.mrr, r.mrrBefore);
  return /* @__PURE__ */ jsxs6(ui10.box, { style: { gap: phone.on ? 12 : 16 }, children: [
    kpis([
      { label: "Gross volume", value: money(v.total.gross, cur, { short: true }), change: changeText(change(v.total.gross, v.prev.gross)), sub: `${count(p.total.succeeded)} payment${p.total.succeeded === 1 ? "" : "s"}`, spark: v.gross, sparkKind: "bars", sparkColor: "accent", tooltip: `Money taken in the last ${rangeWord}, before refunds and fees; the change is against the ${rangeWord} before.` },
      { label: "Net volume", value: money(v.total.net, cur, { short: true }), change: changeText(change(v.total.net, v.prev.net)), sub: [`${money(v.total.fees, cur, { short: true })} fees`, v.total.disputes ? `${money(v.total.disputes, cur, { short: true })} disputed` : "", v.total.refunds || !v.total.disputes ? `${money(v.total.refunds, cur, { short: true })} refunded` : ""].filter(Boolean).join(" · "), spark: v.net, sparkKind: "bars", sparkColor: "green", tooltip: "Gross volume less refunds, disputes and Stripe's fees: what's left for you." },
      { label: "MRR", value: money(Math.round(r.mrr), r.currency, { short: true }), change: changeText(mrrChange), sub: `${money(Math.round(r.mrr * 12), r.currency, { short: true })} a year · ${money(Math.round(r.arpu), r.currency, { short: true })} each`, spark: r.mrrSeries, sparkColor: "violet", tooltip: "Monthly recurring revenue: what the subscriptions paying now bring a month, yearly ones as a twelfth, discounts off. The change and the line are at today's prices.", onClick: () => goTo("subscriptions") },
      { label: "Subscribers", value: count(r.active + r.pastDue), change: changeText(change(r.series[r.series.length - 1] ?? 0, r.atStart)), sub: [r.trialing ? `${r.trialing} trialing` : "", r.pastDue ? `${r.pastDue} past due` : "", r.cancelling ? `${r.cancelling} cancelling` : ""].filter(Boolean).join(" · ") || `${r.started} new · ${r.ended} ended`, spark: r.series, sparkColor: "accent", onClick: () => goTo("subscriptions") },
      { label: "New customers", value: count(o.customers.total), change: changeText(change(o.customers.total, o.customers.prev)), sub: `in the last ${rangeWord}`, spark: o.customers.series, sparkKind: "bars", sparkColor: "accent", onClick: () => goTo("customers") },
      { label: "Payment success", value: pctText(p.rate), sub: p.total.failed ? `${count(p.total.failed)} failed${p.reasons[0] ? ` · mostly ${p.reasons[0].reason.toLowerCase()}` : ""}` : p.rate === void 0 ? "No payments tried" : "None failed", share: p.rate ?? 0, shareTone: p.rate !== void 0 && p.rate < 0.8 ? "red" : p.rate !== void 0 && p.rate < 0.95 ? "amber" : "green", tone: p.rate !== void 0 && p.rate < 0.8 ? "red" : p.rate !== void 0 && p.rate < 0.95 ? "amber" : void 0, onClick: () => goTo("payments") }
    ]),
    chart("volume", {
      title: "Gross volume",
      value: money(v.total.gross, cur),
      change: changeText(change(v.total.gross, v.prev.gross)),
      sub: v.others.length ? `In ${cur.toUpperCase()}; there's money in ${v.others.map((x) => x.toUpperCase()).join(", ")} too.` : void 0,
      labels,
      kind: "bars",
      // Each bar is the day's gross: what's left of it for you, and what fees, refunds and disputes took.
      series: [
        { name: "Net", values: v.net.map((x, i) => Math.max(0, Math.min(x, v.gross[i] ?? 0))), color: "accent", format: short },
        { name: "Fees, refunds and disputes", values: v.gross.map((g, i) => Math.max(0, g - Math.max(0, v.net[i] ?? 0))), color: "color-mix(in srgb, accent 35%, transparent)", format: short }
      ]
    }),
    pair(
      chart("payments", {
        title: "Payments",
        value: count(p.total.succeeded + p.total.failed),
        sub: p.rate === void 0 ? "None in this range" : `${pctText(p.rate)} succeeded`,
        labels,
        kind: "bars",
        whole: true,
        height: phone.on ? 100 : 120,
        series: [
          { name: "Succeeded", values: p.succeeded, color: "green", format: (x) => count(x) },
          { name: "Failed", values: p.failed, color: "red", format: (x) => count(x) }
        ]
      }),
      chart("subscribers", {
        title: "Subscribers",
        value: count(r.series[r.series.length - 1] ?? 0),
        change: changeText(change(r.series[r.series.length - 1] ?? 0, r.atStart)),
        sub: r.churn !== void 0 ? `${pctText(r.churn)} churned this ${o.range === "12m" ? "year" : "range"}` : void 0,
        labels,
        kind: "area",
        whole: true,
        height: phone.on ? 100 : 120,
        series: [{ name: "Subscribers", values: r.series, color: "violet", format: (x) => count(Math.round(x)) }]
      })
    ),
    r.plans.length || p.reasons.length || r.trialsEnded ? pair(
      r.plans.length ? shares("plans", "MRR by plan", r.plans.slice(0, 6).map((pl) => ({ key: pl.key, name: pl.name, value: money(Math.round(pl.mrr), r.currency, { short: true }), amount: pl.mrr, sub: `${count(pl.subscribers)} subscriber${pl.subscribers === 1 ? "" : "s"}${pl.price ? ` · ${pl.price}` : ""}`, color: "violet" }))) : null,
      /* @__PURE__ */ jsxs6(ui10.box, { style: { gap: 12 }, children: [
        r.trialsEnded ? shares(
          "trials",
          "Trials",
          [{ key: "conv", name: "Converted to paying", value: `${r.converted} of ${r.trialsEnded}`, amount: r.converted / r.trialsEnded, sub: `${pctText(r.converted / r.trialsEnded)} of the trials that ended in the last ${rangeWord}${r.paused ? `; ${r.paused} paused without a card` : ""}`, color: "green" }],
          { whole: true }
        ) : null,
        p.reasons.length ? shares("reasons", "Why payments failed", p.reasons.slice(0, 5).map((x) => ({ key: x.reason, name: x.reason, value: count(x.count), amount: x.count, color: "red" }))) : null
      ] })
    ) : null,
    o.truncated.length ? /* @__PURE__ */ jsx6(ui10.text, { style: { ...faint, whiteSpace: "normal" }, children: `The figures are of ${o.truncated.join(", ")}: there's more than the dashboard reads.` }) : null,
    recentPayments(o.recent, base, open)
  ] });
}
function balanceCard() {
  const b = here().balance.value;
  const a = here().attention.value;
  if (!b) return null;
  const next = a?.nextPayouts[0];
  const avail = b.available.filter((x) => x.amount || b.available.length === 1);
  return kpis(
    [
      ...avail.slice(0, 2).map((x) => ({ label: `Available${avail.length > 1 ? ` (${x.currency.toUpperCase()})` : ""}`, value: money(x.amount, x.currency), sub: "To pay out", onClick: () => goTo("balance") })),
      ...b.pending.filter((x) => x.amount || b.pending.length === 1).slice(0, 1).map((x) => ({ label: "Pending", value: money(x.amount, x.currency), sub: "On its way", onClick: () => goTo("balance") })),
      next ? { label: "Next payout", value: money(next.amount, next.currency), sub: `Arrives ${date(next.arrival_date)}`, onClick: () => ui10.navTo(PAGE, `balance/r/${next.id}`) } : { label: "Next payout", value: "—", sub: "None scheduled" }
    ],
    // Three figures, one row, on a phone too.
    { plain: true, per: 3 }
  );
}
function recentPayments(charges, base, open) {
  if (!charges.length) return null;
  return /* @__PURE__ */ jsxs6(ui10.box, { style: { gap: 6 }, children: [
    sectionHead("Latest payments", /* @__PURE__ */ jsx6(ui10.button, { kind: "ghost", size: "sm", onClick: () => goTo("payments"), children: "View all" }, "all")),
    list(charges.map((c) => chargeRow(c, base, open)))
  ] });
}
var range = () => tabs("range", "Range", looking.range, RANGES, (v) => {
  looking.range = v;
  void readOverview(looking.range);
  ui10.update();
}, { fill: phone.on });
function home(base, open) {
  const o = overviewOf(looking.range);
  const a = here().attention.value;
  const att = a ? attentionRows(a, base) : [];
  return /* @__PURE__ */ jsxs6(ui10.box, { style: { gap: phone.on ? 16 : 20 }, children: [
    att.length ? /* @__PURE__ */ jsxs6(ui10.box, { style: { gap: 6 }, children: [
      sectionHead("Needs you"),
      list(att)
    ] }) : null,
    here().balance.value ? /* @__PURE__ */ jsxs6(ui10.box, { style: { gap: 6 }, children: [
      sectionHead("Balance"),
      balanceCard()
    ] }) : null,
    /* @__PURE__ */ jsxs6(ui10.box, { style: { gap: phone.on ? 10 : 6, marginBottom: phone.on ? -4 : -8 }, children: [
      phone.on ? sectionHead("Overview") : sectionHead("Overview", /* @__PURE__ */ jsx6(ui10.text, { style: { ...faint, marginRight: 8 }, children: `against the ${RANGES.find((x) => x.value === looking.range).label} before` }, "vs"), range()),
      phone.on ? range() : null
    ] }),
    o.err && !o.value ? problem(o.err) : null,
    o.value ? figures(o.value, base, open) : o.err ? null : homeBones(),
    o.value && o.err ? problem(o.err) : null
  ] });
}
function homeBones() {
  return /* @__PURE__ */ jsxs6(ui10.box, { style: { gap: 12 }, children: [
    kpis(["Gross volume", "Net volume", "MRR", "Subscribers", "New customers", "Payment success"].map((label) => ({ label, value: "…" }))),
    /* @__PURE__ */ jsx6(ui10.card, { padding: "s0", children: skeleton([30, 0, 90, 70, 80, 60]) })
  ] });
}
function chargeRow(c, base, open) {
  const s = chargeStatus(c);
  const who = customerLabel(c.customer, c.billing_details?.name || c.billing_details?.email || c.receipt_email || "");
  return objRow({
    key: c.id,
    icon: c.status === "failed" ? "alert-circle" : c.refunded ? "money-refund" : "credit-card",
    iconTone: c.status === "failed" ? "red" : "text2",
    title: who || c.description || c.id,
    sub: [c.status === "failed" ? failReason(c) : c.description, cardText(c.payment_method_details?.card), date(c.created, true)].filter(Boolean).join(" · "),
    amount: money(c.amount, c.currency),
    end: [badge(s.tone, s.label)],
    checked: open === c.id,
    label: `${money(c.amount, c.currency)} from ${who || "a customer"}, ${s.label}`,
    onClick: () => openIn(base, open === c.id ? "" : c.id)
  });
}
function customerRow(c, base, open) {
  return objRow({
    key: c.id,
    icon: "user",
    title: c.name || c.email || c.id,
    sub: [c.name ? c.email : "", `Since ${date(c.created)}`, c.delinquent ? "Delinquent" : ""].filter(Boolean).join(" · "),
    end: c.delinquent ? [badge("red", "Delinquent")] : c.test_clock ? [badge("muted", "Test clock")] : [],
    checked: open === c.id,
    label: c.name || c.email || c.id,
    onClick: () => openIn(base, open === c.id ? "" : c.id)
  });
}
function subRow(s, base, open) {
  const st = subStatus(s.status, s.cancel_at_period_end || !!s.cancel_at);
  const it = s.items.data[0];
  const what = it ? `${productName(it.price.product) || it.price.nickname || ""}${it ? ` ${priceText(it.price, it.quantity ?? 1)}` : ""}`.trim() : "";
  return objRow({
    key: s.id,
    icon: "subscription",
    title: customerLabel(s.customer),
    sub: [what, subWhen(s)].filter(Boolean).join(" · "),
    end: [badge(st.tone, st.label)],
    checked: open === s.id,
    label: `${customerLabel(s.customer)}, ${st.label}`,
    onClick: () => openIn(base, open === s.id ? "" : s.id)
  });
}
function invoiceRow(i, base, open) {
  const st = invoiceStatus(i);
  return objRow({
    key: i.id,
    icon: "invoice",
    title: i.customer_name || i.customer_email || customerLabel(i.customer) || i.id,
    sub: [i.number, i.status === "open" && i.due_date ? `Due ${date(i.due_date)}` : date(i.created), i.billing_reason === "subscription_cycle" ? "Renewal" : i.billing_reason === "subscription_create" ? "First invoice" : ""].filter(Boolean).join(" · "),
    amount: money(i.total, i.currency),
    end: [badge(st.tone, st.label)],
    checked: open === i.id,
    label: `Invoice ${i.number ?? i.id}, ${money(i.total, i.currency)}, ${st.label}`,
    onClick: () => openIn(base, open === i.id ? "" : i.id)
  });
}
function productRow(p, base, open) {
  const price2 = typeof p.default_price === "object" && p.default_price ? priceText(p.default_price) : "";
  return objRow({
    key: p.id,
    icon: "tag",
    title: p.name,
    sub: [price2, p.description].filter(Boolean).join(" · "),
    end: p.active ? [] : [badge("muted", "Archived")],
    checked: open === p.id,
    label: p.name,
    onClick: () => openIn(base, open === p.id ? "" : p.id)
  });
}
function sessionRow(s, base, open) {
  const st = sessionStatus(s);
  return objRow({
    key: s.id,
    icon: "cart-shopping",
    title: s.customer_details?.email || s.customer_email || s.customer_details?.name || customerLabel(s.customer) || "No email yet",
    sub: [s.mode === "subscription" ? "Subscription" : s.mode === "setup" ? "Setup" : "Payment", date(s.created, true)].join(" · "),
    amount: s.amount_total !== null && s.amount_total !== void 0 ? money(s.amount_total, s.currency) : void 0,
    end: [badge(st.tone, st.label)],
    checked: open === s.id,
    label: `Checkout session, ${st.label}`,
    onClick: () => openIn(base, open === s.id ? "" : s.id)
  });
}
function payoutRow(p, base, open) {
  const st = payoutStatus(p);
  return objRow({
    key: p.id,
    icon: "bank-statement",
    title: money(p.amount, p.currency),
    sub: [p.status === "paid" ? `Arrived ${date(p.arrival_date)}` : `Arrives ${date(p.arrival_date)}`, p.method === "instant" ? "Instant" : "", p.failure_message].filter(Boolean).join(" · "),
    end: [badge(st.tone, st.label)],
    checked: open === p.id,
    label: `Payout of ${money(p.amount, p.currency)}, ${st.label}`,
    onClick: () => openIn(base, open === p.id ? "" : p.id)
  });
}
function disputeRow(d, base, open) {
  const st = disputeStatus(d);
  const due = d.evidence_details?.due_by;
  return objRow({
    key: d.id,
    icon: "gavel",
    iconTone: disputeOpen(d) ? "red" : "text2",
    title: d.reason.replace(/_/g, " ").replace(/^./, (x) => x.toUpperCase()),
    sub: [date(d.created), disputeOpen(d) && due ? `Respond within ${until(due)}` : ""].filter(Boolean).join(" · "),
    amount: money(d.amount, d.currency),
    end: [badge(st.tone, st.label)],
    checked: open === d.id,
    label: `Dispute of ${money(d.amount, d.currency)}, ${st.label}`,
    onClick: () => openIn(base, open === d.id ? "" : d.id)
  });
}
function eventRow(e, base, open) {
  const obj = e.data.object;
  const tone = eventTone(e.type);
  return objRow({
    key: e.id,
    icon: tone === "red" ? "alert-circle" : tone === "green" ? "check-circle" : "bolt",
    iconTone: tone === "muted" ? "text3" : tone,
    title: /* @__PURE__ */ jsx6(ui10.text, { style: { fontFamily: "mono", fontSize: 12.5, ...line }, children: e.type }),
    sub: [obj.id, date(e.created, true), e.pending_webhooks ? `${e.pending_webhooks} webhook${e.pending_webhooks === 1 ? "" : "s"} pending` : ""].filter(Boolean).join(" · "),
    checked: open === e.id,
    label: `${eventText(e.type)}, ${ago(e.created)}`,
    onClick: () => openIn(base, open === e.id ? "" : e.id)
  });
}
function endpointRow(e, base, open) {
  return objRow({
    key: e.id,
    icon: "webhook",
    title: e.url.replace(/^https?:\/\//, ""),
    sub: [e.enabled_events.includes("*") ? "Every event" : `${e.enabled_events.length} event${e.enabled_events.length === 1 ? "" : "s"}`, e.api_version ?? "", e.description ?? ""].filter(Boolean).join(" · "),
    end: [badge(e.status === "enabled" ? "green" : "muted", e.status === "enabled" ? "Enabled" : "Disabled")],
    checked: open === e.id,
    label: e.url,
    onClick: () => openIn(base, open === e.id ? "" : e.id)
  });
}
var FILTERS = {
  payments: [
    { value: "", label: "All" },
    { value: "succeeded", label: "Succeeded" },
    { value: "refunded", label: "Refunded" },
    { value: "disputed", label: "Disputed" },
    { value: "failed", label: "Failed" }
  ],
  subscriptions: [
    { value: "", label: "All" },
    { value: "active", label: "Active" },
    { value: "trialing", label: "Trialing" },
    { value: "past_due", label: "Past due" },
    { value: "paused", label: "Paused" },
    { value: "canceled", label: "Canceled" }
  ],
  invoices: [
    { value: "", label: "All" },
    { value: "draft", label: "Draft" },
    { value: "open", label: "Open" },
    { value: "paid", label: "Paid" },
    { value: "uncollectible", label: "Uncollectible" },
    { value: "void", label: "Void" }
  ],
  products: [
    { value: "active", label: "Active" },
    { value: "archived", label: "Archived" },
    { value: "", label: "All" }
  ],
  checkout: [
    { value: "", label: "All" },
    { value: "open", label: "Open" },
    { value: "complete", label: "Complete" },
    { value: "expired", label: "Expired" }
  ]
};
var paymentShown = (c, f) => !f || (f === "succeeded" ? c.status === "succeeded" && !c.refunded && !c.disputed : f === "refunded" ? c.amount_refunded > 0 : f === "disputed" ? c.disputed : c.status === "failed");
function hasText(o, q) {
  if (!q) return true;
  const parts = [o.id, o.name, o.email, o.description, o.number, o.customer_email, o.customer_name, o.type, o.url, o.reason, o.billing_details?.email, o.billing_details?.name, o.customer?.email, o.customer?.name, o.customer_details?.email, o.data?.object?.id, typeof o.amount === "number" ? money(o.amount, o.currency) : "", typeof o.total === "number" ? money(o.total, o.currency) : ""];
  return parts.some((p) => typeof p === "string" && p.toLowerCase().includes(q));
}
function filterTabs(view) {
  const filters = FILTERS[view];
  if (!filters) return null;
  const set = (v) => setFilter(view, v);
  return phone.on ? chips(`${view}-filter`, "Show", filterOf(view), filters, set) : tabs(`${view}-filter`, "Show", filterOf(view), filters, set);
}
var searchOf = (view) => looking.searches[view] ?? "";
function listView(view, base, open) {
  const name = view === "balance" ? "payouts" : view;
  const s = listOf(name);
  const typed2 = searchOf(view);
  const q = typed2.trim().toLowerCase();
  let items = s.value ?? [];
  if (view === "payments") items = items.filter((c) => paymentShown(c, filterOf(view)));
  if (view === "webhooks") items = items.filter((e) => !isOurs(e));
  const looksLikeId = kindOf(typed2.trim());
  items = items.filter((o) => hasText(o, q));
  let found2 = null;
  if (view === "customers" && q) {
    const f = foundHere();
    void findCustomers(typed2);
    const extra = (f.value ?? []).filter((c) => !items.some((x) => x.id === c.id));
    items = [...items, ...extra];
    if (f.reading) found2 = loading("Searching Stripe…");
    else if (f.err) found2 = problem(f.err);
  }
  const row = (o) => view === "payments" ? chargeRow(o, base, open) : view === "customers" ? customerRow(o, base, open) : view === "subscriptions" ? subRow(o, base, open) : view === "invoices" ? invoiceRow(o, base, open) : view === "products" ? productRow(o, base, open) : view === "checkout" ? sessionRow(o, base, open) : view === "disputes" ? disputeRow(o, base, open) : view === "events" ? eventRow(o, base, open) : view === "webhooks" ? endpointRow(o, base, open) : payoutRow(o, base, open);
  const noun = view === "balance" ? "payouts" : TITLES[view].toLowerCase();
  return /* @__PURE__ */ jsxs6(ui10.box, { style: { gap: 12 }, children: [
    phone.on ? null : filterTabs(view),
    view === "events" ? eventFilter() : null,
    view === "webhooks" ? forwarding() : null,
    view === "webhooks" ? sectionHead("Your endpoints") : null,
    looksLikeId && !items.some((o) => o.id === typed2.trim()) ? objRow({ key: "open-id", icon: "search", title: `Open ${typed2.trim()}`, sub: kindLabel[looksLikeId], label: `Open ${typed2.trim()}`, onClick: () => openIn(base, typed2.trim()) }) : null,
    s.err ? problem(s.err) : null,
    !s.value && s.reading ? /* @__PURE__ */ jsx6(ui10.card, { padding: "s0", children: skeleton([60, 40, 0, 70, 50, 0, 55, 35]) }) : null,
    s.value && !items.length && !found2 ? empty(view === "webhooks" ? "webhook" : "search", q ? `Nothing matches ${typed2.trim()}` : `No ${noun}${filterOf(view) ? ` ${FILTERS[view]?.find((f) => f.value === filterOf(view))?.label.toLowerCase() ?? ""}` : ""} in ${mode()} mode`, q ? s.more ? "Only what's loaded is searched: load more, or search by id." : "" : view === "webhooks" ? "Add an endpoint in Stripe's dashboard; forwarding to a thread's dev server is above." : "") : null,
    items.length ? list(items.map(row)) : null,
    found2,
    s.more ? more(s.reading, () => void readList(name, { more: true })) : null
  ] });
}
function eventFilter() {
  const filter = filterOf("events");
  const common = ["", "checkout.session.*", "customer.subscription.*", "invoice.*", "payment_intent.*", "charge.*", "customer.*"];
  return /* @__PURE__ */ jsx6(ui10.box, { style: { flexDirection: "row", gap: 8, alignItems: "center", flexWrap: "wrap" }, children: /* @__PURE__ */ jsx6(ui10.select, { label: "Type", value: common.includes(filter) ? filter : "custom", options: [...common.map((c) => ({ value: c, label: c || "Every type" })), ...common.includes(filter) ? [] : [{ value: "custom", label: filter }]], onChange: (v) => v !== "custom" && setFilter("events", v) }) });
}
function forwarding() {
  const e = fwd.endpoint;
  const hasTest = !!keys().test;
  return /* @__PURE__ */ jsxs6(ui10.box, { style: { gap: 6 }, children: [
    sectionHead("Forwarding to dev servers"),
    /* @__PURE__ */ jsxs6(ui10.card, { padding: "s5 s6", gap: "s4", children: [
      /* @__PURE__ */ jsx6(ui10.text, { style: { fontSize: "small", color: "text2", whiteSpace: "normal" }, children: !fwd.routed ? NEEDS_HTTP : hasTest ? "Test events reach a thread's dev server as they happen, signed with the secret below, as Stripe's CLI forwards them. A thread starts with swarm stripe listen localhost:PORT/path, or Forward webhooks above its composer; its forward stops as it's archived." : "Forwarding sends test events to a thread's dev server. Give a test-mode key in Settings, Stripe, to start." }),
      hasTest && fwd.routed ? /* @__PURE__ */ jsxs6(ui10.box, { style: { flexDirection: "row", gap: 8, alignItems: "center", flexWrap: "wrap" }, children: [
        /* @__PURE__ */ jsx6(ui10.text, { style: faint, children: "Signing secret" }),
        idChip(signingSecret()),
        /* @__PURE__ */ jsx6(ui10.text, { style: { ...faint, ...line }, children: e.status === "on" ? "· Stripe sends to Swarm now" : e.status === "off" ? "· Off while nothing forwards" : "" })
      ] }) : null,
      e.status === "error" ? problem(e.err) : null
    ] }),
    fwd.list.length ? list(
      fwd.list.map((f) => {
        const last = fwd.deliveries.get(f.id)?.[0];
        const n = fwd.counts.get(f.id);
        return objRow({
          key: f.id,
          icon: "outward-flow",
          iconTone: last && !ok(last) ? "red" : "text2",
          title: f.url.replace(/^https?:\/\//, ""),
          sub: [f.events.includes("*") ? "Every event" : f.events.join(", "), n ? `${n.ok} delivered${n.failed ? `, ${n.failed} failed` : ""}` : "Nothing yet", last ? `last ${ago(Math.floor(last.at / 1e3))}: ${last.status || last.error}` : ""].filter(Boolean).join(" · "),
          end: [/* @__PURE__ */ jsx6(ui10.iconButton, { icon: "thread", label: "Open its thread", onClick: () => ui10.openThread(f.thread) }, "t")],
          label: `Forward to ${f.url}`,
          onClick: () => ui10.openThread(f.thread)
        });
      })
    ) : null
  ] });
}
function balanceView(base, open) {
  const b = here().balance;
  const cards = balanceCard();
  return /* @__PURE__ */ jsxs6(ui10.box, { style: { gap: 16 }, children: [
    b.err ? problem(b.err) : null,
    cards ?? (b.reading ? loading("Reading the balance…") : null),
    /* @__PURE__ */ jsxs6(ui10.box, { style: { gap: 6 }, children: [
      sectionHead("Payouts"),
      listView("balance", base, open)
    ] })
  ] });
}
function board(view, base, open) {
  const c = conn();
  if (!c) return /* @__PURE__ */ jsx6(ui10.scroll, { style: { flexGrow: 1, minHeight: 0 }, children: /* @__PURE__ */ jsx6(ui10.box, { style: { ...columnStyle(), paddingTop: 32, paddingBottom: 32 }, children: setupCard("page") }) });
  readAll(view, false);
  knowProducts();
  const search2 = view !== "home" && view !== "balance";
  const inner = view === "home" ? home(base, open) : view === "balance" ? balanceView(base, open) : listView(view, base, open);
  return /* @__PURE__ */ jsxs6(ui10.box, { style: { flexGrow: 1, minHeight: 0 }, children: [
    search2 ? /* @__PURE__ */ jsxs6(ui10.box, { style: { ...columnStyle(), flexShrink: 0, gap: 10, paddingTop: phone.on ? 8 : 20, paddingBottom: 12 }, children: [
      searchField(`search-${view}`, searchOf(view), view === "customers" ? "Search customers by name or email, or an id" : `Search ${TITLES[view].toLowerCase()}, or an id`, (v) => {
        looking.searches[view] = v;
        ui10.update();
      }),
      phone.on ? filterTabs(view) : null
    ] }) : /* @__PURE__ */ jsx6(ui10.box, { style: { height: phone.on ? 8 : 20, flexShrink: 0 } }),
    /* @__PURE__ */ jsx6(ui10.scroll, { style: { flexGrow: 1, minHeight: 0 }, children: /* @__PURE__ */ jsx6(ui10.box, { style: { ...columnStyle(), gap: phone.on ? 20 : 16, paddingBottom: phone.on ? 32 : 24 }, children: inner }) })
  ] });
}
function renderPage({ args }) {
  setPhone(args);
  const { view, base, open, mode: named } = parsePath(args.path ?? "");
  if (named && named !== mode() && keys()[named]) setMode(named);
  if (args.slot === "head") return phone.on ? phoneHead(view) : titleBar(view);
  if (args.slot) return null;
  syncNav();
  const band = phone.on && conn() && mode() === "test" ? testBand() : null;
  const page = /* @__PURE__ */ jsxs6(ui10.box, { style: { flexDirection: "row", flexGrow: 1, minHeight: 0, alignItems: "stretch" }, children: [
    /* @__PURE__ */ jsx6(ui10.box, { style: { flexGrow: 1, flexShrink: 1, flexBasis: 0, minWidth: 0, minHeight: 0, display: open ? "none" : "flex", media: [{ minWidth: 900, style: { display: "flex" } }] }, children: board(view, base, open) }, "list"),
    open ? /* @__PURE__ */ jsx6(ui10.box, { style: { width: 1, flexShrink: 0, backgroundColor: "divider", display: "none", media: [{ minWidth: 900, style: { display: "flex" } }] } }, "split") : null,
    open ? /* @__PURE__ */ jsx6(ui10.box, { style: { flexGrow: 1, flexShrink: 1, flexBasis: 0, minWidth: 0, minHeight: 0, media: [{ minWidth: 900, style: { flexGrow: 0, flexBasis: "52%" } }] }, children: renderDetail(open, base) }, "detail") : null
  ] }, "page");
  return /* @__PURE__ */ jsx6(ui10.box, { style: { flexGrow: 1, minHeight: 0 }, children: [band, page] });
}

// main.tsx
function activate() {
  registerCli();
  ui11.shareIcon({ id: "logo", path: "stripe.svg" });
  ui11.nav({ id: PAGE, title: "Stripe", icon: "stripe:logo", order: 52, fill: true, bare: true, items: [], render: renderPage });
  ui11.page({ id: PAGE, title: "Stripe", icon: "stripe:logo", render: settingsPage });
  registerContext();
  registerDirective();
  let was = String(settings4.get("keys") ?? "");
  settings4.onChange((v) => {
    const now = String(v.keys ?? "");
    if (now !== was) {
      was = now;
      forget();
      forgetCards();
      watch();
    }
    syncNav();
    ui11.update();
  });
  syncNav();
  watch();
  void startForwarding();
}
async function deactivate() {
  stopWatching();
  await suspend();
}
export {
  activate,
  deactivate
};
