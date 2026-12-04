import { expect, test, type Request, type T } from "swarm/test";

const TOKEN_ID = "root@pam!swarm";
const SECRET = "11111111-2222-3333-4444-555555555555";

const now = Math.floor(Date.now() / 1000);
const GiB = 1024 ** 3;

const RESOURCES = [
	{ id: "node/pve1", type: "node", node: "pve1", status: "online", cpu: 0.18, maxcpu: 16, mem: 22 * GiB, maxmem: 64 * GiB, disk: 40 * GiB, maxdisk: 100 * GiB, uptime: 864000 },
	{ id: "node/pve2", type: "node", node: "pve2", status: "offline" },
	{ id: "qemu/100", type: "qemu", node: "pve1", vmid: 100, name: "web", status: "running", cpu: 0.42, maxcpu: 4, mem: 3 * GiB, maxmem: 8 * GiB, disk: 0, maxdisk: 32 * GiB, uptime: 7200, tags: "prod;web", netin: 1e9, netout: 2e9 },
	{ id: "lxc/101", type: "lxc", node: "pve1", vmid: 101, name: "db", status: "running", cpu: 0.05, maxcpu: 2, mem: 1 * GiB, maxmem: 2 * GiB, disk: 3 * GiB, maxdisk: 8 * GiB, uptime: 3600 },
	{ id: "qemu/102", type: "qemu", node: "pve1", vmid: 102, name: "windows", status: "stopped", maxcpu: 4, maxmem: 8 * GiB, maxdisk: 64 * GiB },
	{ id: "qemu/103", type: "qemu", node: "pve1", vmid: 103, name: "web-staging", status: "stopped", maxcpu: 2, maxmem: 4 * GiB, maxdisk: 32 * GiB },
	{ id: "qemu/9000", type: "qemu", node: "pve1", vmid: 9000, name: "debian-template", status: "stopped", template: 1 },
	{ id: "storage/pve1/local", type: "storage", node: "pve1", storage: "local", status: "available", plugintype: "dir", content: "iso,vztmpl,backup", disk: 40 * GiB, maxdisk: 100 * GiB },
	{ id: "storage/pve1/local-lvm", type: "storage", node: "pve1", storage: "local-lvm", status: "available", plugintype: "lvmthin", content: "images,rootdir", disk: 95 * GiB, maxdisk: 100 * GiB },
];

const upid = (type: string, id: string, n: number) => `UPID:pve1:0000${n}:00ABCDEF:${(now - n * 60).toString(16).toUpperCase()}:${type}:${id}:root@pam:`;

const TASKS = [
	{ upid: upid("vzdump", "101", 3), node: "pve1", type: "vzdump", id: "101", user: "root@pam", starttime: now - 3 * 3600, endtime: now - 3 * 3600 + 95, status: "OK" },
	{ upid: upid("qmstart", "102", 2), node: "pve1", type: "qmstart", id: "102", user: "root@pam", starttime: now - 2 * 3600, endtime: now - 2 * 3600 + 3, status: "TASK ERROR: start failed: QEMU exited with code 1" },
];

const rrd = (n: number) =>
	Array.from({ length: n }, (_, i) => ({ time: now - (n - i) * 60, cpu: 0.2 + 0.2 * Math.sin(i / 6), maxcpu: 4, mem: (2.5 + Math.sin(i / 9) * 0.5) * GiB, maxmem: 8 * GiB, memused: 22 * GiB, memtotal: 64 * GiB, netin: 2e5 + 1e5 * Math.cos(i / 5), netout: 1e5, diskread: 0, diskwrite: 4e4 }));

// proxmox stands in for a Proxmox VE: its token, its cluster, and the
// tasks its actions start, which end as soon as they're asked about.
// The password sign-in's: a user with a second factor, the code it takes, and the ticket it gives.
const USER = "admin@pve";
const PASSWORD = "hunter2";
const CODE = "123456";
const TICKET = "PVE:admin@pve:6747AB12::signed";

