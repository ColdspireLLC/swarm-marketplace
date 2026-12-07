// What the user sees: beside a thread, the Simulators panel (the thread's
// own simulators first, their last screen and their live view, then every
// agent simulator, who has it and who waits), and the row above the
// composer while the thread holds one.
import { storage, ui, type Child, type Color } from "swarm";
import * as ops from "./ops";
import { PLATFORM_NAME } from "./ops";
import type { Slot } from "./pool";
import { info, key, liveLink, placed, pool, shots, slimOn, title, view } from "./state";
import { handBack, handBackKey, lend, loans, takeBack, takenOver, takeOver, takeOverKey } from "./control";
import { recording } from "./captures";
import { boot, current, markWatched, page, refreshIfStale } from "./mine";
import type { Device } from "./picker";
import { screenId } from "./where";

/** How long, said short: "3 min", "1 h 5 min". */
function lasted(since: number): string {
	const m = Math.max(0, Math.floor((ui.now() - since) / 60_000));
	return m < 1 ? "under a minute" : m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ""}`;
}

const line = { flexShrink: 1, minWidth: 0, textOverflow: "ellipsis", whiteSpace: "nowrap" } as const;

function ago(at: number) {
	const s = Math.max(0, (ui.now() - at) / 1000);
	return s < 60 ? "just now" : s < 3600 ? `${Math.floor(s / 60)} min ago` : `${Math.floor(s / 3600)} h ago`;
}

/** How a slot is, in a few words. */
function stateOf(s: Slot): string {
	const i = info(s);
	if (i.busy) return i.busy[0]!.toUpperCase() + i.busy.slice(1) + "…";
	if (i.problem && !s.holder) return "Failed";
	return i.booted ? (i.slim ? "Running, slim" : "Running") : "Shut down";
}

function screen(s: Slot, big: boolean, thumb = false, compact = false): Child {
	const k = shots.get(key(s));
	// On a phone the thread's own is smaller beside its words, and the pool's a row's thumbnail.
	const size = thumb ? { width: 26, height: 56 } : big && compact ? { width: 120, height: 260 } : s.platform === "ios" ? (big ? { width: 160, height: 346 } : { width: 40, height: 86 }) : big ? { width: 160, height: 356 } : { width: 40, height: 89 };
	return (
		<ui.box style={{ ...size, borderRadius: big ? 14 : 6, overflow: "hidden", backgroundColor: "black", border: "1px solid border", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
			{k ? <ui.image src={k.data} alt={`${info(s).name}'s last screen`} style={{ width: "100%", height: "100%", objectFit: "contain" }} /> : <ui.icon icon="mobile" style={{ width: 16, height: 16, color: "text3" }} />}
		</ui.box>
	);
}

/** Its machine, as ui.screen names it: a joined one's id, "server" for Swarm's own computer; none over ssh. */
function machineOf(s: Slot): string {
	const w = placed.get(s.platform);
	if (!w || w.ssh) return "";
	return w.machine ?? "server";
}

/**
 * A simulator the thread holds, or held last: live, in the panel, as bb's
 * side panel shows it (only watching while the agent drives it; Use it
 * takes it over), with how it is and what the user does with it. Where
 * Swarm can't show it live (over ssh), its last screenshot.
 */
