// How Bots draws an avatar: bot-avatars' own renderer (vendor/bot-avatars)
// on the plugin's canvas (canvas.ts, over canvas.wasm), set up as its
// BotAvatar component sets it up, into stills as PNGs. Pure drawing: it
// reaches nothing of the plugin's but canvas.wasm, so it runs in the
// drawing workers (drawer.ts), and in Node for the tools (tools/).
import { wasm } from "swarm";
import { COLORS, colour, INKS, luminance, mix, pickColour, presetOf, type Avatar, type Fur } from "./avatar";
import { featuresOf } from "./features";
import { boundsOf, circle, ears as earsOf, markingOf, onPatch, STOCK_HATS, topper as topperOf, type Head, type Patch } from "./shapes";
import { alphaOf, cull, film, order, raster, deflate, furPack, inflate, furUnpack, missStack, reaches, bakeFur, buildForm, edgeLift, grain, installCanvas, matcap, miss, OffscreenCanvas, Path2D, rays, relief, rim, shadeTexels, softMask, spans, type CanvasRenderingContext2D as Ctx } from "./canvas";
import { coatContext, dropCoat, layCoat, type Coat, type Front } from "./coat";
import { moreWear } from "./wearmore";
import { autoInk, richer, shade } from "./vendor/bot-avatars/color";
import { draw, LIGHT_DEFAULTS, OVERSCAN, RISE } from "./vendor/bot-avatars/draw";
import { restPose, Sim } from "./vendor/bot-avatars/engine";
import { bakeNow, bakesPending, hurry, rasterize, setNative, stockLights, surfaceAt, takeMissed, warmPlastic, type Form, type FurLights, type FurStyle } from "./vendor/bot-avatars/plastic";
import { SHAPE_PARTS, SHAPE_PATHS } from "./vendor/bot-avatars/shapes";
import { setWearNative } from "./vendor/bot-avatars/wear";
import { setMeshNative } from "./vendor/bot-avatars/mesh";

export { OVERSCAN };

/** What a picture is of: a still in a state (worried: it needs the user). */
export type Kind = "default" | "worried" | "sleeping" | "working";

/** Device pixels to a point, unless said: a display of two. */
export const DPR = 2;

/** Drawing's version, in each picture's key: a new renderer draws them again. */
export const VERSION = "ba0.2.3-c10";

/** What changes a picture of a. */
const lookKey = (a: Avatar) => [a.type, a.color, a.tone, a.material, a.material === "fabric" ? a.fur : "", a.marking === "none" ? "" : `${a.marking}:${a.mark}`, a.ears, a.topper, a.face, a.eyes, a.nose, a.cheeks, a.brows, a.lashes ? 1 : 0, a.mouth, a.hat, a.glasses, a.headphones ? 1 : 0, a.neck, a.accent].join("|");
/** A picture's key: its look, its state and its size; and the pixels to a point it's drawn at, where that isn't DPR. */
export const keyOf = (a: Avatar, css: number, kind: Kind, dpr = DPR) => `${VERSION}|${lookKey(a)}|${kind}|${css}${dpr === DPR ? "" : `@${dpr}`}`;

/** The hop: three of 0.68 s round (the third shimmies), sampled this many times. */
const HOP_MS = 2040;
const HOP_SAMPLES = 51;

/** canvas.wasm's memory, in bytes: what this engine's drawing takes of the plugin's WebAssembly budget. */
// ---- Piles baked once ----
// A pile (forty milliseconds of a new body's picture) is of its outline,
// its size, its light and its fur's style alone: one baked anywhere is
// packed (a third of a megabyte), kept, and handed on (render.ts) to every
// drawing worker, and to the database, so another worker, or the same one
// started anew, or Bots started again, unpacks it in a few milliseconds.

/** Bumped with any change to what fur.rs bakes, or form.rs builds: the piles and forms kept before are let go. */
export const PILE_VERSION = 4;
/** The most packed piles a worker keeps, the least lately used let go first. */
const PILES_KEPT = 16 << 20;
const piles = new Map<string, Uint8Array>();
let pileBytes = 0;
/** Packed here since render.ts last took them. */
const madeHere: [string, Uint8Array][] = [];
/** Made here and not packed yet: packed as they're taken (takePiles), after the picture they were made for is sent, not before it. */
const toPack: (() => void)[] = [];

