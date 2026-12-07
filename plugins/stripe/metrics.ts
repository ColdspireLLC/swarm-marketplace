// The dashboard's figures, worked out of what Stripe lists: volume and
// net from the balance's transactions, payments and how many failed from
// the charges, MRR and subscribers from the subscriptions, and new
// customers. Each is over the range shown and the one before it, for the
// change. Pure: the page reads, this counts, and the tests check it.
import * as api from "./stripe";

export type Range = "7d" | "30d" | "90d" | "12m";
export const RANGES: { value: Range; label: string }[] = [
	{ value: "7d", label: "7 days" },
	{ value: "30d", label: "30 days" },
	{ value: "90d", label: "3 months" },
	{ value: "12m", label: "12 months" },
];

const DAY = 86400;

/** A bucket of a chart: from start to end (seconds), and its label. */
export interface Bucket {
	start: number;
	end: number;
	label: string;
}

/** Midnight, local, of the day a time is in. */
export function dayStart(t: number): number {
	const d = new Date(t * 1000);
	d.setHours(0, 0, 0, 0);
	return Math.floor(d.getTime() / 1000);
}

/**
 * The buckets of a range ending now: a day each for 7 and 30 days, a week
 * each for 3 months, a month each for 12; today's (this week's, this
 * month's) last, cut at now.
 */
export function buckets(range: Range, now = Date.now() / 1000): Bucket[] {
	const out: Bucket[] = [];
	if (range === "12m") {
		const d = new Date(now * 1000);
		for (let i = 11; i >= 0; i--) {
			const s = new Date(d.getFullYear(), d.getMonth() - i, 1);
			const e = new Date(d.getFullYear(), d.getMonth() - i + 1, 1);
			out.push({ start: s.getTime() / 1000, end: Math.min(now, e.getTime() / 1000), label: `${api.monthName(s.getMonth())}${s.getMonth() === 0 ? ` ${s.getFullYear()}` : ""}` });
		}
		return out;
	}
	const today = dayStart(now);
	if (range === "90d") {
		// Thirteen weeks, Monday to Sunday, this one last.
		const dow = (new Date(today * 1000).getDay() + 6) % 7;
		const thisWeek = today - dow * DAY;
		for (let i = 12; i >= 0; i--) {
			const s = dayStartNear(thisWeek - i * 7 * DAY);
			out.push({ start: s, end: Math.min(now, dayStartNear(s + 7 * DAY + 3600)), label: api.date(s) });
		}
		return out;
	}
	const n = range === "7d" ? 7 : 30;
	for (let i = n - 1; i >= 0; i--) {
		const s = dayStartNear(today - i * DAY);
		out.push({ start: s, end: Math.min(now, dayStartNear(s + DAY + 3600)), label: api.date(s) });
	}
	return out;
}

/** A day's midnight near t: a day's step crosses a change of the clocks an hour off, which this puts right. */
const dayStartNear = (t: number) => dayStart(t + 3 * 3600);

/** Where a range's figures start, and where the one before it does, for the change. */
export function span(range: Range, now = Date.now() / 1000): { start: number; prev: number } {
	const b = buckets(range, now);
	const start = b[0]!.start;
	const len = now - start;
	return { start, prev: Math.floor(start - len) };
}

/** Which bucket a time falls in, -1 for none. */
function at(bs: Bucket[], t: number): number {
	if (t < bs[0]!.start || t >= bs[bs.length - 1]!.end + 1) return -1;
	let lo = 0;
	let hi = bs.length - 1;
	while (lo < hi) {
		const mid = (lo + hi + 1) >> 1;
		if (bs[mid]!.start <= t) lo = mid;
		else hi = mid - 1;
	}
	return lo;
}

/** The change from before to now, as a fraction: undefined where there was nothing before, NaN (none shown) where there's nothing either side. */
export const change = (now: number, before: number): number | undefined => (before > 0 ? (now - before) / before : now > 0 ? undefined : NaN);

/** The currency most of the money is in: the account's when it has any, else the largest. */
export function mainCurrency(amounts: Map<string, number>, preferred = ""): string {
	if (preferred && amounts.has(preferred)) return preferred;
	let best = preferred || "usd";
	let most = -1;
	for (const [c, v] of amounts) if (Math.abs(v) > most) [best, most] = [c, Math.abs(v)];
	return best;
}

export interface Volume {
	currency: string;
	/** Other currencies there was money in, left out of the figures. */
	others: string[];
	gross: number[];
	refunds: number[];
	fees: number[];
	net: number[];
	total: { gross: number; refunds: number; fees: number; net: number; disputes: number };
	prev: { gross: number; net: number };
}

// What counts as money in, and what's money moving out to the bank (not
// the business's net).
const NOT_NET = new Set(["payout", "payout_reversal", "transfer", "transfer_reversal", "topup", "topup_reversal", "connect_collection_transfer"]);

