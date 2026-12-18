import { ui, type Animation, type Style } from "swarm";
import { material } from "./material";
import { portrait, type Pose } from "./art";
import { visualTeam } from "./activity";
import type { Profile } from "./team";
import index from "./artwork.txt";
import presets from "./presets.txt";
import rules from "./rules.txt";

// Older hosts, including the one with movable shelves (37), only know
// the vector fallback. Keep the renderer and the editor on the same gate.
export const enhancedUI = ui.format >= 38;
const appearance = JSON.parse(rules).appearance;
// Pre-rendered transparent layers from the Design painter. Key by geometry,
// not by profile, so changing glasses keeps the texture of the same muzzle.
const images: Record<string, string> = JSON.parse(index);
function layerKey(part: string, svg: string) {
	const value = part + ":" + svg;
	let hash = 2166136261;
	for (let i = 0; i < value.length; i++) hash = Math.imul(hash ^ value.charCodeAt(i), 16777619);
	return (hash >>> 0).toString(36);
}
const marks = new Map<string, string>();
const cache = new Map<string, [string, string, Pose?, string?][]>();
function picture(p: Profile, mode: number, split: boolean, part = "") {
	const [look] = visualTeam({ revision: 0, profiles: [p] });
	// Name, speed and personality configure the motion clock separately.
	const { name, speed, sound, tracking, ...geometry } = look;
	const key = JSON.stringify([geometry, mode, split, part]);
	let layers = cache.get(key);
	if (!layers) {
		layers = portrait({ ...appearance, ...look }, mode, split, part).map(([k, v, pose]) => [
			k,
			"data:image/svg+xml;base64," + btoa(v),
			pose,
			split ? images[layerKey(k, v)] : undefined,
		]);
		if (cache.size >= 96) cache.delete(cache.keys().next().value!);
		cache.set(key, layers);
	}
	return layers;
}
// Match the actual rendered geometry. A saved look can use the same
// silhouette as a preset while changing its expression or accessories.
const tiles = new Map((JSON.parse(presets) as Profile[]).map((p) => [p.shape, p]));
export function portraitMark(p: Profile) {
	const preset = tiles.get(p.shape);
	if (enhancedUI && preset && picture(p, 0, false)[0][1] === picture(preset, 0, false)[0][1]) {
		return images["tile" + p.shape];
	}
	return mark(p);
}
export function mark(p: Profile) {
	const src = picture(p, 0, false)[0][1];
	let value = marks.get(src);
	if (!value) {
		const svg = atob(src.split(",")[1]);
		value = svg.includes('viewBox="0 0 310 310"')
			? "data:image/svg+xml;base64," + btoa(svg.replace('viewBox="0 0 310 310"', 'viewBox="18 18 274 274"'))
			: src;
		if (marks.size >= 64) marks.delete(marks.keys().next().value!);
		marks.set(src, value);
	}
	return value;
}
// Keep the still gallery in the same material as the full-size portrait.
// Only the current page requests textures. There are no clocks on these layers.
export function thumbnail(p: Profile, large = false, preset = "", part = "") {
	const customFit = !!(p.offsetX || p.offsetY || p.angle || Number(p.scale) > 100);
	const style: Style = {
		width: "100%",
		height: large ? 140 : 110,
		media: [
			{ maxWidth: 920, style: { height: large ? 96 : 78 } },
			{ maxWidth: 520, style: { height: large ? 76 : 58 } },
		],
	};
	if (part) return <ui.image src={picture(p, 0, false, part)[0][1]} alt="" style={style} />;
	if (preset && enhancedUI) return <ui.image src={images[preset]} preview={mark(p)} alt="" style={style} />;
	if (!enhancedUI || customFit) return <ui.image src={mark(p)} alt="" style={style} />;
	return (
		<ui.box style={{ ...style, position: "relative" }}>
			{picture(p, 0, true).map(([part, svg, , asset]) => (
				<ui.image
					key={part}
					src={asset || (part === "material" ? material(svg) : svg)}
					alt=""
					preview={asset || part === "material" ? svg : undefined}
					style={{ position: "absolute", top: 0, left: 0, width: "100%", height: "100%", transform: "scale(1.2)" }}
				/>
			))}
		</ui.box>
	);
}
function sway(from: string, to: string, duration: number): Animation {
	return {
		keyframes: { from: { transform: from }, to: { transform: to } },
		direction: "alternate",
		pauseWhenHidden: enhancedUI || undefined,
		iterationCount: "infinite",
		duration: Math.round(duration),
		easing: "ease-in-out",
	};
}
const rhythms: Record<string, [number, number, number]> = {
	Playful: [1.18, 5, 0.038],
	Sleepy: [0.7, 2, 0.016],
	Focused: [0.96, 1, 0.012],
	Curious: [1, 3, 0.024],
	Calm: [0.84, 2, 0.018],
	Mischievous: [1.1, 5, 0.026],
};
export function avatar(p: Profile, size: number, mode = 0, motion = true, neighbor = 0) {
	if (!motion && !mode && size < 54) {
		const src = portraitMark(p);
		return (
			<ui.image
				src={src}
				preview={src.startsWith("artwork/") ? mark(p) : undefined}
				alt={p.name}
				style={{ width: size, height: size, flexShrink: 0 }}
			/>
		);
	}
	const layers = picture(p, mode, size >= 54 || (motion && size >= 42));
	const seed = Array.from(p.name).reduce((n, c) => (31 * n + c.charCodeAt(0)) % 997, 0);
	const [speed, tilt, bob] = rhythms[String(p.temper)] || rhythms.Curious;
	const pace = Number(p.speed || 1) * speed * (0.94 + (seed % 13) / 100);
	// Keep the outer loop stable when the expression changes. Changing its
	// keyframes remounts the whole subtree and interrupts the springs inside.
	const reach = Math.max(1, Math.round(size * bob));
	const blink: Animation = {
		keyframes: {
			from: { transform: "scaleY(1)" },
			"92%": { transform: "scaleY(1)" },
			"96%": { transform: "scaleY(0.08)" },
			to: { transform: "scaleY(1)" },
		},
		duration: Math.round((3060 + seed) / pace),
		pauseWhenHidden: enhancedUI || undefined,
		iterationCount: "infinite",
	};
	const pose = layers[0][2];
	const narrow = size > 80 ? Math.round(size * 0.63) : size;
	const media: Style["media"] =
		size >= 245
			? [
					{ maxWidth: 920, style: { width: 210, height: 210 } },
					{ maxWidth: 730, style: { width: 132, height: 132 } },
				]
			: [{ maxWidth: 560, style: { width: narrow, height: narrow } }];
	function animation(layer: string): Style {
		if (!motion) return {};
		if (layer.endsWith("Flipper")) {
			const side = layer === "leftFlipper" ? -1 : 1;
			return {
				transformOrigin: pose?.shoulders?.[layer],
				animation: sway("rotate(" + -side * 12 + "deg)", "rotate(" + side * 14 + "deg)", 800 / pace),
			};
		}
		if (layer === "cue") {
			if (mode === 4) return { animation: sway("translate(-2px,1px) rotate(-4deg)", "translate(2px,-2px) rotate(5deg)", 840 / pace) };
			if (mode === 5 || mode === 9)
				return { transformOrigin: "50% 76%", animation: sway("scaleY(.97)", "scaleY(1.01)", (mode === 5 ? 215 : 480) / pace) };
			if (mode === 8) return { transformOrigin: "50% 72%", animation: sway("rotate(-2deg)", "rotate(2deg)", 1250 / pace) };
			if (mode === 3 || mode === 11) return { animation: sway("scale(.86)", "scale(1.04)", 470 / pace) };
			return {
				transformOrigin: mode === 2 ? "80% 20%" : "50% 60%",
				animation: sway("scale(0.88) rotate(-5deg)", "scale(1.06) rotate(4deg)", 610 / pace),
			};
		}
		if (layer === "eyes" && mode !== 7) return { transformOrigin: "50% 48%", animation: blink };
		if (layer === "outfit") return { animation: sway("rotate(1deg)", "rotate(-1deg)", 1230 / pace) };
		return {};
	}
	const frame: Style = { width: size, height: size, media };
	const fill: Style = { ...frame, position: "absolute", left: 0, top: 0 };

	const move = motion ? { spring: { duration: 320, bounce: 0.06 } } : undefined;
	const px = (v: number) => Number(((v * size) / 310).toFixed(2)) + "px";
	const deg = (v: number) => Number(((v * 180) / Math.PI).toFixed(2)) + "deg";
	const transform = pose
		? `translate(${px(pose.x)},${px(pose.y)}) rotate(${deg(pose.angle)}) scale(${pose.sx.toFixed(3)},${pose.sy.toFixed(3)})`
		: undefined;
	function layerView([layer, src, , source]: [string, string, Pose?, string?]) {
		const eyes = layer === "eyes",
			face = eyes || layer === "face" || layer === "outfit",
			collar = layer === "collar";
		const arm = layer.endsWith("Flipper") ? (layer === "leftFlipper" ? -1 : 1) : 0;
		const follow =
			motion && p.tracking && enhancedUI && mode !== 7
				? (eyes ? 0.041 : face ? 0.027 : collar ? 0.012 : 0) * size * (mode === 2 ? 0.42 : 1)
				: 0;
		const asset = enhancedUI && source;
		const shaded = layer === "material" && size >= 54 && enhancedUI;
		const expanded = collar && !!(p.offsetX || p.offsetY || p.angle || Number(p.scale) > 100);
		const image = (
			<ui.image
				alt={layer === "body" || layer === "material" ? p.name : p.name + " " + layer}
				src={asset || (shaded ? material(src) : src)}
				preview={asset || shaded ? src : undefined}
				style={{ ...fill, ...(expanded ? { transform: "scale(1.258065)" } : {}), ...animation(layer) }}
			/>
		);
		if (!pose || (!face && !collar && !arm))
			return (
				<ui.box
					key={layer === "cue" ? "cue-" + mode : layer}
					style={fill}
					transition={
						motion && layer === "cue" ? { duration: 220, enter: { opacity: 0, scale: 0.75 }, exit: { opacity: 0, scale: 0.9 } } : undefined
					}
				>
					{image}
				</ui.box>
			);
		const { turn, tilt } = pose;
		// Glance at the adjacent Bud on a slow beat. All facial features turn
		// together, with the eyes travelling a little further than the glasses.
		let gaze: Animation | undefined;
		if (motion && face && mode !== 7) {
			const side = neighbor || (seed % 2 ? 1 : -1);
			const end = { transform: "translateX(0px) scaleX(1)" };
			const glance = { transform: "translateX(" + px(side * (eyes ? 11 : 8)) + ") scaleX(.97)" };
			if (mode === 0)
				gaze = {
					keyframes: { from: end, "71%": end, "76%": glance, "84%": glance, "92%": end, to: end },
					duration: neighbor ? 10900 : Math.round((9700 + seed * 2) / pace),
					pauseWhenHidden: enhancedUI || undefined,
					iterationCount: "infinite",
					easing: "ease-in-out",
				};
			else if (eyes && [4, 5, 8, 9].includes(mode))
				gaze = sway("translateX(" + px(-4) + ")", "translateX(" + px(4) + ")", (mode === 5 ? 370 : 820) / pace);
		}
		const shift = arm
			? `rotate(${mode === 3 ? arm * 84 : 0}deg) translate(${px(mode === 3 ? -arm * 32 : 0)},${px(mode === 3 ? 8 : 0)})`
			: `translate(${px(turn * (collar ? 10 : 28))},${px(tilt * (collar ? 8 : 18))}) rotate(${deg(turn * (collar ? 0.045 : 0.08))}) scale(${collar ? 1 : Math.cos(turn * 0.84).toFixed(3)},${collar ? 1 : Math.cos(tilt * 0.55).toFixed(3)})`;
		return (
			<ui.box
				key={layer}
				style={{
					...fill,
					transform: shift,
					transformOrigin: arm ? pose.shoulders?.[layer] : "50% 50%",
					transition: arm && motion ? { duration: 380, ease: "inOut" } : move,
				}}
			>
				<ui.box parallax={follow || undefined} style={gaze ? { ...fill, animation: gaze } : fill}>
					{image}
				</ui.box>
			</ui.box>
		);
	}
	return (
		<ui.box
			style={{
				width: size,
				height: size,
				media,
				flexShrink: 0,
				position: "relative",
				animation: motion
					? sway("translateY(1px) rotate(-" + tilt + "deg)", "translateY(-" + reach + "px) rotate(" + tilt + "deg)", 1190 / pace)
					: undefined,
			}}
		>
			<ui.box style={{ ...fill, transform, transition: move }}>{layers.filter(([k]) => k !== "cue").map(layerView)}</ui.box>
			{layers.filter(([k]) => k === "cue").map(layerView)}
		</ui.box>
	);
}
