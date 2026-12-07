// Bots' avatars drawn: bot-avatars' own renderer (vendor/bot-avatars) on
// the plugin's canvas (canvas.ts, over canvas.wasm), frame by frame, into
// pictures the window shows. A still for each state (idle, asleep), and
// for a bot at work a sheet of its hop's frames, three hops round (the
// third spins), which the window plays (parts.tsx's BotAvatar).
//
// Drawing is the plugin's slowest work, so it's done once: one picture at
// a time, a frame a tick, in the background; each kept in memory while
// it's shown and in the plugin's database after, by everything that
// changes it. A type's fur is baked first (seconds, once per size, on
// idle time), and a picture waiting for it shows the library's smooth
// look meanwhile.
import { ui, wasm } from "swarm";
import { COLORS, colour, INKS, luminance, mix, pickColour, presetOf, type Avatar, type Fur } from "./avatar";
import { featuresOf } from "./features";
import { boundsOf, circle, ears as earsOf, markingOf, onPatch, STOCK_HATS, topper as topperOf, type Head, type Patch } from "./shapes";
import { database } from "./store";
import { BUNDLED } from "./bundled";
import { bakeFur, buildForm, installCanvas, matcap, OffscreenCanvas, Path2D, shadeTexels, softMask, type CanvasRenderingContext2D as Ctx } from "./canvas";
import { coatContext, dropCoat, layCoat, type Coat, type Front } from "./coat";
import { moreWear } from "./wearmore";
import { autoInk, richer, shade } from "./vendor/bot-avatars/color";
import { draw, LIGHT_DEFAULTS, OVERSCAN } from "./vendor/bot-avatars/draw";
import { restPose, Sim } from "./vendor/bot-avatars/engine";
import { bakeNow, bakesPending, hurry, rasterize, setNative, stockLights, surfaceAt, takeMissed, warmPlastic } from "./vendor/bot-avatars/plastic";
import { SHAPE_PARTS, SHAPE_PATHS } from "./vendor/bot-avatars/shapes";

export { OVERSCAN };

/** The sizes the plugin shows avatars at, where pictures of them ship drawn (bundled.ts): a choice's tile, a template's card, its pick, its chip, the empty page's row. */
export const SIZES = { tile: 32, card: 56, pick: 40, chip: 28, hero: 44 };

/** What a picture is of: a still in a state (worried: it needs the user), or the working loop's frames. */
export type Kind = "default" | "worried" | "sleeping" | "working" | "loop";

/** Device pixels to a point: every picture is drawn for a sharp display. */
const DPR = 2;
/** The working loop: three hops of 0.68 s (the third spins), at about 15 frames a second. */
export const LOOP_MS = 2040;
export const LOOP_FRAMES = 30;
/** Drawing's version, in each picture's key: a new renderer draws them again. */
const VERSION = "ba0.2.2-c9";

/** Whether canvas.wasm is loaded; why not, if it couldn't be. */
export const drawing = ui.store({ ready: false, failed: "" });

/** The pictures made, by key, as PNGs' bytes (handed to the window as such, not in a surface's recording, which a data: URL would swell past its limit): a render reads the one it shows, and is drawn again when it lands. */
const shown = ui.store(new Map<string, Uint8Array>());
/** At most this much of them kept in memory: about a window's worth. */
const SHOWN_BYTES = 24 << 20;
let shownBytes = 0;

let loading: Promise<boolean> | null = null;
/** Loads canvas.wasm and gives the plugin its canvas, once. */
export function loadDrawing(): Promise<boolean> {
	loading ??= wasm
		.load("canvas.wasm")
		.then((m) => {
			installCanvas(m as never);
			// bot-avatars' heaviest work done in canvas.wasm rather than QuickJS: the plush pile (a hundred milliseconds, not five seconds), the matcaps (made again every frame a body turns), a body's form (half a second, the first time a body is drawn), its soft mask and its texels' shading (at each change of its colour). The same pixels as the library's own: tools/nativecheck.ts holds them alike.
			setNative({
				fur: (form, R, lx, ly, style, lights) => bakeFur(form.N, form.sd, form.h, R, lx, ly, style as never, lights) as never,
				matcap,
				form: buildForm,
				soft: (form, R) => softMask(form.N, form.sd, R) as never,
				shade: shadeTexels,
			});
			// What's left of its bakes (the forms) in slices of 20 ms one after another, not 6 ms in 24: a page's idle time, which a plugin hasn't.
			hurry(true);
			drawing.ready = true;
			void pump();
			return true;
		})
		.catch((err) => {
			drawing.failed = err instanceof Error ? err.message : String(err);
			console.error(`Bots: canvas.wasm: ${drawing.failed}`);
			return false;
		});
	return loading;
}

// ---- How bot-avatars draws an avatar (as its BotAvatar component sets it up) ----

/** The fur's styles, as bot-avatars' pile takes them (classic is its own). */
const FURS: { [f in Fur]: { length: number; density: number; fuzz: number; clumps: number; curl: number; gravity: number } } = {
	classic: { length: 1, density: 1.6, fuzz: 0.9, clumps: 0.4, curl: 0.7, gravity: 0.9 },
	short: { length: 0.5, density: 2, fuzz: 0.5, clumps: 0.2, curl: 0.4, gravity: 0.6 },
	shaggy: { length: 2, density: 1.4, fuzz: 1, clumps: 0.75, curl: 0.6, gravity: 1 },
	curly: { length: 1.3, density: 1.6, fuzz: 0.8, clumps: 0.7, curl: 1, gravity: 0.5 },
	sleek: { length: 0.8, density: 1.8, fuzz: 0.3, clumps: 0.15, curl: 0.15, gravity: 1 },
};
const paths = new Map<string, Path2D>();
const pathOf = (d: string) => {
	let p = paths.get(d);
	if (!p) paths.set(d, (p = new Path2D(d)));
	if (paths.size > 200) paths.delete(paths.keys().next().value!);
	return p;
};
const piecesOf = (d: string) => d.split(/(?=M)/).filter((s) => s.trim());

/** A body's own outline: bot-avatars' or one of Bots' (shapes.ts). */
const outlineOf = (a: Pick<Avatar, "type">) => presetOf(a.type).path ?? (SHAPE_PATHS as { [k: string]: string })[a.type]!;

/** Where a body's head is, read off its outline drawn small: what ears and toppers stand on. */
const heads = new Map<string, Head>();
function headOf(a: Pick<Avatar, "type">): Head {
	let h = heads.get(a.type);
	if (h) return h;
	const N = 96, SPAN = 106, PAD = 3;
	const cov = rasterize(new Path2D(outlineOf(a)) as never, N) as Uint8ClampedArray | null;
	const unit = (i: number) => (i * SPAN) / N - PAD;
	const at = (x: number, y: number) => (cov ? cov[y * N + x]! > 127 : false);
	const row = (y: number) => {
		let l = -1, r = -1;
		for (let x = 0; x < N; x++) if (at(x, y)) ((l = l < 0 ? x : l), (r = x));
		return [l, r] as const;
	};
	// Its top: the first row in its middle third that's filled.
	let top = 0;
	for (let y = 0; y < N && !top; y++) for (let x = Math.floor(N / 3); x < (2 * N) / 3; x++) if (at(x, y)) ((top = y), (x = N));
	const below = Math.min(N - 1, top + Math.round((12 * N) / SPAN));
	const [l, r] = row(below);
	const mid = Math.round((((unit(top) + 50) / 2 + 50 / 2) * N) / SPAN);
	const [ml, mr] = row(Math.min(N - 1, mid));
	// Its crown: the first row filled down its middle (where a topper stands), below the ears' tips when they're near it.
	let crown = top;
	for (let y = top; y < N; y++) if (at(N / 2 - 1, y) || at(N / 2, y)) ((crown = y), (y = N));
	// Its bottom: the last row filled, where a belly ends.
	let bottom = N - 1;
	while (bottom > top && row(bottom)[0] < 0) bottom--;
	// Where its ears stand: twelve below its top on a round head, lower on one that comes to a point (a drop, a star), where it's first near half as wide as it gets: ears on a tip are a growth, not ears.
	let widest = 0;
	for (let y = top; y <= bottom; y++) widest = Math.max(widest, row(y)[1] - row(y)[0]);
	let ear = below;
	while (ear < bottom && row(ear)[1] - row(ear)[0] < 0.45 * widest) ear++;
	const [el, er] = row(ear);
	h = { top: unit(top), crown: unit(crown), bottom: unit(bottom + 1), left: unit(l), right: unit(r + 1), sideL: unit(ml), sideR: unit(mr + 1), mid: unit(mid), earTop: unit(ear) - 12, earL: unit(el), earR: unit(er + 1) };
	heads.set(a.type, h);
	return h;
}

