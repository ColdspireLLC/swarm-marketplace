// The color picker and the gradient editor, as the inspector opens them
// under a color's field: a square of saturation and brightness, sliders
// of hue and opacity, the color as hex and a percentage, the eyedropper,
// and the colors to reuse (the frame's own, its variables, the ones used
// lately). Dragging previews on the canvas as it goes, without a step of
// undo each; letting go keeps the color.
import { ui, type Child } from "swarm";
import { bump } from "./engine";
import { colorAt, fromHsv, gradientCss, parse, toHex, toHex6, toHsv, type Gradient, type HSVA } from "./color";
import { iconPress, small, swatch, type View } from "./kit";

/** The colors used lately, the latest first: offered under every picker. */
const recent: string[] = [];
export function remember(color: string) {
	const c = color.toUpperCase();
	if (!parse(c) || parse(c)!.a === 0) return;
	const i = recent.indexOf(c);
	if (i >= 0) recent.splice(i, 1);
	recent.unshift(c);
	if (recent.length > 12) recent.length = 12;
}

export type Var = { name: string; value: string };

export type PickerOpts = {
	key: string;
	/** The color as CSS has it now ("" or transparent for none). */
	value: string;
	v: View;
	/** The frame's own colors, as hex. */
	palette: string[];
	/** The frame's color variables: picking one writes var(--name). */
	vars?: Var[];
	/** Shows a color on the canvas as it's dragged, keeping nothing. */
	live: (css: string) => void;
	/** Keeps a color: a step of undo. */
	commit: (css: string) => void;
	/** Picks a color off the canvas, then keeps it. */
	eyedrop?: () => void;
	/** No "none" swatch: a gradient's stop is always some color. */
	solid?: boolean;
};

/** The picker's color, held as hue, saturation and brightness while it's open: a grey keeps the hue it was dragged from. */
function hsvOf(o: PickerOpts): HSVA {
	const c = parse(o.value) ?? { r: 0, g: 0, b: 0, a: 0 };
	const p = o.v.pick;
	if (p && p.key === o.key && toHex(fromHsv(p.hsv)) === toHex(c)) return p.hsv;
	const hsv = toHsv(c);
	if (p && p.key === o.key && (hsv.s === 0 || hsv.v === 0)) hsv.h = p.hsv.h;
	o.v.pick = { key: o.key, hsv };
	return hsv;
}

const knob = { position: "absolute", width: 14, height: 14, marginLeft: -7, marginTop: -7, borderRadius: "full", border: "2px solid #ffffff", boxShadow: "0 0 0 1px rgba(0,0,0,0.28), 0 1px 3px rgba(0,0,0,0.3)", pointerEvents: "none" } as const;
const HUES = "linear-gradient(90deg, #ff0000, #ffff00, #00ff00, #00ffff, #0000ff, #ff00ff, #ff0000)";
const frac = (n: number, of: number) => Math.min(1, Math.max(0, of > 0 ? n / of : 0));
/** How far along a slider a press is: one pressed on a knob half past either end is at that end. */
const along = (p: { x: number; width: number }) => frac(p.x - SLIDE_PAD, p.width - 2 * SLIDE_PAD);
/** A slider's press area reaches past its track by half a knob, so a knob at either end is grabbed whole. */
const SLIDE_PAD = 7;

