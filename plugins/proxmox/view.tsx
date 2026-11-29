// The parts the page is built of, in Swarm's look (as Coolify's plugin has them), and
// what Proxmox adds: a meter of what's used, and a graph of the last hour.
import { ui, type Child, type IconName, type Style } from "swarm";
import type * as api from "./pve";

/**
 * Whether the surface being drawn is a phone's (args.compact "1"). Each
 * render sets it as it starts; renders run one at a time, so the parts
 * below read it while they're built.
 */
export const phone = { on: false };
export const setPhone = (args: { compact?: string }) => void (phone.on = args.compact === "1");

/** A phone's card: a shade off the page, rounded, no border and no clip (a clip under Android's stretch costs a mask pass a frame). */
export const phoneCard: Style = { backgroundColor: "color-mix(in srgb, text 5%, bg)", borderRadius: 10 };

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
			<ui.box style={{ width: 40, height: 40, borderRadius: "card", backgroundColor: "field", boxShadow: "inset 0 0 0 1px divider", alignItems: "center", justifyContent: "center", marginBottom: 4 }}>
				<ui.icon icon={icon} style={{ width: 18, height: 18, color: "text2" }} />
			</ui.box>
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

/** Figures in a row, a line between each, in one card; on a phone, two by two. */
export function stats(items: { value: string; label: string; tone?: "green" | "amber" | "red" | "accent"; fill?: number; fillTone?: "accent" | "green" | "amber" | "red" }[]): Child {
	const bar = (it: (typeof items)[number]) => (it.fill === undefined ? null : <ui.box style={{ marginTop: 6 }}>{meter(it.fill, it.fillTone)}</ui.box>);
	if (phone.on) {
		const cell = (it: (typeof items)[number]) => (
			<ui.box key={it.label} style={{ ...phoneCard, flex: 1, minWidth: 0, padding: "12 14", gap: 2 }}>
				<ui.text style={{ fontSize: 20, fontWeight: 500, color: it.tone ?? "text" }}>{it.value}</ui.text>
				<ui.text style={{ ...faint, ...line }}>{it.label}</ui.text>
				{bar(it)}
			</ui.box>
		);
		const rows: Child[] = [];
		for (let i = 0; i < items.length; i += 2) rows.push(<ui.box key={`r${i}`} style={{ flexDirection: "row", gap: 8 }}>{items.slice(i, i + 2).map(cell)}</ui.box>);
		return <ui.box style={{ gap: 8 }}>{rows}</ui.box>;
	}
	return (
		<ui.card padding="s0" gap="s0" style={{ flexDirection: "row" }}>
			{items.flatMap((it, i) => [
				...(i ? [<ui.box key={`line-${i}`} style={{ width: 1, flexShrink: 0, alignSelf: "stretch", backgroundColor: "divider" }} />] : []),
				<ui.box key={it.label} style={{ flex: 1, minWidth: 0, padding: "s4 s5", gap: 2 }}>
					<ui.text style={{ fontSize: 18, fontWeight: 500, color: it.tone ?? "text" }}>{it.value}</ui.text>
					<ui.text style={{ ...faint, ...line }}>{it.label}</ui.text>
					{bar(it)}
				</ui.box>,
			])}
		</ui.card>
	);
}

/** Swarm's refresh: busy turns its icon, not the button. */
export const refresh = (reading: boolean, run: () => unknown): Child => <ui.iconButton icon="refresh" label="Refresh" busy={reading} onClick={run} />;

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

/** A phone's section heading: caption, uppercase, semibold, faint. */
const phoneHeading: Style = { fontSize: "caption", fontWeight: 600, color: "text3", textTransform: "uppercase", paddingLeft: 4 };

/** A section's heading, with what acts on it at its end. */
export const sectionHead = (title: string, ...end: Child[]): Child => (
	<ui.box style={{ flexDirection: "row", alignItems: "center", minHeight: phone.on ? 28 : 24, gap: 4 }}>
		<ui.text style={phone.on ? phoneHeading : heading}>{title}</ui.text>
		<ui.spacer />
		{end}
	</ui.box>
);

