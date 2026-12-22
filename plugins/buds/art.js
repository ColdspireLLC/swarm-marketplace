// Vector shapes only. Every layer has the same origin, so Swarm can move
// the eyes, clothing and activity separately on the window's animation clock.
const round2 = (x) => Math.round(x * 100) / 100;
// Seen from across the desk. The keyboard and paws sit on the
// far side, with the lid and hinge in front of them.
export const laptop = {
	y: 89,
	lid:
		'<path d="M-64 -23Q-65 -33 -54 -33H54Q65 -33 64 -23L59 27H-59Z" fill="#a3abdf"/>' +
		'<path d="M-64 -20Q-65 -31 -54 -31H54Q65 -31 64 -20L59 28H-59Z" fill="#525884"/>' +
		'<path d="M-63 -20Q-64 -30 -54 -30H54Q64 -30 63 -20L59 15Q58 22 50 22H-50Q-58 22 -59 15Z" fill="#717ab3"/>' +
		'<path d="M-13 -11L-22 -4L-13 3M13 -11L22 -4L13 3" fill="none" stroke="#f7f4ff" stroke-width="5.4"/>' +
		'<path d="M4 -15L-4 7" stroke="#a6f5dd" stroke-width="5.4"/>' +
		'<rect x="-38" y="23" width="76" height="5" rx="2" fill="#373956"/>',
	base:
		'<path d="M-75 27H75Q78 27 76 31Q74 37 65 37H-65Q-74 37 -76 31Q-78 27 -75 27Z" fill="#626889"/>' +
		'<rect x="-77" y="26" width="154" height="5" rx="2.5" fill="#bdc4e5"/>' +
		'<path d="M-14 26H14Q13 30 10 30H-10Q-13 30 -14 26" fill="#888fb7"/>',
	light: '<rect x="51" y="32" width="9" height="3" rx="1.5" fill="#95ffcf"/>',
};
// Keep the same silhouettes on the stage and on tiny thread badges.
export const magnifier =
	'<path d="M15 20L40 54" stroke="#31304c" stroke-width="14"/><path d="M23 31L40 54" stroke="#d6793d" stroke-width="14"/><path d="M24 31L34 45" stroke="#ffc079" stroke-width="6"/>' +
	'<circle r="27" fill="#b1f4ff" fill-opacity=".22" stroke="#31304c" stroke-width="7"/><circle r="24" stroke="#66cfdb" stroke-width="2.4" fill="none"/>' +
	'<path d="M-18 -5Q-16 -14 -7 -17M-1 -18H1" fill="none" stroke="#fff" stroke-width="4"/>';
