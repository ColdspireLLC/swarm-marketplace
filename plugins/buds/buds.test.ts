import { expect, test } from "swarm/test";
import { lookCode, parseLook, withAppearance } from "./validation";
import { due, visualTeam } from "./activity";
import { clip, modelName, summary } from "./bot/text";
import { STATE, stepState } from "./bot/steps";

type T = Parameters<Parameters<typeof test>[1]>[0];

/** The demo agent says what follows "say ", and a message's context comes after it: a reply shows what the agent was told. */
async function reply(t: T, thread: string, text: string): Promise<string> {
	const before = (await t.call("ThreadInfo", { thread })).turns;
	await t.call("Tell", { thread, text });
	const said = await t.until(
		async () => {
			const i = await t.call("ThreadInfo", { thread });
			return i.turns > before && i.status === "idle" ? (i.lastReply ?? "") : null;
		},
		{ what: `${thread}'s reply to ${text}` },
	);
	return said ?? "";
}

type Shown = {
	id: string;
	thread: string;
	project: string;
	approval: string;
	rules: string;
	area: string;
	role: string;
	webhook: boolean;
	questions: { id: string; question: string; options: string[]; recommended: string[] }[];
};

async function bud(t: T, name: string): Promise<Shown> {
	return JSON.parse((await t.run("show", name, "--json")).stdout);
}

const idle = (t: T, thread: string) => t.until(async () => (await t.call("ThreadInfo", { thread })).status === "idle", { what: `${thread} idle` });
const textOf = async (t: T, thread: string) => (await t.call("Thread", { thread })).thread!.items.map((i) => i?.text ?? "").join("\n");

// What a step shows a Bud doing: its own Swarm commands and a look at
// git are its thinking, not coding; a test is a test command, not any
// word "check" in a command.
test("what a step shows a Bud doing", () => {
	const run = (Input: string) => stepState("tool", { Kind: "execute", Input });
	expect([
		run("swarm buds notes --set 'Plan'"),
		run("swarm thread spawn --project p --worktree"),
		run("git status"),
		run("go test ./internal/gui"),
		run("python3 -m unittest -v"),
		run("cat > a.py <<'EOF'\nx = 1\nEOF\nnpm test"),
		run("npm run build"),
		stepState("tool", { Kind: "edit", Title: "Edit main.go" }),
		stepState("thought"),
	]).toEqual([
		STATE.thinking,
		STATE.thinking,
		STATE.thinking,
		STATE.testing,
		STATE.testing,
		STATE.testing,
		STATE.coding,
		STATE.coding,
		STATE.thinking,
	]);
});

test("a reply's summary and what's kept of a profile for drawing", () => {
	expect(["claude-opus-5-6", "claude-haiku-4-5-20251001", "claude-sonnet-5-6[1m]", "gpt-5.5", "grok-4.7", "demo-1", ""].map(modelName)).toEqual([
		"Opus 5.6",
		"Haiku 4.5",
		"Sonnet 5.6",
		"GPT 5.5",
		"Grok 4.7",
		"Demo 1",
		"",
	]);
	expect(summary("**Done.** The 0.11 notes are in CHANGELOG.md, ready for you.\n\n- one\n- two")).toEqual({
		title: "Done. The 0.11 notes are in CHANGELOG.md, ready for you.",
		detail: "one",
	});
	expect(summary("## Release notes ready for review\nTwelve changes are new.").title).toBe("Release notes ready for review");
	expect(summary("```\ncode only\n```").title).toBe("");
	expect(clip("word ".repeat(60), 40).length).toBeLessThan(41);
	const [shown] = visualTeam({
		revision: 0,
		profiles: [
			{
				name: "Maple",
				instructions: "private",
				memory: "private",
				tools: "private",
				rules: "private",
				looks: [],
				audioGear: 5,
				charm: 2,
				finish: "Knit",
			},
		],
	});
	expect(JSON.stringify(shown)).toBe('{"name":"Maple","audioGear":5,"charm":2,"finish":"Knit"}');
});

