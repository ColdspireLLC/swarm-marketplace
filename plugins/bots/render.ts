// Bots' avatars drawn: bot-avatars' own renderer (vendor/bot-avatars) on
// the plugin's canvas (canvas.ts, over canvas.wasm), frame by frame, into
// pictures the window shows. A still for each state (idle, asleep), and
// for a bot at work a sheet of its hop's frames, three hops round (the
// third spins), which the window plays (parts.tsx's BotAvatar).
//
// Drawing is the plugin's slowest work, so it's done once: one picture at
// a time, a frame a tick, in the background; each kept in memory while
// it's shown and in the plugin's database after, by everything that
// changes it. A type's fur is baked first (seconds, once per size, on
// idle time), and a picture waiting for it shows the library's smooth
// look meanwhile.
import { ui, wasm } from "swarm";
import { colour, presetOf, type Avatar } from "./avatar";
import { database } from "./store";
import { installCanvas, OffscreenCanvas, Path2D, type CanvasRenderingContext2D as Ctx } from "./canvas";
import { autoInk, richer, shade } from "./vendor/bot-avatars/color";
import { draw, LIGHT_DEFAULTS, OVERSCAN } from "./vendor/bot-avatars/draw";
import { restPose, Sim } from "./vendor/bot-avatars/engine";
import { bakesPending, hurry, stockLights, takeMissed, warmPlastic } from "./vendor/bot-avatars/plastic";
import { SHAPE_PARTS, SHAPE_PATHS } from "./vendor/bot-avatars/shapes";

export { OVERSCAN };

/** What a picture is of: a still in a state, or the working loop's frames. */
export type Kind = "default" | "sleeping" | "working" | "loop";

/** Device pixels to a point: every picture is drawn for a sharp display. */
const DPR = 2;
/** The working loop: three hops of 0.68 s (the third spins), at about 15 frames a second. */
export const LOOP_MS = 2040;
export const LOOP_FRAMES = 30;
/** Drawing's version, in each picture's key: a new renderer draws them again. */
const VERSION = "ba0.2.2-c1";

/** Whether canvas.wasm is loaded; why not, if it couldn't be. */
export const drawing = ui.store({ ready: false, failed: "" });

/** The pictures made, by key, as PNGs' bytes (handed to the window as such, not in a surface's recording, which a data: URL would swell past its limit): a render reads the one it shows, and is drawn again when it lands. */
const shown = ui.store(new Map<string, Uint8Array>());
/** At most this much of them kept in memory: about a window's worth. */
const SHOWN_BYTES = 24 << 20;
let shownBytes = 0;

let loading: Promise<boolean> | null = null;
/** Loads canvas.wasm and gives the plugin its canvas, once. */
export function loadDrawing(): Promise<boolean> {
	loading ??= wasm
		.load("canvas.wasm")
		.then((m) => {
			installCanvas(m as never);
			// Its bakes in slices of 20 ms one after another, not 6 ms in 24 (a page's idle time, which a plugin hasn't): a type's fur in five seconds, not thirty.
			hurry(true);
			drawing.ready = true;
			void pump();
			return true;
		})
		.catch((err) => {
			drawing.failed = err instanceof Error ? err.message : String(err);
			console.error(`Bots: canvas.wasm: ${drawing.failed}`);
			return false;
		});
	return loading;
}

// ---- How bot-avatars draws an avatar (as its BotAvatar component sets it up) ----

const FUR = { length: 1, density: 1.6, fuzz: 0.9, clumps: 0.4, curl: 0.7, gravity: 0.9 };
const paths = new Map<string, Path2D>();
const pathOf = (d: string) => {
	let p = paths.get(d);
	if (!p) paths.set(d, (p = new Path2D(d)));
	return p;
};
const partsOf = (d: string) => d.split(/(?=M)/).filter((s) => s.trim()).map(pathOf);

