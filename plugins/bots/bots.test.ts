import { expect, test } from "swarm/test";

type T = Parameters<Parameters<typeof test>[1]>[0];

/** The demo agent says what follows "say ", and a message's context comes after it: a reply shows what the agent was told. */
async function reply(t: T, thread: string, text: string): Promise<string> {
	const before = (await t.call("ThreadInfo", { thread })).turns;
	await t.call("Tell", { thread, text });
	const said = await t.until(async () => {
		const i = await t.call("ThreadInfo", { thread });
		return i.turns > before && i.status === "idle" ? i.lastReply ?? "" : null;
	}, { what: `${thread}'s reply to ${text}` });
	return said ?? "";
}

async function bot(t: T, name: string): Promise<{ id: string; thread: string; approval: string; rules: string; hookKey?: string; avatar: { color: string } }> {
	const list = JSON.parse((await t.run("list", "--json")).stdout) as { id: string; name: string }[];
	const b = list.find((x) => x.name === name)!;
	return JSON.parse((await t.run("show", b.id, "--json")).stdout);
}

const idle = (t: T, thread: string) => t.until(async () => (await t.call("ThreadInfo", { thread })).status === "idle", { what: `${thread} idle` });

// A bot is a thread of its own, in its own worktree, told who it is and
// its drive as its messages go: whole as the drive changes and every few
// messages, a line and its crew's state between, so its context doesn't
// fill with copies. Only it, or the user, changes its drive.
test("a bot is told who it is and its drive, as it changes", async (t) => {
	const made = await t.run("create", "--name", "Mobile", "--template", "triage", "--purpose", "Own the apps.");
	expect(made.stdout).toMatch(/^Made Mobile \(bot_[a-z0-9]+\): its thread is \S+\.\n$/);
	const b = await bot(t, "Mobile");
	const info = await t.call("ThreadInfo", { thread: b.thread });
	expect([info.title, info.worktree, b.approval]).toEqual(["Mobile", true, "auto"]);
	expect(b.rules).toContain("reproduce it");
	expect(b.hookKey).toBe(undefined);
	await idle(t, b.thread);

	// Its first message was what it's for, with who it is as context; a second gets a line and its crew.
	const quiet = await reply(t, b.thread, "say hi");
	expect(quiet).toContain("rules and notes are as last given");
	expect(quiet).toContain("(no crew threads open)");
	expect(quiet).not.toContain("[Bots: you are Mobile");

	// It writes its rules; changed, they go whole with its next message.
	expect((await t.runIn(b.thread, "rules", "--append", "Run the e2e suite before calling a PR ready.")).stdout).toMatch(/^Added to Mobile's rules/);
	const told = await reply(t, b.thread, "say ok");
	expect(told).toContain("[Bots: you are Mobile, a bot");
	expect(told).toContain("Run the e2e suite before calling a PR ready.");
	expect(told).toContain("## Your notes");

	// Another thread's agent reads them, but doesn't write them.
	const other = await t.thread("say Here.");
	expect((await t.runIn(other, "rules", "Mobile")).stdout).toContain("Run the e2e suite");
	const refused = await t.runIn(other, "notes", "Mobile", "--set", "mine now");
	expect([refused.code, refused.stderr.includes("Only Mobile itself or the user")]).toEqual([1, true]);
	const long = await t.run("notes", "Mobile", "--set", "x".repeat(20_000));
	expect(long.stderr).toContain("12000 at most");

	// Without its message hook (a grant the user may not give), the bots aren't told who they are: it says so once a bot's thread moves on unheard.
	await t.revoke("hook:message");
	await t.reload();
	await t.run("show", "Mobile");
	await reply(t, b.thread, "say unheard");
	const warned = await t.until(async () => {
		const out = (await t.run("show", "Mobile")).stdout;
		return out.includes("its message hook isn't granted") ? out : null;
	}, { what: "the missing hook said" });
	expect(warned).toContain("Settings > Plugins > Bots");
});

// The crew is Swarm's family: a thread given to a bot (the user's call
// alone) tells it as it finishes, is told the bot's crew rules, and shows
// on the bot's crew until it's let go.
test("a bot's crew", async (t) => {
	await t.run("create", "--name", "Lead", "--template", "feature", "--purpose", "Lead the feature.");
	const b = await bot(t, "Lead");
	await idle(t, b.thread);
	const worker = await t.thread("say Working.");
	await worker.idle();

	const asked = await t.runIn(b.thread, "adopt", "Lead", worker.id);
	expect([asked.code, asked.stderr.includes("Only the user")]).toEqual([1, true]);
	expect((await t.run("adopt", "Lead", worker.id)).stdout).toBe(`Gave Lead thread ${worker.id}.\n`);
	expect((await worker.info()).parent).toBe(b.thread);
	await t.until(async () => (await t.call("ThreadInfo", { thread: b.thread })).turns >= 2, { what: "Lead told of its new crew" });

	const crew = JSON.parse((await t.run("crew", "Lead", "--json")).stdout) as { id: string; standing: string }[];
	expect(crew.map((m) => m.id)).toEqual([worker.id]);

	// In the sidebar, under its bot, once: the list leaves it out of its own rows.
	const w = await t.window();
	await w.see("Lead");
	await t.until(async () => (await w.texts()).filter((x) => x === "say Working.").length === 1, { what: "the crew thread listed once, under Lead" });
	await w.screenshot("bots-sidebar-crew");

	// The crew thread is told its bot's crew rules.
	await idle(t, b.thread);
	const heard = (await t.call("ThreadInfo", { thread: b.thread })).turns;
	const said = await reply(t, worker.id, "say on it");
	expect(said).toContain("[Bots: you're on Lead's crew.");
	expect(said).toContain("Open a draft pull request when your piece works.");
	// The bot hears what it said, in a turn of its own (asked before that
	// turn starts, the status's reply would be the turn's), and its next
	// message lists it.
	await t.until(async () => {
		const i = await t.call("ThreadInfo", { thread: b.thread });
		return i.turns > heard && i.status === "idle";
	}, { what: "Lead told what its crew said" });
	expect(await reply(t, b.thread, "say status")).toContain(`- ${worker.id} "`);

	expect((await t.runIn(b.thread, "release", worker.id)).stdout).toBe(`Lead let thread ${worker.id} go.\n`);
	expect((await worker.info()).parent ?? "").toBe("");
	await t.until(async () => JSON.parse((await t.run("crew", "Lead", "--json")).stdout).length === 0, { what: "the crew empty" });
});

// An agent's bot may do no more than the agent; bots make no bots; what's
// the user's (deleting, the webhook) stays theirs; a webhook's body reaches
// the bot with the right key, at most so many an hour.
test("who may do what, and the webhook", async (t) => {
	const agent = await t.thread("say Here.", { approval: "auto" });
	const made = await t.runIn(agent, "create", "--name", "Helper", "--approval", "all", "--purpose", "Help.");
	expect(made.code).toBe(0);
	const b = await bot(t, "Helper");
	expect(b.approval).toBe("auto");
	await idle(t, b.thread);

	const breed = await t.runIn(b.thread, "create", "--name", "Spawn");
	expect([breed.code, breed.stderr.includes("can't make bots")]).toEqual([1, true]);
	expect((await t.runIn(agent, "delete", "Helper", "--yes")).stderr).toContain("Only the user");
	expect((await t.runIn(agent, "webhook", "Helper")).stderr).toContain("the user's");

	const url = (await t.run("webhook", "Helper")).stdout.trim();
	const path = url.slice(url.indexOf("/hook"));
	expect((await t.http("POST", path.replace(/key=\w+/, "key=wrong"), { body: "nope" })).status).toBe(404);
	const sent = await t.http("POST", path, { body: "Deploy of web failed: exit 2" });
	expect(sent.status).toBe(202);
	await t.until(async () => (await t.call("ThreadInfo", { thread: b.thread })).turns >= 2, { what: "Helper told of the webhook" });
	const text = (await t.call("Thread", { thread: b.thread })).thread!.items.map((i) => i?.text ?? "").join("\n");
	expect(text).toContain("a webhook sent you this");
	expect(text).toContain("Deploy of web failed: exit 2");

	// A new address: the old one stops working.
	const fresh = (await t.run("webhook", "Helper", "--rotate")).stdout.trim();
	expect(fresh).not.toBe(url);
	expect((await t.http("POST", path, { body: "old" })).status).toBe(404);

	// Its look and role are the user's to change.
	expect((await t.runIn(agent, "profile", "Helper", "--type", "ghost")).stderr).toContain("Only the user");
	expect((await t.run("profile", "Helper", "--type", "ghost", "--color", "black", "--hat", "party", "--glasses", "shades", "--headphones", "off", "--neck", "none", "--ears", "none", "--topper", "none", "--material", "fabric", "--marking", "none", "--mouth", "none", "--role", "Spooky")).stdout).toBe("Helper, Spooky: a plush black ghost with a party hat and shades.\n");
	// What isn't given stays; its type's own colour back.
	const look = JSON.parse((await t.run("profile", "Helper", "--color", "own", "--neck", "bow", "--material", "plastic", "--json")).stdout).avatar;
	expect(look).toMatchObject({ type: "ghost", color: "", hat: "party", glasses: "shades", neck: "bow", material: "plastic" });
	// One part made anew, the rest kept.
	const moved = JSON.parse((await t.run("profile", "Helper", "--shuffle-part", "shape", "--json")).stdout).avatar;
	expect(moved.type).not.toBe("ghost");
	expect(moved).toMatchObject({ color: "", hat: "party", glasses: "shades", neck: "bow", material: "plastic" });
	// Another body takes its own look with it (a penguin's front, its beak); markings of a kind, in a colour, are any body's.
	const penguin = JSON.parse((await t.run("profile", "Helper", "--type", "penguin", "--nose", "none", "--json")).stdout).avatar;
	expect(penguin).toMatchObject({ type: "penguin", marking: "own", nose: "none", hat: "party" });
	expect(JSON.parse((await t.run("profile", "Helper", "--marking", "stripes", "--mark", "sky", "--mouth", "fangs", "--json")).stdout).avatar).toMatchObject({ type: "penguin", marking: "stripes", mark: "sky", mouth: "fangs" });
	expect((await t.run("profile", "Helper", "--mark", "chartreuse")).stderr).toContain("won't do");
	// What stands on its head is kept under a hat, and not said: the hat hides it.
	expect((await t.run("profile", "Helper", "--topper", "antenna")).stdout).not.toContain("antenna");
	expect((await t.run("profile", "Helper", "--hat", "none")).stdout).toContain("an antenna");

	expect((await t.run("delete", "Helper", "--yes")).stdout).toBe("Deleted Helper.\n");
	expect((await t.call("ThreadInfo", { thread: b.thread })).archived).toBe(true);
	expect((await t.run("list")).stdout).toBe("No bots.\n");
});

// Made on the page: a persona to start from, its look changed, Make it;
// its page then shows it, and the sidebar lists it over the threads, once:
// the thread list leaves its thread out of its own rows. Customize
// changes its name, role and look; Chat opens its thread.
// About 20 s: the harness's scroll and drag are tens of frames of the whole
// studio each, and the colour's drag is what shows the picker works.
test("making a bot on the page, and the sidebar", async (t) => {
	const other = await t.thread("say Here.");
	await other.idle();
	const w = await t.window();
	await w.click("Bots");
	await w.see("Meet your bots");
	// The avatars are drawn in the background, a tenth of a second or so each: the pictures wait for them.
	await w.screenshot("bots-empty", { delay: 800 });
	await w.click("Sweep");
	await w.see("What it's for");
	// Its look is made in the studio, and handed back to the form on Done. Each choice waits for what it changes: the plugin draws avatars in the background, and a click lands a moment later.
	await w.click("Customize");
	await w.see("At rest, between jobs");
	await w.click("Star");
	await w.see("A plush star with a beanie");
	await w.click("Pink");
	await w.see("A plush pink star with a beanie");
	await w.screenshot("bots-studio", { delay: 800 });
	await w.click("Done");
	await t.until(async () => !(await w.texts()).includes("At rest, between jobs"), { what: "the studio closed" });
	await w.see("A plush pink star with a beanie");
	await w.screenshot("bots-form");
	await w.click("Make Sweep");
	await w.see("Ways in");
	const b = await bot(t, "Sweep");
	expect([b.rules.includes("Small pieces only"), (b as unknown as { role: string }).role, (b as unknown as { avatar: { type: string; color: string } }).avatar]).toMatchObject([true, "Janitor", { type: "star", color: "pink" }]);
	await w.screenshot("bots-page", { delay: 800 });
	await w.dark(true);
	await w.screenshot("bots-page-dark");
	await w.dark(false);

	await w.click("Customize");
	await w.see("Role");
	// Another shape, undone and done again: it takes what it wore with it.
	await w.click("Ghost");
	await w.see("A plush pink ghost with a beanie");
	await w.click("Undo");
	await t.until(async () => !(await w.texts()).includes("A plush pink ghost with a beanie"), { what: "the ghost undone" });
	await w.click("Redo");
	await w.see("A plush pink ghost with a beanie");
	// A colour of its own: one scroll brings its swatch and its picker into view (a scroll is forty frames of the whole studio); the hue dragged along its bar, chosen as it lets go.
	await w.scroll("Shape", 0, 400);
	await w.click("A colour of its own");
	await w.see("Drag, or type a hex");
	await w.drag("Hue", "Saturation and brightness");
	await w.screenshot("bots-customize", { delay: 800 });
	await w.click("Save");
	const saved = await t.until(async () => {
		const a = ((await bot(t, "Sweep")) as unknown as { avatar: { type: string; color: string } }).avatar;
		return a.type === "ghost" && /^#[0-9A-F]{6}$/.test(a.color) && a.color !== "#EE8BDB" ? a : null;
	}, { what: "the ghost and a colour of its own saved" });
	expect(saved!.color).not.toBe("pink");

	// In the sidebar, over the threads: once, as itself.
	await w.show(other);
	await w.see("Janitor");
	await t.until(async () => (await w.texts()).filter((x) => x === "Sweep").length === 1, { what: "Sweep listed once" });
	await w.screenshot("bots-sidebar");
	await w.dark(true);
	await w.screenshot("bots-sidebar-dark");
	await w.dark(false);

	await w.click("Sweep");
	await w.panel(b.thread, "crew");
	await w.see("None at work");
	await w.screenshot("bots-panel");
});

const hex = async (secret: string, data: string) => {
	const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
	return [...new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(data)))].map((b) => b.toString(16).padStart(2, "0")).join("");
};