/** The lines a log shows in place on a phone; the rest is a tap away, in the overlay. */
const PHONE_LINES = 120;

/**
 * A log on a phone: the newest lines, monospace, wrapped, on the page's own
 * scroll (no scroll of its own inside it, which Android's stretch makes
 * slow), Copy and All of it under them.
 */
function phoneLog(key: string, text: string, larger?: { title: string }): Child {
	const all = text.split("\n");
	const shown = all.length > PHONE_LINES ? all.slice(-PHONE_LINES).join("\n") : text;
	return (
		<ui.box key={key} style={{ gap: 8, minWidth: 0 }}>
			{all.length > PHONE_LINES ? <ui.text style={{ ...faint, whiteSpace: "normal" }}>{`The newest ${PHONE_LINES} of ${all.length.toLocaleString()} lines.`}</ui.text> : null}
			<ui.box style={{ ...phoneCard, padding: "10 12" }}>
				<ui.text selectable style={{ fontFamily: "mono", fontSize: 11, lineHeight: 1.45, color: "text2", whiteSpace: "pre-wrap" }}>{shown || " "}</ui.text>
			</ui.box>
			<ui.box style={{ flexDirection: "row", gap: 8 }}>
				<ui.button kind="secondary" icon="copy" onClick={() => { ui.copy(text); ui.toast("Copied the log."); }} style={{ flex: 1 }}>Copy</ui.button>
				{larger ? <ui.button kind="secondary" icon="maximize" onClick={() => openBigLog(larger.title, text)} style={{ flex: 1 }}>All of it</ui.button> : null}
			</ui.box>
		</ui.box>
	);
}

/** A log in Swarm's code viewer: selectable across lines, copied with the keyboard, scrolled within its height. */
export function logBox(key: string, text: string, height = 420, larger?: { title: string }): Child {
	if (phone.on) return phoneLog(key, text, larger);
	return (
		<ui.box key={key} style={{ position: "relative", minWidth: 0 }}>
			<ui.source key="src" text={text || " "} style={{ maxHeight: height, minHeight: Math.min(height, 120) }} />
			{/* Copy and Larger in the corner, over the log, as Swarm's code blocks keep their copy. */}
			<ui.box style={{ position: "absolute", top: 6, right: 6, flexDirection: "row", gap: 2, padding: 2, borderRadius: "control", backgroundColor: "raised", boxShadow: "inset 0 0 0 1px divider" }}>
				<ui.iconButton icon="copy" label="Copy the log" onClick={() => { ui.copy(text); ui.toast("Copied the log."); }} style={{ width: 24, height: 24 }} />
				{larger ? <ui.iconButton icon="maximize" label="Open the log larger" onClick={() => openBigLog(larger.title, text)} style={{ width: 24, height: 24 }} /> : null}
			</ui.box>
		</ui.box>
	);
}

/** The log the overlay shows, larger. */
export const bigLog = { title: "", text: "" };

export function openBigLog(title: string, text: string) {
	bigLog.title = title;
	bigLog.text = text;
	ui.showOverlay("proxmox-log");
}

/** The overlay of a log at full size, its copy beside its title. */
export function registerLogOverlay() {
	ui.overlay({
		id: "proxmox-log",
		width: 1100,
		onClose: () => void (bigLog.text = ""),
		render: () => (
			<ui.box style={{ gap: 10 }}>
				<ui.box style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
					<ui.text style={{ fontWeight: 600, ...line }}>{bigLog.title}</ui.text>
					<ui.spacer />
					<ui.button size="sm" kind="ghost" icon="copy" onClick={() => { ui.copy(bigLog.text); ui.toast("Copied the log."); }}>Copy</ui.button>
				</ui.box>
				<ui.source key="big-log" text={bigLog.text || " "} style={{ maxHeight: 640, minHeight: 200 }} />
			</ui.box>
		),
	});
}

