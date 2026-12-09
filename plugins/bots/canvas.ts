// The web's 2D canvas for the plugin's QuickJS, which has none: an
// OffscreenCanvas, its "2d" context, Path2D and ImageData, as much of them
// as the avatars' renderer (vendor/bot-avatars) draws with. The pixels are
// canvas.wasm's (canvas/, tiny-skia); this keeps a context's state (its
// transform, alpha, composite operation, styles, line, clip, saved and
// restored) and sends each drawing to it with what it needs.

/** What swarm.wasm.load gives, as much of it as this uses. */
export interface Module {
	exports: { [name: string]: ((...a: number[]) => unknown) | undefined };
	memory: { read(ptr: number, n: number): Uint8Array; write(ptr: number, bytes: ArrayBufferView | ArrayBuffer): number } | null;
}

let W: Module | null = null;
const raw = (name: string, ...a: number[]) => W!.exports[name]!(...a) as number;
/** A call of canvas.wasm's: the fills queued sent first, so all it does is in the order the script asked it. */
const x = (name: string, ...a: number[]) => {
	if (queuedN && !flushing) flush();
	return raw(name, ...a);
};

// ---- Draws queued ----
// The fills and images drawn since canvas.wasm was last called otherwise
// go to it in one call (fill_batch), which finds what the fills cover on
// its threads at once, then composes each run of them on one surface band
// by band, every draw over a band while it's in cache, rather than each
// over the whole surface, a call and a pass each. Sent before any other
// call of canvas.wasm's, and before what it's given.
let queued: number[] = [];
let queuedN = 0;
let flushing = false;
function flush() {
	flushing = true;
	try {
		const n = queuedN;
		const f = new Float64Array(queued);
		queued = [];
		queuedN = 0;
		input(new Uint8Array(f.buffer));
		raw("fill_batch", n);
	} finally {
		flushing = false;
	}
}
function queueFill(dst: number, n: number, rule: number, m: number[], alpha: number, blend: number, clip: number, quality: number, s: StyleValue, path?: number[]) {
	queued.push(0, dst, n, rule, ...m, alpha, blend, clip, quality);
	if (typeof s === "string") queued.push(0, ...rgba(s));
	else if (s instanceof CanvasGradient) {
		queued.push(s.kind === "linear" ? 1 : 2, ...s.args, s.stops.length);
		for (const [o, c] of s.stops) queued.push(o, ...c);
	} else queued.push(3, s.surface.id, s.repeat ? 1 : 0, ...s.m);
	// A path of its own: its floats after it.
	if (path) for (let i = 0; i < path.length; i++) queued.push(path[i]!);
	queuedN++;
}
/** An image queued, as drawImage draws it. */
function queueImage(dst: number, src: number, sx: number, sy: number, sw: number, sh: number, dx: number, dy: number, dw: number, dh: number, m: number[], alpha: number, blend: number, clip: number, quality: number) {
	queued.push(1, dst, src, sx, sy, sw, sh, dx, dy, dw, dh, ...m, alpha, blend, clip, quality);
	queuedN++;
}

function input(bytes: Uint8Array | Float32Array) {
	if (queuedN && !flushing) flush();
	const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	const ptr = x("buf", u8.byteLength) >>> 0;
	W!.memory!.write(ptr, u8);
}

// ---- Paths ----

type M6 = [number, number, number, number, number, number];
const ID: M6 = [1, 0, 0, 1, 0, 0];
const mul = (m: M6, n: M6): M6 => [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3], m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]];

/** A path's commands, as canvas.wasm reads them: 0 move, 1 line, 2 quadratic, 3 cubic, 4 close. */
class Ops {
	a: number[] = [];
	/** The current point, and the subpath's start: arcs and closes need them. */
	cx = NaN;
	cy = NaN;
	sx = NaN;
	sy = NaN;
	move(px: number, py: number) {
		this.a.push(0, px, py);
		this.cx = this.sx = px;
		this.cy = this.sy = py;
	}
	line(px: number, py: number) {
		if (Number.isNaN(this.cx)) return this.move(px, py);
		this.a.push(1, px, py);
		this.cx = px;
		this.cy = py;
	}
	quad(a: number, b: number, px: number, py: number) {
		if (Number.isNaN(this.cx)) this.move(a, b);
		this.a.push(2, a, b, px, py);
		this.cx = px;
		this.cy = py;
	}
	cubic(a: number, b: number, c: number, d: number, px: number, py: number) {
		if (Number.isNaN(this.cx)) this.move(a, b);
		this.a.push(3, a, b, c, d, px, py);
		this.cx = px;
		this.cy = py;
	}
	close() {
		if (Number.isNaN(this.cx)) return;
		this.a.push(4);
		this.cx = this.sx;
		this.cy = this.sy;
	}
	/** An elliptical arc about (cx, cy), turned by rot, from a0 to a1, as a canvas has it. */
	arc(cx: number, cy: number, rx: number, ry: number, rot: number, a0: number, a1: number, ccw: boolean) {
		const TAU = 2 * Math.PI;
		let sweep: number;
		if (!ccw) sweep = a1 - a0 >= TAU ? TAU : (((a1 - a0) % TAU) + TAU) % TAU;
		else sweep = a0 - a1 >= TAU ? -TAU : -((((a0 - a1) % TAU) + TAU) % TAU);
		const cr = Math.cos(rot), sr = Math.sin(rot);
		const at = (t: number): [number, number] => {
			const ex = rx * Math.cos(t), ey = ry * Math.sin(t);
			return [cx + ex * cr - ey * sr, cy + ex * sr + ey * cr];
		};
		const d = (t: number): [number, number] => {
			const ex = -rx * Math.sin(t), ey = ry * Math.cos(t);
			return [ex * cr - ey * sr, ex * sr + ey * cr];
		};
		const [x0, y0] = at(a0);
		if (Number.isNaN(this.cx)) this.move(x0, y0);
		else this.line(x0, y0);
		const n = Math.max(1, Math.ceil(Math.abs(sweep) / (Math.PI / 2) - 1e-9));
		const step = sweep / n, k = (4 / 3) * Math.tan(step / 4);
		let t = a0;
		for (let i = 0; i < n; i++) {
			const t1 = t + step;
			const [px, py] = at(t), [qx, qy] = at(t1), [dx0, dy0] = d(t), [dx1, dy1] = d(t1);
			this.cubic(px + k * dx0, py + k * dy0, qx - k * dx1, qy - k * dy1, qx, qy);
			t = t1;
		}
	}
	rect(px: number, py: number, w: number, h: number) {
		this.move(px, py);
		this.line(px + w, py);
		this.line(px + w, py + h);
		this.line(px, py + h);
		this.close();
	}
	/** Another path's commands, through matrix m. */
	add(o: Ops, m: M6) {
		const a = o.a;
		const T = (i: number) => [m[0] * a[i]! + m[2] * a[i + 1]! + m[4], m[1] * a[i]! + m[3] * a[i + 1]! + m[5]] as const;
		for (let i = 0; i < a.length; ) {
			const op = a[i]!;
			if (op === 0) (this.move(...T(i + 1)), (i += 3));
			else if (op === 1) (this.line(...T(i + 1)), (i += 3));
			else if (op === 2) (this.quad(...T(i + 1), ...T(i + 3)), (i += 5));
			else if (op === 3) (this.cubic(...T(i + 1), ...T(i + 3), ...T(i + 5)), (i += 7));
			else (this.close(), (i += 1));
		}
	}
	/** Sent as the input: its length in floats. */
	send(extra: number[] = []): number {
		const f = new Float32Array(this.a.length + extra.length);
		f.set(this.a);
		f.set(extra, this.a.length);
		input(f);
		return this.a.length;
	}
	/** A Path2D's, kept in canvas.wasm as it's first drawn, and drawn by its id after (-id - 1): a body's outline is filled a hundred times a picture, and each time its floats were made and parsed again. Made again once it's changed. */
	kept = -1;
	keptAt = 0;
	ref(extra: number[] = []): number {
		if (this.kept >= 0 && this.keptAt === this.a.length) {
			if (extra.length) input(new Float32Array(extra));
			return -this.kept - 1;
		}
		if (this.kept >= 0) (x("path_drop", this.kept), paths.unregister(this));
		this.send();
		this.kept = x("path_new", this.a.length);
		this.keptAt = this.a.length;
		if (this.kept < 0) return this.send(extra);
		paths.register(this, this.kept, this);
		if (extra.length) input(new Float32Array(extra));
		return -this.kept - 1;
	}
}
/** A kept path let go with the Path2D that had it. */
const paths: { register(o: object, id: number, token: object): void; unregister(token: object): void } =
	typeof FinalizationRegistry === "function" ? new FinalizationRegistry<number>((id) => W && x("path_drop", id)) : { register() {}, unregister() {} };

