// Drafts: what agents and the user left to post, each opened beside the
// list to edit, schedule and post. Post opens X with the part written and
// its picture on the clipboard; a thread goes a part at a time, each the
// reply to the one before once its link is pasted back.
import { ui, type Child } from "swarm";
import * as db from "./db";
import { fieldTime, parseWhen, when } from "./fmt";
import { byLine, draftBadge, mark, openDraft, post as postView } from "./parts";
import { canPost, intentUrl, length, LIMIT, nextPart, opened, pasted, postedAnyway, postUrl, tighten } from "./post";
import { data, PAGE, reload, syncNav } from "./store";
import { badge, columnStyle, empty, faint, line, list, phone, problem, searchField, tabs, chips, top } from "./view";

type Filter = "" | "scheduled" | "replies" | "posted";
const look = ui.store<{ filter: Filter; search: string }>({ filter: "", search: "" }, { window: true });

/** What's typed in a draft's parts and fields, by draft, until it's saved. */
const edits = ui.store<{ [draft: string]: { parts: string[]; at: string; link: string; error: string; busy: boolean } }>({}, { window: true });

function editOf(d: db.Draft) {
	let e = edits[d.id];
	if (!e || e.parts.length !== d.parts.length) {
		e = { parts: d.parts.map((p) => p.text), at: d.at ? fieldTime(d.at) : "", link: "", error: "", busy: false };
		edits[d.id] = e;
	}
	return e;
}

const dirty = (d: db.Draft) => {
	const e = edits[d.id];
	return !!e && e.parts.some((t, i) => t !== d.parts[i]?.text);
};

async function save(d: db.Draft) {
	const e = editOf(d);
	const over = e.parts.findIndex((t) => length(t) > LIMIT);
	if (over >= 0) {
		e.error = `${d.parts.length > 1 ? `Post ${over + 1}` : "The post"} is over ${LIMIT} characters.`;
		return;
	}
	e.error = "";
	const parts = d.parts.map((p, i) => ({ ...p, text: e.parts[i] ?? p.text }));
	await db.updateDraft(d.id, { parts, ...(d.kind === "post" && (d.title === "New post" || d.title === db.titleOf(d.parts[0]?.text ?? "")) ? { title: db.titleOf(parts[0]!.text) } : {}) });
	await reload();
}

async function schedule(d: db.Draft) {
	const e = editOf(d);
	const at = e.at.trim() ? parseWhen(e.at) : "";
	if (e.at.trim() && !at) {
		e.error = `"${e.at}" isn't a time: 15:00, tomorrow 9:00, or 2026-12-22 15:00.`;
		return;
	}
	e.error = "";
	await db.updateDraft(d.id, { at, status: d.status === "posting" ? "posting" : at ? "scheduled" : "draft" });
	await reload();
	ui.toast(at ? `Scheduled for ${when(at)}: you'll be reminded.` : "Unscheduled.");
}

function matches(d: db.Draft, f: Filter, q: string): boolean {
	if (f === "scheduled" && d.status !== "scheduled") return false;
	if (f === "replies" && d.kind !== "reply" && d.kind !== "quote") return false;
	if (q) {
		const s = q.toLowerCase();
		if (!d.title.toLowerCase().includes(s) && !d.parts.some((p) => p.text.toLowerCase().includes(s)) && !d.account.toLowerCase().includes(s)) return false;
	}
	return true;
}

