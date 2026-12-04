import { expect, test, type T } from "swarm/test";
import { jpegSize } from "./bytes";
import { hex, shown, typed } from "./values";

const HOME = `<!doctype html><html><head><title>Home</title>
<style>
body{font-family:system-ui,sans-serif;background:#fbfaf7;color:#1d1b16}
.hero{padding:72px 80px;display:flex;flex-direction:column;gap:20px}
h1{font-size:56px;line-height:60px;margin:0;letter-spacing:-0.02em}
p{font-size:18px;line-height:28px;margin:0;color:#5b5648}
.cta{display:flex;gap:12px}
button{font:600 15px system-ui;padding:12px 20px;border-radius:10px;border:0;background:#1d1b16;color:#fff}
</style></head><body onload="alert(1)">
<section class="hero"><h1>Ship twice as fast</h1><p>One place for every agent.</p>
<div class="cta"><button onclick="go()">Get started</button><button>See how</button></div>
<img src="https://example.com/p.png" alt="x"><script>document.title = "ran"</script></section></body></html>`;

type Thread = Awaited<ReturnType<T["thread"]>>;

/** Calls a tool as the thread's agent, and gives what it said. */
async function tool(thread: Thread, name: string, args: object = {}): Promise<string> {
	const before = (await thread.text()).length;
	await thread.send(`tool design_${name} ${JSON.stringify(args)}`);
	await thread.idle();
	return (await thread.text()).slice(before);
}

/** A thread with a design and its first frame drawn; null where this computer has no Chromium to draw with. */
async function drawn(t: T) {
	const thread = await t.thread("say Hi.");
	await thread.idle();
	expect(await tool(thread, "create", { title: "Launch page" })).toContain('"Launch page"');
	const said = await tool(thread, "frame", { title: "Home", html: HOME });
	if (said.includes("Design needs a Chromium")) {
		console.log("skipped: no Chromium on this computer");
		return null;
	}
	return { thread, said };
}

// ---- what needs no Chromium ----

test("a JPEG's size is read from its frame header, past the tables before it", async () => {
	// SOI, a quantization table (DQT), then a baseline frame of 640 by 480.
	const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xdb, 0x00, 0x04, 0x00, 0x00, 0xff, 0xc0, 0x00, 0x11, 0x08, 0x01, 0xe0, 0x02, 0x80, 0x03, 0x01, 0x22, 0x00]);
	expect(jpegSize(jpeg)).toEqual({ width: 640, height: 480 });
	expect(jpegSize(new Uint8Array([0x89, 0x50, 0x4e, 0x47]))).toBe(null);
	expect(jpegSize(new Uint8Array([0xff, 0xd8, 0xff]))).toBe(null);
});

// What the inspector shows of a style and takes for one: a wrong conversion writes a wrong style into the design.
test("styles as the inspector shows and takes them", async () => {
	expect(hex("rgb(23, 32, 27)")).toBe("#17201B");
	expect(hex("rgba(0, 0, 0, 0.5)")).toBe("#00000080");
	expect(hex("rgba(0, 0, 0, 0)")).toBe("");
	expect(hex("transparent")).toBe("");
	expect(hex("color(display-p3 1 0 0)")).toBe("color(display-p3 1 0 0)");
	expect(shown("font-size", "56px")).toBe("56");
	expect(shown("width", "128.594px")).toBe("128.59");
	expect(shown("padding", "14px 16px 14px 16px")).toBe("14 16");
	expect(shown("padding", "0px")).toBe("0");
	expect(shown("margin", "0px auto")).toBe("0 auto");
	expect(shown("line-height", "normal")).toBe("normal");
	expect(shown("opacity", "0.5")).toBe("50%");
	expect(shown("background-color", "rgba(0, 0, 0, 0)")).toBe("");
	expect(shown("font-family", '"Figtree", system-ui')).toBe("Figtree, system-ui");
	// What's typed: a bare number is pixels, but a small line height is a multiple; a color needs no #.
	expect(typed("font-size", "40")).toBe("40px");
	expect(typed("padding", "12 16")).toBe("12px 16px");
	expect(typed("width", "50%")).toBe("50%");
	expect(typed("width", "auto")).toBe("auto");
	expect(typed("line-height", "1.4")).toBe("1.4");
	expect(typed("line-height", "24")).toBe("24px");
	expect(typed("letter-spacing", "-0.5")).toBe("-0.5px");
	expect(typed("opacity", "50%")).toBe("0.5");
	expect(typed("opacity", "80")).toBe("0.8");
	expect(typed("opacity", "0.25")).toBe("0.25");
	expect(typed("color", "e2572c")).toBe("#e2572c");
	expect(typed("color", "tomato")).toBe("tomato");
	expect(typed("background-color", "  ")).toBe(null);
});