test("appearance codes carry only validated look fields and preserve legacy accessory fits", () => {
	const source = {
		name: "Private name",
		shape: 42,
		color: "#8f74ed",
		eyes: 5,
		extra: 3,
		ink: "auto",
		accent: "#ffbb24",
		rim: "#ffbb24",
		frames: 0,
		offsetX: 9,
		neck: 11,
		jacket: 3,
		jacketAngle: -12,
		instructions: "secret",
		itemStars: "neck.11",
		looks: [],
	};
	const decoded = parseLook(lookCode(source));
	expect([decoded.shape, decoded.neckOffsetX, decoded.jacketAngle, decoded.name, decoded.instructions, decoded.looks, decoded.itemStars]).toEqual([
		42,
		9,
		-12,
		undefined,
		undefined,
		undefined,
		undefined,
	]);
	expect(withAppearance({ ...source, neckOffsetX: 0 }).neckOffsetX).toBe(0);
	for (const bad of [{ role: "admin" }, { shape: 70 }, { offsetY: 200 }, { irisLeft: "invalid" }, { jacketScale: 0 }]) {
		let rejected = false;
		try {
			parseLook("buds1." + btoa(JSON.stringify({ ...decoded, ...bad })).replace(/=+$/, ""));
		} catch {
			rejected = true;
		}
		expect(rejected).toBe(true);
	}
});
// A Bud is a thread of its own, out of the sidebar in a folder of its own
// (no project, no worktree), in no project unless one's named, though
// there's one to take, told who it is (with
// what it owns and its profile's voice) and its drive as its messages go:
// whole as the drive changes and every few messages, a line and its
// crew's state between. Only it, or the user, changes its drive.
test("a Bud is told who it is and its drive, as it changes", async (t) => {
	const made = await t.run("create", "--name", "Fig", "--persona", "triage", "--owns", "The bug reports.", "--approval", "auto");
	expect(made.stdout).toMatch(/^Made Fig \(bud-[a-z0-9]+\): its thread is \S+\.\n$/);
	const b = await bud(t, "Fig");
	const info = await t.call("ThreadInfo", { thread: b.thread });
	expect([info.title, info.hidden, !!info.worktree, b.project, b.approval, b.role, b.area, b.webhook]).toEqual([
		"Fig",
		true,
		false,
		"",
		"auto",
		"Triage",
		"The bug reports.",
		false,
	]);
	expect(b.rules).toContain("reproduce it");
	await idle(t, b.thread);

	const memory = JSON.parse((await t.runIn(b.thread, "remember", "--text", "Investigate flaky uploads", "--json")).stdout)[0];
	expect(memory.repeats).toBe(1);
	expect(JSON.parse((await t.runIn(b.thread, "remember", "--text", "Investigate flaky uploads", "--json")).stdout)[0].repeats).toBe(2);
	expect((await reply(t, b.thread, "say testing")).includes("Investigate flaky uploads (seen 2 times)")).toBe(true);
	const quiet = await reply(t, b.thread, "say hi");
	expect(quiet).toContain("rules and notes are as last given");
	expect(quiet).toContain("(no crew threads open)");
	expect(quiet).not.toContain("[Buds: you are Fig");

	// Its context compacted, what it was given whole may be gone: its next
	// message gives it its drive whole again, not the digest.
	await t.call("Compact", { thread: b.thread });
	await idle(t, b.thread);
	const after = await reply(t, b.thread, "say again");
	expect(after).toContain("[Buds: you are Fig");
	expect(after).not.toContain("rules and notes are as last given");

	// Team memory reaches a Bud in no project too, kept for the Buds in none.
	expect((await t.run("memory", "--buds", "Fig", "--text", "Ship nothing on Fridays.")).stdout).toContain("For: Fig");
	expect((await t.runIn(b.thread, "rules", "--append", "Label every issue you touch.")).stdout).toMatch(/^Added to Fig's rules/);
	const told = await reply(t, b.thread, "say ok");
	expect(told).toContain("[Buds: you are Fig, Triage, a Bud");
	expect(told).toContain("What you own: The bug reports.");
	expect(told).toContain("Label every issue you touch.");
	expect(told).toContain("## Your notes");
	expect(told).toContain("Ship nothing on Fridays.");
	const page = await t.window();
	await page.click("Buds");
	await page.click("Team memory");
	await page.see(`${"Ship nothing on Fridays.".length} / 2,000`); // the notes kept, in its field

	// Another thread's agent reads them, but doesn't write them.
	const other = await t.thread("say Here.");

	expect((await t.runIn(other.id, "remember", "Fig", "--text", "not mine")).code).toBe(1);
	expect((await t.run("remember", "Fig", "--edit", memory.id, "--text", "Check upload retries")).code).toBe(0);

	// @-mentioned in a thread, it's @fig, its name, not its store's id; the
	// message tells that thread's agent who it is.
	const found = await t.call("MentionSearch", { trigger: "@", text: "fi", thread: other.id });
	const hit = found.hits.find((h: { title: string }) => h.title === "Fig");
	expect([hit?.provider, hit?.id]).toEqual(["bud", "fig"]);
	expect(await reply(t, other.id, "say Ask @bud:fig about it.")).toContain("The user mentioned Fig, a Bud");
	expect((await t.runIn(other, "rules", "Fig")).stdout).toContain("Label every issue");
	const refused = await t.runIn(other, "notes", "Fig", "--set", "mine now");
	expect([refused.code, refused.stderr.includes("Only Fig itself or the user")]).toEqual([1, true]);
	expect((await t.run("notes", "Fig", "--set", "x".repeat(20_000))).stderr).toContain("12000 at most");

	// Without its message hook, it isn't told who it is: it says so once its thread moves on unheard.
	await t.revoke("hook:message");
	await t.reload();
	expect(JSON.parse((await t.run("remember", "Fig", "--json")).stdout)[0].text).toBe("Check upload retries");
	expect((await t.run("remember", "Fig", "--forget", memory.id, "--json")).stdout.trim()).toBe("[]");
	await t.run("show", "Fig");
	await reply(t, b.thread, "say unheard");
	const warned = await t.until(
		async () => {
			const out = (await t.run("show", "Fig")).stdout;
			return out.includes("its message hook isn't granted") ? out : null;
		},
		{ what: "the missing hook said" },
	);
	expect(warned).toContain("Settings > Plugins > Buds");
});

// The crew is Swarm's family: a thread given to a Bud (the user's call
// alone) tells it as it finishes, is told the Bud's crew rules, and shows
// on its crew until it's let go.
test("a Bud's crew", async (t) => {
	await t.run("create", "--name", "Atlas", "--persona", "feature", "--owns", "The search feature.", "--project", "project", "--approval", "auto");
	const b = await bud(t, "Atlas");
	await idle(t, b.thread);
	const worker = await t.thread("say Working.");
	await worker.idle();

	const asked = await t.runIn(b.thread, "adopt", "Atlas", worker.id);
	expect([asked.code, asked.stderr.includes("Only the user")]).toEqual([1, true]);
	expect((await t.run("adopt", "Atlas", worker.id)).stdout).toBe(`Gave Atlas thread ${worker.id}.\n`);
	expect((await worker.info()).parent).toBe(b.thread);
	await t.until(async () => (await t.call("ThreadInfo", { thread: b.thread })).turns >= 2, { what: "Atlas told of its new crew" });
	expect(JSON.parse((await t.run("crew", "Atlas", "--json")).stdout).map((m: { id: string }) => m.id)).toEqual([worker.id]);

	await idle(t, b.thread);
	const heard = (await t.call("ThreadInfo", { thread: b.thread })).turns;
	const said = await reply(t, worker.id, "say on it");
	expect(said).toContain("[Buds: you're on Atlas's crew.");
	expect(said).toContain("Open a draft merge request when your piece works.");
	await t.until(
		async () => {
			const i = await t.call("ThreadInfo", { thread: b.thread });
			return i.turns > heard && i.status === "idle";
		},
		{ what: "Atlas told what its crew said" },
	);
	expect(await reply(t, b.thread, "say status")).toContain(`- ${worker.id} "`);

	// Its row opens its thread, drawn as Atlas's, in Buds; its panel shows it on its crew.
	const w = await t.window();
	await w.see("Chat with Atlas");
	await w.screenshot("buds-sidebar");
	await w.click("Chat with Atlas");
	await w.see("· Feature lead in project");
	await t.runIn(
		b.thread,
		"notes",
		"--set",
		"## Now\n- Review the upload pieces as they land\n- Tell the user when all three are green\n\n## Next\n- Resume after a dropped connection\n- A progress bar on phones\n\n## Done\n- The plan, agreed on Monday\n- Chunks of 8 MB, measured against 4 and 16\n- The server's part, merged\n",
	);
	await w.click("Show Atlas's panel");
	await w.see("Tell the user when all three are green");
	await w.see("say Working.");
	await w.screenshot("buds-crew");
	await w.click("say Working.");
	await w.gone("Loading…");
	await w.see("Message crew thread");
	await w.screenshot("buds-inspect");
	const previous = (await worker.info()).turns;
	await w.click("Message crew thread");
	await w.type("say Checked the upload.");
	await w.key("Enter");
	await t.until(async () => (await textOf(t, worker.id)).includes("say Checked the upload."), { what: "reply to the selected crew thread" });

	await t.until(
		async () => {
			const info = await worker.info();
			return info.turns > previous && info.status === "idle" && !!info.lastReply?.includes("Checked the upload.");
		},
		{ what: "the crew member replied" },
	);
	await t.until(async () => (await w.texts()).some((text) => text.startsWith("Checked the upload.")), {
		what: "the crew reply appeared in the panel, distinct from the outgoing message",
	});
	await w.see("say Working.");
	await w.screenshot("buds-conversation");
	await w.click("Back to crew");
	await w.see("Rules and notes");
	await w.click("Memory");
	await w.click("What should I remember?");
	await w.type("Resume uploads after a disconnect.");
	await w.click("Remember");
	await w.see("Edit memory");
	await w.screenshot("buds-memories");
	expect(JSON.parse((await t.run("remember", "Atlas", "--json")).stdout)[0].text).toBe("Resume uploads after a disconnect.");
	// Asked first, over the settings, which are there after.
	await w.click("Forget memory");
	await w.see("Forget this memory?");
	await w.click("Forget");
	await w.gone("Edit memory");
	await w.click("Remember something");
	await w.click("Close settings");

	expect((await t.runIn(b.thread, "release", worker.id)).stdout).toBe(`Atlas let thread ${worker.id} go.\n`);
	expect((await worker.info()).parent ?? "").toBe("");
	await t.until(async () => JSON.parse((await t.run("crew", "Atlas", "--json")).stdout).length === 0, { what: "the crew empty" });
});

// An agent's Bud may do no more than the agent; Buds make no Buds; what's
// the user's (deleting, the webhook, its name) stays theirs; a webhook's
// body reaches the Bud with the right key.
test("who may do what, and the webhook", async (t) => {
	const agent = await t.thread("say Here.", { approval: "auto" });
	expect((await t.runIn(agent, "create", "--name", "Helper", "--approval", "all", "--owns", "Help.")).code).toBe(0);
	const b = await bud(t, "Helper");
	expect(b.approval).toBe("auto");
	await idle(t, b.thread);

	const breed = await t.runIn(b.thread, "create", "--name", "Spawn");
	expect([breed.code, breed.stderr.includes("can't make Buds")]).toEqual([1, true]);
	expect((await t.runIn(agent, "delete", "Helper", "--yes")).stderr).toContain("Only the user");
	expect((await t.runIn(agent, "webhook", "Helper", "--on")).stderr).toContain("the user's");
	expect((await t.runIn(agent, "profile", "Helper", "--name", "Mine")).stderr).toContain("Only the user");

	const { code } = JSON.parse((await t.run("look", "Helper", "--json")).stdout);
	expect((await t.runIn(agent, "profile", "Helper", "--look", code)).stderr).toContain("Only the user");
	expect((await t.run("profile", "Helper", "--look", code)).code).toBe(0);
	expect((await t.run("look", "Helper")).stdout.trim()).toBe(code);

	// HTTP is optional, as the install dialog leaves it: Buds runs without it,
	// and where its webhook would be turned on says what it needs. Granted,
	// Swarm starts Buds again, and the webhook works (SWARM-501).
	await t.revoke("http", "mentions");
	expect((await t.run("webhook", "Helper", "--on")).stderr).toContain(
		"A Bud's webhook needs Buds' Receive HTTP requests permission. Grant it in Plugins, Buds, Permissions",
	);
	const w = await t.window();
	await w.panel(b.thread, "bud");
	await w.click("Helper's settings");
	await w.see("A webhook needs Buds' Receive HTTP requests permission.");
	await w.see("@Helper in a thread needs Buds' Suggest mentions permission.");
	await w.screenshot("buds-without-http", { delay: 600 });
	// The webhook's Grant… opens Buds' Permissions, for the user to tick HTTP
	// and save: Buds starts again with it. Swarm 0.12 opens it ticked; from
	// 0.13 the user ticks it (SWARM-540). All else is granted, so once it's
	// ticked the sheet offers Select none.
	await t.grant("mentions");
	await w.panel(b.thread, "bud");
	await w.click("Helper's settings");
	await w.see("A webhook needs Buds' Receive HTTP requests permission.");
	await w.click("Grant…");
	await w.see("What Buds may do");
	if (!(await w.has("Select none"))) {
		await w.scroll("Keep its own data", 0, 2000); // it's the last of a long list
		await w.click("Receive HTTP requests");
	}
	await w.see("Select none");
	await w.click("Save");
	await t.until(async () => ((await t.run("webhook", "Helper")).stdout.includes("webhook is off") ? true : null), { what: "HTTP granted" });
	const url = (await t.run("webhook", "Helper", "--on")).stdout.trim();
	const path = url.slice(url.indexOf("/hook"));
	expect((await t.http("POST", path.replace(/key=\w+/, "key=wrong"), { body: "nope" })).status).toBe(404);
	expect((await t.http("POST", path, { body: "Deploy of web failed: exit 2" })).status).toBe(202);
	await t.until(async () => ((await textOf(t, b.thread)).includes("Deploy of web failed") ? true : null), {
		what: "Helper told of the webhook",
	});
	expect(await textOf(t, b.thread)).toContain("a webhook sent you this");
	const fresh = (await t.run("webhook", "Helper", "--rotate")).stdout.trim();
	expect(fresh).not.toBe(url);
	expect((await t.http("POST", path, { body: "old" })).status).toBe(404);
	await t.run("webhook", "Helper", "--off");
	expect((await t.http("POST", fresh.slice(fresh.indexOf("/hook")), { body: "off" })).status).toBe(404);

	// A new name renames its thread.
	expect((await t.run("profile", "Helper", "--name", "Hawk", "--role", "Review")).stdout).toBe("Hawk, Review.\n");
	expect((await t.call("ThreadInfo", { thread: b.thread })).title).toBe("Hawk");

	// A thread of the user's made a Bud: a Bud of its own thread, told of it, with it on its crew.
	const old = await t.thread("say I was QA.", { approval: "auto" });
	await old.idle();
	expect((await t.runIn(agent, "promote", old.id)).stderr).toContain("Only the user");
	const promoted = (await t.run("promote", old.id, "--name", "QA", "--role", "QA agent", "--persona", "review")).stdout;
	const qa = await bud(t, "QA");
	expect(promoted).toBe(`QA is a Bud now: its thread is ${qa.thread}.\n`);
	expect([qa.thread !== old.id, qa.role, qa.rules.includes("Review for bugs first")]).toEqual([true, "QA agent", true]);
	expect((await old.info()).parent).toBe(qa.thread);
	await t.until(async () => ((await textOf(t, qa.thread)).includes(`You were made from my thread ${old.id}`) ? true : null), {
		what: "QA told of the thread it was made from",
	});
	await t.run("delete", "QA", "--yes");

	// A plain thread again: its character waits to be started; deleting it archives nothing more.
	expect((await t.run("demote", "Hawk", "--yes")).stdout).toBe("Hawk is a thread again.\n");
	expect((await t.run("list")).stdout).toContain("Hawk  (not started");
	expect((await t.run("delete", "Hawk", "--yes")).stdout).toBe("Deleted Hawk.\n");
	expect((await t.run("list")).stdout).toBe("No Buds.\n");
});

// A Bud asks the user from its own thread; it shows on the Team page and
// in the Inbox with its answers to tap, and the one tapped is told it.
test("a Bud asks, and the user answers on the Team page", async (t) => {
	await t.run("create", "--name", "Pip", "--persona", "review", "--owns", "The merge requests.", "--approval", "auto");
	await t.run("create", "--name", "Lulu", "--persona", "docs", "--owns", "The guides.", "--approval", "auto");
	const b = await bud(t, "Pip");
	await idle(t, b.thread);

	const other = await t.thread("say Here.");
	const refused = await t.runIn(other, "ask", "--question", "Merge it?", "--option", "Yes", "--option", "No");
	expect([refused.code, refused.stderr.includes("Only a Bud asks")]).toEqual([1, true]);
	expect((await t.runIn(b.thread, "ask", "--question", "Merge it?", "--option", "Yes")).stderr).toContain("two to four");
	// An answer it would pick, always: or that it's the user's alone.
	const which = ["ask", "--question", "Merge it?", "--option", "Yes", "--option", "No"] as const;
	expect((await t.runIn(b.thread, ...which)).stderr).toContain("which answer you recommend");
	expect((await t.runIn(b.thread, ...which, "--recommend", "Maybe")).stderr).toContain('recommend one of "Yes", "No"');
	expect((await t.runIn(b.thread, ...which, "--recommend", "Yes", "--recommend", "No")).stderr).toContain("--multiple");
	expect(
		(
			await t.runIn(
				b.thread,
				"ask",
				"--question",
				"!1391 is green and reviewed. Merge it into main?",
				"--context",
				"stress:linux passed 40 runs.",
				"--option",
				"Wait | It goes in with the next batch",
				"--option",
				"Merge | It ships with the next build",
				"--recommend",
				"merge",
			)
		).stdout,
	).toContain("Asked: it shows in your thread");
	expect((await bud(t, "Pip")).questions.map((q) => [q.options, q.recommended])).toEqual([[["Merge", "Wait"], ["Merge"]]]);
	expect((await t.notifications()).some((n) => n.title === "Pip" && n.text.startsWith("Asks:"))).toBe(true);

	const w = await t.window();
	await w.click("Buds");
	await w.see("!1391 is green and reviewed. Merge it into main?");
	await w.screenshot("buds-team", { delay: 600 });
	await w.dark(true);
	await w.screenshot("buds-team-dark", { delay: 300 });
	await w.dark(false);
	// Picked, not yet told: Answer sends it, with a note.
	await w.click("Merge (Recommended)");
	await w.click("Add a note");
	await w.see("Add a note for Pip");
	await w.type("Squash it.");
	expect((await bud(t, "Pip")).questions.length).toBe(1);
	await w.click("Answer");
	// Said as the user's reply, in the user's words: its agent is told what it answers with it.
	await t.until(async () => ((await textOf(t, b.thread)).includes("Merge\n\nSquash it.") ? true : null), {
		what: "Pip told the answer",
	});
	await w.gone("Add a note for Pip");
	expect((await bud(t, "Pip")).questions).toEqual([]);

	// The Inbox keeps it, answered, and what each said as its turn ended.
	await w.click("Inbox");
	await w.see("You: Merge. Squash it.");
	await w.screenshot("buds-inbox", { delay: 300 });
	const inbox = JSON.parse((await t.run("inbox", "--json")).stdout) as { kind: string; answer?: string }[];
	expect(inbox.find((i) => i.kind === "question")?.answer).toBe("Merge. Squash it.");

	// What it said, whole, and written back to there: the Bud is told it's back to that.
	await w.click("Pip: Done: NOTES.md now lists them.");
	await w.see("Run me again to add a line");
	await w.click("Reply to Pip");
	await w.type("say Good, keep it short.");
	await w.click("Send");
	await w.see("You: say Good, keep it short.");
	await w.screenshot("buds-inbox-reply", { delay: 300 });
	await t.until(async () => ((await textOf(t, b.thread)).includes("back to what you said") ? true : null), {
		what: "what's written back told as that",
	});
	await idle(t, b.thread);

	// A free answer, typed.
	await t.runIn(b.thread, "ask", "--question", "Which branch should I base the fix on?");
	await w.click("Team");
	await w.see("Which branch should I base the fix on?");
	await w.click("Answer Pip");
	await w.type("release/0.11");
	await w.key("Enter");
	await t.until(async () => ((await textOf(t, b.thread)).includes("release/0.11") ? true : null), { what: "the typed answer told" });
	// The user's own answer to one with options: typed under them.
	await t.runIn(b.thread, "ask", "--question", "Who reviews it?", "--option", "Lulu", "--option", "Me", "--recommend", "none");
	await w.see("Who reviews it?");
	await w.click("Or type your own answer");
	await w.type("Both of us");
	await w.screenshot("buds-team-own", { delay: 300 });
	await w.key("Enter");
	await t.until(async () => ((await textOf(t, b.thread)).includes("Both of us") ? true : null), { what: "the own answer told" });
	await w.gone("Or type your own answer");
	await w.click("Inbox");
	await w.click("Resolved");
	await w.see("You: Both of us");
	await w.click("Team");
	expect((await t.runIn(b.thread, "tell", "Lulu", "say Review the release guide.")).code).toBe(0);
	await w.see("Pip → Lulu");
	await w.screenshot("buds-briefing");
	await w.click("Pip → Lulu");
	await w.see("Handoff");
	await w.click("Pip");
	await w.click("Show Pip's panel");
	await w.click("Hand off to another Bud");
	await w.click("What should they take on?");
	await w.type("Check the rollout instructions.");
	await w.screenshot("buds-handoff");
	await w.click("Send brief");
	const lulu = await bud(t, "Lulu");
	await t.until(async () => (await textOf(t, lulu.thread)).includes("Check the rollout instructions."), { what: "brief delivered to Lulu" });
	expect((await bud(t, "Pip")).questions).toEqual([]);
});

// In its own thread, which its row opens: the question docked over its
// composer, answered there by a pick, by what's typed, or not at all.
test("a Bud asks in its thread, and the user answers there", async (t) => {
	await t.run("create", "--name", "Pip", "--persona", "review", "--owns", "The merge requests.", "--approval", "auto");
	const b = await bud(t, "Pip");
	await idle(t, b.thread);
	const other = await t.thread("say Here.");
	const w = await t.window();
	await w.click("Buds");
	await t.runIn(
		b.thread,
		"ask",
		"--question",
		"Ship the hotfix now?",
		"--context",
		"It's green on main and the release line.",
		"--option",
		"Ship | Out to everyone tonight",
		"--option",
		"Hold",
		"--option",
		"Prepare the server deploy, and ask me before anything of it goes live | Nothing changes for anyone until you say so",
		"--recommend",
		"Prepare the server deploy, and ask me before anything of it goes live",
	);
	await w.click("Pip");
	await w.see("Ship the hotfix now?");
	await w.screenshot("buds-thread", { delay: 600 });
	await w.dark(true);
	await w.screenshot("buds-thread-dark", { delay: 300 });
	await w.dark(false);
	await w.resize(390, 844);
	await w.click("Ship");
	await w.see("Add a note");
	await w.screenshot("buds-thread-phone-question", { delay: 600 });
	await w.resize(1280, 820);
	await w.see("Add a note");
	await w.click("Answer");
	await t.until(async () => ((await bud(t, "Pip")).questions.length === 0 ? true : null), { what: "answered in its thread" });
	// What the user writes to it while it asks answers all it asks, in one reply; what another thread tells it doesn't.
	await t.runIn(b.thread, "ask", "--question", "Tag it as 0.11.1?", "--option", "Tag it (Recommended)", "--option", "Not yet");
	await w.see("Tag it (Recommended)");
	await t.runIn(b.thread, "ask", "--question", "Write its notes?", "--option", "Write them", "--option", "Leave them", "--recommend", "Write them");
	await w.see("1 of 2");
	await t.call("Tell", { thread: b.thread, text: "say A note from elsewhere." });
	await idle(t, b.thread);
	const two = (await bud(t, "Pip")).questions;
	expect(two.map((q) => q.question)).toEqual(["Write its notes?", "Tag it as 0.11.1?"]);
	await w.screenshot("buds-thread-two", { delay: 300 });
	// The composer answers the one shown, in the user's words; the next is asked then.
	await w.click("Message");
	await w.type("say Yes, 0.11.1.");
	await w.key("Enter");
	await w.see("Write its notes?");
	await t.until(async () => ((await bud(t, "Pip")).questions.length === 1 ? true : null), { what: "the typed answer answered the one shown" });
	const told = `the user's answer to your question "Tag it as 0.11.1?" (${two[1]!.id})`;
	await t.until(async () => ((await textOf(t, b.thread)).includes(told) ? true : null), { what: "it's told what that answers" });
	await w.click("Write them (Recommended)");
	await w.click("Answer");
	await t.until(async () => ((await bud(t, "Pip")).questions.length === 0 ? true : null), { what: "the other answered" });
	await idle(t, b.thread);
	expect((await t.runIn(b.thread, "reopen", two[0]!.id)).stderr).toContain("The user answered that one itself");
	expect((await t.runIn(other, "reopen", two[0]!.id)).stderr).toContain("Only a Bud");
	// Several at once, as a list.
	await t.runIn(
		b.thread,
		"ask",
		"--question",
		"Which platforms first?",
		"--option",
		"Linux",
		"--option",
		"macOS",
		"--option",
		"Windows",
		"--recommend",
		"Linux",
		"--recommend",
		"macOS",
		"--multiple",
	);
	await w.see("Which platforms first?");
	await w.click("Linux (Recommended)");
	await w.click("Windows");
	await w.screenshot("buds-thread-several", { delay: 300 });
	await w.click("Answer");
	await t.until(async () => ((await textOf(t, b.thread)).includes("- Linux\n- Windows") ? true : null), { what: "the ones checked told" });
	// Skipped: it's told there's no answer, and what to do with none.
	await idle(t, b.thread);
	const skipped = (await t.runIn(b.thread, "ask", "--question", "say which colour?", "--json")).stdout;
	await w.see("say which colour?");
	await w.click("Skip");
	await t.until(async () => ((await textOf(t, b.thread)).includes("I'm skipping this question.") ? true : null), { what: "the skip told" });
	await t.until(
		async () =>
			(JSON.parse((await t.run("inbox", "--json")).stdout) as { id: string; answer?: string }[]).find((i) => i.id === JSON.parse(skipped).id)
				?.answer === "Skipped" || null,
		{ what: "kept as skipped" },
	);
	await w.resize(390, 844);
	await w.screenshot("buds-thread-phone", { delay: 600 });
});

// The agent is told what an answer answers with that answer's message,
// once, whatever comes before it; and one it read with swarm buds
// meanwhile doesn't come again as new (SWARM-544, SWARM-542).
test("an answer goes with its own message, once", async (t) => {
	await t.run("create", "--name", "Pip", "--persona", "review", "--owns", "The merge requests.", "--approval", "ask");
	const { thread } = await bud(t, "Pip");
	const ask = async (question: string) => JSON.parse((await t.runIn(thread, "ask", "--question", question, "--json")).stdout).id as string;
	const items = async () => (await t.call("Thread", { thread })).thread!.items;
	const sent = async (text: string) => (await items()).filter((i) => i?.kind === "user" && i.text === text);
	/** What its agent said to each message with text: the message as it got it. */
	const got = async (text: string) => (await items()).filter((i) => i?.kind === "assistant" && i.text?.startsWith(text)).map((i) => i!.text!);
	/** A turn that waits for the user to allow an edit, so what's sent meanwhile waits for it to end; and its end. */
	const busy = async (start = true) => {
		if (start) await t.call("Tell", { thread, text: "Look at the project." });
		await t.until(async () => (await t.call("ThreadInfo", { thread })).waiting === "permission", { what: "its turn waits" });
		return async () => {
			const p = (await items()).findLast((i) => i?.permission)!;
			await t.call("Answer", { thread, item: p.id, option: p.permission!.request!.Options!.find((o) => o!.Kind === "reject_once") });
			await idle(t, thread);
		};
	};

	// Answered as it works, with another message sent first and one after: only the answer's own says so.
	let end = await busy(false); // its first turn, on what it owns
	const merge = await ask("Merge !708?");
	await t.call("Tell", { thread, text: "say first", keep: true });
	await t.run("answer", merge, "say when green");
	await t.call("Tell", { thread, text: "say last", keep: true });
	await end();
	await t.until(async () => ((await got("last")).length ? true : null), { what: "all of them read" });
	await idle(t, thread);
	const about = `the user's answer to your question "Merge !708?" (${merge})`;
	expect((await Promise.all(["first", "when green", "last"].map(got))).map((r) => r.map((x) => x.includes(about)))).toEqual([
		[false],
		[true],
		[false],
	]);
	// Its message shows the user's words alone.
	expect((await sent("say when green")).length).toBe(1);

	// Read with swarm buds first: it's the agent's then, and its message is taken back.
	end = await busy();
	const tag = await ask("Tag it?");
	await t.run("answer", tag, "say go ahead");
	expect((await sent("say go ahead")).length).toBe(1);
	expect((await t.runIn(thread, "questions")).stdout).toBe(`${tag}  The user answered "Tag it?": say go ahead\n`);
	expect(await sent("say go ahead")).toEqual([]);
	expect((await t.runIn(thread, "questions")).stdout).toBe("No questions wait.\n");
	await end();
	expect(await got("go ahead")).toEqual([]);
	expect((JSON.parse((await t.run("inbox", "--json")).stdout) as { id: string; answer?: string }[]).find((i) => i.id === tag)?.answer).toBe(
		"say go ahead",
	);

	// The user's own message isn't Buds' to take back: it says the agent has it already.
	end = await busy();
	const notes = await ask("Write its notes?");
	const w = await t.window();
	await w.show(thread);
	await w.click("Message");
	await w.type("say keep them short");
	await w.key("Enter");
	await t.until(async () => ((await bud(t, "Pip")).questions.length === 0 ? true : null), {
		what: "answered as it's sent, the turn still under way",
	});
	// Asked since: not what the user wrote about.
	const since = await ask("Ship it?");
	expect((await t.runIn(thread, "questions")).stdout.split("\n")[0]).toBe(`${notes}  The user answered "Write its notes?": say keep them short`);
	await end();
	await t.until(async () => ((await got("keep them short")).length ? true : null), { what: "the user's message read" });
	const kept = await got("keep them short");
	expect([kept.length, kept[0]!.includes("you have this answer already"), kept[0]!.includes("Ship it?")]).toEqual([1, true, false]);
	expect((await bud(t, "Pip")).questions.map((q) => q.id)).toEqual([since]);

	// Told while another turn ends: the Inbox has the reply to the user, not what that turn said.
	const replies = async () =>
		(JSON.parse((await t.run("inbox", "--json")).stdout) as { kind: string; title: string }[]).filter((i) => i.kind === "reply").map((i) => i.title);
	const before = await replies();
	end = await busy();
	await t.run("tell", "Pip", "say all done");
	await end();
	await t.until(async () => ((await replies()).includes("all done") ? true : null), { what: "the reply to the user in the Inbox" });
	expect((await replies()).filter((r) => r !== "all done" && !before.includes(r))).toEqual([]);

	// Sent and taken back by the user before the agent had it: the question waits again.
	end = await busy();
	await t.run("answer", since, "say ship it");
	await t.call("Unqueue", { thread, item: (await sent("say ship it"))[0]!.id });
	await t.until(async () => ((await bud(t, "Pip")).questions.length === 1 ? true : null), { what: "it waits again" });
	await end();
});

// Made on the page: a persona to start from, Create, and its page shows
// it, its drive editable; the sidebar lists it once, under how it stands.
// A Bud not started (made a plain thread) starts again from its page.
test("making a Bud on the page, its page and its panel", async (t) => {
	const w = await t.window();
	await w.click("Buds");
	await w.see("Give an area to a Bud");
	await w.screenshot("buds-welcome", { delay: 600 });
	await w.click("Codebase health");
	await w.click("Change its look");
	await w.click("Brew");
	await w.click("Customize look");
	await w.see("Use this look");
	await w.click("Cancel");
	await w.see("Close New Bud");
	await w.screenshot("buds-new", { delay: 600 });
	await w.dark(true);
	await w.screenshot("buds-new-dark");
	await w.dark(false);
	// A draft keeps a layered outfit even when the active look changes.
	await w.click("Customize look");
	await w.click("Cosmic");
	await w.click("Saturn");
	await w.click("Extras");
	await w.click("Clothes");
	await w.click("Hoodie");
	await w.click("Favorite Hoodie");
	await w.click("Character");
	await w.click("Animals");
	await w.click("Penguin");
	await w.click("Extras");
	await w.click("Headwear");
	await w.click("Santa hat");
	await w.click("Neckwear");
	await w.click("Candy cane scarf");
	await w.click("Decorations");
	await w.click("Holly");
	await w.click("Knit");
	await w.click("Save this look");
	await w.click("No decorations");
	await w.click("Character");
	await w.click("Favorite Look 1");
	await w.click("Animals");
	await w.click("Chihuahua");
	await w.click("Colour");
	await w.click("Chocolate");
	await w.click("Keep when shuffling");
	await w.click("Character");
	await w.key("Escape");
	await w.click("Use this look");
	// The draft's shuffle must respect the lock and keep its saved looks.
	await w.see("Close New Bud");
	await w.click("Shuffle");
	await w.click("Create Bud"); // named for its role, as the user gave it none
	await w.see("Show Mochi's panel", { timeout: 15_000 });
	const b = await bud(t, "Mochi");
	expect([b.role, b.area.startsWith("Keeping this codebase healthy"), b.project]).toEqual(["Codebase health", true, ""]);
	await w.panel(b.thread, "bud");
	await w.click("Rules and notes");
	await w.click("Change look");
	await w.see("Unfavorite Look 1");
	await w.click("Colour");
	await w.see("Chihuahua coats");
	await w.click("Character");
	await w.click("Look 1");
	await w.click("Coding");
	await w.click("Researching");
	await w.see("Mochi, Researching");
	await w.click("Shuffle one category");
	await w.click("Shuffle eyes");
	await w.click("Undo");
	await w.click("Extras");
	await w.see("Saved outfits");
	await w.click("Clothes");
	await w.click("Favorites");
	await w.see("Hoodie");
	await w.click("Save look");
	await w.screenshot("buds-page", { delay: 600 });
	await w.dark(true);
	await w.screenshot("buds-page-dark", { delay: 300 });
	await w.dark(false);

	// Its notes, edited here.
	await w.click("Edit", {});
	await w.click("Its rules");
	await w.key("Mod+End");
	await w.type("\n- Look at the flaky upload test first.");
	await w.screenshot("buds-drive-edit");
	await w.click("Save");
	await t.until(async () => ((await bud(t, "Mochi")).rules.includes("flaky upload test") ? true : null), { what: "the rules saved" });

	// Its thread, with its panel beside it: it asks before acting, so its first turn waits on the user.
	await w.click("Close settings");
	await w.panel(b.thread, "bud");
	await w.see("No crew at work");
	await w.screenshot("buds-panel", { delay: 400 });
	await w.click("Manage");
	await w.click("Add a schedule…");
	await w.see("New schedule");
	await w.click("Thursday");
	await w.click("What Mochi does when it wakes");
	await w.type("Review open issues");
	await w.click("Add schedule");
	await w.see("Mon, Tue, Wed, Fri at 09:00");
	await w.screenshot("buds-schedule");
	await w.click("Edit schedule");
	await w.see("Save schedule");
	await w.click("Thursday");
	await w.click("Save schedule");
	await w.see("Weekdays at 09:00");
	expect(JSON.parse((await t.run("schedule", "Mochi", "--json")).stdout).map((w: { days: string }) => w.days)).toEqual(["Weekdays"]);
	await w.click("Close settings");
	await w.click("Mochi's settings");
	await w.see("Runs as");
	await w.screenshot("buds-profile");
	await w.click("Close settings");

	// Made a thread again, it waits to be started; started, it has a thread of its own again.
	await t.run("demote", "Mochi", "--yes");
	await w.click("Buds");
	await w.click("Mochi");
	await w.see("Start Mochi");
	await w.screenshot("buds-start", { delay: 400 });
	await w.click("Start Mochi");
	const again = await t.until(
		async () => {
			const out = JSON.parse((await t.run("list", "--json")).stdout) as { buds: { name: string; thread: string }[] };
			return out.buds.find((x) => x.name === "Mochi") ?? null;
		},
		{ what: "Mochi started again" },
	);
	expect(again!.thread).not.toBe(b.thread);

	// A role fills in the form, and leaves what the user wrote.
	await w.click("New Bud");
	await w.see("Create Bud");
	await w.type("Zed");
	await w.click("Change its look");
	await w.click("Bloom");
	await w.click("Choose a role");
	await w.click("Triage");
	// Swarm's own picker, under the row's value.
	await w.click("Permission mode");
	await w.click("Auto-accept edits");
	await w.screenshot("buds-new-picked", { delay: 400 });
	await w.click("Create Bud");
	const zed = await t.until(async () => ((await t.run("list")).stdout.includes("Zed") ? bud(t, "Zed") : null), { what: "Zed made" });
	expect([zed!.role, zed!.area.startsWith("What comes in"), zed!.rules.includes("reproduce it"), zed!.approval]).toEqual([
		"Triage",
		true,
		true,
		"edits",
	]);
	// Its look is the one picked before the role, and wears nothing of the role's own, a frog in a bow tie.
	const look = parseLook((await t.run("look", "Zed")).stdout.trim());
	expect([look.shape, look.neck]).toEqual([4, 0]);
	// Its thread opens with who it is, the brief Buds sent it there to read.
	await idle(t, zed!.thread);
	await w.resize(1280, 1400); // all of it in view
	await w.click("Show brief");
	await t.until(async () => (await w.texts()).some((x) => x.startsWith("What you own:") && x.includes("What comes in")), {
		what: "its brief, opened",
	});
});

// Stopped at a usage limit, a Bud carries on by itself: it says when, and
// doesn't ask for the user.
test("a Bud at a usage limit says when it carries on", async (t) => {
	await t.run("create", "--name", "Pip", "--persona", "review", "--approval", "auto");
	const b = await bud(t, "Pip");
	await idle(t, b.thread);
	const w = await t.window();
	await w.click("Buds");
	await t.call("Tell", { thread: b.thread, text: "limit" });
	await t.until(async () => (await w.texts()).some((x) => /^Resumes (today|tomorrow) \d\d:\d\d$/.test(x)), {
		what: "its row says when it carries on",
	});
	expect(await w.has("Needs you")).toBe(false);
	await w.click("Pip");
	await t.until(async () => (await w.texts()).some((x) => x.startsWith("Stopped at a usage limit. It carries on by itself")), {
		what: "its chat says why it stopped",
	});
	await w.screenshot("buds-limit", { delay: 500 });
});

// What wakes a Bud: a task told its thread at a time, on its days.
test("a Bud wakes on its schedule", async (t) => {
	await t.run("create", "--name", "Maple", "--persona", "planner", "--approval", "auto");
	const b = await bud(t, "Maple");
	await idle(t, b.thread);
	const clock = await t.clock();
	// What it's doing follows its thread: done a while after a turn, then idle.
	const doing = async () => JSON.parse((await t.run("show", "Maple", "--json")).stdout).doing;
	expect(await doing()).toBe("Done");
	await clock.advance(100_000);
	expect(await doing()).toBe("Idle");
	// Written to by another thread's agent, not the user: surprised a moment.
	const other = await t.thread("say Here.");
	await other.idle();
	await t.runIn(other.id, "tell", "Maple", "say Noted.");
	await t.until(async () => ((await doing()) === "Surprised" ? true : null), { what: "Maple surprised" });
	await clock.advance(6_000);
	await idle(t, b.thread);
	expect(await doing()).not.toBe("Surprised");
	// Its replies reach the user's inbox only where they answer the user:
	// not its first turn's, nor its answer to another thread.
	const replies = async () =>
		(JSON.parse((await t.run("inbox", "--json")).stdout) as { kind: string; title: string }[]).filter((i) => i.kind === "reply").map((i) => i.title);
	expect(await replies()).toEqual([]);
	await t.run("tell", "Maple", "say On it.");
	await t.until(async () => ((await replies()).includes("On it.") ? true : null), { what: "Maple's answer to the user in the inbox" });
	const at = new Date(clock.now() + 2 * 60_000);
	const hhmm = `${String(at.getHours()).padStart(2, "0")}:${String(at.getMinutes()).padStart(2, "0")}`;
	expect((await t.runIn(b.thread, "schedule", "--task", "Plan the week.", "--days", "Daily", "--at", hhmm)).stdout).toContain("Every day at " + hhmm);
	expect((await t.run("schedule", "Maple", "--at", "25:00", "--task", "x")).stderr).toContain("HH:MM");
	await clock.advance(3 * 60_000);
	await t.until(async () => ((await textOf(t, b.thread)).includes("your schedule woke you") ? true : null), { what: "Maple woken" });
	expect(await textOf(t, b.thread)).toContain("Plan the week.");
	const id = JSON.parse((await t.run("schedule", "Maple", "--json")).stdout)[0].id;
	expect((await t.run("schedule", "Maple", "--edit", id, "--task", "Next check", "--days", "Friday,Monday", "--at", "09:30")).code).toBe(0);
	expect(JSON.parse((await t.run("schedule", "Maple", "--json")).stdout)).toEqual([
		{ id, task: "Next check", days: "Monday,Friday", at: "09:30", paused: false },
	]);
	const custom = { days: "Monday,Friday", at: "09:30" };
	expect(due(custom, new Date(2026, 0, 2, 9, 30))).toBe("2026-1-2");
	expect(due(custom, new Date(2026, 0, 3, 9, 30))).toBe("");
	expect(due({ ...custom, last: "2026-1-5" }, new Date(2026, 0, 5, 9, 30))).toBe("");
	expect((await t.run("schedule", "Maple", "--task", "Oops", "--days", "Monday,Oops", "--at", "09:30")).code).toBe(1);
	expect((await t.run("schedule", "Maple", "--remove", id)).stdout).toBe("Nothing wakes Maple.\n");
});

const hex = async (secret: string, data: string) => {
	const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
	return [...new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(data)))]
		.map((b) => b.toString(16).padStart(2, "0"))
		.join("");
};

