// Buds' sidebar, as Swarm's own: its places first (the team, the Inbox,
// the schedules, the team's memory), then each Bud once, as itself, with
// what it's up to: those that need the user, then the rest. Rows are made
// again only as what they show changes.
import { ui } from "swarm";
import { portraitMark } from "../avatar";
import { inbox } from "../bot/inbox";
import { wakes } from "../bot/schedules";
import { NAV, lookStatus, needCount, roster, rowLine, type Mood } from "./parts";
import { stateOf } from "../bot/doing";

// Only needing the user moves a Bud: what it's doing is its dot's and its line's to say.
const sectionOf = (m: Mood) => (m === "needs" || m === "gone" ? "Needs you" : m === "new" ? "Not started" : "Buds");

/** What needs the user across the Buds: their questions and their threads waiting on them. */
export function needsTotal(): number {
	let n = 0;
	for (const r of roster()) if (r.b) n += needCount(r.b);
	return n;
}

export function navItems(): Parameters<typeof ui.navItems>[1] {
	const unread = inbox.items.filter((i) => !i.read).length;
	// What needs the user, all of it, as the rail's badge counts it; else what they haven't read.
	const waiting = needsTotal() || unread;
	const items: Parameters<typeof ui.navItems>[1] = [
		{ id: "team", title: "Team", icon: "house", path: "team" },
		{ id: "inbox", title: "Inbox", icon: "inbox", path: "inbox", badge: waiting ? String(waiting) : undefined },
		{ id: "schedules", title: "Schedules", icon: "calendar", path: "schedules", badge: wakes.list.length ? String(wakes.list.length) : undefined },
		{ id: "memory", title: "Team memory", icon: "book", path: "memory" },
	];
	for (const { p, b, mood } of roster()) {
		const s = rowLine(b, p);
		// A started Bud's row opens its thread, Buds beside it; one not
		// started, its page, to start it.
		items.push({
			id: "bud/" + p.id,
			path: "bud/" + p.id,
			thread: b?.thread || undefined,
			section: sectionOf(mood),
			title: p.name,
			aside: p.role ? String(p.role) : undefined,
			detail: s.text,
			badge: s.when || undefined,
			dot: b ? lookStatus(b, mood).tone : undefined,
			// A still of what it's doing (doing.ts), as its face in its thread moves.
			mark: portraitMark(p, b ? stateOf(b) : 0),
			markSize: 26,
			initial: p.name.slice(0, 1),
		} as Parameters<typeof ui.navItems>[1][number]);
	}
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