test("designs are made, named, listed and taken by a thread, with no Chromium", async (t) => {
	await t.set("chromePath", "/no/such/chromium");
	const thread = await t.thread("say Hi.");
	await thread.idle();
	expect(await tool(thread, "status")).toContain("This thread has no design yet");
	expect(await tool(thread, "create", { title: "  Checkout   redesign " })).toContain('"Checkout redesign"');
	expect(await tool(thread, "layout", { rename_design: "Checkout" })).toContain('The design is "Checkout" now');
	const id = /^(\S+)/.exec((await t.run("list")).stdout)![1]!;
	expect(await tool(thread, "status")).toContain(`Design ${id} "Checkout" (this thread's): no frame yet`);

	// Another thread takes the same design from the library; one that isn't there says so.
	const other = await t.thread("say Hi.");
	await other.idle();
	expect(await tool(other, "status")).toContain(`- ${id} "Checkout", 0 frames`);
	expect(await tool(other, "open", { design: id })).toContain('"Checkout" is this thread\'s design now');
	expect(await tool(other, "open", { design: "nope" })).toContain("There's no design nope");

	// Drawing needs the Chromium that isn't there: the agent is told where one comes from, and so is the panel.
	expect(await tool(thread, "frame", { html: "<p>Hi</p>" })).toContain("There's no Chromium at /no/such/chromium");
	const w = await t.window();
	await w.panel(thread, "design");
	await w.see("Design needs a Chromium");
	await w.see("Download Chromium");

	// It's kept: the plugin started again still has it, and its thread's link.
	await t.reload();
	expect(await tool(thread, "status")).toContain(`Design ${id} "Checkout" (this thread's)`);
});

// ---- with Chromium: each starts one, a second or two ----

