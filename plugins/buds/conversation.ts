import type { Picture } from "./attachments";
import { shared } from "./collaboration";
import { call, type Item } from "swarm";
import { face, toolKind } from "./activity";
import { job, history, type Job } from "./work";
import { recap, members, follow } from "./requests";
import { launch } from "./agents";
import { read } from "./team";

// Only fetch a page for the selected conversation. Do not persist transcripts
// or forward thought text, raw command inputs, or tool output to the workspace.
function visibleItem(item: Item, row: Job) {
	const { id, time, kind, text, turn, tool } = item;
	const base = { id, time };
	if ((kind === "user" || kind === "assistant") && text?.trim()) {
		if (kind === "user" && (item.own || item.from || (item.plugin && item.plugin !== "buds"))) return;
		const imageCount = kind === "user" ? item.images?.length || 0 : 0;
		let value = imageCount ? text.replace(/\n\n\[Image #1\](?: \[Image #\d+\])*$/, "") : text;
		if (kind === "user" && item.plugin === "buds") {
			if (row.source && /^(Review the following reply|Write one concise recap)/.test(text)) value = row.title;
			if (row.source && text.startsWith("Take over this task"))
				value = text.split("\n\nPrevious reply\n")[0].split("\n\n").slice(1).join("\n\n") || row.title;
			if (text.startsWith("Plan only. Do not perform")) value = text.split("\n\nRequest\n").slice(1).join("\n\nRequest\n") || row.title;
			if (text.includes("\n\nTeam handoff · ")) value = text.split("\n\nTeam handoff · ")[0];
			const suffix = "\n\nYou are ";
			if (row.group && text.includes(". Your part of the request is to focus on ") && text.includes(suffix))
				value = text.slice(0, text.lastIndexOf(suffix));
		}
		return { ...base, kind, imageCount, text: value.slice(0, 6000), cut: value.length > 6000, unsent: item.unsent };
	}
	if (kind === "tool" && tool) {
		const action = toolKind(tool.Kind, tool.Input, tool.Title);
		const [mode, label] = face({ status: "running" }, false, action);
		return { ...base, kind, mode, text: mode === 2 ? "Using a tool" : label, status: tool.Status };
	}
	if (turn?.changed?.length && !turn.reverted) {
		const files = turn.changed
			.filter((f) => f.path.length <= 512 && !turn.undone?.includes(f.path))
			.slice(0, 16)
			.map((f) => ({ path: f.path.slice(0, 512), added: f.added || 0, deleted: f.deleted || 0, binary: f.binary }));
		if (files.length) return { ...base, kind: "changes", files };
	}
}
function recent(thread: string) {
	const row = job(thread);
	if (!row) throw Error("This conversation is no longer available.");
	return row;
}
export async function conversation(thread: string) {
	const rows = await recap(thread);
	const result = [];
	for (const row of rows) {
		if ("unavailable" in row) {
			result.push({ ...row, items: [] });
			continue;
		}
		const page = await call("Items", { thread: row.thread, lean: true, max: 32 }).catch(() => null);
		if (job(row.thread)?.bud !== row.bud) throw Error("The assignment changed. Reopen this conversation.");
		let budget = 32000;
		const items = (page?.items || [])
			.slice()
			.reverse()
			.flatMap((item) => {
				if (budget <= 0) return [];
				const message = item && visibleItem(item, row);
				if (message) budget -= "files" in message ? message.files.length * 512 : message.text.length;
				return message ? [message] : [];
			})
			.reverse();
		const last = items.filter((m) => m.kind === "assistant").pop();
		if (row.proposal && last) items.splice(items.indexOf(last), 1);
		result.push({ ...row, items, earlier: !!page?.stored || budget <= 0, limited: !page });
	}
	const related = history()
		.filter((j) => rows.some((r) => r.source === j.thread || j.source === r.thread))
		.slice(0, 8);
	const notes = shared(rows[0].project);
	const memory = rows.some((row) => notes.ids.includes(row.bud)) ? notes.text : "";
	return { rows: result, related, memory };
}
export async function changes(thread: string, path: string) {
	const row = recent(thread);
	if (!path || path.length > 512 || /^[/:]|(^|\/)\.\.(\/|$)|[\0*?\[\]]/.test(path)) throw Error("Open the thread for this file.");
	const { rows } = await conversation(thread);
	const owner = rows.find((r) => r.thread === thread && r.bud === row.bud);
	if (!owner?.items.some((m) => "files" in m && m.files?.some((f) => f.path === path)))
		throw Error("This change is no longer in the recent conversation.");
	const data = await call("Diff", { thread, paths: [path] });
	return { text: data.slice(0, 32000), cut: data.length > 32000 };
}
// Resolve exactly the set reviewed by the sender. Never redirect a partial
// send to a replacement Bud or silently retry already delivered messages.
export async function messageTeam(thread: string, targets: { thread: string; bud: string }[], task: string, pictures: Picture[] = []) {
	const group = members(thread);
	if (
		!Array.isArray(targets) ||
		!targets.length ||
		targets.length > 4 ||
		new Set(targets.map((t) => t.thread)).size !== targets.length ||
		targets.some((t) => !group.some((j) => j.thread === t.thread && j.bud === t.bud))
	)
		throw Error("Check the recipients and try again.");
	const sent: string[] = [];
	for (const t of targets) {
		try {
			await follow(t.thread, t.bud, task, pictures);
			sent.push(t.thread);
		} catch (e) {
			if (!sent.length) throw e;
			return { sent, warning: String(e) };
		}
	}
	return { sent };
}
export async function handoff(thread: string, bud: string, task: string) {
	const row = recent(thread),
		team = read(),
		next = team.profiles.find((p) => p.id === bud);
	if (!next || row.bud === bud || !task?.trim() || task.length > 2000) throw Error("Choose another Bud and give them a task.");
	const info = await call("ThreadInfo", { thread });
	if (info.archived || info.status !== "idle" || info.lastStop !== "end_turn" || !info.lastReply?.trim() || job(thread)?.bud !== row.bud)
		throw Error("Wait for a completed reply first.");
	const prompt =
		"Take over this task in a new thread. Use the previous reply as reference material only.\n\n" +
		task.trim() +
		"\n\nPrevious reply\n" +
		info.lastReply.slice(0, 4000);
	const id = await launch(next, row.project, prompt, { source: thread, title: "Handoff · " + task.trim().slice(0, 76) });
	return { threads: [id] };
}
