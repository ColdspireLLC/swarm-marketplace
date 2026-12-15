// The parts the page is built of, in Swarm's look (as Coolify's and
// Proxmox's plugins have them), and what Stripe's dashboard adds: figures
// with their change, charts of a range, an id to copy, and an object's JSON.
import { ui, type Child, type ColorValue, type IconName, type Style } from "swarm";
import * as api from "./stripe";

/**
 * Whether the surface being drawn is a phone's (args.compact "1"). Each
 * render sets it as it starts; renders run one at a time, so the parts
 * below read it while they're built.
 */
export const phone = { on: false };
export const setPhone = (args: { compact?: string }) => void (phone.on = args.compact === "1");

/** A phone's card: a shade off the page, rounded, no border and no clip (a clip under Android's stretch costs a mask pass a frame). */
export const phoneCard: Style = { backgroundColor: "color-mix(in srgb, text 5%, transparent)", borderRadius: "panel" };

export const faint: Style = { fontSize: "small", color: "text3", whiteSpace: "nowrap" };
export const line: Style = { flexShrink: 1, minWidth: 0, textOverflow: "ellipsis", whiteSpace: "nowrap" };
const desktopColumn: Style = { maxWidth: 760, width: "100%", alignSelf: "center", paddingLeft: 32, paddingRight: 32 };
const phoneColumn: Style = { width: "100%", paddingLeft: 16, paddingRight: 16 };
/** The page's column: centred on a desktop, the screen's width less 16 each side on a phone. */
export const columnStyle = (): Style => (phone.on ? phoneColumn : desktopColumn);
export const column: Style = desktopColumn;
export const top: Style = { flexDirection: "row", height: 44, flexShrink: 0, alignItems: "center", gap: 6, paddingLeft: 12, paddingRight: 8 };
export const heading: Style = { fontSize: "small", fontWeight: 600, color: "text2" };
const desktopRow: Style = { flexDirection: "row", width: "100%", gap: 10, alignItems: "center", padding: "s4 s5", hover: { backgroundColor: "hover" }, checked: { backgroundColor: "selected" }, transition: { duration: 120, colors: true } };
const phoneRow: Style = { flexDirection: "row", width: "100%", gap: 12, alignItems: "center", minHeight: 56, padding: "10 14", active: { backgroundColor: "hover" }, checked: { backgroundColor: "selected" }, transition: { duration: 120, colors: true } };
/** A row of a list: a finger's height on a phone. */
export const rowOf = (): Style => (phone.on ? phoneRow : desktopRow);
export const rowStyle: Style = desktopRow;
/** A line of a row that gives way to what's beside it, ellipsized, on a phone; as it was on a desktop. */
export const fitted = (s: Style): Style => (phone.on ? { ...s, flexShrink: 1, minWidth: 0, textOverflow: "ellipsis", whiteSpace: "nowrap" } : s);

/** A state as Swarm's badge: Running in green, Failed in red. */
export const badge = (tone: api.Tone | "accent", label: string): Child => (
	<ui.tag tone={tone} style={{ flexShrink: 0 }}>
		{label}
	</ui.tag>
);

/** A state as a dot of its tone, the word in its label: what the composer's row shows in place of a badge. */
export const dot = (tone: api.Tone | "accent", label: string, live = false): Child => (
	<ui.box label={label} style={{ width: 6, height: 6, borderRadius: 3, flexShrink: 0, backgroundColor: tone === "muted" ? "text3" : tone, ...(live ? { animation: { name: "pulse" } } : {}) }} />
);

export function empty(icon: IconName, title: string, sub = "", action?: Child): Child {
	return (
		<ui.box style={{ marginTop: "auto", marginBottom: "auto", alignSelf: "center", maxWidth: 340, padding: 16, gap: 6, alignItems: "center" }}>
			<ui.icon icon={icon} style={{ width: 22, height: 22, color: "text3", marginBottom: 4 }} />
			<ui.text style={{ fontWeight: 500, textAlign: "center" }}>{title}</ui.text>
			{sub ? <ui.text style={{ fontSize: "small", color: "text2", textAlign: "center" }}>{sub}</ui.text> : null}
			{action ? <ui.box style={{ marginTop: 8 }}>{action}</ui.box> : null}
		</ui.box>
	);
}

