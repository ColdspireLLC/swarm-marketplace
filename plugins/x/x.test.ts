import { expect, test } from "swarm/test";
import { AVATAR, grok, post } from "./fake";

// The flow a user goes through, in one window: setup (an account added,
// Start), the first sweep through Grok finding followers, posts and a
// conversation worth joining, a reply of their own written, and the sweep
// after it's posted on X finding it, with no link pasted back. (Post's
// link, which opens X, is intent.fake.test.ts's: clicking it in a test
// window needs a Swarm newer than the release this is checked against.)
// A window takes some seconds.
test("setup, a sweep, a reply posted and found again", async (t) => {
	const g = await grok(t);
	const w = await t.window();
	await w.resize(1440, 960);
	await w.click("X");
	await w.see("Grow on X with your agents");
	await w.see("Ready");
	await w.click("@handle, or a link to the profile");
	await w.type("https://x.com/swarmdotdev");
	await w.click("Add");
	await w.see("@swarmdotdev");
	await w.click("Make a growth Bud");
	await w.screenshot("x-setup");
	await w.click("Start");

	// The first sweep: the account's followers and posts, and Maya's mention, which asks for what Swarm does.
	await w.see("Needs you");
	await w.see("2,418", { timeout: 20_000 });
	await w.see("Looking for you");
	// Its profile picture, read with it, is its mark in the sidebar.
	expect(JSON.parse((await t.run("accounts", "--json")).stdout)[0].avatar).toBe(AVATAR);
	await w.screenshot("x-home", { delay: 300 });

	await w.click("Opportunities");
	await w.see("Write my own");
	await w.see("Asks for exactly what Swarm does; no good answer yet.");
	await w.screenshot("x-opportunities");
	const pages: [string, string][] = [["Performance", "Top posts"], ["Calendar", "Nothing planned"], ["Crew", "Hand X work to an agent"], ["Playbook", "Who you're for"]];
	for (const [page, shows] of pages) {
		await w.click(page);
		await w.see(shows);
		await w.screenshot(`x-${page.toLowerCase()}`);
	}
	await w.click("Opportunities");
	await w.click("Write my own");
	await w.click("Reply");
	await w.see("Replying to");
	await w.click("What's happening?");
	await w.type("Swarm: every agent gets its own thread and worktree, and the sidebar says which need you.");
	await w.see("Save your changes before posting.");
	await w.click("Save");
	await w.gone("Save your changes before posting.");
	await w.screenshot("x-draft");
	// The user posted it on X; the next sweep finds it by its text.
	g.posts.swarmdotdev!.unshift(post("1003", "swarmdotdev", "@mayabuilds Swarm: every agent gets its own thread and worktree, and the sidebar says which need you.", 0.1, { views: 80 }));
	await g.set();
	expect((await t.run("sweep")).code).toBe(0);
	await w.see("Posted", { timeout: 10_000 });
	const shown = await t.run("drafts", "--all", "--json");
	const d = JSON.parse(shown.stdout).find((x: any) => x.kind === "reply");
	expect(d.status).toBe("posted");
	expect(d.posted).toEqual(["1003"]);
	expect(d.replyTo).toBe("2001");

	// On a phone: the same page, Home first. Where the drawer has the
	// page's sidebar beside the places (UI format 46), the views are its,
	// and the bar's end has Sweep now and New draft; on an older Swarm, a
	// More menu there lists them.
	const drawer = (t.uiFormat ?? 0) >= 46;
	const go = async (view: string) => {
		await w.click(drawer ? "Menu" : "More");
		await w.click(view);
	};
	await w.resize(402, 874);
	// Back through the pages opened: to X's own place, or the threads.
	for (let i = 0; i < 6 && !(await w.has("Menu")); i++) await w.click("Back");
	if (!drawer) {
		await w.click("Menu");
		await w.click("Threads");
		await w.click("Menu");
		await w.click("X");
	}
	await go("Home");
	await w.see("This week");
	if (drawer) {
		// The drawer went in as Home was chosen; nothing in the bar lists the views again.
		await w.gone("Opportunities");
		await w.see("Sweep now: read X through Grok");
		await w.see("New draft");
		expect(await w.has("More")).toBe(false);
	} else await w.see("More");
	await w.screenshot("x-phone-home", { delay: 300 });
	// Each view, at a phone's width.
	const views: [string, string][] = [["Opportunities", "Watch something"], ["Calendar", "Nothing planned"], ["Performance", "Top posts"], ["Crew", "Hand X work to an agent"], ["Playbook", "Who you're for"]];
	for (const [view, shows] of views) {
		await go(view);
		await w.see(shows);
		await w.screenshot(`x-phone-${view.toLowerCase()}`, { delay: 300 });
	}
	await w.dark(true);
	await go("Drafts");
	await w.see("No drafts yet");
	await w.click("Posted");
	await w.see("Reply to @mayabuilds");
	await w.click("Reply to @mayabuilds");
	await w.see("Replying to");
	await w.screenshot("x-phone-draft-dark", { delay: 300 });
	await w.screenshot("x-drafts-dark");
});

