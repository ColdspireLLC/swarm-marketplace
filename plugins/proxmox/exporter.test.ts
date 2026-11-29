// A node exporter's metrics, as Prometheus's text format has them.
import { expect, test } from "swarm/testing";
import { sensorsOf } from "./exporter";
import { graphNames, nearCritical, sampleOf, tempRows } from "./temps";

const METRICS = `# HELP node_hwmon_chip_names Annotation metric for human-readable chip names
# TYPE node_hwmon_chip_names gauge
node_hwmon_chip_names{chip="nvme_nvme0",chip_name="nvme"} 1
node_hwmon_chip_names{chip="pci0000:00_0000:00:18_3",chip_name="k10temp"} 1
node_hwmon_chip_names{chip="thermal_thermal_zone0",chip_name="acpitz"} 1
node_hwmon_chip_names{chip="i2c_0_0_0050",chip_name="spd5118"} 1
node_hwmon_chip_names{chip="i2c_0_0_0051",chip_name="spd5118"} 1
# HELP node_hwmon_sensor_label Label for given chip and sensor
# TYPE node_hwmon_sensor_label gauge
node_hwmon_sensor_label{chip="nvme_nvme0",label="Composite",sensor="temp1"} 1
node_hwmon_sensor_label{chip="nvme_nvme0",label="Sensor 1",sensor="temp2"} 1
node_hwmon_sensor_label{chip="pci0000:00_0000:00:18_3",label="Tctl",sensor="temp1"} 1
node_hwmon_sensor_label{chip="pci0000:00_0000:00:18_3",label="Tccd1",sensor="temp3"} 1
# HELP node_hwmon_temp_celsius Hardware monitor for temperature (input)
# TYPE node_hwmon_temp_celsius gauge
node_hwmon_temp_celsius{chip="nvme_nvme0",sensor="temp1"} 54.85
node_hwmon_temp_celsius{chip="nvme_nvme0",sensor="temp2"} 60.85
node_hwmon_temp_celsius{chip="pci0000:00_0000:00:18_3",sensor="temp1"} 61.25
node_hwmon_temp_celsius{chip="pci0000:00_0000:00:18_3",sensor="temp3"} 52
node_hwmon_temp_celsius{chip="thermal_thermal_zone0",sensor="temp1"} 27.8
node_hwmon_temp_celsius{chip="i2c_0_0_0050",sensor="temp1"} 41.5
node_hwmon_temp_celsius{chip="i2c_0_0_0051",sensor="temp1"} 43
# HELP node_hwmon_temp_crit_celsius Hardware monitor for temperature (crit)
# TYPE node_hwmon_temp_crit_celsius gauge
node_hwmon_temp_crit_celsius{chip="nvme_nvme0",sensor="temp1"} 84.85
# HELP node_nvme_info Non-numeric data from /sys/class/nvme/<device>
# TYPE node_nvme_info gauge
node_nvme_info{device="nvme0",firmware_revision="2B2QKXG7",model="Samsung SSD 9100 PRO 2TB",serial="S7BSNX0X123",state="live"} 1
node_cpu_seconds_total{cpu="0",mode="idle"} 1.23e+06
`;

test("a node exporter's sensors, named as the shell's are", () => {
	const sensors = sensorsOf(METRICS);
	expect(sensors).toEqual([
		{ chip: "nvme", label: "Composite", c: 54.85, crit: 84.85, dev: "nvme0", name: "Samsung SSD 9100 PRO 2TB" },
		{ chip: "nvme", label: "Sensor 1", c: 60.85, dev: "nvme0", name: "Samsung SSD 9100 PRO 2TB" },
		{ chip: "k10temp", label: "Tctl", c: 61.25, dev: "0000:00:18.3" },
		{ chip: "k10temp", label: "Tccd1", c: 52, dev: "0000:00:18.3" },
		{ chip: "acpitz", label: "acpitz", c: 27.8, dev: "thermal_zone0" },
		{ chip: "spd5118", label: "temp1", c: 41.5, dev: "0-0050" },
		{ chip: "spd5118", label: "temp1", c: 43, dev: "0-0051" },
	]);
	expect(tempRows(sensors, [{ devpath: "/dev/nvme0n1", model: "Samsung SSD 9100 PRO 2TB", type: "nvme", c: 54 }], "AMD Ryzen 9 5950X 16-Core Processor").map((r) => [r.title, r.sub, r.c])).toEqual([
		["AMD Ryzen 9 5950X", "Control", 61.25],
		["AMD Ryzen 9 5950X", "Die 1", 52],
		["Samsung SSD 9100 PRO 2TB", "NVMe · nvme0n1", 54.85],
		["Board", "ACPI thermal zone", 27.8],
		["Memory", "DDR5 · 0-0050", 41.5],
		["Memory", "DDR5 · 0-0051", 43],
	]);
	// The graph's lines: a kind each, the memory's hottest; the CPU, the drives and the memory first.
	const rows = tempRows(sensors, [{ devpath: "/dev/nvme0n1", model: "Samsung SSD 9100 PRO 2TB", type: "nvme", c: 54 }], "AMD Ryzen 9 5950X 16-Core Processor");
	const sample = sampleOf(rows);
	expect(sample).toEqual({ CPU: 61.3, nvme0n1: 54.9, Board: 27.8, Memory: 43 });
	expect(graphNames([[0, sample]])).toEqual(["CPU", "nvme0n1", "Memory", "Board"]);
	expect(graphNames([[0, { ...sample, "Network card": 70, "Wi-Fi": 50, GPU: 60 }]])).toEqual(["CPU", "nvme0n1", "Memory", "Network card", "GPU"]);
	// What's near critical is said above the graph: 10 °C short of it, or past.
	expect(nearCritical([...rows, { key: "nic", title: "Network card", sub: "r8169", c: 115, crit: 120 }]).map((r) => r.key)).toEqual(["nic"]);
});

test("each row its own key, two sensors alike or not; a card's chip named for what it is", () => {
	const rows = tempRows([{ chip: "mystery", label: "temp1", c: 40 }, { chip: "mystery", label: "temp1", c: 41 }, { chip: "r8169_0_300:00", label: "temp1", c: 72 }, { chip: "mt7921_phy0", label: "temp1", c: 52 }], [], undefined);
	expect(new Set(rows.map((r) => r.key)).size).toBe(rows.length);
	expect(rows.slice(2).map((r) => r.title)).toEqual(["Network card", "Wi-Fi"]);
});
