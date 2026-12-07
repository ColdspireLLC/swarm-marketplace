// Bots' own bodies beside bot-avatars' eighteen: outlines in its 100×100
// box (centred on 50, 50), which it inflates, lights and covers in fur as
// its own (its `path`). Each is a few pieces — circles, ellipses,
// capsules, rounded polygons — all wound clockwise, so that filled
// together (nonzero) they're one solid: a bear is a head and two ears.
// Ears go on any body the same way, joined to its outline, so they're
// furred with it; what stands on its head (an antenna, horns, a sprout)
// is bot-avatars' thin parts, moulded in its colour.

const f = (n: number) => (Math.round(n * 100) / 100).toString();

/** A circle, clockwise. */
export const circle = (cx: number, cy: number, r: number) => ellipse(cx, cy, r, r);

/** An ellipse, clockwise, turned by rot (radians). */
export function ellipse(cx: number, cy: number, rx: number, ry: number, rot = 0): string {
	const c = Math.cos(rot), s = Math.sin(rot);
	const p = (t: number) => [cx + rx * Math.cos(t) * c - ry * Math.sin(t) * s, cy + rx * Math.cos(t) * s + ry * Math.sin(t) * c];
	const [ax, ay] = p(Math.PI), [bx, by] = p(0);
	const deg = f((rot * 180) / Math.PI);
	return `M${f(ax!)} ${f(ay!)}A${f(rx)} ${f(ry)} ${deg} 1 1 ${f(bx!)} ${f(by!)}A${f(rx)} ${f(ry)} ${deg} 1 1 ${f(ax!)} ${f(ay!)}Z`;
}

/** A capsule from a to b, of radius r, clockwise. */
export function capsule(ax: number, ay: number, bx: number, by: number, r: number): string {
	const dx = bx - ax, dy = by - ay, l = Math.hypot(dx, dy) || 1;
	// The normal to the right of a→b on the screen (y down).
	const nx = (-dy / l) * r, ny = (dx / l) * r;
	return `M${f(ax - nx)} ${f(ay - ny)}L${f(bx - nx)} ${f(by - ny)}A${f(r)} ${f(r)} 0 0 1 ${f(bx + nx)} ${f(by + ny)}L${f(ax + nx)} ${f(ay + ny)}A${f(r)} ${f(r)} 0 0 1 ${f(ax - nx)} ${f(ay - ny)}Z`;
}

/** A polygon, its corners rounded by r: its points in order clockwise on the screen. */
export function rounded(pts: [number, number][], r: number): string {
	const n = pts.length;
	let d = "";
	for (let i = 0; i < n; i++) {
		const [px, py] = pts[i]!, [ax, ay] = pts[(i - 1 + n) % n]!, [bx, by] = pts[(i + 1) % n]!;
		const la = Math.hypot(ax - px, ay - py), lb = Math.hypot(bx - px, by - py);
		const ka = Math.min(r, la / 2) / la, kb = Math.min(r, lb / 2) / lb;
		const sx = px + (ax - px) * ka, sy = py + (ay - py) * ka, ex = px + (bx - px) * kb, ey = py + (by - py) * kb;
		d += `${i ? "L" : "M"}${f(sx)} ${f(sy)}Q${f(px)} ${f(py)} ${f(ex)} ${f(ey)}`;
	}
	return d + "Z";
}

const mirror = (pts: [number, number][]): [number, number][] => pts.map(([x, y]) => [100 - x, y] as [number, number]).reverse();

/** A body of Bots' own: its outline, where its face sits, its colour, its name. */
export interface Extra {
	label: string;
	path: string;
	color: string;
	faceX: number;
	faceY: number;
	faceScale: number;
}

