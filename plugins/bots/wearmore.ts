// What a bot wears beside bot-avatars' own four hats and its bow tie: nine
// more hats (a top hat, a cowboy's, a wizard's, a cap, a chef's, Santa's,
// a Viking's helmet, a halo, a crown of flowers) and four more things at
// its neck (a tie, a bandana, a bell, a medal). Each is made as its hats
// are, of the same pieces (vendor/bot-avatars/wear.ts' wearKit: lit
// surfaces, tubes and rings, a yarn ball, a contact shadow), placed on the
// head's own marks and turned with it, through the two hooks wear.ts gives
// (Wear.more). A hat that has a colour of its own (Santa's red, a chef's
// white) wears it until the bot's accent says another.
import type { Wear } from "./vendor/bot-avatars/wear";
import { wearKit as kit, type Marks, type WearRig } from "./vendor/bot-avatars/wear";
import { boundsOf, css, felt, gold, hull, metal, paintLayers, paper, plastic, satin, segs, silver, sphereSprite, type Layer, type P2, type Proj, type RGB, type V3, type View } from "./vendor/bot-avatars/mesh";

type Ctx = Parameters<NonNullable<NonNullable<Wear["more"]>["hat"]>>[0];
type Clip = Parameters<NonNullable<NonNullable<Wear["more"]>["hat"]>>[4];

export type MoreHat = "tophat" | "cowboy" | "wizard" | "cap" | "chef" | "santa" | "viking" | "halo" | "flowers";
export type Neck = "none" | "bow" | "tie" | "bandana" | "bell" | "medal";

const TAU = Math.PI * 2;

/** Each hat's own colour, worn while the bot's accent is its soft black: none where the accent's is its own. */
const OWN: { [h in MoreHat]?: string } = { cowboy: "#8A5A33", wizard: "#4B3F9E", cap: "#2F6FDE", chef: "#FAFAF7", santa: "#D7332F" };
/** A neck's own colour, likewise. */
const NECK_OWN: { [n in Neck]?: string } = { bandana: "#D7332F", medal: "#2F6FDE" };

/** A hat's frame on a head: its width, the head's at its top, and where a point of the hat's own space (x across, y down from its seat, z out) is on the body. */
function frame(m: Marks, frac: number, below: number, o: { roll?: number; lean?: number; dx?: number } = {}) {
	const W = m.right - m.left;
	const headW = Math.max(0.5 * W, m.topR - m.topL);
	const C: V3 = [50 + (o.dx ?? 0) * W, kit.seated(m, frac, below * W), 0];
	const place = (p: V3): V3 => kit.add(C, kit.tilt(p, o.roll ?? 0, o.lean ?? -0.14));
	return { W, headW, C, place };
}

/** A surface turned about the hat's own upright: its profile's radius and height at each v, a little flatter front to back, as a head is. */
function turned(view: View, key: string, place: (p: V3) => V3, prof: (v: number) => [r: number, y: number], nu: number, nv: number, zs = 0.92): Proj {
	return kit.surface(
		view,
		key,
		(u, v) => {
			const [r, y] = prof(v), th = u * TAU;
			return place([r * Math.cos(th), y, r * zs * Math.sin(th)]);
		},
		nu,
		nv,
		// Its inside a little toward its base: under a flat top (a top hat's lid), not in it, where its light had no side to fall on.
		(_u, v) => place([0, prof(v)[1] * 0.8, 0]),
	);
}

/** A brim: a flat ring from r0 to r1 at y, t thick, lifted by lift(th) round it (a cowboy's sides). */
function brim(view: View, key: string, place: (p: V3) => V3, r0: number, r1: number, y: number, t: number, nu: number, lift: (th: number) => number = () => 0, zs = 0.92): Proj {
	const mid = (r0 + r1) / 2, half = (r1 - r0) / 2;
	return kit.surface(
		view,
		key,
		(u, v) => {
			const th = u * TAU, ph = v * TAU;
			const rr = mid + half * Math.cos(ph);
			// Lifted more toward its edge.
			const up = lift(th) * (0.5 + 0.5 * Math.cos(ph));
			return place([rr * Math.cos(th), y - t * Math.sin(ph) - up, rr * zs * Math.sin(th)]);
		},
		nu,
		6,
		(u) => place([mid * Math.cos(u * TAU), y - lift(u * TAU) * 0.5, mid * zs * Math.sin(u * TAU)]),
	);
}

