import { checkSlackToken, postDraft } from "./posting";
import { test, expect, type T } from "swarm/test";

import { mentions, proposedTasks, due, face, toolKind, visualTeam } from "./activity";

async function seedTeam(t: T) {
	const profiles = JSON.parse((await t.run("templates")).stdout);
	expect((await t.run("save", "--team", JSON.stringify({ revision: 0, profiles }))).code).toBe(0);
}

test("Companions use thread status and tool kinds without showing private instructions", () => {
	expect(face({ status: "running" }, true, "typing")[1]).toBe("Writing a reply");
	expect(face({ status: "running" }, false)[0]).toBe(2);
	expect(face({ status: "running", lastStop: "error" }, false, "edit")[0]).toBe(5);
	expect(face({ status: "running" }, false, "fetch")[0]).toBe(4);
	expect(face({ status: "waiting", waiting: "question" }, true, "execute")[0]).toBe(6);
	expect(face({ status: "idle", lastStop: "cancelled" }, true)[0]).toBe(0);
	expect(face({ status: "idle", lastStop: "end_turn" }, true)[0]).toBe(3);
	expect(face({ status: "idle", lastStop: "end_turn" }, false)[0]).toBe(0);
	expect(face({ status: "waiting", waiting: "permission" }, true)[1]).toBe("Waiting for approval");
	expect(face({ status: "idle", lastStop: "error" }, true)[0]).toBe(10);
	expect(face({ status: "running" }, true, toolKind("execute", "go test ./..."))[0]).toBe(9);
	expect(face({ status: "running" }, true, toolKind("execute", "cat private.txt"))[0]).toBe(8);
	expect(toolKind("execute", "echo latest")).toBe("execute");
	const [shown] = visualTeam({
		revision: 0,
		profiles: [
			{
				name: "Maple",
				futureField: "private",
				instructions: "private",
				memory: "private",
				tools: "private",
				rules: "private",
				looks: [],
			},
		],
	});
	expect(JSON.stringify(shown)).toBe('{"name":"Maple"}');
});
test("Buds keeps edited profiles and refuses stale or malformed saves", async (t) => {
	await seedTeam(t);
	const list = async () => JSON.parse((await t.run("list")).stdout);
	const save = (value: unknown) => t.run("save", "--team", JSON.stringify(value));
	const before = await list();
	expect(before.profiles.length).toBe(6);
	const first = before.profiles[0];
	first.name = "Skye";
	first.partner = first.id;
	expect((await save(before)).code).toBe(1);
	first.partner = "unknown";
	expect((await save(before)).code).toBe(1);
	delete first.partner;
	first.pattern = "Patches";
	first.coat = "#ff9821";
	first.brows = "Curious";
	first.mouth = "Smile";
	first.rightEye = 7;
	first.angle = -12;
	first.scale = 105;
	first.count = 6;
	first.spread = 100;
	first.reverse = false;
	first.temper = "Calm";
	first.neck = 11;
	first.looks = [
		{
			title: "Sunbeam",
			favorite: true,
			rightEye: 8,
			shape: 18,
			color: first.color,
			frames: 1,
			eyes: 5,
			accent: first.accent,
			extra: 8,
			rim: first.rim,
			neck: 11,
			neckColor: "#008b82",
			mark: "Stars",
			detail: "#ef871a",
			crest: "Natural",
			tail: "None",
			ink: "auto",
		},
	];

	first.shape = 23;
	first.checkin = "Tuesday";
	first.at = "07:45";
	first.instructions = "Check the release notes.";
	expect((await save(before)).code).toBe(0);
	expect((await t.run("brief", "Skye")).stdout).toContain("Check the release notes.");
	expect((await t.run("brief", "Skye")).stdout).toContain("Tuesday at 07:45");
	expect((await save(before)).code).toBe(1);
	let next = await list();
	expect(next.profiles[0].count).toBe(6);
	expect(next.profiles[0].looks[0].neck).toBe(11);
	expect(next.profiles[0].looks[0].title).toBe("Sunbeam");
	expect(next.profiles[0].looks[0].favorite).toBe(true);
	next.profiles[0].looks[0].angle = 90;
	expect((await save(next)).code).toBe(1);
	delete next.profiles[0].looks[0].angle;
	next.profiles[0].looks[0].instructions = "private";
	expect((await save(next)).code).toBe(1);
	delete next.profiles[0].looks[0].instructions;
	expect((await t.run("brief", "Skye")).stdout).toContain("Personality: Calm");
	expect(next.profiles[0].shape).toBe(23);
	expect(next.profiles[0].extra).toBe(11);
	next.profiles[0].shape = 24;
	expect((await save(next)).code).toBe(1);
	next.profiles[0].shape = 17;
	expect((await save(next)).code).toBe(0);
	next = await list();
	expect(next.profiles[0].shape).toBe(17);
	next.profiles[0].extra = 12;
	expect((await save(next)).code).toBe(1);
	next.profiles[0].extra = 11;
	next.profiles[0].at = "27:16";
	expect((await save(next)).code).toBe(1);
	next.profiles[0].at = "08:00";
	next.profiles[0].count = 100;
	expect((await save(next)).code).toBe(1);
	next.profiles[0].count = 4;
	next.profiles[1].name = " skye ";
	expect((await save(next)).code).toBe(1);
	expect((await list()).profiles[0].count).toBe(6);
});

