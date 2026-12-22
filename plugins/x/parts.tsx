// What several views draw: an account's or an author's mark, a post as the
// plugin shows one, a draft's row, and the bar's buttons.
import { ui, type Child } from "swarm";
import * as db from "./db";
import { ago, commas, compact, when } from "./fmt";
import { readAgain } from "./media";
import { postUrl } from "./post";
import { pictureOf } from "./pictures";
import { data, PAGE, tintOf } from "./store";
import { badge, faint, line, phone } from "./view";

/** A round mark: the handle's profile picture once it's here, else its first letter, an account's in its colour and anyone else's in grey. */
export function mark(handle: string, size = 24, avatar?: string): Child {
	const acct = data.accounts.find((a) => a.handle.toLowerCase() === handle.toLowerCase());
	const pic = pictureOf(avatar || acct?.avatar || "");
	if (pic) return <ui.image key={`mark-${handle}`} src={pic} alt="" decorative style={{ width: size, height: size, borderRadius: "full", flexShrink: 0, objectFit: "cover" }} />;
	return (
		<ui.box key={`mark-${handle}`} label="" style={{ width: size, height: size, borderRadius: "full", flexShrink: 0, alignItems: "center", justifyContent: "center", backgroundColor: acct ? tintOf(handle) : "color-mix(in srgb, text 38%, transparent)" }}>
			<ui.text style={{ color: "white", fontWeight: 600, fontSize: Math.round(size * 0.42), lineHeight: 1 }}>{(handle.replace(/^@/, "")[0] ?? "?").toUpperCase()}</ui.text>
		</ui.box>
	);
}

const stat = (icon: "message" | "share" | "heart" | "eye", n: number, label: string): Child => (
	<ui.box key={label} label={`${commas(n)} ${label}`} style={{ flexDirection: "row", gap: 4, alignItems: "center" }}>
		<ui.icon icon={icon} style={{ width: 12, height: 12, color: "text3" }} />
		<ui.text style={{ ...faint }}>{compact(n)}</ui.text>
	</ui.box>
);

/** A post's counts: replies, reposts, likes, views. */
export const counts = (p: { replies: number; reposts: number; likes: number; views: number }): Child => (
	<ui.box style={{ flexDirection: "row", gap: 14, alignItems: "center", flexWrap: "wrap" }}>
		{stat("message", p.replies, "replies")}
		{stat("share", p.reposts, "reposts")}
		{stat("heart", p.likes, "likes")}
		{p.views ? stat("eye", p.views, "views") : null}
	</ui.box>
);

/** A post: who, when, its text and its counts; what's beside its author at the end of their line. */
export function post(p: db.Stored | { id: string; handle: string; name: string; created: string; text: string; replies: number; reposts: number; likes: number; views: number }, end?: Child, opts: { lines?: number } = {}): Child {
	return (
		<ui.box key={`post-${p.id}`} style={{ flexDirection: "row", gap: 10, minWidth: 0 }}>
			{mark(p.handle, 24, (p as { avatar?: string }).avatar)}
			<ui.box style={{ flex: 1, minWidth: 0, gap: 4 }}>
				<ui.box style={{ flexDirection: "row", gap: 6, alignItems: "center", minWidth: 0 }}>
					<ui.text style={{ fontWeight: 600, ...line, flexShrink: 0, maxWidth: "50%" }}>{p.name || `@${p.handle}`}</ui.text>
					<ui.text style={{ ...faint, ...line }}>{`@${p.handle} · ${ago(p.created)}`}</ui.text>
					<ui.spacer />
					{end}
				</ui.box>
				<ui.text selectable maxLines={opts.lines} style={{ whiteSpace: "pre-wrap" }}>{p.text}</ui.text>
				{counts(p)}
			</ui.box>
		</ui.box>
	);
}

export const openOnX = (id: string, handle?: string): Child => <ui.button key="x" kind="ghost" size="sm" icon="external" href={postUrl(id, handle)}>Open on X</ui.button>;

/** How a draft stands, as its badge. */
export function draftBadge(d: db.Draft): Child {
	if (d.status === "posted") return badge("green", "Posted");
	if (d.status === "posting") return badge("accent", d.parts.length > 1 ? `Posting ${d.posted.length + 1} of ${d.parts.length}` : "Opened on X");
	if (d.status === "scheduled" && d.at) return badge(Date.parse(d.at) <= Date.now() ? "red" : "amber", when(d.at));
	if (d.opportunity || d.replyTo) return badge("accent", d.kind === "quote" ? "Quote" : "Reply");
	return badge("muted", d.parts.length > 1 ? `${d.parts.length} posts` : "Draft");
}

/** Who made a draft, as its rows say. */
export const byLine = (d: db.Draft) => (d.byName ? (d.byName === "you" ? "by you" : `by ${d.byName}`) : "");

/** A draft's path, opened beside the drafts. */
export const draftPath = (id: string) => `drafts/r/${id}`;
export function openDraft(id: string) {
	const d = data.drafts.find((x) => x.id === id) ?? data.posted.find((x) => x.id === id);
	if (d) readAgain(d);
	ui.navTo(PAGE, draftPath(id), phone.on ? { title: "Draft" } : undefined);
}
