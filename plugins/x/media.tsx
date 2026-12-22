// A draft's pictures and videos: read as the draft is shown, so that Post
// has the picture and Save has the file at the click itself (Swarm copies
// and saves for a plugin only while the user acts, and a read of the
// database outlasts that), drawn under the post's text, and copied or
// saved by the user to add on X, whose compose page takes no files.
import { ui, type Child } from "swarm";
import * as db from "./db";
import { nextPart } from "./intent";
import { reload } from "./store";
import { faint, line } from "./view";

export const isVideo = (m: { mime: string }) => m.mime.startsWith("video/");
/** Whether it's pasted in X: a picture is, but a GIF would be copied as a still. */
const pastes = (m: { mime: string }) => !isVideo(m) && m.mime !== "image/gif";

/** The most kept of what's shown, in bytes: the longest kept goes first. */
const KEEP = 48 * 1024 * 1024;
const held = ui.store<{ [id: string]: Uint8Array }>({}, { shallow: true });
const order: string[] = [];
/** What's been asked for: what was let go isn't read again until the user asks, or two windows' videos would push each other out for ever. */
const asked = new Set<string>();
let reading: Promise<unknown> = Promise.resolve();

function letGo(id: string) {
	const i = order.indexOf(id);
	if (i >= 0) order.splice(i, 1);
	delete held[id];
}

/** Reads a file, one at a time, and keeps it. */
function load(m: db.MediaRef): Promise<Uint8Array | null> {
	asked.add(m.id);
	const read = async () => {
		if (held[m.id]) return held[m.id]!;
		const data = (await db.mediaBytes(m.id))?.data;
		if (!data) return null;
		held[m.id] = data;
		order.push(m.id);
		let size = order.reduce((n, id) => n + held[id]!.length, 0);
		while (size > KEEP && order.length > 1) {
			size -= held[order[0]!]!.length;
			letGo(order[0]!);
		}
		ui.update();
		return data;
	};
	const r = reading.then(read);
	reading = r.catch(() => {});
	return r;
}

/** A file's bytes, once read; asks for them the first time it's shown. */
function bytesOf(m: db.MediaRef): Uint8Array | undefined {
	if (!held[m.id] && !asked.has(m.id)) void load(m);
	return held[m.id];
}

/** A draft opened reads its files again, where they were let go. */
export function readAgain(d: db.Draft) {
	for (const p of d.parts) for (const m of p.media) if (!held[m.id]) asked.delete(m.id);
}

/** Does act with a file's bytes: at the click where they're read, else once they are and the user says so again. */
async function withBytes(m: db.MediaRef, verb: "Save" | "Copy", act: (b: Uint8Array) => void) {
	const now = held[m.id];
	if (now) return act(now);
	const b = await load(m);
	if (!b) return ui.toast(`${m.name} is no longer kept.`);
	if (await ui.confirm({ title: `${verb} ${m.name}?`, text: "It's ready now.", action: verb })) act(b);
}

const save = (m: db.MediaRef) => withBytes(m, "Save", (b) => ui.saveFile(m.name, b));
const copy = (m: db.MediaRef) =>
	withBytes(m, "Copy", (b) => {
		ui.copyImage(b);
		ui.toast("Copied: paste it in X.");
	});

const nextMedia = (d: db.Draft) => d.parts[nextPart(d)]?.media ?? [];
const count = (list: db.MediaRef[]) => {
	const videos = list.filter(isVideo).length;
	const one = (n: number, what: string) => (n === 1 ? what : `${n} ${what}s`);
	return [list.length > videos ? one(list.length - videos, "picture") : "", videos ? one(videos, "video") : ""].filter(Boolean).join(" and ");
};

/** Has the picture Post copies ready before it's clicked. */
export function ready(d: db.Draft) {
	const pic = nextMedia(d).find(pastes);
	if (pic) bytesOf(pic);
}