function config(a: Avatar, standIn = false, dpr = DPR) {
	const p = presetOf(a.type);
	const brightness = p.brightness ?? 1, saturation = p.saturation ?? 1.5;
	const vivid = Math.min(2.5, Math.max(1.5, saturation)) - 1.5;
	const body = richer(shade(colour(a).hex, (Math.min(2, Math.max(0, brightness)) - 1) * 0.35, (Math.min(1.5, Math.max(0, saturation)) - 1) * 0.5), vivid);
	const shading = standIn ? "smooth" : a.material;
	const lit = LIGHT_DEFAULTS[shading === "fabric" ? "fabric" : "other"];
	const parts = (SHAPE_PARTS as { [k: string]: string | undefined })[a.type];
	return {
		path: pathOf((SHAPE_PATHS as { [k: string]: string })[a.type]!),
		face: a.face,
		faceX: p.faceX,
		faceY: p.faceY,
		faceScale: p.faceScale,
		color: body,
		ink: autoInk(body),
		shading,
		shadow: lit.shadow,
		highlight: lit.highlight,
		depth: 0.65,
		roundness: 1,
		fur: FUR,
		vivid,
		light: lit.light,
		rim: lit.rim,
		spread: lit.spread,
		typeKey: a.type,
		still: false,
		furOnIdle: true,
		dpr,
		whirl: { strength: 0, size: 1, width: 1, length: 1, tilt: 1 },
		parts: parts ? partsOf(parts) : undefined,
		wear: { hat: a.hat, glasses: a.glasses, headphones: a.headphones, bowTie: a.bowTie, color: "#27272b", fabric: a.material === "fabric" },
	};
}

/** The types' forms and fur baked, by size. */
const baked = new Set<string>();
const tierKey = (a: Avatar, device: number) => `${a.type}|${a.material}|${device <= 100 ? 64 : device <= 224 ? 96 : 128}`;

/**
 * Whether a's form and fur are baked for its size (bot-avatars bakes at
 * 64, 96 or 128 texels); asks for them, on its idle time, if not. Asked
 * each time: the fur is only asked for once the form is there.
 */
function ready(a: Avatar, device: number): boolean {
	const key = tierKey(a, device);
	if (baked.has(key)) return true;
	const light = LIGHT_DEFAULTS[a.material === "fabric" ? "fabric" : "other"].light;
	const t = (light * Math.PI) / 180;
	warmPlastic(a.type, config(a).path, device, 0.65, a.material === "fabric", FUR, light, stockLights(Math.sin(t), -Math.cos(t)));
	if (bakesPending()) return false;
	baked.add(key);
	return true;
}
async function baking(a: Avatar, device: number) {
	while (!ready(a, device)) await new Promise((r) => setTimeout(r, 50));
}

/** An idle bot turned a little, to show it's round; the other states as bot-avatars rests them. */
function still(kind: Kind) {
	const p = restPose(kind === "sleeping" ? "sleeping" : kind === "working" ? "working" : "default");
	return kind === "sleeping" ? p : { ...p, yaw: 0.32, pitch: p.pitch - 0.04 };
}

/** A frame's side in device pixels, at dpr. */
const cellOf = (css: number, dpr = DPR) => Math.round(Math.round(css * OVERSCAN) * dpr);
/** A loop's frames at most this many device pixels a side: thirty of them, of fur that hardly compresses, a large one's sheet would weigh megabytes. */
const LOOP_CELL = 144;
const loopDpr = (css: number) => Math.min(DPR, LOOP_CELL / Math.round(css * OVERSCAN));

function frame(g: Ctx, css: number, pose: unknown, cfg: { dpr: number }) {
	g.setTransform(cfg.dpr, 0, 0, cfg.dpr, 0, 0);
	(draw as (...a: unknown[]) => void)(g, css, pose, cfg);
}

const tick = () => new Promise<void>((r) => setTimeout(r, 0));

/** Thrown for a picture drawn while its material was still baking: it's asked for again. */
class NotBaked extends Error {}

