// The shapes the page takes while what it shows is read: each view's,
// laid out as the view lays itself out (its search, its cards, its rows
// and their meters and badges), in bones that shimmer, so what's read
// takes their place without a jump.
import { ui, type Child, type Style } from "swarm";
import { columnStyle, paneCard, phone, phoneCard, type GraphPlace } from "./view";

/** A bone: a line of text or a mark still to come. */
export const bone = (width: number | `${number}%`, height = 10, style?: Style): Child => (
	<ui.box style={{ width, height, flexShrink: 0, borderRadius: height >= 20 ? 6 : 4, backgroundColor: "hover", animation: { name: "shimmer" }, ...style }} />
);

/**
 * A choice still being read, in a form: a bone where the select will be,
 * in a box of the select's height, so the form is the size it will be
 * from the first and nothing under it moves as the choices come.
 */
export const pickBone = (width: number | `${number}%` = 150): Child => (
	<ui.box label="Loading" style={{ height: phone.on ? 32 : 24, justifyContent: "center", alignSelf: "stretch" }}>{bone(width, 9)}</ui.box>
);

/** A card as the page draws one: Swarm's, or a phone's. */
const card = (children: Child, style?: Style): Child =>
	phone.on ? <ui.box style={{ ...phoneCard, ...style }}>{children}</ui.box> : <ui.card padding="s0" gap="s0" style={style}>{children}</ui.card>;

/** Rows of a list: an icon, a name over a line of detail, then (as the real rows have) meters and a badge. */
export function rowBones(widths: number[], end: { meters?: boolean; badge?: boolean; chevron?: boolean } = { badge: true }): Child {
	return card(
		widths.map((w, i) => (
			<ui.box key={i} style={{ flexDirection: "row", gap: 10, alignItems: "center", padding: phone.on ? "10 14" : "s4 s5", minHeight: phone.on ? 56 : 51, borderTop: i ? "1px solid divider" : undefined }}>
				{bone(15, 15, { borderRadius: 4 })}
				<ui.box style={{ flex: 1, minWidth: 0, gap: 7 }}>
					{bone(`${w}%`)}
					{bone(`${Math.round(w * 0.75)}%`, 8)}
				</ui.box>
				{end.meters && !phone.on
					? [0, 1].map((m) => (
							<ui.box key={`m${m}`} style={{ width: 70, gap: 6 }}>
								{bone(40, 8)}
								{bone("100%", 6, { borderRadius: 3 })}
							</ui.box>
						))
					: null}
				{end.badge ? bone(54, 18, { borderRadius: 4 }) : null}
				{end.chevron ? bone(10, 10) : null}
			</ui.box>
		)),
	);
}

/** A section: its heading's bone over its rows. */
export const sectionBones = (heading: number, rows: Child): Child => (
	<ui.box style={{ gap: 8 }}>
		{bone(heading, 9, { marginLeft: phone.on ? 4 : 0 })}
		{rows}
	</ui.box>
);

/** The overview's figures: four in a row, or two by two on a phone. */
export function statsBones(): Child {
	const cell = (i: number) => (
		<ui.box key={i} style={{ flex: 1, minWidth: 0, padding: phone.on ? "12 14" : "s4 s5", gap: 8, ...(phone.on ? phoneCard : {}) }}>
			{bone(44, 18)}
			{bone(70, 8)}
			{bone("100%", 6, { borderRadius: 3, marginTop: 2 })}
		</ui.box>
	);
	if (phone.on)
		return (
			<ui.box style={{ gap: 8 }}>
				<ui.box style={{ flexDirection: "row", gap: 8 }}>{[cell(0), cell(1)]}</ui.box>
				<ui.box style={{ flexDirection: "row", gap: 8 }}>{[cell(2), cell(3)]}</ui.box>
			</ui.box>
		);
	return card(
		[0, 1, 2, 3].map((i) => [i ? <ui.box key={`l${i}`} style={{ width: 1, alignSelf: "stretch", backgroundColor: "divider" }} /> : null, cell(i)]),
		{ flexDirection: "row" },
	);
}

