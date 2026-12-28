import { createFakePluginHost, expect, test } from "swarm/testing";

test("status when Flux isn't set up", async () => {
	const host = await createFakePluginHost();
	try {
		const out = await host.run("status");
		expect(out.stdout).toContain("Flux: unconfigured");
		expect(out.stdout).toContain("Set Flux's URL");
	} finally {
		await host.close();
	}
});

test("a merge request moves its issue to In Review, and never completes it", async () => {
	const { requestStatus } = await import("./src/requeststatus");
	// Merged isn't released: a merge leaves the issue for whoever ships it.
	expect(requestStatus("progress", "merged", true)).toBe("review");
	expect(requestStatus("review", "merged", true)).toBe("review");
	expect(requestStatus("todo", "merged", false)).toBe("review");
	// Opened, an open issue goes to review; closed unmerged, back to work.
	expect(requestStatus("backlog", "opened", true)).toBe("review");
	expect(requestStatus("review", "closed", true)).toBe("progress");
	// What someone settled stays settled.
	expect(requestStatus("complete", "merged", true)).toBe("complete");
	expect(requestStatus("complete", "closed", true)).toBe("complete");
	expect(requestStatus("canceled", "merged", true)).toBe("canceled");
});

test("another plugin's cursor gives each new comment once, oldest first, a backlog over several calls", async () => {
	const { COMMENTS_PAGE } = await import("./src/rpc");
	const { Arrivals, MAX_ARRIVALS, readSince: readAt } = await import("./src/since");
	const arrivals = new Arrivals();
	const record = (id: string, v: number) => arrivals.record({ id, v });
	const gone = new Set<string>();
	const make = ({ id }: { id: string }) => (gone.has(id) ? null : { id, issue: { id: "i1", key: "ABC-1", title: "T", url: "u" }, author: null, markdown: id, agent: null, createdAt: "" });
	const readSince = (ws: string, v: number, since: string | undefined) => readAt(arrivals, ws, v, since, COMMENTS_PAGE, make, "comments");
	const ids = (r: { list: { id: string }[] }) => r.list.map((c) => c.id);
	// Without since: none of what came before, a cursor for now.
	record("old", 3);
	let r = readSince("w1", 4, undefined);
	expect(r.list).toEqual([]);
	record("a", 5);
	record("a", 5);
	record("b", 6);
	r = readSince("w1", 6, r.cursor);
	expect(ids(r)).toEqual(["a", "b"]);
	expect(ids(readSince("w1", 6, r.cursor))).toEqual([]);
	// Its own comment, taken at 9 before the copy has pulled past 7, comes at once;
	// one of someone else's pulled after it, at 8, still comes, and the first not again.
	record("mine", 9);
	r = readSince("w1", 7, r.cursor);
	expect(ids(r)).toEqual(["mine"]);
	record("theirs", 8);
	r = readSince("w1", 10, r.cursor);
	expect(ids(r)).toEqual(["theirs"]);
	expect(ids(readSince("w1", 10, r.cursor))).toEqual([]);
	// A backlog drains a page at a time, none lost or given twice, two of a
	// version at a page's edge too; one deleted since is left out.
	const backlog = Array.from({ length: 2 * COMMENTS_PAGE + 20 }, (_, n) => `k${n}`);
	backlog.forEach((id, n) => record(id, 11 + (n >= COMMENTS_PAGE ? n - 1 : n)));
	gone.add("k7");
	const seen: string[] = [];
	for (let n = 0; n < 4; n++) {
		r = readSince("w1", 11 + backlog.length, r.cursor);
		expect(r.list.length).toBeLessThan(COMMENTS_PAGE + 1);
		// More past it while a whole page was cut off, to ask for at once.
		expect(r.more).toBe(n < 2);
		seen.push(...ids(r));
	}
	expect(seen).toEqual(backlog.filter((id) => id !== "k7"));
	// Another workspace's cursor starts from now; one it never gave is refused.
	expect(readSince("w2", 500, r.cursor).list).toEqual([]);
	expect(() => readSince("w1", 500, "nonsense")).toThrow("isn't a cursor comments gave");
	// What's kept is bounded however long it runs.
	for (let n = 0; n < MAX_ARRIVALS + 10; n++) record(`m${n}`, 1000 + n);
	expect(arrivals.list).toHaveLength(MAX_ARRIVALS);
	expect(arrivals.list[0]!.id).toBe("m10");
});

test("a plugin's comment carries its agent, Flux's checks on it and its provider Swarm's", async () => {
	const { postComment, statusOf } = await import("./src/rpc");
	const issue = { id: "i1", key: "ABC-12" } as import("./src/contract").Issue;
	const posted: unknown[] = [];
	const target = {
		findIssue: (ref: string) => (ref === "ABC-12" || ref === "i1" ? issue : null),
		addComment: async (issueId: string, markdown: string, agent?: unknown) => {
			posted.push({ issueId, markdown, agent });
			return { id: "c1" } as import("./src/contract").Comment;
		},
		issueUrl: () => "https://flux.example.com/issue/ABC-12",
	};
	const icon = "data:image/svg+xml;base64,PHN2Zy8+";
	const out = await postComment(target, { issue: "ABC-12", markdown: "On it.", agent: { name: "Scout", provider: "claude-code", icon, tint: { light: "#112233", dark: "red" }, url: "https://bots.example.com/scout", threadId: "t1" } }, "bots");
	expect(out).toEqual({ id: "c1", url: "https://flux.example.com/issue/ABC-12" });
	// The tint that isn't hex is left out, as Flux's app leaves it.
	expect(posted[0]).toEqual({ issueId: "i1", markdown: "On it.", agent: { name: "Scout", provider: "plugin:bots", icon, url: "https://bots.example.com/scout", threadId: "t1" } });
	await postComment(target, { issue: "i1", markdown: "Plain." }, "bots");
	expect(posted[1]).toEqual({ issueId: "i1", markdown: "Plain.", agent: null });
	await expect(postComment(target, { issue: "ABC-99", markdown: "x" }, "bots")).rejects.toThrow("No Flux issue ABC-99");
	await expect(postComment(target, { issue: "ABC-12", markdown: " " }, "bots")).rejects.toThrow("The comment is empty");
	await expect(postComment(target, { issue: "ABC-12", markdown: "x", agent: { icon } }, "bots")).rejects.toThrow("needs a name");
	// status: the connection, as far as it's known.
	expect(statusOf({ state: "unconfigured", baseUrl: "", workspace: null, me: null })).toEqual({ connected: false });
	expect(statusOf({ state: "ready", baseUrl: "https://flux.example.com", workspace: { id: "w1", name: "Coldspire", slug: "c" } as never, me: { id: "u1", username: "ada", name: "Ada", email: "a@x" } as never })).toEqual({ connected: true, url: "https://flux.example.com", workspace: { id: "w1", name: "Coldspire" }, me: { id: "u1", username: "ada", name: "Ada" } });
});
