// Sign-ins from the user's own browser: its cookies copied once into
// Browser's profile, as t3code's import does, so the pages opened here
// are signed in where the user is. The browser may be on any computer
// of the user's: this one, or one joined to Swarm (the laptop they use
// it on, say), read there through the machine's connection. Only the
// user starts it (Settings, or swarm browser import from their
// terminal): never an agent.
import { call, fs, process } from "swarm";
import { chosenProfile, devtools, guards, inWindow, message, webview } from "./browser";
import { BASE } from "./chromium";
import { CHROMIUM_QUERY, CHROMIUM_VERSION, chromiumCookies, COLUMN, deriveKey, FIREFOX_QUERY, firefoxCookies, gcmKey, type Cookie, type Keys } from "./cookies";
import { gunzip, unbase64, WINDOWS_BROWSERS, windowsAnswer, windowsScript, type WindowsAnswer } from "./windows";

/** What couldn't be imported, in words for the user. */
export class ImportError extends Error {}

/** A computer browsers are looked for on: Swarm's own (machine ""), or one joined to it, with its home folder there. */
export type Place = { machine: string; name: string; os: "linux" | "darwin" | "windows"; home: string };

/** A browser's profile to import from, and the computer it's on. */
export type Source = {
	id: string;
	label: string;
	kind: "chromium" | "firefox";
	dir: string;
	keyring: string;
	place: Place;
	/** Its newer cookies are its own alone (app-bound encryption, Chrome's and Edge's on Windows): only those from before it import. */
	appBound?: boolean;
};

/** What an import is given: a source found, or a profile's folder the user named. */
export type From = Pick<Source, "kind" | "dir" | "keyring"> & { label?: string; place?: Place };

/** Where each browser keeps its profiles on Linux and macOS, from the home folder, and what its keyring entry is called. */
const BROWSERS: { name: string; kind: Source["kind"]; linux?: string; darwin?: string; keyring: string }[] = [
	{ name: "Chrome", kind: "chromium", linux: ".config/google-chrome", darwin: "Library/Application Support/Google/Chrome", keyring: "Chrome" },
	{ name: "Chromium", kind: "chromium", linux: ".config/chromium", darwin: "Library/Application Support/Chromium", keyring: "Chromium" },
	{ name: "Brave", kind: "chromium", linux: ".config/BraveSoftware/Brave-Browser", darwin: "Library/Application Support/BraveSoftware/Brave-Browser", keyring: "Brave" },
	{ name: "Edge", kind: "chromium", linux: ".config/microsoft-edge", darwin: "Library/Application Support/Microsoft Edge", keyring: "Microsoft Edge" },
	{ name: "Firefox", kind: "firefox", linux: ".mozilla/firefox", darwin: "Library/Application Support/Firefox/Profiles", keyring: "" },
];

