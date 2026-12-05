// The command line's storage and backup schedules: what a storage holds
// (each disk image's guest, and those no one uses), a file downloaded to
// it from a URL or Proxmox's catalog, a volume deleted; the backup jobs
// listed, made, changed, deleted and run now; the guests none backs up.
// cli.ts spreads these into swarm proxmox's commands.
import { cliCommand, PluginCliError, type CommandIO } from "swarm";
import * as api from "./pve";
import type { Conn, Resource } from "./pve";
import * as vol from "./volumes";
import * as jobs from "./jobs";
import { guard, json, noWait, runTask } from "./cli";

const fail = (message: string, code: string, hint?: string) => new PluginCliError(message, { code, hint });

/** The node a command reads a storage through: --node's, else the first online that has it. */
function nodeOf(list: Resource[], storage: string, node: unknown): string {
	const n = vol.nodeForStorage(list, storage, node ? String(node) : undefined);
	if (typeof n !== "string") throw fail(n.error, "no_storage", "swarm proxmox storage");
	return n;
}

/** The first node online, or --node's. */
function onlineNode(list: Resource[], node: unknown): string {
	if (node) return String(node);
	const n = list.find((r) => r.type === "node" && r.status === "online")?.node;
	if (!n) throw fail("No node is online.", "no_node");
	return n;
}

/** A storage of a node that holds this kind, or a refusal naming those that do. */
async function storageFor(c: Conn, node: string, storage: string, kind: string, words: string) {
	const all = await api.nodeStorages(c, node);
	const s = all.find((x) => x.storage === storage);
	if (!s) throw fail(`${node} has no storage ${storage}.`, "no_storage", "swarm proxmox storage");
	if (!s.content.split(",").includes(kind)) {
		const can = all.filter((x) => x.content.split(",").includes(kind)).map((x) => x.storage);
		throw fail(`${storage} doesn't hold ${words}${can.length ? `: ${can.join(", ")} ${can.length === 1 ? "does" : "do"}` : ""}.`, "wrong_storage");
	}
	return s;
}

const when = (t: number | undefined) => (t ? new Date(t * 1000).toISOString().replace("T", " ").slice(0, 16) : "");

/** A job by its ID, or the one it begins. */
function jobNamed(all: jobs.Job[], id: string): jobs.Job {
	const exact = all.find((j) => j.id === id);
	if (exact) return exact;
	const near = all.filter((j) => j.id.startsWith(id));
	if (near.length === 1) return near[0]!;
	throw fail(near.length ? `${id} could be ${near.map((j) => j.id).join(", ")}.` : `No backup schedule is ${id}${all.length ? `: ${all.map((j) => j.id).join(", ")}` : ""}.`, "no_job", "swarm proxmox backup-jobs");
}

/** The vmids --guests names, each a vmid or a name. */
async function vmidsOf(c: Conn, list: Resource[], guests: string): Promise<number[]> {
	const out: number[] = [];
	for (const w of guests.split(/[,\s]+/).filter(Boolean)) out.push(/^\d+$/.test(w) ? Number(w) : api.findGuest(list, w).vmid);
	return [...new Set(out)];
}

const jobLine = (j: jobs.Job, list: Resource[]) =>
	`${j.id}  ${jobs.jobOn(j) ? "on " : "off"}  ${jobs.scheduleWords(j.schedule)}: ${jobs.guestsWords(j, list)}, to ${j.storage ?? "?"}, ${jobs.modeWords(j.mode).toLowerCase()} mode. ${jobs.keepWords(jobs.parseKeep(j["prune-backups"]))}.${j.comment ? ` (${j.comment})` : ""}`;

