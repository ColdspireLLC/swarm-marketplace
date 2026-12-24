// What the plugin does as itself, whoever's agent it's for. Swarm holds
// what a plugin does to who caused it: an agent on another machine runs no
// program on this computer, nor opens a connection on it. The Chromium that
// thread's pages run in here is Browser's to start all the same, held to
// that machine's network (guard, in browser.ts): so it's started by a loop
// of the plugin's own, which an agent's call only wakes. Nothing goes
// through here that takes a path, a program or an address of the agent's.

type Job = { run: () => Promise<void> };
const jobs: Job[] = [];
let wake = () => {};
let working = false;

/** The loop: started as the plugin is, by nobody. */
export function startOwn() {
	if (working) return;
	working = true;
	void (async () => {
		for (;;) {
			for (let j = jobs.shift(); j; j = jobs.shift()) void j.run();
			await new Promise<void>((r) => (wake = r));
		}
	})();
}

/** Has the plugin do fn, and tells what came of it. */
export function own<T>(fn: () => Promise<T>): Promise<T> {
	return new Promise<T>((resolve, reject) => {
		jobs.push({ run: () => fn().then(resolve, reject) });
		wake();
	});
}
