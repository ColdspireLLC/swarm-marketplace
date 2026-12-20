// The Storage view: each storage (a shared one once, with the nodes that
// have it) and how full it is; one opened, what it holds by kind: its ISO
// images and container templates, each disk image's guest (orphaned where
// nothing uses it), and its backups, a link away. A file is downloaded to
// it from a URL or Proxmox's catalog; an ISO, a template or an orphaned
// disk is deleted, after asking.
//
// Its paths: storage, and storage/<node>/<storage> for one opened (a
// shared one is read through any node that has it).
import { ui, type Child } from "swarm";
import * as api from "./pve";
import type { Resource } from "./pve";
import * as vol from "./volumes";
import { conn, looking, message, PAGE, state, storages, windowFields, type StorePane } from "./store";
import { current } from "./servers";
import { badge, empty, faint, line, list, meter, phone, phoneCard, problem, refresh, rowOf, searchField, sectionHead, tabs, usage } from "./view";
import { closeDialog, confirmDialog, dialogButton, dialogFrame, showDialog } from "./dialog";
import { bone, rowBones } from "./bones";
import { run, workStrip } from "./work";

const enc = encodeURIComponent;

/** The storage a path opens, or none for the list. */
export function storageOf(base: string): { node: string; storage: string } | undefined {
	const p = base.split("/");
	return p[0] === "storage" && p[1] && p[2] ? { node: decodeURIComponent(p[1]), storage: decodeURIComponent(p[2]) } : undefined;
}

export const storagePath = (node: string, storage: string) => `storage/${enc(node)}/${enc(storage)}`;
/** What a storage's path is called: its name; the list's, Storage. */
export const storageTitle = (base: string) => storageOf(base)?.storage ?? "Storage";
const go = (path: string) => ui.navTo(PAGE, path, { title: path.startsWith("storage") ? storageTitle(path) : "Backups" });

// ---- What's read of a storage opened ----

/** What's read of it, which every window shows; and the pane of the window acting now (StorePane, its own): why the last action it began couldn't start (an ISO in a CD drive), and the volume it looks into before asking about it. */
interface Opened extends StorePane {
	volumes?: vol.Content[];
	/** What uses each disk image, once that's read after the volumes. */
	uses?: Map<string, vol.Use>;
	err: string;
	reading: boolean;
	at: number;
}

/** The storages opened, the last few of this server's: one opened again shows what was read, and reads it anew. */
const opened = new Map<string, Opened>();
const KEEP = 4;

function openedOf(node: string, storage: string): Opened {
	const key = `${current()?.id ?? ""}\n${node}\n${storage}`;
	let o = opened.get(key);
	if (o) opened.delete(key);
	else {
		o = { err: "", reading: false, at: 0 } as Opened;
		windowFields<StorePane>(o, () => looking.stores, key, () => ({ actErr: "", checking: "" }));
	}
	opened.set(key, o);
	while (opened.size > KEEP) opened.delete(opened.keys().next().value!);
	return o;
}

/** What a storage's actions are under way on: by server, node and storage. */
const scopeOf = (node: string, storage: string) => `storage:${current()?.id ?? ""}/${node}/${storage}`;

/** Reads what a storage holds, then what uses each of its disk images. */
async function readContents(node: string, storage: string, o: Opened) {
	const c = conn();
	if (!c || o.reading) return;
	o.reading = true;
	o.at = Date.now();
	ui.update();
	try {
		const vs = await vol.contents(c, node, storage);
		o.volumes = vs;
		o.err = "";
		ui.update();
		o.uses = await vol.usesOf(c, vs, state.list ?? []);
	} catch (e) {
		o.err = message(e);
	}
	o.reading = false;
	ui.update();
}

/** The head's refresh: a storage opened reads what it holds again; the list, the resources (fallback). */
export function storageRefresh(base: string, fallback: Child): Child {
	const at = storageOf(base);
	if (!at) return fallback;
	const o = openedOf(at.node, at.storage);
	return refresh(o.reading, () => void readContents(at.node, at.storage, o));
}

// ---- The list ----

