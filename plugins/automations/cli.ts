// swarm automations …: the page's actions on the command line, for the
// agents and the user's terminal, every one with --json.
import { cliCommand, defineCli, PluginCliError, type CliOption, type CliResult, type CommandIO } from "swarm";
import { describeCron, stamp } from "./cron";
import { apply, EditError, INTERPRETERS, mayTouch, parseCondition, rotateSecret, setEnabled, type Spec, type Who } from "./edit";
import { FLUX_EVENTS, GITLAB_EVENTS, onSaid } from "./events";
import { flux, fluxSaid } from "./flux";
import { addressOf } from "./hooks";
import { APPROVALS } from "./plan";
import { state } from "./parts";
import { scriptDir, start } from "./runner";
import { automations, deliveries, find, remove, runs, type Automation, type Delivery, type Run } from "./store";

const who = (io: CommandIO): Who => (io.user ? { user: true } : { user: false, thread: io.thread });

function fail(e: unknown): never {
	if (e instanceof EditError) throw new PluginCliError(e.message, { code: e.code, hint: e.hint });
	throw e;
}

function lookup(ref: string): Automation {
	const a = find(ref);
	if (!a) throw new PluginCliError(`No automation ${ref}.`, { code: "not_found", hint: "swarm automations list shows them." });
	return a;
}

const when = (t: number | null | undefined) => (t ? stamp(t) : "—");

export function schedule(a: Automation): string {
	if (a.on) return onSaid(a);
	return a.cron ? `${describeCron(a.cron)}${describeCron(a.cron) !== a.cron ? ` (${a.cron})` : ""}` : `Once, ${when(a.at)}`;
}

/** An automation as --json prints it. */
function json(a: Automation) {
	// Its secret only where it's asked for: swarm automations hook.
	const { secret: _, ...rest } = a;
	return { ...rest, state: state(a), nextAt: a.enabled && a.nextAt ? new Date(a.nextAt).toISOString() : null, retryAt: a.retryAt ? new Date(a.retryAt).toISOString() : null, at: a.at ? new Date(a.at).toISOString() : undefined, created: new Date(a.created).toISOString(), updated: new Date(a.updated).toISOString() };
}

function runJson(r: Run, output: boolean) {
	const { stdout, stderr, ...rest } = r;
	return { ...rest, started: new Date(r.started).toISOString(), ended: r.ended ? new Date(r.ended).toISOString() : undefined, ...(output ? { stdout, stderr } : {}) };
}

function deliveryJson(d: Delivery) {
	const { prompt: _, ...rest } = d;
	return { ...rest, at: new Date(d.at).toISOString() };
}

function deliveryLine(d: Delivery): string {
	return `#${d.id}  ${when(d.at)}  ${d.outcome.padEnd(9)} ${d.title}: ${d.said}${d.thread ? `  thread ${d.thread}` : ""}`;
}

function runLine(r: Run): string {
	const took = r.ended ? ` (${Math.max(1, Math.round((r.ended - r.started) / 1000))}s)` : "";
	return `#${r.id}  ${when(r.started)}  ${r.status.padEnd(7)} ${r.trigger.padEnd(8)} ${r.summary ?? ""}${took}${r.thread ? `  thread ${r.thread}` : ""}`;
}

async function detail(a: Automation): Promise<string> {
	const lines = [`${a.name}  (${a.id})`, `State:    ${state(a)}${a.origin === "agent" ? ", made by an agent" : ""}`, `${a.on ? "When:    " : "Schedule:"} ${schedule(a)}`];
	if (a.on === "flux") lines.push(`Flux:     ${fluxSaid() || (flux.state === "on" ? "asked every minute" : "asking…")}${flux.lookedAt ? `, last ${when(flux.lookedAt)}` : ""}`);
	if (a.enabled && a.nextAt) lines.push(`Next:     ${when(a.nextAt)}`);
	if (a.retryAt) lines.push(`Retry:    ${when(a.retryAt)}`);
	lines.push(`Mode:     ${a.mode}`);
	if (a.mode === "script") {
		lines.push(`Script:   ${a.interpreter}, ${Math.round((a.timeoutMs ?? 120_000) / 1000)}s at most, in ${(await scriptDir(a)) ?? "Swarm's own folder"}`);
		for (const l of (a.script ?? "").split("\n")) lines.push(`  | ${l}`);
	}
	if (a.prompt) {
		lines.push(a.mode === "script" ? "Then:     an agent, told its output and:" : "Prompt:");
		for (const l of a.prompt.split("\n")) lines.push(`  > ${l}`);
	}
	if (a.mode === "agent" || a.prompt) {
		if (a.target) lines.push(`Tells:    thread ${a.target}`);
		else lines.push(`Starts:   a thread each run${a.worktree ? ", in a worktree" + (a.branch ? ` of ${a.branch}` : "") : ""}; ${[a.provider || "the default agent", a.model, a.effort, a.approval && `approval ${a.approval}`].filter(Boolean).join(", ")}`);
	}
	if (a.lastError) lines.push(`Error:    ${a.lastError}${a.failures ? ` (${a.failures} failed in a row)` : ""}`);
	const rs = (runs.get(a.id) ?? []).slice(0, 5);
	if (rs.length) lines.push("Runs:", ...rs.map((r) => "  " + runLine(r)));
	const ds = (deliveries.get(a.id) ?? []).slice(0, 5);
	if (ds.length) lines.push("Deliveries:", ...ds.map((d) => "  " + deliveryLine(d)));
	return lines.join("\n") + "\n";
}