/** SVG path data's commands added to ops. */
function svgPath(o: Ops, d: string) {
	const toks = d.match(/[a-zA-Z]|[-+]?(?:\d*\.\d+|\d+\.?)(?:[eE][-+]?\d+)?/g) ?? [];
	let i = 0, cmd = "";
	let lx = 0, ly = 0; // the last control point, for S and T
	let px = 0, py = 0;
	const num = () => Number(toks[i++]);
	const isNum = () => i < toks.length && !/^[a-zA-Z]$/.test(toks[i]!);
	while (i < toks.length) {
		if (!isNum()) cmd = toks[i++]!;
		const rel = cmd === cmd.toLowerCase();
		const ox = rel ? px : 0, oy = rel ? py : 0;
		switch (cmd.toUpperCase()) {
			case "M": {
				px = ox + num();
				py = oy + num();
				o.move(px, py);
				lx = px;
				ly = py;
				cmd = rel ? "l" : "L";
				break;
			}
			case "L":
				px = ox + num();
				py = oy + num();
				o.line(px, py);
				lx = px;
				ly = py;
				break;
			case "H":
				px = ox + num();
				o.line(px, py);
				lx = px;
				ly = py;
				break;
			case "V":
				py = oy + num();
				o.line(px, py);
				lx = px;
				ly = py;
				break;
			case "C": {
				const a = ox + num(), b = oy + num(), c = ox + num(), e = oy + num();
				px = ox + num();
				py = oy + num();
				o.cubic(a, b, c, e, px, py);
				lx = c;
				ly = e;
				break;
			}
			case "S": {
				const a = 2 * px - lx, b = 2 * py - ly, c = ox + num(), e = oy + num();
				px = ox + num();
				py = oy + num();
				o.cubic(a, b, c, e, px, py);
				lx = c;
				ly = e;
				break;
			}
			case "Q": {
				const a = ox + num(), b = oy + num();
				px = ox + num();
				py = oy + num();
				o.quad(a, b, px, py);
				lx = a;
				ly = b;
				break;
			}
			case "T": {
				const a = 2 * px - lx, b = 2 * py - ly;
				px = ox + num();
				py = oy + num();
				o.quad(a, b, px, py);
				lx = a;
				ly = b;
				break;
			}
			case "A": {
				let rx = Math.abs(num()), ry = Math.abs(num());
				const phi = (num() * Math.PI) / 180, large = num() !== 0, sweep = num() !== 0;
				const x2 = ox + num(), y2 = oy + num();
				if (rx === 0 || ry === 0) o.line(x2, y2);
				else {
					// The endpoint form to the centre's (SVG's implementation notes, F.6.5).
					const c = Math.cos(phi), s = Math.sin(phi);
					const dx = (px - x2) / 2, dy = (py - y2) / 2;
					const x1p = c * dx + s * dy, y1p = -s * dx + c * dy;
					const lam = (x1p * x1p) / (rx * rx) + (y1p * y1p) / (ry * ry);
					if (lam > 1) ((rx *= Math.sqrt(lam)), (ry *= Math.sqrt(lam)));
					const num2 = rx * rx * ry * ry - rx * rx * y1p * y1p - ry * ry * x1p * x1p;
					const k = (large === sweep ? -1 : 1) * Math.sqrt(Math.max(0, num2 / (rx * rx * y1p * y1p + ry * ry * x1p * x1p)));
					const cxp = (k * rx * y1p) / ry, cyp = (-k * ry * x1p) / rx;
					const cx = c * cxp - s * cyp + (px + x2) / 2, cy = s * cxp + c * cyp + (py + y2) / 2;
					const ang = (ux: number, uy: number, vx: number, vy: number) => Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy);
					const t1 = ang(1, 0, (x1p - cxp) / rx, (y1p - cyp) / ry);
					let dt = ang((x1p - cxp) / rx, (y1p - cyp) / ry, (-x1p - cxp) / rx, (-y1p - cyp) / ry);
					if (!sweep && dt > 0) dt -= 2 * Math.PI;
					if (sweep && dt < 0) dt += 2 * Math.PI;
					o.arc(cx, cy, rx, ry, phi, t1, t1 + dt, dt < 0);
				}
				px = x2;
				py = y2;
				lx = px;
				ly = py;
				break;
			}
			case "Z":
				o.close();
				px = o.cx;
				py = o.cy;
				lx = px;
				ly = py;
				break;
			default:
				i++;
		}
	}
}

export class Path2D {
	ops = new Ops();
	constructor(d?: string | Path2D) {
		if (typeof d === "string") svgPath(this.ops, d);
		else if (d instanceof Path2D) this.ops.add(d.ops, ID);
	}
	addPath(p: Path2D, m?: { a?: number; b?: number; c?: number; d?: number; e?: number; f?: number }) {
		this.ops.add(p.ops, m ? [m.a ?? 1, m.b ?? 0, m.c ?? 0, m.d ?? 1, m.e ?? 0, m.f ?? 0] : ID);
	}
	moveTo(a: number, b: number) {
		this.ops.move(a, b);
	}
	lineTo(a: number, b: number) {
		this.ops.line(a, b);
	}
	quadraticCurveTo(a: number, b: number, c: number, d: number) {
		this.ops.quad(a, b, c, d);
	}
	bezierCurveTo(a: number, b: number, c: number, d: number, e: number, f: number) {
		this.ops.cubic(a, b, c, d, e, f);
	}
	arc(cx: number, cy: number, r: number, a0: number, a1: number, ccw = false) {
		this.ops.arc(cx, cy, r, r, 0, a0, a1, ccw);
	}
	ellipse(cx: number, cy: number, rx: number, ry: number, rot: number, a0: number, a1: number, ccw = false) {
		this.ops.arc(cx, cy, rx, ry, rot, a0, a1, ccw);
	}
	rect(a: number, b: number, w: number, h: number) {
		this.ops.rect(a, b, w, h);
	}
	closePath() {
		this.ops.close();
	}
}

