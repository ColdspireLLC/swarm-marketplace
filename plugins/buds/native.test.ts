import { test, expect, type T } from "swarm/test";
async function seedTeam(t: T) {
	const profiles = JSON.parse((await t.run("templates")).stdout);
	expect((await t.run("save", "--team", JSON.stringify({ revision: 0, profiles }))).code).toBe(0);
}

test("native sidebar reviews assignments before launching the coordinated request", async (t) => {
	await seedTeam(t);
	const seed = await t.thread("say ready");
	await seed.idle();
	const w = await t.window();
	await w.click("Buds");
	await w.see("Prepare release notes");
	await w.click("New request");
	await w.click("Select fig");
	await w.see("Remove fig");
	await w.click("Remove fig");
	await w.gone("Remove fig");
	await w.click("Ask for anything, or @mention a teammate…");
	await w.screenshot("Buds-home");
	await w.click("Attach images");
	await w.see("Add pictures");
	await w.screenshot("Buds-picker");
	await w.click("Cancel");
	await w.gone("Add pictures");
	await w.dark(true);
	await w.screenshot("Buds-dark");
	await w.dark(false);
	await w.click("Ask for anything, or @mention a teammate…");
	await w.type("Please ask @fig for sources");
	await w.see("Mentioned fig");
	await w.gone("Team lead miso");
	await w.key("Enter");
	await w.see("Check each assignment before starting work.");
	await w.key("Escape");
	await w.gone("Check each assignment before starting work.");
	await w.see("Mentioned fig");
	await w.click("Ask for anything, or @mention a teammate…");
	await w.key("Mod+A");
	await w.key("Backspace");
	await w.gone("Remove fig");
	await w.click("Prepare release notes");
	await w.see("Remove lulu", { timeout: 3000 });
	await w.click("Ask for anything, or @mention a teammate…", { timeout: 2000 });
	await w.key("Mod+A");
	await w.type("say Draft announcement for release notes");
	await w.click("Worktree options");
	await w.click("Current checkout");
	await w.click("Ask for anything, or @mention a teammate…");
	await w.key("Enter");
	await w.see("Edits in a shared checkout can conflict.");
	await w.click("Separate specialist worktrees");
	await w.gone("Edits in a shared checkout can conflict.");
	await w.see("Verify and combine automatically", { timeout: 3000 });
	await w.see("say Draft announcement for release notes", { timeout: 2000 });
	expect(JSON.parse((await t.run("history")).stdout).length).toBe(0);
	for (const [person, task] of [
		["fig", "Check merged changes"],
		["lulu", "Write release notes"],
		["pip", "Verify the draft"],
	]) {
		await w.click(person + " focus (optional)");
		await w.key("Mod+A");
		await w.type(task);
	}
	await w.screenshot("Buds-review");
	await w.click("Start 4 threads");
	// This drives four demo threads, with the verifier and lead waiting for earlier replies.
	await t.until(async () => JSON.parse((await t.run("history")).stdout).some((j: { stage: string }) => j.stage === "Recap ready"), {
		what: "the native request's verified recap",
	});
	await w.see("Needs review", { timeout: 3000 });
	await w.see("Work threads", { timeout: 3000 });
	await w.see("Draft by lulu");
	await w.screenshot("Buds-group");
	await w.click("Combine replies");
	await w.see("Start recap");
	await w.click("Combine replies");
	await w.gone("Start recap");
	await w.click("Review draft");
	await w.see("See verification");
	await w.see("Only you can approve");
	await w.screenshot("Buds-group-draft");
	await w.click("Conversation");
	await w.see("Work threads");
	await w.click("New request");
	await w.see("Prepare release notes");
	await w.gone("Remove lulu", { timeout: 2500 });
	await w.resize(776, 710);
	await w.screenshot("Buds-narrow");
});
test("native Bud profile saves the selected appearance and retains it across reload", async (t) => {
	await seedTeam(t);
	const w = await t.window();
	await w.click("Buds");
	await w.see("Prepare release notes");
	await t.until(async () => (await w.has("Buds menu")) || (await w.has("Manage team")), { what: "team controls" });
	if (await w.has("Buds menu")) await w.click("Buds menu");
	await w.click("Manage team");
	await w.see("Play together");
	await w.screenshot("Buds-team");
	await w.click("Edit maple");
	await w.see("Save changes");
	await w.screenshot("Buds-profile");
	await w.click("Edit look");
	await w.see("Eyes");
	await w.screenshot("Buds-edit");
	await w.click("Eyes");
	await w.see("Bright");
	await w.screenshot("Buds-eyes");
	await w.click("Glasses");
	await w.see("Shades");
	await w.click("Accessories");
	await w.see("Scarf");
	await w.click("Gallery");
	await w.see("Customize your bot");
	await w.click("Bud settings");
	await w.click("Motion");
	await w.click("Thinking");
	await w.see("maple cue");
	await w.screenshot("Buds-thinking");
	await w.click("Wardrobe");
	await w.see("Seasonal looks");
	await w.screenshot("Buds-wardrobe");
	await w.click("Appearance");
	await w.see("Reindeer");
	await w.screenshot("Buds-custom");
	await w.click("Next Pets");
	await w.see("Red panda");
	await w.click("Previous Pets");
	await w.click("Fox");
	await w.click("Undo");
	await w.click("Redo");
	await w.see("Preview Fox");
	await w.dark(true);
	await w.screenshot("Buds-fox");
	await w.resize(790, 740);
	await w.screenshot("Buds-compact");
	await w.resize(1280, 820);
	await w.click("Save changes");
	await w.see("Play together");
	await t.reload();
	expect(JSON.parse((await t.run("list")).stdout).profiles[0].shape).toBe(19);
});
test("native recent request opens the correct conversation and draft", async (t) => {
	await seedTeam(t);
	const seed = await t.thread("say ready"),
		{ project } = await seed.idle();
	const result = await t.run("request", "--names", "lulu", "--project", project, "--task", "say Release notes ready");
	const id = JSON.parse(result.stdout).threads[0];
	await t.until(async () => (await t.call("ThreadInfo", { thread: id })).lastStop === "end_turn");
	const w = await t.window();
	await w.click("Buds");
	await w.see("Prepare release notes");
	await w.click("say Release notes ready");
	await w.see("Review draft");
	await w.screenshot("Buds-room");
	await w.click("Ask a follow-up…");
	await w.type("@lu");
	await w.see("@lulu");
	await w.key("Tab");
	await t.until(async () => (await w.value("Ask a follow-up…")).trim() === "@lulu", {
		what: "completing the participant name",
		timeout: 2200,
	});
	await w.click("Ask a follow-up…");
	await w.key("Mod+A");
	await w.key("Backspace");
	await w.click("Review draft");
	await w.see("Edit draft");
	await w.screenshot("Buds-draft");
	await w.click("Edit draft");
	await w.see("Preview");
	await w.click("Draft");
	await w.key("Mod+A");
	await w.type("Release notes ready to share");
	await w.click("Preview");
	await w.see("Release notes ready to share");
	await w.click("Copy draft");
	await t.until(async () => (await w.clipboard()).includes("Release notes ready to share"), { what: "copy of the selected reply" });
	await w.click("Conversation");
	await w.click("Hand off");
	await w.click("Handoff instructions");
	await w.type("Check the release notes");
	await w.click("Start handoff");
	await w.see("Open handoff from lulu", { timeout: 3000 });
	await w.screenshot("Buds-handoff");
	await w.click("Open handoff from lulu");
	await w.see("Review draft");
	await w.click("Ask a follow-up…");
	await w.type("say Second question");
	await w.key("Shift+Enter");
	await w.type("continued");
	await t.until(async () => (await w.value("Ask a follow-up…")).includes("\ncontinued"), { timeout: 2200, what: "continued text" });
	await w.key("Enter");
	await t.until(
		async () => {
			const { rows } = JSON.parse((await t.run("conversation", "--thread", id)).stdout);
			return rows[0].items.some((m: { kind: string; text: string }) => m.kind === "user" && m.text === "say Second question\ncontinued");
		},
		{ what: "the original thread receiving the two lines as one user message" },
	);
	await t.until(async () => (await w.value("Ask a follow-up…")) === "", { timeout: 2200, what: "cleared composer" });
});
test("native memory editor shares only with the selected project teammates", async (t) => {
	await seedTeam(t);
	const seed = await t.thread("say ready");
	const { project } = await seed.idle();
	const w = await t.window();
	await w.click("Buds");
	await w.see("Prepare release notes");
	await t.until(async () => (await w.has("Buds menu")) || (await w.has("Manage team")), { what: "team controls" });
	if (await w.has("Buds menu")) await w.click("Buds menu");
	await w.click("Manage team");
	await w.click("Shared memory");
	await w.see("Save shared memory");
	await w.click("Project preferences");
	await w.type("Confirm release dates.");
	await w.click("Share with maple");
	await w.screenshot("Buds-memory");
	await w.click("Save shared memory", { timeout: 2000 });
	await w.see("Team memory saved", { timeout: 2000 });
	const result = await t.run("shared", "--project", project);
	const shared = JSON.parse(result.stdout);
	expect(shared.ids.length).toBe(1);
	expect(shared.text).toBe("Confirm release dates.");
	await w.click("Routines");
	await w.see("Schedule task");
	await w.screenshot("Buds-routines");
	await w.click("Tools and access");
	await w.see("Agent providers");
	await w.screenshot("Buds-access");
});
test("first launch creates only the profile chosen and saved by the user", async (t) => {
	const list = async () => JSON.parse((await t.run("list")).stdout).profiles;
	expect((await list()).length).toBe(0);
	const w = await t.window();
	await w.click("Buds");
	await w.see("Create your first Bud");
	await w.screenshot("Buds-welcome");
	await w.click("Start with maple");
	await w.see("Name");
	await w.screenshot("Buds-add");
	await w.click("Appearance");
	await w.see("Customize your bot");
	await w.click("Fox");
	await w.click("Apply look");
	await w.see("Name");
	expect((await list()).length).toBe(0);
	await w.click("Save changes");
	await w.see("New request");
	await t.until(async () => (await list()).length === 1);
	await t.reload();
	expect((await list())[0].shape).toBe(19);
	expect((await list()).map((p: { name: string }) => p.name)).toEqual(["maple"]);
});
