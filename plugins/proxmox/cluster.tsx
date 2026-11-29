// What's the datacenter's rather than one guest's: the firewall (the
// datacenter's, and a guest's own, under its hardware), high availability
// (quorum, the manager, each node's, and the guests it keeps running), and
// Ceph (its health, its OSDs and monitors, how full it is, its pools).
import { ui, type Child } from "swarm";
import * as api from "./pve";
import type { Guest } from "./pve";
import { busy, firewallOf, fwAct, guests, readCeph, readFirewall, readHa, runTask, state } from "./store";
import { badge, empty, faint, line, list, meter, phone, problem, refresh, rowOf, sectionHead, stats } from "./view";
import { closeDialog, confirmDialog, dialogButton, dialogFrame, showDialog } from "./dialog";
import { factBones, rowBones, statsBones } from "./bones";

const labelled = (label: string, child: Child, hint?: string): Child => (
	<ui.box key={label} style={{ gap: 6, minWidth: 0 }}>
		<ui.text style={{ fontSize: "small", fontWeight: 500, color: "text2" }}>{label}</ui.text>
		{child}
		{hint ? <ui.text style={{ fontSize: "small", color: "text3" }}>{hint}</ui.text> : null}
	</ui.box>
);

/** What's under way outside a guest: a new guest, an HA change. */
export function busyStrip(): Child {
	if (!busy.what) return null;
	return (
		<ui.box style={{ flexDirection: "row", gap: 10, alignItems: "center", padding: "s4 s5", borderRadius: "card", backgroundColor: "accentSoft" }}>
			<ui.spinner />
			<ui.text style={{ flex: 1, minWidth: 0, ...line }}>{`${busy.what}…`}</ui.text>
			<ui.text style={faint}>It goes on if you leave.</ui.text>
		</ui.box>
	);
}

// ---- Firewall ----

/** A rule added: what it lets in or keeps out. */
function addRuleDialog(of: api.FirewallOf) {
	const r = { type: "in" as "in" | "out", action: "ACCEPT" as "ACCEPT" | "DROP" | "REJECT", proto: "tcp", dport: "", source: "", comment: "" };
	showDialog("rule", () => {
		const portsBad = !api.portsOk(r.dport);
		const portless = r.proto === "" || r.proto === "icmp";
		const go = () => {
			if (portsBad) return;
			void fwAct(of, "add", (c) => api.addRule(c, of, { ...r, dport: portless ? "" : r.dport }), "Added the rule");
			closeDialog("rule");
		};
		return dialogFrame({
			title: of.kind === "cluster" ? "Add a rule to the datacenter" : `Add a rule to ${api.guestName(of.g)}`,
			icon: "shield",
			body: [
				<ui.box key="row1" style={{ flexDirection: "row", gap: 12, flexWrap: "wrap" }}>
					{labelled("Direction", <ui.select label="Direction" value={r.type} options={[{ value: "in", label: "Incoming" }, { value: "out", label: "Outgoing" }]} onChange={(v) => void (r.type = v as "in" | "out")} style={{ marginLeft: -8 }} />)}
					{labelled("Action", <ui.select label="Action" value={r.action} options={[{ value: "ACCEPT", label: "Allow" }, { value: "DROP", label: "Drop" }, { value: "REJECT", label: "Reject" }]} onChange={(v) => void (r.action = v as typeof r.action)} style={{ marginLeft: -8 }} />)}
					{labelled("Protocol", <ui.select label="Protocol" value={r.proto} options={[{ value: "tcp", label: "TCP" }, { value: "udp", label: "UDP" }, { value: "icmp", label: "ICMP" }, { value: "", label: "Any" }]} onChange={(v) => void (r.proto = v)} style={{ marginLeft: -8 }} />)}
				</ui.box>,
				portless ? null : labelled("Port", <ui.field key="dport" value={r.dport} placeholder="22, 80,443 or 8000:8080 (any if empty)" onChange={(v) => void (r.dport = v)} onSubmit={go} />, portsBad ? "Ports are numbers: 22, 80,443, or a range, 8000:8080." : undefined),
				labelled("From", <ui.field key="source" value={r.source} placeholder="Anywhere, or 192.168.1.0/24" onChange={(v) => void (r.source = v)} onSubmit={go} />),
				labelled("Note", <ui.field key="comment" value={r.comment} placeholder="What it's for (optional)" onChange={(v) => void (r.comment = v)} onSubmit={go} />),
			],
			actions: [dialogButton("Cancel", () => closeDialog("rule"), "ghost"), dialogButton("Add rule", go, "primary", portsBad)],
		});
	});
}