async function proxmox(t: T, cluster = "homelab") {
	// Its own copy of the tasks: a test adds to them.
	const clusterTasks = TASKS.map((x) => ({ ...x }));
	const snaps: { name: string; description?: string; snaptime?: number; vmstate?: number; parent?: string; running?: number }[] = [
		{ name: "before-upgrade", description: "Before apt full-upgrade", snaptime: now - 86400 * 3 },
		{ name: "current", description: "You are here!", running: 1 },
	];
	const tasks = new Map<string, string>();
	// Its own copy: a clone adds a guest.
	const resources = RESOURCES.map((r) => ({ ...r }));
	const firewalls: Record<string, { enable: number; rules: { type: string; action: string; enable: number; proto?: string; dport?: string; source?: string; comment?: string }[] }> = {};
	const ha: { sid: string; state: string }[] = [];
	// The disks' temperature, as SMART reads it: a test warms them.
	const heat = { c: 41 };
	const BACKUPS: Record<string, { volid: string; vmid: number; ctime: number; size: number; notes?: string; protected?: number; verification?: { state: string } }[]> = {
		local: [
			{ volid: "local:backup/vzdump-qemu-100-2026_11_24-03_00_02.vma.zst", vmid: 100, ctime: now - 86400, size: 3.1 * GiB, notes: "web" },
			{ volid: "local:backup/vzdump-lxc-101-2026_11_01-03_00_02.tar.zst", vmid: 101, ctime: now - 24 * 86400, size: 0.6 * GiB, protected: 1 },
		],
		pbs: [{ volid: "pbs:backup/vm/100/2026-11-25T03:00:00Z", vmid: 100, ctime: now - 3600, size: 3.2 * GiB, verification: { state: "ok" } }],
	};
	let n = 10;
	// web-staging's configuration, as a template's clone has it: a 20G disk, a cloud-init drive, a key of the user's.
	const staging: Record<string, string | number> = { name: "web-staging", cores: 2, memory: 4096, boot: "order=scsi0;ide2;net0", scsi0: "local-lvm:vm-103-disk-0,size=20G", scsi1: "local-lvm:vm-103-disk-1,size=100G", ide2: "local-lvm:vm-103-cloudinit,media=cdrom", net0: "virtio=BC:24:11:12:34:56,bridge=vmbr0", agent: "1", sshkeys: encodeURIComponent("ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIUserKey user@laptop\n") };
	// The cluster's PCI mappings: a test makes one.
	const pciMaps: { id: string; map: string[]; description?: string }[] = [];
	// What the guest agent was asked to run, each by its pid less one.
	const execs: string[][] = [];
	const started = (type: string, id: string, exit = "OK") => {
		const u = upid(type, id, n++);
		tasks.set(u, exit);
		return { json: { data: u } };
	};
	const srv = await t.server((req: Request) => {
		const p = req.path.replace(/^\/api2\/json/, "");
		const form = new URLSearchParams(req.body);
		if (p === "/access/ticket" && req.method === "POST") {
			if (form.get("username") !== USER) return { status: 401, body: "" };
			if (form.get("tfa-challenge") === "PVE:partial") return form.get("password") === `totp:${CODE}` ? { json: { data: { ticket: TICKET, CSRFPreventionToken: "csrf1", username: USER } } } : { status: 401, body: "" };
			if (form.get("password") === TICKET) return { json: { data: { ticket: TICKET, CSRFPreventionToken: "csrf1", username: USER } } };
			if (form.get("password") === PASSWORD) return { json: { data: { ticket: "PVE:partial", CSRFPreventionToken: "", username: USER, NeedTFA: 1 } } };
			return { status: 401, body: "" };
		}
		const byToken = req.headers["authorization"] === `PVEAPIToken=${TOKEN_ID}=${SECRET}`;
		const byTicket = (req.headers["cookie"] ?? "").includes(`PVEAuthCookie=${encodeURIComponent(TICKET)}`) && (req.method === "GET" || req.headers["csrfpreventiontoken"] === "csrf1");
		if (!byToken && !byTicket) return { status: 401, body: "" };
		if (p === "/nodes/pve1/disks/list") return { json: { data: [{ devpath: "/dev/nvme0n1", model: "Samsung SSD 980 PRO 1TB", serial: "S5GXNX0R123", size: 1000 * GiB, type: "nvme", health: "PASSED", wearout: 97, used: "LVM" }, { devpath: "/dev/sda", model: "WDC WD40EFRX", serial: "WD-WCC7K1", size: 4000 * GiB, type: "hdd", health: "FAILED", wearout: "N/A", used: "ZFS" }] } };
		if (p === "/nodes/pve1/disks/smart") return { json: { data: { health: "FAILED", type: "ata", attributes: [{ id: 5, name: "Reallocated_Sector_Ct", value: 1, worst: 1, threshold: 140, raw: "2016", fail: "FAILING_NOW" }, { id: 9, name: "Power_On_Hours", value: 40, worst: 40, threshold: 0, raw: "44123", fail: "-" }, { id: 194, name: "Temperature_Celsius", value: 59, worst: 45, threshold: 0, raw: `${heat.c} (Min/Max 20/51)`, fail: "-" }] } } };
		const term = /^\/nodes\/pve1(?:\/(?:lxc|qemu)\/\d+)?\/termproxy$/.exec(p);
		if (term && req.method === "POST") return { json: { data: { port: 5900, ticket: "PVEVNC:x", user: TOKEN_ID } } };
		if (p === "/nodes/pve1/qemu/100/vncproxy" && req.method === "POST") return { json: { data: { port: 5901, ticket: "PVEVNC:screen", user: TOKEN_ID, cert: "" } } };
		if (p === "/version") return { json: { data: { version: "8.2.4", release: "8.2" } } };
		if (p === "/cluster/resources") return { json: { data: resources } };
		if (p === "/cluster/nextid") return { json: { data: "104" } };
		if (p === "/nodes/pve1/storage") {
			const all = [{ storage: "local", type: "dir", content: "iso,backup,vztmpl", active: 1, total: 100 * GiB, avail: 60 * GiB }, { storage: "local-lvm", type: "lvmthin", content: "images,rootdir", active: 1, total: 100 * GiB, avail: 5 * GiB }, { storage: "pbs", type: "pbs", content: "backup", active: 1, shared: 1, total: 2000 * GiB, avail: 1500 * GiB }];
			const want = new URLSearchParams(req.query).get("content");
			return { json: { data: all.filter((s) => !want || s.content.split(",").includes(want)) } };
		}
		if (p === "/nodes/pve1/network") return { json: { data: [{ iface: "vmbr0", type: "bridge", active: 1 }, { iface: "vmbr1", type: "bridge", active: 1 }] } };
		// The datacenter's firewall and web's, their rules by position.
		const fw = /^(\/cluster|\/nodes\/pve1\/(?:qemu|lxc)\/\d+)\/firewall\/(options|rules)(?:\/(\d+))?$/.exec(p);
		if (fw) {
			const f = (firewalls[fw[1]!] ??= { enable: 0, rules: [] });
			if (fw[2] === "options") {
				if (req.method === "PUT") f.enable = Number(form.get("enable"));
				return { json: { data: req.method === "PUT" ? null : { enable: f.enable, policy_in: "DROP", policy_out: "ACCEPT" } } };
			}
			if (req.method === "POST") f.rules.unshift({ type: form.get("type")!, action: form.get("action")!, enable: 1, proto: form.get("proto") ?? undefined, dport: form.get("dport") ?? undefined, source: form.get("source") ?? undefined, comment: form.get("comment") ?? undefined });
			if (req.method === "PUT") f.rules[Number(fw[3])]!.enable = Number(form.get("enable"));
			if (req.method === "DELETE") f.rules.splice(Number(fw[3]), 1);
			return { json: { data: req.method === "GET" ? f.rules.map((r, pos) => ({ ...r, pos })) : null } };
		}
		if (p === "/cluster/ha/status/current") return { json: { data: [{ id: "quorum", type: "quorum", quorate: 1, status: "OK" }, { id: "master", type: "master", node: "pve1", status: "pve1 (active)" }, { id: "lrm:pve1", type: "lrm", node: "pve1", status: "active" }, ...ha.map((r) => ({ id: `service:${r.sid}`, type: "service", sid: r.sid, node: "pve1", state: r.state }))] } };
		if (p === "/cluster/ha/resources") {
			if (req.method === "POST") ha.push({ sid: form.get("sid")!, state: form.get("state") ?? "started" });
			return { json: { data: req.method === "POST" ? null : ha } };
		}
		const haOne = /^\/cluster\/ha\/resources\/(.+)$/.exec(p);
		if (haOne && req.method === "DELETE") {
			ha.splice(ha.findIndex((r) => r.sid === decodeURIComponent(haOne[1]!)), 1);
			return { json: { data: null } };
		}
		if (p === "/cluster/ceph/status") return cluster === "homelab" ? { json: { data: { health: { status: "HEALTH_WARN", checks: { OSD_DOWN: { severity: "HEALTH_WARN", summary: { message: "1 osds down" } } } }, pgmap: { bytes_used: 1.2e12, bytes_total: 6e12, read_bytes_sec: 2e6, write_bytes_sec: 5e5, num_pgs: 128 }, osdmap: { num_osds: 6, num_up_osds: 5, num_in_osds: 6 }, monmap: { mons: [{ name: "pve1" }, { name: "pve2" }, { name: "pve3" }] } } } } : { status: 500, body: JSON.stringify({ data: null, message: "binary not installed: /usr/bin/ceph-mon\n" }) };
		if (p === "/nodes/pve1/ceph/pool") return { json: { data: [{ pool_name: "vm-disks", size: 3, min_size: 2, pg_num: 128, bytes_used: 1.1e12, percent_used: 0.21 }] } };
		const content = /^\/nodes\/pve1\/storage\/([^/]+)\/content(?:\/(.+))?$/.exec(p);
		if (content) {
			const list = BACKUPS[content[1]!] ?? [];
			if (req.method === "DELETE") {
				const at = list.findIndex((b) => b.volid === decodeURIComponent(content[2]!));
				list.splice(at, 1);
				return started("imgdel", "");
			}
			const kind = new URLSearchParams(req.query).get("content");
			if (kind === "vztmpl") return { json: { data: content[1] === "local" ? [{ volid: "local:vztmpl/debian-12-standard_12.7-1_amd64.tar.zst", size: 120e6, content: "vztmpl" }, { volid: "local:vztmpl/alpine-3.20-default_20240908_amd64.tar.xz", size: 3e6, content: "vztmpl" }] : [] } };
			if (kind === "iso") return { json: { data: content[1] === "local" ? [{ volid: "local:iso/debian-12.7.0-amd64-netinst.iso", size: 6.5e8, content: "iso" }] : [] } };
			const vmid = new URLSearchParams(req.query).get("vmid");
			return { json: { data: list.filter((b) => !vmid || String(b.vmid) === vmid).map((b) => ({ ...b, content: "backup", format: "vma.zst" })) } };
		}
		if (p === "/nodes/pve1/vzdump" && req.method === "POST") {
			BACKUPS[form.get("storage")!]!.unshift({ volid: `${form.get("storage")}:backup/vm/${form.get("vmid")}/now`, vmid: Number(form.get("vmid")), ctime: now, size: GiB });
			return started("vzdump", form.get("vmid")!);
		}
		// A new guest, or a backup restored.
		if ((p === "/nodes/pve1/qemu" || p === "/nodes/pve1/lxc") && req.method === "POST") {
			const lxc = p.endsWith("lxc");
			if (lxc ? /vztmpl\//.test(form.get("ostemplate") ?? "") : form.has("scsi0")) {
				const vmid = Number(form.get("vmid"));
				resources.push({ id: `${lxc ? "lxc" : "qemu"}/${vmid}`, type: lxc ? "lxc" : "qemu", node: "pve1", vmid, name: form.get(lxc ? "hostname" : "name")!, status: form.get("start") === "1" ? "running" : "stopped", maxcpu: Number(form.get("cores")), maxmem: Number(form.get("memory")) * 1048576 } as (typeof resources)[number]);
				return started(lxc ? "vzcreate" : "qmcreate", String(vmid));
			}
			return started(lxc ? "vzrestore" : "qmrestore", form.get("vmid")!);
		}
		const cl = /^\/nodes\/pve1\/(qemu|lxc)\/(\d+)\/clone$/.exec(p);
		if (cl && req.method === "POST") {
			const from = resources.find((r) => r.vmid === Number(cl[2]))!;
			resources.push({ ...from, id: `${cl[1]}/${form.get("newid")}`, vmid: Number(form.get("newid")), name: form.get("name") ?? form.get("hostname") ?? "", template: 0, status: "stopped" } as (typeof resources)[number]);
			return started(cl[1] === "qemu" ? "qmclone" : "vzclone", cl[2]!);
		}
		const mig = /^\/nodes\/pve1\/(qemu|lxc)\/(\d+)\/migrate$/.exec(p);
		if (mig && req.method === "POST") return started(mig[1] === "qemu" ? "qmigrate" : "vzmigrate", mig[2]!);
		if (p === "/nodes/pve1/qemu/100/config" && req.method === "PUT") return { json: { data: null } };
		if (p === "/nodes/pve1/qemu/103/config") {
			if (req.method === "PUT") {
				for (const [k, v] of form) if (k !== "delete") staging[k] = v;
				for (const k of (form.get("delete") ?? "").split(",").filter(Boolean)) delete staging[k];
				return { json: { data: null } };
			}
			return { json: { data: staging } };
		}
		if (p === "/nodes/pve1/qemu/103/resize" && req.method === "PUT") {
			const key = form.get("disk")!;
			const was = Number(/size=(\d+)G/.exec(String(staging[key]))![1]);
			const size = form.get("size")!;
			const to = size.startsWith("+") ? was + Number(size.slice(1, -1)) : Number(size.slice(0, -1));
			staging[key] = String(staging[key]).replace(/size=\d+G/, `size=${to}G`);
			return started("resize", "103");
		}
		if (p === "/nodes/pve1/qemu/103/cloudinit" && req.method === "PUT") return { json: { data: null } };
		// The node's GPU (and its audio), which the Windows VM has by its raw address, as root@pam set it.
		if (p === "/nodes/pve1/qemu/102/config") return { json: { data: { name: "windows", cores: 4, memory: 8192, machine: "pc-q35-9.0", hostpci0: "0000:c4:00,pcie=1,x-vga=1,romfile=vbios_610m.bin", scsi0: "local-lvm:vm-102-disk-0,size=64G" } } };
		if (p === "/nodes/pve1/hardware/pci") return { json: { data: [
			{ id: "0000:c4:00.0", class: "0x030000", vendor: "0x1002", device: "0x164e", vendor_name: "Advanced Micro Devices, Inc. [AMD/ATI]", device_name: "Raphael [Radeon 610M]", subsystem_vendor: "0x1462", subsystem_device: "0x7e12", iommugroup: 21 },
			{ id: "0000:c4:00.1", class: "0x040300", vendor: "0x1002", device: "0x1640", vendor_name: "Advanced Micro Devices, Inc. [AMD/ATI]", device_name: "Rembrandt Radeon High Definition Audio Controller", iommugroup: 22 },
			{ id: "0000:00:00.2", class: "0x080600", vendor: "0x1022", device: "0x14d9", vendor_name: "Advanced Micro Devices, Inc. [AMD]", device_name: "Raphael/Granite Ridge IOMMU", iommugroup: -1 },
			{ id: "0000:01:00.0", class: "0x010802", vendor: "0x144d", device: "0xa80a", vendor_name: "Samsung Electronics Co Ltd", device_name: "NVMe SSD Controller PM9A1/PM9A3/980PRO", iommugroup: 14 },
		] } };
		if (p === "/cluster/mapping/pci") {
			if (req.method === "POST") {
				pciMaps.push({ id: form.get("id")!, map: form.getAll("map"), description: form.get("description") ?? undefined });
				return { json: { data: null } };
			}
			return { json: { data: pciMaps } };
		}
		if (p === "/nodes/pve1/qemu/103/status/current") return { json: { data: { status: "running", qmpstatus: "running", cpus: 2, cpu: 0.01, mem: GiB, maxmem: 4 * GiB, uptime: 60, agent: 1 } } };
		if (p === "/nodes/pve1/lxc/104/config") return { json: { data: { hostname: "app", cores: 1, memory: 512, rootfs: "local-lvm:vm-104-disk-0,size=8G", net0: "name=eth0,bridge=vmbr0,firewall=1,ip=dhcp", ostype: "debian", unprivileged: 1 } } };
		if (p === "/cluster/status") return { json: { data: [{ type: "cluster", name: cluster, quorate: 1, nodes: 2 }, { type: "node", name: "pve1", online: 1 }, { type: "node", name: "pve2", online: 0 }] } };
		if (p === "/cluster/tasks") return { json: { data: clusterTasks } };
		if (p === "/nodes/pve1/status") return { json: { data: { cpu: 0.18, wait: 0.01, cpuinfo: { model: "AMD Ryzen 9 5950X 16-Core Processor", cpus: 32, sockets: 1 }, loadavg: ["1.20", "0.98", "0.80"], memory: { total: 64 * GiB, used: 22 * GiB }, swap: { total: 8 * GiB, used: 0 }, rootfs: { total: 100 * GiB, used: 40 * GiB }, uptime: 864000, pveversion: "pve-manager/8.2.4/faa83925c9641325", kversion: "Linux 6.8.8-2-pve #1 SMP PREEMPT_DYNAMIC" } } };
		if (p === "/nodes/pve1/rrddata" || /^\/nodes\/pve1\/(qemu|lxc)\/\d+\/rrddata$/.test(p)) return { json: { data: rrd(70) } };
		if (p === "/nodes/pve1/syslog") return { json: { data: [{ n: 1, t: "Nov 25 04:00:01 pve1 systemd[1]: Started pvesr.service." }] } };
		if (p === "/nodes/pve1/qemu/100/status/current") return { json: { data: { status: "running", qmpstatus: "running", cpus: 4, cpu: 0.42, mem: 3 * GiB, maxmem: 8 * GiB, uptime: 7200, agent: 1 } } };
		if (p === "/nodes/pve1/qemu/100/config") return { json: { data: { name: "web", cores: 4, sockets: 1, memory: "8192", ostype: "l26", scsi0: "local-lvm:vm-100-disk-0,iothread=1,size=32G", ide2: "none,media=cdrom", net0: "virtio=BC:24:11:AA:BB:CC,bridge=vmbr0,firewall=1", serial0: "socket", agent: "1", onboot: 1, bios: "ovmf", description: "Serves **example.com**." } } };
		if (p === "/nodes/pve1/qemu/100/agent/network-get-interfaces") return { json: { data: { result: [{ name: "lo", "ip-addresses": [{ "ip-address": "127.0.0.1", "ip-address-type": "ipv4" }] }, { name: "eth0", "ip-addresses": [{ "ip-address": "192.168.1.50", "ip-address-type": "ipv4" }, { "ip-address": "fe80::1", "ip-address-type": "ipv6" }] }] } } };
		if (p === "/nodes/pve1/qemu/100/snapshot") {
			if (req.method === "POST") {
				snaps.unshift({ name: form.get("snapname")!, description: form.get("description") ?? "", snaptime: now, vmstate: form.get("vmstate") === "1" ? 1 : 0 });
				return started("qmsnapshot", "100");
			}
			return { json: { data: snaps } };
		}
		// The guest agent runs what it's given: sleep never ends, false fails, and the rest say back what they were.
		const ag = /^\/nodes\/pve1\/qemu\/(\d+)\/agent\/(exec|exec-status)$/.exec(p);
		if (ag && ag[2] === "exec" && req.method === "POST") {
			execs.push(form.getAll("command"));
			return { json: { data: { pid: execs.length } } };
		}
		if (ag && ag[2] === "exec-status") {
			const cmd = execs[Number(new URLSearchParams(req.query).get("pid")) - 1]!;
			if (cmd[0] === "sleep") return { json: { data: { exited: 0 } } };
			if (cmd[0] === "false") return { json: { data: { exited: 1, exitcode: 1, "err-data": "it failed\n" } } };
			return { json: { data: { exited: 1, exitcode: 0, "out-data": `ran ${cmd.join(" ")}\n` } } };
		}
		const rb = /^\/nodes\/pve1\/qemu\/100\/snapshot\/([^/]+)\/rollback$/.exec(p);
		if (rb && req.method === "POST") return started("qmrollback", "100");
		const power = /^\/nodes\/pve1\/(qemu|lxc)\/(\d+)\/status\/(start|stop|shutdown|reboot|suspend|resume)$/.exec(p);
		if (power && req.method === "POST") return started(`${power[1] === "qemu" ? "qm" : "vz"}${power[3]}`, power[2]!, power[2] === "102" ? "TASK ERROR: start failed: QEMU exited with code 1" : "OK");
		const ts = /^\/nodes\/pve1\/tasks\/([^/]+)\/(status|log)$/.exec(p);
		if (ts) {
			const u = decodeURIComponent(ts[1]!);
			const exit = tasks.get(u) ?? clusterTasks.find((x) => x.upid === u)?.status;
			if (exit === undefined) return { status: 500, body: "" };
			if (ts[2] === "status") return { json: { data: { status: "stopped", exitstatus: exit } } };
			return { json: { data: [{ n: 1, t: "task started by HA resource agent" }, { n: 2, t: exit }] } };
		}
		return { status: 501, body: "" };
	});
	return Object.assign(srv, { tasks: clusterTasks, resources, firewalls, ha, heat, execs, staging, pciMaps });
}