const J: { [k: string]: CliOption } = { json: { type: "boolean", description: "Print JSON" } };

const SCHEDULE: { [k: string]: CliOption } = {
	cron: { type: "string", description: "A repeat: five-field cron in this computer's time (30 9 * * 1-5 is 9:30 on weekdays; @daily, @hourly)" },
	at: { type: "string", description: "Once, at this time: 2026-11-08T09:00 (ISO 8601, local time unless it says)" },
	in: { type: "string", description: "Once, this long from now: 30s, 5m, 2h, 1d" },
};

const EVENTS: { [k: string]: CliOption } = {
	on: { type: "enum", values: ["schedule", "gitlab", "webhook", "flux"], description: "What sets it off: its schedule (the default), a GitLab event, any service's webhook (swarm automations hook says where they send them), or a Flux issue created or labelled (Flux's plugin, asked every minute)" },
	events: { type: "string", description: `The events it takes, with commas: GitLab's ${GITLAB_EVENTS.map(([k]) => k).join(", ")}; Flux's ${FLUX_EVENTS.map(([k]) => k).join(", ")} (all of them when left out; '' all again)` },
	when: { type: "string", repeatable: true, description: 'Only when an event holds this: "label is one of bug, customer", "branch is main", "status is not success"; a Flux issue\'s project, label, who, priority, status, title: "project is ABC" (each one must; --when \'\' clears them)' },
	coalesce: { type: "string", description: "Several within this long run once, with the latest: 2m (0: each runs)" },
};

const EXEC: { [k: string]: CliOption } = {
	mode: { type: "enum", values: ["agent", "script"], description: "agent (the default; script where --script is given)" },
	prompt: { type: "string", description: "What the agent is told each run; with a script, what it's told along with the script's output, when the script prints something" },
	provider: { type: "string", description: "The agent: claude, codex… (the default agent when left out)" },
	model: { type: "string", description: "Its model" },
	effort: { type: "string", description: "Its reasoning effort, as the model lists them" },
	approval: { type: "enum", values: APPROVALS, description: "What its agent may do without asking (auto when the user makes it; an agent's at most its own)" },
	worktree: { type: "boolean", description: "A worktree of its own for each run's thread" },
	branch: { type: "string", description: "With --worktree, the branch it checks out" },
	"target-thread": { type: "string", description: "Tell this thread each run, rather than start one" },
	script: { type: "string", description: 'The script: --script "$(cat check.sh)". Printing nothing (or a last line {"wakeAgent": false}) is a silent run' },
	interpreter: { type: "enum", values: INTERPRETERS, description: "What runs the script (sh)" },
	timeout: { type: "string", description: "How long the script may run: 90s, 5m (2m; 10m at most)" },
	cwd: { type: "string", description: "The folder the script runs in (its project's, where that is on this computer)" },
};

function spec(o: { [k: string]: unknown }): Spec {
	const s = (k: string) => (typeof o[k] === "string" ? (o[k] as string) : undefined);
	return {
		name: s("name"),
		project: s("project"),
		mode: s("mode") as Spec["mode"],
		cron: s("cron"),
		at: s("at"),
		in: s("in"),
		prompt: s("prompt"),
		provider: s("provider"),
		model: s("model"),
		effort: s("effort"),
		approval: s("approval"),
		worktree: o["no-worktree"] ? false : o.worktree ? true : undefined,
		branch: s("branch"),
		target: o["no-target-thread"] ? "" : s("target-thread"),
		script: s("script"),
		interpreter: s("interpreter"),
		timeout: s("timeout"),
		cwd: s("cwd"),
		on: s("on") as Spec["on"],
		events: s("events") === undefined ? undefined : s("events")!.split(/[\s,]+/).filter(Boolean),
		conditions: Array.isArray(o.when) && o.when.length ? (o.when as string[]).filter((w) => w.trim()).map(parseCondition) : undefined,
		coalesce: s("coalesce"),
	};
}

const id = { name: "automation", required: true, description: "Its id or name" };

