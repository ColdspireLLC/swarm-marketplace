// What else a bot's face wears, beside bot-avatars' eyes and mouth: a nose
// (a button, a heart, a snout, a beak, whiskers, a big one, a clown's),
// cheeks (a blush, freckles), brows, lashes, and at its mouth fangs, buck
// teeth, its tongue or a mustache. Drawn through draw.ts' one addition
// (cfg.features), in the face's own space — its eyes at ±12.5 on its eye
// line, its mouth below — each placed by bot-avatars' `at`, so it turns,
// foreshortens and goes round the side with the head as the eyes do.
// A bot that needs the user frets: its brows go up in the middle.

export type Nose = "none" | "button" | "heart" | "snout" | "beak" | "whiskers" | "big" | "clown";
export type Mouth = "none" | "fangs" | "teeth" | "tongue" | "mustache";
export type Cheeks = "none" | "blush" | "freckles" | "both";
export type Brows = "none" | "soft" | "bold";

export interface Features {
	nose: Nose;
	cheeks: Cheeks;
	brows: Brows;
	lashes: boolean;
	mouth: Mouth;
	/** What it wears at an eye that's of its face, not a frame: a monocle, a patch. */
	eyewear: "none" | "monocle" | "patch";
	/** Brows up in the middle, whatever its own: it needs the user. */
	worried: boolean;
	/** The ink for what's drawn at a point of the face, where it isn't the eyes' (a marking under it wants another): none, the eyes' everywhere. */
	inkAt?: (x: number, y: number) => string;
}

type Ctx = {
	save(): void;
	translate(x: number, y: number): void;
	restore(): void;
	beginPath(): void;
	moveTo(x: number, y: number): void;
	lineTo(x: number, y: number): void;
	quadraticCurveTo(a: number, b: number, x: number, y: number): void;
	bezierCurveTo(a: number, b: number, c: number, d: number, x: number, y: number): void;
	ellipse(x: number, y: number, rx: number, ry: number, rot: number, a0: number, a1: number): void;
	arc(x: number, y: number, r: number, a0: number, a1: number): void;
	closePath(): void;
	fill(): void;
	stroke(): void;
	createRadialGradient(x0: number, y0: number, r0: number, x1: number, y1: number, r1: number): { addColorStop(o: number, c: string): void };
	fillStyle: unknown;
	strokeStyle: unknown;
	lineWidth: number;
	lineCap: string;
	globalAlpha: number;
};
type At = (x: number, y: number, fn: () => void, alpha?: number) => void;

