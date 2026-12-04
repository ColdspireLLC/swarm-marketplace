// What's typed where an address goes, as the address meant.

const SEARCH: Record<string, string> = {
	google: "https://www.google.com/search?q=",
	duckduckgo: "https://duckduckgo.com/?q=",
	bing: "https://www.bing.com/search?q=",
};

/**
 * What's typed where an address goes, as the address meant: a port or
 * a host of this computer's over http, a site over https, and words as
 * a search.
 */
export function address(input: string, engine = "google"): string {
	const s = input.trim();
	if (!s) return "about:blank";
	if (/^\d{2,5}$/.test(s)) return `http://localhost:${s}`;
	const local = /^(localhost|[\w-]+\.localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\]|\d{1,3}(\.\d{1,3}){3})(:\d+)?([/?#].*)?$/i;
	if (local.test(s)) return `http://${s.replace(/^0\.0\.0\.0/, "localhost")}`;
	if (/^[\w.-]+:\d{1,5}([/?#].*)?$/.test(s)) return `http://${s}`;
	if (/^[a-z][a-z0-9+.-]*:/i.test(s)) return s;
	if (/\s/.test(s) || !/^[^/?#]+\.[^/?#.]{2,}([/?#].*)?$/.test(s)) return (SEARCH[engine] ?? SEARCH.google!) + encodeURIComponent(s);
	return `https://${s}`;
}

/** The port of an address on this computer's loopback (localhost, 127.0.0.1, ::1), null for any other. */
export function loopbackPort(url: string): number | null {
	try {
		const u = new URL(url);
		if (u.protocol !== "http:" && u.protocol !== "https:") return null;
		if (!/^(localhost|[\w-]+\.localhost|127\.\d+\.\d+\.\d+|\[::1\])$/.test(u.hostname)) return null;
		return Number(u.port) || (u.protocol === "https:" ? 443 : 80);
	} catch {
		return null;
	}
}

/** An address with another port. */
export function withPort(url: string, port: number): string {
	const u = new URL(url);
	u.port = String(port);
	return u.toString();
}
