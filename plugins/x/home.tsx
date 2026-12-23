// Home: what needs the user (a Bud's question, drafts due, the best new
// conversations), the week's figures, the goal, and who's working on X.
// Before the first run's setup is done, the setup: Grok, the accounts, who
// helps.
import { ui, type Child } from "swarm";
import * as db from "./db";
import * as grok from "./grok";
import { commas, compact, hourText, signed, when } from "./fmt";
import { byLine, draftBadge, openDraft } from "./parts";
import { savePlaybook } from "./playbook";
import { crewStatus, intentUrl, opened, startHelper } from "./post";
import { data, PAGE, reload, syncNav } from "./store";
import { sweep } from "./sweep";
import { badge, columnStyle, faint, kpis, line, list, meter, objRow, phone, problem, sectionHead } from "./view";
import { dayKey, dayStart } from "./zone";

const DAY = 86400_000;

// ---- Setup ----

const form = ui.store({ handle: "", about: "", error: "", bud: true, busy: false, added: 0 }, { window: true });
const grokState = ui.store<{ checked: boolean; ok: boolean; message: string }>({ checked: false, ok: false, message: "" });

function checkGrok() {
	if (grokState.checked) return;
	grokState.checked = true;
	void grok.check().then((r) => {
		grokState.ok = r.ok;
		grokState.message = r.ok ? "" : r.error.message;
		ui.update();
	});
}

async function addHandle() {
	const h = db.cleanHandle(form.handle);
	if (!db.validHandle(h)) {
		form.error = `"${form.handle}" isn't an X handle.`;
		return;
	}
	form.error = "";
	form.handle = "";
	form.added++;
	await db.addAccount(h);
	await reload();
	syncNav();
}

async function start() {
	if (!data.accounts.length) {
		form.error = "Add an account first: the one you post from.";
		return;
	}
	form.busy = true;
	savePlaybook({ started: true, about: form.about.trim() || data.playbook.about });
	await reload();
	syncNav();
	void sweep();
	if (form.bud) {
		await startHelper({
			title: "Make a growth Bud for X",
			why: "Make a growth Bud",
			task: `Make the user a Bud that owns their growth on X: swarm buds create (swarm buds create --help says how), named and pictured as you see fit, owning "growth on X". Give it these rules (swarm buds rules): read swarm x playbook before writing; each morning after the sweep, read swarm x opportunities and draft replies worth sending with swarm x draft --reply-to; plan the week's posts on Sundays with swarm x thread and swarm x draft --at; report on Mondays from swarm x stats; never post, as the user posts every draft; ask the user (swarm buds ask) before anything that's theirs to decide. Schedule its wakes to match (swarm buds schedule). Then tell the user it's made.`,
		});
	}
	form.busy = false;
	ui.navTo(PAGE, "");
}

