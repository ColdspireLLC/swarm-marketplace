// Opportunities: conversations worth joining that sweeps found, best first,
// each with why it's worth the user's time; Draft a reply starts a thread
// that leaves one as a draft. A watch's page: its searches, what they
// found, and its searches changed.
import { ui, type Child } from "swarm";
import * as db from "./db";
import type { Kind } from "./grok";
import { ago, agoText, commas, compact } from "./fmt";
import { openDraft, openOnX, post as postView } from "./parts";
import { helpWith } from "./post";
import { data, PAGE, reload, syncNav } from "./store";
import { badge, chips, columnStyle, empty, faint, list, objRow, phone, problem, sectionHead, tabs, top } from "./view";

const KIND_LABEL: { [k in Kind]: string } = { question: "Question you can answer", looking: "Looking for what you make", mention: "Mention", trending: "Trending", other: "Worth a look" };
const KIND_TONE: { [k in Kind]: "accent" | "green" | "violet" | "muted" } = { question: "accent", looking: "green", mention: "accent", trending: "violet", other: "muted" };

const look = ui.store<{ kind: "" | Kind }>({ kind: "" }, { window: true });
const busy = ui.store<{ [post: string]: boolean }>({}, { window: true });

async function help(o: db.Opportunity, as: "reply" | "quote") {
	busy[o.post.id] = true;
	try {
		const t = await helpWith(o, as);
		ui.toast(`A thread is writing the ${as}: it'll be in Drafts.`, { action: "Open", href: `swarm://thread/${t}` });
	} catch (e) {
		ui.toast(`Couldn't start a thread: ${(e as Error).message}`);
	} finally {
		busy[o.post.id] = false;
	}
}

/** A draft of the user's own, replying to it: opened to write. */
async function writeOwn(o: db.Opportunity, as: "reply" | "quote") {
	const a = data.accounts[0];
	if (!a) return ui.toast("Add an account first.");
	const d = await db.addDraft({ account: a.handle, kind: as, title: `${as === "reply" ? "Reply to" : "Quote"} @${o.post.handle}`, parts: [{ text: "" }], replyTo: as === "reply" ? o.post.id : "", quoteOf: as === "quote" ? o.post.id : "", opportunity: o.post.id, byName: "you" });
	await reload();
	syncNav();
	openDraft(d.id);
}

async function dismiss(o: db.Opportunity) {
	await db.setOpportunity(o.post.id, "dismissed");
	await reload();
	syncNav();
	ui.toast("Dismissed.", { action: "Undo", href: `swarm://command/${PAGE}/undismiss?value=${o.post.id}` });
}

export const undismiss = async (id: string) => {
	await db.setOpportunity(id, "new");
	await reload();
	syncNav();
};