export function picker(o: PickerOpts): Child {
	const hsv = hsvOf(o);
	const set = (next: HSVA, phase: "down" | "move" | "up") => {
		o.v.pick = { key: o.key, hsv: next };
		const css = toHex(fromHsv(next));
		if (phase === "up") {
			remember(css);
			o.commit(css);
		} else o.live(css);
		bump();
	};
	// A color that was none comes in opaque as it's dragged: a transparent one would show nothing changing.
	const opaque = (h: HSVA) => (h.a === 0 ? { ...h, a: 1 } : h);
	const pure = toHex6(fromHsv({ h: hsv.h, s: 1, v: 1, a: 1 }));
	const rgb = fromHsv(hsv);
	const hex6 = toHex6(rgb);
	const pct = Math.round(hsv.a * 100);
	const typed = (text: string) => {
		const t = text.trim();
		const c = parse(/^[0-9a-f]{3,8}$/i.test(t) ? `#${t}` : t);
		if (!c) return;
		// The hex field's alpha is the percentage's: six digits keep the opacity it had.
		const a = /^#?([0-9a-f]{6}|[0-9a-f]{3})$/i.test(t) ? (hsv.a || 1) : c.a;
		set({ ...toHsv({ ...c, a }), ...(toHsv(c).s === 0 ? { h: hsv.h } : {}) }, "up");
	};
	const swatches: Child[] = [];
	const offer = (title: string, list: Child[]) => {
		if (!list.length) return;
		swatches.push(
			<ui.box key={title} style={{ gap: 6 }}>
				<ui.text style={{ ...small, color: "text3" }}>{title}</ui.text>
				<ui.box style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>{list}</ui.box>
			</ui.box>,
		);
	};
	const now = toHex(rgb);
	offer(
		"In this frame",
		[...(o.solid ? [] : [swatch("", { size: 18, name: "No color", on: hsv.a === 0, onClick: () => (remember(""), o.commit("transparent")) })]), ...o.palette.slice(0, 23).map((c) => swatch(c, { size: 18, on: c === now, onClick: () => (remember(c), o.commit(c)) }))],
	);
	offer(
		"Variables",
		(o.vars ?? []).slice(0, 24).map((x) => (
			<ui.pressable key={x.name} label={`var(${x.name})`} tooltip={`${x.name} · ${x.value}`} onClick={() => o.commit(`var(${x.name})`)} style={{ flexDirection: "row", alignItems: "center", gap: 5, height: 22, paddingLeft: 3, paddingRight: 7, borderRadius: "button", backgroundColor: "field", hover: { backgroundColor: "hover" } }}>
				{swatch(x.value, { size: 16 })}
				<ui.text style={{ fontSize: "caption", color: "text2" }}>{x.name.replace(/^--/, "")}</ui.text>
			</ui.pressable>
		)),
	);
	offer(
		"Used lately",
		recent.filter((c) => !o.palette.includes(c)).slice(0, 12).map((c) => swatch(c, { size: 18, on: c === now, onClick: () => (remember(c), o.commit(c)) })),
	);
	return (
		<ui.box key={`picker-${o.key}`} style={{ gap: 10, padding: 10, borderRadius: "card", backgroundColor: "raised", boxShadow: "0 0 0 1px divider, 0 4px 14px rgba(0,0,0,0.08)", dark: { backgroundColor: "field" } }}>
			{/* Saturation across, brightness up: the hue under two gradients, white from the left and black from below. */}
			<ui.box
				label="Saturation and brightness"
				onPress={(p) => set(opaque({ ...hsv, s: frac(p.x, p.width), v: 1 - frac(p.y, p.height) }), p.phase)}
				style={{ position: "relative", height: 148, borderRadius: "control", overflow: "hidden", backgroundColor: pure as never, cursor: "crosshair" }}>
				<ui.box style={{ position: "absolute", left: 0, top: 0, right: 0, bottom: 0, backgroundImage: "linear-gradient(90deg, #ffffff, rgba(255,255,255,0))", pointerEvents: "none" }} />
				<ui.box style={{ position: "absolute", left: 0, top: 0, right: 0, bottom: 0, backgroundImage: "linear-gradient(180deg, rgba(0,0,0,0), #000000)", pointerEvents: "none" }} />
				<ui.box style={{ ...knob, left: `${hsv.s * 100}%`, top: `${(1 - hsv.v) * 100}%`, backgroundColor: hex6 as never }} />
			</ui.box>
			<ui.box style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
				{o.eyedrop ? iconPress("icons/eyedropper.svg", "Pick a color from the canvas", o.eyedrop, { size: 28 }) : null}
				<ui.box style={{ flex: 1, gap: 8 }}>
					<ui.box label="Hue" onPress={(p) => set(opaque({ ...hsv, h: Math.min(359.9, along(p) * 360) }), p.phase)} style={{ paddingLeft: SLIDE_PAD, paddingRight: SLIDE_PAD, marginLeft: -SLIDE_PAD, marginRight: -SLIDE_PAD, cursor: "pointer" }}>
						<ui.box style={{ position: "relative", height: 12, borderRadius: "full", backgroundImage: HUES }}>
							<ui.box style={{ ...knob, left: `${(hsv.h / 360) * 100}%`, top: "50%", backgroundColor: pure as never }} />
						</ui.box>
					</ui.box>
					<ui.box label="Opacity" onPress={(p) => set({ ...hsv, a: Math.round(along(p) * 100) / 100 }, p.phase)} style={{ paddingLeft: SLIDE_PAD, paddingRight: SLIDE_PAD, marginLeft: -SLIDE_PAD, marginRight: -SLIDE_PAD, cursor: "pointer" }}>
						<ui.box style={{ position: "relative", height: 12 }}>
							<ui.box style={{ position: "absolute", left: 0, top: 0, right: 0, bottom: 0, borderRadius: "full", overflow: "hidden" }}>
								<ui.image src="icons/checker.svg" style={{ width: "100%", height: "100%", objectFit: "cover" }} />
							</ui.box>
							<ui.box style={{ position: "absolute", left: 0, top: 0, right: 0, bottom: 0, borderRadius: "full", backgroundImage: `linear-gradient(90deg, ${hex6}00, ${hex6})` as never, boxShadow: "inset 0 0 0 1px rgba(0,0,0,0.08)" }} />
							<ui.box style={{ ...knob, left: `${hsv.a * 100}%`, top: "50%", backgroundColor: hex6 as never }} />
						</ui.box>
					</ui.box>
				</ui.box>
			</ui.box>
			<ui.box style={{ flexDirection: "row", gap: 6 }}>
				<ui.box style={{ flex: 1, flexDirection: "row", alignItems: "center", gap: 6, height: 28, paddingLeft: 8, borderRadius: "control", backgroundColor: "field", boxShadow: "inset 0 0 0 1px divider" }}>
					<ui.text style={{ fontSize: "caption", color: "text3" }}>#</ui.text>
					<ui.field key={`${o.key}-hex-${hex6}`} value={hsv.a === 0 && !parse(o.value)?.a ? "" : hex6.slice(1)} placeholder="Hex" selectOnFocus onSubmit={typed} style={{ flex: 1, minWidth: 0, height: 26, padding: 0, fontSize: "small", backgroundColor: "transparent", boxShadow: "none", fontVariantNumeric: "tabular-nums" }} />
				</ui.box>
				<ui.box style={{ width: 64, flexDirection: "row", alignItems: "center", gap: 2, height: 28, paddingLeft: 8, paddingRight: 6, borderRadius: "control", backgroundColor: "field", boxShadow: "inset 0 0 0 1px divider" }}>
					<ui.field
						key={`${o.key}-a-${pct}`}
						value={String(pct)}
						placeholder="Opacity"
						selectOnFocus
						onSubmit={(t) => {
							const n = parseFloat(t);
							if (Number.isFinite(n)) set({ ...opaque(hsv), a: Math.min(1, Math.max(0, n / 100)) }, "up");
						}}
						style={{ flex: 1, minWidth: 0, height: 26, padding: 0, fontSize: "small", backgroundColor: "transparent", boxShadow: "none", fontVariantNumeric: "tabular-nums" }}
					/>
					<ui.text style={{ fontSize: "caption", color: "text3" }}>%</ui.text>
				</ui.box>
			</ui.box>
			{swatches}
		</ui.box>
	);
}