/** A server's entry, as Settings keeps it, for a test that starts connected. */
const tokenServer = (id: string, name: string, url: string) => ({ id, name, url, certificate: "", auth: "token", who: TOKEN_ID });

test("the command line: lists, shows, and runs actions to their task's end", async (t) => {
	const none = await t.run("list");
	expect(none.code).not.toBe(0);
	expect(none.stderr).toContain("Proxmox isn't connected");

	const srv = await proxmox(t);
	await t.set("servers", JSON.stringify([{ id: "s1", name: "homelab", url: srv.url, certificate: "", auth: "token", who: TOKEN_ID }]));
	await t.set("secrets", JSON.stringify({ s1: { secret: "wrong" } }));
	expect((await t.run("list")).stderr).toContain("Proxmox refused the token");
	await t.set("secrets", JSON.stringify({ s1: { secret: SECRET } }));

	const status = await t.run("status");
	expect(status.stdout).toContain("Proxmox VE 8.2.4, cluster homelab.");
	expect(status.stdout).toContain("1 of 2 nodes online; 2 of 4 VMs and containers running.");

	const list = await t.run("list", "--running");
	expect(list.stdout).toContain("100    web                    VM  Running   pve1       CPU 42%, 3.0 GiB of 8.0 GiB [prod, web]");
	expect(list.stdout).toContain("101    db");
	expect(list.stdout).not.toContain("windows");

	const show = await t.run("show", "web");
	expect(show.stdout).toContain("web (100), VM on pve1: Running, up 2h 0m");
	expect(show.stdout).toContain("Addresses: 192.168.1.50");
	expect(show.stdout).toContain("Disk (scsi0): local-lvm:vm-100-disk-0, 32G");
	expect(show.stdout).toContain("Network (net0): virtio, on vmbr0, firewall");
	expect(show.stdout).toContain("Snapshots: before-upgrade");

	// A name that's part of two asks which; a whole one doesn't.
	expect((await t.run("show", "we")).stderr).toContain("could be web (100), web-staging (103)");

	const start = await t.run("start", "103");
	expect(start.code).toBe(0);
	expect(start.stdout).toContain("web-staging (103) started.");
	expect(srv.requests.some((r) => r.method === "POST" && r.path === "/api2/json/nodes/pve1/qemu/103/status/start")).toBe(true);

	const failed = await t.run("start", "windows");
	expect(failed.code).toBe(1);
	expect(failed.stdout).toContain("Failed: TASK ERROR: start failed: QEMU exited with code 1");
	expect(failed.stdout).toContain("swarm proxmox task-log UPID:pve1:");

	const snap = await t.run("snapshot", "web", "pre-deploy", "--description", "Before the deploy");
	expect(snap.stdout).toContain("Took snapshot pre-deploy of web.");
	const sent = new URLSearchParams(srv.requests.find((r) => r.method === "POST" && r.path.endsWith("/snapshot"))!.body);
	expect(sent.get("snapname")).toBe("pre-deploy");
	expect(sent.get("description")).toBe("Before the deploy");
	expect(sent.get("vmstate")).toBeNull();
	expect((await t.run("snapshot", "web", "1bad")).stderr).toContain("isn't a snapshot's name");

	// Backups: every guest's last one, then one guest's; and one now, to Proxmox Backup Server.
	const all = await t.run("backups");
	expect(all.stdout).toContain("100    web                    last 1h ago on pbs, 2 in all");
	expect(all.stdout).toContain("102    windows                never backed up");
	const backup = await t.run("backup", "db");
	expect(backup.stdout).toContain("Backed up db to pbs.");
	const dump = new URLSearchParams(srv.requests.find((r) => r.path.endsWith("/vzdump"))!.body);
	expect([dump.get("vmid"), dump.get("storage"), dump.get("mode"), dump.get("compress")]).toEqual(["101", "pbs", "snapshot", null]);

	const clone = await t.run("clone", "debian-template", "--name", "app", "--linked");
	expect(clone.stdout).toContain("Made app (104) from debian-template.");
	const cl = new URLSearchParams(srv.requests.find((r) => r.path.endsWith("/clone"))!.body);
	expect([cl.get("newid"), cl.get("name"), cl.get("full")]).toEqual(["104", "app", "0"]);
	expect((await t.run("clone", "web", "--linked")).stderr).toContain("Only a template's clone can be linked.");

	const set = await t.run("set", "web", "--cores", "2", "--tags", "prod, api");
	expect(set.stdout).toContain("new cores and memory take hold at its next start");
	const put = new URLSearchParams(srv.requests.find((r) => r.method === "PUT")!.body);
	expect([put.get("cores"), put.get("tags"), put.get("memory")]).toEqual(["2", "prod;api", null]);
	await t.run("set", "web", "--min-memory", "4096");
	expect(new URLSearchParams(srv.requests.filter((r) => r.method === "PUT").at(-1)!.body).get("balloon")).toBe("4096");
	expect((await t.run("set", "web", "--min-memory", "9000")).stderr).toContain("0 to its memory, 8192 MiB");
	expect((await t.run("set", "db", "--min-memory", "256")).stderr).toContain("only a VM balloons");

	expect((await t.run("migrate", "web", "pve2")).stdout).toContain("Moved web to pve2.");
	expect(new URLSearchParams(srv.requests.find((r) => r.path.endsWith("/migrate"))!.body).get("online")).toBe("1");

	const tasks = await t.run("tasks", "--failed");
	expect(tasks.stdout).toContain("Start 102");
	expect(tasks.stdout).not.toContain("Backup 101");

	// A container from a template named in part, on the storage that holds them.
	const made = await t.run("create", "container", "app2", "--template", "debian-12", "--password", "s3cret!", "--start");
	expect(made.stdout).toContain("Made app2 (104) on pve1, and started it.");
	const ct = new URLSearchParams(srv.requests.find((r) => r.method === "POST" && r.path.endsWith("/nodes/pve1/lxc"))!.body);
	expect([ct.get("ostemplate"), ct.get("rootfs"), ct.get("net0"), ct.get("unprivileged")]).toEqual(["local:vztmpl/debian-12-standard_12.7-1_amd64.tar.zst", "local-lvm:8", "name=eth0,bridge=vmbr0,ip=dhcp,ip6=auto,firewall=1", "1"]);
	expect((await t.run("create", "container", "app3", "--template", "debian-12")).stderr).toContain("Give its root password");

	// A firewall rule, listed by its position.
	await t.run("firewall-add", "web", "--proto", "tcp", "--port", "443", "--comment", "https");
	expect((await t.run("firewall", "web")).stdout).toContain("0  on   In ACCEPT tcp port 443  # https");
	expect((await t.run("firewall-add", "web", "--port", "443")).stderr).toContain("needs its protocol");

	await t.run("ha-add", "web");
	expect((await t.run("ha")).stdout).toMatch(/vm:100 +web +started +pve1/);
	expect((await t.run("ceph")).stdout).toContain("Health: HEALTH_WARN. OSDs 5 up and 6 in of 6. Monitors: 3.");
});

