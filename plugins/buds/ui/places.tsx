// The sidebar's foot: every Bud's schedule in one list, and the team's
// memory, notes per project that the Buds chosen are given.
import { ui, type Child } from "swarm";
import { nextRun, pauseWake, removeWake, when, wakes } from "../bot/schedules";
import { bots, profileOf } from "../bot/store";
import { USER } from "../bot/bots";
import { shared, updateNotes } from "../collaboration";
import { openSection } from "./bud";
import { read } from "../team";
import { Face, accentAction, empty, intro, labelled, page, projectOptions, row, rows, run, session, sid, wakeWords } from "./parts";

export function schedulesPage(compact: boolean): Child {
	const list = [...wakes.list].sort((a, b) => nextRun(a).getTime() - nextRun(b).getTime());
	return page(
		<>
			{intro("What wakes your Buds on their own. A Bud can set its own, and its page adds one.")}
			{list.length
				? rows(
						list.map((w) => {
							const b = bots.get(w.bud);
							const p = b && profileOf(b);
							if (!b || !p) return null;
							return row({
								title: w.task,
								detail: `${b.name} · ${when(w)} · ${w.paused ? "Paused" : wakeWords(nextRun(w)).replace("Wakes", "Next")}`,
								lead: (
									<ui.pressable label={`${b.name}'s schedule`} onClick={() => openSection(b, "Schedule", compact)} style={{ flexShrink: 0 }}>
										<Face p={p} b={b} size={compact ? 36 : 28} still />
									</ui.pressable>
								),
								end: (
									<ui.row align="center" gap="s2">
										{compact ? null : <ui.iconButton icon="trash" label="Remove" onClick={() => removeWake(w.id, USER)} />}
										<ui.toggle tooltip={`${b.name}, ${when(w)}`} checked={!w.paused} onChange={(v) => pauseWake(w.id, !v)} />
									</ui.row>
								),
								compact,
							});
						}),
						compact,
					)
				: empty("calendar", "Nothing on a schedule", "Ask a Bud to check something every morning, or add one on its page.", compact)}
		</>,
		compact,
	);
}

// The project chosen ("" is the Buds in no project's) and what the user
// typed for it (edited, of), until saved or another is chosen: each
// window's own.
const notes = ui.store({ project: "", text: "", ids: [] as string[], edited: false, of: "" }, { window: true });

export function memoryPage(compact: boolean): Child {
	const t = read();
	const project = notes.project;
	// Until the user changes them, the notes as kept; written only by what the user does.
	const kept = shared(project);
	const mine = notes.edited && notes.of === project;
	const cur = mine ? { text: notes.text, ids: notes.ids } : { text: kept.text, ids: kept.ids };
	const set = (patch: Partial<{ text: string; ids: string[] }>) =>
		Object.assign(notes, mine ? {} : { of: project, text: kept.text, ids: kept.ids, edited: true }, patch);
	return page(
		<>
			{intro("What every Bud you choose in a project, or in none, is told with its own rules.")}
			{labelled(
				"Project",
				<ui.select
					label="Project"
					kind="field"
					value={project}
					options={projectOptions()}
					onChange={(v) => {
						notes.project = v;
						notes.edited = false;
					}}
				/>,
			)}
			{labelled(
				"Notes",
				<ui.field
					key={project}
					multiline
					value={cur.text}
					placeholder="Lead with user-facing changes. Never quote ticket numbers."
					onChange={(v) => set({ text: v })}
					style={{ height: 160, width: "100%" }}
				/>,
				<ui.text size="small" tone={cur.text.length > 2000 ? "red" : "faint"}>
					{`${cur.text.length} / 2,000`}
				</ui.text>,
			)}
			{t.profiles.length
				? labelled(
						"Given to",
						rows(
							t.profiles.map((p) => {
								const on = cur.ids.includes(sid(p));
								return row({
									title: p.name,
									detail: p.role ? String(p.role) : undefined,
									lead: <Face p={p} b={bots.get(sid(p))} size={28} still />,
									end: (
										<ui.toggle
											tooltip={p.name}
											checked={on}
											onChange={() => set({ ids: on ? cur.ids.filter((id) => id !== sid(p)) : [...cur.ids, sid(p)] })}
										/>
									),
									compact,
								});
							}),
							compact,
						),
					)
				: null}
			<ui.row>
				<ui.spacer />
				{accentAction(
					"Save",
					() =>
						run(async () => {
							await updateNotes(read(), { project, text: cur.text, ids: cur.ids });
							notes.edited = false;
							ui.toast("Team memory saved");
						}),
					session.pending || cur.text.length > 2000,
					undefined,
					compact,
				)}
			</ui.row>
		</>,
		compact,
	);
}
