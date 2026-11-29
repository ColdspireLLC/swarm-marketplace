// Temperatures. Proxmox's API has none of a node's sensors, so they're
// read where the kernel keeps them (/sys/class/hwmon: the CPU's, the
// board's, an NVMe drive's), through the node's shell as its Shell tab
// opens it (termproxy): a few lines between markers, and the shell
// closed. Proxmox logs each as a Shell task, so it's read as a node's page
// opens and as asked, not on a timer. A disk's temperature is in its
// SMART, which the API has.
import * as api from "./pve";
import type { Conn } from "./pve";
import { bridge, type Sock } from "./consoleproto";
import { exporterSensors, nodeAddress } from "./exporter";

/**
 * A sensor: its chip (k10temp, coretemp, nvme, acpitz…), its label, its
 * reading and where it's critical, in °C; the device it's of (nvme0, a
 * PCI address) and what that is (a drive's model, a card's name), where
 * the kernel says.
 */
export interface Sensor {
	chip: string;
	label: string;
	c: number;
	crit?: number;
	dev?: string;
	name?: string;
}

/**
 * Prints each sensor as chip|label|millidegrees|crit|max|device|name,
 * between lines @@T and @@E, and ends the shell: the device the sensor's
 * of, and its name, a drive's model or, for a card, what lspci calls it. Typed into it, its own echo has the
 * markers only inside quotes, so a line that's one of them alone is the
 * output's.
 */
export const SENSOR_SCRIPT =
	"printf '\\n@@T\\n'; for d in /sys/class/hwmon/hwmon*; do n=$(cat $d/name 2>/dev/null); v=$(basename \"$(readlink -f $d/device 2>/dev/null)\"); m=$(cat $d/device/model 2>/dev/null || { case $v in *:*:*.*) lspci -s $v 2>/dev/null | cut -d: -f3-;; esac; }); for f in $d/temp*_input; do [ -r \"$f\" ] || continue; b=${f%_input}; echo \"$n|$(cat ${b}_label 2>/dev/null)|$(cat $f 2>/dev/null)|$(cat ${b}_crit 2>/dev/null)|$(cat ${b}_max 2>/dev/null)|$v|$m\"; done; done; printf '@@E\\n'; exit\r";

/** A terminal's escapes: colours, the cursor, a title. */
// eslint-disable-next-line no-control-regex
const ESC = /\x1b\[[0-9;?]*[A-Za-z]|\x1b\][^\x07]*\x07|\x1b[()][A-Za-z0-9]/g;

/** The sensors in what the script printed, terminal escapes and all. */
export function parseSensors(out: string): Sensor[] {
	const lines = out.replace(ESC, "").replace(/\r/g, "").split("\n").map((l) => l.trim());
	const from = lines.indexOf("@@T");
	const to = lines.indexOf("@@E", from + 1);
	if (from < 0 || to < 0) throw new Error("the node's shell didn't print its sensors");
	const out2: Sensor[] = [];
	for (const l of lines.slice(from + 1, to)) {
		const [chip = "", label = "", milli = "", crit = "", max = "", dev = "", name = ""] = l.split("|");
		const c = Number(milli) / 1000;
		if (!milli || !isFinite(c) || c <= -40 || c >= 200) continue;
		const limit = Number(crit || max) / 1000;
		out2.push({ chip, label: label || chip, c, ...(isFinite(limit) && limit > 0 && limit < 200 ? { crit: limit } : {}), ...(dev.trim() && dev.trim() !== "." ? { dev: dev.trim() } : {}), ...(name.trim() ? { name: name.trim().replace(/\s*\(rev [0-9a-f]+\)$/i, "").replace(/\s+/g, " ") } : {}) });
	}
	return out2;
}

/** Why there are no sensors where the shell asks to log in. */
export const LOGIN = "Proxmox's shell asks to log in, as it does for an API token: sensors show when Swarm signs in to it as root@pam with its password.";