const lighter = (c: RGB, k: number): RGB => [c[0] + (255 - c[0]) * k, c[1] + (255 - c[1]) * k, c[2] + (255 - c[2]) * k];
const darker = (c: RGB, k: number): RGB => [c[0] * (1 - k), c[1] * (1 - k), c[2] * (1 - k)];

/** Felt laid, with its grain over it. */
function feltOn(ctx: Ctx, view: View, layers: Layer[], grain = 0.3) {
	const vis = paintLayers(ctx, layers, view.px);
	kit.grainOver(ctx, hull(vis), grain, 0.1);
	return vis;
}

/** Fleece: white all round, a little shade under it; felt's and paper's went grey where it faced the viewer, a band of metal. */
function fleece(view: View, base: RGB): (n: V3) => RGB {
	const L = view.L;
	return (n) => {
		const dif = Math.max(0, Math.min(1, (n[0] * L[0] + n[1] * L[1] + n[2] * L[2] + 0.5) / 1.5));
		const k = 0.72 + 0.3 * dif;
		return [base[0] * k, base[1] * k, base[2] * k * 1.01];
	};
}

/** A piece's corners on the screen: what its outline is taken from. */
function cornersOf(p: Proj): P2[] {
	const out: P2[] = [];
	for (let i = 0; i < p.x.length; i++) out.push([p.x[i]!, p.y[i]!]);
	return out;
}

function topHat(ctx: Ctx, view: View, m: Marks, base: string, clip: Clip) {
	const { W, headW, place } = frame(m, 0.42, 0.05, { roll: 0.1 });
	const R = 0.34 * headW + 0.05 * W, H = 0.34 * W;
	const nu = segs(view, TAU * R, 24, 48), nv = segs(view, H, 8, 16, 6);
	// Its side, flaring a little to its top, and its flat top.
	const crown = turned(view, "tophat:crown", place, (v) => (v < 0.82 ? [R * (1 + 0.1 * (v / 0.82)), -H * (v / 0.82)] : [R * 1.1 * (1 - (v - 0.82) / 0.18), -H]), nu, nv + 3);
	const rim = brim(view, "tophat:brim", place, R * 0.9, R * 1.62, 0, 0.012 * W, nu, (th) => 0.03 * W * Math.cos(th) ** 2);
	const band = turned(view, "tophat:band", place, (v) => [R * 1.012 * (1 + 0.1 * (0.02 + 0.2 * v)), -H * (0.02 + 0.2 * v)], nu, 2);
	const rgb = kit.rgbOf(base);
	const bb = boundsOf([rim]);
	kit.contact(ctx, clip, bb.cx, bb.y1, R * 1.5, 0.05 * W, 0.3);
	feltOn(ctx, view, [
		{ parts: [rim], shade: felt(view, rgb, 0.95) },
		{ parts: [crown], shade: felt(view, rgb) },
		{ parts: [band], shade: satin(view, lighter(rgb, 0.32)), bias: 0.01 * W },
	]);
}

function cowboy(ctx: Ctx, view: View, m: Marks, base: string, clip: Clip) {
	const { W, headW, place } = frame(m, 0.42, 0.05, { roll: -0.06 });
	const R = 0.34 * headW + 0.05 * W, H = 0.27 * W;
	const nu = segs(view, TAU * R, 24, 48), nv = segs(view, H, 8, 16, 6);
	// Its crown, narrowing to a round top with a dent along it.
	const crown = kit.surface(
		view,
		"cowboy:crown",
		(u, v) => {
			const th = u * TAU, a = v * (Math.PI / 2);
			const r = R * (0.84 + 0.16 * Math.cos(a) ** 0.6) * (v > 0.98 ? 0.02 : 1) * Math.cos(a * 0.92) ** 0.45;
			const x = r * Math.cos(th), z = r * 0.92 * Math.sin(th);
			// The dent: its top sinks along its middle, front to back.
			const dent = 0.07 * W * Math.exp(-((x / (0.3 * R)) ** 2)) * Math.sin(a) ** 3;
			return place([x, -H * Math.sin(a) ** 0.8 + dent, z]);
		},
		nu,
		nv + 4,
		(_u, v) => place([0, -H * 0.5 * v, 0]),
	);
	// A wide brim, its sides rolled up.
	const rim = brim(view, "cowboy:brim", place, R * 0.9, R * 2.05, 0.01 * W, 0.014 * W, nu, (th) => 0.13 * W * Math.cos(th) ** 4);
	const band = turned(view, "cowboy:band", place, (v) => [R * 1.02, -H * (0.03 + 0.14 * v)], nu, 2);
	const rgb = kit.rgbOf(base);
	const bb = boundsOf([rim]);
	kit.contact(ctx, clip, bb.cx, bb.y1 - 0.02 * W, R * 1.7, 0.05 * W, 0.3);
	feltOn(ctx, view, [
		{ parts: [rim], shade: felt(view, rgb, 0.94) },
		{ parts: [crown], shade: felt(view, rgb) },
		{ parts: [band], shade: felt(view, darker(rgb, 0.5)), bias: 0.01 * W },
	]);
}