function mineCard(s: Slot, thread: string, compact = false): Child {
	const i = info(s);
	const w = placed.get(s.platform);
	const k = shots.get(key(s));
	const machine = machineOf(s);
	const held = s.holder?.thread === thread;
	const serial = s.platform === "ios" ? i.udid : i.serial;
	const shown = machine && serial && i.booted ? screenId(machine, serial) : "";
	return (
		<ui.box key={key(s)} style={{ gap: compact ? 12 : 10 }}>
			<ui.box style={{ flexDirection: "row", gap: 8, alignItems: compact ? "center" : "flex-start" }}>
				<ui.box style={{ flex: 1, minWidth: 0, gap: 2 }}>
					<ui.text style={{ fontWeight: 600, ...line }}>{i.name}</ui.text>
					<ui.text style={compact ? { fontSize: "small", color: "text2" } : { fontSize: "small", color: "text2", ...line }}>{`${PLATFORM_NAME[s.platform]} · ${held ? (takenOver.has(key(s)) ? "you took over: the agent waits" : `${stateOf(s)}, ${lasted(s.holder!.since)}`) : "given back, kept for this thread"}${w ? ` · ${w.label}` : ""}`}</ui.text>
					{held && s.holder?.note ? <ui.text style={{ fontSize: "small", color: "text2" }}>{s.holder.note}</ui.text> : null}
				</ui.box>
				{held ? (
					takenOver.has(key(s)) ? (
						<ui.button label="Let the agent drive" icon="bot" kind="soft" size="sm" onClick={() => handBack(s)} />
					) : (
						<ui.button label="Take over" icon="hand" kind="soft" size="sm" onClick={() => takeOver(s)} />
					)
				) : null}
				{held ? <ui.iconButton icon="stop" label="Give it back: the agent's turn on it ends" onClick={() => ops.endTurn(s)} /> : null}
			</ui.box>
			{i.problem ? <ui.text style={{ fontSize: "small", color: "red" }}>{i.problem}</ui.text> : null}
			{shown && (ui.format ?? 0) >= 24 ? (
				// On a phone, narrower than the phone, so the whole of its screen is on the phone's.
				<ui.screen machine={machine} screen={shown} viewOnly={held && !takenOver.has(key(s)) ? "this thread's agent" : undefined} label={i.name} style={compact ? { alignSelf: "center", width: 190 } : { alignSelf: "center", width: "100%", maxWidth: 380 }} />
			) : (
				<ui.box style={{ flexDirection: "row", gap: 12, alignItems: "flex-start" }}>
					{screen(s, true, false, compact)}
					<ui.box style={{ flex: 1, minWidth: 0, gap: 6 }}>
						<ui.text style={{ fontSize: "small", color: "text2" }}>{i.booted ? (k ? `Its screen from ${ago(k.at)}.` : "Not looked at yet.") : "Shut down: the agent's next call boots it."}</ui.text>
						{i.booted ? <ui.button label="Look" icon="refresh" kind="ghost" onClick={() => ops.lookAt(s)} /> : null}
					</ui.box>
				</ui.box>
			)}
		</ui.box>
	);
}