// Flux and Ember: a request is taken only from whom the user lets ask (and
// in Ember only with its signature); it reaches the bot it names (or whose
// post was replied to), marked as from outside Swarm, and its answer goes
// back as the bot's: a reply in its name, a comment with it as its agent.
test("asked from Flux and Ember", async (t) => {
	await t.run("create", "--name", "Lead", "--purpose", "say ready");
	await t.run("create", "--name", "Scout", "--purpose", "say ready");
	const lead = await bot(t, "Lead");
	const scout = await bot(t, "Scout");
	await idle(t, lead.thread);
	await idle(t, scout.thread);
	const told = async (thread: string, what: string) => t.until(async () => ((await t.call("Thread", { thread })).thread!.items.some((i) => i?.text?.includes(what)) ? true : null), { what: `told ${what}` });
	const untold = async (thread: string, what: string) => {
		await t.idle();
		return !(await t.call("Thread", { thread })).thread!.items.some((i) => i?.text?.includes(what));
	};
	const ember = await t.server((req) => (req.method === "POST" ? { json: { id: "m" + Math.random() } } : undefined));
	for (const [k, v] of Object.entries({ emberWebhook: ember.url + "/webhooks/abc/tok", emberSecret: "e1", emberUsers: "maya" })) await t.set(k, v);

	// Ember: Scout posts as itself, its key naming it.
	expect((await t.run("introduce", "Scout")).stdout).toBe("Scout posted in Ember.\n");
	const intro = ember.requests.at(-1)!.json<{ username: string; key: string; content: string }>();
	expect([intro.username, intro.key.startsWith(scout.id + "."), intro.content.includes("Reply to this")]).toEqual(["Scout", true, true]);
	// Its avatar, a PNG for Ember to fetch.
	const png = await t.http("GET", "/avatar?bot=" + scout.id);
	expect([png.status, png.headers["content-type"], png.body.slice(1, 4)]).toEqual([200, "image/png", "PNG"]);
	expect((await t.http("GET", "/avatar?bot=nobody")).status).toBe(404);
	const emberEvent = async (event: string, body: object, secret = "e1") => {
		const raw = JSON.stringify(body), ts = String(Math.floor(Date.now() / 1000));
		return t.http("POST", "/ember", { headers: { "x-ember-event": event, "x-ember-timestamp": ts, "x-ember-signature": "sha256=" + (await hex(secret, `${ts}.${raw}`)) }, body: raw });
	};
	expect((await emberEvent("ping", {})).status).toBe(204);
	const replying = (id: string, user: string, content: string) => ({ id, type: "reply", key: intro.key, user: { id: "u-" + user, username: user }, display_name: user, reply: { id: "r-" + id, content } });
	expect((await emberEvent("reply", replying("1", "maya", "check the deploy"), "wrong")).status).toBe(401);
	await emberEvent("reply", replying("2", "stranger", "from a stranger"));
	expect(await untold(scout.thread, "from a stranger")).toBe(true);
	await emberEvent("reply", replying("3", "maya", "triage the new crash"));
	await told(scout.thread, "triage the new crash");
	const text = (await t.call("Thread", { thread: scout.thread })).thread!.items.map((i) => i?.text ?? "").join("\n");
	expect(text).toContain("an Ember reply by maya");
	// Its answer, as its turn ends: a reply to Maya's, in its name.
	const answer = await t.until(async () => {
		const r = ember.requests.map((q) => q.json<{ reply_to?: string; username?: string; key?: string }>()).find((p) => p.reply_to === "r-3");
		return r ?? null;
	}, { what: "Scout's answer in Ember" });
	expect([answer!.username, answer!.key?.startsWith(scout.id + ".")]).toEqual(["Scout", true]);
	expect(await untold(lead.thread, "triage the new crash")).toBe(true);
	// "@Name" anywhere in the channel: by its post's key, or by name alone for a bot that hasn't posted; answered as a reply to that message.
	const mentioning = (id: string, user: string, content: string, mentioned: string, key?: string) => ({ id, type: "mention", key, mentioned, user: { id: "u-" + user, username: user }, display_name: user, message: { id: "m-" + id, content } });
	await emberEvent("mention", mentioning("4", "maya", "@Scout look at the flaky test", "Scout", intro.key));
	await told(scout.thread, "look at the flaky test");
	await emberEvent("mention", mentioning("5", "maya", "@lead plan the release", "lead"));
	await told(lead.thread, "plan the release");
	expect((await t.call("Thread", { thread: lead.thread })).thread!.items.some((i) => i?.text?.includes("mentions you"))).toBe(true);
	await t.until(async () => (ember.requests.some((q) => q.json<{ reply_to?: string; username?: string }>().reply_to === "m-5") ? true : null), { what: "Lead's answer in Ember" });

	// Flux: through the Flux plugin, stood in for, its comments read from a cursor.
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
	await t.reload(); // it looks at Flux as it starts
	await t.idle();
	const clock = await t.clock();
	const fc = (id: string, user: string, markdown: string, agent: object | null = null): FC => ({ id, issue: { id: "i1", key: "FLX-1", title: "Release notes", url: "https://flux.example/FLX-1" }, author: { id: "u-" + user, username: user, name: user }, markdown, agent, createdAt: new Date(clock.now()).toISOString() });
	const answers = () => flux.calls.filter((c) => c.name === "comment").map((c) => c.input as { issue: string; markdown: string; agent?: { name: string; icon: string; tint: { light: string }; threadId: string } });
	// Nobody listed: only the account Flux is signed in as asks; "@Lead" in code, or in an agent's comment, asks no one.
	comments.push(fc("c1", "you", "Hey @Lead, write the changelog"), fc("c2", "you", "`@Lead` in code asks no one"), fc("c3", "maya", "@Lead from maya"), fc("c4", "you", "@Lead from an agent", { name: "Claude", provider: "claude" }));
	await clock.advance(5_000);
	await told(lead.thread, "write the changelog");
	const commented = await t.until(async () => answers().find((a) => !a.markdown.startsWith("Only the people")) ?? null, { what: "Lead's comment in Flux" });
	expect([commented!.issue, commented!.agent?.name, commented!.agent?.threadId, commented!.agent?.icon.startsWith("data:image/svg+xml;base64,"), /^#[0-9a-f]{6}$/i.test(commented!.agent?.tint.light ?? "")]).toEqual(["FLX-1", "Lead", lead.thread, true, true]);
	expect(answers().filter((a) => a.markdown.startsWith("Only the people")).length).toBe(1); // maya's
	for (const what of ["in code asks no one", "from maya", "from an agent"]) expect(await untold(lead.thread, what)).toBe(true);
	// Listed members ask instead; a backlog over a page is read in full, each once.
	await t.set("fluxUsers", "maya");
	for (let i = 0; i < 55; i++) comments.push(fc("n" + i, "you", "nothing for a bot " + i));
	comments.push(fc("c5", "maya", "@lead plan the release"));
	await clock.advance(5_000);
	await told(lead.thread, "plan the release");
});