/** Whether a line of a container's log reads as an error. */
export const errorLine = (s: string) => /\b(error|err!|fatal|panic|exception|traceback)\b/i.test(s);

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
export function meter(f: number | undefined, tone?: "accent" | "green" | "amber" | "red"): Child {
	const v = f === undefined || !isFinite(f) ? 0 : Math.max(0, Math.min(1, f));
	const t = tone ?? (v >= 0.9 ? "red" : v >= 0.8 ? "amber" : "accent");
	return (
		<ui.box style={{ height: 6, borderRadius: 3, backgroundColor: "hover", overflow: "hidden", width: "100%" }}>
			<ui.box style={{ width: `${Math.round(v * 1000) / 10}%` as `${number}%`, height: "100%", borderRadius: 3, backgroundColor: t }} />
		</ui.box>
	);
}

/** A figure with its meter: what it is, how much, and of what. */
export function usage(label: string, f: number | undefined, detail: string): Child {
	return (
		<ui.box key={label} style={{ flex: 1, minWidth: phone.on ? 0 : 140, gap: 6 }}>
			<ui.box style={{ flexDirection: "row", alignItems: "baseline", gap: 6 }}>
				<ui.text style={{ ...faint, color: "text2" }}>{label}</ui.text>
				<ui.spacer />
				<ui.text style={{ fontSize: 13, fontWeight: 500 }}>{f === undefined ? "—" : `${(f * 100).toFixed(f < 0.1 ? 1 : 0)}%`}</ui.text>
			</ui.box>
			{meter(f)}
			<ui.text style={{ ...faint, ...line }}>{detail}</ui.text>
		</ui.box>
	);
}