/** The user's own simulator in a thread's panel: lent to it (with Take back), or there to lend. */
function yoursCard(thread: string, compact: boolean): Child {
	refreshIfStale(30_000);
	const l = loans.now;
	const lentHere = l?.thread === thread;
	// The one lent to the thread; else the one picked in this thread's panel, while it's there; else the page's.
	const pickedHere = (storage.get<Record<string, string>>("threadDevice") ?? {})[thread];
	const d: Device | undefined = lentHere ? l!.device : (page.devices.find((x) => x.id === pickedHere && !x.agent) ?? current());
	if (!d || d.agent) return null;
	const running = page.devices.find((x) => x.id === d.id)?.state === "Booted" || lentHere;
	const machine = page.machine[d.platform];
	const serial = d.platform === "ios" ? d.id : d.serial;
	const shown = running && machine && serial ? screenId(machine, serial) : "";
	const took = takenOver.has(`${d.platform}:0`);
	if (running) markWatched(d.id);
	return (
		<ui.box key="yours" style={{ gap: compact ? 12 : 10 }}>
			<ui.box style={{ flexDirection: "row", gap: 8, alignItems: "center" }}>
				<ui.box style={{ flex: 1, minWidth: 0, gap: 2 }}>
					{lentHere ? (
						<ui.text style={{ fontWeight: 600, ...line }}>{`Your ${d.name}`}</ui.text>
					) : (
						<ui.menu label={`Your ${d.name}`} kind="ghost" size="sm" search="Search your simulators" style={{ alignSelf: "flex-start", marginLeft: -8 }}>
							{() =>
								page.devices
									.filter((x) => !x.agent)
									.sort((a, b) => Number(b.state === "Booted") - Number(a.state === "Booted") || a.name.localeCompare(b.name, undefined, { numeric: true }))
									.map((x) => (
										<ui.item
											key={x.id}
											label={x.name}
											detail={`${x.os} · ${x.state === "Booted" ? "Running" : "Shut down: picking it boots it"}`}
											checked={x.id === d.id}
											onClick={() => {
												storage.set("threadDevice", { ...(storage.get<Record<string, string>>("threadDevice") ?? {}), [thread]: x.id });
												if (x.state === "Shutdown") void boot(x);
											}}
										/>
									))
							}
						</ui.menu>
					)}
					<ui.text style={{ fontSize: "small", color: "text2", ...line }}>{lentHere ? (took ? "Lent to this thread · you took over" : `Lent to this thread · ${lasted(l!.since)}`) : l ? `Lent to ${title(l.thread)}` : running ? "Yours: agents don't use it" : "Shut down"}</ui.text>
				</ui.box>
				{lentHere ? (
					<>
						{took ? <ui.button label="Let the agent drive" icon="bot" kind="soft" size="sm" onClick={() => handBackKey(`${d.platform}:0`)} /> : <ui.button label="Take over" icon="hand" kind="soft" size="sm" onClick={() => takeOverKey(`${d.platform}:0`)} />}
						<ui.button label="Take back" kind="primary" size="sm" onClick={() => takeBack()} />
					</>
				) : running && !l ? (
					<ui.button label="Lend to this thread" icon="mobile" kind="soft" size="sm" onClick={() => lend(thread, d)} />
				) : null}
			</ui.box>
			{lentHere ? <ui.text style={{ fontSize: "small", color: "text2" }}>Its agent uses your simulator, with your apps and data, in place of one of its own. It can't shut it down or erase it.</ui.text> : null}
			{shown && (ui.format ?? 0) >= 24 ? <ui.screen machine={machine} screen={shown} viewOnly={lentHere && !took ? "this thread's agent" : undefined} label={d.name} style={compact ? { alignSelf: "center", width: 190 } : { alignSelf: "center", width: "100%", maxWidth: 380 }} /> : null}
		</ui.box>
	);
}

/** A slot's state as a dot's colour: running, busy, failed, or shut down. */
function tone(s: Slot): Color {
	const i = info(s);
	if (i.busy) return "accent";
	if (i.problem && !s.holder) return "red";
	return i.booted ? "green" : "text3";
}

/** A row of the pool on a phone: a row of a card, its state a dot. */
function compactRow(s: Slot, thread: string): Child {
	const i = info(s);
	const who = s.holder ? (s.holder.thread === thread ? "This thread" : title(s.holder.thread)) : "Free";
	return (
		<ui.box key={key(s)} label={`${i.name}: ${who}, ${stateOf(s)}`} style={{ flexDirection: "row", gap: 12, alignItems: "center", minHeight: 64, padding: "8px 16px" }}>
			{screen(s, false, true)}
			<ui.box style={{ flex: 1, minWidth: 0, gap: 3 }}>
				<ui.text style={{ fontWeight: 500, ...line }}>{i.name}</ui.text>
				<ui.box style={{ flexDirection: "row", gap: 6, alignItems: "center", minWidth: 0 }}>
					<ui.box style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: tone(s), flexShrink: 0 }} />
					<ui.text style={{ fontSize: "small", color: "text2", ...line }}>{`${who} · ${stateOf(s)}`}</ui.text>
				</ui.box>
			</ui.box>
			{s.holder && s.holder.thread !== thread ? <ui.iconButton icon="stop" label={`End ${title(s.holder.thread)}'s hold on ${i.name}`} onClick={() => ops.endTurn(s)} /> : null}
		</ui.box>
	);
}

/** A card's fill on a phone: the background, 5% toward the text. */
const CARD = "color-mix(in srgb, text 5%, transparent)";

/** A section's heading on a phone: small, quiet, in its own case, as Swarm's; what follows it at its end. */
function heading(text: string, end?: Child): Child {
	return (
		<ui.box style={{ flexDirection: "row", alignItems: "center", gap: 6, paddingLeft: 4, minHeight: end ? 36 : undefined }}>
			<ui.text style={{ fontSize: "small", fontWeight: 500, color: "text3" }}>{text}</ui.text>
			{end ? <ui.spacer /> : null}
			{end}
		</ui.box>
	);
}

/**
 * The panel on a phone, a page over the thread whose bar names it: the
 * thread's simulators in a card each, then the agents' as rows of a card,
 * Look again at the first heading's end.
 */