function row(d: db.Draft, open: string): Child {
	const on = d.id === open;
	return (
		<ui.pressable key={d.id} label={d.title} checked={on} onClick={() => openDraft(d.id)} style={{ flexDirection: "row", gap: 12, alignItems: "flex-start", padding: phone.on ? "12 14" : "s4 s5", borderRadius: phone.on ? 0 : "card", hover: { backgroundColor: "hover" }, checked: { backgroundColor: "selected" }, transition: { duration: 120, colors: true } }}>
			{mark(d.account, 24)}
			<ui.box style={{ flex: 1, minWidth: 0, gap: 3 }}>
				<ui.box style={{ flexDirection: "row", gap: 8, alignItems: "center", minWidth: 0 }}>
					<ui.text style={{ fontWeight: 500, ...line, flex: 1 }}>{d.title}</ui.text>
					{draftBadge(d)}
				</ui.box>
				<ui.text maxLines={2} style={{ fontSize: "small", color: "text2", whiteSpace: "normal" }}>{d.parts[0]?.text || "Empty"}</ui.text>
				{byLine(d) ? <ui.text style={faint}>{byLine(d)}</ui.text> : null}
			</ui.box>
		</ui.pressable>
	);
}

export function renderDrafts(open: string): Child {
	const posted = look.filter === "posted";
	const all = posted ? data.posted : data.drafts;
	const shown = all.filter((d) => matches(d, look.filter, look.search));
	const opts = [
		{ value: "", label: `All ${data.drafts.length}` },
		{ value: "scheduled", label: "Scheduled" },
		{ value: "replies", label: "Replies" },
		{ value: "posted", label: "Posted" },
	];
	return (
		<ui.box style={{ flexGrow: 1, minHeight: 0 }}>
			<ui.box style={{ ...columnStyle(), maxWidth: open ? 560 : 760, flexShrink: 0, gap: 10, paddingTop: phone.on ? 8 : 20, paddingBottom: 12 }}>
				{searchField("search-drafts", look.search, "Search drafts", (v) => void (look.search = v))}
				{phone.on ? chips("filter", "Show", look.filter, opts, (v) => void (look.filter = v as Filter)) : tabs("filter", "Show", look.filter, opts, (v) => void (look.filter = v as Filter))}
			</ui.box>
			<ui.scroll style={{ flexGrow: 1, minHeight: 0 }}>
				<ui.box style={{ ...columnStyle(), maxWidth: open ? 560 : 760, gap: 2, paddingBottom: 24 }}>
					{shown.length
						? shown.map((d) => row(d, open))
						: empty("pencil", look.search || look.filter ? "No drafts match" : "No drafts yet", look.search || look.filter ? "" : "Agents leave drafts here with swarm x draft, and so does Draft a reply on an opportunity. Or write one with +.")}
				</ui.box>
			</ui.scroll>
		</ui.box>
	);
}

// ---- A draft, opened ----

const pics = ui.store<{ [media: string]: Uint8Array | null }>({}, { shallow: true });
const picOrder: string[] = [];

/** A picture's bytes, read once and kept for the last 24 shown. */
function picOf(id: string): Uint8Array | null | undefined {
	if (id in pics) return pics[id];
	pics[id] = null;
	void db.mediaBytes(id).then((m) => {
		pics[id] = m?.data ?? null;
		picOrder.push(id);
		while (picOrder.length > 24) delete pics[picOrder.shift()!];
		ui.update();
	});
	return null;
}

function media(d: db.Draft, m: db.MediaRef): Child {
	const video = m.mime.startsWith("video/");
	const bytes = video ? null : picOf(m.id);
	return (
		<ui.box key={m.id} style={{ width: 150, gap: 4 }}>
			<ui.box style={{ width: 150, height: 92, borderRadius: "control", overflow: "hidden", backgroundColor: "color-mix(in srgb, text 6%, transparent)", alignItems: "center", justifyContent: "center", border: "1px solid divider" }}>
				{bytes ? <ui.image src={bytes} alt={m.name} viewer style={{ width: 150, height: 92, objectFit: "cover" }} /> : <ui.icon icon={video ? "film" : "image"} style={{ width: 20, height: 20, color: "text3" }} />}
			</ui.box>
			<ui.box style={{ flexDirection: "row", gap: 2, alignItems: "center" }}>
				<ui.text style={{ ...faint, ...line, flex: 1 }}>{m.name}</ui.text>
				<ui.iconButton icon="download" label={`Save ${m.name}`} onClick={async () => {
					const b = await db.mediaBytes(m.id);
					if (b) ui.saveFile(b.name, b.data);
				}} />
				<ui.iconButton icon="trash" label={`Remove ${m.name}`} onClick={async () => (await db.removeMedia(d, m.id), await reload())} />
			</ui.box>
		</ui.box>
	);
}

