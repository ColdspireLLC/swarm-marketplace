// The page's dialogs: a question before what can't be undone, and the
// forms that change a guest, a snapshot or a server. One overlay of
// Swarm's (ui.overlay), over the window on a desktop and a sheet from
// its foot on a phone, shows whichever is open: what it shows is drawn
// by the function it was opened with, so it stays current as what it's
// about changes, and it closes as Escape, Close or a click outside says.
import { ui, type Child, type IconName } from "swarm";
import { line, phone, setPhone } from "./view";

const ID = "proxmox-dialog";

type Open = { tag: string; render: () => Child; onClose?: () => void };
let open: Open | null = null;

/** Opens a dialog: tag names what it's for, render draws it, onClose is told as it closes, whichever way. */
export function showDialog(tag: string, render: () => Child, onClose?: () => void) {
	const was = open;
	open = { tag, render, onClose };
	if (was && was.tag !== tag) was.onClose?.();
	ui.showOverlay(ID);
	ui.update();
}

/** Closes the dialog, or only the one for tag. */
export function closeDialog(tag?: string) {
	if (!open || (tag !== undefined && open.tag !== tag)) return;
	const was = open;
	open = null;
	ui.hideOverlay(ID);
	was.onClose?.();
	ui.update();
}

/** Whether the dialog for tag is open. */
export const dialogOpen = (tag: string) => open?.tag === tag;

export function registerDialog() {
	ui.overlay({
		id: ID,
		bare: true,
		width: 460,
		onClose: () => {
			const was = open;
			open = null;
			was?.onClose?.();
			ui.update();
		},
		render: ({ args }) => {
			setPhone(args);
			return open ? open.render() : null;
		},
	});
}

/** A dialog's look: its mark and title, Close, what it says, and its buttons at its foot. */
export function dialogFrame(d: { title: string; icon?: IconName; tone?: "red" | "amber" | "accent"; body: Child; actions: Child[] }): Child {
	const tone = d.tone ?? "accent";
	return (
		<ui.box style={{ gap: 16, padding: phone.on ? "4 20 12" : "20 22 18", minWidth: 0 }}>
			<ui.box style={{ flexDirection: "row", gap: 12, alignItems: "center" }}>
				{d.icon ? (
					<ui.box style={{ width: 32, height: 32, borderRadius: 16, backgroundColor: tone === "red" ? "redSoft" : tone === "amber" ? "amberSoft" : "accentSoft", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
						<ui.icon icon={d.icon} style={{ width: 15, height: 15, color: tone }} />
					</ui.box>
				) : null}
				<ui.text style={{ fontSize: 16, fontWeight: 600, flex: 1, ...line, whiteSpace: "normal" }}>{d.title}</ui.text>
				{phone.on ? null : <ui.iconButton icon="x" label="Close" onClick={() => closeDialog()} />}
			</ui.box>
			<ui.scroll style={{ maxHeight: phone.on ? "60vh" : "64vh", minHeight: 0 }}>
				<ui.box style={{ gap: 14, minWidth: 0 }}>{d.body}</ui.box>
			</ui.scroll>
			<ui.box style={{ flexDirection: "row", gap: 8, justifyContent: "flex-end", paddingTop: 2 }}>{d.actions}</ui.box>
		</ui.box>
	);
}

/** A dialog's button: as wide as its share of the foot on a phone. */
export const dialogButton = (label: string, run: () => void, kind: "primary" | "danger" | "secondary" | "ghost" = "secondary", disabled = false): Child => (
	<ui.button key={label} kind={kind === "ghost" && phone.on ? "secondary" : kind} disabled={disabled} onClick={run} style={phone.on ? { flex: 1 } : undefined}>
		{label}
	</ui.button>
);

/**
 * Asks before what can't be undone at once: what happens, then the act
 * and a way out. The act closes it and runs: what it does shows where it
 * was asked from, as it goes.
 */
export function confirmDialog(title: string, detail: string, act: string, onYes: () => void, opts: { keep?: string; icon?: IconName; tone?: "red" | "amber" } = {}) {
	showDialog(`confirm:${title}`, () =>
		dialogFrame({
			title,
			icon: opts.icon ?? "alert",
			tone: opts.tone ?? "red",
			body: <ui.text style={{ color: "text2" }}>{detail}</ui.text>,
			actions: [
				dialogButton(opts.keep ?? "Cancel", () => closeDialog(), "ghost"),
				dialogButton(act, () => {
					closeDialog();
					onYes();
				}, opts.tone === "amber" ? "primary" : "danger"),
			],
		}),
	);
}
