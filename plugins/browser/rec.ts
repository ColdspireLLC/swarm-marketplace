// Recording a page: the frames Chromium casts of it, or the window's
// pictures of a page it holds, one every tenth of
// a second whether or not it changed, piped to ffmpeg as it runs, which
// makes an MP4 a thread shows in a reply and the user saves. A click
// made while it records is ringed in the page, so the film says where.
import { fs, process, ui, type RunningProgram } from "swarm";
import { activeTab, bump, capture, evalIn, filming, films, jpegSize, loaded, message, PageError, pngSize, recastNow, wake, type Tab, type ThreadView } from "./browser";
import { BASE, baseDir } from "./chromium";

/** A recording under way. */
export type Recording = {
	tab: string;
	began: number;
	/** The frame last cast, written again each tick until the next comes. */
	latest: Uint8Array | null;
	frames: number;
	proc: RunningProgram;
	tick: ReturnType<typeof setInterval>;
	file: string;
	exited: Promise<number>;
	errors: string;
	/** Whether its frames are PNG (a page in the window), else JPEG. */
	png: boolean;
	/** Who started it: the one who stops it gets the film. */
	by: "user" | "agent";
};

/** A film made: its bytes and how long it runs. */
export type Film = { data: Uint8Array; seconds: number };

const FPS = 10;
/** The longest a recording runs: it stops by itself then. */
export const LONGEST = 180_000;

const recordings = new WeakMap<ThreadView, Recording>();
export const recordingOf = (tv: ThreadView) => recordings.get(tv) ?? null;

let hasFfmpeg: boolean | null = null;

async function ffmpeg(): Promise<void> {
	if (hasFfmpeg === null) {
		try {
			hasFfmpeg = (await process.run("ffmpeg", ["-version"], { timeout: 10_000 })).code === 0;
		} catch {
			hasFfmpeg = false;
		}
	}
	if (!hasFfmpeg) {
		hasFfmpeg = null; // installed meanwhile, the next try finds it
		throw new PageError("Recording takes ffmpeg on this computer, which it hasn't: install it (apt install ffmpeg, brew install ffmpeg).");
	}
}

/** Starts recording a thread's current tab. */
export async function startRecording(tv: ThreadView, by: "user" | "agent"): Promise<void> {
	if (recordings.has(tv)) throw new PageError("This thread's page is being recorded already: stop that first.");
	const t = activeTab(tv);
	if (!t) throw new PageError("There's no page to record: open one first.");
	await ffmpeg();
	await wake(t);
	// The page as it is now is the film's first frame, and says its size: once it has loaded, since
	// a page between two documents gives no picture.
	await loaded(t, 5000);
	let shot: { bytes: Uint8Array; format: "png" | "jpeg" } | null = null;
	for (let tries = 0; !shot; tries++) {
		try {
			shot = await capture(t);
		} catch (e) {
			if (tries >= 5) throw new PageError(`Couldn't take the page's picture to record: ${message(e)}`);
			await new Promise((r) => setTimeout(r, 200));
		}
	}
	// Chromium casts JPEG frames; the window gives PNG pictures of a page it holds.
	const first = shot.bytes;
	const z = shot.format === "png" ? pngSize(first) : jpegSize(first);
	if (!z) throw new PageError("Couldn't take the page's picture to record.");
	if (recordings.has(tv)) throw new PageError("This thread's page is being recorded already: stop that first.");
	const dir = await baseDir();
	await fs.mkdir(`${BASE}/recordings`);
	const file = `recordings/${tv.thread}-${Date.now()}.mp4`;
	const slash = process.platform === "windows" ? "\\" : "/";
	let exit = (_code: number) => {};
	const exited = new Promise<number>((r) => (exit = r));
	const rec: Recording = { tab: t.id, began: Date.now(), latest: first, frames: 0, proc: null as unknown as RunningProgram, tick: null as unknown as ReturnType<typeof setInterval>, file, exited, errors: "", by, png: shot.format === "png" };
	// H.264 takes even sides: every frame is scaled to the first one's, evened.
	const even = (n: number) => n - (n % 2);
	rec.proc = process.stream(
		"ffmpeg",
		["-loglevel", "error", "-y", "-f", "image2pipe", "-c:v", shot.format === "png" ? "png" : "mjpeg", "-framerate", String(FPS), "-i", "-", "-vf", `scale=${even(z.width)}:${even(z.height)}`, "-c:v", "libx264", "-preset", "veryfast", "-crf", "26", "-pix_fmt", "yuv420p", "-movflags", "+faststart", `${dir}${slash}${file.replace("/", slash)}`],
		{
			stdin: true,
			onStderr: (text) => {
				if (rec.errors.length < 4000) rec.errors += text;
			},
			onExit: (code) => exit(code),
		},
	);
	rec.tick = setInterval(() => {
		if (!rec.latest) return;
		try {
			rec.proc.write(rec.latest);
			rec.frames++;
		} catch {
			// ffmpeg went: stopping says why
		}
		if (rec.frames % FPS === 0) bump(); // the panel's clock
		if (Date.now() - rec.began > LONGEST) void stopRecording(tv).then((film) => finished(tv, rec, film)).catch(() => {});
	}, 1000 / FPS);
	recordings.set(tv, rec);
	bump();
	recastNow(tv);
}