/** CPU, memory and disk, each a figure over its meter, in a card. */
export function usageBones(count: number): Child {
	return (
		<ui.card padding={phone.on ? "s4 s5" : "s5 s6"} gap="s5" style={{ flexDirection: phone.on ? "column" : "row" }}>
			{Array.from({ length: count }, (_, i) => (
				<ui.box key={i} style={{ flex: 1, minWidth: 0, gap: 8 }}>
					<ui.box style={{ flexDirection: "row", justifyContent: "space-between" }}>
						{bone(46, 9)}
						{bone(30, 11)}
					</ui.box>
					{bone("100%", 6, { borderRadius: 3 })}
					{bone(90, 8)}
				</ui.box>
			))}
		</ui.card>
	);
}

/** Facts: a label, then its value. */
export function factBones(widths: number[]): Child {
	return card(
		widths.map((w, i) => (
			<ui.box key={i} style={{ flexDirection: phone.on ? "column" : "row", gap: phone.on ? 6 : 12, alignItems: phone.on ? "flex-start" : "center", minHeight: phone.on ? 52 : 30, padding: phone.on ? "10 14" : "0 s5", justifyContent: phone.on ? "center" : "flex-start", borderTop: i ? "1px solid divider" : undefined }}>
				<ui.box style={{ width: phone.on ? undefined : 120, flexShrink: 0 }}>{bone(phone.on ? 60 : [64, 80, 52, 70][i % 4]!, 8)}</ui.box>
				<ui.box style={{ flex: 1, minWidth: 0 }}>{bone(`${w}%`, 9)}</ui.box>
			</ui.box>
		)),
	);
}

/** A graph while its points are read: its title and value, and a faint line where its will be. */
export function graphBones(key: string, place: GraphPlace = "column"): Child {
	const W = 300;
	const H = place === "half" || phone.on ? 90 : 112;
	let d = `M0 ${H * 0.62}`;
	for (let i = 1; i <= 24; i++) d += `L${(i / 24) * W} ${H * (0.62 - 0.14 * Math.sin(i / 3.2) - 0.06 * Math.sin(i / 1.3))}`;
	return (
		<ui.card key={key} padding={phone.on ? "s5 s5 s4" : "s5 s6 s4"} gap="s4" style={{ minWidth: 0, ...(place === "pane" && !phone.on ? paneCard : {}) }}>
			<ui.box style={{ gap: 7 }}>
				{bone(52, 9)}
				{bone(74, 18)}
			</ui.box>
			<ui.box style={{ animation: { name: "shimmer" }, gap: 6 }}>
				<ui.canvas width={W} height={H} fit="stretch" label="" draw={(g) => {
					g.line(0, H * 0.25, W, H * 0.25, { stroke: "divider", lineWidth: 1 });
					g.line(0, H - 1, W, H - 1, { stroke: "divider", lineWidth: 1 });
					g.path(`${d}L${W} ${H}L0 ${H}Z`, { fill: "hover", opacity: 0.6 });
				}} style={{ width: "100%", height: H }} />
				<ui.box style={{ flexDirection: "row", justifyContent: "space-between" }}>
					{bone(28, 7)}
					{bone(28, 7)}
				</ui.box>
			</ui.box>
		</ui.card>
	);
}

/** A row of tabs or choices, as the segmented control draws them, its track rounded as a button. */
export const tabBones = (count: number): Child => (
	<ui.box style={{ flexDirection: "row", gap: 2, padding: 2, borderRadius: "button", backgroundColor: "field", alignSelf: phone.on ? "stretch" : "flex-start" }}>
		{Array.from({ length: count }, (_, i) => (
			<ui.box key={i} style={{ flex: phone.on ? 1 : undefined, padding: "6 10", alignItems: "center" }}>{bone(phone.on ? "70%" : [52, 58, 64, 48, 44][i % 5]!, 8)}</ui.box>
		))}
	</ui.box>
);