// A VM runs an agent's command as root, so only where the user allowed
// it: never from the agent's own allowing, nor in a VM renamed since.
test("a VM from a template: its disk grown, its cloud-init, where it is on the LAN", async (t) => {
	const srv = await proxmox(t);
	await t.set("servers", JSON.stringify([tokenServer("s1", "homelab", srv.url)]));
	await t.set("secrets", JSON.stringify({ s1: { secret: SECRET } }));

	// Its boot disk, by default; by +SIZE, or to SIZE; never smaller.
	const grow = await t.run("resize-disk", "web-staging", "+492G");
	expect(grow.stdout).toContain("Grew web-staging's scsi0 to 512 GiB.");
	expect(srv.staging.scsi0).toBe("local-lvm:vm-103-disk-0,size=512G");
	expect((await t.run("resize-disk", "web-staging", "200G", "--disk", "scsi1")).stdout).toContain("scsi1 to 200 GiB");
	expect((await t.run("resize-disk", "web-staging", "64G", "--disk", "scsi1")).stderr).toContain("a disk only grows");
	expect((await t.run("resize-disk", "web-staging", "+10G", "--disk", "ide2")).stderr).toContain("has no disk ide2: scsi0, scsi1.");
	expect((await t.run("resize-disk", "web-staging", "lots")).stderr).toContain("lots isn't a size");

	// What it has; a key added beside the user's, encoded the way Proxmox wants (each space %20, once inside the form).
	const ci = await t.run("cloud-init", "web-staging");
	expect(ci.stdout).toContain("User: the image's default");
	expect(ci.stdout).toContain("user@laptop");
	const AGENT_KEY = "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIAgentKey devbox->devbox2";
	const set = await t.run("cloud-init", "web-staging", "--user", "coldspire", "--ssh-key", AGENT_KEY, "--ip", "dhcp");
	expect(set.stdout).toContain("Changed web-staging's cloud-init.");
	expect(set.stdout).toContain("user@laptop");
	expect(set.stdout).toContain("devbox->devbox2");
	const put = srv.requests.filter((r) => r.path.endsWith("/qemu/103/config") && r.method === "PUT").at(-1)!;
	expect(put.body).toContain("sshkeys=ssh-ed25519%2520AAAAC3NzaC1lZDI1NTE5AAAAIUserKey%2520user%2540laptop%250Assh-ed25519%2520");
	expect([srv.staging.ciuser, srv.staging.ipconfig0]).toEqual(["coldspire", "ip=dhcp"]);
	// The same key twice is there once; one taken out by its comment; a line that isn't a key refused.
	await t.run("cloud-init", "web-staging", "--ssh-key", AGENT_KEY);
	expect(decodeURIComponent(String(srv.staging.sshkeys)).split("\n").length).toBe(2);
	await t.run("cloud-init", "web-staging", "--remove-ssh-key", "user@laptop");
	expect(decodeURIComponent(String(srv.staging.sshkeys))).toBe(AGENT_KEY);
	expect((await t.run("cloud-init", "web-staging", "--ssh-key", "not a key")).stderr).toContain("isn't an SSH public key");
	expect((await t.run("cloud-init", "db", "--user", "x")).stderr).toContain("cloud-init is a VM's");
	await t.run("cloud-init", "web-staging", "--regenerate");
	expect(srv.requests.some((r) => r.path.endsWith("/qemu/103/cloudinit") && r.method === "PUT")).toBe(true);

	// The node's GPU, and who has it; passed through as PCI-Express, which needs q35, by a mapping a token may use.
	const devs = await t.run("pci-devices");
	expect(devs.stdout).toContain("0000:c4:00.0  Advanced Micro Devices, Inc. [AMD/ATI] Raphael [Radeon 610M] [GPU]  IOMMU group 21, in windows (102)");
	expect(devs.stdout).not.toContain("NVMe");
	expect(devs.stdout).not.toContain("IOMMU group -1");
	expect((await t.run("pci-add", "web-staging", "c4:00.0", "--pcie")).stderr).toContain("machine isn't q35");
	expect((await t.run("set", "web-staging", "--machine", "q35")).stdout).toContain("Changed web-staging.");
	expect(srv.staging.machine).toBe("q35");
	expect((await t.run("set", "web-staging", "--machine", "amiga")).stderr).toContain("amiga isn't a machine");
	// Windows passes it with a ROM file a token can't set: without one its start can take the host down, so not without a yes.
	const refused = await t.run("pci-add", "web-staging", "c4:00.0", "--pcie", "--primary-gpu", "--all-functions");
	expect(refused.code).not.toBe(0);
	expect(refused.stdout).toContain("Mapped it as radeon-610m, for root@pam or a later try.");
	expect(refused.stderr).toContain("windows (102) passes it 0000:c4:00 with ROM vbios_610m.bin, and only root@pam may set a ROM file. Without one, starting web-staging can take the host down");
	expect("hostpci0" in srv.staging).toBe(false);
	const add = await t.run("pci-add", "web-staging", "radeon-610m", "--pcie", "--primary-gpu", "--without-rom");
	expect(add.stdout).toContain("Passed radeon-610m through to web-staging as hostpci0.");
	expect(add.stdout).toContain("windows (102, stopped) has it too: only one of them can run at once.");
	expect(add.stdout).toContain("Proxmox's console shows nothing");
	expect(srv.pciMaps).toEqual([{ id: "radeon-610m", map: ["node=pve1,path=0000:c4:00,id=1002:164e,subsystem-id=1462:7e12,iommugroup=21"], description: "Advanced Micro Devices, Inc. [AMD/ATI] Raphael [Radeon 610M]" }]);
	expect(srv.staging.hostpci0).toBe("mapping=radeon-610m,pcie=1,x-vga=1");
	expect((await t.run("pci-add", "web-staging", "radeon-610m")).stdout).toContain("has radeon-610m already");
	expect((await t.run("pci-add", "web-staging", "ff:00.0")).stderr).toContain("pve1 has no PCI device 0000:ff:00.0");
	expect((await t.run("pci-add", "web-staging", "the-gpu")).stderr).toContain("neither a PCI address (c4:00.0) nor a mapping (radeon-610m)");
	expect((await t.run("pci-devices")).stdout).toContain("mapping radeon-610m, in windows (102), web-staging (103)");

	// Running, its agent not answering: where it is on the LAN instead; its GPU and machine type.
	srv.resources.find((r) => r.vmid === 103)!.status = "running";
	const show = await t.run("show", "web-staging");
	expect(show.stdout).toContain("No addresses: its guest agent isn't answering (install qemu-guest-agent in it). On the LAN, it's MAC bc:24:11:12:34:56");
	expect(show.stdout).toContain("Network (net0): virtio, on vmbr0, MAC bc:24:11:12:34:56");
	expect(show.stdout).toContain("PCI device (hostpci0): mapping radeon-610m, PCI-Express, primary GPU");
	expect(show.stdout).toContain("Machine: q35");
	expect(JSON.parse((await t.run("show", "web-staging", "--json")).stdout).macs).toEqual([{ key: "net0", mac: "bc:24:11:12:34:56", bridge: "vmbr0" }]);
	const rm = await t.run("pci-remove", "web-staging", "radeon-610m");
	expect(rm.stdout).toContain("Took radeon-610m out of web-staging: it goes when it's next shut down and started.");
	expect("hostpci0" in srv.staging).toBe(false);
	expect((await t.run("pci-remove", "web-staging", "hostpci0")).stderr).toContain("has no PCI device");
});

