// A Bud's character as one PNG, for where only a picture goes: Ember shows
// it beside the Bud's posts. Drawn by material.wasm's compose, off the
// plugin's thread, its body shaded as the window's portraits are; a few
// kept, by look.
import { layersOf } from "./avatar";
import { visualTeam } from "./activity";
import type { Profile } from "./team";

const kept = new Map<string, Uint8Array>();
const KEPT_MAX = 16;
let worker: Worker | undefined;
let queue: Promise<unknown> = Promise.resolve();

function ask(layers: string[], size: number): Promise<Uint8Array> {
	worker ??= new Worker("shade.ts", { type: "module" });
	const w = worker;
	return new Promise((resolve, reject) => {
		w.onmessage = (e: MessageEvent) => {
			const { png, error } = e.data as { png?: Uint8Array; error?: string };
			if (error || !png) reject(new Error(error || "No picture."));
			else resolve(png);
		};
		w.onerror = (e: ErrorEvent) => reject(new Error(e.message));
		w.postMessage({ layers, size });
	});
}

/** Its look, as what's kept is keyed by. */
export const lookKey = (p: Profile) => JSON.stringify(visualTeam({ revision: 0, profiles: [p] })[0]);

/** The character at rest, size pixels square: one at a time through the worker. */
export function portraitPng(p: Profile, size = 256): Promise<Uint8Array> {
	const key = lookKey(p) + size;
	const hit = kept.get(key);
	if (hit) return Promise.resolve(hit);
	const next = queue.then(() => ask(layersOf(p), size));
	queue = next.catch(() => {});
	return next.then((png) => {
		if (kept.size >= KEPT_MAX) kept.delete(kept.keys().next().value!);
		kept.set(key, png);
		return png;
	});
}