function wizard(ctx: Ctx, view: View, m: Marks, base: string, clip: Clip) {
	const { W, headW, place } = frame(m, 0.42, 0.05, { roll: 0.06 });
	const R = 0.34 * headW + 0.05 * W, H = 0.62 * W;
	const nu = segs(view, TAU * R, 24, 44), nv = segs(view, H, 12, 26, 6);
	// A tall cone whose tip leans over and back.
	const at = (v: number): V3 => [0.16 * W * v ** 3, -H * (v - 0.1 * v ** 4), 0];
	const cone = kit.surface(
		view,
		"wizard:cone",
		(u, v) => {
			const th = u * TAU, c = at(v), r = R * (1 - v) ** 0.92 * (1 + 0.05 * Math.sin(v * 9));
			return place([c[0] + r * Math.cos(th), c[1], r * 0.92 * Math.sin(th)]);
		},
		nu,
		nv,
		(_u, v) => place(at(Math.min(0.97, v))),
	);
	const rim = brim(view, "wizard:brim", place, R * 0.9, R * 1.85, 0.008 * W, 0.013 * W, nu, (th) => 0.035 * W * Math.sin(th * 3) - 0.02 * W);
	const band = kit.ringMesh(view, "wizard:band", place, R * 1.0, -0.035 * W, 0.022 * W, 0.92, nu, 5);
	const rgb = kit.rgbOf(base);
	const bb = boundsOf([rim]);
	kit.contact(ctx, clip, bb.cx, bb.y1, R * 1.6, 0.05 * W, 0.3);
	feltOn(ctx, view, [
		{ parts: [rim], shade: felt(view, rgb, 0.93) },
		{ parts: [cone], shade: felt(view, rgb) },
		{ parts: [band], shade: gold(view), bias: 0.01 * W },
	]);
}

function cap(ctx: Ctx, view: View, m: Marks, base: string, clip: Clip) {
	const { W, headW, place } = frame(m, 0.62, 0.06, { lean: -0.2 });
	const R = 0.5 * headW + 0.07 * W, H = 0.25 * W;
	const nu = segs(view, TAU * R, 24, 48), nv = segs(view, H, 8, 18, 6);
	const dome = turned(view, "cap:dome", place, (v) => [R * Math.cos(v * (Math.PI / 2)), -H * Math.sin(v * (Math.PI / 2))], nu, nv);
	// Its peak: out over its brow, toward the viewer, drooping a little to its edge.
	// Worn a little askew, so the peak shows from the front as more than a rim.
	const L = 0.3 * W, span = 0.95, TURN = 0.85;
	const peak = kit.surface(
		view,
		"cap:peak",
		(u, v) => {
			const b = (2 * u - 1) * span, a = b + TURN, ph = v * TAU;
			// Shorter toward its ends, where it meets the cap.
			const len = L * Math.cos((b / span) * (Math.PI / 2)) ** 0.7;
			const rr = R * 0.96 + (len / 2) * (1 + Math.cos(ph));
			return place([rr * Math.sin(a), 0.01 * W - 0.012 * W * Math.sin(ph) + 0.09 * len * (1 + Math.cos(ph)), rr * 0.92 * Math.cos(a)]);
		},
		segs(view, 2 * span * R, 12, 28),
		6,
		(u) => {
			const b = (2 * u - 1) * span, a = b + TURN, len = L * Math.cos((b / span) * (Math.PI / 2)) ** 0.7;
			return place([(R * 0.96 + len / 2) * Math.sin(a), 0.01 * W + 0.09 * len, (R * 0.96 + len / 2) * 0.92 * Math.cos(a)]);
		},
	);
	const button = kit.sphereMesh(view, "cap:button", place([0, -H - 0.005 * W, 0]), 0.03 * W, 10, 6);
	const rgb = kit.rgbOf(base);
	const bb = boundsOf([dome]);
	kit.contact(ctx, clip, bb.cx, bb.y1 - 0.01 * W, R * 1.05, 0.05 * W, 0.3);
	feltOn(ctx, view, [
		{ parts: [dome], shade: felt(view, rgb) },
		{ parts: [peak], shade: felt(view, darker(rgb, 0.18)) },
		{ parts: [button], shade: felt(view, lighter(rgb, 0.15)) },
	], 0.2);
}

