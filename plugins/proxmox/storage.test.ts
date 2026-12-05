import { expect, test, type Request, type T } from "swarm/test";

// A storage's contents, files downloaded to it, volumes deleted, and the
// backup schedules, against a fake Proxmox of their own: its disks are
// one each way a disk can be used or not (a guest's, left unused, only in
// a snapshot, of a guest the token can't see, of no guest, of a guest that
// doesn't refer to it), and its tasks end as soon as they're asked about.

const TOKEN_ID = "root@pam!swarm";
const SECRET = "11111111-2222-3333-4444-555555555555";
const GiB = 1024 ** 3;
const now = Math.floor(Date.now() / 1000);

type Vol = { volid: string; content: string; size: number; format: string; ctime?: number; vmid?: number };

async function proxmox(t: T) {
	const resources = [
		{ id: "node/pve1", type: "node", node: "pve1", status: "online", maxcpu: 8, maxmem: 32 * GiB },
		{ id: "node/pve2", type: "node", node: "pve2", status: "online", maxcpu: 8, maxmem: 32 * GiB },
		{ id: "qemu/100", type: "qemu", node: "pve1", vmid: 100, name: "web", status: "running", maxmem: 4 * GiB },
		{ id: "lxc/101", type: "lxc", node: "pve1", vmid: 101, name: "db", status: "running", maxmem: 2 * GiB },
		{ id: "qemu/102", type: "qemu", node: "pve2", vmid: 102, name: "windows", status: "stopped", maxmem: 8 * GiB },
		{ id: "qemu/103", type: "qemu", node: "pve1", vmid: 103, name: "app", status: "stopped", maxmem: 2 * GiB },
		{ id: "storage/pve1/local", type: "storage", node: "pve1", storage: "local", status: "available", plugintype: "dir", content: "iso,vztmpl,backup", disk: 40 * GiB, maxdisk: 100 * GiB },
		{ id: "storage/pve1/local-lvm", type: "storage", node: "pve1", storage: "local-lvm", status: "available", plugintype: "lvmthin", content: "images,rootdir", disk: 60 * GiB, maxdisk: 100 * GiB },
		{ id: "storage/pve1/pbs", type: "storage", node: "pve1", storage: "pbs", status: "available", plugintype: "pbs", content: "backup", shared: 1, disk: 500 * GiB, maxdisk: 2000 * GiB },
		{ id: "storage/pve2/pbs", type: "storage", node: "pve2", storage: "pbs", status: "available", plugintype: "pbs", content: "backup", shared: 1, disk: 500 * GiB, maxdisk: 2000 * GiB },
	];
	const volumes: Record<string, Vol[]> = {
		local: [
			{ volid: "local:iso/debian-12.7.0-amd64-netinst.iso", content: "iso", size: 6.5e8, format: "iso", ctime: now - 40 * 86400 },
			{ volid: "local:iso/ubuntu-24.04.1-live-server-amd64.iso", content: "iso", size: 2.7e9, format: "iso", ctime: now - 9 * 86400 },
			{ volid: "local:vztmpl/debian-12-standard_12.7-1_amd64.tar.zst", content: "vztmpl", size: 1.2e8, format: "tzst", ctime: now - 30 * 86400 },
			{ volid: "local:backup/vzdump-qemu-100-2026_12_01-02_00_01.vma.zst", content: "backup", size: 3 * GiB, format: "vma.zst", ctime: now - 4 * 86400, vmid: 100 },
		],
		"local-lvm": [
			{ volid: "local-lvm:vm-100-disk-0", content: "images", size: 32 * GiB, format: "raw", vmid: 100 },
			{ volid: "local-lvm:vm-100-disk-1", content: "images", size: 10 * GiB, format: "raw", vmid: 100 },
			{ volid: "local-lvm:vm-101-disk-0", content: "rootdir", size: 8 * GiB, format: "raw", vmid: 101 },
			{ volid: "local-lvm:vm-103-disk-1", content: "images", size: 20 * GiB, format: "raw", vmid: 103 },
			{ volid: "local-lvm:vm-103-disk-2", content: "images", size: 4 * GiB, format: "raw", vmid: 103 },
			{ volid: "local-lvm:vm-105-disk-0", content: "images", size: 16 * GiB, format: "raw", vmid: 105 },
			{ volid: "local-lvm:vm-107-disk-0", content: "images", size: 12 * GiB, format: "raw", vmid: 107 },
		],
	};
	const configs: Record<string, Record<string, string | number>> = {
		"qemu/100": { name: "web", scsi0: "local-lvm:vm-100-disk-0,size=32G", unused0: "local-lvm:vm-100-disk-1", ide2: "local:iso/debian-12.7.0-amd64-netinst.iso,media=cdrom" },
		"lxc/101": { hostname: "db", rootfs: "local-lvm:vm-101-disk-0,size=8G" },
		"qemu/102": { name: "windows", scsi0: "pve2-lvm:vm-102-disk-0,size=64G" },
		"qemu/103": { name: "app", scsi0: "local-lvm:vm-103-disk-0,size=8G", parent: "pre" },
	};
	const jobs: Record<string, string | number>[] = [{ id: "backup-a1b2c3d4-e5f6", type: "vzdump", schedule: "sun 01:00", all: 1, exclude: "102", storage: "pbs", mode: "snapshot", "prune-backups": "keep-last=3,keep-weekly=4", enabled: 1, "notes-template": "{{guestname}}" }];
	const APPLIANCES = [
		{ template: "debian-12-standard_12.7-1_amd64.tar.zst", package: "debian-12-standard", version: "12.7-1", section: "system", headline: "Debian 12 (standard)", os: "debian-12" },
		{ template: "alpine-3.20-default_20240908_amd64.tar.xz", package: "alpine-3.20-default", version: "20240908", section: "system", headline: "Alpine Linux 3.20", os: "alpine" },
		{ template: "debian-12-turnkey-wordpress_18.1-1_amd64.tar.gz", package: "turnkey-wordpress", version: "18.1-1", section: "turnkeylinux", headline: "TurnKey WordPress", os: "debian-12" },
	];
	const tasks = new Map<string, string>();
	let n = 1;
	let made = 0;
	const started = (node: string, type: string, id: string) => {
		const u = `UPID:${node}:0000${n}:00ABCDEF:${(now + n++).toString(16).toUpperCase()}:${type}:${id}:root@pam:`;
		tasks.set(u, "OK");
		return { json: { data: u } };
	};
	const fresh = (form: URLSearchParams) => Object.fromEntries([...(form as unknown as Iterable<[string, string]>)].filter(([k]) => k !== "delete"));
	const covered = () => {
		const ids = new Set<number>();
		for (const j of jobs) {
			const guests = resources.filter((r) => r.vmid !== undefined);
			if (Number(j.all) === 1) for (const g of guests) if (!String(j.exclude ?? "").split(",").includes(String(g.vmid))) ids.add(g.vmid!);
			for (const v of String(j.vmid ?? "").split(",").filter(Boolean)) ids.add(Number(v));
		}
		return ids;
	};
	const srv = await t.server((req: Request) => {
		const p = req.path.replace(/^\/api2\/json/, "");
		const q = new URLSearchParams(req.query);
		const form = new URLSearchParams(req.body);
		if (req.headers["authorization"] !== `PVEAPIToken=${TOKEN_ID}=${SECRET}`) return { status: 401, body: "" };
		if (p === "/version") return { json: { data: { version: "8.3.0" } } };
		if (p === "/cluster/resources") return { json: { data: resources } };
		if (p === "/cluster/status") return { json: { data: [{ type: "cluster", name: "homelab", quorate: 1, nodes: 2 }] } };
		if (p === "/cluster/tasks") return { json: { data: [] } };
		if (p === "/cluster/ha/status/current" || p === "/cluster/ha/resources") return { json: { data: [] } };
		// A vmid taken by a guest this token can't see.
		if (p === "/cluster/nextid") return q.get("vmid") === "107" ? { status: 400, body: JSON.stringify({ errors: { vmid: "VM 107 already exists" } }) } : { json: { data: q.get("vmid") ?? "104" } };
		const storageList = /^\/nodes\/(pve1|pve2)\/storage$/.exec(p);
		if (storageList) {
			const all = [{ storage: "local", type: "dir", content: "iso,vztmpl,backup", active: 1 }, { storage: "local-lvm", type: "lvmthin", content: "images,rootdir", active: 1 }, { storage: "pbs", type: "pbs", content: "backup", active: 1, shared: 1 }];
			const want = q.get("content");
			return { json: { data: all.filter((s) => !want || s.content.split(",").includes(want)) } };
		}
		const content = /^\/nodes\/pve1\/storage\/([^/]+)\/content(?:\/(.+))?$/.exec(p);
		if (content) {
			const list = (volumes[content[1]!] ??= []);
			if (req.method === "DELETE") {
				list.splice(list.findIndex((v) => v.volid === decodeURIComponent(content[2]!)), 1);
				return started("pve1", "imgdel", "");
			}
			const kind = q.get("content");
			return { json: { data: list.filter((v) => !kind || v.content === kind) } };
		}
		// What each guest has, as it is and as its pending changes will have it.
		const pending = /^\/nodes\/(pve1|pve2)\/(qemu|lxc)\/(\d+)\/pending$/.exec(p);
		if (pending) return { json: { data: Object.entries(configs[`${pending[2]}/${pending[3]}`]!).map(([key, value]) => ({ key, value })) } };
		const cfg = /^\/nodes\/(pve1|pve2)\/(qemu|lxc)\/(\d+)\/config$/.exec(p);
		if (cfg) {
			const c = configs[`${cfg[2]}/${cfg[3]}`]!;
			if (req.method === "PUT") {
				for (const k of (form.get("delete") ?? "").split(",").filter(Boolean)) {
					// An unused disk deleted from the configuration goes from its storage too.
					const vol = String(c[k] ?? "").split(",")[0]!;
					if (/^unused/.test(k)) volumes["local-lvm"]!.splice(volumes["local-lvm"]!.findIndex((v) => v.volid === vol), 1);
					delete c[k];
				}
				return { json: { data: null } };
			}
			return { json: { data: c } };
		}
		if (p === "/nodes/pve1/qemu/103/snapshot") return { json: { data: [{ name: "pre", snaptime: now - 86400 }, { name: "current", running: 0 }] } };
		if (p === "/nodes/pve1/qemu/103/snapshot/pre/config") return { json: { data: { name: "app", scsi0: "local-lvm:vm-103-disk-0,size=8G", scsi1: "local-lvm:vm-103-disk-1,size=20G" } } };
		if (p === "/nodes/pve1/query-url-metadata") return { json: { data: { filename: "alpine-virt-3.20.3-x86_64.iso", size: 63 * 1024 * 1024, mimetype: "application/x-iso9660-image" } } };
		const dl = /^\/nodes\/pve1\/storage\/([^/]+)\/download-url$/.exec(p);
		if (dl && req.method === "POST") {
			volumes[dl[1]!]!.push({ volid: `${dl[1]}:${form.get("content")}/${form.get("filename")}`, content: form.get("content")!, size: 63 * 1024 * 1024, format: "iso", ctime: now });
			return started("pve1", "download", dl[1]!);
		}
		if (p === "/nodes/pve1/aplinfo") {
			if (req.method === "POST") {
				volumes[form.get("storage")!]!.push({ volid: `${form.get("storage")}:vztmpl/${form.get("template")}`, content: "vztmpl", size: 1e8, format: "tzst", ctime: now });
				return started("pve1", "download", form.get("storage")!);
			}
			return { json: { data: APPLIANCES } };
		}
		if (p === "/cluster/backup") {
			if (req.method === "POST") {
				jobs.push({ id: `backup-new${++made}`, type: "vzdump", ...fresh(form) });
				return { json: { data: null } };
			}
			return { json: { data: jobs } };
		}
		const job = /^\/cluster\/backup\/([^/]+)$/.exec(p);
		if (job) {
			const at = jobs.findIndex((j) => j.id === decodeURIComponent(job[1]!));
			if (at < 0) return { status: 404, body: JSON.stringify({ message: "no such job" }) };
			if (req.method === "DELETE") jobs.splice(at, 1);
			if (req.method === "PUT") {
				Object.assign(jobs[at]!, fresh(form));
				for (const k of (form.get("delete") ?? "").split(",").filter(Boolean)) delete jobs[at]![k];
			}
			return { json: { data: req.method === "GET" ? jobs[at] : null } };
		}
		if (p === "/cluster/backup-info/not-backed-up") {
			const ids = covered();
			return { json: { data: resources.filter((r) => r.vmid !== undefined && !ids.has(r.vmid)).map((r) => ({ vmid: r.vmid, name: r.name, type: r.type })) } };
		}
		const dump = /^\/nodes\/(pve1|pve2)\/vzdump$/.exec(p);
		if (dump && req.method === "POST") return started(dump[1]!, "vzdump", "");
		const ts = /^\/nodes\/(pve1|pve2)\/tasks\/([^/]+)\/status$/.exec(p);
		if (ts) {
			const exit = tasks.get(decodeURIComponent(ts[2]!));
			return exit === undefined ? { status: 500, body: "" } : { json: { data: { status: "stopped", exitstatus: exit } } };
		}
		return { status: 501, body: "" };
	});
	return Object.assign(srv, { volumes, configs, jobs });
}