/** A still of a, css points a side, as a PNG. */
async function drawStill(a: Avatar, css: number, kind: Kind, standIn: boolean): Promise<Uint8Array> {
	const cell = cellOf(css);
	const c = new OffscreenCanvas(cell, cell);
	try {
		takeMissed();
		frame(c.getContext("2d")!, css, still(kind), config(a, standIn));
		if (takeMissed() && !standIn) throw new NotBaked();
		return c.png();
	} finally {
		c.close();
	}
}

/** The working loop's frames, in a sheet of rows of cols, as a PNG. */
async function drawLoop(a: Avatar, css: number): Promise<Uint8Array> {
	const dpr = loopDpr(css), cell = cellOf(css, dpr), cols = loopCols();
	const sheet = new OffscreenCanvas(cell * cols, cell * Math.ceil(LOOP_FRAMES / cols));
	const c = new OffscreenCanvas(cell, cell);
	try {
		const cfg = config(a, false, dpr);
		const sim = new Sim(seedOf(a), "working") as unknown as { update(dt: number): void; pose: unknown; hopCount: number; hopPhase: number };
		// Settled into hopping, from the start of a round of three.
		let last = 0;
		for (let t = 0; t < 6; t += 1 / 60) {
			sim.update(1 / 60);
			if (t > 1.5 && sim.hopCount % 3 === 0 && sim.hopPhase < last) break;
			last = sim.hopPhase;
		}
		const g = c.getContext("2d")!, sg = sheet.getContext("2d")!;
		const dt = LOOP_MS / 1000 / LOOP_FRAMES;
		takeMissed();
		for (let i = 0; i < LOOP_FRAMES; i++) {
			frame(g, css, sim.pose, cfg);
			if (takeMissed()) throw new NotBaked();
			sg.drawImage(c, (i % cols) * cell, Math.floor(i / cols) * cell);
			for (let k = 0; k < 4; k++) sim.update(dt / 4);
			await tick();
		}
		return sheet.png();
	} finally {
		c.close();
		sheet.close();
	}
}

/** The loop's sheet's columns: about square. */
export const loopCols = () => Math.ceil(Math.sqrt(LOOP_FRAMES));

const seedOf = (a: Avatar) => {
	let h = 2166136261;
	for (const ch of `${a.type}${a.color}${a.face}`) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
	return ((h >>> 0) % 1000) / 1000;
};

// ---- The pictures: asked for by key, made in turn ----

/** What changes a picture of a. */
const lookKey = (a: Avatar) => [a.type, a.color, a.face, a.hat, a.glasses, a.headphones ? 1 : 0, a.bowTie ? 1 : 0, a.material].join("|");
const keyOf = (a: Avatar, css: number, kind: Kind) => `${VERSION}|${lookKey(a)}|${kind}|${css}`;

interface Job {
	key: string;
	a: Avatar;
	css: number;
	kind: Kind;
	/** Looked for on disk already. */
	checked?: boolean;
}
const queue: Job[] = [];
const queued = new Set<string>();
let pumping = false;

function keep(key: string, png: Uint8Array) {
	const was = shown.get(key);
	if (was) shownBytes -= was.length;
	shown.set(key, png);
	shownBytes += png.length;
	// The oldest go first past the budget (a Map keeps the order they were set in).
	for (const [k, v] of shown) {
		if (shownBytes <= SHOWN_BYTES) break;
		if (k === key) continue;
		shown.delete(k);
		shownBytes -= v.length;
	}
}

/**
 * A picture of a, css points a side, of kind: its PNG, or null while
 * it's made (asked for once; the render that reads it draws again when
 * it lands). A still that waits for its type's fur meanwhile shows the
 * smooth look, under the key's standIn.
 */
export function picture(a: Avatar, css: number, kind: Kind): Uint8Array | null {
	const key = keyOf(a, css, kind);
	const u = shown.get(key);
	if (u) return u;
	if (!ui.untracked(() => queued.has(key))) {
		queued.add(key);
		// The latest asked first: what was just shown. Those asked for long ago and not made yet (a dialog's tiles in a colour since changed) go.
		queue.unshift({ key, a: { ...a }, css, kind });
		for (const old of queue.splice(QUEUE_MAX)) queued.delete(old.key);
		void pump();
	}
	if (kind === "loop") return null;
	// Meanwhile its stand-in, or the same look in another state (one that just stopped working, say), rather than nothing.
	return shown.get(key + "~") ?? (["default", "working", "sleeping"] as const).map((k) => shown.get(keyOf(a, css, k))).find(Boolean) ?? null;
}

