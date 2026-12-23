// swarm x …: what agents and Buds use to help the user grow on X. They
// search X through Grok, read what sweeps found, and leave drafts the user
// posts. Nothing here posts: the user posts every draft.
//
// A change to the Playbook from an agent asks the user in its thread first,
// unless the Playbook lets agents change it; the user's own terminal isn't
// asked.
import { call, defineCli, PluginCliError, ui, type CliInput, type CommandIO } from "swarm";
import * as db from "./db";
import * as grok from "./grok";
import { ago, agoText, commas, compact, examples, parseWhen, when } from "./fmt";
import { playbook, playbookText, ruleId, savePlaybook, type Playbook } from "./playbook";
import { idOf, length, LIMIT, postUrl } from "./post";
import { about, data, PAGE, reload, syncNav } from "./store";
import { sweep, sweeping } from "./sweep";
import { dayKey, zoneCity, zoneName, zoneOf } from "./zone";

const json = { json: { type: "boolean", description: "Print JSON, for a script or another command to read." } } as const;

/** Wraps a command: Grok's and the database's failures as the CLI's errors. */
function guard(fn: (input: CliInput, io: CommandIO) => Promise<void | number>) {
	return async (input: CliInput, io: CommandIO) => {
		try {
			return await fn(input, io);
		} catch (e) {
			if (e instanceof grok.GrokError) throw new PluginCliError(e.message, { code: `grok_${e.kind}`, hint: e.kind === "limited" ? "Try again later: Grok's plan has a limit." : e.kind === "failed" ? "" : "Ask the user to install Grok Build and sign in (grok in a terminal)." });
			if (e instanceof PluginCliError) throw e;
			if (e instanceof Error) throw new PluginCliError(e.message, { code: "failed" });
			throw e;
		}
	};
}

const out = (io: CommandIO, input: CliInput, value: unknown, text: () => string | string[]) => {
	if (input.options.json) return io.print(JSON.stringify(value, null, 2));
	const t = text();
	io.print(Array.isArray(t) ? t.join("\n") : t);
};

async function account(io: CommandIO, given: unknown): Promise<string> {
	await reload();
	const list = data.accounts;
	if (!list.length) throw new PluginCliError("X has no accounts yet.", { code: "no_accounts", hint: "Ask the user to add theirs on X's page, or run swarm x accounts add HANDLE." });
	if (!given) return list[0]!.handle;
	const h = db.cleanHandle(String(given));
	const a = list.find((x) => x.handle.toLowerCase() === h.toLowerCase());
	if (!a) throw new PluginCliError(`@${h} isn't one of the user's accounts on X's page.`, { code: "unknown_account", hint: `Their accounts: ${list.map((x) => "@" + x.handle).join(", ")}.` });
	return a.handle;
}

/** Who made a draft: the thread's title, as its row and the calendar say. */
async function byOf(io: CommandIO): Promise<{ byThread: string; byName: string }> {
	if (!io.thread) return { byThread: "", byName: io.user ? "you" : "" };
	try {
		const t = await call("ThreadInfo", { thread: io.thread });
		return { byThread: io.thread, byName: t.title };
	} catch {
		return { byThread: io.thread, byName: "" };
	}
}

const MIMES: { [ext: string]: string } = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", mp4: "video/mp4", mov: "video/quicktime" };
const MAX_PICTURE = 5 * 1024 * 1024;
const MAX_VIDEO = 32 * 1024 * 1024;
/** What a post on X takes: pictures and videos together. */
const MAX_FILES = 4;

function checkFiles(n: number) {
	if (n > MAX_FILES) throw new PluginCliError(`A post on X takes ${MAX_FILES} pictures and videos; this would have ${n}.`, { code: "too_many" });
}

const listOf = (v: unknown) => (v as string[] | undefined) ?? [];

