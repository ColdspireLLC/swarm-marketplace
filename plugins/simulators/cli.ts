// The command line: swarm simulators …, the tools' actions for an agent's
// shell (its builds and scripts), on its thread's own simulator. From the
// user's terminal: the pool's status, what slimming turns off, and ending
// an agent's hold on one.
import { cliCommand, defineCli, PluginCliError, type CliResult, type CommandIO } from "swarm";
import { SimError } from "./ios";
import * as ops from "./ops";
import { PoolError } from "./pool";
import { ANDROID_CATEGORIES, ANDROID_SETTINGS } from "./slimandroid";
import { IOS_CATEGORIES } from "./slimios";
import * as mine from "./mine";
import * as caps from "./captures";
import * as control from "./control";
import { examine, said as doctorSaid } from "./doctor";
import { avdOf, canTwin, isTwinName, shelves } from "./picker";
import { findComputer } from "./computers";
import { addable, changeList, fleet, labelOf, refreshHosts, startWith, whyNotOn } from "./hosts";
import { info, key, pool, quoted } from "./state";

/** Only the user, from their own terminal, acts on their own simulators: an agent has its own (take). */
function userOnly(io: CommandIO, why = "") {
	if (io.user && !io.thread) return;
	throw new PluginCliError(why || "Your own simulators are yours alone: an agent uses one of its own (swarm simulators take).", { code: "user_only", hint: "Run it from your terminal." });
}

/** One of the user's devices, named; listed again first. */
async function device(q: unknown): Promise<mine.Device> {
	await mine.refresh();
	const [d, ...more] = mine.find(String(q ?? ""));
	if (d && more.length) throw new PluginCliError(`${d.name} is on ${[d, ...more].map(mine.placeName).join(" and ")}: say which, as "${d.name}@${mine.placeName(d)}".`, { code: "ambiguous" });
	if (!d) throw new PluginCliError(`No simulator ${String(q ?? "")}: swarm simulators devices lists them.`, { code: "not_found" });
	return d;
}

/** Adds a computer to the list, changes how it's used, or takes it off. */
async function changeComputers(action: string, name: string, o: Record<string, unknown>): Promise<CliResult> {
	const list = await refreshHosts();
	const set = { ...(typeof o.ios === "number" ? { ios: o.ios } : {}), ...(typeof o.android === "number" ? { android: o.android } : {}), ...(o.battery ? { onPower: o.battery === "avoid" } : {}) };
	if (action === "add") {
		const all = await addable();
		const m = name.startsWith("ssh:") && name.length > 4 ? { id: name, name: name.slice(4), os: undefined } : findComputer(all, name);
		if (!m) throw new PluginCliError(`No computer ${name} to add: ${all.map((x) => x.name).join(", ") || "every Mac and Linux computer joined to Swarm is in the list"}.`, { code: "not_found" });
		if (list.some((h) => h.id === m.id)) throw new PluginCliError(`${m.name} is in the list already.`, { code: "exists" });
		const c = { ...startWith(m), ...set };
		await changeList((l) => [...l, c]);
		return { stdout: `Added ${m.name}: ${c.ios} iOS and ${c.android} Android for agents at once.\n` };
	}
	const h = findComputer(list, name);
	if (action !== "set" && action !== "remove") throw new PluginCliError("add, set or remove.", { code: "usage" });
	if (!h) throw new PluginCliError(`No computer ${name} in the list: ${list.map((x) => x.name).join(", ") || "it's empty"}.`, { code: "not_found" });
	if (action === "remove") {
		await changeList((l) => l.filter((c) => c.id !== h.id));
		return { stdout: `Took ${h.name} off the list. The agents' simulators there are deleted once unused; yours stay.\n` };
	}
	if (!Object.keys(set).length) throw new PluginCliError("Say what to set: --ios, --android or --battery.", { code: "usage" });
	await changeList((l) => l.map((c) => (c.id === h.id ? { ...c, ...set } : c)));
	const now = fleet.list.find((x) => x.id === h.id)!;
	return { stdout: `${h.name}: ${now.ios} iOS and ${now.android} Android for agents at once.\n` };
}

async function done(err: Promise<string | null>, said: string): Promise<CliResult> {
	const e = await err;
	if (e) throw new PluginCliError(e, { code: "simulator" });
	return { stdout: said + "\n" };
}

