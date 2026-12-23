// The calendar: a week as a list of days, each with what's planned to go
// out (scheduled drafts, with their accounts) and what went (the user's
// posts sweeps found, with their counts). Drafts with no time wait under
// the week, to be planned.
import { ui, type Child, type Style } from "swarm";
import type * as db from "./db";
import { clock, compact, monthDay, weekday } from "./fmt";
import { draftBadge, mark, openDraft } from "./parts";
import { bestHours } from "./drafts";
import { zoneNote } from "./playbook-view";
import { data } from "./store";
import { badge, faint, line, phone, sectionHead } from "./view";
import { dayStart, local, mine } from "./zone";

const look = ui.store({ week: 0 }, { window: true });

function slot(key: string, time: string, handle: string, title: string, sub: string, end: Child, onClick?: () => unknown, done = false): Child {
	const inner = [
		<ui.text key="t" style={{ width: mine.h24 ? 44 : 60, flexShrink: 0, whiteSpace: "nowrap", fontSize: "small", color: "text2", fontVariantNumeric: "tabular-nums" }}>{time}</ui.text>,
		mark(handle, 20),
		<ui.box key="b" style={{ flex: 1, minWidth: 0, gap: 1 }}>
			<ui.text style={{ fontWeight: 500, ...line }}>{title}</ui.text>
			<ui.text style={{ ...faint, ...line }}>{sub}</ui.text>
		</ui.box>,
		end,
	];
	const style: Style = { flexDirection: "row", gap: 12, alignItems: "center", padding: "9 12", borderRadius: "card", backgroundColor: "color-mix(in srgb, text 4%, transparent)", opacity: done ? 0.7 : 1 };
	return onClick ? (
		<ui.pressable key={key} label={title} onClick={onClick} style={{ ...style, hover: { backgroundColor: "hover" } }}>
			{inner}
		</ui.pressable>
	) : (
		<ui.box key={key} label={title} style={style}>
			{inner}
		</ui.box>
	);
}

export function renderCalendar(): Child {
	const today = dayStart(Date.now());
	const monday = look.week * 7 - ((local(today).weekday + 6) % 7);
	const days = Array.from({ length: 7 }, (_, i) => dayStart(today, monday + i));
	const scheduled = data.drafts.filter((d) => d.at);
	const unplanned = data.drafts.filter((d) => !d.at && d.status !== "posting");
	const best = bestHours();
	const end = days[6]!;
	return (
		<ui.box style={{ gap: 12 }}>
			<ui.box style={{ flexDirection: "row", gap: 6, alignItems: "center" }}>
				<ui.text style={{ fontWeight: 600 }}>{`${monthDay(days[0]!)} – ${monthDay(end)}`}</ui.text>
				<ui.spacer />
				{best && !phone.on ? <ui.text style={faint}>{best}</ui.text> : null}
				<ui.iconButton icon="x:back" label="Last week" onClick={() => void (look.week -= 1)} />
				{look.week ? <ui.button kind="ghost" size="sm" onClick={() => void (look.week = 0)}>This week</ui.button> : null}
				<ui.iconButton icon="chevron-right" label="Next week" onClick={() => void (look.week += 1)} />
			</ui.box>
			{zoneNote()}
			<ui.box>
				{days.map((day, i) => {
					const from = day;
					const to = dayStart(day, 1);
					const isToday = from === today;
					const items: { t: number; c: Child }[] = [];
					for (const d of scheduled) {
						const t = Date.parse(d.at);
						if (t >= from && t < to) items.push({ t, c: slot(d.id, clock(d.at), d.account, d.title, [`@${d.account}`, d.parts.length > 1 ? `${d.parts.length} posts` : "", d.byName && d.byName !== "you" ? `by ${d.byName}` : ""].filter(Boolean).join(" · "), draftBadge(d), () => openDraft(d.id)) });
					}
					for (const p of data.ours) {
						const t = Date.parse(p.created);
						if (t >= from && t < to) items.push({ t, c: slot(p.id, clock(p.created), p.handle, p.text.replace(/\s+/g, " "), `@${p.handle} · ${compact(p.views)} views, ${p.replies} replies`, badge("green", "Posted"), undefined, true) });
					}
					items.sort((a, b) => a.t - b.t);
					return (
						<ui.box key={`day-${i}`} style={{ flexDirection: "row", gap: phone.on ? 12 : 18, padding: "12 0", borderTop: i ? "1px solid divider" : undefined }}>
							<ui.box style={{ width: phone.on ? 44 : 64, flexShrink: 0 }}>
								<ui.text style={{ fontSize: "small", fontWeight: 500, color: "text3" }}>{weekday(day)}</ui.text>
								<ui.text style={{ fontSize: 20, fontWeight: 600, color: isToday ? "accent" : "text" }}>{String(local(day).day)}</ui.text>
							</ui.box>
							<ui.box style={{ flex: 1, minWidth: 0, gap: 6, justifyContent: "center" }}>{items.length ? items.map((x) => x.c) : <ui.text style={{ ...faint, paddingTop: 8 }}>Nothing planned</ui.text>}</ui.box>
						</ui.box>
					);
				})}
			</ui.box>
			{unplanned.length ? (
				<ui.box style={{ gap: 8, marginTop: 8 }}>
					{sectionHead(`Not planned · ${unplanned.length}`)}
					{unplanned.slice(0, 20).map((d: db.Draft) => slot(d.id, "—", d.account, d.title, [`@${d.account}`, d.byName && d.byName !== "you" ? `by ${d.byName}` : ""].filter(Boolean).join(" · "), draftBadge(d), () => openDraft(d.id)))}
				</ui.box>
			) : null}
		</ui.box>
	);
}