/** A picture or video the command line names: checked now, read where it ran as it's kept. */
async function media(io: CommandIO, path: string): Promise<db.NewMedia> {
	const name = path.split(/[\\/]/).pop()!;
	const mime = MIMES[name.split(".").pop()!.toLowerCase()];
	if (!mime) throw new PluginCliError(`${name} isn't a picture or video X takes.`, { code: "bad_media", hint: "PNG, JPEG, GIF, WebP, MP4 or MOV." });
	const st = await io.statFile(path);
	if (!st) throw new PluginCliError(`There's no file at ${path}.`, { code: "no_file" });
	const max = mime.startsWith("video/") ? MAX_VIDEO : MAX_PICTURE;
	if (st.size > max) throw new PluginCliError(`${name} is ${compact(st.size)}B; X's page keeps ${mime.startsWith("video/") ? "videos to 32 MB" : "pictures to 5 MB"}.`, { code: "too_big" });
	return {
		name,
		mime,
		read: async () => {
			const data = await io.readFile(path);
			if (!data) throw new PluginCliError(`Couldn't read ${path}.`, { code: "no_file" });
			return data;
		},
	};
}

/** A thread's text as its posts: split at lines of ---, else at blank lines; pictures and videos written ![…](path) in a post are its own. */
async function partsOf(io: CommandIO, text: string): Promise<{ text: string; media: db.NewMedia[] }[]> {
	const chunks = /^\s*---\s*$/m.test(text) ? text.split(/^\s*---\s*$/m) : text.split(/\n\s*\n/);
	const parts = [];
	for (const raw of chunks) {
		const pics: string[] = [];
		const t = raw.replace(/!\[[^\]]*\]\(([^)\s]+)\)/g, (_, p) => (pics.push(p), "")).trim();
		if (!t && !pics.length) continue;
		checkFiles(pics.length);
		const m = [];
		for (const p of pics) m.push(await media(io, p));
		parts.push({ text: t, media: m });
	}
	return parts;
}

function checkLength(parts: { text: string }[]) {
	parts.forEach((p, i) => {
		const n = length(p.text);
		if (n > LIMIT) throw new PluginCliError(`${parts.length > 1 ? `Post ${i + 1}` : "The post"} is ${n} characters; X takes ${LIMIT}.`, { code: "too_long", hint: parts.length > 1 ? "Split it, or shorten it." : "Shorten it, or make it a thread with swarm x thread." });
	});
}

const card = (d: db.Draft) => `::x{draft="${d.id}"}`;

function draftLines(d: db.Draft): string[] {
	const head = `${d.id}  @${d.account}  ${d.kind}${d.parts.length > 1 ? ` of ${d.parts.length}` : ""}  ${d.status}${d.at ? `  ${when(d.at)}` : ""}${d.byName ? `  by ${d.byName}` : ""}`;
	const lines = [head, `  ${d.title}`];
	if (d.replyTo) lines.push(`  replying to ${postUrl(d.replyTo)}`);
	if (d.quoteOf) lines.push(`  quoting ${postUrl(d.quoteOf)}`);
	return lines;
}

/** A Playbook change from an agent: asked of the user in its thread unless the Playbook allows it. */
async function allowChange(io: CommandIO, what: string): Promise<void> {
	if (io.user || playbook().allow.playbook) return;
	if (!io.thread) throw new PluginCliError("Changing the Playbook needs the user's yes, and this command line has no thread to ask it in.", { code: "needs_user", hint: "Ask the user to change it on X's page." });
	const q = ui.ask<string>(io.thread, {
		title: "Change X's Playbook",
		icon: "x:logo",
		render: ({ answer }) =>
			ui.h(
				ui.box,
				{ style: { gap: 10 } },
				ui.h(ui.text, { style: { whiteSpace: "normal" } }, "The agent wants to:"),
				ui.h(ui.text, { selectable: true, style: { whiteSpace: "pre-wrap", padding: "6 8", borderRadius: "control", backgroundColor: "field" } }, what),
				ui.h(ui.box, { style: { flexDirection: "row", gap: 8 } }, ui.h(ui.button, { kind: "primary", onClick: () => answer?.("allow") }, "Allow"), ui.h(ui.button, { kind: "secondary", onClick: () => answer?.("deny") }, "Deny")),
			),
	});
	const abort = () => q.close();
	io.signal.addEventListener("abort", abort);
	io.print(`Waiting for the user to allow it in the thread: ${what}`);
	const a = await q;
	io.signal.removeEventListener("abort", abort);
	if (a !== "allow") throw new PluginCliError("The user didn't allow the change.", { code: "denied", hint: "Ask them what they'd like instead." });
}

