// An agent's ::x{draft="d_…"} in its reply: the draft as a card, with its
// text, its account and Post, which opens X with it written; a click
// elsewhere opens it on X's page. ::x{post="ID"} shows a post sweeps found,
// with its counts. What's read is kept for the last 100 shown.
import { ui, type Child } from "swarm";
import * as db from "./db";
import { carries, ready, toAdd } from "./media";
import { draftBadge, mark, openDraft, post as postView } from "./parts";
import { canPost, intentUrl, opened } from "./post";
import { data, PAGE } from "./store";
import { faint, line } from "./view";

const KEEP = 100;
const cache = new Map<string, { draft?: db.Draft | null; post?: db.Stored | null; reading: boolean }>();

function read(key: string, fn: () => Promise<{ draft?: db.Draft | null; post?: db.Stored | null }>) {
	const hit = cache.get(key);
	if (hit) {
		cache.delete(key);
		cache.set(key, hit);
		return hit;
	}
	const s: { draft?: db.Draft | null; post?: db.Stored | null; reading: boolean } = { reading: true };
	cache.set(key, s);
	while (cache.size > KEEP) cache.delete(cache.keys().next().value!);
	void fn()
		.then((r) => Object.assign(s, r))
		.finally(() => {
			s.reading = false;
			ui.update();
		});
	return s;
}

/** Cards show what's kept now: a draft changed or posted shows as it is. */
export const forgetCards = () => cache.clear();

const shell = (label: string, onClick: (() => unknown) | undefined, inner: Child[]): Child => (
	<ui.pressable label={label} onClick={onClick} style={{ flexDirection: "column", alignItems: "stretch", width: "100%", gap: 10, padding: "s5 s5", borderRadius: "card", backgroundColor: "raised", boxShadow: "0 0 0 1px edge", hover: { backgroundColor: "color-mix(in srgb, text 3%, raised)" }, transition: { duration: 120, colors: true }, maxWidth: 560 }}>
		{inner}
	</ui.pressable>
);

/** What a reply or a quote answers, a line over it: its author and the start of its text, where a sweep kept it. */
function replying(d: db.Draft): Child {
	const to = d.replyTo || d.quoteOf;
	if (!to) return null;
	const s = read(`p:${to}`, async () => ({ post: await db.postById(to) }));
	const p = s.post;
	return (
		<ui.box key="to" style={{ flexDirection: "row", gap: 6, alignItems: "center", minWidth: 0 }}>
			<ui.icon icon={d.kind === "quote" ? "quote" : "message"} style={{ width: 12, height: 12, color: "text3", flexShrink: 0 }} />
			<ui.text style={{ ...faint, ...line }}>{p ? `${d.kind === "quote" ? "Quoting" : "Replying to"} @${p.handle}: ${p.text.replace(/\s+/g, " ")}` : d.kind === "quote" ? "Quoting a post" : "Replying to a post"}</ui.text>
		</ui.box>
	);
}

function draftCard(id: string): Child {
	const live = data.drafts.find((d) => d.id === id) ?? data.posted.find((d) => d.id === id);
	const s = live ? { draft: live, reading: false } : read(`d:${id}`, async () => ({ draft: await db.draftById(id) }));
	const d = s.draft;
	if (!d) return shell("Draft", undefined, [<ui.text key="t" style={{ ...faint, color: s.reading ? "text3" : "red" }}>{s.reading ? "Reading the draft…" : `There's no draft ${id}.`}</ui.text>]);
	if (canPost(d)) ready(d);
	const open = () => openDraft(d.id);
	return shell(`Draft: ${d.title}`, open, [
		<ui.box key="h" style={{ flexDirection: "row", gap: 8, alignItems: "center", minWidth: 0 }}>
			<ui.icon icon="x:logo" style={{ width: 13, height: 13, color: "text", flexShrink: 0 }} />
			<ui.text style={{ fontWeight: 500, ...line, flex: 1 }}>{d.title}</ui.text>
			{draftBadge(d)}
		</ui.box>,
		replying(d),
		<ui.box key="b" style={{ flexDirection: "row", gap: 10 }}>
			{mark(d.account, 22)}
			<ui.box style={{ flex: 1, minWidth: 0, gap: 4 }}>
				<ui.text style={{ ...faint }}>{`@${d.account}${d.parts.length > 1 ? ` · ${d.parts.length} posts` : ""}${carries(d) ? ` · ${carries(d)}` : ""}`}</ui.text>
				<ui.text maxLines={6} style={{ whiteSpace: "pre-wrap" }}>{d.parts[0]?.text ?? ""}</ui.text>
			</ui.box>
		</ui.box>,
		canPost(d) && d.status !== "posting" ? (
			<ui.box key="a" style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, alignItems: "center" }}>
				<ui.button kind="primary" size="sm" icon="share" href={intentUrl(d)} onClick={() => void opened(d)}>{d.parts.length > 1 ? "Post thread" : "Post"}</ui.button>
				<ui.button kind="secondary" size="sm" onClick={open}>Edit</ui.button>
			</ui.box>
		) : d.status === "posting" ? toAdd(d) : null,
	]);
}

function postCard(id: string): Child {
	const s = read(`p:${id}`, async () => ({ post: await db.postById(id) }));
	if (!s.post) return shell("Post", undefined, [<ui.text key="t" style={{ ...faint }}>{s.reading ? "Reading…" : `Post ${id}`}</ui.text>]);
	return shell(`@${s.post.handle}`, () => ui.navTo(PAGE, `opportunities/r/${id}`), [postView(s.post, <ui.icon key="x" icon="x:logo" style={{ width: 12, height: 12, color: "text3" }} />, { lines: 8 })]);
}

export function registerDirective() {
	ui.directive({
		name: "x",
		render: ({ args }) => {
			const draft = String(args.draft ?? "").trim();
			const post = String(args.post ?? "").trim();
			if (draft) return draftCard(draft);
			if (post) return postCard(post);
			return null;
		},
	});
}
