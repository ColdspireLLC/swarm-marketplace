// What the page shows, read from the database: kept in a tracked store the
// windows share, read again after each change. Bounded by what's shown: the
// open drafts, the open opportunities, the user's posts and follower counts
// of the last 90 days, the last 30 threads X started.
import { ui, type IconName } from "swarm";
import * as db from "./db";
import type { GrokError } from "./grok";
import { pictureOf } from "./pictures";
import { playbook, type Playbook } from "./playbook";
import { dayKey, dayStart } from "./zone";

export const PAGE = "x";

export interface Data {
	loaded: boolean;
	accounts: db.Account[];
	watches: db.Watch[];
	drafts: db.Draft[];
	/** Drafts posted lately, for the calendar and Home. */
	posted: db.Draft[];
	opportunities: db.Opportunity[];
	ours: db.Stored[];
	days: { handle: string; day: string; followers: number }[];
	crew: db.Crew[];
	sweep: db.Sweep | null;
	/** Grok's searches today, for the note on its use. */
	searchesToday: number;
	playbook: Playbook;
	/** A sweep under way: what it's reading. */
	sweeping: string;
	/** Why Grok can't read X, where it can't. */
	grok: { kind: GrokError["kind"]; message: string } | null;
}

export const data = ui.store<Data>({
	loaded: false,
	accounts: [],
	watches: [],
	drafts: [],
	posted: [],
	opportunities: [],
	ours: [],
	days: [],
	crew: [],
	sweep: null,
	searchesToday: 0,
	playbook: playbook(),
	sweeping: "",
	grok: null,
}, { shallow: true });

const since90 = () => new Date(Date.now() - 90 * 86400_000);

let reading: Promise<void> | null = null;
let again = false;

/** Reads what the page shows again: once at a time, then once more if asked while it read. */
export function reload(): Promise<void> {
	if (reading) {
		again = true;
		return reading;
	}
	reading = (async () => {
		do {
			again = false;
			const [accounts, watches, drafts, posted, opportunities, ours, days, crew, sweep, searchesToday] = await Promise.all([
				db.accounts(),
				db.watches(),
				db.drafts(),
				db.drafts(["posted"], 50),
				db.opportunities({ limit: 150 }),
				db.ourPosts(since90().toISOString()),
				db.followerDays(dayKey(since90())),
				db.crew(),
				db.lastSweep(),
				db.searchesSince(new Date(dayStart(Date.now())).toISOString()),
			]);
			Object.assign(data, { loaded: true, accounts, watches, drafts, posted, opportunities, ours, days, crew, sweep, searchesToday, playbook: playbook() });
		} while (again);
	})().finally(() => (reading = null));
	return reading;
}

/** The sidebar's rows: the views, the accounts, the watches; the rail's badge, what's new to answer. */
export function syncNav() {
	const p = data.playbook;
	const fresh = data.opportunities.filter((o) => o.status === "new").length;
	const open = data.drafts.length;
	const items: NavItem[] = [
		{ id: "home", title: "Home", icon: "house", path: "" },
		{ id: "drafts", title: "Drafts", icon: "pencil", path: "drafts", badge: open ? String(open) : undefined },
		{ id: "opportunities", title: "Opportunities", icon: "radar", path: "opportunities", badge: fresh ? String(fresh) : undefined },
		{ id: "calendar", title: "Calendar", icon: "calendar-days", path: "calendar" },
		{ id: "performance", title: "Performance", icon: "chart-line-dot", path: "performance" },
		{ id: "crew", title: "Crew", icon: "users", path: "crew", section: "Growth" },
		{ id: "playbook", title: "Playbook", icon: "book", path: "playbook", section: "Growth" },
	];
	if (p.started) {
		for (const a of data.accounts) {
			const pic = pictureOf(a.avatar);
			items.push({ id: `a-${a.handle}`, title: `@${a.handle}`, path: `accounts/${a.handle}`, section: "Accounts", ...(pic ? { mark: pic } : { initial: a.handle.slice(0, 1).toUpperCase(), tint: tintOf(a.handle) }) });
		}
		for (const w of data.watches) items.push({ id: `w-${w.id}`, title: w.name, icon: w.kind === "mentions" ? "at" : "search", path: `watches/${w.id}`, section: "Watches", badge: w.fresh ? String(w.fresh) : undefined });
	}
	try {
		ui.navItems(PAGE, items);
		ui.navBadge(PAGE, fresh ? { text: String(fresh) } : null);
	} catch {
		// The page is registered a moment later.
	}
}

type NavItem = { id: string; title: string; icon?: IconName; path?: string; section?: string; badge?: string; initial?: string; tint?: string; mark?: Uint8Array };

const TINTS: `#${string}`[] = ["#1b1b19", "#2b5cc4", "#b4532a", "#1e6f40", "#7047c8", "#86540f"];
/** An account's colour: the same each time, from its handle. */
export function tintOf(handle: string): `#${string}` {
	let h = 0;
	for (const c of handle.toLowerCase()) h = (h * 31 + c.charCodeAt(0)) | 0;
	return TINTS[Math.abs(h) % TINTS.length]!;
}

/** What Grok is told about the user, for judging what it finds. */
export function about(): string {
	const p = data.playbook;
	const parts = [p.about];
	for (const a of data.accounts) if (a.note) parts.push(`@${a.handle}: ${a.note}`);
	return parts.filter(Boolean).join(" ");
}