/** The options a job is made or changed with. */
const jobOptions = {
	schedule: { type: "string", description: "When it runs, as Proxmox writes it: 02:00 (every day), sun 01:00, mon..fri 21:00, */6:00" },
	storage: { type: "string", description: "Where its backups go" },
	mode: { type: "enum", values: ["snapshot", "suspend", "stop"] as string[], description: "snapshot keeps each guest running (snapshot when left out); suspend pauses it; stop shuts it down and starts it again" },
	guests: { type: "string", description: "The guests it backs up: vmids or names, 100,101,web" },
	all: { type: "boolean", description: "Back up every guest" },
	"keep-last": { type: "number", description: "Keep the last N; 0 for no such limit" },
	"keep-daily": { type: "number", description: "Keep one a day, for N days" },
	"keep-weekly": { type: "number", description: "Keep one a week, for N weeks" },
	"keep-monthly": { type: "number", description: "Keep one a month, for N months" },
	notes: { type: "string", description: "Each backup's notes, with {{guestname}}, {{vmid}}, {{node}}, {{cluster}}" },
	comment: { type: "string", description: "What it's for" },
} as const;

/** A draft changed by what a command's options say. */
async function applyOptions(c: Conn, list: Resource[], d: jobs.Draft, o: Record<string, unknown>) {
	if (o.schedule !== undefined) d.schedule = String(o.schedule);
	if (o.storage !== undefined) d.storage = String(o.storage);
	if (o.mode !== undefined) d.mode = o.mode as api.BackupMode;
	if (o.all && o.guests) throw fail("Give --all or --guests, not both.", "bad_guests");
	if (o.all) d.which = "all";
	if (o.guests !== undefined) {
		d.which = "some";
		d.vmids = await vmidsOf(c, list, String(o.guests));
	}
	for (const k of ["last", "daily", "weekly", "monthly"] as const) {
		const v = o[`keep-${k}`];
		if (v === undefined) continue;
		if (!Number.isInteger(v) || (v as number) < 0) throw fail(`--keep-${k} is a count, 0 or more.`, "bad_keep");
		d.keep[k] = v as number;
	}
	if (o.notes !== undefined) d.notes = String(o.notes);
	if (o.comment !== undefined) d.comment = String(o.comment);
}

/** Whether a storage is a Proxmox Backup Server's, which compresses on its own. */
const pbsOf = (list: Resource[], storage: string) => list.some((r) => r.type === "storage" && r.storage === storage && r.plugintype === "pbs");

/** Refuses a storage that doesn't take backups. */
function backupStorage(list: Resource[], storage: string) {
	const takes = list.filter((r) => r.type === "storage" && (r.content ?? "").split(",").includes("backup"));
	if (!takes.some((r) => r.storage === storage)) throw fail(`${storage} doesn't take backups${takes.length ? `: ${[...new Set(takes.map((r) => r.storage))].join(", ")} do` : ""}.`, "wrong_storage");
}