function chef(ctx: Ctx, view: View, m: Marks, base: string, clip: Clip) {
	const { W, headW, place } = frame(m, 0.5, 0.05, { roll: 0.05 });
	const R = 0.38 * headW + 0.05 * W, band = 0.13 * W, H = 0.26 * W;
	const nu = segs(view, TAU * R, 28, 56);
	const side = turned(view, "chef:band", place, (v) => [R, -band * v], nu, 3);
	// Its top: a puff wider than its band, in soft pleats.
	const puff = kit.surface(
		view,
		"chef:puff",
		(u, v) => {
			const th = u * TAU, a = v * Math.PI;
			const pleat = 1 + 0.06 * Math.sin(th * 8) * Math.sin(a);
			const r = R * (0.9 + 0.5 * Math.sin(a) ** 0.75) * (v > 0.985 ? 0.02 : 1) * pleat * (v < 0.02 ? 0.92 : 1);
			return place([r * Math.cos(th), -band - (H / 2) * (1 - Math.cos(a)) * 1.0, r * 0.92 * Math.sin(th)]);
		},
		nu,
		segs(view, H * 1.6, 10, 22, 6),
		place([0, -band - H / 2, 0]),
	);
	const rgb = kit.rgbOf(base);
	const bb = boundsOf([side]);
	kit.contact(ctx, clip, bb.cx, bb.y1, R * 1.1, 0.04 * W, 0.26);
	paintLayers(ctx, [
		{ parts: [side], shade: paper(view, darker(rgb, 0.04)) },
		{ parts: [puff], shade: paper(view, rgb) },
	], view.px);
}

function santa(ctx: Ctx, view: View, m: Marks, base: string, clip: Clip) {
	const { W, headW, place } = frame(m, 0.66, 0.06, { roll: 0 });
	const R = 0.5 * headW + 0.07 * W, H = 0.56 * W;
	const nu = segs(view, TAU * R, 24, 48), nv = segs(view, H, 12, 26, 6);
	// A soft cone that stands, then tips over to one side, its end hanging.
	const at = (v: number): V3 => [0.34 * W * v ** 2.6, -H * (v - 0.42 * v ** 3.4), 0];
	const cone = kit.surface(
		view,
		"santa:cone",
		(u, v) => {
			const th = u * TAU, c = at(v), r = R * (1 - v) ** 0.8 + 0.035 * W * v;
			return place([c[0] + r * Math.cos(th), c[1], r * 0.92 * Math.sin(th)]);
		},
		nu,
		nv,
		(_u, v) => place(at(v)),
	);
	// Its cuff: a plump roll of fleece round its foot.
	const cuff = kit.ringMesh(view, "santa:cuff", place, R * 0.99, -0.035 * W, 0.075 * W, 0.92, nu, 14);
	const rgb = kit.rgbOf(base), white: RGB = [252, 250, 246];
	const bb = boundsOf([cuff]);
	kit.contact(ctx, clip, bb.cx, bb.y1 - 0.02 * W, R * 1.1, 0.06 * W, 0.32);
	// Its fleece's hairs first, round the cuff's edge: those that lie over the hat are under it.
	kit.fuzz(ctx, hull(cornersOf(cuff)), "#fcfaf6", 53, 0.6, view.px);
	// Painted as one, so the cuff's far side is behind the cone, not over it.
	const vis = paintLayers(ctx, [
		{ parts: [cone], shade: felt(view, rgb) },
		{ parts: [cuff], shade: fleece(view, white), bias: 0.02 * W },
	], view.px);
	kit.grainOver(ctx, hull(vis), 0.3, 0.1);
	kit.yarnBall(ctx, view, place(kit.add(at(1), [0.01 * W, 0.03 * W, 0])), 0.07 * W, "#faf8f4", 59);
}