test("A thread overrides its project, follows a rename and falls back after deletion", async (t) => {
	await seedTeam(t);
	const th = await t.thread("say assignment test");
	const info = await th.idle();
	const current = async () => JSON.parse((await t.runIn(th, "current")).stdout);
	expect((await t.run("assign", "--project", info.project, "--name", "maple")).code).toBe(0);
	expect((await current()).name).toBe("maple");
	expect((await t.runIn(th, "assign", "--thread", th.id, "--name", "fig")).code).toBe(1);
	expect((await t.run("assign", "--thread", th.id, "--name", "pip")).code).toBe(0);
	const team = async () => JSON.parse((await t.run("list")).stdout);
	expect((await t.runIn(th, "remember", "pip", "--text", "untrusted")).code).toBe(1);
	expect((await t.run("remember", "pip", "--text", "Keep changelogs short.")).code).toBe(0);
	const first = await team();
	const pip = first.profiles.findIndex((p: any) => p.name === "pip");
	first.profiles[pip].name = "Teddy";
	expect((await t.run("save", "--team", JSON.stringify(first))).code).toBe(0);
	await t.reload();
	expect((await current()).name).toBe("Teddy");
	expect((await t.run("brief", "Teddy")).stdout).toContain("Keep changelogs short.");
	const next = await team();
	next.profiles.splice(pip, 1);
	expect((await t.run("save", "--team", JSON.stringify(next))).code).toBe(0);
	expect((await current()).name).toBe("maple");
	expect((await t.run("assign", "--project", info.project, "--clear")).code).toBe(0);
	expect(await current()).toBe(null);
});
test("Starting an assigned demo thread applies its model and choices", async (t) => {
	await seedTeam(t);
	const th = await t.thread("say setup");
	const info = await th.idle();
	const team = JSON.parse((await t.run("list")).stdout);
	const p = team.profiles[0];
	team.profiles[1].instructions = "Partner sample.";
	team.profiles[1].memory = "Private partner notes.";
	Object.assign(p, { provider: info.provider, model: info.model || "", partner: team.profiles[1].id, plan: true, consult: true });
	expect((await t.run("save", "--team", JSON.stringify(team))).code).toBe(0);
	expect((await t.run("assign", "--project", info.project, "--name", "maple")).code).toBe(0);
	const crew = await t.thread("tool buds_consult {}");
	await crew.idle();
	const response = await crew.text();
	expect(response).toContain("Partner sample.");
	expect(response.includes("Private partner notes.")).toBe(false);
	const result = await t.run("start", "maple", "--project", info.project, "--task", "say launched");
	if (result.code) throw Error(result.stderr);
	const thread = JSON.parse(result.stdout).id;
	const next = await t.call("ThreadInfo", { thread });
	expect(next.provider).toBe(info.provider);
	expect(next.model).toBe(info.model);
	expect(JSON.parse((await t.run("current", "--thread", thread)).stdout).name).toBe("maple");
});

