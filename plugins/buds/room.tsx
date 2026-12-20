import { openMemory } from "./manage";
import { documentView } from "./document";
import { paperclip, strip, type Picture } from "./attachments";
import { ui, type Child } from "swarm";
import { conversation, changes, handoff, messageTeam } from "./conversation";
import { post, stopWork, synthesize, follow } from "./requests";
import { connections, receipts } from "./delivery";
import { summarize, assignmentOrder, isVerification } from "./digest";
import { history, markReviewed, review } from "./work";
import { type Team } from "./team";
import { enhancedUI, portraitMark, avatar } from "./avatar";
import { go, sendButton, panel, page, prepare, sid, options, started, session, run, label, leadOf } from "./workspace";

type Result = Awaited<ReturnType<typeof conversation>>;
type Row = Result["rows"][number];
type Available = Extract<Row, { complete: boolean }>;
function available(r: Row): r is Available {
	return "complete" in r;
}
function open(id: string) {
	return {
		id,
		data: undefined as Result | undefined,
		loading: false,
		dirty: true,
		error: "",
		expand: false,
		details: undefined as boolean | undefined,
		diff: undefined as { thread: string; path: string; text: string; cut: boolean } | undefined,
		draft: undefined as { value: string; version: number; thread: string; editing: boolean; change: string } | undefined,
		transfer: "",
		recipient: "",
		focus: "",
		combine: "",
		choosingCombine: false,
		target: "",
		roster: "",
		text: "",
		sent: 0,
		pictures: [] as Picture[],
		checks: new Map<string, boolean>(),
		sources: "",
		full: "",
	};
}
type Room = ReturnType<typeof open>;
// The conversation a window shows, and what was typed in the few it left,
// by id: each window's own, so one open on a desktop isn't on the phone,
// nor what's typed there.
const here = ui.store(
	{
		current: undefined as Room | undefined,
		drafts: new Map<string, { text: string; target: string; roster: string; pictures: Picture[] }>(),
	},
	{ window: true, shallow: true },
);
// The conversations the windows show, the last few, for the events that
// change them: every window's, as events come for none.
const showing = new Set<Room>(),
	due = new Set<Room>();
let pulse = 0;
export function leave() {
	const current = here.current,
		drafts = here.drafts;
	if (!current) return;
	showing.delete(current);
	if (current.text || current.pictures.length) {
		if (drafts.size >= 8) drafts.delete(drafts.keys().next().value!);
		drafts.set(current.id, { text: current.text, target: current.target, roster: current.roster, pictures: current.pictures });
	}
	here.current = undefined;
}
// Whether an event of thread (none: the jobs changed) changes what s shows.
function touches(s: Room, thread?: string) {
	if (thread && !s.data?.rows.some((r) => r.thread === thread) && thread !== s.id) return false;
	if (!thread && s.data) {
		const jobs = history().filter((j) => (j.group || j.thread) === s.id);
		if (
			jobs.length === s.data.rows.length &&
			jobs.every((j) =>
				s.data?.rows.some(
					(r) => r.thread === j.thread && j.updated === r.updated && j.stage === r.stage && j.reviewed === r.reviewed && j.bud === r.bud,
				),
			)
		)
			return false;
	}
	return true;
}
// Events only invalidate the conversations shown. Read their bounded pages
// from a visible render, coalescing bursts and discarding obsolete results.
export function invalidate(thread?: string) {
	for (const s of showing) if (touches(s, thread)) due.add(s);
	if (pulse || !due.size) return;
	pulse = setTimeout(() => {
		pulse = 0;
		for (const s of due) s.dirty = true;
		due.clear();
		ui.update();
	}, 350);
}
async function load(s: Room) {
	s.loading = true;
	s.dirty = false;
	try {
		const data = await conversation(s.id);
		const previous = s.data?.rows.filter(available);
		const members = data.rows.filter(available);
		const key = (rows: Available[]) =>
			rows
				.map((r) => r.thread + "/" + r.bud)
				.sort()
				.join(",");
		if ((s.text || s.pictures.length) && s.roster && s.roster !== key(members)) s.target = "changed";
		s.roster = key(members);
		s.data = data;
		s.error = "";
		const lead = members.find((r) => r.thread === r.leadThread);
		if (
			!s.text &&
			!s.pictures.length &&
			((lead && !previous?.some((r) => r.thread === lead.thread)) || (s.target !== "all" && !members.some((r) => r.thread === s.target)))
		)
			s.target = (lead || members[0])?.thread || "";
	} catch (e) {
		s.error = String(e);
	} finally {
		s.loading = false;
		if (showing.has(s)) ui.update();
	}
}

