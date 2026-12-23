// The command line: swarm design …, the tools' actions for an agent's
// shell, on its thread's own design (or one named with --design), and
// for the user's terminal: which Chromium draws, and its download.
import { cliCommand, defineCli, fs, PluginCliError, type CliResult, type CommandIO } from "swarm";
import { CdpError } from "./cdp";
import { candidates, ChromiumError, clearKept, download, kept } from "./chromium";
import { canvases, inWindow, isRunning, message, retry, shutdown, StageError, state } from "./engine";
import { choose, type Choose } from "./choose";
import * as ops from "./ops";
import * as store from "./store";
import { DesignError } from "./store";

async function act(fn: () => Promise<ops.Out> | ops.Out): Promise<CliResult> {
	try {
		const o = await fn();
		return { stdout: o.text + "\n", stderr: o.notes?.length ? o.notes.join("\n") + "\n" : undefined };
	} catch (e) {
		if (e instanceof DesignError) throw new PluginCliError(e.message, { code: "design", hint: "swarm design status says what this thread's design is." });
		if (e instanceof StageError) throw new PluginCliError(e.message, { code: "canvas" });
		if (e instanceof ChromiumError || e instanceof CdpError) throw new PluginCliError(ops.said(e), { code: "chromium", hint: "swarm design doctor says which Chromium draws." });
		throw e;
	}
}

const isAbsolute = (p: string) => p.startsWith("/") || p.startsWith("~") || /^[A-Za-z]:[\\/]/.test(p);
const under = (io: CommandIO, p: string) => (isAbsolute(p) ? p : `${io.cwd.replace(/[\\/]+$/, "")}/${p}`);

async function readFile(io: CommandIO, path: string, what: string): Promise<string> {
	try {
		return await fs.readText(under(io, path));
	} catch (e) {
		throw new PluginCliError(`Couldn't read ${what} ${path}: ${message(e)}`, { code: "file" });
	}
}

/** A file of a JSON array (steps, tweaks), or the error that says what's wrong with it. */
async function readJson(io: CommandIO, path: string, what: string): Promise<unknown[]> {
	let v: unknown;
	try {
		v = JSON.parse(await readFile(io, path, what));
	} catch (e) {
		if (e instanceof PluginCliError) throw e;
		throw new PluginCliError(`${path} isn't JSON: ${message(e)}`, { code: "json" });
	}
	if (!Array.isArray(v)) throw new PluginCliError(`${path} must hold a JSON array.`, { code: "json" });
	return v;
}

const mb = (n: number) => `${Math.round(n / (1 << 20))} MB`;
const words = (v: string | string[] | undefined) => (Array.isArray(v) ? v.join(" ") : String(v ?? ""));
const text = (v: unknown) => (v === undefined ? undefined : String(v));
const number = (v: unknown) => (v === undefined ? undefined : Number(v));
const height = (v: unknown) => (v === undefined ? undefined : String(v) === "fit" ? "fit" : Number(v));

const design = { design: { type: "string", description: "A design's id (swarm design list); this thread's when left out" } } as const;
const frameArg = { name: "frame", description: "A frame's id (f1) or title; the only frame when left out" };
const sizes = {
	device: { type: "string", description: "desktop (1440x900), laptop (1280x800), tablet (768x1024) or phone (390x844)" },
	width: { type: "number", description: "16 to 4096" },
	height: { type: "string", description: '16 to 16384, or "fit" for as tall as its content' },
} as const;

