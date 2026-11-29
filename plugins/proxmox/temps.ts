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

/** A sensor: its chip (k10temp, coretemp, nvme, acpitz…), its label, its reading and where it's critical, in °C. */
export interface Sensor {
	chip: string;
	label: string;
	c: number;
	crit?: number;
}

/**
 * Prints each sensor as chip|label|millidegrees|crit|max, between lines
 * @@T and @@E, and ends the shell. Typed into it, its own echo has the
 * markers only inside quotes, so a line that's one of them alone is the
 * output's.
 */
export const SENSOR_SCRIPT =
	"printf '\\n@@T\\n'; for d in /sys/class/hwmon/hwmon*; do n=$(cat $d/name 2>/dev/null); for f in $d/temp*_input; do [ -r \"$f\" ] || continue; b=${f%_input}; echo \"$n|$(cat ${b}_label 2>/dev/null)|$(cat $f 2>/dev/null)|$(cat ${b}_crit 2>/dev/null)|$(cat ${b}_max 2>/dev/null)\"; done; done; printf '@@E\\n'; exit\r";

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
		const [chip = "", label = "", milli = "", crit = "", max = ""] = l.split("|");
		const c = Number(milli) / 1000;
		if (!milli || !isFinite(c) || c <= -40 || c >= 200) continue;
		const limit = Number(crit || max) / 1000;
		out2.push({ chip, label: label || chip, c, ...(isFinite(limit) && limit > 0 && limit < 200 ? { crit: limit } : {}) });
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
		{ k10temp: "CPU", coretemp: "CPU", zenpower: "CPU", cpu_thermal: "CPU", nvme: "NVMe drive", acpitz: "Board (ACPI)", pch_cannonlake: "Chipset", pch_skylake: "Chipset", iwlwifi_1: "Wi-Fi", amdgpu: "GPU", drivetemp: "Drive", nct6775: "Board", it8728: "Board", "mlx5": "Network card" } as Record<string, string>
	)[chip] ?? (/^pch_/.test(chip) ? "Chipset" : /^nct|^it87/.test(chip) ? "Board" : chip);
}
