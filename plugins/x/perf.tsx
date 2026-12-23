// Performance: followers of each account over time (counted each day a
// sweep reads them), how the user's posts did, and what's working, worked
// out from their own posts: the hours that do best, links, length. An
// account's page: its followers, its posts, what it's for.
import { ui, type Child } from "swarm";
import * as db from "./db";
import { ago, agoText, commas, compact, day, hourText, signed } from "./fmt";
import { followerSeries, followersAt } from "./home";
import { counts, openOnX } from "./parts";
import { playbook, ruleId, savePlaybook } from "./playbook";
import { data, PAGE, reload, syncNav, tintOf } from "./store";
import { chart, faint, kpis, line, list, objRow, phone, sectionHead, tabs, type Series } from "./view";
import { dayKey, dayStart, local } from "./zone";

const DAY = 86400_000;
const look = ui.store({ range: "30" }, { window: true });
const RANGES = [
	{ value: "7", label: "7 days" },
	{ value: "30", label: "30 days" },
	{ value: "90", label: "90 days" },
];

const engagement = (p: db.Stored) => p.likes + p.reposts + p.replies + p.quotes;
const median = (xs: number[]) => {
	if (!xs.length) return 0;
	const s = [...xs].sort((a, b) => a - b);
	const m = Math.floor(s.length / 2);
	return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
};

function followersChart(days: number, only?: string): Child {
	const accounts = only ? data.accounts.filter((a) => a.handle.toLowerCase() === only.toLowerCase()) : data.accounts;
	const first = data.days.length ? data.days.reduce((m, d) => (d.day < m ? d.day : m), data.days[0]!.day) : dayKey();
	const start = Math.max(Date.now() - (days - 1) * DAY, Date.parse(first));
	const n = Math.max(2, Math.round((Date.now() - start) / DAY) + 1);
	const labels = Array.from({ length: n }, (_, i) => day(dayKey(dayStart(Date.now(), i - n + 1))));
	const series: Series[] = accounts.map((a) => {
		const vals = followerSeries(n, a.handle);
		const pad = n - vals.length;
		return { name: `@${a.handle}`, values: [...new Array(pad).fill(vals[0] ?? 0), ...vals], color: tintOf(a.handle), format: (v: number) => compact(v) };
	});
	const total = accounts.reduce((s, a) => s + (a.followers ?? 0), 0);
	const before = accounts.reduce((s, a) => s + (followersAt(a.handle, days) ?? a.followers ?? 0), 0);
	const counted = new Set(data.days.filter((d) => accounts.some((a) => a.handle.toLowerCase() === d.handle.toLowerCase())).map((d) => d.day)).size;
	if (counted < 2)
		return kpis([{ label: "Followers", value: total ? commas(total) : "—", sub: total ? "Counted daily from the first sweep; the chart starts tomorrow." : "Read on the first sweep." }], { per: 1, plain: true });
	return chart(`followers-${only ?? "all"}`, {
		title: "Followers",
		value: commas(total),
		change: signed(total - before) || undefined,
		sub: data.days.length && Date.parse(first) > Date.now() - days * DAY ? `Counted daily since ${day(first)}, when sweeps began` : undefined,
		labels,
		series,
		kind: "area",
	});
}

function topPosts(posts: db.Stored[]): Child {
	const top = [...posts].sort((a, b) => b.views - a.views || engagement(b) - engagement(a)).slice(0, 8);
	if (!top.length) return <ui.text style={{ color: "text2" }}>{data.sweep ? "No posts of yours in this range." : "The first sweep reads your posts."}</ui.text>;
	return list(
		top.map((p) =>
			objRow({
				key: p.id,
				title: p.text.replace(/\s+/g, " "),
				// A phone has no room beside the text: the counts go under it.
				sub: phone.on ? `${compact(p.views)} views · ${p.likes} likes · ${p.replies} replies · ${agoText(p.created)}` : `@${p.handle} · ${agoText(p.created)}`,
				label: p.text.slice(0, 60),
				end: phone.on ? [] : [<ui.box key="c" style={{ flexShrink: 0 }}>{counts(p)}</ui.box>, openOnX(p.id, p.handle)],
			}),
		),
	);
}

interface Insight {
	key: string;
	title: string;
	sub: string;
	rule?: { title: string; detail: string };
}

