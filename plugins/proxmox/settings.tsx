// Proxmox's page of Settings: the servers, each with its address and how
// it signs in (an API token, or a user's password, with a TOTP code where
// it has a second factor), tried before it's kept. A Proxmox with a
// certificate of its own (as every one has until it's given another) is
// shown with that certificate's fingerprint, to compare with the one under
// its Certificates, and trusted once the user says so: that one, and no
// other after.
import { ui, type Child, type RenderContext } from "swarm";
import * as api from "./pve";
import { connOf, current, newId, removeServer, saveServer, servers, setCurrent, trial, trustCertificate, type Server } from "./servers";
import { conn, forget, message, PAGE, readList, state } from "./store";
import { line, phone, problem, setPhone } from "./view";
import { confirmDialog } from "./dialog";
import { alerts, setAlerts, type Alerts } from "./watch";
import * as exec from "./exec";

type Form = {
	/** The server changed; "" for a new one. */
	id: string;
	name: string;
	url: string;
	auth: "token" | "password";
	who: string;
	secret: string;
	otp: string;
	/** Proxmox asked for a code. */
	needsCode: boolean;
	busy: boolean;
	error: string;
	certificate: string;
	changed: boolean;
};

/**
 * The form in Settings, and the one on the page: apart, so each is where
 * it was left; each window's own (window), so one filled on a desktop
 * isn't on the phone. In one object (f) changed in place: a render that
 * starts one for no window, before Swarm renders the page for each,
 * starts no window's.
 */
const forms = ui.store({ f: { settings: undefined as Form | undefined, page: undefined as Form | undefined } }, { window: true, shallow: true });

const blank = (): Form => ({ id: "", name: "", url: "", auth: "token", who: "", secret: "", otp: "", needsCode: false, busy: false, error: "", certificate: "", changed: false });

/** A fingerprint as Proxmox shows it, under its node's Certificates: AB:CD:… */
export function shownFingerprint(fp: string): string {
	return fp.replace(/^sha256:/, "").toUpperCase().match(/../g)?.join(":") ?? fp;
}

const userProblem = (u: string) => (!u.trim() ? "Give the user, as Proxmox signs in: root@pam." : /^[^@\s]+@[^@\s!]+$/.test(u.trim()) ? "" : `${u.trim()} isn't a user: it's USER@REALM, as root@pam.`);

async function connect(f: Form, trust = "") {
	if (f.busy) return;
	const url = api.baseOf(f.url);
	const who = f.who.trim();
	const was = f.id ? servers().find((s) => s.id === f.id) : undefined;
	// Changing a server, an empty secret keeps the one it has.
	const kept = was && !f.secret.trim() && was.auth === f.auth ? connOf(was) : null;
	const secret = f.secret.trim() || (kept ? (kept.auth.kind === "token" ? kept.auth.secret : kept.auth.password) : "");
	f.error =
		api.urlProblem(f.url) ||
		(f.auth === "token" ? api.tokenIdProblem(who) : userProblem(who)) ||
		(!secret ? (f.auth === "token" ? "Give the token's secret: Proxmox shows it once, as the token's made." : "Give the password.") : "") ||
		(servers().some((s) => s.id !== f.id && s.name.toLowerCase() === (f.name.trim() || hostOf(url)).toLowerCase()) ? "Another server has that name." : "");
	if (f.error) return ui.update();
	f.busy = true;
	ui.update();
	// The certificate trusted before, for the same address, stays trusted.
	const certificate = trust || (was && api.baseOf(was.url) === url ? was.certificate : "");
	const s: Server = { id: f.id || newId(), name: f.name.trim() || hostOf(url), url, certificate, auth: f.auth, who };
	const c = trial(s, secret);
	try {
		if (c.auth.kind === "password") await api.login(c, f.otp);
		const v = await api.version(c);
		// /version answers anyone signed in: the resources say it may see the cluster.
		await api.resources(c);
		try {
			saveServer(s, c);
		} catch (e) {
			// As the keychain refuses its secret: said, not lost.
			throw new Error(`Connected to ${s.name}, but Swarm couldn't keep it: ${message(e)}`);
		}
		if (!f.id || servers().length === 1) setCurrent(s.id);
		if (forms.f.settings === f) forms.f.settings = undefined;
		if (forms.f.page === f) {
			forms.f.page = undefined;
			ui.navTo(PAGE, "");
		}
		forget();
		state.version = v.version;
		ui.toast(`Connected to ${s.name}, Proxmox VE ${v.version}.`);
		void readList();
	} catch (e) {
		if (e instanceof api.PveError && e.certificate) {
			f.certificate = e.certificate;
			f.changed = !!certificate;
			f.error = "";
		} else if (e instanceof api.PveError && e.code === "tfa") {
			f.needsCode = true;
			f.error = f.otp ? message(e) : "";
		} else f.error = message(e);
	}
	f.busy = false;
	ui.update();
}