test("Only the user can share a reply with a partner, and the live view stays visual", async (t) => {
	await seedTeam(t);
	const th = await t.thread("say Example for review");
	const info = await th.idle();
	const team = JSON.parse((await t.run("list")).stdout);
	const [owner, other] = team.profiles;
	owner.partner = other.id;
	owner.memory = "Confidential notes";
	expect((await t.run("save", "--team", JSON.stringify(team))).code).toBe(0);
	await t.run("assign", "--thread", th.id, "--name", owner.name);
	expect((await t.runIn(th, "review", "--thread", th.id)).code).toBe(1);
	const result = await t.run("review", "--thread", th.id);
	if (result.code) throw Error(result.stderr);
	const id = JSON.parse(result.stdout).id;
	expect(JSON.parse((await t.run("current", "--thread", id)).stdout).name).toBe(other.name);
	const reviewed = await t.call("ThreadInfo", { thread: id });
	expect(reviewed.approval).toBe("ask");
	expect(reviewed.project).toBe(info.project);
	const history = JSON.parse((await t.run("history")).stdout);
	expect(history.find((j: any) => j.thread === id).source).toBe(th.id);
	const w = await t.window();
	await w.panel(th, "buddy");
	await w.see("Thread Bud", { timeout: 2500 });
	await w.see("New task for " + owner.name, { timeout: 2500 });
	expect((await w.texts()).some((v) => v.includes("Confidential notes"))).toBe(false);
	await w.screenshot("Buds-companion");
	await t.run("assign", "--thread", th.id, "--clear");
	await w.gone("New task for " + owner.name, { timeout: 2500 });
});

test("Check-ins run only on selected local dates and require explicit setup", async (t) => {
	await seedTeam(t);
	const th = await t.thread("say setup");
	const info = await th.idle();
	const team = JSON.parse((await t.run("list")).stdout);
	const p = team.profiles[0];
	p.at = "08:05";
	p.checkin = "Weekdays";
	await t.run("save", "--team", JSON.stringify(team));
	const list = async () => JSON.parse((await t.run("routines")).stdout);
	expect((await list()).length).toBe(0);
	expect((await t.runIn(th, "approval", p.name, "--mode", "edits")).code).toBe(1);
	expect((await t.run("approval", p.name, "--mode", "all")).code).toBe(1);
	expect((await t.run("approval", p.name, "--mode", "edits")).stdout.trim()).toBe("edits");
	const args = ["routine", p.name, "--project", info.project, "--task", "say hello"] as const;
	expect((await t.runIn(th, ...args)).code).toBe(1);
	expect((await t.run(...args)).code).toBe(0);
	await t.reload();
	expect((await t.run("approval", p.name)).stdout.trim()).toBe("edits");
	const [r] = await list();
	const monday = new Date(2026, 11, 14, 8, 5);
	expect(due(r, new Date(2026, 11, 13, 8, 5))).toBe("");
	expect(due(r, new Date(2026, 11, 14, 8, 6))).toBe("");
	expect(due(r, monday)).toBe("2026-12-14");
	expect(due({ ...r, last: "2026-12-14" }, monday)).toBe("");
	expect((await t.run("routine", p.name, "--clear")).code).toBe(0);
	expect((await list()).length).toBe(0);
	await t.run(...args);
	const latest = JSON.parse((await t.run("list")).stdout);
	latest.profiles[0].checkin = "Off";
	expect((await t.run("save", "--team", JSON.stringify(latest))).code).toBe(0);
	expect((await list()).length).toBe(0);
});

