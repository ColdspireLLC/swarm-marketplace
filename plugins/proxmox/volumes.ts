// What a storage holds, beside its backups (pve.ts has those): ISO
// images, container templates and disk images, each disk's guest and
// whether anything still uses it; a file downloaded to it from a URL, or a
// template from Proxmox's catalog; and a volume deleted.
//
// Proxmox deletes any volume it's asked to, a disk a guest runs on too:
// its own page only keeps the button from it. So here a disk image is
// deleted only once nothing refers to it: no guest's configuration, nor a
// snapshot of one, nor a guest this token can't see.
import * as api from "./pve";
import type { Conn, Guest, Resource } from "./pve";

const enc = encodeURIComponent;
const req = api.req;

/** A volume, as its storage's content lists it. */
export interface Content {
	volid: string;
	/** iso, vztmpl, images (a VM's disk), rootdir (a container's), backup, snippets, import. */
	content: string;
	size?: number;
	format?: string;
	ctime?: number;
	vmid?: number | string;
	notes?: string;
	protected?: number;
}

/** The kinds a storage's content is shown by, in their order; a container's disk is a disk image. */
export type Kind = "iso" | "vztmpl" | "images" | "backup" | "other";
export const KINDS: Kind[] = ["iso", "vztmpl", "images", "backup", "other"];
export const kindOf = (v: Content): Kind => (v.content === "rootdir" ? "images" : (KINDS as string[]).includes(v.content) ? (v.content as Kind) : "other");
export const kindWords: Record<Kind, string> = { iso: "ISO images", vztmpl: "Container templates", images: "Disk images", backup: "Backups", other: "Other files" };

export const contents = (c: Conn, node: string, storage: string) => req<Content[]>(c, "GET", `/nodes/${enc(node)}/storage/${enc(storage)}/content`);


/** The vmid a volume belongs to: as its storage says, else as its name does (vm-100-disk-0, subvol-101-disk-0, base-9000-disk-0). */
export function ownerOf(v: Content): number | undefined {
	if (v.vmid !== undefined && v.vmid !== "" && !isNaN(Number(v.vmid))) return Number(v.vmid);
	const m = /(?:^|[/:])(?:vm|base|subvol|basevol)-(\d+)-/.exec(v.volid);
	return m ? Number(m[1]) : undefined;
}

/** A volume as a configuration refers to it, to compare: its storage and its file's own name (a linked clone's has its base before it). */
const refOf = (volid: string) => {
	const at = volid.indexOf(":");
	if (at < 0) return volid;
	return `${volid.slice(0, at)}:${volid.slice(at + 1).split("/").pop()}`;
};

/** The keys of a configuration that hold a volume: a VM's disks, its EFI and TPM state, its memory saved (a snapshot's, or hibernated), a container's root and mount points, and those left unused. */
const VOLUME_KEY = /^(ide|sata|scsi|virtio|efidisk|tpmstate|mp|unused)\d+$|^(rootfs|vmstate)$/;

/** A configuration: each key's value, or its values (as it is, and as its pending changes have it). */
type Config = Record<string, string | number | string[]>;

/** The key of a configuration that has the volume, or none. */
export function keyOf(cfg: Config, volid: string): string | undefined {
	const want = refOf(volid);
	for (const [k, v] of Object.entries(cfg)) if (VOLUME_KEY.test(k) && (Array.isArray(v) ? v : [v]).some((x) => refOf(String(x).split(",")[0]!) === want)) return k;
	return undefined;
}

/**
 * What uses a disk image: a guest, as one of its disks (used); a guest,
 * only as a disk it no longer has attached (unused), or only in a
 * snapshot; a guest this token can't see, which has its vmid (hidden);
 * no guest at all (none); or a guest of its vmid with nothing of it
 * referring to it (loose).
 */
export type Use =
	| { kind: "used"; g: Guest; key: string }
	| { kind: "unused"; g: Guest; key: string }
	| { kind: "snapshot"; g: Guest; snap: string }
	| { kind: "hidden"; vmid?: number }
	| { kind: "none"; vmid?: number }
	| { kind: "loose"; g: Guest }
	| { kind: "unknown"; why: string };

/** Whether nothing uses it, so it may be deleted: a disk left unused, of no guest, or that its guest doesn't refer to. */
export const orphaned = (u: Use | undefined) => !!u && (u.kind === "unused" || u.kind === "none" || u.kind === "loose");