const hostOf = (url: string) => {
	try {
		return new URL(url).hostname;
	} catch {
		return url;
	}
};

/** The current server's code, as a sign-in that lapsed asks it: each window's own (window). */
const signIn = ui.store({ otp: "", busy: false, error: "" }, { window: true });

async function signInAgain() {
	const c = conn();
	if (!c || signIn.busy) return;
	signIn.busy = true;
	signIn.error = "";
	ui.update();
	try {
		await api.login(c, signIn.otp, true);
		signIn.otp = "";
		state.err = "";
		state.needsCode = false;
		void readList();
	} catch (e) {
		signIn.error = message(e);
	}
	signIn.busy = false;
	ui.update();
}

/** Asks the current server's TOTP code, where its ticket lapsed: on the page and in Settings. */
export function codeCard(): Child {
	const s = current();
	if (!s) return null;
	return (
		<ui.card padding="s5 s6" gap="s4" style={{ maxWidth: 420, alignSelf: "center", width: "100%" }}>
			<ui.box style={{ flexDirection: "row", gap: 12, alignItems: "flex-start" }}>
				<ui.icon icon="lock" style={{ width: 16, height: 16, color: "text2", marginTop: 1, flexShrink: 0 }} />
				<ui.box style={{ flex: 1, minWidth: 0, gap: 4 }}>
					<ui.text style={{ fontWeight: 500 }}>{`Sign in to ${s.name} again`}</ui.text>
					<ui.text style={{ fontSize: "small", color: "text2" }}>{`Its sign-in lapsed while Swarm was closed. Give ${s.who}'s code from your authenticator app.`}</ui.text>
				</ui.box>
			</ui.box>
			<ui.field key="signin-otp" autoFocus value={signIn.otp} placeholder="123456" onChange={(v) => void (signIn.otp = v)} onSubmit={() => void signInAgain()} style={{ fontFamily: "mono" }} />
			{signIn.error ? problem(signIn.error) : null}
			<ui.box style={{ flexDirection: "row", justifyContent: "flex-end" }}>
				<ui.button kind="primary" disabled={signIn.busy || !signIn.otp.trim()} onClick={() => void signInAgain()}>{signIn.busy ? "Signing in…" : "Sign in"}</ui.button>
			</ui.box>
		</ui.card>
	);
}