// ---- Styles ----

type RGBA = [number, number, number, number];
const NAMED: { [k: string]: string } = { white: "#fff", black: "#000", transparent: "#0000", red: "#f00", none: "#0000" };
const colours = new Map<string, RGBA>();
/** A CSS colour as straight RGBA from 0 to 1: #rgb(a), #rrggbb(aa), rgb(a)(…), or a few names. */
function rgba(s: string): RGBA {
	let c = colours.get(s);
	if (c) return c;
	const t = (NAMED[s.trim().toLowerCase()] ?? s).trim();
	c = [0, 0, 0, 1];
	if (t[0] === "#") {
		const h = t.slice(1);
		const v = h.length <= 4 ? [...h].map((ch) => parseInt(ch + ch, 16)) : (h.match(/../g) ?? []).map((p) => parseInt(p, 16));
		c = [(v[0] ?? 0) / 255, (v[1] ?? 0) / 255, (v[2] ?? 0) / 255, v.length > 3 ? v[3]! / 255 : 1];
	} else if (/^hsla?\(/i.test(t)) {
		const p = t.slice(t.indexOf("(") + 1, t.lastIndexOf(")")).split(/[\s,/]+/).filter(Boolean);
		const h = ((parseFloat(p[0] ?? "0") % 360) + 360) % 360, sat = parseFloat(p[1] ?? "0") / 100, l = parseFloat(p[2] ?? "0") / 100;
		const k = (n: number) => (n + h / 30) % 12, a = sat * Math.min(l, 1 - l);
		const f = (n: number) => l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1));
		c = [f(0), f(8), f(4), p[3] === undefined ? 1 : p[3].endsWith("%") ? parseFloat(p[3]) / 100 : parseFloat(p[3])];
	} else {
		const m = /rgba?\(([^)]*)\)/i.exec(t);
		if (m) {
			const p = m[1]!.split(/[\s,/]+/).filter(Boolean);
			const ch = (v: string) => (v.endsWith("%") ? (parseFloat(v) / 100) * 255 : parseFloat(v)) / 255;
			c = [ch(p[0] ?? "0"), ch(p[1] ?? "0"), ch(p[2] ?? "0"), p[3] === undefined ? 1 : p[3].endsWith("%") ? parseFloat(p[3]) / 100 : parseFloat(p[3])];
		}
	}
	if (colours.size > 2048) colours.clear();
	colours.set(s, c);
	return c;
}

class CanvasGradient {
	stops: [number, RGBA][] = [];
	constructor(
		readonly kind: "linear" | "radial",
		readonly args: number[],
	) {}
	/** Bots' renderer gives a stop's channels (0 to 1) where it has them, rather than a string made to be parsed again here (plastic.ts' sliceGradient, a few dozen stops at each change of colour). */
	readonly channels = true;
	addColorStop(offset: number, color: string | RGBA) {
		this.stops.push([offset, typeof color === "string" ? rgba(color) : color]);
		this.stops.sort((p, q) => p[0] - q[0]);
	}
}

class CanvasPattern {
	m: M6 = [...ID];
	constructor(
		readonly surface: OffscreenCanvas,
		readonly repeat: boolean,
	) {}
	setTransform(t?: { a?: number; b?: number; c?: number; d?: number; e?: number; f?: number }) {
		this.m = t ? [t.a ?? 1, t.b ?? 0, t.c ?? 0, t.d ?? 1, t.e ?? 0, t.f ?? 0] : [...ID];
	}
}

/** A 2D DOMMatrix, as much of one as the renderer makes. */
export class DOMMatrix {
	a = 1;
	b = 0;
	c = 0;
	d = 1;
	e = 0;
	f = 0;
	constructor(init?: number[]) {
		if (init && init.length >= 6) [this.a, this.b, this.c, this.d, this.e, this.f] = init as M6;
	}
	private of(m: M6) {
		return new DOMMatrix(m);
	}
	private get m(): M6 {
		return [this.a, this.b, this.c, this.d, this.e, this.f];
	}
	multiply(o: { a: number; b: number; c: number; d: number; e: number; f: number }) {
		return this.of(mul(this.m, [o.a, o.b, o.c, o.d, o.e, o.f]));
	}
	translate(tx = 0, ty = 0) {
		return this.of(mul(this.m, [1, 0, 0, 1, tx, ty]));
	}
	scale(sx = 1, sy = sx) {
		return this.of(mul(this.m, [sx, 0, 0, sy, 0, 0]));
	}
	rotate(deg = 0) {
		const t = (deg * Math.PI) / 180, c = Math.cos(t), s = Math.sin(t);
		return this.of(mul(this.m, [c, s, -s, c, 0, 0]));
	}
	inverse() {
		const [a, b, c, d, e, f] = this.m, det = a * d - b * c;
		return this.of([d / det, -b / det, -c / det, a / det, (c * f - d * e) / det, (b * e - a * f) / det]);
	}
	get is2D() {
		return true;
	}
}

type StyleValue = string | CanvasGradient | CanvasPattern;

/** Sends a style as canvas.wasm's paint. */
function paint(s: StyleValue) {
	if (typeof s === "string") {
		const c = rgba(s);
		x("solid", c[0], c[1], c[2], c[3]);
	} else if (s instanceof CanvasGradient) {
		const f = new Float32Array(s.stops.length * 5);
		s.stops.forEach(([o, c], i) => f.set([o, ...c], i * 5));
		input(f);
		if (s.kind === "linear") x("linear", ...s.args, s.stops.length);
		else x("radial", ...s.args, s.stops.length);
	} else x("pattern", s.surface.id, s.repeat ? 1 : 0, ...s.m);
}

const BLENDS: { [k: string]: number } = { "source-over": 0, "source-in": 1, "source-out": 2, "source-atop": 3, "destination-over": 4, "destination-in": 5, "destination-out": 6, "destination-atop": 7, lighter: 8, copy: 9, xor: 10, multiply: 11, screen: 12, overlay: 13, darken: 14, lighten: 15 };

// ---- Images ----

export class ImageData {
	readonly width: number;
	readonly height: number;
	readonly data: Uint8ClampedArray;
	readonly colorSpace = "srgb";
	constructor(a: number | Uint8ClampedArray, b: number, c?: number) {
		if (typeof a === "number") {
			this.width = a;
			this.height = b;
			this.data = new Uint8ClampedArray(a * b * 4);
		} else {
			this.data = a;
			this.width = b;
			this.height = c ?? a.length / 4 / b;
		}
	}
}

// ---- The context ----

interface State {
	m: M6;
	alpha: number;
	blend: string;
	fill: StyleValue;
	stroke: StyleValue;
	lineWidth: number;
	lineCap: string;
	lineJoin: string;
	miterLimit: number;
	dash: number[];
	dashOffset: number;
	smoothing: boolean;
	quality: string;
	clip: number;
}

