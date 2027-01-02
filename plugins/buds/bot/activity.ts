// Only explicitly opened crew conversations read a page. Keep short
// excerpts, never raw tool input/output, diffs or an entire thread.
import { call, on, ui, type Event, type Item, type PlanEntry, type TurnSummary } from "swarm";
import { botIdOf, crew, crewListeners } from "./crew";
import { clip } from "./text";
import { stepState, STATE_NAMES } from "./steps";

interface Entry {
	id: number;
	label: string;
	text: string;
	at: string;
	user?: boolean;
}
const inspected = ui.store(new Map<string, Entry[]>(), { shallow: true });
export const conversation = (thread: string) => inspected.get(thread);
interface Progress {
	branch?: string;
	dirty?: number;
	ahead?: number;
	behind?: number;
	failed?: string;
	failures?: number;
	step?: string;
	next?: string;
	last?: string;
	changes?: string;
	tool?: string;
	call?: string;
}
export const activity = ui.store(new Map<string, Progress>(), { shallow: true });
const MAX = 96;
function update(id: string, patch: Progress) {
	const value = { ...activity.get(id), ...patch };
	if (!activity.has(id) && activity.size >= MAX) activity.delete(activity.keys().next().value!);
	activity.set(id, value);
}
export function trackActivity() {
	// Live already includes branch counters. Avoid a git query and avoid
	// keeping the live frame itself (it can include file lists).
	on("live", ({ thread, live }) => {
		const bs = live.branchState;
		if (!bs?.Known || !botIdOf(thread)) return;
		const was = activity.get(thread);
		if (was && was.branch === bs.Branch && was.dirty === bs.Uncommitted && was.ahead === bs.Ahead && was.behind === bs.Behind) return;
		update(thread, { branch: bs.Branch, dirty: bs.Uncommitted, ahead: bs.Ahead, behind: bs.Behind });
	});

	crewListeners.push(() => {
		for (const thread of activity.keys()) if (!botIdOf(thread)) activity.delete(thread);
		for (const thread of inspected.keys()) {
			const b = botIdOf(thread);
			if (!b || !crew.get(b)?.some((m) => m.id === thread && !m.archived)) inspected.delete(thread);
		}
	});
}
function changeCount(t: Pick<TurnSummary, "files" | "added" | "deleted">) {
	return t.files ? t.files + (t.files === 1 ? " file" : " files") + "   +" + t.added + "  −" + t.deleted : "";
}
function plan(thread: string, entries: PlanEntry[]) {
	const now = entries.find((x) => x.Status === "in_progress"),
		next = entries.find((x) => x.Status === "pending");
	update(thread, { step: now ? clip(now.Content, 110) : undefined, next: next ? clip(next.Content, 110) : undefined });
}
function clean(text: string) {
	// Always bound the stored string, including on streaming updates.
	return text.length > 1800 ? text.slice(0, 1799) + "…" : text;
}
function entry(it: Item): Entry[] {
	const base = { id: it.id, at: it.time };
	if (it.turn?.files && !it.turn.reverted)
		return [
			{
				...base,
				label: changeCount(it.turn),
				text: (it.turn.changed ?? [])
					.slice(0, 4)
					.map((f) => clip(f.path, 90))
					.join("\n"),
			},
		];
	if (it.kind === "assistant" || (it.kind === "user" && !it.unsent && !it.own && !it.children?.length)) {
		return [
			{
				...base,
				label: it.kind === "assistant" ? "Crew" : it.from ? "From another thread" : "Message",
				user: it.kind === "user",
				text: clean(it.text ?? ""),
			},
		];
	}
	return [];
}
export async function inspectHistory(id: string) {
	if (!inspected.has(id) && inspected.size >= 8) inspected.delete(inspected.keys().next().value!);
	const before = inspected.get(id) ?? [];
	inspected.delete(id);
	inspected.set(id, before);
	const page = await call("Items", { thread: id, max: 36, lean: true });
	if (!inspected.has(id)) return;
	const rows = page.items.flatMap((it) => (it ? entry(it) : []));
	const live = inspected.get(id)!;
	// A stream update arriving during the request wins over its older page.
	for (const item of live)
		if (!before.includes(item)) {
			const pos = rows.findIndex((x) => x.id === item.id);
			if (pos < 0) rows.push(item);
			else rows[pos] = item;
		}
	inspected.set(id, rows.sort((a, b) => a.id - b.id).slice(-12));
}
export function observe(e: Event) {
	const id = e.thread;
	if (!id) return;
	if (e.type === "thread.deleted" || e.type === "thread.rewound" || e.type === "thread.parent") {
		inspected.delete(id);
		activity.delete(id);
		return;
	}
	const rows = inspected.get(id);
	if (!rows && !botIdOf(id)) return;
	if (e.type === "item.added") {
		const it = e.data.Item;
		if (!it) return;
		if (it.plan) plan(id, it.plan);
		if (it.tool) {
			const state = stepState("tool", { Kind: it.tool.Kind, Title: it.tool.Title });
			update(id, { call: it.tool.ID, tool: clip(it.tool.Title || STATE_NAMES[state ?? 2]!, 96) });
		}
		if (rows) {
			const more = entry(it);
			if (more.length) inspected.set(id, [...rows, ...more].slice(-12));
		}
	} else if (e.type === "tool.updated") {
		const tool = e.data.Call;
		if (tool.Status === "failed") {
			const was = activity.get(id);
			const failed = clip(tool.Title || tool.Kind, 90);
			if (failed) update(id, { failed, failures: was?.failed === failed ? (was.failures ?? 0) + 1 : 1 });
		}
		if (tool.Status === "completed" || tool.Status === "failed")
			update(id, {
				...(tool.ID === activity.get(id)?.call ? { tool: undefined, call: undefined } : {}),
				last: clip((tool.Status === "failed" ? "Failed · " : "") + (tool.Title || tool.Kind), 96),
			});
	} else if (e.type === "plan.updated") plan(id, e.data.Entries);
	else if (e.type === "turn.ended") {
		const turn = e.data.Summary?.turn;
		if (turn?.reason === "end_turn") update(id, { failed: undefined, failures: 0 });
		update(id, { tool: undefined, call: undefined, step: undefined, changes: turn ? changeCount(turn) : undefined });
		if (rows && e.data.Summary) inspected.set(id, [...rows.filter((x) => x.id !== e.data.Summary?.id), ...entry(e.data.Summary)].slice(-12));
	} else if (e.type === "turn.snapshotted") {
		const t = e.data;
		update(id, { changes: changeCount({ files: t.Files, added: t.Added, deleted: t.Deleted }) });
		if (rows && t.Files)
			inspected.set(
				id,
				[
					...rows.filter((x) => x.id !== t.ID),
					{
						id: t.ID,
						label: changeCount({ files: t.Files, added: t.Added, deleted: t.Deleted }),
						at: "",
						text: (t.Changed ?? [])
							.slice(0, 4)
							.map((f) => clip(f.path, 90))
							.join("\n"),
					},
				].slice(-12),
			);
	} else if (e.type === "turn.reverted") {
		update(id, { changes: undefined });
		if (rows)
			inspected.set(
				id,
				rows.filter((x) => x.id !== e.data.ID),
			);
	} else if (rows && (e.type === "item.text" || e.type === "item.edited" || e.type === "item.removed" || e.type === "item.unsent")) {
		const item = rows.find((x) => x.id === e.data.ID);
		if (!item) return;
		if (e.type === "item.removed" || e.type === "item.unsent")
			inspected.set(
				id,
				rows.filter((x) => x !== item),
			);
		else if (e.type === "item.edited" || item.text.length < 1800) {
			const text = clean((e.type === "item.edited" ? "" : item.text) + e.data.Text.slice(0, 1801));
			inspected.set(
				id,
				rows.map((x) => (x === item ? { ...x, text } : x)),
			);
		}
	}
}