/** What draws a's body: its outline with its ears, and the key bot-avatars keeps its form and fur by. */
function bodyOf(a: Avatar): { d: string; key: string } {
	const d = outlineOf(a) + (a.ears === "none" ? "" : earsOf(a.ears, headOf(a)));
	// Its fit in its key: bot-avatars keeps a form by key, and one shrunk for an antenna isn't the same form.
	const f = fitOf(a);
	return { d, key: a.type + (a.ears === "none" ? "" : `+${a.ears}`) + (f === WHOLE ? "" : `@${Math.round(f.k * 100)}`) };
}

/**
 * How a's whole character is fitted where its ears, or what stands on its
 * head, would leave the box: bot-avatars shapes a body and its parts
 * within its 100 units and three round them, so antlers on a tall body
 * were cut flat, and an antenna on one came out black. Shrunk toward its
 * bottom's middle until they're in: scaled by k, then moved by (dx, dy).
 * Its face, what's on its head and its markings go with it.
 */
interface Fit {
	k: number;
	dx: number;
	dy: number;
}
const WHOLE: Fit = { k: 1, dx: 0, dy: 0 };
/** What stands on a's head as it's drawn: nothing under a hat, which it would stick out of. */
const toppedOf = (a: Pick<Avatar, "topper" | "hat">) => (a.hat === "none" ? a.topper : "none");
const fits = new Map<string, Fit>();
function fitOf(a: Pick<Avatar, "type" | "ears" | "topper" | "hat">): Fit {
	if (a.ears === "none" && toppedOf(a) === "none") return WHOLE;
	const key = `${a.type}+${a.ears}+${toppedOf(a) === "none" ? "" : "top"}`;
	let f = fits.get(key);
	if (f) return f;
	// Room for any topper where it has one (the tallest stands 28 over its crown), not for its own alone: its body is then the same size, and the same form and fur, whichever stands on it, where each made them anew, a dozen times over in a studio's tiles.
	const h = headOf(a), e = boundsOf((a.ears === "none" ? "" : earsOf(a.ears, h)) + (toppedOf(a) === "none" ? "" : `M35 ${h.crown - 28}L65 ${h.crown - 28}L65 ${h.crown}L35 ${h.crown}Z`));
	// To a hundredth: a form a fit, and no more of them than there are fits to tell apart.
	const k = Math.floor(Math.min(1, (h.bottom + 1.5) / (h.bottom - e.y0), 51.5 / (50 - e.x0), 51.5 / (e.x1 - 50)) * 100) / 100;
	f = k >= 0.99 ? WHOLE : { k, dx: 50 * (1 - k), dy: h.bottom * (1 - k) };
	fits.set(key, f);
	return f;
}
/** A path fitted (fitOf). */
const fitPath = (d: string, f: Fit) => {
	if (f === WHOLE) return pathOf(d);
	const key = `${f.k}|${f.dy}|${d}`;
	let p = paths.get(key);
	if (!p) {
		p = new Path2D();
		p.addPath(pathOf(d), { a: f.k, b: 0, c: 0, d: f.k, e: f.dx, f: f.dy });
		paths.set(key, p);
	}
	return p;
};

const TONE = { soft: { b: 1.1, s: 1.05 }, normal: { b: 1, s: 1 }, vivid: { b: 0.96, s: 1.4 } };

/**
 * The outline what a wears is fitted to: its head. One of Bots' bodies'
 * first piece (its head, before its ears, flippers, arms), unless its eyes
 * (their top at eyeTop) are above that piece, on bumps of their own (a
 * frog's): then all of it. A stock body's own, without the ears it took.
 */
function headOutline(a: Pick<Avatar, "type">, eyeTop: number): string {
	const p = presetOf(a.type);
	if (!p.path) return outlineOf(a);
	const head = piecesOf(p.path)[0]!;
	return eyeTop < boundsOf(head).y0 + 2 ? p.path : head;
}

/**
 * A head as its headphones and its bow tie take it: a dome as wide as the
 * head is at its face's level, from its top to its bottom. bot-avatars
 * puts the cups where an outline is widest, which is a fox's top corners
 * (its band then lay across its brow) and a penguin's belly; on the dome
 * they're beside its eyes on every body, the band over its top.
 */
const domes = new Map<string, string>();
function earLevel(head: string, faceY: number, whole: string): string {
	const key = `${faceY}|${head}|${whole === head ? "" : whole}`;
	let d = domes.get(key);
	if (d !== undefined) return d;
	const N = 128, SPAN = 106, PAD = 3;
	const cov = rasterize(new Path2D(head) as never, N) as Uint8ClampedArray | null;
	const unit = (i: number) => (i * SPAN) / N - PAD;
	const row = (y: number) => {
		let l = -1, r = -1;
		for (let x = 0; x < N; x++) if (cov![y * N + x]! > 127) ((l = l < 0 ? x : l), (r = x));
		return [l, r] as const;
	};
	d = head;
	if (cov) {
		let top = 0, bottom = N - 1;
		while (top < N - 1 && row(top)[0] < 0) top++;
		while (bottom > top && row(bottom)[0] < 0) bottom--;
		const at = Math.min(bottom - 2, Math.max(top + 2, Math.round(((faceY + PAD) * N) / SPAN)));
		const [l, r] = row(at);
		if (l >= 0 && r - l > 8) {
			const n = (v: number) => (Math.round(v * 100) / 100).toString();
			const [x0, x1, y, rx] = [unit(l), unit(r + 1), unit(at), (unit(r + 1) - unit(l)) / 2];
			// Over its ears too where they're short (a fox's, a bear's): the band arches over them, as over a cat's, where across their roots it's a sweatband. Long ones (a bunny's, antlers) it passes in front of.
			let over = unit(top);
			const all = whole === head ? null : (rasterize(new Path2D(whole) as never, N) as Uint8ClampedArray | null);
			if (all) {
				let t = 0;
				const filled = (yy: number) => {
					for (let x = l; x <= r; x++) if (all[yy * N + x]! > 127) return true;
					return false;
				};
				while (t < top && !filled(t)) t++;
				if (unit(top) - unit(t) <= 0.36 * (x1 - x0)) over = unit(t);
			}
			// Its bottom under its face: where its middle ends, not its outline (a tooth's roots, with a gap between them where a bow tie hung).
			const cx = Math.round((l + r) / 2);
			let under = at;
			while (under < bottom && (cov[(under + 1) * N + cx]! > 127 || cov[(under + 1) * N + cx - 1]! > 127)) under++;
			// Two halves of an ellipse: over its top, and under to its bottom.
			d = `M${n(x0)} ${n(y)}A${n(rx)} ${n(y - over)} 0 1 1 ${n(x1)} ${n(y)}A${n(rx)} ${n(unit(under + 1) - y)} 0 1 1 ${n(x0)} ${n(y)}Z`;
		}
	}
	if (domes.size > 200) domes.delete(domes.keys().next().value!);
	domes.set(key, d);
	return d;
}