function viking(ctx: Ctx, view: View, m: Marks, _base: string, clip: Clip) {
	const { W, headW, place } = frame(m, 0.62, 0.06);
	const R = 0.5 * headW + 0.07 * W, H = 0.27 * W;
	// Finer than felt's: polished steel shows each row as a band.
	const nu = segs(view, TAU * R, 24, 48), nv = segs(view, H, 16, 36, 3);
	const dome = turned(view, "viking:dome", place, (v) => [R * Math.cos(v * (Math.PI / 2)), -H * Math.sin(v * (Math.PI / 2))], nu, nv);
	const rim = kit.ringMesh(view, "viking:rim", place, R * 1.01, -0.012 * W, 0.024 * W, 0.92, nu, 6);
	// A ridge over its top, front to back.
	const ridge = kit.tube(view, "viking:ridge", (u) => place([0, -H * Math.sin(u * Math.PI) * 1.0 - 0.004 * W, R * 0.92 * Math.cos(u * Math.PI)]), [1, 0, 0], () => [0.02 * W, 0.016 * W] as [number, number], 14, 6);
	// Two horns, out from its sides and up, to a point.
	const horn = (s: 1 | -1) => {
		const path = (u: number): V3 => place([s * (R * 0.86 + 0.2 * W * Math.sin(u * 1.25)), -H * 0.42 - 0.3 * W * (1 - Math.cos(u * 1.35)), 0]);
		return kit.tube(view, `viking:horn${s}`, path, [0, 0, 1], (u, ph) => {
			const r = 0.062 * W * (1 - u) ** 0.75 + 0.004 * W;
			return [r * Math.cos(ph), r * Math.sin(ph)];
		}, 12, 8);
	};
	const bb = boundsOf([rim]);
	kit.contact(ctx, clip, bb.cx, bb.y1 - 0.01 * W, R * 1.05, 0.05 * W, 0.3);
	paintLayers(ctx, [
		{ parts: [horn(-1), horn(1)], shade: plastic(view, [240, 228, 204], 0.5) },
		{ parts: [dome], shade: silver(view) },
		{ parts: [ridge, rim], shade: gold(view), bias: 0.01 * W },
	], view.px);
}

function halo(ctx: Ctx, view: View, m: Marks, worn: Marks) {
	// Over its head, not on it, tipped toward the viewer to show its ring; it casts no shadow. Over short ears too (a fox's, between which it sat on its brow), as its headphones' band is: worn's top.
	const W = m.right - m.left, headW = Math.max(0.5 * W, m.topR - m.topL);
	const C: V3 = [50, Math.min(m.top, worn.top) - 0.13 * W, 0];
	const place = (p: V3): V3 => kit.add(C, kit.tilt(p, 0.05, -0.42));
	const R = 0.3 * headW + 0.05 * W;
	const ring = kit.ringMesh(view, "halo:ring", place, R, 0, 0.026 * W, 1, segs(view, TAU * R, 28, 56), 8);
	// Its glow, under it.
	const c = view.toScreen(C);
	ctx.save();
	ctx.translate(c[0], c[1]);
	ctx.scale(1, 0.42);
	const g = ctx.createRadialGradient(0, 0, R * 0.5, 0, 0, R * 1.5);
	g.addColorStop(0, "rgba(255,226,120,0.34)");
	g.addColorStop(1, "rgba(255,226,120,0)");
	ctx.fillStyle = g;
	ctx.beginPath();
	ctx.arc(0, 0, R * 1.5, 0, TAU);
	ctx.fill();
	ctx.restore();
	paintLayers(ctx, [{ parts: [ring], shade: metal(view, [255, 214, 92], [176, 118, 20], [255, 250, 220]) }], view.px);
}

