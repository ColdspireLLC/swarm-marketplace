// A node's sensors from Prometheus's node exporter, where it runs on the
// node (Debian's prometheus-node-exporter, on port 9100): the kernel's
// hwmon readings over plain HTTP, read with no shell and no password,
// and nothing in Proxmox's task log, so as often as wanted. Where it
// isn't, temps.ts reads them through the node's shell.
import * as api from "./pve";
import type { Conn } from "./pve";
import type { Sensor } from "./temps";

/** The exporter's port, as Debian's package and Prometheus have it. */
export const EXPORTER_PORT = 9100;

/** A line of Prometheus's text format: its name, its labels, its value. */
type Sample = { name: string; labels: Record<string, string>; value: number };

/** The samples of the metrics wanted, in Prometheus's text format. */
export function parseMetrics(text: string, wanted: Set<string>): Sample[] {
	const out: Sample[] = [];
	for (const raw of text.split("\n")) {
		const line = raw.trim();
		if (!line || line.startsWith("#")) continue;
		const brace = line.indexOf("{");
		const space = line.lastIndexOf(" ");
		const name = brace >= 0 && brace < space ? line.slice(0, brace) : line.slice(0, line.indexOf(" "));
		if (!wanted.has(name)) continue;
		const labels: Record<string, string> = {};
		if (brace >= 0) {
			const body = line.slice(brace + 1, line.lastIndexOf("}"));
			for (const m of body.matchAll(/(\w+)="((?:[^"\\]|\\.)*)"/g)) labels[m[1]!] = m[2]!.replace(/\\(.)/g, (_, ch: string) => (ch === "n" ? "\n" : ch));
		}
		const value = Number(line.slice(line.lastIndexOf("}") + 1).trim().split(/\s+/)[0]);
		if (isFinite(value)) out.push({ name, labels, value });
	}
	return out;
}

/**
 * The node exporter's hwmon temperatures as sensors, as the shell's read
 * gives them: each chip's driver (coretemp, k10temp, nvme), its label, its
 * device (nvme0, a PCI address) and an NVMe drive's model.
 */
export function sensorsOf(text: string): Sensor[] {
	const s = parseMetrics(text, new Set(["node_hwmon_temp_celsius", "node_hwmon_temp_crit_celsius", "node_hwmon_temp_max_celsius", "node_hwmon_chip_names", "node_hwmon_sensor_label", "node_nvme_info"]));
	const driver = new Map(s.filter((x) => x.name === "node_hwmon_chip_names").map((x) => [x.labels.chip!, x.labels.chip_name!]));
	const label = new Map(s.filter((x) => x.name === "node_hwmon_sensor_label").map((x) => [`${x.labels.chip}/${x.labels.sensor}`, x.labels.label!]));
	const limit = new Map<string, number>();
	for (const x of s) if (x.name === "node_hwmon_temp_crit_celsius" || (x.name === "node_hwmon_temp_max_celsius" && !limit.has(`${x.labels.chip}/${x.labels.sensor}`))) if (x.value > 0 && x.value < 200) limit.set(`${x.labels.chip}/${x.labels.sensor}`, x.value);
	const models = new Map(s.filter((x) => x.name === "node_nvme_info").map((x) => [x.labels.device!, (x.labels.model ?? "").trim()]));
	const out: Sensor[] = [];
	for (const x of s.filter((y) => y.name === "node_hwmon_temp_celsius")) {
		const id = x.labels.chip ?? "";
		const key = `${id}/${x.labels.sensor}`;
		if (x.value <= -40 || x.value >= 200) continue;
		// nvme_nvme0; pci0000:00_0000:00:18_3; a memory stick's i2c_0_0051;
		// platform_coretemp_0; thermal_thermal_zone0. Each chip's device its
		// own, as the shell says it, so two alike (a stick each) are told apart.
		const nvme = /nvme_(nvme\d+)$/.exec(id)?.[1];
		const pci = /_([0-9a-f]{4}:[0-9a-f]{2}:[0-9a-f]{2})_(\d)$/.exec(id);
		const i2c = /(?:^|_)(\d+)_(00[0-9a-f]{2})$/.exec(id);
		const zone = /(thermal_zone\d+)$/.exec(id)?.[1];
		const dev = nvme ?? (pci ? `${pci[1]}.${pci[2]}` : i2c ? `${i2c[1]}-${i2c[2]}` : (zone ?? (id || undefined)));
		const chip = driver.get(id) ?? (nvme ? "nvme" : /thermal_zone/.test(id) ? "acpitz" : id);
		const name = nvme ? models.get(nvme) : undefined;
		out.push({ chip, label: label.get(key) ?? (chip === "acpitz" ? chip : x.labels.sensor ?? chip), c: x.value, ...(limit.has(key) ? { crit: limit.get(key) } : {}), ...(dev ? { dev } : {}), ...(name ? { name } : {}) });
	}
	return out;
}

/** A node's address as the cluster has it, else the server's own host. */
export function nodeAddress(c: Conn, node: string, cluster: api.ClusterStatus[]): string {
	const ip = cluster.find((x) => x.type === "node" && x.name === node)?.ip;
	if (ip) return ip.includes(":") ? `[${ip}]` : ip;
	return new URL(api.baseOf(c.url)).hostname;
}

/** A node's sensors from its exporter, or undefined where none answers within 3 s. */
export async function exporterSensors(addr: string): Promise<Sensor[] | undefined> {
	const ctl = new AbortController();
	const late = setTimeout(() => ctl.abort(), 3000);
	try {
		const r = await fetch(`http://${addr}:${EXPORTER_PORT}/metrics`, { signal: ctl.signal });
		if (!r.ok) return undefined;
		const text = await r.text();
		return text.includes("node_hwmon_temp_celsius") ? sensorsOf(text) : undefined;
	} catch {
		return undefined;
	} finally {
		clearTimeout(late);
	}
}