const DRAWN: { [id: string]: Extra } = {
	bunny: { label: "Bunny", color: "#F3EEF8", faceX: 50, faceY: 64, faceScale: 0.95, path: ellipse(50, 66, 31, 24) + capsule(40, 48, 34, 10, 7.5) + capsule(60, 48, 66, 10, 7.5) },
	bear: { label: "Bear", color: "#B98A64", faceX: 50, faceY: 60, faceScale: 1, path: circle(50, 58, 29) + circle(27, 33, 10) + circle(73, 33, 10) },
	mouse: { label: "Mouse", color: "#C5C3D2", faceX: 50, faceY: 64, faceScale: 0.95, path: circle(50, 62, 26) + circle(25, 33, 15) + circle(75, 33, 15) },
	pig: { label: "Pig", color: "#F4A6C1", faceX: 50, faceY: 58, faceScale: 1, path: ellipse(50, 58, 33, 27) + rounded([[22, 40], [20, 18], [40, 33]], 5) + rounded(mirror([[22, 40], [20, 18], [40, 33]]), 5) },
	fox: { label: "Fox", color: "#F08A3E", faceX: 50, faceY: 52, faceScale: 0.95, path: rounded([[16, 34], [84, 34], [50, 86]], 16) + rounded([[17, 44], [22, 10], [44, 32]], 6) + rounded(mirror([[17, 44], [22, 10], [44, 32]]), 6) },
	owl: { label: "Owl", color: "#A88563", faceX: 50, faceY: 50, faceScale: 1.1, path: ellipse(50, 56, 31, 31) + rounded([[20, 40], [22, 16], [38, 30]], 5) + rounded(mirror([[20, 40], [22, 16], [38, 30]]), 5) },
	frog: { label: "Frog", color: "#7CC56B", faceX: 50, faceY: 40, faceScale: 1.4, path: ellipse(50, 62, 36, 24) + circle(32, 40, 12) + circle(68, 40, 12) },
	chick: { label: "Chick", color: "#FFD95A", faceX: 50, faceY: 58, faceScale: 1, path: circle(50, 58, 28) + ellipse(50, 28, 5, 9, 0) + ellipse(44, 30, 4, 7, -0.6) },
	heart: { label: "Heart", color: "#FF6B8E", faceX: 50, faceY: 47, faceScale: 0.95, path: "M50 86C40 78 14 62 14 38C14 24 24 15 35 15C42 15 47 19 50 24C53 19 58 15 65 15C76 15 86 24 86 38C86 62 60 78 50 86Z" },
	mushroom: { label: "Mushroom", color: "#E5534B", faceX: 50, faceY: 36, faceScale: 0.9, path: "M12 48C12 26 30 13 50 13C70 13 88 26 88 48C88 52 85 54 80 54L20 54C15 54 12 52 12 48Z" + rounded([[33, 46], [67, 46], [65, 88], [35, 88]], 10) },
	egg: { label: "Egg", color: "#F6EBD9", faceX: 50, faceY: 58, faceScale: 0.95, path: "M50 12C67 12 80 38 80 60C80 77 67 88 50 88C33 88 20 77 20 60C20 38 33 12 50 12Z" },
	ufo: { label: "UFO", color: "#9FE3D8", faceX: 50, faceY: 40, faceScale: 0.72, path: circle(50, 42, 20) + ellipse(50, 60, 41, 13) },
	octopus: { label: "Octopus", color: "#B07CF0", faceX: 50, faceY: 46, faceScale: 0.9, path: circle(50, 44, 28) + capsule(33, 58, 20, 84, 6) + capsule(45, 62, 41, 89, 6) + capsule(55, 62, 59, 89, 6) + capsule(67, 58, 80, 84, 6) },
	tooth: { label: "Tooth", color: "#F5F5F0", faceX: 50, faceY: 44, faceScale: 0.9, path: "M24 16C33 13 42 18 50 18C58 18 67 13 76 16C86 20 87 36 82 50C79 60 76 70 72 82C70 88 63 88 61 82L56 66C54 61 46 61 44 66L39 82C37 88 30 88 28 82C24 70 21 60 18 50C13 36 14 20 24 16Z" },
	pumpkin: { label: "Pumpkin", color: "#F59B3C", faceX: 50, faceY: 60, faceScale: 0.95, path: ellipse(34, 60, 20, 25) + ellipse(66, 60, 20, 25) + ellipse(50, 59, 22, 27) + capsule(50, 36, 55, 20, 4) },
	bat: { label: "Bat", color: "#6E6A86", faceX: 50, faceY: 56, faceScale: 0.85, path: circle(50, 56, 22) + rounded([[32, 62], [20, 64], [18, 52], [10, 56], [6, 34], [36, 50]], 3) + rounded(mirror([[32, 62], [20, 64], [18, 52], [10, 56], [6, 34], [36, 50]]), 3) + rounded([[36, 42], [36, 24], [46, 36]], 3) + rounded(mirror([[36, 42], [36, 24], [46, 36]]), 3) },
	cactus: { label: "Cactus", color: "#5DBB63", faceX: 50, faceY: 46, faceScale: 0.75, path: capsule(50, 86, 50, 24, 16) + capsule(36, 62, 22, 62, 6.5) + capsule(22, 62, 22, 42, 6.5) + capsule(64, 54, 78, 54, 6.5) + capsule(78, 54, 78, 36, 6.5) },
	gem: { label: "Gem", color: "#6FB8FF", faceX: 50, faceY: 46, faceScale: 0.95, path: rounded([[30, 22], [70, 22], [88, 42], [50, 86], [12, 42]], 7) },
};

/** Each one's outline's box as drawn above, measured off it rasterized: what fits it to the box as bot-avatars' are (about 82 across at most, in the middle). */
const BOXES: { [id: string]: [number, number, number, number] } = {
	bunny: [19, 3, 80, 89],
	bear: [17, 23, 82, 86],
	mouse: [10, 18, 89, 87],
	pig: [17, 20, 82, 84],
	fox: [18, 13, 81, 78],
	owl: [19, 18, 80, 86],
	frog: [14, 28, 85, 85],
	chick: [22, 19, 77, 85],
	heart: [14, 15, 85, 85],
	mushroom: [12, 13, 87, 87],
	egg: [20, 12, 79, 87],
	ufo: [9, 22, 90, 72],
	octopus: [14, 16, 85, 94],
	tooth: [15, 15, 84, 86],
	pumpkin: [14, 16, 85, 85],
	bat: [6, 26, 93, 77],
	cactus: [15, 8, 84, 101],
	gem: [14, 22, 85, 82],
};