const fresh = (): State => ({ m: [...ID], alpha: 1, blend: "source-over", fill: "#000", stroke: "#000", lineWidth: 1, lineCap: "butt", lineJoin: "miter", miterLimit: 10, dash: [], dashOffset: 0, smoothing: true, quality: "low", clip: -1 });

/** How many states hold each clip: one none holds is let go. */
const clipRefs = new Map<number, number>();
const hold = (id: number) => id >= 0 && clipRefs.set(id, (clipRefs.get(id) ?? 0) + 1);
const release = (id: number) => {
	if (id < 0) return;
	const n = (clipRefs.get(id) ?? 1) - 1;
	if (n > 0) clipRefs.set(id, n);
	else (clipRefs.delete(id), x("unclip", id));
};

export class CanvasRenderingContext2D {
	s: State = fresh();
	stack: State[] = [];
	path = new Ops();
	constructor(readonly canvas: OffscreenCanvas) {}

	/** Back to a new context's state, as a canvas resized is. */
	reset() {
		for (const st of this.stack) release(st.clip);
		release(this.s.clip);
		this.stack = [];
		this.s = fresh();
		this.path = new Ops();
	}

	save() {
		this.stack.push({ ...this.s, m: [...this.s.m] as M6, dash: [...this.s.dash] });
		hold(this.s.clip);
	}
	restore() {
		const st = this.stack.pop();
		if (!st) return;
		release(this.s.clip);
		this.s = st;
	}

	get globalAlpha() {
		return this.s.alpha;
	}
	set globalAlpha(v: number) {
		if (v >= 0 && v <= 1) this.s.alpha = v;
	}
	get globalCompositeOperation() {
		return this.s.blend;
	}
	set globalCompositeOperation(v: string) {
		if (v in BLENDS) this.s.blend = v;
	}
	get fillStyle(): StyleValue {
		return this.s.fill;
	}
	set fillStyle(v: StyleValue) {
		this.s.fill = v;
	}
	get strokeStyle(): StyleValue {
		return this.s.stroke;
	}
	set strokeStyle(v: StyleValue) {
		this.s.stroke = v;
	}
	get lineWidth() {
		return this.s.lineWidth;
	}
	set lineWidth(v: number) {
		if (v > 0 && Number.isFinite(v)) this.s.lineWidth = v;
	}
	get lineCap() {
		return this.s.lineCap;
	}
	set lineCap(v: string) {
		this.s.lineCap = v;
	}
	get lineJoin() {
		return this.s.lineJoin;
	}
	set lineJoin(v: string) {
		this.s.lineJoin = v;
	}
	get miterLimit() {
		return this.s.miterLimit;
	}
	set miterLimit(v: number) {
		this.s.miterLimit = v;
	}
	get lineDashOffset() {
		return this.s.dashOffset;
	}
	set lineDashOffset(v: number) {
		this.s.dashOffset = v;
	}
	setLineDash(d: number[]) {
		this.s.dash = d.length % 2 ? [...d, ...d] : [...d];
	}
	getLineDash() {
		return [...this.s.dash];
	}
	get imageSmoothingEnabled() {
		return this.s.smoothing;
	}
	set imageSmoothingEnabled(v: boolean) {
		this.s.smoothing = v;
	}
	get imageSmoothingQuality() {
		return this.s.quality;
	}
	set imageSmoothingQuality(v: string) {
		this.s.quality = v;
	}
	// What the renderer may set and this doesn't draw.
	filter = "none";
	shadowBlur = 0;
	shadowColor = "transparent";
	shadowOffsetX = 0;
	shadowOffsetY = 0;
	font = "10px sans-serif";

	setTransform(a?: number | { a?: number; b?: number; c?: number; d?: number; e?: number; f?: number }, b?: number, c?: number, d?: number, e?: number, f?: number) {
		if (a === undefined) this.s.m = [...ID];
		else if (typeof a === "object") this.s.m = [a.a ?? 1, a.b ?? 0, a.c ?? 0, a.d ?? 1, a.e ?? 0, a.f ?? 0];
		else this.s.m = [a, b!, c!, d!, e!, f!];
	}
	resetTransform() {
		this.s.m = [...ID];
	}
	getTransform() {
		return new DOMMatrix(this.s.m);
	}
	transform(a: number, b: number, c: number, d: number, e: number, f: number) {
		this.s.m = mul(this.s.m, [a, b, c, d, e, f]);
	}
	translate(tx: number, ty: number) {
		this.s.m = mul(this.s.m, [1, 0, 0, 1, tx, ty]);
	}
	scale(sx: number, sy: number) {
		this.s.m = mul(this.s.m, [sx, 0, 0, sy, 0, 0]);
	}
	rotate(t: number) {
		const c = Math.cos(t), s = Math.sin(t);
		this.s.m = mul(this.s.m, [c, s, -s, c, 0, 0]);
	}

	// The current path, in the space it's filled in.
	beginPath() {
		this.path = new Ops();
	}
	moveTo(a: number, b: number) {
		this.path.move(a, b);
	}
	lineTo(a: number, b: number) {
		this.path.line(a, b);
	}
	quadraticCurveTo(a: number, b: number, c: number, d: number) {
		this.path.quad(a, b, c, d);
	}
	bezierCurveTo(a: number, b: number, c: number, d: number, e: number, f: number) {
		this.path.cubic(a, b, c, d, e, f);
	}
	arc(cx: number, cy: number, r: number, a0: number, a1: number, ccw = false) {
		this.path.arc(cx, cy, r, r, 0, a0, a1, ccw);
	}
	ellipse(cx: number, cy: number, rx: number, ry: number, rot: number, a0: number, a1: number, ccw = false) {
		this.path.arc(cx, cy, rx, ry, rot, a0, a1, ccw);
	}
	rect(a: number, b: number, w: number, h: number) {
		this.path.rect(a, b, w, h);
	}
	closePath() {
		this.path.close();
	}

