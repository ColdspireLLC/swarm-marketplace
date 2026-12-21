import type { UIMotionNode, UIMotionBind, UIMotionPath } from "swarm";
import { headOffset, book, laptop, clipboard, magnifier, faceLayout, naturalMouth, type Pose } from "./art";
import type { Profile } from "./team";

// Build a shared expression graph once per look. A result is an index
// into the window's frame sample. Identical subexpressions share a slot.
type Value = number | { id: number };
type Transform = { x?: Value; y?: Value; r?: Value; sx?: Value; sy?: Value; scale?: Value; alpha?: Value; ox?: number; oy?: number };
export type Piece = {
	key: string;
	bind: UIMotionBind;
	clip?: UIMotionPath;
	stroke?: UIMotionPath;
	layer?: string;
	svg?: string;
	children?: Piece[];
};
export const tempos: Record<string, number> = { Playful: 1.28, Calm: 0.72, Curious: 1, Sleepy: 0.58, Focused: 0.91, Mischievous: 1.14 };
export function buildRig(
	p: Profile,
	bounds: NonNullable<Pose["bounds"]>,
	layers: string[],
	studio: boolean,
	neighbor: number,
	activities: boolean,
) {
	const nodes: UIMotionNode[] = [];
	const slots = new Map<string, { id: number }>();
	function slot(v: Value): number {
		return typeof v === "number" ? (v === 0 ? 0 : op("const", 0, 0, v).id) : v.id;
	}
	function op(name: string, x: Value = 0, y: Value = 0, value = 0): { id: number } {
		const a = slot(x),
			b = slot(y),
			key = name + ":" + a + ":" + b + ":" + value;
		let ref = slots.get(key);
		if (!ref) {
			ref = { id: nodes.push({ op: name, ...(a ? { a } : {}), ...(b ? { b } : {}), ...(value ? { value } : {}) }) };
			slots.set(key, ref);
		}
		return ref;
	}
	function reduce(name: string, terms: Value[]): Value {
		const product = name === "mul",
			sum = name === "add";
		return terms.reduce((a, b) => {
			if (typeof a === "number" && typeof b === "number")
				return product ? a * b : sum ? a + b : name === "min" ? Math.min(a, b) : Math.max(a, b);
			if (sum && (a === 0 || b === 0)) return a === 0 ? b : a;
			if (product && (a === 1 || b === 1)) return a === 1 ? b : a;
			return op(name, a, b);
		});
	}
	const add = (...v: Value[]) => reduce("add", v);
	const mul = (...v: Value[]) => (v.includes(0) ? 0 : reduce("mul", v));
	const sub = (x: Value, y: Value) => add(x, mul(-1, y));
	const min = (...v: Value[]) => reduce("min", v),
		max = (...v: Value[]) => reduce("max", v);
	const sin = (v: Value) => op("sin", v),
		cos = (v: Value) => op("cos", v);
	const pow = (v: Value, n: number) => op("pow", v, n),
		abs = (v: Value) => op("abs", v),
		gt = (x: Value, y: Value) => op("gt", x, y);
	const sat = (v: Value) => min(1, max(0, v));
	const ease = (v: Value) => {
		const q = sat(v);
		return mul(q, q, sub(3, mul(2, q)));
	};
	const mix = (x: Value, y: Value, f: Value) => add(x, mul(f, sub(y, x)));
	function bind({ x = 0, y = 0, r = 0, scale = 1, sx = scale, sy = scale, alpha = 1, ox = 0, oy = 0 }: Transform) {
		const b: UIMotionBind = {};
		if (x !== 0) b.x = slot(mul(x, 1 / 310));
		if (y !== 0) b.y = slot(mul(y, 1 / 310));
		if (ox) b.originX = slot(0.5 + ox / 310);
		if (oy) b.originY = slot(0.5 + oy / 310);
		if (r !== 0) b.angle = slot(r);
		if (sx !== 1) b.scaleX = slot(sx);
		if (sy !== 1) b.scaleY = slot(sy);
		if (alpha !== 1) b.opacity = slot(alpha);
		return b;
	}
	const image = (layer: string, tr: Transform = {}, key = layer): Piece => ({ key, layer, bind: bind(tr) });
	const group = (key: string, tr: Transform, children: Piece[]): Piece => ({ key, bind: bind(tr), children });
	function vector(key: string, svg: string, tr: Transform = {}): Piece {
		return { key, svg, bind: bind(tr) };
	}
	const t = op("time");
	const wave = (rate: number, offset = 0) => sin(add(mul(t, rate), offset));
	const i = Number(p.shape),
		temper = String(p.temper || "Curious"),
		tempo = tempos[temper] || 1;
	const inquisitive = temper === "Curious",
		sleepy = temper === "Sleepy";
	const gx = p.tracking ? op("pointerX") : 0,
		gy = p.tracking ? op("pointerY") : 0;
	const states: Value[] = Array.from({ length: 15 }, (_, j) => op("input", 0, 0, j));
	const kick = studio ? op("follow", gt(0.52 * tempo, min(op("entered"), op("since"))), 0, 11 / tempo) : 0;
	if (studio) {
		const idle = op("idle");
		const nap = ease(mul(sub(idle, (sleepy ? 12 : 45) * tempo), 1 / (1.1 * tempo)));
		states[6] = add(states[6], mul(nap, sub(1, sat(add(...states)))));
	}
	const rest = sub(1, sat(add(...states, kick)));
	// Input weights sum to at most one, even after interrupted changes.
	// Only the dominant tool can be visible. Let the hands return between tools.
	for (const j of [3, 4, 7, 8]) states[j] = activities ? pow(max(0, sub(mul(2, states[j]), 1)), 1.5) : 0;
	const [listen, think, done, research, code, wait, sleep, reading, testing, trouble, excited, curious, surprise, relieved, confused] =
		states;
	// A quick double take on a state change, then settle into the longer pose.
	const reaction = max(done, wait, trouble);
	const notice = mul(reaction, max(0, sub(1, mul(1.15, op("idle")))));
	const playful = temper === "Playful";
	const focused = temper === "Focused";
	const stretch = mul(rest, pow(max(0, cos(add(mul(t, sleepy ? 0.67 : focused ? 0.31 : 0.45), -4.6))), 18));
	const glance = mul(0.5, add(1, wave(2.25))),
		lean = mul(0.5, add(1, wave(2.25, -0.32))),
		light = pow(mul(0.5, add(1, wave(2.25, -0.55))), 3);
	const bob = wave(2.65),
		z = wave(1.56);
	let turn = add(
		mul(0.46, gx),
		mul(inquisitive || i === 20 ? 0.38 : temper === "Focused" ? 0.04 : 0.18, z),
		mul(0.36, listen),
		mul(0.26, notice),

		mul(0.35, curious),
		mul(0.21, confused, wave(3)),
		mul(0.14, rest, wave(0.87)),
	);
	let tilt = add(
		mul(0.48, gy),
		mul(0.11, bob),
		mul(-0.23, listen),
		mul(0.35, sleep),
		mul(-0.26, wait),
		mul(0.39, testing),
		mul(0.21, trouble),
		mul(-0.34, surprise),
		mul(-0.25, stretch),
	);
	// Type in short runs, then pause and look slightly higher on the screen.
	// Both hands share a phase so their keystrokes alternate at any speed.
	const typing = activities ? ease(add(focused ? 1.18 : sleepy ? 0.55 : 0.9, wave(2.1), mul(0.3, wave(4.9)))) : 0;
	const cadence = activities ? sin(add(mul(t, playful ? 15 : 12), mul(0.76, wave(4)))) : 0;
	const tap = (side: number) => mul(code, typing, pow(max(0, mul(side, cadence)), 2));
	turn = mix(turn, mul(0.19, wave(2.6)), mul(0.9, code));
	tilt = mix(tilt, add(0.29, mul(0.25, typing)), mul(0.92, code));
	// Two scans, each with a short return, then hold on the next page
	// until the lifted leaf settles. The eyes lead the head on each line.
	const elapsed = op("mod", t, book.period);
	const line = op("mod", min(elapsed, book.start), book.start / 2);
	const scan = min(mul(1.28, line), mul(6, sub(book.start / 2, line)));
	const tests = op("mod", t, 3.6);
	const step = min(1, mul(0.41, tests), mul(2, sub(3.6, tests)));
	const inspect = wave(2.6);
	turn = mix(turn, sub(0.17, mul(0.34, scan)), reading);
	tilt = mix(
		tilt,
		add(0.5, mul(0.17, elapsed), mul((-0.17 * book.period) / (book.period - book.start), max(0, sub(elapsed, book.start)))),
		reading,
	);
	turn = mix(turn, sub(mul(0.44, step), 0.22), testing);
	turn = mix(turn, mul(0.22, inspect), research);
	tilt = mix(tilt, mul(0.12, bob), research);
	turn = add(turn, mul(think, add(0.2, mul(0.37, glance), mul(0.09, gx), mul(-0.92, turn))));
	tilt = add(tilt, mul(think, add(-0.15, mul(-0.42, glance), mul(0.08, gy), mul(-0.92, tilt))));
	const glanceAt = mul(rest, pow(max(0, cos(add(mul(t, 0.98), -2.6))), 8));
	const sideLook = neighbor || (temper === "Mischievous" ? -1 : temper === "Focused" ? 0.12 : 0.68);
	const gaze = add(
		mul(2.2, gx, sub(1, add(reading, code, research, testing))),
		mul(3.7, code, wave(2.6, 0.5)),
		mul(3 * sideLook, glanceAt),
		mul(reading, sub(3.4, mul(6.8, scan))),
	);
	turn = add(turn, mul(0.23 * sideLook, glanceAt));
	tilt = add(tilt, mul(inquisitive ? -0.23 : sleepy ? 0.3 : 0.11, glanceAt));
	const target = add(turn, mul(0.35, bob), mul(kick, wave(10)), mul(0.32, done), mul(0.6, notice));
	const lag = min(0.65, max(-0.65, sub(op("follow", target, 0, 13), target)));
	// A blink closes the aperture, never the entire face or an already closed lid.
	// Ease in after a change of mood so waking up cannot trigger a second blink.
	const phase = sub(op("mod", t, 3.78), 1.65);
	const pulse = ease(min(mul(10, add(phase, 0.12)), mul(6.25, sub(0.18, phase))));
	const settled = op("follow", ease(mul(4, sub(op("idle"), 1.15 * tempo))), 0, 18);
	const blink = max(mul(pulse, settled), mul(0.83, stretch), sleepy ? mul(0.46, pow(max(0, wave(2)), 5)) : 0);
	const cheer = max(done, excited, kick);
	// Move the entire frog through the arc so its webbed feet stay attached.
	const hop = i === 14 ? mul(sub(1, sleep), pow(max(0, wave(3.25)), 6)) : 0;
	const bounce = add(
		mul(0.08, hop),
		i === 13 ? mul(0.035, cheer, wave(9)) : 0,
		1,
		mul(0.09, stretch),
		mul(0.045, excited, wave(10)),
		mul(0.04, surprise),
		mul(-0.06, relieved),
		mul(0.022, bob),
		mul(0.055, listen),
		mul(0.044, done),
		mul(-0.08, sleep),
		mul(0.06, kick, wave(13)),
	);
	const rot = add(
		mul(inquisitive ? 0.15 : 0.055, z, sub(1, mul(0.74, code))),
		mul(0.14, listen),
		mul(-0.12, done),
		mul(-0.23, notice),
		mul(think, add(-0.04, mul(-0.13, lean), mul(-0.07, z))),
		mul(wait, add(0.16, mul(0.055, wave(2)))),
		mul(0.29, confused, wave(2)),
		mul(0.21, curious),
		mul(0.06, trouble, wave(6)),
		mul(0.13, kick, wave(10)),
	);
	const lift = add(
		mul(hop, add(-11, mul(-9, cheer))),
		mul(temper === "Playful" ? -10 : -4, bob, sub(1, mul(0.62, code))),
		mul(-4, listen),
		mul(-7, done),
		mul(-11, notice),
		i === 13 ? mul(-10, cheer, pow(max(0, wave(9)), 2)) : 0,
		mul(-9, kick),
		mul(8, sleep),
		mul(-13, excited, pow(max(0, wave(7)), 2)),
		mul(-9, surprise),
		mul(6, relieved),
		mul(-4, stretch),
	);
	const fit = add(1, mul(-0.09, think), mul(-0.09, max(reading, testing, excited, trouble, confused)));
	const shrink = sub(1, mul(0.12, max(research, code, wait, sleep)));
	// PNGs inherit the original neutral fit. Conjugate each transform
	// around its baked pivot to avoid applying that fit twice.
	const tail = p.tail === "Brush" || p.tail === "Curl" || ((!p.tail || p.tail === "Natural") && [12, 19, 22, 23].includes(i));
	const tall = i === 18 || p.crest === "Antlers";

	const tx = tail ? -13 : 0,
		outer = tail ? 0.94 : 1,
		unit = outer * (tall ? 0.92 : 1);
	const ty = unit * headOffset(p);
	const { rise, distance, eyeY } = faceLayout(p);
	const pivot = (x: number, y: number) => ({ ox: tx + unit * x, oy: ty + unit * y });
	const behind: Piece[] = [],
		front: Piece[] = [],
		face: Piece[] = [],
		clothes: Piece[] = [];
	const grip = add(reading, testing, code);
	const hand = (side: number) => (side === 1 ? add(grip, research) : grip);
	// The lens and its handle follow the same point as the right paw.
	const lensX = add(Math.max(distance, 26), mul(7, inspect));
	const lensY = add(headOffset(p) + rise + eyeY, mul(3, bob));
	const handleX = add(lensX, 36);
	const handleY = add(lensY, 49);
	const checkTap = mul(testing, pow(max(0, wave((2 * Math.PI) / 0.72, -1.4)), 2));

	const ink = p.ink === "auto" ? (i < 12 && rgbSum(p.color) < 220 ? "#fffaf0" : "#211d27") : String(p.ink);
	const eyeInk =
		p.ink === "auto" ? (i === 16 || (![14, 15, 20, 22].includes(i) && rgbSum(p.color) < 220) ? "#fffef8" : "#211d27") : String(p.ink);
	if (tail && !layers.includes("brush")) {
		const fluffy = p.tail === "Brush";
		const wag = add(i === 19 ? 0.37 : i === 22 ? 0.46 : 0.26, mul(0.22, excited), mul(0.25, done), mul(0.28, kick), mul(0.095, glanceAt));
		// Six linked arcs share the same pivots as their neighbours. Bake
		// the curve into the artwork, only animating the joints each frame.
		let x = tx + 49 * unit,
			y = ty + 42 * unit;
		let parent = behind;
		let previous: Value = 0;
		for (let j = 0; j < 6; j++) {
			const bend = mul(wag, wave(3.5, -j * 0.31));
			const children: Piece[] = [];
			parent.push(group("tail" + j, { ox: x, oy: y, r: sub(bend, previous) }, children));
			previous = bend;
			let ink = "";
			for (let n = 0; n < 4; n++) {
				const k = (j * 4 + n) / 23;
				const a = -0.04 - k * (p.tail === "Curl" ? 3.7 : 2.03);
				x += 4.1 * unit * Math.cos(a);
				y += 4.1 * unit * Math.sin(a);
				const radius = (fluffy ? 10 + 11 * Math.sin(k * Math.PI) : 8) * (1 - 0.28 * k) * unit;
				ink += oval(x, y, radius, radius, k > 0.77 ? "#fffaf0" : p.color);
			}
			children.push(vector("fur", ink));
			parent = children;
		}
	}
	// Wings and hooves start behind the coat. Swing them into the
	// foreground as a prop appears, pivoting around their own shoulders.
	function hold(
		key: string,
		rest: Transform & { ox: number; oy: number },
		side: number,
		x: number,
		y: number,
		angle: number,
		raised: Value = 0,
	) {
		if (!activities && raised === 0) {
			behind.push(image(key, rest));
			return;
		}
		const grip = hand(side);
		const depth = max(ease(grip), raised);
		const reach = side === 1 ? research : 0;
		// The pivot of a wing sits above its tip, unlike a round hoof.
		const offset = y < 50 ? 26 : 0;
		const press = tap(side);
		const tr = {
			...rest,
			x: mix(
				rest.x ?? 0,
				add(
					tx - rest.ox,
					mul(side * outer, add(x, mul(-13, reading), mul(-8, code), mul(-5, press), mul(reach, sub(handleX, x - offset * 0.5)))),
				),
				grip,
			),
			y: mix(
				rest.y ?? 0,
				add(
					-rest.oy,
					mul(
						outer,
						add(y, mul(5, testing), code, mul(16, press), mul(reach, sub(handleY, y + offset)), mul(side === 1 ? 6 : 0, checkTap)),
					),
				),
				grip,
			),
			r: mix(rest.r ?? 0, mul(side, add(angle, mul(0.18, press), mul(-0.33, reach))), grip),
		};
		behind.push(image(key, { ...tr, alpha: gt(1, depth) }));
		front.push(image(key, { ...tr, alpha: depth }, key + "Front"));
	}
	for (const key of layers) {
		const s = key.endsWith("-1") || key === "leftFlipper" ? -1 : 1;
		if (key === "body" || key === "crest") behind.push(image(key));
		else if (key === "brush") {
			const swing = wave(i === 22 ? 4.6 : i === 12 ? 2.4 : i === 19 ? 3.2 : 1.95, -0.42);
			const amplitude = add(i === 22 ? 0.24 : i === 23 ? 0.13 : 0.17, mul(0.11, cheer), mul(-0.06, think), mul(0.095, glanceAt));
			behind.push(image(key, { ...pivot(55, 44), r: mix(add(-0.04, mul(amplitude, swing), mul(0.13, lag)), 0.19, sleep) }));
		} else if (key.startsWith("toe")) {
			const step = mul(cheer, wave(i === 18 ? 8 : 5, s * 1.5));
			const offset = i === 14 ? mul(-0.21, hop) : mul(0.16, step);
			const tr = { ...pivot(45 * s, 65), r: mul(s, offset), y: mul(unit, add(mul(-4, step), mul(-4, sleep))) };
			if (i === 18) hold(key, tr, s, 70, 79, 0.35);
			else if (i === 14) hold(key, { ...tr, scale: sub(1, mul(0.31, grip)) }, s, 74, 74, 1.47);
			else behind.push(image(key, tr));
		} else if (key.startsWith("paw")) {
			// A thinking paw comes up to the cheek. Both settle under the chin at rest.
			const ponder = s === (i === 19 || i === 16 ? -1 : 1) ? think : 0;
			// The kitten kneads, the panda brings both paws together, and
			// the bear reaches in to cradle its chin.
			const knead = i === 12 ? mul(rest, wave(5), s) : 0;
			const clap = i === 16 ? mul(cheer, add(0.5, mul(0.5, wave(7)))) : 0;
			const tuck = i === 17 ? max(think, sleep) : sleep;
			const beat = mul(cheer, wave(i === 13 ? 9 : i === 16 ? 5 : 7, s * 1.3));
			const reach = add(mul(i === 17 ? 9 : 21, ponder), mul(11, cheer), mul(6, beat), mul(6, tuck), mul(3, listen), mul(4, knead));
			// Each paw has one continuous pose. As the book or screen comes up,
			// settle on its outer edge in the prop's frame, clear of the text.
			const root = pivot(51 * s, 60);
			const freeX = mul(
				s * unit,
				add(mul(i === 17 ? -25 : -17, tuck), mul(i === 16 ? 0 : 10, cheer), mul(-32, clap), mul(4, ponder), mul(1.6, wave(2.65, s))),
			);
			// Gather inward as the object appears, then follow its growing width.
			const press = tap(s);
			const grip = hand(s);
			const examining = s === 1 ? research : 0;
			const gripX = add(
				tx - root.ox,
				mul(
					s * outer,
					add(
						42,
						mul(32, grip),
						mul(-19, reading),
						mul(-10, code),
						mul(-6, press),
						mul(examining, sub(handleX, 74)),
						mul(-9, testing),
						mul(s === 1 ? -6 : 0, checkTap),
					),
				),
			);
			const gripY = add(
				-root.oy,
				mul(
					outer,
					add(83, mul(9, testing), mul(-7, code), mul(17, press), mul(examining, sub(handleY, 83)), mul(s === 1 ? 7 : 0, checkTap)),
				),
			);
			front.push(
				image(key, {
					...root,
					x: mix(freeX, gripX, grip),
					y: mix(mul(-unit, reach), gripY, grip),
					r: mul(s, add(mul(0.46, ponder), mul(0.29, beat), mul(-0.32, sleep), mul(0.28, grip), mul(0.23, press))),
				}),
			);
		} else if (key.startsWith("ear") && (i === 16 || i === 17 || i === 23)) {
			const flick = mul(
				sub(1, sleep),
				add(mul(0.36, wave(8, s), pow(max(0, wave(2, s)), 6)), mul(0.26, cheer, wave(9, s)), mul(0.19 * s, think)),
			);
			behind.push(
				image(key, {
					...pivot(51 * s, -43),
					r: mul(s, flick),
					sy: add(1, mul(0.13, listen), mul(0.08, surprise)),
					y: mul(unit, add(mul(7, sleep), mul(-3, listen), mul(6, flick))),
				}),
			);
		} else if (key.startsWith("fin")) {
			const flap = mul(add(0.075, mul(0.16, done)), wave(3.3, s * 0.46));
			const lift = add(mul(-0.96, done), mul(-0.65, excited), mul(-0.36, kick), mul(-0.22, listen), mul(0.14 * s, turn));
			hold(key, { ...pivot(s * 72, 6), r: mul(s, mix(add(flap, lift), 0.18, sleep)) }, s, 84, 33, 1.06);
		} else if (key.startsWith("foot")) {
			const step = mul(max(listen, done, excited, kick), wave(6), s);
			behind.push(image(key, { ...pivot(s * 37, 85), x: mul(-11 * s * unit, code), y: mul(-4, unit, step), r: mul(-0.17 * s, step) }));
		} else if (key.startsWith("antler")) behind.push(image(key, { ...pivot(s * 39, -52), r: mul(-0.1, turn) }));
		else if (key.startsWith("roundEar")) {
			behind.push(
				image(key, {
					...pivot(s * 63, -42),
					sy: add(1, mul(0.13, listen), mul(0.075, surprise), mul(-0.14, sleep)),
					r: mul(0.09 * s, cheer, wave(8, s)),
				}),
			);
		} else if (key.startsWith("ear") || key.startsWith("cat") || key.startsWith("wing")) {
			const [x, y, angle, initial]: [number, number, Value, number] = key.startsWith("cat")
				? [58, -46, mul(0.13, wave(3, s)), 0.13 * Math.sin(s)]
				: i === 18
					? [
							70,
							-40,
							add(
								mul(add(0.22, mul(0.4, kick)), wave(6, s), pow(max(0, cos(add(mul(t, 1.8), s))), 8)),
								mul(0.22, kick, wave(19, s)),
								mul(-0.14, listen),
								mul(0.25, sleep),
								mul(-0.23, cheer),
								mul(0.15 * s, think),
							),
							0.22 * Math.sin(s) * Math.cos(s) ** 8,
						]
					: i === 20
						? [
								71,
								23,
								add(mul(0.13, wave(3, s)), mul(cheer, add(-1.03, mul(0.25, wave(9, s * 0.24)))), mul(0.18, sleep), mul(-0.23, think)),
								0.13 * Math.sin(s),
							]
						: i === 13
							? [
									37,
									-45,
									add(
										mul(0.08, wave(2.6, s)),
										mul(0.2, glanceAt, wave(14, s)),
										mul(0.72, sleep),
										mul(0.26, cheer, wave(7, s)),
										mul(s === 1 ? 0.42 : -0.17, think),
										mul(-0.14, listen),
									),
									0.08 * Math.sin(s),
								]
							: [
									57,
									-40,
									add(
										mul(0.09, wave(2, s)),
										mul(0.19, pow(max(0, wave(1.8, s)), 12), wave(14)),
										mul(-0.15, listen),
										mul(0.34, sleep),
										mul(0.23 * s, think),
										mul(0.15, cheer, wave(9, s)),
									),
									0.09 * Math.sin(s),
								];
			const tr = {
				...pivot(s * x, y),
				r: mul(s, sub(angle, initial), p.audioGear ? 0.58 : 1),
				sy: key.startsWith("wing") ? 1 : add(1, mul(0.11, listen), mul(0.065, surprise)),
			};
			if (key.startsWith("wing")) hold(key, tr, s, 83, 37, 0.76 - initial);
			else behind.push(image(key, tr));
		} else if (key.endsWith("Flipper")) {
			const reach = mix(mul(done, add(0.82, mul(0.18, cos(mul(t, 8.5))))), 1, kick);
			const a = mul(s, mix(add(-0.3, mul(0.13, wave(3, s))), 1.17, reach));
			// The painter extends the arm along its rotated local Y axis.
			const tr = {
				...pivot(s * 80, 32),
				x: mul(unit, reach, add(-30 * s, mul(-8, sin(a)))),
				y: mul(unit, reach, add(2, mul(8, cos(a)))),
				r: sub(a, s * (-0.3 + 0.13 * Math.sin(s))),
			};
			hold(key, tr, s, 79, 44, 0.72 - 0.13 * Math.sin(s), ease(mul(reach, 1 / 0.56)));
		}
	}
	if (layers.includes("face")) face.push(image("face"));
	if (layers.includes("nose")) {
		const sniff = mul(sub(1, sleep), wave(17), pow(max(0, wave(2.8)), 3));
		face.push(image("nose", { ...pivot(0, rise + 18), y: mul(-1.3 * unit, sniff), sx: add(1, mul(0.12, sniff)) }));
	}
	if (naturalMouth(p)) {
		// Contract a single round-ended stroke into an open mouth. Keeping
		// a tiny span at full opening avoids a degenerate zero-length path.
		const open = ease(max(stretch, sin(mul(sleep, Math.PI)), surprise));
		const frog = i === 14,
			winter = i >= 18,
			pet = i >= 12;
		const y = frog ? 16 : winter ? 34 : pet ? 24 : 21;
		const resting = frog ? "M-15 -3Q0 9 15 -3" : winter ? "M-12 2Q-5 7 0 0Q5 7 12 2" : pet ? "M-10 3Q-6 7 0 0Q6 7 10 3" : "M-9 4Q0 -6 9 4";
		const extent = mix(pet ? 1 : trouble, 0.025, open);
		const width = mix(frog ? 4 : winter ? 2.8 : pet ? 2.5 : 3, 11, open);
		const origin = pivot(0, rise + y);
		face.push({
			key: "mouth",
			bind: bind({
				x: origin.ox,
				y: add(origin.oy, mul(unit * (frog ? 1 : pet ? 8 : 2), open)),
				sx: unit,
				sy: mul(unit, add(1, mul(0.45, open))),
				alpha: pet ? 1 : ease(mul(3, max(open, trouble))),
			}),
			stroke: {
				d: resting,
				size: 310,
				stroke: winter ? "#41242b" : pet ? "#211d27" : ink,
				width: slot(width),
				scaleX: slot(extent),
				scaleY: slot(extent),
			},
		});
		if (winter) face.push(vector("philtrum", path("M0 -6V0", "#41242b", 2.6), { x: origin.ox, y: origin.oy }));
	}
	const wink = temper === "Mischievous" ? max(kick, ease(mul(sub(0.3, abs(sub(op("mod", t, 5), 4.7))), 1 / 0.18))) : 0;
	for (const s of [-1, 1]) {
		const brow = p.brows || "Natural",
			show = brow === "Natural" ? max(trouble, surprise, curious, confused, wait, notice) : 1;
		face.push(
			vector("brow" + s, path("M-8 0Q0 -4 8 0", ink, 3.4), {
				x: tx + s * (p.frames || i >= 15 ? 31 : 26) * unit,
				y: add(
					ty + (rise + (p.frames ? -38 : -28) - (brow === "Raised" ? 6 : 0)) * unit,
					mul(unit, add(mul(-5, max(surprise, notice)), mul(-4 * s, add(curious, confused)))),
				),
				r: add(brow === "Determined" ? -0.34 * s : brow === "Curious" ? 0.31 : 0, mul(0.46 * s, trouble), mul(0.22, confused)),
				scale: mul(unit, show),
				alpha: gt(show, 0.001),
			}),
		);
		const e = s === 1 && Number(p.rightEye) >= 0 ? p.rightEye : p.eyes;
		const joy = e === 7 ? sub(1, sleep) : max(mul(done, sub(1, notice)), s === 1 ? mul(wink, sub(1, sleep)) : 0, excited, relieved);
		const closed = max(blink, ease(add(joy, sleep)));

		const ey = rise + eyeY;
		const origin = pivot(s * distance, ey);
		const fit = add(1, mul(0.17, max(surprise, notice)), mul(-0.13, stretch), mul(s === 1 ? 0.23 : 0, research));
		const lens = [2, 4, 6, 7, 8, 10].includes(Number(p.frames)) ? 0.72 : 1;
		const open: Piece[] = [];
		if (layers.includes("eye" + s) && e !== 7) open.push(image("eye" + s));
		if (layers.includes("pupil" + s)) open.push(image("pupil" + s, { x: mul(unit * lens * (i === 16 && e === 0 ? 2 : 4), turn) }));
		if (layers.includes("shine" + s))
			open.push(image("shine" + s, { ...pivot(s * distance - 2 * lens, ey - 5 * lens), scale: add(1, mul(0.17, wave(4))) }));
		const lids: Piece[] = [];
		// Reveal the eye through a narrowing opening. The pupil and highlights
		// retain their proportions and disappear under the lid.
		const halfHeight = [16, 16, 26, 20, 9, 19, 16, 0, 13, 17][Number(e)] ?? 18;
		const aperture: UIMotionPath = {
			d: `M-24 0Q-24 -${halfHeight} 0 -${halfHeight}T24 0Q24 ${halfHeight} 0 ${halfHeight}T-24 0Z`,
			size: 310,
			y: slot(origin.oy),
			x: slot(origin.ox),
			scaleY: slot(mul(unit * lens, sub(1, mul(0.96, closed)))),
		};
		for (const piece of open) {
			// The star has its own animated scale and is above the eye centre.
			if (piece.layer?.startsWith("shine")) piece.bind.opacity = slot(sub(1, ease(mul(2, closed))));
			else piece.clip = aperture;
		}
		if (open.length) lids.push(group("open" + s, { alpha: sub(1, ease(mul(sub(closed, 0.62), 1 / 0.3))) }, open));
		const lidWidth = e === 4 ? 0.72 : 1;
		const edge = slot(mul(2, joy));
		const curve = slot(mul(closed, closed, add(mul(sleep, 8), mul(joy, -13))));
		lids.unshift({
			key: "lid" + s,
			bind: bind({ x: origin.ox, y: origin.oy, sx: unit * lens * lidWidth, sy: unit * lens, alpha: ease(mul(sub(closed, 0.5), 2.7)) }),
			stroke: {
				d: "M-11 0Q0 0 11 0",
				size: 310,
				stroke: eyeInk,
				width: slot(add(4, mul(1.6, joy))),
				coordinates: [0, edge, 0, curve, 0, edge],
			},
		});
		face.push(group("look" + s, { ...origin, x: mul(unit, gaze), sx: mul(fit, sub(1, mul(0.14 * s, turn))), sy: fit }, lids));
	}
	if (layers.includes("outfit")) face.push(image("outfit", { ...pivot(0, rise), y: mul(5 * unit, surprise), r: mul(0.036, surprise) }));

	// The body already carries the head turn, lift and squash. Only the loose
	// ends flex, around the same sewn-in points used to draw the rest art.
	for (const key of layers) {
		if (!/^(neck|collar)/.test(key)) continue;
		const root = bounds.attachments?.[key];
		if (!root) {
			clothes.push(image(key));
			continue;
		}
		const [ox, oy] = root;
		const flex = add(mul(-0.18, lag), mul(playful ? 0.042 : 0.031, wave(2.65, -0.42)), mul(0.045, kick, wave(10)));
		let movement: Transform;
		if (key.endsWith("Train")) {
			behind.unshift(image(key, { ox, oy, r: mul(-1.25, flex), sx: add(1, mul(0.08, cheer)) }));
			continue;
		}
		if (key.includes("Wing"))
			movement = { sx: sub(1, mul(0.62, sub(1, sleep), pow(max(0, wave(8)), 2))), r: mul(key.endsWith("-1") ? -1 : 1, flex) };
		else if (key.includes("Cherry")) movement = { r: add(mul(-2.2, flex), mul(0.09, wave(3, key.endsWith("-1") ? 0.4 : 0))) };
		else if (key.endsWith("Brim")) movement = { sy: add(1, mul(0.19, tilt), mul(0.055, lag)), r: mul(0.032, turn) };
		else if (key.endsWith("Bell") || key.endsWith("Tassel") || key.endsWith("SleepTip")) movement = { r: mul(-2.9, flex) };
		else if (key.endsWith("Scarf")) movement = { r: mul(-1.8, flex) };
		else if (key.endsWith("Visor")) movement = { r: mul(0.045, turn), sy: add(1, mul(0.27, tilt)) };
		else if (key.endsWith("Stocking")) movement = { r: add(mul(-2.7, flex), mul(0.045, wave(2.65, -0.38))), sy: add(1, mul(0.055, bob)) };
		else if (key.endsWith("Mint") || key.endsWith("Crystal")) movement = { r: mul(0.24, wave(1.9)) };
		else if (key.endsWith("Pom")) movement = { r: mul(2.6, flex), sy: add(1, mul(0.04, bob), mul(0.09, kick, wave(10))) };
		else movement = { r: mul(2, flex) };
		clothes.push(image(key, { ox, oy, ...movement }));
	}
	const coat: Piece[] = [];
	if (bounds.bib) {
		const chest = [13, 14, 17, 21].includes(i);
		const shift = min(1, max(-1, turn));
		const puff = i === 14 ? mul(add(0.5, mul(0.5, wave(3.25, -0.4))), sub(1, sleep)) : 0;
		coat.push({
			...image("bib"),
			clip: {
				size: 310,
				d: bounds.bib,
				x: slot(add(tx, mul(unit * (chest ? 6 : i === 15 ? 12 : 20), shift))),
				y: slot(add(ty, mul(unit * (chest ? 4 : 12), min(1, max(-1, tilt))), mul(unit * -10, puff))),
				scaleX: slot(i === 15 || i === 23 ? mul(unit, sub(1, mul(0.14, shift, shift))) : unit),
				scaleY: slot(unit),
			},
		});
	}
	const head = group(
		"head",
		{
			...pivot(0, 0),

			r: i === 20 ? add(mul(0.14, wave(1.75)), mul(0.34, listen), mul(-0.22, think), mul(0.22, kick)) : 0,
		},
		[
			image("material"),
			...coat,
			group(
				"expression",
				{
					...pivot(0, rise),
					x: mul(unit * 28, turn),
					y: mul(unit * 18, tilt),
					r: mul(0.08, turn),
					sx: cos(mul(0.84, turn)),
					sy: cos(mul(0.55, tilt)),
				},
				face,
			),
			...clothes,
		],
	);
	const bodyPose = {
		ox: tx,
		x: mul(-10 * outer, think),
		y: mul(outer, add(lift, mul(-6, code), mul(think, sub(9, mul(5, light))))),
		r: rot,
		sx: mul(fit, add(2, mul(-1, bounce), mul(0.09, listen))),
		sy: mul(fit, bounce),
	};
	const body = group("bodyPose", bodyPose, [...behind, head]);
	const props: Piece[] = [body],
		overlay: Piece[] = [];
	if (activities) {
		const rise = ease(mul(sub(mul(think, sub(1, ease(mul(2.2, max(wait, sleep, done, trouble, confused))))), 0.06), 1 / 0.84));
		const nod = wave(2.25, -0.4),
			yaw = mul(0.2, wave(2.25)),
			rays = ease(mul(sub(light, 0.35), 1 / 0.65));
		const bulb: Piece[] = [];
		for (let j = -2; j <= 2; j++) {
			const a = j * 0.71;
			bulb.push(
				group("beam" + j, { x: 27 * Math.sin(a), y: -4 - 27 * Math.cos(a), r: a, alpha: rays }, [
					vector("line", path("M0 0V-8", "#ffab22", 3.7), { sy: add(0.125, mul(0.875, rays)) }),
				]),
			);
		}
		bulb.push(
			vector(
				"glass",
				oval(0, 24, 6, 5, "#434056") + path("M-18 7Q-10 15 -10 21H10Q10 15 18 7Z", "#ffae24") + oval(0, -4, 21.5, 21.5, "#ffb72e"),
			),
		);
		bulb.push(vector("light", oval(0, -4, 21, 21, "#ffe870"), { alpha: mul(0.63, light) }));
		bulb.push(
			vector(
				"glint",
				path("M-4 16L-5 6Q-14 -4 -7 -3Q0 4 7 -3Q14 -4 5 6L4 16", "#fffbe5", 2.8) + path("M-14 -9Q-12 -16 -5 -17", "#fff7cf", 3.8),
				{ x: mul(yaw, 12), sx: cos(yaw) },
			),
		);
		bulb.push(
			vector("socket", rect(0, 20, 21, 11, 4, "#726e82") + rect(0, 17, 22, 4.5, 2.2, "#a8a5b7") + rect(0, 23, 20, 4, 2, "#9691a3")),
		);
		overlay.push(
			group(
				"idea",
				{
					x: add(tall ? 93 : 83, mul(11, rise)),
					y: sub(-70, mul(rise, add(tall ? 31 : 22, mul(4, nod), mul(3, light)))),
					r: add(-0.15, mul(0.09, nod), mul(0.3, rise)),
					scale: add(mul(rise, add(0.91, mul(0.09, light))), mul(0.085, sin(mul(Math.PI, rise)))),
					alpha: gt(rise, 0),
				},
				bulb,
			),
		);
		// These objects are in the lifted coordinate system, outside head
		// rotation. Only the lightbulb is anchored to the screen.
		const prop = (key: string, x: Value, y: Value, r: Value, amount: Value, pieces: Piece[], threshold = 0.01) =>
			props.push(
				group(
					key,
					{ x: add(tx, mul(outer, x)), y: mul(outer, add(lift, y)), r, scale: mul(outer, amount), alpha: gt(amount, threshold) },
					pieces,
				),
			);
		// Lower the object and let the grip relax before taking the next one.
		const held = (key: string, y: number, amount: Value, pieces: Piece[]) =>
			props.push(
				group(
					key,
					{
						x: tx,
						y: mul(outer, add(lift, y, mul(36, sub(1, amount)))),
						scale: mul(outer, add(0.66, mul(0.34, amount))),
						alpha: min(1, mul(2, amount)),
					},
					pieces,
				),
			);
		const angle = mul(Math.PI, ease(mul(sub(elapsed, book.start), 1 / book.duration)));
		// Lift the free edge about the spine, then foreshorten the width.
		// Two rotations around a diagonal stretch give a vertical shear.
		const curl = mul(book.lift, sin(angle));
		const sec = pow(cos(curl), -1);
		const shear = mul(sec, sin(curl));
		const roll = mul(-0.5, curl);
		held("reading", book.y, reading, [
			vector("pages", book.pages),
			group("leaf", { sx: mul(-1, cos(angle)), alpha: ease(mul(6, sin(angle))) }, [
				group("lift", { r: add(roll, -Math.PI / 4), sx: add(sec, shear), sy: sub(sec, shear) }, [
					vector("paper", book.leaf, { r: add(roll, Math.PI / 4) }),
				]),
			]),
			vector("cover", book.cover),
		]);
		const checks: Piece[] = [vector("board", clipboard.board)];
		const reset = min(1, mul(5, sub(3.6, tests)));
		for (let j = 0; j < 4; j++) {
			const progress = min(reset, max(0, mul(5, sub(tests, 0.36 + j * 0.72))));
			checks.push(vector("check" + j, clipboard.check, { x: clipboard.x[j], y: 5, scale: progress, alpha: gt(progress, 0) }));
			if (p.celebrate) {
				const a = j * Math.PI * 0.5 + 0.87;
				prop(
					"star" + j,
					115 * Math.cos(a),
					115 * Math.sin(a),
					0,
					max(done, excited),
					[
						vector(
							"spark",
							path("M0 -13Q2.73 -2.6 13 0Q2.6 2.86 0 13Q-2.73 2.6 -13 0Q-2.6 -2.73 0 -13", j % 2 ? "#ffae00" : String(p.color)),
							{ scale: add(1, mul(4 / 13, wave(6, j))) },
						),
					],
					0.05,
				);
			}
		}
		held("testing", clipboard.y, testing, checks);
		prop("trouble", 92, add(-83, mul(4, wave(2))), mul(0.08, wave(5)), trouble, [
			vector("alert", oval(0, 0, 27, 27, "#ed6344") + rect(0, -5, 6, 19, 3, "#fffaf0") + oval(0, 11, 3.5, 3.5, "#fffaf0")),
		]);
		prop("research", lensX, mix(60, lensY, research), 0, research, [vector("lens", magnifier)]);
		const question = gt(max(wait, confused), sleep);
		const high = i >= 12 && i !== 15;
		prop(
			"bubble",
			high ? 115 : 92,
			add(high ? -114 : -85, mul(4, wave(3))),
			0,
			mul(max(wait, sleep, confused), sub(1, ease(mul(think, 2.2)))),
			[
				vector("back", oval(0, 0, 31, 27, "#252335") + oval(-20, 23, 6, 6, "#252335")),
				vector("question", path("M-7 -6 Q-7 -14 1 -14 C14 -14 9 -3 4 0 Q0 1 0 5", "white", 4) + oval(0, 12, 2.5, 2.5, "white"), {
					alpha: question,
				}),
				vector("sleep", path("M-14 -10 H0 L-14 9 H0 M5 -3 H14 L5 9 H14", "white", 3), { alpha: sub(1, question) }),
			],
		);
	}
	// Hands are above clothing and held objects, behind the laptop. Match
	// bodyPose exactly at rest, then release its roll as the hands take hold.
	if (activities && i < 12) {
		// Abstract shapes have no limbs at rest. Form two little mitts
		// from their body colour only when they reach for something.
		for (const s of [-1, 1]) {
			const reach = hand(s);
			const press = tap(s);
			const x = add(56, mul(8, code), mul(8, testing));
			const y = add(83, mul(-7, code), mul(17, press), mul(9, testing), mul(s === 1 ? 7 : 0, checkTap));
			front.push(
				vector("mitt" + s, oval(0, 3, 17, 16, "#231d3d42") + oval(0, 0, 17, 16, p.color) + oval(-4, -7, 7, 3, "#ffffff38"), {
					x: add(tx, mul(s * outer, s === 1 ? mix(x, handleX, research) : x)),
					y: mul(outer, s === 1 ? mix(y, handleY, research) : y),
					scale: mul(outer, reach),
					alpha: gt(reach, 0),
				}),
			);
		}
	}
	if (front.length) {
		props.push(
			group(
				"hands",
				{
					...bodyPose,
					y: mul(bodyPose.y, sub(1, code)),
					r: mul(rot, sub(1, add(grip, research))),
					sx: mix(bodyPose.sx, 1, add(grip, research)),
					sy: mix(bodyPose.sy, 1, add(grip, research)),
				},
				front,
			),
		);
	}
	// The computer rests on the desk independently of the breathing motion.
	if (activities)
		props.push(
			group(
				"code",
				{
					x: tx,
					y: mul(outer, add(laptop.y, mul(18, sub(1, code)))),
					scale: outer,
					alpha: ease(mul(1.6, code)),
				},
				[
					vector("lid", laptop.lid, { oy: 27, sy: add(0.05, mul(0.95, code)) }),
					vector("base", laptop.base),
					vector("status", laptop.light, { alpha: add(0.38, mul(0.62, typing)) }),
				],
			),
		);
	return {
		nodes,
		pieces: [group("stage", { ox: tx, scale: shrink }, props), ...overlay],
		sample: { turn, tilt, blink, rot, lift, bounce, gaze, light, stretch, lag, kick },
	};
}
function rgbSum(color: unknown) {
	const n = parseInt(String(color).slice(1), 16);
	return (n >> 16) + ((n >> 8) & 255) + (n & 255);
}
const oval = (x: number, y: number, w: number, h: number, color: unknown) =>
	'<ellipse cx="' + x + '" cy="' + y + '" rx="' + w + '" ry="' + h + '" fill="' + color + '"/>';
const path = (d: string, color: string, width = 0) =>
	'<path d="' + d + '" ' + (width ? 'stroke="' + color + '" stroke-width="' + width + '" fill="none"' : 'fill="' + color + '"') + "/>";
const rect = (x: number, y: number, w: number, h: number, r: number, color: string) =>
	'<rect x="' + (x - w / 2) + '" y="' + (y - h / 2) + '" width="' + w + '" height="' + h + '" rx="' + r + '" fill="' + color + '"/>';