function flowers(ctx: Ctx, view: View, m: Marks, _base: string, clip: Clip) {
	const { W, headW, place } = frame(m, 0.7, 0.045, { lean: -0.16 });
	const R = 0.5 * headW + 0.075 * W;
	const nu = segs(view, TAU * R, 24, 48);
	const vine = kit.ringMesh(view, "flowers:vine", place, R * 1.0, -0.01 * W, 0.022 * W, 0.92, nu, 5);
	const bb = boundsOf([vine]);
	kit.contact(ctx, clip, bb.cx, bb.y1, R * 1.05, 0.04 * W, 0.24);
	const petals: RGB[] = [
		[255, 143, 171],
		[255, 214, 92],
		[250, 248, 244],
		[186, 148, 255],
	];
	// Each bloom faces whoever looks: five petals round a heart, drawn where it is on the ring, those behind before the vine and those in front after.
	const N = 9;
	const blooms = Array.from({ length: N }, (_, i) => {
		const th = ((i + 0.5) / N) * TAU;
		const c = place([R * 1.04 * Math.cos(th), -0.03 * W - (i % 2) * 0.014 * W, R * 0.96 * Math.sin(th)]);
		return { c, d: view.depth(c), r: (i % 3 === 0 ? 0.1 : 0.084) * W, rgb: petals[i % petals.length]!, turn: i * 1.3 };
	}).sort((a, b) => a.d - b.d);
	const mid = view.depth(place([0, 0, 0]));
	for (const b of blooms) if (b.d < mid) bloom(ctx, view, b.c, b.r, b.rgb, b.turn);
	paintLayers(ctx, [{ parts: [vine], shade: felt(view, [86, 160, 92]) }], view.px);
	for (const b of blooms) if (b.d >= mid) bloom(ctx, view, b.c, b.r, b.rgb, b.turn);
}

/** A flower at c: five round petals about a heart, each lit from the light's side. */
function bloom(ctx: Ctx, view: View, c: V3, r: number, rgb: RGB, turn: number) {
	const s = view.toScreen(c), H = view.H;
	const pr = r * 0.5;
	for (let k = 0; k < 5; k++) {
		const a = turn + (k / 5) * TAU;
		const x = s[0] + Math.cos(a) * r * 0.56, y = s[1] + Math.sin(a) * r * 0.56;
		const g = ctx.createRadialGradient(x + H[0] * pr * 0.5, y + H[1] * pr * 0.5, 0, x, y, pr);
		g.addColorStop(0, css(lighter(rgb, 0.45)));
		g.addColorStop(0.55, css(rgb));
		g.addColorStop(1, css(darker(rgb, 0.2)));
		ctx.fillStyle = g;
		ctx.beginPath();
		ctx.arc(x, y, pr, 0, TAU);
		ctx.fill();
	}
	sphereSprite(ctx, view, c, r * 0.36, rgb[1]! > 200 && rgb[2]! < 120 ? [240, 150, 60] : [255, 206, 84]);
}

const HATS: { [h in MoreHat]: (ctx: Ctx, view: View, m: Marks, base: string, clip: Clip, worn: Marks) => void } = { tophat: topHat, cowboy, wizard, cap, chef, santa, viking, halo: (ctx, view, m, _base, _clip, worn) => halo(ctx, view, m, worn), flowers };

/** Whether a hat is one of these, not bot-avatars' own. */
export const isMoreHat = (hat: string): hat is MoreHat => hat in HATS;

// ---- At its neck ----

/** Where neckwear sits: as bot-avatars' bow tie does, under its face on its body's front; null turned away. Q places a point of its own space (fractions of its size k: x across, y down, z out of the body). */
function neckAt(view: View, r: WearRig, m: Marks, bodyZ: (x: number, y: number) => number, face: { y: number; scale: number }) {
	if (r.facing < 0.05) return null;
	const W = m.right - m.left;
	const clear = face.y + 22 * face.scale;
	const cy = Math.max(clear, m.bottom - 0.15 * W);
	const room = Math.max(0, m.bottom - 3 - cy);
	const k = Math.min(W, 100) * Math.max(0.5, Math.min(1, room / 15));
	const z = bodyZ(50, cy);
	const Q = (x: number, y: number, dz: number): V3 => [50 + x * k, cy + y * k, z + dz * k];
	/** Q from another height of its front: a tie hangs from higher than a bow sits. */
	const from = (y0: number) => {
		const z0 = bodyZ(50, y0);
		return (x: number, y: number, dz: number): V3 => [50 + x * k, y0 + y * k, z0 + dz * k];
	};
	return { k, Q, from, clear, bottom: m.bottom, at: `${z.toFixed(2)},${cy.toFixed(2)},${k.toFixed(2)}`, shadow: (x: number, y: number, w: number, h: number, clip: Clip, ctx: Ctx) => {
		const s = view.toScreen(Q(x, y, 0));
		kit.contact(ctx, clip, s[0], s[1], w * k, h * k, 0.28);
	} };
}

type NeckDraw = (ctx: Ctx, view: View, n: NonNullable<ReturnType<typeof neckAt>>, base: string, clip: Clip, soft: boolean) => void;

