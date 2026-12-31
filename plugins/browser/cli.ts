// The command line: swarm browser …, the tools' actions for an agent's
// shell (its scripts and checks), on its thread's own tabs. From the
// user's terminal: which Chromium it runs, the download, and what it keeps.
import { cliCommand, defineCli, PluginCliError, type CliResult, type CommandIO } from "swarm";
import { address } from "./address";
import { addProfile, allViews, chooseProfile, chosenProfile, devtools, drawn, isRunning, PageError, profileFolder, profiles, removeProfile, state, stopBrowser } from "./browser";
import { CdpError } from "./cdp";
import { candidates, ChromiumError, clearProfile, download, kept, removeDownloaded, sweepDownloaded } from "./chromium";
import { type From, importFrom, importSaid, placeNamed, said as importErr, sources } from "./import";
import * as ops from "./ops";
import { said } from "./tools";

function threadOf(io: CommandIO): string {
	if (io.thread) return io.thread;
	throw new PluginCliError("A browser tab is a thread's: run it from a thread.", { code: "no_thread", hint: "swarm browser doctor says how the browser is." });
}

async function act(io: CommandIO, fn: (thread: string) => Promise<ops.Out> | ops.Out): Promise<CliResult> {
	const thread = threadOf(io);
	try {
		return { stdout: (await fn(thread)).text + "\n" };
	} catch (e) {
		if (e instanceof PageError) throw new PluginCliError(e.message, { code: "page" });
		if (e instanceof ChromiumError || e instanceof CdpError) throw new PluginCliError(said(e), { code: "chromium" });
		throw e;
	}
}

const tab = { tab: { type: "string", description: "A tab's id (swarm browser status); the current tab when left out" } } as const;
const mb = (n: number) => (n >= 1 << 30 ? `${(n / (1 << 30)).toFixed(1)} GB` : `${Math.round(n / (1 << 20))} MB`);

