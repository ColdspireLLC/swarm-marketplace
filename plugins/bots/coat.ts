// A body's markings, laid in its fur: a penguin's white front, a panda's
// eye patches, a tiger's stripes. Not painted over the body (which would
// be flat felt on plush) but the body drawn a second time in the
// marking's colour — its fur, its light, its shade — and cut to the
// marking's patches, soft at their edges, then laid on the first before
// its face is drawn (draw.ts' cfg.coat). The patches lie on its front,
// clipped to its outline as its face is: those of its body flat on it,
// those of its face going round the head as its eyes do.
import { OffscreenCanvas, type CanvasRenderingContext2D as Ctx, type Path2D } from "./canvas";
import type { Patch } from "./shapes";

/** What a marking is drawn from: its patches, where the face they're about sits, and the body's outline. */
export interface Coat {
	patches: Patch[];
	path: Path2D;
	faceX: number;
	faceY: number;
	faceScale: number;
	/** The eyes' line, in the face's units. */
	eyeY: number;
}

/** What draw.ts tells its cfg.coat: the body's transform, its front's (the outline's box, on the front the face is clipped to), and how it's turned. */
export interface Front {
	body: number[];
	front: number[];
	pose: { yaw: number; pitch: number };
}

// The second body and the patches' mask: a pair of canvases for each
// picture's own, made with its first frame and let go with it (dropCoat).
// Never shared between pictures: bot-avatars keeps its light and colour
// by canvas and eases a change of them in over a few frames, so a canvas
// that drew one look's markings drew the next's in the last one's colour.
const pairs = new WeakMap<object, { coat: OffscreenCanvas; mask: OffscreenCanvas }>();
function pairOf(of: OffscreenCanvas) {
	let p = pairs.get(of);
	if (!p) pairs.set(of, (p = { coat: new OffscreenCanvas(of.width, of.height), mask: new OffscreenCanvas(of.width, of.height) }));
	return p;
}

/** Lets a picture's pair go, with the picture's canvas. */
export function dropCoat(of: OffscreenCanvas) {
	const p = pairs.get(of);
	if (!p) return;
	pairs.delete(of);
	p.coat.close();
	p.mask.close();
}

/** Where the second body is drawn for a picture on g: its own canvas of that size, clear. */
export function coatContext(g: Ctx): Ctx {
	const b = pairOf(g.canvas).coat.getContext("2d")!;
	b.setTransform(1, 0, 0, 1, 0, 0);
	b.globalCompositeOperation = "source-over";
	b.globalAlpha = 1;
	b.clearRect(0, 0, g.canvas.width, g.canvas.height);
	return b;
}

// A point of the face on the head's sphere, turned: as draw.ts' onSphere
// places an eye.
const FACE_R = 30;
function onSphere(x: number, y: number, yaw: number, pitch: number) {
	const lon = Math.asin(Math.max(-1, Math.min(1, x / FACE_R))) + yaw;
	const lat = Math.asin(Math.max(-1, Math.min(1, -y / FACE_R))) + pitch;
	const cl = Math.cos(lat);
	return { x: FACE_R * Math.sin(lon) * cl, y: -FACE_R * Math.sin(lat), sx: Math.cos(lon), sy: cl, z: Math.cos(lon) * cl };
}

/** A patch's edge: drawn three times, wider and fainter, so fur meets fur softly. */
const FEATHER: [grow: number, alpha: number][] = [
	[0.9, 0.3],
	[0.3, 0.55],
	[-0.3, 1],
];

/** Cuts the second body (coatContext's) to the marking's patches and lays it on ctx, the picture: called as draw.ts' cfg.coat, once the body's drawn. */
export function layCoat(ctx: Ctx, c: Coat, at: Front) {
	const w = ctx.canvas.width, h = ctx.canvas.height;
	const { coat, mask } = pairOf(ctx.canvas);
	const m = mask.getContext("2d")!;
	m.setTransform(1, 0, 0, 1, 0, 0);
	m.globalCompositeOperation = "source-over";
	m.globalAlpha = 1;
	m.clearRect(0, 0, w, h);
	m.save();
	// On its front, within its outline: where its face may be.
	const [fa, fb, fc, fd, fe, ff] = at.front as [number, number, number, number, number, number];
	m.setTransform(fa, fb, fc, fd, fe, ff);
	m.clip(c.path as never);
	m.fillStyle = "#ffffff";
	const patch = (rx: number, ry: number, rot: number, fade: number) => {
		for (const [grow, alpha] of FEATHER) {
			if (rx + grow <= 0 || ry + grow <= 0) continue;
			m.globalAlpha = alpha * fade;
			m.beginPath();
			m.ellipse(0, 0, rx + grow, ry + grow, rot, 0, Math.PI * 2);
			m.fill();
		}
	};
	for (const [on, x, y, rx, ry, rot = 0] of c.patches) {
		if (on !== "body") continue;
		m.save();
		m.translate(x, y);
		patch(rx, ry, rot, 1);
		m.restore();
	}
	// Those of its face: in the face's own space, each at its place on the turned head, narrowing toward its side.
	const [ba, bb, bc, bd, be, bf] = at.body as [number, number, number, number, number, number];
	m.setTransform(ba, bb, bc, bd, be, bf);
	m.translate(c.faceX - 50, c.faceY - 50);
	m.scale(c.faceScale, c.faceScale);
	for (const [on, x, y, rx, ry, rot = 0] of c.patches) {
		if (on === "body") continue;
		const q = onSphere(x, on === "eyes" ? y + c.eyeY : y, at.pose.yaw, at.pose.pitch);
		if (q.z <= 0.02) continue;
		m.save();
		m.translate(q.x, q.y);
		m.scale(Math.max(0.02, q.sx), Math.max(0.02, q.sy));
		patch(rx, ry, rot, Math.min(1, q.z * 5));
		m.restore();
	}
	m.restore();

	const b = coat.getContext("2d")!;
	b.setTransform(1, 0, 0, 1, 0, 0);
	b.globalAlpha = 1;
	b.globalCompositeOperation = "destination-in";
	b.drawImage(mask as never, 0, 0);
	b.globalCompositeOperation = "source-over";

	ctx.save();
	ctx.setTransform(1, 0, 0, 1, 0, 0);
	ctx.globalAlpha = 1;
	ctx.globalCompositeOperation = "source-over";
	ctx.drawImage(coat as never, 0, 0);
	ctx.restore();
}
