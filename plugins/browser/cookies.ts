// Another browser's cookies, as its files keep them, read into the
// cookies Chromium takes: Chrome's and its kin's (encrypted with a key
// of the system's keyring, or the well-known one where there's none; on
// Windows, a key DPAPI keeps), and Firefox's (kept as they are). No
// "swarm" here: tested as it is.

/** A cookie as Chromium's Storage.setCookies takes it. */
export type Cookie = { name: string; value: string; domain: string; path: string; secure: boolean; httpOnly: boolean; sameSite?: "Strict" | "Lax" | "None"; expires?: number };

/** What separates sqlite3's columns and rows, as the queries ask: characters no hex has. */
export const COLUMN = "|";

const unhex = (h: string): Uint8Array => {
	const out = new Uint8Array(h.length >> 1);
	for (let i = 0; i < out.length; i++) out[i] = parseInt(h.substr(2 * i, 2), 16);
	return out;
};
const text = (h: string) => new TextDecoder().decode(unhex(h));

/** Chrome's cookies, every text as hex so that nothing in one ends a column. */
export const CHROMIUM_QUERY = "select hex(host_key), hex(name), hex(value), hex(encrypted_value), hex(path), expires_utc, is_secure, is_httponly, samesite from cookies";
export const CHROMIUM_VERSION = "select value from meta where key = 'version'";
/** Firefox's. */
export const FIREFOX_QUERY = "select hex(host), hex(name), hex(value), hex(path), expiry, isSecure, isHttpOnly, sameSite from moz_cookies";

/**
 * The keys a Chromium's cookies are encrypted with: on Linux and macOS
 * v10's, and v11's where the keyring gave its passphrase (AES-CBC); on
 * Windows v10's alone, the key of its Local State that DPAPI opened
 * (AES-GCM, gcm). Windows' v20 is app-bound encryption (Chrome's and
 * Edge's), which only the browser itself opens: counted apart, never tried.
 */
export type Keys = { v10?: CryptoKey; v11?: CryptoKey; gcm?: boolean };

/** A key of a passphrase, as Chromium derives it: PBKDF2 of SHA-1 with its salt, once on Linux, 1003 times on macOS. */
export async function deriveKey(passphrase: string, iterations: number): Promise<CryptoKey> {
	const material = await crypto.subtle.importKey("raw", new TextEncoder().encode(passphrase), "PBKDF2", false, ["deriveKey"]);
	return crypto.subtle.deriveKey({ name: "PBKDF2", salt: new TextEncoder().encode("saltysalt"), iterations, hash: "SHA-1" }, material, { name: "AES-CBC", length: 128 }, false, ["decrypt", "encrypt"]);
}

const IV = new Uint8Array(16).fill(0x20);

/** The AES-GCM key of a Windows Chromium's Local State, as DPAPI gave it back. */
export const gcmKey = (raw: Uint8Array): Promise<CryptoKey> => crypto.subtle.importKey("raw", new Uint8Array(raw), { name: "AES-GCM" }, false, ["decrypt", "encrypt"]);

/** A cookie's value, decrypted: null for one this key doesn't open (another's keyring, a newer scheme). */
export async function decrypt(encrypted: Uint8Array, keys: Keys, version: number): Promise<string | null> {
	const prefix = String.fromCharCode(...encrypted.subarray(0, 3));
	const key = prefix === "v10" ? keys.v10 : prefix === "v11" && !keys.gcm ? keys.v11 : undefined;
	if (!key) return null;
	try {
		// Windows': a 12-byte nonce, then the sealed value and its tag.
		const how = keys.gcm ? { name: "AES-GCM", iv: new Uint8Array(encrypted.subarray(3, 15)) } : { name: "AES-CBC", iv: IV };
		let plain = new Uint8Array(await crypto.subtle.decrypt(how, key, new Uint8Array(encrypted.subarray(keys.gcm ? 15 : 3))));
		// From version 24 of its database, the value follows a digest of the cookie's host.
		if (version >= 24) plain = plain.subarray(32);
		return new TextDecoder("utf-8", { fatal: true }).decode(plain);
	} catch {
		return null;
	}
}

const SAME: Record<string, Cookie["sameSite"]> = { "0": "None", "1": "Lax", "2": "Strict" };

/** Chrome's time, microseconds since 1601, as the seconds since 1970 a cookie expires at; undefined for a session's. */
const chromeTime = (t: string) => (t === "0" || t === "" ? undefined : Math.floor(Number(t) / 1_000_000 - 11_644_473_600));

/** Chrome's cookies of sqlite3's rows: those it could read, how many it couldn't open, and how many of those are the browser's alone (app-bound, v20). */
export async function chromiumCookies(rows: string, keys: Keys, version: number, now = Date.now() / 1000): Promise<{ cookies: Cookie[]; locked: number; appBound: number }> {
	const cookies: Cookie[] = [];
	let locked = 0;
	let appBound = 0;
	for (const row of rows.split("\n")) {
		const c = row.trim().split(COLUMN);
		if (c.length < 9) continue;
		const expires = chromeTime(c[5]!);
		if (expires !== undefined && expires < now) continue;
		let value = text(c[2]!);
		if (!value && c[3]) {
			const sealed = unhex(c[3]!);
			const v = await decrypt(sealed, keys, version);
			if (v === null) {
				locked++;
				if (String.fromCharCode(...sealed.subarray(0, 3)) === "v20") appBound++;
				continue;
			}
			value = v;
		}
		const sameSite = SAME[c[8]!];
		// A cookie for any site that isn't secure is one Chromium refuses: as the default has it, then.
		cookies.push({ name: text(c[1]!), value, domain: text(c[0]!), path: text(c[4]!) || "/", secure: c[6] === "1", httpOnly: c[7] === "1", ...(sameSite && !(sameSite === "None" && c[6] !== "1") ? { sameSite } : {}), ...(expires !== undefined ? { expires } : {}) });
	}
	return { cookies, locked, appBound };
}

/** Firefox's cookies of sqlite3's rows. */
export function firefoxCookies(rows: string, now = Date.now() / 1000): Cookie[] {
	const cookies: Cookie[] = [];
	for (const row of rows.split("\n")) {
		const c = row.trim().split(COLUMN);
		if (c.length < 8) continue;
		// Seconds, or milliseconds in a newer Firefox.
		let expires = Number(c[4]);
		if (expires > 1e11) expires = Math.floor(expires / 1000);
		if (expires && expires < now) continue;
		const sameSite = SAME[c[7]!];
		cookies.push({ name: text(c[1]!), value: text(c[2]!), domain: text(c[0]!), path: text(c[3]!) || "/", secure: c[5] === "1", httpOnly: c[6] === "1", ...(sameSite && !(sameSite === "None" && c[5] !== "1") ? { sameSite } : {}), ...(expires ? { expires } : {}) });
	}
	return cookies;
}
