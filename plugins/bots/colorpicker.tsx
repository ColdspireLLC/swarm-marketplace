// A colour of its own, picked as conduish's theme designer picks one: a
// square of the hue's saturation and brightness, a bar of hues, each with
// a thumb that follows the pointer as it drags (the box's press, format
// 31) and springs to where it's clicked, and the colour's hex to type.
// While a thumb drags, only what's told live changes (onLive): what the
// colour is committed (onChange) as it lets go, or as a whole hex is typed.
import { ui, type Style } from "swarm";
import { hexToHsv, hsvToHex, isHex, type Hsv } from "./avatar";

const HUES = "linear-gradient(90deg, #FF0000, #FFFF00, #00FF00, #00FFFF, #0000FF, #FF00FF, #FF0000)";
/** The rainbow a colour of its own is offered by, beside the colours to choose from. */
export const RAINBOW = "conic-gradient(#FF0000, #FFFF00, #00FF00, #00FFFF, #0000FF, #FF00FF, #FF0000)";

/** What the picker shows: the colour as it drags, from which it last took the value, and the hex being typed. Each window's own. */
const pick = ui.store({ h: 0, s: 1, v: 1, from: "", text: "" }, { window: true });

const clamp = (n: number) => Math.min(1, Math.max(0, n));

function Thumb({ left, top, color }: { left: number; top: number; color: string }) {
	return (
		<ui.box
			style={{
				position: "absolute",
				left: `${left * 100}%`,
				top: `${top * 100}%`,
				width: 22,
				height: 22,
				marginLeft: -11,
				marginTop: -11,
				borderRadius: 11,
				backgroundColor: color as Style["backgroundColor"],
				boxShadow: "0 0 0 3px #FFFFFF, 0 2px 8px #0000004D",
				transition: { spring: { duration: 220, bounce: 0.25 }, position: true, colors: true },
			}}
		/>
	);
}

const fill: Style = { position: "absolute", top: 0, left: 0, right: 0, bottom: 0 };

/** value is the colour, #rrggbb; onLive is told it as a thumb drags, onChange as it's chosen. */
export function ColorPicker({ value, onLive, onChange }: { value: string; onLive: (hex: string) => void; onChange: (hex: string) => void }) {
	// A value from elsewhere (a colour chosen, Shuffle) moves the thumbs to it; the hue stays where a grey leaves none.
	if (ui.untracked(() => pick.from) !== value && isHex(value)) {
		const was = ui.untracked(() => ({ h: pick.h }));
		const c = hexToHsv(value);
		ui.untracked(() => Object.assign(pick, { h: c.s === 0 || c.v === 0 ? was.h : c.h, s: c.s, v: c.v, from: value, text: value }));
	}
	const hex = hsvToHex(pick);
	const hueHex = hsvToHex({ h: pick.h, s: 1, v: 1 });
	const move = (c: Partial<Hsv>, phase: string) => {
		Object.assign(pick, c);
		const now = hsvToHex(pick);
		pick.text = now;
		if (phase === "up") {
			pick.from = now;
			onChange(now);
		} else onLive(now);
	};
	return (
		<ui.box style={{ gap: 12, transition: { enter: { opacity: 0, y: -6 }, duration: 180 } }}>
			<ui.box label="Saturation and brightness" onPress={(p) => move({ s: clamp(p.x / p.width), v: 1 - clamp(p.y / p.height) }, p.phase)} style={{ height: 148, position: "relative" }}>
				<ui.box style={{ ...fill, borderRadius: 14, overflow: "hidden", backgroundColor: hueHex as Style["backgroundColor"] }}>
					<ui.box style={{ ...fill, backgroundImage: "linear-gradient(90deg, #FFFFFF, #FFFFFF00)" }} />
					<ui.box style={{ ...fill, backgroundImage: "linear-gradient(180deg, #00000000, #000000)" }} />
				</ui.box>
				<Thumb left={pick.s} top={1 - pick.v} color={hex} />
			</ui.box>
			<ui.box label="Hue" onPress={(p) => move({ h: clamp(p.x / p.width) * 359.9 }, p.phase)} style={{ height: 22, position: "relative", justifyContent: "center" }}>
				<ui.box style={{ height: 14, borderRadius: 7, backgroundImage: HUES }} />
				<Thumb left={pick.h / 360} top={0.5} color={hueHex} />
			</ui.box>
			<ui.box style={{ flexDirection: "row", gap: 10, alignItems: "center" }}>
				<ui.box style={{ width: 30, height: 30, borderRadius: 15, flexShrink: 0, backgroundColor: hex as Style["backgroundColor"], transition: { duration: 120, colors: true } }} />
				<ui.field
					key="hex"
					value={pick.text}
					placeholder="#6E56CF"
					selectOnFocus
					onChange={(t) => {
						pick.text = t;
						const v = (t.trim().startsWith("#") ? t.trim() : "#" + t.trim()).toUpperCase();
						if (!isHex(v)) return;
						const c = hexToHsv(v);
						Object.assign(pick, { h: c.s === 0 || c.v === 0 ? pick.h : c.h, s: c.s, v: c.v, from: v });
						onChange(v);
					}}
					style={{ width: 120, fontFamily: "mono" }}
				/>
				<ui.text style={{ fontSize: "small", color: "text3" }}>Drag, or type a hex</ui.text>
			</ui.box>
		</ui.box>
	);
}