const tie: NeckDraw = (ctx, view, n, base, clip, soft) => {
	// It hangs from as high under its face as its length wants, its point at its body's bottom; and is shorter where there's less body than that under its face (a pill, a ghost): it hung off its bottom, a tail.
	const L = 0.46 * n.k;
	const y0 = Math.max(n.clear, n.bottom + 0.04 * n.k - L);
	const s = Math.max(0.5, Math.min(1, (n.bottom + 0.06 * n.k - y0) / L));
	const P = n.from(y0);
	const Q = (x: number, y: number, dz: number) => P(x * s, y * s, dz * s);
	const at = `${n.at},${y0.toFixed(2)},${s.toFixed(2)}`;
	const rgb = kit.rgbOf(base);
	const sh0 = view.toScreen(Q(0.01, 0.2, 0));
	kit.contact(ctx, clip, sh0[0], sh0[1], 0.16 * s * n.k, 0.22 * s * n.k, 0.28);
	// Its blade: widening down, then to a point; rounded across.
	const half = (v: number) => (v < 0.8 ? 0.055 + 0.065 * (v / 0.8) : 0.12 * (1 - (v - 0.8) / 0.2));
	const blade = kit.surface(view, `tie:blade@${at}`, (u, v) => {
		const x = (2 * u - 1) * half(v);
		return Q(x, 0.06 + 0.4 * v, 0.006 + 0.03 * Math.sqrt(Math.max(0, 1 - (2 * u - 1) ** 2)) * (v < 0.97 ? 1 : 0.2));
	}, 6, 10, (_u, v) => Q(0, 0.06 + 0.4 * v, -0.04));
	const knot = kit.surface(view, `tie:knot@${at}`, (u, v) => {
		const w = 0.085 - 0.03 * v;
		return Q((2 * u - 1) * w, -0.045 + 0.12 * v, 0.014 + 0.05 * Math.sqrt(Math.max(0, 1 - (2 * u - 1) ** 2)));
	}, 6, 4, (_u, v) => Q(0, -0.045 + 0.12 * v, -0.04));
	const sh = soft ? felt(view, rgb) : satin(view, rgb);
	paintLayers(ctx, [
		{ parts: [blade], shade: sh },
		{ parts: [knot], shade: soft ? felt(view, rgb, 0.88) : satin(view, darker(rgb, 0.12)), bias: 0.005 },
	], view.px);
};

const bandana: NeckDraw = (ctx, view, n, base, clip) => {
	const { Q, at } = n;
	const rgb = kit.rgbOf(base);
	n.shadow(0, 0.1, 0.34, 0.2, clip, ctx);
	// A kerchief: a triangle hanging to a point, puffed off the body.
	const cloth = kit.surface(view, `bandana:cloth@${at}`, (u, v) => {
		const w = 0.36 * (1 - v) ** 0.85;
		const x = (2 * u - 1) * w;
		return Q(x, -0.07 + 0.34 * v + 0.03 * (2 * u - 1) ** 2 * (1 - v), 0.008 + 0.07 * Math.sin(Math.PI * u) * (1 - 0.6 * v) + 0.008 * Math.sin(u * 14) * (1 - v));
	}, 12, 8, (_u, v) => Q(0, -0.07 + 0.34 * v, -0.06));
	const knot = kit.sphereMesh(view, `bandana:knot@${at}`, Q(0.3, -0.06, 0.03), 0.045 * n.k, 8, 5);
	const vis = paintLayers(ctx, [
		{ parts: [cloth], shade: felt(view, rgb) },
		{ parts: [knot], shade: felt(view, rgb, 0.9) },
	], view.px);
	kit.grainOver(ctx, hull(vis), 0.3, 0.1);
	// Its print: a few pale dots, on the cloth's own front.
	ctx.save();
	ctx.fillStyle = "rgba(255,255,255,0.72)";
	for (const [x, y] of [[-0.16, 0], [0, -0.01], [0.16, 0], [-0.08, 0.09], [0.08, 0.09], [0, 0.17]] as const) {
		const s = view.toScreen(Q(x, y, 0.06 * (1 - Math.abs(x) * 2)));
		ctx.beginPath();
		ctx.arc(s[0], s[1], 0.014 * n.k, 0, TAU);
		ctx.fill();
	}
	ctx.restore();
};

