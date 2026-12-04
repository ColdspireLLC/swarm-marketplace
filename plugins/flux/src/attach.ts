// Pictures and videos an agent puts in an issue from its shell. In the
// Markdown `swarm flux` takes (a description, a comment), an image whose
// address is a file's path, not a URL, is that file on Swarm's computer:
// a screenshot, a recording. It's uploaded to Flux, and its URL there takes
// the path's place, as a picture pasted into Flux's editor: the same way an
// agent shows a file in its reply in Swarm.
import { fs } from "swarm";
import { IMAGE_TOO_LARGE, MAX_IMAGE_BYTES, MAX_VIDEO_BYTES, MEDIA_WRONG_TYPE, VIDEO_TOO_LARGE, fluxAssetId, sniffMedia } from "./assets";

/** `![alt](path "title")`, the path bare or in angle brackets (one with spaces). */
const IMAGE = /!\[((?:\\.|[^\\\]])*)\]\(\s*(<[^<>\n]+>|[^()\s<>]+)((?:\s+"[^"]*")?)\s*\)/g;
const CODE = /(```[\s\S]*?```|~~~[\s\S]*?~~~|`[^`\n]*`)/g;

/** A file that can't go to Flux, said as the command line says an error: what, and what to do. */
export class MediaError extends Error {
	constructor(message: string, readonly hint = "") {
		super(message);
	}
}

/** A file that went to Flux. */
export interface Uploaded {
	/** As the Markdown named it. */
	path: string;
	video: boolean;
	bytes: number;
}

const WHERE = "Flux reads files in the thread's project and worktree, in its temporary folder ($TMPDIR), and the pictures and videos Swarm kept for its replies: put the file in $TMPDIR and name it there.";

/**
 * The file an image's address names; null for a URL, which stays as it
 * is: one with a scheme (https:, data:, flux-local:), one of Flux's own
 * uploads (/assets/<id>), a fragment or a query.
 */
export function localPath(address: string, cwd: string): string | null {
	let path = address.startsWith("<") && address.endsWith(">") ? address.slice(1, -1) : address;
	path = path.trim();
	if (!path || path.startsWith("#") || path.startsWith("?") || path.startsWith("//")) return null;
	if (/^file:\/\//i.test(path)) {
		try {
			path = decodeURIComponent(new URL(path).pathname);
		} catch {
			return null;
		}
		// file:///C:/shots/a.png names C:/shots/a.png.
		if (/^\/[a-zA-Z]:[\\/]/.test(path)) path = path.slice(1);
	} else if (/^[a-zA-Z][a-zA-Z0-9+.-]+:/.test(path)) {
		// A scheme of two letters or more: one letter is a Windows drive's.
		return null;
	}
	if (fluxAssetId(path, null)) return null;
	if (path === "~" || path.startsWith("~/") || path.startsWith("~\\")) return path;
	if (path.startsWith("/") || /^[a-zA-Z]:[\\/]/.test(path) || path.startsWith("\\\\")) return path;
	return join(cwd, path);
}

/** A path under a folder, as that folder's own separators write it, without its . and .. parts. */
function join(dir: string, rel: string): string {
	const windows = /^[a-zA-Z]:[\\/]/.test(dir) || dir.startsWith("\\\\");
	const sep = windows ? "\\" : "/";
	const parts = dir.split(windows ? /[\\/]/ : "/");
	for (const part of rel.split(windows ? /[\\/]/ : "/")) {
		if (part === "" || part === ".") continue;
		if (part === "..") {
			if (parts.length > 1) parts.pop();
		} else parts.push(part);
	}
	return parts.join(sep) || sep;
}

const baseName = (path: string) => path.split(/[\\/]/).pop() ?? "";
const megabytes = (bytes: number) => `${(bytes / (1 << 20)).toFixed(1)} MB`;

/**
 * Markdown with the files its images name by path uploaded (once each),
 * and Flux's URLs in their place; images in code stay as written. Nothing
 * is uploaded when a file isn't there, can't be read, or isn't a picture or
 * video Flux takes: that's a MediaError, and the Markdown isn't sent.
 */
export async function liftLocalMedia(markdown: string, cwd: string, upload: (bytes: Uint8Array, type: string, name: string) => Promise<string>): Promise<{ markdown: string; uploaded: Uploaded[] }> {
	if (!markdown.includes("![")) return { markdown, uploaded: [] };
	// Read them all before any goes up, so a wrong path uploads nothing.
	const files = new Map<string, { address: string; bytes: Uint8Array; type: string; name: string; video: boolean }>();
	const parts = markdown.split(CODE);
	for (let i = 0; i < parts.length; i += 2) {
		for (const match of parts[i]!.matchAll(IMAGE)) {
			const address = match[2]!;
			let path = localPath(address, cwd);
			if (!path || files.has(path)) continue;
			let stat = await statOf(path, address);
			if (!stat && path.includes("%")) {
				// Written as a URL writes a path: its spaces as %20.
				try {
					const decoded = decodeURIComponent(path);
					if ((stat = await statOf(decoded, address))) {
						if (files.has(decoded)) continue;
						path = decoded;
					}
				} catch {
					// Not percent-encoded: a name with a % in it.
				}
			}
			const shown = address.replace(/^<|>$/g, "");
			if (!stat) throw new MediaError(`no file at ${shown}`, "In Markdown for Flux, an image whose address isn't a URL is a file to upload: give its path, absolute or from the folder the command runs in.");
			if (stat.dir) throw new MediaError(`${shown} is a folder`, "Name the picture or video itself.");
			if (stat.size > MAX_VIDEO_BYTES) throw new MediaError(`${shown} is ${megabytes(stat.size)}`, `${IMAGE_TOO_LARGE.replace("must be", "in Flux are")}, videos 32 MB: trim the recording, or record it smaller.`);
			let bytes: Uint8Array;
			try {
				bytes = await fs.readBytes(path);
			} catch (e) {
				throw new MediaError(`can't read ${shown}: ${e instanceof Error ? e.message : String(e)}`, WHERE);
			}
			const kind = sniffMedia(bytes);
			if (!kind) throw new MediaError(`${shown} isn't a picture or video Flux takes`, `${MEDIA_WRONG_TYPE}.`);
			if (!kind.video && bytes.length > MAX_IMAGE_BYTES) throw new MediaError(`${shown} is ${megabytes(bytes.length)}`, `${IMAGE_TOO_LARGE}: scale the picture down, or save it as a JPEG.`);
			if (kind.video && bytes.length > MAX_VIDEO_BYTES) throw new MediaError(`${shown} is ${megabytes(bytes.length)}`, `${VIDEO_TOO_LARGE}.`);
			// Named by what it is, whatever the file was called.
			const stem = baseName(path).replace(/\.[^.]*$/, "") || (kind.video ? "video" : "image");
			files.set(path, { address, bytes, type: kind.type, name: `${stem}.${kind.extension}`, video: kind.video });
		}
	}
	if (files.size === 0) return { markdown, uploaded: [] };
	const urls = new Map<string, string>();
	const uploaded: Uploaded[] = [];
	for (const [path, file] of files) {
		urls.set(path, await upload(file.bytes, file.type, file.name));
		uploaded.push({ path: file.address.replace(/^<|>$/g, ""), video: file.video, bytes: file.bytes.length });
	}
	const byAddress = new Map<string, { url: string; name: string; video: boolean }>();
	for (const [path, file] of files) byAddress.set(file.address, { url: urls.get(path)!, name: file.name, video: file.video });
	for (let i = 0; i < parts.length; i += 2) {
		parts[i] = parts[i]!.replace(IMAGE, (whole, alt: string, address: string, title: string) => {
			let to = byAddress.get(address);
			if (!to) {
				// The same file by another spelling (./a.png and a.png).
				const path = localPath(address, cwd);
				const same = path ? [...files].find(([p]) => p === path || safeDecode(path) === p) : undefined;
				if (same) to = { url: urls.get(same[0])!, name: same[1].name, video: same[1].video };
			}
			if (!to) return whole;
			// A video is named by its description in Flux: its file's name, when it has none.
			const name = alt || (to.video ? to.name.replace(/\.[^.]*$/, "") : "");
			return `![${name}](${to.url}${title})`;
		});
	}
	return { markdown: parts.join(""), uploaded };
}

function safeDecode(path: string): string {
	try {
		return decodeURIComponent(path);
	} catch {
		return path;
	}
}

/** A file's facts; null when nothing's there. What Flux may not read is a MediaError. */
async function statOf(path: string, address: string) {
	try {
		return await fs.stat(path);
	} catch (e) {
		throw new MediaError(`can't read ${address.replace(/^<|>$/g, "")}: ${e instanceof Error ? e.message : String(e)}`, WHERE);
	}
}

/** What went up, for the command's answer: "Uploaded 1 picture and 1 video (5.2 MB)." */
export function uploadedLine(uploaded: readonly Uploaded[]): string[] {
	if (uploaded.length === 0) return [];
	const count = (n: number, noun: string) => (n > 0 ? [`${n} ${noun}${n === 1 ? "" : "s"}`] : []);
	const videos = uploaded.filter((u) => u.video).length;
	const what = [...count(uploaded.length - videos, "picture"), ...count(videos, "video")].join(" and ");
	return [`Uploaded ${what} (${megabytes(uploaded.reduce((sum, u) => sum + u.bytes, 0))}).`];
}
