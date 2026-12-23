// Design: designs drawn by the agents on a canvas beside each thread, as
// Synara Design and Claude Code's /design have them. A design is frames
// (artboards) of static HTML and CSS; the canvas (stage.txt) is a page
// in the user's window, its own web view, live in the panel (engine.ts),
// or, with no window open, in a headless Chromium on the machine the
// agents work on (chromium.ts), whose picture the window draws in a
// framebuffer. The user pans, zooms, selects, edits and comments there. The
// agents draw and revise through tools (tools.ts) and the command line
// (cli.ts), both the same actions (ops.ts); what's kept is the plugin's
// own database (store.ts).
import { call, hook, on, settings, ui } from "swarm";
import { registerCli } from "./cli";
import { choiceLines, drawing as choices, keepAll, restoreChoices, forgetChoices, withMessage } from "./choose";
import { choiceCard } from "./choosing";
import { relook, retry, shutdown, sweep, timing } from "./engine";
import * as ops from "./ops";
import * as store from "./store";
import { registerTools } from "./tools";
import { contextAction, contextSummary, page, panel, selected, turnCard } from "./view";

let sweeping: ReturnType<typeof setInterval> | undefined;

export async function activate() {
	await store.open();
	registerTools();
	registerCli();
	ops.drawing.card = turnCard;
	ops.choosing.lines = choiceLines;
	choices.card = choiceCard;

	ui.panel({ id: "design", title: "Design", icon: "brush", render: (ctx) => panel(ctx.thread, ctx.args.compact === "1") });
	ui.nav({ id: "design", title: "Design", icon: "brush", fill: true, bare: true, head: true, render: (ctx) => page(ctx.args.path ?? "", ctx.args.slot ?? "", ctx.args.compact === "1") });
	ui.context({ id: "selection", title: "Design", icon: "brush", summary: (ctx) => contextSummary(ctx.thread), action: (ctx) => contextAction(ctx.thread) });
	ui.command({
		id: "design",
		title: "Design",
		detail: "Have the agent draw it on this thread's canvas",
		icon: "brush",
		slash: true,
		thread: true,
		hint: "what to design",
		run: ({ text }) => {
			const brief = text.trim();
			if (!brief) {
				ui.toast("Say what to design: /design a settings screen for a mobile banking app");
				return;
			}
			return `Design ${brief}\n\nUse the design skill: draw it as frames on this thread's design canvas with the design tools, and show me a picture of each frame when it's done.`;
		},
	});

	// What's selected on the thread's canvas goes with the user's message, for the agent alone.
	try {
		hook("message", ({ thread, from, plugin, swarm }) => {
			// Picks ready to send go with the user's own message, not with an agent's or a plugin's.
			const picked = from || plugin || swarm ? "" : withMessage(thread);
			const x = selected(thread);
			if (!x) return picked ? { context: picked } : undefined;
			return { context: `${picked ? `${picked}\n\n` : ""}On this thread's design canvas ("${x.work.title}", design ${x.work.id}), the user has selected ${ops.describeSelection(x.sel)}. Their message is likely about it: design_read and design_edit take those ids.` };
		});
	} catch (e) {
		// Not granted to see messages first: the agent reads the selection with design_status.
		console.warn(`the selection won't go with messages: ${e instanceof Error ? e.message : e}`);
	}

	// The threads deleted while the plugin was off take their links and turns with them.
	try {
		const alive = new Set((await call("Threads", {})).map((t) => t.id));
		for (const w of [...store.list(), ...store.list({ archived: true })]) for (const t of store.threadsOf(w.id)) if (!alive.has(t)) await store.forgetThread(t);
	} catch {
		// Not granted to see the threads: every link stays.
	}
	await ops.restoreCards();
	restoreChoices();
	on("event", (e) => {
		ops.onEvent(e);
		if (e.type === "thread.deleted") forgetChoices();
	});

	let chromium = `${settings.get("chromePath")}|${settings.get("sandbox")}`;
	settings.onChange(() => {
		// The canvas's look shows at once. Another Chromium, or its sandbox: this one stops, and the next canvas starts that one.
		relook();
		const now = `${settings.get("chromePath")}|${settings.get("sandbox")}`;
		if (now !== chromium) {
			chromium = now;
			void shutdown().then(retry);
		} else retry();
	});
	sweeping = setInterval(() => sweep(), timing.probe);
}

export async function deactivate() {
	if (sweeping) clearInterval(sweeping);
	await keepAll();
	await shutdown(true);
}
