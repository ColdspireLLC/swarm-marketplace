// What a storage's or a backup schedule's actions have under way: each
// by what it's of, so that a download that takes half an hour holds up
// nothing else (store's runTask does one thing at a time). Their tasks
// count in the Tasks badge while they run, and each tells how it went.
import { ui, type Child } from "swarm";
import * as api from "./pve";
import type { Conn } from "./pve";
import { conn, drawnLately, message, readTasks, state, syncNav, TASK_POLL } from "./store";
import { faint, line } from "./view";

/** What's under way, by what it's of and what it does: its words. */
const doing = new Map<string, string>();
const keyOf = (scope: string, what: string) => `${scope}\n${what}`;

/** What's under way on scope (a storage, a schedule): each in words. */
export const doingIn = (scope: string) => [...doing].filter(([k]) => k.startsWith(`${scope}\n`)).map(([, v]) => v);

/** Follows tasks started here to their ends, counted in the Tasks badge while they run: why the first that failed did. */
async function follow(c: Conn, upids: string[], what: string) {
	for (const u of upids) state.started.set(u, what);
	syncNav();
	ui.update();
	try {
		const exits = await Promise.all(upids.map((u) => api.waitTask(c, u, undefined, TASK_POLL.every).catch((e) => message(e))));
		const bad = exits.find((x) => !api.taskOk({ status: x }));
		if (bad !== undefined) throw new Error(bad);
	} finally {
		for (const u of upids) state.started.delete(u);
		syncNav();
		if (drawnLately().has("tasks")) void readTasks();
	}
}

/**
 * Runs what starts tasks (a UPID, several, or null where it's done at
 * once) on scope, follows them to their end, reads again what they
 * changed (after), and tells how it went: true if well. The same thing
 * twice at once isn't started.
 */
export async function run(scope: string, what: string, start: (c: Conn) => Promise<string | string[] | null>, done: string, after?: () => Promise<unknown>) {
	const c = conn();
	const key = keyOf(scope, what);
	if (!c || doing.has(key)) return false;
	doing.set(key, what);
	ui.update();
	let ok = false;
	try {
		const u = await start(c);
		const upids = u === null ? [] : Array.isArray(u) ? u : [u];
		if (upids.length) await follow(c, upids, what);
		ok = true;
	} catch (e) {
		ui.toast(`${what} failed: ${message(e)}`);
	}
	doing.delete(key);
	await after?.();
	if (ok) ui.toast(`${done}.`);
	ui.update();
	return ok;
}

/** What's under way on scope, as the page's strip shows a new guest being made. */
export function workStrip(scope: string): Child {
	const now = doingIn(scope);
	if (!now.length) return null;
	return (
		<ui.box style={{ gap: 6 }}>
			{now.map((w) => (
				<ui.box key={w} style={{ flexDirection: "row", gap: 10, alignItems: "center", padding: "s4 s5", borderRadius: "card", backgroundColor: "accentSoft" }}>
					<ui.spinner />
					<ui.text style={{ flex: 1, minWidth: 0, ...line }}>{`${w}…`}</ui.text>
					<ui.text style={faint}>It goes on if you leave.</ui.text>
				</ui.box>
			))}
		</ui.box>
	);
}
