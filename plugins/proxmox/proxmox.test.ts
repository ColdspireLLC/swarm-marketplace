import { expect, test, type Request, type T } from "swarm/test";
import { configRows } from "./pve";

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
	const firewalls: Record<string, { enable: number; rev?: number; rules: { type: string; action: string; enable: number; proto?: string; dport?: string; source?: string; comment?: string }[] }> = {};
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
	// db's configuration, a container's; and the disks made, numbered on from those there.
	const dbCfg: Record<string, string | number> = { hostname: "db", cores: 2, memory: 2048, swap: 512, rootfs: "local-lvm:vm-101-disk-0,size=8G", net0: "name=eth0,bridge=vmbr0,hwaddr=BC:24:11:00:01:01,ip=dhcp,type=veth", ostype: "debian", unprivileged: 1, features: "nesting=1" };
	const disks = { n: 2 };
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
			const all = [{ storage: "local", type: "dir", content: "iso,backup,vztmpl", active: 1, total: 100 * GiB, avail: 60 * GiB }, { storage: "local-lvm", type: "lvmthin", content: "images,rootdir", active: 1, total: 100 * GiB, avail: 5 * GiB }, { storage: "pbs", type: "pbs", content: "backup", active: 1, shared: 1, total: 2000 * GiB, avail: 1500 * GiB }, { storage: "fast", type: "zfspool", content: "images,rootdir", active: 1, total: 900 * GiB, avail: 800 * GiB }];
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
			// As Proxmox: a change sent with the rules' digest is refused once they've changed since.
			const digest = `rev${f.rev ?? 0}`;
			const sent = req.method === "DELETE" ? new URLSearchParams(req.query).get("digest") : form.get("digest");
			if (sent && sent !== digest) return { status: 500, body: "" };
			if (req.method !== "GET") f.rev = (f.rev ?? 0) + 1;
			if (req.method === "POST") f.rules.unshift({ type: form.get("type")!, action: form.get("action")!, enable: 1, proto: form.get("proto") ?? undefined, dport: form.get("dport") ?? undefined, source: form.get("source") ?? undefined, comment: form.get("comment") ?? undefined });
			if (req.method === "PUT") f.rules[Number(fw[3])]!.enable = Number(form.get("enable"));
			if (req.method === "DELETE") f.rules.splice(Number(fw[3]), 1);
			return { json: { data: req.method === "GET" ? f.rules.map((r, pos) => ({ ...r, pos, digest })) : null } };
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
			if (kind === "iso") return { json: { data: content[1] === "local" ? [{ volid: "local:iso/debian-12.7.0-amd64-netinst.iso", size: 6.5e8, content: "iso" }, { volid: "local:iso/Win11_24H2_English_x64.iso", size: 5.8e9, content: "iso" }, { volid: "local:iso/virtio-win-0.1.266.iso", size: 7.1e8, content: "iso" }] : [] } };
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
			// As Proxmox: a running container's full copy only from a snapshot.
			if (cl[1] === "lxc" && from.status === "running" && form.get("full") === "1" && !form.get("snapname")) return { status: 500, json: { data: null, message: "Cannot do full clones on a running container without snapshots" } };
			resources.push({ ...from, id: `${cl[1]}/${form.get("newid")}`, vmid: Number(form.get("newid")), name: form.get("name") ?? form.get("hostname") ?? "", template: 0, status: "stopped" } as (typeof resources)[number]);
			return started(cl[1] === "qemu" ? "qmclone" : "vzclone", cl[2]!);
		}
		const mig = /^\/nodes\/pve1\/(qemu|lxc)\/(\d+)\/migrate$/.exec(p);
		if (mig && req.method === "POST") return started(mig[1] === "qemu" ? "qmigrate" : "vzmigrate", mig[2]!);
		if (p === "/nodes/pve1/qemu/100/config" && req.method === "PUT") return { json: { data: null } };
		// web-staging's and db's configurations change as Proxmox's do: a disk given as storage:size is made, a disk
		// taken out stays as an unused one (whose deletion deletes it), and an unused one given a slot again leaves its own.
		const cf = /^\/nodes\/pve1\/(qemu\/103|lxc\/101)\/config$/.exec(p);
		if (cf) {
			const cfg = cf[1] === "qemu/103" ? staging : dbCfg;
			if (req.method === "PUT" || req.method === "POST") {
				form.forEach((v, k) => {
					if (k === "delete") return;
					for (const u of Object.keys(cfg).filter((x) => /^unused\d+$/.test(x))) if (v.split(",")[0] === cfg[u]) delete cfg[u];
					const made = /^([\w-]+):(\d+)(,.*)?$/.exec(v);
					cfg[k] = made ? `${made[1]}:vm-${cf[1]!.split("/")[1]}-disk-${disks.n++},size=${made[2]}G${made[3] ?? ""}` : v;
				});
				for (const k of (form.get("delete") ?? "").split(",").filter(Boolean)) {
					const v = String(cfg[k] ?? "");
					// The host's own (a bind mount, a device passed through) leaves nothing behind.
					if (/^(scsi|virtio|sata|ide|mp)\d+$/.test(k) && !/media=cdrom|cloudinit/.test(v) && !v.startsWith("/")) cfg[`unused${Object.keys(cfg).filter((x) => /^unused/.test(x)).length}`] = v.split(",")[0]!;
					delete cfg[k];
				}
				return req.method === "POST" ? started("qmconfig", "103") : { json: { data: null } };
			}
			return { json: { data: cfg } };
		}
		if (p === "/nodes/pve1/qemu/103/move_disk" && req.method === "POST") {
			const key = form.get("disk")!;
			const [vol, ...rest] = String(staging[key]).split(",");
			if (form.get("delete") === "0") staging[`unused${Object.keys(staging).filter((x) => /^unused/.test(x)).length}`] = vol!;
			staging[key] = [`${form.get("storage")}:${vol!.split(":")[1]}`, ...rest].join(",");
			return started("qmmove", "103");
		}
		const gone = /^\/nodes\/pve1\/(qemu|lxc)\/(\d+)$/.exec(p);
		if (gone && req.method === "DELETE") {
			resources.splice(resources.findIndex((r) => r.vmid === Number(gone[2])), 1);
			return started(gone[1] === "qemu" ? "qmdestroy" : "vzdestroy", gone[2]!);
		}
		const tpl = /^\/nodes\/pve1\/(qemu|lxc)\/(\d+)\/template$/.exec(p);
		if (tpl && req.method === "POST") {
			Object.assign(resources.find((r) => r.vmid === Number(tpl[2]))!, { template: 1 });
			return started("qmtemplate", tpl[2]!);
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
		if (p === "/nodes/pve1/lxc/101/snapshot" && req.method === "POST") return started("vzsnapshot", "101");
		if (/^\/nodes\/pve1\/lxc\/101\/snapshot\/[^/]+$/.test(p) && req.method === "DELETE") return started("vzdelsnapshot", "101");
		const rb = /^\/nodes\/pve1\/qemu\/100\/snapshot\/([^/]+)\/rollback$/.exec(p);
		if (rb && req.method === "POST") return started("qmrollback", "100");
		const power = /^\/nodes\/pve1\/(qemu|lxc)\/(\d+)\/status\/(start|stop|shutdown|reboot|suspend|resume|reset)$/.exec(p);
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
	return Object.assign(srv, { tasks: clusterTasks, resources, firewalls, ha, heat, execs, staging, dbCfg, pciMaps });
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

	// Part of a name names none, even where it's part of one alone: it says which it could be.
	expect((await t.run("show", "we")).stderr).toContain("could be web (100), web-staging (103)");
	const part = await t.run("show", "staging");
	expect([part.code, part.stderr.includes("No VM or container is named staging: it could be web-staging (103).")]).toEqual([1, true]);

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
	// A running container, copied from a snapshot taken for it and deleted after.
	expect((await t.run("clone", "db", "--name", "db2", "--vmid", "120")).stdout).toContain("Made db2 (120) from db.");
	const ctClone = srv.requests.filter((r) => r.path.includes("/lxc/101/"));
	expect(ctClone.map((r) => `${r.method} ${r.path.replace(/^.*\/lxc\/101/, "")}`).filter((x) => !x.startsWith("GET"))).toEqual(["POST /snapshot", "POST /clone", "DELETE /snapshot/clone-120"]);
	expect(new URLSearchParams(ctClone.find((r) => r.path.endsWith("/clone"))!.body).get("snapname")).toBe("clone-120");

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
	// One deleted by its position says which it was, read with the rules' digest so it's never one moved into its place.
	await t.run("firewall-add", "web", "--proto", "udp", "--port", "53");
	expect((await t.run("firewall-delete", "1", "web")).stdout).toContain("Deleted rule 1: In ACCEPT tcp port 443 # https.");
	expect(srv.requests.filter((r) => r.method === "DELETE" && r.path.endsWith("/firewall/rules/1")).at(-1)!.query).toContain("digest=rev");
	expect((await t.run("firewall-delete", "9", "web")).stderr).toContain("No rule is at 9: 0 to 0.");
	await t.run("firewall-delete", "0", "web");
	await t.run("firewall-add", "web", "--proto", "tcp", "--port", "443", "--comment", "https");
	expect((await t.run("suspend", "db")).stderr).toContain("db is a container: only a VM pauses.");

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

test("a guest's hardware from the command line: disks, drives, networks, boot order, settings, its end", async (t) => {
	const srv = await proxmox(t);
	await t.set("servers", JSON.stringify([tokenServer("s1", "homelab", srv.url)]));
	await t.set("secrets", JSON.stringify({ s1: { secret: SECRET } }));
	const st = srv.staging;

	expect((await t.run("disks", "web-staging")).stdout).toContain("ide2       Cloud-init drive  local-lvm:vm-103-cloudinit");
	// A disk made by a task, on the node's first LVM storage; an I/O thread only where its controller takes one.
	expect((await t.run("disk-add", "web-staging", "50G", "--discard", "--no-backup")).stdout).toContain("Added disk scsi2, 50 GiB on local-lvm, to web-staging.");
	expect(st.scsi2).toBe("local-lvm:vm-103-disk-2,size=50G,discard=on,backup=0");
	expect((await t.run("disk-add", "web-staging", "half")).stderr).toContain("half isn't a size");
	await t.run("disk-set", "web-staging", "scsi2", "--backup", "yes", "--ssd", "yes");
	expect(st.scsi2).toBe("local-lvm:vm-103-disk-2,size=50G,discard=on,ssd=1");
	expect((await t.run("disk-set", "web-staging", "scsi2", "--iothread", "yes")).stderr).toContain("An I/O thread needs VirtIO");
	// Moved with its copy kept; detached; an unused disk deleted, another attached again.
	await t.run("disk-move", "web-staging", "scsi2", "fast", "--keep");
	expect([st.scsi2, st.unused0]).toEqual(["fast:vm-103-disk-2,size=50G,discard=on,ssd=1", "local-lvm:vm-103-disk-2"]);
	expect((await t.run("disk-detach", "web-staging", "scsi1")).stdout).toContain("local-lvm:vm-103-disk-1 is kept as an unused disk.");
	expect(st.unused1).toBe("local-lvm:vm-103-disk-1");
	expect((await t.run("disk-delete", "web-staging", "scsi0")).stderr).toContain("isn't an unused disk");
	await t.run("disk-delete", "web-staging", "unused0");
	expect("unused0" in st).toBe(false);
	expect((await t.run("disk-attach", "web-staging", "unused1", "--bus", "virtio")).stdout).toContain("as virtio0.");
	expect([st.virtio0, "unused1" in st]).toEqual(["local-lvm:vm-103-disk-1,iothread=1", false]);

	// An ISO in a new drive (its cloud-init drive has ide2), then out.
	expect((await t.run("cdrom", "web-staging", "debian")).stdout).toContain("Put debian-12.7.0-amd64-netinst.iso in web-staging's ide0.");
	expect(st.ide0).toBe("local:iso/debian-12.7.0-amd64-netinst.iso,media=cdrom");
	await t.run("cdrom", "web-staging", "eject");
	expect(st.ide0).toBe("none,media=cdrom");
	// Another drive beside it, for a second ISO, leaving it as it was.
	expect((await t.run("cdrom", "web-staging", "debian", "--add")).stdout).toContain("in web-staging's ide1.");
	expect([st.ide0, st.ide1]).toEqual(["none,media=cdrom", "local:iso/debian-12.7.0-amd64-netinst.iso,media=cdrom"]);
	await t.run("drive-remove", "web-staging", "ide1");

	// Networks: one added on another bridge and VLAN; one disconnected and limited, its MAC kept; bad values refused.
	await t.run("net-add", "web-staging", "--bridge", "vmbr1", "--vlan", "20");
	expect(st.net1).toBe("virtio,bridge=vmbr1,tag=20,firewall=1");
	await t.run("net-set", "web-staging", "net0", "--link", "down", "--rate", "50");
	expect(st.net0).toBe("virtio=BC:24:11:12:34:56,bridge=vmbr0,rate=50,link_down=1");
	expect((await t.run("net-set", "web-staging", "net0", "--vlan", "5000")).stderr).toContain("5000 isn't a VLAN");
	expect((await t.run("net-set", "web-staging", "net0", "--ip", "dhcp")).stderr).toContain("--ip is a container's");
	await t.run("net-remove", "web-staging", "net1");
	expect("net1" in st).toBe(false);
	// A container's: a static address with its gateway, and a mount point.
	await t.run("net-add", "db", "--ip", "10.0.0.5/24", "--gw", "10.0.0.1");
	expect(srv.dbCfg.net1).toBe("name=eth1,bridge=vmbr0,firewall=1,ip=10.0.0.5/24,gw=10.0.0.1");
	expect((await t.run("net-add", "db", "--gw", "10.0.0.1")).stderr).toContain("A gateway goes with a static address.");
	expect((await t.run("disk-add", "db", "16")).stderr).toContain("--path /mnt/data");
	await t.run("disk-add", "db", "16", "--path", "/srv/data");
	expect(srv.dbCfg.mp0).toBe("local-lvm:vm-101-disk-3,size=16G,mp=/srv/data,backup=1");
	await t.run("set", "db", "--keyctl", "yes", "--swap", "1024");
	expect([srv.dbCfg.features, srv.dbCfg.swap]).toEqual(["nesting=1,keyctl=1", "1024"]);
	// A folder of the host's, bind-mounted: on no storage, it neither grows nor moves, and taking it out leaves nothing.
	srv.dbCfg.mp5 = "/mnt/media,mp=/media";
	expect((await t.run("disk-move", "db", "mp5", "local-lvm")).stderr).toContain("the host's /mnt/media, on no storage");
	expect((await t.run("resize-disk", "db", "+1G", "--disk", "mp5")).stderr).toContain("has no disk mp5");
	expect((await t.run("disk-detach", "db", "mp5")).stdout).toContain("the host's /mnt/media stays as it is.");
	expect(Object.keys(srv.dbCfg).filter((k) => /^(mp5|unused)/.test(k))).toEqual([]);
	// Its cores' limit taken off: it may use all its node's.
	await t.run("set", "db", "--cores", "0");
	expect("cores" in srv.dbCfg).toBe(false);
	expect(configRows("lxc", srv.dbCfg)[0]).toEqual({ label: "CPU", value: "All its node's cores" });
	srv.dbCfg.cores = 2;

	// The boot order, read and set.
	expect((await t.run("boot-order", "web-staging")).stdout).toContain("web-staging boots from: scsi0, net0");
	await t.run("boot-order", "web-staging", "virtio0", "ide0", "net0");
	expect(st.boot).toBe("order=virtio0;ide0;net0");
	expect((await t.run("boot-order", "web-staging", "scsi9")).stderr).toContain("scsi9 isn't a device it can boot from");

	// Its settings; protected, it isn't deleted.
	await t.run("set", "web-staging", "--sockets", "2", "--cpu-type", "host", "--protection", "yes", "--start-order", "2", "--notes", "Staging, for **web**.");
	expect([st.sockets, st.cpu, st.protection, st.startup, st.description]).toEqual(["2", "host", "1", "order=2", "Staging, for **web**."]);
	expect((await t.run("set", "db", "--sockets", "2")).stderr).toContain("--sockets is a VM's");
	expect((await t.run("destroy", "web-staging")).stderr).toContain("web-staging is protected");
	await t.run("set", "web-staging", "--protection", "no");
	expect((await t.run("destroy", "web-staging")).stdout).toContain("Deleted web-staging (103).");
	const del = srv.requests.find((r) => r.method === "DELETE" && r.path.endsWith("/qemu/103"))!;
	expect(new URLSearchParams(del.query).get("purge")).toBe("1");
	expect(srv.resources.some((r) => r.vmid === 103)).toBe(false);

	// A VM reset; a stopped one made a template, a running one not.
	expect((await t.run("reset", "web")).stdout).toContain("web (100) reset.");
	expect((await t.run("template", "web")).stderr).toContain("web is running: shut it down first.");
	expect((await t.run("template", "windows")).stdout).toContain("Made windows (102) a template.");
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
	await w.see("Disk scsi0, 32.0 GiB");
	await w.see("local-lvm:vm-100-disk-0 · I/O thread");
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
	await w.click("More actions");
	await w.click("Edit…");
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

// web-staging's Hardware tab, each part changed where it shows, and the VM
// deleted at its end, once its name's typed.
test("a VM's hardware, changed on its page, and the VM deleted", async (t) => {
	const srv = await proxmox(t);
	const st = srv.staging;
	await t.set("servers", JSON.stringify([tokenServer("s1", "homelab", srv.url)]));
	await t.set("secrets", JSON.stringify({ s1: { secret: SECRET } }));
	const w = await t.window();
	// Tall enough for its options and notes too.
	await w.resize(1440, 1800);
	await w.click("Proxmox");
	await w.click("VMs & containers");
	await w.click("web-staging, Stopped");
	await w.click("Hardware");
	await w.see("Disks and drives");
	await w.see("Cloud-init drive ide2");
	await w.screenshot("proxmox-hardware");
	await w.dark(true);
	await w.screenshot("proxmox-hardware-dark");
	await w.dark(false);

	// A disk added, on the storage it picks; another grown; one detached, then deleted.
	await w.click("Add drive");
	await w.click("Disk…");
	await w.see("As scsi2.");
	await w.see("local-lvm (5.0 GiB free)");
	await w.screenshot("proxmox-add-disk");
	await w.click("Add");
	await w.see("Added a 32 GiB disk to web-staging.");
	expect(st.scsi2).toBe("local-lvm:vm-103-disk-2,size=32G,discard=on");
	await w.click("Act on scsi1");
	await w.click("Grow…");
	await w.see("From 100 GiB to 108 GiB.");
	await w.screenshot("proxmox-grow-disk");
	await w.click("Grow");
	await w.see("Grew web-staging's scsi1 by 8 GiB.");
	expect(st.scsi1).toBe("local-lvm:vm-103-disk-1,size=108G");
	// Or to a size, the math done: what's typed off the arrows' steps stays.
	await w.click("Act on scsi1");
	await w.click("Grow…");
	await w.click("To a size");
	await w.see("8.0 GiB more than its 108 GiB.");
	await w.click("scsi1's new size");
	await w.key("Mod+A");
	await w.type("512");
	await w.key("Enter");
	await w.see("404 GiB more than its 108 GiB.");
	// More than its thin storage has free: it says so, and still grows it.
	await w.see("local-lvm has 5.0 GiB free: the disk grows, but the storage fills once more than that is written to it.");
	await w.screenshot("proxmox-grow-disk-to");
	await w.resize(390, 844);
	await w.screenshot("proxmox-grow-disk-to-phone");
	await w.resize(1440, 1800);
	await w.click("Grow");
	await w.see("Grew web-staging's scsi1 to 512 GiB.");
	expect(st.scsi1).toBe("local-lvm:vm-103-disk-1,size=512G");
	await w.click("Act on scsi1");
	await w.click("Move to another storage…");
	await w.see("From local-lvm, 512 GiB.");
	await w.screenshot("proxmox-move-disk");
	await w.click("Move");
	await w.see("Moved web-staging's scsi1 to fast.");
	expect(st.scsi1).toBe("fast:vm-103-disk-1,size=512G");
	await w.click("Act on scsi2");
	await w.click("Detach…");
	await w.see("Detach scsi2 from web-staging?");
	await w.click("Detach");
	await w.see("Unused disk unused0");
	await w.see("Unused");
	await w.click("Act on unused0");
	await w.click("Delete…");
	await w.click("Delete disk");
	await w.gone("Unused disk unused0");
	expect(Object.keys(st).filter((k) => /^(scsi2|unused)/.test(k))).toEqual([]);

	// A network added on a VLAN; the first disconnected.
	await w.click("Add network");
	await w.see("Add a network to web-staging");
	await w.click("None");
	await w.type("30");
	await w.screenshot("proxmox-add-net");
	await w.click("Add");
	await w.see("Added net1 to web-staging.");
	expect(st.net1).toBe("virtio,bridge=vmbr0,tag=30,firewall=1");
	await w.click("Act on net0");
	await w.click("Disconnect…");
	await w.click("Disconnect");
	await w.see("Disconnected");
	expect(st.net0).toBe("virtio=BC:24:11:12:34:56,bridge=vmbr0,link_down=1");

	// Its cloud-init: a user and a static address.
	await w.click("Edit cloud-init");
	await w.click("The image's default");
	await w.type("coldspire");
	await w.click("Static");
	await w.click("192.168.1.20/24");
	await w.type("10.0.0.9/24");
	await w.screenshot("proxmox-cloud-init");
	await w.click("Save");
	await w.see("Saved web-staging's cloud-init.");
	expect([st.ciuser, st.ipconfig0]).toEqual(["coldspire", "ip=10.0.0.9/24"]);

	// Its processor, and what it boots from.
	await w.click("Edit processor and memory");
	await w.click("More: Sockets");
	await w.see("4 in all.");
	await w.click("Save");
	await w.see("Saved web-staging's processor and memory.");
	expect(st.sockets).toBe("2");
	await w.click("Change");
	await w.see("What web-staging boots from");
	await w.click("Move net0 up");
	await w.screenshot("proxmox-boot-order");
	await w.click("Save");
	await w.see("web-staging boots from net0, scsi0.");
	expect(st.boot).toBe("order=net0;scsi0");

	// The node's GPU passed through, its machine made q35 for PCI-Express; windows passes it with a ROM file a token
	// can't set, so it says so, and attaches it only once that's ticked.
	await w.click("Pass through");
	await w.see("Raphael [Radeon 610M] (GPU) · 0000:c4:00.0 · in windows (102)");
	await w.click("Switch its machine to q35, which PCI-Express needs");
	await w.click("Pass it through");
	await w.see("only root@pam may set a ROM file");
	expect([st.machine, "hostpci0" in st]).toEqual(["q35", false]);
	await w.click("Attach it without the ROM file (starting it may take the host down)");
	await w.screenshot("proxmox-pci");
	await w.click("Pass it through");
	await w.see("Passed Raphael [Radeon 610M] through to web-staging.");
	expect(st.hostpci0).toBe("mapping=radeon-610m,pcie=1");
	await w.see("hostpci0, mapping radeon-610m");

	// Protected, it can't be deleted; unprotected, its name typed, it is, and the pane goes.
	await w.click("Protect web-staging from being deleted");
	await w.see("Protected web-staging.");
	expect(st.protection).toBe("1");
	await w.click("More actions");
	await w.click("Delete…");
	await w.see("web-staging is protected: turn its protection off first.");
	await w.click("Keep it");
	await w.click("Protect web-staging from being deleted");
	await w.see("web-staging is no longer protected.");
	await w.click("More actions");
	await w.click("Delete…");
	await w.see("Type web-staging to delete it");
	await w.type("web-stagin");
	await w.screenshot("proxmox-delete");
	expect(await w.has("Delete web-staging?")).toBe(true);
	await w.type("g");
	await w.click("Delete web-staging");
	await w.see("Deleted web-staging (103).");
	expect(srv.resources.some((r) => r.vmid === 103)).toBe(false);
	await w.gone("Disks and drives");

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

// A Windows VM, from its ISO: made as Proxmox's wizard makes one, UEFI on q35 with an EFI disk and a TPM, which
// Windows 11's setup refuses to install without, and virtio-win's ISO beside it for the disk's driver.
test("a Windows VM from its ISO: UEFI, a TPM, its drivers", async (t) => {
	const srv = await proxmox(t);
	await t.set("servers", JSON.stringify([tokenServer("s1", "homelab", srv.url)]));
	await t.set("secrets", JSON.stringify({ s1: { secret: SECRET } }));
	const w = await t.window();
	await w.resize(1440, 1000);
	await w.click("Proxmox");
	await w.see("Nodes of homelab");
	await w.click("New");
	await w.click("New virtual machine…");
	// Its name has the keyboard as it opens.
	await w.see("No ISO yet");
	await w.type("win11");
	await w.click("No ISO yet");
	await w.click("Win11_24H2_English_x64.iso");
	// Windows: 4 GiB and 64 GiB at least, its drivers' ISO found, and more disk than its thin storage has free said.
	await w.see("In a second CD/DVD drive: Windows' setup sees the disk once it loads the driver from it (vioscsi).");
	await w.see("local-lvm has 5.0 GiB free: the disk is made, but the storage fills once more than that is written to it.");
	await w.screenshot("proxmox-new-windows");
	await w.click("Create");
	await w.see("Created win11 (104), and started it.");
	const vm = new URLSearchParams(srv.requests.find((r) => r.method === "POST" && r.path.endsWith("/nodes/pve1/qemu"))!.body);
	expect(Object.fromEntries(["ostype", "bios", "machine", "efidisk0", "tpmstate0", "ide0", "ide2", "memory", "scsi0"].map((k) => [k, vm.get(k)]))).toEqual({
		ostype: "win11",
		bios: "ovmf",
		machine: "q35",
		efidisk0: "local-lvm:1,efitype=4m,pre-enrolled-keys=1",
		tpmstate0: "local-lvm:1,version=v2.0",
		ide0: "local:iso/virtio-win-0.1.266.iso,media=cdrom",
		ide2: "local:iso/Win11_24H2_English_x64.iso,media=cdrom",
		memory: "4096",
		scsi0: "local-lvm:64,iothread=1",
	});

	// The same from the command line: Windows as its ISO's name says, its drivers found; Linux none of it.
	expect((await t.run("create", "vm", "win2", "--iso", "Win11", "--vmid", "110")).stdout).toContain("Made win2 (110) on pve1.");
	const cli = new URLSearchParams(srv.requests.filter((r) => r.method === "POST" && r.path.endsWith("/nodes/pve1/qemu")).at(-1)!.body);
	expect([cli.get("ostype"), cli.get("bios"), cli.get("tpmstate0"), cli.get("ide0")]).toEqual(["win11", "ovmf", "local-lvm:1,version=v2.0", "local:iso/virtio-win-0.1.266.iso,media=cdrom"]);
	await t.run("create", "vm", "deb", "--iso", "debian", "--vmid", "111");
	const linux = new URLSearchParams(srv.requests.filter((r) => r.method === "POST" && r.path.endsWith("/nodes/pve1/qemu")).at(-1)!.body);
	expect([linux.get("ostype"), linux.get("bios"), linux.get("efidisk0"), linux.get("ide0")]).toEqual(["l26", null, null, null]);
});

// A container's Hardware: a folder of the host's bind-mounted, which neither grows nor moves and is only taken out,
// and no cores set, which is all its node's, set back to some and to all again.
test("a container's bind mount, and all its node's cores", async (t) => {
	const srv = await proxmox(t);
	srv.dbCfg.mp0 = "/mnt/media,mp=/media";
	delete srv.dbCfg.cores;
	await t.set("servers", JSON.stringify([tokenServer("s1", "homelab", srv.url)]));
	await t.set("secrets", JSON.stringify({ s1: { secret: SECRET } }));
	const w = await t.window();
	await w.resize(1440, 1000);
	await w.click("Proxmox");
	await w.click("VMs & containers");
	await w.click("db, Running");
	await w.click("Hardware");
	await w.see("All pve1's cores");
	await w.see("The host's /mnt/media · at /media");
	await w.click("Act on mp0");
	await w.see("Remove…");
	expect(await w.has("Grow…")).toBe(false);
	await w.screenshot("proxmox-bind-mount");
	await w.click("Remove…");
	await w.see("The host's folder /mnt/media stays as it is, with what's in it: only db's mount of it goes. It's running: it lets go of it when it can.");
	await w.click("Remove");
	await w.see("Took mp0 out of db.");
	expect(Object.keys(srv.dbCfg).filter((k) => /^(mp0|unused)/.test(k))).toEqual([]);

	await w.click("Edit processor and memory");
	await w.click("All pve1's cores, as many as it has");
	await w.see("Cores");
	await w.screenshot("proxmox-container-cores");
	await w.click("Save");
	await w.see("Saved db's processor and memory.");
	expect(srv.dbCfg.cores).toBe("16");
	await w.click("Edit processor and memory");
	await w.click("All pve1's cores, as many as it has");
	await w.click("Save");
	await t.until(() => !("cores" in srv.dbCfg), { what: "its cores taken off" });
	await w.gone("All pve1's cores, as many as it has");
	await w.see("All pve1's cores");
});
