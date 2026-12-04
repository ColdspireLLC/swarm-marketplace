// The issue_images agent tool (bb's flux_issue_images). Flux serves an
// issue's images and videos only to its members, so the links in `swarm
// flux show` are no use to an agent; that writes them [Image N] and
// [Video N], and this shows the images, and saves a video to a file.
import { call, type ToolContent, type ToolContext, type ToolResult } from "swarm";
import { MEDIA_TIMEOUT_MS, describe } from "./client";
import { imageIds, issueImageIds, issueVideoIds, memberName, videoIds } from "./prompt";
import type { Flux } from "./service";

/** Images per call: each is up to Flux's 2 MB. */
export const IMAGES_PER_CALL = 5;

const failure = (text: string): ToolResult => ({ content: [{ type: "text", text }], isError: true });

/** Videos per call. */
export const VIDEOS_PER_CALL = 2;
/** The largest video saved to a file with a thread: it's read whole, through the plugin. */
const MAX_SAVED_VIDEO = 48 << 20;

export async function issueImages(flux: Flux, params: { issue: string; images?: number[]; videos?: number[] }, ctx?: ToolContext): Promise<ToolResult> {
	await flux.whenReady();
	const issue = flux.findIssue(params.issue);
	if (!issue) return failure(`No Flux issue matches "${params.issue}". Use a key like ABC-12; \`swarm flux list\` shows them.`);
	const detail = flux.detail(issue.id);
	const key = detail.issue.key;
	if (params.videos?.length) return issueVideos(flux, detail, params.videos, ctx?.thread ?? "");
	const ids = issueImageIds(detail, flux.baseUrl);
	if (ids.length === 0) {
		const videos = issueVideoIds(detail, flux.baseUrl).length;
		return videos ? `${key} has no images. It has ${videos === 1 ? "a video, [Video 1]" : `${videos} videos`}: ask for one with videos: [1].` : `${key} has no images.`;
	}
	const wanted = params.images ?? ids.slice(0, IMAGES_PER_CALL).map((_, i) => i + 1);
	const missing = wanted.filter((n) => n > ids.length);
	if (missing.length > 0) {
		return failure(`${key} has ${ids.length === 1 ? "only [Image 1]" : `[Image 1] to [Image ${ids.length}]`}; there's no ${missing.map((n) => `[Image ${n}]`).join(", ")}.`);
	}
	const lookup = { members: flux.memberList(), labels: [], projects: [], baseUrl: flux.baseUrl };
	const place = (id: string): string => {
		if (imageIds(detail.descriptionMarkdown, flux.baseUrl).includes(id)) return "in the description";
		const c = detail.comments.find((each) => imageIds(each.markdown, flux.baseUrl).includes(id));
		return c ? `in a comment by ${memberName(lookup, c.authorId)}, ${c.createdAt.slice(0, 16).replace("T", " ")}` : "";
	};
	const content: ToolContent[] = [];
	for (const n of wanted.slice(0, IMAGES_PER_CALL)) {
		const id = ids[n - 1]!;
		try {
			const asset = await flux.requireClient().asset(id);
			content.push({ type: "text", text: `[Image ${n}] ${place(id)}`.trim() }, { type: "image", data: base64(new Uint8Array(asset.bytes)), mimeType: asset.contentType });
		} catch (e) {
			content.push({ type: "text", text: `[Image ${n}] couldn't be loaded: ${describe(e)}` });
		}
	}
	const rest = ids.length - Math.max(...wanted);
	if (!params.images && rest > 0) content.push({ type: "text", text: `${key} has ${ids.length} images; ask for the others with images: [${IMAGES_PER_CALL + 1}, …] (up to ${IMAGES_PER_CALL} at a time).` });
	return { content };
}

/**
 * Saves an issue's videos, by their N in [Video N], with the thread: a
 * model can't watch one, but its agent can take frames from the file, or
 * show it in its reply. Swarm keeps the file until the turn ends, or with
 * the reply that shows it.
 */
async function issueVideos(flux: Flux, detail: ReturnType<Flux["detail"]>, wanted: number[], thread: string): Promise<ToolResult> {
	const key = detail.issue.key;
	const ids = issueVideoIds(detail, flux.baseUrl);
	if (ids.length === 0) return `${key} has no videos.`;
	const missing = wanted.filter((n) => n > ids.length);
	if (missing.length > 0) {
		return failure(`${key} has ${ids.length === 1 ? "only [Video 1]" : `[Video 1] to [Video ${ids.length}]`}; there's no ${missing.map((n) => `[Video ${n}]`).join(", ")}.`);
	}
	if (!thread) return failure("A video is saved with the thread that asks for it, and this call names none.");
	const lookup = { members: flux.memberList(), labels: [], projects: [], baseUrl: flux.baseUrl };
	const place = (id: string): string => {
		if (videoIds(detail.descriptionMarkdown, flux.baseUrl).includes(id)) return "in the description";
		const c = detail.comments.find((each) => videoIds(each.markdown, flux.baseUrl).includes(id));
		return c ? `in a comment by ${memberName(lookup, c.authorId)}, ${c.createdAt.slice(0, 16).replace("T", " ")}` : "";
	};
	const lines: string[] = [];
	for (const n of wanted.slice(0, VIDEOS_PER_CALL)) {
		const id = ids[n - 1]!;
		try {
			// Swarm keeps a video of 64 MB at most with a thread, and it comes through here whole.
			const size = await flux.requireClient().assetSize(id);
			if (size !== null && size > MAX_SAVED_VIDEO) {
				lines.push(`[Video ${n}] ${place(id)}: ${(size / (1 << 20)).toFixed(0)} MB, more than can be saved with this thread (${MAX_SAVED_VIDEO >> 20} MB). Ask the user to watch it in Flux: ${detail.url}`);
				continue;
			}
			const asset = await flux.requireClient().asset(id, undefined, MEDIA_TIMEOUT_MS);
			const bytes = new Uint8Array(asset.bytes);
			const path = await call("KeepMedia", { thread, file: base64(bytes) });
			lines.push(`[Video ${n}] ${place(id)}: saved as ${path} (${asset.contentType.split(";")[0]}, ${(bytes.length / (1 << 20)).toFixed(1)} MB).`);
		} catch (e) {
			lines.push(`[Video ${n}] couldn't be saved: ${describe(e)}`);
		}
	}
	if (wanted.length > VIDEOS_PER_CALL) lines.push(`Ask for the others in another call (up to ${VIDEOS_PER_CALL} at a time).`);
	lines.push("To look at one, take frames from its file (ffmpeg -i FILE -vf fps=1 frame-%03d.png) and read those. To show one to the user, put it in your reply as a Markdown image of its path. Swarm keeps a file until this turn ends, unless your reply shows it.");
	return lines.join("\n");
}

// The engine's own base64, ES2026's.
function base64(bytes: Uint8Array): string {
	return bytes.toBase64();
}
