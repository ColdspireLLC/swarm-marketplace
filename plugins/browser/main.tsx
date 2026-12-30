// Browser: pages beside a thread, as t3code's built-in browser has them.
// A headless Chromium on the machine the agents work on (chromium.ts),
// driven over its DevTools socket (cdp.ts); each thread's tabs in it
// (browser.ts), the current one's screencast put in a framebuffer the
// panel draws at its own size, the window's pointer and keys sent back.
// The agents read and drive the same tabs through tools (tools.ts) and
// the command line (cli.ts), both the same actions (ops.ts, page.ts).
import { call, links, on, ui } from "swarm";
import { forget, forgetMachines, restore, shutdown, sweep } from "./browser";
import { sweepMachines } from "./chromium";
import { registerCli } from "./cli";
import { showServer } from "./ops";
import { startOwn } from "./own";
import { unreach } from "./reach";
import { registerPanel } from "./panel";
import { settingsPage } from "./settingsPage";
import { sweepImport } from "./import";
import { sweepRecordings } from "./rec";
import { registerTools } from "./tools";

let sweeping: ReturnType<typeof setInterval> | undefined;

export async function activate() {
	startOwn();
	registerTools();
	registerCli();
	registerPanel();
	try {
		// A server's address, opened in a reply or from a thread's servers, shows beside the thread.
		links.open((url, { thread }) => {
			if (!thread) return null;
			showServer(thread, url);
			return "swarm://panel/browser/browser";
		});
	} catch {
		// Not granted: they open in the system's browser.
	}
	ui.page({ id: "browser", title: "Browser", icon: "globe", render: settingsPage });
	// The tabs kept, but those of threads deleted while the plugin was off.
	let alive: Set<string> | undefined;
	try {
		alive = new Set((await call("Threads", {})).map((t) => t.id));
	} catch {
		// Not granted to see the threads: every tab kept stays.
	}
	restore(alive);
	void call("Machines", {})
		.then(async (all) => {
			const joined = new Set(all.map((m) => m.id));
			await sweepMachines(joined);
			await forgetMachines(joined);
		})
		.catch(() => {}); // not granted to see them: what theirs kept stays
	void sweepRecordings();
	void sweepImport();
	on("event", (e) => {
		if ((e.type === "thread.deleted" || e.type === "thread.archived") && e.thread) {
			unreach(e.thread);
			void forget(e.thread);
		}
	});
	sweeping = setInterval(() => void sweep(), 30_000);
}

export function deactivate() {
	if (sweeping) clearInterval(sweeping);
	return shutdown();
}