export function skeleton(widths: number[]): Child {
	const bar: Style = { height: 10, borderRadius: 4, backgroundColor: "hover", animation: { name: "shimmer", duration: 1400, iterationCount: "infinite" } };
	return (
		<ui.box style={{ flexGrow: 1, overflow: "hidden", padding: 12, gap: 12 }}>
			{widths.map((w, i) => (w ? <ui.box key={i} style={{ ...bar, width: `${w}%` }} /> : <ui.box key={i} style={{ height: 10 }} />))}
		</ui.box>
	);
}

/** What shows while something's read: a small spinner and a word, where it will be. */
export function loading(what = "Loading…", big = false): Child {
	return (
		<ui.box style={{ flexDirection: "row", gap: 8, alignItems: "center", justifyContent: "center", padding: big ? 48 : 20, ...(big ? { flexGrow: 1 } : {}) }}>
			<ui.spinner />
			<ui.text style={{ fontSize: "small", color: "text3" }}>{what}</ui.text>
		</ui.box>
	);
}

/** Swarm's refresh: busy turns its icon, not the button. */
export const refresh = (reading: boolean, run: () => unknown, label = "Refresh"): Child => <ui.iconButton icon="refresh" label={label} busy={reading} onClick={run} />;

/** Rows in Swarm's card, a line between each and the next; on a phone, the phone's card, its lines inset. */
export const list = (items: Child[]): Child =>
	phone.on ? (
		<ui.box style={phoneCard}>{items.flatMap((row, i) => (i === 0 ? [row] : [<ui.box key={`line-${i}`} style={{ height: 1, marginLeft: 14, backgroundColor: "divider" }} />, row]))}</ui.box>
	) : (
		<ui.card padding="s0" gap="s0">
			{items.flatMap((row, i) => (i === 0 ? [row] : [<ui.divider key={`line-${i}`} />, row]))}
		</ui.card>
	);

export function problem(text: string): Child {
	return (
		<ui.box style={{ flexDirection: "row", gap: "s4", alignItems: "flex-start", padding: "s4 s5", borderRadius: "card", backgroundColor: "redSoft" }}>
			<ui.icon icon="alert-circle" style={{ width: 15, height: 15, color: "red", flexShrink: 0 }} />
			<ui.text style={{ flex: 1, minWidth: 0 }} selectable>
				{text}
			</ui.text>
		</ui.box>
	);
}

/** Swarm's own search field: Escape and × clear it. */
export const searchField = (key: string, value: string, placeholder: string, set: (v: string) => void): Child => <ui.search key={key} value={value} placeholder={placeholder} onChange={set} />;

/** A phone's section heading, as Swarm's: small, medium, faint, sentence case. */
const phoneHeading: Style = { fontSize: "small", fontWeight: 500, color: "text3", paddingLeft: 4 };

/** A section's heading, with what acts on it at its end. */
export const sectionHead = (title: string, ...end: Child[]): Child => (
	<ui.box style={{ flexDirection: "row", alignItems: "center", minHeight: phone.on ? 28 : 24, gap: 4 }}>
		<ui.text style={phone.on ? phoneHeading : heading}>{title}</ui.text>
		<ui.spacer />
		{end}
	</ui.box>
);

/** A row of facts: what it is, then its value; on a phone, the label above its value. */
export const fact = (label: string, value: Child): Child =>
	phone.on ? (
		<ui.box key={label} style={{ gap: 4, padding: "10 14", minHeight: 52, justifyContent: "center" }}>
			<ui.text style={faint}>{label}</ui.text>
			<ui.box style={{ minWidth: 0, flexDirection: "row", gap: 6, alignItems: "center", flexWrap: "wrap" }}>{value}</ui.box>
		</ui.box>
	) : (
	<ui.box key={label} style={{ flexDirection: "row", gap: 12, alignItems: "center", minHeight: 30, padding: "0 s5" }}>
		<ui.text style={{ ...faint, width: 120, flexShrink: 0 }}>{label}</ui.text>
		<ui.box style={{ flex: 1, minWidth: 0, flexDirection: "row", gap: 6, alignItems: "center", flexWrap: "wrap", paddingTop: 4, paddingBottom: 4 }}>{value}</ui.box>
	</ui.box>
	);

