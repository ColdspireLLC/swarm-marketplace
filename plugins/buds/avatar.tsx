import { ui, type Animation, type Style } from "swarm";
import { buildRig, tempos, type Piece } from "./motion";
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
function picture(p: Profile, mode: number, split: boolean | "motion", part = "") {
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
// The studio painter uses radians per second. Let the window play the
// independent curves from the neutral frame, with no script timer.

function wave(rate: number, sample: (phase: number) => string, delay = 0): Animation {
	const keyframes: NonNullable<Animation["keyframes"]> = {};
	// Sample one period. Swarm interpolates on its own clock between samples.
	for (let i = 0; i <= 12; i++) {
		const at = i === 0 ? "from" : i === 12 ? "to" : (`${Math.round((i * 10000) / 12) / 100}%` as const);
		keyframes[at] = { transform: sample(((i % 12) * Math.PI) / 6) };
	}
	return {
		keyframes,
		duration: Math.round((2000 * Math.PI) / rate),
		delay,
		pauseWhenHidden: enhancedUI || undefined,
		iterationCount: "infinite",
		easing: "linear",
	};
}
export function avatar(p: Profile, size: number, mode = 0, motion = true, neighbor = 0, studio?: { cycle: boolean; trigger: number }) {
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

	const seed = Array.from(p.name).reduce((n, c) => (31 * n + c.charCodeAt(0)) % 997, 0);
	const temper = String(p.temper || "Curious");
	const speed = tempos[temper] || 1,
		curious = temper === "Curious";
	const pace = Number(p.speed || 1) * speed;
	// Keep the outer loop stable when the expression changes. Changing its
	// keyframes remounts the whole subtree and interrupts transitions inside.
	const reach = temper === "Playful" ? 10 : 4;
	const delay = size >= 245 ? 0 : seed % 470;
	const open = { transform: "scaleY(1)" },
		closed = { transform: "scaleY(.065)" };
	const blink: Animation = {
		keyframes: {
			from: open,
			"20%": open,
			"21.83%": closed,
			"23.5%": open,
			...(curious ? { "25.66%": { transform: "scaleY(.1)" }, "27%": open } : {}),
			"70%": open,
			"71.83%": closed,
			"73.5%": open,
			to: open,
		},
		duration: Math.round(7560 / pace),
		delay,
		pauseWhenHidden: enhancedUI || undefined,
		iterationCount: "infinite",
	};

	const narrow = size > 80 ? Math.round(size * 0.63) : size;
	const media: Style["media"] =
		size >= 245
			? [
					{ maxWidth: 920, style: { width: 210, height: 210 } },
					{ maxWidth: 730, style: { width: 132, height: 132 } },
				]
			: [{ maxWidth: 560, style: { width: narrow, height: narrow } }];
	if (ui.format >= 40 && (studio || (size >= 37 && (motion || mode)))) {
		return nativeAvatar(p, { width: size, height: size, media }, mode, motion, neighbor, studio);
	}
	const layers = picture(p, mode, size >= 54 || (motion && size >= 37));
	const pose = layers[0][2];
	function animation(layer: string): Style {
		if (!motion) return {};
		if (layer.endsWith("Flipper")) {
			const side = layer === "leftFlipper" ? -1 : 1;
			return {
				transformOrigin: pose?.shoulders?.[layer],
				animation:
					mode === 3
						? sway("rotate(0deg)", "rotate(" + -side * 23 + "deg)", 370 / pace)
						: wave(3 * pace, (t) => "rotate(" + deg(0.13 * side * (Math.sin(t + side) - Math.sin(side))) + ")", delay),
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
		if (layer === "eyes" && ![3, 7, 11, 14].includes(mode)) {
			// Blink across the eye line even on the frog and high-crested pets.
			const y = p.shape === 14 ? -24 : p.shape === 5 ? -17 : p.shape === 18 ? 6 : p.extra === 3 || p.extra === 8 ? 9 : -7;
			return { transformOrigin: "50% " + (50 + y / 3.1).toFixed(2) + "%", animation: blink };
		}
		if (layer === "outfit") return { animation: sway("rotate(1deg)", "rotate(-1deg)", 1230 / pace) };
		return {};
	}
	const frame: Style = { width: size, height: size, media };
	const fill: Style = { ...frame, position: "absolute", left: 0, top: 0 };

	const move = motion ? { duration: mode === 7 ? 1100 : mode === 2 ? 600 : 420, ease: "inOut" as const } : undefined;
	const px = (v: number) => Number(((v * size) / 310).toFixed(2)) + "px";
	const deg = (v: number) => Number(((v * 180) / Math.PI).toFixed(2)) + "deg";
	const transform = pose
		? `translate(${px(pose.x)},${px(pose.y)}) rotate(${deg(pose.angle)}) scale(${pose.sx.toFixed(3)},${pose.sy.toFixed(3)})`
		: undefined;
	function layerView([layer, src, , source]: [string, string, Pose?, string?], front = false) {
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
			if (mode === 2) {
				// The painter samples the thinking pose near the top of the glance.
				gaze = wave(2.25 * pace, (t) => {
					const glance = (1 - Math.cos(t)) * 0.5;
					return "translate(" + px(-10 * glance) + "," + px(7 * glance) + ")";
				});
			} else if (mode === 0 && !neighbor) {
				const yaw = curious || p.shape === 20 ? 0.38 : temper === "Focused" ? 0.04 : 0.18;
				const faceAt = (v: number) =>
					"translateX(" + px(28 * v) + ") rotate(" + deg(0.08 * v) + ") scaleX(" + Math.cos(v * 0.84).toFixed(3) + ")";
				gaze = wave(1.56 * pace, (t) => faceAt(yaw * Math.sin(t)), delay);
			} else if (mode === 0) {
				const end = { transform: "translateX(0px) scaleX(1)" };
				const glance = { transform: "translateX(" + px(neighbor * (eyes ? 11 : 8)) + ") scaleX(.97)" };
				gaze = {
					keyframes: { from: end, "71%": end, "76%": glance, "84%": glance, "92%": end, to: end },
					duration: 10900,
					pauseWhenHidden: enhancedUI || undefined,
					iterationCount: "infinite",
					easing: "ease-in-out",
				};
			} else if (eyes && [4, 5, 8, 9].includes(mode))
				gaze = sway("translateX(" + px(-4) + ")", "translateX(" + px(4) + ")", (mode === 5 ? 370 : 820) / pace);
		}
		const liftArm = arm && mode === 3;
		const shift = arm
			? `translate(${px(liftArm ? -arm * 30 : 0)},${px(liftArm ? 2 : 0)}) rotate(${deg(liftArm ? arm * 1.47 - 0.13 * Math.sin(1) : 0)})`
			: `translate(${px(turn * (collar ? 10 : 28))},${px(tilt * (collar ? 8 : 18))}) rotate(${deg(turn * (collar ? 0.045 : 0.08))}) scale(${collar ? 1 : Math.cos(turn * 0.84).toFixed(3)},${collar ? 1 : Math.cos(tilt * 0.55).toFixed(3)})`;
		return (
			<ui.box
				key={front ? layer + "Front" : layer}
				style={{
					...fill,
					...(front ? { opacity: mode === 3 ? 1 : 0 } : {}),
					transform: shift,
					transformOrigin: arm ? pose.shoulders?.[layer] : "50% 50%",
					transition: move,
				}}
			>
				<ui.box parallax={follow || undefined} style={gaze ? { ...fill, animation: gaze } : fill}>
					{image}
				</ui.box>
			</ui.box>
		);
	}
	// Both passes pivot around the same shoulders. The front pass fades in
	// over the belly during the clap, without reparenting either moving arm.
	const rotation = curious ? 0.15 : 0.055;
	const body = layers.filter(([k]) => k !== "cue");
	const arms = body.filter(([k]) => k.endsWith("Flipper"));
	return (
		<ui.box
			style={{
				...frame,
				flexShrink: 0,
				position: "relative",
				animation: motion ? wave(1.56 * pace, (t) => "rotate(" + deg(rotation * Math.sin(t)) + ")", delay) : undefined,
			}}
		>
			<ui.box
				style={{
					...fill,
					animation: motion
						? wave(
								2.65 * pace,
								(t) => {
									const bob = Math.sin(t);
									return (
										"translateY(" + px(-reach * bob) + ") scale(" + (1 - 0.022 * bob).toFixed(4) + "," + (1 + 0.022 * bob).toFixed(4) + ")"
									);
								},
								delay,
							)
						: undefined,
				}}
			>
				<ui.box style={{ ...fill, transform, transition: move }}>
					{body.map((v) => layerView(v))}
					{arms.map((v) => layerView(v, true))}
				</ui.box>
			</ui.box>
			{layers.filter(([k]) => k === "cue").map((v) => layerView(v))}
		</ui.box>
	);
}

// Geometry and expressions are immutable. Changing mode, speed or playback
// sends only different targets to the existing clock in the window.
const rigs = new Map<string, ReturnType<typeof buildRig>>();
function nativeAvatar(
	p: Profile,
	frame: Style,
	mode: number,
	playing: boolean,
	neighbor: number,
	studio?: { cycle: boolean; trigger: number },
) {
	const [look] = visualTeam({ revision: 0, profiles: [p] });
	const { speed, name, sound, ...geometry } = look;
	const layers = picture(p, 0, "motion");
	const activities = !!studio || mode > 0 || Number(frame.width) >= 120;
	const key = JSON.stringify([geometry, !!studio, neighbor, activities]);
	let rig = rigs.get(key);
	if (!rig) {
		rig = buildRig(
			{ ...appearance, ...geometry },
			layers[0][2]!.bounds!,
			layers.map((l) => l[0]),
			!!studio,
			neighbor,
			activities,
		);
		if (rigs.size >= 24) rigs.delete(rigs.keys().next().value!);
		rigs.set(key, rig);
	}
	const tempo = tempos[String(p.temper || "Curious")] || 1;
	const duration = studio?.cycle ? 780 : mode === 7 ? 1100 : mode === 2 ? 600 : 420;
	const inputs = Array.from({ length: 15 }, (_, k) => +(k + 1 === mode));
	const fill: Style = { position: "absolute", top: 0, left: 0, width: "100%", height: "100%" };
	const expanded = !!(p.offsetX || p.offsetY || p.angle || Number(p.scale) > 100);
	const byLayer = new Map(layers.map((l) => [l[0], l]));
	function render(piece: Piece): ReturnType<typeof ui.box> | null {
		const { key, layer, bind, children, svg } = piece;
		const part = layer ? byLayer.get(layer) : undefined;
		if (layer && !part) return null;
		const preview = part?.[1];
		const asset =
			part?.[3] ||
			(key === "glass" || key === "sleep" || key === "question"
				? images[key]
				: (layer === "material" || layer === "bib") && preview
					? material(preview)
					: undefined);
		const src =
			asset ||
			preview ||
			(svg
				? "data:image/svg+xml;base64," +
					btoa(
						'<svg xmlns="http://www.w3.org/2000/svg" width="310" height="310" viewBox="-155 -155 310 310" stroke-linecap="round" stroke-linejoin="round">' +
							svg +
							"</svg>",
					)
				: "");
		const alt = layer === "material" ? p.name : key === "glass" && mode === 2 ? p.name + " cue" : "";
		const oversize = expanded && layer && /^(neck|collar)/.test(layer);
		return (
			<ui.box key={key} style={fill} motionBind={bind} motionPath={piece.stroke}>
				{piece.stroke ? null : children ? (
					children.map(render)
				) : (
					<ui.image
						src={src}
						preview={asset ? preview : undefined}
						motionPath={piece.clip}
						decorative={!alt}
						alt={alt}
						style={oversize ? { ...fill, transform: "scale(1.258065)" } : fill}
					/>
				)}
			</ui.box>
		);
	}
	return (
		<ui.box
			style={{ ...frame, flexShrink: 0, position: "relative" }}
			trackPointer={!!studio}
			motion={{
				nodes: rig.nodes,
				rate: tempo * Number(speed || 1),
				paused: !playing,
				inputs,
				duration: Math.round(duration * tempo),
				release: [0, Math.round(600 * tempo)],
				trigger: studio?.trigger,
				seek: !playing ? ([0, 1.8, 4.6, 6.9, 2, 3, 4, 5][mode] ?? 1.2) * tempo : undefined,
			}}
		>
			{rig.pieces.map(render)}
		</ui.box>
	);
}