test("A single request groups independent threads and keeps their replies together", async (t) => {
	await seedTeam(t);
	const seed = await t.thread("say prepare");
	const info = await seed.idle();
	const args = ["request", "--names", "maple,pip", "--project", info.project, "--task", "say verified"] as const;
	expect((await t.runIn(seed, ...args)).code).toBe(1);
	expect((await t.run("request", "--names", "pip,pip", "--project", info.project, "--task", "say duplicate")).code).toBe(1);
	const result = await t.run(...args, "--worktrees");
	if (result.code) throw Error(result.stderr);
	const { threads } = JSON.parse(result.stdout);
	for (const thread of threads)
		await t.until(
			async () => {
				const i = await t.call("ThreadInfo", { thread });
				return i.lastStop === "end_turn";
			},
			{ timeout: 3500 },
		);

	expect(threads.length).toBe(2);
	const work = await Promise.all(threads.map((thread: string) => t.call("ThreadInfo", { thread })));
	expect(work[0].dir === work[1].dir).toBe(false);
	await t.reload();
	const rows = JSON.parse((await t.run("recap", "--thread", threads[1])).stdout);
	expect(rows.length).toBe(2);
	expect(rows[0].group).toBe(threads[0]);
	expect(rows[0].reply).toContain("verified");
	const combine = await t.run("recap", "--thread", threads[0], "--combine", "miso");
	if (combine.code) throw Error(combine.stderr);
	expect(JSON.parse((await t.run("current", "--thread", JSON.parse(combine.stdout).id)).stdout).name).toBe("miso");
	expect((await t.run("reply", "maple", "--thread", threads[1], "--task", "say wrong")).code).toBe(1);
	expect((await t.run("reply", "pip", "--thread", threads[1], "--task", "say followup")).code).toBe(0);
	expect(rows[0].bud === rows[1].bud).toBe(false);
	for (const thread of threads) expect((await t.call("ThreadInfo", { thread })).approval).toBe("ask");
	expect((await t.runIn(seed, "recap", "--thread", threads[0])).code).toBe(1);
	expect((await t.runIn(seed, "stop", "--thread", threads[0], "--group")).code).toBe(1);
});

test("Group stop targets only threads started for the request", async (t) => {
	await seedTeam(t);
	const other = await t.thread("say continue");
	const info = await other.idle();
	await t.run("assign", "--thread", other.id, "--name", "pip");
	const result = await t.run(
		"request",
		"--names",
		"maple,pip,miso,fig",
		"--lead",
		"miso",
		"--verifier",
		"fig",
		"--project",
		info.project,
		"--task",
		"ask",
	);
	const { threads } = JSON.parse(result.stdout);
	for (const thread of threads) await t.until(async () => !!(await t.call("ThreadInfo", { thread })).waiting, { timeout: 3500 });
	await t.until(
		async () => {
			const requests = JSON.parse((await t.run("history", "--requests")).stdout);
			const request = requests.find((r: any) => r.id === threads[0]);
			return request?.bucket === "Needs you" && request.blocked.length === 2 && request.threads.length === 2;
		},
		{ what: "one request with two blocked threads" },
	);
	expect((await t.run("reviewed", "--thread", threads[0])).code).toBe(1);
	const res = await t.run("stop", "--thread", threads[0], "--group");
	if (res.code) throw Error(res.stderr);
	expect(JSON.parse(res.stdout).count).toBe(2);
	await t.reload();
	await t.idle();
	const stopped = JSON.parse((await t.run("history")).stdout).filter((j: any) => j.group === threads[0]);
	expect(stopped.length).toBe(2);
	for (const j of stopped) expect(j.stage).toBe("Stopped");
	expect(JSON.parse((await t.run("stop", "--thread", other.id)).stdout).count).toBe(0);
});