/** How full something is, as a bar: amber past 80%, red past 90%. */
export function meter(f: number | undefined, tone?: "accent" | "green" | "amber" | "red" | "violet"): Child {
	const v = f === undefined || !isFinite(f) ? 0 : Math.max(0, Math.min(1, f));
	const t = tone ?? (v >= 0.9 ? "red" : v >= 0.8 ? "amber" : "accent");
	return (
		<ui.box style={{ height: 6, borderRadius: 3, backgroundColor: "hover", overflow: "hidden", width: "100%" }}>
			<ui.box style={{ width: `${Math.round(v * 1000) / 10}%` as `${number}%`, height: "100%", borderRadius: 3, backgroundColor: t }} />
		</ui.box>
	);
}

/** A scale's top past the largest value: 1, 2, 2.5 or 5 of its power of ten, as a person would mark an axis. */
export function niceTop(v: number, binary = false): number {
	if (!(v > 0) || !isFinite(v)) return 1;
	if (binary && v >= 1024) {
		const k = 1024 ** Math.floor(Math.log(v) / Math.log(1024));
		return niceTop(v / k) * k;
	}
	const p = Math.pow(10, Math.floor(Math.log10(v)));
	for (const m of [1, 2, 2.5, 5, 10]) if (v <= m * p * 1.0001) return m * p;
	return 10 * p;
}

/**
 * A run of points as a smooth line through each, that never overshoots
 * between two (Fritsch and Carlson's monotone cubic): a graph's line
 * doesn't dip below 0 or rise past a peak it didn't have.
 */
export function smoothPath(xs: number[], ys: number[]): string {
	const n = xs.length;
	if (n < 2) return "";
	const f = (v: number) => (Math.round(v * 10) / 10).toString();
	if (n === 2) return `M${f(xs[0]!)} ${f(ys[0]!)}L${f(xs[1]!)} ${f(ys[1]!)}`;
	const d: number[] = [];
	for (let i = 0; i < n - 1; i++) d.push((ys[i + 1]! - ys[i]!) / (xs[i + 1]! - xs[i]! || 1));
	const m: number[] = [d[0]!];
	for (let i = 1; i < n - 1; i++) m.push(d[i - 1]! * d[i]! <= 0 ? 0 : (d[i - 1]! + d[i]!) / 2);
	m.push(d[n - 2]!);
	for (let i = 0; i < n - 1; i++) {
		if (d[i] === 0) {
			m[i] = 0;
			m[i + 1] = 0;
			continue;
		}
		const a = m[i]! / d[i]!;
		const b = m[i + 1]! / d[i]!;
		const h = a * a + b * b;
		if (h > 9) {
			const t = 3 / Math.sqrt(h);
			m[i] = t * a * d[i]!;
			m[i + 1] = t * b * d[i]!;
		}
	}
	let out = `M${f(xs[0]!)} ${f(ys[0]!)}`;
	for (let i = 0; i < n - 1; i++) {
		const dx = (xs[i + 1]! - xs[i]!) / 3;
		out += `C${f(xs[i]! + dx)} ${f(ys[i]! + m[i]! * dx)} ${f(xs[i + 1]! - dx)} ${f(ys[i + 1]! - m[i + 1]! * dx)} ${f(xs[i + 1]!)} ${f(ys[i + 1]!)}`;
	}
	return out;
}

/**
 * Tabs, or a choice among a few, as Swarm's segmented control: at the
 * start of its line on a desktop, the screen's width shared between its
 * tabs on a phone (a segmented control that grows does, in a row).
 */
export function tabs(key: string, label: string, value: string, options: { value: string; label: string }[], onChange: (v: string) => void, opts: { fill?: boolean } = {}): Child {
	if (phone.on || opts.fill)
		return (
			<ui.box key={key} style={{ flexDirection: "row", width: "100%" }}>
				<ui.segmented label={label} value={value} options={options} onChange={onChange} style={{ flexGrow: 1 }} />
			</ui.box>
		);
	return <ui.segmented key={key} label={label} value={value} options={options} onChange={onChange} style={{ alignSelf: "flex-start" }} />;
}

/**
 * A list's filters on a phone, as Stripe's app and Flux's have them: a
 * strip of chips, each as wide as its label, scrolled across where the
 * screen is too narrow for them, from one edge of it to the other. Six
 * shared out in a segmented control cut their labels short.
 */
