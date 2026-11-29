// Temperatures as Proxmox's shell and SMART give them.
import { expect, test } from "swarm/testing";
import { diskTemp, parseSensors, SENSOR_SCRIPT } from "./temps";

test("a node's sensors, from its shell's output: its echo, colours and all", () => {
	const out = [
		"\x1b]0;root@pve: ~\x07root@pve:~# " + SENSOR_SCRIPT.replace("\r", "") + "\r",
		"\r",
		"@@T\r",
		"k10temp|Tctl|48250||\r",
		"k10temp|Tccd1|41000||\r",
		"nvme|Composite|53850|84850|81850\r",
		"acpitz||27800|||\r",
		"bogus|x||||\r",
		"@@E\r",
		"logout\r",
	].join("\n");
	expect(parseSensors(out)).toEqual([
		{ chip: "k10temp", label: "Tctl", c: 48.25 },
		{ chip: "k10temp", label: "Tccd1", c: 41 },
		{ chip: "nvme", label: "Composite", c: 53.85, crit: 84.85 },
		{ chip: "acpitz", label: "acpitz", c: 27.8 },
	]);
	// The script's echo alone isn't its output.
	expect(() => parseSensors("root@pve:~# " + SENSOR_SCRIPT)).toThrow();
});

test("a disk's temperature, from an ATA disk's attributes or an NVMe drive's text", () => {
	expect(diskTemp({ attributes: [{ id: 9, name: "Power_On_Hours", raw: "44123" }, { id: 194, name: "Temperature_Celsius", raw: "38 (Min/Max 20/51)" }] })).toBe(38);
	expect(diskTemp({ attributes: [{ id: "190", name: "Airflow_Temperature_Cel", raw: "35" }] })).toBe(35);
	expect(diskTemp({ type: "text", text: "SMART/Health Information (NVMe Log 0x02)\nCritical Warning:                   0x00\nTemperature:                        53 Celsius\nAvailable Spare:                    100%" })).toBe(53);
	expect(diskTemp({ attributes: [{ id: 5, name: "Reallocated_Sector_Ct", raw: "0" }] })).toBe(undefined);
});