test("commands in a VM: only where the user allowed, each kept", async (t) => {
	const srv = await proxmox(t);
	await t.set("servers", JSON.stringify([tokenServer("s1", "homelab", srv.url)]));
	await t.set("secrets", JSON.stringify({ s1: { secret: SECRET } }));

	const refused = await t.runIn("t1", "exec", "web", "--", "id");
	expect(refused.code).not.toBe(0);
	expect(refused.stderr).toContain("the user hasn't allowed it");
	expect((await t.runIn("t1", "exec-allow", "web")).stderr).toContain("Only the user allows");
	expect(srv.execs).toEqual([]);

	expect((await t.run("exec-allow", "web")).stdout).toContain("Agents may run commands in web (100), as root.");
	expect((await t.run("exec-allow", "db")).stderr).toContain("db is a container");
	expect((await t.run("show", "web")).stdout).toContain("Agents may run commands in it");

	// What follows -- is the program's, flags and all, one word each.
	const ran = await t.runIn("t1", "exec", "web", "--", "sh", "-c", "echo hi | wc -l", "--json");
	expect(ran.code).toBe(0);
	expect(srv.execs.at(-1)).toEqual(["sh", "-c", "echo hi | wc -l", "--json"]);
	expect(ran.stdout).toBe("ran sh -c echo hi | wc -l --json\n");
	const failed = await t.runIn("t1", "exec", "web", "--json", "--", "false");
	expect(failed.code).toBe(1);
	expect(JSON.parse(failed.stdout)).toMatchObject({ exit: 1, done: true, stderr: "it failed\n" });
	const slow = await t.runIn("t1", "exec", "web", "--timeout", "1ms", "--", "sleep", "60");
	expect(slow.code).toBe(124);
	expect(slow.stderr).toContain("it goes on in the VM");

	const log = await t.run("exec-log", "--guest", "web");
	expect(log.stdout).toMatch(/web \(100\) +— +thread t1: sleep 60/);
	expect(log.stdout).toMatch(/exit 1 +thread t1: false/);
	expect(log.stdout).toContain("thread t1: sh -c 'echo hi | wc -l' --json");

	// Renamed, it's not the VM the user allowed; an agent may still take its own access away.
	srv.resources.find((r) => r.vmid === 100)!.name = "web-old";
	expect((await t.runIn("t1", "exec", "web-old", "--", "id")).stderr).toContain("allowed it as web, and its name has changed since");
	await t.run("exec-allow", "web-old");
	expect((await t.runIn("t1", "exec-deny", "web-old")).code).toBe(0);
	expect((await t.runIn("t1", "exec", "web-old", "--", "id")).stderr).toContain("the user hasn't allowed it");
	// The user's own terminal runs in any VM.
	expect((await t.run("exec", "web-old", "--", "id")).stdout).toBe("ran id\n");
	expect((await t.run("exec", "windows", "--", "id")).stderr).toContain("isn't running");
});

