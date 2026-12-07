// Sign-ins from the user's own browser: its cookies copied once into
// Browser's profile, as t3code's import does, so the pages opened here
// are signed in where the user is. Only the user starts it (Settings,
// or swarm browser import from their terminal): never an agent.
import { process } from "swarm";
import { chosenProfile, devtools, inWindow, message, webview } from "./browser";
import { CHROMIUM_QUERY, CHROMIUM_VERSION, chromiumCookies, COLUMN, deriveKey, FIREFOX_QUERY, firefoxCookies, type Cookie, type Keys } from "./cookies";

/** What couldn't be imported, in words for the user. */
export class ImportError extends Error {}

/** A browser's profile to import from. */
export type Source = { id: string; label: string; kind: "chromium" | "firefox"; dir: string; keyring: string };

/** Where each browser keeps its profiles, from the home folder, and what its keyring entry is called. */
const BROWSERS: { name: string; kind: Source["kind"]; linux?: string; darwin?: string; keyring: string }[] = [
	{ name: "Chrome", kind: "chromium", linux: ".config/google-chrome", darwin: "Library/Application Support/Google/Chrome", keyring: "Chrome" },
	{ name: "Chromium", kind: "chromium", linux: ".config/chromium", darwin: "Library/Application Support/Chromium", keyring: "Chromium" },
	{ name: "Brave", kind: "chromium", linux: ".config/BraveSoftware/Brave-Browser", darwin: "Library/Application Support/BraveSoftware/Brave-Browser", keyring: "Brave" },
	{ name: "Edge", kind: "chromium", linux: ".config/microsoft-edge", darwin: "Library/Application Support/Microsoft Edge", keyring: "Microsoft Edge" },
	{ name: "Firefox", kind: "firefox", linux: ".mozilla/firefox", darwin: "Library/Application Support/Firefox/Profiles", keyring: "" },
];

const sh = async (script: string, args: string[] = [], timeout = 15_000) => process.run("sh", ["-c", script, "sh", ...args], { cwd: "~", timeout });

/** The profiles of the browsers on this computer that have cookies. */
export async function sources(): Promise<Source[]> {
	if (process.platform === "windows") return [];
	const out: Source[] = [];
	for (const b of BROWSERS) {
		const root = process.platform === "darwin" ? b.darwin : b.linux;
		if (!root) continue;
		// Each profile's folder that has a cookie file, by its path from the home folder.
		const file = b.kind === "firefox" ? "cookies.sqlite" : "Cookies";
		const r = await sh(`cd "$1" 2>/dev/null || exit 0; for d in */; do d="\${d%/}"; if [ -f "$d/$2" ] || [ -f "$d/Network/$2" ]; then printf '%s\\n' "$d"; fi; done`, [root, file]).catch(() => null);
		for (const d of (r?.stdout ?? "").split("\n").filter(Boolean).slice(0, 12)) {
			const profile = b.kind === "firefox" ? d.replace(/^[^.]+\./, "") : d;
			out.push({ id: `${b.name.toLowerCase()}:${d}`, label: profile === "Default" || profile === "default" || profile === "default-release" ? b.name : `${b.name} (${profile})`, kind: b.kind, dir: `~/${root}/${d}`, keyring: b.keyring });
		}
	}
	return out;
}

/** Runs a query on a browser's cookie file, read as it is though the browser has it open. */
async function query(file: string, sql: string): Promise<string> {
	let r;
	try {
		r = await process.run("sqlite3", ["-readonly", "-separator", COLUMN, `file:${encodeURI(file).replace(/\?/g, "%3f").replace(/#/g, "%23")}?immutable=1`, sql], { cwd: "~", timeout: 60_000 });
	} catch (e) {
		throw new ImportError(/can't find/.test(message(e)) ? "Importing takes sqlite3 on this computer, which it hasn't: install it (apt install sqlite3)." : `Couldn't read the cookies: ${message(e)}`);
	}
	if (r.code !== 0) throw new ImportError(`Couldn't read the cookies: ${r.stderr.trim().split("\n").pop() || `sqlite3 exited ${r.code}`}`);
	return r.stdout;
}

/** The keys a Chromium's cookies open with here: the keyring's passphrase where it gives one. */
async function keysOf(keyring: string): Promise<Keys> {
	if (process.platform === "darwin") {
		// The keychain asks the user, by the browser's name.
		const r = await process.run("security", ["find-generic-password", "-w", "-s", `${keyring} Safe Storage`], { timeout: 120_000 }).catch(() => null);
		const pass = r?.code === 0 ? r.stdout.trim() : "";
		if (!pass) throw new ImportError(`The keychain didn't give ${keyring}'s key: allow it when macOS asks, and try again.`);
		return { v10: await deriveKey(pass, 1003) };
	}
	const keys: Keys = { v10: await deriveKey("peanuts", 1) };
	const app = keyring.toLowerCase().replace("microsoft ", "");
	const r = await process.run("secret-tool", ["lookup", "application", app], { timeout: 60_000 }).catch(() => null);
	if (r?.code === 0 && r.stdout.trim()) keys.v11 = await deriveKey(r.stdout.trim(), 1);
	return keys;
}

/** A profile folder as sqlite3 is given it: from the home folder, where it runs. */
const fromHome = (dir: string) => dir.replace(/^~\//, "");

/** Reads a profile's cookies: those it could open, and how many it couldn't. */
export async function read(src: Pick<Source, "kind" | "dir" | "keyring">): Promise<{ cookies: Cookie[]; locked: number }> {
	const dir = fromHome(src.dir);
	if (src.kind === "firefox") return { cookies: firefoxCookies(await query(`${dir}/cookies.sqlite`, FIREFOX_QUERY)), locked: 0 };
	const where = (await sh(`if [ -f "$1/Network/Cookies" ]; then echo "$1/Network/Cookies"; elif [ -f "$1/Cookies" ]; then echo "$1/Cookies"; fi`, [dir])).stdout.trim();
	if (!where) throw new ImportError(`There are no cookies in ${src.dir}.`);
	const version = Number((await query(where, CHROMIUM_VERSION)).trim()) || 0;
	return chromiumCookies(await query(where, CHROMIUM_QUERY), await keysOf(src.keyring || "Chrome"), version);
}

/** Copies a profile's cookies into Browser's own, beside the ones it has or in their place: how many went in, were refused, and couldn't be opened. */
export async function importFrom(src: Pick<Source, "kind" | "dir" | "keyring">, replace = false, profile?: string): Promise<{ imported: number; refused: number; locked: number }> {
	const { cookies, locked } = await read(src);
	if (!cookies.length) throw new ImportError(locked ? `None of its ${locked} cookies opened with this computer's keyring: sign in to the keyring the browser uses, and try again.` : "It has no cookies to import.");
	// Into the session of the profile's pages in the window, while there's one; and Chromium's, which has them while there isn't.
	let window: { imported: number; refused: number } | null = null;
	if (inWindow()) window = await intoWindow(cookies, replace, profile ?? chosenProfile().id).catch(() => null);
	let cdp: Awaited<ReturnType<typeof devtools>>;
	try {
		cdp = await devtools(profile);
	} catch (e) {
		if (window) return { ...window, locked };
		throw e;
	}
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
	return window ? { ...window, locked } : { imported, refused, locked };
}

/** Sets cookies in a profile's session of the window's pages: a page of it opened a moment to do it. */
async function intoWindow(cookies: Cookie[], replace: boolean, profile: string): Promise<{ imported: number; refused: number }> {
	const page = await webview.open({ session: profile });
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
