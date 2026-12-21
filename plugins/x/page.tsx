// X's page of the rail. Its sidebar has the views (Home, Drafts,
// Opportunities, Calendar, Performance; Crew and the Playbook under
// Growth), then each account and each watch. A draft or an opportunity
// opens beside its list; on a phone, as a page over it.
//
// The path is the view ("" for Home, "drafts", "accounts/HANDLE",
// "watches/ID"…), then r/<id> for what's open: "drafts/r/d_123".
import { ui, type Child, type RenderContext } from "swarm";
import * as db from "./db";
import { renderCalendar } from "./calendar";
import { renderCrew } from "./crew";
import { draftDetail, renderDrafts } from "./drafts";
import { home, setup } from "./home";
import { opportunityDetail, renderOpportunities, renderWatch } from "./opps";
import { renderAccount, renderPerformance } from "./perf";
import { renderPlaybook } from "./playbook-view";
import { data, PAGE, reload, syncNav } from "./store";
import { sweep, sweeping } from "./sweep";
import { columnStyle, empty, line, loading, phone, problem, refresh, setPhone } from "./view";

export type View = "home" | "drafts" | "opportunities" | "calendar" | "performance" | "crew" | "playbook" | "accounts" | "watches";
const VIEWS: View[] = ["drafts", "opportunities", "calendar", "performance", "crew", "playbook", "accounts", "watches"];

export function parsePath(path: string): { view: View; base: string; sub: string; open: string } {
	const mm = /^(.*?)(?:^|\/)r\/([^/]+)$/.exec(path);
	const base = mm ? mm[1]! : path;
	const open = mm ? decodeURIComponent(mm[2]!) : "";
	const [first = "", sub = ""] = base.split("/").filter(Boolean);
	const view = (VIEWS as string[]).includes(first) ? (first as View) : "home";
	return { view, base: view === "home" ? "" : base, sub: decodeURIComponent(sub), open };
}

const TITLES: { [v in View]: string } = { home: "Home", drafts: "Drafts", opportunities: "Opportunities", calendar: "Calendar", performance: "Performance", crew: "Crew", playbook: "Playbook", accounts: "Account", watches: "Watch" };

function titleOf(view: View, sub: string): string {
	if (view === "accounts") return `@${sub}`;
	if (view === "watches") return data.watches.find((w) => w.id === sub)?.name ?? "Watch";
	return TITLES[view];
}

/** A new, empty draft for the first account, opened. */
async function newDraft() {
	const a = data.accounts[0];
	if (!a) return ui.toast("Add an account first.");
	const d = await db.addDraft({ account: a.handle, kind: "post", title: "New post", parts: [{ text: "" }], byName: "you" });
	await reload();
	syncNav();
	ui.navTo(PAGE, `drafts/r/${d.id}`, phone.on ? { title: "Draft" } : undefined);
}

const runSweep = () => {
	void sweep().then((r) => {
		if (r.error) ui.toast(`The sweep failed: ${r.error}`);
		else ui.toast(r.fresh ? `Found ${r.fresh} new to look at.` : "Nothing new.");
	});
	ui.update();
};

function titleBar(view: View, sub: string): Child {
	const started = data.playbook.started;
	return (
		<ui.box style={{ flex: 1, minWidth: 0, height: "100%", flexDirection: "row", gap: 6, alignItems: "center", paddingLeft: 16, paddingRight: 10 }}>
			<ui.text style={{ fontSize: 14, fontWeight: 600, ...line }}>{started ? titleOf(view, sub) : "X"}</ui.text>
			{data.sweeping ? <ui.text style={{ fontSize: "small", color: "text3", marginLeft: 6, ...line }}>{`${data.sweeping}…`}</ui.text> : null}
			<ui.spacer />
			{started ? refresh(sweeping(), runSweep, "Sweep now: read X through Grok") : null}
			{started ? <ui.iconButton icon="plus" label="New draft" onClick={() => void newDraft()} /> : null}
		</ui.box>
	);
}

/**
 * A phone's bar's end. Where its drawer has the sidebar beside the places
 * (UI format 45), the views are there: Sweep now and New draft, as a
 * desktop's bar has them. On an older Swarm, whose drawer lists the
 * places alone, a menu of every view, then what acts on them.
 */