export function registerChanges() {
	ui.overlay({
		id: "changes",
		title: "Changes since thread start",
		width: 480,
		radius: 20,
		onClose: () => {
			if (here.current) here.current.diff = undefined;
		},
		render: () => {
			const diff = here.current?.diff;
			return diff ? (
				<ui.column gap="s3" style={{ minHeight: 0, padding: 8, paddingTop: 14, gap: 20, overflowY: "auto" }}>
					<ui.text tone="muted" selectable>
						{diff.path}
					</ui.text>
					<ui.markdown>{"```diff\n" + diff.text.replace(/```/g, "` ` `") + "\n```"}</ui.markdown>
					{diff.cut ? <ui.text tone="muted">Open the thread for the full diff.</ui.text> : null}
					<ui.button
						kind="secondary"
						style={{ width: "100%", height: 36 }}
						onClick={() => {
							ui.hideOverlay("changes");
							ui.openThread(diff.thread);
						}}
					>
						Open thread
					</ui.button>
				</ui.column>
			) : null;
		},
	});
}
export function roomHead(id: string, compact: boolean, title: string) {
	const s = here.current?.id === id ? here.current : undefined;
	const rows = s?.data?.rows || [],
		people = rows.filter(available),
		running = people.some((r) => r.running),
		completed = people.filter((r) => r.complete),
		first = rows[0];
	const project = session.projects.find((p) => p.id === first?.project);
	const showDetails = s?.details ?? !compact;
	const summary = rows.length ? summarize(rows) : undefined;
	const canReview = summary?.ready && completed.length === rows.length;
	const stage =
		summary?.bucket === "Needs you" || people.length !== rows.length
			? "Needs you"
			: canReview
				? summary.reviewed
					? "Reviewed"
					: "Needs review"
				: running
					? first.stage === "Recap ready"
						? "Working"
						: first.stage || "Working"
					: summary?.bucket === "Done"
						? "Finished"
						: summary?.detail || "";
	const status = stage === "Needs you" ? "amber" : running ? "accent" : stage === "Finished" || stage === "Reviewed" ? "green" : "amber";
	return (
		<ui.row align="center" gap="s2" grow={1} style={{ minWidth: 0, paddingLeft: compact ? 0 : s?.draft ? 18 : 22, paddingRight: 14 }}>
			{!compact ? (
				<>
					{s?.draft ? (
						<ui.box style={{ transform: "rotate(180deg)" }}>
							<ui.iconButton
								icon="arrow-right"
								label="Conversation"
								onClick={() => {
									s.draft = undefined;
									ui.update();
								}}
							/>
						</ui.box>
					) : null}
					<ui.row gap="s2" align="center" style={{ media: [{ maxWidth: 830, style: { display: "none" } }] }}>
						<ui.icon icon="folder" tone="muted" />
						<ui.text tone="muted" maxLines={1} style={{ maxWidth: 145 }}>
							{project?.name || "Buds"}
						</ui.text>
						<ui.icon icon="chevron-right" tone="muted" size="sm" />
					</ui.row>
					<ui.text weight={600} maxLines={1} style={{ flex: 1, minWidth: 0, fontSize: 16 }}>
						{s?.draft ? "Review draft" : title}
					</ui.text>
				</>
			) : null}
			{s?.draft ? (
				compact ? (
					<ui.button
						kind="ghost"
						onClick={() => {
							s.draft = undefined;
						}}
					>
						Conversation
					</ui.button>
				) : (
					<ui.text tone="muted" size="small">
						Only you can approve
					</ui.text>
				)
			) : s && first ? (
				<>
					{!compact ? (
						<ui.row
							align="center"
							gap="s2"
							style={{
								padding: 5,
								paddingLeft: 8,
								paddingRight: 8,
								borderRadius: 6,
								backgroundColor: status === "accent" ? "accentSoft" : status === "green" ? "greenSoft" : "transparent",
								media: [{ maxWidth: 495, style: { display: "none" } }],
							}}
						>
							<ui.box style={{ width: 7, height: 7, borderRadius: "full", backgroundColor: status }} />
							<ui.text size="small" tone={status}>
								{stage}
							</ui.text>
						</ui.row>
					) : null}
					<ui.menu label="" icon="more" kind="ghost" tooltip="Conversation options">
						{canReview ? (
							<ui.item
								label={summary.reviewed ? "Reopen review" : "Mark reviewed"}
								icon="check"
								onClick={() =>
									run(async () => {
										markReviewed(id, !summary.reviewed, rows);
										s.dirty = true;
										ui.update();
									})
								}
							/>
						) : null}
						<ui.item
							label={s.expand ? "Collapse activity" : "Show activity"}
							onClick={() => {
								s.expand = !s.expand;
							}}
						/>
						<ui.item
							label="Refresh conversation"
							icon="refresh"
							onClick={() => {
								s.dirty = true;
							}}
						/>
						<ui.item label="New request" icon="compose" onClick={() => go("new", "New request")} />
					</ui.menu>
					<ui.iconButton
						icon="sidebar-right"
						label="Team details"
						onClick={() => {
							s.details = !showDetails;
						}}
						style={{ media: [{ maxWidth: 780, style: { display: "none" } }] }}
					/>
					<ui.iconButton
						icon="sidebar-right"
						label="Show team details"
						onClick={() => {
							s.details = !s.details;
						}}
						style={{ display: "none", media: [{ maxWidth: 780, style: { display: "flex" } }] }}
					/>
				</>
			) : null}
		</ui.row>
	);
}

function prose(s: Room, key: string, text: string, compact: boolean) {
	let fence = "";
	const lines = text.split("\n"),
		tasks = lines.map((line) => {
			const edge = line.match(/^\s*(```+|~~~+)/);
			if (edge && (!fence || edge[1].startsWith(fence))) fence = fence ? "" : edge[1];
			return fence ? null : line.match(/^\s*[-*] \[([xX ])\] (.*)/);
		});
	const total = tasks.filter(Boolean).length;
	const links = [...new Set(text.match(/https?:\/\/[^\s)<>\]]+/g) || [])].slice(0, 12);
	const content: Child[] = [];
	if (total && total <= 48) {
		let count = 0,
			part: string[] = [];
		const flush = () => {
			const markdown = part.join("\n").trim();
			if (markdown)
				content.push(
					<ui.box style={{ paddingTop: 6, paddingBottom: 6 }}>
						<ui.markdown style={{ fontSize: 15, lineHeight: 1.55 }}>{markdown}</ui.markdown>
					</ui.box>,
				);
			part = [];
		};
		for (const [i, line] of lines.entries()) {
			const match = tasks[i];
			if (!match) {
				part.push(line);
				continue;
			}
			flush();
			const k = key + "/" + i + "/" + line.slice(0, 64);
			const checked = s.checks.get(k) ?? match[1] !== " ";
			if (checked) count++;
			content.push(
				<ui.checkbox
					key={k}
					style={{ minHeight: 22, textDecoration: checked ? "line-through" : "none" }}
					tooltip="Only in this window"
					checked={checked}
					label={match[2]}
					onChange={(v) => {
						if (s.checks.size >= 256) s.checks.delete(s.checks.keys().next().value!);
						s.checks.set(k, v);
					}}
				/>,
			);
		}
		flush();
		content.unshift(
			<ui.row align="center" gap="s3">
				<ui.box style={{ width: 110, borderRadius: 3, height: 5, overflow: "hidden", backgroundColor: "border" }}>
					<ui.box
						style={{ width: `${(100 * count) / total}%`, height: 5, backgroundColor: "accent", transition: { duration: 160, size: true } }}
					/>
				</ui.box>
				<ui.text tone="muted">{count + " of " + total + " tasks complete"}</ui.text>
			</ui.row>,
		);
	} else if (!/[#*_~\[\]`<>]|^\s*(?:[-+>]|\d+[.)])\s|https?:/m.test(text))
		content.push(
			<ui.text selectable style={{ fontSize: compact ? 14 : 15, lineHeight: 1.5 }}>
				{text}
			</ui.text>,
		);
	else content.push(<ui.markdown>{text}</ui.markdown>);
	if (links.length) {
		const expanded = s.sources === key;
		content.push(
			<ui.column gap="s2" align="start">
				<ui.pressable
					label={links.length === 1 ? "1 source" : links.length + " sources"}
					onClick={() => {
						s.sources = expanded ? "" : key;
					}}
					style={{ flexDirection: "row", gap: 4, alignItems: "center", padding: 4 }}
				>
					<ui.icon tone="accent" size="sm" icon={expanded ? "chevron-down" : "chevron-right"} />
					<ui.text size="small" tone="accent">
						{links.length === 1 ? "1 source" : links.length + " sources"}
					</ui.text>
				</ui.pressable>
				{expanded ? (
					<>
						{links.map((href) => (
							<ui.link key={href} href={href} label={href.slice(0, 90)} />
						))}
						<ui.button kind="ghost" size="sm" icon="copy" onClick={() => ui.copy(links.join("\n"))}>
							Copy links
						</ui.button>
					</>
				) : null}
			</ui.column>,
		);
	}
	return content;
}
function draftAction(label: string, icon: import("swarm").IconName, action: () => unknown, disabled = false) {
	return (
		<ui.pressable
			label={label}
			onClick={action}
			disabled={disabled}
			style={{
				flexDirection: "row",
				alignItems: "center",
				justifyContent: "center",
				paddingLeft: 12,
				paddingRight: 12,
				height: 32,
				gap: 8,
				backgroundColor: "accent",
				borderRadius: "button",
				opacity: disabled ? 0.4 : 1,
				hover: { opacity: 0.9 },
			}}
		>
			<ui.text weight={550} style={{ color: "accentText", fontSize: 13 }}>
				{label}
			</ui.text>
			<ui.icon icon={icon} style={{ color: "accentText" }} />
		</ui.pressable>
	);
}
function clockTime(timestamp: string) {
	const d = new Date(timestamp);
	if (!Number.isFinite(d.getTime())) return timestamp.slice(11, 16);
	const h = d.getHours();
	return (h % 12 || 12) + ":" + String(d.getMinutes()).padStart(2, "0") + (h >= 12 ? " PM" : " AM");
}
function draftView(s: Room, t: Team, rows: Row[], compact: boolean) {
	const d = s.draft!,
		owner = rows.find((r) => r.thread === d.thread),
		author = t.profiles.find((p) => p.id === owner?.bud),
		name = author?.name || "Former teammate";
	const { channel } = connections(),
		receipt = receipts().find((r) => r.thread === d.thread && r.updated === d.version && r.channel === channel);
	const stale = !owner || !available(owner) || owner.updated !== d.version;
	const pending = rows.some((r) => !available(r) || !r.complete || (r.stage && r.stage !== "Recap ready"));
	const submit = () =>
		run(async () => {
			const result = await post(d.thread, d.version, d.value, channel);
			if ("error" in result && result.error) throw Error(result.error);
			if (result.sent) ui.toast("Posted to " + channel);
		});
	const revise = () =>
		run(async () => {
			const text = "Revise your draft. " + d.change + "\n\nDraft\n" + d.value;
			if (!owner || stale || text.length > 6000) throw Error("Reopen the current draft and keep the revision under 6,000 characters.");
			if (await ui.confirm({ title: "Request changes from " + name + "?", text, action: "Send" })) {
				await follow(d.thread, owner.bud, text);
				s.draft = undefined;
				s.dirty = true;
			}
		});
	const checks = rows.filter((r) => r !== owner && r.thread !== r.leadThread).sort(assignmentOrder);
	const reviews = checks.filter(available).filter((r) => r.complete && r.reply && isVerification(r));
	const verification = reviews.find((r) => r.title.startsWith("Verify · ")) || reviews[0];
	const verifier = verification && t.profiles.find((q) => q.id === verification.bud);
	const narrow = [{ maxWidth: 815, style: { width: "100%" as const, flex: "none" as const, overflowY: "visible" as const } }];
	const disabled = stale || session.pending || !d.change.trim();
	return (
		<ui.box
			style={{
				flex: 1,
				alignItems: "stretch",
				minHeight: 0,
				flexDirection: compact ? "column" : "row",
				overflowY: compact ? "auto" : "hidden",
				media: [{ maxWidth: 815, style: { flexDirection: "column", overflowY: "auto" } }],
			}}
		>
			<ui.column
				align="center"
				style={{
					flex: compact ? undefined : 1,
					minWidth: 0,
					minHeight: 0,
					padding: compact ? 14 : 30,
					overflowY: compact ? "visible" : "auto",
					media: narrow,
				}}
			>
				<ui.column style={{ maxWidth: 664, width: "100%", gap: 22 }}>
					<ui.row align="center" wrap gap="s2">
						{author ? avatar(author, 36, 0, false) : null}
						<ui.text weight={600}>{name}</ui.text>
						<ui.text tone="muted" size="small">
							{owner
								? "Drafted at " +
									clockTime(owner.items.filter((m) => m.kind === "assistant").at(-1)?.time || new Date(owner.updated).toISOString())
								: "Draft"}
						</ui.text>
						<ui.spacer />
						<ui.iconButton icon="copy" label="Copy draft" onClick={() => ui.copy(d.value)} />
						<ui.iconButton icon="download" label="Save Markdown" onClick={() => ui.saveFile("draft.md", d.value)} />
						{!receipt ? (
							<ui.button
								kind="secondary"
								icon={d.editing ? "eye" : "pencil"}
								onClick={() => {
									d.editing = !d.editing;
								}}
							>
								{d.editing ? "Preview" : "Edit draft"}
							</ui.button>
						) : null}
					</ui.row>
					{d.editing ? (
						<ui.field
							multiline
							value={d.value}
							placeholder="Draft"
							style={{ height: compact ? 238 : 396 }}
							onChange={(v) => {
								d.value = v;
							}}
						/>
					) : (
						documentView(d.value, owner?.requestTitle || owner?.title || "Draft")
					)}
					{stale ? <ui.text tone="amber">The thread changed. Copy your edits before reopening the latest draft.</ui.text> : null}
				</ui.column>
			</ui.column>
			{!compact ? <ui.box style={{ width: 1, backgroundColor: "edge", media: [{ maxWidth: 815, style: { display: "none" } }] }} /> : null}
			<ui.column style={{ width: compact ? "100%" : 316, padding: 22, paddingTop: 26, gap: 14, minHeight: 0, media: narrow }}>
				<ui.column style={{ gap: 20, flex: compact ? undefined : 1, overflowY: compact ? "visible" : "auto", minHeight: 0, media: narrow }}>
					<ui.text style={{ fontSize: 15 }} weight={600}>
						Destination
					</ui.text>
					<ui.column gap="s1">
						<ui.text weight={550}>{channel || "Clipboard"}</ui.text>
						<ui.text tone="muted" size="small">
							{channel ? "Slack" : "Copy or save this draft to share it."}
						</ui.text>
					</ui.column>
					<ui.divider />
					<ui.text style={{ fontSize: 15 }} weight={600}>
						Before sharing
					</ui.text>
					{(checks.length ? checks : rows).map((r) => (
						<ui.pressable
							key={r.thread}
							label={"Open " + (r.focus || r.title)}
							onClick={() => ui.openThread(r.thread)}
							style={{ flexDirection: "row", alignItems: "center", gap: 10 }}
						>
							<ui.icon icon={available(r) && r.complete ? "check-circle" : "clock"} tone={available(r) && r.complete ? "green" : "muted"} />
							<ui.text grow={1} maxLines={2}>
								{r.focus || r.title}
							</ui.text>
							<ui.text size="small" tone="muted">
								{available(r) ? (r.complete ? "Done" : r.label) : "Unavailable"}
							</ui.text>
						</ui.pressable>
					))}
					{verification && verifier ? (
						<ui.column gap="s3" style={{ padding: 16, gap: 12, backgroundColor: "hover", borderRadius: 12, alignItems: "start" }}>
							<ui.row gap="s2" align="center">
								{avatar(verifier, 34, 0, false)}
								<ui.text weight={600}>{verifier.name + " · " + verifier.role}</ui.text>
							</ui.row>
							<ui.text maxLines={6} style={{ fontSize: 14, lineHeight: 1.5 }}>
								{verification.reply}
							</ui.text>
							<ui.link label="See verification" onClick={() => ui.openThread(verification.thread)} />
						</ui.column>
					) : null}
				</ui.column>
				<ui.divider />
				{receipt ? (
					<ui.text>{receipt.status + " · " + channel}</ui.text>
				) : (
					<>
						{pending ? <ui.text tone="muted">Wait for all checks to finish before posting.</ui.text> : null}
						{channel
							? draftAction(
									"Approve and post",
									"arrow-right",
									submit,
									!!pending || stale || session.pending || d.editing || !d.value.trim(),
								)
							: draftAction("Copy to clipboard", "copy", () => ui.copy(d.value))}
						<ui.field
							placeholder="What should change?"
							value={d.change}
							onChange={(v) => {
								d.change = v;
							}}
							onSubmit={(v) => {
								d.change = v;
								if (v.trim()) return revise();
							}}
						/>
						<ui.button kind="secondary" disabled={disabled} onClick={revise}>
							Request changes
						</ui.button>
					</>
				)}
			</ui.column>
		</ui.box>
	);
}
export function room(id: string, t: Team, compact: boolean): Child {
	if (here.current?.id !== id) {
		leave();
		here.current = Object.assign(open(id), here.drafts.get(id));
		here.drafts.delete(id);
	}
	const s = here.current!;
	// Shown, the latest last: what events change, they mark to read again.
	showing.delete(s);
	showing.add(s);
	if (showing.size > 8) showing.delete(showing.values().next().value!);
	if (s.dirty && !s.loading) void load(s);
	if (s.error)
		return page(
			<>
				<ui.text>{s.error}</ui.text>
				<ui.button
					onClick={() => {
						s.dirty = true;
					}}
				>
					Retry
				</ui.button>
			</>,
		);
	if (!s.data)
		return (
			<ui.column align="center" padding="s6">
				<ui.spinner />
			</ui.column>
		);
	const { rows, memory, related } = s.data,
		people = rows.filter(available),
		first = rows[0];
	const find = (r: Row) => t.profiles.find((p) => p.id === r.bud);
	const name = (r: Row) => find(r)?.name || "Unavailable";
	const running = people.some((r) => r.running),
		completed = people.filter((r) => r.complete),
		lead = people.find((r) => r.leadThread === r.thread) || people.find((r) => find(r)?.role === "Team lead");
	if (s.draft) return draftView(s, t, rows, compact);
	function send() {
		if (!s.text.trim() || session.pending || s.target === "changed" || !people.length) return;
		const targets = people.filter((r) => s.target === "all" || s.target === r.thread).map(({ bud, thread }) => ({ bud, thread }));
		const text = s.text,
			pictures = s.pictures;
		return run(async () => {
			const result = await messageTeam(id, targets, text, pictures);
			if (s.pictures === pictures) s.pictures = [];
			const held = here.drafts.get(id),
				current = here.current;
			if (held?.pictures === pictures) {
				held.pictures = [];
				if (held.text === text) here.drafts.delete(id);
			}
			// A fast send may finish before the window ever renders the nonempty
			// draft. Replace the field on acknowledgement so its local text clears
			// even then. Preserve anything newly typed while delivery was pending.
			if (current && current !== s && current.id === s.id && current.pictures === pictures) {
				current.pictures = [];
				if (current.text === text) {
					current.text = "";
					current.sent++;
				}
				current.dirty = true;
			}
			if (s.text === text) {
				s.text = "";
				s.sent++;
			}
			if (result.warning)
				ui.toast("Sent to " + result.sent.map((thread) => name(rows.find((r) => r.thread === thread)!)).join(", ") + ". " + result.warning);
			s.dirty = true;
		});
	}
	const stop = (thread: string, all = false) =>
		run(async () => {
			if (
				await ui.confirm({
					title: all ? "Stop this request?" : "Stop this thread?",
					text: "Remaining automatic handoffs will also stop.",
					action: "Stop",
					danger: true,
				})
			) {
				await stopWork(thread, all);
				s.dirty = true;
			}
		});
	const events = people.flatMap((r) => r.items.map((m) => ({ r, m }))).sort((a, b) => a.m.time.localeCompare(b.m.time));
	const files = new Map<string, Child>();
	const posts: Child[] = [];
	const latest = new Map(people.map((r) => [r, r.items.filter((i) => i.kind === "assistant").at(-1)]));
	const reviewDraft = (r: Available) => {
		s.draft = { thread: r.thread, version: r.updated, value: r.reply, editing: false, change: "" };
		ui.update();
	};
	// A verification assignment can mention the draft without authoring it.
	const candidates = people.filter((r) => r.complete && r.reply && !r.proposal && r.thread !== r.leadThread && !isVerification(r));
	const feature =
		candidates.find((r) => /\b(write|writing|writer|author|copywriter|compose)\b|^draft\b/i.test(r.focus || "")) ||
		candidates.find((r) => people.length > 1 && /writing|writer|author/i.test(String(find(r)?.role))) ||
		candidates.find((r) => /release notes|draft|announcement|blog post|newsletter/i.test(r.requestTitle || r.title));
	const card = (r: Available) =>
		documentView(
			r.reply,
			r.requestTitle || r.title,
			<>
				<ui.icon icon="file-text" tone="muted" />
				<ui.text grow={1} maxLines={1} tone="muted" size="small">
					{"Draft by " + name(r)}
				</ui.text>
				{draftAction("Review draft", "arrow-right", () => reviewDraft(r))}
			</>,
			compact,
		);
	const collapse = lead && lead.leadThread === lead.thread && completed.length === rows.length && !s.expand;
	const foldedDraft =
		feature && collapse && feature !== lead && feature.items.filter((m) => m.kind === "user").length <= 1 ? feature : undefined;

	for (const r of people) {
		if (!r.source || !r.title.startsWith("Handoff · ")) continue;
		const prior = related.find((j) => j.thread === r.source),
			next = find(r),
			previous = t.profiles.find((p) => p.id === prior?.bud);
		if (!prior || !previous || !next) continue;
		posts.push(
			<ui.pressable
				key={r.thread}
				label={"Open handoff from " + previous.name}
				onClick={() => go("room/" + (prior.group || prior.thread), label(prior))}
				style={{ borderRadius: "panel", padding: 8, backgroundColor: "hover" }}
			>
				<ui.row align="center" gap="s2" wrap>
					{avatar(previous, 48, 3, false)}
					<ui.icon icon="arrow-right" tone="muted" />
					{avatar(next, 48, r.running ? 1 : 0, r.running, -1)}
					<ui.text weight={550}>{previous.name + " handed this to " + next.name}</ui.text>
					<ui.spacer />
					<ui.icon icon="chevron-right" tone="muted" />
				</ui.row>
			</ui.pressable>,
		);
	}
	const seen = new Map<string, string>();
	let folded = 0,
		foldAt = 0;
	for (const { r, m } of events) {
		if (m.kind === "user" && "text" in m) {
			if (seen.has(m.text) && seen.get(m.text) !== r.thread) continue;
			seen.set(m.text, r.thread);
			posts.push(
				<ui.row justify="end">
					<ui.box
						style={{
							maxWidth: compact ? "90%" : "80%",
							borderRadius: 17,
							backgroundColor: "accentSoft",
							padding: 14,
							paddingTop: 10,
							paddingBottom: 10,
						}}
					>
						{"imageCount" in m && m.imageCount ? (
							<ui.row align="center" gap="s1">
								<ui.icon icon="paperclip" />
								<ui.text tone="muted" size="small">
									{m.imageCount === 1 ? "1 image" : m.imageCount + " images"}
								</ui.text>
							</ui.row>
						) : null}
						<ui.text style={{ fontSize: compact ? 14 : 15, lineHeight: 1.5 }} selectable>
							{m.text}
						</ui.text>
					</ui.box>
				</ui.row>,
			);
		} else if (m.kind === "assistant" && "text" in m) {
			const p = find(r);
			const last = latest.get(r) === m;
			const doc = last && feature === r && r.items.filter((x) => x.kind === "user").length <= 1 && !m.text.match(/^\s*[-*] \[[xX ]\] /m);
			const key = r.thread + "-" + m.id;
			const brief = last && r === lead && foldedDraft && m.text.length > 340;
			if (collapse && r !== lead && r.items.filter((x) => x.kind === "user").length <= 1) {
				if (!folded) foldAt = posts.length;
				folded++;
				continue;
			}
			posts.push(
				<ui.row align="start" style={{ gap: compact ? 9 : 12 }}>
					{p ? avatar(p, 34, 0, false) : null}
					<ui.column gap="s3" style={{ minWidth: 0, flex: 1 }}>
						<ui.row align="center" style={{ gap: 10 }}>
							<ui.text weight={600} style={{ fontSize: 15 }}>
								{name(r)}
							</ui.text>
							<ui.text tone="muted" size="small">
								{clockTime(m.time)}
							</ui.text>
						</ui.row>
						{doc ? (
							card(r)
						) : brief && s.full !== key ? (
							<ui.text maxLines={4} selectable>
								{m.text.slice(0, 340)}
							</ui.text>
						) : (
							prose(s, key, m.text, compact)
						)}
						{brief || doc ? (
							<ui.button
								kind="ghost"
								size="sm"
								onClick={() => {
									s.full = s.full === key ? "" : key;
								}}
							>
								{s.full === key ? "Show less" : "Show full reply"}
							</ui.button>
						) : null}
						{doc && s.full === key ? prose(s, key, m.text, compact) : null}
						{last && r === lead && foldedDraft ? (
							<ui.box style={{ paddingTop: compact ? 8 : 14, marginLeft: compact ? -43 : 0 }}>{card(foldedDraft)}</ui.box>
						) : null}
						{last || !collapse ? (
							<ui.row gap="s2" align="center" wrap style={{ marginLeft: compact && last && r === lead && foldedDraft ? -43 : 0 }}>
								<ui.iconButton icon="copy" label="Copy reply" onClick={() => ui.copy(m.text)} />
								<ui.iconButton
									icon="undo"
									label="Reply"
									onClick={() => {
										s.target = r.thread;
									}}
								/>
								{r.complete && r.reply && last ? (
									<>
										{!doc && !(r === lead && foldedDraft) ? (
											<ui.iconButton icon="file-text" label="Review draft" onClick={() => reviewDraft(r)} />
										) : null}
										{t.profiles.length > 1 ? (
											<ui.iconButton
												icon="fork"
												label="Hand off"
												onClick={() => {
													s.transfer = r.thread;
													s.recipient = sid(t.profiles.find((p) => p.id !== r.bud)!);
													s.focus = "";
												}}
											/>
										) : null}
										{p?.partner ? (
											<ui.button
												kind="ghost"
												size="sm"
												onClick={() =>
													run(async () => {
														if (
															await ui.confirm({
																title: "Start partner review?",
																text: "Send an excerpt to the partner’s provider in a separate thread.",
																action: "Start review",
															})
														)
															started({ threads: [await review(r.thread, String(p.partner))] });
													})
												}
											>
												Partner review
											</ui.button>
										) : null}
									</>
								) : null}
								<ui.menu icon="more" kind="ghost" label="" tooltip="Reply options">
									<ui.item label="Open thread" icon="external" onClick={() => ui.openThread(r.thread)} />
									{r === lead && foldedDraft ? <ui.item label="Review recap" icon="file-text" onClick={() => reviewDraft(r)} /> : null}
								</ui.menu>
							</ui.row>
						) : null}
					</ui.column>
				</ui.row>,
			);
		} else if ("files" in m) {
			for (const f of m.files) {
				const key = r.thread + "/" + f.path;
				const open = () =>
					run(async () => {
						const diff = await changes(r.thread, f.path);
						if (here.current !== s) return;
						s.diff = { path: f.path, thread: r.thread, ...diff };
						ui.showOverlay("changes");
					});
				if (files.size < 32 || files.has(key))
					files.set(
						key,
						<ui.pressable
							label={"Review " + f.path}
							key={key}
							tooltip={name(r) + " · " + f.path}
							onClick={open}
							style={{ width: "100%", padding: 6, borderRadius: "button", hover: { backgroundColor: "hover" } }}
						>
							<ui.row align="center" gap="s2" style={{ width: "100%" }}>
								<ui.icon icon="code" tone="muted" />
								<ui.text grow={1} maxLines={1}>
									{f.path.split("/").at(-1)}
								</ui.text>
								<ui.text size="small" tone="green">
									{"+" + f.added}
								</ui.text>
								<ui.text size="small" tone="red">
									{"−" + f.deleted}
								</ui.text>
							</ui.row>
						</ui.pressable>,
					);
			}
		} else if ("text" in m && s.expand)
			posts.push(
				<ui.text size="small" tone="muted">
					{name(r) + " · " + m.text}
				</ui.text>,
			);
	}
	const captain = lead || people.find((q) => q.thread === q.group) || people[0];
	const peers = people.filter((q) => q !== captain).sort(assignmentOrder);
	if (folded)
		posts.splice(
			foldAt,
			0,
			<ui.row align="center" gap="s1" style={{ paddingLeft: 44 }}>
				<ui.pressable
					label={rows.length - 1 + " work threads completed"}
					onClick={() => {
						s.expand = true;
					}}
					style={{ flexDirection: "row", alignItems: "center", gap: 6, paddingRight: 6 }}
				>
					<ui.icon icon="chevron-right" tone="muted" size="sm" />
					<ui.text tone="muted" style={{ fontSize: 13 }}>
						{rows.length - 1 + " work threads completed"}
					</ui.text>
				</ui.pressable>
				{peers.map((r) => (find(r) ? avatar(find(r)!, 21, 0, false) : null))}
			</ui.row>,
		);
	for (const r of people.slice().sort(assignmentOrder)) {
		const p = find(r),
			plan = r.proposal;
		if (plan)
			posts.push(
				<ui.column key={"proposal-" + r.thread} style={{ ...panel, gap: 14 }}>
					<ui.text weight={600} style={{ fontSize: 16 }}>
						{name(r) + "’s proposed team"}
					</ui.text>
					{plan.tasks.map((task) => {
						const person = t.profiles.find((q) => sid(q) === task.id);
						return person ? (
							<ui.row key={task.id} align="center" gap="s3">
								{avatar(person, 38, 0, false)}
								<ui.column style={{ flex: 1, minWidth: 0, gap: 3 }}>
									<ui.text weight={550}>{person.name}</ui.text>
									<ui.text tone="muted" maxLines={3}>
										{task.focus}
									</ui.text>
								</ui.column>
							</ui.row>
						) : null;
					})}
					<ui.divider />
					<ui.row align="center" gap="s2" wrap>
						<ui.text tone="muted" size="small" grow={1}>
							You can change the team and tasks before starting.
						</ui.text>
						<ui.button
							kind="primary"
							onClick={() =>
								prepare(
									t,
									plan.tasks.map((q) => q.id),
									plan.task,
									{ focus: plan.tasks.map((q) => q.focus), project: r.project, proposal: r },
								)
							}
						>
							Review assignments
						</ui.button>
					</ui.row>
				</ui.column>,
			);
		if (r.running && p)
			posts.push(
				<ui.row key={"working-" + r.thread} align="center" gap="s3" wrap>
					{avatar(p, 37, r.mode || 2)}
					<ui.column gap="s1">
						<ui.row align="center" gap="s2">
							<ui.text weight={600} style={{ fontSize: 15 }}>
								{p.name}
							</ui.text>
							<ui.text tone="muted" size="small">
								{clockTime(new Date(r.updated).toISOString())}
							</ui.text>
						</ui.row>
						<ui.row align="center" gap="s2">
							<ui.text tone={r.mode === 6 ? "amber" : "accent"}>{r.label || "Working"}</ui.text>
							{r.mode !== 6 ? <ui.spinner /> : null}
						</ui.row>
					</ui.column>
					{r.mode === 6 ? (
						<ui.button onClick={() => ui.openThread(r.thread)}>
							{r.label === "Waiting for approval" ? "Review in thread" : "Respond in thread"}
						</ui.button>
					) : null}
				</ui.row>,
			);
	}
	const recipient = people.find((r) => r.thread === s.target),
		recipientProfile = recipient && find(recipient);
	const source = rows.find((r) => r.thread === s.transfer);
	const showDetails = s.details ?? !compact;
	const combine = s.combine || (t.profiles.length ? sid(leadOf(t)) : "");
	const ordered = lead?.leadThread && peers.length ? [...peers, ...rows.filter((q) => !available(q))] : rows.slice().sort(assignmentOrder);
	const listFiles = files.size ? (
		<ui.column gap="s2">
			<ui.text weight={600}>Changed files</ui.text>
			{[...files.values()]}
		</ui.column>
	) : null;
	const replying = people.filter((r) => find(r));
	const token = /(?:^|\s)@([^@\s]*)$/u.exec(s.text);
	const suggestions = token
		? replying.filter((r) => name(r).toLowerCase().startsWith(token[1].toLowerCase()) && name(r).toLowerCase() !== token[1].toLowerCase())
		: [];
	const mention = (r: Available) => {
		s.text = (token ? s.text.slice(0, s.text.lastIndexOf("@")) : s.text + (s.text && !/\s$/.test(s.text) ? " " : "")) + "@" + name(r) + " ";
		s.sent++;
	};

	const details = (
		<ui.column
			gap="s4"
			style={{
				width: compact ? "100%" : 316,
				padding: 24,
				paddingTop: 20,
				gap: 15,
				backgroundColor: "raised",
				media: [{ maxWidth: 780, style: s.details === true ? { width: "100%" } : { display: "none" } }],
				overflowY: "auto",
				minHeight: 0,
			}}
		>
			{captain && find(captain) ? (
				<>
					<ui.row align="center">
						<ui.text weight={600} style={{ fontSize: 15 }}>
							Team
						</ui.text>
						<ui.spacer />
						<ui.iconButton
							icon="refresh"
							label="Refresh team"
							onClick={() => {
								s.dirty = true;
							}}
						/>
					</ui.row>
					<ui.column
						align="center"
						style={{ backgroundColor: "hover", borderRadius: 13, paddingTop: 14, paddingBottom: 19, marginBottom: 7, overflow: "hidden" }}
					>
						<ui.image
							src="team-grid.svg"
							alt=""
							style={{ position: "absolute", top: 0, left: 0, width: "100%", height: "100%", pointerEvents: "none" }}
						/>
						<ui.pressable label={"Open " + name(captain) + " thread"} onClick={() => ui.openThread(captain.thread)}>
							{avatar(find(captain)!, 64, captain.running ? captain.mode : 0, captain.running)}
						</ui.pressable>
						<ui.text weight={550} size="small" maxLines={1}>
							{name(captain)}
						</ui.text>
						{peers.length ? <ui.box style={{ width: 1, height: 18, backgroundColor: "borderStrong" }} /> : null}
						{peers.length > 1 ? (
							<ui.box style={{ height: 1, width: `${100 - 100 / peers.length}%`, backgroundColor: "borderStrong" }} />
						) : null}
						<ui.row style={{ width: "100%" }}>
							{peers.map((q) => (
								<ui.column key={q.thread} align="center" style={{ flex: 1, minWidth: 0 }}>
									<ui.box style={{ width: 1, height: 18, backgroundColor: "borderStrong" }} />
									{find(q) ? (
										<ui.pressable label={"Open " + name(q) + " thread"} onClick={() => ui.openThread(q.thread)}>
											{avatar(find(q)!, 43, q.running ? q.mode : 0, q.running)}
										</ui.pressable>
									) : null}
									<ui.text maxLines={1} size="small">
										{name(q)}
									</ui.text>
								</ui.column>
							))}
						</ui.row>
					</ui.column>
					<ui.divider />
				</>
			) : null}
			<ui.row align="center" style={{ marginTop: captain ? 8 : 0 }}>
				<ui.text weight={600} style={{ fontSize: 15 }}>
					Work threads
				</ui.text>
				<ui.spacer />
				<ui.text tone="muted" size="small">
					{ordered.filter((r) => available(r) && r.complete).length + " of " + ordered.length + " done"}
				</ui.text>
			</ui.row>
			{ordered.map((r) => {
				const done = available(r) && r.complete;
				return (
					<ui.row key={r.thread} gap="s1" align="center">
						<ui.pressable
							label={"Open " + name(r)}
							onClick={() => ui.openThread(r.thread)}
							style={{ flex: 1, minWidth: 0, borderRadius: "button", padding: 4, hover: { backgroundColor: "hover" } }}
						>
							<ui.row gap="s3" align="center" style={{ width: "100%" }}>
								<ui.icon
									icon={done ? "check-circle" : r.mode === 6 || !available(r) ? "alert-circle" : "clock"}
									tone={done ? "green" : r.mode === 6 ? "amber" : "muted"}
								/>
								<ui.column style={{ flex: 1, minWidth: 0, gap: 4 }}>
									<ui.text maxLines={2} weight={550}>
										{r.focus || name(r)}
									</ui.text>
									<ui.text maxLines={2} size="small" tone="muted">
										{!available(r) ? "Unavailable" : done ? name(r) : name(r) + " · " + r.label}
									</ui.text>
									{!done && r.progress ? (
										<ui.text size="small" tone="muted">
											{r.progress}
										</ui.text>
									) : null}
								</ui.column>
								<ui.icon icon="chevron-right" tone="muted" size="sm" />
							</ui.row>
						</ui.pressable>
						{available(r) && r.running && r.group ? (
							<ui.iconButton label={"Stop thread for " + name(r)} icon="stop" onClick={() => stop(r.thread)} />
						) : null}
					</ui.row>
				);
			})}
			<ui.divider />
			<ui.pressable
				label="Project team memory"
				onClick={() => {
					openMemory(first.project, () => {
						s.dirty = true;
					});
				}}
				style={{
					flexDirection: "row",
					alignItems: "center",
					marginTop: 4,
					gap: 8,
					padding: 4,
					borderRadius: "button",
					hover: { backgroundColor: "hover" },
				}}
			>
				<ui.icon icon="brain" tone="muted" />
				<ui.text weight={600} style={{ fontSize: 15 }}>
					Team memory
				</ui.text>
				<ui.spacer />
				<ui.icon icon="chevron-right" tone="muted" size="sm" />
			</ui.pressable>
			{memory ? (
				<ui.text tone="muted" maxLines={5} style={{ fontSize: 14, lineHeight: 1.5, marginTop: -7 }}>
					{memory}
				</ui.text>
			) : null}
			{listFiles ? (
				<>
					<ui.divider />
					{listFiles}
				</>
			) : null}
			{running && first.group ? (
				<ui.button kind="danger" style={{ width: "100%", height: 36 }} onClick={() => stop(id, true)}>
					Stop all
				</ui.button>
			) : null}
			{rows.length > 1 && completed.length === rows.length && !["Working", "Verifying", "Summarizing"].includes(first.stage || "") ? (
				<>
					<ui.pressable
						label="Combine replies"
						onClick={() => {
							s.choosingCombine = !s.choosingCombine;
						}}
						style={{
							flexDirection: "row",
							alignItems: "center",
							gap: 9,
							padding: 4,
							borderRadius: "button",
							hover: { backgroundColor: "hover" },
						}}
					>
						<ui.icon icon="merge" tone="accent" />
						<ui.text tone="accent" style={{ fontSize: 14 }}>
							Combine replies
						</ui.text>
					</ui.pressable>
					{s.choosingCombine ? (
						<>
							<ui.select
								label="Combine with"
								value={combine}
								options={options(t.profiles)}
								onChange={(v) => {
									s.combine = v;
								}}
							/>
							<ui.button
								kind="secondary"
								onClick={() =>
									run(async () => {
										if (
											await ui.confirm({
												title: "Combine replies?",
												text:
													"Send reply excerpts to " +
													(t.profiles.find((p) => p.id === combine)?.name || "the selected Bud") +
													"’s provider in a new thread.",
												action: "Combine",
											})
										)
											started({ threads: [await synthesize(id, combine)] });
									})
								}
							>
								Start recap
							</ui.button>
						</>
					) : null}
				</>
			) : null}
			{related.map((j) => (
				<ui.button key={j.thread} kind="ghost" onClick={() => go("room/" + (j.group || j.thread), label(j))}>
					{label(j)}
				</ui.button>
			))}
		</ui.column>
	);
	return (
		<ui.column key={id} trackPointer={enhancedUI || undefined} style={{ flex: 1, minHeight: 0 }}>
			<ui.row align="stretch" style={{ flex: 1, minHeight: 0 }}>
				{compact && showDetails ? null : (
					<ui.column
						style={{
							flex: 1,
							minWidth: 0,
							minHeight: 0,
							media: s.details === true ? [{ maxWidth: 780, style: { display: "none" } }] : undefined,
						}}
					>
						<ui.column
							style={{
								flex: 1,
								overflowY: "auto",
								padding: compact ? 16 : 20,
								paddingTop: compact ? 16 : 26,
								minHeight: 0,
								alignItems: "center",
							}}
						>
							<ui.column style={{ width: "100%", maxWidth: 704, gap: compact ? 16 : 24 }}>
								{rows.some((r) => !available(r) || r.earlier || r.limited) ? (
									<ui.text tone="muted">Showing recent work. Open the original threads for full history.</ui.text>
								) : null}
								{posts}
								{!showDetails ? listFiles : null}
								{source ? (
									<ui.column style={panel}>
										<ui.select
											label="Hand off to"
											options={options(t.profiles.filter((p) => p.id !== source.bud))}
											value={s.recipient}
											onChange={(v) => {
												s.recipient = v;
											}}
										/>
										<ui.field
											placeholder="Handoff instructions"
											value={s.focus}
											onChange={(v) => {
												s.focus = v;
											}}
										/>
										<ui.text tone="muted">A new thread will receive these instructions and an excerpt of the reply.</ui.text>
										<ui.row gap="s2">
											<ui.button
												onClick={() => {
													s.transfer = "";
												}}
											>
												Cancel
											</ui.button>
											<ui.button
												kind="primary"
												onClick={() => run(async () => started(await handoff(source.thread, s.recipient, s.focus)))}
											>
												Start handoff
											</ui.button>
										</ui.row>
									</ui.column>
								) : null}
							</ui.column>
						</ui.column>
						<ui.column style={{ padding: 16, paddingTop: 6, alignItems: "center" }}>
							<ui.column
								style={{
									...panel,
									width: "100%",
									maxWidth: 708,
									padding: 13,
									paddingLeft: 17,
									gap: 7,
									borderRadius: 19,
									boxShadow: "0 4px 16px #00000009",
								}}
							>
								{strip(s.pictures, session.pending ? undefined : (i) => (s.pictures = s.pictures.filter((_, n) => i !== n)))}
								<ui.field
									key={id + "-" + s.sent}
									autoFocus={s.sent > 0}
									placeholder="Ask a follow-up…"
									keys={suggestions.length ? ["Enter", "Tab"] : ["Enter"]}
									onKeyDown={() => (suggestions.length ? mention(suggestions[0]) : send())}
									onSubmit={(v) => {
										s.text = v;
										return suggestions.length ? mention(suggestions[0]) : send();
									}}
									value={s.text}
									multiline
									style={{ minHeight: 38, fontSize: 15, maxHeight: 160, boxShadow: "none", borderWidth: 0, backgroundColor: "transparent" }}
									onChange={(v) => {
										s.text = v;
									}}
								/>
								{suggestions.length ? (
									<ui.row gap="s2" wrap>
										{suggestions.map((r) => (
											<ui.button key={r.thread} size="sm" kind="soft" onClick={() => mention(r)}>
												{"@" + name(r)}
											</ui.button>
										))}
									</ui.row>
								) : null}
								<ui.row align="center" gap="s1">
									<ui.row
										align="center"
										style={{ backgroundColor: "hover", paddingLeft: 8, paddingRight: 4, borderRadius: 18, maxWidth: "55%" }}
									>
										{recipientProfile ? avatar(recipientProfile, 32, 0, false) : null}
										<ui.select
											label="Recipient"
											style={{ fontSize: 14, fontWeight: 600 }}
											value={s.target}
											options={[
												...people.map((r) => ({ value: r.thread, label: name(r) })),
												...(people.length > 1 ? [{ value: "all", label: "Everyone" }] : []),
											]}
											onChange={(v) => {
												s.target = v;
											}}
										/>
									</ui.row>
									<ui.menu icon="at" label="" kind="ghost" tooltip="Mention a teammate">
										{replying.map((r) => (
											<ui.item key={r.thread} label={name(r)} mark={portraitMark(find(r)!)} onClick={() => mention(r)} />
										))}
									</ui.menu>
									{paperclip(s, session.pending)}
									<ui.spacer />
									{sendButton("Send", send, !s.text.trim() || session.pending || s.target === "changed")}
								</ui.row>
								{s.target === "changed" ? (
									<ui.text tone="amber">The team changed. Choose a recipient.</ui.text>
								) : s.text.includes("@") && people.length > 1 ? (
									<ui.text size="small" tone="muted">
										{s.target === "all"
											? "Sending to everyone."
											: "Sending only to " + (recipientProfile?.name || "the selected recipient") + ". Mentions stay in the message."}
									</ui.text>
								) : null}
							</ui.column>
						</ui.column>
					</ui.column>
				)}
				{showDetails ? (
					<>
						{!compact ? (
							<ui.box style={{ width: 1, backgroundColor: "edge", media: [{ maxWidth: 780, style: { display: "none" } }] }} />
						) : null}
						{details}
					</>
				) : null}
			</ui.row>
		</ui.column>
	);
}