function partCard(d: db.Draft, i: number, e: ReturnType<typeof editOf>): Child {
	const p = d.parts[i]!;
	const text = e.parts[i] ?? "";
	const n = length(text);
	const done = i < d.posted.length;
	const next = canPost(d) && i === nextPart(d) && d.status !== "posted";
	return (
		<ui.card key={`part-${i}`} gap="s4" style={next && d.status === "posting" ? { border: "1px solid border" } : undefined}>
			<ui.box style={{ flexDirection: "row", gap: 8, alignItems: "center" }}>
				{d.parts.length > 1 ? <ui.text style={faint}>{`${i + 1} of ${d.parts.length}`}</ui.text> : null}
				{done ? <ui.button kind="ghost" size="sm" icon="external" href={postUrl(d.posted[i]!, d.account)}>Posted</ui.button> : null}
				<ui.spacer />
				<ui.text style={{ ...faint, color: n > LIMIT ? "red" : "text3" }}>{`${n} / ${LIMIT}`}</ui.text>
			</ui.box>
			<ui.field key={`text-${d.id}-${i}`} multiline value={text} placeholder={i === 0 ? "What's happening?" : "And then…"} disabled={done} onChange={(v) => {
				e.parts[i] = v;
			}} />
			{p.media.length ? <ui.box style={{ flexDirection: "row", gap: 8, flexWrap: "wrap" }}>{p.media.map((m) => media(d, m))}</ui.box> : null}
		</ui.card>
	);
}

async function addPart(d: db.Draft) {
	await save(d);
	const fresh = (await db.draftById(d.id))!;
	await db.updateDraft(d.id, { parts: [...fresh.parts, { text: "", media: [] }], ...(fresh.kind === "post" ? { kind: "thread" as const } : {}) });
	await reload();
}

const kept = ui.store<{ [post: string]: db.Stored | null }>({}, { shallow: true });

/** A post a sweep kept, by its ID, read once: what a draft replies to after it's no longer an open opportunity. */
function keptPost(id: string): db.Stored | undefined {
	if (!(id in kept)) {
		kept[id] = null;
		void db.postById(id).then((p) => {
			kept[id] = p;
			ui.update();
		});
	}
	return kept[id] ?? undefined;
}

