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
	bounds?: { w: number; top: number; bottom: number; bib?: string };
	shoulders?: Record<string, string>;
	pivots?: Record<string, string>;
};
export function portrait(p: Profile, mode: number, split: boolean | "motion" | "activity", part?: string): [string, string, Pose?][];
export const book: {
	period: number;
	duration: number;
	lift: number;
	spread: string;
	sheets: { key: string; svg: string; show: number; hide: number; start?: number }[];
};
export function naturalMouth(p: Profile): boolean;

export function faceLayout(p: Profile): { rise: number; distance: number; eyeY: number };