export function setup(): Child {
	checkGrok();
	const g = grokState;
	return (
		<ui.box style={{ ...columnStyle(), gap: phone.on ? 20 : 16, paddingTop: phone.on ? 12 : 36, paddingBottom: 32 }}>
			<ui.box style={{ gap: 6 }}>
				<ui.text style={{ fontSize: phone.on ? 22 : 24, fontWeight: 600, letterSpacing: -0.3 }}>Grow on X with your agents</ui.text>
				<ui.text style={{ color: "text2", whiteSpace: "normal" }}>Agents and Buds find conversations worth joining, draft posts, and track how they do. You post every one yourself, with a click, so nothing needs X's paid API.</ui.text>
			</ui.box>
			{sectionHead("Reading X")}
			{list([
				objRow({
					key: "grok",
					icon: "x:grok",
					iconTone: "text",
					title: "Grok",
					sub: !g.checked ? "Checking…" : g.ok ? "Searches public posts, counts and followers through Grok's X search, on your Grok plan." : g.message,
					label: "Grok",
					end: [g.checked ? badge(g.ok ? "green" : "red", g.ok ? "Ready" : "Not ready") : <ui.spinner key="s" />],
				}),
			])}
			{sectionHead("Your accounts")}
			{list([
				...data.accounts.map((a) => objRow({ key: a.handle, title: `@${a.handle}`, sub: a.followers != null ? `${commas(a.followers)} followers` : "Read on the first sweep", label: `@${a.handle}`, end: [<ui.iconButton key="rm" icon="x" label={`Remove @${a.handle}`} onClick={async () => (await db.removeAccount(a.handle), await reload(), syncNav())} />] })),
				<ui.box key="add" style={{ flexDirection: "row", gap: 8, alignItems: "center", padding: "s4 s5" }}>
					<ui.field key={`handle-${form.added}`} value={form.handle} placeholder="@handle, or a link to the profile" onChange={(v) => void (form.handle = v)} onSubmit={() => void addHandle()} style={{ flex: 1 }} />
					<ui.button kind="secondary" onClick={() => void addHandle()}>Add</ui.button>
				</ui.box>,
			])}
			<ui.text style={{ ...faint, whiteSpace: "normal" }}>No sign-in: X opens signed in as whichever account you post from. Add each account you post from.</ui.text>
			{sectionHead("Who you're for")}
			<ui.field key="about" multiline value={form.about} placeholder="Who your audience is and what you offer: developers who run several coding agents a day; we make Swarm, where every agent gets its own thread." onChange={(v) => void (form.about = v)} />
			{sectionHead("Who helps")}
			{list([
				<ui.pressable key="bud" label="Make a growth Bud" role="switch" checked={form.bud} onClick={() => void (form.bud = !form.bud)} style={{ flexDirection: "row", gap: 12, alignItems: "center", padding: "s4 s5", hover: { backgroundColor: "hover" } }}>
					<ui.icon icon="robot" style={{ width: 15, height: 15, color: "text2", alignSelf: "flex-start", marginTop: 2 }} />
					<ui.box style={{ flex: 1, minWidth: 0, gap: 2 }}>
						<ui.text style={{ fontWeight: 500 }}>Make a growth Bud</ui.text>
						<ui.text style={{ ...faint, whiteSpace: "normal" }}>Reads each sweep, drafts replies, plans the week and reports how it went. It asks you before deciding anything that's yours.</ui.text>
					</ui.box>
					<ui.toggle checked={form.bud} onChange={(v) => void (form.bud = v)} />
				</ui.pressable>,
				objRow({ key: "agents", icon: "terminal", title: "Any agent, with swarm x", sub: "Agents in every thread can search X and leave you drafts.", label: "Any agent", end: [badge("muted", "Always")] }),
			])}
			{form.error ? problem(form.error) : null}
			<ui.box style={{ flexDirection: "row", gap: 8 }}>
				<ui.button kind="primary" disabled={form.busy} onClick={() => void start()}>{form.busy ? "Starting…" : "Start"}</ui.button>
			</ui.box>
		</ui.box>
	);
}

// ---- Home ----

/** The followers of each account a number of days ago, as the counts kept say: the nearest day on or after it. */
export function followersAt(handle: string, daysAgo: number): number | null {
	const day = dayKey(dayStart(Date.now(), -daysAgo));
	const d = data.days.find((x) => x.handle.toLowerCase() === handle.toLowerCase() && x.day >= day);
	return d ? d.followers : null;
}

/** A run of daily follower counts for all the accounts together, over days. */
export function followerSeries(days: number, handle?: string): number[] {
	const out: number[] = [];
	for (let i = days - 1; i >= 0; i--) {
		const day = dayKey(dayStart(Date.now(), -i));
		let sum = 0;
		let any = false;
		for (const a of data.accounts) {
			if (handle && a.handle.toLowerCase() !== handle.toLowerCase()) continue;
			const known = data.days.filter((d) => d.handle.toLowerCase() === a.handle.toLowerCase() && d.day <= day);
			const last = known[known.length - 1];
			if (last) {
				sum += last.followers;
				any = true;
			}
		}
		if (any) out.push(sum);
	}
	return out;
}

const engagement = (p: db.Stored) => p.likes + p.reposts + p.replies + p.quotes;

