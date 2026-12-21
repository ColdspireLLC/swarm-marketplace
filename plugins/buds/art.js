// Vector shapes only. Every layer has the same origin, so Swarm can move
// the eyes, clothing and activity separately on the window's animation clock.
const round2 = (x) => Math.round(x * 100) / 100;
// The two printed sheets take turns covering each other. Reset each
// sheet only when the next one covers it, so no return stroke is visible.
function paper(lines) {
	return (
		'<path d="M0 -31Q24 -44 58 -36V32Q28 25 0 36Z" fill="#e2d3b8"/>' +
		'<path d="M0 -31Q24 -44 56 -36V29Q28 21 0 35Z" fill="#fffaea"/>' +
		lines.map((w, j) => '<path d="M11 ' + (-19 + j * 12) + "l" + w + ' -3" fill="none" stroke="#998e82" stroke-width="3"/>').join("")
	);
}
const first = paper([34, 28, 35, 19]);
const second = paper([24, 35, 21, 33]);
export const book = {
	period: 5.2,
	duration: 0.9,
	lift: 0.17,
	spread: '<g transform="scale(-1 1)">' + second + "</g>" + second,
	sheets: [
		{ key: "Next", svg: first, show: 3.48, hide: 5.2 },
		{ key: "First", svg: first, show: 0, hide: 4.68, start: 1.04 },
		{ key: "Second", svg: second, show: 3.36, hide: 4.86, start: 3.64 },
	],
};
// Only these expressions own a movable mouth. Beaks and chosen
// mouths (including None) stay part of the face in every pose.
export function naturalMouth(p) {
	return (!p.mouth || p.mouth === "Natural") && p.shape !== 15 && p.shape !== 20;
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
	const bleed = p.offsetX || p.offsetY || p.angle || p.scale > 100;
	const svg = (content, key) =>
		'<svg xmlns="http://www.w3.org/2000/svg" width="310" height="310" viewBox="' +
		(bleed && (key === "collar" || key === "neck" || key?.endsWith("Scarf") || key?.endsWith("Band") || !split)
			? "-40 -40 390 390"
			: "0 0 310 310") +
		'" stroke-linejoin="round" stroke-linecap="round">' +
		(scene.defs.length && content.includes("clip-path=") ? "<defs>" + scene.defs.join("") + "</defs>" : "") +
		content +
		"</svg>";
	const parts = Object.entries(scene.layers).filter(([, v]) => v.length);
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
			if (side === 1 && (!p.crest || p.crest === "Natural") && ![1, 3, 4, 5, 7, 8, 10].includes(p.extra)) {
				path("M-15 -85C-17 -96 -7 -111 7 -111C17 -111 4 -102 4 -98C24 -111 34 -99 12 -88Z", p.color);
			}
			layer("fin" + side);
			path("M64 -9C90 -11 116 33 110 52C105 67 72 41 65 21Z", tone(p.color, -0.21));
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
	const { sin, cos, PI, sqrt, max, min, abs, round, hypot, exp } = Math,
		tau = PI * 2;
	const sat = (x) => min(1, max(0, x)),
		ease = (x) => sat(x) ** 2 * (3 - 2 * sat(x));
	const black = "#211d27",
		ivory = "#fffaf0";
	let stretch, trouble, excited, curious, surprise, relieved, confused;
	let c, t, size, pose, turn, tilt, blink, sleep, wink, kick, play;
	let lag = 0,
		gaze = 0;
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
		"M-85 -11Q-86 -117 -59 -91L-26 -65Q0 -70 26 -65L59 -91Q86 -117 85 -11 C115 102 -115 102 -85 -11Z",
	];
	function silhouette(i, color) {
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
		} else if (i < 13) path(paths[i], color);
		else if (i === 15) path(penguin.body, color);
		else if (i === 18) oval(0, 0, 81, 77, color);
		else if (i === 20) oval(0, 0, 89, 90, color);
		else if (i === 21) oval(0, 0, 96, 79, color);
		else box(0, 0, 178, 145, 71, color);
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
		15: penguin.bib,
		19: "M-120 -11H-88C-49 -11 -31 12 0 12S49 -11 88 -11H120V112H-120Z",
		22: "M-120 15H-88Q-66 13 -61 -4C-53 -31 -19 -57 -11 -22Q-6 16 0 16Q6 16 11 -22C19 -57 53 -31 61 -4Q66 13 88 15H120V112H-120Z",
		23: "M46 -12Q65 -22 89 -12Q94 13 55 28Q35 10 46 -12ZM-46 -12Q-65 -22 -89 -12Q-94 13 -55 28Q-35 10 -46 -12Z",
	};
	function fabric(i, color, p) {
		silhouette(i, color);
		// The coat shares the silhouette's transform and lighting. Only the
		// expression and gaze move on top of it as the head turns.
		const bib = !c.rig && bibs[i];
		if (!bib && i !== 12 && (!p.pattern || p.pattern === "Solid")) return;
		c.save();
		const start = c.out.length;
		silhouette(i, "white");
		c.clip(c.out.splice(start).join(""));
		const coat = p.coat || ivory;
		if (p.pattern === "Tuxedo") oval(0, 84, 60, 66, coat);
		if (p.pattern === "Patches") {
			oval(-66, -66, 54, 51, coat);
			oval(84, 58, 40, 42, coat);
		}
		if (p.pattern === "Stripes") for (let x = -64; x <= 64; x += 32) oval(x, -82, 9, 39, coat);
		if (p.pattern === "Speckles")
			for (let x = -80; x <= 80; x += 32) for (let y = -80; y <= 80; y += 32) if (x * x + y * y > 3100) oval(x, y, 5, 5, coat);
		if (bib) path(bib, i === 15 ? "#fff6de" : "#fff5df");
		if (i === 12)
			for (const side of [-1, 1])
				local(0, 0, 0, side, 1, () => {
					path("M46 -66L69 -87Q74 -88 72 -51Z", "#d76753");
					path("M74 -6L56 -1L73 5M70 12L57 16L68 20", "#50241055");
				});
		c.restore();
	}
	function plush(x, y, w, h, color, a = 0) {
		oval(x, y, w, h, color, a);
	}
	function star(x, y, r, color) {
		local(x, y, 0, r, r, () => path("M0 -1Q.21 -.2 1 0Q.2 .22 0 1Q-.21 .2 -1 0Q-.2 -.21 0 -1", color));
	}
	function tail(p) {
		const i = p.shape,
			kind = p.tail || "Natural";
		if (kind === "None" || (kind === "Natural" && ![12, 19, 22, 23].includes(i))) return;
		// A chain of tapered sections follows the root with a slight lag.
		const fluffy = kind === "Brush" || (kind === "Natural" && i !== 12);
		let x = 49,
			y = 42;
		const wag = (i === 19 ? 0.37 : i === 22 ? 0.46 : 0.26) + (c.split ? 0 : 0.22 * excited + 0.25 * pose[2] + kick * 0.28);
		for (let j = 0; j < 19; j++) {
			const k = j / 18;
			const a = -0.04 - k * (kind === "Curl" ? 3.7 : 2.03) + wag * sin(t * 3.5 - k * 1.7);
			x += cos(a) * 5.2;
			y += sin(a) * 5.2;
			const r = (fluffy ? 10 + 11 * sin(k * 3.14) : 8) * (1 - 0.28 * k);
			const band = kind === "Natural" && i === 23 && Math.floor(j / 4) % 2;
			oval(x, y, r, r, band ? "#6f3031" : k > 0.77 ? ivory : p.color);
		}
	}
	function crest(p) {
		for (let side of [-1, 1])
			local(0, 0, 0, side, 1, () => {
				if (p.crest === "Horns") path("M36 -56Q63 -66 65 -110Q99 -71 64 -33Z", "#ffd087");
				if (p.crest === "Cat ears") {
					if (c.rig) c.layer("cat" + side);
					local(58, -46, 0.13 * sin(3 * t + side), 1, 1, () => {
						path("M-39 0Q-6 -60 16 -66Q35 -66 28 25Z", p.color);
						path("M-10 -10Q6 -46 13 -47L18 -6Z", "#ef956f");
					});
				}
				if (p.crest === "Round ears") {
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
		const i = p.shape,
			b = p.color;
		for (let side of [-1, 1])
			local(0, 0, 0, side, 1, () => {
				if (i === 15) {
					// Still portraits shade the flippers and coat as one layer.
					penguin.back(p, side, (key) => c.layer(c.rig ? key : "material"));
				}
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
				if (i === 19 || i === 22) {
					if (c.rig) c.layer("ear" + side);
					local(
						57,
						-40,
						0.09 * sin(t * 2 + side) + 0.19 * max(0, sin(t * 1.8 + side)) ** 12 * sin(t * 14) - (c.split ? 0 : 0.15 * pose[0]),
						1,
						1,
						() => {
							path("M-33 -6Q-8 -63 14 -69Q33 -70 25 20Z", b);
							path("M-16 -12Q1 -49 11 -50Q20 -42 16 -7Z", i === 19 ? "#7a3529" : "#ffc7b8");
						},
					);
				}
				if (i === 23) {
					plush(64, -54, 32, 35, ivory, 0.52);
					plush(64, -54, 24, 27, "#633138", 0.52);
				}
				if (i === 20) {
					if (c.rig) c.layer("wing" + side);
					local(71, 23, -0.3 + sin(3 * t + side) * 0.13 - (c.split ? 0 : pose[2] * 1.12), 1, 1, () => plush(0, 14, 20, 36, b));
				}
				if (i === 13) {
					if (c.rig) c.layer("ear" + side);
					local(37, -45, 0.2 + sin(t * 2.6 + side) * 0.072, 1, 1, () => {
						plush(0, -27, 20, 52, b);
						oval(0, -30, 10, 36, "#f69399");
					});
				}
				if (i === 14) {
					plush(46, -55, 32, 32, b);
				}
				if (i === 16 || i === 17) {
					plush(62, -60, 35, 35, i === 16 ? "#312c3c" : b);
					if (i === 17) oval(62, -60, 20, 20, "#65261d60");
				}
			});
	}
	function winterFace(i, natural) {
		const cocoa = "#41242b";
		for (const side of [-1, 1])
			local(0, 0, 0, side, 1, () => {
				if (i === 18) {
					oval(48, 22, 10, 5, "#e96d51aa");
					oval(26, -34, 7, 3.8, "#ffe2b4", 0.23);
				}
				if (i === 19) {
					oval(31, -29, 7, 4, ivory, 0.26);
				}
				if (i === 20) {
					oval(31, 1, 38, 42, ivory, side * 0.04);
					oval(31, 0, 25, 25, "#ffd05d");
					for (let j = 0; j < 2; j++) path("M" + (10 + j * 19) + " 57l4 4 4 -4", "#65729380", 3.6);
				}
				if (i === 22) {
					oval(30, -40, 7, 3, ivory, 0.27);
				}
				if (i === 23) {
					oval(29, -27, 16, 8, ivory, -0.42);
					oval(34, 11, 12, 23, "#763137", -0.51);
				}
				if (i === 21) {
					for (let j = -1; j <= 1; j++) path("M35 " + (26 + j * 6) + "l26 " + j * 8, cocoa, 2.5);
				}
			});
		if (i === 20) {
			path("M-10 22Q0 14 10 22L0 35Z", "#ed8325");
			return;
		}
		if (i !== 19 && i !== 22) plush(0, 32, i === 18 ? 36 : 32, i === 18 ? 24 : 21, "#fff1d7");
		if (natural) path("M-12 36Q-5 41 0 34Q5 41 12 36", cocoa, 2.8);
		if (natural) path("M0 28V34", cocoa, 2.6);
		plush(0, 23, i === 18 ? 15 : 11, i === 18 ? 11 : 8, cocoa);
		oval(-4, 20, 3.5, 1.8, "#ffffff88", -0.35);
	}
	function petFace(p, natural) {
		const i = p.shape;
		if (i < 12) return;
		if (i >= 18) return winterFace(i, natural);
		for (let s of [-1, 1])
			local(0, 0, 0, s, 1, () => {
				if (i === 16) oval(30, -4, 23, 28, "#443847", -0.53);
				if (i !== 16 && i !== 15) oval(46, 15, 11, 6, "#fc716480");
			});
		if (i === 12 || i === 17) oval(0, 28, 32, 19, ivory);
		if (i === 14 && !natural) return;
		if (i === 14) path("M-15 13Q0 25 15 13", black, 4);
		else if (i === 15) penguin.face(p);
		else {
			path("M-7 17Q0 13 7 17Q5 24 0 24Q-5 24 -7 17", black);
			if (natural) path("M-10 27Q-6 31 0 24Q6 31 10 27", black, 2.5);
		}
	}
	function eye(p, s) {
		const e = s === 1 && p.rightEye >= 0 ? p.rightEye : p.eyes,
			ink =
				p.ink === "auto"
					? p.shape === 16 || (p.shape !== 15 && rgb(p.color).reduce((a, b) => a + b, 0) < 220)
						? "#fffef8"
						: black
					: p.ink;
		const shine = ink === "#fffef8" || ink === "#ffffff" ? black : "white";
		// Close the open eye down to a line before curving the eyelid.
		const joy = max(e === 7 ? 1 : pose[2], s === 1 ? wink : 0, excited, relieved);
		const closed = ease((joy + sleep - 0.15) / 0.58);
		if (closed > 0) {
			const curve = closed * closed * (sleep * 8 - joy * 13);
			c.save();
			c.globalAlpha *= ease(closed * 1.9);
			path("M-11 " + 2 * joy + " Q0 " + curve + " 11 " + 2 * joy, ink, 4 + 1.6 * joy);
			c.restore();
		}
		if (closed === 1) return;
		c.scale(1, 1 - closed * 0.94);
		c.globalAlpha *= 1 - ease((closed - 0.55) / 0.45);
		if (e === 0 || e === 4 || e === 5) {
			const r = [14, 0, 0, 0, 7, 17][e];
			oval(0, 0, r, r, ink);
			if (p.shape === 15 && e === 0) oval(-4, -5, 3.8, 3.8, shine);
			if (p.shape === 16 && e === 0) {
				if (c.rig) c.layer("pupil" + s);
				oval(turn * 4, 1, 9, 10, shine);
				oval(turn * 4 - 3, -3, 3, 3, ink);
			}
			if (e === 5) {
				oval(-4, -6, 5, 5, shine);
				oval(6, 5, 2, 2, shine);
			}
		} else if (e === 1) box(0, 0, 15, 27, 9, ink);
		else if (e === 2 || e === 3) {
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
		const ink = p.rim;
		path("M-9 -1Q0 -9 9 -1", ink, 5);
		for (let s of [-1, 1])
			local(0, 0, 0, s, 1, () => {
				path("M60 -7L76 -11", ink, 4);
				const shape =
					f === 1 || f === 3
						? "M6 0a27 27 0 1 0 54 0a27 27 0 1 0 -54 0"
						: f === 4
							? "M6 -15Q26 -21 68 -27L61 -2C55 37 9 29 6 -15Z"
							: f === 5
								? "M6 0a24 32 0 1 0 48 0a24 32 0 1 0 -48 0"
								: "M8 -13Q8 -20 16 -20H55Q62 -20 61 -12L58 9Q57 19 48 19H20Q10 19 9 10Z";
				path(shape, f === 3 || f === 6 ? ink : "#ffffff16");
				path(shape, ink, f === 5 ? 4.5 : 5.6);
				if (f === 3 || f === 6) path("M23 -5L31 -13M31 -2L38 -9", "#ffffff41", 4);
			});
	}

	function accessory(p, top, w, bottom) {
		const a = p.extra,
			b = p.accent;
		if (!a) return;
		c.save();
		// Pivot at the actual attachment point. A delayed sway follows the body's bounce.
		const neck = a === 11 || a === 2,
			anchor = neck ? bottom - 9 : a === 1 ? 0 : -top + 10;
		const drift = sin(t * 2.65 - 0.55) * 0.025 + kick * 0.08 * sin(t * 10 - 0.52) + (c.split ? 0 : 0.04 * excited * sin(7 * t - 0.3));
		const factor = (p.scale ?? 100) / 100;
		c.translate(p.offsetX || 0, anchor + (p.offsetY || 0) + 1.8 * sin(t * 2.65 - 0.42));
		c.rotate(((p.angle || 0) * PI) / 180 + (neck ? -1 : 1) * drift);
		c.scale(factor, factor);
		c.translate(0, -anchor);

		if (a === 1) {
			const y = -2,
				rr = w + 6;
			const crown = max(top + 6, 100);
			path("M" + -rr + " " + y + "C" + -rr + " " + -crown * 1.37 + " " + rr + " " + -crown * 1.37 + " " + rr + " " + y, b, 9);
			for (const s of [-1, 1])
				local(s * rr, y, 0, s, 1, () => {
					box(0, 4, 26, 57, 12, b);
					box(13, 4, 12, 38, 8, tone(b, -0.23));
					box(-6, 4, 5, 39, 3, tone(b, 0.28));
				});
		} else if (a === 2 || a === 6) {
			local(a === 2 ? (c.split ? 0 : turn * 18) : 42, a === 2 ? bottom - 9 : -top + 9, a === 2 ? 0 : 0.38, 1, 1, () => {
				for (const s of [-1, 1])
					local(0, 0, 0, s, 1, () => {
						path("M0 -6L34 -20Q45 -24 45 -12V13Q45 25 34 20L0 6Z", b);
						path("M6 0L30 -4L23 4Z", "#0002");
					});
				plush(0, 0, 11, 11, b);
			});
		} else if (a === 3) {
			local(-12, -top + 7, -0.25 + 0.035 * sin(3 * t), 1, 1, () => {
				box(0, -30, 8, 25, 4, b);
				plush(0, -10, 68, 26, b);
				box(0, 7, 101, 12, 6, tone(b, -0.23));
			});
		} else if (a === 4) {
			local(0, -top, 0.12 * sin(2 * t), 1, 1, () => {
				plush(-16, -11, 23, 11, b, 0.57);
				plush(17, -13, 25, 12, b, -0.67);
			});
		} else if (a === 5) {
			c.shape('<ellipse cx="0" cy="' + (-top - 15) + '" rx="57" ry="13"', b, 5);
		} else if (a === 7) {
			local(0, -top + 12, 0.12, 1, 1, () => {
				path("M-61 7C-61 -56 61 -56 61 7Z", b);
				box(23, 6, 116, 12, 6, tone(b, -0.15));
				plush(0, -40, 8, 6, b);
			});
		} else if (a === 8) {
			local(0, -top + 18, -0.13, 1, 1, () => {
				path("M-63 6Q-56 -48 0 -48Q56 -48 63 6", b);
				plush(0, -52, 17, 17, b);
				box(0, 4, 135, 25, 11, tone(b, -0.12));
				for (let j = -5; j <= 5; j++) box(j * 11, 3, 3, 15, 1.5, tone(b, 0.17));
			});
		} else if (a === 9) {
			local(49, -top + 18, 0.24 * sin(t), 1, 1, () => {
				for (let petal = 0; petal < 5; petal++) local(0, 0, (petal * tau) / 5, 1, 1, () => plush(0, -16, 12, 15, b));
				plush(0, 0, 12, 12, "#ffbd28");
			});
		} else if (a === 10) {
			local(-22, -top + 6, -0.22, 1, 1, () => {
				path("M-41 6L-50 -34L-21 -16L0 -46L21 -16L50 -34L41 6Z", b);
				box(0, 4, 86, 8, 4, tone(b, -0.2));
				star(0, -13, 8, ivory);
			});
		} else if (a === 11) {
			local(0, bottom - 10, 0, min(1, w / 84), 1, () => {
				if (c.rig) c.layer(c.accessory + "Scarf");
				local(34, 4, -0.33 + 0.09 * sin(3 * t), 1, 1, () => {
					box(0, 15, 24, 49, 7, tone(b, -0.14));
					box(0, 29, 24, 4, 2, ivory);
				});
				if (c.rig) c.layer(c.accessory + "Band");
				const band = "M-55 -8Q0 10 55 -8";
				path(band, tone(b, -0.22), 22);
				local(0, -4, 0, 1, 1, () => path(band, b, 20));
				for (let side of [-1, 1]) local(36 * side, -7, -0.21 * side, 1, 1, () => box(0, 0, 5, 20, 2, ivory));
			});
		}
		c.restore();
	}
	function dimensions(i) {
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
			[89, 73, 72],
			[82, 96, 96],
			[89, 72, 72],
			[89, 72, 72],
			[81, 77, 77],
			[89, 72, 72],
			[89, 90, 90],
			[96, 79, 79],
			[89, 72, 72],
			[89, 72, 72],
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
		const ink = p.ink === "auto" ? (p.shape < 12 && rgb(p.color).reduce((a, b) => a + b, 0) < 220 ? ivory : black) : p.ink;
		const y = p.shape === 14 ? 16 : p.shape >= 18 ? 39 : p.shape >= 12 ? 30 : 24;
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
				local(side * (p.frames || p.shape === 15 || p.shape >= 18 ? 31 : 26), level, angle * side, show, show, () =>
					path("M-8 0Q0 -4 8 0", ink, 3.4),
				);
			}
		if (!naturalMouth(p) || c.rig) return;
		if (surprise > 0) oval(0, y, 5 * surprise, 8 * surprise, ink);
		else if (p.shape < 12 && trouble > 0) local(0, 21, 0, trouble, trouble, () => path("M-9 4Q0 -6 9 4", ink, 3));
	}
	function character(p, part) {
		const i = p.shape,
			[w, top, bottom] = dimensions(i);
		const neutral = part === "eyes" || part === "frames" || part === "extra";
		const q = neutral ? { ...p, color: "#ebecee" } : p;
		const shift =
			(i === 13 ? 16 : i === 1 || i === 7 ? 6 : i === 11 ? 4 : 0) +
			(part !== "shape" && i !== 13 && [3, 5, 7, 8, 10].includes(p.extra) ? 16 : 0);
		if (i === 18 || p.crest === "Antlers") {
			c.scale(0.92, 0.92);
			c.translate(0, p.neck === 11 || p.extra === 11 ? 13 : 26);
		} else c.translate(0, shift + (i === 19 || i === 22 ? 9 : 0) - (p.neck === 11 || p.extra === 11 ? 13 : 0));
		if (part === "shape") {
			if (i === 15) petBack(p);
			silhouette(i, p.color);
			return;
		}
		if (!neutral && !c.rig) tail(p);
		if (i === 21) {
			flippers(q.color, false);
			c.layer(c.split ? "body" : "seal");
		}
		if (c.rig) c.pose.bounds = { w, top, bottom };
		const natural = !p.crest || p.crest === "Natural";
		if (natural || p.crest === "Antlers" || [15, 20, 21].includes(i)) petBack(q);
		if (c.rig) c.layer("crest");
		if (!natural && p.crest !== "Antlers") crest(q);
		const bodyShape = i === 12 && !natural ? 17 : i;
		if (!part && i === 20) c.rotate(0.21 * sin(1.75 * t) + (c.split ? 0 : 0.44 * pose[0] + kick * 0.36));
		if (!part && i === 14) c.translate(0, -10 * max(0, sin(t * 3)) ** 8);

		if (neutral) silhouette(i, q.color);
		else {
			c.layer("material");
			fabric(bodyShape, q.color, q);
			if (c.rig && bibs[bodyShape]) {
				c.pose.bounds.bib = bibs[bodyShape];
				c.layer("bib");
				silhouette(bodyShape, bodyShape === 15 ? "#fff6de" : "#fff5df");
			}
			c.layer("face");
		}
		const rise = i === 1 || i === 7 ? 12 : i === 5 ? -17 : i === 14 ? -19 : i === 15 ? -12 : i >= 12 ? -6 : -7;

		const yaw = c.split ? 0 : turn,
			pitch = c.split ? 0 : tilt;
		local(yaw * 28, rise + pitch * 18, 0.08 * yaw, cos(yaw * 0.84), cos(pitch * 0.55), () => {
			if (!neutral) {
				// The native motion path owns the entire natural mouth, from
				// the resting smile through a yawn and back.
				petFace(p, naturalMouth(p) && !c.rig && !surprise);
				marks(p);
				expression(p);
			}
			c.layer("eyes");
			if (!neutral || part === "eyes") {
				for (let s of [-1, 1]) {
					c.save();

					if (c.rig) c.layer("eye" + s);
					const distance = p.frames ? 33 : i === 14 ? 37 : i === 15 || i >= 18 ? 31 : p.eyes === 4 ? 19 : 26;
					const fit = ([2, 4, 6].includes(p.frames) ? 0.72 : 1) * (1 + 0.17 * surprise - 0.13 * stretch);
					local(s * distance + gaze, i === 14 && !p.frames ? -9 : 0, 0, fit * (1 - s * turn * 0.14), blink * fit, () => eye(q, s));
					c.restore();
				}
			}
			c.layer("outfit");
			if (!neutral || part === "frames") glasses(p);
		});
		c.layer(c.rig ? "neck" : "collar");
		c.accessory = "neck";
		if (!neutral && p.neck) accessory({ ...p, extra: p.neck, accent: p.neckColor }, top, w, bottom);
		if (c.rig) c.layer("collar");
		c.accessory = "collar";
		if (!neutral || part === "extra") {
			const parallax = c.split || [1, 5].includes(p.extra) ? 0 : turn * (p.extra === 11 ? 4 : 15);
			local(parallax + lag * 6, (c.split ? 0 : tilt) * 8 + abs(lag) * 3, (c.split ? 0 : turn) * 0.045 + lag * 0.105, 1, 1, () =>
				accessory(p, top, w, bottom),
			);
		}
		if (i === 21 && !c.split) flippers(q.color, true);
	}
	// The glint travels across the glass as the bulb nods. Keep it in screen
	// space so ears, hats and head turns don't send it swinging around the face.
	function idea(amount, light, tall) {
		const rise = ease((amount - 0.06) / 0.84);
		if (!rise) return;
		const nod = sin(2.25 * t - 0.4);
		const scale = rise * (0.91 + 0.09 * light) + 0.085 * sin(PI * rise);
		const yaw = 0.2 * sin(2.25 * t);
		const x = (tall ? 93 : 83) + 11 * rise,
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
				research * 0.37 * sin(t * 4) +
				0.16 * code * sin(7 * t);
		tilt = still ? 0 : gy * 0.48 + 0.11 * bob - 0.23 * listen + 0.35 * sleep + 0.19 * code - 0.26 * wait;
		// Let the eyes lead the head. A little pointer influence remains while thinking.
		turn +=
			reading * 0.31 * sin(4 * t) +
			testing * 0.28 * sin(2.6 * t) +
			curious * 0.35 +
			0.21 * confused * sin(3 * t) +
			0.14 * rest * sin(t * 0.87);
		tilt += 0.43 * reading + 0.39 * testing + 0.21 * trouble - 0.34 * surprise - 0.25 * stretch;
		turn += think * (0.2 + 0.37 * glance + 0.09 * gx - turn * 0.92);
		tilt += think * (-0.15 - 0.42 * glance + 0.08 * gy - tilt * 0.92);
		// Brief, asymmetric glances. Let the eyes settle before the head.
		const glanceAt = still ? 0 : rest * max(0, cos(t * 0.98 - 2.6)) ** 8;
		const sideLook = p.temper === "Mischievous" ? -1 : p.temper === "Focused" ? 0.12 : 0.68;
		gaze = still ? 0 : 2.2 * gx + 3 * glanceAt * sideLook;
		turn += sideLook * glanceAt * 0.23;
		tilt += glanceAt * (p.temper === "Curious" ? -0.23 : p.temper === "Sleepy" ? 0.3 : 0.11);
		lag = 0;
		blink = still ? 1 : max(0.065, 1 - exp(-1 * ((((t + 0.6) % 3.78) - 2.25) / 0.075) ** 2));
		blink *= 1 - 0.87 * stretch;
		if (!still && p.temper === "Curious") blink *= 1 - 0.9 * exp(-(((t % 7.56) - 1.94) ** 2) / 0.004);
		if (!still && p.temper === "Sleepy") blink *= 1 - 0.72 * max(0, sin(t * 2)) ** 5;
		const s = size / (still ? 278 : 310);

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
			0.06 * kick * sin(t * 13) +
			0.03 * code * sin(t * 13);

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
		if (!still) {
			const hasTail = p.tail === "Brush" || p.tail === "Curl" || ((!p.tail || p.tail === "Natural") && [12, 19, 22, 23].includes(p.shape));
			if (hasTail) {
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
				y: lift + think * (9 - 5 * light),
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
		} else local(-10 * think, think * (9 - 5 * light), rot, fit * (2 - bounce + 0.09 * listen), fit * bounce, () => character(p, part));
		c.layer("cue");
		if (c.animated) c.scale(1 - 0.12 * max(research, code, wait, sleep), 1 - 0.12 * max(research, code, wait, sleep));
		if (reading > 0.005)
			local(0, 71 + 0.8 * sin(3 * t), 0.04 * sin(2 * t), reading, reading, () => {
				c.cue();
				box(0, 0, 129, 81, 10, "#4776d9");
				const drawPage = (svg) => c.out.push('<g transform="' + c.transform() + '">' + svg + "</g>");
				drawPage(book.spread);
				for (const sheet of book.sheets) {
					if (!c.animated && sheet.show) continue;
					c.cue(sheet.key);
					drawPage(sheet.svg);
				}
			});
		if (testing > 0.005)
			local(0, 77, 0, testing, testing, () => {
				box(0, 0, 139, 54, 14, "#29293c");
				for (let j = 0; j < 4; j++) {
					const x = j * 30 - 45,
						progress = c.animated ? 1 : ease((sin(t * 3 - j * 0.83) + 0.5) / 1.2);
					c.cue();
					oval(x, 0, 10, 10, "#555368");
					c.cue("Check" + j, x);
					if (progress > 0.01)
						local(x, 0, 0, progress, progress, () => {
							oval(0, 0, 10, 10, "#36c59c");
							path("M-4 0L-1 4L5 -4", "white", 2.6);
						});
				}
			});
		if (trouble > 0.01)
			local(92, -83 + 4 * sin(t * 2), 0.08 * sin(5 * t), trouble, trouble, () => {
				c.cue();
				oval(0, 0, 27, 27, "#ed6344");
				box(0, -5, 6, 19, 3, ivory);
				oval(0, 11, 3.5, 3.5, ivory);
			});
		if (research > 0.01)
			local(57 + 30 * sin(3 * t), 12 + 18 * cos(3 * t), 0.18, research, research, () => {
				path("M16 16L40 40", black, 10);
				oval(0, 0, 26, 26, "#dcf6ff9c");
				c.lineWidth = 6;
				c.strokeStyle = black;
				c.shape(c.last, c.strokeStyle, c.lineWidth);
				path("M-15 -4Q-12 -13 -5 -15", "white", 4);
			});
		if (code > 0.01)
			local(0, 70, 0, code, code, () => {
				box(0, 0, 145, 82, 13, "#302f41");
				box(0, 41, 166, 9, 5, "#68667e");
				for (let j = 0; j < 4; j++) {
					const y = -20 + j * 13;
					c.cue();
					box(-46 + 9 * (j % 2), y, 16, 5, 2, "#ac9cfc");
					c.cue("Line" + j, -8, y);
					box(-8, y, c.animated ? 26 : 26 + 12 * sin(7 * t + j), 5, 2, j % 2 ? "#95edc3" : "#ffe5a7");
				}
			});
		// The question, sleep bubble and bulb share the upper corner.
		// Give the outgoing cue time to fold away before the next one opens.
		const bubble = max(wait, sleep, confused) * (1 - ease(think * 2.2));
		if (bubble > 0.01)
			local(92, -85 + 4 * sin(t * 3), 0, bubble, bubble, () => {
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
			idea(think * (1 - ease(max(wait, sleep, done, trouble, confused) * 2.2)), light, p.shape === 18 || p.crest === "Antlers");
	}
	return draw;
}

const draw = painter();
