import { ui, type UIEditorUpload } from "swarm";

// Kept only with an unsent draft. The editor handles picking, pasting,
// scaling and drop events. Never write image data to jobs or team storage.
export type Picture = { name: string; type: string; data: Uint8Array };
export type Composer = { pictures: Picture[] };
const maxSize = 1024 * 1024;
// The draft a window picks pictures for, and those picked: each window's own.
const picking = ui.store(
	{ picker: undefined as { owner: Composer; pending: Picture[]; serial: number } | undefined },
	{ window: true, shallow: true },
);
export function picture(file: UIEditorUpload): Picture {
	if (!file.base64 || !/^image\/(png|jpeg|webp|gif)$/.test(file.type) || file.base64.length > 4 * Math.ceil(maxSize / 3))
		throw Error("Choose a PNG, JPEG, GIF or WebP image up to 1 MB.");
	const data = Uint8Array.fromBase64(file.base64);
	if (!data.length || data.length > maxSize) throw Error("Choose an image up to 1 MB.");
	return { type: file.type, name: (file.name || "Image").slice(0, 96), data };
}
export function withPictures(text: string, count: number) {
	return count ? text.trim() + "\n\n" + Array.from({ length: count }, (_, i) => "[Image #" + (i + 1) + "]").join(" ") : text;
}
export function strip(pictures: Picture[], remove?: (i: number) => void) {
	return pictures.length ? (
		<ui.row gap="s2" align="center" wrap>
			{pictures.map((pic, i) => (
				<ui.row align="center" key={i} style={{ backgroundColor: "hover", padding: 4, borderRadius: "button" }}>
					<ui.image alt={pic.name} src={pic.data} style={{ width: 62, height: 48, borderRadius: "button" }} />
					{remove ? <ui.iconButton icon="x" label={"Remove " + pic.name} onClick={() => remove(i)} /> : null}
				</ui.row>
			))}
		</ui.row>
	) : null;
}
export function paperclip(d: Composer, disabled = false) {
	return (
		<ui.iconButton
			label="Attach images"
			icon="paperclip"
			disabled={disabled}
			onClick={() => {
				picking.picker = { owner: d, pending: [...d.pictures], serial: 0 };
				ui.showOverlay("pictures");
			}}
		/>
	);
}
export function registerPictures() {
	ui.overlay({
		id: "pictures",
		title: "Attach images",
		width: 466,
		onClose: () => {
			picking.picker = undefined;
		},
		render: () => {
			const state = picking.picker;
			if (!state) return null;
			return (
				<ui.column gap="s3" style={{ paddingTop: 10 }}>
					<ui.text tone="muted">Paste or drop up to three pictures, or type / to choose Image.</ui.text>
					{strip(state.pending, (i) => state.pending.splice(i, 1))}
					{state.pending.length < 3 ? (
						<ui.editor
							key={"picker-" + state.serial}
							label="Add pictures"
							value=""
							placeholder="Paste an image here"
							blocks={["image"]}
							uploadMax={maxSize}
							onUpload={(file) => {
								if (picking.picker !== state) return;
								state.serial++;
								try {
									if (state.pending.length >= 3) throw Error("Attach up to three pictures.");
									state.pending.push(picture(file));
								} catch (e) {
									ui.toast(e instanceof Error ? e.message : String(e));
								}
							}}
							style={{ height: 126, borderRadius: "control", backgroundColor: "hover", padding: 8 }}
						/>
					) : null}
					<ui.row gap="s2" align="center">
						<ui.text size="small" tone="muted">
							{state.pending.length + " of 3 · 1 MB each"}
						</ui.text>
						<ui.spacer />
						<ui.button kind="ghost" onClick={() => ui.hideOverlay("pictures")}>
							Cancel
						</ui.button>
						<ui.button
							kind="primary"
							onClick={() => {
								state.owner.pictures = state.pending;
								picking.picker = undefined;
								ui.hideOverlay("pictures");
								ui.update();
							}}
						>
							Done
						</ui.button>
					</ui.row>
				</ui.column>
			);
		},
	});
}

export const imageOption = {
	type: "string",
	repeatable: true,
	placeholder: "PATH",
	description: "Attach a picture. Up to 3, each at most 1 MB.",
} as const;
export async function files(io: import("swarm").CommandIO, paths: unknown) {
	if (!Array.isArray(paths) || !paths.length) return [];
	if (paths.length > 3) throw Error("Attach up to three pictures.");
	const images: Picture[] = [];
	for (const path of paths) {
		const data = await io.readFile(path, { length: maxSize + 1 });
		if (!data || !data.length || data.length > maxSize) throw Error("Choose an image up to 1 MB.");
		const header = data.slice(0, 12).toHex();
		const type = header.startsWith("89504e470d0a1a0a")
			? "image/png"
			: header.startsWith("ffd8ff")
				? "image/jpeg"
				: header.startsWith("47494638")
					? "image/gif"
					: /^52494646.{8}57454250/.test(header)
						? "image/webp"
						: "";
		if (!type) throw Error("Choose a PNG, JPEG, GIF or WebP image.");
		images.push({ type, data, name: path.split(/[\\/]/).pop() || "Image" });
	}
	return images;
}
