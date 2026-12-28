// The device's settings, beside it on the Simulator page (a drawer the
// sliders in the head opens) or, on a phone, in a sheet: the app in front
// (Relaunch, Quit), its look, accessibility, network and place, what the
// app may use, and what to send it. Each row is what simctl or adb can
// change on that OS: what one lacks isn't offered there. The agents change
// the same through sim_device and sim_app.
import { ui, type Child } from "swarm";
import { FILTERS, SWITCHES, type DevState, type Perm } from "./devset";
import { changeSetting, cleanBars, deviceSetting, devStates, frontApp, page, placed, readState, resetPerms, togglePerm, type Device } from "./mine";
import { message } from "./state";
import { say } from "./pagekit";
import { openLink } from "./page";

export const DEVSET = "simulators-devset";
export const NOTIFY = "simulators-notify";

/** Whether the drawer is open: each window's own (window), so one opened on a desktop isn't on the phone. */
export const drawer = ui.store({ open: false }, { window: true });

export const IOS_TEXT: [string, string][] = [
	["extra-small", "Extra small"],
	["small", "Small"],
	["medium", "Medium"],
	["large", "Large (default)"],
	["extra-large", "Extra large"],
	["extra-extra-large", "XXL"],
	["extra-extra-extra-large", "XXXL"],
	["accessibility-medium", "Accessibility M"],
	["accessibility-large", "Accessibility L"],
	["accessibility-extra-large", "Accessibility XL"],
	["accessibility-extra-extra-large", "Accessibility XXL"],
	["accessibility-extra-extra-extra-large", "Accessibility XXXL"],
];
export const ANDROID_TEXT: [string, string][] = [
	["0.85", "Small"],
	["1", "Default"],
	["1.15", "Large"],
	["1.3", "Largest"],
	["2", "Accessibility"],
];
export const PLACES: [string, string][] = [
	["52.5163,13.3777", "Berlin"],
	["37.3349,-122.0090", "Cupertino"],
	["40.7580,-73.9855", "New York"],
	["51.5007,-0.1246", "London"],
	["48.8584,2.2945", "Paris"],
	["35.6595,139.7005", "Tokyo"],
	["-33.8568,151.2153", "Sydney"],
];

/** Opens the settings: the drawer beside the device, or a sheet on a phone. */
export function openSettings(d: Device, compact: boolean) {
	void readState(d);
	if (compact) ui.showOverlay(DEVSET);
	else drawer.open = true;
}

/** The sliders in the head: the drawer open or shut. */
export function settingsButton(d: Device): Child {
	const on = drawer.open;
	return (
		<ui.pressable
			key="devset"
			label={on ? "Hide device settings" : "Device settings"}
			role="button"
			checked={on}
			onClick={() => (on ? (drawer.open = false) : openSettings(d, false))}
			style={{ width: 28, height: 28, alignItems: "center", justifyContent: "center", borderRadius: "button", backgroundColor: on ? "hover" : "transparent", hover: { backgroundColor: "hover" } }}
		>
			<ui.icon icon="sliders" style={{ width: 16, height: 16, color: on ? "text" : "text2" }} />
		</ui.pressable>
	);
}

// ---- Its parts ----

function group(title: string, rows: Child[], compact: boolean): Child {
	const shown = rows.filter(Boolean);
	if (!shown.length) return null;
	return (
		<ui.box key={title} style={{ gap: 6 }}>
			<ui.text style={{ fontSize: "small", fontWeight: 500, color: "text3", paddingLeft: 2 }}>{title}</ui.text>
			<ui.box style={{ borderRadius: "card", backgroundColor: compact ? "color-mix(in srgb, text 5%, transparent)" : "raised", border: compact ? undefined : "1px solid border", overflow: "hidden" }}>
				{shown.map((r, i) => (
					<ui.box key={i} style={i ? { borderTop: "1px solid divider" } : {}}>
						{r}
					</ui.box>
				))}
			</ui.box>
		</ui.box>
	);
}

