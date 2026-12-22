// The page's dialogs: a question before what can't be undone, and the
// forms that change a guest, a snapshot or a server. One overlay of
// Swarm's (ui.overlay), over the window on a desktop and a sheet from
// its foot on a phone, shows whichever is open: what it shows is drawn
// by the function it was opened with, so it stays current as what it's
// about changes, and it closes as Escape, Close or a click outside says.
import { ui, type Child } from "swarm";
import { phone, setPhone } from "./view";

const ID = "proxmox-dialog";

type Open = { tag: string; render: () => Child; onClose?: () => void };
/** The dialog open: each window's own (window), so one opened on a desktop isn't on the phone. */
const shown = ui.state<Open | null>(null, { window: true });

/** Opens a dialog: tag names what it's for, render draws it, onClose is told as it closes, whichever way. */
export function showDialog(tag: string, render: () => Child, onClose?: () => void) {
	const was = shown.value;
	shown.value = { tag, render, onClose };
	if (was && was.tag !== tag) was.onClose?.();
	ui.showOverlay(ID);
	ui.update();
}

/** Closes the dialog, or only the one for tag. */
export function closeDialog(tag?: string) {
	const was = shown.value;
	if (!was || (tag !== undefined && was.tag !== tag)) return;
	shown.value = null;
	ui.hideOverlay(ID);
	was.onClose?.();
	ui.update();
}

/** Whether the dialog for tag is open. */
export const dialogOpen = (tag: string) => shown.value?.tag === tag;

export function registerDialog() {
	ui.overlay({
		id: ID,
		bare: true,
		width: 460,
		onClose: () => {
			const was = shown.value;
			shown.value = null;
			was?.onClose?.();
			ui.update();
		},
		render: ({ args }) => {
			setPhone(args);
			const open = shown.value;
			return open ? open.render() : null;
		},
	});
}

/**
 * A dialog's look, as Swarm's own dialogs: its title, what it says or
 * asks for, and its buttons at its end, what it's for last. Escape, a
 * click outside and its first button close it.
 */
export function dialogFrame(d: { title: string; body: Child; actions: Child[]; words?: boolean }): Child {
	return (
		<ui.box style={{ gap: phone.on ? 16 : 20, padding: phone.on ? "4 20 12" : 16, minWidth: 0 }}>
			{/* Words sit close under their title, as a sentence under its heading; a form's fields a little off it. */}
			<ui.box style={{ gap: d.words ? 8 : 14, minWidth: 0, minHeight: 0, flexShrink: 1 }}>
				<ui.text style={{ fontSize: "title", fontWeight: 600 }}>{d.title}</ui.text>
				<ui.scroll style={{ maxHeight: phone.on ? "60vh" : "64vh", minHeight: 0 }}>
					<ui.box style={{ gap: 14, minWidth: 0 }}>{d.body}</ui.box>
				</ui.scroll>
			</ui.box>
			<ui.box style={{ flexDirection: "row", gap: phone.on ? 8 : 6, justifyContent: "flex-end" }}>{d.actions}</ui.box>
		</ui.box>
	);
}

type ButtonKind = "primary" | "danger" | "secondary" | "ghost";

/**
 * The button of what can't be undone: filled with the danger's color, as
 * Swarm's own Delete, where the window draws it (UI format 26), and its
 * outline in a window from before.
 */
const dangerKind = () => (ui.format >= 26 ? "dangerSolid" : "danger") as "danger";

/** A dialog's button: as wide as its share of the foot on a phone. */
export const dialogButton = (label: string, run: () => void, kind: ButtonKind = "secondary", disabled = false): Child => (
	<ui.button key={label} kind={kind === "danger" ? dangerKind() : kind === "ghost" && phone.on ? "secondary" : kind} disabled={disabled} onClick={run} style={phone.on ? { flex: 1 } : undefined}>
		{label}
	</ui.button>
);

/** ui.confirm, where Swarm has it (UI format 26): the question as Swarm's own dialog, which the window draws. */
const ask = (ui as { confirm?: (c: { title: string; text?: string; action: string; cancel?: string; danger?: boolean }) => Promise<boolean> }).confirm;

/**
 * Asks before what can't be undone at once: what happens, then a way out
 * and the act, in the danger's color unless it's only to be sure of
 * (amber). Swarm's own dialog asks it (ui.confirm); on a Swarm from
 * before that, one drawn here as Swarm's. The act closes it and runs:
 * what it does shows where it was asked from, as it goes.
 */
export function confirmDialog(title: string, detail: string, act: string, onYes: () => void, opts: { keep?: string; tone?: "red" | "amber" } = {}) {
	if (ask && ui.format >= 26) {
		closeDialog();
		void ask.call(ui, { title, text: detail, action: act, cancel: opts.keep, danger: opts.tone !== "amber" }).then((yes) => yes && onYes());
		return;
	}
	showDialog(`confirm:${title}`, () =>
		dialogFrame({
			title,
			words: true,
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