test("A lead can only propose a bounded set of distinct team members", () => {
	const team = [{ name: "pip", id: "57" }];
	const task = { name: "pip", focus: " Check the tests " };
	const plan = proposedTasks(JSON.stringify([task]), team);
	expect(plan?.[0]?.id).toBe("57");
	expect(plan?.[0]?.focus).toBe("Check the tests");
	for (const invalid of [[], [task, task], [{ ...task, name: "unknown" }], [{ name: "pip" }], [{ ...task, focus: "x".repeat(301) }]])
		expect(!!proposedTasks(JSON.stringify(invalid), team)).toBe(false);
	expect(!!proposedTasks("Bad response", team)).toBe(false);
});
test("A planning request launches only the lead with approval required until the user reviews the team", async (t) => {
	await seedTeam(t);
	const seed = await t.thread("say ready");
	const info = await seed.idle();
	const result = await t.run("plan", "miso", "--project", info.project, "--task", "Check the build");
	if (result.code) throw Error(result.stderr);
	const { threads } = JSON.parse(result.stdout);
	expect(threads.length).toBe(1);
	expect((await t.call("ThreadInfo", { thread: threads[0] })).approval).toBe("ask");
	expect(JSON.parse((await t.run("current", "--thread", threads[0])).stdout).name).toBe("miso");
	const thread = threads[0];
	// The demo provider pauses for permission on arbitrary input. Stop it before supplying the proposed assignments.
	await t.until(async () => !!(await t.call("ThreadInfo", { thread })).waiting);
	expect((await t.run("stop", "--thread", thread)).code).toBe(0);
	await t.until(async () => (await t.call("ThreadInfo", { thread })).status === "idle");
	// Ask the demo provider for a valid plan in the planning thread.
	const tasks = [
		{ name: "fig", focus: "Check dependencies" },
		{ name: "pip", focus: "Verify the build" },
	];
	const reply = await t.run("message", "--thread", thread, "--names", "miso", "--task", "say " + JSON.stringify(tasks));
	if (reply.code) throw Error(reply.stderr);
	await t.until(async () => !!JSON.parse((await t.run("recap", "--thread", thread)).stdout)[0]?.proposal, {
		what: "a validated plan",
		timeout: 2600,
	});
	const w = await t.window();
	await w.click("Buds");
	await w.click("Activity");
	await w.click("Review plan");
	await w.see("Check dependencies");
	await w.screenshot("Buds-proposed");
	await w.click("Review assignments");
	await w.see("Start 2 threads");
	await w.screenshot("Buds-assign");
	await w.click("Change assignment for fig");
	await w.click("Assign to maple");
	await w.see("maple focus (optional)");
	expect(await w.value("maple focus (optional)")).toBe("Check dependencies");
	await w.click("Add assignment");
	await w.click("Add lulu");
	await w.see("Start 3 threads");
	await w.click("Change assignment for pip");
	await w.click("Remove pip");
	await w.see("Start 2 threads");
	expect(JSON.parse((await t.run("history")).stdout).length).toBe(1);
	await w.click("Start 2 threads");
	await t.until(
		async () => JSON.parse((await t.run("history", "--requests")).stdout).some((r: any) => r.id === thread && r.detail === "Reviewed"),
		{ what: "a launched plan leaving the review queue", timeout: 3500 },
	);
	const jobs = JSON.parse((await t.run("history")).stdout);
	const team = JSON.parse((await t.run("list")).stdout);
	const names = jobs.filter((j: any) => j.thread !== thread).map((j: any) => team.profiles.find((p: any) => p.id === j.bud)?.name);
	expect(names.sort().join(",")).toBe("lulu,maple");
});
test("Shared project notes retain selected members only and are user managed", async (t) => {
	await seedTeam(t);
	const seed = await t.thread("say ready");
	const info = await seed.idle();
	const args = ["shared", "--project", info.project] as const;
	const team = JSON.parse((await t.run("list")).stdout);
	const pip = team.profiles.find((p: any) => p.name === "pip");
	expect((await t.runIn(seed, ...args, "--names", "pip", "--text", "untrusted")).code).toBe(1);
	const write = await t.run(...args, "--names", "pip", "--text", "Keep reports brief.");
	if (write.code) throw Error(write.stderr);
	await t.reload();
	expect((await t.runIn(seed, ...args)).code).toBe(1);
	const notes = JSON.parse((await t.run(...args)).stdout);
	expect(notes.text).toBe("Keep reports brief.");
	expect(notes.ids.length).toBe(1);
	expect(notes.ids[0]).toBe(pip.id);
	team.profiles = team.profiles.filter((p: any) => p.id !== pip.id);
	expect((await t.run("save", "--team", JSON.stringify(team))).code).toBe(0);
	expect(JSON.parse((await t.run(...args)).stdout).text).toBe("");
});