export function draftDetail(id: string, base: string): Child {
	const d = data.drafts.find((x) => x.id === id) ?? data.posted.find((x) => x.id === id);
	const close = <ui.iconButton key="close" icon="x" label="Close" onClick={() => ui.navTo(PAGE, base)} />;
	if (!d) {
		void db.draftById(id).then((x) => {
			if (x && !data.drafts.some((y) => y.id === id)) void reload();
		});
		return (
			<ui.box style={{ flexGrow: 1 }}>
				<ui.box style={top}>
					<ui.spacer />
					{close}
				</ui.box>
				{empty("pencil", "This draft isn't here", "It was posted or discarded.")}
			</ui.box>
		);
	}
	const e = editOf(d);
	const reply = d.replyTo || d.quoteOf;
	const replied = reply ? (data.opportunities.find((o) => o.post.id === reply)?.post ?? keptPost(reply)) : undefined;
	const posting = d.status === "posting";
	const closed = d.status === "posted" || d.status === "discarded";
	const accountOpts = data.accounts.map((a) => ({ value: a.handle, label: `@${a.handle}` }));
	return (
		<ui.box style={{ flexGrow: 1, minHeight: 0 }}>
			<ui.box style={top}>
				{phone.on ? null : <ui.icon icon="pencil" style={{ width: 15, height: 15, color: "text2", flexShrink: 0 }} />}
				{phone.on ? null : <ui.text style={{ ...faint, color: "text2", fontWeight: 500, flexShrink: 0 }}>Draft</ui.text>}
				{accountOpts.length > 1 && !posting && !closed ? (
					<ui.select key="acct" label="Account" value={d.account} options={accountOpts} onChange={async (v) => (await db.updateDraft(d.id, { account: v }), await reload())} />
				) : (
					badge("muted", `@${d.account}`)
				)}
				<ui.spacer />
				{closed ? null : (
					<ui.menu label="" icon="more" kind="ghost" tooltip="More">
						<ui.item icon="wand" label="Ask an agent to tighten it" detail="A new thread" onClick={async () => {
							const t = await tighten(d);
							ui.toast("A thread is tightening it.", { action: "Open", href: `swarm://thread/${t}` });
						}} />
						<ui.item icon="plus" label="Add a post" detail="Makes it a thread" onClick={() => void addPart(d)} />
						{posting ? <ui.item icon="check" label="Mark it posted" onClick={() => void postedAnyway(d)} /> : null}
						<ui.item icon="copy" label="Copy the text" onClick={() => {
							ui.copy(d.parts.map((p) => p.text).join("\n\n"));
							ui.toast("Copied.");
						}} />
						<ui.item icon="trash" label="Discard" danger onClick={async () => {
							await db.discardDraft(d.id);
							await reload();
							syncNav();
							ui.navTo(PAGE, base);
						}} />
					</ui.menu>
				)}
				{phone.on ? null : close}
			</ui.box>
			<ui.divider />
			<ui.scroll style={{ flexGrow: 1, minHeight: 0 }}>
				<ui.box style={{ ...columnStyle(), maxWidth: 720, gap: 14, paddingTop: 16, paddingBottom: 28 }}>
					<ui.box style={{ gap: 4 }}>
						<ui.box style={{ flexDirection: "row", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
							<ui.text style={{ fontSize: phone.on ? 20 : 22, fontWeight: 600, letterSpacing: -0.3, ...line }}>{d.title}</ui.text>
							{draftBadge(d)}
						</ui.box>
						{byLine(d) ? <ui.text style={{ ...faint, whiteSpace: "normal" }}>{`Drafted ${byLine(d)}`}</ui.text> : null}
					</ui.box>
					{closed ? null : (
						<ui.box style={{ flexDirection: "row", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
							{canPost(d) ? (
								<ui.button kind="primary" icon="share" href={intentUrl(d)} disabled={dirty(d)} onClick={() => void opened(d)}>
									{posting && !d.posted.length ? "Open on X again" : d.parts.length > 1 ? (d.posted.length ? `Post ${d.posted.length + 1} of ${d.parts.length}` : "Post thread") : "Post"}
								</ui.button>
							) : null}
							{dirty(d) ? <ui.button kind="secondary" onClick={() => void save(d)}>Save</ui.button> : null}
							{d.byThread ? <ui.button kind="ghost" icon="message" onClick={() => ui.openThread(d.byThread)}>Open its thread</ui.button> : null}
						</ui.box>
					)}
					{dirty(d) ? <ui.text style={{ ...faint, whiteSpace: "normal" }}>Save your changes before posting.</ui.text> : null}
					{posting ? (
						<ui.card gap="s4" style={{ backgroundColor: "accentSoft" }}>
							<ui.text style={{ fontWeight: 500, whiteSpace: "normal" }}>{d.parts.length > 1 ? `Posted ${d.posted.length + 1 > d.parts.length ? "all" : `post ${d.posted.length + 1}`}? Paste its link here, and the next opens as a reply to it.` : "Posted? Paste its link to keep it with its counts, or mark it posted."}</ui.text>
							<ui.box style={{ flexDirection: "row", gap: 8, alignItems: "center" }}>
								<ui.field key={`link-${d.id}`} value={e.link} placeholder="https://x.com/…/status/…" onChange={(v) => void (e.link = v)} onSubmit={async () => {
									e.error = await pasted(d, e.link);
									if (!e.error) e.link = "";
								}} style={{ flex: 1 }} />
								<ui.button kind="secondary" onClick={async () => {
									e.error = await pasted(d, e.link);
									if (!e.error) e.link = "";
								}}>Done</ui.button>
							</ui.box>
							<ui.text style={{ ...faint, whiteSpace: "normal" }}>Or leave it: the next sweep finds your post by its text.</ui.text>
						</ui.card>
					) : null}
					{e.error ? problem(e.error) : null}
					{replied ? (
						<ui.box style={{ gap: 8 }}>
							<ui.text style={{ ...faint, fontWeight: 500 }}>{d.kind === "quote" ? "Quoting" : "Replying to"}</ui.text>
							<ui.card>{postView(replied, undefined, { lines: 4 })}</ui.card>
						</ui.box>
					) : reply ? (
						<ui.button kind="ghost" size="sm" icon="external" href={postUrl(reply)} style={{ alignSelf: "flex-start" }}>{d.kind === "quote" ? "The post it quotes" : "The post it replies to"}</ui.button>
					) : null}
					{d.parts.map((_, i) => partCard(d, i, e))}
					{closed ? null : (
						<ui.box style={{ gap: 8 }}>
							<ui.text style={{ ...faint, fontWeight: 500 }}>When</ui.text>
							<ui.box style={{ flexDirection: "row", gap: 8, alignItems: "center" }}>
								<ui.field key={`at-${d.id}`} value={e.at} placeholder="Not scheduled: 15:00, tomorrow 9:00, 2026-12-22 15:00" onChange={(v) => void (e.at = v)} onSubmit={() => void schedule(d)} style={{ flex: 1 }} />
								<ui.button kind="secondary" onClick={() => void schedule(d)}>{e.at.trim() ? "Schedule" : d.at ? "Unschedule" : "Schedule"}</ui.button>
							</ui.box>
							<ui.text style={{ ...faint, whiteSpace: "normal" }}>{`You're reminded when it's due. ${bestHours()}`}</ui.text>
						</ui.box>
					)}
					{closed ? null : (
						<ui.box style={{ flexDirection: "row", gap: 8, alignItems: "flex-start" }}>
							<ui.icon icon="info" style={{ width: 14, height: 14, color: "text3", marginTop: 2 }} />
							<ui.text style={{ ...faint, whiteSpace: "normal", flex: 1 }}>{`Post opens X in your browser with ${d.parts.length > 1 ? "the next post" : "it"} written, as @${d.account}${d.parts.some((p) => p.media.length) ? ", its picture on your clipboard to paste" : ""}. Sign in to X as @${d.account} first if you use more than one account.`}</ui.text>
						</ui.box>
					)}
				</ui.box>
			</ui.scroll>
		</ui.box>
	);
}

/** When the user's posts did best: the two hours of the day with the most views, from their posts of the last 90 days. */
export function bestHours(): string {
	const by = new Array(24).fill(0).map(() => ({ views: 0, n: 0 }));
	for (const p of data.ours) {
		const h = new Date(p.created).getHours();
		by[h]!.views += p.views;
		by[h]!.n++;
	}
	let best = -1;
	let score = 0;
	for (let h = 0; h < 24; h++) {
		const a = by[h]!;
		const b = by[(h + 1) % 24]!;
		const n = a.n + b.n;
		if (n < 3) continue;
		const avg = (a.views + b.views) / n;
		if (avg > score) {
			score = avg;
			best = h;
		}
	}
	return best < 0 ? "" : `Your posts do best ${best}:00 to ${(best + 2) % 24}:00.`;
}