async function connected(t: T) {
	const srv = await proxmox(t);
	await t.set("servers", JSON.stringify([{ id: "s1", name: "homelab", url: srv.url, certificate: "", auth: "token", who: TOKEN_ID }]));
	await t.set("secrets", JSON.stringify({ s1: { secret: SECRET } }));
	return srv;
}

const formOf = (srv: { requests: Request[] }, method: string, path: string) => new URLSearchParams(srv.requests.filter((r) => r.method === method && r.path === `/api2/json${path}`).at(-1)!.body);

test("the command line: a storage's contents, downloads, deletes, and backup schedules", async (t) => {
	const srv = await connected(t);

	// Each disk image's guest, and which no one uses.
	const content = JSON.parse((await t.run("content", "local-lvm", "--json")).stdout) as { node: string; volumes: { volid: string; use: string; orphaned: boolean; key: string | null }[] };
	expect(content.node).toBe("pve1");
	expect(Object.fromEntries(content.volumes.map((v) => [v.volid.replace("local-lvm:", ""), [v.use, v.orphaned]]))).toEqual({
		"vm-100-disk-0": ["used", false],
		"vm-100-disk-1": ["unused", true],
		"vm-101-disk-0": ["used", false],
		"vm-103-disk-1": ["snapshot", false],
		"vm-103-disk-2": ["loose", true],
		"vm-105-disk-0": ["none", true],
		"vm-107-disk-0": ["hidden", false],
	});
	expect((await t.run("content", "local-lvm")).stdout).toMatch(/local-lvm:vm-105-disk-0 +16\.0 GiB +raw +No guest is 105 +\[orphaned\]/);

	// A download takes the name its server gives, is checked by its checksum, and follows its task.
	const sum = "a".repeat(64);
	const dl = await t.run("download", "https://dl-cdn.example.org/alpine/latest", "--storage", "local", "--checksum", `sha256:${sum}`);
	expect(dl.stdout).toContain("Downloaded alpine-virt-3.20.3-x86_64.iso to local.");
	const sent = formOf(srv, "POST", "/nodes/pve1/storage/local/download-url");
	expect([sent.get("url"), sent.get("content"), sent.get("filename"), sent.get("checksum"), sent.get("checksum-algorithm"), sent.get("verify-certificates")]).toEqual(["https://dl-cdn.example.org/alpine/latest", "iso", "alpine-virt-3.20.3-x86_64.iso", sum, "sha256", null]);
	expect((await t.run("download", "https://example.org/x.iso", "--storage", "local", "--checksum", "sha256:abc")).stderr).toContain("A sha256 checksum is 64 hex digits.");
	expect((await t.run("download", "https://example.org/x.iso", "--storage", "local-lvm")).stderr).toContain("local-lvm doesn't hold ISO images: local does.");

	expect((await t.run("appliance-download", "debian-12-standard", "--storage", "local")).stdout).toContain("Downloaded debian-12-standard_12.7-1_amd64.tar.zst to local.");
	expect(formOf(srv, "POST", "/nodes/pve1/aplinfo").get("template")).toBe("debian-12-standard_12.7-1_amd64.tar.zst");
	expect((await t.run("appliance-download", "debian", "--storage", "local")).stderr).toContain("debian could be");

	// Never a disk something uses, nor an ISO a VM has in its CD drive; an orphan goes, an unused one with its line of the configuration.
	const inUse = await t.run("volume-delete", "local-lvm:vm-100-disk-0");
	expect(inUse.code).not.toBe(0);
	expect(inUse.stderr).toContain("local-lvm:vm-100-disk-0 is in use: web (100), scsi0.");
	expect((await t.run("volume-delete", "local-lvm:vm-107-disk-0")).stderr).toContain("Guest 107, which this token can't see");
	expect((await t.run("volume-delete", "local-lvm:vm-103-disk-1")).stderr).toContain("in snapshot pre");
	expect((await t.run("volume-delete", "local:iso/debian-12.7.0-amd64-netinst.iso")).stderr).toContain("web (100) has it in a CD drive (ide2): take it out first.");
	expect(srv.requests.some((r) => r.method === "DELETE" || r.method === "PUT")).toBe(false);
	expect((await t.run("volume-delete", "local-lvm:vm-105-disk-0")).stdout).toContain("Deleted local-lvm:vm-105-disk-0.");
	expect(srv.requests.filter((r) => r.method === "DELETE").map((r) => decodeURIComponent(r.path))).toEqual(["/api2/json/nodes/pve1/storage/local-lvm/content/local-lvm:vm-105-disk-0"]);
	expect((await t.run("volume-delete", "local-lvm:vm-100-disk-1")).stdout).toContain("Deleted local-lvm:vm-100-disk-1, web's unused disk (unused0).");
	expect(formOf(srv, "PUT", "/nodes/pve1/qemu/100/config").get("delete")).toBe("unused0");
	expect(srv.volumes["local-lvm"]!.map((v) => v.volid)).not.toContain("local-lvm:vm-100-disk-1");

	// The schedules, in words.
	expect((await t.run("backup-jobs")).stdout).toContain("backup-a1b2c3d4-e5f6  on   Sundays at 01:00: All but windows, to pbs, snapshot mode. Keeps the last 3 and 4 weekly.");
	expect((await t.run("not-backed-up")).stdout).toMatch(/^102 +windows +VM +pve2$/m);

	// Added, changed (what it no longer has deleted), turned off alone, run on each node with its guests, deleted.
	const add = await t.run("backup-job-add", "--schedule", "02:00", "--storage", "local", "--guests", "web,101", "--keep-daily", "7", "--mode", "stop", "--comment", "nightly");
	expect(add.stdout).toContain("Added backup-new1: Every day at 02:00, web and db to local.");
	expect(fieldsOf(formOf(srv, "POST", "/cluster/backup"))).toEqual({ schedule: "02:00", storage: "local", mode: "stop", enabled: "1", "prune-backups": "keep-daily=7", "notes-template": "{{guestname}}", comment: "nightly", vmid: "100,101", compress: "zstd" });
	expect((await t.run("backup-job-add", "--schedule", "02:00", "--storage", "local-lvm", "--all")).stderr).toContain("local-lvm doesn't take backups: local, pbs do.");
	expect((await t.run("backup-job-add", "--schedule", "02:00", "--storage", "local")).stderr).toContain("Say which guests");

	const set = await t.run("backup-job-set", "backup-new1", "--all", "--keep-daily", "0", "--disable");
	expect(set.stdout).toContain("Every day at 02:00: All guests, to local, stop mode. Keeps what its storage says. (nightly)");
	const put = formOf(srv, "PUT", "/cluster/backup/backup-new1");
	expect([put.get("all"), put.get("enabled"), put.get("delete"), put.get("prune-backups")]).toEqual(["1", "0", "vmid,prune-backups", null]);
	await t.run("backup-job-set", "backup-a1", "--disable");
	expect(fieldsOf(formOf(srv, "PUT", "/cluster/backup/backup-a1b2c3d4-e5f6"))).toEqual({ enabled: "0" });

	const ran = await t.run("backup-job-run", "backup-new1");
	expect(ran.code).toBe(0);
	expect(ran.stdout).toContain("Backed up pve1's guests of backup-new1.");
	expect(ran.stdout).toContain("Backed up pve2's guests of backup-new1.");
	const dump = formOf(srv, "POST", "/nodes/pve2/vzdump");
	expect([dump.get("all"), dump.get("storage"), dump.get("mode"), dump.get("schedule"), dump.get("id"), dump.get("enabled"), dump.get("comment")]).toEqual(["1", "local", "stop", null, null, null, null]);
	// One that leaves out pve2's guest runs on pve1 alone.
	await t.run("backup-job-run", "backup-a1");
	expect(srv.requests.filter((r) => r.path.endsWith("/vzdump")).map((r) => r.path).sort()).toEqual(["/api2/json/nodes/pve1/vzdump", "/api2/json/nodes/pve1/vzdump", "/api2/json/nodes/pve2/vzdump"]);
	expect(formOf(srv, "POST", "/nodes/pve1/vzdump").get("prune-backups")).toBe("keep-last=3,keep-weekly=4");

	expect((await t.run("backup-job-delete", "backup-new1")).stdout).toContain("Deleted backup-new1 (Every day at 02:00). Its backups stay.");
	expect(srv.jobs.map((j) => j.id)).toEqual(["backup-a1b2c3d4-e5f6"]);
});