export function registerCli() {
	defineCli({
		summary: "A browser beside each thread. From a thread, each command acts on that thread's tabs, which its Browser panel shows live.",
		commands: {
			status: cliCommand({
				summary: "This thread's tabs: id, title, address, state",
				run: (_a, io) => act(io, (t) => ops.status(t)),
			}),
			open: cliCommand({
				summary: "Open an address in the current tab (a port or localhost:3000 is this computer's dev server)",
				positionals: [{ name: "url", required: true }],
				options: { "new-tab": { type: "boolean", description: "In a new tab" } },
				run: ({ positionals, options }, io) => act(io, (t) => ops.open(t, String(positionals.url), { newTab: !!options["new-tab"] })),
			}),
			back: cliCommand({ summary: "Go back", options: tab, run: ({ options }, io) => act(io, (t) => ops.go(t, "back", options.tab as string | undefined)) }),
			forward: cliCommand({ summary: "Go forward", options: tab, run: ({ options }, io) => act(io, (t) => ops.go(t, "forward", options.tab as string | undefined)) }),
			reload: cliCommand({ summary: "Load the page again", options: tab, run: ({ options }, io) => act(io, (t) => ops.go(t, "reload", options.tab as string | undefined)) }),
			snapshot: cliCommand({
				summary: "The page as an outline of its elements, each with a ref to act on",
				options: { ref: { type: "string", description: "Only the part under this element" }, selector: { type: "string", description: "Only the part under what this CSS selector matches" }, show: { type: "boolean", description: "Also a Markdown image line of a screenshot, for your reply" }, full: { type: "boolean", description: "The screenshot is of the whole page" }, ...tab },
				run: ({ options }, io) => act(io, (t) => ops.snapshot(t, { ref: options.ref as string | undefined, selector: options.selector as string | undefined, show: !!options.show, full: !!options.full, tab: options.tab as string | undefined })),
			}),
			marks: cliCommand({
				summary: "What the user marked on the page and hasn't sent yet, and their notes; one of them, by its number, with its HTML and styles",
				positionals: [{ name: "number", description: "One of them (0 is what's drawn)" }],
				options: tab,
				run: ({ positionals, options }, io) => {
					const n = positionals.number as string | undefined;
					if (n !== undefined && !/^\d+$/.test(n)) throw new PluginCliError("A mark goes by its number.", { code: "usage" });
					return act(io, (t) => ops.marks(t, { mark: n === undefined ? undefined : Number(n), tab: options.tab as string | undefined }));
				},
			}),
			click: cliCommand({
				summary: "Click an element by its ref, or a CSS selector",
				positionals: [{ name: "target", required: true, description: "e12, or a CSS selector" }],
				options: { double: { type: "boolean", description: "Twice" }, right: { type: "boolean", description: "The secondary button" }, ...tab },
				run: ({ positionals, options }, io) => act(io, (t) => ops.act(t, { action: options.double ? "double_click" : options.right ? "right_click" : "click", ...target(String(positionals.target)), tab: options.tab as string | undefined })),
			}),
			type: cliCommand({
				summary: "Type text into an element (a ref or CSS selector), or with one argument where the focus is",
				positionals: [{ name: "words", required: true, variadic: true, description: "[TARGET] TEXT" }],
				options: { clear: { type: "boolean", description: "Replace what it had" }, submit: { type: "boolean", description: "Press Enter after" }, ...tab },
				run: ({ positionals, options }, io) => {
					const words = positionals.words as string[];
					const [where, text] = words.length > 1 ? [target(words[0]!), words.slice(1).join(" ")] : [{}, words[0]!];
					return act(io, (t) => ops.act(t, { action: "type", ...where, text, clear: !!options.clear, submit: !!options.submit, tab: options.tab as string | undefined }));
				},
			}),
			press: cliCommand({
				summary: "Press a key where the focus is: Enter, Escape, Tab, Control+A",
				positionals: [{ name: "key", required: true }],
				options: tab,
				run: ({ positionals, options }, io) => act(io, (t) => ops.act(t, { action: "press", key: String(positionals.key), tab: options.tab as string | undefined })),
			}),
			eval: cliCommand({
				summary: "Run JavaScript in the page: what it gives, as JSON",
				positionals: [{ name: "expression", required: true, variadic: true }],
				options: tab,
				run: ({ positionals, options }, io) => act(io, (t) => ops.evaluate(t, (positionals.expression as string[]).join(" "), options.tab as string | undefined)),
			}),
			wait: cliCommand({
				summary: "Wait until the page shows text, has what a selector matches, or is at an address",
				options: { text: { type: "string" }, selector: { type: "string" }, url: { type: "string" }, gone: { type: "boolean", description: "Until it no longer is" }, timeout: { type: "duration", defaultUnit: "s", description: "How long (default 15s)" }, ...tab },
				run: ({ options }, io) =>
					act(io, (t) => ops.waitFor(t, { text: options.text as string | undefined, selector: options.selector as string | undefined, url: options.url as string | undefined, gone: !!options.gone, timeout: options.timeout as number | undefined, tab: options.tab as string | undefined })),
			}),
			console: cliCommand({
				summary: "What the page logged: console messages, uncaught errors, failed requests",
				options: { level: { type: "enum", values: ["log", "info", "warn", "error"], description: "Only that and worse" }, clear: { type: "boolean", description: "Empty it after" }, ...tab },
				run: ({ options }, io) => act(io, (t) => ops.consoleLogs(t, { level: options.level as string | undefined, clear: !!options.clear, tab: options.tab as string | undefined })),
			}),
			dialog: cliCommand({
				summary: "Answer the page's dialog: accept or dismiss, with text for a prompt or the paths for a file chooser",
				positionals: [{ name: "answer", required: true, description: "accept or dismiss" }, { name: "text", variadic: true }],
				options: tab,
				run: ({ positionals, options }, io) => {
					const a = String(positionals.answer);
					if (a !== "accept" && a !== "dismiss") throw new PluginCliError("accept or dismiss.", { code: "usage" });
					const text = (positionals.text as string[] | undefined)?.join(" ");
					return act(io, (t) => ops.dialog(t, a === "accept", text, options.tab as string | undefined));
				},
			}),
			emulate: cliCommand({
				summary: "The pages' viewport (fill, desktop, laptop, tablet, phone, WIDTHxHEIGHT) and color scheme",
				options: { viewport: { type: "string" }, scheme: { type: "enum", values: ["system", "light", "dark"] } },
				run: ({ options }, io) => act(io, (t) => ops.emulation(t, { viewport: options.viewport as string | undefined, color_scheme: options.scheme as string | undefined })),
			}),
			record: cliCommand({
				summary: "Film the page while you act on it: start, then stop, which gives a Markdown line that shows the film in your reply",
				positionals: [{ name: "action", required: true, description: "start or stop" }],
				options: tab,
				run: ({ positionals, options }, io) => {
					const a = String(positionals.action);
					if (a !== "start" && a !== "stop") throw new PluginCliError("start or stop.", { code: "usage" });
					return act(io, (t) => ops.record(t, a, options.tab as string | undefined));
				},
			}),
			close: cliCommand({ summary: "Close a tab: the current one, or the one named", options: tab, run: ({ options }, io) => act(io, (t) => ops.close(t, options.tab as string | undefined)) }),
			doctor: cliCommand({
				summary: "How the browser is: the Chromium it runs or would, the tabs awake, what it keeps on disk",
				run: async () => {
					const k = await kept();
					const tabs = allViews().flatMap((v) => v.tabs);
					const lines = [
						isRunning() ? `Running ${state.label}.` : state.error ? `Not running: ${state.error}` : "Not running: it starts with the first tab.",
						`It tries, in order: ${(await candidates()).map((c) => c.program).join(", ")}.`,
						`${tabs.length} ${tabs.length === 1 ? "tab" : "tabs"}, ${tabs.filter((t) => t.target).length} awake.`,
						drawn.frames ? `${drawn.frames} frames drawn since it started, ${(drawn.ms / drawn.frames).toFixed(1)} ms and ${Math.round(drawn.bytes / drawn.frames / 1024)} KB each.` : "",
						`Kept in ~/.cache/swarm-browser: ${profiles().length > 1 ? `${profiles().length} profiles` : "the profile"} (cookies, logins, site data), ${mb(k.profile)}${k.chromium ? `; Chromium ${k.version}, ${mb(k.chromium)}` : ""}.`,
					];
					return { stdout: lines.filter(Boolean).join("\n") + "\n" };
				},
			}),
			download: cliCommand({
				summary: "Download Chrome for Testing's headless Chromium (about 120 MB), or update the one downloaded before to the newest",
				run: async () => {
					try {
						const got = await download();
						if (!got.updated) return { stdout: `${got.label} is the newest: there's nothing to update.\n` };
						await stopBrowser();
						await sweepDownloaded();
						return { stdout: `Downloaded ${got.label}.\n` };
					} catch (e) {
						throw new PluginCliError(said(e), { code: "download" });
					}
				},
			}),
			import: cliCommand({
				summary: "Copy your own browser's cookies into Browser, once, so its pages are signed in where you are: with no source, lists the browsers found, on this computer and the machines joined to Swarm",
				positionals: [{ name: "source", description: "A source's id, as the list gives it: chrome:Default, or laptop/edge:Default on a machine" }],
				options: {
					from: { type: "string", description: "A profile's folder instead, with --kind", placeholder: "DIR" },
					kind: { type: "enum", values: ["chromium", "firefox"], description: "What --from is a profile of (chromium when left out)" },
					machine: { type: "string", description: "The machine --from is on, by name or id: this computer when left out", placeholder: "NAME" },
					replace: { type: "boolean", description: "In place of the cookies Browser has, not beside them" },
					into: { type: "string", description: "The profile to copy them into, by name or id: the default one when left out" },
				},
				run: async ({ positionals, options }, io) => {
					if (!io.user) throw new PluginCliError("Only the user imports their browser's cookies, from a terminal of Swarm's.", { code: "user_only" });
					try {
						let src: From | undefined;
						if (options.from) {
							src = { kind: (options.kind as "chromium" | "firefox" | undefined) ?? "chromium", dir: String(options.from), keyring: "", place: await placeNamed(options.machine as string | undefined) };
						} else {
							const { found, looked, failed } = await sources();
							src = found.find((s) => s.id === positionals.source);
							if (!src) {
								if (positionals.source) throw new PluginCliError(`No source ${String(positionals.source)}.`, { code: "not_found", hint: "swarm browser import lists them." });
								const lines = found.map((s) => `${s.id.padEnd(36)} ${s.label}${s.place.machine ? `, on ${s.place.name}` : ""}`);
								const missed = failed.map((f) => `Couldn't look on ${f.place.name}: ${f.why}`);
								const none = `No browser with cookies was found on ${looked.map((p) => p.name).join(", ")}: give a profile's folder with --from (and --machine).`;
								return { stdout: [...(found.length ? lines : [none]), ...missed].join("\n") + "\n" };
							}
						}
						const r = await importFrom(src, !!options.replace, profileNamed(options.into as string | undefined).id);
						return { stdout: importSaid(r, src) + "\n" };
					} catch (e) {
						if (e instanceof PluginCliError) throw e;
						throw new PluginCliError(importErr(e), { code: "import" });
					}
				},
			}),
			cookies: cliCommand({
				summary: "The cookies Browser has for an address, by name: to see what an import brought",
				positionals: [{ name: "url", required: true }],
				options: { profile: { type: "string", description: "Which profile's, by name or id" } },
				run: async ({ positionals, options }, io) => {
					if (!io.user) throw new PluginCliError("Only the user reads the browser's cookies, from a terminal of Swarm's.", { code: "user_only" });
					try {
						const { cookies } = await (await devtools(profileNamed(options.profile as string | undefined).id)).send<{ cookies: { name: string; value: string; domain: string }[] }>("Storage.getCookies", {});
						const host = new URL(address(String(positionals.url))).hostname;
						const mine = cookies.filter((c) => host === c.domain.replace(/^\./, "") || host.endsWith("." + c.domain.replace(/^\./, "")));
						return { stdout: mine.length ? mine.map((c) => `${c.name}=${c.value}`).join("\n") + "\n" : `No cookies for ${host}.\n` };
					} catch (e) {
						throw new PluginCliError(said(e), { code: "chromium" });
					}
				},
			}),
			profiles: cliCommand({
				summary: "The profiles, each with cookies and logins of its own: which is the default, and with add, remove or default, change them",
				positionals: [{ name: "action", description: "add NAME, remove NAME, default NAME" }, { name: "name", variadic: true }],
				run: async ({ positionals }, io) => {
					const action = positionals.action as string | undefined;
					const name = ((positionals.name as string[] | undefined) ?? []).join(" ");
					try {
						if (action) {
							if (!io.user) throw new PluginCliError("Only the user changes the browser's profiles, from a terminal of Swarm's.", { code: "user_only" });
							if (action === "add") addProfile(name);
							else if (action === "default") chooseProfile(profileNamed(name).id);
							else if (action === "remove") {
								const p = profileNamed(name);
								await removeProfile(p.id);
								await clearProfile(profileFolder(p.id));
							} else throw new PluginCliError("add NAME, remove NAME or default NAME.", { code: "usage" });
						}
					} catch (e) {
						if (e instanceof PluginCliError) throw e;
						throw new PluginCliError(said(e), { code: "profile" });
					}
					const chosen = chosenProfile().id;
					return { stdout: profiles().map((p) => `${p.id.padEnd(8)} ${p.name}${p.id === chosen ? "  (default)" : ""}`).join("\n") + "\n" };
				},
			}),
			clear: cliCommand({
				summary: "Remove what a profile keeps (cookies, logins, site data), and with --chromium the Chromium downloaded",
				options: { chromium: { type: "boolean", description: "The Chromium downloaded too" }, profile: { type: "string", description: "Which profile's, by name or id: the default one's when left out" } },
				run: async ({ options }, io) => {
					if (!io.user) throw new PluginCliError("Only the user clears the browser's data, from a terminal of Swarm's.", { code: "user_only" });
					const p = profileNamed(options.profile as string | undefined);
					await stopBrowser(options.chromium ? undefined : p.id);
					await clearProfile(profileFolder(p.id));
					if (options.chromium) await removeDownloaded();
					return { stdout: `Cleared ${p.name}'s cookies, logins and site data${options.chromium ? ", and removed the Chromium downloaded" : ""}.\n` };
				},
			}),
		},
	});
}

/** A profile by its name or id, the default one for none. */
function profileNamed(name: string | undefined) {
	if (!name) return chosenProfile();
	const p = profiles().find((x) => x.id === name || x.name.toLowerCase() === name.toLowerCase());
	if (!p) throw new PluginCliError(`No profile ${name}: swarm browser profiles lists them.`, { code: "not_found" });
	return p;
}

/** A ref (e12) or a CSS selector, as the command line names an element. */
function target(s: string): { ref?: string; selector?: string } {
	return /^e\d+$/.test(s) ? { ref: s } : { selector: s };
}