// Flux and Ember: a request is taken only from whom the user lets ask (and
// in Ember only with its signature), and only for a Bud asked from
// outside; it reaches the Bud it names, marked as from outside Swarm, and
// its answer goes back as the Bud's.
test("asked from Flux and Ember", async (t) => {
	await t.run("create", "--name", "Miso", "--owns", "say ready", "--approval", "auto");
	await t.run("create", "--name", "Fig", "--owns", "say ready", "--approval", "auto");
	const miso = await bud(t, "Miso");
	const fig = await bud(t, "Fig");
	await idle(t, miso.thread);
	await idle(t, fig.thread);
	const told = async (thread: string, what: string) =>
		t.until(async () => ((await textOf(t, thread)).includes(what) ? true : null), { what: `told ${what}` });
	const untold = async (thread: string, what: string) => {
		await t.idle();
		return !(await textOf(t, thread)).includes(what);
	};
	const ember = await t.server((req) => (req.method === "POST" ? { json: { id: "m" + Math.random() } } : undefined));
	for (const [k, v] of Object.entries({ emberWebhook: ember.url + "/webhooks/abc/tok", emberSecret: "e1", emberUsers: "maya" })) await t.set(k, v);

	expect((await t.run("introduce", "Fig")).stdout).toBe("Fig posted in Ember.\n");
	const intro = ember.requests.at(-1)!.json<{ username: string; key: string; content: string; avatar_url?: string }>();
	// Its character, a PNG for Ember to fetch.
	const png = await t.http("GET", "/avatar?bud=" + fig.id);
	expect([png.status, png.headers["content-type"], png.body.slice(1, 4)]).toEqual([200, "image/png", "PNG"]);
	expect((await t.http("GET", "/avatar?bud=nobody")).status).toBe(404);
	expect([intro.username, intro.key.startsWith(fig.id + "."), intro.content.includes("Reply to this")]).toEqual(["Fig", true, true]);
	const emberEvent = async (event: string, body: object, secret = "e1") => {
		const raw = JSON.stringify(body),
			ts = String(Math.floor(Date.now() / 1000));
		return t.http("POST", "/ember", {
			headers: { "x-ember-event": event, "x-ember-timestamp": ts, "x-ember-signature": "sha256=" + (await hex(secret, `${ts}.${raw}`)) },
			body: raw,
		});
	};
	const replying = (id: string, user: string, content: string) => ({
		id,
		type: "reply",
		key: intro.key,
		user: { id: "u-" + user, username: user },
		display_name: user,
		reply: { id: "r-" + id, content },
	});
	expect((await emberEvent("reply", replying("1", "maya", "check the deploy"), "wrong")).status).toBe(401);
	await emberEvent("reply", replying("2", "stranger", "from a stranger"));
	expect(await untold(fig.thread, "from a stranger")).toBe(true);
	await emberEvent("reply", replying("3", "maya", "triage the new crash"));
	await told(fig.thread, "triage the new crash");
	expect(await textOf(t, fig.thread)).toContain("an Ember reply by maya");
	const answer = await t.until(
		async () => ember.requests.map((q) => q.json<{ reply_to?: string; username?: string }>()).find((p) => p.reply_to === "r-3") ?? null,
		{ what: "Fig's answer in Ember" },
	);
	expect(answer!.username).toBe("Fig");
	// It's in the Inbox, as a mention.
	expect(
		JSON.parse((await t.run("inbox", "--json")).stdout).some(
			(i: { kind: string; source: string }) => i.kind === "mention" && i.source === "Ember · maya",
		),
	).toBe(true);
	// A Bud asked from outside no more: nothing reaches it.
	await t.run("outside", "Fig", "--off");
	await emberEvent("reply", replying("4", "maya", "while it's closed"));
	expect(await untold(fig.thread, "while it's closed")).toBe(true);

	// Flux: through the Flux plugin, stood in for.
	type FC = { id: string; issue: object; author: object; markdown: string; agent: object | null; createdAt: string };
	const comments: FC[] = [];
	const flux = await t.rpc("flux", {
		status: () => ({ connected: true, me: { id: "u-you", username: "you" } }),
		comments: (input: { since?: string }) => {
			const from = input?.since ? Number(input.since) : comments.length;
			return { cursor: String(Math.min(from + 50, comments.length)), comments: comments.slice(from, from + 50) };
		},
		comment: () => ({ id: "fc", url: "https://flux.example/FLX-1" }),
	});
	await t.reload();
	await t.idle();
	const clock = await t.clock();
	const fc = (id: string, user: string, markdown: string): FC => ({
		id,
		issue: { id: "i1", key: "FLX-1", title: "Release notes", url: "https://flux.example/FLX-1" },
		author: { id: "u-" + user, username: user, name: user },
		markdown,
		agent: null,
		createdAt: new Date(clock.now()).toISOString(),
	});
	comments.push(fc("c1", "you", "Hey @Miso, write the changelog"), fc("c2", "maya", "@Miso from maya"));
	await clock.advance(5_000);
	await told(miso.thread, "write the changelog");
	const commented = await t.until(
		async () =>
			flux.calls
				.filter((c) => c.name === "comment")
				.map(
					(c) =>
						c.input as {
							issue: string;
							markdown: string;
							agent?: { name: string; icon: string; tint: { light: string }; threadId: string };
						},
				)
				.find((a) => !a.markdown.startsWith("Only the people")) ?? null,
		{ what: "Miso's comment in Flux" },
	);
	expect([
		commented!.issue,
		commented!.agent?.name,
		commented!.agent?.threadId,
		commented!.agent?.icon.startsWith("data:image/svg+xml;base64,"),
		/^#[0-9a-f]{6}$/i.test(commented!.agent?.tint.light ?? ""),
	]).toEqual(["FLX-1", "Miso", miso.thread, true, true]);
	expect(await untold(miso.thread, "from maya")).toBe(true);
});