	/** bot-avatars' paintLayers in canvas.wasm (canvas/src/paint.rs): the layers' numbers sent, their strips filled here as the library fills them; the corners painted, or null where it isn't done there. */
	paintLayers(layers: { parts: { nu: number; nv: number; closed: boolean; x: Float64Array; y: Float64Array; n: Float64Array | null; f: Float64Array; cd: Float64Array }[]; shade: unknown; cull?: boolean; flat?: boolean; bias?: number; keep?: unknown }[], px: number): [number, number][] | null {
		let size = 2;
		for (const l of layers) {
			size += 7 + (l.shade as { mat: number[] }).mat.length;
			for (const p of l.parts) size += 4 + 2 * p.x.length + (p.n ? p.n.length : 0) + p.f.length + p.cd.length;
		}
		const v = new Float64Array(size);
		let at = 0;
		const put = (...a: number[]) => {
			for (const n of a) v[at++] = n;
		};
		const all = (a: Float64Array) => {
			v.set(a, at);
			at += a.length;
		};
		put(px, layers.length);
		for (const l of layers) {
			const mat = (l.shade as { mat: number[] }).mat;
			put(mat[0]!, mat.length - 1, ...mat.slice(1));
			put(l.cull !== false ? 1 : 0, l.flat ? 1 : 0, l.bias ?? 0, l.keep ? (l.keep as { side: number }).side : 0, l.parts.length);
			for (const p of l.parts) {
				put(p.nu, p.nv, p.closed ? 1 : 0, p.n ? 1 : 0);
				all(p.x);
				all(p.y);
				if (p.n) all(p.n);
				all(p.f);
				all(p.cd);
			}
		}
		input(new Uint8Array(v.buffer));
		const len = x("paint_layers", this.canvas.id, ...this.s.m, this.s.alpha, BLENDS[this.s.blend] ?? 0, this.s.clip, this.quality());
		if (len < 0) return null;
		const c = new Float64Array(W!.memory!.read(x("out") >>> 0, len).slice().buffer);
		const out: [number, number][] = [];
		for (let i = 0; i < c.length; i += 2) out.push([c[i]!, c[i + 1]!]);
		return out;
	}
	private quality() {
		return !this.s.smoothing ? 0 : this.s.quality === "low" ? 1 : 2;
	}
	/** Bots' renderer's slices (plastic.ts): kept path p filled once for each item in turn, as setTransform(t), transform(s), a fillStyle of gradients[g] and fill(p) fill it, then, where dark is over 0.01, black at globalAlpha dark (left at 1 after): items t, s, g and dark, 14 numbers each. Queued straight, without each fill's calls and objects: a few dozen a picture. Leaves the last's transform. */
	fillSlices(p: Path2D, items: number[], gradients: CanvasGradient[]) {
		if (!p.ops.a.length) return;
		const id = p.ops.ref();
		const [alpha, blend, clip, quality, dst] = [this.s.alpha, BLENDS[this.s.blend] ?? 0, this.s.clip, this.quality(), this.canvas.id];
		let m = this.s.m, darkened = false;
		for (let i = 0; i + 14 <= items.length; i += 14) {
			m = mul([items[i]!, items[i + 1]!, items[i + 2]!, items[i + 3]!, items[i + 4]!, items[i + 5]!], [items[i + 6]!, items[i + 7]!, items[i + 8]!, items[i + 9]!, items[i + 10]!, items[i + 11]!]);
			const g = gradients[items[i + 12]!]!;
			queued.push(0, dst, id, 0, ...m, darkened ? 1 : alpha, blend, clip, quality, g.kind === "linear" ? 1 : 2, ...g.args, g.stops.length);
			for (const [o, c] of g.stops) queued.push(o, c[0], c[1], c[2], c[3]);
			queuedN++;
			const dark = items[i + 13]!;
			if (dark > 0.01) {
				queued.push(0, dst, id, 0, ...m, dark, blend, clip, quality, 0, 0, 0, 0, 1);
				queuedN++;
				darkened = true;
			}
		}
		this.s.m = m;
		if (darkened) this.s.alpha = 1;
	}
	private draw(ops: Ops, rule: string | undefined, style: StyleValue, kept = false) {
		if (!ops.a.length) return;
		if (kept) {
			// Queued (flush): a kept path's fill, in a run of them.
			const n = ops.ref();
			queueFill(this.canvas.id, n, rule === "evenodd" ? 1 : 0, this.s.m, this.s.alpha, BLENDS[this.s.blend] ?? 0, this.s.clip, this.quality(), style);
			return;
		}
		// Queued too, with its floats: a fill of its own path (a rectangle, a shape drawn once).
		queueFill(this.canvas.id, ops.a.length, rule === "evenodd" ? 1 : 0, this.s.m, this.s.alpha, BLENDS[this.s.blend] ?? 0, this.s.clip, this.quality(), style, ops.a);
	}
	fill(p?: Path2D | string, rule?: string) {
		if (p instanceof Path2D) this.draw(p.ops, rule, this.s.fill, true);
		else this.draw(this.path, p, this.s.fill);
	}
	stroke(p?: Path2D) {
		const ops = p instanceof Path2D ? p.ops : this.path;
		if (!ops.a.length) return;
		paint(this.s.stroke);
		const dash = this.s.dash.some((v) => v > 0) ? this.s.dash : [];
		const n = p instanceof Path2D ? ops.ref(dash) : ops.send(dash);
		x("stroke", this.canvas.id, n, this.s.lineWidth, this.s.lineCap === "round" ? 1 : this.s.lineCap === "square" ? 2 : 0, this.s.lineJoin === "round" ? 1 : this.s.lineJoin === "bevel" ? 2 : 0, this.s.miterLimit, dash.length, this.s.dashOffset, ...this.s.m, this.s.alpha, BLENDS[this.s.blend] ?? 0, this.s.clip);
	}
	clip(p?: Path2D | string, rule?: string) {
		const ops = p instanceof Path2D ? p.ops : this.path;
		const r = p instanceof Path2D ? rule : p;
		const n = p instanceof Path2D ? ops.ref() : ops.send();
		const id = x("clip", this.s.clip, this.canvas.width, this.canvas.height, n, r === "evenodd" ? 1 : 0, ...this.s.m);
		release(this.s.clip);
		this.s.clip = id;
		hold(id);
	}
	fillRect(a: number, b: number, w: number, h: number) {
		const o = new Ops();
		o.rect(a, b, w, h);
		this.draw(o, undefined, this.s.fill);
	}
	strokeRect(a: number, b: number, w: number, h: number) {
		const p = new Path2D();
		p.rect(a, b, w, h);
		this.stroke(p);
	}
	clearRect(a: number, b: number, w: number, h: number) {
		const o = new Ops();
		o.rect(a, b, w, h);
		queueFill(this.canvas.id, o.a.length, 0, this.s.m, 1, BLENDS["destination-out"]!, this.s.clip, 1, "#000", o.a);
	}

	createLinearGradient(x0: number, y0: number, x1: number, y1: number) {
		return new CanvasGradient("linear", [x0, y0, x1, y1]);
	}
	createRadialGradient(x0: number, y0: number, r0: number, x1: number, y1: number, r1: number) {
		return new CanvasGradient("radial", [x0, y0, r0, x1, y1, r1]);
	}
	createPattern(img: OffscreenCanvas, repetition: string | null) {
		return new CanvasPattern(img, repetition !== "no-repeat");
	}

	drawImage(img: OffscreenCanvas, ...a: number[]) {
		if (!img || !(img.id >= 0) || !img.width || !img.height) return;
		let sx = 0, sy = 0, sw = img.width, sh = img.height, dx: number, dy: number, dw = img.width, dh = img.height;
		if (a.length >= 8) [sx, sy, sw, sh, dx, dy, dw, dh] = a as [number, number, number, number, number, number, number, number];
		else if (a.length >= 4) [dx, dy, dw, dh] = a as [number, number, number, number];
		else [dx, dy] = a as [number, number];
		queueImage(this.canvas.id, img.id, sx, sy, sw, sh, dx!, dy!, dw, dh, this.s.m, this.s.alpha, BLENDS[this.s.blend] ?? 0, this.s.clip, this.quality());
	}