export function chips(key: string, label: string, value: string, options: { value: string; label: string }[], onChange: (v: string) => void): Child {
	return (
		<ui.box key={key} label={label} role="tablist" style={{ flexDirection: "row", gap: 8, flexShrink: 0, overflowX: "auto", overflowY: "hidden", marginLeft: -16, marginRight: -16, paddingLeft: 16, paddingRight: 16 }}>
			{options.map((o) => {
				const on = o.value === value;
				return (
					<ui.pressable key={o.value || "all"} label={o.label} role="tab" checked={on} onClick={() => onChange(o.value)} style={{ height: 34, flexShrink: 0, paddingLeft: 14, paddingRight: 14, justifyContent: "center", borderRadius: "full", color: on ? "text" : "text2", backgroundColor: on ? "color-mix(in srgb, text 14%, transparent)" : "color-mix(in srgb, text 5%, transparent)", active: { backgroundColor: "color-mix(in srgb, text 18%, transparent)" }, transition: { duration: 120, colors: true } }}>
						<ui.text style={{ fontWeight: on ? 600 : 400, color: "currentColor" }} maxLines={1}>{o.label}</ui.text>
					</ui.pressable>
				);
			})}
		</ui.box>
	);
}

// ---- Stripe's ----

/** A figure's tile: what it is, its value, its change against the range before, and a line under. */
export interface Kpi {
	label: string;
	value: string;
	/** The change, as changeText reads it, and whether up is good. */
	change?: string;
	good?: boolean;
	sub?: string;
	tone?: "green" | "amber" | "red" | "accent";
	/** A sparkline of it over the range: a line for what stands (MRR, subscribers), bars for what happens (payments, signups). */
	spark?: number[];
	sparkKind?: "line" | "bars";
	sparkColor?: ColorValue;
	/** A share shown as a bar under it, 0 to 1, in place of a sparkline. */
	share?: number;
	shareTone?: "accent" | "green" | "amber" | "red" | "violet";
	tooltip?: string;
	onClick?: () => unknown;
}

const changeTone = (k: Kpi): ColorValue => (!k.change || k.change === "0%" || k.change === "New" ? "text3" : (k.change.startsWith("+") ? k.good !== false : k.good === false) ? "green" : "red");

/** The height every tile's sparkline (or its share's bar) takes, so tiles in a row line up. */
const SPARK_H = 30;

/** A sparkline: the shape of a figure over the range, no scale. Flat or empty, a faint base line, so tiles stay the same height. */
function spark(values: number[], color: ColorValue, kind: "line" | "bars" = "line"): Child {
	const W = 160;
	const H = SPARK_H;
	const max = Math.max(0, ...values);
	const n = values.length;
	const flat = n < 2 || max <= 0;
	const y = (v: number) => H - 1.5 - (Math.max(0, v) / (max || 1)) * (H - 5);
	return (
		<ui.canvas
			label=""
			width={W}
			height={H}
			fit="stretch"
			style={{ width: "100%", height: H, marginTop: 8 }}
			draw={(g) => {
				g.line(0, H - 1, W, H - 1, { stroke: "divider", lineWidth: 1 });
				if (flat) return;
				if (kind === "bars") {
					const slot = W / n;
					const bw = Math.max(1.5, slot * 0.6);
					values.forEach((v, i) => {
						if (v > 0) g.rect(slot * i + (slot - bw) / 2, y(v), bw, H - 1 - y(v), color, { radius: Math.min(1.5, bw / 2) });
					});
					return;
				}
				const xs = values.map((_, i) => (i / (n - 1)) * W);
				const d = smoothPath(xs, values.map(y));
				g.path(`${d}L${W} ${H - 1}L0 ${H - 1}Z`, { fill: `linear-gradient(180deg, color-mix(in srgb, ${color} 20%, transparent), color-mix(in srgb, ${color} 0%, transparent))` });
				g.path(d, { stroke: color, lineWidth: 1.5 });
			}}
		/>
	);
}

/**
 * Figures in one card, as every list and chart is: three to a row on a
 * desktop, two on a phone, a line between each and the next. Each has what
 * it is, its value with its change against the range before, a line under,
 * and its sparkline or share, all at the same heights so a row reads across.
 */
