// Flux's "Delete this issue?": a question before what can't be undone,
// with Cancel and the danger's own button, Delete. Escape, a click
// outside and Cancel keep it. Swarm's own dialog asks it (ui.confirm);
// on a Swarm from before that, the overlay drawn here.
import { ui } from "swarm";

type Asking = { title: string; text: string; action: string; run: () => unknown; cancel?: string; onCancel?: () => unknown };

// The window's own: the question rises in the window that asked it.
const asking = ui.state<Asking | null>(null, { window: true });

/** Asks before run: title, then text, and the action's button. cancel names the button that keeps it (Cancel), and onCancel is told it was kept, by it, Escape or a click outside. */
/** ui.confirm, where Swarm has it (UI format 26): the question as Swarm's own dialog, which the window draws. */
const ask = ui.format >= 26 ? (ui as { confirm?: (c: { title: string; text?: string; action: string; cancel?: string; danger?: boolean }) => Promise<boolean> }).confirm : undefined;

export function confirm(title: string, text: string, action: string, run: () => unknown, opts: { cancel?: string; onCancel?: () => unknown } = {}) {
	if (ask) {
		void ask({ title, text, action, cancel: opts.cancel, danger: true }).then((yes) => (yes ? Promise.resolve(run()).catch((e: unknown) => ui.toast(e instanceof Error ? e.message : String(e))) : opts.onCancel?.()));
		return;
	}
	asking.value = { title, text, action, run, ...opts };
	ui.showOverlay("flux-confirm");
}

function close() {
	closeConfirm();
	ui.hideOverlay("flux-confirm");
}

/** Forgets the question, as Swarm closes its dialog: kept, not run. */
export function closeConfirm() {
	const a = asking.value;
	asking.value = null;
	a?.onCancel?.();
}

export function Confirm() {
	const a = asking.value;
	if (!a) return null;
	const go = () => {
		asking.value = null;
		ui.hideOverlay("flux-confirm");
		void Promise.resolve(a.run()).catch((e: unknown) => ui.toast(e instanceof Error ? e.message : String(e)));
	};
	return (
		<ui.box style={{ width: 400, gap: 8, padding: 20 }}>
			<ui.text style={{ fontSize: "title", fontWeight: 600 }}>{a.title}</ui.text>
			<ui.text style={{ color: "text2" }}>{a.text}</ui.text>
			<ui.box style={{ flexDirection: "row", gap: 8, justifyContent: "flex-end", marginTop: 12 }}>
				<ui.button kind="secondary" onClick={close}>{a.cancel ?? "Cancel"}</ui.button>
				<ui.button kind="danger" onClick={go}>{a.action}</ui.button>
			</ui.box>
		</ui.box>
	);
}