	createImageData(w: number | ImageData, h?: number) {
		return typeof w === "number" ? new ImageData(w, h!) : new ImageData(w.width, w.height);
	}
	getImageData(sx: number, sy: number, w: number, h: number) {
		const n = x("get", this.canvas.id, sx, sy, w, h);
		const bytes = W!.memory!.read(x("out") >>> 0, n);
		return new ImageData(new Uint8ClampedArray(bytes.buffer, bytes.byteOffset, bytes.byteLength), w, h);
	}
	putImageData(img: ImageData, dx: number, dy: number) {
		input(new Uint8Array(img.data.buffer, img.data.byteOffset, img.data.byteLength));
		x("put", this.canvas.id, dx, dy, img.width, img.height);
	}
}

export class OffscreenCanvas {
	id: number;
	private w: number;
	private h: number;
	private ctx: CanvasRenderingContext2D | null = null;
	constructor(w: number, h: number, id?: number) {
		this.w = Math.max(0, Math.floor(w));
		this.h = Math.max(0, Math.floor(h));
		this.id = id ?? x("surface", this.w, this.h);
		// Its own token, so that close() can take it back: else, collected after its id went to another canvas, it would free that one's.
		live.register(this, this.id, this);
	}
	get width() {
		return this.w;
	}
	set width(v: number) {
		this.w = Math.max(0, Math.floor(v));
		this.resized();
	}
	get height() {
		return this.h;
	}
	set height(v: number) {
		this.h = Math.max(0, Math.floor(v));
		this.resized();
	}
	private resized() {
		x("resize", this.id, this.w, this.h);
		this.ctx?.reset();
	}
	getContext(kind: string) {
		if (kind !== "2d") return null;
		return (this.ctx ??= new CanvasRenderingContext2D(this));
	}
	/** The canvas as a PNG's bytes. */
	png(): Uint8Array {
		const n = x("png", this.id);
		return W!.memory!.read(x("out") >>> 0, n);
	}
	/** Its pixels let go now, rather than when it's collected. */
	close() {
		if (this.id < 0) return;
		live.unregister(this);
		x("drop_surface", this.id);
		this.id = -1;
	}
}

/**
 * bot-avatars' plush pile, baked in canvas.wasm (canvas/src/fur.rs) rather
 * than by its furJob in QuickJS: the same pile in milliseconds rather than
 * seconds. For a form of n×n (its sd and h), at r pixels, its key at (lx,
 * ly), the style and the lights: its eight canvases.
 */
export function bakeFur(
	n: number,
	sd: Float32Array,
	h: Float32Array,
	r: number,
	lx: number,
	ly: number,
	style: { length: number; density: number; fuzz: number; clumps: number; curl: number; gravity: number },
	lights: { bx: number; by: number; front: number },
) {
	const all = new Float32Array(13 + 2 * n * n);
	all.set([n, r, lx, ly, style.length, style.density, style.fuzz, style.clumps, style.curl, style.gravity, lights.bx, lights.by, lights.front]);
	all.set(sd.subarray(0, n * n), 13);
	all.set(h.subarray(0, n * n), 13 + n * n);
	input(all);
	const len = x("bake_fur");
	const ids = new Int32Array(W!.memory!.read(x("out") >>> 0, len).slice().buffer);
	const rb = Math.round((r * 146) / 106);
	const c = (i: number, w: number) => new OffscreenCanvas(w, w, ids[i]);
	return { dark: c(0, rb), light: c(1, rb), glint: c(2, rb), back: c(3, rb), backSoft: c(4, rb), mask: c(5, r), haze: c(6, r), core: c(7, r) };
}

type Pile = { dark: OffscreenCanvas; light: OffscreenCanvas; glint: OffscreenCanvas; back: OffscreenCanvas; backSoft: OffscreenCanvas; mask: OffscreenCanvas; haze: OffscreenCanvas; core: OffscreenCanvas };
/** A baked pile packed small (canvas.wasm's fur_pack: its eight layers' alphas, deflated, all of it: each is black or white at its alpha), to keep, and to hand to another drawing worker. */
export function furPack(f: Pile): Uint8Array | null {
	input(new Uint8Array(new Int32Array([f.dark.id, f.light.id, f.glint.id, f.back.id, f.backSoft.id, f.mask.id, f.haze.id, f.core.id]).buffer));
	const len = x("fur_pack");
	return len < 0 ? null : W!.memory!.read(x("out") >>> 0, len).slice();
}

/** A pile furPack packed, unpacked into its canvases (as bakeFur gives them), r pixels its mask: in a few milliseconds where the bake takes forty. */
export function furUnpack(b: Uint8Array, r: number): Pile | null {
	input(b);
	const rb = Math.round((r * 146) / 106);
	if (x("fur_unpack", r, rb, b.length) !== 32) return null;
	const ids = new Int32Array(W!.memory!.read(x("out") >>> 0, 32).slice().buffer);
	const c = (i: number, w: number) => new OffscreenCanvas(w, w, ids[i]);
	return { dark: c(0, rb), light: c(1, rb), glint: c(2, rb), back: c(3, rb), backSoft: c(4, rb), mask: c(5, r), haze: c(6, r), core: c(7, r) };
}

/** A path's coverage of an n × n square under m, as a canvas filled white there leaves its alpha (plastic.ts' rasterize): read straight, without a canvas made, filled, read and let go, nor the drawings queued sent first (it reads none of them). */
export function raster(p: Path2D, n: number, m: number[]): Uint8Array | null {
	if (!p.ops.a.length) return new Uint8Array(n * n);
	const id = p.ops.ref();
	const len = raw("raster", id, n, m[0]!, m[1]!, m[2]!, m[3]!, m[4]!, m[5]!);
	return len !== n * n ? null : W!.memory!.read(raw("out") >>> 0, len).slice();
}

/** The places of a's numbers in their order, ties as they came (a stable sort): in canvas.wasm, where QuickJS's sort with a comparator took a millisecond for a few thousand. */
export function order(a: Float64Array): Uint32Array | null {
	if (!a.length) return new Uint32Array(0);
	input(new Uint8Array(a.buffer, a.byteOffset, a.byteLength));
	const n = x("order", a.length);
	if (n !== a.length * 4) return null;
	return new Uint32Array(W!.memory!.read(x("out") >>> 0, n).slice().buffer);
}

/** A pile's layer made a film in one pass of canvas.wasm's (plastic.ts' gapFilm, tipFilm, sheenFilm): src drawn by pre at preAlpha onto a clear surface, the colour filled over it by source-in, and that drawn over dst at postAlpha (over), else dst made that; the same pixels as those calls on a canvas, three passes over a pile's square each. False where it can't be. */
export function film(dst: OffscreenCanvas, src: OffscreenCanvas, pre: "copy" | "source-over", preAlpha: number, color: string, over: boolean, postAlpha: number): boolean {
	if (!(dst.id >= 0) || !(src.id >= 0)) return false;
	const [r, g, b, a] = rgba(color);
	return x("film", dst.id, src.id, BLENDS[pre]!, preAlpha, r, g, b, a, over ? 1 : 0, postAlpha) === 1;
}

/** At most n of canvas.wasm's threads helping this one from now: a picture the user waits on takes all seven, one made ahead few, leaving the plugin's others to the one waited on. */
export function setThreads(n: number) {
	if (W) x("threads", n);
}