/** Each storage once: a shared one with every node that has it, read through one where it's available. */
function storageRows(): { s: Resource; nodes: string[] }[] {
	const out = new Map<string, { s: Resource; nodes: string[] }>();
	for (const s of storages().sort((a, b) => (a.storage ?? "").localeCompare(b.storage ?? "") || (a.node ?? "").localeCompare(b.node ?? ""))) {
		const key = s.shared ? `shared/${s.storage}` : `${s.node}/${s.storage}`;
		const had = out.get(key);
		if (!had) out.set(key, { s, nodes: [s.node ?? ""] });
		else {
			had.nodes.push(s.node ?? "");
			if (had.s.status !== "available" && s.status === "available") had.s = s;
		}
	}
	return [...out.values()];
}

function storageList(): Child {
	const rows = storageRows();
	if (!rows.length) return <ui.text style={{ color: "text3", textAlign: "center", padding: 24 }}>No storage this token may see.</ui.text>;
	return list(
		rows.map(({ s, nodes }) => {
			const f = api.frac(s.disk, s.maxdisk);
			const up = s.status === "available";
			return (
				<ui.pressable key={s.id} label={`${s.storage}, ${up ? `${api.pct(f)} full` : (s.status ?? "unknown")}`} disabled={!up} onClick={() => go(storagePath(s.node!, s.storage!))} style={rowOf()}>
					<ui.icon icon={s.plugintype === "pbs" ? "vault" : "hard-drive"} style={{ width: 15, height: 15, color: "text2", flexShrink: 0, alignSelf: "flex-start", marginTop: 2 }} />
					<ui.box style={{ flex: 1, minWidth: 0, gap: 2 }}>
						<ui.text style={{ fontWeight: 500, ...line }}>{s.storage ?? s.id}</ui.text>
						<ui.text style={{ ...faint, ...line, ...(phone.on ? { whiteSpace: "normal" } : {}) }}>{[nodes.join(", "), s.plugintype, (s.content ?? "").split(",").filter(Boolean).join(", "), s.shared ? "shared" : ""].filter(Boolean).join(" · ")}</ui.text>
					</ui.box>
					{up ? (
						<ui.box style={{ width: phone.on ? 90 : 160, gap: 4, flexShrink: 0 }}>
							<ui.box style={{ flexDirection: "row" }}>
								<ui.text style={faint}>{api.pct(f)}</ui.text>
								<ui.spacer />
								{phone.on ? null : <ui.text style={faint}>{`${api.bytes(s.disk)} of ${api.bytes(s.maxdisk)}`}</ui.text>}
							</ui.box>
							{meter(f)}
						</ui.box>
					) : (
						badge("red", s.status ? s.status.charAt(0).toUpperCase() + s.status.slice(1) : "Unknown")
					)}
					<ui.icon icon="chevron-right" style={{ width: 14, height: 14, color: up ? "text3" : "transparent", flexShrink: 0 }} />
				</ui.pressable>
			);
		}),
	);
}

// ---- A storage opened ----