/** The features' drawing, as draw.ts' cfg.features calls it; null for a face with none. */
export function featuresOf(f: Features): ((ctx: Ctx, at: At, face: { ink: string; ey: number; half: number; pose: { laugh: number; w: number[] } }) => void) | null {
	const brows: Brows = f.worried && f.brows === "none" ? "soft" : f.brows;
	if (f.nose === "none" && f.cheeks === "none" && brows === "none" && !f.lashes && f.mouth === "none" && f.eyewear === "none") return null;
	return (ctx, at, { ink: eyeInk, ey, half }) => {
		const inkAt = f.inkAt ?? (() => eyeInk);
		const dot = (r: number, color: string) => {
			ctx.fillStyle = color;
			ctx.beginPath();
			ctx.arc(0, 0, r, 0, Math.PI * 2);
			ctx.fill();
		};
		if (f.cheeks === "blush" || f.cheeks === "both") {
			for (const s of [-1, 1])
				at(s * (half + 5.5), ey + 8.5, () => {
					const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 6.5);
					g.addColorStop(0, "rgba(255,105,140,0.55)");
					g.addColorStop(1, "rgba(255,105,140,0)");
					ctx.fillStyle = g;
					ctx.beginPath();
					ctx.ellipse(0, 0, 6.5, 4.5, 0, 0, Math.PI * 2);
					ctx.fill();
				});
		}
		if (f.cheeks === "freckles" || f.cheeks === "both") {
			for (const s of [-1, 1])
				for (const [dx, dy] of [
					[-2.6, -0.6],
					[0.4, 1.4],
					[2.8, -0.8],
				] as const)
					at(s * (half + 4) + dx, ey + 8 + dy, () => dot(0.75, "rgba(120,62,40,0.55)"));
		}
		if (brows !== "none") {
			for (const s of [-1, 1])
				at(s * half, ey - 9.5, () => {
					ctx.strokeStyle = inkAt(s * half, ey - 9.5);
					ctx.lineCap = "round";
					ctx.lineWidth = brows === "bold" ? 2.6 : 1.7;
					ctx.beginPath();
					// Worried: the inner end raised; else a gentle arch.
					if (f.worried) {
						ctx.moveTo(-s * 4.5, -1.6);
						ctx.lineTo(s * 4.5, 1.4);
					} else {
						ctx.moveTo(-4.5, 1);
						ctx.quadraticCurveTo(0, -2.2, 4.5, 1);
					}
					ctx.stroke();
				});
		}
		if (f.lashes) {
			for (const s of [-1, 1])
				at(s * (half + 3.4), ey - 3.2, () => {
					ctx.strokeStyle = eyeInk;
					ctx.lineCap = "round";
					ctx.lineWidth = 1.2;
					ctx.beginPath();
					ctx.moveTo(0, 0);
					ctx.lineTo(s * 2.6, -2);
					ctx.moveTo(-s * 0.4, -1.4);
					ctx.lineTo(s * 1.2, -3.6);
					ctx.stroke();
				});
		}
		const ny = ey + 6.5;
		const ink = inkAt(0, ny);
		switch (f.nose) {
			case "big":
				// A dog's, a koala's: wide and dark, with its shine.
				at(0, ny + 0.5, () => {
					ctx.fillStyle = ink;
					ctx.beginPath();
					ctx.ellipse(0, 0, 5.4, 4, 0, 0, Math.PI * 2);
					ctx.fill();
					ctx.globalAlpha = 0.55;
					ctx.translate(-1.6, -1.5);
					ctx.fillStyle = "#ffffff";
					ctx.beginPath();
					ctx.ellipse(0, 0, 1.8, 1, -0.4, 0, Math.PI * 2);
					ctx.fill();
				});
				break;
			case "clown":
				at(0, ny + 0.5, () => {
					const g = ctx.createRadialGradient(-1.6, -1.8, 0, 0, 0, 6);
					g.addColorStop(0, "#FF8A80");
					g.addColorStop(1, "#D9291C");
					ctx.fillStyle = g;
					ctx.beginPath();
					ctx.arc(0, 0, 5.2, 0, Math.PI * 2);
					ctx.fill();
					ctx.globalAlpha = 0.7;
					ctx.translate(-1.7, -1.9);
					dot(1.1, "#ffffff");
				});
				break;
			case "button":
				at(0, ny, () => {
					ctx.fillStyle = ink;
					ctx.beginPath();
					ctx.ellipse(0, 0, 3.3, 2.4, 0, 0, Math.PI * 2);
					ctx.fill();
					ctx.globalAlpha = 0.6;
					ctx.translate(0.9, -0.7);
					dot(0.8, "#ffffff");
				});
				break;
			case "heart":
				at(0, ny, () => {
					ctx.fillStyle = "#F06292";
					ctx.beginPath();
					ctx.moveTo(0, 2.4);
					ctx.bezierCurveTo(-3.6, 0, -3, -2.8, 0, -1.2);
					ctx.bezierCurveTo(3, -2.8, 3.6, 0, 0, 2.4);
					ctx.fill();
				});
				break;
			case "snout":
				at(0, ny + 1, () => {
					const g = ctx.createRadialGradient(-1.2, -1.2, 0, 0, 0, 6);
					g.addColorStop(0, "#FFC6D6");
					g.addColorStop(1, "#E78AA8");
					ctx.fillStyle = g;
					ctx.beginPath();
					ctx.ellipse(0, 0, 5.4, 3.8, 0, 0, Math.PI * 2);
					ctx.fill();
					ctx.fillStyle = "#8E3B57";
					for (const s of [-1, 1]) {
						ctx.beginPath();
						ctx.ellipse(s * 1.9, 0, 0.9, 1.4, 0, 0, Math.PI * 2);
						ctx.fill();
					}
				});
				break;
			case "beak":
				at(0, ny, () => {
					const g = ctx.createRadialGradient(-0.8, -1.4, 0, 0, 0, 5);
					g.addColorStop(0, "#FFC15A");
					g.addColorStop(1, "#E8811A");
					ctx.fillStyle = g;
					ctx.beginPath();
					ctx.moveTo(-3.6, -1.6);
					ctx.quadraticCurveTo(0, -3, 3.6, -1.6);
					ctx.quadraticCurveTo(1.2, 3.8, 0, 4.2);
					ctx.quadraticCurveTo(-1.2, 3.8, -3.6, -1.6);
					ctx.fill();
				});
				break;
			case "whiskers":
				at(0, ny, () => {
					ctx.fillStyle = "#F48FB1";
					ctx.beginPath();
					ctx.moveTo(-2, -1);
					ctx.lineTo(2, -1);
					ctx.lineTo(0, 1.4);
					ctx.closePath();
					ctx.fill();
				});
				for (const s of [-1, 1])
					at(s * (half + 3), ny + 1.5, () => {
						ctx.strokeStyle = ink;
						ctx.globalAlpha = 0.6;
						ctx.lineCap = "round";
						ctx.lineWidth = 0.9;
						ctx.beginPath();
						ctx.moveTo(-s * 3, -1);
						ctx.lineTo(s * 6, -3);
						ctx.moveTo(-s * 3, 1);
						ctx.lineTo(s * 6, 1.5);
						ctx.stroke();
					});
				break;
		}
		// At its mouth: the smile's line is about 12.5 below the face's middle.
		const my = 12.5;
		switch (f.mouth) {
			case "fangs":
				for (const s of [-1, 1])
					at(s * 3.6, my + 1.2, () => {
						ctx.fillStyle = "#ffffff";
						ctx.strokeStyle = "rgba(30,26,51,0.35)";
						ctx.lineWidth = 0.5;
						ctx.beginPath();
						ctx.moveTo(-1.7, -0.6);
						ctx.lineTo(1.7, -0.6);
						ctx.lineTo(s * 0.3, 4.4);
						ctx.closePath();
						ctx.fill();
						ctx.stroke();
					});
				break;
			case "teeth":
				at(0, my + 1, () => {
					ctx.fillStyle = "#ffffff";
					ctx.strokeStyle = "rgba(30,26,51,0.35)";
					ctx.lineWidth = 0.5;
					for (const s of [-1, 1]) {
						ctx.beginPath();
						ctx.moveTo(s * 0.2, -0.6);
						ctx.lineTo(s * 3, -0.6);
						ctx.lineTo(s * 3, 2.6);
						ctx.quadraticCurveTo(s * 3, 3.8, s * 1.8, 3.8);
						ctx.lineTo(s * 0.2, 3.8);
						ctx.closePath();
						ctx.fill();
						ctx.stroke();
					}
				});
				break;
			case "tongue":
				at(0, my + 2.6, () => {
					ctx.fillStyle = "#F2728C";
					ctx.beginPath();
					ctx.moveTo(-3, -1.4);
					ctx.lineTo(3, -1.4);
					ctx.bezierCurveTo(3.2, 2.2, 2, 4.2, 0, 4.2);
					ctx.bezierCurveTo(-2, 4.2, -3.2, 2.2, -3, -1.4);
					ctx.fill();
					ctx.strokeStyle = "rgba(160,40,70,0.55)";
					ctx.lineWidth = 0.6;
					ctx.lineCap = "round";
					ctx.beginPath();
					ctx.moveTo(0, -0.6);
					ctx.lineTo(0, 2.2);
					ctx.stroke();
				});
				break;
			case "mustache": {
				// Under its nose, clear of its smile: on its lip it read as a second mouth.
				const y = ey + 10.4;
				at(0, y, () => {
					ctx.fillStyle = inkAt(0, y);
					for (const s of [-1, 1]) {
						ctx.beginPath();
						ctx.moveTo(0, 0);
						ctx.bezierCurveTo(s * 3, -2.8, s * 8, -1.8, s * 10.5, -4);
						ctx.bezierCurveTo(s * 9.8, 0, s * 4.6, 2, 0, 1.2);
						ctx.closePath();
						ctx.fill();
					}
				});
				break;
			}
		}
		// At an eye, over all else on its face.
		if (f.eyewear === "patch") {
			// Its strap first, across its brow to both sides, then the patch over its eye.
			at(0, ey - 7, () => {
				ctx.strokeStyle = "#1b1b20";
				ctx.lineCap = "round";
				ctx.lineWidth = 1.5;
				ctx.beginPath();
				ctx.moveTo(-34, -12);
				ctx.quadraticCurveTo(-8, -1, half, 1.5);
				ctx.quadraticCurveTo(24, 2, 36, 8);
				ctx.stroke();
			});
			at(half, ey + 0.5, () => {
				ctx.fillStyle = "#1b1b20";
				ctx.beginPath();
				ctx.moveTo(-8.6, -6.4);
				ctx.quadraticCurveTo(0, -9.6, 8.6, -6.4);
				ctx.quadraticCurveTo(9.6, 5.5, 0, 10.2);
				ctx.quadraticCurveTo(-9.6, 5.5, -8.6, -6.4);
				ctx.fill();
				// A soft light on its leather.
				ctx.globalAlpha = 0.18;
				ctx.fillStyle = "#ffffff";
				ctx.beginPath();
				ctx.ellipse(-2.6, -3, 3.4, 2, -0.5, 0, Math.PI * 2);
				ctx.fill();
			});
		} else if (f.eyewear === "monocle") {
			at(half, ey, () => {
				// Its glass, its gold rim, and its chain down to the side.
				const g = ctx.createRadialGradient(-3, -4, 0, 0, 0, 10.5);
				g.addColorStop(0, "rgba(236,244,255,0.3)");
				g.addColorStop(0.5, "rgba(226,238,255,0.06)");
				g.addColorStop(1, "rgba(214,230,255,0.04)");
				ctx.fillStyle = g;
				ctx.beginPath();
				ctx.arc(0, 0, 9.8, 0, Math.PI * 2);
				ctx.fill();
				ctx.strokeStyle = "#8A6410";
				ctx.lineWidth = 2.6;
				ctx.stroke();
				ctx.strokeStyle = "#E3B341";
				ctx.lineWidth = 1.5;
				ctx.stroke();
				ctx.lineCap = "round";
				ctx.lineWidth = 0.9;
				ctx.beginPath();
				ctx.moveTo(7.4, 6.8);
				ctx.bezierCurveTo(12, 16, 14, 24, 10, 34);
				ctx.stroke();
			});
		}
	};
}