/** Bytes deflated, and inflated again, in canvas.wasm. */
export function deflate(b: Uint8Array): Uint8Array {
	input(b);
	const len = x("deflate", b.length);
	return W!.memory!.read(x("out") >>> 0, len).slice();
}
export function inflate(b: Uint8Array): Uint8Array | null {
	input(b);
	const len = x("inflate", b.length);
	return len < 0 ? null : W!.memory!.read(x("out") >>> 0, len).slice();
}

type V3 = number[];
/** bot-avatars' matcap (buildMatcap, or buildFabricMatcap where fabric), made in canvas.wasm (canvas/src/matcap.rs) into out. */
export function matcap(fabric: boolean, out: Float32Array, c: V3, f: { [k in "L" | "V" | "H" | "U" | "W" | "A" | "B" | "D" | "K"]?: V3 }, p: { shadow: number; highlight: number; spread: number; rim: number; vivid?: number; front?: number; backSoft?: number; sheen?: number }): boolean {
	const z = [0, 0, 0];
	const v = [...c, ...(f.L ?? z), ...(f.V ?? z), ...(f.H ?? z), ...(f.U ?? z), ...(f.W ?? z), ...(f.A ?? z), ...(f.B ?? z), ...(f.D ?? z), ...(f.K ?? z), p.shadow, p.highlight, p.spread, p.rim, p.vivid ?? 0, p.front ?? NaN, p.backSoft ?? NaN, p.sheen ?? 0];
	input(new Uint8Array(new Float64Array(v).buffer));
	const n = x("matcap", fabric ? 1 : 0);
	const b = W!.memory!.read(x("out") >>> 0, n);
	out.set(new Float32Array(b.buffer, b.byteOffset, n >> 2));
	return true;
}

/** bot-avatars' form of an outline (buildForm), made in canvas.wasm (canvas/src/form.rs) from its coverage, n × n: half a second of QuickJS in a few milliseconds. */
export function buildForm(cov: Uint8Array | Uint8ClampedArray, n: number, halfDepth: number) {
	const nn = n * n;
	input(new Uint8Array(cov.buffer, cov.byteOffset, nn));
	const len = x("build_form", n, halfDepth);
	if (len !== 13 * nn + 4) return null;
	const b = W!.memory!.read(x("out") >>> 0, len);
	// Each in a buffer of its own, as the library makes them.
	const cut = (from: number, to: number) => b.slice(from, to).buffer;
	// And its highest point, which surfaceAt took a pass over every texel of QuickJS's to find.
	return { N: n, i00: new Uint16Array(cut(0, 2 * nn)), wx: new Uint8Array(cut(2 * nn, 3 * nn)), wy: new Uint8Array(cut(3 * nn, 4 * nn)), ao: new Uint8Array(cut(4 * nn, 5 * nn)), sd: new Float32Array(cut(5 * nn, 9 * nn)), h: new Float32Array(cut(9 * nn, 13 * nn)), top: new Float32Array(cut(13 * nn, 13 * nn + 4))[0]! };
}

/** A form's outline as a soft mask r pixels a side (bot-avatars' softMask), made in canvas.wasm. */
export function softMask(n: number, sd: Float32Array, r: number): OffscreenCanvas | null {
	input(sd.subarray(0, n * n));
	const id = x("soft_mask", n, r);
	return id < 0 ? null : new OffscreenCanvas(r, r, id);
}

const bytesOf = (a: ArrayBufferView, n: number) => new Uint8Array(a.buffer, a.byteOffset, n);
/** A form's texels shaded from a matcap into px (bot-avatars' shadeTexels), in canvas.wasm: thirty milliseconds of QuickJS at each change of a body's colour. */
export function shadeTexels(form: { N: number; i00: Uint16Array; wx: Uint8Array; wy: Uint8Array; ao: Uint8Array; sd: Float32Array }, mc: Float32Array, px: Uint8ClampedArray, aoMul: Float32Array, lift?: { ao: Uint8Array; k: Float32Array }): boolean {
	const nn = form.N * form.N;
	const head = 5 * nn + (lift ? nn : 0);
	const all = new Uint8Array(head + 4 * (nn + mc.length + 256 + (lift ? nn : 0)));
	all.set(bytesOf(form.i00, 2 * nn), 0);
	all.set(form.wx.subarray(0, nn), 2 * nn);
	all.set(form.wy.subarray(0, nn), 3 * nn);
	all.set(form.ao.subarray(0, nn), 4 * nn);
	if (lift) all.set(lift.ao.subarray(0, nn), 5 * nn);
	let at = head;
	for (const f of [form.sd.subarray(0, nn), mc, aoMul.subarray(0, 256), ...(lift ? [lift.k.subarray(0, nn)] : [])]) {
		all.set(bytesOf(f, f.length * 4), at);
		at += f.length * 4;
	}
	input(all);
	const len = x("shade_texels", form.N, lift ? 1 : 0);
	if (len !== nn * 4) return false;
	// As bytes: QuickJS copies between typed arrays of different kinds (this one's clamped) element by element, some forty times slower.
	new Uint8Array(px.buffer, px.byteOffset, len).set(W!.memory!.read(x("out") >>> 0, len));
	return true;
}

/** The front's colour along its rays (bot-avatars' raysOf), read in canvas.wasm: texels the front's pixels, n × n, sd the form's. */
export function rays(texels: Uint8ClampedArray, sd: Float32Array, n: number, cx: number, cy: number): { d: Float32Array[]; c: Float32Array[]; best: number[] } | null {
	const nn = n * n;
	const all = new Uint8Array(8 * nn);
	all.set(bytesOf(texels, 4 * nn), 0);
	all.set(bytesOf(sd, 4 * nn), 4 * nn);
	input(all);
	const len = x("rays", n, cx, cy);
	if (!len) return null;
	const b = W!.memory!.read(x("out") >>> 0, len);
	const f = new Float32Array(b.buffer, b.byteOffset, len >> 2);
	const d: Float32Array[] = [], c: Float32Array[] = [];
	let at = 0;
	for (let s = 0; s < 24; s++) {
		const k = f[at]!;
		d.push(f.slice(at + 1, at + 1 + k));
		c.push(f.slice(at + 1 + k, at + 1 + 4 * k));
		at += 1 + 4 * k;
	}
	// And the brightest of their colours (bot-avatars' brightest).
	return { d, c, best: [f[at]!, f[at + 1]!, f[at + 2]!] };
}

/** A form's relief (bot-avatars' reliefFor) at K levels cut with exponent q, measured in canvas.wasm (canvas/src/shape.rs): ten milliseconds of QuickJS, the first picture of each body. */
export function relief(form: { N: number; h: Float32Array; sd: Float32Array }, K: number, q: number) {
	const nn = form.N * form.N;
	const all = new Uint8Array(8 * nn);
	all.set(bytesOf(form.h, 4 * nn), 0);
	all.set(bytesOf(form.sd, 4 * nn), 4 * nn);
	input(all);
	const len = x("relief", form.N, K, q);
	if (len !== 4 * (1 + 5 * K)) return null;
	const f = new Float32Array(W!.memory!.read(x("out") >>> 0, len).slice().buffer);
	const part = (i: number) => f.slice(1 + i * K, 1 + (i + 1) * K);
	return { top: f[0]!, z: part(0), scale: part(1), cx: part(2), cy: part(3), inset: part(4), q };
}