/**
 * The outline a's hat is seated and sized by, where a hat its head's
 * width would give it is a lid: its head's, drawn smaller toward the
 * middle of its top by its body's hat (shapes.ts), or for one of
 * bot-avatars' own a round crown (STOCK_HATS); none where it's its
 * head's own.
 */
function hatPath(a: Pick<Avatar, "type">, head: string, f: Fit): Path2D {
	const p0 = presetOf(a.type);
	if (!p0.path) {
		// One of bot-avatars' own: a round crown at the top of its head, as wide as its hat's share of it.
		const share = STOCK_HATS[a.type];
		if (!share) return fitPath(head, f);
		const h = headOf(a), r = ((h.sideR - h.sideL) / 2) * share;
		return fitPath(circle(50, h.crown + r, r), f);
	}
	const s = p0.hat ?? 1;
	if (s === 1) return fitPath(head, f);
	const key = `hat|${s}|${f.k}|${f.dy}|${head}`;
	let p = paths.get(key);
	if (!p) {
		const top = boundsOf(head).y0;
		p = new Path2D();
		p.addPath(pathOf(head), { a: f.k * s, b: 0, c: 0, d: f.k * s, e: f.k * 50 * (1 - s) + f.dx, f: f.k * top * (1 - s) + f.dy });
		paths.set(key, p);
	}
	return p;
}

/** A's markings as patches: its type's own, or the kind it takes, placed for its face and its body's bottom; none for none. */
function patchesOf(a: Avatar): Patch[] {
	const p = presetOf(a.type);
	if (a.marking === "none") return [];
	if (a.marking === "own") return p.marks ?? [];
	return markingOf(a.marking, p.faceX, p.faceY, p.faceScale, headOf(a).bottom);
}

/**
 * The colour a's markings are in: the one chosen, its type's own for its
 * own, or one that suits what they are and shows on its colour. A mask,
 * eye patches and stripes are dark (a raccoon's, a tiger's), pale only on
 * a body too dark to show them; a belly, a front and a muzzle are pale,
 * and on a pale body a soft shade of it, not a dark patch (which on a
 * white one read as an open mouth); spots and a dipped coat are whichever
 * shows.
 */
export function markColour(a: Avatar): string {
	const body = colour(a).hex, lum = luminance(body);
	const dark = mix(body, "#1E1A33", 0.74), pale = mix(body, "#FFFFFF", 0.86);
	const auto = ["mask", "patches", "stripes"].includes(a.marking) ? (lum < 0.1 ? pale : dark) : lum <= 0.55 ? pale : ["belly", "front", "muzzle"].includes(a.marking) ? mix(body, "#3B3554", 0.26) : dark;
	return pickColour(a.mark, COLORS) ?? (a.marking === "own" ? presetOf(a.type).mark : undefined) ?? auto;
}

function config(a: Avatar, dpr = DPR, worried = false, still = true) {
	const p = presetOf(a.type);
	const t = TONE[a.tone] ?? TONE.normal;
	const brightness = (p.brightness ?? 1) * t.b, saturation = Math.min(2.5, (p.saturation ?? 1.5) * t.s);
	const vivid = Math.min(2.5, Math.max(1.5, saturation)) - 1.5;
	const toned = (hex: string) => richer(shade(hex, (Math.min(2, Math.max(0, brightness)) - 1) * 0.35, (Math.min(1.5, Math.max(0, saturation)) - 1) * 0.5), vivid);
	const body = toned(colour(a).hex);
	// Fitted, with its ears, to bot-avatars' box: its face, its markings and what's on its head with it.
	const fit = fitOf(a);
	const faceX = p.faceX * fit.k + fit.dx, faceY = p.faceY * fit.k + fit.dy, faceScale = p.faceScale * fit.k;
	// Its markings, and the ink for what's drawn on them: an eye on a panda's black patch is pale, its nose on its white face dark.
	const patches = patchesOf(a).map(([on, x, y, rx, ry, rot]): Patch => (on === "body" ? [on, x * fit.k + fit.dx, y * fit.k + fit.dy, rx * fit.k, ry * fit.k, rot] : [on, x, y, rx, ry, rot]));
	// Lit as its body is, but its colour as chosen: the body's boost would turn a panda's black to plum.
	const mark = patches.length ? shade(markColour(a), (Math.min(2, Math.max(0, brightness)) - 1) * 0.35, 0) : body;
	const eyeY = a.face === "mouth" ? -3.5 : 1;
	const chosen = pickColour(a.eyes, INKS);
	const inkAt = (x: number, y: number) => chosen ?? autoInk(patches.length && onPatch(patches, x, y, eyeY, faceX, faceY, faceScale) ? mark : body);
	const shading = a.material;
	const lit = LIGHT_DEFAULTS[shading === "fabric" ? "fabric" : "other"];
	const own = (SHAPE_PARTS as { [k: string]: string | undefined })[a.type];
	// Its own parts (a mech's antennae), but a droid's under a hat: its one antenna stands where the hat sits, and stuck out beside it.
	const parts = [...(own && !p.path && !(a.type === "droid" && a.hat !== "none") ? piecesOf(own) : []), ...topperOf(toppedOf(a), headOf(a))].map((d) => fitPath(d, fit));
	const b = bodyOf(a);
	const accent = pickColour(a.accent, COLORS) ?? "#27272b";
	return {
		path: fitPath(b.d, fit),
		// What it wears is fitted to its head (headOutline), not its whole outline: a hat seated and sized by that sat over a penguin's eyes, as wide as its flippers, and floated between a circle's antlers. And never lower than just over its eyes.
		wearPath: fitPath(earLevel(headOutline(a, p.faceY + (eyeY - 8.6) * p.faceScale), p.faceY, b.d), fit),
		hatPath: hatPath(a, headOutline(a, p.faceY + (eyeY - 8.6) * p.faceScale), fit),
		// Over its eyes' top, or its glasses' where it wears them: their frames stand higher.
		wearCap: faceY + (eyeY - (a.glasses === "none" ? 10.5 : 13.5)) * faceScale,
		face: a.face,
		faceX,
		faceY,
		faceScale,
		color: body,
		ink: inkAt(12.5, eyeY),
		mouthInk: inkAt(0, 12.5),
		marks: patches.length ? { color: mark, patches, eyeY } : undefined,
		shading,
		shadow: lit.shadow,
		highlight: lit.highlight,
		depth: 0.65,
		roundness: 1,
		fur: FURS[a.fur] ?? FURS.classic,
		vivid,
		light: lit.light,
		rim: lit.rim,
		spread: lit.spread,
		typeKey: b.key,
		partsKey: `${b.key}~${toppedOf(a)}${a.type === "droid" && a.hat !== "none" ? "~hat" : ""}`,
		// A still is drawn whole at once (no easing in of a new light, its halo measured now); a loop's frames follow one another.
		still,
		furOnIdle: true,
		dpr,
		whirl: { strength: 0, size: 1, width: 1, length: 1, tilt: 1 },
		parts: parts.length ? parts : undefined,
		features: featuresOf({ nose: a.nose, cheeks: a.cheeks, brows: a.brows, lashes: a.lashes, mouth: a.mouth, eyewear: a.glasses === "monocle" || a.glasses === "patch" ? a.glasses : "none", worried, inkAt }),
		// bot-avatars' own hats, frames and bow tie as it takes them; Bots' own hats and neckwear through its hooks (wearmore.ts); a monocle and an eye patch are of its face (features.ts).
		wear: { hat: a.hat, glasses: a.glasses === "monocle" || a.glasses === "patch" ? "none" : a.glasses, headphones: a.headphones, bowTie: a.neck === "bow", color: accent, fabric: a.material === "fabric", more: moreWear(a.hat, a.neck, a.accent, accent, a.material === "fabric") },
	};
}

