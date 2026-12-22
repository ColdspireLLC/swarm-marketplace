import type { Profile } from "./team";
export type Pose = {
	x: number;
	y: number;
	angle: number;
	sx: number;
	sy: number;
	turn: number;
	eyeLine?: number;
	tilt: number;
	bounds?: { w: number; top: number; bottom: number; bib?: string; attachments?: Record<string, [number, number]> };
	shoulders?: Record<string, string>;
	pivots?: Record<string, string>;
};
export function proportions(p: Profile): [number, number];
export function hasTail(p: Profile): boolean;
export function headOffset(p: Profile): number;
export function accessorySize(p: Profile): number;
export function portrait(
	p: Profile,
	mode: number,
	split: boolean | "motion" | "activity" | "compose",
	part?: string,
): [string, string, Pose?][];
export const laptop: { y: number; lid: string; base: string; light: string };
export const book: {
	y: number;
	period: number;
	duration: number;
	lift: number;
	start: number;
	pages: string;
	leaf: string;
	cover: string;
};
export function naturalMouth(p: Profile): boolean;

export function faceLayout(p: Profile): { rise: number; distance: number; eyeY: number; travel: number };

export const magnifier: string;
export const clipboard: { y: number; x: number[]; board: string; check: string };