function actions(o: db.Opportunity): Child {
	const drafted = o.status === "drafted" && o.draft;
	return (
		<ui.box style={{ flexDirection: "row", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
			{drafted ? (
				<ui.button kind="primary" size="sm" icon="pencil" onClick={() => openDraft(o.draft)}>Open the draft</ui.button>
			) : (
				[
					<ui.button key="reply" kind="secondary" size="sm" icon="sparkle" disabled={!!busy[o.post.id] || !data.playbook.allow.threads} tooltip={data.playbook.allow.threads ? "An agent writes it, in your voice; it lands in Drafts" : "The Playbook keeps X from starting threads"} onClick={() => void help(o, "reply")}>Draft a reply</ui.button>,
					<ui.button key="quote" kind="secondary" size="sm" icon="quote" disabled={!!busy[o.post.id] || !data.playbook.allow.threads} onClick={() => void help(o, "quote")}>Quote it</ui.button>,
					<ui.menu key="own" label="Write my own" kind="ghost" size="sm">
						<ui.item label="Reply" onClick={() => void writeOwn(o, "reply")} />
						<ui.item label="Quote" onClick={() => void writeOwn(o, "quote")} />
					</ui.menu>,
				]
			)}
			<ui.spacer />
			{openOnX(o.post.id, o.post.handle)}
			{o.status === "new" ? <ui.button kind="ghost" size="sm" onClick={() => void dismiss(o)}>Dismiss</ui.button> : null}
		</ui.box>
	);
}

function card(o: db.Opportunity, opts: { open?: boolean } = {}): Child {
	return (
		<ui.card key={o.post.id} gap="s4">
			<ui.pressable label={`@${o.post.handle}`} onClick={opts.open ? undefined : () => ui.navTo(PAGE, `opportunities/r/${o.post.id}`, phone.on ? { title: "Opportunity" } : undefined)} style={{ minWidth: 0 }}>
				{postView(o.post, badge(KIND_TONE[o.kind] ?? "muted", KIND_LABEL[o.kind] ?? "Worth a look"), { lines: opts.open ? undefined : 6 })}
			</ui.pressable>
			<ui.box style={{ flexDirection: "row", gap: 8, alignItems: "flex-start", marginLeft: phone.on ? 0 : 34 }}>
				<ui.icon icon="lightbulb" style={{ width: 14, height: 14, color: "text3", marginTop: 2, flexShrink: 0 }} />
				<ui.text style={{ fontSize: "small", color: "text2", whiteSpace: "normal", flex: 1 }}>{o.why}</ui.text>
			</ui.box>
			<ui.box style={{ marginLeft: phone.on ? 0 : 34 }}>{actions(o)}</ui.box>
		</ui.card>
	);
}

const OPTS = [
	{ value: "", label: "All" },
	{ value: "question", label: "Questions" },
	{ value: "looking", label: "Looking for you" },
	{ value: "mention", label: "Mentions" },
	{ value: "trending", label: "Trending" },
];

function grokNote(): Child {
	const s = data.sweep;
	return (
		<ui.box style={{ flexDirection: "row", gap: 6, alignItems: "center" }}>
			<ui.icon icon="x:grok" style={{ width: 13, height: 13, color: "text3", flexShrink: 0 }} />
			<ui.text style={{ ...faint, whiteSpace: "normal" }}>{`Read through Grok's X search on your Grok plan: public posts only, nothing billed. ${s ? `Last sweep ${agoText(s.started)}; ` : ""}${data.searchesToday} searches today.`}</ui.text>
		</ui.box>
	);
}

export function renderOpportunities(open: string): Child {
	const all = data.opportunities.filter((o) => o.status === "new" || o.status === "drafted");
	const counts = (k: string) => all.filter((o) => !k || o.kind === k).length;
	const opts = OPTS.map((o) => ({ value: o.value, label: `${o.label} ${counts(o.value)}` }));
	const shown = all.filter((o) => !look.kind || o.kind === look.kind).sort((a, b) => (a.status === b.status ? b.fit * Math.log10(10 + b.post.views) - a.fit * Math.log10(10 + a.post.views) : a.status === "new" ? -1 : 1));
	return (
		<ui.box style={{ gap: 12 }}>
			<ui.box style={{ flexDirection: "row", gap: 8, alignItems: "center" }}>
				{phone.on ? chips("kind", "Show", look.kind, opts, (v) => void (look.kind = v as Kind)) : tabs("kind", "Show", look.kind, opts, (v) => void (look.kind = v as Kind))}
				<ui.spacer />
				{phone.on ? null : <ui.button kind="ghost" size="sm" icon="plus" onClick={() => ui.navTo(PAGE, "watches/new", { title: "New watch" })}>Watch something</ui.button>}
			</ui.box>
			{shown.length
				? shown.slice(0, 60).map((o) => card(o, { open: o.post.id === open }))
				: empty("radar", look.kind ? "None of these now" : "Nothing to answer yet", data.sweep ? "Each sweep looks again. Watch more searches to find more." : "The first sweep finds them.", <ui.button kind="secondary" size="sm" icon="plus" onClick={() => ui.navTo(PAGE, "watches/new", { title: "New watch" })}>Watch something</ui.button>)}
			{grokNote()}
		</ui.box>
	);
}

export function opportunityDetail(id: string, base: string): Child {
	const o = data.opportunities.find((x) => x.post.id === id);
	const close = <ui.iconButton key="close" icon="x" label="Close" onClick={() => ui.navTo(PAGE, base)} />;
	if (!o) {
		void db.opportunity(id).then((x) => {
			if (x) void reload();
		});
		return (
			<ui.box style={{ flexGrow: 1 }}>
				<ui.box style={top}>
					<ui.spacer />
					{close}
				</ui.box>
				{empty("radar", "Not here any more", "It was answered or dismissed.")}
			</ui.box>
		);
	}
	const w = data.watches.find((x) => x.id === o.watch);
	return (
		<ui.box style={{ flexGrow: 1, minHeight: 0 }}>
			<ui.box style={top}>
				{phone.on ? null : <ui.icon icon="radar" style={{ width: 15, height: 15, color: "text2" }} />}
				{phone.on ? null : <ui.text style={{ ...faint, color: "text2", fontWeight: 500 }}>Opportunity</ui.text>}
				<ui.spacer />
				{phone.on ? null : close}
			</ui.box>
			<ui.divider />
			<ui.scroll style={{ flexGrow: 1, minHeight: 0 }}>
				<ui.box style={{ ...columnStyle(), maxWidth: 720, gap: 14, paddingTop: 16, paddingBottom: 28 }}>
					{card(o, { open: true })}
					{list([
						objRow({ key: "found", icon: w?.kind === "mentions" ? "at" : "search", title: w ? `Found by ${w.name}` : "Found by a sweep", sub: `${agoText(o.foundAt)}${o.post.views ? ` · ${commas(o.post.views)} views then` : ""}`, label: "Found by", onClick: w ? () => ui.navTo(PAGE, `watches/${w.id}`) : undefined }),
						objRow({ key: "fit", icon: "target", title: `Fit ${Math.round(o.fit * 100)}%`, sub: "How worth your reply Grok judged it, against the Playbook", label: "Fit" }),
					])}
				</ui.box>
			</ui.scroll>
		</ui.box>
	);
}

// ---- A watch ----

const editing = ui.store<{ [watch: string]: { name: string; queries: string; error: string } }>({}, { window: true });

function editOf(w: db.Watch | null) {
	const id = w?.id ?? "new";
	return (editing[id] ??= { name: w?.name ?? "", queries: (w?.queries ?? []).join("\n"), error: "" });
}

async function saveWatch(w: db.Watch | null) {
	const e = editOf(w);
	const queries = e.queries.split("\n").map((q) => q.trim()).filter(Boolean);
	if (!e.name.trim()) return void (e.error = "Give it a name.");
	if (!queries.length) return void (e.error = "Give it a search: X's syntax works (\"agent ui\" OR \"agent ide\" -is:retweet).");
	if (queries.length > 5) return void (e.error = "Five searches at most: each one is a search of Grok's every sweep.");
	e.error = "";
	if (w) {
		await db.updateWatch(w.id, e.name.trim(), queries);
		await reload();
		syncNav();
		ui.toast("Saved: the next sweep searches it.");
	} else {
		const n = await db.addWatch(e.name.trim(), queries);
		delete editing.new;
		await reload();
		syncNav();
		ui.navTo(PAGE, `watches/${n.id}`, { replace: true });
	}
}

export function renderWatch(id: string, open: string): Child {
	const w = id === "new" ? null : data.watches.find((x) => x.id === id)!;
	if (w?.fresh) void db.seenWatch(w.id).then(() => reload()).then(syncNav);
	const found = w ? data.opportunities.filter((o) => o.watch === w.id) : [];
	const e = editOf(w);
	const mentions = w?.kind === "mentions";
	return (
		<ui.box style={{ gap: 16 }}>
			{mentions ? (
				<ui.box style={{ gap: 8 }}>
					{sectionHead("Searches")}
					{list(data.accounts.map((a) => objRow({ key: a.handle, icon: "at", title: `@${a.handle} -from:${a.handle}`, label: a.handle })))}
					<ui.text style={{ ...faint, whiteSpace: "normal" }}>Each account's mentions, read as each sweep reads the account.</ui.text>
				</ui.box>
			) : (
				<ui.box style={{ gap: 8 }}>
					{sectionHead(w ? "Searches" : "New watch")}
					<ui.field key={`name-${id}`} value={e.name} placeholder="Its name: “coding agents” questions" onChange={(v) => void (e.name = v)} />
					<ui.field key={`q-${id}`} multiline value={e.queries} placeholder={"One X search a line:\n(\"coding agents\" OR \"agent ui\") ? -is:retweet\n\"looking for\" (agent OR agents) tool"} onChange={(v) => void (e.queries = v)} style={{ fontFamily: "mono" }} />
					{e.error ? problem(e.error) : null}
					<ui.box style={{ flexDirection: "row", gap: 8 }}>
						<ui.button kind="primary" size="sm" onClick={() => void saveWatch(w)}>{w ? "Save" : "Watch it"}</ui.button>
						{w ? (
							<ui.button kind="ghost" size="sm" onClick={async () => {
								await db.removeWatch(w.id);
								await reload();
								syncNav();
								ui.navTo(PAGE, "opportunities", { replace: true });
							}}>Stop watching</ui.button>
						) : null}
					</ui.box>
					<ui.text style={{ ...faint, whiteSpace: "normal" }}>Each sweep searches what's new for each line, newest first, and Grok judges each post against the Playbook. X's search syntax works: OR, quotes, -is:retweet, from:, lang:en.</ui.text>
				</ui.box>
			)}
			{w ? (
				<ui.box style={{ gap: 10 }}>
					{sectionHead(`Found${found.length ? ` · ${found.length}` : ""}`, <ui.text key="when" style={faint}>{w.checkedAt ? `searched ${agoText(w.checkedAt)}` : "not searched yet"}</ui.text>)}
					{found.length ? found.slice(0, 40).map((o) => card(o, { open: o.post.id === open })) : <ui.text style={{ color: "text2" }}>{w.checkedAt ? "Nothing open from it now." : "The next sweep searches it."}</ui.text>}
				</ui.box>
			) : null}
		</ui.box>
	);
}

export { compact };
