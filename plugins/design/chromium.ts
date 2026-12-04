// The Chromium that draws the designs: the one the user names, the one
// Design downloaded (Chrome for Testing's headless shell), the one the
// Browser plugin downloaded, or a Chrome, Chromium, Edge or Brave already
// on the computer. It runs headless, with a profile of its own (the
// user's own browser's is never opened), and is driven through its
// DevTools socket on the loopback. As the Browser plugin's chromium.ts.
import { fs, process, settings, storage } from "swarm";
import { Cdp } from "./cdp";
import { cftPlatformOf } from "./platform";

/** Where the plugin keeps its files: the downloaded Chromium, and its profile. */
export const BASE = "~/.cache/swarm-design";
/** Where the Browser plugin keeps the Chromium it downloaded, which serves here too. */
const BROWSERS = "~/.cache/swarm-browser";

/** What the user is told when something of Chromium's fails. */
export class ChromiumError extends Error {
	constructor(
		message: string,
		/** No Chromium is there to run: the panel offers the download. */
		readonly missing = false,
	) {
		super(message);
		this.name = "ChromiumError";
	}
}

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

let base = "";

/** BASE as an absolute path, made if it isn't there: Chromium takes no ~. */
export async function baseDir(): Promise<string> {
	if (base) return base;
	await fs.mkdir(BASE);
	const r = process.platform === "windows" ? await process.run("cmd", ["/c", "cd"], { cwd: BASE }) : await process.run("pwd", [], { cwd: BASE });
	const dir = r.stdout.trim();
	if (r.code !== 0 || !dir) throw new ChromiumError(`Couldn't find where ${BASE} is: ${r.stderr.trim() || "no answer"}`);
	return (base = dir);
}

const sep = () => (process.platform === "windows" ? "\\" : "/");

/** A Chromium to try: the program, and what to call it. */
export type Candidate = { program: string; label: string };

/** The browsers a computer may have, by where each system keeps them. */
export function installed(platform: string): Candidate[] {
	if (platform === "darwin") {
		return ["Google Chrome", "Chromium", "Microsoft Edge", "Brave Browser"].map((n) => ({ program: `/Applications/${n}.app/Contents/MacOS/${n}`, label: n }));
	}
	if (platform === "windows") {
		return [
			{ program: "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe", label: "Google Chrome" },
			{ program: "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe", label: "Google Chrome" },
			{ program: "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe", label: "Microsoft Edge" },
			{ program: "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe", label: "Microsoft Edge" },
		];
	}
	return [
		{ program: "google-chrome-stable", label: "Google Chrome" },
		{ program: "google-chrome", label: "Google Chrome" },
		{ program: "chromium", label: "Chromium" },
		{ program: "chromium-browser", label: "Chromium" },
		{ program: "chrome", label: "Chromium" },
		{ program: "chrome-headless-shell", label: "Chromium" },
		{ program: "microsoft-edge-stable", label: "Microsoft Edge" },
		{ program: "brave-browser", label: "Brave" },
	];
}

type Downloaded = { version: string; path: string };

/** The Chromium the plugin downloaded, if it's still there. */
async function downloaded(): Promise<Candidate | null> {
	const d = storage.get("chromium") as Downloaded | undefined;
	if (!d?.path) return null;
	if (!(await fs.stat(`${BASE}/${d.path}`).catch(() => null))) return null;
	return { program: (await baseDir()) + sep() + d.path.replaceAll("/", sep()), label: `Chromium ${d.version}` };
}

/** The Chromium the Browser plugin downloaded, where Design may read its folder and it's there. */
async function borrowed(): Promise<Candidate | null> {
	try {
		const plat = cftPlatformOf(process.platform, navigator.userAgent);
		if (!plat) return null;
		const versions = (await fs.list(`${BROWSERS}/chromium`)).filter((e) => e.dir).map((e) => e.name).sort();
		const version = versions[versions.length - 1];
		if (!version) return null;
		const exe = process.platform === "windows" ? "chrome-headless-shell.exe" : "chrome-headless-shell";
		const path = `chromium/${version}/chrome-headless-shell-${plat}/${exe}`;
		if (!(await fs.stat(`${BROWSERS}/${path}`))) return null;
		// Beside Design's own folder, under the same cache.
		const dir = (await baseDir()).split(sep()).slice(0, -1).join(sep());
		return { program: [dir, "swarm-browser", ...path.split("/")].join(sep()), label: `Chromium ${version}` };
	} catch {
		// Not granted, or not there.
		return null;
	}
}