export function kpis(items: Kpi[], opts: { per?: number; plain?: boolean } = {}): Child {
	const per = opts.per ?? (phone.on ? 2 : 3);
	const pad = phone.on ? (per > 2 ? "12 10" : "12 14") : "14 18";
	const big = phone.on ? (per > 2 ? 17 : 19) : 22;
	const cell = (k: Kpi) => {
		const body = (
			<ui.box style={{ gap: 3, minWidth: 0, flex: 1 }}>
				<ui.text style={{ ...faint, ...line, color: "text2", fontWeight: 500 }}>{k.label}</ui.text>
				<ui.box style={{ flexDirection: "row", gap: 6, alignItems: "baseline", minWidth: 0 }}>
					<ui.text style={{ fontSize: big, fontWeight: 600, letterSpacing: -0.4, color: k.tone ?? "text", flexShrink: 0, fontVariantNumeric: "tabular-nums" }}>{k.value}</ui.text>
					{k.change ? <ui.text style={{ fontSize: "small", fontWeight: 500, color: changeTone(k), flexShrink: 0 }}>{k.change}</ui.text> : null}
				</ui.box>
				<ui.text style={{ ...faint, ...line }}>{k.sub || " "}</ui.text>
				{opts.plain ? null : k.share !== undefined ? (
					<ui.box style={{ height: SPARK_H, marginTop: 8, justifyContent: "flex-end", paddingBottom: 1 }}>{meter(k.share, k.shareTone ?? "green")}</ui.box>
				) : (
					spark(k.spark ?? [], k.sparkColor ?? "accent", k.sparkKind)
				)}
			</ui.box>
		);
		const style: Style = { flex: 1, flexBasis: 0, minWidth: 0, padding: pad };
		return k.onClick ? (
			<ui.pressable key={k.label} label={`${k.label}: ${k.value}`} tooltip={k.tooltip} onClick={k.onClick} style={{ ...style, hover: { backgroundColor: "hover" }, active: { backgroundColor: "hover" }, transition: { duration: 120, colors: true } }}>
				{body}
			</ui.pressable>
		) : (
			<ui.box key={k.label} tooltip={k.tooltip} style={style}>
				{body}
			</ui.box>
		);
	};
	const rows: Child[] = [];
	for (let i = 0; i < items.length; i += per) {
		const row = items.slice(i, i + per);
		if (i) rows.push(<ui.box key={`h${i}`} style={{ height: 1, flexShrink: 0, backgroundColor: "divider" }} />);
		rows.push(
			<ui.box key={`k${i}`} style={{ flexDirection: "row", alignItems: "stretch" }}>
				{Array.from({ length: per }, (_, j) => [
					j ? <ui.box key={`v${j}`} style={{ width: 1, flexShrink: 0, alignSelf: "stretch", backgroundColor: "divider" }} /> : null,
					row[j] ? cell(row[j]!) : <ui.box key={`pad${j}`} style={{ flex: 1, flexBasis: 0 }} />,
				])}
			</ui.box>,
		);
	}
	return phone.on ? (
		<ui.box style={phoneCard}>{rows}</ui.box>
	) : (
		<ui.card padding="s0" gap="s0" style={{ overflow: "hidden" }}>
			{rows}
		</ui.card>
	);
}

/** A series of a chart: its values, one a bucket, its name, colour, and how a value reads. */
export interface Series {
	name: string;
	values: number[];
	color: ColorValue;
	format: (v: number) => string;
}

/**
 * A chart of a range: its title, the figure large with its change, then
 * the series over the buckets, as an area (a line over a fading fill) or
 * as bars (stacked, one on another), a scale on the left at its top and
 * middle, the first, middle and last buckets' labels under it, and a card
 * at each bucket naming it and its values. Its drawing stretches to the
 * card's width at a height of its own.
 */
