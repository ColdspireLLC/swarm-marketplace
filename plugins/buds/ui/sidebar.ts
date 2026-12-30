// Buds' sidebar: each Bud once, as itself, under how it stands (needs
// you, working, resting), with what it's up to; at its foot the Inbox,
// the schedules and the team's memory. Rows are made again only as what
// they show changes.
import { ui } from "swarm";
import { portraitMark } from "../avatar";
import { inbox } from "../bot/inbox";
import { wakes } from "../bot/schedules";
import { NAV, lookStatus, needCount, roster, statusLine, type Mood } from "./parts";
import { stateOf } from "../bot/doing";

const SECTION: { [m in Mood]: string } = {
	needs: "Needs you",
	working: "Working",
	gone: "Needs you",
	resting: "Resting",
	new: "Not started",
};

/** What needs the user across the Buds: their questions and their threads waiting on them. */
export function needsTotal(): number {
	let n = 0;
	for (const r of roster()) if (r.b) n += needCount(r.b);
	return n;
}

export function navItems(): Parameters<typeof ui.navItems>[1] {
	const items: Parameters<typeof ui.navItems>[1] = [{ id: "team", title: "Team", icon: "house", path: "team" }];
	for (const { p, b, mood } of roster()) {
		const s = statusLine(b, p);
		// A started Bud's row opens its thread, Buds beside it; one not
		// started, its page, to start it.
		items.push({
			id: "bud/" + p.id,
			path: "bud/" + p.id,
			thread: b?.thread || undefined,
			section: SECTION[mood],
			title: p.name,
			aside: p.role ? String(p.role) : undefined,
			detail: s.text,
			dot: b ? lookStatus(b, mood).tone : undefined,
			// A still of what it's doing (doing.ts), as its face in its thread moves.
			mark: portraitMark(p, b ? stateOf(b) : 0),
			markSize: 32,
			minHeight: 48,
			initial: p.name.slice(0, 1),
		} as Parameters<typeof ui.navItems>[1][number]);
	}
	const unread = inbox.items.filter((i) => !i.read).length;
	// What needs the user, all of it, as the rail's badge counts it; else what they haven't read.
	const needs = needsTotal();
	for (const [id, title, icon, badge] of [
		["inbox", "Inbox", "inbox", needs || unread ? String(needs || unread) : ""],
		["schedules", "Schedules", "calendar", wakes.list.length ? String(wakes.list.length) : ""],
		["memory", "Team memory", "book", ""],
	] as const)
		items.push({ id, title, icon, path: id, badge: badge || undefined, bottom: true, minHeight: 33 } as Parameters<
			typeof ui.navItems
		>[1][number]);
	return items;
}

let last = "";
/** Gives the sidebar its rows, when what they show changed. */
export function syncNav() {
	const items = navItems();
	const key = JSON.stringify(items);
	if (key !== last) {
		last = key;
		ui.navItems(NAV, items);
	}
	const n = needsTotal();
	ui.navBadge(NAV, n ? { text: String(n) } : null);
}