test("Conversation recipients stay in the request and handoffs link back after reload", async (t) => {
	await seedTeam(t);
	const seed = await t.thread("say ready");
	const { project } = await seed.idle();
	const start = await t.run("request", "--project", project, "--names", "maple,pip", "--task", "say hello");
	if (start.code) throw Error(start.stderr);
	const { threads } = JSON.parse(start.stdout);
	const target = threads[0];
	const messages = async (thread: string) => {
		const result = await t.run("conversation", "--thread", thread);
		if (result.code) throw Error(result.stderr);
		return JSON.parse(result.stdout);
	};
	const idle = () =>
		t.until(async () =>
			(await Promise.all(threads.map((thread: string) => t.call("ThreadInfo", { thread })))).every((i) => i.lastStop === "end_turn"),
		);
	await idle();
	expect((await t.runIn(seed, "conversation", "--thread", target)).code).toBe(1);
	expect((await t.run("conversation", "--thread", target, "--file", "hidden.txt")).code).toBe(1);
	const send = (names: string) => t.run("message", "--thread", target, "--names", names, "--task", "say follow up");
	expect((await send("maple,fig")).code).toBe(1);
	expect((await send("pip,pip")).code).toBe(1);
	const res = await send("maple,pip");
	if (res.code) throw Error(res.stderr);
	expect(JSON.parse(res.stdout).sent.length).toBe(2);
	await idle();
	const write = await t.run("shared", "--project", project, "--names", "fig", "--text", "Only fig");
	if (write.code) throw Error(write.stderr);
	const { rows, memory } = await messages(target);
	expect(memory).toBe("");
	expect(rows.length).toBe(2);
	for (const row of rows) {
		const users = row.items.filter((i: any) => i.kind === "user");
		expect(users.length).toBe(2);
		expect(users[0].text).toBe("say hello");
		expect(users[1].text).toBe("say follow up");
		expect(row.items.filter((i: any) => i.kind === "assistant").pop().text).toContain("follow up");
	}
	const args = ["handoff", "fig", "--thread", target, "--task", "Look for sources"] as const;
	expect((await t.runIn(seed, ...args)).code).toBe(1);
	const transfer = await t.run(...args);
	if (transfer.code) throw Error(transfer.stderr);
	const next = JSON.parse(transfer.stdout).threads[0];
	expect((await t.call("ThreadInfo", { thread: next })).approval).toBe("ask");
	await t.reload();
	const handedOff = await messages(next);
	expect(handedOff.memory).toBe("Only fig");
	expect(handedOff.related[0].thread).toBe(target);
	expect((await messages(target)).related[0].thread).toBe(next);
});