/** What's working, from the user's own posts: only what the numbers say, and only with enough posts to say it. */
export function insights(posts: db.Stored[]): Insight[] {
	const out: Insight[] = [];
	if (posts.length < 6) return out;
	// The two hours that do best.
	const by = new Array(24).fill(0).map(() => [] as number[]);
	for (const p of posts) by[local(Date.parse(p.created)).hour]!.push(p.views);
	let best = -1;
	let bestMed = 0;
	for (let h = 0; h < 24; h++) {
		const v = [...by[h]!, ...by[(h + 1) % 24]!];
		if (v.length < 3) continue;
		const m = median(v);
		if (m > bestMed) {
			bestMed = m;
			best = h;
		}
	}
	const all = median(posts.map((p) => p.views));
	if (best >= 0 && bestMed > all * 1.3) {
		const n = posts.filter((p) => {
			const h = local(Date.parse(p.created)).hour;
			return h === best || h === (best + 1) % 24;
		}).length;
		out.push({ key: "hours", title: `Post ${hourText(best)} to ${hourText((best + 2) % 24)}`, sub: `${n} posts then had a median of ${compact(bestMed)} views; ${compact(all)} across all.`, rule: { title: `Post ${hourText(best)} to ${hourText((best + 2) % 24)}`, detail: `Posts then had ${compact(bestMed)} views at the median, against ${compact(all)}.` } });
	}
	// Links.
	const linked = posts.filter((p) => /https?:\/\//.test(p.text));
	const plain = posts.filter((p) => !/https?:\/\//.test(p.text));
	if (linked.length >= 3 && plain.length >= 3) {
		const a = median(linked.map((p) => p.views));
		const b = median(plain.map((p) => p.views));
		if (b > a * 1.4) out.push({ key: "links", title: "Links cost reach", sub: `Posts with a link: ${compact(a)} views at the median; without: ${compact(b)}. Put the link in a reply.`, rule: { title: "Links go in a reply", detail: `Posts with a link got ${compact(a)} views at the median, without one ${compact(b)}.` } });
	}
	// Length.
	const short = posts.filter((p) => p.text.length < 120);
	const long = posts.filter((p) => p.text.length >= 120);
	if (short.length >= 3 && long.length >= 3) {
		const a = median(short.map(engagement));
		const b = median(long.map(engagement));
		if (a > b * 1.4) out.push({ key: "short", title: "Short posts land", sub: `Under 120 characters: ${compact(a)} replies, reposts and likes at the median; longer ones ${compact(b)}.`, rule: { title: "Keep posts short", detail: "Under 120 characters did best." } });
		else if (b > a * 1.4) out.push({ key: "long", title: "Posts with substance land", sub: `120 characters or more: ${compact(b)} replies, reposts and likes at the median; shorter ones ${compact(a)}.`, rule: { title: "Say something with substance", detail: "Longer posts did best." } });
	}
	return out;
}

async function addRule(i: Insight) {
	const p = playbook();
	if (p.rules.some((r) => r.title === i.rule!.title)) return;
	savePlaybook({ rules: [...p.rules, { id: ruleId(), kind: "do", title: i.rule!.title, detail: i.rule!.detail, by: "Performance", at: new Date().toISOString() }] });
	await reload();
	ui.toast("Added to the Playbook.");
}

function working(posts: db.Stored[]): Child {
	const list_ = insights(posts);
	if (!list_.length) return <ui.text style={{ color: "text2", whiteSpace: "normal" }}>What's working shows once sweeps have read a few more of your posts.</ui.text>;
	return list(
		list_.map((i) => {
			const has = data.playbook.rules.some((r) => r.title === i.rule?.title);
			return objRow({ key: i.key, icon: "lightbulb", title: i.title, sub: i.sub, label: i.title, end: [i.rule ? (has ? <ui.tag key="in" tone="green">In Playbook</ui.tag> : <ui.button key="add" kind="secondary" size="sm" onClick={() => void addRule(i)}>Add to Playbook</ui.button>) : null] });
		}),
	);
}

function postsIn(days: number, handle?: string) {
	const since = Date.now() - days * DAY;
	return data.ours.filter((p) => Date.parse(p.created) >= since && (!handle || p.handle.toLowerCase() === handle.toLowerCase()));
}

function figures(days: number, handle?: string): Child {
	const now = postsIn(days, handle);
	const before = data.ours.filter((p) => {
		const t = Date.parse(p.created);
		return t >= Date.now() - 2 * days * DAY && t < Date.now() - days * DAY && (!handle || p.handle.toLowerCase() === handle.toLowerCase());
	});
	const change = (a: number, b: number) => (b > 0 ? `${a >= b ? "+" : "−"}${Math.round((Math.abs(a - b) / b) * 100)}%` : undefined);
	const views = now.reduce((n, p) => n + p.views, 0);
	const eng = now.reduce((n, p) => n + engagement(p), 0);
	return kpis(
		[
			{ label: "Posts", value: String(now.length), change: change(now.length, before.length), sub: `in ${days} days` },
			{ label: "Views", value: compact(views), change: change(views, before.reduce((n, p) => n + p.views, 0)), sub: now.length ? `${compact(median(now.map((p) => p.views)))} a post at the median` : "" },
			{ label: "Engagement", value: compact(eng), change: change(eng, before.reduce((n, p) => n + engagement(p), 0)), sub: views ? `${((eng / views) * 100).toFixed(1)}% of views` : "" },
		],
		{ plain: true },
	);
}

export function renderPerformance(): Child {
	const days = Number(look.range);
	const posts = postsIn(days);
	return (
		<ui.box style={{ gap: phone.on ? 20 : 16 }}>
			{tabs("range", "Range", look.range, RANGES, (v) => void (look.range = v))}
			{followersChart(days)}
			{figures(days)}
			<ui.box style={{ gap: 10 }}>
				{sectionHead("Top posts", <ui.text key="n" style={faint}>public counts, read on each sweep</ui.text>)}
				{topPosts(posts)}
			</ui.box>
			<ui.box style={{ gap: 10 }}>
				{sectionHead("What's working")}
				{working(postsIn(90))}
			</ui.box>
		</ui.box>
	);
}

// ---- An account ----

const notes = ui.store<{ [handle: string]: string }>({}, { window: true });

export function renderAccount(handle: string): Child {
	const a = data.accounts.find((x) => x.handle.toLowerCase() === handle.toLowerCase())!;
	const days = Number(look.range);
	const note = (notes[a.handle] ??= a.note);
	return (
		<ui.box style={{ gap: phone.on ? 20 : 16 }}>
			<ui.box style={{ flexDirection: "row", gap: 10, alignItems: "center" }}>
				<ui.text style={{ color: "text2", ...line }}>{a.name ? `${a.name} · ` : ""}{a.followers != null ? `${commas(a.followers)} followers` : "Not read yet"}</ui.text>
				<ui.spacer />
				<ui.button kind="ghost" size="sm" icon="external" href={`https://x.com/${a.handle}`}>Open on X</ui.button>
			</ui.box>
			{tabs("range", "Range", look.range, RANGES, (v) => void (look.range = v))}
			{followersChart(days, a.handle)}
			{figures(days, a.handle)}
			<ui.box style={{ gap: 10 }}>
				{sectionHead("Top posts")}
				{topPosts(postsIn(days, a.handle))}
			</ui.box>
			<ui.box style={{ gap: 8 }}>
				{sectionHead("What it's for")}
				<ui.field key={`note-${a.handle}`} multiline value={note} placeholder={"How it speaks and what it posts: \"We.\" Releases, demos, answers to questions."} onChange={(v) => void (notes[a.handle] = v)} />
				<ui.box style={{ flexDirection: "row", gap: 8 }}>
					<ui.button kind="secondary" size="sm" disabled={note === a.note} onClick={async () => {
						await db.setNote(a.handle, note);
						await reload();
						ui.toast("Saved.");
					}}>Save</ui.button>
					<ui.spacer />
					<ui.button kind="ghost" size="sm" onClick={async () => {
						if (!(await ui.confirm({ title: `Remove @${a.handle}?`, text: "Its follower counts go; its drafts stay.", action: "Remove", danger: true }))) return;
						await db.removeAccount(a.handle);
						await reload();
						syncNav();
						ui.navTo(PAGE, "", { replace: true });
					}}>Remove account</ui.button>
				</ui.box>
			</ui.box>
		</ui.box>
	);
}