/** What it is, in words: whose, and how it's used. */
export function useWords(u: Use | undefined): string {
	if (!u) return "";
	if (u.kind === "used") return `${api.guestName(u.g)} (${u.g.vmid}), ${u.key}`;
	if (u.kind === "unused") return `${api.guestName(u.g)} (${u.g.vmid}), unused`;
	if (u.kind === "snapshot") return `${api.guestName(u.g)} (${u.g.vmid}), in snapshot ${u.snap}`;
	if (u.kind === "hidden") return u.vmid ? `Guest ${u.vmid}, which this token can't see` : "A guest this token can't see";
	if (u.kind === "loose") return `${api.guestName(u.g)}'s vmid (${u.g.vmid}), not in its configuration`;
	if (u.kind === "unknown") return u.why;
	return u.vmid ? `No guest is ${u.vmid}` : "No guest's";
}

const guestPath = (g: Guest) => `/nodes/${enc(g.node)}/${g.type}/${g.vmid}`;

/**
 * A guest's configuration as it is and as it will be: a disk detached
 * while it runs is still its own until it's restarted, and one attached
 * is already (Proxmox's pending changes).
 */
async function configOf(c: Conn, g: Guest): Promise<Config> {
	const rows = await req<{ key: string; value?: string | number; pending?: string | number }[]>(c, "GET", `${guestPath(g)}/pending`);
	const out: Config = {};
	for (const r of rows) out[r.key] = [r.value, r.pending].filter((x) => x !== undefined && x !== null).map(String);
	return out;
}

/** Runs fn on each item, so many at once at most: a cluster of a hundred guests isn't asked a hundred things at once. */
async function eachLimited<T, R>(items: T[], fn: (t: T) => Promise<R>, limit = 6): Promise<R[]> {
	const out: R[] = new Array(items.length);
	let next = 0;
	const worker = async () => {
		while (next < items.length) {
			const i = next++;
			out[i] = await fn(items[i]!);
		}
	};
	await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
	return out;
}

/** Whether a guest Proxmox has, though this token can't see it, has the vmid: /cluster/nextid says it's taken. */
async function taken(c: Conn, vmid: number): Promise<boolean> {
	try {
		await req<string>(c, "GET", `/cluster/nextid?vmid=${vmid}`);
		return false;
	} catch {
		// Taken, or Proxmox wouldn't say: either way, not a disk to call no one's.
		return true;
	}
}

/** The snapshot of a guest that has the volume, if one does. */
async function snapshotWith(c: Conn, g: Guest, volid: string): Promise<string | undefined> {
	const snaps = (await req<{ name: string }[]>(c, "GET", `${guestPath(g)}/snapshot`)).filter((s) => s.name !== "current");
	for (const s of snaps) {
		if (keyOf(await req<Config>(c, "GET", `${guestPath(g)}/snapshot/${enc(s.name)}/config`), volid)) return s.name;
	}
	return undefined;
}

/**
 * What uses each disk image of a storage, by its volid: one read of the
 * configuration of each guest that owns one, and only where that doesn't
 * have it, its snapshots'. A guest whose configuration can't be read
 * counts as using its disks.
 */
export async function usesOf(c: Conn, volumes: Content[], list: Resource[]): Promise<Map<string, Use>> {
	const out = new Map<string, Use>();
	const byOwner = new Map<number | undefined, Content[]>();
	for (const v of volumes) {
		if (kindOf(v) !== "images") continue;
		const id = ownerOf(v);
		byOwner.set(id, [...(byOwner.get(id) ?? []), v]);
	}
	const guests = list.filter(api.isGuest);
	await eachLimited(
		[...byOwner],
		async ([vmid, vs]) => {
			if (vmid === undefined) {
				for (const v of vs) out.set(v.volid, { kind: "unknown", why: "Whose, its name doesn't say" });
				return;
			}
			const g = guests.find((x) => x.vmid === vmid);
			if (!g) {
				const hidden = await taken(c, vmid);
				for (const v of vs) out.set(v.volid, hidden ? { kind: "hidden", vmid } : { kind: "none", vmid });
				return;
			}
			let cfg: Config;
			try {
				cfg = await configOf(c, g);
			} catch {
				for (const v of vs) out.set(v.volid, { kind: "unknown", why: `${api.guestName(g)}'s (${vmid}), whose configuration couldn't be read` });
				return;
			}
			for (const v of vs) {
				const key = keyOf(cfg, v.volid);
				if (key) {
					out.set(v.volid, { kind: /^unused/.test(key) ? "unused" : "used", g, key });
					continue;
				}
				// Nothing of its own configuration: a snapshot of it may still have it.
				try {
					const snap = await snapshotWith(c, g, v.volid);
					out.set(v.volid, snap ? { kind: "snapshot", g, snap } : { kind: "loose", g });
				} catch {
					out.set(v.volid, { kind: "unknown", why: `${api.guestName(g)}'s (${vmid}), whose snapshots couldn't be read` });
				}
			}
		},
	);
	return out;
}