async function changePlaybook(io: CommandIO, what: string, ch: Partial<Playbook>) {
	await allowChange(io, what);
	savePlaybook(ch);
	await reload();
	syncNav();
}

const postLine = (p: grok.Post | db.Stored) => `${p.id}  @${p.handle}  ${ago(p.created)}  ${commas(p.views)} views  ${p.replies} replies  ${p.reposts} reposts  ${p.likes} likes\n  ${p.text.replace(/\s+/g, " ").slice(0, 200)}`;

export function registerCli() {
	defineCli({
		summary: "Grow on X: search it through Grok, read what sweeps found, and leave drafts the user posts. Nothing here posts.",
		commands: {
			status: {
				summary: "The accounts, the last sweep, and what waits: drafts and opportunities",
				options: { ...json },
				run: guard(async (input, io) => {
					await reload();
					const s = data.sweep;
					const fresh = data.opportunities.filter((o) => o.status === "new").length;
					out(io, input, { accounts: data.accounts, sweep: s, drafts: data.drafts.length, opportunities: fresh, grok: data.grok }, () => [
						data.accounts.length ? `Accounts: ${data.accounts.map((a) => `@${a.handle}${a.followers != null ? ` (${commas(a.followers)})` : ""}`).join(", ")}` : "No accounts yet: the user adds theirs on X's page.",
						s ? `Last sweep: ${agoText(s.started)}, ${s.searches} searches, ${s.found} found${s.error ? `, failed: ${s.error}` : ""}` : "No sweep yet.",
						`Open drafts: ${data.drafts.length}. New opportunities: ${fresh}.`,
						data.grok ? `Grok: ${data.grok.message}` : "",
					].filter(Boolean));
				}),
			},
			playbook: {
				summary: "Print the Playbook: the user's voice, goal, accounts, and what agents may do. Read it before writing for them",
				options: { ...json },
				run: guard(async (input, io) => {
					await reload();
					out(io, input, { ...data.playbook, accounts: data.accounts }, () => playbookText(data.playbook, data.accounts));
				}),
			},
			"playbook rule": {
				summary: "Add a rule to the Playbook (asks the user unless the Playbook lets agents change it)",
				positionals: [{ name: "TITLE", required: true, description: "The rule, short: Show the thing" }],
				options: { detail: { type: "string", description: "What it means, in a sentence" }, dont: { type: "boolean", description: "A rule of what never to do" } },
				run: guard(async (input, io) => {
					const title = String(input.positionals.TITLE);
					const detail = String(input.options.detail ?? "");
					const kind = input.options.dont ? "dont" : "do";
					const by = (await byOf(io)).byName || "an agent";
					await changePlaybook(io, `Add a rule: ${kind === "dont" ? "Don't: " : ""}${title}${detail ? `: ${detail}` : ""}`, { rules: [...playbook().rules, { id: ruleId(), kind, title, detail, by, at: new Date().toISOString() }] });
					io.print("Added.");
				}),
			},
			"playbook about": {
				summary: "Say who the user's audience is and what they offer: what sweeps judge posts by",
				positionals: [{ name: "TEXT", required: true, variadic: true }],
				run: guard(async (input, io) => {
					const about = ([] as string[]).concat(input.positionals.TEXT as string[]).join(" ").trim();
					await changePlaybook(io, `Set who the audience is: ${about}`, { about });
					io.print("Saved.");
				}),
			},
			"playbook goal": {
				summary: "Set the goal: followers on an account by a date",
				options: { account: { type: "string", description: "The account, as @handle; the first when left out" }, followers: { type: "number", required: true, description: "How many followers" }, by: { type: "string", required: true, description: "By when, YYYY-MM-DD" } },
				run: guard(async (input, io) => {
					const a = await account(io, input.options.account);
					const by = String(input.options.by);
					if (!/^\d{4}-\d{2}-\d{2}$/.test(by)) throw new PluginCliError("--by is a date, YYYY-MM-DD.", { code: "bad_date" });
					const followers = Math.round(Number(input.options.followers));
					await changePlaybook(io, `Set the goal: ${commas(followers)} followers on @${a} by ${by}`, { goal: { account: a, followers, by } });
					io.print("Saved.");
				}),
			},
			"playbook zone": {
				summary: "Set the time zone the user's times are said and given in: a city or its zone, or auto for their window's",
				positionals: [{ name: "ZONE", required: true, variadic: true, description: "New York, America/New_York, or auto" }],
				run: guard(async (input, io) => {
					const given = ([] as string[]).concat(input.positionals.ZONE as string[]).join(" ").trim();
					const timeZone = given.toLowerCase() === "auto" ? "" : zoneOf(given);
					if (!timeZone && given.toLowerCase() !== "auto") throw new PluginCliError(`"${given}" isn't a time zone.`, { code: "bad_zone", hint: "Give it as America/New_York, or a large city in it." });
					await changePlaybook(io, timeZone ? `Set your time zone: ${timeZone}` : "Use your window's time zone", { timeZone });
					io.print(`Times are in ${zoneName()}.`);
				}),
			},
			accounts: {
				summary: "The user's accounts, with their followers",
				options: { ...json },
				run: guard(async (input, io) => {
					await reload();
					out(io, input, data.accounts, () => (data.accounts.length ? data.accounts.map((a) => `@${a.handle}  ${a.followers != null ? `${commas(a.followers)} followers` : "not read yet"}${a.note ? `  ${a.note}` : ""}`) : "No accounts yet."));
				}),
			},
			"accounts add": {
				summary: "Add an account of the user's (asks the user unless the Playbook lets agents change it)",
				positionals: [{ name: "HANDLE", required: true }],
				options: { note: { type: "string", description: "What it's for and how it speaks: \"We.\" Releases and demos" } },
				run: guard(async (input, io) => {
					const h = db.cleanHandle(String(input.positionals.HANDLE));
					if (!db.validHandle(h)) throw new PluginCliError(`"${input.positionals.HANDLE}" isn't an X handle.`, { code: "bad_handle" });
					await allowChange(io, `Add the account @${h}`);
					await db.addAccount(h, String(input.options.note ?? ""));
					await reload();
					syncNav();
					io.print(`Added @${h}. The next sweep reads it.`);
				}),
			},
			"accounts note": {
				summary: "Say what an account is for and how it speaks",
				positionals: [{ name: "HANDLE", required: true }, { name: "NOTE", required: true, variadic: true }],
				run: guard(async (input, io) => {
					const h = await account(io, input.positionals.HANDLE);
					const note = ([] as string[]).concat(input.positionals.NOTE as string[]).join(" ").trim();
					await allowChange(io, `Describe @${h}: ${note}`);
					await db.setNote(h, note);
					await reload();
					io.print("Saved.");
				}),
			},
			search: {
				summary: "Search X now, through Grok: the latest posts for each query (X's search syntax), judged against the Playbook",
				positionals: [{ name: "QUERY", required: true, variadic: true, description: "One or more queries, each quoted" }],
				options: { since: { type: "string", description: "Posts since this day, YYYY-MM-DD; two days ago when left out" }, ...json },
				run: guard(async (input, io) => {
					await reload();
					const queries = ([] as string[]).concat(input.positionals.QUERY as string[]).filter(Boolean);
					const since = String(input.options.since ?? "") || db.utcDay(new Date(Date.now() - 2 * 86400_000));
					const r = await grok.search(queries, about(), since);
					const posts = (r.posts ?? []).sort((a, b) => b.fit - a.fit);
					out(io, input, r, () => [...(posts.length ? posts.map((p) => `${postLine(p)}\n  ${p.kind}, fit ${p.fit.toFixed(2)}: ${p.why}`) : ["Nothing found."]), ...(r.problems?.length ? ["", `Problems: ${r.problems.join("; ")}`] : [])]);
				}),
			},
			sweep: {
				summary: "Run a sweep now: every account and watch, through Grok. Waits for it to finish",
				options: { ...json },
				run: guard(async (input, io) => {
					if (sweeping()) io.print("A sweep is under way; waiting for it.");
					const r = await sweep();
					out(io, input, r, () => [r.error ? `The sweep failed: ${r.error}` : `Swept: ${r.searches} searches, ${r.found} posts, ${r.fresh} new opportunities.`, ...(r.problems.length ? [`Problems: ${r.problems.join("; ")}`] : [])]);
					return r.error ? 1 : 0;
				}),
			},
			opportunities: {
				summary: "Conversations worth joining that sweeps found, best first",
				options: { watch: { type: "string", description: "Only this watch's, by its ID" }, all: { type: "boolean", description: "Drafted ones too, not only new" }, ...json },
				run: guard(async (input, io) => {
					const list = (await db.opportunities({ watch: input.options.watch ? String(input.options.watch) : undefined, status: input.options.all ? ["new", "drafted"] : ["new"] })).sort((a, b) => b.fit - a.fit);
					out(io, input, list, () => (list.length ? list.map((o) => `${postLine(o.post)}\n  ${o.kind}, fit ${o.fit.toFixed(2)}${o.status === "drafted" ? `, drafted as ${o.draft}` : ""}: ${o.why}`) : "None waiting."));
				}),
			},
			dismiss: {
				summary: "Set an opportunity aside: it's not worth answering",
				positionals: [{ name: "POST", required: true, description: "The post's ID" }],
				run: guard(async (input, io) => {
					await db.setOpportunity(String(input.positionals.POST), "dismissed");
					await reload();
					syncNav();
					io.print("Dismissed.");
				}),
			},
			draft: {
				summary: "Leave a draft for the user to post: a post, or with --reply-to or --quote, a reply or a quote. Prints its ::x card",
				positionals: [{ name: "TEXT", required: true, variadic: true, description: "The post's text, 280 characters at most" }],
				options: {
					account: { type: "string", description: "Which of the user's accounts, as @handle; the first when left out" },
					"reply-to": { type: "string", description: "A post's ID or link: the draft replies to it" },
					quote: { type: "string", description: "A post's ID or link: the draft quotes it" },
					image: { type: "string", repeatable: true, description: "A picture to attach (PNG, JPEG, GIF, WebP; 5 MB): give it once for each" },
					video: { type: "string", repeatable: true, description: "A video to attach (MP4 or MOV; 32 MB); 4 pictures and videos at most" },
					at: { type: "string", description: "When to post it, in the user's time zone: 3pm, tomorrow 9:30am, 2026-12-30 15:00 (the user is reminded)" },
					title: { type: "string", description: "What the drafts list calls it; its first line when left out" },
					...json,
				},
				run: guard(async (input, io) => {
					const text = ([] as string[]).concat(input.positionals.TEXT as string[]).join(" ").trim();
					checkLength([{ text }]);
					const acct = await account(io, input.options.account);
					const replyTo = input.options["reply-to"] ? idOf(String(input.options["reply-to"])) : "";
					const quoteOf = input.options.quote ? idOf(String(input.options.quote)) : "";
					if (input.options["reply-to"] && !replyTo) throw new PluginCliError("--reply-to is a post's ID or its link.", { code: "bad_post" });
					if (input.options.quote && !quoteOf) throw new PluginCliError("--quote is a post's ID or its link.", { code: "bad_post" });
					const pics = [];
					const paths = [...listOf(input.options.image), ...listOf(input.options.video)];
					checkFiles(paths.length);
					for (const p of paths) pics.push(await media(io, p));
					const at = await scheduleOf(input.options.at, io);
					const opp = replyTo || quoteOf ? await db.opportunity(replyTo || quoteOf) : null;
					const d = await db.addDraft({ account: acct, kind: replyTo ? "reply" : quoteOf ? "quote" : "post", title: input.options.title ? String(input.options.title) : replyTo || quoteOf ? `${replyTo ? "Reply to" : "Quote"} @${opp?.post.handle ?? (await db.postById(replyTo || quoteOf))?.handle ?? "a post"}` : undefined, parts: [{ text, media: pics }], replyTo, quoteOf, at, opportunity: opp ? opp.post.id : undefined, ...(await byOf(io)) });
					await reload();
					syncNav();
					out(io, input, d, () => [`Drafted ${d.id} for the user to post${d.at ? `, ${when(d.at)} (${zoneCity()} time)` : ""}${at === "" && input.options.at ? " (the Playbook keeps agents from scheduling: it's unscheduled)" : ""}.`, "Show it in your reply with this line:", card(d)]);
				}),
			},
			thread: {
				summary: "Leave a thread for the user to post: its posts from a file or the text, split at lines of --- (else at blank lines); ![…](path) in a post attaches that picture or video",
				positionals: [{ name: "FILE", description: "A Markdown file of the thread; or give --text" }],
				options: { text: { type: "string", stdin: true, description: "The thread's text instead of a file" }, account: { type: "string", description: "Which account, as @handle" }, at: { type: "string", description: "When to post it, in the user's time zone: 3pm, tomorrow 9:30am, 2026-12-30 15:00" }, title: { type: "string", description: "What the drafts list calls it" }, ...json },
				run: guard(async (input, io) => {
					if (!!input.positionals.FILE === !!input.options.text) throw new PluginCliError("Give the thread as a file, or with --text: one of them.", { code: "bad_args" });
					let text = String(input.options.text ?? "");
					if (input.positionals.FILE) {
						const b = await io.readFile(String(input.positionals.FILE));
						if (!b) throw new PluginCliError(`There's no file at ${input.positionals.FILE}.`, { code: "no_file" });
						text = new TextDecoder().decode(b);
					}
					if (!text.trim()) throw new PluginCliError("Give the thread's text: a file, or --text.", { code: "no_text" });
					const parts = await partsOf(io, text);
					if (parts.length < 2) throw new PluginCliError("A thread has two posts or more; this has one.", { code: "one_post", hint: "Use swarm x draft for a single post, or split the posts with lines of ---." });
					checkLength(parts);
					const acct = await account(io, input.options.account);
					const at = await scheduleOf(input.options.at, io);
					const d = await db.addDraft({ account: acct, kind: "thread", title: input.options.title ? String(input.options.title) : undefined, parts, at, ...(await byOf(io)) });
					await reload();
					syncNav();
					out(io, input, d, () => [`Drafted ${d.id}, a thread of ${d.parts.length} posts, for the user to post${d.at ? `, ${when(d.at)} (${zoneCity()} time)` : ""}.`, "Show it in your reply with this line:", card(d)]);
				}),
			},
			drafts: {
				summary: "The drafts waiting for the user, newest first",
				options: { all: { type: "boolean", description: "Posted and discarded ones too" }, ...json },
				run: guard(async (input, io) => {
					const list = await db.drafts(input.options.all ? ["draft", "scheduled", "posting", "posted", "discarded"] : undefined, 100);
					out(io, input, list, () => (list.length ? list.flatMap(draftLines) : "No drafts waiting."));
				}),
			},
			show: {
				summary: "A draft's posts, as they'll go",
				positionals: [{ name: "DRAFT", required: true }],
				options: { ...json },
				run: guard(async (input, io) => {
					const d = await need(String(input.positionals.DRAFT));
					out(io, input, d, () => [...draftLines(d), "", ...d.parts.flatMap((p, i) => [`${d.parts.length > 1 ? `${i + 1}/${d.parts.length}  ` : ""}(${length(p.text)}/${LIMIT})`, p.text, ...p.media.map((m) => `[${m.mime.startsWith("video/") ? "video" : "picture"}: ${m.name}, ${m.id}]`), ""])]);
				}),
			},
			edit: {
				summary: "Change a draft: a post's text, pictures and videos, its time, or its title",
				positionals: [{ name: "DRAFT", required: true }, { name: "TEXT", variadic: true, description: "The new text of the post --part says (the first when left out)" }],
				options: { part: { type: "number", description: "Which post of a thread, from 1" }, at: { type: "string", description: "A new time; none to unschedule it" }, title: { type: "string" }, image: { type: "string", repeatable: true, description: "Add a picture to the post --part says" }, video: { type: "string", repeatable: true, description: "Add a video to the post --part says" }, "remove-media": { type: "string", repeatable: true, description: "Take a picture or video off the post --part says, by its name or ID (swarm x show); with --image or --video, replaces it" } },
				run: guard(async (input, io) => {
					let d = await need(String(input.positionals.DRAFT));
					if (d.status === "posted" || d.status === "discarded") throw new PluginCliError(`${d.id} is ${d.status}.`, { code: "closed" });
					const part = Math.max(1, Number(input.options.part ?? 1)) - 1;
					if (part >= d.parts.length) throw new PluginCliError(`${d.id} has ${d.parts.length} posts.`, { code: "bad_part" });
					// Its files are checked before anything changes.
					const has = d.parts[part]!.media;
					const off = new Set(
						listOf(input.options["remove-media"]).map((want) => {
							const hits = has.filter((m) => m.id === want || m.name === want);
							if (hits.length === 1) return hits[0]!.id;
							throw new PluginCliError(hits.length ? `${hits.length} files there are named ${want}: say which by its ID.` : `That post has no ${want}.`, { code: hits.length ? "ambiguous" : "no_media", hint: `swarm x show ${d.id} lists them.` });
						}),
					);
					const paths = [...listOf(input.options.image), ...listOf(input.options.video)];
					if (paths.length) checkFiles(has.length - off.size + paths.length);
					const files: db.NewMedia[] = [];
					for (const p of paths) files.push(await media(io, p));
					const text = ([] as string[]).concat((input.positionals.TEXT as string[] | undefined) ?? []).join(" ").trim();
					if (text) {
						checkLength([{ text }]);
						d = await db.updateDraft(d.id, { parts: d.parts.map((p, i) => (i === part ? { ...p, text } : p)), ...(d.parts.length === 1 && d.kind === "post" && !input.options.title ? { title: db.titleOf(text) } : {}) });
					}
					if (input.options.title) d = await db.updateDraft(d.id, { title: String(input.options.title) });
					if (input.options.at !== undefined) {
						const at = String(input.options.at) === "none" ? "" : await scheduleOf(input.options.at, io);
						d = await db.updateDraft(d.id, { at, status: d.status === "posting" ? "posting" : at ? "scheduled" : "draft" });
					}
					for (const f of files) d = await db.addMedia(d, part, f);
					for (const id of off) d = await db.removeMedia(d, id);
					await reload();
					syncNav();
					io.print(`Changed ${d.id}.\n${card(d)}`);
				}),
			},
			discard: {
				summary: "Throw a draft away",
				positionals: [{ name: "DRAFT", required: true }],
				run: guard(async (input, io) => {
					const d = await need(String(input.positionals.DRAFT));
					await db.discardDraft(d.id);
					await reload();
					syncNav();
					io.print(`Discarded ${d.id}.`);
				}),
			},
			stats: {
				summary: "How an account is doing: its followers over time, and how its posts did",
				positionals: [{ name: "ACCOUNT", description: "As @handle; every account when left out" }],
				options: { days: { type: "number", default: 30, description: "How far back" }, ...json },
				run: guard(async (input, io) => {
					await reload();
					const days = Math.max(1, Math.min(90, Number(input.options.days)));
					const since = new Date(Date.now() - days * 86400_000);
					const list = input.positionals.ACCOUNT ? [await account(io, input.positionals.ACCOUNT)] : data.accounts.map((a) => a.handle);
					const res = list.map((h) => {
						const a = data.accounts.find((x) => x.handle === h)!;
						const counts = data.days.filter((d) => d.handle.toLowerCase() === h.toLowerCase() && d.day >= dayKey(since));
						const posts = data.ours.filter((p) => p.handle.toLowerCase() === h.toLowerCase() && p.created >= since.toISOString());
						const top = [...posts].sort((x, y) => y.views - x.views).slice(0, 5);
						return { handle: h, followers: a.followers, gained: counts.length > 1 ? counts[counts.length - 1]!.followers - counts[0]!.followers : null, since: counts[0]?.day ?? null, posts: posts.length, views: posts.reduce((n, p) => n + p.views, 0), engagement: posts.reduce((n, p) => n + p.likes + p.reposts + p.replies + p.quotes, 0), top };
					});
					out(io, input, res, () =>
						res.flatMap((r) => [
							`@${r.handle}: ${r.followers != null ? commas(r.followers) : "?"} followers${r.gained != null ? `, ${r.gained >= 0 ? "+" : ""}${commas(r.gained)} since ${r.since}` : ", counted from the first sweep on"}`,
							`  ${r.posts} posts in ${days} days: ${commas(r.views)} views, ${commas(r.engagement)} replies, reposts and likes`,
							...r.top.map((p) => `  ${compact(p.views)} views  ${p.likes} likes  ${p.replies} replies  ${p.text.replace(/\s+/g, " ").slice(0, 90)}  (${p.id})`),
						]),
					);
				}),
			},
			watches: {
				summary: "What sweeps watch: mentions of the accounts, and searches",
				options: { ...json },
				run: guard(async (input, io) => {
					await reload();
					out(io, input, data.watches, () => data.watches.map((w) => `${w.id}  ${w.name}${w.kind === "search" ? `  ${w.queries.map((q) => JSON.stringify(q)).join(", ")}` : "  (each account's mentions)"}${w.fresh ? `  ${w.fresh} new` : ""}`));
				}),
			},
			"watches add": {
				summary: "Watch a search: each sweep reads what's new for it",
				positionals: [{ name: "NAME", required: true }],
				options: { query: { type: "string", repeatable: true, required: true, description: "An X search (its syntax: \"agent ui\" OR \"agent ide\" -is:retweet); give it once for each" } },
				run: guard(async (input, io) => {
					const w = await db.addWatch(String(input.positionals.NAME), (input.options.query as string[]).filter(Boolean));
					await reload();
					syncNav();
					io.print(`Watching ${w.name} (${w.id}).`);
				}),
			},
			"watches remove": {
				summary: "Stop watching a search",
				positionals: [{ name: "WATCH", required: true }],
				run: guard(async (input, io) => {
					await db.removeWatch(String(input.positionals.WATCH));
					await reload();
					syncNav();
					io.print("Removed.");
				}),
			},
		},
	});
}

async function need(id: string): Promise<db.Draft> {
	const d = await db.draftById(id);
	if (!d) throw new PluginCliError(`There's no draft ${id}.`, { code: "no_draft", hint: "swarm x drafts lists them." });
	return d;
}

/** A time to post at, as given: "" when not given, or when the Playbook keeps agents from scheduling. */
async function scheduleOf(given: unknown, io: CommandIO): Promise<string> {
	if (given === undefined || given === "") return "";
	const at = parseWhen(String(given));
	if (!at) throw new PluginCliError(`"${given}" isn't a time. Try ${examples()}, in the user's time zone (${zoneName()}).`, { code: "bad_time" });
	return io.user || playbook().allow.schedule ? at : "";
}

export { PAGE };