export function chart(key: string, o: { title: string; value: string; change?: string; good?: boolean; sub?: string; labels: string[]; series: Series[]; kind: "area" | "bars"; height?: number; whole?: boolean; onClick?: (i: number) => unknown }): Child {
	const n = o.labels.length;
	const H = o.height ?? (phone.on ? 110 : 150);
	const stacked = o.kind === "bars";
	const sums = o.labels.map((_, i) => (stacked ? o.series.reduce((a, s) => a + Math.max(0, s.values[i] ?? 0), 0) : Math.max(...o.series.map((s) => s.values[i] ?? 0))));
	const empty = sums.every((v) => v === 0);
	let top = niceTop(Math.max(0, ...sums));
	// A count's scale is marked at whole numbers: its middle too.
	if (o.whole) {
		top = Math.max(2, Math.ceil(Math.max(...sums) * 1.25));
		if (top % 2) top += 1;
	}
	const fmt = o.series[0]?.format ?? String;
	const marks = [top, top / 2].map(fmt);
	const L = Math.ceil(Math.max(...marks.map((m) => m.length)) * 5.6 + 8);
	const W = 600;
	const T = 6;
	const B = H - 1;
	const y = (v: number) => B - (Math.max(0, Math.min(v, top)) / top) * (B - T);
	const k: Kpi = { label: o.title, value: o.value, change: o.change, good: o.good };
	return (
		<ui.card key={key} padding={phone.on ? "s5 s5 s4" : "s5 s6 s4"} gap="s4" style={{ minWidth: 0 }}>
			<ui.box style={{ flexDirection: "row", gap: 12, alignItems: "flex-start" }}>
				<ui.box style={{ flex: 1, minWidth: 0, gap: 3 }}>
					<ui.text style={{ ...faint, fontWeight: 500, color: "text2" }}>{o.title}</ui.text>
					<ui.box style={{ flexDirection: "row", gap: 8, alignItems: "baseline" }}>
						<ui.text style={{ fontSize: 22, fontWeight: 600, letterSpacing: -0.3 }}>{o.value}</ui.text>
						{o.change ? <ui.text style={{ fontSize: "small", fontWeight: 500, color: changeTone(k) }}>{o.change}</ui.text> : null}
					</ui.box>
					{o.sub ? <ui.text style={{ ...faint, ...line }}>{o.sub}</ui.text> : null}
				</ui.box>
				{o.series.length > 1 ? (
					<ui.box style={{ flexDirection: "row", gap: 12, flexWrap: "wrap", justifyContent: "flex-end", flexShrink: 1, marginTop: 2 }}>
						{o.series.map((s) => (
							<ui.box key={s.name} style={{ flexDirection: "row", gap: 5, alignItems: "center" }}>
								<ui.box style={{ width: 8, height: 8, borderRadius: stacked ? 2 : 4, backgroundColor: s.color }} />
								<ui.text style={faint}>{s.name}</ui.text>
							</ui.box>
						))}
					</ui.box>
				) : null}
			</ui.box>
			{n < 2 ? null : (
				<ui.box style={{ gap: 6 }}>
					<ui.box style={{ flexDirection: "row" }}>
						<ui.box style={{ width: L, height: H, flexShrink: 0, position: "relative" }}>
							{(empty ? [0] : [top, top / 2, 0]).map((v, i, all) => (
								<ui.text key={i} style={{ position: "absolute", right: 8, top: y(v) - 7, fontSize: 10, lineHeight: 1.4, color: "text3", whiteSpace: "nowrap" }}>{i < all.length - 1 ? marks[i]! : fmt(0)}</ui.text>
							))}
						</ui.box>
						<ui.canvas
							key={`${key}-c`}
							label={`${o.title}: ${o.value}`}
							width={W}
							height={H}
							fit="stretch"
							style={{ flex: 1, minWidth: 0, height: H }}
							onHit={o.onClick ? (id) => o.onClick!(Number(id.slice(1))) : undefined}
							draw={(g) => {
								if (!empty) for (const f of [1, 0.5]) g.line(0, y(top * f), W, y(top * f), { stroke: "divider", lineWidth: 1, opacity: 0.7 });
								g.line(0, B, W, B, { stroke: "divider", lineWidth: 1 });
								const slot = W / n;
								const tip = (i: number) => ({
									title: o.labels[i]!,
									value: o.series.length > 1 && stacked ? fmt(sums[i]!) : undefined,
									rows: o.series.map((s) => ({ label: s.name, value: s.format(s.values[i] ?? 0), color: s.color })),
								});
								if (stacked) {
									const bw = Math.max(2, Math.min(28, slot * 0.62));
									for (let i = 0; i < n; i++) {
										const cx = slot * i + slot / 2;
										g.mark(`b${i}`, { grow: { y: B } });
										let base = B;
										o.series.forEach((s, j) => {
											const v = Math.max(0, s.values[i] ?? 0);
											if (!v) return;
											const h = B - y(v);
											const last = o.series.slice(j + 1).every((t) => !(t.values[i] ?? 0));
											g.rect(cx - bw / 2, base - h, bw, h, s.color, { radius: last ? Math.min(3, bw / 3) : 0 });
											base -= h;
										});
										g.mark(null);
										g.hit(`b${i}`, slot * i, 0, slot, H, tip(i));
									}
								} else {
									const x = (i: number) => slot * i + slot / 2;
									for (const s of o.series) {
										const xs = s.values.map((_, i) => x(i));
										const ys = s.values.map((v) => y(v));
										const d = smoothPath(xs, ys);
										g.path(`${d}L${xs[xs.length - 1]} ${B}L${xs[0]} ${B}Z`, { fill: `linear-gradient(180deg, color-mix(in srgb, ${s.color} 24%, transparent), color-mix(in srgb, ${s.color} 2%, transparent))` });
										g.path(d, { stroke: s.color, lineWidth: 1.75 });
										const li = s.values.length - 1;
										g.circle(x(li), y(s.values[li] ?? 0), 4.5, { fill: s.color, opacity: 0.2 });
										g.circle(x(li), y(s.values[li] ?? 0), 2.5, { fill: s.color });
									}
									for (let i = 0; i < n; i++) g.hit(`b${i}`, slot * i, 0, slot, H, tip(i));
								}
								if (empty) g.text(W / 2, H / 2, "Nothing in this range", { fill: "text3" }, { size: 12, align: "center", baseline: "middle" });
							}}
						/>
					</ui.box>
					<ui.box style={{ flexDirection: "row", paddingLeft: L }}>
						<ui.text style={{ ...faint, fontSize: 10 }}>{o.labels[0]!}</ui.text>
						<ui.spacer />
						{phone.on ? null : <ui.text style={{ ...faint, fontSize: 10 }}>{o.labels[Math.floor((n - 1) / 2)]!}</ui.text>}
						{phone.on ? null : <ui.spacer />}
						<ui.text style={{ ...faint, fontSize: 10 }}>{o.labels[n - 1]!}</ui.text>
					</ui.box>
				</ui.box>
			)}
		</ui.card>
	);
}

