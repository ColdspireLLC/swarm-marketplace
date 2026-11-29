// Temperatures as Proxmox's shell and SMART give them.
import { expect, test } from "swarm/testing";
import { diskTemp, parseSensors, SENSOR_SCRIPT, tempRows } from "./temps";

test("a node's sensors, from its shell's output: its echo, colours and all", () => {
	const out = [
		"\x1b]0;root@pve: ~\x07root@pve:~# " + SENSOR_SCRIPT.replace("\r", "") + "\r",
		"\r",
		"@@T\r",
		"k10temp|Tctl|48250|||0000:00:18.3|\r",
		"k10temp|Tccd1|41000|||0000:00:18.3|\r",
		"nvme|Composite|53850|84850|81850|nvme0|Samsung SSD 9100 PRO 2TB          \r",
		"acpitz||27800|||LNXTHERM:00|\r",
		"amdgpu|edge|45000|100000||0000:03:00.0| Advanced Micro Devices, Inc. [AMD/ATI] Navi 31 [Radeon RX 7900 XT/7900 XTX] (rev c8)\r",
		"bogus|x||||\r",
		"@@E\r",
		"logout\r",
	].join("\n");
	expect(parseSensors(out)).toEqual([
		{ chip: "k10temp", label: "Tctl", c: 48.25, dev: "0000:00:18.3" },
		{ chip: "k10temp", label: "Tccd1", c: 41, dev: "0000:00:18.3" },
		{ chip: "nvme", label: "Composite", c: 53.85, crit: 84.85, dev: "nvme0", name: "Samsung SSD 9100 PRO 2TB" },
		{ chip: "acpitz", label: "acpitz", c: 27.8, dev: "LNXTHERM:00" },
		{ chip: "amdgpu", label: "edge", c: 45, crit: 100, dev: "0000:03:00.0", name: "Advanced Micro Devices, Inc. [AMD/ATI] Navi 31 [Radeon RX 7900 XT/7900 XTX]" },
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

test("temperatures named for what they are: the CPU's model, each drive once by its model, a card's name", () => {
	const sensors = [
		{ chip: "k10temp", label: "Tctl", c: 61.25 },
		{ chip: "k10temp", label: "Tccd1", c: 52 },
		{ chip: "nvme", label: "Composite", c: 54.85, crit: 84.85, dev: "nvme0", name: "Samsung SSD 9100 PRO 2TB" },
		{ chip: "nvme", label: "Sensor 1", c: 60.85, dev: "nvme0", name: "Samsung SSD 9100 PRO 2TB" },
		{ chip: "acpitz", label: "acpitz", c: 27.8 },
		{ chip: "amdgpu", label: "edge", c: 45, crit: 100, dev: "0000:03:00.0", name: "Navi 31 [Radeon RX 7900 XT]" },
	];
	const disks = [
		{ devpath: "/dev/nvme0n1", model: "Samsung SSD 9100 PRO 2TB", c: 54 },
		{ devpath: "/dev/sda", model: "WDC WD40EFRX", type: "hdd", c: 38 },
	];
	expect(tempRows(sensors, disks, "AMD Ryzen 9 5950X 16-Core Processor").map((r) => [r.title, r.sub, r.c])).toEqual([
		["AMD Ryzen 9 5950X", "Control", 61.25],
		["AMD Ryzen 9 5950X", "Die 1", 52],
		["Samsung SSD 9100 PRO 2TB", "NVMe · nvme0n1", 54.85],
		["Board", "ACPI thermal zone", 27.8],
		["Navi 31 [Radeon RX 7900 XT]", "GPU · edge", 45],
		["WDC WD40EFRX", "HDD · sda", 38],
	]);
	// An Intel CPU's many cores: its package, and the hottest.
	const intel = [{ chip: "coretemp", label: "Package id 0", c: 50 }, ...[41, 47, 44].map((c, i) => ({ chip: "coretemp", label: `Core ${i}`, c }))];
	expect(tempRows(intel, [], "Intel(R) Xeon(R) E-2236 CPU @ 3.40GHz").map((r) => [r.title, r.sub, r.c])).toEqual([
		["Intel Xeon E-2236", "Package", 50],
		["Intel Xeon E-2236", "Hottest of 3 cores", 47],
	]);
});