/** The VMs with an ISO in a CD drive, and the drive: the ISO can't go while one has it. */
export async function isoUsers(c: Conn, list: Resource[], volid: string): Promise<{ g: Guest; key: string }[]> {
	const vms = list.filter(api.isGuest).filter((g) => g.type === "qemu");
	const found = await eachLimited(vms, async (g) => {
		const key = keyOf(await configOf(c, g).catch(() => ({}) as Config), volid);
		return key ? { g, key } : undefined;
	});
	return found.filter((x): x is { g: Guest; key: string } => !!x);
}

/**
 * Deletes a volume no one uses: a disk its guest has left unused goes
 * with that line of its configuration (as Proxmox's own Remove of it
 * does), anything else from its storage. A task's UPID, or null where
 * it's done at once.
 */
export function deleteVolume(c: Conn, node: string, storage: string, volid: string, use?: Use) {
	if (use?.kind === "unused") return req<string | null>(c, "PUT", `${guestPath(use.g)}/config`, { delete: use.key });
	return req<string | null>(c, "DELETE", `/nodes/${enc(node)}/storage/${enc(storage)}/content/${enc(volid)}`);
}

// ---- Downloads ----

/** What the server of a URL says of its file, through the node: its name and size. */
export const urlMetadata = (c: Conn, node: string, url: string, verify = true) => req<{ filename?: string; size?: number; mimetype?: string }>(c, "GET", `/nodes/${enc(node)}/query-url-metadata?url=${enc(url)}${verify ? "" : "&verify-certificates=0"}`);

export const ALGORITHMS = ["sha256", "sha512", "sha1", "md5", "sha224", "sha384"] as const;
export type Algorithm = (typeof ALGORITHMS)[number];
const HEX_LENGTH: Record<Algorithm, number> = { md5: 32, sha1: 40, sha224: 56, sha256: 64, sha384: 96, sha512: 128 };

/** A checksum given as ALGORITHM:HEX (sha256:ab12…), or why it isn't one. */
export function parseChecksum(s: string): { algorithm: Algorithm; hex: string } | { error: string } {
	const m = /^([a-z0-9]+):([0-9a-f]+)$/i.exec(s.trim());
	if (!m) return { error: `${s} isn't a checksum: give it as sha256:HEX.` };
	return checksumOk(m[1]!.toLowerCase(), m[2]!);
}

/** Whether hex is a checksum of the algorithm: hex digits, as many as it makes. */
export function checksumOk(algorithm: string, hex: string): { algorithm: Algorithm; hex: string } | { error: string } {
	if (!(ALGORITHMS as readonly string[]).includes(algorithm)) return { error: `${algorithm} isn't one Proxmox checks: ${ALGORITHMS.join(", ")}.` };
	const a = algorithm as Algorithm;
	const h = hex.trim().toLowerCase();
	if (!/^[0-9a-f]+$/.test(h) || h.length !== HEX_LENGTH[a]) return { error: `A ${a} checksum is ${HEX_LENGTH[a]} hex digits.` };
	return { algorithm: a, hex: h };
}

/** Why a file can't be saved under that name as the kind, or "". */
export function filenameProblem(name: string, kind: "iso" | "vztmpl"): string {
	const n = name.trim();
	if (!n) return "Give it a name.";
	if (/[/\\]/.test(n) || n.startsWith(".")) return "A file's name, without a folder.";
	if (kind === "iso" && !/\.(iso|img)$/i.test(n)) return "An ISO image's name ends .iso or .img.";
	if (kind === "vztmpl" && !/\.(tar\.(gz|xz|zst|bz2)|tgz)$/i.test(n)) return "A template's name ends .tar.zst, .tar.xz or .tar.gz.";
	return "";
}