test("Coordinated work waits for specialists, verification and one final recap", async (t) => {
	await seedTeam(t);
	const seed = await t.thread("say ready"),
		{ project } = await seed.idle();
	const run = (who: string) =>
		t.run("request", "--project", project, "--task", "say checked", "--names", "miso,fig,pip", "--lead", "miso", "--verifier", who);
	expect((await run("miso")).code).toBe(1);
	const result = await run("pip");
	if (result.code) throw Error(result.stderr);
	const group = JSON.parse(result.stdout).threads[0];
	const rows = async () => JSON.parse((await t.run("history")).stdout).filter((j: any) => j.group === group);
	await t.until(async () => {
		const r = await rows();
		if (r[0]?.stage?.startsWith("Paused")) throw Error(r[0].stage);
		return r.some((j: any) => j.stage === "Recap ready");
	});
	const jobs = await rows();
	expect(jobs.length).toBe(3);
	const lead = jobs.find((j: any) => j.thread === j.leadThread);
	expect(lead.focus).toBe("Team lead");
	for (const j of jobs) expect((await t.call("ThreadInfo", { thread: j.thread })).approval).toBe("ask");
	const requests = async () => JSON.parse((await t.run("history", "--requests")).stdout);
	await t.until(async () => (await requests())[0]?.bucket === "Review", { what: "a completed request awaiting review" });
	expect((await requests()).length).toBe(1);
	expect((await requests())[0].done).toBe(3);
	expect((await t.runIn(seed, "reviewed", "--thread", group)).code).toBe(1);
	expect((await t.run("reviewed", "--thread", lead.thread)).code).toBe(0);
	expect((await requests())[0].bucket).toBe("Done");
	await t.reload();
	await t.idle();
	expect((await rows()).length).toBe(3);
	expect((await requests())[0].detail).toBe("Reviewed");
	expect((await t.run("reviewed", "--thread", group, "--reopen")).code).toBe(0);
	expect((await requests())[0].bucket).toBe("Review");
});
test("Connection status never exports a Slack secret or allows agent access", async (t) => {
	const missing = await t.run("connections", "--check-slack");
	expect(JSON.parse(missing.stdout).slack.ok).toBe(false);
	await t.revoke("network:slack.com");
	await t.set("slackChannel", "C123456789");
	await t.set("slackToken", "private-test-token");
	const state = await t.run("connections");
	expect(JSON.parse(state.stdout).channel).toBe("C123456789");
	expect(state.stdout.includes("private-test-token")).toBe(false);
	const th = await t.thread("say hello");
	await th.idle();
	expect((await t.runIn(th, "connections")).code).toBe(1);
	expect((await t.runIn(th, "connections", "--check-slack")).code).toBe(1);
	const denied = await t.run("connections", "--check-slack");
	expect(JSON.parse(denied.stdout).slack.ok).toBe(false);
	expect((denied.stdout + denied.stderr).includes("private-test-token")).toBe(false);
	const w = await t.window();
	await w.click("Buds");
	await w.click("Tools and access");
	await w.click("Slack");
	await w.click("Check bot token");
	await w.see(JSON.parse(denied.stdout).slack.message);
	await w.screenshot("Buds-slack-check");
	expect(JSON.parse((await t.run("connections")).stdout).receipts.length).toBe(0);
});

test("Slack token checks only authenticate and redact remote replies", async () => {
	let seen = "",
		method = "",
		redirect = "",
		auth = "",
		hasBody = false;
	const result = await checkSlackToken("test-only", async (url, init) => {
		seen = url;
		method = init.method || "";
		redirect = init.redirect || "";
		auth = (init.headers as Record<string, string>).Authorization;
		hasBody = !!init.body;
		return { ok: true, json: async () => ({ ok: true, bot_id: "B123", user: "private-user" }) };
	});
	expect(result.ok).toBe(true);
	expect(seen).toBe("https://slack.com/api/auth.test");
	expect(method).toBe("POST");
	expect(redirect).toBe("error");
	expect(auth).toBe("Bearer test-only");
	expect(hasBody).toBe(false);
	expect(JSON.stringify(result).includes("private-user")).toBe(false);
	for (const reply of [{ ok: true }, { ok: false, error: "invalid_auth" }, { ok: "true", bot_id: "B123" }]) {
		const checked = await checkSlackToken("test-only", async () => ({ ok: true, json: async () => reply }));
		expect(checked.ok).toBe(false);
	}
	const error = await checkSlackToken("test-only", async () => {
		throw Error("test-only");
	});
	expect(error.ok).toBe(false);
	expect(error.message.includes("test-only")).toBe(false);
});