/** Reads a node's sensors through its shell; within 15 s, or why not. */
export async function nodeSensors(c: Conn, node: string): Promise<Sensor[]> {
	const base = `/nodes/${encodeURIComponent(node)}`;
	const proxy = await api.req<{ port: number | string; ticket: string; user: string }>(c, "POST", `${base}/termproxy`, {});
	const url = `${api.baseOf(c.url).replace(/^http/, "ws")}/api2/json${base}/vncwebsocket?port=${proxy.port}&vncticket=${encodeURIComponent(proxy.ticket)}`;
	const ws = new WebSocket(url, { protocols: ["binary"], headers: api.authHeaders(c), ...(c.certificate ? { certificate: c.certificate } : {}) });
	ws.binaryType = "arraybuffer";
	const sock: Sock = { send: (d) => ws.send(d), close: () => ws.close(), onopen: null, onmessage: null, onclose: null };
	ws.onopen = () => sock.onopen?.();
	ws.onmessage = (m) => sock.onmessage?.(m.data as ArrayBuffer | string);
	ws.onclose = (e) => sock.onclose?.(e.reason);
	let out = "";
	return await new Promise<Sensor[]>((ok, fail) => {
		let done = false;
		const end = (why?: string) => {
			if (done) return;
			done = true;
			clearTimeout(late);
			ws.close();
			if (why) return fail(new api.PveError(why, 0));
			try {
				ok(parseSensors(out));
			} catch (e) {
				fail(e);
			}
		};
		const late = setTimeout(() => end(typed ? "The node's shell didn't answer" : "The node's shell didn't show its prompt"), 15_000);
		// Typed only at a shell's prompt (root's "# "): with an API token,
		// Proxmox's shell asks to log in first, and nothing's typed there.
		let typed = false;
		const b = bridge(
			sock,
			() => ({
				write: (d: string) => {
					out += d;
					const plain = out.replace(ESC, "");
					if (!typed) {
						if (/login:\s*$/.test(plain)) return end(LOGIN);
						if (/[#$]\s*$/.test(plain)) {
							typed = true;
							out = "";
							b.onInput(SENSOR_SCRIPT);
						}
						return;
					}
					if (/(^|\n)@@E\r?\n/.test(plain)) end();
				},
				close: () => end(out.includes("@@E") ? undefined : "The node's shell closed"),
			}),
			proxy.user,
			proxy.ticket,
			(why) => {
				if (why) return end(`The node's shell didn't open: ${why}`);
				// Wide, so no line wraps.
				b.onResize(400, 50);
			},
		);
	});
}

/** A disk's temperature in its SMART: an ATA disk's attribute 194 (or 190), an NVMe drive's "Temperature:" line. */
export function diskTemp(s: api.Smart | undefined): number | undefined {
	if (!s) return undefined;
	for (const id of ["194", "190"]) {
		const a = s.attributes?.find((x) => String(x.id) === id);
		const v = a?.raw ? Number(/^\s*(\d+)/.exec(a.raw)?.[1]) : NaN;
		if (isFinite(v) && v > 0 && v < 120) return v;
	}
	const m = /^Temperature:\s+(\d+)\s+Celsius/m.exec(s.text ?? "");
	return m ? Number(m[1]) : undefined;
}

/** How hot a reading is: past its critical mark, or near it (or 85 °C, 70 °C where it has none). */
export function tempTone(c: number, crit?: number): "red" | "amber" | undefined {
	if (crit ? c >= crit : c >= 85) return "red";
	if (crit ? c >= crit - 10 : c >= 70) return "amber";
	return undefined;
}

/** A chip as a person names it. */
export function chipName(chip: string): string {
	return (
		{ k10temp: "CPU", coretemp: "CPU", zenpower: "CPU", cpu_thermal: "CPU", nvme: "NVMe drive", acpitz: "Board", iwlwifi_1: "Wi-Fi", amdgpu: "GPU", nouveau: "GPU", radeon: "GPU", drivetemp: "Drive", mlx5: "Network card", spd5118: "Memory", jc42: "Memory" } as Record<string, string>
	)[chip] ?? (/^pch_/.test(chip) ? "Chipset" : /^nct|^it87|^f71|^w83/.test(chip) ? "Board" : /^bnxt|^ixgbe|^i40e|^ice|^mlx|^r81\d\d|^igc|^igb|^e1000/.test(chip) ? "Network card" : /^iwlwifi|^mt7\d|^ath\d|^rtw/.test(chip) ? "Wi-Fi" : chip);
}

/** A CPU sensor's label, as a person reads it: AMD's Tctl, Tdie and Tccd, Intel's package and cores. */
function cpuLabel(l: string): string {
	return l === "Tctl" ? "Control" : l === "Tdie" ? "Die" : /^Tccd(\d+)$/.test(l) ? `Die ${l.slice(4)}` : /^Package id \d+$/.test(l) ? "Package" : l;
}

/** A temperature as the page lists it: what it is, where, how hot, and where it's critical. */
export interface TempRow {
	key: string;
	/** What it is: the CPU's model, a drive's, a card's name. */
	title: string;
	/** What sensor, and where: "Control", "NVMe · nvme0n1", "Board". */
	sub: string;
	c: number;
	crit?: number;
}

/**
 * A node's temperatures, named for what they are: the CPU's by its model
 * (its control or package reading, each die, and the hottest of many
 * cores), each drive once by its model (an NVMe drive's sensor in place
 * of its SMART), cards by their names, the board's; then the disks the
 * sensors didn't cover, from their SMART.
 */
export function tempRows(sensors: Sensor[], disks: { devpath: string; model?: string; type?: string; c?: number }[], cpuModel?: string): TempRow[] {
	const rows: TempRow[] = [];
	const cpu = cpuModel?.replace(/\s+\d+-Core Processor$/i, "").replace(/\(R\)|\(TM\)|CPU @ .*$/g, "").replace(/\s+/g, " ").trim();
	// The CPU's: its control or package reading and each die, and of many cores the hottest.
	const cpus = sensors.filter((s) => chipName(s.chip) === "CPU");
	const cores = cpus.filter((s) => /^Core \d+$/.test(s.label));
	for (const s of cpus.filter((x) => !cores.includes(x))) rows.push({ key: `cpu-${s.label}`, title: cpu || "CPU", sub: cpuLabel(s.label), c: s.c, crit: s.crit });
	if (cores.length) {
		const hot = cores.reduce((a, b) => (b.c > a.c ? b : a));
		rows.push({ key: "cpu-cores", title: cpu || "CPU", sub: cores.length > 1 ? `Hottest of ${cores.length} cores` : hot.label, c: hot.c, crit: hot.crit });
	}
	// Each NVMe drive once: its composite reading, by its model.
	const seen = new Set<string>();
	for (const s of sensors.filter((x) => x.chip === "nvme")) {
		const dev = s.dev ?? "";
		if (seen.has(dev) || (s.label !== "Composite" && sensors.some((x) => x.chip === "nvme" && x.dev === dev && x.label === "Composite"))) continue;
		seen.add(dev);
		const disk = disks.find((d) => dev && d.devpath.startsWith(`/dev/${dev}n`));
		rows.push({ key: `nvme-${dev}`, title: s.name || disk?.model || "NVMe drive", sub: `NVMe · ${disk ? disk.devpath.replace(/^\/dev\//, "") : dev || s.label}`, c: s.c, crit: s.crit });
	}
	// The rest: cards by name, the board, a drive's own sensor.
	for (const s of sensors.filter((x) => chipName(x.chip) !== "CPU" && x.chip !== "nvme")) {
		const kind = chipName(s.chip);
		const label = s.label && s.label !== s.chip && !/^temp\d+$/.test(s.label) ? s.label : "";
		const source = s.chip === "acpitz" ? "ACPI thermal zone" : s.chip === "spd5118" ? "DDR5" : s.chip;
		const sub = [s.name ? kind : "", label].filter(Boolean).join(" · ") || source;
		// Several of a kind alike (a memory stick each, a thermal zone each): told apart by where each is.
		const twin = sensors.some((x) => x !== s && x.chip === s.chip && x.label === s.label && x.name === s.name);
		rows.push({ key: `${s.chip}-${s.dev ?? ""}-${s.label}`, title: s.name || kind, sub: twin && s.dev ? `${sub} · ${s.dev}` : sub, c: s.c, crit: s.crit });
	}
	// Disks the sensors didn't cover, from their SMART.
	for (const d of disks) {
		if (d.c === undefined || [...seen].some((dev) => dev && d.devpath.startsWith(`/dev/${dev}n`))) continue;
		const kind = d.type === "nvme" || d.devpath.startsWith("/dev/nvme") ? "NVMe" : d.type === "ssd" ? "SSD" : d.type === "hdd" ? "HDD" : "";
		rows.push({ key: `disk-${d.devpath}`, title: d.model || d.devpath, sub: [kind, d.devpath.replace(/^\/dev\//, "")].filter(Boolean).join(" · "), c: d.c });
	}
	// Each row's key its own, whatever a node says of its sensors: two alike would fail the page.
	const keys = new Map<string, number>();
	for (const r of rows) {
		const n = keys.get(r.key) ?? 0;
		keys.set(r.key, n + 1);
		if (n) r.key = `${r.key}#${n}`;
	}
	return rows;
}

/** A drive's temperature, from its SMART: which, what it is, and how hot. */
export interface DriveTemp {
	devpath: string;
	model?: string;
	type?: string;
	c?: number;
}

/** A node's drives' temperatures, from their SMART, read at once. */
export async function driveTemps(c: Conn, node: string): Promise<DriveTemp[]> {
	const ds = await api.disks(c, node);
	return Promise.all(ds.map(async (d) => ({ devpath: d.devpath, model: d.model, type: d.type, c: diskTemp(await api.smart(c, node, d.devpath).catch(() => undefined)) })));
}

/** Where a drive runs hot, by its kind: an NVMe drive throttles near 70 °C; an SSD past 65 and a hard drive past 55 wear faster. */
export function hotMark(d: { devpath: string; type?: string }): number {
	return d.type === "nvme" || d.devpath.startsWith("/dev/nvme") ? 70 : d.type === "ssd" ? 65 : 55;
}

/** A drive as a person names it: its model, and its device. */
export const driveName = (d: { devpath: string; model?: string }) => (d.model ? `${d.model} (${d.devpath.replace(/^\/dev\//, "")})` : d.devpath);

/** Where a node's sensors came from: its node exporter, or its shell. */
export type SensorSource = "exporter" | "shell";

/** A node's sensors: from its node exporter where one answers, else through its shell. */
export async function readSensors(c: Conn, node: string, cluster: api.ClusterStatus[]): Promise<{ sensors: Sensor[]; source: SensorSource }> {
	const fromExporter = await exporterSensors(nodeAddress(c, node, cluster));
	if (fromExporter) return { sensors: fromExporter, source: "exporter" };
	return { sensors: await nodeSensors(c, node), source: "shell" };
}

/** A sample of a node's temperatures: when, and each reading's, by what it is (tempRows' title and sub). */
export type TempSample = [t: number, readings: Record<string, number>];

/** The history kept: a day of samples a node, by server and node. */
export const HISTORY_SPAN = 24 * 3600_000;

/** A sample's readings, a line each of the graph: the CPU's hottest, each drive's, the memory's hottest, and each other kind's (a network card, the board), by what it is. */
export function sampleOf(rows: TempRow[]): Record<string, number> {
	const out: Record<string, number> = {};
	for (const r of rows) {
		const name = r.key.startsWith("cpu-") ? "CPU" : r.key.startsWith("nvme-") || r.key.startsWith("disk-") ? r.sub.replace(/^(NVMe|SSD|HDD) · /, "") : r.title;
		if (name) out[name] = Math.max(out[name] ?? -Infinity, Math.round(r.c * 10) / 10);
	}
	return out;
}

/** The lines a graph has room for, of a history's names: the CPU, the drives, the memory, then the hottest of the rest. */
export function graphNames(history: TempSample[], room = 5): string[] {
	const last = history.at(-1)?.[1] ?? {};
	const rank = (n: string) => (n === "CPU" ? 0 : /^(nvme\d+|sd[a-z]+|hd[a-z]+|vd[a-z]+)/.test(n) ? 1 : n === "Memory" ? 2 : 3);
	const names = [...new Set(history.flatMap(([, r]) => Object.keys(r)))];
	return names.sort((a, b) => rank(a) - rank(b) || (rank(a) === 3 ? (last[b] ?? 0) - (last[a] ?? 0) : a.localeCompare(b))).slice(0, room);
}

/** The readings near where they're critical (10 °C short of it, or past), to say above a graph that has no room for them all. */
export function nearCritical(rows: TempRow[]): TempRow[] {
	return rows.filter((r) => r.crit !== undefined && r.c >= r.crit - 10);
}

/** A node's history with a sample added, and what's older than a day gone. */
export function withSample(history: TempSample[] | undefined, sample: TempSample): TempSample[] {
	return [...(history ?? []).filter(([t]) => t > sample[0] - HISTORY_SPAN && t < sample[0]), sample];
}