/** The types' forms and fur baked, by size. */
const baked = new Set<string>();
const tierKey = (a: Avatar, device: number) => `${bodyOf(a).key}|${a.material}|${a.material === "fabric" ? a.fur : ""}|${device <= 100 ? 64 : device <= 224 ? 96 : 128}`;

/**
 * Whether a's form and fur are baked for its size (bot-avatars bakes at
 * 64, 96 or 128 texels); asks for them, on its idle time, if not. Asked
 * each time: the fur is only asked for once the form is there.
 */
function ready(a: Avatar, device: number): boolean {
	const key = tierKey(a, device);
	if (baked.has(key)) return true;
	// Clay, toon and flat bake nothing: they don't wait for others' bakes.
	if (a.material !== "fabric" && a.material !== "plastic") {
		baked.add(key);
		return true;
	}
	{
		const light = LIGHT_DEFAULTS[a.material === "fabric" ? "fabric" : "other"].light;
		const t = (light * Math.PI) / 180;
		const b = bodyOf(a);
		// The path it'll be drawn with: bot-avatars keeps the form by its key, whichever path first made it.
		warmPlastic(b.key, fitPath(b.d, fitOf(a)), device, 0.65, a.material === "fabric", FURS[a.fur] ?? FURS.classic, light, stockLights(Math.sin(t), -Math.cos(t)));
	}
	if (bakesPending()) return false;
	baked.add(key);
	return true;
}
async function baking(a: Avatar, device: number) {
	while (!ready(a, device)) await new Promise((r) => setTimeout(r, 50));
}

/** An idle bot turned a little, to show it's round; the other states as bot-avatars rests them. */
function still(kind: Kind) {
	const p = restPose(kind === "sleeping" ? "sleeping" : kind === "working" ? "working" : "default");
	return kind === "sleeping" ? p : { ...p, yaw: 0.32, pitch: p.pitch - 0.04 };
}

/** A frame's side in device pixels, at dpr. */
const cellOf = (css: number, dpr = DPR) => Math.round(Math.round(css * OVERSCAN) * dpr);
/** A loop's frames at most this many device pixels a side: thirty of them, of fur that hardly compresses, a large one's sheet would weigh megabytes. */
const LOOP_CELL = 144;
const loopDpr = (css: number) => Math.min(DPR, LOOP_CELL / Math.round(css * OVERSCAN));

/**
 * A loop's frame, in points: as wide as a still's, and taller by its
 * head, the room above it a hop takes (a hat at the top of one left the
 * frame); the bot drawn that much lower in it.
 */
export function loopFrame(css: number) {
	const w = Math.round(css * OVERSCAN);
	const h = Math.round(css * (OVERSCAN + LOOP_HEAD));
	return { w, h, head: h - w };
}
const LOOP_HEAD = 0.3;

type Config = ReturnType<typeof config>;

/** Draws a frame of cfg on g; reports whether its body was its material's cushion (what a kept body is laid with). */
function frame(g: Ctx, css: number, pose: unknown, cfg: Config, head = 0): boolean {
	const paint = (g: Ctx, cfg: { dpr: number }): boolean => {
		if (head) {
			// Drawn lower, by the context's transform (draw takes its base from it without cfg.dpr), the room above cleared too.
			g.setTransform(1, 0, 0, 1, 0, 0);
			g.clearRect(0, 0, g.canvas.width, g.canvas.height);
			g.setTransform(cfg.dpr, 0, 0, cfg.dpr, 0, head * cfg.dpr);
			return (draw as (...a: unknown[]) => boolean)(g, css, pose, { ...cfg, dpr: undefined });
		}
		g.setTransform(cfg.dpr, 0, 0, cfg.dpr, 0, 0);
		return (draw as (...a: unknown[]) => boolean)(g, css, pose, cfg);
	};
	const m = cfg.marks;
	if (!m) return paint(g, cfg);
	// Its markings: the body alone drawn again in their colour (no face, nothing on it or worn), which the picture's own drawing cuts to their patches and lays on its body (coat.ts).
	paint(coatContext(g), { ...cfg, color: m.color, ink: "rgba(0,0,0,0)", mouthInk: "rgba(0,0,0,0)", marks: undefined, parts: undefined, features: null, wear: undefined } as never);
	const coat: Coat = { patches: m.patches, path: cfg.path as never, faceX: cfg.faceX, faceY: cfg.faceY, faceScale: cfg.faceScale, eyeY: m.eyeY };
	return paint(g, { ...cfg, coat: (ctx: Ctx, at: Front) => layCoat(ctx, coat, at) } as never);
}

const tick = () => new Promise<void>((r) => setTimeout(r, 0));

/** Thrown for a picture drawn while its material was still baking: it's asked for again. */
class NotBaked extends Error {}

// A large still's body (its parts, itself and its markings: all of it but
// its face and what it wears) is kept as it was drawn, a few of them. Most
// of a picture's drawing is its body's (its slices, its fur's film), and
// most of what a studio changes isn't: with another hat the body is laid
// as it was, and the hat alone is drawn, in a fifth of the time.
interface Layer {
	canvas: OffscreenCanvas;
	cushion: boolean;
}
const layers = new Map<string, Layer>();
/** As many kept: a studio's look in its states, and the few before it (Undo). */
const LAYERS = 8;
/** Stills this many device pixels a side and more keep their body: a stage's, not a row's mark, which is drawn in a moment whole. */
const LAYER_MIN = 150;
const CLEAR = "rgba(0,0,0,0)";
/** What a's body's layer is kept by: everything its body is drawn from, as it stands (still), in a frame of cell pixels. */
function layerKey(a: Avatar, cfg: Config, kind: Kind, cell: number): string {
	const m = cfg.marks;
	return [cell, kind === "sleeping" ? "asleep" : kind === "working" ? "at work" : "", cfg.typeKey, cfg.partsKey, cfg.color, a.material, a.material === "fabric" ? a.fur : "", m ? `${m.color}|${m.eyeY}|${JSON.stringify(m.patches)}` : ""].join("|");
}
/** A's body's layer where it's kept and still stands on its form (bot-avatars keeps so many forms; what's worn is seated on one): the most lately used last. */
function layerOf(key: string, cfg: Config): Layer | null {
	const l = layers.get(key);
	if (!l) return null;
	layers.delete(key);
	if (l.cushion && surfaceAt(cfg.typeKey, 15 * cfg.depth, 50, 50) === null) {
		l.canvas.close();
		return null;
	}
	layers.set(key, l);
	return l;
}

/** A still of a, css points a side at dpr, as a PNG: drawn in the call. Thrown NotBaked where its material isn't all made. */
function stillNow(a: Avatar, css: number, kind: Kind, dpr = DPR): Uint8Array {
	const cell = cellOf(css, dpr);
	const c = stillCanvas(cell);
	const g = c.getContext("2d")!;
	const cfg = config(a, dpr, kind === "worried");
	const pose = still(kind);
	takeMissed();
	if (css * dpr < LAYER_MIN) frame(g, css, pose, cfg);
	else {
		const key = layerKey(a, cfg, kind, cell);
		let layer = layerOf(key, cfg);
		if (!layer) {
			// Its body alone: no face, nothing on it or worn.
			const cushion = frame(g, css, pose, { ...cfg, ink: CLEAR, mouthInk: CLEAR, features: null, wear: undefined } as never);
			if (takeMissed()) throw new NotBaked();
			while (layers.size >= LAYERS) {
				const [old, gone] = layers.entries().next().value!;
				layers.delete(old);
				gone.canvas.close();
			}
			const canvas = new OffscreenCanvas(cell, cell);
			canvas.getContext("2d")!.drawImage(c, 0, 0);
			layers.set(key, (layer = { canvas, cushion }));
		}
		// The whole of it, its body laid from its layer (draw.ts' cfg.body).
		frame(g, css, pose, { ...cfg, marks: undefined, body: layer } as never);
	}
	if (takeMissed()) throw new NotBaked();
	return c.png();
}