export function registerCli() {
	defineCli({
		summary: "Scheduled work: an agent given a prompt, or a script, on a cron or once. From a thread, a new automation is that thread's project's and runs with no more access than its agent has.",
		commands: {
			list: cliCommand({
				summary: "The automations: each one's state, schedule and next run",
				options: { project: { type: "string", description: "Only this project's" }, "target-thread": { type: "string", description: "Only those that tell this thread" }, ...J },
				run: ({ options }) => {
					let list = [...automations.values()].sort((a, b) => a.name.localeCompare(b.name));
					if (options.project) list = list.filter((a) => a.project === options.project || a.project.toLowerCase() === String(options.project).toLowerCase());
					if (options["target-thread"]) list = list.filter((a) => a.target === options["target-thread"]);
					if (options.json) return { stdout: JSON.stringify(list.map(json), null, 2) + "\n" };
					if (!list.length) return { stdout: "No automations.\n" };
					return { stdout: list.map((a) => `${a.id}  ${a.name}  [${state(a)}]  ${schedule(a)}${a.enabled && a.nextAt ? `, next ${when(a.nextAt)}` : ""}`).join("\n") + "\n" };
				},
			}),
			show: cliCommand({
				summary: "One automation: its schedule, what it runs and its last runs",
				positionals: [id],
				options: J,
				run: async ({ positionals, options }) => {
					const a = lookup(String(positionals.automation));
					const fluxJson = a.on === "flux" ? { flux: { state: flux.state, said: fluxSaid() || undefined, lookedAt: flux.lookedAt ? new Date(flux.lookedAt).toISOString() : null } } : {};
					if (options.json) return { stdout: JSON.stringify({ ...json(a), ...fluxJson, runs: (runs.get(a.id) ?? []).slice(0, 10).map((r) => runJson(r, false)) }, null, 2) + "\n" };
					return { stdout: await detail(a) };
				},
			}),
			create: cliCommand({
				summary: "Make one: a name, a schedule (--cron, or --at/--in for once) or an event (--on gitlab|webhook|flux), and an agent's prompt or a script",
				options: { name: { type: "string", required: true, description: "What it's called" }, project: { type: "string", description: "Its project, by id or name (this thread's, else the only one)" }, ...SCHEDULE, ...EVENTS, ...EXEC, paused: { type: "boolean", description: "Make it paused" }, ...J },
				run: async ({ options }, io): Promise<CliResult> => {
					const a = await apply({ ...spec(options), enabled: options.paused ? false : undefined }, who(io)).catch(fail);
					if (options.json) return { stdout: JSON.stringify(json(a), null, 2) + "\n" };
					return { stdout: `Made ${a.name} (${a.id}): ${schedule(a)}${a.enabled && a.nextAt ? `, first ${when(a.nextAt)}` : ""}.\n` };
				},
			}),
			update: cliCommand({
				summary: "Change one: only what's given changes ('' clears a text field)",
				positionals: [id],
				options: { name: { type: "string", description: "A new name" }, ...SCHEDULE, ...EVENTS, ...EXEC, "no-worktree": { type: "boolean", description: "No worktree" }, "no-target-thread": { type: "boolean", description: "Start a thread each run again" }, ...J },
				run: async ({ positionals, options }, io): Promise<CliResult> => {
					const was = lookup(String(positionals.automation));
					const a = await apply(spec(options), who(io), was).catch(fail);
					if (options.json) return { stdout: JSON.stringify(json(a), null, 2) + "\n" };
					return { stdout: `Changed ${a.name}: ${schedule(a)}${a.enabled && a.nextAt ? `, next ${when(a.nextAt)}` : ""}.\n` };
				},
			}),
			pause: cliCommand({
				summary: "Stop it running on its schedule, until resumed",
				positionals: [id],
				options: J,
				run: async ({ positionals, options }, io) => {
					const a = await setEnabled(lookup(String(positionals.automation)), false, who(io)).catch(fail);
					return { stdout: options.json ? JSON.stringify(json(a)) + "\n" : `Paused ${a.name}.\n` };
				},
			}),
			resume: cliCommand({
				summary: "Run it on its schedule again, from now, its failures forgotten",
				positionals: [id],
				options: J,
				run: async ({ positionals, options }, io) => {
					const a = await setEnabled(lookup(String(positionals.automation)), true, who(io)).catch(fail);
					return { stdout: options.json ? JSON.stringify(json(a)) + "\n" : `Resumed ${a.name}${a.nextAt ? `: next ${when(a.nextAt)}` : ""}.\n` };
				},
			}),
			run: cliCommand({
				summary: "Run it now, its schedule as it was; one already running is that run",
				positionals: [id],
				options: J,
				run: async ({ positionals, options }, io) => {
					const a = lookup(String(positionals.automation));
					await mayTouch(a, who(io)).catch(fail);
					const r = await start(a, "manual");
					const now = runs.get(a.id)?.find((x) => x.id === r.id) ?? r;
					if (options.json) return { stdout: JSON.stringify(runJson(now, true), null, 2) + "\n" };
					return { stdout: `${a.name}: run #${now.id} ${now.status === "running" ? `running${now.thread ? ` in thread ${now.thread}` : ""}` : `${now.status}: ${now.summary ?? ""}`}.\n`, exitCode: now.status === "failed" ? 1 : 0 };
				},
			}),
			runs: cliCommand({
				summary: "Its last runs; --output RUN prints what a script run printed",
				positionals: [id],
				options: { limit: { type: "number", description: "How many (10)" }, output: { type: "number", description: "This run's whole output" }, ...J },
				run: ({ positionals, options }) => {
					const a = lookup(String(positionals.automation));
					const list = runs.get(a.id) ?? [];
					if (options.output !== undefined) {
						const r = list.find((x) => x.id === options.output);
						if (!r) throw new PluginCliError(`No run #${options.output} of ${a.name}.`, { code: "not_found" });
						if (options.json) return { stdout: JSON.stringify(runJson(r, true), null, 2) + "\n" };
						return { stdout: `${runLine(r)}\n${r.code !== undefined ? `exit ${r.code}\n` : ""}--- stdout\n${r.stdout ?? ""}\n--- stderr\n${r.stderr ?? ""}\n` };
					}
					const shown = list.slice(0, typeof options.limit === "number" ? options.limit : 10);
					if (options.json) return { stdout: JSON.stringify(shown.map((r) => runJson(r, false)), null, 2) + "\n" };
					return { stdout: shown.length ? shown.map(runLine).join("\n") + "\n" : `${a.name} hasn't run yet.\n` };
				},
			}),
			deliveries: cliCommand({
				summary: "The events sent to an automation of --on gitlab|webhook|flux, newest first, and what came of each: ran, filtered, coalesced, held or refused",
				positionals: [id],
				options: { limit: { type: "number", description: "How many (10)" }, ...J },
				run: ({ positionals, options }) => {
					const a = lookup(String(positionals.automation));
					const shown = (deliveries.get(a.id) ?? []).slice(0, typeof options.limit === "number" ? options.limit : 10);
					if (options.json) return { stdout: JSON.stringify(shown.map(deliveryJson), null, 2) + "\n" };
					return { stdout: shown.length ? shown.map(deliveryLine).join("\n") + "\n" : a.on ? `Nothing has been sent to ${a.name} yet.\n` : `${a.name} runs on a schedule: nothing is sent to it.\n` };
				},
			}),
			hook: cliCommand({
				summary: "Where a service sends an automation's events, and the secret it signs them with (GitLab's Secret token); --rotate makes a new secret",
				positionals: [id],
				options: { rotate: { type: "boolean", description: "A new secret: the old one is turned away from now" }, ...J },
				run: async ({ positionals, options }, io) => {
					let a = lookup(String(positionals.automation));
					await mayTouch(a, who(io)).catch(fail);
					if (!a.on) throw new PluginCliError(`${a.name} runs on a schedule: nothing is sent to it.`, { code: "invalid", hint: "swarm automations update NAME --on webhook" });
					if (a.on === "flux") throw new PluginCliError(`${a.name} asks Flux for its issues: nothing is sent to it.`, { code: "invalid", hint: "swarm automations show NAME says how it stands with Flux." });
					if (options.rotate) a = await rotateSecret(a, who(io)).catch(fail);
					const at = await addressOf(a);
					const out = { address: at?.url ?? null, public: at?.public ?? false, secret: a.secret, signature: a.on === "gitlab" ? "X-Gitlab-Token: the secret" : "X-Hub-Signature-256: sha256=HMAC-SHA256(secret, body), in hex" };
					if (options.json) return { stdout: JSON.stringify(out, null, 2) + "\n" };
					return {
						stdout: [
							`Address: ${at ? at.url : "none: Automations isn't granted http (swarm plugin grant automations http)"}`,
							...(at && !at.public ? ["         on this computer alone: turn public addresses on (Settings, General) for a service on the internet"] : []),
							`Secret:  ${a.secret}`,
							`Signed:  ${out.signature}`,
						].join("\n") + "\n",
					};
				},
			}),
			delete: cliCommand({
				summary: "Delete it and its runs",
				positionals: [id],
				options: { yes: { type: "boolean", required: true, description: "Yes, delete it" }, ...J },
				run: async ({ positionals, options }, io) => {
					const a = lookup(String(positionals.automation));
					await mayTouch(a, who(io)).catch(fail);
					await remove(a.id);
					return { stdout: options.json ? JSON.stringify({ ok: true, id: a.id }) + "\n" : `Deleted ${a.name}.\n` };
				},
			}),
		},
	});
}