export function registerCli() {
	defineCli({
		summary: "Designs drawn on a canvas beside each thread. From a thread, each command acts on that thread's design, which its Design panel shows live.",
		commands: {
			status: cliCommand({
				summary: "This thread's design: its frames, what the user selected, its open comments",
				options: { all: { type: "boolean", description: "Every design of the library too" }, ...design },
				run: ({ options }, io) => act(() => ops.status(io.thread, !!options.all, text(options.design))),
			}),
			list: cliCommand({
				summary: "The library's designs",
				options: { archived: { type: "boolean", description: "The archived ones" } },
				run: ({ options }) => {
					const list = store.list({ archived: !!options.archived });
					return { stdout: (list.length ? list.map((w) => `${w.id}  ${w.frames.length} frame${w.frames.length === 1 ? " " : "s"}  ${w.title}`).join("\n") : "No designs yet.") + "\n" };
				},
			}),
			create: cliCommand({
				summary: "Start a design, as this thread's",
				positionals: [{ name: "title", variadic: true }],
				run: ({ positionals }, io) => act(() => ops.create(io.thread, { title: words(positionals.title), agent: !io.user })),
			}),
			open: cliCommand({
				summary: "Make a design of the library this thread's",
				positionals: [{ name: "design", required: true }],
				run: ({ positionals }, io) => act(() => ops.openWork(io.thread, words(positionals.design))),
			}),
			frame: cliCommand({
				summary: "Draw a frame from an HTML file: a new one, or --frame's document replaced",
				options: {
					file: { type: "string", required: true, placeholder: "PATH", description: "The frame's HTML: a document or a fragment, with its <style>" },
					title: { type: "string", description: "The frame's name" },
					frame: { type: "string", description: "Replace this frame's document" },
					page: { type: "string", description: "The page it goes on, by its title: made if there's none; the page the canvas shows when left out" },
					font: { type: "string", repeatable: true, placeholder: "FAMILY", description: 'A Google Fonts family, with its weights: "Inter:wght@400;600"' },
					tweaks: { type: "string", placeholder: "PATH", description: "A JSON file of the frame's tweaks: [{id, type, label, value, …}] (swarm design help-ops)" },
					...sizes,
					...design,
				},
				run: async ({ options }, io) => {
					const html = await readFile(io, String(options.file), "the HTML file");
					const tweaks = options.tweaks ? await readJson(io, String(options.tweaks), "the tweaks file") : undefined;
					return act(() => ops.putFrame(io.thread, { html, tweaks: tweaks as unknown[] | undefined, title: text(options.title), frame: text(options.frame), page: text(options.page), fonts: options.font as string[] | undefined, device: text(options.device), width: number(options.width), height: height(options.height), design: text(options.design) }));
				},
			}),
			read: cliCommand({
				summary: "A frame's elements as an outline, each with its id",
				positionals: [frameArg],
				options: {
					element: { type: "string", description: "Only the part under this element (#e12)" },
					html: { type: "boolean", description: "As HTML, with its stylesheet, instead of an outline" },
					css: { type: "boolean", description: "The element's CSS rule instead: what its styles set beyond the browser's own, to paste" },
					depth: { type: "number", description: "How deep the outline goes: 1 to 20, 6 when left out" },
					styles: { type: "string", repeatable: true, placeholder: "ID", description: "Instead: the box and computed styles of these elements, 20 at most" },
					...design,
				},
				run: ({ positionals, options }, io) => act(() => ops.read(io.thread, { frame: text(positionals.frame), element: text(options.element), format: options.css ? "css" : options.html ? "html" : "tree", depth: number(options.depth), styles: options.styles as string[] | undefined, design: text(options.design) })),
			}),
			edit: cliCommand({
				summary: "Apply edits to a frame's elements from a JSON file of operations, all or none",
				positionals: [frameArg],
				options: { ops: { type: "string", required: true, placeholder: "PATH", description: 'A JSON array: [{"op": "set_text", "id": "e12", "text": "…"}, …] (swarm design help-ops lists them)' }, ...design },
				run: async ({ positionals, options }, io) => {
					let operations: unknown;
					try {
						operations = JSON.parse(await readFile(io, String(options.ops), "the operations"));
					} catch (e) {
						if (e instanceof PluginCliError) throw e;
						throw new PluginCliError(`${options.ops} isn't JSON: ${message(e)}`, { code: "json" });
					}
					if (!Array.isArray(operations)) throw new PluginCliError(`${options.ops} must hold a JSON array of operations.`, { code: "json" });
					return act(() => ops.edit(io.thread, { frame: text(positionals.frame), operations: operations as unknown[], design: text(options.design) }));
				},
			}),
			text: cliCommand({
				summary: "Set an element's text",
				positionals: [{ name: "frame", required: true }, { name: "element", required: true }, { name: "text", required: true, variadic: true }],
				options: design,
				run: ({ positionals, options }, io) => act(() => ops.edit(io.thread, { frame: words(positionals.frame), operations: [{ op: "set_text", id: words(positionals.element), text: words(positionals.text) }], design: text(options.design) })),
			}),
			style: cliCommand({
				summary: "Set an element's styles: property=value, each one an argument",
				positionals: [{ name: "frame", required: true }, { name: "element", required: true }, { name: "styles", required: true, variadic: true, description: 'color=#111 "padding=12px 16px"; property= removes one' }],
				options: design,
				run: ({ positionals, options }, io) => {
					const style: Record<string, string | null> = {};
					for (const pair of [positionals.styles].flat()) {
						const at = String(pair).indexOf("=");
						if (at < 1) throw new PluginCliError(`${pair} isn't property=value.`, { code: "usage" });
						style[String(pair).slice(0, at).trim()] = String(pair).slice(at + 1).trim() || null;
					}
					return act(() => ops.edit(io.thread, { frame: words(positionals.frame), operations: [{ op: "set_style", id: words(positionals.element), style }], design: text(options.design) }));
				},
			}),
			remove: cliCommand({
				summary: "Delete an element",
				positionals: [{ name: "frame", required: true }, { name: "element", required: true }],
				options: design,
				run: ({ positionals, options }, io) => act(() => ops.edit(io.thread, { frame: words(positionals.frame), operations: [{ op: "delete", id: words(positionals.element) }], design: text(options.design) })),
			}),
			layout: cliCommand({
				summary: "A frame's name, place and size; a copy of it; its removal",
				positionals: [frameArg],
				options: {
					title: { type: "string", description: "Its name" },
					page: { type: "string", description: "Move it to this page, by its title: made if there's none" },
					x: { type: "number", description: "Where its left edge is on the canvas" },
					y: { type: "number", description: "Where its top edge is" },
					...sizes,
					duplicate: { type: "boolean", description: "Copy it, beside the others" },
					delete: { type: "boolean", description: "Delete it" },
					...design,
				},
				run: ({ positionals, options }, io) => act(() => ops.layout(io.thread, { frame: text(positionals.frame), title: text(options.title), page: text(options.page), x: number(options.x), y: number(options.y), device: text(options.device), width: number(options.width), height: height(options.height), duplicate: !!options.duplicate, delete: !!options.delete, design: text(options.design) })),
			}),
			pages: cliCommand({
				summary: "The design's pages, and how many frames each has",
				options: design,
				run: ({ options }, io) => act(() => ops.pages(io.thread, { design: text(options.design) })),
			}),
			"page add": cliCommand({
				summary: "Add a page to the design",
				positionals: [{ name: "title", required: true, variadic: true }],
				options: design,
				run: ({ positionals, options }, io) => act(() => ops.pages(io.thread, { add: words(positionals.title), design: text(options.design) })),
			}),
			"page rename": cliCommand({
				summary: "Name a page",
				positionals: [{ name: "page", required: true, description: "Its title now" }, { name: "title", required: true, variadic: true }],
				options: design,
				run: ({ positionals, options }, io) => act(() => ops.pages(io.thread, { rename: words(positionals.page), title: words(positionals.title), design: text(options.design) })),
			}),
			"page remove": cliCommand({
				summary: "Take an empty page away",
				positionals: [{ name: "page", required: true, variadic: true }],
				options: design,
				run: ({ positionals, options }, io) => act(() => ops.pages(io.thread, { remove: words(positionals.page), design: text(options.design) })),
			}),
			"page show": cliCommand({
				summary: "Show a page on the canvas",
				positionals: [{ name: "page", required: true, variadic: true }],
				options: design,
				run: ({ positionals, options }, io) => act(() => ops.pages(io.thread, { show: words(positionals.page), design: text(options.design) })),
			}),
			copy: cliCommand({
				summary: "Copy another design's pages or frames into this one, onto pages of the same titles: the other design stays as it is",
				options: {
					from: { type: "string", required: true, placeholder: "DESIGN", description: "The design they come from, by its id" },
					page: { type: "string", repeatable: true, placeholder: "TITLE", description: "Only this page of it (repeatable); all of it when left out" },
					frame: { type: "string", repeatable: true, placeholder: "FRAME", description: "Only this frame of it, by id or title (repeatable)" },
					to: { type: "string", placeholder: "TITLE", description: "Onto this page, made if there's none, instead of pages named as theirs" },
					...design,
				},
				run: ({ options }, io) => act(() => ops.copyFrames(io.thread, { from: String(options.from), pages: options.page as string[] | undefined, frames: options.frame as string[] | undefined, to: text(options.to), design: text(options.design) }, io.user ? "user" : "agent")),
			}),
			rename: cliCommand({
				summary: "Name the design",
				positionals: [{ name: "title", required: true, variadic: true }],
				options: design,
				run: ({ positionals, options }, io) => act(() => ops.layout(io.thread, { rename_design: words(positionals.title), design: text(options.design) })),
			}),
			select: cliCommand({
				summary: "Select a frame, or elements of it, on the canvas: to point the user at them (--clear selects nothing)",
				positionals: [frameArg, { name: "elements", variadic: true, description: "Elements' ids: e12 e14" }],
				options: { clear: { type: "boolean", description: "Select nothing" }, ...design },
				run: ({ positionals, options }, io) => act(() => ops.select(io.thread, { frame: text(positionals.frame), elements: [positionals.elements ?? []].flat().map(String), clear: !!options.clear, design: text(options.design) })),
			}),
			undo: cliCommand({
				summary: "Take back the last change to the design, yours or the user's, as the canvas's Undo does",
				options: design,
				run: ({ options }, io) => act(() => ops.undoLast(io.thread, text(options.design), false)),
			}),
			redo: cliCommand({
				summary: "Make again the change last undone",
				options: design,
				run: ({ options }, io) => act(() => ops.undoLast(io.thread, text(options.design), true)),
			}),
			screenshot: cliCommand({
				summary: "A picture of a frame, or of one element with what's around it: written to a file, or kept for your reply",
				positionals: [frameArg],
				options: {
					element: { type: "string", description: "Only this element (#e12)" },
					scale: { type: "number", description: "2 draws it twice as large, for small text" },
					out: { type: "string", short: "o", placeholder: "PATH", description: "Write the PNG here" },
					show: { type: "boolean", description: "Keep it with the thread, and print the Markdown image line that shows it in your reply" },
					...design,
				},
				run: ({ positionals, options }, io) =>
					act(async () => {
						if (!options.out && !options.show) throw new DesignError("Say where the picture goes: -o PATH writes it, --show keeps it for your reply.");
						const o = await ops.screenshot(io.thread, { frame: text(positionals.frame), element: text(options.element), scale: number(options.scale), show: !!options.show, design: text(options.design) });
						if (!options.out || !o.image) return o;
						const path = under(io, String(options.out));
						await fs.writeBytes(path, o.image);
						return { text: `${o.text}\nWritten to ${path}.` };
					}),
			}),
			play: cliCommand({
				summary: "Play a frame as the user would with ▶, its scripts running: steps clicked and typed from a JSON file, pictures written as it goes",
				positionals: [frameArg],
				options: {
					steps: { type: "string", placeholder: "PATH", description: 'A JSON file of steps: [{"click": "e12"}, {"type": "Ada", "into": "#name"}, {"key": "Enter"}, {"wait": 400, "shot": true}]' },
					out: { type: "string", short: "o", placeholder: "PATH", description: "Write the pictures here: PATH.png for one, PATH-1.png… for more" },
					keep: { type: "string", placeholder: "TITLE", description: "Keep how it ended as a new frame of this title" },
					scale: { type: "number", description: "2 draws the pictures twice as large" },
					show: { type: "boolean", description: "Keep the last picture with the thread, and print the Markdown image line that shows it in your reply" },
					...design,
				},
				run: async ({ positionals, options }, io) => {
					const steps = options.steps ? await readJson(io, String(options.steps), "the steps file") : [];
					return act(async () => {
						const o = await ops.play(io.thread, { frame: text(positionals.frame), steps: steps as ops.Play["steps"], keep: text(options.keep), scale: number(options.scale), show: !!options.show, design: text(options.design) });
						const pics = o.images ?? [];
						if (!options.out || !pics.length) return o;
						const base = under(io, String(options.out)).replace(/\.png$/i, "");
						const paths = pics.map((_, i) => (pics.length === 1 ? `${base}.png` : `${base}-${i + 1}.png`));
						for (let i = 0; i < pics.length; i++) await fs.writeBytes(paths[i]!, pics[i]!);
						return { text: `${o.text}\nWritten to ${paths.join(", ")}.` };
					});
				},
			}),
			choose: cliCommand({
				summary: "Ask the user to choose between frames, two at a time: their picks come as their next message",
				options: {
					question: { type: "string", description: "What they choose, as a question: with --frame for each option" },
					frame: { type: "string", repeatable: true, description: "A frame to choose between, by its id or title" },
					context: { type: "string", description: "A line under the question" },
					file: { type: "string", description: 'Several questions, as a JSON file: [{"question": "…", "context": "…", "frames": ["f1", "f2"]}, …]' },
					withdraw: { type: "boolean", description: "Take back what's asked now" },
					...design,
				},
				run: async ({ options }, io) => {
					const questions = options.file ? ((await readJson(io, String(options.file), "the questions")) as Choose["questions"]) : options.question ? [{ question: String(options.question), context: text(options.context), frames: (options.frame as string[] | undefined) ?? [] }] : [];
					return act(() => choose(io.thread, { questions, withdraw: !!options.withdraw, design: text(options.design) }));
				},
			}),
			comments: cliCommand({
				summary: "The design's open comments",
				options: { all: { type: "boolean", description: "The resolved ones too" }, ...design },
				run: ({ options }, io) => act(() => ops.comments(io.thread, { all: !!options.all, design: text(options.design) })),
			}),
			comment: cliCommand({
				summary: "Comment on a frame, or on one of its elements",
				positionals: [{ name: "frame", required: true }, { name: "text", required: true, variadic: true }],
				options: { element: { type: "string", description: "The element it's about (#e12)" }, ...design },
				run: ({ positionals, options }, io) => act(() => ops.comments(io.thread, { frame: words(positionals.frame), element: text(options.element), text: words(positionals.text), design: text(options.design) }, io.user ? "user" : "agent")),
			}),
			reply: cliCommand({
				summary: "Reply to a comment, by its number",
				positionals: [{ name: "comment", required: true }, { name: "text", required: true, variadic: true }],
				options: design,
				run: ({ positionals, options }, io) => act(() => ops.comments(io.thread, { reply: words(positionals.comment), text: words(positionals.text), design: text(options.design) }, io.user ? "user" : "agent")),
			}),
			resolve: cliCommand({
				summary: "Resolve a comment, by its number",
				positionals: [{ name: "comment", required: true }],
				options: { reopen: { type: "boolean", description: "Open it again instead" }, ...design },
				run: ({ positionals, options }, io) => act(() => ops.comments(io.thread, options.reopen ? { reopen: words(positionals.comment), design: text(options.design) } : { resolve: words(positionals.comment), design: text(options.design) })),
			}),
			asset: cliCommand({
				summary: "Add a picture to the design, for its frames to name as asset:NAME, or a font file, for their styles to name by its family",
				positionals: [{ name: "path" }],
				options: {
					name: { type: "string", description: "What the frames call a picture; the file's name when left out" },
					family: { type: "string", description: "A font's family, as styles name it; the file's own when left out" },
					weight: { type: "string", description: 'A font\'s weight, 100 to 900, or a variable font\'s range, "100 900"; the file\'s own when left out' },
					style: { type: "string", description: "A font's style, normal or italic; the file's own when left out" },
					remove: { type: "string", placeholder: "FONT", description: "Take a font out instead, by its family or its file's name" },
					...design,
				},
				run: ({ positionals, options }, io) => act(() => ops.asset(io.thread, { path: words(positionals.path), name: text(options.name), family: text(options.family), weight: text(options.weight), style: text(options.style), remove: text(options.remove), design: text(options.design) }, io.cwd)),
			}),
			export: cliCommand({
				summary: "Write a frame to a file: a PNG, a vector SVG, a one-page PDF, a self-contained HTML page, or the whole design as one page that plays",
				positionals: [frameArg],
				options: {
					format: { type: "enum", values: ["png", "svg", "pdf", "html", "prototype"], description: "The path's extension when left out, else png; prototype: every frame in one HTML page that plays, from this one" },
					element: { type: "string", description: "Only this element (#e12), as an SVG or a PNG" },
					out: { type: "string", short: "o", placeholder: "PATH", description: "Where; the frame's name in this folder when left out; - writes an SVG or HTML to the output" },
					...design,
				},
				run: ({ positionals, options }, io) => act(() => ops.exportFrame(io.thread, { frame: text(positionals.frame), element: text(options.element), format: text(options.format), path: text(options.out), design: text(options.design) }, io.cwd, true)),
			}),
			"help-ops": cliCommand({
				summary: "The operations swarm design edit takes",
				run: () => ({ stdout: OPERATIONS + "\n" }),
			}),
			doctor: cliCommand({
				summary: "Which Chromium draws the designs, and whether it runs",
				run: async () => {
					const lines: string[] = [];
					const found = await candidates();
					lines.push(inWindow() ? "A window of Swarm is open on a computer: canvases open in it, and Chromium draws only a frame by itself (screenshots, PNG and PDF exports, the lists' small pictures)." : "No window of Swarm is open on a computer: canvases open in Chromium.");
					lines.push(isRunning() ? "Chromium is running." : "Chromium isn't running: it starts as it's needed.");
					lines.push("Design tries, in order:", ...found.map((c) => `- ${c.label}: ${c.program}`));
					if (state.error) lines.push(`Last error: ${state.error}`);
					// Each canvas loads its page shown's frames, and keeps those of the pages lately shown: the rest wait as data.
					for (const c of await canvases()) {
						const w = store.get(c.work);
						if (!w) continue;
						const on = new Set(c.loaded);
						const bytes = w.frames.filter((f) => on.has(f.id)).reduce((n, f) => n + f.bytes, 0);
						lines.push(`Canvas of ${w.id} "${w.title}", showing "${w.pages.find((p) => p.id === c.page)?.title ?? ""}": ${c.loaded.length} of ${w.frames.length} frames loaded (${store.mb(bytes)} of ${store.mb(store.weightOf(w))})${c.loaded.length ? `: ${c.loaded.join(", ")}` : ""}.`);
					}
					const k = await kept();
					lines.push(`In ~/.cache/swarm-design: ${k.version ? `Chromium ${k.version}, ${mb(k.chromium)}` : "no downloaded Chromium"}; its profile (the fonts it fetched), ${mb(k.profile)}. swarm design clear removes both.`);
					lines.push("swarm design download fetches Chrome for Testing's headless shell (about 120 MB) where none of these is there.");
					return { stdout: lines.join("\n") + "\n" };
				},
			}),
			clear: cliCommand({
				summary: "Remove what Design keeps outside Swarm's data: the Chromium it downloaded, and its profile",
				run: async () => {
					await shutdown();
					await clearKept();
					retry();
					return { stdout: "Removed the downloaded Chromium and its profile. The designs are kept.\n" };
				},
			}),
			download: cliCommand({
				summary: "Download a Chromium for Design to draw with (about 120 MB)",
				run: async () => {
					try {
						const what = await download();
						await shutdown();
						retry();
						return { stdout: `Downloaded ${what}.\n` };
					} catch (e) {
						throw new PluginCliError(ops.said(e), { code: "download" });
					}
				},
			}),
		},
	});
}

