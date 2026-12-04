// Pictures and videos an agent puts in an issue from its shell. In the
// Markdown `swarm flux` takes (a description, a comment), an image whose
// address is a file's path, not a URL, is that file where the command ran:
// a screenshot, a recording. It's uploaded to Flux, and its URL there takes
// the path's place, as a picture pasted into Flux's editor: the same way an
// agent shows a file in its reply in Swarm. Swarm reads the file for the
// command (io.readFile), wherever it is, since the command line named it.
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

/** Reads a file the command line names, as the command's io does: null for none there. */
export type ReadFile = (path: string) => Promise<Uint8Array | null>;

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
 * and Flux's URLs in their place; images in code stay as written. Nothing
 * is uploaded when a file isn't there, can't be read, or isn't a picture or
 * video Flux takes: that's a MediaError, and the Markdown isn't sent.
 */
export async function liftLocalMedia(markdown: string, read: ReadFile, upload: (bytes: Uint8Array, type: string, name: string) => Promise<string>): Promise<{ markdown: string; uploaded: Uploaded[] }> {
	if (!markdown.includes("![")) return { markdown, uploaded: [] };
	// Read them all before any goes up, so a wrong path uploads nothing.
	const files = new Map<string, { bytes: Uint8Array; type: string; name: string; video: boolean }>();
	const parts = markdown.split(CODE);
	for (let i = 0; i < parts.length; i += 2) {
		for (const match of parts[i]!.matchAll(IMAGE)) {
			const path = localPath(match[2]!);
			if (!path || files.has(path)) continue;
			let bytes: Uint8Array | null;
			try {
				bytes = await read(path);
			} catch (e) {
				throw new MediaError(`can't read ${path}: ${e instanceof Error ? e.message : String(e)}`);
			}
			if (!bytes) throw new MediaError(`no file at ${path}`, "In Markdown for Flux, an image whose address isn't a URL is a file to upload: give its path, absolute or from the folder the command runs in (one with spaces in angle brackets: ![name](<my shot.png>)).");
			const kind = sniffMedia(bytes);
			if (!kind) throw new MediaError(`${path} isn't a picture or video Flux takes`, `${MEDIA_WRONG_TYPE}.`);
			if (!kind.video && bytes.length > MAX_IMAGE_BYTES) throw new MediaError(`${path} is ${megabytes(bytes.length)}`, `${IMAGE_TOO_LARGE}: scale the picture down, or save it as a JPEG.`);
			if (kind.video && bytes.length > MAX_VIDEO_BYTES) throw new MediaError(`${path} is ${megabytes(bytes.length)}`, `${VIDEO_TOO_LARGE}: trim the recording, or record it smaller.`);
			// Named by what it is, whatever the file was called.
			const stem = baseName(path).replace(/\.[^.]*$/, "") || (kind.video ? "video" : "image");
			files.set(path, { bytes, type: kind.type, name: `${stem}.${kind.extension}`, video: kind.video });
		}
	}
	if (files.size === 0) return { markdown, uploaded: [] };
	const urls = new Map<string, string>();
	const uploaded: Uploaded[] = [];
	for (const [path, file] of files) {
		urls.set(path, await upload(file.bytes, file.type, file.name));
		uploaded.push({ path, video: file.video, bytes: file.bytes.length });
	}
	for (let i = 0; i < parts.length; i += 2) {
		parts[i] = parts[i]!.replace(IMAGE, (whole, alt: string, address: string, title: string) => {
			const path = localPath(address);
			const file = path ? files.get(path) : undefined;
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
