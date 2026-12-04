// Pictures and videos an agent puts in an issue from its shell. In the
// Markdown `swarm flux` takes (a description, a comment), an image whose
// address is a file's path, not a URL, is that file where the command ran:
// a screenshot, a recording. It's uploaded to Flux, and its URL there takes
// the path's place, as a picture pasted into Flux's editor: the same way an
// agent shows a file in its reply in Swarm. Swarm reads the file for the
// command, wherever it is, since the command line named it, and sends it
// to Flux itself (io.sendFile): the plugin never holds it.
import type { CommandIO, FileRequest, FileSent } from "swarm";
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

/** The files the command line names, as the command's io has them: one's size, its first bytes, and it sent. */
export type Files = Pick<CommandIO, "statFile" | "readFile" | "sendFile">;

/** Sends a file to Flux, which Swarm does itself: the request is where it goes. */
export type Send = (request: FileRequest) => Promise<FileSent>;

/**
 * The file an image's address names, as the command line wrote it; null
 * for a URL, which stays as it is: one with a scheme (https:, data:,
 * flux-local:), one of Flux's own uploads (/assets/<id>), a fragment or a
 * query.
 */
export function localPath(address: string): string | null {
	const path = (address.startsWith("<") && address.endsWith(">") ? address.slice(1, -1) : address).trim();
	if (!path || path.startsWith("#") || path.startsWith("?") || path.startsWith("//")) return null;
	// A scheme of two letters or more: one letter is a Windows drive's.
	if (/^[a-zA-Z][a-zA-Z0-9+.-]+:/.test(path)) return null;
	if (fluxAssetId(path, null)) return null;
	return path;
}

const baseName = (path: string) => path.split(/[\\/]/).pop() ?? "";
const megabytes = (bytes: number) => `${(bytes / (1 << 20)).toFixed(1)} MB`;

/**
 * Markdown with the files its images name by path uploaded (once each),
 * and Flux's URLs in their place; images in code stay as written. Each
 * file is told by its first bytes, and Swarm sends it to Flux itself, so
 * a video of any size Flux takes goes without the plugin holding it.
 * Nothing is uploaded when a file isn't there, can't be read, or isn't a
 * picture or video Flux takes: that's a MediaError, and the Markdown
 * isn't sent.
 */
export async function liftLocalMedia(markdown: string, files: Files, upload: (send: Send, type: string, name: string) => Promise<string>): Promise<{ markdown: string; uploaded: Uploaded[] }> {
	if (!markdown.includes("![")) return { markdown, uploaded: [] };
	// Look at them all before any goes up, so a wrong path uploads nothing.
	const found = new Map<string, { type: string; name: string; video: boolean; bytes: number }>();
	const parts = markdown.split(CODE);
	for (let i = 0; i < parts.length; i += 2) {
		for (const match of parts[i]!.matchAll(IMAGE)) {
			const path = localPath(match[2]!);
			if (!path || found.has(path)) continue;
			let size: number, head: Uint8Array | null;
			try {
				const stat = await files.statFile(path);
				if (!stat) throw new MediaError(`no file at ${path}`, "In Markdown for Flux, an image whose address isn't a URL is a file to upload: give its path, absolute or from the folder the command runs in (one with spaces in angle brackets: ![name](<my shot.png>)).");
				size = stat.size;
				head = await files.readFile(path, { length: 64 });
			} catch (e) {
				if (e instanceof MediaError) throw e;
				throw new MediaError(`can't read ${path}: ${e instanceof Error ? e.message : String(e)}`);
			}
			const kind = head ? sniffMedia(head) : null;
			if (!kind) throw new MediaError(`${path} isn't a picture or video Flux takes`, `${MEDIA_WRONG_TYPE}.`);
			if (!kind.video && size > MAX_IMAGE_BYTES) throw new MediaError(`${path} is ${megabytes(size)}`, `${IMAGE_TOO_LARGE}: scale the picture down, or save it as a JPEG.`);
			if (kind.video && size > MAX_VIDEO_BYTES) throw new MediaError(`${path} is ${megabytes(size)}`, `${VIDEO_TOO_LARGE}: trim the recording, or record it smaller.`);
			// Named by what it is, whatever the file was called.
			const stem = baseName(path).replace(/\.[^.]*$/, "") || (kind.video ? "video" : "image");
			found.set(path, { type: kind.type, name: `${stem}.${kind.extension}`, video: kind.video, bytes: size });
		}
	}
	if (found.size === 0) return { markdown, uploaded: [] };
	const urls = new Map<string, string>();
	const uploaded: Uploaded[] = [];
	for (const [path, file] of found) {
		urls.set(path, await upload((request) => files.sendFile(path, request), file.type, file.name));
		uploaded.push({ path, video: file.video, bytes: file.bytes });
	}
	for (let i = 0; i < parts.length; i += 2) {
		parts[i] = parts[i]!.replace(IMAGE, (whole, alt: string, address: string, title: string) => {
			const path = localPath(address);
			const file = path ? found.get(path) : undefined;
			if (!path || !file) return whole;
			// A video is named by its description in Flux: its file's name, when it has none.
			const name = alt || (file.video ? file.name.replace(/\.[^.]*$/, "") : "");
			return `![${name}](${urls.get(path)}${title})`;
		});
	}
	return { markdown: parts.join(""), uploaded };
}

/** What went up, for the command's answer: "Uploaded 1 picture and 1 video (5.2 MB)." */
export function uploadedLine(uploaded: readonly Uploaded[]): string[] {
	if (uploaded.length === 0) return [];
	const count = (n: number, noun: string) => (n > 0 ? [`${n} ${noun}${n === 1 ? "" : "s"}`] : []);
	const videos = uploaded.filter((u) => u.video).length;
	const what = [...count(uploaded.length - videos, "picture"), ...count(videos, "video")].join(" and ");
	return [`Uploaded ${what} (${megabytes(uploaded.reduce((sum, u) => sum + u.bytes, 0))}).`];
}
