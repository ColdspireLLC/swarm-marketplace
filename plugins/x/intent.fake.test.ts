import { expect, test } from "swarm/testing";

// What Post opens: X's compose page with the part written, replying to
// what it answers (a thread's part to the part before), quoting what it
// quotes; and a post's link read back, and a post found by its text.
test("Post's link to X's compose page, a post's link, and a draft found among posts", async () => {
	const { alike, idOf, intentUrl, length } = await import("./intent");
	const reply = { parts: [{ text: "Swarm: every agent gets its own thread & worktree." }], posted: [], replyTo: "2001", quoteOf: "" };
	expect(intentUrl(reply)).toBe("https://x.com/intent/post?text=Swarm%3A%20every%20agent%20gets%20its%20own%20thread%20%26%20worktree.&in_reply_to=2001");
	const quote = { parts: [{ text: "This." }], posted: [], replyTo: "", quoteOf: "3001" };
	expect(intentUrl(quote)).toBe("https://x.com/intent/post?text=This.&url=https%3A%2F%2Fx.com%2Fi%2Fstatus%2F3001");
	// A thread's second part replies to its first, once that's posted.
	const thread = { parts: [{ text: "One" }, { text: "Two" }], posted: ["4001"], replyTo: "", quoteOf: "" };
	expect(intentUrl(thread)).toBe("https://x.com/intent/post?text=Two&in_reply_to=4001");

	expect(idOf("https://x.com/swarmdotdev/status/1871234567890?s=20")).toBe("1871234567890");
	expect(idOf("https://twitter.com/i/web/status/1871234567890")).toBe("1871234567890");
	expect(idOf("https://x.com/swarmdotdev")).toBe("");
	// A link is 23 characters, however long.
	expect(length(`See ${"https://example.com/" + "a".repeat(80)}`)).toBe(27);

	expect(alike("Swarm 0.12 is out: Buds keep a crew.", "@maya Swarm 0.12 is out! Buds keep a crew. https://t.co/x")).toBe(1);
	expect(alike("Swarm 0.12 is out: Buds keep a crew.", "frontend discourse is so back")).toBeLessThan(0.8);
});