/** Asks to trust a certificate; busy and error are the form's, as trusting it connects. */
function certCard(fp: string, changed: boolean, onTrust: () => void, onCancel?: () => void, f?: { busy: boolean; error: string }): Child {
	return (
		<ui.card padding="s5 s6" gap="s4" tone={changed ? "red" : undefined}>
			<ui.box style={{ flexDirection: "row", gap: 12, alignItems: "flex-start" }}>
				<ui.icon icon={changed ? "alert" : "shield"} style={{ width: 16, height: 16, color: changed ? "red" : "amber", marginTop: 1, flexShrink: 0 }} />
				<ui.box style={{ flex: 1, minWidth: 0, gap: 4 }}>
					<ui.text style={{ fontWeight: 500 }}>{changed ? "Proxmox shows another certificate" : "Trust Proxmox's own certificate?"}</ui.text>
					<ui.text style={{ fontSize: "small", color: "text2" }}>
						{changed
							? "It isn't the one you trusted. If you gave Proxmox a new certificate, or it made one, compare its fingerprint below and trust it. If not, someone may be in the way: don't."
							: "Proxmox made its certificate itself as it was installed, so no certificate authority vouches for it. Compare its fingerprint with the one in Proxmox, under the node's System, Certificates (pve-ssl.pem), and trust it if they're the same. Swarm then trusts that one alone."}
					</ui.text>
				</ui.box>
			</ui.box>
			<ui.box style={{ padding: "s3 s4", borderRadius: "card", backgroundColor: "field" }}>
				<ui.text selectable style={{ fontFamily: "mono", fontSize: 12, color: "text2", whiteSpace: "normal" }}>{shownFingerprint(fp)}</ui.text>
			</ui.box>
			{f?.error ? problem(f.error) : null}
			<ui.box style={{ flexDirection: "row", gap: 8, justifyContent: "flex-end" }}>
				{onCancel ? <ui.button kind="ghost" onClick={onCancel} style={phone.on ? { flex: 1 } : undefined}>Cancel</ui.button> : null}
				<ui.button kind={changed ? "danger" : "primary"} disabled={f?.busy} onClick={onTrust} style={phone.on ? { flex: 1 } : undefined}>{f?.busy ? "Connecting…" : changed ? "Trust the new one" : "Trust and connect"}</ui.button>
			</ui.box>
		</ui.card>
	);
}