/** A series of a graph: its values (undefined where Proxmox has none), its name, its colour, and how a value reads. */
export interface Series {
	name: string;
	values: (number | undefined)[];
	color: "accent" | "green" | "amber" | "red" | "violet";
	format: (v: number) => string;
	/** Bytes: its scale marked at round numbers of KiB, MiB, GiB. */
	binary?: boolean;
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

/** How wide a graph's card is drawn for, by where it is: the drawing keeps its proportions in whatever width it gets, so a guess near it keeps lines and labels their size. */
export type GraphPlace = "column" | "half" | "pane";

/**
 * The widths a graph is drawn at, and for which width of the page each
 * shows (media): Swarm doesn't tell a plugin how wide its element is, so
 * a graph whose width follows the window's (a guest's pane, 56% of the
 * page beside its list, its graphs two by two from PANE_TWO) is drawn at
 * a few, each shown where the page is about that wide, and fitted
 * ("fill") within some 10% of its own: lines and labels keep their size,
 * and the height stays put. A node's page's column and a phone's are of
 * one width.
 */
type Plot = { W: number; media?: { minWidth?: number; maxWidth?: number } };
/** The page's width from which a guest's graphs go two by two. */
export const PANE_TWO = 1600;
function plotsOf(place: GraphPlace): Plot[] {
	if (phone.on) return [{ W: 330 }];
	if (place === "half") return [{ W: 310 }];
	if (place === "column") return [{ W: 660 }];
	// The pane's graph: its card's inside at the middle of each band of the page's width.
	const one = (S: number) => Math.round((S < 900 ? S : 0.56 * S) - 48 - 32);
	const two = (S: number) => Math.round(0.49 * (0.56 * S - 48) - 32);
	const bands: [number, number, number][] = [
		[0, 899, one(800)],
		[900, 1099, one(1000)],
		[1100, 1349, one(1225)],
		[1350, PANE_TWO - 1, one(1475)],
		[PANE_TWO, 1899, two(1750)],
		[1900, 2299, two(2100)],
		[2300, 100_000, two(2600)],
	];
	return bands.map(([lo, hi, W]) => ({ W, media: { ...(lo ? { minWidth: lo } : {}), maxWidth: hi } }));
}

/**
 * A graph of the last hour (or day, or week): the latest value large
 * over it, each series a smooth line over a fading area, a scale on the
 * left marked at its top and middle, the time under it, and a card at
 * each point naming its time and values. Its drawing has the card's
 * proportions and is fitted whole ("contain"), never stretched.
 */
export function graph(key: string, title: string, times: number[], series: Series[], opts: { max?: number; place?: GraphPlace; of?: string } = {}): Child {
	const n = times.length;
	const place = opts.place ?? "column";
	const H = phone.on ? 92 : place === "half" ? 96 : 112;
	const finite = (v: number | undefined): v is number => v !== undefined && isFinite(v);
	const largest = Math.max(0, ...series.flatMap((s) => s.values.filter(finite)));
	const top = opts.max ?? niceTop(largest, series.some((s) => s.binary));
	const now = series.map((s) => [...s.values].reverse().find(finite));
	const peak = series.map((s) => Math.max(...s.values.filter(finite), -Infinity));
	const span = n > 1 ? times[n - 1]! - times[0]! : 0;
	const when = (t: number) => {
		const d = new Date(t * 1000);
		const hm = `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
		return span > 2 * 86400 ? `${d.toLocaleDateString(undefined, { weekday: "short" })} ${hm}` : hm;
	};
	const fmt = series[0]?.format ?? String;
	// The scale's marks in a gutter of their own at the left, as wide as the longer's text.
	const marks = [top, top / 2].map(fmt);
	const L = Math.ceil(Math.max(...marks.map((m) => m.length)) * 5.6 + 8);
	const R = 4; // room for the latest point's dot
	const T = 6;
	const B = H - 1;
	const y = (v: number) => B - (Math.max(0, Math.min(v, top)) / top) * (B - T);
	const headValue = (i: number) => (now[i] === undefined ? "—" : series[i]!.format(now[i]!));
	return (
		<ui.card key={key} padding={phone.on ? "s5 s5 s4" : "s5 s6 s4"} gap="s4" style={{ minWidth: 0, ...(place === "pane" && !phone.on ? paneCard : {}) }}>
			<ui.box style={{ flexDirection: "row", gap: 12, alignItems: "flex-start" }}>
				<ui.box style={{ flex: 1, minWidth: 0, gap: 3 }}>
					<ui.text style={{ ...faint, fontWeight: 500, color: "text2" }}>{title}</ui.text>
					{series.length === 1 ? (
						<ui.box style={{ flexDirection: "row", gap: 6, alignItems: "baseline" }}>
							<ui.text style={{ fontSize: 20, fontWeight: 600, letterSpacing: -0.2 }}>{headValue(0)}</ui.text>
							{opts.of ? <ui.text style={faint}>{opts.of}</ui.text> : null}
						</ui.box>
					) : (
						<ui.box style={{ flexDirection: "row", gap: 14, flexWrap: "wrap", alignItems: "baseline" }}>
							{series.map((s, i) => (
								<ui.box key={s.name} style={{ flexDirection: "row", gap: 6, alignItems: "center" }}>
									<ui.box style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: s.color }} />
									<ui.text style={{ fontSize: 15, fontWeight: 600 }}>{headValue(i)}</ui.text>
									<ui.text style={faint}>{s.name}</ui.text>
								</ui.box>
							))}
						</ui.box>
					)}
				</ui.box>
				{n >= 2 && series.length === 1 && isFinite(peak[0]!) ? <ui.text style={{ ...faint, marginTop: 1 }}>{`Peak ${series[0]!.format(peak[0]!)}`}</ui.text> : null}
			</ui.box>
			{n < 2 ? (
				<ui.box style={{ height: 72, alignItems: "center", justifyContent: "center", borderRadius: "control", backgroundColor: "color-mix(in srgb, text 3%, transparent)" }}>
					<ui.text style={faint}>Nothing to draw yet.</ui.text>
				</ui.box>
			) : (
				plotsOf(place).map(({ W, media }, k) => {
					const x = (i: number) => L + (n <= 1 ? 0 : (i / (n - 1)) * (W - L - R));
					return (
				<ui.box key={`plot-${W}`} style={{ gap: 6, ...(media ? { display: "none", media: [{ ...media, style: { display: "flex" } }] } : {}) }}>
					<ui.canvas
							label={k > 0 ? "" : `${title}, ${series.map((s, i) => `${s.name} ${now[i] === undefined ? "none" : s.format(now[i]!)}`).join(", ")}`}
							width={W}
							height={H}
							fit="fill"
							style={{ width: "100%", height: H }}
							draw={(g) => {
								[1, 0.5].forEach((f, i) => {
									g.line(L, y(top * f), W, y(top * f), { stroke: "divider", lineWidth: 1, opacity: 0.7 });
									g.text(L - 8, y(top * f), marks[i]!, "text3", { size: 10, align: "end", baseline: "middle" });
								});
								g.line(L, B, W, B, { stroke: "divider", lineWidth: 1 });
								g.text(L - 8, B - 2, "0", "text3", { size: 10, align: "end", baseline: "middle" });
								for (const s of series) {
									// Each run of points Proxmox has, apart: no line across a gap.
									let xs: number[] = [];
									let ys: number[] = [];
									const flush = () => {
										if (xs.length >= 2) {
											const d = smoothPath(xs, ys);
											g.path(`${d}L${xs[xs.length - 1]} ${B}L${xs[0]} ${B}Z`, { fill: `linear-gradient(180deg, color-mix(in srgb, ${s.color} 26%, transparent), color-mix(in srgb, ${s.color} 2%, transparent))` });
											g.path(d, { stroke: s.color, lineWidth: 1.75 });
										}
										xs = [];
										ys = [];
									};
									s.values.forEach((v, i) => {
										if (!finite(v)) return flush();
										xs.push(x(i));
										ys.push(y(v));
									});
									flush();
									// The latest point, where the line ends.
									const last = s.values.length - 1;
									const lv = s.values[last];
									if (finite(lv)) {
										g.circle(x(last), y(lv), 4.5, { fill: s.color, opacity: 0.2 });
										g.circle(x(last), y(lv), 2.5, { fill: s.color });
									}
								}
								const w = (W - L - R) / Math.max(1, n - 1);
								times.forEach((t, i) =>
									g.hit(`p${i}`, Math.max(L, x(i) - w / 2), 0, w, H, {
										title: when(t),
										rows: series.map((s) => ({ label: s.name, value: s.values[i] === undefined ? "—" : s.format(s.values[i]!), color: s.color })),
									}),
								);
							}}
						/>
					<ui.box style={{ flexDirection: "row" }}>
						<ui.box style={{ width: `${Math.round((L / W) * 1000) / 10}%`, flexShrink: 0 }} />
						<ui.text style={{ ...faint, fontSize: 10 }}>{when(times[0]!)}</ui.text>
						<ui.spacer />
						{phone.on ? null : <ui.text style={{ ...faint, fontSize: 10 }}>{when(times[Math.floor((n - 1) / 2)]!)}</ui.text>}
						{phone.on ? null : <ui.spacer />}
						<ui.text style={{ ...faint, fontSize: 10 }}>{span > 2 * 86400 ? when(times[n - 1]!) : "Now"}</ui.text>
					</ui.box>
				</ui.box>
					);
				})
			)}
		</ui.card>
	);
}

/** A guest's graph's card: the pane's width, or half of it from PANE_TWO. */
export const paneCard: Style = { width: "100%", media: [{ minWidth: PANE_TWO, style: { width: "49%" } }] };

/** A guest's graphs, in the pane: one under another, two by two where the page is wide. */
export const paneGraphs = (cards: Child[]): Child => <ui.box style={{ flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", rowGap: 12 }}>{cards}</ui.box>;

/** Graphs in rows: two side by side where there's room (a node's page on a desktop), else one under another. */
export function graphRows(rows: Child[][]): Child {
	return <ui.box style={{ gap: 12 }}>{(phone.on ? rows.flat().map((c) => [c]) : rows).map((r, i) => (r.length === 1 ? r[0] : (
					<ui.box key={`row${i}`} style={{ flexDirection: "row", gap: 12 }}>
						{r.map((c, j) => <ui.box key={j} style={{ flex: 1, flexBasis: 0, minWidth: 0 }}>{c}</ui.box>)}
					</ui.box>
				)))}</ui.box>;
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
