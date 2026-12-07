// Bots' own bodies beside bot-avatars' eighteen: outlines in its 100×100
// box (centred on 50, 50), which it inflates, lights and covers in fur as
// its own (its `path`). Each is a few pieces — circles, ellipses,
// capsules, rounded polygons — all wound clockwise, so that filled
// together (nonzero) they're one solid: a bear is a head and two ears.
// Its head first: what it wears is fitted to that piece (render.ts).
// Ears go on any body the same way, joined to its outline, so they're
// furred with it; what stands on its head (an antenna, horns, a sprout)
// is bot-avatars' thin parts, moulded in its colour.
//
// A body may carry markings in a second colour (render.ts lays them in
// its fur): a penguin's front, a panda's ears and eye patches, a tiger's
// stripes. Each is a few patches, ellipses, on its body (where its ears
// are), on its face (which go round the head as its eyes do), or about
// its eyes; a body's own, or one of the kinds any body takes (markingOf).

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

/** A polygon, its corners rounded by r. */
export function rounded(points: [number, number][], r: number): string {
	// Clockwise whichever way they're given: a piece wound the other way would be cut out of the pieces it overlaps.
	let area = 0;
	for (let i = 0; i < points.length; i++) {
		const [ax, ay] = points[i]!, [bx, by] = points[(i + 1) % points.length]!;
		area += ax * by - bx * ay;
	}
	const pts = area < 0 ? [...points].reverse() : points;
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

/**
 * A patch of a marking, an ellipse: where it's on (its body, in the
 * outline's box, flat on its front: its ears, its belly; its face, in the
 * face's own units about its middle, going round the head as its eyes do;
 * or about its eyes, the same from their line), its middle, its radii and
 * its turn (radians).
 */
export type Patch = [on: "body" | "face" | "eyes", x: number, y: number, rx: number, ry: number, rot?: number];

/** A body of Bots' own: its outline, where its face sits, its colour, its name; its own markings and their colour, and what a plain one has besides (a beak, curly fur). */
export interface Extra {
	label: string;
	path: string;
	color: string;
	faceX: number;
	faceY: number;
	faceScale: number;
	marks?: Patch[];
	mark?: string;
	look?: { [field: string]: string | boolean };
	/** How large a hat it wears, of what its head's width would give it (1): less for a head as wide at its top as anywhere (a fox's, between its ears), whose hat would be a lid. */
	hat?: number;
}

/** Both sides of a patch: itself and its mirror. */
const both = (on: Patch[0], x: number, y: number, rx: number, ry: number, rot = 0): Patch[] => [
	[on, x, y, rx, ry, rot],
	[on, on === "body" ? 100 - x : -x, y, rx, ry, -rot],
];
const tri = (pts: [number, number][], r: number) => rounded(pts, r) + rounded(mirror(pts), r);
/** Pieces round a middle: n of them from angle a0 to a1 (degrees, 0 to the right, clockwise on the screen), each made at its place and angle. */
const around = (n: number, a0: number, a1: number, piece: (x: number, y: number, t: number) => string, cx: number, cy: number, r: number) =>
	Array.from({ length: n }, (_, i) => {
		const t = ((a0 + ((a1 - a0) * i) / Math.max(1, n - 1)) * Math.PI) / 180;
		return piece(cx + r * Math.cos(t), cy + r * Math.sin(t), t);
	}).join("");

/** A mask: a band across its eyes, wider than them, joined over its nose. A raccoon's own, and any body's. */
const MASK: Patch[] = [...both("eyes", 13, 0.5, 14.5, 10, -0.22), ["eyes", 0, 1, 8, 6.5]];

/** Stripes: three down the brow, three across each cheek, thin and tapering. */
const STRIPES: Patch[] = [["face", 0, -20, 2.1, 6.5], ...both("face", 8.5, -19, 1.9, 5.5, -0.3), ...both("face", 27, 3, 5.5, 1.9, 0.1), ...both("face", 26, 10, 5, 1.8, -0.1), ...both("face", 23.5, 16.5, 4.4, 1.6, -0.3)];

export const DRAWN: { [id: string]: Extra } = {
	bunny: { label: "Bunny", color: "#F3EEF8", faceX: 50, faceY: 64, faceScale: 0.95, mark: "#F7B8CC", marks: [["body", 37, 29, 3, 14, -0.16], ["body", 63, 29, 3, 14, 0.16]], path: ellipse(50, 66, 31, 24) + capsule(40, 48, 34, 10, 7.5) + capsule(60, 48, 66, 10, 7.5) },
	bear: { label: "Bear", color: "#B98A64", faceX: 50, faceY: 60, faceScale: 1, mark: "#EBD3B0", marks: [["face", 0, 11, 11.5, 8.5], ...both("body", 27, 33, 5.5, 5.5)], look: { nose: "button" }, path: circle(50, 58, 29) + circle(27, 33, 10) + circle(73, 33, 10) },
	mouse: { label: "Mouse", color: "#C5C3D2", faceX: 50, faceY: 64, faceScale: 0.95, mark: "#F2B4C4", marks: both("body", 25, 33, 9.5, 9.5), path: circle(50, 62, 26) + circle(25, 33, 15) + circle(75, 33, 15) },
	pig: { label: "Pig", color: "#F4A6C1", faceX: 50, faceY: 58, faceScale: 1, path: ellipse(50, 58, 33, 27) + rounded([[22, 40], [20, 18], [40, 33]], 5) + rounded(mirror([[22, 40], [20, 18], [40, 33]]), 5) },
	fox: { label: "Fox", color: "#F08A3E", faceX: 50, faceY: 53, faceScale: 0.92, hat: 0.74, look: { nose: "button" }, path: rounded([[17, 33], [83, 33], [86, 54], [50, 88], [14, 54]], 13) + rounded([[17, 44], [22, 10], [44, 32]], 6) + rounded(mirror([[17, 44], [22, 10], [44, 32]]), 6) },
	owl: { label: "Owl", color: "#A88563", faceX: 50, faceY: 50, faceScale: 1.1, mark: "#F1E0C5", marks: [...both("eyes", 10.5, 0, 10.5, 10.5), ["body", 50, 76, 15, 13]], look: { nose: "beak" }, path: ellipse(50, 56, 31, 31) + rounded([[20, 40], [22, 16], [38, 30]], 5) + rounded(mirror([[20, 40], [22, 16], [38, 30]]), 5) },
	frog: { label: "Frog", color: "#7CC56B", faceX: 50, faceY: 42, faceScale: 1.05, hat: 0.7, mark: "#DFF4C8", marks: [["body", 50, 77, 24, 10]], path: ellipse(50, 62, 36, 24) + circle(33, 41, 16) + circle(67, 41, 16) },
	chick: { label: "Chick", color: "#FFD95A", faceX: 50, faceY: 58, faceScale: 1, path: circle(50, 58, 28) + ellipse(50, 28, 5, 9, 0) + ellipse(44, 30, 4, 7, -0.6) },
	heart: { label: "Heart", color: "#FF6B8E", faceX: 50, faceY: 47, faceScale: 0.95, hat: 0.66, path: "M50 86C40 78 14 62 14 38C14 24 24 15 35 15C42 15 47 19 50 24C53 19 58 15 65 15C76 15 86 24 86 38C86 62 60 78 50 86Z" },
	mushroom: { label: "Mushroom", color: "#E5534B", faceX: 50, faceY: 36, faceScale: 0.9, path: "M12 48C12 26 30 13 50 13C70 13 88 26 88 48C88 52 85 54 80 54L20 54C15 54 12 52 12 48Z" + rounded([[33, 46], [67, 46], [65, 88], [35, 88]], 10) },
	egg: { label: "Egg", color: "#F6EBD9", faceX: 50, faceY: 58, faceScale: 0.95, path: "M50 12C67 12 80 38 80 60C80 77 67 88 50 88C33 88 20 77 20 60C20 38 33 12 50 12Z" },
	ufo: { label: "UFO", color: "#9FE3D8", faceX: 50, faceY: 40, faceScale: 0.72, path: circle(50, 42, 20) + ellipse(50, 60, 41, 13) },
	octopus: { label: "Octopus", color: "#B07CF0", faceX: 50, faceY: 46, faceScale: 0.9, path: circle(50, 44, 28) + capsule(33, 58, 20, 84, 6) + capsule(45, 62, 41, 89, 6) + capsule(55, 62, 59, 89, 6) + capsule(67, 58, 80, 84, 6) },
	tooth: { label: "Tooth", color: "#F5F5F0", faceX: 50, faceY: 44, faceScale: 0.9, hat: 0.68, path: "M24 16C33 13 42 18 50 18C58 18 67 13 76 16C86 20 87 36 82 50C79 60 76 70 72 82C70 88 63 88 61 82L56 66C54 61 46 61 44 66L39 82C37 88 30 88 28 82C24 70 21 60 18 50C13 36 14 20 24 16Z" },
	pumpkin: { label: "Pumpkin", color: "#F59B3C", faceX: 50, faceY: 60, faceScale: 0.95, path: ellipse(50, 59, 22, 27) + ellipse(34, 60, 20, 25) + ellipse(66, 60, 20, 25) + capsule(50, 36, 55, 20, 4) },
	bat: { label: "Bat", color: "#6E6A86", faceX: 50, faceY: 56, faceScale: 0.85, path: circle(50, 56, 22) + rounded([[32, 62], [20, 64], [18, 52], [10, 56], [6, 34], [36, 50]], 3) + rounded(mirror([[32, 62], [20, 64], [18, 52], [10, 56], [6, 34], [36, 50]]), 3) + rounded([[36, 42], [36, 24], [46, 36]], 3) + rounded(mirror([[36, 42], [36, 24], [46, 36]]), 3) },
	cactus: { label: "Cactus", color: "#5DBB63", faceX: 50, faceY: 44, faceScale: 0.76, path: capsule(50, 82, 50, 28, 20) + capsule(32, 62, 16, 62, 6.5) + capsule(16, 62, 16, 42, 6.5) + capsule(68, 54, 84, 54, 6.5) + capsule(84, 54, 84, 36, 6.5) },
	gem: { label: "Gem", color: "#6FB8FF", faceX: 50, faceY: 46, faceScale: 0.95, hat: 0.7, path: rounded([[30, 22], [70, 22], [88, 42], [50, 86], [12, 42]], 7) },
	penguin: {
		label: "Penguin", color: "#32353D", faceX: 50, faceY: 40, faceScale: 0.85, mark: "#FFFFFF", look: { nose: "beak" },
		path: "M50 13C67 13 78 36 78 60C78 78 66 88 50 88C34 88 22 78 22 60C22 36 33 13 50 13Z" + ellipse(20, 60, 6, 15, 0.38) + ellipse(80, 60, 6, 15, -0.38),
		marks: [...both("eyes", 9.5, 1, 12.5, 13), ["face", 0, 10, 13, 9], ["body", 50, 69, 19, 19]],
	},
	dog: {
		label: "Dog", color: "#D2A068", faceX: 50, faceY: 55, faceScale: 1, mark: "#7B4F2C", look: { nose: "big" },
		path: circle(50, 54, 28) + ellipse(23, 48, 9.5, 20, 0.22) + ellipse(77, 48, 9.5, 20, -0.22),
		marks: both("body", 23, 48, 9.5, 20, 0.22),
	},
	panda: {
		label: "Panda", color: "#F5F4EF", faceX: 50, faceY: 57, faceScale: 1, mark: "#2B2B2E", look: { nose: "button" },
		path: circle(50, 56, 29) + circle(27, 31, 11) + circle(73, 31, 11),
		marks: [...both("body", 27, 30, 12, 12), ...both("eyes", 13.5, 2, 10.5, 12.5, -0.4)],
	},
	koala: {
		label: "Koala", color: "#A7AFBD", faceX: 50, faceY: 58, faceScale: 1, mark: "#EFE9F0", look: { nose: "big" },
		path: ellipse(50, 57, 30, 27) + circle(21, 37, 15) + circle(79, 37, 15),
		marks: both("body", 21, 37, 9, 9),
	},
	lion: {
		label: "Lion", color: "#C4702B", faceX: 50, faceY: 55, faceScale: 0.9, mark: "#F4C76E", look: { nose: "whiskers" },
		path: circle(50, 54, 27) + around(12, 0, 330, (x, y) => circle(x, y, 9.5), 50, 54, 27),
		marks: [["body", 50, 55, 22, 21.5]],
	},
	tiger: {
		label: "Tiger", color: "#F2913A", faceX: 50, faceY: 57, faceScale: 1, mark: "#3A2C28", look: { nose: "whiskers" },
		path: ellipse(50, 56, 31, 28) + circle(26, 31, 10) + circle(74, 31, 10),
		marks: STRIPES,
	},
	monkey: {
		label: "Monkey", color: "#9A6A44", faceX: 50, faceY: 52, faceScale: 0.95, mark: "#F3D6B4", look: { face: "mouth" },
		path: circle(50, 52, 27) + circle(20, 52, 10.5) + circle(80, 52, 10.5),
		marks: [...both("eyes", 8.5, 0, 11.5, 11.5), ["face", 0, 11, 15, 10.5], ...both("body", 20, 52, 6, 6)],
	},
	elephant: {
		label: "Elephant", color: "#9FB3C8", faceX: 50, faceY: 44, faceScale: 0.85, mark: "#F3B9C8",
		path: circle(50, 46, 24) + ellipse(20, 46, 17, 22) + ellipse(80, 46, 17, 22) + capsule(50, 58, 50, 84, 7.5),
		marks: both("body", 18, 46, 10, 15),
	},
	cow: {
		label: "Cow", color: "#F7F4EE", faceX: 50, faceY: 55, faceScale: 0.95, mark: "#35302F", look: { nose: "snout" },
		path: ellipse(50, 57, 27, 28) + ellipse(19, 42, 11, 6, -0.35) + ellipse(81, 42, 11, 6, 0.35) + tri([[35, 33], [30, 15], [43, 28]], 3),
		marks: [["face", -17, -13, 10, 8.5, 0.5], ["face", 19, -18, 7, 6, -0.3], ["body", 66, 80, 10, 6, -0.3], ["body", 81, 42, 9, 5, 0.35]],
	},
	sheep: {
		label: "Sheep", color: "#F4EFE6", faceX: 50, faceY: 59, faceScale: 0.78, mark: "#3F3A3D", look: { fur: "curly" },
		path: circle(50, 55, 25) + around(11, 0, 327, (x, y) => circle(x, y, 11.5), 50, 55, 22) + ellipse(17, 60, 9, 5, 0.35) + ellipse(83, 60, 9, 5, -0.35),
		marks: [["body", 50, 60, 15.5, 17.5], ...both("body", 17, 60, 9, 5, 0.35)],
	},
	deer: {
		label: "Deer", color: "#C6884F", faceX: 50, faceY: 62, faceScale: 0.86, mark: "#F5E4C9", look: { nose: "button" },
		path: ellipse(50, 62, 24, 25) + ellipse(23, 47, 12, 6, -0.5) + ellipse(77, 47, 12, 6, 0.5) + capsule(41, 40, 35, 14, 2.8) + capsule(37.5, 27, 27, 21, 2.5) + capsule(39, 33, 46, 23, 2.3) + capsule(59, 40, 65, 14, 2.8) + capsule(62.5, 27, 73, 21, 2.5) + capsule(61, 33, 54, 23, 2.3),
		marks: [["face", 0, 11.5, 11, 8.5], ...both("body", 23, 47, 7, 3, -0.5)],
	},
	hedgehog: {
		label: "Hedgehog", color: "#8A6548", faceX: 50, faceY: 63, faceScale: 0.9, mark: "#F4DFC2", look: { nose: "button" },
		path: ellipse(50, 60, 32, 26) + around(9, 190, 350, (x, y, t) => rounded([[x + 7 * Math.sin(t), y - 7 * Math.cos(t)], [x + 16 * Math.cos(t), y + 16 * Math.sin(t)], [x - 7 * Math.sin(t), y + 7 * Math.cos(t)]], 2.5), 50, 60, 27),
		marks: [["body", 50, 68, 23, 19]],
	},
	whale: {
		label: "Whale", color: "#4E8FD9", faceX: 43, faceY: 56, faceScale: 0.95, hat: 0.76, mark: "#DDEBFA", look: { face: "mouth" },
		path: ellipse(46, 58, 35, 24) + capsule(74, 50, 86, 36, 5.5) + ellipse(82, 30, 9, 5, -0.8) + ellipse(92, 37, 9, 5, 0.25),
		marks: [["body", 44, 75, 30, 11]],
	},
	shark: {
		label: "Shark", color: "#6C8CA8", faceX: 50, faceY: 53, faceScale: 0.9, mark: "#F2F6FA", look: { face: "mouth", mouth: "fangs" },
		path: ellipse(50, 58, 27, 29) + rounded([[41, 36], [52, 8], [61, 36]], 4) + tri([[25, 58], [7, 73], [27, 73]], 4),
		marks: [["body", 50, 74, 20, 17], ["face", 0, 12, 13, 8]],
	},
	bee: {
		label: "Bee", color: "#FFD23F", faceX: 50, faceY: 45, faceScale: 0.9, mark: "#2B2828", look: { topper: "antennae" },
		path: ellipse(50, 55, 27, 30) + rounded([[44, 81], [50, 96], [56, 81]], 2),
		marks: [["body", 50, 67, 30, 4.8], ["body", 50, 79, 26, 4.4]],
	},
	dino: {
		label: "Dino", color: "#5FBF6A", faceX: 50, faceY: 57, faceScale: 1, mark: "#DFF3CB", look: { face: "mouth" },
		path: ellipse(50, 58, 30, 27) + rounded([[37, 36], [41, 19], [48, 33]], 3) + rounded([[45, 33], [51, 13], [57, 33]], 3) + rounded([[53, 33], [60, 19], [64, 37]], 3),
		marks: [["body", 50, 77, 19, 10]],
	},
	crab: {
		label: "Crab", color: "#F0623E", faceX: 50, faceY: 60, faceScale: 0.9, hat: 0.72, look: { face: "mouth" },
		path: ellipse(50, 62, 30, 20) + capsule(25, 54, 15, 40, 4.5) + circle(13, 33, 9.5) + capsule(75, 54, 85, 40, 4.5) + circle(87, 33, 9.5) + capsule(30, 77, 22, 87, 3.5) + capsule(70, 77, 78, 87, 3.5),
	},
	raccoon: {
		label: "Raccoon", color: "#9C9EA6", faceX: 50, faceY: 57, faceScale: 1, mark: "#3A3A40", look: { nose: "button" },
		path: ellipse(50, 57, 32, 26) + tri([[20, 42], [19, 17], [40, 31]], 6),
		marks: [...MASK, ...both("body", 23, 27, 5, 6)],
	},
	axolotl: {
		label: "Axolotl", color: "#F6A6C9", faceX: 50, faceY: 56, faceScale: 1, look: { face: "mouth", cheeks: "blush" },
		path: ellipse(50, 56, 29, 25) + capsule(25, 46, 10, 35, 4.4) + capsule(23, 56, 7, 55, 4.4) + capsule(25, 66, 10, 76, 4.4) + capsule(75, 46, 90, 35, 4.4) + capsule(77, 56, 93, 55, 4.4) + capsule(75, 66, 90, 76, 4.4),
	},
	ladybug: {
		label: "Ladybug", color: "#E5483F", faceX: 50, faceY: 57, faceScale: 0.85, mark: "#27252A", look: { topper: "antennae" },
		path: circle(50, 56, 30),
		marks: [...both("body", 33, 37, 6, 6), ...both("body", 25, 60, 5, 5), ["body", 50, 81, 5.5, 5], ...both("body", 36, 76, 4, 4)],
	},
	fish: {
		label: "Fish", color: "#F58A2C", faceX: 41, faceY: 56, faceScale: 0.85, hat: 0.76, mark: "#FFFFFF", look: { face: "mouth" },
		path: ellipse(44, 56, 30, 22) + rounded([[68, 56], [93, 37], [86, 56], [93, 75]], 4) + rounded([[30, 38], [45, 23], [58, 37]], 4),
		marks: [["body", 61, 56, 4.5, 24]],
	},
	giraffe: {
		label: "Giraffe", color: "#F4C95D", faceX: 50, faceY: 63, faceScale: 0.78, mark: "#B8742F",
		path: ellipse(50, 63, 22, 25) + capsule(42, 42, 40, 23, 2.9) + circle(40, 20, 4.6) + capsule(58, 42, 60, 23, 2.9) + circle(60, 20, 4.6) + ellipse(23, 52, 10, 5, -0.4) + ellipse(77, 52, 10, 5, 0.4),
		marks: [["face", -15, -15, 5, 4.5, 0.3], ["face", 14, -18, 4.5, 4, -0.2], ["face", -20, 7, 4, 5], ["face", 20, 5, 4.5, 4.5], ["face", 2, -23, 3.5, 3], ["face", -9, 21, 4, 3], ["face", 12, 20, 3.5, 3.5]],
	},
};

/** Each one's outline's box as drawn above, measured off it rasterized (tools/boxes.ts prints them): what fits it to the box as bot-avatars' are (about 82 across at most, in the middle). */
const BOXES: { [id: string]: [number, number, number, number] } = {
	bunny: [19, 3, 80, 89],
	bear: [17, 23, 82, 86],
	mouse: [10, 18, 89, 87],
	pig: [17, 20, 82, 84],
	fox: [15, 13, 85, 84],
	owl: [19, 18, 80, 86],
	frog: [14, 25, 86, 86],
	chick: [22, 19, 77, 85],
	heart: [14, 15, 85, 85],
	mushroom: [12, 13, 87, 87],
	egg: [20, 12, 79, 87],
	ufo: [9, 22, 90, 72],
	octopus: [14, 16, 85, 94],
	tooth: [15, 15, 84, 86],
	pumpkin: [14, 16, 85, 85],
	bat: [6, 26, 93, 77],
	cactus: [10, 8, 91, 102],
	gem: [14, 22, 85, 82],
	penguin: [12, 13, 88, 88],
	dog: [13, 26, 87, 82],
	panda: [16, 20, 84, 85],
	koala: [6, 22, 94, 84],
	lion: [14, 18, 87, 91],
	tiger: [16, 21, 84, 84],
	monkey: [10, 25, 91, 79],
	elephant: [3, 22, 97, 92],
	cow: [9, 16, 92, 85],
	sheep: [8, 22, 92, 88],
	deer: [12, 11, 88, 87],
	hedgehog: [9, 18, 91, 86],
	whale: [11, 23, 101, 82],
	shark: [9, 10, 91, 87],
	bee: [23, 25, 77, 95],
	dino: [20, 15, 80, 85],
	crab: [4, 24, 97, 91],
	raccoon: [18, 19, 82, 83],
	axolotl: [3, 31, 97, 81],
	ladybug: [20, 26, 80, 86],
	fish: [14, 25, 92, 78],
	giraffe: [14, 16, 87, 88],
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

/**
 * A path's box, of Bots' own pieces (absolute M, L, Q, C, A): its points'
 * and its curves' handles', and each arc's ends by its radii, so a little
 * wide of the mark for a curve, never short of it.
 */
export function boundsOf(d: string): { x0: number; y0: number; x1: number; y1: number } {
	const toks = d.match(/[MLQCAZ]|-?\d*\.?\d+(?:e-?\d+)?/g) ?? [];
	const arity: { [c: string]: number } = { M: 2, L: 2, Q: 4, C: 6, A: 7, Z: 0 };
	const b = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
	const take = (x: number, y: number, rx = 0, ry = 0) => ((b.x0 = Math.min(b.x0, x - rx)), (b.x1 = Math.max(b.x1, x + rx)), (b.y0 = Math.min(b.y0, y - ry)), (b.y1 = Math.max(b.y1, y + ry)));
	let cmd = "", i = 0, lx = 0, ly = 0;
	while (i < toks.length) {
		if (/[MLQCAZ]/.test(toks[i]!)) {
			cmd = toks[i++]!;
			continue;
		}
		const n = arity[cmd]!, v = toks.slice(i, i + n).map(Number);
		i += n || 1;
		if (cmd === "A") {
			// A turned ellipse reaches no further than its longer radius.
			const r = v[2] ? Math.max(v[0]!, v[1]!) : 0;
			take(lx, ly, r || v[0]!, r || v[1]!);
			take(v[5]!, v[6]!, r || v[0]!, r || v[1]!);
		} else for (let k = 0; k + 1 < v.length; k += 2) take(v[k]!, v[k + 1]!);
		[lx, ly] = [v[n - 2]!, v[n - 1]!];
	}
	return b;
}

/** Bots' own bodies, fitted to the box as bot-avatars' are. */
export const EXTRA_BODIES: { [id: string]: Extra } = Object.fromEntries(
	Object.entries(DRAWN).map(([id, b]) => {
		// One not measured yet (tools/boxes.ts) is taken as drawn.
		const [x0, y0, x1, y1] = BOXES[id] ?? [9, 9, 91, 91];
		const k = Math.min(1.3, 82 / Math.max(x1 - x0, y1 - y0));
		const dx = 50 - ((x0 + x1) / 2) * k, dy = 51 - ((y0 + y1) / 2) * k;
		// Its body's patches move with its outline; its face's are in the face's units already.
		const marks = b.marks?.map(([on, x, y, rx, ry, rot]): Patch => (on === "body" ? [on, x * k + dx, y * k + dy, rx * k, ry * k, rot] : [on, x, y, rx, ry, rot]));
		return [id, { ...b, marks, path: moved(b.path, k, dx, dy), faceX: b.faceX * k + dx, faceY: b.faceY * k + dy, faceScale: b.faceScale * k }];
	}),
);

export type Marking = "none" | "own" | "belly" | "front" | "muzzle" | "mask" | "patches" | "stripes" | "spots" | "dipped";

/**
 * A marking any body takes, as patches: for a face at (fx, fy) of scale
 * fs in the outline's box, and the outline's bottom. What's about its
 * face is on its face; its belly lies flat on its front below it.
 */
export function markingOf(m: Marking, fx: number, fy: number, fs: number, bottom: number): Patch[] {
	// Its belly: from under its mouth to its bottom, as wide as there's room; none worth drawing where its face sits low.
	const top = fy + 15 * fs, room = bottom - top;
	const belly: Patch[] = room > 7 ? [["body", fx, top + room * 0.62, Math.min(21, 9 + room * 0.55), room * 0.62]] : [["face", 0, 20, 13, 8]];
	switch (m) {
		case "belly":
			return belly;
		case "front":
			return [...both("eyes", 9.5, 1, 12.5, 13), ["face", 0, 10, 13.5, 9.5], ...belly];
		case "muzzle":
			return [["face", 0, 11.5, 12, 9]];
		case "mask":
			return MASK;
		case "patches":
			return both("eyes", 13.5, 2, 10.5, 12.5, -0.4);
		case "stripes":
			return STRIPES;
		case "spots":
			return [["face", -17, -14, 6, 5, 0.4], ["face", 16, -18, 5, 4.5, -0.3], ["face", 23, 7, 4.5, 5.5], ["face", -23, 9, 4, 5], ["face", -3, -24, 3.5, 3], ["face", -11, 22, 4.5, 3.5], ["face", 13, 21, 4, 4]];
		case "dipped":
			return [["body", 50, bottom + 8, 70, bottom + 8 - (fy + 9 * fs)]];
		default:
			return [];
	}
}

/** Whether a point of the face (its own units) is on a patch: what's drawn there (an eye, a nose) is inked for the marking's colour, not the body's. */
export function onPatch(patches: Patch[], x: number, y: number, eyeY: number, fx: number, fy: number, fs: number): boolean {
	return patches.some(([on, px, py, rx, ry, rot = 0]) => {
		// Each in the face's units, about its own middle and turn.
		const [cx, cy, k] = on === "body" ? [(px - fx) / fs, (py - fy) / fs, 1 / fs] : [px, on === "eyes" ? py + eyeY : py, 1];
		const dx = x - cx, dy = y - cy, c = Math.cos(-rot), sn = Math.sin(-rot);
		const u = (dx * c - dy * sn) / (rx * k), v = (dx * sn + dy * c) / (ry * k);
		return u * u + v * v <= 1;
	});
}

/**
 * How large a hat each of bot-avatars' own bodies wears, of its head's
 * width, where the hat that width would give it is a lid (a square's flat
 * top) or perches on its ears (a cat's): seated on a round crown that
 * wide at the top of its head. The rest wear what their outline gives.
 */
export const STOCK_HATS: { [type: string]: number } = { square: 0.72, mech: 0.7, droid: 0.8, cat: 0.72, pill: 0.62 };

export type Ears = "none" | "pointy" | "round" | "bunny" | "mouse" | "floppy" | "antlers" | "wings";
export type Topper = "none" | "antenna" | "antennae" | "horns" | "unicorn" | "sprout" | "flower" | "bow" | "mohawk" | "tuft" | "heart" | "star";

/** Where a body's head is: its top's y, and its left and right a little below it. */
export interface Head {
	top: number;
	/** Its top down its middle, where what stands on its head goes: below the top between a bunny's ears. */
	crown: number;
	/** Its bottom, where a belly ends. */
	bottom: number;
	left: number;
	right: number;
	/** Its sides at the middle, for ears that hang. */
	sideL: number;
	sideR: number;
	mid: number;
	/** Where its ears stand: the top they're measured from, and the head's left and right there. A round head's own; lower on one that comes to a point. */
	earTop: number;
	earL: number;
	earR: number;
}

/** Ears for a head, joined to its outline. */
export function ears(e: Ears, h: Head): string {
	const w = h.earR - h.earL, cx = 50;
	const xl = h.earL + w * 0.22, xr = h.earR - w * 0.22, y = h.earTop + 5;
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
		case "antlers":
			return capsule(xl, y + 5, xl - 7, y - 24, 2.7) + capsule(xl - 3.5, y - 10, xl - 14, y - 17, 2.4) + capsule(xl - 5.5, y - 18, xl + 2, y - 28, 2.2) + capsule(xr, y + 5, xr + 7, y - 24, 2.7) + capsule(xr + 3.5, y - 10, xr + 14, y - 17, 2.4) + capsule(xr + 5.5, y - 18, xr - 2, y - 28, 2.2);
		case "wings":
			return ellipse(h.sideL - 3, h.mid - 6, 12, 6.5, 0.6) + ellipse(h.sideL - 2, h.mid + 4, 9.5, 5, 0.25) + ellipse(h.sideR + 3, h.mid - 6, 12, 6.5, -0.6) + ellipse(h.sideR + 2, h.mid + 4, 9.5, 5, -0.25);
		default:
			void cx;
			return "";
	}
}

/** A stem's half-width: as wide as bot-avatars' own antennae (five units). A thinner one is all edge, and its edge's shade: near black in plush. */
const STEM = 2.5;

/** What stands on its head: bot-avatars' thin parts, one path a piece. */
export function topper(t: Topper, h: Head): string[] {
	const y = h.crown;
	switch (t) {
		case "antenna":
			return [capsule(50, y + 6, 50, y - 11, STEM), circle(50, y - 15, 4.8)];
		case "antennae":
			return [capsule(43, y + 6, 36, y - 10, STEM - 0.2), circle(35, y - 13, 4.2), capsule(57, y + 6, 64, y - 10, STEM - 0.2), circle(65, y - 13, 4.2)];
		case "horns":
			return [rounded([[34, y + 8], [30, y - 12], [42, y + 3]], 2.5), rounded([[58, y + 3], [70, y - 12], [66, y + 8]], 2.5)];
		case "unicorn":
			return [rounded([[45, y + 6], [50, y - 22], [55, y + 6]], 2)];
		case "sprout":
			return [capsule(50, y + 5, 50, y - 8, STEM - 0.2), ellipse(43, y - 11, 7.5, 4, -0.5), ellipse(57, y - 12, 7.5, 4, 0.5)];
		case "flower":
			// Five plump petals round a middle, one piece: a thin piece loses its colour to its own edge's shade.
			return [capsule(50, y + 6, 50, y - 8, STEM), circle(50, y - 16, 4.5) + around(5, -90, 198, (px, py) => circle(px, py, 4.6), 50, y - 16, 5.6)];
		case "bow":
			return [rounded([[50, y - 3], [35, y - 12], [35, y + 5]], 2.5), rounded([[50, y - 3], [65, y - 12], [65, y + 5]], 2.5), circle(50, y - 3, 3.6)];
		case "mohawk":
			return [rounded([[36, y + 7], [38, y - 9], [45, y + 3]], 2), rounded([[42, y + 4], [46, y - 14], [52, y + 3]], 2), rounded([[49, y + 3], [55, y - 14], [58, y + 4]], 2), rounded([[55, y + 3], [63, y - 9], [64, y + 7]], 2)];
		case "tuft":
			return [capsule(50, y + 5, 50, y - 13, STEM), capsule(47, y + 5, 39, y - 9, STEM - 0.2), capsule(53, y + 5, 61, y - 9, STEM - 0.2)];
		case "heart":
			return [capsule(50, y + 6, 50, y - 8, STEM), moved("M50 86C40 78 14 62 14 38C14 24 24 15 35 15C42 15 47 19 50 24C53 19 58 15 65 15C76 15 86 24 86 38C86 62 60 78 50 86Z", 0.2, 50 - 50 * 0.2, y - 16 - 50 * 0.2)];
		case "star":
			return [capsule(50, y + 6, 50, y - 8, STEM), rounded(Array.from({ length: 10 }, (_, i) => [50 + (i % 2 ? 4.6 : 9) * Math.sin((i * Math.PI) / 5), y - 16 - (i % 2 ? 4.6 : 9) * Math.cos((i * Math.PI) / 5)] as [number, number]), 1.6)];
		default:
			return [];
	}
}