/** A form kept (packed, below), by the renderer's key. */
function formKept(id: string): Form | null {
	const key = formKey(id);
	const b = key ? piles.get(key) : undefined;
	if (!key || !b) return null;
	piles.delete(key);
	piles.set(key, b);
	const raw = inflate(b);
	if (!raw) return null;
	const n = Math.round(Math.sqrt((raw.length - 4) / 13));
	if (13 * n * n + 4 !== raw.length) return null;
	const nn = n * n;
	const cut = (from: number, to: number) => raw.slice(from, to).buffer;
	return { N: n, i00: new Uint16Array(cut(0, 2 * nn)), wx: new Uint8Array(cut(2 * nn, 3 * nn)), wy: new Uint8Array(cut(3 * nn, 4 * nn)), ao: new Uint8Array(cut(4 * nn, 5 * nn)), sd: new Float32Array(cut(5 * nn, 9 * nn)), h: new Float32Array(cut(9 * nn, 13 * nn)), top: new Float32Array(cut(13 * nn, 13 * nn + 4))[0]! } as never;
}

/** A form just built, packed (its fields' bytes, deflated: a tenth of a megabyte) to be kept and handed on as piles are. */
function formMade(id: string, f: Form) {
	const key = formKey(id);
	if (key) toPack.push(() => packForm(key, f));
}
function packForm(key: string, f: Form) {
	const nn = f.N * f.N;
	const raw = new Uint8Array(13 * nn + 4);
	raw.set(new Uint8Array(f.i00.buffer, f.i00.byteOffset, 2 * nn), 0);
	raw.set(f.wx.subarray(0, nn), 2 * nn);
	raw.set(f.wy.subarray(0, nn), 3 * nn);
	raw.set(f.ao.subarray(0, nn), 4 * nn);
	raw.set(new Uint8Array(f.sd.buffer, f.sd.byteOffset, 4 * nn), 5 * nn);
	raw.set(new Uint8Array(f.h.buffer, f.h.byteOffset, 4 * nn), 9 * nn);
	raw.set(new Uint8Array(new Float32Array([(f as { top?: number }).top ?? 0]).buffer), 13 * nn);
	const b = deflate(raw);
	addPiles([[key, b]]);
	madeHere.push([key, b]);
}

/** A form's key in the store: F, then the renderer's (its outline's key, size and depth). */
function formKey(id: string): string | null {
	const outline = id.slice(0, id.indexOf("|"));
	return /^p\d+$/.test(outline) ? null : `${PILE_VERSION}|F|${id}`;
}

/** A pile's key, the renderer's and its form's size, where it's the same pile in any worker: not an outline the renderer numbered itself (another worker numbers it otherwise). */
function pileKey(id: string, n: number): string | null {
	const outline = id.slice(0, id.indexOf("|"));
	return /^p\d+$/.test(outline) ? null : `${PILE_VERSION}|${id}|${n}`;
}

/** Piles packed elsewhere, kept here. */
export function addPiles(list: [string, Uint8Array][]) {
	for (const [k, b] of list) {
		const had = piles.get(k);
		if (had) pileBytes -= had.length;
		piles.delete(k);
		piles.set(k, b);
		pileBytes += b.length;
	}
	for (const [k, b] of piles) {
		if (pileBytes <= PILES_KEPT) break;
		piles.delete(k);
		pileBytes -= b.length;
	}
}

/** Whether there are piles or forms made here to pack (takePiles). */
export const piling = () => toPack.length > 0;

/** The piles and forms made here since last asked, packed now. A drawing worker packs them after it's sent the picture they were made for, and before it draws the next: until then the pile's surfaces are the renderer's, kept for that body. */
export function takePiles(): [string, Uint8Array][] {
	for (const pack of toPack.splice(0)) pack();
	return madeHere.splice(0);
}

/** The prefixes of a's piles' keys: its body's and its parts' (render.ts hands a drawer a body's piles before it draws one). */
export function pilePrefixes(a: Avatar, dpr = DPR): string[] {
	const cfg = config(a, dpr);
	return [`${PILE_VERSION}|${cfg.typeKey}|`, `${PILE_VERSION}|${cfg.partsKey}:parts`, `${PILE_VERSION}|F|${cfg.typeKey}|`, `${PILE_VERSION}|F|${cfg.partsKey}:parts`];
}