/** Path data moved: scaled by k about the origin, then by (dx, dy). Its own data alone (absolute M, L, Q, C, A, Z). */
function moved(d: string, k: number, dx: number, dy: number): string {
	const toks = d.match(/[MLQCAZ]|-?\d*\.?\d+(?:e-?\d+)?/g) ?? [];
	let out = "", cmd = "", i = 0, n = 0;
	const arity: { [c: string]: number } = { M: 2, L: 2, Q: 4, C: 6, A: 7, Z: 0 };
	while (i < toks.length) {
		const t = toks[i]!;
		if (/[MLQCAZ]/.test(t)) {
			cmd = t;
			out += t;
			i++;
			n = 0;
			continue;
		}
		const at = n % arity[cmd]!;
		let v = Number(t);
		if (cmd === "A") {
			// Its radii scale, its turn and flags don't, its end moves.
			if (at <= 1) v *= k;
			else if (at === 5) v = v * k + dx;
			else if (at === 6) v = v * k + dy;
		} else v = v * k + (at % 2 === 0 ? dx : dy);
		out += (n % arity[cmd]! ? " " : "") + f(v);
		if (at < arity[cmd]! - 1 && n % arity[cmd]! === 0) {
			/* first of its numbers */
		}
		n++;
		i++;
	}
	return out;
}

/** Bots' own bodies, fitted to the box as bot-avatars' are. */
export const EXTRA_BODIES: { [id: string]: Extra } = Object.fromEntries(
	Object.entries(DRAWN).map(([id, b]) => {
		const [x0, y0, x1, y1] = BOXES[id]!;
		const k = Math.min(1.3, 82 / Math.max(x1 - x0, y1 - y0));
		const dx = 50 - ((x0 + x1) / 2) * k, dy = 51 - ((y0 + y1) / 2) * k;
		return [id, { ...b, path: moved(b.path, k, dx, dy), faceX: b.faceX * k + dx, faceY: b.faceY * k + dy, faceScale: b.faceScale * k }];
	}),
);

export type Ears = "none" | "pointy" | "round" | "bunny" | "mouse" | "floppy";
export type Topper = "none" | "antenna" | "antennae" | "horns" | "unicorn" | "sprout";

/** Where a body's head is: its top's y, and its left and right a little below it. */
export interface Head {
	top: number;
	/** Its top down its middle, where what stands on its head goes: below the top between a bunny's ears. */
	crown: number;
	left: number;
	right: number;
	/** Its sides at the middle, for ears that hang. */
	sideL: number;
	sideR: number;
	mid: number;
}

/** Ears for a head, joined to its outline. */
export function ears(e: Ears, h: Head): string {
	const w = h.right - h.left, cx = 50;
	const xl = h.left + w * 0.22, xr = h.right - w * 0.22, y = h.top + 5;
	switch (e) {
		case "pointy":
			return rounded([[xl - 11, y + 7], [xl - 7, y - 20], [xl + 10, y - 1]], 4) + rounded([[xr - 10, y - 1], [xr + 7, y - 20], [xr + 11, y + 7]], 4);
		case "round":
			return circle(xl - 4, y - 6, 10.5) + circle(xr + 4, y - 6, 10.5);
		case "bunny":
			return capsule(xl + 2, y + 6, xl - 4, y - 30, 6.5) + capsule(xr - 2, y + 6, xr + 4, y - 30, 6.5);
		case "mouse":
			return circle(xl - 6, y - 7, 14) + circle(xr + 6, y - 7, 14);
		case "floppy":
			return ellipse(h.sideL + 1, h.mid - 2, 7, 15, 0.35) + ellipse(h.sideR - 1, h.mid - 2, 7, 15, -0.35);
		default:
			void cx;
			return "";
	}
}

/** What stands on its head: bot-avatars' thin parts, one path a piece. */
export function topper(t: Topper, h: Head): string[] {
	const y = h.crown;
	switch (t) {
		case "antenna":
			return [capsule(50, y + 6, 50, y - 11, 1.7), circle(50, y - 15, 4.5)];
		case "antennae":
			return [capsule(43, y + 6, 36, y - 10, 1.6), circle(35, y - 13, 3.8), capsule(57, y + 6, 64, y - 10, 1.6), circle(65, y - 13, 3.8)];
		case "horns":
			return [rounded([[34, y + 8], [30, y - 12], [42, y + 3]], 2.5), rounded([[58, y + 3], [70, y - 12], [66, y + 8]], 2.5)];
		case "unicorn":
			return [rounded([[45, y + 6], [50, y - 22], [55, y + 6]], 2)];
		case "sprout":
			return [capsule(50, y + 5, 50, y - 8, 1.5), ellipse(43, y - 11, 7, 3.5, -0.5), ellipse(57, y - 12, 7, 3.5, 0.5)];
		default:
			return [];
	}
}
