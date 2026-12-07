// Stripe: an account's test and live modes in Swarm.
//
// - Its page of the rail (page.tsx, detail.tsx): Home, with what needs you,
//   the figures of a range (volume, net, MRR, subscribers, new customers,
//   payments) and their charts, the balance and the latest payments; every
//   payment, customer, subscription, invoice, product, Checkout session,
//   payout, dispute, event and webhook endpoint, each opened beside it with
//   what acts on it.
// - Its page of Settings (settings.tsx): the keys, what tells you as it
//   happens, and webhook forwarding's secret.
// - In a thread (context.tsx, forward.ts): Stripe's test webhooks forwarded
//   to its dev server, as Stripe's CLI listens, and how each went.
// - For agents (cli.ts, triggers.ts, skills/): swarm stripe …, test mode
//   unless --live, live changes asked of the user in the thread; events
//   triggered and replayed; ::stripe{id=…} cards in a reply (directive.tsx).
// - Watching (watch.ts): live mode's new events, as notifications.
import { settings, ui } from "swarm";
import { registerCli } from "./cli";
import { registerContext } from "./context";
import { forgetCards, registerDirective } from "./directive";
import { startForwarding, suspend } from "./forward";
import { renderPage } from "./page";
import { settingsPage } from "./settings";
import { forget, PAGE, syncNav } from "./store";
import { stopWatching, watch } from "./watch";

export function activate() {
	registerCli();
	ui.shareIcon({ id: "logo", path: "stripe.svg" });
	ui.nav({ id: PAGE, title: "Stripe", icon: "stripe:logo", order: 52, fill: true, bare: true, items: [], render: renderPage });
	ui.page({ id: PAGE, title: "Stripe", icon: "stripe:logo", render: settingsPage });
	registerContext();
	registerDirective();
	let was = String(settings.get("keys") ?? "");
	settings.onChange((v) => {
		const now = String(v.keys ?? "");
		if (now !== was) {
			was = now;
			forget();
			forgetCards();
			watch();
		}
		syncNav();
		ui.update();
	});
	syncNav();
	watch();
	void startForwarding();
}

export async function deactivate() {
	stopWatching();
	// Stripe stops sending while Swarm can't take it; starting again turns it back on where a forward is.
	await suspend();
}