test("an agent draws a frame, reads it, edits it and sees it", async (t) => {
	await t.set("sandbox", false);
	const o = await drawn(t);
	if (!o) return;
	const { thread } = o;
	// What runs or reaches elsewhere is left out, and said.
	expect(o.said).toContain('Drew frame f1 "Home" 1440×900');
	for (const left of ["onload on <body>", "onclick on <button>", "<script>", "https://example.com/p.png"]) expect(o.said).toContain(left);
	const html = await tool(thread, "read", { format: "html" });
	for (const gone of ["<script", "onclick", "onload", "example.com", "document.title"]) expect(html).not.toContain(gone);
	expect(html).toContain('<h1 data-d="e2">Ship twice as fast</h1>');

	const outline = await tool(thread, "read");
	expect(outline).toContain('#e2 h1 1280×60 at 80,72 "Ship twice as fast"');
	expect(outline).toContain('#e5 button');

	// Edits by id, all or none: one that can't be applied leaves the frame as it was.
	const edited = await tool(thread, "edit", { operations: [{ op: "set_text", id: "e2", text: "Ship three times as fast" }, { op: "set_style", id: "e2", style: { color: "#e2572c", fontSize: "64px" } }, { op: "duplicate", id: "e5" }, { op: "insert_html", parent: "e1", html: '<p class="note" onclick="x()">Free for small teams</p>' }] });
	expect(edited).toContain("4 operations applied");
	expect(edited).toContain('Copy of #e5: #e8, its texts #e8 "Get started"');
	expect(edited).toContain("Made: #e8, #e9");
	expect(edited).toContain("onclick on <p>");
	const refused = await tool(thread, "edit", { operations: [{ op: "set_text", id: "e2", text: "Lost" }, { op: "delete", id: "e99" }] });
	expect(refused).toContain("operations[1] (delete on #e99) was refused: no element #e99 in frame f1. Nothing of this edit was applied.");
	const after = await tool(thread, "read", { format: "html" });
	expect(after).toContain(">Ship three times as fast</h1>");
	expect(after).not.toContain("Lost");
	expect(await tool(thread, "read", { styles: ["e2"] })).toContain("font-size: 64px");

	// As tall as its content; a copy as the next state's start; the picture the agent looks at.
	expect(await tool(thread, "layout", { height: "fit" })).toMatch(/Frame f1 "Home" is 1440×\d{3} at 0,0/);
	expect(await tool(thread, "layout", { frame: "f1", duplicate: true, title: "Home / signed in" })).toContain('Copied frame f1 as f2 "Home / signed in"');
	expect(await tool(thread, "screenshot", { frame: "f2", element: "e2", scale: 2 })).toContain('A picture of #e2 of frame f2 "Home / signed in"');
	expect(await tool(thread, "status")).toContain('- f2 "Home / signed in" 1440×');

	// Exported to the thread's folder, and a picture file comes into the design from there.
	expect(await tool(thread, "export", { frame: "f1", path: "home.png" })).toContain("home.png");
	expect(await tool(thread, "export", { frame: "f1", format: "pdf" })).toContain("Home.pdf");
	expect(await tool(thread, "export", { frame: "f1", path: "home.html" })).toContain("one self-contained page");
	expect(await tool(thread, "asset", { path: "home.png", name: "Shot.PNG" })).toContain("as asset:shot.png");
	expect(await tool(thread, "asset", { path: "home.pdf" })).toContain("isn't a picture a design takes");
	expect(await tool(thread, "edit", { frame: "f1", operations: [{ op: "insert_html", html: '<img src="asset:shot.png" alt="The page">' }] })).toContain("1 operation applied");
	expect(await tool(thread, "read", { frame: "f1", format: "html" })).toContain('src="asset:shot.png"');

	// Pages keep flows apart. A frame drawn on a page that isn't there makes it, and the canvas goes there
	// with the agent; the frames of the pages not shown are read and changed all the same.
	const id = /^(\S+)/.exec((await t.run("list")).stdout)![1]!;
	expect(await tool(thread, "frame", { title: "Welcome", device: "phone", page: "Onboarding", html: "<h2>Welcome</h2>" })).toContain('Drew frame f3 "Welcome" 390×844 in "Launch page", on its page "Onboarding"');
	const listed = await tool(thread, "status");
	expect(listed).toContain('Page "Page 1":');
	expect(listed).toContain('Page "Onboarding" (the one the canvas shows):');
	expect(await tool(thread, "edit", { frame: "f1", operations: [{ op: "set_text", id: "e2", text: "On the page not shown" }] })).toContain("1 operation applied");
	expect(await tool(thread, "read", { frame: "f1" })).toContain('"On the page not shown"');
	expect(await tool(thread, "layout", { frame: "f2", page: "Onboarding" })).toContain('Frame f2 "Home / signed in" is');
	expect((await t.run("pages", "--design", id)).stdout).toContain('Page "Onboarding" (shown): 2 frames');
	// Started again, the canvas opens on the page it showed last: a frame drawn without one goes there.
	await t.reload();
	expect((await t.run("pages", "--design", id)).stdout).toContain('Page "Onboarding" (shown): 2 frames');
	expect(await tool(thread, "frame", { title: "Later", html: "<p>Later</p>" })).toContain('on its page "Onboarding"');
	await tool(thread, "layout", { frame: "f4", delete: true });
	// A page goes only once it's empty, and the first never does.
	expect((await t.run("page", "remove", "Onboarding", "--design", id)).stderr).toContain("still has frames");
	expect((await t.run("page", "remove", "Page 1", "--design", id)).stderr).toContain("keeps its first page");
	await tool(thread, "layout", { frame: "f3", delete: true });
	await tool(thread, "layout", { frame: "f2", page: "Page 1" });
	expect((await t.run("page", "remove", "Onboarding", "--design", id)).stdout).toContain('Took the page "Onboarding" away');
	expect(await tool(thread, "status")).toContain('- f2 "Home / signed in" 1440×');
});