test("Posting requires explicit approval for a current draft and retains a receipt on uncertain delivery", async () => {
	let receipt = "",
		valid = true,
		calls = 0;
	const port = {
		ready: async () => {},
		validate: () => {
			if (!valid || receipt) throw Error("Stale or duplicate");
		},
		confirm: async () => false,
		save: (s: string) => {
			receipt = s;
		},
		clear: () => {
			receipt = "";
		},
		send: async () => {
			calls++;
			return { ok: true, json: async () => ({ ok: true, channel: "C123" }) };
		},
	};
	const attempt = async () => {
		try {
			return (await postDraft("C123", port)).sent;
		} catch (e) {
			return String(e);
		}
	};
	expect(await attempt()).toBe(false);
	port.confirm = async () => {
		valid = false;
		return true;
	};
	expect(await attempt()).toBe("Error: Stale or duplicate");
	expect(calls).toBe(0);
	valid = true;
	port.confirm = async () => true;
	expect(await attempt()).toBe(true);
	expect(receipt).toBe("Posted");
	expect(await attempt()).toBe("Error: Stale or duplicate");
	expect(calls).toBe(1);
	receipt = "";
	port.send = async () => ({ ok: true, json: async () => ({ ok: true, channel: "C999" }) });
	expect(String(await attempt()).includes("unconfirmed")).toBe(true);
	expect(receipt).toBe("Check Slack");
	receipt = "";
	port.send = async () => ({ ok: true, json: async () => ({ ok: false, channel: "C123" }) });
	expect(await attempt()).toBe(false);
	expect(receipt).toBe("");
	port.send = async () => {
		throw Error("offline");
	};
	expect(String(await attempt()).includes("unconfirmed")).toBe(true);
	expect(receipt).toBe("Check Slack");
});

test("Mention recipients are unambiguous, ordered and deduplicated", () => {
	const profiles = [
		{ name: "Ada", id: "a" },
		{ name: "Ada Smith", id: "b" },
		{ name: "Jo", id: "c" },
	];
	expect(mentions("x@Jo @Joey @ADA Smith, (@jo)! @ada smith", profiles).join(",")).toBe("b,c");
	expect(mentions("@Ada and @Jo", profiles).join(",")).toBe("a,c");
});

test("Images reach only the chosen request and follow-up threads", async (t) => {
	await seedTeam(t);
	const { project } = await (await t.thread("say ready")).idle();
	const path = t.plugin.dir + "/artwork/18-tile.png";
	const request = await t.run("request", "--project", project, "--names", "pip,lulu", "--task", "say check", "--image", path);
	expect(request.stderr).toBe("");
	const [a, b] = JSON.parse(request.stdout).threads;
	const pictures = async (thread: string) =>
		(await t.call("Items", { thread, lean: true, max: 16 })).items.filter((m) => m?.kind === "user").map((m) => m?.images?.length || 0);
	await t.until(async () => (await t.call("ThreadInfo", { thread: a })).lastStop === "end_turn");
	expect(await pictures(a)).toEqual([1]);
	const result = await t.run("message", "--thread", a, "--names", "pip", "--task", "say check again", "--image", path);
	expect(result.stderr).toBe("");
	await t.until(async () => (await pictures(a)).length === 2, { what: "a picture follow-up", timeout: 3000 });
	expect(await pictures(a)).toEqual([1, 1]);
	expect(await pictures(b)).toEqual([1]);
});