function week(): Child {
	const now = Date.now();
	const inRange = (p: db.Stored, from: number, to: number) => {
		const t = Date.parse(p.created);
		return t >= from && t < to;
	};
	const thisWeek = data.ours.filter((p) => inRange(p, now - 7 * DAY, now + DAY));
	const lastWeek = data.ours.filter((p) => inRange(p, now - 14 * DAY, now - 7 * DAY));
	const total = data.accounts.reduce((n, a) => n + (a.followers ?? 0), 0);
	const before = data.accounts.reduce((n, a) => n + (followersAt(a.handle, 7) ?? a.followers ?? 0), 0);
	const eng = thisWeek.reduce((n, p) => n + engagement(p), 0);
	const engBefore = lastWeek.reduce((n, p) => n + engagement(p), 0);
	const views = thisWeek.reduce((n, p) => n + p.views, 0);
	const byDay = (fn: (p: db.Stored) => number) =>
		Array.from({ length: 7 }, (_, i) => {
			const from = now - (7 - i) * DAY;
			return thisWeek.filter((p) => inRange(p, from, from + DAY)).reduce((n, p) => n + fn(p), 0);
		});
	const change = (a: number, b: number) => (b > 0 ? `${a >= b ? "+" : "−"}${Math.round((Math.abs(a - b) / b) * 100)}%` : undefined);
	const planned = data.drafts.filter((d) => d.status === "scheduled" && d.at && Date.parse(d.at) < now + 7 * DAY).length;
	return kpis([
		{ label: "Followers", value: commas(total), change: signed(total - before) || undefined, sub: `across ${data.accounts.length} account${data.accounts.length === 1 ? "" : "s"}`, spark: followerSeries(14), sparkColor: "green", onClick: () => ui.navTo(PAGE, "performance") },
		{ label: "Engagement", value: compact(eng), change: change(eng, engBefore), sub: `${compact(views)} views of your posts`, spark: byDay(engagement), sparkKind: "bars", sparkColor: "green", onClick: () => ui.navTo(PAGE, "performance") },
		{ label: "Posted", value: String(thisWeek.length), sub: planned ? `${planned} more planned` : "in the last 7 days", spark: byDay(() => 1), sparkKind: "bars", sparkColor: "accent", onClick: () => ui.navTo(PAGE, "calendar") },
	]);
}

function needs(): Child[] {
	const rows: Child[] = [];
	const soon = data.drafts.filter((d) => d.status !== "draft" || !!d.byThread).sort((a, b) => ((a.at || "9") < (b.at || "9") ? -1 : 1));
	for (const d of soon.slice(0, 4)) {
		const posting = d.status === "posting";
		rows.push(
			objRow({
				key: d.id,
				title: d.title,
				sub: [`@${d.account}`, d.parts.length > 1 ? `${d.parts.length} posts` : "", byLine(d)].filter(Boolean).join(" · "),
				label: d.title,
				onClick: () => openDraft(d.id),
				end: [
					draftBadge(d),
					posting ? null : (
						<ui.button key="post" size="sm" kind={d.at && Date.parse(d.at) <= Date.now() + 3600_000 ? "primary" : "secondary"} icon="share" href={intentUrl(d)} onClick={() => void opened(d)}>
							Post
						</ui.button>
					),
				],
			}),
		);
	}
	const fresh = data.opportunities.filter((o) => o.status === "new").sort((a, b) => b.fit - a.fit);
	for (const o of fresh.slice(0, Math.max(1, 5 - rows.length))) {
		rows.push(
			objRow({
				key: `o-${o.post.id}`,
				title: `@${o.post.handle}: ${o.post.text.replace(/\s+/g, " ")}`,
				sub: o.why,
				label: `@${o.post.handle}`,
				onClick: () => ui.navTo(PAGE, `opportunities/r/${o.post.id}`, phone.on ? { title: "Opportunity" } : undefined),
				end: [badge("accent", o.kind === "looking" ? "Looking for you" : o.kind === "question" ? "Question" : o.kind === "mention" ? "Mention" : "Trending")],
			}),
		);
	}
	return rows;
}

const crewLive = ui.store<{ [thread: string]: { title: string; status: string; waiting: string; at: number } }>({});

/** How each crew thread stands, read again every half minute it's shown. */
export function liveOf(thread: string) {
	const c = crewLive[thread];
	if (!c || Date.now() - c.at > 30_000) {
		crewLive[thread] = { title: c?.title ?? "", status: c?.status ?? "", waiting: c?.waiting ?? "", at: Date.now() };
		void crewStatus(thread).then((s) => {
			crewLive[thread] = s ? { ...s, at: Date.now() } : { title: "", status: "gone", waiting: "", at: Date.now() };
			ui.update();
		});
	}
	return crewLive[thread]!;
}

export function crewTone(s: { status: string; waiting: string }): { tone: "accent" | "amber" | "green" | "muted" | "red"; label: string } {
	if (s.waiting) return { tone: "amber", label: "Needs you" };
	if (/run|work|busy|start/i.test(s.status)) return { tone: "accent", label: "Working" };
	if (/fail|error/i.test(s.status)) return { tone: "red", label: "Failed" };
	if (s.status === "gone") return { tone: "muted", label: "Archived" };
	return s.status ? { tone: "green", label: "Done" } : { tone: "muted", label: "…" };
}

