import { ui, type Child } from "swarm";
import { conversation, changes, handoff, messageTeam } from "./conversation";
import { post, stopWork, synthesize, follow } from "./requests";
import { connections, receipts } from "./delivery";
import { history, review } from "./work";
import { type Team } from "./team";
import { enhancedUI, avatar } from "./avatar";
import { go, sendButton, heading, panel, page, prepare, sid, options, started, session, run, label, leadOf } from "./workspace";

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
		diff: undefined as { path: string; text: string; cut: boolean } | undefined,
		draft: undefined as { value: string; version: number; thread: string; editing: boolean; change: string } | undefined,
		transfer: "",
		recipient: "",
		focus: "",
		combine: "",
		target: "",
		text: "",
		sent: 0,
		checks: new Map<string, boolean>(),
	};
}
type Room = ReturnType<typeof open>;
let current: Room | undefined,
	pulse = 0;
const drafts = new Map<string, { text: string; target: string }>();
export function leave() {
	if (current?.text) {
		if (drafts.size >= 8) drafts.delete(drafts.keys().next().value!);
		drafts.set(current.id, { text: current.text, target: current.target });
	}
	current = undefined;
}
// Events only invalidate the selected conversation. Read its bounded pages
// from a visible render, coalescing bursts and discarding obsolete results.
export function invalidate(thread?: string) {
	if (!current || pulse) return;
	if (thread && !current.data?.rows.some((r) => r.thread === thread) && thread !== current.id) return;
	if (!thread && current.data) {
		const jobs = history().filter((j) => (j.group || j.thread) === current?.id);
		if (
			jobs.length === current.data.rows.length &&
			jobs.every((j) =>
				current?.data?.rows.some((r) => r.thread === j.thread && j.updated === r.updated && j.stage === r.stage && j.bud === r.bud),
			)
		)
			return;
	}
	pulse = setTimeout(() => {
		pulse = 0;
		if (current) {
			current.dirty = true;
			ui.update();
		}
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
		if (previous && s.text && key(members) !== key(previous)) s.target = "changed";
		s.data = data;
		s.error = "";
		const lead = members.find((r) => r.thread === r.leadThread);
		if (
			!s.text &&
			((lead && !previous?.some((r) => r.thread === lead.thread)) || (s.target !== "all" && !members.some((r) => r.thread === s.target)))
		)
			s.target = (lead || members[0])?.thread || "";
	} catch (e) {
		s.error = String(e);
	} finally {
		s.loading = false;
		if (s === current) ui.update();
	}
}
function prose(s: Room, key: string, text: string) {
	const lines = text.split("\n"),
		tasks = lines.filter((l) => /^\s*[-*] \[[xX ]\] /.test(l));
	const links = [...new Set(text.match(/https?:\/\/[^\s)<>\]]+/g) || [])].slice(0, 12);
	const content: Child[] = [];
	if (tasks.length && tasks.length <= 48 && !text.includes("```")) {
		let count = 0,
			part: string[] = [];
		const flush = () => {
			if (part.length) content.push(<ui.markdown>{part.join("\n")}</ui.markdown>);
			part = [];
		};
		for (const [i, line] of lines.entries()) {
			const match = line.match(/^\s*[-*] \[([xX ])\] (.*)/);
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
		content.unshift(<ui.meter label="Tasks" amount={count / tasks.length} text={count + " of " + tasks.length + " complete"} />);
	} else content.push(<ui.markdown>{text}</ui.markdown>);
	if (links.length)
		content.push(
			<ui.row gap="s2" wrap align="center">
				<ui.text tone="muted" size="small">
					{links.length === 1 ? "1 source" : links.length + " sources"}
				</ui.text>
				<ui.button kind="ghost" size="sm" icon="copy" onClick={() => ui.copy(links.join("\n"))}>
					Copy links
				</ui.button>
			</ui.row>,
		);
	return content;
}
function draftView(s: Room, t: Team, rows: Row[]) {
	const d = s.draft!,
		owner = rows.find((r) => r.thread === d.thread),
		name = t.profiles.find((p) => p.id === owner?.bud)?.name;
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
	return page(
		<>
			{heading(
				"Review draft",
				<ui.button
					kind="ghost"
					onClick={() => {
						s.draft = undefined;
					}}
				>
					Conversation
				</ui.button>,
			)}
			<ui.row align="center" gap="s3" wrap>
				<ui.text tone="muted">{"Draft by " + name}</ui.text>
				<ui.spacer />
				<ui.button kind="ghost" icon="copy" onClick={() => ui.copy(d.value)}>
					Copy draft
				</ui.button>
				{!receipt ? (
					<ui.button
						kind="secondary"
						icon="pencil"
						onClick={() => {
							d.editing = !d.editing;
						}}
					>
						{d.editing ? "Preview" : "Edit draft"}
					</ui.button>
				) : null}
			</ui.row>
			<ui.column style={panel}>
				{d.editing ? (
					<ui.field
						multiline
						value={d.value}
						placeholder="Draft"
						style={{ height: 265 }}
						onChange={(v) => {
							d.value = v;
						}}
					/>
				) : (
					<ui.markdown>{d.value}</ui.markdown>
				)}
			</ui.column>
			{stale ? <ui.text tone="amber">The thread changed. Copy your edits before reopening the latest draft.</ui.text> : null}
			{rows
				.filter(available)
				.filter((r) => r.thread !== d.thread)
				.map((r) => (
					<ui.row align="center" gap="s2" key={r.thread}>
						<ui.icon icon={r.complete ? "check" : "clock"} />
						<ui.text grow={1} maxLines={2}>
							{r.focus || r.title}
						</ui.text>
						<ui.button kind="ghost" onClick={() => ui.openThread(r.thread)}>
							Open thread
						</ui.button>
					</ui.row>
				))}
			{channel ? (
				<ui.row align="center" wrap gap="s3">
					<ui.text>{(receipt?.status || "Slack") + " · " + channel}</ui.text>
					<ui.spacer />
					{!receipt ? (
						<ui.button disabled={!!pending || stale || session.pending || d.editing} kind="primary" onClick={submit}>
							Approve and post
						</ui.button>
					) : null}
				</ui.row>
			) : (
				<ui.text tone="muted">Copy this draft to share it. Slack is optional in Tools and access.</ui.text>
			)}
			{pending ? <ui.text tone="muted">Wait for all checks to finish before posting.</ui.text> : null}
			{!receipt ? (
				<ui.row gap="s3">
					<ui.field
						placeholder="What should change?"
						grow={1}
						value={d.change}
						onChange={(v) => {
							d.change = v;
						}}
					/>
					<ui.button disabled={stale || session.pending || !d.change.trim()} onClick={revise}>
						Request changes
					</ui.button>
				</ui.row>
			) : null}
		</>,
	);
}
export function room(id: string, t: Team, compact: boolean): Child {
	if (current?.id !== id) {
		leave();
		current = Object.assign(open(id), drafts.get(id));
		drafts.delete(id);
	}
	const s = current;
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
	const stage = people.some((r) => r.mode === 6)
		? "Needs approval or input"
		: first.stage || (running ? "Working" : completed.length === rows.length ? "Finished" : "Needs you");
	if (s.diff)
		return page(
			<>
				{heading(
					s.diff.path,
					<ui.button
						onClick={() => {
							s.diff = undefined;
						}}
					>
						Conversation
					</ui.button>,
				)}
				<ui.markdown>{"```diff\n" + s.diff.text.replace(/```/g, "` ` `") + "\n```"}</ui.markdown>
				{s.diff.cut ? <ui.text>Open the original thread for the full diff.</ui.text> : null}
			</>,
		);
	if (s.draft) return draftView(s, t, rows);
	function send() {
		if (!s.text.trim() || session.pending || s.target === "changed" || !people.length) return;
		const targets = people.filter((r) => s.target === "all" || s.target === r.thread).map(({ bud, thread }) => ({ bud, thread }));
		const text = s.text;
		return run(async () => {
			const result = await messageTeam(id, targets, text);
			// A fast send may finish before the window ever renders the nonempty
			// draft. Replace the field on acknowledgement so its local text clears
			// even then. Preserve anything newly typed while delivery was pending.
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
	const posts: Child[] = [];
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
	const seen = new Set<string>();
	let folded = 0;
	for (const { r, m } of events) {
		if (m.kind === "user" && "text" in m) {
			if (seen.has(m.text) && rows.length > 1) continue;
			seen.add(m.text);
			posts.push(
				<ui.row justify="end">
					<ui.box style={{ maxWidth: "84%", borderRadius: "panel", backgroundColor: "accentSoft", padding: 14 }}>
						<ui.text selectable>{m.text}</ui.text>
					</ui.box>
				</ui.row>,
			);
		} else if (m.kind === "assistant" && "text" in m) {
			const p = find(r);
			if (lead && r !== lead && completed.length === rows.length && !s.expand && r.items.filter((x) => x.kind === "user").length <= 1) {
				folded++;
				continue;
			}
			posts.push(
				<ui.row align="start" gap="s3">
					{p ? avatar(p, 38, 0, false) : null}
					<ui.column gap="s3" style={{ minWidth: 0, flex: 1 }}>
						<ui.row align="center" gap="s3">
							<ui.text weight={600}>{name(r)}</ui.text>
							<ui.text tone="muted" size="small">
								{m.time.slice(11, 16) + (m.time.endsWith("Z") ? " UTC" : "")}
							</ui.text>
						</ui.row>
						{prose(s, r.thread + "-" + m.id, m.text)}
						<ui.row gap="s1" wrap>
							<ui.iconButton icon="copy" label="Copy reply" onClick={() => ui.copy(m.text)} />
							<ui.button
								size="sm"
								kind="ghost"
								onClick={() => {
									s.target = r.thread;
								}}
							>
								Reply
							</ui.button>
							{r.complete && r.reply && m === r.items.filter((x) => x.kind === "assistant").at(-1) ? (
								<>
									<ui.button
										size="sm"
										kind="ghost"
										onClick={() => {
											s.draft = { thread: r.thread, version: r.updated, value: r.reply, editing: false, change: "" };
										}}
									>
										Review draft
									</ui.button>
									{t.profiles.length > 1 ? (
										<ui.button
											size="sm"
											kind="ghost"
											onClick={() => {
												s.transfer = r.thread;
												s.recipient = sid(t.profiles.find((p) => p.id !== r.bud)!);
												s.focus = "";
											}}
										>
											Hand off
										</ui.button>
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
							<ui.button kind="ghost" size="sm" onClick={() => ui.openThread(r.thread)}>
								Open thread
							</ui.button>
						</ui.row>
					</ui.column>
				</ui.row>,
			);
		} else if ("files" in m) {
			for (const f of m.files)
				posts.push(
					<ui.button
						kind="ghost"
						icon="file"
						onClick={() =>
							run(async () => {
								s.diff = { path: f.path, ...(await changes(r.thread, f.path)) };
							})
						}
					>
						{f.path + "    +" + f.added + "   −" + f.deleted}
					</ui.button>,
				);
		} else if ("text" in m && s.expand)
			posts.push(
				<ui.text size="small" tone="muted">
					{name(r) + " · " + m.text}
				</ui.text>,
			);
	}
	if (folded)
		posts.splice(
			1,
			0,
			<ui.button
				size="sm"
				kind="ghost"
				icon="chevron-right"
				onClick={() => {
					s.expand = true;
				}}
			>
				{rows.length - 1 + " work threads completed"}
			</ui.button>,
		);
	for (const r of people) {
		const p = find(r),
			plan = r.proposal;
		if (plan)
			posts.push(
				<ui.button
					kind="secondary"
					onClick={() =>
						prepare(
							t,
							plan.tasks.map((q) => q.id),
							plan.task,
							plan.tasks.map((q) => q.focus),
							r.project,
						)
					}
				>
					Review assignments
				</ui.button>,
			);
		if (r.running && p)
			posts.push(
				<ui.row align="center" gap="s3">
					{avatar(p, 60, r.mode || 2)}
					<ui.text weight={600}>{p.name}</ui.text>
					<ui.text tone="muted">{r.label || "Working"}</ui.text>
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
	const showDetails = s.details ?? (!compact && rows.length > 1);
	const combine = s.combine || (t.profiles.length ? sid(leadOf(t)) : "");
	const captain = lead || people[0];
	const peers = people.filter((q) => q !== captain);
	const details = (
		<ui.column
			gap="s4"
			style={{
				width: compact ? "100%" : 248,
				padding: 14,
				backgroundColor: "raised",
				media: [{ maxWidth: 650, style: s.details === true ? { width: "100%" } : { display: "none" } }],
				overflowY: "auto",
				minHeight: 0,
			}}
		>
			{captain && find(captain) && peers.length ? (
				<>
					<ui.text weight={600}>Team</ui.text>
					<ui.column align="center" style={{ backgroundColor: "hover", borderRadius: "card", padding: 10 }}>
						{avatar(find(captain)!, 58, captain.mode, captain.running)}
						<ui.text weight={550} size="small" maxLines={1}>
							{name(captain)}
						</ui.text>
						<ui.box style={{ width: 1, height: 12, backgroundColor: "border" }} />
						{peers.length > 1 ? (
							<ui.box style={{ height: 1, width: peers.length === 2 ? "50%" : "67%", backgroundColor: "border" }} />
						) : null}
						<ui.row style={{ width: "100%" }}>
							{peers.map((q) => (
								<ui.column key={q.thread} align="center" style={{ flex: 1, minWidth: 0 }}>
									<ui.box style={{ width: 1, height: 10, backgroundColor: "border" }} />
									{find(q) ? avatar(find(q)!, 44, q.mode, false) : null}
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
			<ui.row align="center">
				<ui.text weight={600}>Work threads</ui.text>
				<ui.spacer />
				<ui.text tone="muted" size="small">
					{completed.length + " of " + rows.length + " done"}
				</ui.text>
			</ui.row>
			{rows.map((r) => {
				const p = find(r);
				return (
					<ui.column key={r.thread} gap="s1">
						<ui.pressable label={"Open " + name(r)} onClick={() => ui.openThread(r.thread)}>
							<ui.row align="center" gap="s2">
								{p ? avatar(p, 44, r.mode, available(r) && r.running) : null}
								<ui.column grow={1} style={{ minWidth: 0 }}>
									<ui.text weight={600}>{name(r)}</ui.text>
									<ui.text size="small" maxLines={2}>
										{r.focus || String(p?.role || "")}
									</ui.text>
									<ui.text size="small" tone="muted">
										{available(r) ? (r.mode === 6 ? r.label : r.progress || r.label) : "Unavailable"}
									</ui.text>
								</ui.column>
								<ui.icon icon="external" tone="muted" size="sm" />
							</ui.row>
						</ui.pressable>
						{available(r) && r.running && r.group ? (
							<ui.button kind="ghost" size="sm" onClick={() => stop(r.thread)}>
								Stop thread
							</ui.button>
						) : null}
					</ui.column>
				);
			})}
			{running && first.group ? (
				<ui.button kind="danger" onClick={() => stop(id, true)}>
					Stop all
				</ui.button>
			) : null}
			{rows.length > 1 && completed.length === rows.length && first.stage !== "Recap ready" ? (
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
										text: "Send reply excerpts to the selected Bud’s provider in a new thread.",
										action: "Combine",
									})
								)
									started({ threads: [await synthesize(id, combine)] });
							})
						}
					>
						Combine replies
					</ui.button>
				</>
			) : null}
			{memory ? (
				<>
					<ui.divider />
					<ui.text weight={600}>Team memory</ui.text>
					<ui.text size="small" tone="muted" maxLines={6}>
						{memory}
					</ui.text>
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
			<ui.row gap="s2" align="center" padding="s3">
				<ui.tag tone={running ? "accent" : "muted"}>{stage}</ui.tag>
				<ui.spacer />
				<ui.button
					size="sm"
					kind="ghost"
					onClick={() => {
						s.expand = !s.expand;
					}}
				>
					{s.expand ? "Collapse" : "Show activity"}
				</ui.button>
				<ui.iconButton
					icon="refresh"
					label="Refresh conversation"
					onClick={() => {
						s.dirty = true;
					}}
				/>
				<ui.iconButton
					icon="sidebar-right"
					label="Team details"
					onClick={() => {
						s.details = !showDetails;
					}}
					style={{ media: [{ maxWidth: 650, style: { display: "none" } }] }}
				/>
				<ui.iconButton
					icon="sidebar-right"
					label="Show team details"
					onClick={() => {
						s.details = !s.details;
					}}
					style={{ display: "none", media: [{ maxWidth: 650, style: { display: "flex" } }] }}
				/>
			</ui.row>
			<ui.row align="stretch" style={{ flex: 1, minHeight: 0 }}>
				{compact && showDetails ? null : (
					<ui.column
						style={{
							flex: 1,
							minWidth: 0,
							minHeight: 0,
							media: s.details === true ? [{ maxWidth: 650, style: { display: "none" } }] : undefined,
						}}
					>
						<ui.column style={{ flex: 1, overflowY: "auto", padding: 18, minHeight: 0, alignItems: "center" }}>
							<ui.column style={{ width: "100%", maxWidth: 760, gap: 20 }}>
								{rows.some((r) => !available(r) || r.earlier || r.limited) ? (
									<ui.text tone="muted">Showing recent work. Open the original threads for full history.</ui.text>
								) : null}
								{posts}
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
						<ui.column style={{ padding: 14, alignItems: "center" }}>
							<ui.column style={{ ...panel, width: "100%", maxWidth: 760, padding: 10, gap: 8, borderRadius: 18 }}>
								<ui.field
									key={id + "-" + s.sent}
									autoFocus={s.sent > 0}
									placeholder="Ask a follow-up…"
									keys={["Enter"]}
									onKeyDown={send}
									onSubmit={(v) => {
										s.text = v;
										return send();
									}}
									value={s.text}
									multiline
									style={{ minHeight: 56, maxHeight: 160, boxShadow: "none", borderWidth: 0, backgroundColor: "transparent" }}
									onChange={(v) => {
										s.text = v;
									}}
								/>
								<ui.row align="center" gap="s3">
									{recipientProfile ? avatar(recipientProfile, 40, s.text ? 1 : 0, false) : null}
									<ui.select
										label="Recipient"
										value={s.target}
										options={[
											...people.map((r) => ({ value: r.thread, label: name(r) })),
											...(people.length > 1 ? [{ value: "all", label: "Everyone" }] : []),
										]}
										onChange={(v) => {
											s.target = v;
										}}
									/>
									<ui.spacer />
									{sendButton("Send", send, !s.text.trim() || session.pending || s.target === "changed")}
								</ui.row>
								{s.target === "changed" ? <ui.text tone="amber">The team changed. Choose a recipient.</ui.text> : null}
							</ui.column>
						</ui.column>
					</ui.column>
				)}
				{showDetails ? details : null}
			</ui.row>
		</ui.column>
	);
}
