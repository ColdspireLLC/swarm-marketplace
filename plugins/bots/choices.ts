// The studio's choices as tiles: what each is, shown on one figure, the
// same for every bot. They ship drawn, cells of one picture (bundled.ts'
// CHOICES, by tools/pictures.ts), so a studio draws none of them: drawn on
// the bot's own body they were a hundred pictures made again at every
// change of its body or colour, for seconds, and the studio drawn again
// as each landed.
import { BROWS, CHEEKS, EARS, FACES, FURS, GLASSES, HATS, MARKINGS, MATERIALS, MOUTHS, NECKS, NOSES, plain, TONES, TOPPERS, type Avatar } from "./avatar";

/** A choice's tile: its key in the sheet, the look that shows it, the side of the tile it's shown in, and whether it's a close-up of its face. */
export interface Tile {
	key: string;
	look: Avatar;
	size: number;
	zoom?: boolean;
}

/** A tile's side, in points: a plain one's, one named under its picture, a face's and a feature of a face's. */
export const TILE = 44, NAMED = 60, FACE = 60, FEATURE = 52;
/** A cell of the sheet, in points: the largest tile's side. A tile shows its middle. */
export const CELL = 60;
/** A close-up's avatar, to its tile: its face fills it. */
export const ZOOM = 1.7;
/** The avatar in a tile, in points: its tile's side less its margin. */
export const inTile = (size: number) => size - 12;

/** The figure the choices are shown on: round, plush, nothing on it. */
export const FIGURE: Avatar = { ...plain("circle"), color: "sky" };

/** Every choice's tile, in the sheet's order. */
export function tiles(): Tile[] {
	const f = FIGURE;
	const each = <T extends string>(list: { id: T }[], prefix: string, look: (id: T) => Partial<Avatar>, size: number, zoom = false): Tile[] => list.map((x) => ({ key: `${prefix}-${x.id}`, look: { ...f, ...look(x.id) }, size, zoom }));
	return [
		...each(TONES, "tone", (tone) => ({ tone }), NAMED),
		...each(MATERIALS, "mat", (material) => ({ material }), NAMED),
		...each(FURS, "fur", (fur) => ({ fur }), NAMED),
		// Its type's own are its type's tile (the shapes').
		...each(MARKINGS.filter((m) => m.id !== "own"), "mark", (marking) => ({ marking }), NAMED),
		...each(EARS, "ears", (ears) => ({ ears }), TILE),
		...each(TOPPERS, "top", (topper) => ({ topper }), TILE),
		...each(FACES, "face", (face) => ({ face }), FACE, true),
		...each(NOSES, "nose", (nose) => ({ nose }), FEATURE, true),
		...each(CHEEKS, "cheeks", (cheeks) => ({ cheeks }), FEATURE, true),
		...each(BROWS, "brows", (brows) => ({ brows }), FEATURE, true),
		{ key: "lashes", look: { ...f, lashes: true }, size: FEATURE, zoom: true },
		// Fangs, teeth and a tongue want a mouth.
		...each(MOUTHS, "mouth", (mouth) => ({ mouth, face: mouth === "none" || mouth === "mustache" ? f.face : "mouth" }), FEATURE, true),
		...each(HATS, "hat", (hat) => ({ hat }), TILE),
		...each(GLASSES, "glasses", (glasses) => ({ glasses }), TILE),
		...each(NECKS, "neck", (neck) => ({ neck }), TILE),
		{ key: "headphones", look: { ...f, headphones: true }, size: TILE },
	];
}