const bell: NeckDraw = (ctx, view, n, _base, clip) => {
	const { Q, at, k } = n;
	n.shadow(0.01, 0.1, 0.13, 0.1, clip, ctx);
	const c = Q(0, 0.05, 0.1);
	const ball = kit.sphereMesh(view, `bell:ball@${at}`, c, 0.13 * k, 16, 10);
	const loop = kit.ringMesh(view, `bell:loop@${at}`, (p) => kit.add(Q(0, -0.07, 0.07), p), 0.03 * k, 0, 0.011 * k, 0.5, 10, 5);
	paintLayers(ctx, [
		{ parts: [loop], shade: gold(view) },
		{ parts: [ball], shade: gold(view) },
	], view.px);
	// Its slot, and the hole at its end.
	const a = view.toScreen(kit.add(c, [-0.06 * k, 0.045 * k, 0.086 * k])), b = view.toScreen(kit.add(c, [0.06 * k, 0.045 * k, 0.086 * k]));
	ctx.save();
	ctx.strokeStyle = "rgba(70,42,6,0.85)";
	ctx.lineCap = "round";
	ctx.lineWidth = 0.022 * k;
	ctx.beginPath();
	ctx.moveTo(a[0], a[1]);
	ctx.lineTo(b[0], b[1]);
	ctx.stroke();
	ctx.restore();
};

const medal: NeckDraw = (ctx, view, n, base, clip) => {
	const { Q, at, k } = n;
	const rgb = kit.rgbOf(base);
	n.shadow(0.01, 0.16, 0.13, 0.12, clip, ctx);
	// Its ribbon: two bands down to the medal.
	const band = (s: 1 | -1) => kit.surface(view, `medal:band${s}@${at}`, (u, v) => Q(s * (0.17 * (1 - v) + 0.02) + (2 * u - 1) * 0.04, -0.12 + 0.2 * v, 0.006 + 0.02 * Math.sin(Math.PI * u)), 3, 5, (_u, v) => Q(s * 0.17 * (1 - v), -0.12 + 0.2 * v, -0.05));
	// The medal: a thick coin, face on.
	const c = Q(0, 0.17, 0.05);
	const coin = kit.surface(view, `medal:coin@${at}`, (u, v) => {
		const th = u * TAU, ph = v * Math.PI;
		const r = 0.1 * k;
		return [c[0] + r * Math.sin(ph) * Math.cos(th), c[1] + r * Math.sin(ph) * Math.sin(th), c[2] + 0.32 * r * Math.cos(ph)];
	}, 18, 8, c);
	paintLayers(ctx, [
		{ parts: [band(-1), band(1)], shade: satin(view, rgb) },
		{ parts: [coin], shade: gold(view), bias: 0.004 * k },
	], view.px);
	// A star struck on it.
	const s = view.toScreen(kit.add(c, [0, 0, 0.034 * k]));
	ctx.save();
	ctx.fillStyle = "rgba(120,72,8,0.55)";
	ctx.beginPath();
	for (let i = 0; i < 10; i++) {
		const rr = (i % 2 ? 0.022 : 0.05) * k, t = (i * Math.PI) / 5 - Math.PI / 2;
		ctx[i ? "lineTo" : "moveTo"](s[0] + rr * Math.cos(t), s[1] + rr * Math.sin(t));
	}
	ctx.closePath();
	ctx.fill();
	ctx.restore();
};

const NECKS: { [n in Neck]?: NeckDraw } = { tie, bandana, bell, medal };

/**
 * What wear.ts' hooks draw for a look: its hat where it's one of these, and
 * what's at its neck beside a bow tie; undefined for neither. Accent is the
 * bot's own (""), where each wears its own colour.
 */
export function moreWear(hat: string, neck: Neck, accent: string, color: string, fabric: boolean): Wear["more"] {
	const h = isMoreHat(hat) ? HATS[hat] : undefined;
	const n = NECKS[neck];
	if (!h && !n) return undefined;
	const hatColor = (accent === "" && isMoreHat(hat) && OWN[hat]) || color;
	const neckColor = (accent === "" && NECK_OWN[neck]) || color;
	return {
		hat: h ? (ctx, view, m, _base, clip, worn) => h(ctx, view, m, hatColor, clip, worn) : undefined,
		neck: n
			? (ctx, view, r, m, bodyZ, clip, face) => {
					const at = neckAt(view, r, m, bodyZ, face);
					if (at) n(ctx, view, at, neckColor, clip, fabric);
				}
			: undefined,
	};
}
