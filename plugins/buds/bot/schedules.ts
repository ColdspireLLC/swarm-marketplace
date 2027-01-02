// What wakes a Bud on its own: a task told its thread on some days at a
// time, as the user (or the Bud itself, `swarm buds schedule add`) set
// it. Checked each minute by the plugin's schedule; a Bud mid-turn is told
// as its turn ends, as any message is.
import { call, storage, ui } from "swarm";
import { due, week, repeatDays, runsOn } from "../activity";
import { BotError, type Who } from "./bots";
import { bots, type Bot } from "./store";

function normalizeDays(input: string): string {
	const days = repeatDays(input);
	if (!days.length || days.some((d) => !week.includes(d))) throw new BotError("Choose Daily, Weekdays or comma-separated day names.");
	const sorted = week.filter((d) => days.includes(d));
	return sorted.length === 7 ? "Daily" : sorted.join(",") === week.slice(0, 5).join(",") ? "Weekdays" : sorted.join(",");
}

export interface Wake {
	id: string;
	bud: string;
	task: string;
	days: string;
	at: string;
	/** The day it last ran, as due() writes it. */
	last?: string;
	paused?: boolean;
}

const KEY = "wakes.v1";
export const WAKES_MAX = 48;
export const TASK_MAX = 2000;

export const wakes = ui.store({ list: [] as Wake[] });
export const wakeListeners: Array<() => void> = [];

function put(list: Wake[]) {
	wakes.list = list;
	storage.set(KEY, list);
	wakeListeners.forEach((f) => f());
}

export function loadWakes() {
	wakes.list = (storage.get<Wake[]>(KEY) ?? []).filter((w) => bots.has(w.bud));
}

export const wakesOf = (bud: string) => wakes.list.filter((w) => w.bud === bud);

function allowed(b: Bot, who: Who) {
	if (who.user || (!who.user && who.thread === b.thread)) return;
	throw new BotError(`Only ${b.name} itself or the user may change its schedule.`, "forbidden");
}

export function addWake(b: Bot, w: { task: string; days: string; at: string }, who: Who, editID?: string): Wake {
	allowed(b, who);
	const task = w.task.trim();
	if (!task) throw new BotError("Say what to do when it wakes: --task.", "missing");
	if (task.length > TASK_MAX) throw new BotError(`A task of ${TASK_MAX} characters at most.`);
	const days = normalizeDays(w.days);
	if (!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(w.at)) throw new BotError("A time as HH:MM, 24-hour: 09:00.");
	if (editID) {
		const current = wakes.list.find((x) => x.id === editID && x.bud === b.id);
		if (!current) throw new BotError("Schedule no longer exists.", "not_found");
		const updated = { ...current, task, days, at: w.at };
		put(wakes.list.map((x) => (x === current ? updated : x)));
		return updated;
	}
	if (wakes.list.length >= WAKES_MAX) throw new BotError(`There are ${WAKES_MAX} schedules already: remove one first.`, "limit");
	const wake: Wake = {
		id: Date.now().toString(36) + Math.floor(Math.random() * 1e4).toString(36),
		bud: b.id,
		task,
		days,
		at: w.at,
	};
	put([...wakes.list, wake]);
	return wake;
}

export function removeWake(id: string, who: Who) {
	const w = wakes.list.find((x) => x.id === id);
	if (!w) throw new BotError(`No schedule ${id}.`, "not_found");
	const b = bots.get(w.bud);
	if (b) allowed(b, who);
	put(wakes.list.filter((x) => x.id !== id));
}

export function pauseWake(id: string, paused: boolean) {
	put(wakes.list.map((w) => (w.id === id ? { ...w, paused } : w)));
}

export function forgetWakes(bud: string) {
	if (wakes.list.some((w) => w.bud === bud)) put(wakes.list.filter((w) => w.bud !== bud));
}

/** "Weekdays 09:00": a wake in a few words. */
export const when = (w: Wake) =>
	`${
		w.days === "Daily"
			? "Every day"
			: w.days === "Weekdays"
				? "Weekdays"
				: w.days.includes(",")
					? repeatDays(w.days)
							.map((d) => d.slice(0, 3))
							.join(", ")
					: w.days + "s"
	} at ${w.at}`;

/** The next time w runs, from now. */
export function nextRun(w: Wake, now = new Date()): Date {
	const [h, m] = w.at.split(":").map(Number);
	for (let i = 0; i < 8; i++) {
		const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + i, h, m);
		if (d <= now) continue;
		const day = d.getDay();
		if (runsOn(w.days, day)) return d;
	}
	return new Date(now.getTime() + 7 * 864e5);
}

/** The soonest a Bud wakes, if it has a schedule running. */
export function nextWake(bud: string): Date | null {
	const at = wakesOf(bud)
		.filter((w) => !w.paused)
		.map((w) => nextRun(w));
	return at.length ? new Date(Math.min(...at.map((d) => d.getTime()))) : null;
}

async function tick(now: Date) {
	const list = wakes.list;
	let moved = false;
	for (const w of list) {
		if (w.paused || !wakes.list.includes(w)) continue;
		const date = due(w, now);
		if (!date) continue;
		w.last = date;
		moved = true;
		const b = bots.get(w.bud);
		if (!b) continue;
		try {
			const info = await call("ThreadInfo", { thread: b.thread });
			if (info.archived) await call("Unarchive", { thread: b.thread });
			await call("Tell", { thread: b.thread, text: `[Buds: your schedule woke you (${when(w).toLowerCase()}).]\n\n${w.task}` });
		} catch (e) {
			console.error(`Buds: couldn't wake ${b.name}: ${e instanceof Error ? e.message : e}`);
		}
	}
	if (moved) put([...wakes.list]);
}

/** Looks each minute, at its start: a timer of the plugin's own, so it keeps the plugin's clock (and a test's). */
function every() {
	const now = Date.now();
	setTimeout(
		() => {
			void tick(new Date()).finally(every);
		},
		60_000 - (now % 60_000) + 50,
	);
}

export function startWakes() {
	loadWakes();
	every();
}
