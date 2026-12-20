// The sidebar's foot: every Bud's schedule in one list, and the team's
// memory, notes per project that the Buds chosen are given.
import { ui, type Child } from "swarm";
import { nextRun, pauseWake, removeWake, when, wakes } from "../bot/schedules";
import { bots, profileOf } from "../bot/store";
import { USER } from "../bot/bots";
import { shared, updateNotes } from "../collaboration";
import { read } from "../team";
import { Face, accentAction, card, goBud, page, projectOptions, run, session, sid, wakeWords } from "./parts";

export function schedulesPage(compact: boolean): Child {
	const list = [...wakes.list].sort((a, b) => nextRun(a).getTime() - nextRun(b).getTime());
	return page(
		<>
			<ui.column gap="s1">
				{compact ? null : (
					<ui.text weight={600} style={{ fontSize: 26, letterSpacing: "-.02em" }}>
						Schedules
					</ui.text>
				)}
				<ui.text tone="muted">What wakes your Buds on their own. A Bud can set its own; add one from its page.</ui.text>
			</ui.column>
			{list.length ? (
				<ui.column style={{ ...card, padding: 0, gap: 0 }}>
					{list.map((w, i) => {
						const b = bots.get(w.bud);
						const p = b && profileOf(b);
						if (!b || !p) return null;
						return (
							<ui.row
								key={w.id}
								align="center"
								gap="s3"
								style={{ padding: compact ? "12 12" : "12 16", borderTop: i ? "1px solid divider" : undefined }}
							>
								<ui.pressable label={`${b.name}'s page`} onClick={() => goBud(b.id, b.name, compact)} style={{ flexShrink: 0 }}>
									<Face p={p} size={36} mood="resting" still />
								</ui.pressable>
								<ui.column grow={1} style={{ minWidth: 0 }} gap="s1">
									<ui.row gap="s2" align="center">
										<ui.text weight={600}>{b.name}</ui.text>
										<ui.text size="small" tone="muted">
											{when(w)}
										</ui.text>
									</ui.row>
									<ui.text size="small" tone="muted" maxLines={2}>
										{w.task}
									</ui.text>
									<ui.text size="small" tone={w.paused ? "faint" : "muted"}>
										{w.paused ? "Paused" : wakeWords(nextRun(w)).replace("Wakes", "Next")}
									</ui.text>
								</ui.column>
								<ui.toggle tooltip={`${b.name}, ${when(w)}`} checked={!w.paused} onChange={(v) => pauseWake(w.id, !v)} />
								{compact ? null : <ui.iconButton icon="trash" label="Remove" onClick={() => removeWake(w.id, USER)} />}
							</ui.row>
						);
					})}
				</ui.column>
			) : (
				<ui.column style={{ ...card, alignItems: "center", padding: 28 }}>
					<ui.icon icon="calendar" tone="muted" />
					<ui.text weight={600}>Nothing on a schedule</ui.text>
					<ui.text tone="muted" size="small" style={{ textAlign: "center", maxWidth: 360 }}>
						Ask a Bud to check something every morning and it sets its own, or add one on its page.
					</ui.text>
				</ui.column>
			)}
		</>,
		compact,
		820,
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
			<ui.column gap="s1">
				{compact ? null : (
					<ui.text weight={600} style={{ fontSize: 26, letterSpacing: "-.02em" }}>
						Team memory
					</ui.text>
				)}
				<ui.text tone="muted">What every Bud you choose in a project, or in none, is told with its own rules.</ui.text>
			</ui.column>
			<ui.select
				label="Project"
				kind="field"
				value={project}
				options={projectOptions()}
				onChange={(v) => {
					notes.project = v;
					notes.edited = false;
				}}
			/>
			<ui.column gap="s2">
				<ui.row align="center">
					<ui.text weight={550}>Notes</ui.text>
					<ui.spacer />
					<ui.text size="small" tone={cur.text.length > 2000 ? "red" : "muted"}>
						{`${cur.text.length} / 2,000`}
					</ui.text>
				</ui.row>
				<ui.field
					key={project}
					multiline
					value={cur.text}
					placeholder="Lead with user-facing changes. Never quote ticket numbers."
					onChange={(v) => set({ text: v })}
					style={{ height: 160 }}
				/>
			</ui.column>
			<ui.column gap="s2">
				<ui.text weight={550}>Given to</ui.text>
				<ui.row gap="s2" wrap>
					{t.profiles.map((p) => {
						const on = cur.ids.includes(sid(p));
						return (
							<ui.pressable
								key={sid(p)}
								label={p.name}
								role="checkbox"
								checked={on}
								onClick={() => set({ ids: on ? cur.ids.filter((id) => id !== sid(p)) : [...cur.ids, sid(p)] })}
								style={{
									flexDirection: "row",
									alignItems: "center",
									gap: 6,
									padding: "4 12 4 4",
									minHeight: compact ? 44 : 38,
									borderRadius: "button",
									borderWidth: 1,
									borderColor: on ? "accent" : "border",
									backgroundColor: on ? "accentSoft" : "transparent",
								}}
							>
								<Face p={p} size={30} mood={bots.has(sid(p)) ? "resting" : "new"} still />
								<ui.text weight={on ? 600 : 450}>{p.name}</ui.text>
								{on ? <ui.icon icon="check" tone="accent" size="sm" /> : null}
							</ui.pressable>
						);
					})}
				</ui.row>
			</ui.column>
			<ui.row>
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
		720,
	);
}