/** The edit's operations, as the tool's description and the skill have them. */
export const OPERATIONS = `Operations, each {"op": NAME, …} on an element by its id ("e12"; "body" is the frame itself):
  set_text    {id, text}                 the element's text (one holding other elements is refused; force replaces all it holds)
  set_style   {id, style: {prop: value}} inline styles, CSS's names or camelCase; null removes one
  set_attr    {id, attrs: {name: value}} attributes (class, alt, placeholder, an svg's fill…); null removes one
  insert_html {html, parent | before | after}  new elements, in parent (at its end; the frame when left out) or beside an element; its <style> joins the frame's stylesheet
  replace_html {id, html}                the element replaced; the first new one keeps its id
  delete      {id}
  move        {id, parent | before | after}
  duplicate   {id, count}                copies after it, with new ids (the result lists each copy's texts)
  add_css     {css}                      rules added to the frame's stylesheet; set_css replaces it
  add_font    {family}                   a Google Fonts family: "Inter:wght@400;600"; one a style names is loaded by itself
  set_tweaks  {tweaks: [{id, type, label, value, min, max, step, unit, options}]}  the frame's tweaks, replaced: controls
                                         the user tries in the inspector, each setting the CSS variable --id
                                         (type color, number, choice, toggle or text)
  set_tweak   {id, value}                one tweak's value
An edit is 100 operations at most, and applies whole or not at all.`;
