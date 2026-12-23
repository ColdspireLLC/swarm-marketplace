import { expect, test, type T } from "swarm/test";
import { jpegSize } from "./bytes";
import { answers, bring, current, done, keep, later, none, note, pick, rejected, start, told, undo, without } from "./choices";
import { colorAt, contrast, fromHsv, gradientCss, parse, parseGradient, parseShadows, shadowsCss, toHex, toHsv } from "./color";
import { guessFace, weightFrom } from "./fontfile";
import { cssUrl, familyOf, find, search, stack } from "./fonts";
import { iconSvg } from "./icons";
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

/** The path of a font whose every letter is a block as wide as its size, Block Mono SemiBold: its folder a project, for the plugin to read there. */
async function blockMono(t: T): Promise<string> {
	const dir = `${t.plugin.dir}/testdata`;
	await t.call("AddProject", { dir });
	return `${dir}/block-mono-semibold.ttf`;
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

// The picker writes what it reads back into the design: a color off by a step, or a gradient's stop lost, is the user's design changed.
test("colors, gradients and shadows as the picker reads and writes them", async () => {
	expect(parse("#abc")).toEqual({ r: 170, g: 187, b: 204, a: 1 });
	expect(parse("rgba(0, 0, 0, 0.5)")).toEqual({ r: 0, g: 0, b: 0, a: 0.5 });
	expect(parse("rgb(255 0 0 / 25%)")).toEqual({ r: 255, g: 0, b: 0, a: 0.25 });
	expect(toHex(parse("hsl(120, 100%, 25%)")!)).toBe("#008000");
	expect(parse("var(--brand)")).toBe(null);
	// Through hue, saturation and brightness and back, every channel comes back as it was.
	for (const c of ["#D4572A", "#000000", "#FFFFFF", "#17201B", "#6E56CF80"]) expect(toHex(fromHsv(toHsv(parse(c)!)))).toBe(c);
	expect(Math.round(contrast(parse("#000")!, parse("#fff")!))).toBe(21);

	const g = parseGradient("linear-gradient(135deg, rgb(255, 179, 138), rgb(212, 87, 42) 80%, rgb(0, 0, 0))")!;
	expect(g).toEqual({ kind: "linear", angle: 135, stops: [{ color: "#FFB38A", at: 0 }, { color: "#D4572A", at: 80 }, { color: "#000000", at: 100 }] });
	expect(gradientCss(g)).toBe("linear-gradient(135deg, #FFB38A 0%, #D4572A 80%, #000000 100%)");
	expect(parseGradient("linear-gradient(to right, red, blue)")!.angle).toBe(90);
	expect(parseGradient("radial-gradient(circle at center, rgb(0, 0, 0) 0%, rgb(255, 255, 255) 100%)")!.kind).toBe("radial");
	expect(parseGradient('url("a.png")')).toBe(null);
	expect(colorAt({ kind: "linear", angle: 90, stops: [{ color: "#000000", at: 0 }, { color: "#FFFFFF", at: 100 }] }, 50)).toBe("#808080");

	const shadows = parseShadows("rgba(0, 0, 0, 0.1) 0px 4px 12px 0px, rgb(255, 0, 0) 0px 0px 0px 2px inset");
	expect(shadows).toEqual([
		{ x: 0, y: 4, blur: 12, spread: 0, color: "#0000001A", inset: false },
		{ x: 0, y: 0, blur: 0, spread: 2, color: "#FF0000", inset: true },
	]);
	expect(shadowsCss(shadows)).toBe("0px 4px 12px 0px #0000001A, inset 0px 0px 0px 2px #FF0000");
	expect(parseShadows("none")).toEqual([]);
	expect(shadowsCss([])).toBe(null);
});

// A font picked writes the stylesheet a frame loads it by: a wrong address loads nothing, and the frame falls back.
test("a font's stylesheet, its stack, and the picker's search", async () => {
	expect(cssUrl(find("Inter")!)).toBe("https://fonts.googleapis.com/css2?family=Inter:ital,wght@0,100..900;1,100..900&display=swap");
	expect(cssUrl(find("bebas neue")!)).toBe("https://fonts.googleapis.com/css2?family=Bebas+Neue:wght@400&display=swap");
	expect(cssUrl(find("Lato")!)).toContain("family=Lato:ital,wght@0,100;0,300;0,400;0,700;0,900;1,100;");
	expect(stack(find("Playfair Display")!)).toBe('"Playfair Display", ui-serif, Georgia, serif');
	expect(familyOf('"Space Grotesk", system-ui, sans-serif')).toBe("Space Grotesk");
	expect(search("grotesk").map((f) => f.family)).toContain("Space Grotesk");
	expect(search("", "mono").every((f) => f.kind === "mono")).toBe(true);
	expect(search("play")[0]!.family.toLowerCase().startsWith("play")).toBe(true);
});

// A packed font's file tells its face by its name alone: a wrong guess and the frame's text falls back.
test("a font's face as its file's name tells it", async () => {
	const said = (file: string) => Object.values(guessFace(file)).join("|");
	expect(said("Geist-SemiBoldItalic.woff2")).toBe("Geist|600|italic");
	expect(said("inter-latin-700-normal.woff2")).toBe("Inter|700|normal");
	expect(said("InterVariable.woff2")).toBe("Inter|100 900|normal");
	expect(said("JetBrainsMono[wght].woff2")).toBe("Jet Brains Mono|100 900|normal");
	expect(said("Black.woff")).toBe("Black|400|normal");
	expect([weightFrom("600"), weightFrom("bold"), weightFrom("100..900"), weightFrom("heavyish"), weightFrom("900 100")]).toEqual(["600", "700", "100 900", null, null]);
});

test("an icon's SVG as a frame holds it", async () => {
	const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="1em" height="1em" viewBox="0 0 24 24"><g fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="8"/></g></svg>';
	expect(iconSvg(svg, { size: 20 })).toBe('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" style="flex-shrink:0"><g fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="8"/></g></svg>');
	const named = iconSvg(svg, { size: 16, color: "#d4572a", stroke: 1.5, label: 'Search "all"' });
	expect(named).toContain('role="img" aria-label="Search all"');
	expect(named).toContain('style="color:#d4572a;flex-shrink:0"');
	expect(named).toContain('stroke-width="1.5"');
	expect(() => iconSvg("Not found")).toThrow("not an SVG");
});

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

// The project's own typeface: kept across a restart, told to the next agent, and taken out again.
test("a design holds the project's own font files", async (t) => {
	const thread = await t.thread("say Hi.");
	await thread.idle();
	await tool(thread, "create", { title: "Terminal" });
	const path = await blockMono(t);
	expect(await tool(thread, "asset", { path })).toContain('Added the font Block Mono, weight 600, to "Terminal"');
	expect(await tool(thread, "asset", { path, weight: "700", style: "italic" })).toContain("weight 700, italic");
	// The same face again is the same font, its file replaced.
	expect(await tool(thread, "asset", { path })).toContain("Replaced the font Block Mono, weight 600");
	await t.reload();
	expect(await tool(thread, "status")).toContain("Fonts it holds the files of, named in a font-family as any: Block Mono (600, 700 italic).");
	expect(await tool(thread, "asset", { path: `${t.plugin.dir}/design.test.ts` })).toContain("nor a font");
	expect(await tool(thread, "asset", { remove: "Block Mono" })).toContain("Took block-mono-semibold");
	expect(await tool(thread, "status")).not.toContain("Block Mono");
});

// A font named and never loaded is drawn as another, and no picture says so: the frame loads it, or the agent hears.
test("a frame's text is drawn in the fonts its styles name, or the agent is told", async (t) => {
	const d = await drawn(t);
	if (!d) return;
	const { thread } = d;
	const style = `<style>:root{--mono:"JetBrains Mono",monospace}body{font-family:Geist,system-ui}code{font:500 14px/1.4 var(--mono)}.brand{font-family:"Brand Sans",Inter,sans-serif}.k{font-family:"Block Mono",monospace;font-weight:600}</style>`;
	const said = await tool(thread, "frame", { title: "Type", html: `${style}<p>Set in Geist</p><code>npm i</code><h2 class="brand">Brand</h2><p class="k" style="display:inline-block">aaaa</p>` });
	for (const name of ["Geist", "JetBrains Mono", "Inter"]) expect(said).toMatch(new RegExp(`Loaded [^\\n]*${name}[^\\n]* from Google Fonts`));
	expect(said).toMatch(/No font here is called "Brand Sans": #e\d+ is drawn in Inter instead/);
	expect(said).toContain('No font here is called "Block Mono"');
	const html = await tool(thread, "read", { frame: "f2", format: "html" });
	for (const family of ["Geist", "JetBrains+Mono", "Inter"]) expect(html).toContain(`css2?family=${family}:`);
	expect(await tool(thread, "status")).toContain("Its fonts, by how many frames load each: ");

	// Its file added, the frame there is drawn in it: a letter of this one is as wide as it's tall.
	expect(await tool(thread, "asset", { path: await blockMono(t) })).toContain("Added the font Block Mono");
	await tool(thread, "edit", { frame: "f2", operations: [{ op: "set_style", id: "e4", style: { fontSize: "20px" } }] });
	expect(await tool(thread, "read", { frame: "f2" })).toMatch(/#e4 p\.k 80×\d+ /);
	const page = (await t.runIn(thread, "export", "f2", "--format", "html", "-o", "page.html")).stdout;
	expect(page).toContain("one self-contained page");

	// An edit that names a font loads it too; one refused links nothing. Another frame in a font of its own is said.
	expect(await tool(thread, "edit", { frame: "f2", operations: [{ op: "set_style", id: "e1", style: { fontFamily: "Lora, serif" } }] })).toContain("Loaded Lora from Google Fonts");
	expect(await tool(thread, "edit", { frame: "f2", operations: [{ op: "set_style", id: "e1", style: { fontFamily: "Oswald" } }, { op: "delete", id: "e99" }] })).toContain("Nothing of this edit was applied");
	expect(await tool(thread, "read", { frame: "f2", format: "html" })).not.toContain("Oswald");
	expect(await tool(thread, "frame", { title: "Stray", html: "<p style='font-family:Poppins'>Hello</p>" })).toContain("It's set in Poppins, and the design's other frames in ");
});

test("an agent draws a frame, reads it, edits it and sees it", async (t) => {
	await t.set("sandbox", false);
	const o = await drawn(t);
	if (!o) return;
	const { thread } = o;
	// What reaches elsewhere is left out, and said; scripts and handlers are kept, inert until the frame is played.
	expect(o.said).toContain('Drew frame f1 "Home" 1440×900');
	expect(o.said).toContain("https://example.com/p.png");
	expect(o.said).toContain("It has scripts or links, which run only when it's played");
	const html = await tool(thread, "read", { format: "html" });
	for (const gone of ["example.com", "onload"]) expect(html).not.toContain(gone);
	expect(html).not.toMatch(/ on[a-z]+=/);
	expect(html).toContain('data-js-onclick="go()"');
	expect(html).toMatch(/<script type="text\/x-design-script" data-d="e\d+">document.title = "ran"<\/script>/);
	expect(html).toContain('<h1 data-d="e2">Ship twice as fast</h1>');

	const outline = await tool(thread, "read");
	expect(outline).toContain('#e2 h1 1280×60 at 80,72 "Ship twice as fast"');
	expect(outline).toContain('#e5 button');

	// Edits by id, all or none: one that can't be applied leaves the frame as it was.
	const edited = await tool(thread, "edit", { operations: [{ op: "set_text", id: "e2", text: "Ship three times as fast" }, { op: "set_style", id: "e2", style: { color: "#e2572c", fontSize: "64px" } }, { op: "duplicate", id: "e5" }, { op: "insert_html", parent: "e1", html: '<p class="note" onclick="x()" style="background:linear-gradient(90deg,#ffd27a,#e2572c)">Free for small teams</p>' }] });
	expect(edited).toContain("4 operations applied");
	expect(edited).toContain('Copy of #e5: #e9, its texts #e9 "Get started"');
	expect(edited).toContain("Made: #e9, #e10");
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
	// As a vector drawing for Figma: its texts as text in their font, its boxes as shapes in their fills.
	const svg = (await t.runIn(thread, "export", "f1", "--format", "svg", "-o", "-")).stdout;
	expect(svg).toMatch(/<text fill="#e2572c" font-family="system-ui, sans-serif" font-size="64"[^>]*><tspan [^>]*>Ship three times as fast<\/tspan>/);
	expect(svg).toMatch(/<rect [^>]*rx="10" fill="#1d1b16"\/>/);
	expect(svg).toMatch(/<linearGradient [^>]*><stop offset="0" stop-color="#ffd27a"\/><stop offset="1" stop-color="#e2572c"\/><\/linearGradient>/);
	expect(await tool(thread, "export", { frame: "f1", element: "e5", format: "svg" })).toContain("Home-e5.svg");
	expect(await tool(thread, "export", { frame: "f1", element: "e5", format: "pdf" })).toContain("An element exports as svg or png");
	// Its CSS to paste: what was set on it, none of what every element has.
	const css = (await t.runIn(thread, "read", "f1", "--element", "e2", "--css")).stdout;
	for (const set of ["font-size: 64px;", "line-height: 60px;", "letter-spacing: -0.02em;", "margin: 0;", "color: #e2572c;"]) expect(css).toContain(set);
	for (const plain of ["display", "width", "font-style", "position"]) expect(css).not.toContain(`${plain}:`);
	expect(await tool(thread, "asset", { path: "home.png", name: "Shot.PNG" })).toContain("as asset:shot.png");
	expect(await tool(thread, "asset", { path: "home.pdf" })).toContain("isn't a picture a design takes");
	expect(await tool(thread, "edit", { frame: "f1", operations: [{ op: "insert_html", html: '<img src="asset:shot.png" alt="The page">' }] })).toContain("1 operation applied");
	expect(await tool(thread, "read", { frame: "f1", format: "html" })).toContain('src="asset:shot.png"');

	// Pages keep flows apart. A frame drawn on a page that isn't there makes it, and the canvas goes there
	// with the agent; the frames of the pages not shown are read and changed all the same.
	const id = /^(\S+)/.exec((await t.run("list")).stdout)![1]!;
	expect(await tool(thread, "frame", { title: "Welcome", device: "phone", page: "Onboarding", html: "<h2>Welcome</h2>" })).toContain('Drew frame f3 "Welcome" 390×844 in "Launch page", on its page "Onboarding"');
	const listed = await tool(thread, "status");
	expect(listed).toMatch(/Page "Page 1", \d+ KB:/);
	expect(listed).toMatch(/Page "Onboarding" \(the one the canvas shows\), \d+ KB:/);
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

const COUNTER = `<style>output{display:block;font:600 24px system-ui} html[data-size=large] output{font-size:48px} #add{background:var(--accent);color:#fff}</style>
<output id="n" data-name="total">0</output>
<button id="add" onclick="const n = document.getElementById('n'); n.textContent = Number(n.textContent) + 1">Add</button>
<button data-goto="Done" data-set="plan=pro" data-transition="push-left" data-duration="200">Finish</button>`;

test("a frame plays: its scripts run apart from the canvas, its links go to the frame they name, its tweaks reach it", async (t) => {
	await t.set("sandbox", false);
	const thread = await t.thread("say Hi.");
	await thread.idle();
	await tool(thread, "create", { title: "Counter" });
	const tweaks = [{ id: "accent", type: "color", value: "#e2572c" }, { id: "size", type: "choice", options: ["small", "large"], value: "small" }];
	const said = await tool(thread, "frame", { title: "Count", width: 400, height: 300, html: COUNTER, tweaks, fonts: ["Geist:wght@400"] });
	if (said.includes("Design needs a Chromium")) {
		console.log("skipped: no Chromium on this computer");
		return;
	}
	expect(said).toContain("Its 2 tweaks show in the inspector");
	const done = `<h1 data-name="total">Done</h1><button data-goto="back">Back</button><a data-goto="Count" data-trigger="key:Escape" data-transition="smart" data-easing="spring">Again</a><p id="plan"></p><script>nope()</script><script>addEventListener("state", (e) => (document.getElementById("plan").textContent = e.detail.plan || ""))</script>`;
	// On a page of its own: links cross pages as they go within one.
	await tool(thread, "frame", { title: "Done", width: 400, height: 300, page: "Ending", html: done });
	// Drawn and edited, nothing ran.
	expect(await tool(thread, "read", { frame: "f1", format: "html" })).toContain(">0</output>");

	// Played, its handler counts; how it ended is kept as a frame of its own.
	const counted = await tool(thread, "play", { frame: "f1", steps: [{ click: "Add" }, { click: "#add", shot: true }], keep: "Count / two" });
	expect(counted).toContain('1. clicked #e2 "Add"');
	expect(counted).toContain("Its scripts said nothing wrong.");
	expect(counted).toContain("1 picture, in order: after step 2");
	expect(counted).toContain('Kept how it ended as a frame of its own: Drew frame f3 "Count / two"');
	const two = await tool(thread, "read", { frame: "f3", format: "html" });
	expect(two).toContain(">2</output>");
	expect(two).toContain("family=Geist");
	// A link goes to the frame it names, and what that frame's script said wrong is told.
	const went = await tool(thread, "play", { frame: "f1", steps: [{ click: "Finish" }] });
	expect(went).toContain('→ went to frame f2 "Done" by push left, 200 ms ease-out, state plan=pro');
	expect(went).toContain('It ended on frame f2 "Done".');
	expect(went).toContain("nope is not defined");
	// Each link by its trigger and transition, which the step waits out: a smart animate moves what the frames share
	// (by data-name, else by id), and back goes back the way it came.
	const flow = await tool(thread, "play", { frame: "f1", steps: [{ click: "Finish" }, { key: "Escape" }, { click: "Finish" }, { click: "Back", shot: true }] });
	expect(flow).toContain('→ went to frame f1 "Count" by smart animate, 300 ms spring, 2 elements matched by data-name or id');
	expect(flow).toContain('→ went back to frame f1 "Count" by push right, 200 ms ease-out');
	expect(flow).not.toContain("It ended on");
	// What a smart animate lays out for the while (its texts reflowing, apart, the words they had fading out) is
	// all put back as it ends: a frame kept just after has nothing of it.
	const again = await tool(thread, "play", { frame: "f1", steps: [{ click: "Finish" }, { key: "Escape" }], keep: "Count / again" });
	const kept = /Drew frame (f\d+) "Count \/ again"/.exec(again)![1]!;
	const html = await tool(thread, "read", { frame: kept, format: "html" });
	expect(html).toContain(">0</output>");
	expect(html).not.toContain("design-flow");
	expect(html).not.toContain("important");
	expect(html).not.toContain(">Done<");
	// What a link sets (data-set) is the prototype's state, which the frame it goes to gets.
	const chose = await tool(thread, "play", { frame: "f1", steps: [{ click: "Finish" }], keep: "Done / pro" });
	expect(await tool(thread, "read", { frame: /Drew frame (f\d+) "Done \/ pro"/.exec(chose)![1]!, format: "html" })).toContain('id="plan" data-d="e4">pro</p>');
	expect(await tool(thread, "play", { frame: "f1", steps: [{ click: "Nothing like it" }] })).toContain('Nothing in frame f1 "Count" is "Nothing like it"');

	// Its tweaks set its CSS variables, and a choice the attribute its CSS selects by.
	expect(await tool(thread, "read", { frame: "f1", styles: ["e2"] })).toContain("background-color: rgb(226, 87, 44)");
	expect(await tool(thread, "edit", { frame: "f1", operations: [{ op: "set_tweak", id: "size", value: "large" }] })).toContain("1 operation applied");
	expect(await tool(thread, "read", { frame: "f1", styles: ["e1"] })).toContain("font-size: 48px");
	expect(await tool(thread, "edit", { frame: "f1", operations: [{ op: "set_tweak", id: "size", value: "huge" }] })).toContain(`"huge" isn't a value tweak --size takes`);

	// The whole design, as one page that plays.
	expect(await tool(thread, "export", { frame: "f1", format: "prototype", path: "counter.html" })).toContain("as one page that plays");
});

test("the user selects, edits and comments on the canvas, and the agent hears of it", async (t) => {
	await t.set("sandbox", false);
	const w = await t.window();
	await w.resize(1400, 900);
	const o = await drawn(t);
	if (!o) return;
	const { thread } = o;
	const id = /^(\S+)/.exec((await t.run("list")).stdout)![1]!;
	// A script that fails, which only playing the frame finds.
	await tool(thread, "edit", { operations: [{ op: "insert_html", html: "<script>nope()</script>" }] });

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

	// The frame has scripts: played from the tools, they run apart from the canvas, and the agent hears of
	// it, and once of what they said wrong.
	await w.click("Play Home");
	let said = "";
	await t.until(async () => (said += (await t.run("status", "--design", id)).stdout).includes("frame f1, error: Uncaught ReferenceError: nope is not defined"), { what: "the play's error told" });
	expect(said).toContain('The user is playing frame f1 "Home"');
	expect((await t.run("status", "--design", id)).stdout).not.toContain("nope is not defined");
	await w.click("Stop playing (Esc)");
	await t.until(async () => !(await t.run("status", "--design", id)).stdout.includes("is playing"), { what: "the play to stop" });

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
	await w.scroll("Position", 0, 260);
	await w.click("Font size");
	await w.key("Mod+A");
	await w.type("40px");
	await w.key("Enter");
	const styles = async () => (await t.run("read", "f1", "--styles", "e2", "--design", id)).stdout;
	await t.until(async () => (await styles()).includes("font-size: 40px"), { what: "the field's edit" });
	await w.click("Undo Edit");
	await t.until(async () => (await styles()).includes("font-size: 56px"), { what: "the undo" });

	// The color picker: a color of the frame's own, kept as the text's.
	await w.scroll("Type", 0, 200);
	await w.click("Pick Text color");
	await w.see("In this frame");
	await w.scroll("Close Text color's picker", 0, 300);
	await w.click("#5B5648");
	await t.until(async () => (await styles()).includes("color: rgb(91, 86, 72)"), { what: "the picked color" });
	await w.scroll("In this frame", 0, -500);
	// The font picker: a Google Font found by its name, linked into the frame and set as the heading's.
	await w.click("Font: system-ui");
	await w.click("Search 1,600+ fonts");
	await w.type("Space Grot");
	await w.click("Space Grotesk");
	await t.until(async () => (await styles()).includes('font-family: "Space Grotesk", ui-sans-serif'), { what: "the picked font" });
	expect((await t.run("read", "f1", "--html", "--design", id)).stdout).toContain("fonts.googleapis.com/css2?family=Space+Grotesk:wght@300..700");
	// Its code to paste, as the inspector shows it: the CSS set on it, the font just picked too, once the
	// inspector shows that font and has read its code (the Copy buttons wait for it to be read again).
	await w.see("Font: Space Grotesk");
	await w.gone("Reading its styles…");
	await w.scroll("Font: Space Grotesk", 0, 2000);
	await w.click("Copy CSS");
	await t.until(async () => (await w.clipboard()).startsWith("h1 {"), { what: "the CSS copied" });
	const copied = await w.clipboard();
	for (const set of ['font-family: "Space Grotesk"', "font-size: 56px;", "letter-spacing: -0.02em;", "color: #5b5648;"]) expect(copied).toContain(set);
	expect(copied).not.toContain("display:");
	await w.click("Copy HTML");
	await t.until(async () => (await w.clipboard()).startsWith("<h1"), { what: "the HTML copied" });
	const markup = await w.clipboard();
	expect(markup).toMatch(/^<h1[^>]*>Ship twice as fast<\/h1>$/);
	expect(markup).not.toContain("data-d");

	// Its link, as played: where it goes and by which transition, written on it as an agent would write it. Its
	// section is a little above its code, once that's read.
	await w.scroll("Copy CSS", 0, -3000);
	await t.run("select", "f1", "e5", "--design", id);
	// The inspector shows the button (its path over it), and its code read: only then is its height what it stays.
	await w.see("Select the button #e5");
	await w.see("Where it goes as it's played");
	await w.gone("Reading its styles…");
	await w.scroll("Layout", 0, 3000);
	await w.scroll("Copy CSS", 0, -250);
	await w.click("Where it goes as it's played");
	await w.click("Back, the way it came");
	await w.click("Its transition");
	await w.click("Push");
	const html = async () => (await t.run("read", "f1", "--html", "--design", id)).stdout;
	await t.until(async () => (await html()).includes('data-goto="back" data-transition="push-left" data-duration="300" data-easing="ease-out"'), { what: "the link set" });

	// A comment where the comment tool points: pinned, read by the agent, answered and resolved. With
	// nothing selected, no bar of the selection's floats over the canvas's middle, where the clicks go.
	await t.run("select", "--clear", "--design", id);
	await w.gone("Comment on it");
	await w.click("Comment (C)");
	await w.click("The canvas, commenting");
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
	await w.click("Close the comment");
	await w.gone("Reopen it");

	// The tools draw: a rectangle in the frame where it's clicked, and off every frame, a frame of its own.
	await w.click("Rectangle (R)");
	await w.click("The canvas, drawing a rectangle");
	await w.see("Undo Draw rectangle");
	expect((await t.run("read", "f1", "--html", "--design", id)).stdout).toMatch(/<div data-d="e\d+" style="position: absolute; left: \d+px; top: \d+px; width: 100px; height: 100px; background: rgb\(217, 217, 217\);"><\/div>/);
	// With a second frame far off and the design fitted, the canvas's middle is between them.
	await t.run("select", "--clear", "--design", id);
	await w.gone("Design: <div> selected");
	await tool(thread, "layout", { frame: "f1", duplicate: true });
	await tool(thread, "layout", { frame: "f2", x: 4000, y: 0 });
	await w.key("1");
	await w.click("Frame (F): drag one out, on the canvas or in a frame");
	await w.click("The canvas, drawing a frame");
	await w.see("Frame 1");
	expect((await t.run("status", "--design", id)).stdout).toMatch(/f3 "Frame 1" 390×844/);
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

// ---- a whole product in one design ----

/** A frame's HTML of about n KB: a heading, and a long paragraph. */
const weighing = (title: string, kb: number) => `<h1>${title}</h1><p>${"Lorem ipsum dolor sit amet. ".repeat(Math.ceil((kb * 1000) / 28))}</p>`;

/** Sends each call as a line of one turn of the thread's agent, and gives what the turn said. */
async function turn(thread: Thread, calls: [string, object][], timeout = 180_000): Promise<string> {
	const before = (await thread.text()).length;
	await thread.send(calls.map(([name, args]) => `tool design_${name} ${JSON.stringify(args)}`).join("\n"));
	await thread.idle({ timeout });
	return (await thread.text()).slice(before);
}

const designId = async (t: T, title: string) => new RegExp(`^(\\S+)\\s+\\d+ frames?\\s+${title}$`, "m").exec((await t.run("list")).stdout)![1]!;

test(
	"a design holds a whole product: frames past 48, weighed rather than counted, refused only near 40 MB",
	async (t) => {
		await t.set("sandbox", false);
		const o = await drawn(t);
		if (!o) return;
		const { thread } = o;
		const id = await designId(t, "Launch page");

		// Sixty more on three pages, in one turn: past the 48 a design once held.
		const calls: [string, object][] = [];
		for (let i = 1; i <= 60; i++) calls.push(["frame", { title: `Screen ${i}`, device: "phone", page: `Flow ${Math.ceil(i / 20)}`, html: `<h1>Screen ${i}</h1><p>Step ${i} of the flow.</p>` }]);
		const drew = await turn(thread, calls);
		expect(drew).toContain('Drew frame f61 "Screen 60" 390×844 in "Launch page", on its page "Flow 3"');
		expect(drew).not.toContain("at most");
		// Kept, and every one of them back as the plugin starts again: none past a cap is lost.
		await t.reload();
		const status = await tool(thread, "status");
		expect(status).toMatch(/61 frames, \d+ KB of the 40 MB a design holds/);
		expect(status).toContain('- f61 "Screen 60" 390×844');
		expect((await t.run("list")).stdout).toContain("61 frames");
		expect(await tool(thread, "read", { frame: "f21" })).toContain('"Screen 20"');

		// Heavy frames, ten of 390 KB (3.7 MB), in a design of their own, copied in until the design is near full.
		const other = await t.thread("say Hi.");
		await other.idle();
		await tool(other, "create", { title: "Heavy" });
		const heavy: [string, object][] = [];
		for (let i = 1; i <= 10; i++) heavy.push(["frame", { title: `Big ${i}`, page: `Big ${i}`, html: weighing(`Big ${i}`, 390) }]);
		expect(await turn(other, heavy)).toContain('Drew frame f10 "Big 10"');
		const from = await designId(t, "Heavy");
		for (let n = 1; n <= 6; n++) {
			const r = await t.run("copy", "--from", from, "--design", id, "--to", `Copy ${n}`);
			expect(r.stdout).toContain(`Copied 10 frames of "Heavy" into "Launch page", onto "Copy ${n}" (10)`);
			expect(r.stdout).not.toContain("of the 40 MB");
		}
		// Past 24 MB, what adds says how near the end it is.
		const seventh = await t.run("copy", "--from", from, "--design", id, "--to", "Copy 7");
		expect(seventh.stdout).toMatch(/"Launch page" weighs 2\d(\.\d)? MB of the 40 MB a design holds/);
		for (let n = 8; n <= 10; n++) expect((await t.run("copy", "--from", from, "--design", id, "--to", `Copy ${n}`)).stdout).toContain("Copied 10 frames");
		expect((await t.run("copy", "--from", from, "--design", id, "--to", "Copy 11")).stderr).toContain("a design holds 40 MB of frames' HTML and CSS at most");
		expect((await t.run("copy", "--from", from, "--design", id, "--to", "Copy 11", ...["f1", "f2", "f3", "f4", "f5", "f6", "f7"].flatMap((f) => ["--frame", f]))).stdout).toContain("Copied 7 frames");
		expect(await tool(thread, "status")).toMatch(/168 frames, 39\.\d MB of the 40 MB/);

		// Full: a frame that would pass 40 MB is refused, and so is a copy of one; what makes it lighter never is.
		expect(await tool(thread, "frame", { title: "One too many", page: "Copy 11", html: weighing("One too many", 390) })).toContain("a design holds 40 MB of frames' HTML and CSS at most");
		expect(await tool(thread, "layout", { frame: "f62", duplicate: true })).toContain("a design holds 40 MB");
		expect(await tool(thread, "edit", { frame: "f62", operations: [{ op: "delete", id: "e2" }] })).toContain("1 operation applied");
		expect(await tool(thread, "frame", { title: "Fits now", page: "Copy 11", html: weighing("Fits now", 300) })).toContain('Drew frame f');

		// Only the page shown, and the latest used of the others, are loaded on the canvas: frames read on
		// eleven pages leave a handful loaded, not all of them.
		for (const f of ["f62", "f72", "f82", "f92", "f102", "f112", "f122", "f132", "f142", "f152"]) expect(await tool(thread, "read", { frame: f, depth: 1 })).toContain("#e1 h1");
		const doctor = (await t.run("doctor")).stdout;
		const loaded = Number(new RegExp(`Canvas of ${id} "Launch page", showing "[^"]+": (\\d+) of 169 frames loaded`).exec(doctor)?.[1]);
		expect(loaded).toBeGreaterThan(0);
		expect(loaded).toBeLessThan(15);
	},
	{ timeout: 600_000 },
);

test("a component's instances follow its main on every page, keeping their own changes, and one undo takes it back", async (t) => {
	await t.set("sandbox", false);
	const o = await drawn(t);
	if (!o) return;
	const { thread } = o;
	const id = await designId(t, "Launch page");
	await tool(thread, "frame", { title: "Cards", width: 800, height: 400, html: `<div class="card" style="width:240px;padding:16px"><h3 style="margin:0">Plan</h3><p>Ten dollars</p></div>` });
	const made = await tool(thread, "edit", { frame: "f2", operations: [{ op: "make_component", id: "e1", name: "Plan card" }] });
	const cid = /#e1 is component (c\w+)'s main now/.exec(made)?.[1];
	expect(cid).toBeTruthy();
	// A duplicate of the main is an instance of it, and so is one put on another page.
	expect(await tool(thread, "edit", { frame: "f2", operations: [{ op: "duplicate", id: "e1" }] })).toContain("Copy of #e1: #e4");
	await tool(thread, "frame", { title: "Pricing", width: 800, height: 400, page: "Elsewhere", html: "<main></main>" });
	expect(await tool(thread, "edit", { frame: "f3", operations: [{ op: "insert_instance", component: cid, parent: "e1" }] })).toContain("Made: #e2");
	expect(await tool(thread, "edit", { frame: "f2", operations: [{ op: "set_text", id: "e5", text: "Pro" }] })).toContain("1 operation applied");

	// The main changes: every instance follows, the one renamed keeping its name, in the same step.
	expect(await tool(thread, "edit", { frame: "f2", operations: [{ op: "set_text", id: "e3", text: "Twelve dollars" }, { op: "set_style", id: "e1", style: { padding: "24px" } }] })).toContain('Its instances followed, in frame f3 "Pricing"');
	const cards = await tool(thread, "read", { frame: "f2", format: "html" });
	expect(cards).toMatch(/padding: 24px;[^>]*data-instance="c\w+" data-d="e4"><h3[^>]*data-of="e2" data-d="e5">Pro<\/h3><p[^>]*data-of="e3" data-d="e6">Twelve dollars<\/p>/);
	expect(await tool(thread, "read", { frame: "f3", format: "html" })).toContain(">Twelve dollars</p>");
	expect(await tool(thread, "read", { frame: "f2" })).toContain(`${cid} "Plan card" (main #e1 in frame f2, 2 instances)`);
	// What an instance holds is its main's.
	expect(await tool(thread, "edit", { frame: "f2", operations: [{ op: "delete", id: "e6" }] })).toContain('#e6 is inside an instance of "Plan card"');

	// One undo takes the main's change back, and its instances' on the other page with it.
	expect((await t.run("undo", "--design", id)).stdout).toContain("Undid");
	expect(await tool(thread, "read", { frame: "f3", format: "html" })).toContain(">Ten dollars</p>");
	expect(await tool(thread, "read", { frame: "f2", format: "html" })).toContain('data-of="e2" data-d="e5">Pro</h3>');
});

test("frames on pages not shown wait unloaded, and are read, changed, measured, exported and commented all the same", async (t) => {
	await t.set("sandbox", false);
	const o = await drawn(t);
	if (!o) return;
	const { thread } = o;
	const id = await designId(t, "Launch page");
	expect(await tool(thread, "frame", { title: "Welcome", device: "phone", page: "Onboarding", html: "<h2>Welcome</h2>" })).toContain('on its page "Onboarding"');
	// Started again, the canvas opens on Onboarding: Home, on Page 1, isn't loaded until something needs it.
	await t.reload();
	expect(await tool(thread, "read", { frame: "f2" })).toContain('"Welcome"');
	expect((await t.run("doctor")).stdout).toContain(`Canvas of ${id} "Launch page", showing "Onboarding": 1 of 2 frames loaded`);

	// Read as it's drawn: its elements' boxes and styles measured, as on the page shown.
	expect(await tool(thread, "read", { frame: "f1" })).toContain('#e2 h1 1280×60 at 80,72 "Ship twice as fast"');
	expect(await tool(thread, "read", { frame: "f1", styles: ["e2"] })).toContain("font-size: 56px");
	expect(await tool(thread, "read", { frame: "f1", element: "e2", format: "html" })).toContain('<h1 data-d="e2">Ship twice as fast</h1>');
	expect(await tool(thread, "edit", { frame: "f1", operations: [{ op: "set_text", id: "e2", text: "Changed off the page" }, { op: "set_style", id: "e2", style: { fontSize: "40px" } }] })).toContain("2 operations applied");
	expect(await tool(thread, "read", { frame: "f1", styles: ["e2"] })).toContain("font-size: 40px");
	expect(await tool(thread, "layout", { frame: "f1", height: "fit" })).toMatch(/Frame f1 "Home" is 1440×\d{3} at 0,0/);
	expect(await tool(thread, "screenshot", { frame: "f1", element: "e2" })).toContain('A picture of #e2 of frame f1 "Home"');
	expect(await tool(thread, "export", { frame: "f1", path: "home.png" })).toContain("home.png");
	expect(await tool(thread, "export", { frame: "f1", path: "home.html" })).toContain("one self-contained page");
	expect(await tool(thread, "comments", { frame: "f1", element: "e2", text: "Is this headline final?" })).toContain("Added comment 1 on frame f1");
	// The canvas stayed on Onboarding all along; kept, the change is there after a restart too.
	expect(await tool(thread, "status")).toContain('Page "Onboarding" (the one the canvas shows)');
	await t.reload();
	expect(await tool(thread, "read", { frame: "f1", format: "html" })).toContain(">Changed off the page</h1>");
	// Pointing at it takes the canvas to its page, which loads it.
	expect(await tool(thread, "status")).toContain('Page "Onboarding" (the one the canvas shows)');
	await t.run("select", "f1", "--design", id);
	expect((await t.run("doctor")).stdout).toMatch(new RegExp(`Canvas of ${id} "Launch page", showing "Page 1": 2 of 2 frames loaded`));
});

test(
	"a turn that changes every frame of a large design keeps each as it was, and restores them all",
	async (t) => {
		await t.set("sandbox", false);
		const o = await drawn(t);
		if (!o) return;
		const id = await designId(t, "Launch page");
		// Thirty frames of 230 KB, 7 MB in all (past the 6 MB a turn's snapshot once held), on three pages,
		// drawn in another design and copied in by the user: no turn of this thread's made them.
		const other = await t.thread("say Hi.");
		await other.idle();
		await tool(other, "create", { title: "Pages" });
		const calls: [string, object][] = [];
		for (let i = 1; i <= 30; i++) calls.push(["frame", { title: `Page ${i}`, page: `Part ${Math.ceil(i / 10)}`, html: weighing(`Page ${i}`, 230) }]);
		await turn(other, calls);
		expect((await t.run("copy", "--from", await designId(t, "Pages"), "--design", id)).stdout).toContain('Copied 30 frames of "Pages" into "Launch page", onto "Part 1" (10), "Part 2" (10), "Part 3" (10)');

		// One turn of this thread's agent changes every one of them.
		const edits: [string, object][] = [];
		for (let i = 2; i <= 31; i++) edits.push(["edit", { frame: `f${i}`, operations: [{ op: "set_text", id: "e1", text: `Changed ${i}` }] }]);
		const said = await turn(o.thread, edits);
		expect(said).toContain('Edited frame f31 "Page 30": 1 operation applied');
		expect(said).not.toContain("refused");
		expect(await tool(o.thread, "read", { frame: "f31", depth: 1 })).toContain('"Changed 31"');

		// Its card puts every frame back.
		const w = await t.window();
		await w.resize(1400, 1800);
		await w.panel(o.thread, "design");
		// The card is where the turn began, above its thirty calls: scrolled up to until it's in view, not only
		// made (the timeline makes the rows above it ahead of the scroll). A scroll of nothing over it says.
		const card = "Changed Page 1, Page 2, Page 3 and 27 more";
		const inView = (text: string) => w.scroll(text, 0, 0).then(() => true, () => false);
		for (let i = 0; i < 30 && !(await inView(card)); i++) await w.scroll("Timeline", 0, -600);
		await w.click("Restore previous version");
		await w.click("Restore");
		await w.see("restored to before this turn");
		for (const [f, title] of [["f2", "Page 1"], ["f16", "Page 15"], ["f31", "Page 30"]]) expect(await tool(o.thread, "read", { frame: f, depth: 1 })).toContain(`"${title}"`);
	},
	{ timeout: 600_000 },
);

// The picks' own rules, which what's sent to the agent rests on: a pick lost or a loser named as the winner builds the wrong thing.
test("choosing: the one kept stays, picks are taken back, and a frame deleted leaves the question whole", async () => {
	const names = { f1: "Number", f2: "Curve", f3: "List", f4: "Tap", f5: "Form" };
	const ask = start([{ text: "What leads?", context: "", frames: ["f1", "f2", "f3"] }, { text: "How is it logged?", context: "", frames: ["f4", "f5"] }], names);
	let d = keep(ask, "f2");
	expect(current(d)!.run.pair).toEqual(["f3", "f2"]);
	// One that's out comes back against the one kept, and the other waits.
	expect(current(bring(d, "f1"))!.run).toMatchObject({ pair: ["f1", "f2"], wait: ["f3"], out: [] });
	d = keep(note(d, 0, "But keep the yellow"), "f2");
	expect(current(d)!.q.text).toBe("How is it logged?");
	// Taken back, the question is as it was, with what they wrote.
	expect(current(undo(d))!.run).toMatchObject({ pair: ["f3", "f2"], pick: "", note: "But keep the yellow" });
	const end = none(d);
	expect(done(end)).toBe(true);
	expect(answers(end)).toEqual(["- What leads? Curve (f2), not Number (f1), List (f3). Their note: But keep the yellow", "- How is it logged? none of Tap (f4), Form (f5)."]);
	expect(told(end)).toBe("What leads?\nCurve\n“But keep the yellow”\n\nHow is it logged?\nNone of these");
	expect(rejected(end)).toEqual(["f1", "f3"]);
	expect(current(later(ask))!.i).toBe(1);
	// On a phone, where each is looked at in turn, one is chosen outright.
	expect(answers(pick(ask, "f3"))[0]).toBe("- What leads? List (f3), not Number (f1), Curve (f2).");
	expect(current(undo(pick(ask, "f3")))!.run).toMatchObject({ pair: ["f1", "f2"], wait: ["f3"], pick: "" });

	expect(current(without(ask, "f1")!)!.run).toMatchObject({ pair: ["f3", "f2"], wait: [] });
	// A question left with one frame goes; one whose pick was deleted is asked again.
	expect(without(ask, "f4")!.questions.map((q) => q.text)).toEqual(["What leads?"]);
	expect(current(without(end, "f2")!)!.run.pair).toEqual(["f1", "f3"]);
	expect(without(without(ask, "f4")!, "f1")!.questions[0]!.frames).toEqual(["f2", "f3"]);
	expect(without(without(without(ask, "f4")!, "f1")!, "f2")).toBe(null);
});

test("the user chooses between frames on the canvas, and the agent gets their picks", async (t) => {
	await t.set("sandbox", false);
	const w = await t.window();
	await w.resize(1400, 900);
	const o = await drawn(t);
	if (!o) return;
	const { thread } = o;
	const id = /^(\S+)/.exec((await t.run("list")).stdout)![1]!;
	const status = async () => (await t.run("status", "--design", id)).stdout;
	// Drawn where they are, one on another page: what's compared needn't be together.
	await tool(thread, "frame", { title: "Curve", device: "phone", html: "<h1>Curve</h1>" });
	await tool(thread, "frame", { title: "List", device: "phone", page: "Drafts", html: "<h1>List</h1>" });
	await tool(thread, "frame", { title: "Number", device: "phone", html: "<h1>Number</h1>" });
	expect(await tool(thread, "choose", { questions: [{ question: "What leads?", frames: ["Curve"] }] })).toContain("has 1 frame: give 2 to 8");
	const place = async (f: string) => /is \d+×\d+ at (\S+)\./.exec(await tool(thread, "layout", { frame: f, title: f }))![1]!;
	const at = await place("Curve");
	expect(await tool(thread, "choose", { questions: [{ question: "What leads?", context: "Same tide in each.", frames: ["Curve", "List", "Number"] }] })).toContain("This doesn't wait");

	await w.click("say Hi.");
	await w.see("What leads?");
	await w.see("Waiting for your picks");
	await w.see("Keep Curve");
	// Seated to be compared, a frame is where it was: what an agent changes meanwhile keeps its place.
	expect(await place("Curve")).toBe(at);
	expect(await tool(thread, "frame", { title: "Empty", device: "phone", page: "States", html: "<h1>Empty</h1>" })).toContain('on its page "States"');
	await w.see("Keep Curve");

	// An arrow on the canvas keeps the frame on its side; the next takes the other's.
	await w.click("The canvas, comparing: an arrow keeps the frame on its side");
	await w.key("Right");
	await w.see("Choose Number");
	expect(await status()).toContain("The user is choosing (design_choose), 0 of 1 answered:");
	// It waits through a restart.
	await t.reload();
	await w.see("Choose Number");
	await w.click("Add a note on this one");
	await w.type("But larger");
	await w.click("Choose List");
	await w.see("Your picks");
	// What's sent is all there to see first, the note too.
	await w.see("“But larger”");
	await w.see("Design: 1 answer goes with your message");
	expect(await status()).toContain("The user has picked (design_choose), and hasn't sent it yet:");
	await w.click("Send picks");
	await thread.idle();
	await t.until(async () => (await thread.text()).includes(`My picks on "Launch page":\n\nWhat leads?\nList\n“But larger”\n\nThe others are on the page "Not chosen".`), { what: "the picks sent" });
	const after = await status();
	expect(after).toContain("What the user last chose:");
	expect(after.slice(after.indexOf('Page "Not chosen"'))).toMatch(/f2 "Curve"[^]*f4 "Number"/);
	// What lost was put away as one change.
	expect((await t.run("undo", "--design", id)).stdout).toContain("Put away what wasn't chosen");
	expect((await status()).slice((await status()).indexOf('Page "Not chosen"'))).toContain("no frame yet");

	// Asked again, the picks go with the message the user writes, once.
	await tool(thread, "choose", { questions: [{ question: "And now?", frames: ["f2", "f4"] }] });
	await w.see("And now?");
	// On a phone one shows at a time, and the other is flipped to in its place.
	await w.resize(393, 852);
	await w.click("say Hi.");
	await w.click("Number");
	await w.see("Choose Number");
	await w.click("None of these");
	await w.see("Send picks");
	await w.resize(1400, 900);
	await w.see("Design: 1 answer goes with your message");
	await thread.send("say Try a map.");
	await thread.idle();
	expect(await thread.text()).toContain("- And now? none of Curve (f2), Number (f4).");
	await thread.send("say Next.");
	await thread.idle();
	expect((await thread.text()).split("- And now?").length).toBe(2);
});