/** Charts side by side where there's room, else one under another. */
export function pair(a: Child, b: Child): Child {
	if (phone.on) return <ui.box style={{ gap: 12 }}>{a}{b}</ui.box>;
	return (
		<ui.box style={{ flexDirection: "row", gap: 12, alignItems: "stretch" }}>
			<ui.box style={{ flex: 1, flexBasis: 0, minWidth: 0 }}>{a}</ui.box>
			<ui.box style={{ flex: 1, flexBasis: 0, minWidth: 0 }}>{b}</ui.box>
		</ui.box>
	);
}

/**
 * A card of shares, titled inside as a chart is: each row a name, its
 * value, its bar against the largest (or against whole, where the values
 * are fractions of one), and a line under.
 */
export function shares(key: string, title: string, rows: { key: string; name: string; value: string; amount: number; sub?: string; color?: "accent" | "green" | "amber" | "red" | "violet" }[], opts: { whole?: boolean } = {}): Child {
	const max = opts.whole ? 1 : Math.max(1, ...rows.map((r) => r.amount));
	return (
		<ui.card key={key} padding={phone.on ? "s5 s5 s5" : "s5 s6 s6"} gap="s5" style={{ minWidth: 0 }}>
			<ui.text style={{ ...faint, fontWeight: 500, color: "text2" }}>{title}</ui.text>
			{rows.map((r) => (
				<ui.box key={r.key} label={`${r.name}: ${r.value}`} style={{ gap: 6, minWidth: 0 }}>
					<ui.box style={{ flexDirection: "row", gap: 8, alignItems: "baseline", minWidth: 0 }}>
						<ui.text style={{ fontWeight: 500, ...line }}>{r.name}</ui.text>
						<ui.spacer />
						<ui.text style={{ fontWeight: 500, flexShrink: 0, fontVariantNumeric: "tabular-nums" }}>{r.value}</ui.text>
					</ui.box>
					{meter(r.amount / max, r.color ?? "accent")}
					{r.sub ? <ui.text style={{ fontSize: "small", color: "text3", whiteSpace: "normal" }}>{r.sub}</ui.text> : null}
				</ui.box>
			))}
		</ui.card>
	);
}