const kindIcon = { iso: "compact-disk", vztmpl: "box", images: "hard-drive", backup: "archive", other: "file" } as const;
const day = (t: number | undefined) => (t ? new Date(t * 1000).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" }) : "");
const byName = (a: vol.Content, b: vol.Content) => api.volumeName(a.volid).localeCompare(api.volumeName(b.volid), undefined, { numeric: true });

/** Asks before a volume goes: an ISO a VM has in its CD drive doesn't, and a disk is looked at again as it's deleted. */
function askDelete(node: string, storage: string, o: Opened, v: vol.Content) {
	const name = api.volumeName(v.volid);
	const kind = vol.kindOf(v);
	const use = o.uses?.get(v.volid);
	o.actErr = "";
	const del = () =>
		void run(
			scopeOf(node, storage),
			`Deleting ${name}`,
			async (c) => {
				if (kind !== "images") return vol.deleteVolume(c, node, storage, v.volid);
				// What uses it now, not when the page read it.
				const now = (await vol.usesOf(c, [v], state.list ?? [])).get(v.volid);
				if (!vol.orphaned(now)) throw new Error(`it's in use now: ${vol.useWords(now)}.`);
				return vol.deleteVolume(c, node, storage, v.volid, now);
			},
			`Deleted ${name}`,
			() => readContents(node, storage, o),
		);
	const gone = `It's deleted from ${storage}, and can't be got back.`;
	if (kind === "images") {
		const detail =
			use?.kind === "unused"
				? `It's ${api.guestName(use.g)}'s, no longer attached (${use.key}): it's taken off ${api.guestName(use.g)} and deleted, and can't be got back.`
				: use?.kind === "loose"
					? `${api.guestName(use.g)} has its vmid, but doesn't use it. ${gone}`
					: `${use?.kind === "none" && use.vmid ? `There's no guest ${use.vmid}.` : "No guest has it."} ${gone}`;
		return confirmDialog(`Delete ${name}?`, detail, "Delete disk", del, { keep: "Keep it" });
	}
	if (kind !== "iso") return confirmDialog(`Delete ${name}?`, gone, "Delete", del, { keep: "Keep it" });
	// An ISO: not while a VM has it in a CD drive, which would keep it from starting.
	const c = conn();
	if (!c) return;
	o.checking = v.volid;
	ui.update();
	void vol.isoUsers(c, state.list ?? [], v.volid).then(
		(users) => {
			o.checking = "";
			if (users.length) o.actErr = `${and(users.map((u) => api.guestName(u.g)))} ${users.length === 1 ? "has" : "have"} ${name} in a CD drive: take it out first, under ${users.length === 1 ? "its" : "their"} Hardware.`;
			else confirmDialog(`Delete ${name}?`, gone, "Delete", del, { keep: "Keep it" });
			ui.update();
		},
		(e) => {
			o.checking = "";
			o.actErr = message(e);
			ui.update();
		},
	);
}

const and = (xs: string[]) => (xs.length <= 1 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);

/** A volume's row: what it is, its size, format and date, and what acts on it. */
function fileRow(node: string, storage: string, o: Opened, v: vol.Content): Child {
	const name = api.volumeName(v.volid);
	const kind = vol.kindOf(v);
	return (
		<ui.box key={v.volid} style={{ ...rowOf(), hover: {} }}>
			<ui.icon icon={kindIcon[kind]} style={{ width: 15, height: 15, color: "text2", flexShrink: 0, alignSelf: "flex-start", marginTop: 2 }} />
			<ui.box style={{ flex: 1, minWidth: 0, gap: 2 }}>
				<ui.text style={{ fontWeight: 500, ...line }}>{name}</ui.text>
				<ui.text style={{ ...faint, ...line }}>{[api.bytes(v.size), v.format, day(v.ctime)].filter(Boolean).join(" · ")}</ui.text>
			</ui.box>
			{o.checking === v.volid ? <ui.spinner /> : null}
			{kind === "iso" || kind === "vztmpl" ? (
				<ui.menu label="" icon="more" kind="ghost" tooltip={`Act on ${name}`}>
					<ui.item icon="copy" label="Copy its volume ID" onClick={() => ui.copy(v.volid)} />
					<ui.separator />
					<ui.item icon="trash" label="Delete…" danger onClick={() => askDelete(node, storage, o, v)} />
				</ui.menu>
			) : null}
		</ui.box>
	);
}

/** A disk image's row: its guest a click away; orphaned, deleted after asking. */
function diskRow(node: string, storage: string, o: Opened, v: vol.Content, open: string, openIn: (id: string) => void): Child {
	const name = api.volumeName(v.volid);
	const use = o.uses?.get(v.volid);
	const g = use && "g" in use ? use.g : undefined;
	const orphan = vol.orphaned(use);
	const what = [api.bytes(v.size), v.format, use ? vol.useWords(use) : o.uses ? "" : "Looking for its guest…"].filter(Boolean).join(" · ");
	const inner = [
		<ui.icon key="i" icon="hard-drive" style={{ width: 15, height: 15, color: orphan ? "amber" : "text2", flexShrink: 0, alignSelf: "flex-start", marginTop: 2 }} />,
		<ui.box key="t" style={{ flex: 1, minWidth: 0, gap: 2 }}>
			<ui.text style={{ fontWeight: 500, ...line }}>{name}</ui.text>
			{/* Why it's orphaned is what matters of it: a phone's narrow row wraps it, rather than cut it short. */}
			<ui.text style={{ ...faint, ...line, ...(phone.on ? { whiteSpace: "normal" } : {}) }}>{what}</ui.text>
		</ui.box>,
	];
	if (!orphan)
		return g ? (
			<ui.pressable key={v.volid} label={`${name}, ${vol.useWords(use)}`} checked={open === g.id} onClick={() => openIn(g.id)} style={rowOf()}>
				{inner}
				<ui.icon icon="chevron-right" style={{ width: 14, height: 14, color: "text3", flexShrink: 0 }} />
			</ui.pressable>
		) : (
			<ui.box key={v.volid} style={{ ...rowOf(), hover: {} }}>{inner}</ui.box>
		);
	return (
		<ui.box key={v.volid} style={{ ...rowOf(), hover: {} }}>
			{inner}
			{badge("amber", "Orphaned")}
			<ui.menu label="" icon="more" kind="ghost" tooltip={`Act on ${name}`}>
				{g ? <ui.item icon="external" label={`Open ${api.guestName(g)}`} onClick={() => openIn(g.id)} /> : null}
				<ui.item icon="copy" label="Copy its volume ID" onClick={() => ui.copy(v.volid)} />
				<ui.separator />
				<ui.item icon="trash" label="Delete…" danger onClick={() => askDelete(node, storage, o, v)} />
			</ui.menu>
		</ui.box>
	);
}

function contentsView(node: string, storage: string, open: string, openIn: (id: string) => void): Child {
	const res = storages().find((r) => r.node === node && r.storage === storage);
	if (!res) return empty("hard-drive", "Not in the cluster", `${node} has no storage ${storage}, or this token can't see it.`);
	const o = openedOf(node, storage);
	if (!o.at) void readContents(node, storage, o);
	const holds = (res.content ?? "").split(",").filter(Boolean);
	const takes = (["iso", "vztmpl"] as const).filter((k) => holds.includes(k));
	const f = api.frac(res.disk, res.maxdisk);
	const vs = o.volumes;
	const of = (k: vol.Kind) => (vs ?? []).filter((v) => vol.kindOf(v) === k).sort(byName);
	const wide = phone.on ? { flex: 1 } : undefined;
	const sections: Child[] = [];
	if (vs) {
		for (const k of ["iso", "vztmpl"] as const) {
			const xs = of(k);
			if (xs.length || takes.includes(k)) sections.push(
				<ui.box key={k} style={{ gap: 6 }}>
					{sectionHead(`${vol.kindWords[k]}${xs.length ? ` · ${xs.length}` : ""}`)}
					{xs.length ? list(xs.map((v) => fileRow(node, storage, o, v))) : <ui.text style={{ ...faint, paddingLeft: phone.on ? 4 : 0 }}>{k === "iso" ? "None yet." : "None yet: the catalog has Debian, Ubuntu, Alpine and more."}</ui.text>}
				</ui.box>,
			);
		}
		const disks = of("images");
		if (disks.length) {
			const loose = disks.filter((v) => vol.orphaned(o.uses?.get(v.volid))).length;
			sections.push(
				<ui.box key="images" style={{ gap: 6 }}>
					{sectionHead(`${vol.kindWords.images} · ${disks.length}`)}
					{loose ? <ui.text style={{ fontSize: "small", color: "text2", paddingLeft: phone.on ? 4 : 0, paddingBottom: 2 }}>{`${loose} no guest uses: ${loose === 1 ? "it takes" : "they take"} ${api.bytes(disks.filter((v) => vol.orphaned(o.uses?.get(v.volid))).reduce((a, v) => a + (v.size ?? 0), 0))}.`}</ui.text> : null}
					{list(disks.map((v) => diskRow(node, storage, o, v, open, openIn)))}
				</ui.box>,
			);
		}
		const backups = of("backup");
		if (backups.length) {
			const newest = backups.reduce((a, b) => Math.max(a, b.ctime ?? 0), 0);
			sections.push(
				<ui.box key="backup" style={{ gap: 6 }}>
					{sectionHead(vol.kindWords.backup)}
					{list([
						<ui.pressable key="all" label={`${backups.length} ${backups.length === 1 ? "backup" : "backups"}, in Backups`} onClick={() => go("backups")} style={rowOf()}>
							<ui.icon icon="archive" style={{ width: 15, height: 15, color: "text2", flexShrink: 0, alignSelf: "flex-start", marginTop: 2 }} />
							<ui.box style={{ flex: 1, minWidth: 0, gap: 2 }}>
								<ui.text style={{ fontWeight: 500, ...line }}>{`${backups.length} ${backups.length === 1 ? "backup" : "backups"}`}</ui.text>
								<ui.text style={{ ...faint, ...line }}>{[api.bytes(backups.reduce((a, b) => a + (b.size ?? 0), 0)), newest ? `newest ${api.ago(newest)}` : ""].filter(Boolean).join(" · ")}</ui.text>
							</ui.box>
							<ui.text style={faint}>Backups</ui.text>
							<ui.icon icon="chevron-right" style={{ width: 14, height: 14, color: "text3", flexShrink: 0 }} />
						</ui.pressable>,
					])}
				</ui.box>,
			);
		}
		const other = of("other");
		if (other.length) sections.push(
			<ui.box key="other" style={{ gap: 6 }}>
				{sectionHead(`${vol.kindWords.other} · ${other.length}`)}
				{list(other.map((v) => fileRow(node, storage, o, v)))}
			</ui.box>,
		);
		if (!vs.length && !takes.length) sections.push(<ui.text key="none" style={{ color: "text3", textAlign: "center", padding: 24 }}>Nothing on it yet.</ui.text>);
	}
	return (
		<ui.box style={{ gap: 18 }}>
			{phone.on ? null : <ui.link label="All storage" size="sm" onClick={() => go("storage")} style={{ alignSelf: "flex-start" }} />}
			<ui.box style={phone.on ? { ...phoneCard, padding: "12 14" } : { padding: "s5 s6", borderRadius: "panel", backgroundColor: "color-mix(in srgb, text 4%, transparent)" }}>
				{usage(res.status === "available" ? "Used" : "Not available", f, [`${api.bytes(res.disk)} of ${api.bytes(res.maxdisk)}`, res.plugintype, res.shared ? `shared, read through ${node}` : `on ${node}`].filter(Boolean).join(" · "))}
			</ui.box>
			{takes.length ? (
				<ui.box style={{ flexDirection: "row", gap: 8, flexWrap: "wrap" }}>
					<ui.button icon="download" onClick={() => downloadDialog(node, storage, [...takes], o)} style={wide}>{phone.on ? "From URL…" : "Download from URL…"}</ui.button>
					{takes.includes("vztmpl") ? <ui.button icon="box" onClick={() => catalogDialog(node, storage, o)} style={wide}>{phone.on ? "Templates…" : "Templates from Proxmox…"}</ui.button> : null}
				</ui.box>
			) : null}
			{workStrip(scopeOf(node, storage))}
			{o.err ? problem(o.err) : null}
			{o.actErr ? problem(o.actErr) : null}
			{vs ? sections : rowBones([46, 38, 52], { badge: false })}
		</ui.box>
	);
}

/** The Storage view: the list, or the storage the path opens. */
export function storageView(base: string, open: string, openIn: (id: string) => void): Child {
	const at = storageOf(base);
	return at ? contentsView(at.node, at.storage, open, openIn) : storageList();
}

// ---- Download from a URL ----

const labelled = (label: string, child: Child, hint?: string, bad = false): Child => (
	<ui.box key={label} style={{ gap: 6, minWidth: 0 }}>
		<ui.text style={{ fontSize: "small", fontWeight: 500, color: "text2" }}>{label}</ui.text>
		{child}
		{hint ? <ui.text style={{ fontSize: "small", color: bad ? "red" : "text3" }}>{hint}</ui.text> : null}
	</ui.box>
);

/** How long the URL rests, as it's typed, before its server is asked its file's name and size. */
export const ASK_AFTER = { ms: 400 };

/**
 * A file downloaded from a URL to the storage: its name and size asked
 * of its server through the node as the URL's typed, the name taken
 * unless one's typed; checked against a checksum, where one's given.
 */
function downloadDialog(node: string, storage: string, kinds: ("iso" | "vztmpl")[], o: Opened) {
	const f = { url: "", kind: kinds[0]!, kindChosen: false, filename: "", named: false, size: undefined as number | undefined, reading: false, said: "", algorithm: "" as "" | vol.Algorithm, checksum: "", verify: true };
	let timer: number | undefined;
	const guessKind = () => {
		const k = vol.kindOfName(f.filename);
		if (!f.kindChosen && k && kinds.includes(k)) f.kind = k;
	};
	const ask = () => {
		if (timer !== undefined) clearTimeout(timer);
		timer = setTimeout(() => {
			timer = undefined;
			const c = conn();
			const url = f.url.trim();
			if (!c || !vol.urlOk(url)) return;
			f.reading = true;
			ui.update();
			vol.urlMetadata(c, node, url, f.verify).then(
				(m) => {
					if (f.url.trim() !== url) return;
					f.reading = false;
					f.said = "";
					f.size = m.size;
					if (!f.named && m.filename) f.filename = m.filename;
					guessKind();
					ui.update();
				},
				(e) => {
					if (f.url.trim() !== url) return;
					f.reading = false;
					f.size = undefined;
					f.said = message(e);
					ui.update();
				},
			);
		}, ASK_AFTER.ms);
	};
	showDialog(
		"download",
		() => {
			const urlBad = !!f.url.trim() && !vol.urlOk(f.url);
			const nameBad = f.filename ? vol.filenameProblem(f.filename, f.kind) : "";
			const sum = f.algorithm ? vol.checksumOk(f.algorithm, f.checksum) : undefined;
			const sumBad = sum && "error" in sum && f.checksum ? sum.error : "";
			const ready = vol.urlOk(f.url) && !!f.filename && !nameBad && (!sum || !("error" in sum)) && !f.reading;
			const start = () => {
				if (!ready) return;
				const d = { url: f.url, kind: f.kind, filename: f.filename.trim(), checksum: sum && !("error" in sum) ? sum : undefined, verify: f.verify };
				closeDialog("download");
				void run(scopeOf(node, storage), `Downloading ${d.filename}`, (c) => vol.downloadUrl(c, node, storage, d), `Downloaded ${d.filename} to ${storage}`, () => readContents(node, storage, o));
			};
			const urlHint = urlBad ? "A URL: https://, http:// or ftp://." : f.reading ? "Asking its server…" : f.said ? `Its server didn't say its name or size: ${f.said}` : f.size ? `${api.bytes(f.size)}, its server says.` : undefined;
			return dialogFrame({
				title: `Download to ${storage}`,
				body: [
					labelled("URL", <ui.field key="url" autoFocus value={f.url} placeholder="https://…/debian-12.7.0-amd64-netinst.iso" onChange={(v) => { f.url = v; if (!f.named) { f.filename = vol.nameOfUrl(v.trim()); guessKind(); } ask(); }} onSubmit={start} />, urlHint, urlBad || !!f.said),
					kinds.length > 1 ? tabs("kind", "What it is", f.kind, [{ value: "iso", label: "ISO image" }, { value: "vztmpl", label: "Container template" }], (v) => { f.kind = v as "iso" | "vztmpl"; f.kindChosen = true; }, { fill: true }) : null,
					labelled("Save as", <ui.field key="name" value={f.filename} placeholder={f.kind === "iso" ? "name.iso" : "name.tar.zst"} onChange={(v) => { f.filename = v; f.named = !!v; guessKind(); }} onSubmit={start} />, nameBad || undefined, !!nameBad),
					<ui.box key="sum" style={{ flexDirection: "row", gap: 12, alignItems: "flex-end", flexWrap: "wrap" }}>
						<ui.box style={{ flexShrink: 0 }}>{labelled("Checksum", <ui.select kind="field" label="Checksum" value={f.algorithm} options={[{ value: "", label: "None" }, ...vol.ALGORITHMS.map((a) => ({ value: a, label: a.toUpperCase().replace(/^SHA/, "SHA-") }))]} onChange={(v) => void (f.algorithm = v as typeof f.algorithm)} />)}</ui.box>
						{f.algorithm ? <ui.box style={{ flex: 1, minWidth: 160 }}><ui.field key="hex" value={f.checksum} placeholder="Its hex digits, from where you got it" onChange={(v) => void (f.checksum = v)} onSubmit={start} style={{ fontFamily: "mono" }} /></ui.box> : null}
					</ui.box>,
					sumBad ? <ui.text key="sumbad" style={{ fontSize: "small", color: "red" }}>{sumBad}</ui.text> : null,
					<ui.checkbox key="verify" label="Check its server's certificate" checked={f.verify} onChange={(v) => { f.verify = v; ask(); }} />,
					<ui.text key="where" style={{ ...faint, whiteSpace: "normal" }}>{`${node} downloads it, and Proxmox's tasks show how far it's got.`}</ui.text>,
				],
				actions: [dialogButton("Cancel", () => closeDialog("download"), "ghost"), dialogButton("Download", start, "primary", !ready)],
			});
		},
		() => {
			if (timer !== undefined) clearTimeout(timer);
			timer = undefined;
		},
	);
}

// ---- Proxmox's catalog of templates ----

/** The catalog as each node last told it, by server and node; a few. */
const catalogs = new Map<string, { list?: vol.Appliance[]; err: string; reading: boolean }>();

async function readCatalog(key: string, node: string) {
	const c = conn();
	const cat = catalogs.get(key);
	if (!c || !cat || cat.reading) return;
	cat.reading = true;
	ui.update();
	try {
		cat.list = vol.sortAppliances(await vol.appliances(c, node));
		cat.err = "";
	} catch (e) {
		cat.err = message(e);
	}
	cat.reading = false;
	ui.update();
}

/** How many of the catalog's templates the dialog shows at once: a search finds the rest. */
const SHOWN = 40;

/** Proxmox's catalog of container templates, searched, each downloaded to the storage with a click. */
function catalogDialog(node: string, storage: string, o: Opened) {
	const key = `${current()?.id ?? ""}\n${node}`;
	if (!catalogs.has(key)) catalogs.set(key, { err: "", reading: false });
	while (catalogs.size > 3) catalogs.delete(catalogs.keys().next().value!);
	void readCatalog(key, node);
	const f = { q: "", section: "system" };
	showDialog("catalog", () => {
		const cat = catalogs.get(key) ?? { err: "", reading: false };
		const all = cat.list ?? [];
		const sections = [...new Set(all.map((a) => a.section ?? ""))];
		if (sections.length && !sections.includes(f.section)) f.section = sections[0]!;
		const hits = all.filter((a) => (f.q.trim() || sections.length < 2 ? true : (a.section ?? "") === f.section) && vol.applianceMatches(a, f.q));
		const have = new Set((o.volumes ?? []).filter((v) => vol.kindOf(v) === "vztmpl").map((v) => api.volumeName(v.volid)));
		const fetch = (a: vol.Appliance) => {
			closeDialog("catalog");
			void run(scopeOf(node, storage), `Downloading ${a.template}`, (c) => vol.downloadAppliance(c, node, storage, a.template), `Downloaded ${a.package} to ${storage}`, () => readContents(node, storage, o));
		};
		const row = (a: vol.Appliance, i: number) => (
			<ui.box key={a.template} style={{ flexDirection: "row", gap: 10, alignItems: "center", paddingTop: 8, paddingBottom: 8, borderTop: i ? "1px solid divider" : undefined }}>
				<ui.box style={{ flex: 1, minWidth: 0, gap: 2 }}>
					<ui.text style={{ fontWeight: 500, ...line }}>{a.headline || a.package}</ui.text>
					<ui.text style={{ ...faint, ...line }}>{`${a.package} ${a.version}`}</ui.text>
				</ui.box>
				{have.has(a.template) ? badge("green", `On ${storage}`) : <ui.button size="sm" icon="download" tooltip={`Download ${a.template}`} onClick={() => fetch(a)}>Download</ui.button>}
			</ui.box>
		);
		return dialogFrame({
			title: "Templates from Proxmox",
			body: [
				sections.length > 1 && !f.q.trim() ? tabs("section", "Kind", f.section, sections.map((s) => ({ value: s, label: vol.sectionWords(s) })), (v) => void (f.section = v), { fill: true }) : null,
				searchField("catalog-search", f.q, "Search templates", (v) => void (f.q = v)),
				cat.err && !cat.list ? problem(`Couldn't read the catalog: ${cat.err}`) : null,
				!cat.list && !cat.err ? <ui.box key="bones" style={{ gap: 14, paddingTop: 6 }}>{[60, 44, 52, 38].map((w, i) => <ui.box key={i} style={{ gap: 6 }}>{bone(`${w}%`)}{bone(`${Math.round(w * 0.6)}%`, 8)}</ui.box>)}</ui.box> : null,
				cat.list && !hits.length ? <ui.text key="none" style={{ color: "text3", padding: "12 0" }}>{all.length ? `Nothing in the catalog has ${f.q.trim()}.` : `The catalog is empty: ${node} may not have read it yet (pveam update).`}</ui.text> : null,
				hits.length ? <ui.box key="hits">{hits.slice(0, SHOWN).map(row)}</ui.box> : null,
				hits.length > SHOWN ? <ui.text key="more" style={{ ...faint, whiteSpace: "normal" }}>{`And ${hits.length - SHOWN} more: search to find them.`}</ui.text> : null,
			],
			actions: [dialogButton("Close", () => closeDialog("catalog"), "ghost")],
		});
	});
}
