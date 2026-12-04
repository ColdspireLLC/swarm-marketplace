// Pictures the window can't load itself, read by the plugin and drawn
// from their bytes: Flux's uploads, which it shows its members only, with
// the API token, and avatars elsewhere on the web. Bytes are kept once
// and named in a recording by their hash, not carried in each.
import { ui, type UISource } from "swarm";
import { fluxAssetId, isVideoUrl } from "./assets";
import type { FluxClient } from "./client";
import { hub } from "./hub";

/** Where a Flux's uploads are read from: a connection, or a client of one that isn't kept yet. */
export interface PictureSource {
	readonly baseUrl: string;
	requireClient(): FluxClient;
}

// Tracked: a render that drew a picture still coming draws it once it's here.
const got = ui.store(new Map<string, Uint8Array | "loading" | "failed">());

/**
 * A picture's bytes, read once; null while they come, or when they can't.
 * Flux's uploads are read through from, the active Flux unless it's said:
 * each Flux's client reads its own workspace's.
 */
export function pictureBytes(src: string | null | undefined, from: PictureSource = hub.active): Uint8Array | null {
	if (!src) return null;
	// A video isn't read as a picture is: Swarm's host reads it as it plays (videoSource).
	if (isVideoUrl(src)) return null;
	const flux = from;
	const id = fluxAssetId(src, flux.baseUrl);
	const key = id ? `asset:${flux.baseUrl}#${id}` : src;
	const have = got.get(key);
	if (have instanceof Uint8Array) return have;
	if (have) return null;
	if (!id && !/^https?:\/\//i.test(src)) return null;
	let client: FluxClient | null = null;
	if (id) {
		try {
			client = flux.requireClient();
		} catch {
			// Not connected yet: read once it is.
			return null;
		}
	}
	got.set(key, "loading");
	const read = client
		? client.asset(id!).then((a) => new Uint8Array(a.bytes))
		: fetch(src).then(async (res) => {
				if (!res.ok) throw new Error(`HTTP ${res.status}`);
				return new Uint8Array(await res.arrayBuffer());
			});
	read.then(
		(bytes) => void got.set(key, bytes),
		() => void got.set(key, "failed"),
	);
	return null;
}

/** An image's src for Markdown: Flux's uploads as bytes once read, others as they are. The active Flux's. */
export function imageOf(src: string): string | Uint8Array | null {
	return imageIn(hub.active, src);
}

const imageOfs = new WeakMap<PictureSource, (src: string) => string | Uint8Array | null>();

/** imageOf for one Flux's uploads: an issue's, shown in a thread while another is active. */
export function imageFrom(from: PictureSource): (src: string) => string | Uint8Array | null {
	if (from === hub.active) return imageOf;
	let of = imageOfs.get(from);
	if (!of) {
		imageOfs.set(from, (of = (src) => imageIn(from, src)));
		sources.set(of, from);
	}
	return of;
}

const sources = new WeakMap<object, PictureSource>();

/** The Flux an imageOf reads uploads from: the active one's, unless it's imageFrom's of another. */
export function sourceOf(image: ((src: string) => string | Uint8Array | null) | undefined): PictureSource {
	return (image && sources.get(image)) || hub.active;
}

/**
 * A video as ui.video takes it: Flux's upload at its URL with the token,
 * which Swarm's host reads a piece at a time as it plays, so the plugin
 * never holds it; the web's by its address. null while from isn't
 * connected.
 */
export function videoSource(src: string, from: PictureSource = hub.active): string | UISource | null {
	const id = fluxAssetId(src, from.baseUrl);
	if (!id) return /^https?:\/\//i.test(src) ? src : null;
	try {
		const { authorization, "x-workspace-id": workspace } = from.requireClient().headers();
		const extension = /\.[a-z0-9]+$/i.exec(src.split(/[?#]/)[0]!)?.[0] ?? "";
		return { url: `${from.baseUrl}/assets/${id}${extension}`, headers: { authorization: authorization!, ...(workspace ? { "x-workspace-id": workspace } : {}) } };
	} catch {
		// Not connected yet: shown once it is.
		return null;
	}
}

function imageIn(from: PictureSource, src: string): string | Uint8Array | null {
	const id = fluxAssetId(src, from.baseUrl);
	if (!id) return src;
	const bytes = pictureBytes(src, from);
	if (bytes) return bytes;
	return got.get(`asset:${from.baseUrl}#${id}`) === "failed" ? src : null;
}