export function home(): Child {
	const p = data.playbook;
	const needed = needs();
	const goal = p.goal;
	const goalAcct = goal ? data.accounts.find((a) => a.handle.toLowerCase() === goal.account.toLowerCase()) : undefined;
	const s = data.sweep;
	return (
		<ui.box style={{ gap: phone.on ? 20 : 16 }}>
			{data.accounts.length ? null : problem("Add an account in the Playbook: sweeps read it, and drafts are its.")}
			<ui.box style={{ gap: 10 }}>
				{sectionHead("Needs you")}
				{needed.length ? list(needed) : (
					<ui.card>
						<ui.text style={{ color: "text2", whiteSpace: "normal" }}>{s ? "Nothing waits for you. Drafts agents leave, and the best conversations sweeps find, show here." : "The first sweep is under way: conversations worth joining show here as Grok finds them."}</ui.text>
					</ui.card>
				)}
			</ui.box>
			<ui.box style={{ gap: 10 }}>
				{sectionHead("This week")}
				{week()}
			</ui.box>
			{goal ? (
				<ui.box style={{ gap: 10 }}>
					{sectionHead("Goal", <ui.button key="edit" kind="ghost" size="sm" onClick={() => ui.navTo(PAGE, "playbook")}>Change</ui.button>)}
					<ui.card gap="s4">
						<ui.box style={{ flexDirection: "row", gap: 8, alignItems: "baseline" }}>
							<ui.text style={{ fontWeight: 500, ...line }}>{`${commas(goal.followers)} followers on @${goal.account} by ${goal.by}`}</ui.text>
							<ui.spacer />
							<ui.text style={faint}>{goalAcct?.followers != null ? commas(goalAcct.followers) : "—"}</ui.text>
						</ui.box>
						{meter((goalAcct?.followers ?? 0) / Math.max(1, goal.followers), "green")}
						<ui.text style={{ ...faint, whiteSpace: "normal" }}>{pace(goal, goalAcct?.followers ?? null)}</ui.text>
					</ui.card>
				</ui.box>
			) : null}
			{data.crew.length ? (
				<ui.box style={{ gap: 10 }}>
					{sectionHead("Crew", <ui.button key="all" kind="ghost" size="sm" onClick={() => ui.navTo(PAGE, "crew")}>All</ui.button>)}
					{list(
						data.crew.slice(0, 3).map((c) => {
							const live = liveOf(c.thread);
							const t = crewTone(live);
							return objRow({ key: c.thread, icon: "terminal", title: live.title || c.title, sub: c.why, label: c.title, onClick: () => ui.openThread(c.thread), end: [badge(t.tone, t.label)] });
						}),
					)}
				</ui.box>
			) : null}
			<ui.box style={{ flexDirection: "row", gap: 6, alignItems: "center" }}>
				<ui.icon icon="x:grok" style={{ width: 13, height: 13, color: "text3" }} />
				<ui.text style={{ ...faint, whiteSpace: "normal" }}>{s ? `Last sweep ${when(s.started)}${s.error ? `, failed: ${s.error}` : `: ${s.searches} searches`}. Sweeps run at ${p.sweepAt.map(hourText).join(" and ")} through Grok's X search, on your plan; ${data.searchesToday} searches today.` : "No sweep yet."}</ui.text>
			</ui.box>
		</ui.box>
	);
}

/** Where the goal stands: on pace, or how far off. */
function pace(goal: { account: string; followers: number; by: string }, now: number | null): string {
	if (now == null) return "Read on the next sweep.";
	if (now >= goal.followers) return "Reached.";
	const then = followerSeries(30, goal.account);
	const left = Date.parse(goal.by) - Date.now();
	if (left <= 0) return `The date passed at ${commas(now)}.`;
	if (then.length < 7) return `${commas(goal.followers - now)} to go. The pace shows after a week of sweeps.`;
	const perDay = (then[then.length - 1]! - then[0]!) / (then.length - 1);
	const at = Math.round(now + perDay * (left / DAY));
	return at >= goal.followers ? `On pace: about ${commas(at)} by ${goal.by}.` : `At this pace, about ${commas(at)} by ${goal.by}: ${commas(goal.followers - at)} short.`;
}