function compactPanel(thread: string, mine: Slot[], others: Slot[], waiting: typeof pool.waiting): Child {
	const again = <ui.iconButton icon="refresh" label="Look at them again" onClick={() => ops.look()} />;
	// None of the user's to show, no heading over an empty card.
	const yours = loans.now?.thread === thread || !mine.length ? yoursCard(thread, true) : null;
	return (
		<ui.scroll style={{ flex: 1 }}>
			<ui.box style={{ padding: "12px 16px 24px", gap: 20 }}>
				{yours ? (
					<ui.box style={{ gap: 8 }}>
						{heading("Yours")}
						<ui.box style={{ borderRadius: "panel", backgroundColor: CARD, padding: 16 }}>{yours}</ui.box>
					</ui.box>
				) : null}
				{mine.length ? (
					<ui.box style={{ gap: 8 }}>
						{heading("This thread's", again)}
						{mine.map((s) => (
							<ui.box key={key(s)} style={{ borderRadius: "panel", backgroundColor: CARD, padding: 16 }}>
								{mineCard(s, thread, true)}
							</ui.box>
						))}
					</ui.box>
				) : null}
				{others.length ? (
					<ui.box style={{ gap: 8 }}>
						{heading("Agents' simulators", mine.length ? undefined : again)}
						<ui.box style={{ borderRadius: "panel", backgroundColor: CARD }}>
							{others.map((s, i) => (
								<ui.box key={key(s)}>
									{i ? <ui.box style={{ height: 1, marginLeft: 16 + 26 + 12, backgroundColor: "divider" }} /> : null}
									{compactRow(s, thread)}
								</ui.box>
							))}
						</ui.box>
					</ui.box>
				) : (
					<>
						{mine.length ? null : <ui.box style={{ alignSelf: "flex-end" }}>{again}</ui.box>}
						{empty()}
					</>
				)}
				{waiting.length ? <ui.text style={{ fontSize: "small", color: "text2", paddingLeft: 4 }}>{`Waiting: ${waiting.map((w) => `${title(w.thread)} (${w.platform === "ios" ? "iOS" : "Android"})`).join(", ")}`}</ui.text> : null}
			</ui.box>
		</ui.scroll>
	);
}

/** A row of the pool. */
function row(s: Slot, thread: string): Child {
	const i = info(s);
	const who = s.holder ? (s.holder.thread === thread ? "This thread" : title(s.holder.thread)) : "Free";
	return (
		<ui.box key={key(s)} style={{ flexDirection: "row", gap: 10, alignItems: "flex-start", padding: "s3 s2" }}>
			{screen(s, false)}
			<ui.box style={{ flex: 1, minWidth: 0, gap: 2 }}>
				<ui.text style={{ fontWeight: 500, ...line }}>{i.name}</ui.text>
				<ui.text style={{ fontSize: "small", color: "text2", ...line }}>{`${who} · ${stateOf(s)}`}</ui.text>
			</ui.box>
			{s.holder && s.holder.thread !== thread ? <ui.iconButton icon="stop" label={`End ${title(s.holder.thread)}'s hold on ${i.name}`} onClick={() => ops.endTurn(s)} /> : null}
		</ui.box>
	);
}

function empty(): Child {
	return (
		<ui.box style={{ alignSelf: "center", maxWidth: 320, padding: "s8 s4", gap: 6, alignItems: "center" }}>
			<ui.box style={{ width: 40, height: 40, borderRadius: "card", backgroundColor: "field", boxShadow: "inset 0 0 0 1px divider", alignItems: "center", justifyContent: "center", marginBottom: 4 }}>
				<ui.icon icon="mobile" style={{ width: 18, height: 18, color: "text2" }} />
			</ui.box>
			<ui.text style={{ fontWeight: 500, textAlign: "center" }}>No agent simulators yet</ui.text>
			<ui.text style={{ fontSize: "small", color: "text2", textAlign: "center" }}>{`An agent gets an iOS simulator or Android emulator of its own the first time it needs one${slimOn() ? ", slim" : ""}.`}</ui.text>
		</ui.box>
	);
}