/** A form's rim (bot-avatars' rimOf): (x, y, distance in) of each texel at most two in from its outline, in canvas.wasm. */
export function rim(form: { N: number; sd: Float32Array }): Float32Array | null {
	input(form.sd.subarray(0, form.N * form.N));
	const len = x("rim", form.N);
	return len < 0 ? null : new Float32Array(W!.memory!.read(x("out") >>> 0, len).slice().buffer);
}

/** How far a rim reaches each way (bot-avatars' reach, for each of dirs' (x, y)), in canvas.wasm: a ray's worth of reaches in one call. */
export function reaches(rim: Float32Array, dirs: Float64Array): Float64Array | null {
	const n = dirs.length >> 1;
	const all = new Uint8Array(16 * n + 4 * rim.length);
	all.set(bytesOf(dirs, 16 * n), 0);
	all.set(bytesOf(rim, 4 * rim.length), 16 * n);
	input(all);
	const len = x("reaches", n, rim.length);
	return len !== 8 * n ? null : new Float64Array(W!.memory!.read(x("out") >>> 0, len).slice().buffer);
}

/** How far a turned stack misses its outline (bot-avatars' measureMiss, whole), in canvas.wasm: its K levels' fills (fifty-odd, each a call and a matrix or four in QuickJS) and the measure of them in one call. inv is the stretch undone, (a, b, c, d, e, f). */
export function missStack(path: Path2D, form: { N: number; sd: Float32Array }, rel: { z: Float32Array; scale: Float32Array; cx: Float32Array; cy: Float32Array }, K: number, m: number, u: number, inv: number[], dxs: number, dys: number): [number, number] | null {
	const nn = form.N * form.N;
	const all = new Uint8Array(16 * K + 4 * nn);
	[rel.z, rel.scale, rel.cx, rel.cy].forEach((a, i) => all.set(bytesOf(a, 4 * K), 4 * K * i));
	all.set(bytesOf(form.sd, 4 * nn), 16 * K);
	input(all);
	if (x("miss_stack", path.ops.ref(), K, m, form.N, u, ...inv, dxs, dys) !== 8) return null;
	const f = new Float32Array(W!.memory!.read(x("out") >>> 0, 8).slice().buffer);
	return [f[0]!, f[1]!];
}

/** Which of a turned body's slices show (bot-avatars' drawPlasticCap's tests), in canvas.wasm: thousands of reads of its form in one call. turn is its 28 numbers; each of the far and near halves' levels 1 (hidden), 0 (shows) or -1 (not tested). */
export function cull(turn: number[], rel: { z: Float32Array; scale: Float32Array; cx: Float32Array; cy: Float32Array }, K: number, ring: { x: Float32Array; y: Float32Array; d: Float32Array }, form: { N: number; sd: Float32Array }, fur: boolean, nearTest: boolean): { far: Int8Array; near: Int8Array } | null {
	const rn = ring.x.length, nn = form.N * form.N;
	const nums = new Float64Array(28 + 4 * K + 3 * rn);
	nums.set(turn, 0);
	[rel.z, rel.scale, rel.cx, rel.cy].forEach((a, i) => nums.set(a.subarray(0, K), 28 + i * K));
	[ring.x, ring.y, ring.d].forEach((a, i) => nums.set(a, 28 + 4 * K + i * rn));
	const all = new Uint8Array(8 * nums.length + 4 * nn);
	all.set(new Uint8Array(nums.buffer), 0);
	all.set(bytesOf(form.sd, 4 * nn), 8 * nums.length);
	input(all);
	if (x("cull", K, rn, form.N, fur ? 1 : 0, nearTest ? 1 : 0) !== 2 * K) return null;
	const b = new Int8Array(W!.memory!.read(x("out") >>> 0, 2 * K).slice().buffer);
	return { far: b.slice(0, K), near: b.slice(K, 2 * K) };
}

/** A canvas's alpha, a byte a pixel: an outline's coverage, as bot-avatars' rasterize reads it. */
export function alphaOf(canvas: OffscreenCanvas): Uint8Array | null {
	const len = x("alpha", canvas.id);
	return len < 0 ? null : W!.memory!.read(x("out") >>> 0, len).slice();
}

/** An outline's coverage's spans (wear.ts' marksFor), in canvas.wasm: the top and bottom of its columns c0 to c1, then each row's first and last texel inside. */
export function spans(cov: Uint8Array | Uint8ClampedArray, n: number, c0: number, c1: number): Int16Array | null {
	input(new Uint8Array(cov.buffer, cov.byteOffset, n * n));
	const len = x("spans", n, c0, c1);
	return len !== 4 * (n + 1) ? null : new Int16Array(W!.memory!.read(x("out") >>> 0, len).slice().buffer);
}

/** Felt's grain (wear.ts' grainTile), n × n, straight RGBA, from canvas.wasm. */
export function grain(n: number): Uint8Array {
	const len = x("grain", n);
	return W!.memory!.read(x("out") >>> 0, len).slice();
}

/** How far the slices drawn on canvas miss a form's outline (the end of bot-avatars' measureMiss), measured in canvas.wasm: the cut and the overhang. */
export function miss(canvas: OffscreenCanvas, sd: Float32Array, n: number): [number, number] | null {
	input(sd.subarray(0, n * n));
	if (x("miss", canvas.id, n) !== 8) return null;
	const b = W!.memory!.read(x("out") >>> 0, 8);
	const f = new Float32Array(b.buffer, b.byteOffset, 2);
	return [f[0]!, f[1]!];
}

/** A form's occlusion with its edge's darkening taken back out (bot-avatars' edgeLift), made in canvas.wasm. */
export function edgeLift(n: number, ao: Uint8Array, sd: Float32Array): { ao: Uint8Array; k: Float32Array } | null {
	const nn = n * n;
	const all = new Uint8Array(5 * nn);
	all.set(ao.subarray(0, nn), 0);
	all.set(bytesOf(sd, 4 * nn), nn);
	input(all);
	if (x("edge_lift", n) !== nn) return null;
	// Its occlusion, and its weight (1 where it's drawn), which QuickJS took milliseconds to set.
	const b = W!.memory!.read(x("out") >>> 0, 5 * nn).slice();
	return { ao: b.subarray(0, nn), k: new Float32Array(b.buffer, nn, nn) };
}

/** A canvas the renderer lets go of has its pixels let go too. */
const live: { register(o: object, id: number, token: object): void; unregister(token: object): void } =
	typeof FinalizationRegistry === "function" ? new FinalizationRegistry<number>((id) => W && x("drop_surface", id)) : { register() {}, unregister() {} };

/** Gives the plugin the canvas, on canvas.wasm loaded as m. */
export function installCanvas(m: Module) {
	W = m;
	const g = globalThis as unknown as { [k: string]: unknown };
	g.OffscreenCanvas = OffscreenCanvas;
	g.Path2D = Path2D;
	g.ImageData = ImageData;
	g.CanvasGradient = CanvasGradient;
	g.DOMMatrix ??= DOMMatrix;
}