function row(label: string, control: Child, o: { sub?: string; compact?: boolean } = {}): Child {
	return (
		<ui.box label={label} style={{ flexDirection: "row", alignItems: "center", gap: 10, minHeight: o.compact ? 46 : 38, padding: o.sub ? "6px 12px" : "0 12px" }}>
			<ui.box style={{ flex: 1, minWidth: 0 }}>
				<ui.text>{label}</ui.text>
				{o.sub ? <ui.text style={{ fontSize: "small", color: "text2" }}>{o.sub}</ui.text> : null}
			</ui.box>
			{control}
		</ui.box>
	);
}

/** A value with its choices, as the row shows it: the value, a chevron, a menu. */
function choice(label: string, value: string, options: [string, string][], on: (v: string) => unknown, busy: boolean): Child {
	// A value neither OS tells back (where it was put before the page did) shows as not set.
	const known = options.some(([v]) => v === value);
	return <ui.select label={label} value={known ? value : ""} options={[...(known ? [] : [{ value: "", label: value || "Not set" }]), ...options.map(([v, l]) => ({ value: v, label: l }))]} disabled={busy} onChange={(v) => v && void on(v)} />;
}

const PERM_SAID = { allowed: ["Allowed", "green"], denied: ["Denied", "red"], asks: ["Asks", "muted"] } as const;

function permRow(d: Device, app: string, p: Perm, busy: boolean, compact: boolean): Child {
	const [said, tone] = PERM_SAID[p.state];
	return (
		<ui.pressable
			key={p.id}
			label={`${p.label}: ${said}`}
			role="button"
			disabled={busy}
			onClick={() => void togglePerm(d, app, p)}
			style={{ flexDirection: "row", alignItems: "center", gap: 10, minHeight: compact ? 46 : 38, padding: "0 12px", hover: { backgroundColor: "hover" } }}
		>
			<ui.text style={{ flex: 1, minWidth: 0 }}>{p.label}</ui.text>
			<ui.tag text={said} tone={tone} />
		</ui.pressable>
	);
}