/** The Chromiums to try, the surest first. */
export async function candidates(): Promise<Candidate[]> {
	const named = String(settings.get("chromePath") ?? "").trim();
	if (named) return [{ program: named, label: named }];
	const own = await downloaded();
	const theirs = own ? null : await borrowed();
	return [...(own ? [own] : []), ...(theirs ? [theirs] : []), ...installed(process.platform)];
}

/** A Chromium running: its DevTools, what it is, and how to end it. */
export type Running = { cdp: Cdp; label: string; stop: () => void };

const FLAGS = [
	"--headless=new",
	"--remote-debugging-port=0",
	"--no-first-run",
	"--no-default-browser-check",
	"--disable-background-networking",
	"--disable-component-update",
	"--disable-features=Translate,MediaRouter,OptimizationHints",
	"--password-store=basic",
	"--use-mock-keychain",
	"--mute-audio",
	"--window-size=1280,800",
	"--hide-scrollbars",
	// What its profile keeps of the fonts it fetched: 64 MB at most.
	"--disk-cache-size=67108864",
];

/** Starts one Chromium, and connects to it: null where the program isn't there at all. */
async function start(c: Candidate, dir: string, profile: string): Promise<Running | null> {
	const args = [...FLAGS, `--user-data-dir=${dir}${sep()}${profile.replaceAll("/", sep())}`];
	if (settings.get("sandbox") === false) args.push("--no-sandbox");
	args.push("about:blank");
	let stderr = "";
	let stop = () => {};
	const url = await new Promise<string | null>((resolve, reject) => {
		const timer = setTimeout(() => reject(new ChromiumError(`${c.label} didn't start within 30 seconds.${hint(stderr)}`)), 30_000);
		try {
			const p = process.stream(c.program, args, {
				cwd: BASE,
				onStderr: (text) => {
					if (stderr.length < 16_384) stderr += text;
					const m = /DevTools listening on (ws:\/\/\S+)/.exec(stderr);
					if (m) {
						clearTimeout(timer);
						resolve(m[1]!);
					}
				},
				onExit: (code) => {
					clearTimeout(timer);
					reject(new ChromiumError(`${c.label} stopped as it started (${code}).${hint(stderr)}`));
				},
			});
			stop = () => p.stop();
		} catch (e) {
			clearTimeout(timer);
			// Not on this computer: the next one. Anything else is the user's to know.
			if (/can't find|not found|no such file|cannot find/i.test(message(e))) resolve(null);
			else reject(e);
		}
	}).catch((e) => {
		stop();
		throw e;
	});
	if (!url) return null;
	try {
		// The grant names localhost; Chromium says 127.0.0.1.
		const cdp = await Cdp.connect(url.replace("//127.0.0.1:", "//localhost:"));
		return { cdp, label: c.label, stop };
	} catch (e) {
		stop();
		throw new ChromiumError(`Couldn't reach ${c.label}'s DevTools: ${message(e)}`);
	}
}

/** What Chromium's own complaint means, where it's one the user can fix. */
function hint(stderr: string): string {
	if (/No usable sandbox|sandbox_host_linux|setuid sandbox|unprivileged_userns/i.test(stderr)) {
		return " Its sandbox can't start here (a container, or an Ubuntu that restricts user namespaces): turn off Sandbox in Settings > Design.";
	}
	const lib = /error while loading shared libraries: (\S+):/.exec(stderr);
	if (lib) return ` This computer is missing ${lib[1]}, a library Chromium needs: install Chromium's dependencies (on Debian or Ubuntu, apt install libnss3 libatk-bridge2.0-0 libgbm1 libasound2 libxkbcommon0 libxcomposite1 libxdamage1 libxrandr2 libcups2).`;
	const last = stderr.trim().split("\n").pop() ?? "";
	return last ? ` It said: ${last.slice(0, 300)}` : "";
}

/** Starts the first Chromium that's there, on a profile's folder of BASE. */
export async function launch(profile: string): Promise<Running> {
	const dir = await baseDir();
	const named = String(settings.get("chromePath") ?? "").trim();
	for (const c of await candidates()) {
		const r = await start(c, dir, profile);
		if (r) return r;
	}
	if (named) throw new ChromiumError(`There's no Chromium at ${named}: set Chromium's path in Settings > Design, or clear it to use the one Design finds or downloads.`, true);
	throw new ChromiumError("Design needs a Chromium to draw with: download one (about 120 MB) from the Design panel or with swarm design download, or install Chrome, Chromium or Edge.", true);
}

const VERSIONS = "https://googlechromelabs.github.io/chrome-for-testing/last-known-good-versions-with-downloads.json";

let downloading: Promise<string> | null = null;

/** Whether a download is under way. */
export const isDownloading = () => downloading !== null;

/**
 * Downloads Chrome for Testing's headless shell, the stable one, into
 * BASE, in place of the one downloaded before: what it is.
 */
export function download(): Promise<string> {
	return (downloading ??= fetchChromium().finally(() => (downloading = null)));
}

async function fetchChromium(): Promise<string> {
	const plat = cftPlatformOf(process.platform, navigator.userAgent);
	if (!plat) throw new ChromiumError("Chrome for Testing has no build for this computer: install Chromium yourself, and Design finds it (or set its path in Settings).");
	const res = await fetch(VERSIONS, { timeout: 30_000 } as RequestInit);
	if (!res.ok) throw new ChromiumError(`Couldn't read Chrome for Testing's versions (${res.status}).`);
	const stable = ((await res.json()) as any)?.channels?.Stable;
	const version = String(stable?.version ?? "");
	const url = (stable?.downloads?.["chrome-headless-shell"] as { platform: string; url: string }[] | undefined)?.find((d) => d.platform === plat)?.url;
	if (!version || !url || !/^https:\/\/[^\s'"]+\.zip$/.test(url) || !/^[\d.]+$/.test(version)) throw new ChromiumError("Chrome for Testing lists no headless shell for this computer.");

	const dir = await baseDir();
	const zip = `${dir}${sep()}chromium.zip`;
	const into = `chromium/${version}`;
	const out = `${dir}${sep()}chromium${sep()}${version}`;
	// What a download cut short left, and the version before: one Chromium is kept.
	await fs.remove(`${BASE}/chromium`).catch(() => {});
	await fs.mkdir(`${BASE}/${into}`);
	try {
		const got = await process.run("curl", ["-fsSL", "--retry", "2", "-o", zip, url], { timeout: 600_000 });
		if (got.code !== 0) throw new ChromiumError(`Couldn't download Chromium: ${got.stderr.trim() || `curl exited ${got.code}`}`);
		// bsdtar (macOS, Windows) reads a zip; GNU tar doesn't, so Linux takes unzip.
		const un = process.platform === "linux" ? await process.run("unzip", ["-q", "-o", zip, "-d", out], { timeout: 300_000 }) : await process.run("tar", ["-xf", zip, "-C", out], { timeout: 300_000 });
		if (un.code !== 0) throw new ChromiumError(`Couldn't unpack Chromium: ${un.stderr.trim() || `exit ${un.code}`}`);
	} catch (e) {
		await fs.remove(`${BASE}/chromium`).catch(() => {});
		if (e instanceof ChromiumError) throw e;
		throw new ChromiumError(`Couldn't download Chromium: ${message(e)}${/can't find/.test(message(e)) ? " (it takes curl, and unzip on Linux)" : ""}`);
	} finally {
		await fs.remove(`${BASE}/chromium.zip`).catch(() => {});
	}
	const exe = process.platform === "windows" ? "chrome-headless-shell.exe" : "chrome-headless-shell";
	const path = `${into}/chrome-headless-shell-${plat}/${exe}`;
	if (!(await fs.stat(`${BASE}/${path}`).catch(() => null))) {
		await fs.remove(`${BASE}/chromium`).catch(() => {});
		throw new ChromiumError("The Chromium downloaded isn't laid out as expected.");
	}
	storage.set("chromium", { version, path } satisfies Downloaded);
	return `Chromium ${version}`;
}

/** Removes the Chromium downloaded. */
export async function removeDownloaded(): Promise<void> {
	storage.delete("chromium");
	await fs.remove(`${BASE}/chromium`).catch(() => {});
}

/** What Design keeps in BASE: its Chromium's profile (fetched fonts), and the Chromium it downloaded. */
export async function kept(): Promise<{ profile: number; chromium: number; version: string }> {
	const size = async (p: string) => (await fs.size(p).catch(() => null))?.bytes ?? 0;
	return { profile: await size(`${BASE}/profile`), chromium: await size(`${BASE}/chromium`), version: (storage.get("chromium") as Downloaded | undefined)?.version ?? "" };
}

/** Removes the profile and the downloaded Chromium: all Design keeps outside Swarm's data. Chromium must be stopped. */
export async function clearKept(): Promise<void> {
	await removeDownloaded();
	await fs.remove(`${BASE}/profile`).catch(() => {});
}