/** The kind a file's name says it is, if it says. */
export const kindOfName = (name: string): "iso" | "vztmpl" | undefined => (/\.(iso|img)$/i.test(name) ? "iso" : /\.(tar\.(gz|xz|zst|bz2)|tgz)$/i.test(name) ? "vztmpl" : undefined);

/** The name at a URL's end, to save it as where its server says none. */
export function nameOfUrl(url: string): string {
	try {
		return decodeURIComponent(new URL(url).pathname.split("/").pop() ?? "");
	} catch {
		return "";
	}
}

export const urlOk = (s: string) => /^(https?|ftp):\/\/[^\s/]+\S*$/i.test(s.trim());

/** Downloads a URL to a storage, as an ISO image or a container template: a task's UPID. */
export const downloadUrl = (c: Conn, node: string, storage: string, d: { url: string; kind: "iso" | "vztmpl"; filename: string; checksum?: { algorithm: Algorithm; hex: string }; verify: boolean }) =>
	req<string>(c, "POST", `/nodes/${enc(node)}/storage/${enc(storage)}/download-url`, {
		url: d.url.trim(),
		content: d.kind,
		filename: d.filename.trim(),
		checksum: d.checksum?.hex,
		"checksum-algorithm": d.checksum?.algorithm,
		"verify-certificates": d.verify ? undefined : 0,
	});

// ---- Proxmox's catalog of container templates ----

/** A template of Proxmox's catalog (its appliance index): a system's, or an app's from TurnKey. */
export interface Appliance {
	template: string;
	package: string;
	version: string;
	headline?: string;
	section?: string;
	os?: string;
	description?: string;
	infopage?: string;
}

export const appliances = (c: Conn, node: string) => req<Appliance[]>(c, "GET", `/nodes/${enc(node)}/aplinfo`);
/** Downloads a template of the catalog to a storage: a task's UPID. */
export const downloadAppliance = (c: Conn, node: string, storage: string, template: string) => req<string>(c, "POST", `/nodes/${enc(node)}/aplinfo`, { storage, template });

export const sectionWords = (s: string | undefined) => (s === "system" ? "Systems" : s === "turnkeylinux" ? "TurnKey apps" : s === "mail" ? "Mail" : s ? s.charAt(0).toUpperCase() + s.slice(1) : "Other");

/** Whether an appliance matches what's searched: its package, headline, template or section. */
export const applianceMatches = (a: Appliance, q: string) => !q.trim() || [a.package, a.headline ?? "", a.template, a.os ?? "", sectionWords(a.section)].some((s) => s.toLowerCase().includes(q.trim().toLowerCase()));

/** The catalog's templates, systems first, each by name. */
export const sortAppliances = (as: Appliance[]) => as.slice().sort((a, b) => (a.section === "system" ? 0 : 1) - (b.section === "system" ? 0 : 1) || (a.section ?? "").localeCompare(b.section ?? "") || a.package.localeCompare(b.package, undefined, { numeric: true }) || b.version.localeCompare(a.version, undefined, { numeric: true }));

// ---- Where ----

/**
 * The node a storage is read through: the one named, else the first
 * online that has it (a shared storage is the same from any), or why
 * there's none.
 */
export function nodeForStorage(list: Resource[], storage: string, node?: string): string | { error: string } {
	const has = list.filter((r) => r.type === "storage" && r.storage === storage);
	if (!has.length) return { error: `No storage is ${storage}: ${[...new Set(list.filter((r) => r.type === "storage").map((r) => r.storage))].join(", ") || "none"}.` };
	const online = new Set(list.filter((r) => r.type === "node" && r.status === "online").map((r) => r.node));
	if (node) return has.some((r) => r.node === node) ? node : { error: `${node} has no storage ${storage}: ${has.map((r) => r.node).join(", ")} have it.` };
	const up = has.find((r) => online.has(r.node) && r.status === "available") ?? has.find((r) => online.has(r.node));
	return up?.node ?? { error: `No node that has ${storage} is online.` };
}

/** The storage a volume ID names: local in local:iso/debian.iso. */
export const storageOfVolid = (volid: string) => (volid.includes(":") ? volid.slice(0, volid.indexOf(":")) : "");
