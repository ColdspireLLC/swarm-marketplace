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
const x = (name: string, ...a: number[]) => W!.exports[name]!(...a) as number;

function input(bytes: Uint8Array | Float32Array) {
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
}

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
	addColorStop(offset: number, color: string) {
		this.stops.push([offset, rgba(color)]);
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

	private quality() {
		return !this.s.smoothing ? 0 : this.s.quality === "low" ? 1 : 2;
	}
	private draw(ops: Ops, rule: string | undefined, style: StyleValue) {
		if (!ops.a.length) return;
		paint(style);
		const n = ops.send();
		x("fill", this.canvas.id, n, rule === "evenodd" ? 1 : 0, ...this.s.m, this.s.alpha, BLENDS[this.s.blend] ?? 0, this.s.clip, this.quality());
	}
	fill(p?: Path2D | string, rule?: string) {
		if (p instanceof Path2D) this.draw(p.ops, rule, this.s.fill);
		else this.draw(this.path, p, this.s.fill);
	}
	stroke(p?: Path2D) {
		const ops = p instanceof Path2D ? p.ops : this.path;
		if (!ops.a.length) return;
		paint(this.s.stroke);
		const dash = this.s.dash.some((v) => v > 0) ? this.s.dash : [];
		const n = ops.send(dash);
		x("stroke", this.canvas.id, n, this.s.lineWidth, this.s.lineCap === "round" ? 1 : this.s.lineCap === "square" ? 2 : 0, this.s.lineJoin === "round" ? 1 : this.s.lineJoin === "bevel" ? 2 : 0, this.s.miterLimit, dash.length, this.s.dashOffset, ...this.s.m, this.s.alpha, BLENDS[this.s.blend] ?? 0, this.s.clip);
	}
	clip(p?: Path2D | string, rule?: string) {
		const ops = p instanceof Path2D ? p.ops : this.path;
		const r = p instanceof Path2D ? rule : p;
		const n = ops.send();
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
		x("solid", 0, 0, 0, 1);
		const n = o.send();
		x("fill", this.canvas.id, n, 0, ...this.s.m, 1, BLENDS["destination-out"]!, this.s.clip, 1);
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
		x("image", this.canvas.id, img.id, sx, sy, sw, sh, dx!, dy!, dw, dh, ...this.s.m, this.s.alpha, BLENDS[this.s.blend] ?? 0, this.s.clip, this.quality());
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
	if (len !== 13 * nn) return null;
	const b = W!.memory!.read(x("out") >>> 0, len);
	// Each in a buffer of its own, as the library makes them.
	const cut = (from: number, to: number) => b.slice(from, to).buffer;
	return { N: n, i00: new Uint16Array(cut(0, 2 * nn)), wx: new Uint8Array(cut(2 * nn, 3 * nn)), wy: new Uint8Array(cut(3 * nn, 4 * nn)), ao: new Uint8Array(cut(4 * nn, 5 * nn)), sd: new Float32Array(cut(5 * nn, 9 * nn)), h: new Float32Array(cut(9 * nn, 13 * nn)) };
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
	px.set(W!.memory!.read(x("out") >>> 0, len));
	return true;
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