// The stills' canvases, one a size, kept: bot-avatars keeps what it made
// for a body on a canvas (its light, its lit texture, its slices) by the
// canvas, and draws the next picture of that body there from them, as it
// does an animation's next frame. A canvas a picture made all of it again
// for each. The last few sizes: a studio's tiles are of four.
const stills = new Map<number, OffscreenCanvas>();
const STILLS = 8;
function stillCanvas(cell: number): OffscreenCanvas {
	let c = stills.get(cell);
	if (c) stills.delete(cell);
	else {
		c = new OffscreenCanvas(cell, cell);
		if (stills.size >= STILLS) {
			const [old, gone] = stills.entries().next().value!;
			stills.delete(old);
			dropCoat(gone);
			gone.close();
		}
	}
	stills.set(cell, c);
	return c;
}

/**
 * A pose never turned far (26 degrees at most): bot-avatars spins a
 * whole turn on every third hop, behind a whirl Bots doesn't draw, and
 * from its side an inflated body is a slab with its markings edge on.
 * The turn becomes a shimmy: to one side, back, to the other, back.
 */
const shimmy = <P extends { yaw: number }>(p: P): P => ({ ...p, yaw: 0.45 * Math.sin(p.yaw) });

/** The working loop's frames, in a sheet of rows of cols, as a PNG. */
async function drawLoop(a: Avatar, css: number): Promise<Uint8Array> {
	const dpr = loopDpr(css), cols = loopCols(), f = loopFrame(css);
	const [w, h] = [Math.round(f.w * dpr), Math.round(f.h * dpr)];
	const sheet = new OffscreenCanvas(w * cols, h * Math.ceil(LOOP_FRAMES / cols));
	const c = new OffscreenCanvas(w, h);
	try {
		const cfg = config(a, dpr, false, false);
		const sim = new Sim(seedOf(a), "working") as unknown as { update(dt: number): void; pose: unknown; hopCount: number; hopPhase: number };
		// Settled into hopping, from the start of a round of three.
		let last = 0;
		for (let t = 0; t < 6; t += 1 / 60) {
			sim.update(1 / 60);
			if (t > 1.5 && sim.hopCount % 3 === 0 && sim.hopPhase < last) break;
			last = sim.hopPhase;
		}
		const g = c.getContext("2d")!, sg = sheet.getContext("2d")!;
		const dt = LOOP_MS / 1000 / LOOP_FRAMES;
		takeMissed();
		for (let i = 0; i < LOOP_FRAMES; i++) {
			frame(g, css, shimmy(sim.pose as { yaw: number }), cfg, f.head);
			if (takeMissed()) throw new NotBaked();
			// A loop gives way to a still waiting.
			if (urgent()) throw new GaveWay();
			sg.drawImage(c, (i % cols) * w, Math.floor(i / cols) * h);
			for (let k = 0; k < 4; k++) sim.update(dt / 4);
			await tick();
		}
		return sheet.png();
	} finally {
		dropCoat(c);
		c.close();
		sheet.close();
	}
}

/** The loop's sheet's columns: about square. */
export const loopCols = () => Math.ceil(Math.sqrt(LOOP_FRAMES));

const seedOf = (a: Avatar) => {
	let h = 2166136261;
	for (const ch of `${a.type}${a.color}${a.face}`) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
	return ((h >>> 0) % 1000) / 1000;
};

// ---- The pictures: asked for by key, made in turn ----

/** What changes a picture of a. */
const lookKey = (a: Avatar) => [a.type, a.color, a.tone, a.material, a.material === "fabric" ? a.fur : "", a.marking === "none" ? "" : `${a.marking}:${a.mark}`, a.ears, a.topper, a.face, a.eyes, a.nose, a.cheeks, a.brows, a.lashes ? 1 : 0, a.mouth, a.hat, a.glasses, a.headphones ? 1 : 0, a.neck, a.accent].join("|");
/** A picture's key: its look, its state and its size; and the pixels to a point it's drawn at, where that isn't DPR. */
export const keyOf = (a: Avatar, css: number, kind: Kind, dpr = DPR) => `${VERSION}|${lookKey(a)}|${kind}|${css}${dpr === DPR ? "" : `@${dpr}`}`;

interface Job {
	key: string;
	a: Avatar;
	css: number;
	kind: Kind;
	dpr: number;
	/** Looked for on disk already. */
	checked?: boolean;
}
const queue: Job[] = [];
/** Where the next asked for goes in the queue: ahead of what was asked before this draw, after what this draw asked for before it (a draw's asks in the order it shows them). */
function place(): number {
	if (!asks) setTimeout(() => (asks = 0), 0);
	return Math.min(asks++, queue.length);
}
let asks = 0;

const queued = new Set<string>();
let pumping = false;

/** Until when the pictures' making stands back (quiet): a draw is due, and comes first. */
let quietUntil = 0;
/** Has the pictures' making stand back for ms: after a click, whose draw then comes before the next picture, not after it. */
export function quiet(ms = 250) {
	quietUntil = Date.now() + ms;
}

/**
 * The pictures just made, for a moment (FRESH ms): the window takes that
 * long to fetch one, a grey box in its place meanwhile, so a picture
 * larger than a mark shows what it did before, with the new one hidden
 * beside it to be fetched, until it's there (BotAvatar).
 */
const fresh = ui.store(new Map<string, true>());
const FRESH = 280;

// Pictures made and not shown yet. They're shown together, a few times a
// second (land), not each as it's made: every one shown draws every surface
// that shows avatars again, and again as it stops being fresh. One made in
// the call that wants it (pictureNow) is shown at once.
//
// One beat does both: those of the beat before stop being fresh as the next
// land, FRESH ms on, in one draw.
const landing = new Map<string, Uint8Array>();
/** When each fresh one landed. */
const landed = new Map<string, number>();
let beat: ReturnType<typeof setTimeout> | null = null;
const LAND = 120;
/** While more than BUSY wait to be made, a beat is this long. */
const BUSY = 8;
const BEAT_BUSY = 450;
const BEAT_MAX = 1600;
/** The longest the pictures' making was kept waiting since the last beat (pump): by the draws that beat set off. */
let held = 0;

function keep(key: string, png: Uint8Array, now = false) {
	landing.set(key, png);
	if (now) land();
	else beat ??= setTimeout(land, LAND);
}