function pileOf(form: { N: number; sd: Float32Array; h: Float32Array }, R: number, lx: number, ly: number, style: FurStyle, lights: FurLights, id: string) {
	const key = pileKey(id, form.N);
	const kept = key ? piles.get(key) : undefined;
	if (key && kept) {
		piles.delete(key);
		piles.set(key, kept);
		const f = furUnpack(kept, R);
		if (f) return f;
	}
	const f = bakeFur(form.N, form.sd, form.h, R, lx, ly, style, lights);
	if (key)
		toPack.push(() => {
			const b = furPack(f);
			if (b) {
				addPiles([[key, b]]);
				madeHere.push([key, b]);
			}
		});
	return f;
}

let mod_: { memory: { size: number } | null } | null = null;
export const wasmMemory = () => mod_?.memory?.size ?? 0;
let loading: Promise<boolean> | null = null;
/** Loads canvas.wasm and gives the renderer its canvas, once: rejected with why it couldn't be. */
export function loadDrawing(): Promise<boolean> {
	loading ??= wasm
		.load("canvas.wasm")
		.then((m) => {
			mod_ = m as never;
			installCanvas(m as never);
			// bot-avatars' heaviest work done in canvas.wasm rather than QuickJS: the plush pile (some fifty milliseconds on a few threads, not five seconds), the matcaps (made again every frame a body turns), a body's form (half a second, the first time a body is drawn), its relief, rim and coverage (a few dozen milliseconds more), its soft mask and its texels' shading (at each change of its colour). The same pixels as the library's own: tools/nativecheck.ts holds them alike.
			setNative({
				fur: (form, R, lx, ly, style, lights, id) => pileOf(form, R, lx, ly, style, lights, id) as never,
				matcap,
				form: buildForm,
				soft: (form, R) => softMask(form.N, form.sd, R) as never,
				shade: shadeTexels,
				lift: (form) => edgeLift(form.N, form.ao, form.sd),
				rays: (texels, form, c0) => rays(texels, form.sd, form.N, c0[0], c0[1]),
				miss: (canvas, form) => miss(canvas as never, form.sd, form.N),
				relief,
				rim,
				reaches,
				cull,
				formKept,
				formMade,
				missStack: (path, form, rel, K, m, u, inv, dxs, dys) => missStack(path as never, form, rel, K, m, u, inv, dxs, dys),
				cover: (canvas) => alphaOf(canvas as never),
				order,
				raster: (path, N, m) => raster(path as never, N, m),
				film: (dst, src, pre, preAlpha, color, over, postAlpha) => film(dst as never, src as never, pre, preAlpha, color, over, postAlpha),
			});
			// And the measures of an outline a hat sits on, and felt's grain: the first hat a drawer draws took a dozen milliseconds of them.
			setWearNative({ spans, grain });
			// And their surfaces painted, a hat's dozens of strips in one call.
			setMeshNative({ paint: (ctx, layers, px) => (ctx as unknown as Ctx).paintLayers(layers as never, px) });
			// What's left of its bakes (the forms) in slices of 20 ms one after another, not 6 ms in 24: a page's idle time, which a plugin hasn't.
			hurry(true);
			return true;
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
	// Each row's first and last filled, and the first filled down its middle third, read natively (canvas.wasm's spans: twelve thousand reads of QuickJS's a type).
	const sp = cov ? spans(cov, N, Math.floor(N / 3), Math.ceil((2 * N) / 3) - 1) : null;
	const row = (y: number) => {
		if (sp) return [sp[2 + 2 * y]!, sp[3 + 2 * y]!] as const;
		let l = -1, r = -1;
		for (let x = 0; x < N; x++) if (at(x, y)) ((l = l < 0 ? x : l), (r = x));
		return [l, r] as const;
	};
	// Its top: the first row in its middle third that's filled.
	let top = 0;
	if (sp) top = sp[0]! < N ? sp[0]! : 0;
	else for (let y = 0; y < N && !top; y++) for (let x = Math.floor(N / 3); x < (2 * N) / 3; x++) if (at(x, y)) ((top = y), (x = N));
	const below = Math.min(N - 1, top + Math.round((12 * N) / SPAN));
	const [l, r] = row(below);
	const mid = Math.round((((unit(top) + 50) / 2 + 50 / 2) * N) / SPAN);
	const [ml, mr] = row(Math.min(N - 1, mid));
	// Its crown: the first row filled down its middle (where a topper stands), below the ears' tips when they're near it.
	let crown = top;
	const cs = cov ? spans(cov, N, N / 2 - 1, N / 2) : null;
	if (cs) crown = cs[0]! < N ? Math.max(cs[0]!, top) : top;
	else for (let y = top; y < N; y++) if (at(N / 2 - 1, y) || at(N / 2, y)) ((crown = y), (y = N));
	// Its bottom: the last row filled, where a belly ends.
	let bottom = N - 1;
	while (bottom > top && row(bottom)[0] < 0) bottom--;
	// Where its ears stand: twelve below its top on a round head, lower on one that comes to a point (a drop, a star), where it's first near half as wide as it gets: ears on a tip are a growth, not ears.
	let widest = 0;
	for (let y = top; y <= bottom; y++) {
		const [rl, rr] = row(y);
		widest = Math.max(widest, rr - rl);
	}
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
	// Each row's first and last filled, read natively (canvas.wasm's spans).
	const sp = cov ? spans(cov, N, 0, N - 1) : null;
	const row = (y: number) => {
		if (sp) return [sp[2 + 2 * y]!, sp[3 + 2 * y]!] as const;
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
				// The first row filled over l…r, read natively where it can be.
				const above = spans(all, N, l, r);
				if (above) t = Math.min(above[0]!, top);
				else while (t < top && !filled(t)) t++;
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
type Config = ReturnType<typeof config>;

/** Draws a frame of cfg on g; reports whether its body was its material's cushion (what a kept body is laid with). */
function frame(g: Ctx, css: number, pose: unknown, cfg: Config): boolean {
	const paint = (g: Ctx, cfg: { dpr: number }): boolean => {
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
const LAYERS = 4;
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

/**
 * A still of a, drawn in the call, its material made first where it isn't
 * (a body's form, its fur): what a drawing worker does with each picture
 * asked of it, which nothing else waits on. Null where it can't be drawn.
 */
export function stillBaked(a: Avatar, css: number, kind: Kind, dpr = DPR): Uint8Array | null {
	// Its material is made in a second or less: one that never comes (a bake that failed) isn't waited for past a call's time.
	const until = Date.now() + 3000;
	for (let tries = 0; tries < 4; tries++) {
		while (!ready(a, css * dpr)) {
			if (Date.now() > until) throw new Error("its material wasn't made");
			bakeNow(until - Date.now());
		}
		try {
			return stillNow(a, css, kind, dpr);
		} catch (err) {
			if (!(err instanceof NotBaked)) throw err;
			// Its material wasn't all there after all: made, and drawn again.
			baked.delete(tierKey(a, css * dpr));
		}
	}
	return null;
}

/** Whether a's still would be drawn in a moment where it's drawn: its material is made, and its body is kept (only what it wears or its face differs from one drawn before). */
export function quickHere(a: Avatar, css: number, kind: Kind, dpr = DPR): boolean {
	if (css * dpr < LAYER_MIN || !baked.has(tierKey(a, css * dpr))) return false;
	return layers.has(layerKey(a, config(a, dpr, kind === "worried"), kind, cellOf(css, dpr)));
}

/** Keeps a's body drawn for stills of css points (its layer), where its material is made and it isn't kept yet: what's then changed on it is drawn in a moment. */
export function warmBody(a: Avatar, css: number, kind: Kind, dpr = DPR) {
	if (css * dpr < LAYER_MIN || !baked.has(tierKey(a, css * dpr))) return;
	const cfg = config(a, dpr, kind === "worried");
	if (layerOf(layerKey(a, cfg, kind, cellOf(css, dpr)), cfg)) return;
	try {
		stillNow(a, css, kind, dpr);
	} catch {
		// Its material went meanwhile: it's made with its next picture.
	}
}

// The stills' canvases, one a size, kept: bot-avatars keeps what it made
// for a body on a canvas (its light, its lit texture, its slices) by the
// canvas, and draws the next picture of that body there from them, as it
// does an animation's next frame. A canvas a picture made all of it again
// for each. The last few sizes: a studio's tiles are of four.
const stills = new Map<number, OffscreenCanvas>();
const STILLS = 4;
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
 * The hop, as bot-avatars' rig moves a body at work: where it is, how it
 * squashes, and how it turns, at HOP_SAMPLES moments of a round of three
 * hops, the round's first moment again last. Its turn is a shimmy, never
 * far (26 degrees at most), where bot-avatars spins a whole turn on every
 * third hop: from its side an inflated body is a slab. Taken once.
 */
interface HopPose {
	x: number;
	y: number;
	sx: number;
	sy: number;
	roll: number;
	yaw: number;
}
let hops: HopPose[] | null = null;
function hopPoses(): HopPose[] {
	if (hops) return hops;
	const sim = new Sim(0.5, "working") as unknown as { update(dt: number): void; pose: HopPose; hopCount: number; hopPhase: number };
	// Settled into hopping, from the start of a round of three.
	let last = 0;
	for (let t = 0; t < 6; t += 1 / 60) {
		sim.update(1 / 60);
		if (t > 1.5 && sim.hopCount % 3 === 0 && sim.hopPhase < last) break;
		last = sim.hopPhase;
	}
	const out: HopPose[] = [];
	const dt = HOP_MS / 1000 / (HOP_SAMPLES - 1);
	for (let i = 0; i < HOP_SAMPLES - 1; i++) {
		const p = sim.pose;
		out.push({ x: p.x, y: p.y, sx: p.sx, sy: p.sy, roll: p.roll, yaw: 0.45 * Math.sin(p.yaw) });
		for (let k = 0; k < 4; k++) sim.update(dt / 4);
	}
	// The head's own wandering (x, roll) runs on its own clock: taken out, as it doesn't come round with the hops.
	const mean = (f: (p: HopPose) => number) => out.reduce((s, p) => s + f(p), 0) / out.length;
	const [mx, mr] = [mean((p) => p.x), mean((p) => p.roll)];
	for (const p of out) (p.x -= mx), (p.roll -= mr);
	out.push(out[0]!);
	return (hops = out);
}

/**
 * A still of css points hopping, as its picture's box's animation: the
 * still moved as the rig moves a body at work (hopPoses), from phase of
 * its way round (a row of bots doesn't hop in step). Its box's
 * transformOrigin is the body's foot (HOP_ORIGIN), which the rig squashes
 * it about. A turn shows as the body narrowing: the still is of it facing
 * the viewer.
 */
export const HOP_ORIGIN = `50% ${Math.round((0.5 + (RISE + 0.5) / OVERSCAN) * 100)}%`;
const hopAnims = new Map<string, unknown>();
export function hopMotion(css: number, phase = 0) {
	const key = `${css}/${phase.toFixed(3)}`;
	let anim = hopAnims.get(key);
	if (!anim) {
		const poses = hopPoses(), n = poses.length - 1, k = css / 100;
		const keyframes: { [at: string]: { transform: string } } = {};
		for (let i = 0; i <= n; i++) {
			const p = poses[(i + Math.round(phase * n)) % n]!;
			const f = (v: number) => v.toFixed(3);
			keyframes[`${((i / n) * 100).toFixed(3)}%`] = { transform: `translate(${f(p.x * k)}px, ${f(p.y * k)}px) rotate(${f((p.roll * 180) / Math.PI)}deg) scale(${f(p.sx * Math.cos(p.yaw))}, ${f(p.sy)})` };
		}
		anim = { keyframes, duration: HOP_MS, iterationCount: "infinite", easing: "linear" };
		hopAnims.set(key, anim);
		if (hopAnims.size > 200) hopAnims.delete(hopAnims.keys().next().value!);
	}
	return anim;
}

/**
 * Stills of many, css points a side, in one picture: rows of cols cells,
 * each a still's size (cellOf), in its state where it comes with one,
 * on a ground where given. The shapes' tiles ship as one (bundled.ts' SHAPES, by
 * tools/pictures.ts): fifty-eight tiles are then one picture to the
 * window, which keeps only so many. And tools/review.ts draws every body
 * in every outfit with it, to look over.
 */
export async function drawSheet(list: (Avatar | [Avatar, Kind])[], css: number, cols: number, o: { ground?: string; dpr?: number } = {}): Promise<Uint8Array | null> {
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
async function stillOf(a: Avatar, css: number, kind: Kind, dpr = DPR): Promise<OffscreenCanvas> {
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