/** The device pixels a job's frames are drawn at: what its material is baked for. */
const deviceOf = (job: Job) => job.css * (job.kind === "loop" ? loopDpr(job.css) : DPR);

/** At most this many waiting to be made. */
const QUEUE_MAX = 80;
/** At most this many bytes of pictures kept on disk: the oldest used go past it. */
const KEPT_BYTES = 48 << 20;

/** The next to do: a picture kept on disk, a stand-in for a still that has none, then one whose fur is baked (stills before loops); null to wait for a bake. */
function next(): { job: Job; standIn: boolean } | null {
	for (const job of queue) if (!job.checked) return { job, standIn: false };
	for (const job of queue) if (job.kind !== "loop" && !ready(job.a, deviceOf(job)) && !shown.has(job.key + "~")) return { job, standIn: true };
	for (const kind of ["still", "loop"]) for (const job of queue) if ((kind === "loop") === (job.kind === "loop") && ready(job.a, deviceOf(job))) return { job, standIn: false };
	return null;
}

async function pump() {
	if (pumping || !drawing.ready) return;
	pumping = true;
	try {
		while (queue.length) {
			const n = next();
			if (!n) {
				// Every one waits for a bake: bot-avatars bakes on its idle time, between these waits.
				await new Promise((r) => setTimeout(r, 40));
				continue;
			}
			const { job, standIn } = n;
			try {
				if (!job.checked) {
					job.checked = true;
					if (await fromDisk(job)) done(job);
				} else if (standIn) keep(job.key + "~", await drawStill(job.a, job.css, job.kind, true));
				else {
					await make(job);
					done(job);
				}
			} catch (err) {
				if (err instanceof NotBaked) {
					// Its material wasn't all there after all: it waits for it, and is drawn again.
					baked.delete(tierKey(job.a, deviceOf(job)));
				} else {
					console.error(`Bots: drawing ${job.key}: ${err instanceof Error ? err.message : err}`);
					done(job);
				}
			}
			await tick();
		}
	} finally {
		pumping = false;
	}
}

function done(job: Job) {
	const i = queue.indexOf(job);
	if (i >= 0) queue.splice(i, 1);
	queued.delete(job.key);
}

/** The picture from the database, if it was made before. */
async function fromDisk(job: Job): Promise<boolean> {
	const d = await database().catch(() => null);
	const row = await d?.get("SELECT png FROM pictures WHERE key = ?", [job.key]).catch(() => null);
	if (!row || typeof row.png !== "string") return false;
	keep(job.key, unbase64(row.png));
	shown.delete(job.key + "~");
	void d!.exec("UPDATE pictures SET used = ? WHERE key = ?", [Date.now(), job.key]).catch(() => {});
	return true;
}

async function make(job: Job) {
	const png = job.kind === "loop" ? await drawLoop(job.a, job.css) : await drawStill(job.a, job.css, job.kind, false);
	keep(job.key, png);
	shown.delete(job.key + "~");
	const d = await database().catch(() => null);
	if (d) {
		const text = base64(png);
		await d.exec("INSERT OR REPLACE INTO pictures (key, png, used, size) VALUES (?, ?, ?, ?)", [job.key, text, Date.now(), text.length]).catch(() => {});
		await d.exec("DELETE FROM pictures WHERE key IN (SELECT key FROM (SELECT key, SUM(size) OVER (ORDER BY used DESC) AS total FROM pictures) WHERE total > ?)", [KEPT_BYTES]).catch(() => {});
	}
}