function land() {
	if (beat) clearTimeout(beat);
	beat = null;
	const now = Date.now();
	// Those that have been fresh long enough: the window has them.
	for (const [key, at] of landed) {
		if (now - at < FRESH - 20) continue;
		landed.delete(key);
		fresh.delete(key);
		inlined.delete(key);
	}
	const keys = [...landing.keys()];
	for (const [key, png] of landing) {
		const was = shown.get(key);
		if (was) shownBytes -= was.length;
		shown.set(key, png);
		shownBytes += png.length;
		fresh.set(key, true);
		landed.set(key, now);
	}
	landing.clear();
	// The next beat, when the last of these stops being fresh: what's made until then lands with it. Later while many wait (a page of bots just shown): each beat draws every surface again, which is time its pictures aren't made in. As much later as keeps those draws to a quarter of the time (held: how long the last beat's kept the next picture waiting).
	let last = 0;
	for (const at of landed.values()) last = Math.max(last, at);
	const wait = queue.length > BUSY ? Math.max(BEAT_BUSY, Math.min(BEAT_MAX, 4 * held)) : FRESH;
	held = 0;
	if (landed.size) beat = setTimeout(land, Math.max(20, last + wait - now));
	// The oldest go first past the budget (a Map keeps the order they were set in).
	for (const [k, v] of shown) {
		if (shownBytes <= SHOWN_BYTES) break;
		if (keys.includes(k)) continue;
		shown.delete(k);
		shownBytes -= v.length;
	}
}

/**
 * A picture of a, css points a side, of kind: its PNG, or null while
 * it's made (asked for once; the render that reads it draws again when
 * it lands). Meanwhile a still shows the same look in another state
 * where there is one (meanwhile); exact, nothing but the picture.
 */
export function picture(a: Avatar, css: number, kind: Kind, exact = false, dpr = DPR): Uint8Array | string | null {
	const key = keyOf(a, css, kind, dpr);
	// One that ships drawn: a file of the plugin's, which the window reads.
	const file = BUNDLED[key];
	if (file) return file;
	const u = shown.get(key);
	if (u) return u;
	// Made, and about to be shown with the others.
	if (landing.has(key)) return kind === "loop" || exact ? null : meanwhile(a, css, kind);
	if (!ui.untracked(() => queued.has(key))) {
		queued.add(key);
		// The latest asked first: what was just shown. Those asked for long ago and not made yet go.
		queue.splice(place(), 0, { key, a: { ...a }, css, kind, dpr });
		for (const old of queue.splice(QUEUE_MAX)) queued.delete(old.key);
		void pump();
	}
	if (kind === "loop" || exact) return null;
	return meanwhile(a, css, kind);
}

/** As long as a picture made in the call that wants it may wait for its material (pictureNow): under the time a plugin's call may take. */
const BAKE_NOW = 2500;

/**
 * Whether a's still would be made in a moment (pictureNow): it's there,
 * or its body's layer is (what it wears, or its face, changed: not its
 * body). A click's handler then makes it before the draw its change sets
 * off, which shows it; one that takes longer is made after that draw,
 * which shows the choice made first.
 */
export function quick(a: Avatar, css: number, kind: Exclude<Kind, "loop">, dpr = DPR): boolean {
	const key = keyOf(a, css, kind, dpr);
	if (BUNDLED[key] || landing.has(key) || ui.untracked(() => shown.has(key))) return true;
	if (!drawing.ready || css * dpr < LAYER_MIN || !baked.has(tierKey(a, css * dpr))) return false;
	return layers.has(layerKey(a, config(a, dpr, kind === "worried"), kind, cellOf(css, dpr)));
}

/**
 * Makes a's still in the call, its material too where that isn't made
 * yet (a new body's form, its fur), and shows it: for the one picture a
 * surface is about (a studio's stage), which then never waits its turn
 * behind others. Kept on disk too, unless it's of a look passed through
 * (unkept: a colour being dragged). Reports whether the picture is there.
 */
export function pictureNow(a: Avatar, css: number, kind: Exclude<Kind, "loop">, o: { dpr?: number; unkept?: boolean } = {}): boolean {
	const dpr = o.dpr ?? DPR;
	const key = keyOf(a, css, kind, dpr);
	if (BUNDLED[key] || ui.untracked(() => shown.has(key))) return true;
	if (!drawing.ready) return false;
	if (landing.has(key)) {
		land();
		return true;
	}
	const until = Date.now() + BAKE_NOW;
	let png: Uint8Array | null = null;
	for (let tries = 0; tries < 4 && !png; tries++) {
		while (!ready(a, css * dpr)) {
			if (Date.now() >= until) return false;
			bakeNow(until - Date.now());
		}
		try {
			png = stillNow(a, css, kind, dpr);
		} catch (err) {
			if (!(err instanceof NotBaked)) {
				console.error(`Bots: drawing ${key}: ${err instanceof Error ? err.message : err}`);
				return false;
			}
			// Its material wasn't all there after all: made, and drawn again.
			baked.delete(tierKey(a, css * dpr));
		}
	}
	if (!png) return false;
	const i = queue.findIndex((j) => j.key === key);
	if (i >= 0) queue.splice(i, 1);
	queued.delete(key);
	keep(key, png, true);
	if (!o.unkept) save(key, png);
	return true;
}

/** Keeps a's body drawn for stills of css points (its layer), where its material is made and it isn't kept yet: what's then changed on it is drawn in a moment (quick). */
export function warmBody(a: Avatar, css: number, kind: Exclude<Kind, "loop">, dpr = DPR) {
	if (!drawing.ready || css * dpr < LAYER_MIN || !baked.has(tierKey(a, css * dpr))) return;
	const cfg = config(a, dpr, kind === "worried");
	if (layerOf(layerKey(a, cfg, kind, cellOf(css, dpr)), cfg)) return;
	try {
		stillNow(a, css, kind, dpr);
	} catch {
		// Its material went meanwhile: it's made with its next picture.
	}
}

/**
 * A's still as a surface's one picture shows it (a studio's stage): its
 * bytes, or while it's fresh a data: URL of them, which a window shows
 * without fetching it (the others wait out the fetch behind what they
 * showed), with the bytes beside it for the window to fetch meanwhile
 * (warm). Null where it isn't made: it's never asked for here, which
 * pictureNow does.
 */
export function staged(a: Avatar, css: number, kind: Exclude<Kind, "loop">, dpr = DPR): { src: Uint8Array | string; warm?: Uint8Array } | null {
	const key = keyOf(a, css, kind, dpr);
	const file = BUNDLED[key];
	if (file) return { src: file };
	const png = shown.get(key);
	if (!png) return null;
	if (!fresh.has(key)) return { src: png };
	let url = inlined.get(key);
	if (!url) {
		// Only while it's fresh: the picture by reference takes its place once the window has that, or every draw of the surface would carry it.
		if (inlined.size >= 4) inlined.delete(inlined.keys().next().value!);
		inlined.set(key, (url = "data:image/png;base64," + base64(png)));
	}
	return { src: url, warm: png };
}
const inlined = new Map<string, string>();

/** What shows while a's still is made: the same look in another state (one that just stopped working, say); null where there's none. */
export function meanwhile(a: Avatar, css: number, kind: Exclude<Kind, "loop">): Uint8Array | null {
	return (["default", "worried", "working", "sleeping"] as const).filter((k) => k !== kind).map((k) => shown.get(keyOf(a, css, k))).find(Boolean) ?? null;
}

/** Whether a's picture was made a moment ago: the window is still fetching it (fresh). */
export const isFresh = (a: Avatar, css: number, kind: Kind) => fresh.has(keyOf(a, css, kind));

/** The device pixels a job's frames are drawn at: what its material is baked for. */
const deviceOf = (job: Job) => job.css * (job.kind === "loop" ? loopDpr(job.css) : job.dpr);

/** How many pictures wait to be made: none once all asked for are drawn. */
export const waiting = () => queue.length;

/** At most this many waiting to be made: the oldest asked for go past it. */
const QUEUE_MAX = 200;
/** At most this many bytes of pictures kept on disk: the oldest used go past it. */
const KEPT_BYTES = 48 << 20;

/** Only the newest this many ask for a bake: a page of bots asking for every type's fur at once would hold back the one just made for minutes. */
const BAKING = 6;

