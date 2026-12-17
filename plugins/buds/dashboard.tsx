import { call, ui } from "swarm";
import { assigned, links } from "./bindings";
import { history, job } from "./work";
import { read, remember, type Profile, type Team } from "./team";
import { avatar } from "./avatar";
function badge(p: Profile, size: number, mode: number) {
	return avatar(p, size, mode, [2, 4, 5, 8, 9].includes(mode));
}
export function refreshImages() {
	drawn.clear();
	syncCards();
}
export function integrate(changed: (team: Team) => void) {
	ui.threadList({
		id: "buds",
		title: "Buds",
		render: ({ threads = [], drafts = [] }) => {
			const team = read();
			const index = new Map(links().map((l) => [l.scope + "/" + l.target, l.id]));
			const profiles = new Map(team.profiles.map((p) => [p.id, p]));
			return (
				<ui.column gap="s1">
					{drafts.map((d) => ui.draft(d.id))}
					{threads.map((t) => {
						const p = profiles.get(index.get("thread/" + t.id) || index.get("project/" + t.project));
						return p ? (
							<ui.row key={t.id} gap="s1" align="center">
								<ui.pressable label={"Open " + p.name} onClick={() => ui.openThread(t.id)}>
									{badge(p, 32, t.status === "working" ? 2 : 0)}
								</ui.pressable>
								<ui.box style={{ flex: 1 }}>{ui.thread(t.id)}</ui.box>
							</ui.row>
						) : (
							ui.thread(t.id)
						);
					})}
				</ui.column>
			);
		},
	});
	ui.header({
		id: "bud",
		render: ({ thread }) => {
			const team = read(),
				p = assigned(team, thread, job(thread)?.project || "");
			return p ? (
				<ui.pressable label={"Show " + p.name + "’s team"} onClick={() => ui.navTo("buds", "activity")}>
					{badge(p, 28, job(thread)?.mode || 0)}
				</ui.pressable>
			) : null;
		},
	});
	ui.messageAction({
		id: "remember",
		title: "Remember with Buds",
		icon: "brain",
		run: async ({ thread, message, selectedText }) => {
			try {
				const info = await call("ThreadInfo", { thread }),
					p = assigned(read(), thread, info.project);
				if (!p) throw Error("Assign a Bud to this thread first.");
				const note = (selectedText || message.text).trim();
				if (!note || note.length + String(p.memory || "").length + (p.memory ? 1 : 0) > 1000)
					throw Error("Select a shorter passage or free space in Behavior.");
				if (
					await ui.confirm({
						title: "Remember with " + p.name + "?",
						text: "Future agents assigned this Bud will receive this text.\n\n" + note,
						action: "Remember",
					})
				)
					changed(remember(String(p.id), note));
			} catch (e) {
				ui.notify(String(e));
			}
		},
	});
}
const drawn = new Map<string, ReturnType<typeof job>>();
const cards = new Map<string, ReturnType<typeof ui.timelineCard>>();
export function syncCards() {
	const recent = history().slice(0, 24);
	for (const [id, card] of cards)
		if (!recent.some((j) => j.thread === id)) {
			card.remove();
			cards.delete(id);
			drawn.delete(id);
		}
	for (const row of recent) {
		if (drawn.get(row.thread) === row) continue;
		drawn.set(row.thread, row);
		if (cards.has(row.thread)) {
			cards.get(row.thread)?.update();
			continue;
		}
		const thread = row.thread;
		cards.set(
			thread,
			ui.timelineCard(thread, {
				id: "activity",
				render: () => {
					const team = read(),
						current = job(thread),
						p = team.profiles.find((p) => p.id === current?.bud);
					if (!p || !current) return null;
					return (
						<ui.row align="center" gap="s2">
							{badge(p, 36, current.mode)}
							<ui.text weight={600}>{p.name}</ui.text>
							<ui.text tone="muted">{[current.progress, current.label].filter(Boolean).join(" · ")}</ui.text>
							{current.source ? <ui.link label="View original" href={"swarm://thread/" + current.source} /> : null}
						</ui.row>
					);
				},
			}),
		);
	}
}