/** What a recording that stopped by itself leaves: the user's film on their card, the agent's dropped. */
function finished(tv: ThreadView, rec: Recording, film: Film) {
	if (rec.by === "user") films.set(tv.thread, film);
	ui.toast(`The recording stopped at ${Math.round(LONGEST / 60_000)} minutes.`);
	bump();
}

/** Stops a thread's recording: the film. */
export async function stopRecording(tv: ThreadView): Promise<Film> {
	const rec = recordings.get(tv);
	if (!rec) throw new PageError("This thread's page isn't being recorded.");
	recordings.delete(tv);
	clearInterval(rec.tick);
	bump();
	recastNow(tv);
	try {
		rec.proc.close();
		const code = await Promise.race([rec.exited, new Promise<number>((r) => setTimeout(() => r(-2), 30_000))]);
		if (code === -2) rec.proc.stop();
		if (code !== 0) throw new PageError(`ffmpeg couldn't make the recording${rec.errors.trim() ? `: ${rec.errors.trim().split("\n").pop()}` : code === -2 ? ": it didn't finish" : ""}.`);
		const data = await fs.readBytes(`${BASE}/${rec.file}`);
		return { data, seconds: Math.max(1, Math.round(rec.frames / FPS)) };
	} finally {
		await fs.remove(`${BASE}/${rec.file}`).catch(() => {});
	}
}

/** A frame cast of a thread's page: the recording's next. */
export function recordFrame(tv: ThreadView, t: Tab | null, bytes: Uint8Array) {
	const rec = recordings.get(tv);
	// Of the format it began with: a page that moved between the window and Chromium meanwhile films on as it was.
	if (rec && t?.id === rec.tab && (bytes[0] === 0x89) === rec.png) rec.latest = bytes;
}

/** Rings a click in the page while it's recorded, a moment: where the film's pointer pressed. */
export function ring(tv: ThreadView, t: Tab, x: number, y: number) {
	if (!recordings.has(tv)) return;
	void evalIn(
		t,
		`(() => {
			const o = document.createElement("div");
			o.setAttribute("aria-hidden", "true");
			o.style.cssText = "position:fixed;z-index:2147483647;pointer-events:none;left:${Math.round(x) - 14}px;top:${Math.round(y) - 14}px;width:28px;height:28px;border-radius:50%;border:3px solid rgba(234,67,53,0.9);background:rgba(234,67,53,0.25);box-sizing:border-box";
			document.documentElement.appendChild(o);
			o.animate([{ transform: "scale(0.4)", opacity: 1 }, { transform: "scale(1.3)", opacity: 0 }], { duration: 500, easing: "ease-out" }).onfinish = () => o.remove();
			setTimeout(() => o.remove(), 700);
		})()`,
	).catch(() => {});
}

/** What a recording cut short by the plugin stopping, or by a crash, left on disk. */
export async function sweepRecordings() {
	await fs.remove(`${BASE}/recordings`).catch(() => {});
}

/** As a thread goes, or the plugin stops: its recording with it. */
export function dropRecording(tv: ThreadView) {
	const rec = recordings.get(tv);
	if (!rec) return;
	recordings.delete(tv);
	clearInterval(rec.tick);
	try {
		rec.proc.stop();
	} catch {
		// gone already
	}
	void fs.remove(`${BASE}/${rec.file}`).catch(() => {});
}

export const said = (e: unknown) => (e instanceof PageError ? e.message : `Couldn't record: ${message(e)}`);

filming.on = (tv) => recordings.has(tv);
filming.frame = recordFrame;
filming.press = ring;
filming.drop = dropRecording;