/**
 * Asks before a firewall goes on: what no rule allows is then dropped
 * (the datacenter's and a guest's policy, by default), which can cut off
 * what reaches it, the user's own way in included.
 */
function askFirewallOn(of: api.FirewallOf, f: { options?: api.FirewallOptions; rules?: api.FirewallRule[] }) {
	const drop = (f.options?.policy_in ?? "DROP") !== "ACCEPT";
	const allows = (f.rules ?? []).filter((r) => r.enable && r.type === "in" && r.action === "ACCEPT").length;
	const what = of.kind === "cluster" ? "the datacenter" : api.guestName(of.g);
	const detail =
		of.kind === "cluster"
			? `Incoming traffic no rule allows is ${drop ? "dropped" : "let in"}, on every node and every guest whose firewall is on. Proxmox still lets its own network reach the web interface and ssh (its local_network), but nothing else is let in until a rule allows it.${allows ? "" : " There are no rules allowing anything yet."}`
			: `Incoming traffic to ${what} no rule allows is ${drop ? "dropped" : "let in"}, on its networks with the firewall on, while the datacenter's firewall is on.${allows ? "" : ` No rule lets anything in yet: what it serves, ssh included, can't be reached.`}`;
	confirmDialog(`Turn on ${of.kind === "cluster" ? "the datacenter's" : `${what}'s`} firewall?`, detail, "Turn it on", () => void fwAct(of, "enable", (c) => api.setFirewall(c, of, true), "Turned the firewall on"), { icon: "shield", tone: "amber" });
}

/** A firewall: on or off, its policies, its rules each turned on or off, added and deleted. */
export function firewallSection(of: api.FirewallOf): Child {
	const f = firewallOf(of);
	if (!f.at) void readFirewall(of);
	const on = f.options?.enable === 1;
	const policy = f.options ? [`incoming ${(f.options.policy_in ?? (of.kind === "cluster" ? "DROP" : "DROP")).toLowerCase()}`, `outgoing ${(f.options.policy_out ?? "ACCEPT").toLowerCase()}`].join(", ") : "";
	return (
		<ui.box style={{ gap: 8 }}>
			{sectionHead(
				"Firewall",
				refresh(!!f.busy, () => void readFirewall(of)),
				<ui.button key="add" size="sm" icon="plus" disabled={!f.options || !!f.busy} onClick={() => addRuleDialog(of)}>Add rule</ui.button>,
			)}
			{f.err ? problem(f.err) : null}
			{!f.options && !f.err ? (
				rowBones([40, 52, 34], { badge: false })
			) : f.options ? (
				list([
					<ui.box key="state" style={{ ...rowOf(), hover: {} }}>
						<ui.icon icon="shield" style={{ width: 15, height: 15, color: on ? "green" : "text3", flexShrink: 0 }} />
						<ui.box style={{ flex: 1, minWidth: 0, gap: 2 }}>
							<ui.text style={{ fontWeight: 500 }}>{on ? "On" : "Off"}</ui.text>
							<ui.text style={{ ...faint, ...line }}>{on ? `What no rule matches: ${policy}` : of.kind === "cluster" ? "No guest's rules apply while the datacenter's firewall is off." : "Its rules don't apply while it's off."}</ui.text>
						</ui.box>
						<ui.toggle tooltip={on ? "Turn the firewall off" : "Turn the firewall on"} checked={on} disabled={!!f.busy} onChange={(v) => (v ? askFirewallOn(of, f) : void fwAct(of, "enable", (c) => api.setFirewall(c, of, false), "Turned the firewall off"))} />
					</ui.box>,
					...(f.rules ?? []).map((r) => (
						<ui.box key={`r${r.pos}`} style={{ ...rowOf(), hover: {} }}>
							<ui.icon icon={r.action === "ACCEPT" ? "check-circle" : "slash-circle"} style={{ width: 15, height: 15, color: r.enable ? (r.action === "ACCEPT" ? "green" : "red") : "text3", flexShrink: 0, alignSelf: "flex-start", marginTop: 2 }} />
							<ui.box style={{ flex: 1, minWidth: 0, gap: 2 }}>
								<ui.text style={{ fontWeight: 500, ...line, color: r.enable ? "text" : "text3" }}>{api.ruleText(r)}</ui.text>
								{r.comment ? <ui.text style={{ ...faint, ...line }}>{r.comment}</ui.text> : null}
							</ui.box>
							<ui.toggle tooltip={`${r.enable ? "Turn off" : "Turn on"} ${api.ruleText(r)}`} checked={!!r.enable} disabled={!!f.busy} onChange={(v) => void fwAct(of, `rule:${r.pos}`, (c) => api.setRule(c, of, r.pos, v), v ? "Turned the rule on" : "Turned the rule off")} />
							<ui.menu label="" icon="more" kind="ghost" tooltip={`Act on ${api.ruleText(r)}`}>
								<ui.item icon="trash" label="Delete…" danger onClick={() => confirmDialog("Delete this rule?", `${api.ruleText(r)}${r.comment ? ` (${r.comment})` : ""}: it stops applying at once.`, "Delete rule", () => void fwAct(of, `delete:${r.pos}`, (c) => api.deleteRule(c, of, r.pos), "Deleted the rule"), { keep: "Keep it", icon: "trash" })} />
							</ui.menu>
						</ui.box>
					)),
					...(f.rules?.length ? [] : [<ui.text key="none" style={{ ...faint, padding: phone.on ? "12 14" : "s4 s5" }}>No rules yet.</ui.text>]),
				])
			) : null}
			{of.kind === "guest" ? <ui.text style={faint}>A guest's rules apply to its networks with the firewall on (firewall=1), while the datacenter's firewall is on.</ui.text> : null}
		</ui.box>
	);
}

export function firewallView(): Child {
	return firewallSection({ kind: "cluster" });
}

// ---- High availability ----

const haTone = (s: string): api.Tone | "accent" => (/error|fence/.test(s) ? "red" : s === "started" ? "green" : /migrate|relocate|recovery|request|starting|stopping/.test(s) ? "accent" : s === "disabled" ? "amber" : "muted");
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const guestOfSid = (sid: string) => {
	const [kind, id] = sid.split(":");
	return guests().find((g) => g.vmid === Number(id) && g.type === (kind === "vm" ? "qemu" : "lxc"));
};

/** Adds a guest to HA, or takes it out; changes what HA keeps it at. */
export function haChange(g: Guest, what: "add" | "remove" | "started" | "stopped" | "disabled") {
	const name = api.guestName(g);
	const run = () =>
		void runTask(
			what === "add" ? `Adding ${name} to HA` : what === "remove" ? `Taking ${name} out of HA` : `Setting ${name} to ${what}`,
			async (c) => {
				if (what === "add") await api.haAdd(c, g);
				else if (what === "remove") await api.haRemove(c, g);
				else await api.haSet(c, g, what);
				return null;
			},
			what === "add" ? `HA keeps ${name} running` : what === "remove" ? `HA no longer manages ${name}` : `HA keeps ${name} ${what}`,
			readHa,
		);
	if (what === "remove") confirmDialog(`Stop HA managing ${name}?`, `If its node fails, ${name} stays down until it's started by hand.`, "Stop managing it", run, { icon: "life-ring", tone: "amber" });
	else if (what === "stopped" || what === "disabled") confirmDialog(`${what === "stopped" ? "Stop" : "Disable"} ${name} through HA?`, what === "stopped" ? `HA shuts ${name} down and keeps it down until it's set to started.` : `HA stops ${name} and leaves it alone, even if its node comes back.`, what === "stopped" ? "Stop it" : "Disable it", run, { icon: "stop" });
	else run();
}

function addToHaDialog() {
	const managed = new Set((state.ha.resources ?? []).map((r) => r.sid));
	const left = guests().filter((g) => !g.template && !managed.has(api.haSid(g))).sort((a, b) => a.vmid - b.vmid);
	const pick = { id: left[0]?.id ?? "" };
	showDialog("ha-add", () =>
		dialogFrame({
			title: "Keep a guest running with HA",
			icon: "life-ring",
			body: left.length
				? [
						<ui.text key="what" style={{ color: "text2" }}>If its node fails, HA starts it on another one. Its disks must be on shared storage (or replicated) for that.</ui.text>,
						labelled("Guest", <ui.select label="Guest" value={pick.id} options={left.map((g) => ({ value: g.id, label: `${api.guestName(g)} (${g.vmid}, ${g.node})` }))} onChange={(v) => void (pick.id = v)} style={{ marginLeft: -8, alignSelf: "flex-start" }} />),
					]
				: [<ui.text key="none" style={{ color: "text2" }}>Every guest is managed already.</ui.text>],
			actions: [
				dialogButton("Cancel", () => closeDialog("ha-add"), "ghost"),
				dialogButton("Add to HA", () => {
					const g = guests().find((x) => x.id === pick.id);
					closeDialog("ha-add");
					if (g) haChange(g, "add");
				}, "primary", !left.length),
			],
		}),
	);
}

export function haView(openIn: (id: string) => void): Child {
	if (!state.ha.at) void readHa();
	if (state.ha.err && !state.ha.status) return problem(state.ha.err);
	if (!state.ha.status) return <ui.box style={{ gap: 16 }}>{[statsBones(), rowBones([40, 30, 48], { badge: true })]}</ui.box>;
	const st = state.ha.status;
	const quorum = st.find((s) => s.type === "quorum");
	const master = st.find((s) => s.type === "master");
	const lrms = st.filter((s) => s.type === "lrm");
	const services = new Map(st.filter((s) => s.type === "service" && s.sid).map((s) => [s.sid!, s]));
	const res = (state.ha.resources ?? []).slice().sort((a, b) => a.sid.localeCompare(b.sid, undefined, { numeric: true }));
	return (
		<ui.box style={{ gap: 18 }}>
			{busyStrip()}
			{stats([
				{ value: quorum ? (quorum.quorate === 0 ? "No" : "Yes") : "—", label: "Quorum", tone: quorum?.quorate === 0 ? "red" : "green" },
				{ value: master?.node ?? "—", label: "Manager" },
				{ value: String(res.length), label: res.length === 1 ? "Guest managed" : "Guests managed" },
				{ value: String(res.filter((r) => /error|fence/.test(services.get(r.sid)?.state ?? "")).length), label: "In error", tone: res.some((r) => /error|fence/.test(services.get(r.sid)?.state ?? "")) ? "red" : undefined },
			])}
			<ui.box style={{ gap: 6 }}>
				{sectionHead("Guests it keeps running", refresh(false, () => void readHa()), <ui.button key="add" size="sm" icon="plus" disabled={!!busy.what} onClick={addToHaDialog}>Add guest</ui.button>)}
				{res.length ? (
					list(
						res.map((r) => {
							const g = guestOfSid(r.sid);
							const s = services.get(r.sid);
							const now = s?.state ?? r.state ?? "unknown";
							return (
								<ui.box key={r.sid} style={{ ...rowOf(), hover: {} }}>
									<ui.pressable label={g ? api.guestName(g) : r.sid} onClick={() => g && openIn(g.id)} style={{ flex: 1, minWidth: 0, flexDirection: "row", gap: 10, alignItems: "center" }}>
										<ui.icon icon={r.sid.startsWith("vm:") ? "monitor" : "box"} style={{ width: 15, height: 15, color: "text2", flexShrink: 0, alignSelf: "flex-start", marginTop: 2 }} />
										<ui.box style={{ flex: 1, minWidth: 0, gap: 2 }}>
											<ui.text style={{ fontWeight: 500, ...line }}>{g ? api.guestName(g) : r.sid}</ui.text>
											<ui.text style={{ ...faint, ...line }}>{[r.sid, s?.node ? `on ${s.node}` : "", r.state && r.state !== now ? `wanted ${r.state}` : "", r.group ? `group ${r.group}` : ""].filter(Boolean).join(" · ")}</ui.text>
										</ui.box>
									</ui.pressable>
									{badge(haTone(now), cap(now))}
									{g ? (
										<ui.menu label="" icon="more" kind="ghost" tooltip={`Act on ${api.guestName(g)} in HA`}>
											{r.state !== "started" ? <ui.item icon="play" label="Keep it started" onClick={() => haChange(g, "started")} /> : null}
											{r.state !== "stopped" ? <ui.item icon="stop" label="Keep it stopped…" onClick={() => haChange(g, "stopped")} /> : null}
											{r.state !== "disabled" ? <ui.item icon="pause" label="Disable…" onClick={() => haChange(g, "disabled")} /> : null}
											<ui.separator />
											<ui.item icon="x" label="Stop managing it…" danger onClick={() => haChange(g, "remove")} />
										</ui.menu>
									) : null}
								</ui.box>
							);
						}),
					)
				) : (
					<ui.text style={{ color: "text3", padding: 12 }}>No guests yet: add one, and HA starts it elsewhere if its node fails.</ui.text>
				)}
			</ui.box>
			{lrms.length ? (
				<ui.box style={{ gap: 6 }}>
					{sectionHead("Nodes")}
					{list(
						lrms.map((l) => {
							const words = (l.status ?? "").replace(/\s*\(.*\)$/, "");
							return (
								<ui.box key={l.id} style={{ ...rowOf(), hover: {} }}>
									<ui.icon icon="server" style={{ width: 15, height: 15, color: "text2", flexShrink: 0 }} />
									<ui.text style={{ flex: 1, fontWeight: 500, ...line }}>{l.node ?? l.id}</ui.text>
									{/^(active|idle)$/.test(words) ? null : <ui.text style={{ ...faint, ...line, flexShrink: 1 }}>{words}</ui.text>}
									{badge(/active/.test(l.status ?? "") ? "green" : /idle/.test(l.status ?? "") ? "muted" : /dead|old timestamp|fence/.test(l.status ?? "") ? "red" : "amber", /active/.test(l.status ?? "") ? "Active" : /idle/.test(l.status ?? "") ? "Idle" : "Trouble")}
								</ui.box>
							);
						}),
					)}
				</ui.box>
			) : null}
		</ui.box>
	);
}

// ---- Ceph ----

export function cephView(): Child {
	if (!state.ceph.at) void readCeph();
	if (state.ceph.none) return empty("database", "No Ceph here", "Proxmox says Ceph isn't set up on this cluster.");
	if (state.ceph.err && !state.ceph.status) return problem(state.ceph.err);
	const s = state.ceph.status;
	if (!s) return <ui.box style={{ gap: 16 }}>{[statsBones(), factBones([40, 30]), rowBones([30, 40], { meters: true })]}</ui.box>;
	const h = api.cephHealth(s);
	const o = api.osds(s);
	const used = api.frac(s.pgmap?.bytes_used, s.pgmap?.bytes_total);
	const checks = Object.entries(s.health?.checks ?? {});
	const mons = s.monmap?.mons?.length ?? s.quorum_names?.length ?? 0;
	return (
		<ui.box style={{ gap: 18 }}>
			{stats([
				{ value: h.label, label: "Health", tone: h.tone === "green" ? "green" : h.tone === "amber" ? "amber" : h.tone === "red" ? "red" : undefined },
				{ value: `${o.up}/${o.total}`, label: "OSDs up", tone: o.up < o.total ? "amber" : undefined, fill: o.total ? o.up / o.total : 0, fillTone: o.up < o.total ? "amber" : "green" },
				{ value: String(mons), label: mons === 1 ? "Monitor" : "Monitors" },
				{ value: api.pct(used), label: "Used", fill: used ?? 0 },
			])}
			{checks.length ? (
				<ui.box style={{ gap: 6 }}>
					{sectionHead("What it says")}
					{list(
						checks.map(([name, c]) => (
							<ui.box key={name} style={{ ...rowOf(), hover: {} }}>
								<ui.icon icon="alert-circle" style={{ width: 15, height: 15, color: c.severity === "HEALTH_ERR" ? "red" : "amber", flexShrink: 0, alignSelf: "flex-start", marginTop: 2 }} />
								<ui.box style={{ flex: 1, minWidth: 0, gap: 2 }}>
									<ui.text style={{ fontWeight: 500, whiteSpace: "normal" }}>{c.summary?.message ?? name}</ui.text>
									<ui.text style={{ ...faint, ...line }}>{name}</ui.text>
								</ui.box>
							</ui.box>
						)),
					)}
				</ui.box>
			) : null}
			<ui.card padding={phone.on ? "s4 s5" : "s5 s6"} gap="s3">
				<ui.box style={{ flexDirection: "row", alignItems: "baseline", gap: 6 }}>
					<ui.text style={{ ...faint, color: "text2" }}>Space</ui.text>
					<ui.spacer />
					<ui.text style={{ fontSize: 13, fontWeight: 500 }}>{`${api.bytes(s.pgmap?.bytes_used)} of ${api.bytes(s.pgmap?.bytes_total)}`}</ui.text>
				</ui.box>
				{meter(used)}
				<ui.text style={faint}>{[`Reading ${api.rate(s.pgmap?.read_bytes_sec ?? 0)}`, `writing ${api.rate(s.pgmap?.write_bytes_sec ?? 0)}`, s.pgmap?.num_pgs ? `${s.pgmap.num_pgs} placement groups` : "", o.in < o.total ? `${o.total - o.in} OSDs out` : ""].filter(Boolean).join(" · ")}</ui.text>
			</ui.card>
			<ui.box style={{ gap: 6 }}>
				{sectionHead("Pools", refresh(false, () => void readCeph()))}
				{!state.ceph.pools ? (
					rowBones([30, 40], { meters: true })
				) : state.ceph.pools.length ? (
					list(
						state.ceph.pools.map((p) => (
							<ui.box key={p.pool_name} style={{ ...rowOf(), hover: {} }}>
								<ui.icon icon="database" style={{ width: 15, height: 15, color: "text2", flexShrink: 0, alignSelf: "flex-start", marginTop: 2 }} />
								<ui.box style={{ flex: 1, minWidth: 0, gap: 2 }}>
									<ui.text style={{ fontWeight: 500, ...line }}>{p.pool_name}</ui.text>
									<ui.text style={{ ...faint, ...line }}>{[p.size ? `${p.size} copies${p.min_size ? `, ${p.min_size} at least` : ""}` : "", p.pg_num ? `${p.pg_num} PGs` : "", api.bytes(p.bytes_used)].filter(Boolean).join(" · ")}</ui.text>
								</ui.box>
								<ui.box style={{ width: phone.on ? 70 : 120, gap: 4, flexShrink: 0 }}>
									<ui.text style={{ ...faint, textAlign: "right" }}>{api.pct(p.percent_used)}</ui.text>
									{meter(p.percent_used)}
								</ui.box>
							</ui.box>
						)),
					)
				) : (
					<ui.text style={{ color: "text3", padding: 12 }}>No pools.</ui.text>
				)}
			</ui.box>
		</ui.box>
	);
}

/** Whether HA manages a guest, and its state there. */
export const haOf = (g: Guest) => (state.ha.resources ?? []).find((r) => r.sid === api.haSid(g));