/** The next to do, of those looked for on disk already: one whose material is baked (the newest few ask for theirs), stills before loops; null to wait for a bake. */
function next(): Job | null {
	const asking = queue.slice(0, BAKING);
	for (const kind of ["still", "loop"]) for (const job of queue) if ((kind === "loop") === (job.kind === "loop") && (asking.includes(job) ? ready(job.a, deviceOf(job)) : baked.has(tierKey(job.a, deviceOf(job))))) return job;
	return null;
}

/** Whether a still waits that next would give: a loop being drawn gives way to it. Only such a one: a loop that gave way to one still waiting for its bake would give way forever. */
const urgent = () => queue.some((j) => j.kind !== "loop" && (!j.checked || baked.has(tierKey(j.a, deviceOf(j)))));

/** Thrown by a loop that gave way: it's drawn again after. */
class GaveWay extends Error {}

async function pump() {
	if (pumping || !drawing.ready) return;
	pumping = true;
	try {
		while (queue.length) {
			// Those just asked for, looked for on disk first, all in one question.
			const asked = queue.filter((j) => !j.checked);
			if (asked.length) {
				await fromDisk(asked);
				continue;
			}
			if (Date.now() < quietUntil) {
				await new Promise((r) => setTimeout(r, 20));
				continue;
			}
			const job = next();
			if (!job) {
				// Every one waits for a bake: bot-avatars bakes on its idle time, between these waits.
				await new Promise((r) => setTimeout(r, 15));
				continue;
			}
			try {
				await make(job);
				done(job);
			} catch (err) {
				if (err instanceof GaveWay) {
					// Back behind what was waiting.
				} else if (err instanceof NotBaked) {
					// Its material wasn't all there after all: it waits for it, and is drawn again.
					baked.delete(tierKey(job.a, deviceOf(job)));
				} else {
					console.error(`Bots: drawing ${job.key}: ${err instanceof Error ? err.message : err}`);
					done(job);
				}
			}
			const from = Date.now();
			await tick();
			held = Math.max(held, Date.now() - from);
		}
	} finally {
		pumping = false;
	}
}

function done(job: Job) {
	const i = queue.indexOf(job);
	if (i >= 0) queue.splice(i, 1);
	queued.delete(job.key);
}

/**
 * The pictures of jobs that were made before, from the database: shown
 * without being drawn. All of them in one question: a studio asks for
 * seventy at once, and a question each was seventy round trips before
 * the first was drawn.
 */
async function fromDisk(jobs: Job[]) {
	for (const j of jobs) j.checked = true;
	const d = await database().catch(() => null);
	if (!d) return;
	const found: string[] = [];
	// Under the 500 rows a question answers, and SQLite's count of ?s.
	for (let i = 0; i < jobs.length; i += 200) {
		const some = jobs.slice(i, i + 200);
		const rows = await d.all(`SELECT key, png FROM pictures WHERE key IN (${some.map(() => "?").join(",")})`, some.map((j) => j.key)).catch(() => []);
		for (const row of rows) {
			const job = some.find((j) => j.key === row.key);
			if (!job || typeof row.png !== "string") continue;
			keep(job.key, unbase64(row.png));
			done(job);
			found.push(job.key);
		}
	}
	if (found.length) void d.exec(`UPDATE pictures SET used = ? WHERE key IN (${found.map(() => "?").join(",")})`, [Date.now(), ...found]).catch(() => {});
}

async function make(job: Job) {
	const png = job.kind === "loop" ? await drawLoop(job.a, job.css) : stillNow(job.a, job.css, job.kind, job.dpr);
	keep(job.key, png);
	save(job.key, png);
}

// Kept on disk after it's shown, one write after another, never waited for
// by the next picture's drawing; what's past the budget goes every so many
// writes, not at each (it reads every row's size).
let saving: Promise<unknown> = Promise.resolve();
let saves = 0;
function save(key: string, png: Uint8Array) {
	saving = saving.then(async () => {
		const d = await database().catch(() => null);
		if (!d) return;
		const text = base64(png);
		await d.exec("INSERT OR REPLACE INTO pictures (key, png, used, size) VALUES (?, ?, ?, ?)", [key, text, Date.now(), text.length]).catch(() => {});
		if (++saves % 32 === 1) await d.exec("DELETE FROM pictures WHERE key IN (SELECT key FROM (SELECT key, SUM(size) OVER (ORDER BY used DESC) AS total FROM pictures) WHERE total > ?)", [KEPT_BYTES]).catch(() => {});
	});
}

/**
 * Stills of many, css points a side, in one picture: rows of cols cells,
 * each a still's size (cellOf), in its state where it comes with one,
 * on a ground where given. The shapes' tiles ship as one (bundled.ts' SHAPES, by
 * tools/pictures.ts): fifty-eight tiles are then one picture to the
 * window, which keeps only so many. And tools/review.ts draws every body
 * in every outfit with it, to look over.
 */
export async function drawSheet(list: (Avatar | [Avatar, Exclude<Kind, "loop">])[], css: number, cols: number, o: { ground?: string; dpr?: number } = {}): Promise<Uint8Array | null> {
	if (!(await loadDrawing())) return null;
	const dpr = o.dpr ?? DPR;
	const cell = cellOf(css, dpr);
	const sheet = new OffscreenCanvas(cell * cols, cell * Math.ceil(list.length / cols));
	try {
		const sg = sheet.getContext("2d")!;
		if (o.ground) {
			sg.fillStyle = o.ground;
			sg.fillRect(0, 0, sheet.width, sheet.height);
		}
		for (const [i, item] of list.entries()) {
			const [a, kind] = Array.isArray(item) ? item : [item, "default" as const];
			sg.drawImage(await stillOf(a, css, kind, dpr), (i % cols) * cell, Math.floor(i / cols) * cell);
		}
		return sheet.png();
	} finally {
		sheet.close();
	}
}

/**
 * A studio's choices' tiles (choices.ts) in one picture, at dpr: rows of
 * cols cells of cell points, each a tile's middle. A plain one's avatar
 * stands in the middle of its cell; a close-up's is drawn zoom times its
 * tile's side and placed as its face fills the tile, cut to the tile.
 */
export async function drawTiles(list: { look: Avatar; size: number; zoom?: boolean }[], o: { cell: number; cols: number; inTile: (size: number) => number; zoom: number; dpr?: number }): Promise<Uint8Array | null> {
	if (!(await loadDrawing())) return null;
	const dpr = o.dpr ?? DPR;
	const side = Math.round(o.cell * dpr);
	const sheet = new OffscreenCanvas(side * o.cols, side * Math.ceil(list.length / o.cols));
	try {
		const sg = sheet.getContext("2d")!;
		for (const [i, t] of list.entries()) {
			const css = t.zoom ? Math.round(t.size * o.zoom) : o.inTile(t.size);
			const c = await stillOf(t.look, css, "default", dpr);
			// Its avatar's box in its tile (a close-up's a little high: its face in the middle), and the frame round that box.
			const box = t.zoom ? [(t.size - css) / 2, (t.size - css) / 2 - css * 0.06] : [(t.size - css) / 2, (t.size - css) / 2];
			const over = (Math.round(css * OVERSCAN) - css) / 2;
			const [x0, y0] = [(i % o.cols) * side, Math.floor(i / o.cols) * side];
			const inset = ((o.cell - t.size) / 2) * dpr;
			sg.save();
			sg.beginPath();
			sg.rect(x0 + inset, y0 + inset, t.size * dpr, t.size * dpr);
			sg.clip();
			sg.drawImage(c, Math.round(x0 + inset + (box[0]! - over) * dpr), Math.round(y0 + inset + (box[1]! - over) * dpr));
			sg.restore();
		}
		return sheet.png();
	} finally {
		sheet.close();
	}
}