// What agents do: read the Playbook, leave a post and a thread (its
// pictures by the Markdown that names them), refused past 280 characters;
// a Playbook change from an agent waits for the user's Allow.
test("agents leave drafts with swarm x; a Playbook change asks the user", async (t) => {
	await grok(t);
	await t.run("accounts", "add", "swarmdotdev");
	const book = await t.run("playbook");
	expect(book.stdout).toContain("@swarmdotdev");
	expect(book.stdout).toContain("Post: never. The user posts every draft.");

	const one = await t.run("draft", "Swarm 0.12 is out.", "--at", "tomorrow 15:00");
	expect(one.code).toBe(0);
	expect(one.stdout).toMatch(/::x\{draft="d_[a-z0-9]+"\}/);
	const long = await t.run("draft", "x".repeat(281));
	expect(long.code).not.toBe(0);
	expect(long.stderr).toContain("281 characters; X takes 280");
	const thread = await t.run("thread", "--text", "First post\n---\nSecond post\n---\nThird post");
	expect(thread.stdout).toContain("a thread of 3 posts");
	const list = JSON.parse((await t.run("drafts", "--json")).stdout);
	expect(list.map((d: any) => d.kind).sort()).toEqual(["post", "thread"]);
	expect(list.find((d: any) => d.kind === "post").status).toBe("scheduled");

	// From an agent's thread, the Playbook's rule waits for the user.
	const th = await t.thread("say on it");
	await th.idle();
	const asked = t.runIn(th, "playbook", "rule", "Show the thing", "--detail", "A clip beats a paragraph");
	const w = await t.window();
	await w.show(th);
	await w.see("Change X's Playbook");
	await w.click("Allow");
	expect((await asked).code).toBe(0);
	expect((await t.run("playbook")).stdout).toContain("Show the thing: A clip beats a paragraph");
});

// A draft an agent shows in its reply, as the card its ::x line draws:
// what it replies to, its account and text, and Post, stacked, on a phone
// as on a desktop.
test("a draft's card in a thread, on a phone and a desktop", async (t) => {
	await grok(t);
	await t.run("accounts", "add", "swarmdotdev");
	expect((await t.run("sweep")).code).toBe(0);
	const made = await t.run("draft", "thanks, appreciate you taking a look", "--reply-to", "2001");
	const card = made.stdout.split("\n").find((l) => l.startsWith("::x{"))!;
	const th = await t.thread(`say I drafted a reply for you to post:\n\n${card}`);
	await th.idle();
	const w = await t.window();
	await w.resize(402, 874);
	await w.show(th);
	await w.see("thanks, appreciate you taking a look");
	await w.see("Replying to @mayabuilds: what are people using to run 5+ coding agents at once? tmux is not it");
	await w.see("Post");
	await w.screenshot("x-card-phone", { delay: 300 });
	await w.dark(true);
	await w.screenshot("x-card-phone-dark", { delay: 300 });
	await w.dark(false);
	await w.resize(1280, 820);
	await w.see("Edit");
	await w.screenshot("x-card-desktop", { delay: 300 });
});