export function storageCommands(): Record<string, ReturnType<typeof cliCommand>> {
	return {
		content: cliCommand({
			summary: "What a storage holds: ISO images, container templates, disk images (each one's guest, and those no one uses: orphaned) and backups",
			positionals: [{ name: "storage", description: "The storage, as swarm proxmox storage names it", required: true }],
			options: { ...json, node: { type: "string", description: "The node to read it through; the first online that has it when left out" }, kind: { type: "enum", values: ["iso", "vztmpl", "images", "backup"], description: "Only this kind" } },
			run: guard(async ({ positionals, options }, io, need) => {
				const c = need();
				const storage = positionals.storage as string;
				const list = await api.resources(c);
				const node = nodeOf(list, storage, options.node);
				let vs = await vol.contents(c, node, storage);
				if (options.kind) vs = vs.filter((v) => vol.kindOf(v) === options.kind);
				const uses = await vol.usesOf(c, vs, list);
				const rows = vs.map((v) => {
					const u = uses.get(v.volid);
					const g = u && "g" in u ? u.g : undefined;
					return { volid: v.volid, kind: vol.kindOf(v), size: v.size ?? null, format: v.format ?? null, time: v.ctime ?? null, vmid: vol.ownerOf(v) ?? null, guest: g ? { vmid: g.vmid, name: g.name ?? null } : null, use: u?.kind ?? null, key: u && "key" in u ? u.key : null, orphaned: vol.orphaned(u) };
				});
				if (options.json) return io.print(JSON.stringify({ node, storage, volumes: rows }));
				if (!rows.length) return io.print(`Nothing${options.kind ? ` of that kind` : ""} on ${storage} (${node}).`);
				for (const k of vol.KINDS) {
					const of = rows.filter((r) => r.kind === k).sort((a, b) => a.volid.localeCompare(b.volid, undefined, { numeric: true }));
					if (!of.length) continue;
					io.print(`${vol.kindWords[k]} on ${storage} (${node}):`);
					for (const r of of) {
						const v = vs.find((x) => x.volid === r.volid)!;
						const tail = k === "images" ? `  ${vol.useWords(uses.get(r.volid))}${r.orphaned ? "  [orphaned]" : ""}` : r.time ? `  ${when(r.time)}` : "";
						io.print(`  ${r.volid.padEnd(48)} ${api.bytes(r.size ?? undefined).padEnd(9)} ${(v.format ?? "").padEnd(7)}${tail}`.trimEnd());
					}
				}
			}),
		}),
		download: cliCommand({
			summary: "Download a file from a URL to a storage, as an ISO image or a container template",
			positionals: [{ name: "url", description: "Where it is: https://…", required: true }],
			options: {
				...noWait,
				storage: { type: "string", description: "The storage to keep it on (it must hold ISO images or templates)", required: true },
				node: { type: "string", description: "The node that downloads it; the first online that has the storage when left out" },
				kind: { type: "enum", values: ["iso", "vztmpl"], description: "iso or vztmpl (a container template); what its name says when left out" },
				filename: { type: "string", description: "The name to keep it under; what its server says, else the URL's end, when left out" },
				checksum: { type: "string", description: "Its checksum, as ALGORITHM:HEX (sha256:…), checked once it's downloaded" },
				insecure: { type: "boolean", description: "Don't check its server's certificate" },
			},
			run: guard(async ({ positionals, options }, io, need) => {
				const c = need();
				const url = String(positionals.url).trim();
				if (!vol.urlOk(url)) throw fail(`${url} isn't a URL: https://, http:// or ftp://.`, "bad_url");
				const storage = String(options.storage);
				const list = await api.resources(c);
				const node = nodeOf(list, storage, options.node);
				const verify = !options.insecure;
				const meta = options.filename ? {} : await vol.urlMetadata(c, node, url, verify).catch(() => ({}) as { filename?: string });
				const filename = String(options.filename ?? meta.filename ?? vol.nameOfUrl(url));
				const stores = await api.nodeStorages(c, node);
				const takes = (stores.find((s) => s.storage === storage)?.content ?? "").split(",");
				const offered = (["iso", "vztmpl"] as const).filter((k) => takes.includes(k));
				const kind = (options.kind as "iso" | "vztmpl" | undefined) ?? vol.kindOfName(filename) ?? (offered.length === 1 ? offered[0] : undefined);
				if (!kind) throw fail(`Is ${filename || url} an ISO image or a template?`, "no_kind", "Say with --kind iso or --kind vztmpl.");
				await storageFor(c, node, storage, kind, kind === "iso" ? "ISO images" : "container templates");
				const why = vol.filenameProblem(filename, kind);
				if (why) throw fail(`${filename || "It"}: ${why}`, "bad_filename", "Name it with --filename.");
				let checksum: { algorithm: vol.Algorithm; hex: string } | undefined;
				if (options.checksum) {
					const p = vol.parseChecksum(String(options.checksum));
					if ("error" in p) throw fail(p.error, "bad_checksum");
					checksum = p;
				}
				const upid = await vol.downloadUrl(c, node, storage, { url, kind, filename, checksum, verify });
				return runTask(c, upid, `Downloaded ${filename} to ${storage}`, !options["no-wait"], io);
			}),
		}),
		appliances: cliCommand({
			summary: "The container templates of Proxmox's catalog: systems, and TurnKey's apps",
			options: { ...json, node: { type: "string", description: "The node to ask; the first online when left out" }, search: { type: "string", description: "Only those whose name or words have this" } },
			run: guard(async ({ options }, io, need) => {
				const c = need();
				const node = onlineNode(await api.resources(c), options.node);
				const as = vol.sortAppliances(await vol.appliances(c, node)).filter((a) => vol.applianceMatches(a, String(options.search ?? "")));
				if (options.json) return io.print(JSON.stringify(as.map((a) => ({ template: a.template, package: a.package, version: a.version, section: a.section ?? null, headline: a.headline ?? null, os: a.os ?? null }))));
				if (!as.length) return io.print(options.search ? `Nothing in the catalog has ${options.search}.` : "The catalog is empty: Proxmox may not have read it yet (pveam update on the node).");
				for (const a of as) io.print(`${a.template.padEnd(56)} ${vol.sectionWords(a.section).padEnd(13)} ${a.headline ?? ""}`.trimEnd());
			}),
		}),
		"appliance-download": cliCommand({
			summary: "Download a container template from Proxmox's catalog to a storage",
			positionals: [{ name: "template", description: "The template, as appliances names it, or its package (debian-12-standard)", required: true }],
			options: { ...noWait, storage: { type: "string", description: "The storage to keep it on (it must hold container templates)", required: true }, node: { type: "string", description: "The node that downloads it; the first online that has the storage when left out" } },
			run: guard(async ({ positionals, options }, io, need) => {
				const c = need();
				const want = String(positionals.template).trim();
				const storage = String(options.storage);
				const node = nodeOf(await api.resources(c), storage, options.node);
				await storageFor(c, node, storage, "vztmpl", "container templates");
				const as = vol.sortAppliances(await vol.appliances(c, node));
				const exact = as.find((a) => a.template === want) ?? as.find((a) => a.package === want);
				const near = exact ? [exact] : as.filter((a) => a.template.includes(want));
				if (near.length !== 1) throw fail(near.length ? `${want} could be ${near.slice(0, 6).map((a) => a.template).join(", ")}${near.length > 6 ? ` and ${near.length - 6} more` : ""}.` : `The catalog has no ${want}.`, near.length ? "ambiguous" : "not_found", "swarm proxmox appliances --search …");
				const a = near[0]!;
				const upid = await vol.downloadAppliance(c, node, storage, a.template);
				return runTask(c, upid, `Downloaded ${a.template} to ${storage}`, !options["no-wait"], io);
			}),
		}),
		"volume-delete": cliCommand({
			summary: "Delete an ISO image, a container template, a backup, or a disk image no guest uses",
			positionals: [{ name: "volid", description: "The volume's ID, as content lists it (local:iso/debian.iso)", required: true }],
			options: { ...noWait, node: { type: "string", description: "The node to reach its storage through; the first online that has it when left out" } },
			run: guard(async ({ positionals, options }, io, need) => {
				const c = need();
				const volid = String(positionals.volid).trim();
				const storage = vol.storageOfVolid(volid);
				if (!storage) throw fail(`${volid} isn't a volume's ID: STORAGE:NAME, as content lists them.`, "bad_volid");
				const list = await api.resources(c);
				const node = nodeOf(list, storage, options.node);
				const v = (await vol.contents(c, node, storage)).find((x) => x.volid === volid);
				if (!v) throw fail(`${storage} has no ${volid}.`, "not_found", `swarm proxmox content ${storage}`);
				const kind = vol.kindOf(v);
				let use: vol.Use | undefined;
				if (kind === "images") {
					use = (await vol.usesOf(c, [v], list)).get(volid);
					if (!vol.orphaned(use)) throw fail(`${volid} is in use: ${vol.useWords(use)}.`, "in_use", use?.kind === "used" ? "Take it off the guest in Swarm's Proxmox page (its Hardware) first." : undefined);
				} else if (kind === "iso") {
					const users = await vol.isoUsers(c, list, volid);
					if (users.length) throw fail(`${users.map((u) => `${api.guestName(u.g)} (${u.g.vmid})`).join(", ")} ${users.length === 1 ? "has" : "have"} it in a CD drive (${users.map((u) => u.key).join(", ")}): take it out first.`, "in_use");
				} else if (kind === "backup") {
					if (v.protected) throw fail(`${volid} is protected: the user takes that off first, in Proxmox.`, "protected");
				} else if (kind !== "vztmpl") throw fail(`${volid} isn't an ISO image, a template, a backup or a disk image.`, "wrong_kind");
				const upid = await vol.deleteVolume(c, node, storage, volid, use);
				const done = use?.kind === "unused" ? `Deleted ${volid}, ${api.guestName(use.g)}'s unused disk (${use.key})` : `Deleted ${volid}`;
				if (!upid) return io.print(`${done}.`);
				return runTask(c, upid, done, !options["no-wait"], io);
			}),
		}),
		"backup-jobs": cliCommand({
			summary: "The backup schedules: when each runs, which guests, where to, how many it keeps, and whether it's on",
			options: json,
			run: guard(async ({ options }, io, need) => {
				const c = need();
				const [all, list] = await Promise.all([jobs.jobs(c), api.resources(c)]);
				if (options.json)
					return io.print(JSON.stringify(all.map((j) => ({ id: j.id, enabled: jobs.jobOn(j), schedule: j.schedule ?? null, when: jobs.scheduleWords(j.schedule), guests: Number(j.all) === 1 ? "all" : j.pool ? `pool:${j.pool}` : (j.vmid ?? "").split(",").filter(Boolean).map(Number), exclude: j.exclude ?? null, node: j.node ?? null, storage: j.storage ?? null, mode: j.mode ?? "snapshot", keep: jobs.parseKeep(j["prune-backups"]), notes: j["notes-template"] ?? null, comment: j.comment ?? null, nextRun: j["next-run"] ?? null }))));
				if (!all.length) return io.print("No backup schedules.");
				for (const j of all) io.print(jobLine(j, list));
			}),
		}),
		"backup-job-add": cliCommand({
			summary: "Add a backup schedule",
			options: { ...jobOptions, schedule: { ...jobOptions.schedule, required: true }, storage: { ...jobOptions.storage, required: true }, disabled: { type: "boolean", description: "Add it turned off" } },
			run: guard(async ({ options }, io, need) => {
				const c = need();
				const list = await api.resources(c);
				if (!options.all && options.guests === undefined) throw fail("Say which guests: --guests 100,101 or --all.", "bad_guests");
				const d = jobs.draftOf();
				await applyOptions(c, list, d, options);
				d.enabled = !options.disabled;
				const why = jobs.draftProblem(d);
				if (why) throw fail(why, "bad_job");
				backupStorage(list, d.storage);
				const before = new Set((await jobs.jobs(c)).map((j) => j.id));
				await jobs.addJob(c, jobs.jobForm(d, undefined, pbsOf(list, d.storage)));
				const made = (await jobs.jobs(c)).find((j) => !before.has(j.id));
				io.print(`Added ${made ? `${made.id}: ` : "a schedule: "}${jobs.scheduleWords(d.schedule)}, ${made ? jobs.guestsWords(made, list) : d.which === "all" ? "all guests" : d.vmids.join(", ")} to ${d.storage}${d.enabled ? "" : " (off)"}.`);
			}),
		}),
		"backup-job-set": cliCommand({
			summary: "Change a backup schedule, or turn it on or off",
			positionals: [{ name: "id", description: "The schedule's ID, as backup-jobs lists it (or its start)", required: true }],
			options: { ...jobOptions, enable: { type: "boolean", description: "Turn it on" }, disable: { type: "boolean", description: "Turn it off" } },
			run: guard(async ({ positionals, options }, io, need) => {
				const c = need();
				if (options.enable && options.disable) throw fail("Give --enable or --disable, not both.", "bad_state");
				const [all, list] = await Promise.all([jobs.jobs(c), api.resources(c)]);
				const was = jobNamed(all, String(positionals.id));
				const changes = Object.keys(jobOptions).filter((k) => options[k] !== undefined && options[k] !== false);
				if (!changes.length) {
					if (!options.enable && !options.disable) throw fail("Nothing to change: give --enable, --disable or what's to change.", "nothing");
					await jobs.enableJob(c, was.id, !!options.enable);
					return io.print(`Turned ${was.id} ${options.enable ? "on" : "off"}.`);
				}
				const d = jobs.draftOf(was);
				await applyOptions(c, list, d, options);
				if (options.enable) d.enabled = true;
				if (options.disable) d.enabled = false;
				const why = jobs.draftProblem(d);
				if (why) throw fail(why, "bad_job");
				if (d.storage !== was.storage) backupStorage(list, d.storage);
				await jobs.setJob(c, was.id, jobs.jobForm(d, was, pbsOf(list, d.storage)));
				const now = jobNamed(await jobs.jobs(c), was.id);
				io.print(`Changed ${was.id}.`);
				io.print(jobLine(now, list));
			}),
		}),
		"backup-job-delete": cliCommand({
			summary: "Delete a backup schedule (its backups stay)",
			positionals: [{ name: "id", description: "The schedule's ID, as backup-jobs lists it (or its start)", required: true }],
			run: guard(async ({ positionals }, io, need) => {
				const c = need();
				const j = jobNamed(await jobs.jobs(c), String(positionals.id));
				await jobs.deleteJob(c, j.id);
				io.print(`Deleted ${j.id} (${jobs.scheduleWords(j.schedule)}). Its backups stay.`);
			}),
		}),
		"backup-job-run": cliCommand({
			summary: "Run a backup schedule now, on each node with guests it backs up",
			positionals: [{ name: "id", description: "The schedule's ID, as backup-jobs lists it (or its start)", required: true }],
			options: noWait,
			run: guard(async ({ positionals, options }, io: CommandIO, need) => {
				const c = need();
				const [all, list] = await Promise.all([jobs.jobs(c), api.resources(c)]);
				const j = jobNamed(all, String(positionals.id));
				let started: { node: string; upid: string }[];
				try {
					started = await jobs.runJob(c, j, list);
				} catch (e) {
					if (e instanceof api.PveError && e.status === 0) throw fail(e.message, "nothing_to_run");
					throw e;
				}
				let code = 0;
				for (const s of started) code = Math.max(code, await runTask(c, s.upid, `Backed up ${s.node}'s guests of ${j.id}`, !options["no-wait"], io));
				return code;
			}),
		}),
		"not-backed-up": cliCommand({
			summary: "The guests no backup schedule backs up",
			options: json,
			run: guard(async ({ options }, io, need) => {
				const c = need();
				const [gs, list] = await Promise.all([jobs.notBackedUp(c), api.resources(c)]);
				const rows = gs.map((x) => {
					const g = list.filter(api.isGuest).find((y) => y.vmid === Number(x.vmid));
					return { vmid: Number(x.vmid), name: x.name ?? g?.name ?? null, type: (x.type ?? g?.type) === "lxc" ? "container" : "vm", node: g?.node ?? null };
				}).sort((a, b) => a.vmid - b.vmid);
				if (options.json) return io.print(JSON.stringify(rows));
				if (!rows.length) return io.print("Every guest is in a backup schedule.");
				for (const r of rows) io.print(`${String(r.vmid).padEnd(6)} ${(r.name ?? "").padEnd(22)} ${(r.type === "vm" ? "VM" : "CT").padEnd(3)} ${r.node ?? ""}`.trimEnd());
			}),
		}),
	};
}