/** A still of a drawn on the stills' canvas for its size, once its material is all there: the canvas, to be read before the next is drawn. */
async function stillOf(a: Avatar, css: number, kind: Exclude<Kind, "loop">, dpr = DPR): Promise<OffscreenCanvas> {
	for (;;) {
		await baking(a, css * dpr);
		// Taken anew after each wait: another picture may have been drawn meanwhile.
		const c = stillCanvas(cellOf(css, dpr));
		takeMissed();
		frame(c.getContext("2d")!, css, still(kind), config(a, dpr, kind === "worried"));
		if (!takeMissed()) return c;
		baked.delete(tierKey(a, css * dpr));
	}
}

/** A still of a as a PNG's bytes, made now (waiting for its fur), on a circle of tile's colour when given: Ember's avatar, a mention's mark. */
export async function pictureBytes(a: Avatar, px: number, tile?: string): Promise<Uint8Array | null> {
	if (!(await loadDrawing())) return null;
	// Small enough to draw at one device pixel a pixel: the character in the middle two thirds.
	const css = Math.round(px / OVERSCAN / DPR) || 1;
	const cell = cellOf(css);
	const c = new OffscreenCanvas(cell, cell);
	try {
		const g = c.getContext("2d")!;
		// Drawn again until its material is all there.
		do {
			await baking(a, css * DPR);
			takeMissed();
			frame(g, css, still("default"), config(a));
		} while (takeMissed() && (baked.delete(tierKey(a, css * DPR)), true));
		if (tile) {
			g.setTransform(1, 0, 0, 1, 0, 0);
			g.globalCompositeOperation = "destination-over";
			g.fillStyle = tile;
			g.beginPath();
			g.arc(cell / 2, cell / 2, cell / 2, 0, Math.PI * 2);
			g.fill();
		}
		return c.png();
	} finally {
		dropCoat(c);
		c.close();
	}
}

const silhouettes = new Map<string, string>();
/**
 * A's outline in its colour, softly lit, with its eyes: an SVG's data: URL,
 * drawn at once, which a picture still being made shows in its place.
 */
export function silhouette(a: Avatar): string {
	const key = `${a.type}|${a.ears}|${a.topper}|${a.color}`;
	let u = silhouettes.get(key);
	if (u) return u;
	const p = presetOf(a.type);
	const hex = colour(a).hex;
	const parts = [presetOf(a.type).path ? "" : ((SHAPE_PARTS as { [k: string]: string | undefined })[a.type] ?? ""), ...topperOf(a.topper, headOf(a))].filter(Boolean);
	const ink = pickColour(a.eyes, INKS) ?? autoInk(hex);
	const eye = (s: number) => `<ellipse cx="${(p.faceX + s * 12.5 * p.faceScale).toFixed(1)}" cy="${(p.faceY + (a.face === "mouth" ? -3.5 : 1) * p.faceScale).toFixed(1)}" rx="${(3.2 * p.faceScale).toFixed(1)}" ry="${(4.4 * p.faceScale).toFixed(1)}" fill="${ink}"/>`;
	// The overscan box bot-avatars draws in: the body's 100 units in the middle, a tenth low (its RISE).
	const pad = (100 * (OVERSCAN - 1)) / 2;
	const fit = fitOf(a);
	const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${-pad} ${-pad} ${100 * OVERSCAN} ${100 * OVERSCAN}"><defs><radialGradient id="g" cx="0.38" cy="0.32" r="0.75"><stop offset="0" stop-color="#ffffff" stop-opacity="0.35"/><stop offset="1" stop-color="#000000" stop-opacity="0.18"/></radialGradient></defs><g transform="translate(${fit.dx.toFixed(2)} ${(100 * 0.1 + fit.dy).toFixed(2)}) scale(${fit.k.toFixed(4)})">${parts.map((d) => `<path d="${d}" fill="${hex}"/>`).join("")}<path d="${bodyOf(a).d}" fill="${hex}"/><path d="${bodyOf(a).d}" fill="url(#g)"/>${eye(-1)}${eye(1)}</g></svg>`;
	u = "data:image/svg+xml;utf8," + encodeURIComponent(svg);
	if (silhouettes.size > 200) silhouettes.delete(silhouettes.keys().next().value!);
	silhouettes.set(key, u);
	return u;
}

/**
 * The avatar as a one-colour mark, for a place that draws a mark as a mask
 * in a tint (Flux's comment agents): its body's outline, its eyes cut out;
 * the tint its colour, lighter in a dark theme.
 */
export function mark(a: Avatar): { svg: string; tint: { light: string; dark: string } } {
	const p = presetOf(a.type);
	const parts = presetOf(a.type).path ? "" : ((SHAPE_PARTS as { [k: string]: string | undefined })[a.type] ?? "");
	const ey = p.faceY + (a.face === "mouth" ? -3.5 : 1) * p.faceScale - 1.1 * p.faceScale;
	const eye = (s: number) => `<ellipse cx="${(p.faceX + s * 12.5 * p.faceScale).toFixed(1)}" cy="${ey.toFixed(1)}" rx="${(5.6 * p.faceScale).toFixed(1)}" ry="${(7.6 * p.faceScale).toFixed(1)}" fill="#000"/>`;
	const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-4 -4 108 108"><mask id="f" maskUnits="userSpaceOnUse" x="-4" y="-4" width="108" height="108"><rect x="-4" y="-4" width="108" height="108" fill="#fff"/>${eye(-1)}${eye(1)}</mask><g mask="url(#f)" fill="#000"><path d="${bodyOf(a).d}"/>${parts ? `<path d="${parts}"/>` : ""}${topperOf(a.topper, headOf(a)).map((d) => `<path d="${d}"/>`).join("")}</g></svg>`;
	const base = colour(a).hex;
	const lum = (h: string) => {
		const n = parseInt(h.slice(1), 16);
		const l = (v: number) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
		return 0.2126 * l((n >> 16) & 255) + 0.7152 * l((n >> 8) & 255) + 0.0722 * l(n & 255);
	};
	const mixHex = (h: string, to: number, t: number) => "#" + [16, 8, 0].map((s) => Math.round(((parseInt(h.slice(1), 16) >> s) & 255) * (1 - t) + to * t).toString(16).padStart(2, "0")).join("");
	return { svg, tint: { light: lum(base) > 0.5 ? mixHex(base, 0, 0.3) : base, dark: lum(base) < 0.08 ? mixHex(base, 255, 0.7) : mixHex(base, 255, 0.2) } };
}

/** Base64 as bytes: the host's own decoding where it has it, a hundred times this loop's speed. */
function unbase64(s: string): Uint8Array {
	const native = (Uint8Array as unknown as { fromBase64?: (s: string) => Uint8Array }).fromBase64;
	if (native) return native(s);
	const bin = atob(s);
	const b = new Uint8Array(bin.length);
	for (let i = 0; i < bin.length; i++) b[i] = bin.charCodeAt(i);
	return b;
}

const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
/** Bytes as base64: the host's own encoding where it has it (a stage's picture took 60 ms of this loop, at every click). */
export function base64(b: Uint8Array): string {
	const native = (b as { toBase64?: () => string }).toBase64;
	if (native) return native.call(b);
	const out: string[] = [];
	for (let i = 0; i < b.length; i += 3) {
		const n = (b[i]! << 16) | ((b[i + 1] ?? 0) << 8) | (b[i + 2] ?? 0);
		out.push(B64[(n >> 18) & 63]! + B64[(n >> 12) & 63]! + (i + 1 < b.length ? B64[(n >> 6) & 63]! : "=") + (i + 2 < b.length ? B64[n & 63]! : "="));
	}
	return out.join("");
}