const fieldsOf = (f: URLSearchParams) => Object.fromEntries(f as unknown as Iterable<[string, string]>);

test("the page: a storage's contents, a download, an orphan deleted, and schedules", async (t) => {
	const srv = await connected(t);
	const w = await t.window();
	await w.resize(1440, 900);
	await w.click("Proxmox");
	await w.click("Storage");
	await w.see("lvmthin");
	await w.screenshot("proxmox-storage-list");

	// Disk images: each one's guest, and those no one uses marked.
	await w.click("local-lvm, 60% full");
	await w.see("No guest is 105");
	await w.see("app (103), in snapshot pre");
	await w.see("3 no guest uses: they take 30.0 GiB.");
	await w.screenshot("proxmox-storage-disks");
	await w.click("Act on vm-105-disk-0");
	await w.click("Delete…");
	await w.see("Delete vm-105-disk-0?");
	await w.screenshot("proxmox-storage-delete");
	await w.click("Delete disk");
	await w.see("Deleted vm-105-disk-0.");
	expect(srv.volumes["local-lvm"]!.some((v) => v.volid === "local-lvm:vm-105-disk-0")).toBe(false);
	await w.gone("No guest is 105");

	// A file from a URL: its name from its server.
	await w.click("All storage");
	await w.click("local, 40% full");
	await w.see("ubuntu-24.04.1-live-server-amd64.iso");
	await w.dark(true);
	await w.screenshot("proxmox-storage-contents-dark");
	await w.dark(false);
	await w.screenshot("proxmox-storage-contents");
	await w.click("Download from URL…");
	await w.click("https://…/debian-12.7.0-amd64-netinst.iso");
	await w.type("https://dl-cdn.example.org/alpine/latest");
	await w.see("63.0 MiB, its server says.");
	await w.screenshot("proxmox-storage-download", { delay: 200 });
	await w.click("Download");
	await w.see("Downloaded alpine-virt-3.20.3-x86_64.iso to local.");
	await w.see("alpine-virt-3.20.3-x86_64.iso");
	expect(formOf(srv, "POST", "/nodes/pve1/storage/local/download-url").get("filename")).toBe("alpine-virt-3.20.3-x86_64.iso");

	// Proxmox's catalog: the one it has marked, another downloaded.
	await w.click("Templates from Proxmox…");
	await w.see("Debian 12 (standard)");
	await w.see("On local");
	await w.screenshot("proxmox-storage-catalog");
	// Debian's is on local already: Alpine's is the one to download.
	await w.click("Download");
	await w.see("Downloaded alpine-3.20-default to local.");

	// The schedules, in the Backups view: a new one, one changed, one turned off.
	await w.click("1 backup, in Backups");
	await w.see("Sundays at 01:00");
	await w.see("Not in any schedule");
	await w.screenshot("proxmox-schedules");
	await w.click("New schedule");
	await w.click("Once a week");
	await w.click("Some");
	await w.click("web (100)");
	await w.screenshot("proxmox-schedule-new", { delay: 200 });
	await w.click("Add schedule");
	await w.see("Added the schedule.");
	await w.see("Sundays at 02:00");
	expect(fieldsOf(formOf(srv, "POST", "/cluster/backup"))).toMatchObject({ schedule: "sun 02:00", vmid: "100", storage: "pbs", mode: "snapshot", enabled: "1" });

	await w.click("Act on Sundays at 01:00");
	await w.click("Edit…");
	await w.see("Change the schedule");
	await w.click("Every day");
	await w.see("Every day at 01:00.");
	await w.screenshot("proxmox-schedule-edit");
	await w.dark(true);
	await w.screenshot("proxmox-schedule-edit-dark");
	await w.dark(false);
	await w.click("Save");
	await w.see("Saved the schedule.");
	const put = formOf(srv, "PUT", "/cluster/backup/backup-a1b2c3d4-e5f6");
	expect([put.get("schedule"), put.get("all"), put.get("prune-backups"), put.get("delete")]).toEqual(["01:00", "1", "keep-last=3,keep-weekly=4", null]);
	await w.see("Every day at 01:00");

	await w.click("Turn off every day at 01:00");
	await w.see("Turned the schedule off.");
	expect(srv.jobs[0]!.enabled).toBe("0");
	await w.dark(true);
	await w.screenshot("proxmox-schedules-dark");
});