/** Volume and net per bucket, from the balance's transactions (Stripe's own reporting categories). */
export function volume(txns: api.BalanceTransaction[], bs: Bucket[], prevStart: number, preferred = ""): Volume {
	const by = new Map<string, number>();
	for (const t of txns) if (t.reporting_category === "charge") by.set(t.currency, (by.get(t.currency) ?? 0) + t.amount);
	const currency = mainCurrency(by, preferred);
	const z = () => bs.map(() => 0);
	const v: Volume = { currency, others: [...by.keys()].filter((c) => c !== currency), gross: z(), refunds: z(), fees: z(), net: z(), total: { gross: 0, refunds: 0, fees: 0, net: 0, disputes: 0 }, prev: { gross: 0, net: 0 } };
	const start = bs[0]!.start;
	for (const t of txns) {
		if (t.currency !== currency || NOT_NET.has(t.reporting_category)) continue;
		if (t.created < start) {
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

export interface Payments {
	succeeded: number[];
	failed: number[];
	total: { succeeded: number; failed: number; refunded: number; disputed: number };
	prev: { succeeded: number; failed: number };
	/** Succeeded of those tried, 0 to 1; undefined with none tried. */
	rate?: number;
	/** Why the failed ones failed, most first. */
	reasons: { reason: string; count: number }[];
}

/** A failed charge's reason as words. */
export function failReason(c: api.Charge): string {
	const code = c.outcome?.reason || c.failure_code || "";
	const words: { [k: string]: string } = {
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
		card_velocity_exceeded: "Too many attempts",
	};
	return words[code] ?? (code ? code.replace(/_/g, " ").replace(/^./, (x) => x.toUpperCase()) : c.outcome?.type === "blocked" ? "Blocked" : "Failed");
}

/** Payments tried per bucket, succeeded and failed, from the charges. */
export function payments(charges: api.Charge[], bs: Bucket[], prevStart: number): Payments {
	const z = () => bs.map(() => 0);
	const p: Payments = { succeeded: z(), failed: z(), total: { succeeded: 0, failed: 0, refunded: 0, disputed: 0 }, prev: { succeeded: 0, failed: 0 }, reasons: [] };
	const reasons = new Map<string, number>();
	const start = bs[0]!.start;
	for (const c of charges) {
		if (c.status === "pending") continue;
		const ok = c.status === "succeeded";
		if (c.created < start) {
			if (c.created >= prevStart) ok ? p.prev.succeeded++ : p.prev.failed++;
			continue;
		}
		const i = at(bs, c.created);
		if (i < 0) continue;
		if (ok) {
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
	p.rate = tried ? p.total.succeeded / tried : undefined;
	p.reasons = [...reasons].map(([reason, count]) => ({ reason, count })).sort((a, b) => b.count - a.count);
	return p;
}

/** Whether a subscription counts toward MRR: paying, or past due and still owed. Trials don't, as Stripe counts them. */
export const paying = (s: api.Subscription) => s.status === "active" || s.status === "past_due";

/** How many months a subscription's invoice covers: 12 for a yearly plan, 1/4 or so for a weekly one. */
function billingMonths(s: api.Subscription): number {
	const r = s.items.data[0]?.price.recurring;
	if (!r) return 1;
	return ({ day: 12 / 365, week: 12 / 52, month: 1, year: 12 }[r.interval] ?? 1) * Math.max(1, r.interval_count);
}

/** A subscription's monthly worth, its discounts taken off where they last. */
export function subMonthly(s: api.Subscription): number {
	let v = 0;
	for (const it of s.items.data) v += api.monthly(it.price, it.quantity ?? 1);
	for (const d of s.discounts ?? []) {
		if (typeof d === "string" || !d.coupon) continue;
		if (d.end && d.end * 1000 < Date.now()) continue;
		if (d.coupon.percent_off) v *= 1 - d.coupon.percent_off / 100;
		// An amount off comes off each invoice: a month's share of it, for a yearly plan a twelfth.
		else if (d.coupon.amount_off && d.coupon.currency === s.currency) v = Math.max(0, v - d.coupon.amount_off / billingMonths(s));
	}
	return v;
}

export interface Plan {
	key: string;
	name: string;
	price: string;
	/** How often it bills: monthly, yearly, every 3 months. */
	every: string;
	subscribers: number;
	mrr: number;
}

export interface Recurring {
	currency: string;
	others: string[];
	mrr: number;
	/** MRR a range ago, of the subscriptions paying then at today's prices. */
	mrrBefore: number;
	active: number;
	trialing: number;
	pastDue: number;
	cancelling: number;
	/** Paused: a trial ended without a card, as Stripe pauses one set to. */
	paused: number;
	/** Trials that ended in the range, and how many of them pay now. */
	trialsEnded: number;
	converted: number;
	/** Paying subscribers as the range began, and at each bucket's end. */
	atStart: number;
	series: number[];
	/** MRR at each bucket's end, at today's prices. */
	mrrSeries: number[];
	started: number;
	ended: number;
	/** Ended of those there as the range began, 0 to 1. */
	churn?: number;
	plans: Plan[];
	/** Average revenue per paying subscriber. */
	arpu: number;
}

/** How often a price bills, as words. */
export function every(p: api.Price): string {
	const r = p.recurring;
	if (!r) return "";
	if (r.interval_count === 1) return { day: "daily", week: "weekly", month: "monthly", year: "yearly" }[r.interval];
	return `every ${r.interval_count} ${r.interval}s`;
}

/** Whether a subscription was there (paying or trialing) at a time: started by it and not ended. */
const liveAt = (s: api.Subscription, t: number) => s.start_date <= t && (!s.ended_at || s.ended_at > t) && s.status !== "incomplete" && s.status !== "incomplete_expired" && s.status !== "unpaid";

/**
 * MRR, subscribers and churn from every subscription, ended ones too.
 * What was paid in the past is at today's prices: Stripe keeps no history
 * of a subscription's price, so it's close, not exact, where prices moved.
 */
export function recurring(subs: api.Subscription[], bs: Bucket[], preferred = ""): Recurring {
	const by = new Map<string, number>();
	for (const s of subs) if (paying(s)) by.set(s.currency, (by.get(s.currency) ?? 0) + subMonthly(s));
	const currency = mainCurrency(by, preferred);
	const mine = subs.filter((s) => s.currency === currency);
	const start = bs[0]!.start;
	const r: Recurring = { currency, others: [...by.keys()].filter((c) => c !== currency), mrr: 0, mrrBefore: 0, active: 0, trialing: 0, pastDue: 0, cancelling: 0, paused: 0, trialsEnded: 0, converted: 0, atStart: 0, series: [], mrrSeries: [], started: 0, ended: 0, plans: [], arpu: 0 };
	const plans = new Map<string, Plan>();
	for (const s of mine) {
		const m = subMonthly(s);
		if (paying(s)) {
			r.mrr += m;
			s.status === "past_due" ? r.pastDue++ : r.active++;
			if (s.cancel_at_period_end || s.cancel_at) r.cancelling++;
			const it = s.items.data[0];
			if (it) {
				const key = s.items.data.length > 1 ? s.items.data.map((x) => x.price.id).join("+") : it.price.id;
				const name = s.items.data.map((x) => api.productName(x.price.product) || x.price.nickname || x.price.id).join(" + ");
				const p = plans.get(key) ?? { key, name, price: s.items.data.length > 1 ? "" : api.priceText(it.price, it.quantity ?? 1), every: s.items.data.length > 1 ? "" : every(it.price), subscribers: 0, mrr: 0 };
				p.subscribers++;
				p.mrr += m;
				plans.set(key, p);
			}
		} else if (s.status === "trialing") r.trialing++;
		else if (s.status === "paused") r.paused++;
		if (s.trial_end && s.trial_end >= start && s.trial_end * 1000 <= Date.now()) {
			r.trialsEnded++;
			// Converted: paying now (a failed first invoice isn't), or paid past the trial before it was canceled.
			if (s.status === "active" || (s.ended_at && s.ended_at > s.trial_end + 86400 && s.status === "canceled")) r.converted++;
		}
		if (s.start_date >= start && s.status !== "incomplete" && s.status !== "incomplete_expired") r.started++;
		if (s.ended_at && s.ended_at >= start && s.status !== "incomplete_expired") r.ended++;
		if (payingAt(s, start)) r.mrrBefore += m;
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
	const there = mine.filter((s) => payingAt(s, start)).length;
	r.atStart = there;
	r.churn = there ? mine.filter((s) => payingAt(s, start) && s.ended_at && s.ended_at >= start).length / there : undefined;
	r.plans = [...plans.values()].sort((a, b) => b.mrr - a.mrr);
	// One product at several prices: each named by how often it bills.
	const twins = new Set(r.plans.filter((p) => r.plans.some((o) => o !== p && o.name === p.name)));
	for (const p of twins) if (p.every) p.name = `${p.name}, ${p.every}`;
	r.arpu = r.active + r.pastDue ? r.mrr / (r.active + r.pastDue) : 0;
	return r;
}

/**
 * Whether a subscription was paying at a time: there, past its trial, and
 * not paused (one paused as its trial ended without a card never paid).
 */
const payingAt = (s: api.Subscription, t: number) => liveAt(s, t) && (!s.trial_end || s.trial_end <= t) && !(s.status === "paused" && (s.trial_end ?? 0) <= t);

/** New customers per bucket, and in the range before. */
export function customers(list: api.Customer[], bs: Bucket[], prevStart: number): { series: number[]; total: number; prev: number } {
	const series = bs.map(() => 0);
	let total = 0;
	let prev = 0;
	const start = bs[0]!.start;
	for (const c of list) {
		if (c.created < start) {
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

/** A change as it reads beside a figure: +12.4%, −3%, New. */
export function changeText(c: number | undefined): string {
	if (c === undefined) return "New";
	if (!isFinite(c)) return "";
	const pct = Math.abs(c * 100);
	const t = pct >= 100 ? pct.toFixed(0) : pct >= 10 ? pct.toFixed(0) : pct.toFixed(1);
	return c > 0 ? `+${t}%` : c < 0 ? `−${t}%` : "0%";
}