/** The settings themselves, for the drawer and the phone's sheet. */
export function settingsBody(d: Device, compact: boolean): Child {
	const read = devStates.get(d.id);
	const s: DevState | null = read?.state ?? null;
	const busy = !!page.busy[d.id];
	const ios = d.platform === "ios";
	if (!s) {
		if (!read || !read.problem) {
			if (!read) void readState(d);
			return (
				<ui.box style={{ alignItems: "center", padding: "s8" }}>
					<ui.spinner />
				</ui.box>
			);
		}
		return (
			<ui.box style={{ padding: "s4", gap: 10, alignItems: "flex-start" }}>
				<ui.text style={{ color: "red", fontSize: "small" }}>{`Its settings couldn't be read: ${read.problem}`}</ui.text>
				<ui.button label="Try again" icon="refresh" kind="soft" size="sm" onClick={() => void readState(d)} />
			</ui.box>
		);
	}
	const app = s.app;
	const set = (what: string, value: string, patch: Partial<DevState>) => void changeSetting(d, what, value, patch);
	const front = app ? (
		<ui.box style={{ flexDirection: "row", alignItems: "center", gap: 10, padding: "10px 12px" }}>
			<ui.box style={{ width: 30, height: 30, borderRadius: "control", backgroundColor: "accent", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
				<ui.text style={{ color: "#ffffff", fontWeight: 600 }}>{app.name.slice(0, 1).toUpperCase()}</ui.text>
			</ui.box>
			<ui.box style={{ flex: 1, minWidth: 0 }}>
				<ui.text style={{ fontWeight: 500, whiteSpace: "nowrap", textOverflow: "ellipsis" }}>{app.name}</ui.text>
				<ui.text style={{ fontSize: "small", color: "text3", whiteSpace: "nowrap", textOverflow: "ellipsis" }}>{app.id}</ui.text>
			</ui.box>
			<ui.button label="Relaunch" size="sm" kind="secondary" disabled={busy} onClick={() => void frontApp(d, app.id, "relaunch")} />
			<ui.button label="Quit" size="sm" kind="danger" disabled={busy} onClick={() => void frontApp(d, app.id, "quit")} />
		</ui.box>
	) : (
		<ui.box style={{ padding: "10px 12px" }}>
			<ui.text style={{ color: "text2", fontSize: "small" }}>None of your apps is in front: launch one, then Refresh.</ui.text>
		</ui.box>
	);
	const where = placed.get(d.id) ?? "";
	const places: [string, string][] = ios ? [...PLACES, ["clear", "None"]] : PLACES;
	const sw = (key: string) => SWITCHES.find((w) => w.key === key && w.os.includes(d.platform));
	const switchRow = (key: string, sub?: string) => {
		const w = sw(key);
		const v = w ? (s[w.key] as boolean | undefined) : undefined;
		if (!w || v === undefined) return null;
		return row(w.label, <ui.toggle checked={v} disabled={busy} onChange={(on) => void changeSetting(d, w.action, on ? "on" : "off", { [w.key]: on }).then((e) => !e && ios && w.action !== "increase-contrast" && say(app ? `${app.name} takes it as it starts: Relaunch it` : "Apps take it as they start"))} />, { sub, compact });
	};
	return (
		<ui.box style={{ gap: 14 }}>
			{group("App in front", [front], compact)}
			{group(
				"Look",
				[
					s.appearance
						? row(
								"Appearance",
								<ui.segmented
									label="Appearance"
									value={s.appearance}
									options={[
										{ value: "light", label: "Light" },
										{ value: "dark", label: "Dark" },
									]}
									onChange={(v) => set("appearance", v, { appearance: v as "light" | "dark" })}
								/>,
								{ compact },
							)
						: null,
					s.textSize !== undefined ? row("Text size", choice("Text size", s.textSize, ios ? IOS_TEXT : ANDROID_TEXT, (v) => set("text-size", v, { textSize: v }), busy), { compact }) : null,
					s.filter !== undefined ? row("Colour filter", choice("Colour filter", s.filter, FILTERS, (v) => set("colour-filter", v, { filter: v }), busy), { compact }) : null,
					row("Clean status bar", <ui.toggle checked={!!cleanBars.get(d.id)} disabled={busy} onChange={(on) => void deviceSetting(d, "status-bar", on ? "clean" : "clear")} />, { sub: "9:41, full bars and battery: for screenshots", compact }),
				],
				compact,
			)}
			{group("Accessibility", [switchRow("motion"), switchRow("contrast"), switchRow("transparency"), switchRow("bold")], compact)}
			{group(
				"Network and place",
				[
					switchRow("offline", "The app sees no connection"),
					row(
						"Location",
						choice(
							"Location",
							where,
							places,
							(v) => void changeSetting(d, "location", v, {}).then((e) => !e && say(v === "clear" ? `${d.name} has no location` : `${d.name} is in ${PLACES.find(([x]) => x === v)?.[1] ?? v}`)),
							busy,
						),
						{ compact },
					),
				],
				compact,
			)}
			{app
				? group(
						`${app.name} may use`,
						s.perms.length
							? [
									...s.perms.map((p) => permRow(d, app.id, p, busy, compact)),
									<ui.box style={{ flexDirection: "row", alignItems: "center", gap: 10, padding: "6px 12px", minHeight: 38 }}>
										<ui.text style={{ flex: 1, minWidth: 0, fontSize: "small", color: "text3" }}>Tap one to change it, or reset all to ask again</ui.text>
										<ui.button label="Reset" kind="ghost" size="sm" disabled={busy} onClick={() => void resetPerms(d, app.id)} />
									</ui.box>,
								]
							: [
									<ui.box style={{ padding: "10px 12px" }}>
										<ui.text style={{ fontSize: "small", color: "text2" }}>{`${app.name} asks for nothing ${ios ? "the simulator" : "the emulator"} can grant.`}</ui.text>
									</ui.box>,
								],
						compact,
					)
				: null}
			{group(
				"Send to the device",
				[
					ios && app ? row("A notification", <ui.button label="Send…" kind="ghost" size="sm" disabled={busy} onClick={() => openNotify(d, app)} />, { compact }) : null,
					row("A link", <ui.button label="Open…" kind="ghost" size="sm" disabled={busy} onClick={openLink} />, { compact }),
				],
				compact,
			)}
		</ui.box>
	);
}

/** The drawer beside the device: its head (Refresh, close), and the settings in a scroll. */
export function settingsDrawer(d: Device): Child {
	const read = devStates.get(d.id);
	return (
		<ui.box style={{ width: 360, flexShrink: 0, borderLeft: "1px solid divider", minHeight: 0 }}>
			<ui.box style={{ flexDirection: "row", alignItems: "center", gap: 4, height: 44, padding: "0 10px 0 16px", borderBottom: "1px solid divider", flexShrink: 0 }}>
				<ui.text style={{ fontWeight: 600, flex: 1 }}>Device settings</ui.text>
				<ui.iconButton icon="refresh" label="Read them again" busy={!!read && !read.state && !read.problem} onClick={() => void readState(d)} />
				<ui.iconButton icon="x" label="Close" onClick={() => (drawer.open = false)} />
			</ui.box>
			<ui.scroll style={{ flex: 1, minHeight: 0 }}>
				<ui.box style={{ padding: "12px 14px" }}>{settingsBody(d, false)}</ui.box>
			</ui.scroll>
		</ui.box>
	);
}

// ---- A notification ----

/** The notification as it's typed, for the app in front: each window's own (window). */
const notify = ui.store({ app: "", name: "", title: "", body: "", busy: false, error: "" }, { window: true });

function openNotify(d: Device, app: { id: string; name: string }) {
	Object.assign(notify, { app: app.id, name: app.name, title: app.name, body: "", busy: false, error: "" });
	ui.showOverlay(NOTIFY);
}

export function notifyBody(d: Device | undefined): Child {
	if (!d) return null;
	const go = async () => {
		if (!notify.body.trim()) return;
		notify.busy = true;
		const payload = JSON.stringify({ aps: { alert: { title: notify.title.trim() || notify.name, body: notify.body.trim() }, sound: "default" } });
		const err = await deviceSetting(d, "push", payload, "Sending it", notify.app).catch((e) => message(e));
		notify.busy = false;
		notify.error = err ?? "";
		if (!err) {
			ui.hideOverlay(NOTIFY);
			say(`Sent to ${notify.name}`);
		}
	};
	return (
		<ui.box style={{ padding: "s4 s6 s6", gap: 12 }}>
			<ui.text style={{ color: "text2", fontSize: "small" }}>{`A push notification to ${notify.name}, as its server would send one.`}</ui.text>
			<ui.field value={notify.title} placeholder="Title" onChange={(v) => (notify.title = v)} />
			<ui.field value={notify.body} placeholder="What it says" autoFocus onChange={(v) => (notify.body = v)} onSubmit={() => void go()} />
			{notify.error ? <ui.text style={{ fontSize: "small", color: "red" }}>{notify.error}</ui.text> : null}
			<ui.box style={{ flexDirection: "row", gap: 8, justifyContent: "flex-end" }}>
				<ui.button label="Cancel" kind="ghost" onClick={() => ui.hideOverlay(NOTIFY)} />
				<ui.button label={notify.busy ? "Sending…" : "Send"} kind="primary" disabled={notify.busy || !notify.body.trim()} onClick={() => void go()} />
			</ui.box>
		</ui.box>
	);
}