// The flow a user goes through, in one window: connect, the overview, a
// guest's tabs and actions, a node. A window takes some seconds.
test("the page: connect, the overview, a VM's tabs and actions, a node", async (t) => {
	const srv = await proxmox(t);
	const w = await t.window();
	await w.resize(1440, 900);
	// Connected on the page itself, not sent to Settings.
	await w.click("Proxmox");
	await w.see("Connect Proxmox VE");
	await w.see("Making a token");
	await w.click("https://pve.local:8006");
	await w.type(srv.url);
	await w.click("root@pam!swarm");
	await w.type(TOKEN_ID);
	await w.click("xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx");
	await w.type(SECRET);
	await w.screenshot("proxmox-connect");
	await w.click("Connect");
	await w.see("Nodes of homelab");
	await w.see("pve2 is offline");
	await w.see("local-lvm on pve1 is 95% full");
	await w.see("/dev/sda on pve1: SMART says it's failing");
	await w.see("Busiest now");
	await w.see("Start windows");
	await w.screenshot("proxmox-overview");
	await w.settings("Proxmox");
	await w.see(`As ${TOKEN_ID}`);
	await w.screenshot("proxmox-settings");
	await w.click("Proxmox");

	await w.click("web, Running");
	await w.see("192.168.1.50");
	await w.see("Disk I/O");
	await w.screenshot("proxmox-vm");
	// The user's switch lets agents run commands in it; what ran shows under it.
	await w.click("Let agents run commands in web");
	await w.see("On: as root");
	expect((await t.runIn("t1", "exec", "web", "--", "uptime")).stdout).toBe("ran uptime\n");
	await w.see("exit 0");
	await w.screenshot("proxmox-vm-exec");
	await w.dark(true);
	await w.screenshot("proxmox-vm-dark");
	await w.dark(false);

	await w.click("Hardware");
	await w.see("UEFI (OVMF)");
	await w.see("local-lvm:vm-100-disk-0, 32G");
	await w.screenshot("proxmox-vm-hardware");

	// Shutting down asks first.
	await w.click("Shut down");
	await w.see("Keep it running");
	expect(srv.requests.some((r) => r.path.endsWith("/status/shutdown"))).toBe(false);
	await w.screenshot("proxmox-shutdown");
	await w.click("Keep it running");

	await w.click("Snapshots");
	await w.see("before-upgrade");
	await w.click("Take snapshot");
	await w.click("Its name: pre-upgrade");
	await w.type("pre-deploy");
	await w.screenshot("proxmox-snapshot");
	await w.key("Enter");
	await w.see("Took snapshot pre-deploy of web.");
	await w.see("pre-deploy");
	// Rolling back loses what changed since: it asks first, and Cancel leaves it.
	await w.click("Act on pre-deploy");
	await w.click("Roll back to it…");
	await w.see("Roll web back to pre-deploy?");
	await w.screenshot("proxmox-rollback");
	await w.click("Cancel");

	// The Backups view: who's never been backed up; a guest from it opens on its backups.
	await w.click("Backups");
	await w.see("2 never backed up, 1 not in the last week.");
	await w.screenshot("proxmox-backups");
	await w.click("web, last backed up 1h ago");
	await w.see("Verified");

	// Back up now to the storage it picks, then restore one as a new guest.
	await w.click("Back up now");
	await w.see("Snapshot: it keeps running");
	await w.screenshot("proxmox-backup");
	await w.click("Start backup");
	await w.see("Backed up web to pbs.");
	await w.click(`Act on the backup of ${new Date((now - 86400) * 1000).toLocaleString()}`);
	await w.click("Restore…");
	await w.see("A copy of web as it was then, beside it, with new MAC addresses.");
	await w.screenshot("proxmox-restore");
	await w.click("Over web");
	await w.see("web is running: shut it down first.");
	await w.click("Cancel");

	// Its settings, from Hardware.
	await w.click("Hardware");
	await w.click("Edit name, cores, memory and tags");
	await w.click("Start it when its node starts");
	await w.screenshot("proxmox-edit");
	await w.click("Save");
	await w.see("Saved web.");
	expect(new URLSearchParams(srv.requests.find((r) => r.method === "PUT")!.body).get("onboot")).toBe("0");

	// Templates apart from the guests that run; a new guest from one.
	await w.click("VMs & containers");
	await w.click("Templates");
	await t.until(async () => !(await w.has("windows")), { what: "the templates alone" });
	await w.click("debian-template, Template");
	await w.click("New guest from it");
	await w.see("New guest from debian-template");
	await w.screenshot("proxmox-clone");
	await w.click("Create");
	await w.see("Created debian-template-clone (104).");
	// The new guest opens, stopped: the template's pane has no Start.
	await w.see("Start");
	await w.see("debian-template-clone");

	await w.click("Storage");
	await w.see("lvmthin");
	await w.screenshot("proxmox-storage");

	await w.click("pve1");
	await w.see("AMD Ryzen 9 5950X 16-Core Processor, 32 threads");
	await w.see("8.2.4/faa83925c9641325");
	await w.screenshot("proxmox-node");

	await w.click("Tasks");
	await w.see("Backup db");
	await w.click("Start windows, Failed");
	await w.see("task started by HA resource agent");
	await w.screenshot("proxmox-tasks");

	const log = (await t.log()).join("\n");
	expect(log).not.toMatch(/error|threw/i);
});