/** A log while it's read: monospace lines of their lengths. */
export function logBones(lines = 6): Child {
	return (
		<ui.box style={{ gap: 8, padding: "s4 s5", borderRadius: "card", backgroundColor: "field", minHeight: 80 }}>
			{Array.from({ length: lines }, (_, i) => (
				<ui.box key={i} style={{ flexDirection: "row", gap: 12 }}>
					{bone(12, 8)}
					{bone(`${[72, 48, 85, 60, 38, 66, 54, 80][i % 8]}%`, 8)}
				</ui.box>
			))}
		</ui.box>
	);
}

/** The search over a view, rounded as Swarm's search is. */
const searchBones = (): Child => bone("100%", phone.on ? 36 : 28, { borderRadius: "button" });

/** A view's whole shape, in the page's column, for what's read before it shows. */
function column(children: Child, search = true): Child {
	return (
		<ui.box style={{ flexGrow: 1, minHeight: 0, overflow: "hidden" }}>
			<ui.box style={{ ...columnStyle(), paddingTop: phone.on ? 8 : 20, gap: phone.on ? 20 : 16 }}>
				{search ? searchBones() : null}
				{children}
			</ui.box>
		</ui.box>
	);
}

export const overviewBones = (): Child =>
	column([
		statsBones(),
		sectionBones(90, rowBones([46, 38], { meters: true, badge: true })),
		sectionBones(80, rowBones([34, 40, 28], { meters: true, badge: true })),
		sectionBones(86, rowBones([52, 44, 60], { badge: true, chevron: true })),
	]);

export const guestsBones = (): Child => column([tabBones(4), sectionBones(40, rowBones([30, 42, 36, 48, 26, 40], { meters: true, badge: true }))]);

export const tasksBones = (): Child => column([sectionBones(40, rowBones([44, 52, 38, 60, 48, 40, 56], { badge: true, chevron: true }))]);

export const storageBones = (): Child => column(rowBones([24, 34, 28], { meters: true }), false);

export const backupsBones = (): Child => column([bone(220, 9), rowBones([30, 40, 26, 46, 34], { badge: true })]);

/** A node's page: its state and actions, its tabs, its use, its facts and its graphs. */
export const nodeBones = (): Child =>
	column(
		[
			<ui.box key="head" style={{ flexDirection: "row", gap: 8, alignItems: "center" }}>
				{bone(50, 18, { borderRadius: 4 })}
				{bone(150, 9)}
				<ui.spacer />
				{bone(72, 26, { borderRadius: "button" })}
			</ui.box>,
			tabBones(4),
			usageBones(phone.on ? 2 : 4),
			factBones([60, 24, 18, 22, 40, 52]),
		],
		false,
	);

/** A guest's pane while it's read: its name, state, actions, tabs, use and graphs. */
export function guestBones(): Child {
	return (
		<ui.box style={{ flexGrow: 1, minHeight: 0, overflow: "hidden", padding: phone.on ? "8 16 32" : "s6 s7 s7", gap: 14 }}>
			<ui.box style={{ gap: 8 }}>
				<ui.box style={{ flexDirection: "row", gap: 8, alignItems: "center" }}>
					{bone(18, 18, { borderRadius: 4 })}
					{bone(140, 20)}
					{bone(36, 20)}
				</ui.box>
				<ui.box style={{ flexDirection: "row", gap: 8 }}>
					{bone(56, 18, { borderRadius: 4 })}
					{bone(150, 9, { alignSelf: "center" })}
				</ui.box>
			</ui.box>
			<ui.box style={{ flexDirection: "row", gap: 8 }}>
				{[86, 96, 82].map((w, i) => (
					<ui.box key={i} style={phone.on ? { flex: 1 } : undefined}>
						{bone(phone.on ? "100%" : w, phone.on ? 36 : 28, { borderRadius: "button" })}
					</ui.box>
				))}
			</ui.box>
			{tabBones(phone.on ? 5 : 5)}
			{usageBones(2)}
			{factBones([30, 40, 52])}
			{graphBones("gb-cpu", "pane")}
		</ui.box>
	);
}
