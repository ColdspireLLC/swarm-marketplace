import type { Profile } from "./team";
export type Pose = {
	x: number;
	y: number;
	angle: number;
	sx: number;
	sy: number;
	turn: number;
	tilt: number;
	shoulders?: Record<string, string>;
};
export function portrait(p: Profile, mode: number, split: boolean, part?: string): [string, string, Pose?][];
