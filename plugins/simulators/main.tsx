// Simulators: iOS simulators and Android emulators of the agents' own, a
// thread's each, slim (SWARM-…), after bb's Simulator plugin, simlock's
// leases, simslim and avdslim. The pool (pool.ts) says who has which; the
// drivers (ios.ts, android.ts) reach them on the Mac, or wherever the
// Android SDK is; slimming is slimios.ts and slimandroid.ts. The agents act
// through tools (tools.ts) and the command line (cli.ts), both the same
// actions (ops.ts). A thread's simulators go back as its turn ends. The
// panel and the row above the composer show them (panel.tsx); Swarm's
// window shows one live (swarm://screen).
import { hook, on, schedule, settings, storage, ui } from "swarm";
import { registerCli } from "./cli";
import * as ops from "./ops";
import { loans, threadGone } from "./control";
import { adoptCaptures, recording, removeLeft } from "./captures";
import { olderHost, onHosts, refreshHosts } from "./hosts";
import { sweepUnused } from "./mine";
import { registerPage } from "./page";
import { registerPanel } from "./panel";
import { settingsPage } from "./settingsPage";
import { learnTitles, pool, restore, view } from "./state";
import { registerTools } from "./tools";

export function activate() {
	restore();
	registerTools();
	registerCli();
	registerPanel();
	registerPage();
	ui.page({ id: "simulators", title: "Simulators", icon: "mobile", render: settingsPage });
	hook("turnEnd", ({ thread, turn }) => ops.turnEnded(thread, turn));
	on("event", (e) => {
		if (e.type === "thread.renamed" || e.type === "thread.created") void learnTitles();
		// A thread that goes takes its loan and its ask with it.
		if ((e.type === "thread.archived" || e.type === "thread.deleted") && e.thread) {
			threadGone(e.thread);
			const picked = storage.get<Record<string, string>>("threadDevice") ?? {};
			if (picked[e.thread]) {
				delete picked[e.thread];
				storage.set("threadDevice", picked);
			}
		}
	});
	// The computers looked up again: what was kept before there were several is where they ran then,
	// and whoever waits gets what came up.
	onHosts(() => {
		pool.adopt(olderHost);
		adoptCaptures(olderHost);
		pool.serve();
		view.v++;
	});
	settings.onChange(() => {
		view.v++;
		void refreshHosts();
	});
	// Each minute: idle holders bumped for those waiting, idle simulators shut down.
	schedule("sweep", "* * * * *", async () => {
		await ops.sweep();
		await ops.trim();
		await removeLeft();
		await sweepUnused((d) => loans.now?.device.id === d.id || recording.now?.device.id === d.id);
	});
	void learnTitles();
	void ops.look();
}