// ---- gradients ----

export type GradientOpts = {
	key: string;
	g: Gradient;
	v: View;
	palette: string[];
	vars?: Var[];
	live: (css: string) => void;
	commit: (css: string) => void;
	eyedrop?: (apply: (color: string) => void) => void;
};

/** A gradient's editor: its bar with a knob each stop (drag one along, press the bar for another), its angle, and the stop in hand's color. */
export function gradientEditor(o: GradientOpts): Child {
	const g = o.v.grad && o.v.grad.key === o.key ? o.v.grad.g : o.g;
	const at = Math.min(o.v.stop, g.stops.length - 1);
	const keep = (next: Gradient, phase: "down" | "move" | "up") => {
		o.v.grad = { key: o.key, g: next };
		if (phase === "up") {
			o.v.grad = null;
			o.commit(gradientCss(next));
		} else o.live(gradientCss(next));
		bump();
	};
	const stop = g.stops[at]!;
	const withStop = (color: string) => ({ ...g, stops: g.stops.map((s, i) => (i === at ? { ...s, color } : s)) });
	const bar = (
		<ui.box
			key="bar"
			label="The gradient's stops: drag one along, press between them for another"
			onPress={(p) => {
				const pos = Math.round(along(p) * 1000) / 10;
				if (p.phase === "down") {
					// Near a stop: that one, to drag; elsewhere a new one, of the color the gradient has there.
					let near = -1;
					let best = 8;
					g.stops.forEach((s, i) => {
						const d = Math.abs((s.at / 100) * (p.width - 2 * SLIDE_PAD) - (p.x - SLIDE_PAD));
						if (d <= best) (best = d), (near = i);
					});
					if (near >= 0) {
						o.v.stop = near;
						o.v.grad = { key: o.key, g };
						bump();
						return;
					}
					const stops = [...g.stops, { color: colorAt(g, pos), at: pos }];
					o.v.stop = stops.length - 1;
					return keep({ ...g, stops }, "move");
				}
				const i = Math.min(o.v.stop, g.stops.length - 1);
				keep({ ...g, stops: g.stops.map((s, j) => (j === i ? { ...s, at: pos } : s)) }, p.phase);
			}}
			style={{ paddingLeft: SLIDE_PAD, paddingRight: SLIDE_PAD, cursor: "pointer" }}>
			<ui.box style={{ position: "relative", height: 28 }}>
				<ui.box style={{ position: "absolute", left: 0, top: 4, right: 0, bottom: 4, borderRadius: 6, overflow: "hidden" }}>
					<ui.image src="icons/checker.svg" style={{ width: "100%", height: "100%", objectFit: "cover" }} />
				</ui.box>
				<ui.box style={{ position: "absolute", left: 0, top: 4, right: 0, bottom: 4, borderRadius: 6, backgroundImage: gradientCss({ ...g, kind: "linear", angle: 90 }) as never, boxShadow: "inset 0 0 0 1px rgba(0,0,0,0.1)" }} />
				{g.stops.map((s, i) => (
					<ui.box key={`stop-${i}`} style={{ position: "absolute", left: `${s.at}%`, top: 1, width: 14, height: 26, marginLeft: -7, borderRadius: 5, backgroundColor: "#ffffff", boxShadow: i === at ? "0 0 0 2px accent, 0 1px 3px rgba(0,0,0,0.3)" : "0 0 0 1px rgba(0,0,0,0.25), 0 1px 3px rgba(0,0,0,0.2)", padding: 3, pointerEvents: "none" }}>
						<ui.box style={{ flex: 1, borderRadius: 3, backgroundColor: s.color as never }} />
					</ui.box>
				))}
			</ui.box>
		</ui.box>
	);
	const kinds = (
		<ui.select
			key="kind"
			kind="field"
			label="The gradient's kind"
			value={g.kind}
			options={[
				{ value: "linear", label: "Linear" },
				{ value: "radial", label: "Radial" },
			]}
			onChange={(k) => keep({ ...g, kind: k as Gradient["kind"] }, "up")}
			style={{ flex: 1, minWidth: 0 }}
		/>
	);
	return (
		<ui.box key={`grad-${o.key}`} style={{ gap: 10 }}>
			{bar}
			<ui.box style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
				{kinds}
				{g.kind === "linear" ? (
					<ui.box style={{ width: 76, flexDirection: "row", alignItems: "center", gap: 4, height: 28, paddingLeft: 8, paddingRight: 6, borderRadius: "control", backgroundColor: "field", boxShadow: "inset 0 0 0 1px divider" }} tooltip="Angle">
						<ui.icon icon="icons/rotate.svg" style={{ width: 12, height: 12, color: "text3" }} />
						<ui.field key={`${o.key}-angle-${g.angle}`} value={String(g.angle)} placeholder="Angle" selectOnFocus onSubmit={(t) => Number.isFinite(parseFloat(t)) && keep({ ...g, angle: ((Math.round(parseFloat(t)) % 360) + 360) % 360 }, "up")} style={{ flex: 1, minWidth: 0, height: 26, padding: 0, fontSize: "small", backgroundColor: "transparent", boxShadow: "none" }} />
						<ui.text style={{ fontSize: "caption", color: "text3" }}>°</ui.text>
					</ui.box>
				) : null}
				{g.kind === "linear" ? iconPress("icons/rotate.svg", "Turn it 90°", () => keep({ ...g, angle: (g.angle + 90) % 360 }, "up"), { size: 28 }) : null}
				{iconPress("icons/swap.svg", "Reverse the stops", () => keep({ ...g, stops: g.stops.map((s) => ({ ...s, at: 100 - s.at })) }, "up"), { size: 28 })}
			</ui.box>
			<ui.box style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
				<ui.text style={{ ...small, flex: 1 }}>{`Stop ${at + 1} of ${g.stops.length} · ${Math.round(stop.at)}%`}</ui.text>
				{iconPress("trash", "Remove this stop", () => ((o.v.stop = Math.max(0, at - 1)), keep({ ...g, stops: g.stops.filter((_, i) => i !== at) }, "up")), { size: 24, disabled: g.stops.length <= 2, danger: true })}
			</ui.box>
			{picker({
				key: `${o.key}-stop`,
				value: stop.color,
				v: o.v,
				palette: o.palette,
				solid: true,
				live: (c) => o.live(gradientCss(withStop(c))),
				commit: (c) => {
					o.v.grad = null;
					o.commit(gradientCss(withStop(c.startsWith("var(") ? stop.color : c)));
				},
				eyedrop: o.eyedrop ? () => o.eyedrop!((c) => o.commit(gradientCss(withStop(c)))) : undefined,
			})}
		</ui.box>
	);
}
