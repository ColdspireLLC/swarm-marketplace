// Profile pictures: drawn by the addresses Grok's X tools give
// (pbs.twimg.com), which Swarm reads as it shows them, and keeps. The
// plugin never holds their bytes, so a picture outlives its restarts. A
// handle's first letter shows until one comes, or where it can't.

/** A profile picture's address, at X's 200×200 size whatever size it names; "" for one that isn't X's. */
export function pictureUrl(url: string): string {
	if (url.startsWith("data:image/")) return url;
	if (!/^https:\/\/pbs\.twimg\.com\//.test(url)) return "";
	if (!/^https:\/\/pbs\.twimg\.com\/profile_images\//.test(url)) return url;
	return url.replace(/(_(normal|bigger|mini|200x200|400x400))?(\.\w+)$/, "_200x200$3");
}

/** A handle's first letter, as in the pictures' places in the sidebar. */
export const initialOf = (handle: string) => (handle.replace(/^@/, "")[0] ?? "?").toUpperCase();

/** A handle's first letter as a picture, in white on tint, or on a grey of the text's colour. */
export function letterPicture(handle: string, tint?: string): string {
	const letter = initialOf(handle).replace(/[<>&]/g, "?");
	const ground = tint ? `fill="${tint}"` : `fill="currentColor" fill-opacity="0.38"`;
	return `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><rect width="24" height="24" ${ground}/><text x="12" y="15.6" text-anchor="middle" font-family="Geist, sans-serif" font-size="10" font-weight="600" fill="#fff">${letter}</text></svg>`)}`;
}
