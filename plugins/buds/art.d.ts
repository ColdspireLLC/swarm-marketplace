import type { Profile } from "./team";
export type Pose = {
	x: number;
	y: number;
	angle: number;
	sx: number;
	sy: number;
	turn: number;
	tilt: number;
	bounds?: { w: number; top: number; bottom: number; bib?: string };
	shoulders?: Record<string, string>;
	pivots?: Record<string, string>;
};
export function portrait(p: Profile, mode: number, split: boolean | "motion" | "activity", part?: string): [string, string, Pose?][];