function phoneHead(view: View): Child {
	if (!data.playbook.started) return null;
	if (ui.format >= 45) return [<ui.box key="sweep">{refresh(sweeping(), runSweep, "Sweep now: read X through Grok")}</ui.box>, <ui.box key="new"><ui.iconButton icon="plus" label="New draft" onClick={() => void newDraft()} /></ui.box>];
	const go = (v: View, path: string) => <ui.item key={v} label={TITLES[v]} checked={view === v} onClick={() => ui.navTo(PAGE, path, v === "home" ? undefined : { title: TITLES[v] })} />;
	return (
		<ui.menu label="" icon="more" kind="ghost" tooltip="More">
			{go("home", "")}
			{go("drafts", "drafts")}
			{go("opportunities", "opportunities")}
			{go("calendar", "calendar")}
			{go("performance", "performance")}
			{go("crew", "crew")}
			{go("playbook", "playbook")}
			<ui.separator />
			<ui.item icon="plus" label="New draft" onClick={() => void newDraft()} />
			<ui.item icon="refresh" label={sweeping() ? "Sweeping…" : "Sweep now"} disabled={sweeping()} onClick={runSweep} />
		</ui.menu>
	);
}

/** Grok's trouble, over every view: what's wrong and what to do. */
function grokBand(): Child {
	const g = data.grok;
	if (!g) return null;
	return <ui.box key="grok" style={{ ...columnStyle(), paddingTop: phone.on ? 8 : 16, flexShrink: 0 }}>{problem(g.message)}</ui.box>;
}

function board(view: View, base: string, sub: string, open: string): Child {
	if (!data.loaded) {
		void reload().then(() => (syncNav(), ui.update()));
		return loading("Loading…", true);
	}
	if (!data.playbook.started) return <ui.scroll style={{ flexGrow: 1, minHeight: 0 }}>{setup()}</ui.scroll>;
	let inner: Child;
	switch (view) {
		case "drafts":
			inner = renderDrafts(open);
			break;
		case "opportunities":
			inner = renderOpportunities(open);
			break;
		case "calendar":
			inner = renderCalendar();
			break;
		case "performance":
			inner = renderPerformance();
			break;
		case "crew":
			inner = renderCrew();
			break;
		case "playbook":
			inner = renderPlaybook();
			break;
		case "accounts":
			inner = data.accounts.some((a) => a.handle.toLowerCase() === sub.toLowerCase()) ? renderAccount(sub) : empty("user", "No such account", `@${sub} isn't one of yours.`);
			break;
		case "watches":
			inner = sub === "new" || data.watches.some((w) => w.id === sub) ? renderWatch(sub, open) : empty("search", "No such watch", "It may have been removed.");
			break;
		default:
			inner = home();
	}
	// Lists that open what's chosen beside them scroll in their own column; the rest scroll here.
	const owns = view === "drafts";
	return (
		<ui.box style={{ flexGrow: 1, minHeight: 0 }}>
			{grokBand()}
			{owns ? (
				inner
			) : (
				<ui.scroll style={{ flexGrow: 1, minHeight: 0 }}>
					<ui.box style={{ ...columnStyle(), gap: phone.on ? 20 : 16, paddingTop: phone.on ? 8 : 20, paddingBottom: phone.on ? 32 : 28 }}>{inner}</ui.box>
				</ui.scroll>
			)}
		</ui.box>
	);
}

function detail(view: View, open: string, base: string): Child {
	if (view === "drafts" || view === "home" || view === "calendar") return draftDetail(open, base);
	return opportunityDetail(open, base);
}

export function renderPage({ args }: RenderContext): Child {
	setPhone(args);
	const { view, base, sub, open } = parsePath(args.path ?? "");
	if (args.slot === "head") return phone.on ? phoneHead(view) : titleBar(view, sub);
	if (args.slot) return null;
	const page = (
		<ui.box key="page" style={{ flexDirection: "row", flexGrow: 1, minHeight: 0, alignItems: "stretch" }}>
			<ui.box key="list" style={{ flexGrow: 1, flexShrink: 1, flexBasis: 0, minWidth: 0, minHeight: 0, display: open ? "none" : "flex", media: [{ minWidth: 900, style: { display: "flex" } }] }}>
				{board(view, base, sub, open)}
			</ui.box>
			{open ? <ui.box key="split" style={{ width: 1, flexShrink: 0, backgroundColor: "divider", display: "none", media: [{ minWidth: 900, style: { display: "flex" } }] }} /> : null}
			{open ? (
				<ui.box key="detail" style={{ flexGrow: 1, flexShrink: 1, flexBasis: 0, minWidth: 0, minHeight: 0, media: [{ minWidth: 900, style: { flexGrow: 0, flexBasis: "56%" } }] }}>
					{detail(view, open, base)}
				</ui.box>
			) : null}
		</ui.box>
	);
	return <ui.box style={{ flexGrow: 1, minHeight: 0 }}>{page}</ui.box>;
}