const which = { name: "device", required: true, description: "A name, a UDID, or an AVD's name; NAME@COMPUTER where several computers have one" };

function threadOf(io: CommandIO): string {
	if (io.thread) return io.thread;
	throw new PluginCliError("Only a thread's agent has a simulator of its own.", { code: "no_thread", hint: "Run it from a thread; swarm simulators status shows them all." });
}

async function act(io: CommandIO, fn: (thread: string) => Promise<ops.Out> | ops.Out): Promise<CliResult> {
	const thread = threadOf(io);
	try {
		const o = await fn(thread);
		return { stdout: o.text + "\n", exitCode: o.code ?? 0 };
	} catch (e) {
		if (e instanceof PoolError) throw new PluginCliError(e.message, { code: "busy" });
		if (e instanceof SimError) throw new PluginCliError(e.message, { code: "simulator" });
		throw e;
	}
}

const platform = { name: "platform", description: "ios or android: the one you hold when left out, else ios" };
const wait = { wait: { type: "duration", defaultUnit: "m", description: "How long to wait in line when every simulator is another thread's (default 4m, at most 30m; 0 not to wait)." } } as const;
const minutes = (ms: unknown) => (typeof ms === "number" ? ms / 60_000 : undefined);

export function registerCli() {
	defineCli({
		summary: "The agents' own iOS simulators and Android emulators, slim, one thread's each. From a thread, each command acts on that thread's simulator, taken from the pool as it needs.",
		commands: {
			status: cliCommand({
				summary: "Each agent simulator: who has it, how it is, who waits",
				options: { json: { type: "boolean", description: "Print JSON" } },
				run: async ({ options }) => {
					if (options.json) {
						const slots = pool.slots.map((s) => ({ id: key(s), ...info(s), os: s.os, computer: s.host ? labelOf(s.host) : undefined, holder: s.holder ? { thread: s.holder.thread, note: s.holder.note || undefined, since: new Date(s.holder.since).toISOString() } : null }));
						return { stdout: JSON.stringify({ slots, waiting: pool.waiting.map((w) => ({ thread: w.thread, platform: w.platform })) }, null, 2) + "\n" };
					}
					return { stdout: (await ops.status()).text + "\n" };
				},
			}),
			take: cliCommand({
				summary: "Take a simulator of your own (made, slimmed and booted as needed): its name and UDID or serial, to build for",
				positionals: [platform],
				options: { note: { type: "string", description: "What it's for, shown to the user" }, on: { type: "string", description: "The computer to take it on, by name, as computers lists them (any when left out)" }, os: { type: "string", description: "iOS: the version it must run (26.5, or 26)" }, ...wait },
				run: ({ positionals, options }, io) => act(io, (t) => ops.take(t, positionals.platform as string | undefined, { note: options.note as string | undefined, computer: options.on as string | undefined, os: options.os as string | undefined, wait: minutes(options.wait) })),
			}),
			computers: cliCommand({
				summary: "The computers the simulators run on: how many agents may run on each, its Xcode and iOS versions, and why one takes none; from your terminal, add NAME, set NAME or remove NAME changes them",
				positionals: [{ name: "action", description: "add, set or remove (they're listed when left out)" }, { name: "computer", description: "A computer joined to Swarm, by name, or ssh:TARGET" }],
				options: {
					ios: { type: "number", description: "iOS simulators for agents there at once (0 to 8)" },
					android: { type: "number", description: "Android emulators for agents there at once (0 to 6)" },
					battery: { type: "enum", values: ["use", "avoid"], description: "Whether agents start simulators there while it's on its battery" },
					json: { type: "boolean", description: "Print JSON" },
				},
				run: async ({ positionals, options }, io) => {
					const action = positionals.action as string | undefined;
					if (action) {
						userOnly(io, "Which computers simulators run on is the user's to say: ask them.");
						return changeComputers(action, String(positionals.computer ?? ""), options);
					}
					const list = await refreshHosts({ probe: 0, runtimes: true });
					const rows = list.map((h) => ({ id: h.id, name: h.name, ios: h.ios, android: h.android, onPower: h.onPower, connected: !h.offline, xcode: h.probe?.xcode || undefined, iosVersions: h.runtimes, memoryMB: h.probe?.memory, diskMB: h.probe?.disk, onBattery: h.probe?.battery, notIOS: h.ios ? whyNotOn(h, "ios") || undefined : undefined, notAndroid: h.android ? whyNotOn(h, "android") || undefined : undefined }));
					if (options.json) return { stdout: JSON.stringify(rows, null, 2) + "\n" };
					const lines = rows.map((r) => [`${r.name}: ${r.ios} iOS, ${r.android} Android for agents`, r.connected ? "" : "not connected", r.xcode ? `Xcode ${r.xcode}` : "", r.iosVersions?.length ? `iOS ${r.iosVersions.join(", ")}` : "", r.memoryMB !== undefined && r.memoryMB >= 0 ? `${(r.memoryMB / 1024).toFixed(1)} GB of memory free` : "", r.diskMB !== undefined && r.diskMB >= 0 ? `${(r.diskMB / 1024).toFixed(1)} GB of disk free` : "", r.connected && r.notIOS ? `no iOS now: it ${r.notIOS}` : "", r.connected && r.notAndroid ? `no Android now: it ${r.notAndroid}` : ""].filter(Boolean).join(" · "));
					return { stdout: (lines.join("\n") || "None: swarm simulators computers add NAME adds one joined to Swarm.") + "\n" };
				},
			}),
			release: cliCommand({
				summary: "Give your simulators back now (your turn ending does too); from your terminal, end an agent's hold on one: ios:1, android:2",
				positionals: [{ name: "which", description: "ios or android from a thread; ios:N or android:N from your terminal" }],
				run: async ({ positionals }, io) => {
					const which = positionals.which as string | undefined;
					if (!io.thread && io.user) {
						const s = pool.slots.find((x) => key(x) === which);
						if (!s) throw new PluginCliError(`No simulator ${which ?? ""}: ${pool.slots.map(key).join(", ") || "none yet"}.`, { code: "not_found" });
						const h = s.holder;
						ops.endTurn(s);
						return { stdout: h ? `Took ${info(s).name} back from ${quoted(h.thread)}.\n` : `${info(s).name} is free.\n` };
					}
					return act(io, (t) => ops.release(t, which));
				},
			}),
			capture: cliCommand({
				summary: "A screenshot of your simulator: --out writes it to a file on your computer; --show prints a line for your reply that shows it; --keep saves it to the user's captures (only when they ask)",
				positionals: [platform],
				options: {
					out: { type: "string", description: "A file to write the PNG to, on your computer (relative to your folder)" },
					show: { type: "boolean", description: "Print a Markdown line for your reply that shows it" },
					keep: { type: "boolean", description: "Save it to the user's captures too" },
					settle: { type: "duration", defaultUnit: "ms", description: "Wait this long first, for an animation to end (at most 5s)" },
					label: { type: "string", description: "What it shows, kept with it" },
					...wait,
				},
				run: ({ positionals, options }, io) =>
					act(io, async (t) => {
						const settle = typeof options.settle === "number" ? options.settle : undefined;
						const p = positionals.platform as string | undefined;
						if (options.out) return ops.captureTo(t, p, String(options.out), { settle, keep: !!options.keep, label: options.label as string | undefined, wait: minutes(options.wait) });
						const o = await ops.capture(t, p, { show: !!options.show, keep: !!options.keep, settle, label: options.label as string | undefined, wait: minutes(options.wait) });
						return { text: o.text + (options.show ? "" : "\n(--out writes the picture to a file; --show prints a line that shows it.)") };
					}),
			}),
			describe: cliCommand({
				summary: "Your simulator's screen as named elements and where to tap them",
				positionals: [platform],
				options: wait,
				run: ({ positionals, options }, io) => act(io, (t) => ops.describe(t, positionals.platform as string | undefined, { wait: minutes(options.wait) })),
			}),
			drive: cliCommand({
				summary: "Taps, swipes, keys and text on your simulator, in screenshot pixels: tap X Y, long X Y [MS], swipe X1 Y1 X2 Y2 [MS], type TEXT, key NAME, wait MS",
				positionals: [{ name: "steps", required: true, variadic: true, description: "Each step one argument: 'tap 300 600' 'type hello'" }],
				options: { platform: { type: "enum", values: ["ios", "android"], description: "Which of yours" }, ...wait },
				run: ({ positionals, options }, io) => act(io, (t) => ops.drive(t, options.platform as string | undefined, positionals.steps as string[], { wait: minutes(options.wait) })),
			}),
			app: cliCommand({
				summary: "An app on your simulator: list, launch, terminate, relaunch, install (a path on the simulators' machine), uninstall, openurl, logs",
				positionals: [{ name: "action", required: true }, { name: "target", description: "Bundle id or package, path, or URL" }],
				options: { platform: { type: "enum", values: ["ios", "android"], description: "Which of yours" }, ...wait },
				run: ({ positionals, options }, io) => act(io, (t) => ops.app(t, options.platform as string | undefined, String(positionals.action), positionals.target as string | undefined, { wait: minutes(options.wait) })),
			}),
			device: cliCommand({
				summary: "Your simulator itself: state; appearance dark|light, text-size, reduce-motion, increase-contrast, reduce-transparency, bold-text on|off, colour-filter, offline on|off, location LAT,LON|clear, permission, push, status-bar clean|clear; shutdown, reboot, erase, measure",
				positionals: [{ name: "action", required: true }, { name: "value", variadic: true }],
				options: { app: { type: "string", description: "The app a permission or push is for" }, platform: { type: "enum", values: ["ios", "android"], description: "Which of yours" }, ...wait },
				run: ({ positionals, options }, io) =>
					act(io, (t) => ops.device(t, options.platform as string | undefined, String(positionals.action), ((positionals.value as string[] | undefined) ?? []).join(" ") || undefined, { app: options.app as string | undefined, wait: minutes(options.wait) })),
			}),
			shell: cliCommand({
				summary: "A command on your simulator: Android's shell (--root through su), or an iOS simulator's Mac, in its data folder, with $UDID and $DATA set",
				positionals: [{ name: "command", required: true, variadic: true, description: "The command, after --" }],
				options: { root: { type: "boolean", description: "Android: as root" }, timeout: { type: "duration", defaultUnit: "s", description: "Stop it after this (default 2m)" }, platform: { type: "enum", values: ["ios", "android"], description: "Which of yours" }, ...wait },
				run: async ({ positionals, options }, io) => {
					const r = await act(io, (t) => ops.shell(t, options.platform as string | undefined, (positionals.command as string[]).join(" "), { root: !!options.root, timeout: typeof options.timeout === "number" ? options.timeout / 1000 : undefined, wait: minutes(options.wait) }));
					return r;
				},
			}),
			files: cliCommand({
				summary: "Copy a file between your computer and your simulator: put LOCAL REMOTE, get REMOTE LOCAL (iOS: app:BUNDLE/path, or a path in its data folder)",
				positionals: [{ name: "action", required: true, description: "put or get" }, { name: "from", required: true }, { name: "to", required: true }],
				options: { platform: { type: "enum", values: ["ios", "android"], description: "Which of yours" }, ...wait },
				run: ({ positionals, options }, io) => {
					const a = String(positionals.action);
					if (a !== "put" && a !== "get") throw new PluginCliError("put or get.", { code: "usage" });
					const [local, remote] = a === "put" ? [String(positionals.from), String(positionals.to)] : [String(positionals.to), String(positionals.from)];
					return act(io, (t) => ops.files(t, options.platform as string | undefined, a, local, remote, { wait: minutes(options.wait) }));
				},
			}),
			forward: cliCommand({
				summary: "Make your simulator's localhost:PORT reach your dev server (--to host:port or a port on your computer; PORT itself when not given); no PORT lists them",
				positionals: [{ name: "port", description: "The simulator's port" }],
				options: { to: { type: "string", description: "host:port, or a port on your computer" }, remove: { type: "boolean", description: "Undo it (all, with no port)" }, platform: { type: "enum", values: ["ios", "android"], description: "Which of yours" }, ...wait },
				run: ({ positionals, options }, io) =>
					act(io, (t) => ops.forward(t, options.platform as string | undefined, positionals.port === undefined ? undefined : Number(positionals.port), { to: options.to as string | undefined, remove: !!options.remove, wait: minutes(options.wait) })),
			}),
			devices: cliCommand({
				summary: "Your own simulators and emulators, as the Simulator page lists them: running, recent, then by OS; the agents' last",
				options: { json: { type: "boolean", description: "Print JSON" } },
				run: async ({ options }) => {
					await mine.refresh();
					if (options.json) return { stdout: JSON.stringify({ computers: mine.page.places.map((p) => ({ id: p.id, name: p.name, problem: mine.page.problems[p.id] })), problem: mine.problem() || undefined, shown: mine.current()?.id, devices: mine.page.devices.map((d) => ({ ...d, computer: mine.placeName(d) })) }, null, 2) + "\n" };
					const lines: string[] = [];
					const many = mine.page.places.length > 1;
					if (!mine.page.places.length && mine.problem()) lines.push(mine.problem());
					for (const p of mine.page.places) if (mine.page.problems[p.id]) lines.push(mine.page.problems[p.id]!);
					const cur = mine.current();
					for (const sh of shelves(mine.page.devices, mine.saved().used, "", Date.now(), mine.page.places)) {
						lines.push(`${sh.title}:`);
						for (const d of sh.devices) lines.push(`  ${d.id === cur?.id ? "*" : " "} ${d.name}  ${[sh.os ? "" : d.os, many && !sh.host ? mine.placeName(d) : "", d.state, canTwin(d, mine.page.devices) ? "can have a 120 Hz copy" : ""].filter(Boolean).join(" · ")}  ${d.platform === "ios" ? d.id : avdOf(d)}`);
					}
					if (!lines.length) lines.push("No simulators.");
					return { stdout: lines.join("\n") + "\n" };
				},
			}),
			open: cliCommand({
				summary: "Show one of your simulators on the Simulator page, booting it if it's shut down",
				positionals: [which],
				run: async ({ positionals }, io) => {
					userOnly(io);
					const d = await device(positionals.device);
					return done(mine.pick(d), `${d.name} is on the Simulator page${d.state === "Shutdown" ? ", booted" : ""}.`);
				},
			}),
			boot: cliCommand({
				summary: "Boot one of your simulators and wait until it's up",
				positionals: [which],
				run: async ({ positionals }, io) => {
					userOnly(io);
					const d = await device(positionals.device);
					return done(mine.boot(d), `${d.name} is running.`);
				},
			}),
			shutdown: cliCommand({
				summary: "Shut one of your simulators down",
				positionals: [which],
				run: async ({ positionals }, io) => {
					userOnly(io);
					const d = await device(positionals.device);
					return done(mine.shutdown(d), `${d.name} is shut down.`);
				},
			}),
			erase: cliCommand({
				summary: "Erase one of your simulators: its apps, data and settings gone, as new",
				positionals: [which],
				options: { yes: { type: "boolean", description: "It can't be undone: say yes" } },
				run: async ({ positionals, options }, io) => {
					userOnly(io);
					const d = await device(positionals.device);
					if (!options.yes) throw new PluginCliError(`Erasing ${d.name} can't be undone: add --yes.`, { code: "confirm" });
					return done(mine.erase(d), `${d.name} is erased.`);
				},
			}),
			delete: cliCommand({
				summary: "Delete one of your simulators for good",
				positionals: [which],
				options: { yes: { type: "boolean", description: "It can't be undone: say yes" } },
				run: async ({ positionals, options }, io) => {
					userOnly(io);
					const d = await device(positionals.device);
					if (d.agent && !mine.stray(d)) throw new PluginCliError(`${d.name} is an agent's: the pool makes and keeps those.`, { code: "agent" });
					if (!options.yes) throw new PluginCliError(`Deleting ${d.name} can't be undone: add --yes.`, { code: "confirm" });
					return done(mine.remove(d), `${d.name} is deleted.`);
				},
			}),
			create: cliCommand({
				summary: "Make an iOS simulator of a model on a runtime, and show it on the Simulator page",
				positionals: [{ name: "model", required: true, description: "The model: iPhone 17 Pro" }],
				options: { os: { type: "string", description: "The runtime: iOS 26.5 (the newest iOS when left out)" }, name: { type: "string", description: "Its name (the model's when left out)" }, on: { type: "string", description: "The Mac to make it on, by name (the one shown's when left out)" } },
				run: async ({ positionals, options }, io) => {
					userOnly(io);
					await mine.refresh();
					const macs = mine.macs();
					const mac = options.on ? findComputer(macs, String(options.on)) : (macs.find((p) => p.id === mine.current()?.host) ?? macs[0]);
					if (!mac) throw new PluginCliError(options.on ? `No Mac ${options.on}: ${macs.map((p) => p.name).join(", ") || "none can make one now"}.` : mine.problem() || "No Mac can make one now.", { code: "not_found" });
					await mine.loadCatalog(mac.id, 0);
					const c = mine.catalogs.get(mac.id)?.value;
					if (!c) throw new PluginCliError(mine.catalogs.get(mac.id)?.problem || "No runtimes.", { code: "simulator" });
					const os = String(options.os ?? "").toLowerCase();
					const rt = os ? c.runtimes.find((r) => r.name.toLowerCase() === os || r.name.toLowerCase().startsWith(os)) : c.runtimes[0];
					if (!rt) throw new PluginCliError(`No runtime ${os}: ${c.runtimes.map((r) => r.name).join(", ")}.`, { code: "not_found" });
					const m = String(positionals.model).toLowerCase();
					const t = rt.types.find((x) => x.name.toLowerCase() === m) ?? rt.types.find((x) => x.name.toLowerCase().startsWith(m));
					if (!t) throw new PluginCliError(`${rt.name} has no ${positionals.model}: ${rt.types.map((x) => x.name).join(", ")}.`, { code: "not_found" });
					const name = String(options.name ?? t.name);
					const err = await mine.create(mac.id, name, t.id, rt.id);
					if (err) throw new PluginCliError(err, { code: "simulator" });
					return { stdout: `Made ${name} (${t.name}, ${rt.name})${macs.length > 1 ? ` on ${mac.name}` : ""}, booting on the Simulator page.\n` };
				},
			}),
			twin: cliCommand({
				summary: "Make a 120 Hz copy of one of your ProMotion simulators (a twin whose display runs at 120 Hz), and boot it",
				positionals: [which],
				run: async ({ positionals }, io) => {
					userOnly(io);
					const d = await device(positionals.device);
					if (isTwinName(d.name)) throw new PluginCliError(`${d.name} runs at 120 Hz already.`, { code: "twin" });
					if (!canTwin(d, mine.page.devices)) throw new PluginCliError(`${d.name} can't have one: only ProMotion models (iPhone 13 Pro and later Pros, iPhone 17 and later, iPhone Air, iPad Pro) on iOS, and one copy a model and runtime.`, { code: "twin" });
					return done(mine.makeTwin(d), `Made a 120 Hz copy of ${d.name}, running.`);
				},
			}),
			appearance: cliCommand({
				summary: "Switch one of your simulators between light and dark",
				positionals: [which, { name: "look", description: "dark or light (the other one when left out)" }],
				run: async ({ positionals }, io) => {
					userOnly(io);
					const d = await device(positionals.device);
					await mine.readLook(d);
					const want = positionals.look as string | undefined;
					if (want && want !== "dark" && want !== "light") throw new PluginCliError("dark or light.", { code: "usage" });
					if (want && mine.looks.get(d.id) === want) return { stdout: `${d.name} is ${want} already.\n` };
					const err = await mine.toggleLook(d);
					if (err) throw new PluginCliError(err, { code: "simulator" });
					return { stdout: `${d.name} is ${mine.looks.get(d.id)} now.\n` };
				},
			}),
			captures: cliCommand({
				summary: "Your screenshots and recordings, as the Simulator page's strip has them; delete ID… removes some",
				positionals: [{ name: "action", description: "delete, to remove the ids that follow" }, { name: "ids", variadic: true }],
				options: { json: { type: "boolean", description: "Print JSON" } },
				run: async ({ positionals, options }, io) => {
					if (positionals.action === "delete") {
						const ids = (positionals.ids as string[] | undefined) ?? [];
						// An agent deletes only what it took itself.
						if (!(io.user && !io.thread) && !ids.every((id) => caps.caps.list.find((c) => c.id === id)?.thread === io.thread)) userOnly(io);
						await caps.remove(ids);
						return { stdout: `Deleted ${ids.length}.\n` };
					}
					if (options.json) return { stdout: JSON.stringify(caps.caps.list, null, 2) + "\n" };
					const lines = caps.caps.list.map((c) => `${c.id}  ${c.kind === "mp4" ? `recording ${c.secs ?? 0}s` : "screenshot"}  ${c.name}  ${new Date(c.at).toISOString().slice(0, 16).replace("T", " ")}${c.title ? `  ${c.title}` : ""}`);
					return { stdout: (lines.join("\n") || "No captures.") + "\n" };
				},
			}),
			screenshot: cliCommand({
				summary: "Take a screenshot of one of your simulators (the page's when left out) into your captures",
				positionals: [{ name: "device", description: "A name, a UDID, or an AVD's name" }],
				run: async ({ positionals }, io) => {
					userOnly(io);
					await mine.refresh();
					const d = positionals.device ? await device(positionals.device) : mine.current();
					if (!d || d.state !== "Booted") throw new PluginCliError("No running simulator: swarm simulators open one first.", { code: "not_running" });
					const c = await caps.screenshot(d);
					return { stdout: `Saved ${c.id}, a screenshot of ${d.name}, to your captures.\n` };
				},
			}),
			record: cliCommand({
				summary: "Record one of your simulators into your captures: start [device], then stop (up to 3 minutes)",
				positionals: [{ name: "action", required: true, description: "start or stop" }, { name: "device", description: "A name, a UDID, or an AVD's name" }],
				run: async ({ positionals }, io) => {
					userOnly(io);
					if (positionals.action === "stop") {
						const c = await caps.stopRecording();
						if (typeof c === "string") throw new PluginCliError(c, { code: "simulator" });
						return { stdout: `Saved ${c.id}, ${c.secs ?? 0} s of ${c.name}, to your captures.\n` };
					}
					await mine.refresh();
					const d = positionals.device ? await device(positionals.device) : mine.current();
					if (!d || d.state !== "Booted") throw new PluginCliError("No running simulator: swarm simulators open one first.", { code: "not_running" });
					const e = await caps.startRecording(d);
					if (e) throw new PluginCliError(e, { code: "simulator" });
					return { stdout: `Recording ${d.name}: swarm simulators record stop keeps it.\n` };
				},
			}),
			lend: cliCommand({
				summary: "Lend one of your simulators (the page's when left out) to a thread: its agent uses it, with your apps and data, until you take it back",
				positionals: [{ name: "thread", required: true, description: "The thread's id" }, { name: "device", description: "A name, a UDID, or an AVD's name" }],
				run: async ({ positionals }, io) => {
					userOnly(io);
					await mine.refresh();
					const d = positionals.device ? await device(positionals.device) : mine.current();
					if (!d || d.agent || d.state !== "Booted") throw new PluginCliError("Lend a running simulator of yours: swarm simulators open one first.", { code: "not_running" });
					control.lend(String(positionals.thread), d);
					return { stdout: `Lent ${d.name} to ${quoted(String(positionals.thread))}.\n` };
				},
			}),
			takeback: cliCommand({
				summary: "Take your lent simulator back",
				run: (_a, io) => {
					userOnly(io);
					const l = control.loans.now;
					if (!l) return { stdout: "Nothing is lent.\n" };
					control.takeBack();
					return { stdout: `Took ${l.device.name} back from ${quoted(l.thread)}.\n` };
				},
			}),
			doctor: cliCommand({
				summary: "Everything the simulators need, checked on each computer they run on: the Mac, Xcode, runtimes, disk, the live view, Android's SDK; with the fix of each",
				options: { json: { type: "boolean", description: "Print JSON" } },
				run: async ({ options }) => {
					const checks = await examine();
					if (options.json) return { stdout: JSON.stringify(checks, null, 2) + "\n" };
					return { stdout: doctorSaid(checks) + "\n", exitCode: checks.some((c) => c.ok === false) ? 1 : 0 };
				},
			}),
			slimming: cliCommand({
				summary: "What slimming turns off, by category: the ids the Keep settings take",
				run: () => {
					const lines = ["iOS simulators (Keep in iOS simulators: these ids, or single launchd labels):"];
					for (const [id, c] of Object.entries(IOS_CATEGORIES)) lines.push(`  ${id.padEnd(13)} ${c.what} (${c.labels.length})`);
					lines.push("Android emulators (Keep in Android emulators: these ids, or single packages):");
					for (const [id, c] of Object.entries(ANDROID_CATEGORIES)) lines.push(`  ${id.padEnd(13)} ${c.what} (${c.packages.length} packages)`);
					for (const [id, c] of Object.entries(ANDROID_SETTINGS)) lines.push(`  ${id.padEnd(13)} ${c.what}`);
					return { stdout: lines.join("\n") + "\n" };
				},
			}),
		},
	});
}