/** Copies the next post's first picture, in Post's click, and says what's left to add on X; "" when it has no files. */
export function copyFirst(d: db.Draft): string {
	const list = nextMedia(d);
	if (!list.length) return "";
	const pic = list.find(pastes);
	const b = pic && held[pic.id];
	if (b) ui.copyImage(b);
	const rest = b ? list.filter((m) => m !== pic) : list;
	const left = rest.length ? `Add its ${b ? "other files" : count(rest)} from the draft.` : "";
	return b ? `Its ${rest.length ? "first " : ""}picture is on your clipboard: paste it in X.${left ? ` ${left}` : ""}` : left;
}

/** What Post does with the next post's files, said before it's clicked. */
export function postNote(d: db.Draft): string {
	const list = nextMedia(d);
	if (!list.length) return "";
	if (!list.some(pastes)) return ` Add its ${count(list)} there yourself, from here.`;
	return list.length === 1 ? " Its picture goes to your clipboard, to paste there." : " Its first picture goes to your clipboard, to paste there; add its other files from here.";
}

/** What a draft carries, in a few words: "2 pictures and video". */
export const carries = (d: db.Draft) => count(d.parts.flatMap((p) => p.media));

/** The next post's files while it's being posted, each to copy or save, to add on X. */
export function toAdd(d: db.Draft): Child {
	const list = nextMedia(d);
	if (!list.length) return null;
	return (
		<ui.box key="files" style={{ gap: 6 }}>
			<ui.text style={{ ...faint, whiteSpace: "normal" }}>{d.parts.length > 1 ? `Files to add to post ${nextPart(d) + 1} on X` : "Files to add on X"}</ui.text>
			{list.map((m) => (
				<ui.box key={m.id} style={{ flexDirection: "row", gap: 8, alignItems: "center", minWidth: 0 }}>
					<ui.icon icon={isVideo(m) ? "film" : "image"} style={{ width: 14, height: 14, color: "text2", flexShrink: 0 }} />
					<ui.text style={{ fontSize: "small", ...line, flex: 1 }}>{m.name}</ui.text>
					{pastes(m) ? <ui.button kind="secondary" size="sm" icon="copy" tooltip={`Copy ${m.name}`} onClick={() => copy(m)}>Copy</ui.button> : <ui.button kind="secondary" size="sm" icon="download" tooltip={`Save ${m.name}`} onClick={() => save(m)}>Save</ui.button>}
				</ui.box>
			))}
		</ui.box>
	);
}

/** A file under its post's text: a picture's thumbnail, or a video, played in its place. */
export function mediaTile(d: db.Draft, m: db.MediaRef): Child {
	const video = isVideo(m);
	const bytes = bytesOf(m);
	const shape = { width: 150, height: 92, borderRadius: "control", border: "1px solid divider" } as const;
	return (
		<ui.box key={m.id} style={{ gap: 4, ...(video && bytes ? { width: "100%", maxWidth: 420 } : { width: 150 }) }}>
			{video && bytes ? (
				<ui.video src={bytes} alt={m.name} style={{ maxWidth: "100%", maxHeight: 240, borderRadius: "control", alignSelf: "flex-start" }} />
			) : bytes ? (
				<ui.image src={bytes} alt={m.name} viewer style={{ ...shape, objectFit: "cover" }} />
			) : (
				<ui.pressable label={`Show ${m.name}`} onClick={() => void load(m)} style={{ ...shape, backgroundColor: "color-mix(in srgb, text 6%, transparent)", alignItems: "center", justifyContent: "center" }}>
					<ui.icon icon={video ? "film" : "image"} style={{ width: 20, height: 20, color: "text3" }} />
				</ui.pressable>
			)}
			<ui.box style={{ flexDirection: "row", gap: 2, alignItems: "center" }}>
				<ui.text style={{ ...faint, ...line, ...(video && bytes ? {} : { flex: 1 }) }}>{m.name}</ui.text>
				<ui.iconButton icon="download" label={`Save ${m.name}`} onClick={() => save(m)} />
				<ui.iconButton icon="trash" label={`Remove ${m.name}`} onClick={async () => {
					await db.removeMedia(d, m.id);
					letGo(m.id);
					await reload();
				}} />
			</ui.box>
		</ui.box>
	);
}