export function registerPanel() {
	ui.panel({
		id: "simulators",
		title: "Simulators",
		icon: "mobile",
		render: ({ thread, args }) => {
			void view.v;
			const mine = pool.slots.filter((s) => s.holder?.thread === thread || (!s.holder && s.last === thread));
			const others = [...pool.slots].sort((a, b) => a.platform.localeCompare(b.platform) || a.n - b.n);
			const waiting = pool.waiting;
			if (args.compact === "1") return compactPanel(thread, mine, others, waiting);
			return (
				<ui.scroll style={{ flex: 1 }}>
					<ui.box style={{ padding: "s6", gap: 16 }}>
						<ui.box style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
							<ui.text style={{ fontWeight: 600 }}>Simulators</ui.text>
							<ui.spacer />
							<ui.iconButton icon="refresh" label="Look at them again" onClick={() => ops.look()} />
						</ui.box>
						{mine.map((s) => mineCard(s, thread))}
						{mine.length ? <ui.divider /> : null}
						{loans.now?.thread === thread || !mine.length ? yoursCard(thread, false) : null}
						{loans.now?.thread === thread || !mine.length ? <ui.divider /> : null}
						{others.length ? (
							<ui.box style={{ gap: 4 }}>
								<ui.text style={{ fontSize: "small", fontWeight: 600, color: "text2" }}>Agents' simulators</ui.text>
								{others.map((s) => row(s, thread))}
							</ui.box>
						) : (
							empty()
						)}
						{waiting.length ? <ui.text style={{ fontSize: "small", color: "text2" }}>{`Waiting: ${waiting.map((w) => `${title(w.thread)} (${w.platform === "ios" ? "iOS" : "Android"})`).join(", ")}`}</ui.text> : null}
					</ui.box>
				</ui.scroll>
			);
		},
	});

	ui.context({
		id: "simulators",
		title: "Simulators",
		icon: "mobile",
		group: "simulators",
		summary: ({ thread }) => {
			void view.v;
			const mine = pool.heldBy(thread);
			const waits = pool.waiting.filter((w) => w.thread === thread);
			const lent = loans.now?.thread === thread ? loans.now : null;
			const rec = recording.now?.thread === thread ? recording.now : null;
			if (!mine.length && !waits.length && !lent) return null;
			if (rec) {
				return (
					<ui.box label={`Recording ${rec.device.name}`} style={{ flexDirection: "row", gap: 6, alignItems: "center", minWidth: 0 }}>
						<ui.box style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: "red", animation: { name: "pulse" }, flexShrink: 0 }} />
						<ui.text style={{ fontWeight: 500, color: "red", flexShrink: 0 }}>Recording</ui.text>
						<ui.text style={{ fontWeight: 500, ...line }}>{rec.device.name}</ui.text>
						<ui.text style={{ color: "text3", flexShrink: 0, fontVariantNumeric: "tabular-nums" }}>{`${Math.floor((ui.now(1000) - rec.at) / 60000)}:${String(Math.floor(((ui.now(1000) - rec.at) / 1000) % 60)).padStart(2, "0")}`}</ui.text>
					</ui.box>
				);
			}
			if (lent && !mine.length) {
				return (
					<ui.box label={`Using your ${lent.device.name}, lent`} style={{ flexDirection: "row", gap: 6, alignItems: "center", minWidth: 0 }}>
						<ui.text style={{ fontWeight: 500, color: "accent", flexShrink: 0 }}>Using your</ui.text>
						<ui.text style={{ fontWeight: 500, ...line }}>{lent.device.name}</ui.text>
						<ui.text style={{ color: "text3", flexShrink: 0 }}>{`lent ${lasted(lent.since)} ago`}</ui.text>
					</ui.box>
				);
			}
			const s = mine[0];
			const verb = s ? (info(s).busy ? info(s).busy[0]!.toUpperCase() + info(s).busy.slice(1) : takenOver.has(key(s)) ? "You took over" : s.running ? "Using" : "Holding") : "Waiting for";
			const name = s ? info(s).name : waits[0]!.platform === "ios" ? "an iOS simulator" : "an Android emulator";
			return (
				<ui.box label={`${verb} ${name}`} style={{ flexDirection: "row", gap: 6, alignItems: "center", minWidth: 0 }}>
					<ui.text style={{ fontWeight: 500, color: s ? (s.running || info(s).busy ? "accent" : "text2") : "amber", flexShrink: 0 }}>{verb}</ui.text>
					<ui.text style={{ fontWeight: 500, ...line }}>{name}</ui.text>
					{s ? <ui.text style={{ color: "text3", flexShrink: 0 }}>{`${lasted(s.holder!.since)} · goes back when this turn ends`}</ui.text> : null}
					{mine.length > 1 ? <ui.text style={{ color: "text3", flexShrink: 0 }}>{`+${mine.length - 1}`}</ui.text> : null}
				</ui.box>
			);
		},
		badge: ({ thread }) => {
			void view.v;
			const s = pool.heldBy(thread).find((x) => x.running > 0);
			return s ? <ui.box label="Live" style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: "accent", animation: { name: "pulse" } }} /> : null;
		},
		action: ({ thread }) => {
			void view.v;
			const mine = pool.heldBy(thread);
			if (!mine.length && loans.now?.thread === thread) return <ui.button label="Take back" size="sm" kind="ghost" onClick={() => takeBack()} />;
			if (!mine.length) return null;
			const w = placed.get(mine[0]!.platform);
			const live = w ? liveLink(w, mine[0]!, title(thread)) : "";
			return live ? <ui.iconButton icon="eye" label={`Watch ${info(mine[0]!).name} live`} href={live} /> : <ui.iconButton icon="stop" label="Give this thread's simulators back" onClick={() => mine.forEach((s) => ops.endTurn(s))} />;
		},
	});
}