/** Where a cookie file sent from Windows is read, and gone from as soon as it's read. */
const TEMP = `${BASE}/import`;
/** TEMP from the home folder, as sqlite3 is given it. */
const TEMP_FROM_HOME = TEMP.replace(/^~\//, "");

/** Swarm's own computer, as a place. */
const here = (name = "this computer"): Place => ({ machine: "", name, os: process.platform, home: "~" });

const osOf = (os: string | undefined): Place["os"] | null => (os === "linux" || os === "darwin" || os === "windows" ? os : null);

/** Swarm's computer and the machines joined to it that are there now, by the name the window gives them. */
export async function places(): Promise<Place[]> {
	const all = await call("Machines", {}).catch(() => []);
	const own = all.find((m) => m.server || !m.id);
	const out = [here(own?.name || undefined)];
	for (const m of all) {
		const os = osOf(m.os);
		if (m.server || !m.id || m.pairing || !m.connected || !os) continue;
		out.push({ machine: m.id, name: m.name || m.id, os, home: m.home ?? "" });
	}
	return out;
}

/** The place a machine's name or id names: Swarm's own computer for none. */
export async function placeNamed(name?: string): Promise<Place> {
	const all = await places();
	if (!name) return all[0]!;
	const p = all.find((x) => x.machine === name || x.name.toLowerCase() === name.toLowerCase() || (!x.machine && (name === "server" || name === "this")));
	if (!p) throw new ImportError(`No machine ${name} is connected: ${all.map((x) => x.name).join(", ")} ${all.length === 1 ? "is" : "are"}.`);
	return p;
}

/** Runs a program on a place, in its home folder. */
function run(p: Place, program: string, args: string[], o: { timeout?: number } = {}) {
	return process.run(program, args, { timeout: o.timeout ?? 15_000, ...(p.machine ? { machine: p.machine, ...(p.home ? { cwd: p.home } : {}) } : { cwd: "~" }) });
}

const sh = (p: Place, script: string, args: string[] = [], timeout?: number) => run(p, "sh", ["-c", script, "sh", ...args], { timeout });

/** The words for a place in what's said: "on froze-computah", nothing for Swarm's own. */
const onPlace = (p: Place) => (p.machine ? ` on ${p.name}` : "");

/** The profiles of the browsers on one computer that have cookies. */
export async function sourcesOn(p: Place): Promise<Source[]> {
	const out: Source[] = [];
	const add = (b: { name: string; kind: Source["kind"]; keyring: string }, folder: string, dir: string, appBound = false) => {
		const profile = b.kind === "firefox" ? folder.replace(/^[^.]+\./, "") : folder;
		const id = `${p.machine ? `${p.name}/` : ""}${b.name.toLowerCase()}:${folder}`;
		out.push({ id, label: profile === "Default" || profile === "default" || profile === "default-release" ? b.name : `${b.name} (${profile})`, kind: b.kind, dir, keyring: b.keyring, place: p, ...(appBound ? { appBound } : {}) });
	};
	if (p.os === "windows") {
		const r = await run(p, "powershell", windowsScript({ mode: "list" }), { timeout: 30_000 });
		const a = windowsAnswer(r.stdout, r.stderr, r.code);
		if (a.error) throw new ImportError(a.error);
		const count = new Map<string, number>();
		for (const f of a.found ?? []) {
			const b = WINDOWS_BROWSERS.find((x) => x.name === f.name);
			const n = count.get(f.name) ?? 0;
			if (!b || n >= 12) continue;
			count.set(f.name, n + 1);
			add({ name: b.name, kind: b.kind, keyring: "" }, f.folder, f.dir, !!f.appBound);
		}
		return out;
	}
	// Each profile's folder that has a cookie file, as its browser's folder and its own, in one go however far the computer is.
	const known = BROWSERS.filter((b) => b[p.os as "linux" | "darwin"]);
	const args = known.flatMap((b) => [b[p.os as "linux" | "darwin"]!, b.kind === "firefox" ? "cookies.sqlite" : "Cookies"]);
	const r = await sh(p, `while [ $# -gt 1 ]; do r="$1"; f="$2"; shift 2; ( cd "$r" 2>/dev/null || exit 0; for d in */; do d="\${d%/}"; if [ -f "$d/$f" ] || [ -f "$d/Network/$f" ]; then printf '%s\\t%s\\n' "$r" "$d"; fi; done ); done`, args, 30_000);
	const count = new Map<string, number>();
	for (const line of r.stdout.split("\n").filter(Boolean)) {
		const [root, folder] = line.split("\t") as [string, string];
		const b = known.find((x) => x[p.os as "linux" | "darwin"] === root);
		const n = count.get(root) ?? 0;
		if (!b || !folder || n >= 12) continue;
		count.set(root, n + 1);
		add(b, folder, `~/${root}/${folder}`);
	}
	return out;
}

/**
 * The profiles of the browsers that have cookies on every computer
 * there now, and the computers looked on (those that didn't answer
 * said apart, with why).
 */
export async function sources(): Promise<{ found: Source[]; looked: Place[]; failed: { place: Place; why: string }[] }> {
	const looked = await places();
	const failed: { place: Place; why: string }[] = [];
	const each = await Promise.all(
		looked.map((p) =>
			sourcesOn(p).catch((e) => {
				failed.push({ place: p, why: said(e) });
				return [] as Source[];
			}),
		),
	);
	return { found: each.flat(), looked, failed };
}

/** Runs a query on a browser's cookie file at a place, read as it is though the browser has it open; or on a copy of one here, as an ordinary file. */
async function query(p: Place, file: string, sql: string, copy = false): Promise<string> {
	let r;
	const db = copy ? file : `file:${encodeURI(file).replace(/\?/g, "%3f").replace(/#/g, "%23")}?immutable=1`;
	try {
		r = await run(p, "sqlite3", [...(copy ? [] : ["-readonly"]), "-separator", COLUMN, db, sql], { timeout: 60_000 });
	} catch (e) {
		throw new ImportError(/can't find/.test(message(e)) ? `Importing takes sqlite3${p.machine ? ` on ${p.name}` : " on this computer"}, which it hasn't: install it (${p.os === "darwin" ? "it comes with macOS" : p.os === "windows" ? "winget install SQLite.SQLite" : "apt install sqlite3"}).` : `Couldn't read the cookies: ${message(e)}`);
	}
	if (r.truncated) throw new ImportError("There are too many cookies to read at once.");
	if (r.code !== 0) throw new ImportError(`Couldn't read the cookies: ${r.stderr.trim().split("\n").pop() || `sqlite3 exited ${r.code}`}`);
	return r.stdout;
}

/** The keys a Chromium's cookies open with on a place: the keyring's passphrase where it gives one. */
async function keysOf(p: Place, keyring: string): Promise<Keys> {
	if (p.os === "darwin") {
		// The keychain asks the user, by the browser's name, on that Mac's screen.
		const r = await run(p, "security", ["find-generic-password", "-w", "-s", `${keyring} Safe Storage`], { timeout: 120_000 }).catch(() => null);
		const pass = r?.code === 0 ? r.stdout.trim() : "";
		if (!pass) throw new ImportError(`The keychain${onPlace(p)} didn't give ${keyring}'s key: allow it when macOS asks${p.machine ? ` on ${p.name}'s screen` : ""}, and try again.`);
		return { v10: await deriveKey(pass, 1003) };
	}
	const keys: Keys = { v10: await deriveKey("peanuts", 1) };
	const app = keyring.toLowerCase().replace("microsoft ", "");
	const r = await run(p, "secret-tool", ["lookup", "application", app], { timeout: 60_000 }).catch(() => null);
	if (r?.code === 0 && r.stdout.trim()) keys.v11 = await deriveKey(r.stdout.trim(), 1);
	return keys;
}

/** A profile folder as sqlite3 is given it: from the home folder, where it runs. */
const fromHome = (dir: string) => dir.replace(/^~\//, "");

/** What a profile's cookies came to: those it could open, how many it couldn't, and how many of those are the browser's alone (app-bound). */
type Read = { cookies: Cookie[]; locked: number; appBound: number };

/** Reads a profile's cookies, on whichever computer it's on. */
export async function read(src: From): Promise<Read> {
	const p = src.place ?? here();
	if (p.os === "windows") return readWindows(src, p);
	const dir = fromHome(src.dir);
	if (src.kind === "firefox") return { cookies: firefoxCookies(await query(p, `${dir}/cookies.sqlite`, FIREFOX_QUERY)), locked: 0, appBound: 0 };
	const where = (await sh(p, `if [ -f "$1/Network/Cookies" ]; then echo "$1/Network/Cookies"; elif [ -f "$1/Cookies" ]; then echo "$1/Cookies"; fi`, [dir])).stdout.trim();
	if (!where) throw new ImportError(`There are no cookies in ${src.dir}${onPlace(p)}.`);
	const version = Number((await query(p, where, CHROMIUM_VERSION)).trim()) || 0;
	return chromiumCookies(await query(p, where, CHROMIUM_QUERY), await keysOf(p, src.keyring || "Chrome"), version);
}

/** A Windows browser's cookies: its file sent here, gzipped, and read with sqlite3 here; a Chromium's with the key DPAPI opened there. */
async function readWindows(src: From, p: Place): Promise<Read> {
	const r = await run(p, "powershell", windowsScript({ mode: "read", kind: src.kind, dir: src.dir }), { timeout: 120_000 });
	if (r.truncated) throw new ImportError(`${src.label ?? "The browser"}${onPlace(p)} has more cookies than can be sent here at once.`);
	return fromWindows(windowsAnswer(r.stdout, r.stderr, r.code), src, p);
}

/** What PowerShell sent of a profile, read here: its cookie file, copied, read with sqlite3, then gone. */
export async function fromWindows(a: WindowsAnswer, src: From, p: Place): Promise<Read> {
	const name = src.label ?? "the browser";
	if (a.error) throw new ImportError(a.busy ? `Close ${name}${onPlace(p)} first: it keeps its cookies locked while it runs (in the background too, where it's set to keep running).` : `Couldn't read ${name}'s cookies${onPlace(p)}: ${a.error}`);
	if (!a.db) throw new ImportError(`There are no cookies in ${src.dir}${onPlace(p)}.`);
	await sweepImport();
	await fs.mkdir(TEMP);
	try {
		await fs.writeBytes(`${TEMP}/cookies.sqlite`, await gunzip(unbase64(a.db)), { mode: 0o600 });
		if (a.wal) await fs.writeBytes(`${TEMP}/cookies.sqlite-wal`, await gunzip(unbase64(a.wal)), { mode: 0o600 });
		const file = `${TEMP_FROM_HOME}/cookies.sqlite`;
		if (src.kind === "firefox") return { cookies: firefoxCookies(await query(here(), file, FIREFOX_QUERY, true)), locked: 0, appBound: 0 };
		const keys: Keys = { gcm: true, ...(a.key ? { v10: await gcmKey(unbase64(a.key)) } : {}) };
		const version = Number((await query(here(), file, CHROMIUM_VERSION, true)).trim()) || 0;
		return await chromiumCookies(await query(here(), file, CHROMIUM_QUERY, true), keys, version);
	} finally {
		await sweepImport();
	}
}

/** Removes what an import cut short left of a cookie file sent here: at start, and around each. */
export const sweepImport = () => fs.remove(TEMP).catch(() => {});

/** Copies a profile's cookies into Browser's own, beside the ones it has or in their place: how many went in, were refused, and couldn't be opened (the browser's own of those apart). */
export async function importFrom(src: From, replace = false, profile?: string): Promise<{ imported: number; refused: number; locked: number; appBound: number }> {
	const { cookies, locked, appBound } = await read(src);
	if (!cookies.length) throw new ImportError(nothingSaid(src, locked, appBound));
	// Into the session of the profile's pages in the window, while there's one; and Chromium's, which has them while there isn't.
	let window: { imported: number; refused: number } | null = null;
	if (inWindow()) window = await intoWindow(cookies, replace, profile ?? chosenProfile().id).catch(() => null);
	let cdp: Awaited<ReturnType<typeof devtools>>;
	try {
		cdp = await devtools(profile);
	} catch (e) {
		if (window) {
			await intoMachines(cookies, replace, profile ?? chosenProfile().id);
			return { ...window, locked, appBound };
		}
		throw e;
	}
	const { imported, refused } = await intoChromium(cdp, cookies, replace);
	await intoMachines(cookies, replace, profile ?? chosenProfile().id);
	return window ? { ...window, locked, appBound } : { imported, refused, locked, appBound };
}

/** Sets cookies in a Chromium's profile. */
async function intoChromium(cdp: Awaited<ReturnType<typeof devtools>>, cookies: Cookie[], replace: boolean): Promise<{ imported: number; refused: number }> {
	// In place of the ones Browser had, where asked: only once there are others to have.
	if (replace) await cdp.send("Storage.clearCookies", {});
	let imported = 0;
	let refused = 0;
	for (let i = 0; i < cookies.length; i += 200) {
		const batch = cookies.slice(i, i + 200);
		try {
			await cdp.send("Storage.setCookies", { cookies: batch });
			imported += batch.length;
		} catch {
			// One Chromium won't take refuses them all: each by itself, then.
			for (const c of batch) {
				try {
					await cdp.send("Storage.setCookies", { cookies: [c] });
					imported++;
				} catch {
					refused++;
				}
			}
		}
	}
	return { imported, refused };
}

/**
 * The same cookies for the pages of the threads on other machines, which
 * keep their data apart: in the window's session of each machine's where a
 * window holds such pages, else in the Chromium those are in.
 */
async function intoMachines(cookies: Cookie[], replace: boolean, profile: string) {
	if (!guards) return; // they have the profile's own
	const by = new Map<string, string>();
	for (const t of await call("Threads", {}).catch(() => [])) if (t.machine && !by.has(t.machine)) by.set(t.machine, t.id);
	for (const [machine, thread] of by) {
		try {
			if (inWindow() && (await webview.availableFor(thread))) await intoWindow(cookies, replace, profile, thread);
			else await intoChromium(await devtools(profile, thread), cookies, replace);
		} catch (e) {
			console.warn(`the cookies for the pages of machine ${machine}'s threads: ${message(e)}`);
		}
	}
}

/** Why a profile gave no cookies to import, in words. */
function nothingSaid(src: From, locked: number, appBound: number): string {
	const p = src.place ?? here();
	if (appBound) return `${src.label ?? "The browser"}${onPlace(p)} locks its cookies to itself (app-bound encryption, as Chrome and Edge do on Windows), so no other program can read them. Sign in to those sites in the Browser panel instead: the profile keeps them.`;
	if (locked) return `None of its ${locked} cookies opened with ${p.machine ? `${p.name}'s` : "this computer's"} keyring: sign in to the keyring the browser uses, and try again.`;
	return "It has no cookies to import.";
}

/** What an import came to, in a line: how many went in, and those that didn't, and why. */
export function importSaid(r: { imported: number; refused: number; locked: number; appBound: number }, src: From): string {
	const p = src.place ?? here();
	const notOpened = r.locked - r.appBound;
	return [
		`Imported ${r.imported} ${r.imported === 1 ? "cookie" : "cookies"}${src.label ? ` from ${src.label}${onPlace(p)}` : ""}`,
		notOpened > 0 ? `${notOpened} didn't open with ${p.machine ? `${p.name}'s` : "this computer's"} keyring` : "",
		r.appBound ? `${r.appBound} are locked to ${src.label ?? "the browser"} itself (sign in to those in the panel)` : "",
		r.refused ? `Chromium refused ${r.refused}` : "",
	]
		.filter(Boolean)
		.join("; ") + ".";
}

/** Sets cookies in a profile's session of the window's pages: a page of it opened a moment to do it. */
async function intoWindow(cookies: Cookie[], replace: boolean, profile: string, thread?: string): Promise<{ imported: number; refused: number }> {
	const page = await webview.open({ session: profile, thread });
	try {
		let imported = 0;
		let refused = 0;
		for (let i = 0; i < cookies.length; i += 500) {
			const r = await page.setCookies(cookies.slice(i, i + 500), { clear: replace && i === 0 });
			imported += r.set;
			refused += r.refused;
		}
		return { imported, refused };
	} finally {
		await page.close().catch(() => {});
	}
}

export const said = (e: unknown) => (e instanceof ImportError ? e.message : `Couldn't import: ${message(e)}`);