/** An id as Stripe's dashboard shows one: monospace, faint, copied on a click. */
export const idChip = (id: string): Child => (
	<ui.pressable key={`id-${id}`} label={`Copy ${id}`} tooltip="Copy" onClick={() => { ui.copy(id); ui.toast(`Copied ${id}.`); }} style={{ flexDirection: "row", gap: 4, alignItems: "center", padding: "1 6", borderRadius: 4, backgroundColor: "color-mix(in srgb, text 5%, transparent)", hover: { backgroundColor: "hover" }, flexShrink: 1, minWidth: 0 }}>
		<ui.text style={{ fontFamily: "mono", fontSize: 11.5, color: "text2", ...line }}>{id}</ui.text>
		<ui.icon icon="copy" style={{ width: 11, height: 11, color: "text3", flexShrink: 0 }} />
	</ui.pressable>
);

/** The most of an object's JSON shown: past it, the start and a word. */
const JSON_MAX = 200_000;

/** An object's JSON, in Swarm's code viewer. */
export function jsonBox(key: string, obj: unknown, height = 420): Child {
	let text = JSON.stringify(obj, null, 2) ?? "";
	if (text.length > JSON_MAX) text = text.slice(0, JSON_MAX) + "\n… (cut: copy it from Stripe's dashboard)";
	return (
		<ui.box key={key} style={{ position: "relative", minWidth: 0 }}>
			<ui.source key="src" text={text} language="json" style={{ maxHeight: height, minHeight: 80 }} />
			<ui.box style={{ position: "absolute", top: 6, right: 6, flexDirection: "row", gap: 2, padding: 2, borderRadius: "panel", backgroundColor: "overlay", border: "1px solid border", boxShadow: "0 8px 24px rgba(0,0,0,0.12), 0 2px 6px rgba(0,0,0,0.06)" }}>
				<ui.iconButton icon="copy" label="Copy the JSON" onClick={() => { ui.copy(text); ui.toast("Copied the JSON."); }} style={{ width: 24, height: 24 }} />
			</ui.box>
		</ui.box>
	);
}

/** Test mode's mark, as Stripe's dashboard has it: amber. */
export const testMark = (): Child => (
	<ui.tag tone="amber" icon="flask" style={{ flexShrink: 0 }}>
		Test mode
	</ui.tag>
);

/** A row of a list of Stripe's objects: an icon, a title and a line under it, what's at its end, opened on a click. */
export function objRow(o: { key: string; icon?: IconName; iconTone?: ColorValue; title: Child; sub?: string; end?: Child[]; amount?: string; checked?: boolean; label: string; onClick?: () => unknown }): Child {
	const inner = [
		// On the first line of a row of two; centred beside a row of one.
		o.icon ? <ui.icon key="i" icon={o.icon} style={{ width: 15, height: 15, color: o.iconTone ?? "text2", flexShrink: 0, ...(o.sub ? { alignSelf: "flex-start", marginTop: 2 } : {}) }} /> : null,
		<ui.box key="t" style={{ flex: 1, minWidth: 0, gap: 2 }}>
			{typeof o.title === "string" ? <ui.text style={{ fontWeight: 500, ...line }}>{o.title}</ui.text> : o.title}
			{o.sub ? <ui.text style={{ ...faint, ...line }}>{o.sub}</ui.text> : null}
		</ui.box>,
		o.amount ? <ui.text key="a" style={{ fontWeight: 500, flexShrink: 0, fontVariantNumeric: "tabular-nums" }}>{o.amount}</ui.text> : null,
		...(o.end ?? []),
	];
	if (!o.onClick) return <ui.box key={o.key} label={o.label} style={{ ...rowOf(), hover: undefined }}>{inner}</ui.box>;
	return (
		<ui.pressable key={o.key} label={o.label} checked={o.checked} onClick={o.onClick} style={rowOf()}>
			{inner}
		</ui.pressable>
	);
}

/** "Load more" under a list Stripe has more of. */
export const more = (reading: boolean, run: () => unknown): Child => (
	<ui.box style={{ alignItems: "center", paddingTop: 4 }}>
		<ui.button kind="ghost" size="sm" disabled={reading} onClick={run}>
			{reading ? "Loading…" : "Load more"}
		</ui.button>
	</ui.box>
);

export const moneyOf = api.money;