function formView(f: Form, onCancel?: () => void, onPage = false): Child {
	if (f.certificate) return <ui.box style={{ gap: 14, maxWidth: onPage ? undefined : 560 }}>{certCard(f.certificate, f.changed, () => void connect(f, f.certificate), () => { f.certificate = ""; f.error = ""; }, f)}</ui.box>;
	const field = (title: string, children: Child, hint?: string) => (
		<ui.box key={title} style={{ gap: 6 }}>
			<ui.text style={{ fontWeight: 500 }}>{title}</ui.text>
			{children}
			{hint ? <ui.text style={{ fontSize: "small", color: "text3" }}>{hint}</ui.text> : null}
		</ui.box>
	);
	const editing = !!f.id;
	const first = !servers().length;
	const cancel = onCancel ?? (first ? undefined : () => void (forms.f.settings = undefined));
	const set = (k: "name" | "url" | "who" | "secret" | "otp") => (v: string) => {
		f[k] = v;
		f.error = "";
	};
	return (
		<ui.box style={{ gap: 14, maxWidth: onPage ? undefined : 520 }}>
			{onPage ? null : first ? <ui.text style={{ color: "text2" }}>Connect your Proxmox VE server or cluster to see its nodes, VMs and containers, start and stop them, open their consoles, take snapshots and backups and follow their tasks, here and from an agent's command line.</ui.text> : <ui.text style={{ fontWeight: 600 }}>{editing ? `Change ${f.name}` : "Add a server"}</ui.text>}
			{field("Address", <ui.field key="url" value={f.url} placeholder="https://pve.local:8006" onChange={set("url")} onSubmit={() => void connect(f)} />, "As you open Proxmox in a browser. Any node of a cluster reaches all of it.")}
			{field("Name", <ui.field key="name" value={f.name} placeholder={f.url ? hostOf(api.baseOf(f.url)) : "homelab"} onChange={set("name")} onSubmit={() => void connect(f)} />)}
			{field(
				"Sign in with",
				<ui.segmented key="auth" label="Sign in with" value={f.auth} options={[{ value: "token", label: "API token" }, { value: "password", label: "Password" }]} onChange={(v) => { f.auth = v as Form["auth"]; f.who = ""; f.secret = ""; f.error = ""; f.needsCode = false; }} style={{ alignSelf: "flex-start" }} />,
			)}
			{f.auth === "token"
				? [
						field("API token ID", <ui.field key="tokenId" value={f.who} placeholder="root@pam!swarm" onChange={set("who")} onSubmit={() => void connect(f)} style={{ fontFamily: "mono" }} />),
						field(
							"Secret",
							<ui.field key="secret" secret value={f.secret} placeholder={editing ? "Unchanged" : "xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"} onChange={set("secret")} onSubmit={() => void connect(f)} style={{ fontFamily: "mono" }} />,
							onPage ? "Kept in your keychain." : "Make a token in Proxmox, under Datacenter, Permissions, API Tokens. Turn off its privilege separation to give it your user's rights, or give it a role (PVEVMAdmin to start and stop, PVEAuditor to look). The secret is kept in your keychain.",
						),
					]
				: [
						field("User", <ui.field key="user" value={f.who} placeholder="root@pam" onChange={set("who")} onSubmit={() => void connect(f)} style={{ fontFamily: "mono" }} />),
						field("Password", <ui.field key="password" secret value={f.secret} placeholder={editing ? "Unchanged" : "Its password"} onChange={set("secret")} onSubmit={() => void connect(f)} />, "Kept in your keychain. Swarm signs in again with it as its session lapses."),
						f.needsCode ? field("Code", <ui.field key="otp" autoFocus value={f.otp} placeholder="123456" onChange={set("otp")} onSubmit={() => void connect(f)} style={{ fontFamily: "mono" }} />, "From your authenticator app: Proxmox asks for a second factor. Swarm asks again only if its session lapses, as when it's been closed for two hours.") : null,
					]}
			{f.error ? problem(f.error) : null}
			<ui.box style={{ flexDirection: "row", gap: 8, justifyContent: "flex-end" }}>
				{cancel ? <ui.button kind={phone.on ? "secondary" : "ghost"} onClick={cancel} style={phone.on ? { flex: 1 } : undefined}>Cancel</ui.button> : null}
				<ui.button kind="primary" disabled={f.busy} onClick={() => void connect(f)} style={phone.on ? { flex: 1 } : undefined}>{f.busy ? "Connecting…" : editing ? "Save" : "Connect"}</ui.button>
			</ui.box>
		</ui.box>
	);
}

/** Where a token comes from, in Proxmox, step by step: beside the form on the page. */
function tokenSteps(): Child {
	const step = (n: number, text: Child) => (
		<ui.box key={n} style={{ flexDirection: "row", gap: 10, alignItems: "flex-start" }}>
			<ui.box style={{ width: 18, height: 18, borderRadius: 9, backgroundColor: "accentSoft", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
				<ui.text style={{ fontSize: 10, fontWeight: 600, color: "accent" }}>{String(n)}</ui.text>
			</ui.box>
			<ui.text style={{ flex: 1, minWidth: 0, fontSize: "small", color: "text2" }}>{text}</ui.text>
		</ui.box>
	);
	return (
		<ui.box style={{ gap: 10 }}>
			<ui.text style={{ fontSize: "small", fontWeight: 600, color: "text2" }}>Making a token</ui.text>
			{step(1, "In Proxmox, open Datacenter, Permissions, API Tokens, and Add.")}
			{step(2, "Pick your user (root@pam), name it swarm, and untick Privilege Separation to give it your rights. Or give it a role: PVEVMAdmin to start and stop, PVEAuditor to look.")}
			{step(3, "Copy its Token ID and Secret here: Proxmox shows the secret once.")}
		</ui.box>
	);
}

/**
 * Connecting on the page itself: the first server, welcomed (what Swarm
 * does with it, the form, and where a token comes from), or another one
 * added from the page's menu. Settings has the same form.
 */
export function pageSetup(kind: "first" | "add" | "edit"): Child {
	const cur = current();
	if (kind === "edit" && cur && forms.f.page?.id !== cur.id) forms.f.page = { ...blank(), id: cur.id, name: cur.name, url: cur.url, auth: cur.auth, who: cur.who };
	if (kind !== "edit" && (!forms.f.page || forms.f.page.id)) forms.f.page = blank();
	const f = forms.f.page!;
	const cancel = kind === "first" ? undefined : () => {
		forms.f.page = undefined;
		ui.navTo(PAGE, "");
	};
	const title = kind === "first" ? "Connect Proxmox VE" : kind === "edit" ? `Change ${f.name}` : "Add a server";
	const sub = kind === "first" ? "See every node, VM and container, start and stop them, open their consoles, take snapshots and backups, and follow their tasks: here, and from an agent's command line." : kind === "edit" ? "Its address, and how Swarm signs in to it." : "Another Proxmox VE server or cluster: the sidebar switches between them.";
	const tips = f.auth === "token" && !f.certificate;
	return (
		<ui.scroll style={{ flexGrow: 1, minHeight: 0 }}>
			<ui.box style={{ width: "100%", maxWidth: tips && !phone.on ? 880 : 560, alignSelf: "center", padding: phone.on ? "16 16 32" : "48 32 32", gap: phone.on ? 18 : 24 }}>
				<ui.box style={{ gap: 10, alignItems: phone.on ? "flex-start" : "center" }}>
					<ui.box style={{ width: 48, height: 48, borderRadius: "panel", backgroundColor: "color-mix(in srgb, #e57000 12%, transparent)", alignItems: "center", justifyContent: "center" }}>
						<ui.icon icon="proxmox:logo" style={{ width: 26, height: 26, color: "#e57000" }} />
					</ui.box>
					<ui.text style={{ fontSize: phone.on ? 20 : 22, fontWeight: 600, textAlign: phone.on ? "left" : "center" }}>{title}</ui.text>
					<ui.text style={{ color: "text2", textAlign: phone.on ? "left" : "center", maxWidth: 460 }}>{sub}</ui.text>
				</ui.box>
				<ui.box style={{ flexDirection: tips && !phone.on ? "row" : "column", gap: 20, alignItems: "flex-start" }}>
					<ui.card padding={phone.on ? "s6" : "s7"} gap="s0" style={{ flex: tips && !phone.on ? 1.4 : undefined, width: tips && !phone.on ? undefined : "100%", minWidth: 0 }}>
						{formView(f, cancel, true)}
					</ui.card>
					{tips ? (
						<ui.box style={{ flex: phone.on ? undefined : 1, minWidth: 0, padding: phone.on ? "0 4" : "8 4", gap: 18 }}>
							{tokenSteps()}
							<ui.box style={{ flexDirection: "row", gap: 10, alignItems: "flex-start" }}>
								<ui.icon icon="lock" style={{ width: 14, height: 14, color: "text3", marginTop: 2, flexShrink: 0 }} />
								<ui.text style={{ flex: 1, minWidth: 0, fontSize: "small", color: "text3" }}>The secret stays in your keychain. Agents act through swarm proxmox and never see it.</ui.text>
							</ui.box>
						</ui.box>
					) : null}
				</ui.box>
			</ui.box>
		</ui.scroll>
	);
}

/** Proxmox showing a certificate other than the one trusted, as the page asks about it: trusted there, or not. */
export function certPrompt(): Child {
	const cur = current();
	if (!state.certificate || !cur) return null;
	return certCard(state.certificate, !!cur.certificate, () => {
		trustCertificate(cur.id, state.certificate);
		state.certificate = "";
		state.err = "";
		void readList();
	});
}

function serverRow(s: Server, isCurrent: boolean): Child {
	const edit = () => void (forms.f.settings = { ...blank(), id: s.id, name: s.name, url: s.url, auth: s.auth, who: s.who });
	return (
		<ui.box key={s.id} style={{ borderTop: "1px solid divider" }}>
			<ui.box style={{ flexDirection: "row", gap: 12, alignItems: "center", padding: "s4 s6" }}>
				<ui.icon icon="server" style={{ width: 16, height: 16, color: "text2", alignSelf: "flex-start", marginTop: 1, flexShrink: 0 }} />
				<ui.box style={{ flex: 1, minWidth: 0, gap: 2 }}>
					<ui.box style={{ flexDirection: "row", gap: 8, alignItems: "center" }}>
						<ui.text style={{ fontWeight: 500, ...line }}>{s.name}</ui.text>
						{isCurrent && servers().length > 1 ? <ui.tag tone="accent">Shown</ui.tag> : null}
					</ui.box>
					<ui.text style={{ fontSize: "small", color: "text2", ...line }}>{[api.baseOf(s.url), isCurrent && state.version ? `Proxmox VE ${state.version}` : "", s.certificate ? "its own certificate, trusted" : ""].filter(Boolean).join(" · ")}</ui.text>
					<ui.text style={{ fontSize: "small", color: "text3", ...line }}>{`As ${s.who}${s.auth === "password" ? ", with its password" : ""}`}</ui.text>
				</ui.box>
				<ui.menu label="" icon="more" kind="ghost" tooltip={`Act on ${s.name}`}>
					{isCurrent ? null : <ui.item icon="eye" label="Show it" onClick={() => setCurrent(s.id)} />}
					<ui.item icon="pencil" label="Change…" onClick={edit} />
					<ui.item icon="trash" label="Remove…" danger onClick={() => confirmDialog(`Remove ${s.name}?`, `Swarm forgets ${s.name} and its ${s.auth === "token" ? "token" : "password"}. Proxmox keeps everything.`, `Remove ${s.name}`, () => { removeServer(s.id); forget(); }, { keep: "Keep it" })} />
				</ui.menu>
			</ui.box>
		</ui.box>
	);
}

/** What the watch tells, each on or off, and how full a storage is before it's told. */
function alertsCard(): Child {
	const a = alerts();
	const toggleRow = (key: Exclude<keyof Alerts, "storage">, title: string, sub: string) => (
		<ui.box key={key} style={{ flexDirection: "row", gap: 12, alignItems: "center", padding: "s4 s6", borderTop: "1px solid divider" }}>
			<ui.box style={{ flex: 1, minWidth: 0, gap: 2 }}>
				<ui.text style={{ fontWeight: 500 }}>{title}</ui.text>
				<ui.text style={{ fontSize: "small", color: "text3" }}>{sub}</ui.text>
			</ui.box>
			<ui.toggle tooltip={title} checked={a[key]} onChange={(v) => setAlerts({ [key]: v })} />
		</ui.box>
	);
	return (
		<ui.card padding="s0" gap="s0">
			<ui.box style={{ padding: "s4 s6", gap: 2 }}>
				<ui.text style={{ fontWeight: 500 }}>Alerts</ui.text>
				<ui.text style={{ fontSize: "small", color: "text2" }}>{`Every server is looked at every few minutes, the page open or not, and each of these is told once, as it happens: a notification while you're away, on your phone too.`}</ui.text>
			</ui.box>
			{toggleRow("backups", "A backup fails", "Its guest, its server, and why.")}
			{toggleRow("nodes", "A node goes offline", "And as it's back.")}
			<ui.box style={{ flexDirection: "row", gap: 12, alignItems: "center", padding: "s4 s6", borderTop: "1px solid divider" }}>
				<ui.box style={{ flex: 1, minWidth: 0, gap: 2 }}>
					<ui.text style={{ fontWeight: 500 }}>A storage fills up</ui.text>
					<ui.text style={{ fontSize: "small", color: "text3" }}>As it passes the mark.</ui.text>
				</ui.box>
				<ui.select label="Storage's mark" value={String(a.storage)} options={[{ value: "0", label: "Never" }, { value: "0.8", label: "At 80%" }, { value: "0.85", label: "At 85%" }, { value: "0.9", label: "At 90%" }, { value: "0.95", label: "At 95%" }]} onChange={(v) => setAlerts({ storage: Number(v) })} />
			</ui.box>
			{toggleRow("disks", "A disk is failing", "As SMART says, or worn out.")}
			{toggleRow("hot", "A drive runs hot", "An NVMe drive past 70 °C, an SSD past 65, a hard drive past 55.")}
			{toggleRow("ceph", "Ceph's health", "Turning to a warning or an error, and healthy again.")}
			{toggleRow("ha", "HA can't keep a guest running", "It's in error, on any node.")}
		</ui.card>
	);
}

/** The VMs agents may run commands in, on each server: each one's switch, to turn off here. */
function execCard(): Child {
	const rows = servers().flatMap((s) => Object.entries(exec.allowedOn(s.id)).map(([vmid, a]) => ({ s, vmid: Number(vmid), a })));
	return (
		<ui.card padding="s0" gap="s0">
			<ui.box style={{ padding: "s4 s6", gap: 2 }}>
				<ui.text style={{ fontWeight: 500 }}>Agents' commands</ui.text>
				<ui.text style={{ fontSize: "small", color: "text2" }}>{`The VMs agents may run commands in, as root, through their QEMU guest agent (swarm proxmox exec). Allow one on its page, under Summary; agents can't allow one themselves.`}</ui.text>
			</ui.box>
			{rows.length ? (
				rows.map(({ s, vmid, a }) => (
					<ui.box key={`${s.id}/${vmid}`} style={{ flexDirection: "row", gap: 12, alignItems: "center", padding: "s4 s6", borderTop: "1px solid divider" }}>
						<ui.box style={{ flex: 1, minWidth: 0, gap: 2 }}>
							<ui.text style={{ fontWeight: 500 }}>{`${a.name || vmid} (${vmid})`}</ui.text>
							<ui.text style={{ fontSize: "small", color: "text3" }}>{`${servers().length > 1 ? `${s.name}, a` : "A"}llowed ${new Date(a.at).toLocaleDateString()}; ${exec.runsIn(s.id, vmid).length || "no"} ${exec.runsIn(s.id, vmid).length === 1 ? "command" : "commands"} since`}</ui.text>
						</ui.box>
						<ui.toggle tooltip={`Agents may run commands in ${a.name || vmid}`} checked onChange={() => exec.disallow(s.id, vmid)} />
					</ui.box>
				))
			) : (
				<ui.box style={{ padding: "s4 s6", borderTop: "1px solid divider" }}>
					<ui.text style={{ fontSize: "small", color: "text3" }}>None.</ui.text>
				</ui.box>
			)}
		</ui.card>
	);
}

export function settingsPage({ args }: RenderContext): Child {
	setPhone(args);
	const all = servers();
	if (!all.length) forms.f.settings ??= blank();
	if (forms.f.settings) return formView(forms.f.settings);
	const cur = current();
	return (
		<ui.box style={{ gap: 16 }}>
			<ui.card padding="s0" gap="s0">
				<ui.box style={{ flexDirection: "row", gap: 12, alignItems: "center", padding: "s4 s6" }}>
					<ui.text style={{ fontWeight: 500, flex: 1 }}>{all.length === 1 ? "Server" : "Servers"}</ui.text>
					<ui.button size="sm" icon="plus" onClick={() => void (forms.f.settings = blank())}>Add server</ui.button>
				</ui.box>
				{all.map((s) => serverRow(s, s.id === cur?.id))}
			</ui.card>
			{state.needsCode ? codeCard() : state.certificate && cur ? certCard(state.certificate, true, () => { trustCertificate(cur.id, state.certificate); state.certificate = ""; state.err = ""; void readList(); }) : state.err ? problem(state.err) : null}
			{alertsCard()}
			{execCard()}
			<ui.box style={{ flexDirection: "row" }}>
				<ui.link label="Open the Proxmox page" href={`swarm://plugin/${PAGE}`} />
			</ui.box>
		</ui.box>
	);
}