// A second server signed in with a password and a TOTP code, the sidebar
// switching between them, a node's disks and their SMART, and a
// container's console opened in Swarm's terminal.
test("several servers, a password with a second factor, disks and a console", async (t) => {
	const home = await proxmox(t);
	const lab = await proxmox(t, "lab");
	await t.set("servers", JSON.stringify([tokenServer("s1", "homelab", home.url)]));
	await t.set("secrets", JSON.stringify({ s1: { secret: SECRET } }));
	const w = await t.window();
	await w.resize(1440, 900);
	await w.settings("Proxmox");
	await w.click("Add server");
	await w.click("https://pve.local:8006");
	await w.type(lab.url);
	await w.click("Name");
	await w.click(new URL(lab.url).hostname);
	await w.type("lab");
	await w.click("Password");
	await w.click("root@pam");
	await w.type(USER);
	await w.click("Its password");
	await w.type(PASSWORD);
	await w.click("Connect");
	await w.see("From your authenticator app: Proxmox asks for a second factor.");
	await w.click("123456");
	await w.type(CODE);
	await w.screenshot("proxmox-totp");
	await w.click("Connect");
	await w.see("Connected to lab, Proxmox VE 8.2.4.");
	await w.see("As admin@pve, with its password");
	await w.screenshot("proxmox-servers");
	// What it asked after signing in went with the ticket, and a change with its CSRF token too.
	expect(lab.requests.some((r) => r.path === "/api2/json/cluster/resources" && (r.headers["cookie"] ?? "").includes("PVEAuthCookie="))).toBe(true);

	// The new one shows; the sidebar switches back.
	await w.click("Proxmox");
	await w.see("Nodes of lab");
	await w.click("homelab");
	await w.see("Nodes of homelab");
	await w.screenshot("proxmox-switch");

	// A node's disks: a failing one, and its SMART.
	await w.click("pve1");
	await w.see("Load average");
	// Its disks' temperatures, from their SMART; its sensors, through its shell, which isn't here.
	await w.see("Samsung SSD 980 PRO 1TB");
	await w.see("NVMe · nvme0n1");
	await w.see("HDD · sda");
	await w.see("41 °C");
	await w.see("The CPU's and board's sensors:");
	await w.screenshot("proxmox-temps");
	await w.click("Disks");
	await w.see("Failing");
	await w.see("3% worn");
	await w.click("/dev/sda, Failing");
	await w.see("Reallocated Sector Ct");
	await w.screenshot("proxmox-disks");

	// A container's console: Proxmox's proxy, then Swarm's terminal.
	await w.click("VMs & containers");
	await w.click("db, Running");
	await w.click("Console");
	await t.until(() => home.requests.some((r) => r.method === "POST" && r.path === "/api2/json/nodes/pve1/lxc/101/termproxy"), { what: "the console's proxy" });
	// Here no WebSocket answers (console.test.ts has the protocol): why shows, and its terminal goes.
	await w.see("The console didn't connect");
	await w.screenshot("proxmox-console");

	// A VM's screen: Proxmox's VNC proxy, by WebSocket, then Swarm's own VNC.
	await w.click("web, Running");
	await w.see("VM · on pve1");
	await w.click("Console");
	await w.click("Its screen, in Swarm");
	await t.until(() => home.requests.some((r) => r.method === "POST" && r.path === "/api2/json/nodes/pve1/qemu/100/vncproxy"), { what: "the screen's proxy" });
	expect(new URLSearchParams(home.requests.find((r) => r.path.endsWith("/vncproxy"))!.body).get("websocket")).toBe("1");
	await w.see("The screen didn't connect");

	// The command line takes either server.
	expect((await t.run("status", "--server", "lab")).stdout).toContain("cluster lab.");
	expect((await t.run("servers")).stdout).toMatch(/\* homelab .*\n {2}lab /);
});