export const clipboard = {
	y: 86,
	x: [-39, -13, 13, 39],
	board:
		'<rect x="-66" y="-30" width="132" height="66" rx="12" fill="#854936"/><rect x="-66" y="-32" width="132" height="64" rx="12" fill="#da8853"/>' +
		'<rect x="-58" y="-26" width="116" height="52" rx="6" fill="#fff3d7"/><rect x="-19" y="-36" width="38" height="15" rx="6" fill="#555673"/><path d="M-11 -31H11" stroke="#a6abc7" stroke-width="4"/>' +
		'<path d="M-39 19H-26M-20 19H20M26 19H39" stroke="#e8cdac" stroke-width="3"/>' +
		[-39, -13, 13, 39].map((x) => '<circle cx="' + x + '" cy="5" r="9.7" fill="#dbc9ae"/>').join(""),
	check: '<circle r="10" fill="#0fa77f"/><path d="M-4 0L-1 3.5L5 -4" fill="none" stroke="white" stroke-width="3"/>',
};
// The reader faces the printed side. The loose leaf travels from our
// left to our right behind the covers, disappearing into the page block.
export const book = {
	y: 78,
	period: 3.12,
	start: 1.88,
	duration: 0.86,
	lift: 0.21,
	pages:
		'<path d="M-54 -24Q-21 -37 0 -19Q21 -37 54 -24L56 10H-56Z" fill="#eac590"/><path d="M-53 -26Q-22 -42 0 -21Q22 -42 53 -26V4H-53Z" fill="#fff4d6"/>',
	leaf: '<path d="M0 -21Q20 -39 52 -26Q56 -25 56 -20L54 12H0Z" fill="#fff9e9" stroke="#ecd6ae" stroke-width="1.6"/>',
	cover:
		'<path d="M-61 -18Q-61 -24 -55 -23Q-22 -27 0 -14Q22 -27 55 -23Q61 -24 61 -18V24Q61 30 54 29Q25 25 0 37Q-25 25 -54 29Q-61 30 -61 24Z" fill="#303775"/>' +
		'<path d="M-60 -20Q-60 -25 -54 -25Q-28 -28 -4 -16V32Q-28 21 -55 24Q-60 25 -60 20Z" fill="#4768c5"/>' +
		'<path d="M60 -20Q60 -25 54 -25Q28 -28 4 -16V32Q28 21 55 24Q60 25 60 20Z" fill="#557bd7"/>' +
		'<path d="M-55 -20Q-29 -23 -11 -14M11 -14Q29 -23 55 -20M-55 19Q-29 16 -11 25M11 25Q29 16 55 19" fill="none" stroke="#a6bffa" stroke-width="2"/>' +
		'<path d="M-5 -15Q0 -12 5 -15V34Q0 37 -5 34Z" fill="#384d9b"/><path d="M-4 -7H4M-4 -3H4M-4 24H4" stroke="#ffd277" stroke-width="2.5"/>' +
		'<path d="M-10 27L-11 43L-16 38L-21 41L-19 24Z" fill="#f34f57"/>' +
		'<path d="M32 -13A12 12 0 1 0 41 4Q23 5 32 -13M40 -14L42 -9L47 -7L42 -5L40 0L38 -5L33 -7L38 -9ZM-29 -11L-26 -4L-19 -1L-26 2L-29 9L-32 2L-39 -1L-32 -4Z" fill="#ffda78"/>',
};
// The portrait, gallery bake and moving eyelids use the same anchors.
export function faceLayout(p) {
	const i = p.shape;
	const rise =
		i === 68
			? 14
			: i === 41 || i === 47
				? 4
				: i === 52
					? -13
					: i === 51
						? -13
						: i === 54
							? 0
							: i === 45
								? 10
								: i === 43 || i === 48 || i === 53
									? -5
									: i === 1 || i === 7
										? 12
										: i === 5
											? -17
											: i === 14
												? -27
												: i === 15
													? -12
													: i >= 12
														? -9
														: -7;
	const distance = p.frames
		? 33
		: (i === 53 ? 20 : i === 41 ? 22 : i >= 34 && i <= 55 ? 24 : i === 14 ? 37 : i >= 15 ? 31 : p.eyes === 4 ? 19 : 26) + (p.spacing || 0);
	// Narrow faces need a shorter turn so cheeks stay on the silhouette.
	const travel = i === 41 || i === 48 ? 9 : [35, 36, 43, 45, 47, 53].includes(i) ? 14 : 28;
	return { rise, distance, travel, eyeY: i === 14 && !p.frames ? -14 : 0 };
}
// Only these expressions own a movable mouth. Beaks and chosen
// mouths (including None) stay part of the face in every pose.
export function naturalMouth(p) {
	return (!p.mouth || p.mouth === "Natural") && p.shape !== 15 && p.shape !== 20 && p.shape !== 64;
}
class Scene {
	constructor() {
		this.matrix = [1, 0, 0, 1, 0, 0];
		this.stack = [];
		this.globalAlpha = 1;
		this.layers = {};
		this.layer("body");
		this.clips = [];
		this.defs = [];
	}
	layer(name) {
		this.out = this.layers[name] ??= [];
	}
	// Native keyframes on older windows need each moving part and its
	// pivot separately. Carry the pivot through the same fit as the art.
	cue(name = "", x = 0, y = 0) {
		if (!this.animated) return;
		const key = "cue" + name;
		this.layer(key);
		const [a, b, d, e, tx, ty] = this.matrix;
		(this.pose.pivots ??= {})[key] = round2((tx + a * x + d * y) / 3.1) + "% " + round2((ty + b * x + e * y) / 3.1) + "%";
	}
	save() {
		this.stack.push([this.matrix, this.globalAlpha, this.clips]);
	}
	restore() {
		[this.matrix, this.globalAlpha, this.clips] = this.stack.pop();
	}
	getTransform() {
		return this.matrix;
	}
	setTransform(m) {
		this.matrix = m;
	}
	translate(x, y) {
		const [a, b, c, d, e, f] = this.matrix;
		this.matrix = [a, b, c, d, e + a * x + c * y, f + b * x + d * y];
	}
	scale(x, y) {
		const [a, b, c, d, e, f] = this.matrix;
		this.matrix = [a * x, b * x, c * y, d * y, e, f];
	}
	rotate(t) {
		const [a, b, c, d, e, f] = this.matrix,
			k = Math.cos(t),
			s = Math.sin(t);
		this.matrix = [a * k + c * s, b * k + d * s, c * k - a * s, d * k - b * s, e, f];
	}
	transform() {
		return "matrix(" + this.matrix.map((n) => Math.round(n * 10000) / 10000).join(" ") + ")";
	}
	clip(shape) {
		const id = "c" + this.defs.length;
		this.defs.push('<clipPath id="' + id + '">' + shape + "</clipPath>");
		this.clips = this.clips.concat(id);
	}
	shape(tag, color, width = 0) {
		if (!color || this.globalAlpha < 0.004) return;
		let opacity = this.globalAlpha;
		if (color.startsWith("#") && color.length === 9) {
			opacity *= parseInt(color.slice(7), 16) / 255;
			color = color.slice(0, 7);
		}
		let svg =
			tag.replace(/-?\d+\.\d{3,}/g, (v) => round2(Number(v))) +
			' transform="' +
			this.transform() +
			'" ' +
			(width ? 'fill="none" stroke="' + color + '" stroke-width="' + width + '"' : 'fill="' + color + '"') +
			(opacity < 1 ? ' opacity="' + round2(opacity) + '"' : "") +
			"/>";
		for (const id of this.clips) svg = '<g clip-path="url(#' + id + ')">' + svg + "</g>";
		this.out.push(svg);
	}
}
// Keep the drawing, moving pivots and the resting thumbnail in the same frame.
export function proportions(p) {
	return p.build === "Tiny" ? [0.78, 0.78] : p.build === "Round" ? [1.06, 0.87] : p.build === "Tall" ? [0.82, 1.05] : [1, 1];
}
export function hasTail(p) {
	return (
		p.tail === "Brush" ||
		p.tail === "Curl" ||
		((!p.tail || p.tail === "Natural") && [12, 19, 22, 23, 24, 26, 27, 28, 29, 30, 31, 32, 33].includes(p.shape))
	);
}
export function headOffset(p) {
	const i = p.shape;
	const scarf = p.neck === 11 || p.neck === 17 || p.neck === 23 || p.extra === 11;
	if (i === 18 || p.crest === "Antlers") return scarf ? 13 : 26;
	const high = [3, 5, 7, 8, 10, 12, 13, 14, 15, 20, 21, 22, 29, 30, 31].includes(p.extra);
	return (
		(i === 13 ? 16 : i === 1 || i === 7 ? 6 : i === 11 ? 4 : 0) +
		(i !== 13 && high ? 16 : 0) +
		(i === 19 || i === 22 || i === 29 || i === 33 ? 9 : 0) -
		(scarf ? 13 : 0)
	);
}
function hatFit(p, top, w) {
	const i = p.shape;
	const frog = i === 14;
	const fork = i === 18 || p.crest === "Antlers" || p.crest === "Horns";
	const ears =
		p.crest === "Cat ears" ||
		p.crest === "Round ears" ||
		((p.crest === "Natural" || !p.crest) && ((i >= 24 && i <= 33) || [12, 13, 16, 17, 19, 22, 23].includes(i)));
	const narrow = [1, 7, 10, 11].includes(i);
	const seat = -top + (frog ? 5 : i === 5 || i === 6 ? 10 : top * 0.22);
	const width = (w / 86) * (narrow ? 0.81 : frog ? 1.04 : fork ? 0.76 : ears ? 0.88 : 1);
	return { seat, width, frog };
}
// Leave room for a turned, oversized accessory near the edge of the head.
export function accessorySize(p) {
	if (p.frames && (p.framesAngle || p.framesOffsetX || p.framesOffsetY || p.framesScale > 100)) return 520;
	if (!p.jacket && !p.extra && !p.neck && !p.audioGear && !p.charm) return 310;
	// A raised Santa hat can swing past the top corner at full tilt.
	if ([29, 30, 31].includes(p.extra) && (p.angle || p.scale > 100 || p.offsetX || p.offsetY)) return 520;
	if (p.extra === 20 && p.angle && p.scale > 100 && p.offsetY < 0) return 520;
	// At full tilt the far corner of a cape sweeps below the feet.
	if (p.neck === 18 && p.neckAngle) return 520;
	if (
		["neck", "charm", "audioGear", "jacket"].some(
			(k) => p[k] && (p[k + "OffsetX"] || p[k + "OffsetY"] || p[k + "Angle"] || p[k + "Scale"] > 100),
		)
	)
		return 520;
	const edits = Number(!!(p.offsetX || p.offsetY)) + Number(!!p.angle) + Number(p.scale > 100);
	return edits > 1 ? 454 : edits ? 390 : 310;
}
export function portrait(p, mode, split, part = "") {
	const scene = new Scene();
	scene.split = !!split;
	scene.rig = split === "motion";
	scene.animated = split === "activity";
	draw(
		scene,
		p,
		mode === 2 ? 0.94 : 0,
		Array.from({ length: 15 }, (_, i) => +(mode === i + 1)),
		0,
		0,
		part,
	);
	// Rotated accessories can extend beyond the body canvas. Preserve the
	// original coordinate system for the material shader and shoulder pivots.
	const size = accessorySize(p),
		inset = (310 - size) / 2;
	const viewBox = [inset, inset, size, size].join(" ");
	const style = ["Knit", "Felt", "Metallic", "Translucent"].includes(p.finish) ? p.finish : "Plush";
	const svg = (content, key) =>
		'<svg xmlns="http://www.w3.org/2000/svg" width="310" height="310" viewBox="' +
		(/^(neck|collar|outfit)/.test(key) || !split || split === "compose" ? viewBox : "0 0 310 310") +
		'"' +
		(/^(material|paw|ear|pip|ribbon|flame|tuft|wake|wisp|wind|gust|starlight|binary|orbit|toadstool|spines)/.test(key) &&
		["Jelly", "Matte", "Glossy"].includes(p.bodyFinish)
			? ' data-finish="' + p.bodyFinish + '"'
			: /^(neck|collar)/.test(key) && (style !== "Plush" || split === "compose")
				? ' data-finish="' + style + '"' + (key === "neckBack" ? ' data-behind="1"' : "")
				: "") +
		' stroke-linejoin="round" stroke-linecap="round">' +
		(scene.defs.length && content.includes("clip-path=") ? "<defs>" + scene.defs.join("") + "</defs>" : "") +
		content +
		"</svg>";
	const parts = Object.entries(scene.layers).filter(([, v]) => v.length);
	// The book and checklist are held in front. The laptop obscures the keyboard.
	if (!split && mode !== 5 && scene.layers.cue?.length && scene.layers.paws?.length) {
		const index = parts.findIndex(([key]) => key === "paws");
		parts.push(...parts.splice(index, 1));
	}
	return split
		? parts.map(([key, v]) => [key, svg(v.join(""), key), scene.pose])
		: [["body", svg(parts.map(([, v]) => v.join("")).join(""))]];
}
// The canvas bake and the native vector fallback share the same contours.
// Each side is drawn in mirrored coordinates with the hinge inside the coat.
export function penguinArt(path, oval, tone) {
	return {
		body: "M0 -94C55 -94 84 -47 84 16C84 66 53 90 0 90C-53 90 -84 66 -84 16C-84 -47 -55 -94 0 -94Z",
		bib: "M0 -39C-20 -65 -60 -57 -64 -10C-70 49 -48 76 0 76C48 76 70 49 64 -10C60 -57 20 -65 0 -39Z",
		back(p, side, layer) {
			layer("body");
			if (side === 1 && (!p.crest || p.crest === "Natural") && ![1, 3, 4, 5, 7, 8, 10, 20, 21, 22].includes(p.extra)) {
				path("M-15 -85C-17 -96 -7 -111 7 -111C17 -111 4 -102 4 -98C24 -111 34 -99 12 -88Z", p.color);
			}
			layer("fin" + side);
			path("M64 -9C90 -11 116 33 110 52C105 67 72 41 65 21Q54 -6 64 -9Z", tone(p.color, -0.21));
			layer("foot" + side);
			oval(37, 86, 23, 13, "#f68b23", 0.21);
			oval(37, 84, 22, 12, "#ffb42f", 0.21);
		},
		face(p) {
			if (!p.mark || p.mark === "None") {
				for (const s of [-1, 1]) oval(46 * s, 17, 10, 5.5, "#ff817790");
			}
			path("M-15 14Q0 4 15 14Q7 26 0 26Q-7 26 -15 14Z", "#e66a21");
			path("M-15 14C-15 9 -7 6 0 6S15 9 15 14Q15 17 0 20Q-15 17 -15 14Z", "#ffab1c");
			oval(-4, 10, 4, 1.7, "#ffdf79", -0.24);
		},
	};
}
function painter() {
	const penguin = penguinArt(path, oval, tone);
	const { sin, cos, PI, sqrt, max, min, abs, round, hypot } = Math,
		tau = PI * 2;
	const sat = (x) => min(1, max(0, x)),
		ease = (x) => sat(x) ** 2 * (3 - 2 * sat(x));
	const black = "#211d27",
		ivory = "#fffaf0";
	let stretch, trouble, excited, curious, surprise, relieved, confused;
	let c, t, size, pose, turn, tilt, sleep, wink, kick, play;
	let gaze = 0;
	function local(x, y, a, sx, sy, fn) {
		c.save();
		c.translate(x, y);
		c.rotate(a);
		c.scale(sx, sy);
		fn();
		c.restore();
	}
	function path(d, color, width = 0) {
		c.shape('<path d="' + d + '"', color, width);
	}
	function oval(x, y, w, h, color, a = 0) {
		c.last = '<ellipse cx="' + x + '" cy="' + y + '" rx="' + w + '" ry="' + h + '"';
		if (a) local(x, y, a, 1, 1, () => oval(0, 0, w, h, color));
		else c.shape(c.last, color);
	}
	function box(x, y, w, h, r, color) {
		c.shape(
			'<rect x="' + (x - w / 2) + '" y="' + (y - h / 2) + '" width="' + w + '" height="' + h + '" rx="' + Math.min(r, w / 2, h / 2) + '"',
			color,
		);
	}
	const paths = [
		"",
		"M-90 30L-30 -72Q0 -121 30 -72L90 30Q119 82 57 82H-57Q-119 82 -90 30Z",
		"",
		"M-55 68 C-119 66 -123 -20 -76 -34 C-73 -77 -11 -106 24 -60 C58 -70 76 -43 75 -22 C120 -2 104 67 57 68Z",
		"",
		"M0 94C-16 94 -91 15 -95 -22 C-103 -84 -36 -104 0 -60 C36 -104 103 -84 95 -22 C91 15 16 94 0 94Z",
		"M0 -57C71 -111 102 -53 80 -5C127 75 61 101 0 65C-61 101 -127 75 -80 -5C-102 -53 -71 -111 0 -57Z",
		"M-81 24 C-81 -21 -57 -12 -52 -52 C-42 -113 42 -113 52 -52 C57 -12 81 -21 81 24 C81 120 -81 120 -81 24Z",
		"",
		"M-77 -58 Q-73 -74 -54 -78L20 -93 Q40 -97 53 -81 L90 -33 Q99 -22 94 -4 L76 61Q72 75 54 78L-19 93Q-39 98 -52 82L-90 38Q-102 24 -97 7Z",
		"M-80 -25 L-24 -84 Q0 -108 24 -84 L80 -25 Q105 0 80 25L24 84Q0 108 -24 84L-80 25Q-105 0 -80 -25Z",
		"M-21 -79 Q0 -120 21 -79 L37 -47 L76 -41 Q118 -36 87 -5 L58 21 L65 62 Q71 103 30 82 L0 66 L-30 82 Q-71 103 -65 62 L-58 21 L-87 -5 Q-118 -36 -76 -41 L-37 -47Z",
	];
	// Keep the animated pieces in the very same painter as the gallery.
	// In stills they are painted directly into the silhouette, in draw order.
	function collection(p, b, mask = false) {
		const i = p.shape,
			dark = tone(b, -0.29),
			light = tone(b, 0.39),
			cream = "#fff2cf",
			gold = "#ffc336",
			rose = "#fa8194",
			cocoa = "#502f35",
			blue = "#393654";
		const piece = (k) => {
			if (c.rig && !mask) c.layer(k);
		};
		const main = () => piece("material");
		const mirror = (fn) => {
			for (const s of [-1, 1]) local(0, 0, 0, s, 1, () => fn(s));
		};
		const hat = [3, 7, 8, 12, 13, 14, 15, 20, 21, 22, 29, 30, 31].includes(p.extra);
		const roundness = (p.roundness ?? 50) / 100,
			n = p.lobes ?? 6;
		const gloss = (x, y) => {
			oval(x, y, 12, 5, "#ffffff91", -0.62);
			oval(x + 14, y - 9, 3, 3, "#ffffffc9");
		};
		function radial(n, outer, inner) {
			const pts = Array.from({ length: n * 2 }, (_, k) => {
				const a = (PI * k) / n - PI / 2,
					r = k % 2 ? inner : outer;
				return [cos(a) * r, sin(a) * r];
			});
			const blend = (a, b) => a.map((x, k) => round2(x + (b[k] - x) * (0.08 + 0.4 * roundness))).join(" ");
			let d = "";
			pts.forEach((a, j) => {
				d +=
					(j ? "L" : "M") +
					blend(a, pts[(j + pts.length - 1) % pts.length]) +
					"Q" +
					a.map(round2).join(" ") +
					" " +
					blend(a, pts[(j + 1) % pts.length]);
			});
			path(d + "Z", b);
		}
		function dotRing(x, y, r, count, color) {
			for (let j = 0; j < count; j++) oval(x + cos((tau * j) / count) * r, y + sin((tau * j) / count) * r, 4, 4, color);
		}
		if (i === 34) {
			box(0, 2, 172, 157, 22 + 56 * roundness, b);
			path("M-57 -41Q-50 -54 -32 -54", "#ffffff80", 8);
			oval(-20, -54, 3, 3, ivory);
		} else if (i === 35) {
			mirror((s) => {
				piece("pip" + s);
				oval(68, 18, 39, 39, s < 0 ? light : dark);
			});
			main();
			oval(0, -5, 65, 65, b);
			gloss(-36, -48);
		} else if (i === 36) {
			// The two returns of the ribbon tuck underneath the central bead.
			mirror((side) => {
				piece("ribbon" + side);
				local(0, 0, 0.26 * side, 1, 1, () => {
					path("M15 20C65 74 104 47 104 0C104 -47 65 -74 15 -20", tone(b, -0.14), 30);
					path("M104 0C104 -47 65 -74 15 -20", b, 30);
					path("M67 -46Q87 -48 95 -28", light, 6);
				});
			});
			main();
			oval(0, 0, 70, 71, b);
			oval(0, -4, 66, 64, tone(b, 0.45));
			gloss(-37, -46);
		} else if (i === 37) {
			path("M-94 6C-86 -44 -6 -100 46 -73C91 -50 114 36 71 62C24 90 -110 101 -94 6Z", b);
			for (const [x, y, r] of [
				[-57, 39, 9],
				[-42, 51, 5],
				[54, -36, 7],
				[65, -23, 4],
			])
				oval(x, y, r, r, dark);
		} else if (i === 38) {
			oval(0, 0, 72, 72, b);
			for (let j = 0; j < n; j++) {
				const a = (tau * j) / n;
				oval(63 * cos(a), 63 * sin(a), 24 + 58 / n, 26 + 58 / n, b, a);
			}
		} else if (i === 39) {
			path("M-58 -66C5 -111 118 -47 74 31S-76 90 -84 13S11 -91 62 -43", dark, 32);
			path("M-69 -53C-8 -125 127 -32 68 44C28 94 -63 71 -74 20C-85 -35 -7 -64 50 -22C99 14 45 101 -18 77", b, 34);
			oval(0, 0, 66, 49, light);
			path("M-88 -5Q-47 -78 44 -45", b, 26);
			path("M-86 -13Q-63 -51 -14 -54", light, 6);
		} else if (i === 40) {
			radial(n, 119, 63);
			oval(0, 0, 60, 59, b);
			gloss(-35, -38);
		} else if (i === 41) {
			// One uninterrupted crescent. Leave enough depth below the inner
			// arc to carry the cheek even at the end of a head turn.
			path("M20 -95C-36 -101 -89 -58 -89 -2C-89 51 -47 92 9 92C58 92 99 61 111 14Q115 0 101 1C56 4 24 -39 34 -81Q37 -94 20 -95Z", b);
			path("M-69 -28Q-59 -60 -23 -73", light, 9);
			oval(-9, -77, 4, 4, cream);
			oval(-49, 49, 10, 8, tone(b, -0.14), 0.59);
			oval(-30, 62, 5, 4, tone(b, -0.16), 0.3);
			oval(52, 48, 6, 5, tone(b, -0.12), -0.48);
			if (!mask && !hat && !p.audioGear && p.extra !== 1) {
				piece("starlight");
				star(79, -50, 24, gold);
				star(79, -50, 12, cream);
				star(104, -75, 8, light);
				star(58, -74, 6, gold);
				main();
			}
		} else if (i === 42) {
			piece("orbitBack");
			path("M-120 31C-152 -7 98 -75 119 -33", gold, 13);
			main();
			oval(0, 0, 83, 83, b);
			path("M-61 -50Q-27 -45 9 -67Q-14 -76 -42 -64", light);
			piece("orbitFront");
			path("M-120 31C-100 73 151 5 119 -33", gold, 13);
			path("M-97 45Q-45 50 7 32", cream, 4);
			main();
		} else if (i === 43) {
			// Keep the trail behind the star. The strands share one tip
			// and a root inside the silhouette, even when the star turns.
			if (!mask) {
				piece("wake");
				path("M-12 -45C18 -70 88 -50 117 -105Q124 -117 124 -103C122 -40 91 4 28 29Z", "#a585ff");
				path("M-17 -40C21 -68 93 -53 117 -105Q124 -117 123 -103C115 -52 73 -16 12 -5Z", "#ff85ac");
				path(
					"M-22 -43C18 -76 90 -50 117 -105Q123 -116 121 -105C100 -51 49 -44 8 -19Z",
					p.coat && p.coat !== "#fff0c9" ? p.coat : "#ffdc68",
				);
				piece("wakeStar");
				star(108, 22, 12, gold);
				star(124, 4, 6, cream);
				piece("wakeDust");
				star(72, -91, 11, gold);
				main();
			}
			// Draw the entire face on one rounded five-point contour.
			path(
				"M-20 -70Q0 -106 20 -70L35 -44L70 -37Q106 -30 77 -1L55 22L60 54Q65 95 28 76L0 63L-31 76Q-67 91 -61 52L-56 21L-80 -3Q-105 -32 -72 -37L-36 -43Z",
				b,
			);
			if (!hat) path("M-18 -52Q-8 -75 -2 -74", light, 7);
		} else if (i === 44) {
			piece("binary");
			oval(24, -17, 81, 81, gold);
			dotRing(24, -17, 96, 16, gold);
			main();
			oval(-11, 6, 80, 80, b);
			path("M-32 74Q44 77 61 3", light, 5);
		} else if (i === 45) {
			// One continuous outer flame. Its feet stay behind the warm core
			// as the tip leans, so a flicker never exposes a straight seam.
			piece("flame");
			// Flatten the crest under a hat or a headband. Keep the lower
			// contour unchanged so the face and the scarf stay seated.
			if ([1, 3, 7, 8, 12, 13, 14, 15, 20, 21, 22, 29, 30, 31].includes(p.extra) || (p.audioGear && p.audioGear !== 4)) {
				path(
					"M0 86C-60 86 -97 48 -84 -9C-80 -27 -67 -31 -66 -48Q-57 -45 -52 -37C-42 -79 37 -87 51 -39Q64 -42 66 -54C100 -10 103 86 0 86Z",
					b,
				);
				path("M-51 30Q-75 -2 -60 -31Q-51 -15 -38 -26Q-20 -58 0 -62Q38 -51 36 -23Q56 -22 63 -38Q79 -5 52 38Z", "#ff9229");
			} else {
				path(
					"M0 86C-60 86 -97 48 -84 -9C-79 -30 -65 -44 -68 -61C-49 -55 -52 -27 -40 -36C-33 -43 -43 -73 -12 -97Q10 -114 12 -121C10 -96 46 -86 44 -48C43 -31 61 -40 62 -62C102 -16 103 86 0 86Z",
					b,
				);
				path("M-51 30Q-75 -2 -60 -31Q-51 -15 -38 -26C-22 -39 -23 -62 -4 -84C-3 -57 39 -48 36 -23Q56 -22 63 -38Q79 -5 52 38Z", "#ff9229");
			}
			main();
			path("M0 73C-39 73 -68 51 -65 15C-61 -27 -20 -11 -12 -52C2 -25 35 -36 47 -7Q55 3 60 -10C78 36 55 73 0 73Z", "#ffcd52");
			path("M-28 56Q-14 63 4 61", "#fff3b682", 5);
			oval(14, 59, 2.6, 2.6, "#fff3b682");
		} else if (i === 46) {
			path("M-10 -104Q0 -121 10 -104C37 -60 83 -25 81 15C79 112 -78 112 -81 15C-83 -25 -37 -60 -10 -104Z", b);
			gloss(-49, -26);
			path("M23 62Q48 55 57 36", light, 6);
		} else if (i === 47) {
			// The two curls start inside the cloud and roll into the wind.
			if (!mask) {
				piece("gust");
				path("M-20 -10C-65 22 -102 45 -122 10C-128 45 -96 72 -49 64L-13 58Z", tone(b, -0.14));
				path("M-110 33Q-96 52 -68 47Q-96 60 -110 33Z", light);
				piece("wisp");
				if (!hat) {
					path("M-54 -17C-55 -79 6 -64 18 -87C24 -98 3 -103 -2 -91C-9 -109 28 -120 42 -94C60 -61 25 -49 20 -21Z", b);
					path("M-15 -60Q34 -79 25 -95Q44 -78 -15 -60Z", light);
				}
				piece("wind");
				path(
					"M-42 10C-72 13 -116 -1 -122 -34C-128 -68 -92 -80 -78 -58C-71 -45 -83 -36 -94 -40C-86 -49 -96 -57 -103 -50C-116 -37 -88 -15 -45 -27Z",
					b,
				);
				path("M-111 -31Q-103 -19 -84 -15", light, 5);
				main();
			}
			path("M-76 17C-86 -10 -69 -37 -42 -39C-34 -76 33 -78 47 -34C77 -37 101 17 68 45Q47 63 27 61C3 83 -64 75 -76 17Z", b);
			path("M-46 41Q-10 62 26 43C35 50 60 46 72 25Q61 56 29 54Q-13 83 -46 41Z", light);
			path("M-23 -41Q-15 -51 -1 -51", "#ffffffa0", 7);
			oval(11, -49, 3, 3, ivory);
		} else if (i === 48) {
			// The broad middle is part of the bolt, with the same diagonal
			// running from the crown to the lower left corner.
			const crown = hat ? "M-43 -64Q-27 -88 7 -88Q63 -87 53 -58L49 -47" : "M-32 -85Q-25 -99 -9 -99H67Q90 -99 79 -81L54 -45";
			path(crown + "Q49 -38 58 -38H84Q106 -38 93 -20L-24 109Q-43 128 -38 103L-27 52Q-25 43 -34 43H-82Q-104 43 -94 23Z", b);
			if (!hat) {
				path("M-15 -78Q-12 -84 -4 -84H26", light, 8);
				oval(41, -84, 4, 4, cream);
			}
			path("M-24 87L-15 49", light, 5);
		} else if (i === 49) {
			path("M-83 -38L-36 -93H38L88 -32L74 45L5 96L-69 57Z", b);
			path("M-83 -38L-36 -93L-43 -36L-69 57Z M74 45L5 96L38 44L88 -32Z", dark);
			path("M-43 -36L-36 -93H38L6 -43Z M38 -93L88 -32L57 -27Z M-69 57L38 44L5 96Z", light);
			star(-42, -42, 16, ivory);
		} else if (i === 50) {
			path("M-78 -20C-115 -47 -90 -91 0 -91S115 -47 78 -20V56Q78 81 55 81H-55Q-78 81 -78 56Z", b);
			path("M-65 -27C-103 -65 -40 -77 0 -77S103 -65 65 -27V52Q65 67 47 67H-47Q-65 67 -65 52Z", cream);
			box(15, -53, 42, 28, 7, gold);
			box(15, -57, 42, 24, 7, "#ffe572");
			for (const x of [-43, -32, 39]) oval(x, 44 + sin(x) * 6, 4, 4, "#da884c");
		} else if (i === 51) {
			path("M12 -56L29 -114H59", rose, 14);
			path("M-75 -61H75L60 66Q60 84 40 84H-40Q-60 84 -60 66Z", b);
			box(0, -60, 166, 22, 11, "#ffedf1");
			path("M-59 -32L-54 24", "#ffffff9f", 6);
			piece("pearls");
			for (let j = 0; j < 7; j++) oval(15 * (j - 3), j % 2 ? 46 : 64, 10, 10, cocoa);
			main();
		} else if (i === 52) {
			box(0, 5, 165, 158, 28, dark);
			box(0, -4, 170, 156, 28, b);
			box(0, -13, 142, 105, 22, blue);
			box(0, -11, 128, 90, 17, "#b1f5d0");
			box(-32, 55, 48, 8, 4, dark);
			oval(43, 55, 7, 7, "#ffcc54");
			oval(23, 55, 5, 5, rose);
		} else if (i === 53) {
			oval(0, 0, 94, 94, b);
			for (let r = 60; r <= 88; r += 7) c.shape('<circle r="' + r + '"', light, 1.3);
			path("M-86 -23L-55 -16L-39 -41L-61 -65ZM86 23L55 16L39 41L61 65Z", "#ffffff52");
			oval(0, 0, 54, 54, rose);
			oval(0, 0, 46, 46, "#ffc58d");
		} else if (i === 54) {
			path("M60 -36C135 -57 133 20 65 26", dark, 20);
			path("M-80 -51H80Q85 75 25 77H-25Q-85 75 -80 -51Z", b);
			oval(0, -51, 80, 18, cream);
			oval(0, -51, 69, 11, cocoa);
			path("M-42 -51Q0 -68 40 -50Q4 -38 -22 -51", cream, 4);
			piece("steam");
			for (const x of [-20, 12]) local(x, -77, 0, 1, 1, () => path("M0 0C16 -17 -15 -21 1 -39", "#c2b4a5ae", 6));
			main();
		} else if (i === 55) {
			box(0, 0, 168, 168, 14 + 42 * roundness, b);
			mirror(() => {
				for (const y of [-47, 47]) oval(47, y, 12, 12, cream);
			});
		} else creature(p, b, piece, mirror);
		main();
	}
	function creature(p, b, piece, mirror) {
		const i = p.shape,
			d = tone(b, -0.33),
			u = tone(b, 0.43),
			cream = "#fff2dc",
			cocoa = "#59333b";
		const ears = !p.crest || p.crest === "Natural";
		const earColor = p.earColor && p.earColor !== "auto" ? p.earColor : b;
		if (i === 58 && (!p.tail || p.tail === "Natural")) {
			piece("bandit");
			path("M37 49Q116 90 109 -14", d, 36);
			for (let j = 0; j < 3; j++) oval(107 - j * j * 5.7, 2 + j * 23, 19, 7, cream, j * 0.48);
		}
		if (i === 61) {
			piece("spines");
			let quills = "M-87 39";
			for (let j = 0; j <= 18; j++) {
				const a = 2.85 + j * 0.205;
				quills += "L" + round2(cos(a) * (j % 2 ? 109 : 93)) + " " + round2(sin(a) * (j % 2 ? 107 : 92));
			}
			path(quills + "Z", d);
			oval(0, 0, 96, 92, b);
		}
		if (ears)
			mirror((s) => {
				piece("tuft" + s);
				if (i === 65) {
					for (let j = -1; j < 2; j++)
						local(69, -7, 0.75 * j, 1, 1, () => {
							path("M-9 0Q17 -18 46 -2Q21 21 -9 0", "#fc527d");
							path("M4 0L38 -1", "#ffcad3", 4);
						});
				} else if (i === 66) {
					path("M21 -41Q50 -57 59 -101Q77 -60 62 -34", cream);
					path("M52 -26Q93 -63 112 -46Q97 -42 101 -28Q89 -34 89 -13Q78 -21 66 6", d);
					path("M62 -23L96 -42L73 -14", u);
				} else if (i === 69) {
					path("M27 -60Q28 -92 45 -101", d, 7);
					oval(46, -102, 13, 13, b);
					oval(43, -106, 5, 4, cream);
				} else if (i === 58) {
					path("M31 -45Q40 -82 77 -87Q94 -52 71 -22", earColor);
					path("M44 -49Q55 -71 71 -75Q80 -55 64 -36", "#454052");
				} else if ([56, 57, 60, 62, 63].includes(i)) {
					const r = i === 60 ? 38 : i === 62 ? 25 : i === 63 ? 20 : 16;
					oval(62, -56, r, r, earColor !== b ? earColor : i === 60 ? b : d);
					oval(62, -56, r * 0.69, r * 0.69, i === 60 ? cream : i === 62 ? "#fb9b92" : cocoa);
				}
			});
		piece("material");
		if (i === 67) {
			path("M-83 69V-5C-83 -121 84 -121 84 -5Q82 52 99 67Q88 92 64 74Q48 58 33 76Q18 94 1 76Q-17 58 -31 76Q-47 93 -64 75Q-77 63 -83 69", b);
			oval(-47, -54, 14, 6, "#ffffffaa", -0.7);
		} else if (i === 68) {
			box(0, 23, 139, 118, 53, b);
			piece("toadstool");
			path("M-98 -22C-76 -137 74 -137 99 -26Q108 -2 76 -2Q0 -34 -76 -2Q-105 4 -98 -22", "#f05244");
			for (const [x, y, r] of [
				[0, -64, 21],
				[-62, -42, 14],
				[62, -42, 14],
				[42, -80, 7],
				[-39, -83, 7],
			])
				oval(x, y, r, r * 0.95, cream);
		} else if (i === 69) {
			path("M0 -82C140 -82 88 48 15 79Q0 85 -15 79C-88 48 -140 -82 0 -82Z", b);
			for (let j = -1; j <= 1; j++) oval(j * 14, -52 + 3 * abs(j), 4, 6, d, j * 0.31);
		} else {
			const w = [94, 87, 91, 88, 88, 81, 90, 98, 80, 90, 85][i - 56],
				h = i === 56 ? 69 : i === 61 ? 70 : i === 65 ? 64 : 77;
			oval(0, i === 61 ? 9 : 0, w, h, i === 61 ? "#ffd4a4" : b);
			if (i === 57 || i === 59 || i === 58) oval(0, 8, w * 0.86, 60, cream);
			if (i === 58 || i === 59)
				mirror(() => {
					oval(40, -6, 40, 23, i === 58 ? "#494359" : "#955942", i === 58 ? -0.29 : 0.54);
				});
			if (i === 62 || i === 63) mirror(() => oval(32, 31, 45, 35, cream));
			if (i === 63) {
				oval(-39, -20, 47, 49, "#683f3a");
				path("M-13 -74Q-5 -46 -15 -18Q-33 14 0 29Q30 15 18 -11Q0 -38 18 -75Z", cream);
			}
			if (i === 65) for (let j = -1; j < 2; j++) oval(12 * j, -42 + abs(j) * 3, 3, 3, "#ee638a");
			if (i === 64 || i === 66) path("M-20 -63Q-25 -85 -43 -93Q-15 -95 0 -79Q11 -91 32 -86Q18 -75 15 -60", b);
			if (i === 66)
				mirror(() => {
					oval(45, -46, 6, 8, d, 0.6);
					oval(60, -35, 4, 5, d);
				});
		}
	}
	function newFace(p, natural) {
		const i = p.shape,
			cream = "#fff1d2",
			brown = "#502e32",
			pink = "#ff8292";
		const animal = i >= 56 && i <= 63;
		if (i === 56) oval(0, 24, 37, 29, "#e8ac75");
		if (i === 57 || i === 58 || i === 62 || i === 63) for (const s of [-1, 1]) oval(s * 10, 24, 18, 15, cream);
		if (i === 64) {
			path("M-22 18Q-19 13 0 11Q19 13 22 18Q10 31 0 31Q-10 31 -22 18", "#ef7820");
			oval(0, 18, 22, 7, "#ff9835");
		}
		if (i === 66) {
			oval(0, 23, 29, 15, "#c5efae");
			for (const s of [-1, 1]) oval(s * 9, 21, 3, 4, brown);
		}
		if (animal) {
			if (!p.nose || p.nose === "Natural") {
				if (i === 60) oval(0, 13, 13, 18, "#403340");
				else oval(0, 20, i === 56 ? 16 : i === 62 ? 7 : 10, i === 56 ? 11 : 7, i === 62 ? pink : brown);
				oval(-3, 17, 3, 2, "#ffffff91");
			}
			if (i === 57 && (!p.whiskers || p.whiskers === "Natural"))
				for (const s of [-1, 1]) local(0, 0, 0, s, 1, () => path("M18 23L41 17M19 28L42 31", brown, 2));
		}
		const smallCheeks = [36, 41, 43, 45, 47, 48].includes(i);
		if (!p.mark || p.mark === "None")
			for (const s of [-1, 1])
				oval(
					s * (i === 53 ? 32 : [35, 36, 41, 47, 48].includes(i) ? 38 : i === 45 ? 40 : 47),
					smallCheeks ? 17 : 15,
					i === 53 ? 6 : smallCheeks ? 9 : 10,
					5,
					i === 45 ? "#ff7854" : "#ff738889",
				);
		if (natural && i !== 64)
			path(
				animal ? "M-10 33Q0 41 10 33" : i === 66 ? "M-12 38Q0 46 12 38" : "M-9 18Q0 27 9 18",
				i === 52 || i === 45 ? black : rgb(p.color).reduce((a, b) => a + b, 0) < 220 ? ivory : black,
				3.5,
			);
	}
	function silhouette(i, color, profile, mask = false) {
		if (i >= 34) return collection(profile, color, mask);
		if (i === 29) return path("M0 -74C54 -74 80 -43 78 -6C78 46 45 68 0 68C-45 68 -78 46 -78 -6C-80 -43 -54 -74 0 -74Z", color);
		if (i === 33)
			return path(
				"M0 -78Q68 -78 88 -24L101 -13L92 -11L102 3L93 4L98 22L89 19Q92 45 65 61L66 53Q47 78 0 78Q-47 78 -66 53L-65 61Q-92 45 -89 19L-98 22L-93 4L-102 3L-92 -11L-101 -13L-88 -24Q-68 -78 0 -78Z",
				color,
			);
		if (i === 31) return path("M0 -68C62 -68 94 -26 94 9C94 53 54 72 0 72C-54 72 -94 53 -94 9C-94 -26 -62 -68 0 -68Z", color);
		if (i === 32) return path("M0 -75C50 -75 83 -43 83 2Q83 71 0 71Q-83 71 -83 2C-83 -43 -50 -75 0 -75Z", color);
		if (i === 24)
			return path(
				"M0 -78C58 -78 83 -37 83 -2Q83 6 92 14Q89 19 83 21L88 30Q85 33 79 34Q69 77 0 77Q-69 77 -79 34Q-85 33 -88 30L-83 21Q-89 19 -92 14Q-83 6 -83 -2C-83 -37 -58 -78 0 -78Z",
				color,
			);
		if (i === 25) return path("M0 -65C46 -65 81 -44 91 -9C108 41 74 69 0 69C-74 69 -108 41 -91 -9C-81 -44 -46 -65 0 -65Z", color);
		if (i === 26)
			return path(
				"M0 -71C53 -71 79 -40 87 -8Q92 11 98 16L89 17L93 25Q74 74 0 74Q-74 74 -93 25L-89 17L-98 16Q-92 11 -87 -8C-79 -40 -53 -71 0 -71Z",
				color,
			);
		if (i === 27) return path("M0 -81C53 -81 80 -41 80 5Q80 79 0 79Q-80 79 -80 5C-80 -41 -53 -81 0 -81Z", color);
		if (i === 28) return path("M0 -69C56 -69 71 -41 79 -9C104 55 54 71 0 71C-54 71 -104 55 -79 -9C-71 -41 -56 -69 0 -69Z", color);

		if (i === 0) oval(0, 0, 94, 94, color);
		else if (i === 2) box(0, 0, 198, 134, 67, color);
		else if (i === 4 || i === 8) {
			let n = i === 4 ? 7 : 12;
			oval(0, 0, 82, 82, color);
			for (let j = 0; j < n; j++) {
				const a = (j * tau) / n - 0.5 * PI,
					r = n === 7 ? 60 : 72;
				oval(r * cos(a), r * sin(a), n === 7 ? 37 : 25, n === 7 ? 37 : 25, color);
			}
		} else if (i < 12) path(paths[i], color);
		else if (i === 15) path(penguin.body, color);
		else if (i === 18) path("M0 -77C55 -77 82 -39 82 7Q82 79 0 79Q-82 79 -82 7C-82 -39 -55 -77 0 -77Z", color);
		else if (i === 20) path("M0 -91C59 -91 86 -50 86 6C86 68 54 87 0 87C-54 87 -86 68 -86 6C-86 -50 -59 -91 0 -91Z", color);
		else if (i === 21) path("M0 -78C54 -78 96 -43 96 14C96 61 59 80 0 80C-59 80 -96 61 -96 14C-96 -43 -54 -78 0 -78Z", color);
		else if (i === 14) path("M0 -63C54 -63 90 -37 90 11C90 53 58 71 0 71C-58 71 -90 53 -90 11C-90 -37 -54 -63 0 -63Z", color);
		else if ([12, 19, 22, 23].includes(i))
			path("M0 -72C54 -72 77 -44 85 -11C97 37 67 75 0 75C-67 75 -97 37 -85 -11C-77 -44 -54 -72 0 -72Z", color);
		else path("M0 -77C52 -77 88 -42 88 11C88 55 58 78 0 78C-58 78 -88 55 -88 11C-88 -42 -52 -77 0 -77Z", color);
	}
	function rgb(color) {
		let n = parseInt(color.slice(1), 16);
		return [n >> 16, (n >> 8) & 255, n & 255];
	}
	function tone(color, k) {
		return (
			"rgb(" +
			rgb(color)
				.map((q) => round(k < 0 ? q * (1 + k) : q + (255 - q) * k))
				.join(",") +
			")"
		);
	}
	const bibs = {
		29: "M-53 3Q-26 19 -13 4Q0 -10 13 4Q26 19 53 3Q56 31 34 42L35 49L25 47L34 85H-34L-25 47L-35 49L-34 42Q-56 31 -53 3",
		30: "M-59 28C-41 20 -24 26 -15 4Q0 -32 15 4C24 26 41 20 59 28L40 43L47 46L35 53L42 83H-42L-35 53L-47 46L-40 43Z",
		33: "M-77 22L-62 24Q-60 2 -35 7L0 13L35 7Q60 2 62 24L77 22L55 38L61 43L39 52L45 60L20 84H-20L-45 60L-39 52L-61 43L-55 38Z",
		24: "M-52 18Q-38 36 -20 27Q0 36 20 27Q38 36 52 18Q49 43 37 48L43 50L31 59L40 90H-40L-31 59L-43 50L-37 48Q-49 43 -52 18Z",
		25: "M-128 10Q-52 28 -27 9C-9 -5 -11 -34 -6 -55Q0 -73 6 -55C11 -34 9 -5 27 9Q52 28 128 10V112H-128Z",
		26: "M-120 -4C-73 -4 -70 32 -32 14Q0 -7 32 14C70 32 73 -4 120 -4V100H-120Z",
		28: "M-45 83Q-41 27 0 43Q41 27 45 83Z",

		13: "M-55 100C-55 4 55 4 55 100Z",
		14: "M-72 102C-72 -7 72 -7 72 102Z",
		15: penguin.bib,
		17: "M-49 104C-45 11 45 11 49 104Z",
		21: "M-72 100C-65 2 65 2 72 100Z",
		19: "M-120 -11H-88C-49 -11 -31 12 0 12S49 -11 88 -11H120V112H-120Z",
		22: "M-120 15H-88Q-66 13 -61 -4C-53 -31 -19 -57 -11 -22Q-6 16 0 16Q6 16 11 -22C19 -57 53 -31 61 -4Q66 13 88 15H120V112H-120Z",
		23: "M41 -1Q73 -29 99 -6L91 24Q53 40 41 -1ZM-41 -1Q-73 -29 -99 -6L-91 24Q-53 40 -41 -1Z",
	};
	function fabric(i, color, p) {
		silhouette(i, color, p);
		// The coat shares the silhouette's transform and lighting. Only the
		// expression and gaze move on top of it as the head turns.
		const belly = p.bellyColor && p.bellyColor !== "auto";
		const bib = !c.rig && bibs[i];
		if (belly && !bibs[i]) {
			c.save();
			const start = c.out.length;
			silhouette(i, "white", p, true);
			c.clip(c.out.splice(start).join(""));
			oval(0, 73, 56, 40, p.bellyColor);
			c.restore();
		}
		if (i !== 31 && i !== 33 && !bib && (!p.pattern || p.pattern === "Solid")) return;
		c.save();
		const start = c.out.length;
		silhouette(i, "white", p, true);
		c.clip(c.out.splice(start).join(""));
		if (i === 31) {
			const [warm, cool] = calico(color);
			path("M-100 -77H-8C-5 -50 -17 -23 -43 -21C-76 -18 -56 16 -95 8Z", warm);
			path("M17 -75C-3 -44 36 -21 64 -23Q92 -21 103 3V-85Z", cool);
			oval(78, 52, 26, 25, warm);
			oval(-84, 43, 25, 19, cool);
		}
		if (i === 33) {
			path("M7 -84Q4 -53 0 -35Q-8 -52 -7 -84", color === "#8796b5" ? "#516081" : tone(color, -0.35));
			for (const x of [-1, 1])
				local(0, 0, 0, x, 1, () => {
					path(
						"M21 -83Q19 -57 13 -41Q28 -50 36 -81M98 -24L64 -12L99 -13M100 -1L70 4L96 11",
						color === "#8796b5" ? "#516081" : tone(color, -0.35),
					);
				});
		}
		const coat = p.coat || ivory;
		if (p.pattern === "Tuxedo") oval(0, 84, 60, 66, coat);
		if (p.pattern === "Patches") {
			oval(-66, -66, 54, 51, coat);
			oval(84, 58, 40, 42, coat);
		}
		if (p.pattern === "Stripes") for (let x = -64; x <= 64; x += 32) oval(x, -82, 9, 39, coat);
		if (p.pattern === "Blaze") path("M-22 -105H22Q6 -39 24 20L0 37L-24 20Q-6 -39 -22 -105", coat);
		if (p.pattern === "Bands") for (const y of [-62, 50]) path("M-112 " + y + "q112 24 224 0", coat, 15);
		if (p.pattern === "Saddle") oval(-66, -35, 57, 63, coat);
		if (p.pattern === "Hearts")
			for (const s of [-1, 1])
				for (const j of [-1, 1]) local(s * 51, j * 43, 0.2 * j, 1, 1, () => path("M0 10C-25 -3 -7 -16 0 -6C7 -16 25 -3 0 10", coat));
		if (p.pattern === "Speckles") {
			// Share one transform and clip across the dots, especially on a page of custom portraits.
			let dots = "";
			for (let x = -80; x <= 80; x += 32)
				for (let y = -80; y <= 80; y += 32) if (x * x + y * y > 3100) dots += "M" + (x - 5) + " " + y + "a5 5 0 1 0 10 0a5 5 0 1 0 -10 0Z";
			path(dots, coat);
		}
		if (bib) path(bib, belly ? p.bellyColor : i === 15 ? "#fff6de" : "#fff5df");
		c.restore();
	}
	function plush(x, y, w, h, color, a = 0) {
		oval(x, y, w, h, color, a);
	}
	function star(x, y, r, color) {
		local(x, y, 0, r, r, () => path("M0 -1Q.21 -.2 1 0Q.2 .22 0 1Q-.21 .2 -1 0Q-.2 -.21 0 -1", color));
	}
	// Pivot each natural tail as one piece, keeping the tip and bands joined.
	function naturalTail(i, b) {
		if (i === 29) {
			path("M54 38C95 66 126 17 106 -7", b, 13);
			path("M110 5L106 -7", "#fff4dc", 13);
			return;
		}
		if (i === 33) {
			path(
				"M40 44Q84 56 95 9L102 10Q110 -10 102 -32C124 -23 135 4 128 23L135 18Q128 83 40 56Z",
				b === "#8796b5" ? "#687797" : tone(b, -0.2),
			);
			path("M95 9L102 10Q110 -10 102 -32Q123 -22 128 1L115 -4L114 8L107 4L102 15Z", "#e6e9f6");
			return;
		}
		if (i >= 30) {
			path("M52 43Q95 66 110 25Q116 4 109 -16", i === 32 ? (b === "#ffe2b9" ? "#62414a" : points(b)[0]) : i === 31 ? calico(b)[0] : b, 23);
			if (i !== 32) path("M112 -5Q111 -10 109 -16", i === 31 ? calico(b)[1] : ivory, 23);
			return;
		}
		if (i === 24) {
			path("M43 45Q81 51 94 12Q101 18 100 21Q118 8 117 -18C140 10 126 54 97 64Q75 73 43 51Z", b === "#ffba46" ? "#e49435" : tone(b, -0.13));
			path("M87 56Q117 44 121 20Q125 59 83 64Z", b === "#ffba46" ? "#f9b848" : tone(b, 0.1));
			return;
		}
		if (i === 26) {
			path("M53 44C110 75 138 19 113 -7C93 -27 76 -1 89 12Q97 20 105 12", b === "#ee7534" ? "#dd6028" : tone(b, -0.15), 23);
			path("M110 -5C99 -18 79 -6 89 8Q95 17 103 9", "#fff2d6", 15);
			return;
		}
		if (i === 27 || i === 28) {
			path("M55 42Q117 84 126 15", i === 28 ? (b === "#87422f" ? "#64302a" : tone(b, -0.24)) : b, i === 28 ? 11 : 15);
			if (i === 27) path("M119 38L124 24", "#292735", 15);
			return;
		}

		if (i === 12) {
			path("M57 46Q118 55 109 -18", b, 22);
			if (b !== "#302e3b") path("M110 -8L109 -18", ivory, 22);
		} else if (i === 23) {
			path("M51 28C92 46 97 14 83 -22C73 -47 109 -59 118 -33C141 35 111 87 51 65Z", b);
			path("M86 -13Q104 -11 121 -23Q124 -13 125 -4Q107 6 89 4Z", "#713238");
			path("M88 16Q104 26 125 21Q123 33 117 42Q95 42 79 28Z", "#713238");
			path("M66 32Q65 54 81 69Q68 70 55 66L55 30Z", "#713238");
		} else {
			path("M44 50C76 28 65 1 95 -16Q110 -25 114 -41C135 20 112 88 44 50Z", b);
			path("M85 -7Q89 -12 95 -16Q110 -25 114 -41Q123 -15 121 10L112 2L105 10L101 -3L92 3Z", ivory);
		}
	}
	function calico(b) {
		return b === "#e9e7ef" ? ["#eba579", "#787889"] : ["#f49341", "#484151"];
	}
	function points(b) {
		if (b === "#eceaf5") return ["#505576", "#686d90"];
		if (b === "#f7e3ed") return ["#846277", "#a37f8a"];
		return ["#654149", "#82585a"];
	}
	function tail(p) {
		const i = p.shape,
			kind = p.tail || "Natural";
		if (!hasTail(p)) return;
		if (kind === "Natural") {
			if (c.rig) c.layer("brush");
			naturalTail(i, p.color);
			return;
		}
		// Custom brush and curl tails follow the root with a slight lag.
		const fluffy = kind === "Brush";
		let x = 49,
			y = 42;
		const wag = (i === 19 ? 0.37 : i === 22 ? 0.46 : 0.26) + (c.split ? 0 : 0.22 * excited + 0.25 * pose[2] + kick * 0.28);
		for (let j = 0; j < 19; j++) {
			const k = j / 18;
			const a = -0.04 - k * (kind === "Curl" ? 3.7 : 2.03) + wag * sin(t * 3.5 - k * 1.7);
			x += cos(a) * 5.2;
			y += sin(a) * 5.2;
			const r = (fluffy ? 10 + 11 * sin(k * 3.14) : 8) * (1 - 0.28 * k);

			oval(x, y, r, r, k > 0.77 ? ivory : p.color);
		}
	}
	function crest(p) {
		for (let side of [-1, 1])
			local(0, 0, 0, side, 1, () => {
				if (p.crest === "Horns") path("M36 -56Q63 -66 65 -110Q99 -71 64 -33Z", "#ffd087");
				if (["Floppy", "Folded", "Pointed", "One up"].includes(p.crest)) {
					const up = p.crest === "Pointed" || (p.crest === "One up" && side === 1);
					if (c.rig) c.layer("tuft" + side);
					if (up) {
						path("M27 -39Q37 -75 76 -113Q94 -71 74 -28Q44 -6 27 -39", p.color);
						path("M43 -42L72 -90Q80 -69 66 -39", "#ffa290");
					} else if (p.crest === "Folded") {
						path("M25 -44Q60 -107 98 -55Q92 -33 52 -25", p.color);
						path("M56 -73L93 -55L69 -39", tone(p.color, -0.2));
					} else {
						path("M37 -54C71 -107 140 12 94 23Q75 28 62 -8", tone(p.color, -0.17));
						path("M56 -58Q97 -65 102 1", p.color, 9);
					}
				}
				if (p.crest === "Cat ears") {
					if (c.rig) c.layer("cat" + side);
					local(58, -46, 0.13 * sin(3 * t + side), 1, 1, () => {
						path("M-38 4C-27 -24 3 -65 16 -66C32 -67 31 -17 25 5C20 26 -48 29 -38 4Z", p.color);
						path("M-16 -8Q2 -46 12 -49C19 -50 21 -21 15 -7Q1 4 -16 -8Z", "#ef956f");
					});
				}
				if (p.crest === "Round ears") {
					if (c.rig) c.layer("roundEar" + side);
					plush(63, -58, 29, 32, p.color);
					oval(63, -58, 17, 18, "#ef956f");
				}
			});
	}
	function marks(p) {
		for (const side of [-1, 1])
			local(0, 0, 0, side, 1, () => {
				if (p.mark === "Blush") oval(47, 17, 12, 7, p.detail);
				if (p.mark === "Freckles")
					for (const [x, y] of [
						[41, 14],
						[49, 11],
						[49, 20],
					])
						oval(x, y, 2.7, 2.7, p.detail);
				if (p.mark === "Stars") star(49, 18, 9, p.detail);
				if (p.mark === "Stripes") for (let j = 0; j < 2; j++) oval(49, 13 + 8 * j, 10, 2.6, p.detail, -0.3);
			});
	}
	function petBack(p) {
		// Return the ear contours under the crown with a rounded heel.
		// A straight closing edge can swing clear of the cheek during a flick.
		const i = p.shape,
			b = p.color;
		for (let side of [-1, 1])
			local(0, 0, 0, side, 1, () => {
				if (i >= 29 && i <= 33 && (!p.crest || p.crest === "Natural")) {
					if (c.rig) c.layer("ear" + side);
					if (i === 29) {
						path("M14 -44C30 -80 88 -132 102 -110C114 -90 98 -41 75 -23C59 -10 33 -12 20 -26Q10 -35 14 -44Z", b);
						path("M33 -48C47 -76 87 -109 92 -97C99 -79 85 -47 68 -35Q47 -26 33 -48Z", "#b95b48");
						path("M41 -48C49 -64 76 -88 85 -89C91 -88 82 -55 66 -40Q53 -32 41 -48Z", "#ffab9d");
						path("M47 -44Q56 -54 64 -56L62 -48L73 -53Q69 -42 59 -38Z", "#ffe0a7");
					} else {
						const fur = i === 31 ? calico(b)[side < 0 ? 0 : 1] : i === 32 ? points(b)[0] : b;
						if (i === 33) path("M16 -48Q47 -98 76 -106L81 -121L82 -107L89 -115C83 -86 93 -60 84 -38Q74 -13 50 -15Q3 -26 16 -48Z", fur);
						else path("M17 -45C33 -76 57 -100 69 -102C82 -105 85 -62 76 -39C69 -20 48 -16 27 -25Q11 -33 17 -45Z", fur);
						path("M34 -49Q54 -82 67 -87C74 -89 75 -58 68 -44Q56 -32 34 -49Z", i === 32 ? "#c37d76" : "#f49c96");
						if (i === 33) path("M38 -46L44 -66L54 -60L53 -75L65 -60L71 -67Q71 -45 56 -40Z", "#d4dbee");
					}
				}
				if ((i === 25 || i === 26) && (!p.crest || p.crest === "Natural")) {
					if (c.rig) c.layer("ear" + side);
					if (i === 25) {
						path("M14 -40C28 -74 70 -122 89 -106C104 -94 104 -42 81 -25Q52 -6 25 -21Q8 -26 14 -40Z", b);
						path("M34 -44C45 -65 72 -99 82 -91C93 -80 87 -47 73 -37Q52 -27 34 -44Z", "#af4b2e");
						path("M39 -43Q67 -81 77 -79C84 -77 79 -52 68 -42Q56 -34 39 -43Z", "#ffac90");
					} else {
						path("M21 -43Q32 -93 56 -101C69 -104 79 -52 73 -34Q64 -14 38 -22Q17 -27 21 -43Z", b);
						path("M35 -47Q43 -75 55 -86C62 -89 68 -56 63 -44Q53 -32 35 -47Z", "#803828");
						path("M39 -44Q47 -68 54 -72C59 -73 62 -51 59 -46Q53 -38 39 -44Z", "#ffbb85");
					}
				}
				if (p.feet !== "Off" && (i === 20 || i === 14 || i === 18 || i === 21)) {
					if (c.rig) c.layer("toe" + side);
					if (i === 14) {
						path("M22 49Q45 42 64 59Q84 65 73 73Q82 87 61 82Q54 95 40 79L24 76Z", tone(b, -0.18));
						for (let j = 0; j < 3; j++) oval(44 + j * 11, 77 - j * j * 2, 6, 5, tone(b, 0.12));
					} else if (i === 20) {
						for (let j = -1; j <= 1; j++) oval(33 + j * 10, 80 - j * j * 2, 6.6, 12, "#f2a034", j * 0.2);
					} else if (i === 21) {
						oval(60, 62, 21, 12, tone(b, -0.16), 0.7);
						oval(45, 68, 15, 10, tone(b, -0.16), 0.9);
					} else {
						plush(48, 68, 17, 19, "#59322b", 0.2);
						path("M49 86l1 -7", "#381d1b", 3);
					}
				}
				if (i === 23 || i === 22) {
					if (c.rig) c.layer("body");
					path("M68 -15Q81 -2 94 -3Q93 5 87 10L96 16Q80 31 52 30Z", i === 23 ? "#fff5df" : b);
				}
				if (i === 15)
					penguin.back(p, side, (key) => {
						if (c.rig) c.layer(key);
					});
				if (i === 18 || p.crest === "Antlers") {
					if (c.rig) c.layer("antler" + side);
					// Each antler pivots with the head. The ears flick separately.
					local(39, -52, c.split ? 0 : -0.1 * side * turn, 1, 1, () => {
						const branches = "M0 0 Q1 -25 19 -39 Q35 -50 32 -78 M13 -32 Q-4 -42 -1 -67 M29 -51 Q53 -51 57 -67";
						path(branches, "#59322b", 14);
						local(-1, -2, 0, 1, 1, () => path(branches, "#784333", 10));
					});
					if (i !== 18) return;
					if (c.rig) c.layer("ear" + side);
					const twitch = sin(6 * t + side) * max(0, cos(t * 1.8 + side)) ** 8;
					local(70, -40, (0.22 + kick * 0.4) * twitch + 0.22 * kick * sin(19 * t + side) - (c.split ? 0 : 0.14 * pose[0]), 1, 1, () => {
						plush(11, -11, 37, 19, b, -0.49);
						oval(11, -9, 23, 9, "#913b30aa", -0.49);
					});
				}
				if (i === 12 || i === 19 || i === 22) {
					if (c.rig) c.layer("ear" + side);
					local(
						57,
						-40,
						0.09 * sin(t * 2 + side) + 0.19 * max(0, sin(t * 1.8 + side)) ** 12 * sin(t * 14) - (c.split ? 0 : 0.15 * pose[0]),
						1,
						1,
						() => {
							path(
								i === 12
									? "M-35 -6C-13 -37 4 -55 15 -58C28 -62 30 -22 22 -2Q12 21 -21 11Q-43 5 -35 -6Z"
									: "M-33 -6Q-8 -63 14 -69C30 -72 32 -24 22 -2Q7 22 -22 11Q-38 5 -33 -6Z",
								b,
							);
							path("M-20 -9Q0 -46 11 -48C18 -49 19 -20 13 -9Q1 2 -20 -9Z", i === 19 ? "#7a3529" : i === 12 ? "#ef826b" : "#ffc7b8");
						},
					);
				}
				if (i === 23) {
					if (c.rig) c.layer("ear" + side);
					plush(64, -54, 32, 35, ivory, 0.52);
					plush(64, -54, 24, 27, "#633138", 0.52);
				}
				if (i === 20) {
					if (c.rig) c.layer("wing" + side);
					local(71, 23, -0.3 + sin(3 * t + side) * 0.13 - (c.split ? 0 : pose[2] * 1.12), 1, 1, () => {
						path("M-7 -29C20 -30 32 21 16 50Q10 57 5 47Q-7 57 -10 42L-21 0Z", tone(b, -0.2));
						path("M-10 -24C10 -33 26 6 17 33Q9 44 5 31Q-5 41 -9 28Z", b);
					});
				}
				if (i === 13) {
					if (c.rig) c.layer("ear" + side);
					local(37, -45, 0.2 + sin(t * 2.6 + side) * 0.072, 1, 1, () => {
						plush(0, -27, 23, 55, b);
						oval(0, -30, 12, 38, "#ee859e");
					});
				}
				if (i === 14 && (!p.crest || p.crest === "Natural")) {
					if (c.rig) c.layer("body");
					plush(42, -54, 37, 37, b);
				}
				if (i === 16 || i === 17) {
					if (c.rig) c.layer("ear" + side);
					plush(62, -60, 34, 34, i === 16 ? "#312c3c" : b);
					oval(62, -60, 20, 20, i === 17 ? "#7b353988" : "#645468");
				}
			});
	}
	function paws(p) {
		const i = p.shape;
		const plain = i < 12 || (i >= 34 && i <= 55) || i >= 67;
		if (p.arms === "Off") return;
		const mitts = plain && !c.rig && (pose[3] || pose[4] || pose[7] || pose[8]);
		if (!mitts && p.arms !== "On" && (plain || !(i >= 24 || [12, 13, 16, 17, 19, 22, 23].includes(i)))) return;
		const typing = !c.rig && !!pose[4];
		for (const side of [-1, 1])
			local(0, 0, 0, side, 1, () => {
				if (mitts && pose[3] && side === -1) return;
				if (c.rig || (c.animated && typing)) c.layer("paw" + side);
				const b =
					p.pawColor && p.pawColor !== "auto"
						? p.pawColor
						: i === 29 && p.color === "#40323b"
							? "#ecaa69"
							: i === 32
								? points(p.color)[0]
								: [29, 30, 33].includes(i)
									? "#fff6e1"
									: i === 28
										? "#df8b46"
										: i === 25 || i === 26
											? "#fff5df"
											: i === 16
												? "#302938"
												: i === 23
													? "#572a32"
													: i === 22
														? "#fff5df"
														: p.color;
				const lens = !c.rig && pose[3] && side === 1 ? faceLayout(p) : null;
				local(
					lens ? max(26, lens.distance) + 36 : typing || pose[8] ? 64 : pose[7] ? 55 : 51,
					lens
						? lens.rise + lens.eyeY + 49
						: typing
							? 76 - headOffset(p)
							: pose[8]
								? 97 - headOffset(p)
								: pose[7]
									? 88 - headOffset(p)
									: 60,
					-0.37,
					1,
					1,
					() => {
						oval(0, 3, 20, 19, "#421a3038");
						plush(0, 0, 19, 18, b);
						if (i === 27 && side === 1) oval(-7, -4, 7, 6, "#302b36");
						if (mitts) return;
						if ((i === 12 && p.color !== "#302e3b") || i === 19) oval(0, 7, 17, 11, ivory);
						for (const j of [-1, 1]) path("M" + j * 5 + " 11v5", i === 16 || i === 23 ? "#ffffff44" : "#54172c44", 2.4);
					},
				);
			});
	}
	function winterFace(i, natural, p) {
		const cocoa = "#41242b";
		for (const side of [-1, 1])
			local(0, 0, 0, side, 1, () => {
				if (i === 18) {
					oval(48, 22, 10, 5, "#ff8b76bb");
					oval(26, -34, 7, 3.8, "#ffe2b4", 0.23);
					oval(49, -37, 4.2, 5.2, "#ffe2b4", 0.35);
					oval(40, -48, 3.3, 4.2, "#ffe2b4", 0.35);
				}
				if (i === 19) {
					oval(31, -29, 9, 4, ivory, 0.26);
					oval(49, 13, 10, 5, "#ff837b83");
				}
				if (i === 20) {
					oval(31, 1, 41, 44, ivory, side * 0.04);
					oval(31, 0, 26, 26, "#ffb836");
					oval(51, 28, 10, 4.5, "#ff89798a");
					for (let j = 0; j < 3; j++) path("M" + (4 + j * 17) + " " + (61 - j * 3) + "q6 9 12 -1", "#7185ac88", 4);
				}
				if (i === 22) {
					oval(31, -34, 10, 4.5, ivory, 0.27);
					path("M50 13l11 -4M51 20l8 -1", "#59658888", 3);
				}
				if (i === 23) {
					oval(34, -31, 13, 7, ivory, -0.06);
					path("M23 4Q34 -5 46 8C57 26 52 31 44 25Q29 21 23 4Z", "#823935");
					oval(52, 14, 8, 4, "#f99e83aa");
				}
				if (i === 21) {
					oval(51, 7, 11, 5, "#ff85798c");
					if (!p.whiskers || p.whiskers === "Natural")
						for (let j = -1; j <= 1; j++) path("M34 " + (28 + j * 6) + "l28 " + j * 9, cocoa, 2.5);
					for (const x of [53, 64, 70]) oval(x, -30 + (x % 5) * 3, 3, 3, "#5264a044");
				}
			});
		if (i === 20) {
			path("M-12 21Q0 10 12 21Q0 48 -12 21Z", "#ed8025");
			path("M-12 21Q0 9 12 21Q0 30 -12 21Z", "#ffb334");
			return;
		}
		if (i !== 19 && i !== 22) plush(0, 32, i === 18 ? 36 : 32, i === 18 ? 24 : 21, "#fff1d7");
		if (natural) path("M-12 36Q-5 41 0 34Q5 41 12 36", cocoa, 2.8);
		if (natural) path("M0 28V34", cocoa, 2.6);
		if (p.nose && p.nose !== "Natural") return;
		plush(0, 23, i === 18 ? 17 : 11, i === 18 ? 12 : 8, i === 18 ? "#9c392a" : cocoa);
		oval(-4, 20, i === 18 ? 5 : 3.5, i === 18 ? 2.6 : 1.8, "#ffffff99", -0.35);
	}
	function petFace(p, natural) {
		const i = p.shape;
		if (i >= 34) return newFace(p, natural);
		if (i < 12) return;
		if (i >= 30) {
			const dark = "#402a33";
			if (i === 32) path("M0 -21C-17 -17 -29 -34 -47 -17C-72 18 -38 43 0 47C38 43 72 18 47 -17C29 -34 17 -17 0 -21Z", points(p.color)[1]);
			if (i === 33) {
				oval(-11, 25, 22, 16, ivory);
				oval(11, 25, 22, 16, ivory);
			}
			for (const side of [-1, 1])
				local(0, 0, 0, side, 1, () => {
					if (!p.whiskers || p.whiskers === "Natural") {
						const whisker = i === 30 || i === 32 ? "#fff3dfbb" : "#533744aa";
						path("M52 13L78 8M53 19L77 23", whisker, 2.7);
						if (i === 33) path("M50 24L73 35", whisker, 2.6);
					}
					if (!p.mark || p.mark === "None") oval(43, 16, 9, 5, "#ff83938c");
				});
			if (natural) path("M-12 36Q-5 41 0 34Q5 41 12 36M0 28V34", dark, 2.7);
			if (p.nose && p.nose !== "Natural") return;
			path("M-9 20Q0 15 9 20Q9 24 0 29Q-9 24 -9 20Z", i === 32 ? "#3d2530" : "#d56c79");
			oval(-3, 20, 2.4, 1.3, "#ffd6c4", -0.22);
			return;
		}
		if (i >= 24) {
			const ink = "#2d2029",
				cream = "#fff5df";
			if ((i === 25 || i === 26 || i === 29) && rgb(p.color).reduce((a, b) => a + b, 0) < 220) {
				for (const side of [-1, 1]) oval(side * 37, 10, 16, 9, "#d18a51", side * -0.27);
			}
			if (i === 27) {
				oval(-31, -4, 24, 27, "#494552", -0.43);
			}
			if (i === 24) {
				oval(-11, 26, 25, 19, "#ffe3ac");
				oval(11, 26, 25, 19, "#ffe3ac");
			} else if (i === 28) {
				oval(-10, 28, 24, 17, "#ee9b56");
				oval(10, 28, 24, 17, "#ee9b56");
			} else if (i === 27) oval(0, 28, 30, 20, "#ffebdb");
			for (let s of [-1, 1]) {
				if (i !== 27)
					oval(
						31 * s,
						-25,
						i === 26 ? 9 : 8,
						i === 28 ? 5 : 4,
						i === 28 || ((i === 25 || i === 26 || i === 29) && rgb(p.color).reduce((a, b) => a + b, 0) < 220)
							? "#f3a759"
							: i === 24
								? "#ffdf90"
								: cream,
						0.25 * s,
					);
				if (i !== 28 && (!p.mark || p.mark === "None")) oval(s * 47, 15, 10, 5, i === 24 ? "#f28755a0" : "#ff8d8199");
				if ([24, 27, 28].includes(i))
					for (const [x, y] of [
						[19, 22],
						[24, 29],
						[16, 31],
					])
						oval(s * x, y, 1.6, 1.6, "#63302277");
			}
			if ((i === 24 || i === 25) && (natural || (c.rig && naturalMouth(p)))) {
				path("M0 27V35", ink, 2.8);
				path("M-16 32Q-7 36 0 33Q7 36 16 32Q15 50 0 50Q-15 50 -16 32", ink);
				if (c.rig) c.layer("tongue");
				path("M-10 40Q0 36 10 40V47C10 59 -10 59 -10 47Z", "#ff7892");
				path("M0 40V46", "#e45677", 2.2);
				if (c.rig) c.layer("face");
			} else if (natural) {
				path("M0 27V34", ink, 2.6);
				path("M-12 36Q-5 41 0 34Q5 41 12 36", ink, 2.8);
			}
			if (p.nose && p.nose !== "Natural") return;
			local(0, 0, 0, i === 29 ? 0.77 : 1, 1, () => {
				path("M-12 18C-12 11 12 11 12 18C12 22 4 29 0 29C-4 29 -12 22 -12 18Z", ink);
				oval(-4, 17, 3.6, 1.8, "#ffffff85", -0.24);
			});
			return;
		}
		if (i >= 18) return winterFace(i, natural, p);
		for (let s of [-1, 1])
			local(0, 0, 0, s, 1, () => {
				if (i === 16) oval(32, 1, 24, 27, "#473e4f", -0.59);
				if (i === 12) {
					const dark = p.color === "#302e3b";
					if (!p.whiskers || p.whiskers === "Natural") path("M61 3L83 -3M61 14L81 16", dark ? "#f9dabbac" : "#6a351d88", 3.5);
					if (!dark)
						for (let j = 0; j < 2; j++) oval(10 + j * 13, -47, 4, 12 - j * 3, p.color === "#a7b4ca" ? "#44537299" : "#93422166", 0.07);
				}
				if (i === 14) {
					const { distance, eyeY } = faceLayout(p);
					oval(distance, eyeY, 26, 27, "#fff8df");
					oval(9, -1, 2, 3, "#31502d99");
				}
				if (i !== 15 && (!p.mark || p.mark === "None")) oval(i === 16 ? 54 : 48, i === 16 ? 23 : 16, 11, 5.5, "#ff817799");
			});
		if ([12, 13, 17].includes(i))
			oval(0, 28, i === 13 ? 24 : 34, i === 13 ? 15 : 22, i === 12 && p.color === "#302e3b" ? "#756279" : ivory);
		if (i === 17)
			for (const side of [-1, 1])
				for (const [x, y] of [
					[16, 19],
					[22, 24],
					[15, 28],
				])
					oval(side * x, y, 1.9, 1.9, "#8d4a2b99");
		if (i === 14 && !natural) return;
		if (i === 14) path("M-15 13Q0 25 15 13", black, 4);
		else if (i === 15) penguin.face(p);
		else {
			if (!p.nose || p.nose === "Natural") {
				if (i === 13 && c.rig) c.layer("nose");
				path("M-9 16Q0 10 9 16Q5 24 0 24Q-5 24 -9 16", i === 13 ? "#c55161" : i === 12 && p.color === "#302e3b" ? "#ff99a4" : black);
				oval(-2, 16, 2.4, 1.3, "#ffffff82");
				if (i === 13 && c.rig) c.layer("face");
			}
			if (natural) path("M-10 27Q-6 31 0 24Q6 31 10 27", black, 2.5);
		}
	}
	function eye(p, s) {
		const e = s === 1 && p.rightEye >= 0 ? p.rightEye : p.eyes,
			ink =
				p.ink === "auto"
					? p.shape === 16 || (![14, 15, 20, 22, 45].includes(p.shape) && rgb(p.color).reduce((a, b) => a + b, 0) < 220)
						? "#fffef8"
						: black
					: p.ink;
		// On dark fur keep round eyes dark with a bright iris. Closed
		// lids and the other eye styles still use the high-contrast ink.
		const irisColor = s < 0 ? p.irisLeft : p.irisRight;
		const customIris = irisColor && irisColor !== "auto";
		const iris = customIris || (p.ink === "auto" && ink === "#fffef8" && (p.shape === 12 || p.shape >= 24) && (e === 0 || e === 5));
		const shine = !iris && (ink === "#fffef8" || ink === "#ffffff") ? black : "white";
		// Close the open eye down to a line before curving the eyelid.
		const joy = e === 7 ? 1 - sleep : max(pose[2], s === 1 ? wink * (1 - sleep) : 0, excited, relieved);
		const closed = ease(joy + sleep);
		if (closed > 0) {
			const curve = closed * closed * (sleep * 8 - joy * 13);
			c.save();
			c.globalAlpha *= ease(closed * 1.9);
			const span = e === 4 ? 8 : 11;
			path("M" + -span + " " + 2 * joy + " Q0 " + curve + " " + span + " " + 2 * joy, ink, 4 + 1.6 * joy);
			c.restore();
		}
		if (closed === 1) return;
		c.scale(1, 1 - closed * 0.94);
		c.globalAlpha *= 1 - ease((closed - 0.55) / 0.45);
		if (e === 0 || e === 4 || e === 5) {
			const r = p.shape === 16 && e === 0 ? 14.5 : [14, 0, 0, 0, 7, 17][e];
			if (e === 0 && [30, 32, 33].includes(p.shape))
				oval(0, 0, 16, 16, p.shape === 30 ? "#a6e2b1" : p.shape === 32 ? "#73d4ff" : "#f8be57");
			if (p.shape === 28 && e === 0) oval(0, 1, 16, 16, "#b7643a");
			const radius = p.shape === 26 && e === 0 ? 10 : r;
			if (iris) oval(0, 0, radius, radius, customIris ? irisColor : p.shape === 12 ? "#ffcb5d" : "#e4965d");
			const pupil = iris ? radius - 2.8 : radius;
			oval(0, 0, pupil, pupil, iris ? black : ink);
			if (p.shape === 17 && e === 4) oval(-2, -2.5, 2, 2, shine);
			if ((iris || p.shape >= 23 || [14, 15, 19].includes(p.shape)) && e === 0)
				oval(-4, -5, p.shape === 26 ? 2.6 : 3.8, p.shape === 26 ? 2.6 : 3.8, shine);
			if (p.shape === 16 && e === 0 && !customIris) {
				if (c.rig) c.layer("pupil" + s);
				oval(turn * 2, 0, 13, 13, shine);
				oval(turn * 2 - 4, -4, 4, 4, ink);
				oval(turn * 2 + 5, 4, 1.8, 1.8, ink);
			}
			if (e === 5) {
				oval(-4, -6, 5, 5, shine);
				oval(6, 5, 2, 2, shine);
			}
		} else if (e === 1) {
			box(0, 0, 15, 27, 9, ink);
			if (p.shape === 21) oval(-2, -7, 2.4, 2.4, shine);
		} else if (e === 2 || e === 3) {
			box(0, 0, e === 2 ? 29 : 23, e === 2 ? 45 : 35, 16, ink);
			if (e === 2) {
				if (c.rig) c.layer("shine" + s);
				star(-2, -5, 10 + 1.7 * sin(4 * t), shine);
				if (c.rig) c.layer("eye" + s);
				oval(6, 6, 2.8, 2.8, shine);
			} else oval(-3, -7, 4, 4, shine);
		} else if (e === 6) {
			oval(0, 0, 14, 14, ink);
			if (c.rig) c.layer("pupil" + s);
			oval(-6 + turn * 4, 0, 7, 7, shine);
		} else if (e === 8) {
			box(0, -4, 26, 7, 4, ink);
			oval(0, 1, 8, 8, ink);
		} else {
			oval(0, 0, 8, 12, ink);
			path("M" + s * 4 + " -4l" + s * 8 + " -5", ink, 3);
		}
	}
	function glasses(p) {
		const f = p.frames;
		if (!f) return;
		if (f === 11) {
			// End the strap at each rim so the lenses stay clear.
			path("M-76 -8L-63 -5M63 -5L76 -8", "#55382f", 13);
			path("M-6 -2Q0 -8 6 -2", "#754331", 6);
			for (const s of [-1, 1])
				local(33 * s, -2, 0, s, 1, () => {
					c.shape('<ellipse rx="29" ry="23"', p.rim, 7);
					oval(0, 0, 26, 20, "#94e4ff33");
					path("M-12 -11L-4 -16", ivory, 4);
				});
			return;
		}
		const ink = p.rim;
		if (f === 9) {
			path("M56 12Q71 45 59 67", ink, 2.5);
			for (let j = 0; j < 5; j++) oval(63 + 2 * sin(j), 27 + j * 8, 2.3, 2.3, "#ffc658");
			oval(33, 0, 27, 27, "#baddff38");
			c.shape('<circle cx="33" cy="0" r="27"', ink, 5);
			path("M14 -7Q17 -17 28 -20", "#ffffffaa", 3.5);
			return;
		}
		if (f === 10) {
			path("M-80 -6H-66M66 -6H80", tone(ink, -0.3), 18);
			const lens =
				"M-67 -13Q-67 -28 -48 -28H48Q67 -28 67 -13L64 10Q60 29 42 27L21 24Q13 23 8 15Q0 6 -8 15Q-13 23 -21 24L-42 27Q-60 29 -64 10Z";
			path(lens, "#83d7fb6e");
			path(lens, ink, 7);
			path("M-53 -15L-39 -18H-15M29 -18H47", "#ffffffab", 4);
			path("M-72 -12V0M72 -12V0", "#ffab42", 4);
			return;
		}
		if (f === 7) path("M-20 -19Q0 -23 20 -19", ink, 3);
		path("M-9 -1Q0 -9 9 -1", ink, 5);
		for (let s of [-1, 1])
			local(0, 0, 0, s, 1, () => {
				path("M60 -7L76 -11", ink, 4);
				const shape =
					f === 7
						? "M7 -9Q8 -21 32 -21L54 -20Q68 -18 60 6Q54 32 30 25Q8 19 7 -9Z"
						: f === 8
							? "M33 -13C48 -37 83 -12 54 12L33 28L12 12C-16 -13 18 -37 33 -13Z"
							: f === 1 || f === 3
								? "M6 0a27 27 0 1 0 54 0a27 27 0 1 0 -54 0"
								: f === 4
									? "M6 -15Q26 -21 68 -27L61 -2C55 37 9 29 6 -15Z"
									: f === 5
										? "M6 0a24 32 0 1 0 48 0a24 32 0 1 0 -48 0"
										: "M8 -13Q8 -20 16 -20H55Q62 -20 61 -12L58 9Q57 19 48 19H20Q10 19 9 10Z";
				path(shape, f === 7 ? "#6a89b7ac" : f === 8 ? "#ff5d895a" : f === 3 || f === 6 ? ink : "#ffffff16");
				path(shape, ink, f === 5 ? 4.5 : 5.6);
				if ([3, 6, 7, 8].includes(f)) path("M23 -5L31 -13M31 -2L38 -9", "#ffffff41", 4);
			});
	}

	function accessory(p, top, w, bottom, slot = "hat") {
		const fitKey = slot === "cape" ? "neck" : slot === "audio" ? "audioGear" : slot;
		if (slot !== "hat")
			p = {
				...p,
				...Object.fromEntries(
					["offsetX", "offsetY", "angle", "scale"].map((k) => [k, p[fitKey + k[0].toUpperCase() + k.slice(1)] ?? p[k]]),
				),
			};
		const a = slot === "audio" ? 1 : slot === "neck" || slot === "cape" ? p.neck : p.extra;
		const b =
			slot === "audio" ? p.audioColor : slot === "charm" ? p.charmColor : slot === "neck" || slot === "cape" ? p.neckColor : p.accent;
		if (slot === "hat" && !a) return;
		const neck = slot === "neck" || slot === "cape" || (slot === "hat" && (a === 11 || a === 2));
		const anchor = slot === "jacket" ? bottom : neck ? bottom - 9 : slot === "audio" || a === 1 ? 0 : -top + 10;
		const factor = (p.scale ?? 100) / 100;
		c.save();
		c.translate(p.offsetX || 0, anchor + (p.offsetY || 0));
		c.rotate(((p.angle || 0) * PI) / 180);
		c.scale(factor, factor);
		c.translate(0, -anchor);

		// The fitted part stays in the head's coordinate system. Record the
		// roots of soft parts after both the animal fit and the user's edits.
		function hinge(name, x, y) {
			if (!c.rig) return;
			const key = c.accessory + name;
			c.layer(key);
			const [a, b, d, e, tx, ty] = c.getTransform();
			(c.pose.bounds.attachments ??= {})[key] = [tx + a * x + d * y - 155, ty + b * x + e * y - 155];
		}
		const edge = tone(b, -0.18),
			light = tone(b, 0.13),
			shade = "#20132c30";
		const { seat, width, frog } = hatFit(p, top, w);
		if (slot === "jacket") {
			const fabric = p.jacketColor,
				trim = tone(fabric, -0.23),
				soft = tone(fabric, 0.28),
				j = p.jacket;
			local(0, bottom, 0, w / 88, 1, () => {
				if (j === 5) {
					for (const s of [-1, 1])
						local(0, 0, 0, s, 1, () => {
							box(79, -28, 35, 83, 17, trim);
							box(88, -15, 27, 38, 10, fabric);
							box(88, -24, 26, 7, 3, soft);
							path("M70 -53Q72 -21 45 -11", soft, 13);
						});
				} else if (j === 6) {
					path("M-64 -45Q-10 -1 67 -15", trim, 10);
					hinge("Bag", 48, -14);
					box(47, 1, 68, 45, 12, trim);
					box(47, -9, 69, 27, 10, fabric);
					box(47, 3, 12, 15, 4, "#f9b941");
					oval(47, 0, 2, 2, trim);
				} else {
					if (j === 1 || j === 3) path("M-70 -55Q-104 -49 -78 -5L0 10L78 -5Q104 -49 70 -55Q0 -2 -70 -55Z", trim);
					path("M-69 -45Q0 -18 69 -45Q90 -34 75 -3Q48 24 0 22Q-48 24 -75 -3Q-90 -34 -69 -45", fabric);
					path("M-52 7Q0 26 52 7", trim, 7);
					path("M-65 -44Q0 -16 65 -44", soft, 9);
					if (j === 1) {
						path("M-21 -5L-14 -13H14L21 -5V5H-21Z", trim);
						for (const s of [-1, 1]) {
							hinge("Cord" + s, 15 * s, -29);
							path("M" + 15 * s + " -29v17", ivory, 3);
							oval(15 * s, -12, 3, 4, ivory);
						}
					} else if (j === 2) {
						for (let k = -2; k <= 2; k++) local(k * 24, -9 - k * k * 2, 0, 1, 1, () => path("M-7 -5L0 4L7 -5", ivory, 5));
					} else {
						path("M0 -26V11", trim, 4);
						for (const y of [-14, 0]) oval(0, y, 4, 4, ivory);
						if (j === 4) for (let k = -2; k <= 2; k++) if (k) star(k * 24, -12 - k * k * 2, 8, "#ffe69c");
						if (j === 3) path("M-44 -32L-20 -13L0 -29L20 -13L44 -32Q0 -23 -44 -32", soft);
					}
				}
			});
		} else if (slot === "hat" && a >= 28) {
			local(0, seat, 0, width, Math.min(0.89, width), () => {
				if (a === 28 || a === 32) {
					path("M-72 12Q-15 -18 70 10", "#51844c", 7);
					for (let j = -3; j <= 3; j++)
						local(j * 22, 1.55 * j * j - 7, j * 0.22, 1, 1, () => {
							if (a === 32) path("M0 13C-28 -3 -10 -20 0 -7C10 -20 28 -3 0 13", j % 2 ? light : b);
							else {
								for (let k = 0; k < 5; k++) oval(8 * cos((tau * k) / 5), 8 * sin((tau * k) / 5), 6, 6, j % 2 ? ivory : b);
								oval(0, 0, 5, 5, "#ffba23");
							}
						});
				} else if (a === 29) {
					path("M-72 5L-98 17Q-82 -11 -67 -14Q-36 -58 8 -54Q65 -52 77 -3L92 10Q64 14 41 8Z", b);
					path("M-26 -49L-35 0M8 -52L5 0M40 -41L41 1M-62 -20H66M-50 -34H50", edge, 5);
					oval(0, -55, 10, 6, edge);
					hinge("Brim", 0, 0);
					oval(0, 3, 68, 11, edge);
				} else if (a === 30) {
					path("M-58 3Q-24 -41 -24 -62Q3 -70 56 -48Q23 -48 30 -31L55 2", b);
					oval(0, 4, 95, 12, edge);
					path("M-44 -8H42", "#ff9b32", 11);
					box(2, -9, 19, 16, 4, "#ffd453");
					box(2, -9, 10, 7, 2, edge);
				} else {
					path("M-75 0Q-54 -66 0 -64Q52 -66 75 0", b);
					oval(0, -4, 79, 13, ivory);
					hinge("Pom", 0, -59);
					oval(0, -66, 14, 14, ivory);
					oval(-7, -74, 6, 6, ivory);
				}
			});
		} else if (slot === "neck" && a >= 33) {
			local(0, bottom - 16, 0, w / 88, 1, () => {
				if (a === 35) {
					path("M-70 -15Q0 32 70 -15", b, 10);
					hinge("Bow", 0, 7);
					path("M0 7Q-44 -24 -38 5Q-42 36 0 9Q42 36 38 5Q44 -24 0 7", b);
					oval(0, 8, 11, 10, light);
				} else {
					for (let j = -6; j <= 6; j++) {
						const y = 9 - j * j * 0.66;
						if (a === 33) c.shape('<ellipse cx="' + j * 11 + '" cy="' + y + '" rx="8" ry="' + (j % 2 ? 4 : 7) + '"', b, 4);
						else {
							oval(j * 11, y, 7, 7, b);
							oval(j * 11 - 2, y - 3, 2.4, 2.4, ivory);
						}
					}
					hinge("Bell", 0, 10);
					star(0, 22, 15, a === 33 ? b : "#ffc043");
				}
			});
		} else if (slot === "charm" && p.charm >= 9) {
			if (p.charm === 12) {
				for (const s of [-1, 1]) {
					hinge("Jewel" + s, s * w, 0);
					local(s * w, 5, 0, 1, 1, () => {
						oval(0, 0, 5, 5, b);
						path("M0 0V17", b, 3);
						star(0, 21, 11, b);
					});
				}
			} else
				local(-w * 0.6, -top * 0.65, -0.44, 1, 1, () => {
					if (p.charm === 9) {
						box(0, 0, 45, 11, 5, b);
						box(0, 0, 31, 4, 2, edge);
						star(12, 0, 10, "#fff3b6");
					}
					if (p.charm === 10) {
						oval(0, 0, 16, 16, edge);
						oval(0, -2, 14, 14, b);
						star(0, -2, 11, ivory);
					}
					if (p.charm === 11) path("M0 17C-38 -7 -10 -28 0 -12C10 -28 38 -7 0 17", b);
					if (p.charm === 13) {
						oval(0, 0, 20, 15, b);
						path("M0 -10L4 -20", "#469657", 5);
						path("M-13 -5L-6 -2M13 -5L6 -2M-8 5Q0 11 8 5", black, 3);
					}
				});
		} else if (slot === "cape") {
			local(0, bottom - 23, 0, w / 88, 1, () => {
				hinge("Train", 0, -11);
				path("M-58 -27Q-85 -11 -92 23Q-99 38 -81 40Q-39 44 0 34Q39 44 81 40Q99 38 92 23Q85 -11 58 -27Z", edge);
				for (const s of [-1, 1]) local(0, 0, 0, s, 1, () => path("M44 -15Q73 10 81 39Q73 40 61 39Z", b));
			});
		} else if (slot === "audio" && p.audioGear !== 1) {
			const rr = p.audioGear === 4 ? w - 5 : w + 3;
			if (p.audioGear !== 4) {
				const h = top + 10;
				const arc = "M" + -rr + " 1C" + -rr + " " + -h * 1.35 + " " + rr + " " + -h * 1.35 + " " + rr + " 1";
				path(arc, edge, 11);
				path(arc, light, 5);
			}
			for (const s of [-1, 1])
				local(s * rr, 0, 0, s, 1, () => {
					oval(-9, 4, 15, p.audioGear === 4 ? 16 : 30, shade);
					if (p.audioGear === 2) {
						oval(0, 0, 22, 29, b);
						for (let j = 0; j < 10; j++) oval(16 * cos((j * tau) / 10), 21 * sin((j * tau) / 10), 9, 10, b);
						oval(6, -1, 14, 21, light);
					} else if (p.audioGear === 4) {
						oval(-4, -1, 13, 13, b);
						box(0, 12, 11, 27, 5, b);
						oval(-2, -2, 5, 6, edge);
						path("M1 13V20", light, 2.5);
					} else {
						box(-6, 0, 24, 60, 12, "#262136");
						box(7, 0, 26, 54, 12, b);
						box(13, 0, 16, 40, 8, edge);
						path("M3 -18V17", light, 3);
						if (p.audioGear === 5) path("M16 -10L10 1H15L10 11", "#81fbe6", 3);
						else oval(13, 0, 5, 12, light);
					}
				});
			if (p.audioGear === 5) {
				path("M" + rr + " 10Q" + rr + " 36 40 32", "#2c2739", 5);
				box(38, 32, 22, 12, 6, "#262136");
				oval(32, 31, 2.5, 2.5, "#7dffcf");
			}
		} else if (slot === "charm") {
			// Brooches pin to the left of a hat, or sit on the head by themselves.
			const hat = [3, 7, 8, 10, 12, 13, 14, 15, 20, 21, 22, 29, 30, 31].includes(p.extra);
			const x = hat ? -32 * width : -w * (p.shape === 11 || p.shape === 1 ? 0.26 : 0.47);
			const y = hat ? seat - 2 : -top + (p.shape === 1 || p.shape === 11 ? 28 : 13);
			const k = hat ? 0.73 : 0.9;
			local(x, y, -0.12, k, k, () => {
				if (p.charm === 7) hinge("Crystal", 0, 0);
				if (p.charm === 8) hinge("Mint", 0, -4);
				oval(0, 5, 21, 9, shade);
				if (p.charm === 1) {
					path("M-24 -13Q-14 -3 3 -15L18 -11Q26 12 3 13Q-21 14 -24 -13", b);
					oval(8, -16, 14, 14, light);
					oval(12, -18, 2.5, 3.5, black);
					oval(22, -12, 7, 4, "#ff8329");
					hinge("Duck", -11, -7);
					oval(-8, -2, 11, 7, edge, 0.29);
				} else if (p.charm === 2) {
					for (const s of [-1, 1]) {
						hinge("Wing" + s, 0, 0);
						local(0, 0, 0, s, 1, () => {
							path("M1 1C3 -21 36 -30 25 -7Q22 0 14 1C36 17 4 27 1 1Z", b);
							oval(15, -8, 5, 3, "#fff6da", -0.64);
							oval(12, 10, 3, 3, light);
						});
					}
					if (c.rig) c.layer(c.accessory + "Pin");
					path("M-6 -16L0 -7L6 -16", black, 2);
					box(0, 1, 7, 23, 4, black);
				} else if (p.charm === 3) {
					box(0, 0, 23, 27, 10, "#ffe8c1");
					oval(-4, 4, 1.8, 3, black);
					oval(4, 4, 1.8, 3, black);
					path("M-23 -10Q-16 -32 0 -32Q16 -32 23 -10Q27 -1 17 -1H-17Q-27 -1 -23 -10", b);
					for (const x of [-12, 0, 12]) oval(x, x ? -11 : -22, 4, 5, ivory);
				} else if (p.charm === 4) {
					path("M-21 -8Q-25 -28 0 -20Q25 -28 21 -8Q18 6 4 16Q0 20 -4 16Q-18 6 -21 -8", b);
					path("M0 -20Q-15 -37 -18 -20L-8 -17L-10 -10L1 -15L10 -10L9 -17L19 -20Q16 -37 0 -20", "#419758");
					for (const x of [-11, 0, 11]) oval(x, -6, 1.8, 3, ivory);
					for (const x of [-5, 5]) oval(x, 4, 1.8, 3, ivory);
				} else if (p.charm === 5) {
					path("M0 -20Q-15 -38 -25 -25Q-13 -14 0 -20", "#398b55");
					for (const s of [-1, 1]) {
						hinge("Cherry" + s, 0, -20);
						local(0, 0, 0, s, 1, () => {
							path("M0 -20Q4 -7 13 3", "#437f4e", 3);
							oval(13, 5, 12, 12, b);
							oval(10, 0, 4, 3, "#fff0d8", -0.55);
						});
					}
				} else if (p.charm === 6) {
					for (const side of [-1, 1])
						local(0, 0, 0, side, 1, () => {
							path("M0 -1Q2 -10 1 -17Q10 -14 13 -24Q18 -18 29 -22Q23 -12 28 -8Q16 -9 18 1Q7 -3 0 5Z", side === 1 ? "#13704b" : "#20945a");
							path("M2 -1L19 -15", "#7fc06e", 2.5);
						});
					for (const [x, y] of [
						[-8, 4],
						[7, 6],
						[0, -6],
					]) {
						oval(x, y, 8, 8, b);
						oval(x - 2, y - 3, 2.5, 2.5, ivory);
					}
				} else if (p.charm === 7) {
					for (let j = 0; j < 6; j++)
						local(0, 0, (j * tau) / 6, 1, 1, () => {
							path("M0 0V-23M-7 -18L0 -12L7 -18", edge, 7);
							path("M0 0V-23M-7 -18L0 -12L7 -18", b, 4);
						});
					oval(0, 0, 6, 6, ivory);
				} else if (p.charm === 8) {
					oval(0, -3, 21, 21, "#e0bda4");
					oval(0, -5, 21, 21, ivory);
					for (let j = 0; j < 6; j++) local(0, -5, (j * tau) / 6, 1, 1, () => path("M0 0Q14 -3 8 -18Q3 -21 -3 -20Q10 -9 0 0", b));
					oval(-8, -16, 6, 3, "#ffffffa0", -0.5);
				}
			});
		} else if (a === 1) {
			const rr = w + 4,
				high = top + 10;
			const arc = "M" + -rr + " 1C" + -rr + " " + -high * 1.35 + " " + rr + " " + -high * 1.35 + " " + rr + " 1";
			path(arc, edge, 12);
			path(arc, b, 8);
			for (const s of [-1, 1])
				local(s * rr, 0, 0, s, 1, () => {
					box(-5, 2, 24, 61, 12, tone(b, -0.32));
					box(3, 1, 23, 55, 11, b);
					oval(12, 1, 8, 22, edge);
					oval(13, -1, 6, 18, light);
					path("M-8 -18Q-11 -12 -10 10", light, 2.8);
				});
		} else if (a === 2 || a === 6) {
			local(a === 2 ? 0 : w * 0.51, a === 2 ? bottom - 10 : -top + 14, a === 2 ? -0.04 : 0.42, 1, 1, () => {
				for (const s of [-1, 1])
					local(0, 0, 0, s, 1, () => {
						path("M4 -4C27 -26 46 -29 44 -3Q49 34 8 8Z", shade);
						path("M2 -6C27 -27 45 -30 44 -8C45 14 43 29 19 14L2 6Z", b);
						path("M9 -1Q32 -10 30 -4Q27 -2 9 3Z", edge);
						path("M14 -10Q31 -22 36 -17", light, 3);
					});
				box(0, 0, 22, 25, 9, edge);
				box(0, -2, 21, 22, 9, tone(b, 0.065));
			});
		} else if (a === 3) {
			local(-8, seat - 6, -0.19, width, 1, () => {
				path("M-54 9 Q-2 -6 59 11", shade, 12);
				path("M-54 5 Q-2 -12 59 7", edge, 13);
				path("M-61 5C-93 5 -72 -36 -16 -39Q35 -44 65 -13Q83 6 59 6Q-2 -9 -61 5Z", b);
				path("M-53 -15Q-37 -30 -10 -31", light, 3);
				hinge("Stem", -10, -36);
				path("M-10 -36Q-9 -45 -17 -48", b, 8);
			});
		} else if (a === 4) {
			local(0, frog ? -59 : [5, 6].includes(p.shape) ? -53 : -top + 4, 0, 1, 1, () => {
				hinge("Leaves", 0, 0);
				oval(0, 0, 10, 3, shade);
				path("M0 0Q-1 -8 4 -17", edge, 6);
				path("M1 -6Q-31 1 -40 -27Q-8 -34 1 -6", b);
				path("M1 -8Q-2 -37 36 -42Q36 -12 1 -8", light);
				path("M-22 -19Q-9 -16 0 -7Q8 -21 21 -29", edge, 2.6);
			});
		} else if (a === 5) {
			c.shape('<ellipse cx="0" cy="' + (-top - 15) + '" rx="57" ry="13"', b, 6);
			local(39, -top - 24, 0.12, 1, 1, () => star(0, 0, 8, ivory));
		} else if (a === 7) {
			local(0, seat, 0.075, width, 1, () => {
				path("M-68 12C-69 -62 63 -67 67 10Q-4 -6 -68 12Z", b);
				path("M5 -41Q37 -34 38 2 M4 -41Q-26 -36 -31 4", edge, 2);
				oval(4, -43, 8, 5, edge);
				hinge("Visor", 14, 4);
				path("M-54 12Q24 -5 83 17Q61 31 16 19Q-21 11 -54 12", shade);
				path("M-62 11Q10 -15 74 5Q105 17 75 20Q53 22 19 15Q-16 8 -62 11", edge);
				path("M-62 10Q1 -19 75 3Q103 13 77 15Q57 16 22 10Q-15 4 -62 10", tone(b, 0.095));
				path("M-16 4Q11 1 50 8T84 9", b, 1.8);
			});
		} else if (a === 8) {
			local(0, seat, -0.065, width, frog ? 0.87 : 1, () => {
				// Six gathered knit panels under a turned-up, curved cuff.
				path("M-68 7C-66 -26 -40 -46 -5 -47C34 -49 63 -27 68 8Z", tone(b, 0.065));
				for (const s of [-1, 1])
					local(0, 0, 0, s, 1, () => {
						path("M6 -43Q22 -36 26 -6M14 -42Q43 -34 50 -3", b, 3.2);
						path("M4 -42Q18 -35 22 -6M16 -39Q39 -29 46 -4", light, 1.6);
					});
				path("M-66 15Q-2 -2 66 15", shade, 12);
				path("M-74 9Q-76 0 -67 -4Q-5 -27 66 -5Q76 -2 74 10Q73 23 61 21Q2 5 -61 22Q-74 25 -74 9Z", edge);
				path("M-74 7Q-76 -3 -65 -7Q-4 -28 65 -8Q75 -5 74 7Q73 20 62 17Q0 1 -62 19Q-74 22 -74 7Z", b);
				let rib = "";
				for (let j = -9; j <= 9; j++) {
					const x = round(67 * sin(j * 0.148)),
						y = round(x * x * 0.00223) - 13;
					rib += "M" + x + " " + y + "l" + round(x * 0.04) + " 18";
				}
				path(rib, tone(b, 0.145), 3.6);
				// A folded cotton tab with a tiny embroidered seedling.
				local(35, 1, 0.14, 1, 1, () => {
					box(0, 1, 18, 21, 4, shade);
					box(0, -1, 17, 20, 3, "#ffe7be");
					path("M0 5V0Q-6 1 -6 -5Q-1 -5 0 -1Q2 -7 6 -6Q6 0 1 0V5Z", edge);
				});
				hinge("Pom", -4, -40);
				local(-4, -51, 0, 1, 1, () => {
					path(
						"M-16 -5Q-16 -12 -9 -13Q-4 -20 3 -16Q12 -17 14 -9Q20 -3 16 4Q17 12 9 14Q4 20 -4 16Q-13 17 -14 9Q-20 4 -16 -5Z",
						tone(b, 0.11),
					);
					path("M-11 -5Q-9 -10 -5 -9M-2 -12Q2 -13 4 -10", tone(b, 0.23), 3);
				});
			});
		} else if (a === 9) {
			local(w * 0.55, -top + 20, 0, 1, 1, () => {
				hinge("Flower", 0, 0);
				for (let j = 0; j < 5; j++) local(0, 0, (j * tau) / 5, 1, 1, () => oval(0, -16, 12, 15, b));
				oval(0, 2, 13, 12, shade);
				oval(0, 0, 11, 11, "#ffbd28");
				oval(-3, -4, 4, 2, "#ffe696", -0.5);
			});
		} else if (a === 10) {
			local(-16, -top + 10, -0.22, 1, 1, () => {
				path("M-41 9L-49 -31Q-50 -36 -45 -32L-20 -16L-3 -43Q0 -48 3 -43L21 -16L45 -32Q50 -36 49 -31L41 9Q0 -2 -41 9", b);
				path("M-40 8Q0 -3 40 8", edge, 8);
				for (const s of [-1, 1]) oval(48 * s, -32, 6, 6, light);
				oval(0, -44, 6, 6, light);
				star(0, -14, 10, ivory);
			});
		} else if (a === 12) {
			local(0, seat, -0.055, width, 1, () => {
				path("M-58 0L-49 -33Q-48 -43 -30 -45Q0 -49 30 -45Q48 -43 49 -33L58 0Z", b);
				path("M-46 -34Q0 -26 46 -34", edge, 2.5);
				path("M-53 -11Q0 -22 53 -11", edge, 10);
				box(-3, -23, 21, 14, 4, ivory);
				path("M-10 -20L-5 -26L-1 -22L2 -25L5 -20Z", b);
				hinge("Brim", 0, -6);
				path("M-61 10Q0 -3 61 10", shade, 13);
				path("M-59 -8Q0 -23 59 -8L78 11Q85 25 66 21Q0 3 -66 21Q-85 25 -78 11Z", edge);
				path("M-59 -9Q0 -21 59 -9L78 9Q85 21 66 17Q0 0 -66 17Q-85 21 -78 9Z", b);
				path("M-71 10Q0 -8 71 10", light, 2.5);
			});
		} else if (a === 13) {
			local(0, seat, -0.08, width, 1, () => {
				path("M-56 2L-44 -41C-39 -59 -12 -41 0 -44C21 -45 38 -59 44 -41L56 2Z", b);
				path("M-30 -38Q0 -27 30 -38", edge, 5);
				path("M-50 -11Q0 1 50 -11", "#653b37", 13);
				hinge("Brim", 0, 1);
				path("M-58 7Q0 -8 58 7", shade, 14);
				path("M-91 -16C-63 1 -56 0 0 -2C56 0 63 1 91 -16C100 -20 86 22 58 17Q0 3 -58 17C-86 22 -100 -20 -91 -16", edge);
				path("M-91 -16Q-68 1 -47 -4Q0 -10 47 -4Q68 1 91 -16Q81 13 58 11Q0 -1 -58 11Q-81 13 -91 -16", b);
				star(0, -6, 13, "#ffca54");
				oval(0, -6, 4, 4, "#df7a23");
			});
		} else if (a === 14) {
			local(0, seat, -0.09, width, frog ? 0.82 : 1, () => {
				path("M-56 0Q-22 -91 21 -65L46 -44Q13 -52 53 0Z", b);
				path("M-47 -19Q0 -6 43 -19", edge, 11);
				star(-10, -39, 10, "#ffda71");
				star(16, -28, 5, ivory);
				oval(4, -53, 2.7, 2.7, ivory);
				path("M-55 9Q0 -8 55 9", shade, 13);
				path("M-71 5C-63 -15 66 -18 72 5Q77 19 48 15Q0 6 -48 15Q-78 20 -71 5", b);
				path("M-60 3Q-40 -4 -15 -4", light, 3);
				hinge("Tassel", 42, -47);
				path("M42 -47L43 -37", "#faaa30", 3);
				star(44, -32, 9, "#ffde62");
			});
		} else if (a === 15) {
			local(0, seat, 0.06, width, 1, () => {
				path("M-64 7C-50 -60 52 -69 75 -13Q48 -29 59 5Z", b);
				path("M-18 -34Q-32 -9 -7 -14Q-22 -2 -28 -16Q-30 -29 -18 -34", "#ffe89e");
				star(5, -30, 6, ivory);
				star(29, -34, 4, ivory);
				path("M-58 11Q0 -2 58 11", shade, 14);
				path("M-59 6Q0 -6 59 6", "#ffe9db", 20);
				hinge("SleepTip", 60, -29);
				path("M52 -30Q81 -28 83 4L68 6Q69 -13 50 -14", b);
				oval(76, 5, 13, 13, ivory);
			});
		} else if (a === 20) {
			// A folded stocking cap. Its tip hangs from the fold, while
			// the fleece cuff stays snug against the head.
			local(0, seat, -0.065, width, frog ? 0.85 : 1, () => {
				path("M-65 5C-54 -32 -12 -73 29 -62Q42 -59 47 -42L63 4Z", b);
				path("M-51 -14Q-31 -45 0 -53Q-27 -35 -38 -18Z", light);
				path("M13 -26Q19 -48 37 -51Q45 -18 55 -9L41 -13Q34 -38 13 -26", edge);
				path("M-59 15Q-5 -2 60 15", shade, 17);
				path("M-71 13Q-77 -4 -61 -9Q-5 -28 60 -10Q76 -6 71 12Q69 24 53 21Q0 8 -55 23Q-69 24 -71 13", "#e1ccbd");
				path(
					"M-72 9Q-74 -6 -62 -9Q-57 -14 -46 -13Q-38 -18 -28 -16Q-18 -21 -8 -18Q0 -22 12 -18Q24 -20 33 -15Q45 -17 52 -12Q71 -13 72 3Q74 17 61 18Q55 22 44 17Q34 18 27 14Q16 16 9 12Q-1 15 -9 12Q-19 16 -29 14Q-39 19 -47 17Q-57 23 -64 19Q-71 18 -72 9",
					ivory,
				);
				hinge("Stocking", 35, -48);
				path("M18 -34Q20 -61 38 -59C71 -57 97 -19 101 17L84 23C79 0 52 -52 18 -34", b);
				path("M37 -36Q66 -31 84 18L93 16Q74 -28 37 -36", edge);
				local(92, 21, 0, 1, 1, () => {
					oval(0, 3, 19, 18, shade);
					path(
						"M-20 0Q-22 -9 -15 -13Q-11 -21 -3 -19Q5 -24 12 -17Q20 -16 19 -7Q25 0 19 7Q19 15 10 17Q5 23 -3 20Q-11 23 -15 15Q-23 12 -20 5Z",
						ivory,
					);
					path("M-14 10Q-1 18 15 8Q5 24 -10 16Z", "#ecdcd1");
				});
			});
		} else if (a === 21) {
			local(0, seat, -0.05, width, frog ? 0.84 : 1, () => {
				path("M-61 7Q-53 -51 -8 -61Q44 -73 67 -34Q43 -45 40 -32L60 4Z", b);
				path("M-36 -28Q-26 -52 6 -55Q-16 -47 -24 -28Z", light);
				path("M10 -20Q17 -50 54 -40Q33 -38 38 -22Z", edge);
				path("M-58 11Q0 -4 58 11", shade, 16);
				path("M-64 15Q-69 4 -67 -13L-44 -5L-34 -27L-14 -12L2 -33L19 -12L38 -26L49 -4L65 -13L64 13Q0 -1 -64 15Z", "#d72943");
				path("M-61 9Q0 -5 61 8", "#ffb54a", 4);
				for (const x of [-34, 2, 38]) oval(x, x === 2 ? -32 : -26, 4.4, 4.4, "#ffd660");
				hinge("ElfBell", 60, -39);
				path("M61 -39L65 -30", "#9a4821", 4);
				oval(66, -22, 12, 12, "#ffb620");
				oval(62, -26, 4, 3, "#fff2a0", -0.5);
				path("M55 -20L77 -23M66 -16L67 -11", "#a95620", 2.6);
				oval(66, -16, 3, 3, "#84411b");
			});
		} else if (a === 22) {
			local(0, seat, -0.12, width, frog ? 0.86 : 1, () => {
				path("M-42 4L-51 -50Q-52 -58 -44 -59Q0 -66 44 -59Q52 -58 51 -50L42 4Z", b);
				path("M-40 -51L-36 -28", "#ffffff29", 7);
				path("M-47 -28Q0 -35 47 -28L44 -7Q0 -17 -44 -7Z", "#d32a42");
				path("M-63 10Q0 -7 63 10", shade, 12);
				path("M-66 3Q-2 -14 66 3", edge, 18);
				path("M-66 0Q-1 -17 66 0", b, 16);
				path("M-45 -56Q-23 -60 4 -58Q22 -59 26 -53Q23 -46 7 -48Q-2 -47 -2 -40Q-5 -31 -12 -39Q-16 -46 -25 -43Q-50 -37 -45 -56", ivory);
			});
		} else if (a >= 24 && a <= 27) {
			// Collars wrap under the cheeks. Pendants, bow and kerchief rotate
			// from the attachment point after applying the size and tilt controls.
			local(0, bottom - 13, 0, min(1, w / 85), 1, () => {
				path("M-55 -10Q0 14 55 -10", shade, 17);
				path("M-55 -12Q0 10 55 -12", edge, 15);
				path("M-55 -14Q0 8 55 -14", b, 12);
				path("M-53 -17Q0 4 53 -17", light, 3);
				if (a === 24) {
					hinge("Kerchief", 0, -4);
					path("M-49 -6Q0 10 49 -6L9 32Q0 40 -9 32Z", edge);
					path("M-49 -9Q0 7 49 -9L8 29Q0 36 -8 29Z", b);
					path("M-32 -5L-32 7L-24 14V-4ZM-14 -2V24L-6 30V-1ZM6 -1V30L14 24V-2ZM24 -4V14L32 7V-5Z", "#fff7ed64");
					path("M-37 2Q0 11 37 2L28 10Q0 17 -28 10ZM-19 19H19L12 26H-12Z", "#fff7ed77");
					path("M-36 0L-5 26Q0 30 5 26L36 0", "#fff4db99", 1.8);
				} else if (a === 25) {
					hinge("Heart", 0, -3);
					oval(0, 3, 5, 7, "#ffd170");
					path("M0 10C-13 -5 -27 14 0 31C27 14 13 -5 0 10Z", "#ffb63a");
					path("M0 11C-11 -2 -23 13 0 27C23 13 11 -2 0 11Z", "#ff677c");
					path("M-10 13Q-9 9 -6 10", "#ffe7d2", 3);
				} else if (a === 26) {
					hinge("Bow", 0, -4);
					for (const side of [-1, 1])
						local(0, -3, 0, side, 1, () => {
							path("M2 1L15 1L29 24L17 22L12 31Z", edge);
							path("M3 -6C26 -23 35 -19 33 -3C39 19 24 19 3 5Z", b);
							path("M7 -3Q20 -12 28 -10Q20 -10 7 0Z", light);
							path("M7 1Q22 1 28 9Q17 6 7 5Z", edge);
						});
					box(0, -3, 17, 20, 7, edge);
					box(0, -5, 15, 16, 6, light);
				} else {
					for (const side of [-1, 1])
						local(11 * side, -3, side * -0.14, 1, 1, () => {
							hinge(side < 0 ? "LeftBell" : "RightBell", 0, 0);
							oval(0, 4, 4, 7, "#ffdc7a");
							oval(0, 14, 10, 11, "#e89126");
							oval(0, 13, 10, 10, "#ffcb48");
							path("M-9 14H9M0 18V23", "#a4572a", 2);
							oval(0, 18, 2.6, 2.6, "#a4572a");
							oval(-4, 8, 3, 2, "#fff2a8", -0.42);
						});
				}
			});
		} else if (a === 23) {
			local(0, bottom - 12, 0, min(1, w / 85), 1, () => {
				hinge("Scarf", 35, -6);
				local(35, -6, -0.32, 1, 1, () => {
					box(0, 19, 30, 54, 6, edge);
					for (const y of [7, 24]) path("M-15 " + y + "l30 9v9l-30 -9Z", ivory);
					for (let x = -10; x <= 10; x += 5) path("M" + x + " 44v9", b, 4);
				});
				if (c.rig) c.layer(c.accessory + "Band");
				path("M-59 -6Q0 18 59 -6", shade, 27);
				path("M-59 -10Q0 14 59 -10", edge, 26);
				path("M-59 -14Q0 10 59 -14", b, 25);
				for (let x = -54; x <= 54; x += 18) local(x, -2 - x * x * 0.00345, -0.007 * x, 1, 1, () => path("M-9 -12L0 -12L10 12H1Z", ivory));
			});
		} else if (a >= 16 && a <= 19) {
			local(0, bottom - 14, 0, min(1, w / 85), 1, () => {
				path("M-52 -5Q0 16 52 -5", shade, 18);
				if (a === 16) {
					path("M-60 -15Q0 4 60 -15Q46 12 7 29Q0 33 -7 29Q-46 12 -60 -15Z", b);
					path("M-51 -9Q0 9 51 -9", edge, 5);
					for (const x of [-22, 0, 22]) star(x, x ? 6 : 15, 5, ivory);
					path("M49 -9Q60 -32 73 -21Q67 -11 57 -9Q78 -10 72 7Q54 5 49 -9", b);
				} else if (a === 17) {
					hinge("Scarf", -38, -4);
					local(-38, -4, 0.4, 1, 1, () => {
						box(0, 17, 32, 54, 8, edge);
						path("M-15 24H15M-15 34H15", light, 5);
						for (let j = -12; j <= 12; j += 8) path("M" + j + " 39v10", b, 6);
					});
					if (c.rig) c.layer(c.accessory + "Band");
					path("M-59 -7Q-5 21 58 -7", edge, 29);
					path("M-59 -17Q0 11 59 -17", b, 28);
					path("M-57 -23Q0 4 55 -23", light, 4);
					local(-36, -10, 0.3, 1, 1, () => box(0, 0, 29, 41, 10, b));
				} else if (a === 18) {
					path("M-59 -19Q0 4 59 -19L44 2Q24 16 0 -2Q-24 16 -44 2Z", b);
					path("M-54 -13Q0 9 54 -13", light, 4);
					oval(0, -2, 11, 11, "#ffbf36");
					star(0, -3, 7, ivory);
				} else {
					path("M-54 -9Q0 13 54 -9", edge, 14);
					path("M-54 -11Q0 9 54 -11", b, 11);
					hinge("Bell", 0, -1);
					oval(0, 13, 16, 16, "#ffbf30");
					oval(-5, 6, 5, 3, "#ffedac", -0.45);
					path("M-15 14H15M0 19V28", "#995026", 3);
					oval(0, 19, 4, 4, "#995026");
				}
			});
		} else if (a === 11) {
			local(0, bottom - 11, 0, min(1, w / 84), 1, () => {
				hinge("Scarf", 34, 0);
				local(34, 0, -0.32, 1, 1, () => {
					box(0, 19, 25, 50, 8, edge);
					for (let x = -8; x <= 8; x += 8) path("M" + x + " 41v6", edge, 6);
					path("M-11 32H11", ivory, 4);
				});
				if (c.rig) c.layer(c.accessory + "Band");
				path("M-56 -8Q0 14 56 -8", edge, 24);
				path("M-56 -13Q0 9 56 -13", b, 22);
				path("M-51 -17Q-7 0 49 -16", light, 3);
				for (const s of [-1, 1]) local(s * 39, -7, -0.27 * s, 1, 1, () => path("M0 -10V10", ivory, 5));
			});
		}
		c.restore();
	}
	function dimensions(i) {
		if (i >= 34)
			return [
				[86, 76, 80],
				[66, 69, 62],
				[72, 71, 70],
				[90, 73, 72],
				[91, 88, 89],
				[88, 86, 84],
				[76, 84, 79],
				[80, 86, 86],
				[83, 82, 83],
				[76, 71, 82],
				[80, 73, 86],
				[80, 75, 79],
				[80, 80, 83],
				[78, 65, 70],
				[69, 81, 66],
				[82, 89, 79],
				[80, 85, 81],
				[71, 70, 81],
				[84, 82, 78],
				[94, 93, 94],
				[81, 61, 77],
				[83, 83, 84],
				[94, 69, 69],
				[87, 77, 77],
				[91, 77, 77],
				[88, 77, 77],
				[88, 77, 77],
				[90, 85, 79],
				[90, 77, 77],
				[98, 77, 77],
				[80, 77, 77],
				[90, 64, 64],
				[85, 77, 77],
				[84, 83, 75],
				[72, 87, 80],
				[82, 82, 72],
			][i - 34];
		return [
			[94, 94, 94],
			[91, 85, 82],
			[99, 67, 67],
			[99, 71, 68],
			[94, 97, 91],
			[87, 78, 84],
			[90, 70, 76],
			[76, 96, 94],
			[97, 97, 97],
			[92, 89, 88],
			[92, 87, 88],
			[89, 79, 74],
			[88, 70, 76],
			[89, 74, 72],
			[89, 96, 72],
			[82, 96, 96],
			[89, 72, 72],
			[89, 72, 72],
			[81, 77, 77],
			[89, 72, 72],
			[89, 90, 90],
			[96, 79, 79],
			[89, 72, 72],
			[89, 72, 72],
			[83, 78, 77],
			[91, 65, 69],
			[87, 71, 74],
			[80, 81, 79],
			[80, 69, 71],
			[78, 74, 68],
			[88, 77, 78],
			[94, 68, 72],
			[83, 75, 71],
			[88, 78, 78],
		][i];
	}
	// Keep one shoulder and one moving flipper on each side. Only its
	// visibility over the belly changes as it swings out of the back plane.
	function flippers(color, front) {
		const clap = c.split ? 0 : pose[2] * (0.82 + 0.18 * cos(t * 8.5));
		const reach = clap + (1 - clap) * kick;
		const depth = ease(reach / 0.56);
		if (!c.split && (front ? depth === 0 : depth === 1)) return;
		for (const side of [-1, 1]) {
			const layer = side < 0 ? "leftFlipper" : "rightFlipper";
			c.layer(layer);
			if (c.split) {
				// Carry the shoulder through the same fit and accessory offsets as the body.
				const [a, b, d, e, x, y] = c.getTransform();
				const origins = (c.pose.shoulders ??= {});
				origins[layer] = round2((x + a * side * 80 + d * 32) / 3.1) + "% " + round2((y + b * side * 80 + e * 32) / 3.1) + "%";
			}
			const rest = -0.3 + 0.13 * sin(3 * t + side);
			const angle = rest + (1.17 - rest) * reach;
			local(side * (80 - 30 * reach), 32 + 2 * reach, side * angle, side, 1, () => {
				if (front && !c.split) c.globalAlpha *= depth;
				plush(0, 14 + 8 * reach, 16, 32, color);
			});
		}
	}
	function expression(p) {
		const ink =
			p.ink === "auto"
				? (p.shape < 12 || (p.shape >= 34 && p.shape !== 45)) && rgb(p.color).reduce((a, b) => a + b, 0) < 220
					? ivory
					: black
				: p.ink;
		const y = (p.shape >= 34 && p.shape <= 55) || p.shape >= 67 ? 20 : p.shape === 14 ? 16 : p.shape >= 18 ? 39 : p.shape >= 12 ? 30 : 24;
		const natural = !p.mouth || p.mouth === "Natural";
		if (!natural && p.mouth !== "None" && ![15, 20].includes(p.shape)) {
			local(0, y, 0, 1, 1, () => {
				if (p.mouth === "Grin") {
					path("M-11 -3Q0 0 11 -3Q10 10 0 10Q-10 10 -11 -3", black);
					oval(0, 7, 6, 2.6, "#fc8496");
				} else if (p.mouth === "Surprised") oval(0, 1, 5, 7, ink);
				else if (p.mouth === "Tiny") path("M-4 0Q0 4 4 0", ink, 2.7);
				else path(p.mouth === "Smile" ? "M-10 -2Q0 9 10 -2" : "M-9 4Q0 -5 9 4", ink, 3.3);
			});
		}
		const brow = p.brows || "Natural",
			show = brow === "Natural" ? max(trouble, surprise, curious, confused) : 1;
		if (show > 0 && !c.rig)
			for (const side of [-1, 1]) {
				const angle = (brow === "Determined" ? -0.34 : brow === "Curious" ? side * 0.31 : 0) + trouble * 0.46 + 0.22 * confused * side;
				const level = (p.frames ? -38 : -28) - (brow === "Raised" ? 6 : 0) - 5 * surprise - 4 * side * (curious + confused);
				local(side * faceLayout(p).distance, level, angle * side, show, show, () => path("M-8 0Q0 -4 8 0", ink, 3.4));
			}
		if (!naturalMouth(p) || c.rig) return;
		if (surprise > 0) oval(0, y, 5 * surprise, 8 * surprise, ink);
		else if (p.shape < 12 && trouble > 0) local(0, 21, 0, trouble, trouble, () => path("M-9 4Q0 -6 9 4", ink, 3));
	}
	function details(p) {
		const i = p.shape,
			animal = (i >= 12 && i < 34) || (i >= 56 && i <= 63);
		const y = animal ? (i >= 18 ? 34 : 24) : 20;
		if (p.whiskers === "Fine" || p.whiskers === "Curled")
			for (const s of [-1, 1])
				local(0, 0, 0, s, 1, () =>
					path(p.whiskers === "Fine" ? "M38 14L76 9M37 21L72 28" : "M39 17Q78 9 72 22Q68 29 64 22M40 25L64 32", "#512e39b0", 2.5),
				);
		if (p.teeth === "Fangs") for (const s of [-1, 1]) local(8 * s, y + 2, 0, s, 1, () => path("M-4 0Q1 22 4 0Z", ivory));
		if (p.teeth === "Buck") {
			box(0, y + 8, 13, 12, 3, ivory);
			path("M0 " + (y + 3) + "v11", "#dec3b9", 1.5);
		}
		if (p.nose === "Button") oval(0, y - 9, 8, 6, "#392638");
		if (p.nose === "Triangle") local(0, y - 8, 0, 1, 1, () => path("M-10 -5Q0 -9 10 -5Q4 6 0 6Q-4 6 -10 -5", "#392638"));
		if (p.nose === "Heart") local(0, y - 8, 0, 1, 1, () => path("M0 7C-23 -5 -5 -14 0 -5C5 -14 23 -5 0 7", "#e8506a"));
	}
	function bodyDetails(p, w, top, bottom) {
		const b = p.color,
			d = tone(b, -0.16);
		if (p.feet === "On" && ![14, 15, 18, 20, 21].includes(p.shape))
			for (const s of [-1, 1]) {
				if (c.rig) c.layer("shoe" + s);
				oval(s * w * 0.37, bottom, 22, 14, p.pawColor === "auto" ? d : p.pawColor);
			}
		if (p.aura && p.aura !== "None") {
			if (c.rig) c.layer("aura");
			if (p.aura === "Ring") c.shape('<ellipse rx="116" ry="55"', p.coat, 9);
			else
				for (let j = 0; j < 3; j++) {
					const x = j === 0 ? -105 : j === 1 ? 89 : 104,
						y = [-32, -59, 24][j];
					if (p.aura === "Stars") star(x, y, 10 + j * 2, p.coat);
					if (p.aura === "Satellites") oval(x, y, 10 + j * 2, 10 + j * 2, p.coat);
					if (p.aura === "Trail") path("M-52 " + (j * 26 - 39) + "l" + (-45 - j * 9) + " " + (-16 + j * 3), p.coat, 10 - j * 2);
				}
		}
		if (p.fur && p.fur !== "Smooth") {
			if (c.rig) c.layer("ruff");
			for (const s of [-1, 1])
				local(0, 0, 0, s, 1, () => {
					if (p.fur === "Tuft") local(0, -top + 8, 0, 1, 1, () => path("M-15 9Q5 -21 37 -30Q18 -5 19 20Z", b));
					else
						local(w - 15, 6, 0, 1, p.fur === "Long" ? 1.35 : 0.85, () =>
							path("M-34 -41Q10 -42 30 -12L18 -11L34 4L20 6L28 25L14 22L15 41Q-10 33 -30 22", b),
						);
				});
		}
	}
	function character(p, part) {
		const i = p.shape,
			[w, top, bottom] = dimensions(i);
		const neutral = part === "eyes" || part === "frames" || part === "extra";
		const q = neutral ? { ...p, color: "#ebecee" } : p;
		if (i === 18 || p.crest === "Antlers") c.scale(0.92, 0.92);
		c.translate(0, headOffset(part === "shape" ? { ...p, extra: 0 } : p));
		if (part === "shape") {
			if (i >= 12 && i < 34) petBack(p);
			silhouette(i, p.color, p);
			return;
		}
		if (c.rig) c.pose.bounds = { w, top, bottom };
		if (p.neck === 18 && (!neutral || part === "extra")) {
			c.layer("neckBack");
			c.accessory = "neckBack";
			accessory(p, top, w, bottom, "cape");
			c.layer("body");
		}
		// In stills shade the coat over the ears, feet and tail in one pass.
		if (!c.rig && i >= 12 && i !== 21) c.layer("material");
		if (!neutral && (!c.rig || !p.tail || p.tail === "Natural")) tail(p);
		if (i === 21) {
			flippers(q.color, false);
			c.layer(c.split ? "body" : "seal");
		}

		if (!neutral) bodyDetails(q, w, top, bottom);
		const natural = !p.crest || p.crest === "Natural";
		const earLook = p.earColor && p.earColor !== "auto" ? { ...q, color: p.earColor } : q;
		if (i < 34 && (natural || p.crest === "Antlers" || [14, 15, 20, 21].includes(i))) petBack(earLook);
		if (c.rig) c.layer("crest");
		if (!natural && p.crest !== "Antlers") crest(earLook);
		const bodyShape = i;
		if (!part && i === 20) c.rotate(0.21 * sin(1.75 * t) + (c.split ? 0 : 0.44 * pose[0] + kick * 0.36));
		if (!part && i === 14) c.translate(0, -11 * (1 - sleep) * max(0, sin(t * 3.25)) ** 6);

		if (neutral) silhouette(i, q.color, q);
		else {
			c.layer("material");
			fabric(bodyShape, q.color, q);
			if (i === 27) {
				const dark = "#282332";
				oval(16, -60, 10, 8, dark, 0.2);
				oval(31, -51, 5, 5, dark);
				oval(60, 30, 8, 10, dark, 0.27);
				oval(-59, 26, 5, 6, dark);
				oval(-43, 36, 10, 8, dark, -0.32);
				oval(19, 58, 7, 5, dark);
			}
			if (c.rig && bibs[bodyShape]) {
				c.pose.bounds.bib = bibs[bodyShape];
				c.layer("bib");
				silhouette(bodyShape, p.bellyColor && p.bellyColor !== "auto" ? p.bellyColor : bodyShape === 15 ? "#fff6de" : "#fff5df");
			}
		}
		if (natural && !neutral && (i === 24 || i === 27 || i === 28))
			for (const side of [-1, 1])
				local(0, 0, 0, side, 1, () => {
					c.layer("drop" + side);
					if (i === 24) {
						path(
							"M41 -63C61 -71 94 -48 102 -19C117 34 76 55 68 13C66 -6 66 -37 41 -63Z",
							p.color === "#ffba46" ? "#c3742b" : tone(p.color, -0.28),
						);
						path(
							"M39 -64C63 -74 91 -50 101 -25Q113 4 99 20Q93 28 90 23Q88 34 80 27C65 13 81 -23 39 -64Z",
							p.color === "#ffba46" ? "#e59231" : tone(p.color, -0.14),
						);
						path("M60 -56Q82 -46 87 -27", p.color === "#ffba46" ? "#f7ab46" : tone(p.color, 0.08), 5);
					} else if (i === 27) {
						const col = side === -1 ? "#272331" : "#fffaf0";
						path("M47 -63C85 -57 119 3 88 18Q74 24 67 -11Q65 -44 47 -63Z", "#39293440");
						path("M42 -66Q68 -71 93 -39C115 -7 96 24 82 11C69 -2 80 -39 42 -66Z", col);
						if (side === 1) {
							oval(85, -35, 9, 11, "#302b36", -0.25);
							oval(93, -6, 5, 6, "#302b36");
						}
					} else {
						path("M37 -56C64 -75 96 -28 104 5C117 47 99 64 80 58C50 48 79 -21 37 -56Z", "#351e28");
						path(
							"M40 -58C63 -67 89 -35 101 3C116 51 89 64 78 46C68 21 85 -3 40 -58Z",
							p.color === "#87422f" ? "#552a2b" : tone(p.color, -0.32),
						);
						path("M64 -40Q88 -22 92 17", p.color === "#87422f" ? "#71362e" : tone(p.color, -0.09), 5);
					}
				});
		// The transform stack does not restore the drawing layer. Start the
		// face after both ears, so ear motion never moves the muzzle or patch.
		c.layer("face");
		const { rise, distance, eyeY, travel } = faceLayout(p);

		const yaw = c.split ? 0 : turn,
			pitch = c.split ? 0 : tilt;
		local(yaw * travel, rise + pitch * 18, 0.08 * yaw, cos(yaw * 0.84), cos(pitch * 0.55), () => {
			if (!neutral && p.face !== "Off") {
				// The native motion path owns the entire natural mouth, from
				// the resting smile through a yawn and back.
				if (p.muzzleColor && p.muzzleColor !== "auto" && ![14, 15, 20, 64].includes(i)) {
					petFace({ ...p, nose: "None", mark: "Blush" }, false);
					oval(0, 24, 34, 22, p.muzzleColor);
					if (p.nose === "Natural") oval(0, i >= 18 ? 21 : 16, 9, 7, black);
					if (!c.rig && naturalMouth(p)) path(i >= 18 ? "M-10 34Q0 42 10 34" : "M-10 25Q0 32 10 25", black, 3);
				} else petFace(p, naturalMouth(p) && !c.rig && !surprise);
				details(p);
				marks(p);
				expression(p);
			}
			c.layer("eyes");
			if (c.split && !c.rig) {
				const [, , , scaleY, , offsetY] = c.getTransform();
				c.pose.eyeLine = round2((offsetY + eyeY * scaleY) / 3.1);
			}
			if ((!neutral && p.face !== "Off") || part === "eyes") {
				for (let s of [-1, 1]) {
					c.save();

					if (c.rig) c.layer("eye" + s);

					const fit =
						([2, 4, 6, 7, 8, 10].includes(p.frames) ? 0.72 : 1) *
						(1 + 0.17 * surprise - 0.13 * stretch + (s === 1 && !c.rig && pose[3] ? 0.23 : 0));
					local(
						s * distance + gaze,
						eyeY,
						0,
						(fit * (1 - s * turn * 0.14) * (p.eyeSize || 100)) / 100,
						(fit * (p.eyeSize || 100)) / 100,
						() => eye(q, s),
					);
					c.restore();
				}
			}
			c.layer("outfit");
			if ((!neutral && p.face !== "Off") || part === "frames")
				local(
					p.framesOffsetX || 0,
					p.framesOffsetY || 0,
					((p.framesAngle || 0) * PI) / 180,
					(p.framesScale || 100) / 100,
					(p.framesScale || 100) / 100,
					() => glasses(p),
				);
		});
		c.layer(c.rig ? "neck" : "collar");
		c.accessory = "neck";
		if ((!neutral || part === "extra") && p.jacket) {
			c.accessory = "neckJacket";
			if (c.rig) c.layer(c.accessory);
			accessory(p, top, w, bottom, "jacket");
			c.accessory = "neck";
			if (c.rig) c.layer("neck");
		}
		if ((!neutral || part === "extra") && p.neck) accessory(p, top, w, bottom, "neck");
		if ((!neutral || part === "extra") && p.audioGear) {
			if (c.rig) c.layer("collarAudio");
			c.accessory = "collarAudio";
			accessory(p, top, w, bottom, "audio");
		}
		if (c.rig) c.layer("collar");
		c.accessory = "collar";
		if (!neutral || part === "extra") accessory(p, top, w, bottom);
		if ((!neutral || part === "extra") && p.charm) {
			if (c.rig) c.layer("collarCharm");
			c.accessory = "collarCharm";
			accessory(p, top, w, bottom, "charm");
		}
		if (!neutral) {
			c.layer("paws");
			paws(p);
		}
		if (i === 21 && !c.split) flippers(q.color, true);
	}
	// The glint travels across the glass as the bulb nods. Keep it in screen
	// space so ears, hats and head turns don't send it swinging around the face.
	function idea(amount, light, tall, left) {
		const rise = ease((amount - 0.06) / 0.84);
		if (!rise) return;
		const nod = sin(2.25 * t - 0.4);
		const scale = rise * (0.91 + 0.09 * light) + 0.085 * sin(PI * rise);
		const yaw = 0.2 * sin(2.25 * t);
		const x = (left ? -1 : 1) * ((tall ? 93 : 83) + 11 * rise),
			y = -70 - rise * ((tall ? 31 : 22) + 4 * nod + 3 * light);
		if (c.animated) c.cue("", x, tall ? -101 : -92);
		local(
			x,
			c.animated ? (tall ? -101 : -92) : y,
			c.animated ? 0 : 0.15 + 0.09 * nod - 0.3 * (1 - rise),
			c.animated ? 1 : scale,
			c.animated ? 1 : scale,
			() => {
				// Short rays show up just after the upward glance.
				c.cue("Rays", 0, -4);
				const rays = c.animated ? 1 : ease((light - 0.35) / 0.65);
				if (rays)
					for (let j = -2; j <= 2; j++) {
						local(0, -4, j * 0.71, 1, 1, () => {
							c.globalAlpha *= rays;
							path("M0 -27V" + (-28 - 7 * rays), "#ffab22", 3.7);
						});
					}
				c.cue("Bulb");
				oval(0, 24, 6, 5, "#434056");
				path("M-18 7Q-10 15 -10 21H10Q10 15 18 7Z", "#ffae24");
				plush(0, -4, 21.5, 21.5, "#ffb72e");
				local(0, -4, 0, 1, 1, () => {
					c.cue("Glow");
					c.globalAlpha = c.animated ? 0.63 : 0.63 * light;
					oval(0, 0, 21, 21, "#ffe870");
				});
				c.cue("Glint");
				local(c.animated ? 0 : yaw * 12, 0, 0, c.animated ? 1 : cos(yaw), 1, () => {
					path("M-4 16L-5 6Q-14 -4 -7 -3Q0 4 7 -3Q14 -4 5 6L4 16", "#fffbe5", 2.8);
					path("M-14 -9Q-12 -16 -5 -17", "#fff7cf", 3.8);
				});
				c.cue("Socket");
				box(0, 20, 21, 11, 4, "#726e82");
				box(0, 17, 22, 4.5, 2.2, "#a8a5b7");
				box(0, 23, 20, 4, 2, "#9691a3");
			},
		);
	}
	function draw(scene, p, time = 0, states = [0, 0, 0], gx = 0, gy = 0, part = "", reaction = 0) {
		c = scene;
		size = 310;
		t = time;
		kick = reaction;
		play = p.temper === "Playful";
		wink = p.temper === "Mischievous" ? max(reaction, ease((0.3 - abs((t % 5) - 4.7)) / 0.18)) : 0;

		pose = states;
		const [listen, think, done, research = 0, code = 0, wait = 0, nap = 0] = pose;
		const reading = pose[7] || 0,
			testing = pose[8] || 0;
		trouble = pose[9] || 0;
		excited = pose[10] || 0;
		curious = pose[11] || 0;
		surprise = pose[12] || 0;
		relieved = pose[13] || 0;
		confused = pose[14] || 0;
		const rest = 1 - sat(pose.reduce((a, b) => a + b, 0) + kick);
		stretch = part ? 0 : rest * max(0, cos(t * 0.45 - 4.6)) ** 18;
		sleep = nap;
		const owl = p.shape === 20;
		const glance = (1 + sin(2.25 * t)) / 2;
		const lean = (1 + sin(2.25 * t - 0.32)) / 2;
		const light = ((1 + sin(2.25 * t - 0.55)) / 2) ** 3;

		const still = !!part,
			bob = still ? 0 : sin(t * 2.65),
			z = still ? 0 : sin(t * 1.56);
		turn = still
			? 0
			: gx * 0.46 +
				(p.temper === "Curious" || owl ? 0.38 : p.temper === "Focused" ? 0.04 : 0.18) * z +
				0.36 * listen +
				research * 0.37 * sin(t * 4);
		tilt = still ? 0 : gy * 0.48 + 0.11 * bob - 0.23 * listen + 0.35 * sleep + 0.44 * code - 0.26 * wait;
		// Let the eyes lead the head. A little pointer influence remains while thinking.
		turn +=
			0.85 * reading * (0.23 * sin(4 * t) - turn) +
			testing * 0.28 * sin(2.6 * t) +
			curious * 0.35 +
			0.21 * confused * sin(3 * t) +
			0.14 * rest * sin(t * 0.87);
		tilt += 0.88 * (0.63 - tilt) * reading + 0.39 * testing + 0.21 * trouble - 0.34 * surprise - 0.25 * stretch;
		turn += think * (0.2 + 0.37 * glance + 0.09 * gx - turn * 0.92);
		tilt += think * (-0.15 - 0.42 * glance + 0.08 * gy - tilt * 0.92);
		// Brief, asymmetric glances. Let the eyes settle before the head.
		const glanceAt = still ? 0 : rest * max(0, cos(t * 0.98 - 2.6)) ** 8;
		const sideLook = p.temper === "Mischievous" ? -1 : p.temper === "Focused" ? 0.12 : 0.68;
		gaze = still ? 0 : 2.2 * gx * (1 - reading) + 3 * glanceAt * sideLook + 3 * reading * sin(4 * t + 0.4);
		turn += sideLook * glanceAt * 0.23;
		tilt += glanceAt * (p.temper === "Curious" ? -0.23 : p.temper === "Sleepy" ? 0.3 : 0.11);
		const s = size / (still && part !== "extra" ? 278 : 310);

		c.setTransform([s, 0, 0, s, size / 2, size / 2]);

		const bounce =
			1 +
			0.09 * stretch +
			0.045 * excited * sin(10 * t) +
			0.04 * surprise -
			0.06 * relieved +
			0.022 * bob +
			0.055 * listen +
			0.044 * done -
			0.08 * sleep +
			0.06 * kick * sin(t * 13);

		const rot =
			(p.temper === "Curious" ? 0.15 : 0.055) * z +
			0.14 * listen -
			0.12 * done +
			think * (-0.04 - 0.13 * lean - 0.07 * z) +
			wait * 0.18 +
			confused * 0.29 * sin(t * 2) +
			curious * 0.21 +
			0.06 * trouble * sin(6 * t) +
			kick * 0.13 * sin(10 * t);
		const lift =
			-(play ? 10 : 4) * bob -
			4 * listen -
			7 * done -
			9 * kick +
			8 * sleep -
			13 * excited * max(0, sin(7 * t)) ** 2 -
			9 * surprise +
			6 * relieved -
			4 * stretch;

		c.save();
		if (!c.rig) {
			const [sx, sy] = proportions(p);
			c.scale(sx, sy);
		}
		if (!still) {
			if (hasTail(p)) {
				c.translate(-13, 0);
				c.scale(0.94, 0.94);
			}
			if (!c.split) c.scale(1 - 0.12 * max(research, code, wait, sleep), 1 - 0.12 * max(research, code, wait, sleep));
		}
		if (!c.split) c.translate(0, lift);
		// Keep the whole avatar in view and make room for the idea.
		const fit = 1 - 0.09 * think - 0.09 * max(reading, testing, excited, trouble, confused);
		if (c.split) {
			// Apply the pose on persistent native layers. Reusing the same rest
			// geometry lets the window interpolate from the pose already on screen.
			const scale = fit * (1 - 0.12 * max(research, code, wait, sleep));
			c.pose = {
				x: -10 * think,
				y: lift + think * (9 - 5 * light) - 6 * code,
				angle: rot,
				sx: scale * (2 - bounce + 0.09 * listen),
				sy: scale * bounce,
				turn,
				tilt,
			};
			// Bake each moving piece in its rest orientation. The native parent
			// carries its turn and tilt, so the same texture survives a pose change.
			t = 0;
			character(p, part);
			t = time;
		} else
			local(-10 * think, think * (9 - 5 * light) - 6 * code, rot, fit * (2 - bounce + 0.09 * listen), fit * bounce, () =>
				character(p, part),
			);
		c.layer("cue");
		if (c.animated || (c.split && code)) c.scale(1 - 0.12 * max(research, code, wait, sleep), 1 - 0.12 * max(research, code, wait, sleep));
		if (reading > 0.005)
			local(0, book.y, 0, reading, reading, () => {
				const drawPage = (svg) => c.out.push('<g transform="' + c.transform() + '">' + svg + "</g>");
				c.cue();
				drawPage(book.pages);
				if (c.animated) {
					c.cue("Leaf");
					drawPage(book.leaf);
					c.cue("Cover");
				}
				drawPage(book.cover);
			});
		if (testing > 0.005)
			local(0, clipboard.y, 0, testing, testing, () => {
				const draw = (svg) => c.out.push('<g transform="' + c.transform() + '">' + svg + "</g>");
				draw(clipboard.board);
				clipboard.x.forEach((x, j) => {
					c.cue("Check" + j, x, 5);
					if (c.animated || j < 3) local(x, 5, 0, 1, 1, () => draw(clipboard.check));
				});
			});
		if (trouble > 0.01)
			local(92, -83 + 4 * sin(t * 2), 0.08 * sin(5 * t), trouble, trouble, () => {
				c.cue();
				oval(0, 0, 27, 27, "#ed6344");
				box(0, -5, 6, 19, 3, ivory);
				oval(0, 11, 3.5, 3.5, ivory);
			});
		if (research > 0.01)
			local(max(26, faceLayout(p).distance), headOffset(p) + faceLayout(p).rise + faceLayout(p).eyeY, 0, research, research, () => {
				c.out.push('<g transform="' + c.transform() + '">' + magnifier + "</g>");
			});
		if (code > 0.01)
			local(0, laptop.y, 0, code, code, () => {
				const part = (svg) => c.out.push('<g transform="' + c.transform() + '">' + svg + "</g>");
				c.cue();
				part(laptop.lid + laptop.base);
				c.cue("Status");
				part(laptop.light);
			});
		// The question, sleep bubble and bulb share the upper corner.
		// Give the outgoing cue time to fold away before the next one opens.
		const bubble = max(wait, sleep, confused) * (1 - ease(think * 2.2));
		const high = p.shape >= 12 && p.shape !== 15;
		if (bubble > 0.01)
			local(high ? 115 : 92, (high ? -114 : -85) + 4 * sin(t * 3), 0, bubble, bubble, () => {
				oval(0, 0, 31, 27, "#252335");
				oval(-20, 23, 6, 6, "#252335");
				if (max(wait, confused) > sleep) {
					path("M-7 -6 Q-7 -14 1 -14 C14 -14 9 -3 4 0 Q0 1 0 5", "white", 4);
					oval(0, 12, 2.5, 2.5, "white");
				} else path("M-14 -10 H0 L-14 9 H0 M5 -3 H14 L5 9 H14", "white", 3);
			});

		if (p.celebrate && max(done, excited) > 0.05)
			for (let j = 0; j < 4; j++) {
				const a = j * PI * 0.5 + 0.87;
				c.cue("Spark" + j, 115 * cos(a), 115 * sin(a));
				star(115 * cos(a), 115 * sin(a), c.animated ? 13 : max(done, excited) * (13 + 4 * sin(6 * t + j)), j % 2 ? "#ffae00" : p.color);
			}
		c.restore();
		c.layer("cue");
		if (think > 0)
			idea(
				think * (1 - ease(max(wait, sleep, done, trouble, confused) * 2.2)),
				light,
				p.shape === 18 || p.crest === "Antlers",
				p.shape === 41 || p.shape === 43,
			);
	}
	return draw;
}

const draw = painter();