test("the user selects, edits and comments on the canvas, and the agent hears of it", async (t) => {
	await t.set("sandbox", false);
	const w = await t.window();
	await w.resize(1400, 900);
	const o = await drawn(t);
	if (!o) return;
	const { thread } = o;
	const id = /^(\S+)/.exec((await t.run("list")).stdout)![1]!;

	// The agent drew while the window was elsewhere: as it comes to the thread, the Design panel is beside
	// it by itself, the canvas live in it, and the turn that drew has its card in the timeline.
	await w.click("say Hi.");
	await w.see("The canvas");
	await w.see("Drew Home");
	await w.see("Launch page");

	// A click on the canvas reaches the page: the middle of it is the frame.
	await w.click("The canvas");
	await t.until(async () => (await t.run("status", "--design", id)).stdout.includes('The user has selected frame f1 "Home".'), { what: "the click to select the frame" });
	await w.see("Fit its content");

	// The frame's elements are a tree of layers; a row selects on the canvas. An element selected shows in the
	// inspector and above the composer, and goes with the next message, for the agent alone.
	await t.run("select", "--clear", "--design", id);
	await w.click("Show the inspector");
	await w.see("Layers");
	await w.click("Select the h1 Ship twice as fast");
	await w.see("Enter applies a field");
	expect((await t.run("status", "--design", id)).stdout).toContain('The user has selected in frame f1 "Home": #e2 <h1> "Ship twice as fast" (1280×60).');
	await w.see('Design: <h1> "Ship twice as fast" selected');
	await thread.send("say Which one?");
	await thread.idle();
	expect(await thread.text()).toContain(`<context from="Design">\nOn this thread's design canvas ("Launch page", design ${id}), the user has selected in frame f1 "Home": #e2 <h1> "Ship twice as fast" (1280×60).`);

	// The inspector's field edits it; undo takes the edit back.
	await w.click("Font size");
	await w.key("Mod+A");
	await w.type("40px");
	await w.key("Enter");
	const styles = async () => (await t.run("read", "f1", "--styles", "e2", "--design", id)).stdout;
	await t.until(async () => (await styles()).includes("font-size: 40px"), { what: "the field's edit" });
	await w.click("Undo Edit");
	await t.until(async () => (await styles()).includes("font-size: 56px"), { what: "the undo" });

	// A comment where the comment tool points: pinned, read by the agent, answered and resolved.
	await w.click("Comment (C)");
	await w.click("The canvas");
	await w.see("Comment on Home");
	await w.click("What should change here?");
	await w.type("Make the headline the brand orange");
	await w.click("Comment");
	await w.see("Comment 1");
	expect((await t.run("comments", "--design", id)).stdout).toMatch(/1\. on frame f1 "Home" at \d+,\d+, by the user: Make the headline the brand orange/);
	await t.run("select", "--clear", "--design", id);
	await w.gone("Design: <h1>");
	expect(await tool(thread, "comments", { reply: "1", text: "Done: it's #e2572c now.", resolve: "1" })).toContain("Resolved comment 1");
	await w.see("Done: it's #e2572c now.");
	await w.see("Comment 1 · resolved");
	expect(await tool(thread, "comments")).toContain("No open comments");
});

test("a turn's card restores the design to before it, and is there after a restart", async (t) => {
	await t.set("sandbox", false);
	const o = await drawn(t);
	if (!o) return;
	const id = /^(\S+)/.exec((await t.run("list")).stdout)![1]!;
	// Another thread takes the design, and one turn of its agent's changes a frame and draws another.
	const other = await t.thread("say Hi.");
	await other.idle();
	await tool(other, "open", { design: id });
	await other.send(`tool design_edit ${JSON.stringify({ operations: [{ op: "set_text", id: "e2", text: "Changed by the other thread" }] })}`);
	await other.idle();
	expect(await tool(o.thread, "read", { format: "html" })).toContain("Changed by the other thread");

	await t.reload();
	const w = await t.window();
	await w.panel(other, "design");
	await w.see("Changed Home");
	await w.click("Restore previous version");
	await w.click("Restore");
	await w.see("restored to before this turn");
	expect(await tool(o.thread, "read", { format: "html" })).toContain(">Ship twice as fast</h1>");
	// The restore is a change like any other: the canvas's undo takes it back.
	expect((await t.run("undo", "--design", id)).stdout).toContain("Undid: Restore previous version");
	expect(await tool(o.thread, "read", { format: "html" })).toContain("Changed by the other thread");
});