// A new container from the page, a firewall rule on it, the
// datacenter's firewall, HA keeping a guest running, and Ceph's state.
test("a new container, its firewall, HA and Ceph", async (t) => {
	const srv = await proxmox(t);
	await t.set("servers", JSON.stringify([tokenServer("s1", "homelab", srv.url)]));
	await t.set("secrets", JSON.stringify({ s1: { secret: SECRET } }));
	const w = await t.window();
	await w.resize(1440, 900);
	await w.click("Proxmox");
	await w.see("Nodes of homelab");
	await w.click("New");
	await w.click("New container…");
	await w.see("debian-12-standard_12.7-1_amd64.tar.zst");
	await w.click("app");
	await w.type("app");
	await w.click("5 characters at least");
	await w.type("s3cret!");
	await w.screenshot("proxmox-new-container");
	await w.click("Create");
	await w.see("Created app (104), and started it.");
	const ct = new URLSearchParams(srv.requests.find((r) => r.method === "POST" && r.path.endsWith("/nodes/pve1/lxc"))!.body);
	expect([ct.get("hostname"), ct.get("cores"), ct.get("memory"), ct.get("start")]).toEqual(["app", "1", "512", "1"]);

	// It opens: a rule on its firewall, from its hardware.
	await w.click("Hardware");
	await w.click("Add rule");
	await w.click("22, 80,443 or 8000:8080 (any if empty)");
	await w.type("22");
	await w.screenshot("proxmox-rule");
	await w.key("Enter");
	await w.see("In ACCEPT tcp port 22");
	expect(srv.firewalls["/nodes/pve1/lxc/104"]!.rules[0]).toMatchObject({ type: "in", action: "ACCEPT", proto: "tcp", dport: "22" });

	// The datacenter's firewall, turned on.
	await w.click("Firewall");
	await w.see("No guest's rules apply while the datacenter's firewall is off.");
	await w.click("Turn the firewall on");
	// It asks first: what no rule allows is dropped.
	await w.see("Turn on the datacenter's firewall?");
	await w.screenshot("proxmox-firewall-on");
	expect(srv.firewalls["/cluster"]!.enable).toBe(0);
	await w.click("Turn it on");
	await w.see("Turned the firewall on.");
	expect(srv.firewalls["/cluster"]!.enable).toBe(1);

	// HA keeps web running.
	await w.click("High availability");
	await w.click("Add guest");
	await w.see("Keep a guest running with HA");
	await w.click("Add to HA");
	await w.see("HA keeps web running.");
	await w.see("vm:100 · on pve1");
	expect(srv.ha).toEqual([{ sid: "vm:100", state: "started" }]);
	await w.screenshot("proxmox-ha");

	await w.click("Ceph");
	await w.see("1 osds down");
	await w.see("vm-disks");
	await w.screenshot("proxmox-ceph");
});

// Every server is watched, the page open or not: a backup failed, a
// node back online, a storage past its mark since the last look is told,
// once; nothing from before is (pve2 offline, local-lvm 95% full).
test("what happens on any server is told once", async (t) => {
	const clock = await t.clock();
	const home = await proxmox(t);
	home.tasks.push({ upid: upid("vzdump", "102", 40), node: "pve1", type: "vzdump", id: "102", user: "root@pam", starttime: now - 7200, endtime: now - 7000, status: "TASK ERROR: an old failure" });
	await t.set("servers", JSON.stringify([tokenServer("s1", "homelab", home.url)]));
	await t.set("secrets", JSON.stringify({ s1: { secret: SECRET } }));
	const w = await t.window();
	await clock.advance(3 * 60_000);
	await t.idle();
	home.tasks.push({ upid: upid("vzdump", "101", 41), node: "pve1", type: "vzdump", id: "101", user: "root@pam", starttime: now + 60, endtime: now + 120, status: "TASK ERROR: job failed with err -5 - Input/output error" });
	Object.assign(home.resources.find((r) => r.id === "node/pve2")!, { status: "online" });
	Object.assign(home.resources.find((r) => r.id === "storage/pve1/local")!, { disk: 93 * GiB });
	await clock.advance(3 * 60_000);
	await w.see("A backup of 101 on homelab failed: job failed with err -5 - Input/output error.");
	await w.see("pve2 is back online.");
	await w.see("local on pve1 is 93% full.");
	expect(await w.has("an old failure")).toBe(false);
	expect(await w.has("local-lvm on pve1 is")).toBe(false);
	expect(await w.has("/dev/sda on pve1: SMART says")).toBe(false);
	// A drive past where it runs hot, as the disks are next read: a hard drive past 55 °C.
	home.heat.c = 58;
	await clock.advance(30 * 60_000);
	await w.see("WDC WD40EFRX (sda) on pve1 is at 58 °C.");
	expect(await w.has("Samsung SSD 980 PRO 1TB (nvme0n1) on pve1 is at")).toBe(false);
});

// Back after its ticket lapsed (Swarm closed past two hours), a server
// with a second factor asks for a code where the page is, and carries on.
test("a lapsed sign-in asks for a code on the page", async (t) => {
	const lab = await proxmox(t, "lab");
	await t.set("servers", JSON.stringify([{ id: "s2", name: "lab", url: lab.url, certificate: "", auth: "password", who: USER }]));
	await t.set("secrets", JSON.stringify({ s2: { secret: PASSWORD, ticket: "PVE:lapsed", csrf: "old", at: Date.now() - 3 * 3600_000 } }));
	const w = await t.window();
	await w.click("Proxmox");
	await w.see("Sign in to lab again");
	await w.click("123456");
	await w.type(CODE);
	await w.screenshot("proxmox-signin-again");
	await w.click("Sign in");
	await w.see("Nodes of lab");
	// Its new ticket is kept, not asked for again.
	expect((await t.run("status")).stdout).toContain("cluster lab.");
});
