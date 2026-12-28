// Automations: scheduled work, after bb's Automations plugin. An
// automation runs on a cron or once, either an agent given a prompt (a
// thread of its own each run, or a thread it re-prompts) or a script run
// here, whose output can wake an agent. What's due starts on the minute's
// tick, or a timer between ticks (runner.ts); events a service sends,
// hooks.ts, and Flux's issues, flux.ts; what's kept is store.ts;
// making and changing them, and what an agent may make, edit.ts; the
// command line cli.ts, the page page.tsx.
import { hook, rpc, schedule, ui } from "swarm";
import { describeCron } from "./cron";
import { registerCli } from "./cli";
import { registerPage, syncNav } from "./page";
import { learnProjects, state } from "./parts";
import { registerThread, syncBadges } from "./thread";
import { arm, clock, settle, tick, turnEnded } from "./runner";
import { automations, listeners, load } from "./store";
import { registerRoute, settleWaiting } from "./hooks";
import { syncFlux } from "./flux";

export async function activate() {
	ui.tracked();
	registerCli();
	registerPage();
	registerThread();
	// Events a service sends: its route, registered as it starts.
	registerRoute();
	hook("turnEnd", (p) => turnEnded(p.thread, p.reason, p.error));
	// Another plugin may read which automations there are, or those that re-prompt a thread (target): a bot's page lists what wakes it.
	try {
		rpc.handle("list", (input: { target?: unknown }) => {
			const target = typeof input?.target === "string" ? input.target : "";
			return [...automations.values()]
				.filter((a) => !target || a.target === target)
				.map((a) => ({ id: a.id, name: a.name, schedule: a.cron ? describeCron(a.cron) : "Once", state: state(a), nextAt: a.enabled ? a.nextAt : null, target: a.target ?? null, href: `swarm://plugin/automations/a/${a.id}` }));
		});
	} catch {
		// Not granted rpc (it's optional, and an update from 0.1.5 hasn't it yet): the rest of Automations still runs.
	}
	schedule("tick", "* * * * *", async () => {
		tick();
		await learnProjects();
	});
	await load();
	listeners.push(syncNav, syncBadges, arm, syncFlux);
	syncNav();
	syncBadges();
	await learnProjects();
	await settle();
	await settleWaiting();
	// A Flux issue: Flux is asked while an automation waits for one.
	syncFlux();
	void clock();
	tick();
}