/** A still of a as a PNG's bytes, made now (waiting for its fur), on a circle of tile's colour when given: Ember's avatar, a mention's mark. */
export async function pictureBytes(a: Avatar, px: number, tile?: string): Promise<Uint8Array | null> {
	if (!(await loadDrawing())) return null;
	// Small enough to draw at one device pixel a pixel: the character in the middle two thirds.
	const css = Math.round(px / OVERSCAN / DPR) || 1;
	const cell = cellOf(css);
	const c = new OffscreenCanvas(cell, cell);
	try {
		const g = c.getContext("2d")!;
		// Drawn again until its material is all there.
		do {
			await baking(a, css * DPR);
			takeMissed();
			frame(g, css, still("default"), config(a));
		} while (takeMissed() && (baked.delete(tierKey(a, css * DPR)), true));
		if (tile) {
			g.setTransform(1, 0, 0, 1, 0, 0);
			g.globalCompositeOperation = "destination-over";
			g.fillStyle = tile;
			g.beginPath();
			g.arc(cell / 2, cell / 2, cell / 2, 0, Math.PI * 2);
			g.fill();
		}
		return c.png();
	} finally {
		c.close();
	}
}

/**
 * The avatar as a one-colour mark, for a place that draws a mark as a mask
 * in a tint (Flux's comment agents): its body's outline, its eyes cut out;
 * the tint its colour, lighter in a dark theme.
 */
export function mark(a: Avatar): { svg: string; tint: { light: string; dark: string } } {
	const p = presetOf(a.type);
	const parts = (SHAPE_PARTS as { [k: string]: string | undefined })[a.type] ?? "";
	const ey = p.faceY + (a.face === "mouth" ? -3.5 : 1) * p.faceScale - 1.1 * p.faceScale;
	const eye = (s: number) => `<ellipse cx="${(p.faceX + s * 12.5 * p.faceScale).toFixed(1)}" cy="${ey.toFixed(1)}" rx="${(5.6 * p.faceScale).toFixed(1)}" ry="${(7.6 * p.faceScale).toFixed(1)}" fill="#000"/>`;
	const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-4 -4 108 108"><mask id="f" maskUnits="userSpaceOnUse" x="-4" y="-4" width="108" height="108"><rect x="-4" y="-4" width="108" height="108" fill="#fff"/>${eye(-1)}${eye(1)}</mask><g mask="url(#f)" fill="#000"><path d="${(SHAPE_PATHS as { [k: string]: string })[a.type]}"/>${parts ? `<path d="${parts}"/>` : ""}</g></svg>`;
	const base = colour(a).hex;
	const lum = (h: string) => {
		const n = parseInt(h.slice(1), 16);
		const l = (v: number) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
		return 0.2126 * l((n >> 16) & 255) + 0.7152 * l((n >> 8) & 255) + 0.0722 * l(n & 255);
	};
	const mixHex = (h: string, to: number, t: number) => "#" + [16, 8, 0].map((s) => Math.round(((parseInt(h.slice(1), 16) >> s) & 255) * (1 - t) + to * t).toString(16).padStart(2, "0")).join("");
	return { svg, tint: { light: lum(base) > 0.5 ? mixHex(base, 0, 0.3) : base, dark: lum(base) < 0.08 ? mixHex(base, 255, 0.7) : mixHex(base, 255, 0.2) } };
}

/** Base64 as bytes. */
function unbase64(s: string): Uint8Array {
	const bin = atob(s);
	const b = new Uint8Array(bin.length);
	for (let i = 0; i < bin.length; i++) b[i] = bin.charCodeAt(i);
	return b;
}

const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
/** Bytes as base64. */
export function base64(b: Uint8Array): string {
	const out: string[] = [];
	for (let i = 0; i < b.length; i += 3) {
		const n = (b[i]! << 16) | ((b[i + 1] ?? 0) << 8) | (b[i + 2] ?? 0);
		out.push(B64[(n >> 18) & 63]! + B64[(n >> 12) & 63]! + (i + 1 < b.length ? B64[(n >> 6) & 63]! : "=") + (i + 2 < b.length ? B64[n & 63]! : "="));
	}
	return out.join("");
}
