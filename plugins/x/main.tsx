// X: growing on X with agents, without X's paid API.
//
// - Its page of the rail (page.tsx and the views): Home, Drafts,
//   Opportunities, Calendar, Performance, Crew and the Playbook; each
//   account and each watch.
// - Reading X (grok.ts, sweep.ts): Grok Build's X tools on the user's Grok
//   plan, headless, at the Playbook's hours: followers, the user's posts and
//   their counts, mentions, and each watch's searches, judged against the
//   Playbook.
// - Posting (post.ts): the user's, always. Post opens X's compose page with
//   the draft written and its picture on the clipboard.
// - For agents (cli.ts, skills/, directive.tsx): swarm x …, drafts left for
//   the user, ::x{draft=…} cards in a reply.
// - What's kept (db.ts, playbook.ts): the plugin's SQLite database, and the
//   Playbook in its storage.
import { ui } from "swarm";
import { registerCli } from "./cli";
import { followClock } from "./clock";
import { registerDirective } from "./directive";
import { undismiss } from "./opps";
import { renderPage } from "./page";
import { onPicture } from "./pictures";
import { PAGE, reload, syncNav } from "./store";
import { matchPosted, startSchedules } from "./sweep";

export function activate() {
	followClock();
	registerCli();
	ui.shareIcon({ id: "logo", path: "icons/x.svg" });
	ui.shareIcon({ id: "grok", path: "icons/grok.svg" });
	ui.shareIcon({ id: "back", path: "icons/back.svg" });
	ui.nav({ id: PAGE, title: "X", icon: "x:logo", order: 53, fill: true, bare: true, sections: true, head: true, items: [], render: renderPage });
	registerDirective();
	ui.command({ id: "undismiss", title: "Bring back an opportunity", palette: false, run: (ctx) => undismiss(ctx.value) });
	// The sidebar shows an account's picture as it arrives.
	onPicture(syncNav);
	startSchedules();
	void reload().then(async () => {
		await matchPosted();
		syncNav();
	});
}
