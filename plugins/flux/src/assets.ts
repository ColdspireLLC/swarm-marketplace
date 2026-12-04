// Flux's uploads (backend/internal/server/assets.go), images and videos:
// what it accepts, and how its documents refer to them. Shared by the
// plugin's server, which uploads and fetches them with the API token, and
// its app, which shows them.

/** The image types Flux accepts, as its editors' file pickers list them. */
export const IMAGE_TYPES = [
  "image/png",
  "image/jpeg",
  "image/gif",
  "image/webp",
] as const;

/** An image in an issue or a comment: a screenshot of a large screen fits. */
export const MAX_IMAGE_BYTES = 10 * 1024 * 1024;

/** The video types Flux accepts in an issue or a comment. */
export const VIDEO_TYPES = ["video/mp4", "video/quicktime", "video/webm"] as const;

/**
 * A video: Flux's 32 MiB, less the form around it, since Swarm sends a
 * request's body whole, 32 MiB at most.
 */
export const MAX_VIDEO_BYTES = 32 * 1024 * 1024 - 16 * 1024;

/** Flux's own error wording for the limits. */
export const IMAGE_TOO_LARGE = "Images must be 10 MB or smaller";
export const VIDEO_TOO_LARGE = "Videos must be 32 MB or smaller";
export const IMAGE_WRONG_TYPE = "Upload a PNG, JPEG, GIF, or WebP image";
export const MEDIA_WRONG_TYPE = "Upload a PNG, JPEG, GIF, or WebP image, or an MP4, MOV, or WebM video";

/** Where an image is used; Flux's issue editors upload as `issue_image`. */
export const IMAGE_ENTITY_TYPES = ["issue_image", "comment_image"] as const;
export type ImageEntityType = (typeof IMAGE_ENTITY_TYPES)[number];

export const ASSET_ID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Flux's placeholder for an image a Flux client is still uploading
 * (`flux-local:<id>`, app/src/lib/local/uploads.ts). Only that client can
 * show it; Flux swaps in the uploaded URL once it lands.
 */
export const LOCAL_ASSET_PREFIX = "flux-local:";

export function isImageType(type: string): boolean {
  return (IMAGE_TYPES as readonly string[]).includes(type);
}

/**
 * The extensions a video's URL ends with (`/assets/<id>.mp4`): Markdown
 * writes an image and a video alike, `![name](url)`, and the extension says
 * which one is.
 */
const VIDEO_URL = /\.(mp4|mov|webm)$/i;

/** Whether a URL is a video's, by its path's extension: Flux's uploads and the web's alike. */
export function isVideoUrl(url: string): boolean {
  return VIDEO_URL.test(url.trim().split(/[?#]/)[0]!);
}

/**
 * What a file is, by its first bytes as Flux tells them (kindFor), not by
 * its name: an image or a video it takes, with the extension its name
 * gets; null for anything else.
 */
export function sniffMedia(bytes: Uint8Array): { type: string; extension: string; video: boolean } | null {
  const starts = (text: string, at = 0) => bytes.length >= at + text.length && [...text].every((ch, i) => bytes[at + i] === ch.charCodeAt(0));
  if (starts("\x89PNG\r\n\x1a\n")) return { type: "image/png", extension: "png", video: false };
  if (starts("\xff\xd8\xff")) return { type: "image/jpeg", extension: "jpg", video: false };
  if (starts("GIF87a") || starts("GIF89a")) return { type: "image/gif", extension: "gif", video: false };
  if (bytes.length > 12 && starts("RIFF") && starts("WEBP", 8)) return { type: "image/webp", extension: "webp", video: false };
  if (bytes.length >= 12 && starts("ftyp", 4)) {
    // An ISO media file, by its brand: the same box starts HEIC, AVIF and M4A.
    const brand = String.fromCharCode(...bytes.subarray(8, 12));
    if (brand === "qt  ") return { type: "video/quicktime", extension: "mov", video: true };
    if (/^(iso|mp4|avc|M4V|3gp|3g2)/.test(brand) || ["dash", "mmp4", "MSNV", "f4v "].includes(brand)) return { type: "video/mp4", extension: "mp4", video: true };
    return null;
  }
  // EBML whose DocType, in its first bytes, says WebM, not Matroska.
  if (starts("\x1a\x45\xdf\xa3") && String.fromCharCode(...bytes.subarray(0, 64)).includes("webm")) return { type: "video/webm", extension: "webm", video: true };
  return null;
}

/**
 * The asset id when `src` is one of Flux's uploads: `/assets/<id>` as Flux
 * stores it (a video's with its extension), or that path on the Flux origin
 * (how Markdown spells it).
 */
export function fluxAssetId(
  src: string,
  baseUrl: string | null,
): string | null {
  let path = src.trim();
  if (path.startsWith("/") && !path.startsWith("//")) {
    path = path.split(/[?#]/)[0]!;
  } else {
    if (!baseUrl) return null;
    try {
      const url = new URL(path);
      if (url.origin !== new URL(baseUrl).origin) return null;
      path = url.pathname;
    } catch {
      return null;
    }
  }
  const match = /^\/assets\/([^/]+)$/.exec(path);
  const id = match?.[1]?.replace(VIDEO_URL, "");
  return id && ASSET_ID_PATTERN.test(id) ? id.toLowerCase() : null;
}
