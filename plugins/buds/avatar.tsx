import { ui, type Animation, type Style } from "swarm";
import { buildRig, tempos, type Piece } from "./motion";
import { withAppearance } from "./validation";
import { material } from "./material";
import { accessorySize, book, portrait, type Pose } from "./art";
import { visualTeam } from "./activity";
import type { Profile } from "./team";
import index from "./artwork.txt";
import presets from "./presets.txt";

// Older hosts, including the one with movable shelves (37), only know
// the vector fallback. Keep the renderer and the editor on the same gate.
export const enhancedUI = ui.format >= 38;
// Pre-rendered transparent layers from the Design painter. Key by geometry,
// not by profile, so changing glasses keeps the texture of the same muzzle.
const images: Record<string, string> = JSON.parse(index);
function layerKey(part: string, svg: string) {
	const value = part + ":" + svg;
	let hash = 2166136261;
	for (let i = 0; i < value.length; i++) hash = Math.imul(hash ^ value.charCodeAt(i), 16777619);
	return (hash >>> 0).toString(36);
}
function textured(layer?: string) {
	return (
		!!layer &&
		/^(material|bib|paw|drop|ear|cat|roundEar|neck|collar|pip|ribbon|flame|tuft|wake|wisp|wind|gust|starlight|binary|orbit|toadstool|spines|bandit|ruff|shoe)/.test(
			layer,
		)
	);
}
const marks = new Map<string, string>();
const cache = new Map<string, [string, string, Pose?, string?][]>();
function picture(p: Profile, mode: number, split: boolean | "motion" | "activity" | "compose", part = "") {
	const [look] = visualTeam({ revision: 0, profiles: [p] });
	// Name, speed and personality configure the motion clock separately.
	const { name, speed, sound, tracking, ...geometry } = look;
	const key = JSON.stringify([geometry, mode, split, part]);
	let layers = cache.get(key);
	if (!layers) {
		layers = portrait(withAppearance({ ...look, name: p.name }), mode, split, part).map(([k, v, pose]) => [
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
/** The character at rest as SVG layers of one frame, its body first: what portrait.ts draws as one picture. */
export function layersOf(p: Profile): string[] {
	const layers = picture(p, 0, "compose").map(([part, src]) => [part, atob(src.slice(src.indexOf(",") + 1))] as const);
	return [...layers.filter(([part]) => part === "material"), ...layers.filter(([part]) => part !== "material")].map(([, svg]) => svg);
}
// Match the actual rendered geometry. A saved look can use the same
// silhouette as a preset while changing its expression or accessories.
const tiles = new Map((JSON.parse(presets) as Profile[]).map((p) => [p.shape, p]));
export function portraitMark(p: Profile, mode = 0) {
	const preset = tiles.get(p.shape);
	if (!mode && enhancedUI && preset && picture(p, 0, false)[0][1] === picture(preset, 0, false)[0][1]) {
		return images["tile" + p.shape];
	}
	return mark(p, mode);
}
export function mark(p: Profile, mode = 0) {
	const src = picture(p, mode, false)[0][1];
	let value = marks.get(src);
	if (!value) {
		const svg = atob(src.split(",")[1]);
		value =
			![8, 14, 15].includes(Number(p.extra)) && svg.includes('viewBox="0 0 310 310"')
				? "data:image/svg+xml;base64," + btoa(svg.replace('viewBox="0 0 310 310"', 'viewBox="18 18 274 274"'))
				: src;
		if (marks.size >= 64) marks.delete(marks.keys().next().value!);
		marks.set(src, value);
	}
	return value;
}
// Keep the still gallery in the same material as the full-size portrait.
// Only the current page requests textures. There are no clocks on these layers.
/** size, where given, takes the place of the gallery's own heights: a tile's picture sized by its tile. */
export function thumbnail(p: Profile, large = false, preset = "", part = "", size?: Style) {
	const customFit = accessorySize(p) > 310;
	const style: Style = size ?? {
		width: "100%",
		height: large ? 140 : 110,
		media: [
			{ maxWidth: 920, style: { height: large ? 96 : 78 } },
			{ maxWidth: 520, style: { height: large ? 76 : 58 } },
		],
	};
	if (part) {
		const svg = picture(p, 0, false, part)[0][1];
		const shaded = part === "extra" && enhancedUI;
		return <ui.image src={shaded ? material(svg) : svg} preview={shaded ? svg : undefined} alt="" style={style} />;
	}
	if (preset && enhancedUI) return <ui.image src={images[preset]} preview={mark(p)} alt="" style={style} />;
	if (!enhancedUI || customFit) return <ui.image src={mark(p)} alt="" style={style} />;
	return (
		<ui.box style={{ ...style, position: "relative" }}>
			{picture(p, 0, true).map(([part, svg, , asset]) => (
				<ui.image
					key={part}
					src={asset || (textured(part) ? material(svg) : svg)}
					alt=""
					preview={asset || textured(part) ? svg : undefined}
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
	return cycle(rate, (phase) => ({ transform: sample(phase) }), delay, 12);
}
function cycle(rate: number, sample: (phase: number) => Pick<Style, "transform" | "opacity">, delay: number, steps = 24): Animation {
	const keyframes: NonNullable<Animation["keyframes"]> = {};
	// Sample one period. Swarm interpolates on its own clock between samples.
	for (let i = 0; i <= steps; i++) {
		const at = i === 0 ? "from" : i === steps ? "to" : (`${Math.round((i * 10000) / steps) / 100}%` as const);
		keyframes[at] = sample(((i % steps) * 2 * Math.PI) / steps);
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
/** fit: a large one shrinks on a narrow window, for the studio; false keeps its size, for a page laid out for the phone. */
export function avatar(
	p: Profile,
	size: number,
	mode = 0,
	motion = true,
	neighbor = 0,
	studio?: { cycle: boolean; trigger: number },
	fit = true,
	lightweight = false,
) {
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
		closed = { transform: "scaleY(.19)" };
	const blink: Animation = {
		keyframes: {
			from: open,
			"20%": open,
			"21.83%": closed,
			"23.5%": open,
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
	const media: Style["media"] = !fit
		? undefined
		: size >= 245
			? [
					{ maxWidth: 920, style: { width: 210, height: 210 } },
					{ maxWidth: 730, style: { width: 132, height: 132 } },
				]
			: [{ maxWidth: 560, style: { width: narrow, height: narrow } }];
	// Keep thread-list badges on lightweight native keyframes. A full
	// motion graph per working row would exhaust the window's node limit.
	if (!lightweight && ui.format >= 40 && (studio || (size >= 37 && (motion || mode)))) {
		return nativeAvatar(
			p,
			{ width: size, height: size, media },
			mode,
			motion,
			neighbor,
			studio,
			size < 120 && motion ? ((seed * 379) % 997) / 100 : 0,
		);
	}
	// Still, in any state, it's in layers as at rest: its body shaded as
	// the tile's and its moving face's are, with no clock on any of them.
	const layers = picture(p, mode, motion && mode ? "activity" : !motion || size >= 37);
	const pose = layers[0][2];
	function animation(layer: string): Style {
		if (!motion) return {};
		if (mode === 5 && layer.startsWith("paw")) {
			const side = layer === "paw1" ? 1 : -1;
			return {
				animation: cycle(
					2.1 * pace,
					(t) => {
						const press = Math.max(0, side * Math.sin(7 * t)) ** 2 * Math.max(0, Math.min(1, 0.9 + Math.sin(t)));
						return { transform: "translate(" + px(-side * 4 * press) + "," + px(17 * press) + ")" };
					},
					delay,
					48,
				),
			};
		}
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
		if (layer === "eyes" && p.eyes !== 7 && p.rightEye !== 7 && ![3, 7, 11, 14].includes(mode)) {
			// The fallback shares the rendered eye line, including hat and scarf offsets.
			return { transformOrigin: "50% " + (pose?.eyeLine ?? 50) + "%", animation: blink };
		}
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
			collar = /^(neck|collar)/.test(layer);
		const arm = layer.endsWith("Flipper") ? (layer === "leftFlipper" ? -1 : 1) : 0;
		const follow =
			motion && p.tracking && enhancedUI && ![4, 5, 7, 8, 9].includes(mode)
				? (eyes ? 0.041 : face ? 0.027 : 0) * size * (mode === 2 ? 0.42 : 1)
				: 0;
		const asset = enhancedUI && source;
		const shaded = textured(layer) && (size >= 54 || !motion) && enhancedUI;
		const expanded = (collar || layer === "outfit") && accessorySize(p) > 310;
		const image = (
			<ui.image
				alt={layer === "body" || layer === "material" ? p.name : p.name + " " + layer}
				src={asset || (shaded ? material(src) : src)}
				preview={asset || shaded ? src : undefined}
				style={{ ...fill, ...(expanded ? { transform: "scale(" + accessorySize(p) / 310 + ")" } : {}), ...animation(layer) }}
			/>
		);
		if (!pose || (!face && !arm))
			return (
				<ui.box key={layer} style={fill}>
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
			} else if ([4, 5, 8, 9].includes(mode)) {
				const rate = mode === 8 ? (2 * Math.PI) / book.period : mode === 5 || mode === 9 ? 2.6 : 3;
				const yaw = mode === 5 ? 0.19 : mode === 9 ? 0.22 : mode === 8 ? 0.17 : 0.12;
				gaze = wave(
					rate * pace,
					(t) => {
						const time = t / rate;
						const line = Math.min(time, book.start) % (book.start / 2);
						const turn = mode === 8 ? yaw * (1 - 2 * Math.min(1.28 * line, 6 * (book.start / 2 - line))) : yaw * Math.sin(t);
						return "translateX(" + px(28 * turn) + ") rotate(" + deg(0.08 * turn) + ") scaleX(" + Math.cos(turn * 0.84).toFixed(4) + ")";
					},
					delay,
				);
			}
		}
		const liftArm = arm && mode === 3;
		const shift = arm
			? `translate(${px(liftArm ? -arm * 30 : 0)},${px(liftArm ? 2 : 0)}) rotate(${deg(liftArm ? arm * 1.47 - 0.13 * Math.sin(1) : 0)})`
			: `translate(${px(turn * 28)},${px(tilt * 18)}) rotate(${deg(turn * 0.08)}) scale(${Math.cos(turn * 0.84).toFixed(3)},${Math.cos(tilt * 0.55).toFixed(3)})`;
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
	const rotation = [4, 5, 8, 9].includes(mode) ? 0.035 : curious ? 0.15 : 0.055;
	const body = layers.filter(([k]) => !k.startsWith("cue"));
	const cues = layers.filter(([k]) => k.startsWith("cue"));
	// The prop follows the vertical lift, outside the head turn. Its moving
	// parts share the same clock and local coordinates, including on resize.
	function prop() {
		if (!cues.length) return null;
		const pivot = pose?.pivots;
		const smooth = (x: number) => {
			const u = Math.min(1, Math.max(0, x));
			return u * u * (3 - 2 * u);
		};
		const light = (t: number) => ((1 + Math.sin(t - 0.55)) / 2) ** 3;
		const loop = (rate: number, sample: (t: number) => Pick<Style, "transform" | "opacity">) => cycle(rate * pace, sample, delay);
		// A zero scale defaults to one in the native transform. Keep
		// the page edge-on when the cosine crosses zero.
		const factor = (n: number) => (Math.abs(n) < 0.0001 ? 0.0001 : n).toFixed(5);
		function part(key: string): Animation | undefined {
			const j = Number(key.slice(-1));
			if (mode === 8 && key === "cueLeaf") {
				// Keep the reset hidden behind the cover.
				const keyframes: NonNullable<Animation["keyframes"]> = { from: { opacity: 0 }, to: { opacity: 0 } };
				for (let step = 0; step <= 24; step++) {
					const angle = Math.PI * smooth(step / 24);
					const time = book.start + (book.duration * step) / 24;
					const at = `${Math.round((time * 100000) / book.period) / 1000}%` as const;
					const skew = -Math.atan(2 * Math.tan(book.lift * Math.sin(angle)));
					keyframes[at] = {
						opacity: smooth(6 * Math.sin(angle)),
						transform: "scaleX(" + factor(-Math.cos(angle)) + ") skewY(" + deg(skew) + ")",
					};
				}
				return {
					keyframes,
					duration: Math.round((book.period * 1000) / pace),
					delay,
					pauseWhenHidden: enhancedUI || undefined,
					iterationCount: "infinite",
					easing: "linear",
				};
			}
			if (key.startsWith("cueCheck"))
				return loop((2 * Math.PI) / 3.6, (t) => {
					const time = (3.6 * t) / (2 * Math.PI);
					const progress = smooth(5 * Math.min(time - 0.36 - j * 0.72, 3.6 - time));
					return { transform: "scale(" + factor(progress) + ")", opacity: progress > 0.01 ? 1 : 0 };
				});
			if (key === "cueStatus") return loop(2.1, (t) => ({ opacity: 0.38 + 0.62 * smooth(0.9 + Math.sin(t)) }));
			if (key.startsWith("cueSpark")) return loop(6, (t) => ({ transform: "scale(" + factor(1 + (4 / 13) * Math.sin(t + j)) + ")" }));
			if (key === "cueGlow") return loop(2.25, (t) => ({ opacity: light(t) }));
			if (key === "cueRays")
				return loop(2.25, (t) => {
					const u = smooth((light(t) - 0.35) / 0.65);
					return { opacity: u, transform: "scale(" + factor(0.8 + 0.2 * u) + ")" };
				});
			if (key === "cueGlint")
				return loop(2.25, (t) => {
					const yaw = 0.2 * Math.sin(t);
					return { transform: "translateX(" + px(12 * yaw) + ") scaleX(" + factor(Math.cos(yaw)) + ")" };
				});
		}
		function whole() {
			if (mode === 2)
				return loop(2.25, (t) => {
					const nod = Math.sin(t - 0.4);
					return {
						transform:
							"translateY(" +
							px(-4 * nod - 3 * light(t)) +
							") rotate(" +
							deg(0.15 + 0.09 * nod) +
							") scale(" +
							factor(0.91 + 0.09 * light(t)) +
							")",
					};
				});
			if (mode === 4) return loop(3, (t) => ({ transform: "translate(" + px(3 * Math.sin(t)) + "," + px(2 * (Math.cos(t) - 1)) + ")" }));
			if (mode === 10)
				return cycle(
					pace,
					(t) => ({ transform: "translateY(" + px(4 * Math.sin(2 * t)) + ") rotate(" + deg(0.08 * Math.sin(5 * t)) + ")" }),
					delay,
					48,
				);
			if ([6, 7, 15].includes(mode)) return loop(3, (t) => ({ transform: "translateY(" + px(4 * Math.sin(t)) + ")" }));
		}
		const bob =
			motion && mode !== 2 && mode !== 5 ? wave(2.65 * pace, (t) => "translateY(" + px(-reach * Math.sin(t)) + ")", delay) : undefined;
		return (
			<ui.box
				key={"cue-" + mode}
				style={{ ...fill, animation: bob }}
				transition={motion ? { duration: 200, enter: { opacity: 0, scale: 0.86 } } : undefined}
			>
				<ui.box style={{ ...fill, transformOrigin: pivot?.cue, animation: motion ? whole() : undefined }}>
					{cues.map(([key, src], i) => (
						<ui.image
							key={key}
							alt={i === 0 ? p.name + " cue" : ""}
							src={src}
							style={{ ...fill, transformOrigin: pivot?.[key], animation: motion ? part(key) : undefined }}
						/>
					))}
				</ui.box>
			</ui.box>
		);
	}
	const hands = cues.length && mode !== 5 ? body.filter(([k]) => k === "paws") : [];
	const posed = (parts: typeof body) => (
		<ui.box
			style={{ ...fill, animation: motion ? wave(1.56 * pace, (t) => "rotate(" + deg(rotation * Math.sin(t)) + ")", delay) : undefined }}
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
					{parts.map((v) => layerView(v))}
					{parts.filter(([k]) => k.endsWith("Flipper")).map((v) => layerView(v, true))}
				</ui.box>
			</ui.box>
		</ui.box>
	);
	return (
		<ui.box style={{ ...frame, flexShrink: 0, position: "relative" }}>
			{posed(hands.length ? body.filter(([k]) => k !== "paws") : body)}
			{prop()}
			{hands.length ? posed(hands) : null}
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
	studio: { cycle: boolean; trigger: number } | undefined,
	phase: number,
) {
	const [look] = visualTeam({ revision: 0, profiles: [p] });
	const { speed, name, sound, ...geometry } = look;
	const layers = picture(p, 0, "motion");
	// Keep the same springs and prop layers when an activity returns
	// to idle. The large team list and tiny badges already use keyframes.
	const activities = playing || !!studio || mode > 0 || Number(frame.width) >= 120;
	const key = JSON.stringify([geometry, !!studio, neighbor, activities]);
	let rig = rigs.get(key);
	if (!rig) {
		rig = buildRig(
			withAppearance({ ...geometry, name: p.name }),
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
	const duration = studio?.cycle || [4, 5, 8, 9].includes(mode) ? 780 : mode === 7 ? 1100 : mode === 2 ? 600 : 420;
	const inputs = Array.from({ length: 15 }, (_, k) => +(k + 1 === mode));
	if (!studio) inputs.push(phase);
	const fill: Style = { position: "absolute", top: 0, left: 0, width: "100%", height: "100%" };
	const expanded = accessorySize(p) > 310;
	const byLayer = new Map(layers.map((l) => [l[0], l]));
	function render(piece: Piece): ReturnType<typeof ui.box> | null {
		const { key, layer, bind, children, svg } = piece;
		const part = layer ? byLayer.get(layer) : undefined;
		if (layer && !part) return null;
		const preview = part?.[1];
		const asset =
			part?.[3] ||
			(key === "glass" || key === "sleep" || key === "question" ? images[key] : textured(layer) && preview ? material(preview) : undefined);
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
		const oversize = expanded && layer && /^(neck|collar|outfit)/.test(layer);
		// Only moving images need a transform box. Keep the stationary
		// layers directly in their parent, including the coat and face.
		const picture =
			!piece.stroke && !children ? (
				<ui.image
					key={key}
					src={src}
					preview={asset ? preview : undefined}
					motionPath={piece.clip}
					decorative={!alt}
					alt={alt}
					style={oversize ? { ...fill, transform: "scale(" + accessorySize(p) / 310 + ")" } : fill}
				/>
			) : null;
		if (picture && !oversize && !Object.keys(bind).length) return picture;
		return (
			<ui.box key={key} style={fill} motionBind={bind} motionPath={piece.stroke}>
				{children ? children.map(render) : picture}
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
				release: [0, 600, 0, 780, 780, 0, 0, 780, 780].map((ms) => Math.round(ms * tempo)),
				trigger: studio?.trigger,
				seek: !playing ? ([0, 1.8, 4.6, 6.9, 2, 3, 4, 5][mode] ?? 1.2) * tempo : undefined,
			}}
		>
			{rig.pieces.map(render)}
		</ui.box>
	);
}
