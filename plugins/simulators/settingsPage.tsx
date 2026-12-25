// The plugin's page of Settings: how many simulators the agents get and
// how much each may take, where they run, and what slimming leaves on.
// The settings are plugin.json's, hidden from the plain list, which this
// page lays out.
import { settings, ui, type Child } from "swarm";
import { ANDROID_CATEGORIES, ANDROID_SETTINGS, androidMemory } from "./slimandroid";
import { IOS_CATEGORIES } from "./slimios";
import { ANDROID_MAX, IOS_MAX, type Computer } from "./computers";
import { addable, changeList, fleet, refreshHosts, startWith, whyNotOn, type Host } from "./hosts";
import { doctor, examine } from "./doctor";
import { doctorBody } from "./page";

/** Text settings being edited, saved with Enter or Save: each window's own (window), so what's typed on a desktop isn't on the phone. */
const draft = ui.store(new Map<string, string>(), { shallow: true, window: true });
/** The computers that could be added, looked up as the page shows. */
const more = ui.store({ list: [] as { id: string; name: string; os?: string }[] });
/** The ssh target being typed, null while none is: each window's own (window). */
const ssh = ui.store({ target: null as string | null }, { window: true });

let lookedAt = 0;
/** Looks at the computers as the page shows, again each half minute while it does. */
function lookAt() {
	ui.now(30_000);
	if (Date.now() - lookedAt < 25_000) return;
	lookedAt = Date.now();
	setTimeout(() => void refreshHosts({ probe: 20_000, runtimes: true }).then(lookMore), 0);
}
const lookMore = async () => void (more.list = await addable());

const text = (key: string) => String(settings.get(key) ?? "");

/** Whether the page is drawn on a phone (args.compact): its cards a phone's, a wide control under its row's words. */
let compact = false;
/** A card's fill on a phone: the background, 5% toward the text. */
const CARD = "color-mix(in srgb, text 5%, transparent)";

function save(key: string) {
	if (!draft.has(key)) return;
	settings.set({ [key]: draft.get(key)!.trim() });
	draft.delete(key);
}

/** A setting's row: its title and what it does, and its control; wide, a control that goes under the words on a phone. */
function row(title: string, about: Child, control: Child, below?: Child, wide = false): Child {
	if (compact && wide) {
		below = <ui.box style={{ alignSelf: "flex-start" }}>{control}</ui.box>;
		control = null;
	}
	return (
		<ui.box label={title} style={{ gap: compact ? 10 : 8, padding: compact ? "12px 16px" : "s4 s6", minHeight: compact ? undefined : 52, justifyContent: "center" }}>
			<ui.box style={{ flexDirection: "row", gap: compact ? 12 : 16, alignItems: "center" }}>
				<ui.box style={{ flex: 1, minWidth: 0, gap: 2 }}>
					<ui.text style={{ fontWeight: 500 }}>{title}</ui.text>
					<ui.text style={{ fontSize: "small", color: "text2" }}>{about}</ui.text>
				</ui.box>
				{control}
			</ui.box>
			{below}
		</ui.box>
	);
}

function section(title: string, ...rows: Child[]): Child {
	if (compact) {
		return (
			<ui.box style={{ gap: 8 }}>
				<ui.text style={{ fontSize: "small", fontWeight: 500, color: "text3", paddingLeft: 4 }}>{title}</ui.text>
				<ui.box style={{ borderRadius: "panel", backgroundColor: CARD }}>
					{rows.map((r, i) => (
						<ui.box key={i}>
							{i ? <ui.box style={{ height: 1, marginLeft: 16, backgroundColor: "divider" }} /> : null}
							{r}
						</ui.box>
					))}
				</ui.box>
			</ui.box>
		);
	}
	return (
		<ui.box style={{ gap: 8 }}>
			<ui.text style={{ fontSize: "small", fontWeight: 600, color: "text2", paddingLeft: 4 }}>{title}</ui.text>
			<ui.box style={{ borderRadius: "panel", backgroundColor: "color-mix(in srgb, text 4%, transparent)", overflow: "hidden" }}>
				{rows.map((r, i) => (
					<ui.box key={i} style={i ? { borderTop: "1px solid divider" } : {}}>
						{r}
					</ui.box>
				))}
			</ui.box>
		</ui.box>
	);
}

function toggle(key: string, fallback = true): Child {
	const on = fallback ? settings.get(key) !== false : settings.get(key) === true;
	return <ui.toggle checked={on} onChange={(v) => void settings.set({ [key]: v })} />;
}

/**
 * A number setting: typed (saved with Enter), or
 * stepped with − and +, kept within min and max. scale is how many of the
 * setting's units one shown is (1024 MB a GB).
 */
function number(key: string, o: { min: number; max: number; fallback: number; scale?: number; unit?: string; label: string }): Child {
	const k = o.scale ?? 1;
	const now = Math.round(Number(settings.get(key) ?? o.fallback) / k);
	const typed = draft.get(key);
	const set = (v: number) => {
		draft.delete(key);
		if (Number.isFinite(v)) settings.set({ [key]: Math.min(o.max, Math.max(o.min, Math.round(v))) * k });
	};
	if ((ui.format ?? 0) >= 18) {
		// Swarm's own number field (UI format 18).
		return <ui.number value={now} min={o.min} max={o.max} unit={o.unit || undefined} label={o.label} onChange={(v) => set(v)} />;
	}
	// A Swarm before it: the plugin's own.
	return (
		<ui.box style={{ flexDirection: "row", gap: 4, alignItems: "center", flexShrink: 0 }}>
			<ui.button size="sm" kind="ghost" label="−" tooltip={`Fewer: ${o.label}`} disabled={now <= o.min} onClick={() => set(now - 1)} />
			<ui.field
				key={key}
				value={typed ?? String(now)}
				style={{ width: 52, textAlign: "center", fontFamily: "mono" }}
				onChange={(v) => void draft.set(key, v.replace(/[^0-9]/g, ""))}
				onSubmit={(v) => set(Number(v))}
			/>
			<ui.button size="sm" kind="ghost" label="+" tooltip={`More: ${o.label}`} disabled={now >= o.max} onClick={() => set(now + 1)} />
			{/* The unit's room on every row, so the steppers line up. */}
			<ui.box style={{ width: 22 }}>{o.unit ? <ui.text style={{ color: "text2" }}>{o.unit}</ui.text> : null}</ui.box>
		</ui.box>
	);
}

function input(key: string, placeholder: string): Child {
	const value = draft.has(key) ? draft.get(key)! : text(key);
	return (
		<ui.box style={{ flexDirection: "row", gap: 8, alignItems: "center" }}>
			<ui.field key={key} value={value} placeholder={placeholder} style={{ flex: 1, fontFamily: "mono" }} onChange={(v) => void draft.set(key, v)} onSubmit={() => save(key)} />
			{draft.has(key) && draft.get(key) !== text(key) ? (
				<ui.button size="sm" kind="primary" onClick={() => save(key)}>
					Save
				</ui.button>
			) : null}
		</ui.box>
	);
}

/** Changes one computer of the list. */
const change = (id: string, p: Partial<Computer>) => void changeList((l) => l.map((c) => (c.id === id ? { ...c, ...p } : c))).then(lookMore);

/** A count of a computer's, stepped or typed. */
function countOf(h: Host, key: "ios" | "android", label: string): Child {
	const max = key === "ios" ? IOS_MAX : ANDROID_MAX;
	const set = (v: number) => Number.isFinite(v) && change(h.id, { [key]: Math.min(max, Math.max(0, Math.round(v))) });
	return (
		<ui.box style={{ flexDirection: "row", gap: 8, alignItems: "center" }}>
			<ui.text style={{ fontSize: "small", color: "text2" }}>{label}</ui.text>
			{(ui.format ?? 0) >= 18 ? (
				<ui.number value={h[key]} min={0} max={max} label={`${label} for agents on ${h.name}`} onChange={(v) => set(v)} />
			) : (
				<ui.field value={String(h[key])} style={{ width: 52, textAlign: "center" }} onSubmit={(v) => set(Number(v))} />
			)}
		</ui.box>
	);
}

/** A computer's row: how it stands, how many the agents may run there, and what takes it off the list. */
function computer(h: Host): Child {
	const isMac = (h.probe?.os || h.os || "darwin") === "darwin";
	const gb = (mb: number) => `${Math.round(mb / 1024)} GB`;
	const has = [
		h.probe?.xcode ? `Xcode ${h.probe.xcode}` : "",
		h.runtimes?.length ? `iOS ${h.runtimes.join(", ")}` : "",
		h.probe && h.probe.memory >= 0 ? `${gb(h.probe.memory)} of memory free` : "",
		h.probe && h.probe.disk >= 0 ? `${gb(h.probe.disk)} of disk free` : "",
	].filter(Boolean);
	// Why agents start none there now: for each platform it's meant to have, once where it's the same.
	const why = [...new Set([h.ios > 0 ? whyNotOn(h, "ios") : "", h.android > 0 ? whyNotOn(h, "android") : "", h.offline ? whyNotOn(h, "ios") : ""].filter(Boolean))];
	return (
		<ui.box key={h.id} label={h.name} style={{ gap: 10, padding: compact ? "12px 16px" : "s4 s6" }}>
			<ui.box style={{ flexDirection: "row", gap: 12, alignItems: "flex-start" }}>
				<ui.box style={{ flex: 1, minWidth: 0, gap: 2 }}>
					<ui.text style={{ fontWeight: 500 }}>{h.name}</ui.text>
					<ui.text style={{ fontSize: "small", color: "text2" }}>{h.offline ? "Not connected to Swarm" : has.length ? has.join(" · ") : h.problem ? "Can't be reached" : "Looking at it…"}</ui.text>
				</ui.box>
				<ui.iconButton icon="x" label={`Take ${h.name} off the list`} onClick={() => void remove(h)} />
			</ui.box>
			{why.length && !h.offline ? (
				<ui.box style={{ flexDirection: "row", gap: 6, alignItems: "flex-start" }}>
					<ui.icon icon="alert" style={{ width: 13, height: 13, marginTop: 2, color: "amber", flexShrink: 0 }} />
					<ui.text style={{ fontSize: "small", color: "text2", flexShrink: 1 }}>{`Agents start none there now: it ${why.join("; it ")}.`}</ui.text>
				</ui.box>
			) : null}
			<ui.box style={{ flexDirection: "row", flexWrap: "wrap", columnGap: 20, rowGap: 10, alignItems: "center" }}>
				{isMac ? countOf(h, "ios", "iOS") : null}
				{countOf(h, "android", "Android")}
				{h.probe?.laptop ? (
					<ui.toggle checked={h.onPower} label="Only when plugged in" onChange={(v) => change(h.id, { onPower: v })} />
				) : null}
			</ui.box>
		</ui.box>
	);
}

async function remove(h: Host) {
	const yes = await ui.confirm({ title: `Take ${h.name} off the list?`, text: "The agents' simulators there are deleted once no thread uses them. Your own stay, and leave the Simulator page.", action: "Take it off" });
	if (yes) await changeList((l) => l.filter((c) => c.id !== h.id)).then(lookMore);
}

/** Adds one, as it starts out (startWith). */
const add = (m: { id: string; name: string; os?: string }) => void changeList((l) => (l.some((c) => c.id === m.id) ? l : [...l, startWith(m)])).then(() => refreshHosts({ probe: 0, runtimes: true })).then(lookMore);

/** Adding one: joined to Swarm, or over ssh. */
function adder(): Child {
	const addSsh = () => {
		const t = (ssh.target ?? "").trim();
		if (t) add({ id: `ssh:${t}`, name: t });
		ssh.target = null;
	};
	return (
		<ui.box style={{ gap: 8, padding: compact ? "12px 16px" : "s4 s6" }}>
			<ui.menu label="Add a computer" icon="plus" kind="soft" size="sm" style={{ alignSelf: "flex-start" }}>
				{() => [
					...more.list.map((m) => <ui.item key={m.id} label={m.name} detail={m.os === "darwin" ? "iOS and Android" : "Android only"} onClick={() => add(m)} />),
					more.list.length ? <ui.separator key="sep" /> : null,
					<ui.item key="ssh" label="Over ssh…" detail="Its simulators run, but don't show live" onClick={() => (ssh.target = "")} />,
				]}
			</ui.menu>
			{ssh.target !== null ? (
				<ui.box style={{ flexDirection: "row", gap: 8, alignItems: "center" }}>
					<ui.field value={ssh.target} placeholder="me@mac-mini.local" autoFocus style={{ flex: 1, fontFamily: "mono" }} onChange={(v) => (ssh.target = v)} onSubmit={addSsh} />
					<ui.button size="sm" kind="primary" label="Add" disabled={!ssh.target.trim()} onClick={addSsh} />
					<ui.button size="sm" kind="ghost" label="Cancel" onClick={() => (ssh.target = null)} />
				</ui.box>
			) : null}
		</ui.box>
	);
}

export function settingsPage({ args }: { args: { [name: string]: string } }): Child {
	compact = args.compact === "1";
	const memory = androidMemory(settings.get("androidMemory"));
	const slimSaid = settings.get("slim") !== false ? "1 GB" : "3 GB";
	lookAt();
	return (
		<ui.box style={{ gap: compact ? 24 : 20, maxWidth: 680 }}>
			<ui.text style={{ color: "text2" }}>
				Your own simulators are on the Simulator page, live. Each agent gets an iOS simulator or Android emulator of its own, made and booted for it, until its turn ends; it uses yours only when you lend it.
			</ui.text>
			{section("Computers", ...fleet.list.map(computer), adder())}
			<ui.text style={{ fontSize: "small", color: "text2", marginTop: compact ? -14 : -12, paddingLeft: 4 }}>{`How many simulators the agents may run on each at once, a thread's each: about ${slimSaid} for iOS, ${(memory / 1024).toFixed(1).replace(/\.0$/, "")} GB for Android. With 0, only your own show, on the Simulator page. A thread gets one on its own computer first, else where there's the most memory free.`}</ui.text>
			{section(
				"Your simulators",
				row("Default device", "The one the Simulator page opens on: a name or a UDID. Empty: the one you picked last, else one running, else the newest iPhone.", null, input("defaultDevice", "iPhone 17 Pro")),
				row("Shut down when unused", "Shut your simulator down after 30 minutes with nobody watching it: about 2 GB of memory back. Opening it boots it again (about 20 s).", toggle("shutdownUnused", false)),
				row("Instant reopen", "Keep the live view streaming for up to an hour after you leave, so it shows at once when you come back. A little of the Mac's CPU meanwhile.", toggle("instantReopen", false)),
				row("Captures kept", "Screenshots and recordings the page keeps; older ones are deleted.", number("captureLimit", { min: 1, max: 1000, fallback: 100, label: "captures kept", unit: "" }), undefined, true),
				row("Captures' disk budget", "The most they take on the simulators' computers together; the oldest go past it.", number("captureBudget", { min: 1, max: 50, fallback: 2048, scale: 1024, label: "disk budget for captures", unit: "GB" }), undefined, true),
			)}
			{section(
				"Doctor",
				row(
					"Check the setup",
					"Each computer's Xcode, runtimes, disk, the live view, and Android's SDK, each with what fixes it.",
					<ui.button label={doctor.busy ? "Checking…" : doctor.at ? "Check again" : "Check"} icon="heart-pulse" kind="soft" size="sm" disabled={doctor.busy} onClick={() => void examine()} />,
					doctor.at || doctor.busy ? doctorBody(false) : undefined,
				),
			)}
			{section(
				"The agents' simulators",
				row(
					"Android emulators' memory",
					"An app under test needs room: a debug React Native build takes half a gigabyte, and with less Android stops it. Applied as each next boots, its data kept.",
					number("androidMemory", { min: 2, max: 8, fallback: 3072, scale: 1024, label: "memory for each Android emulator", unit: "GB" }),
					undefined,
					true,
				),
			)}
			{section(
				"Slimming",
				row("Slim simulators", "Turn off what agents' tests rarely need, for a third of the memory: on iOS Siri, Spotlight, widgets, photo analysis and more; on Android Google's apps, sync and background processes. Applied as each next boots.", toggle("slim")),
				row("Keep in iOS simulators", `Category ids or single launchd labels left on: ${Object.keys(IOS_CATEGORIES).join(", ")}.`, null, input("keepIOS", "store, web, icloud, com.apple.healthd")),
				row("Keep in Android emulators", `Category ids or single packages left on: ${[...Object.keys(ANDROID_CATEGORIES), ...Object.keys(ANDROID_SETTINGS)].join(", ")}.`, null, input("keepAndroid", "location, media")),
			)}
			{section(
				"What they're made of",
				row("iOS model", "What agents' simulators are made of. Empty: the newest iPhone Pro of the newest iOS.", null, input("iosModel", "iPhone 17 Pro")),
				row("Android SDK", "Its folder there. Empty: $ANDROID_HOME, Android Studio's, Homebrew's, or bb's Simulator plugin's.", null, input("androidSdk", "~/Library/Android/sdk")),
				row("Android system image", "What agents' emulators are made of, on a computer that has it. Empty: the newest Google APIs image installed.", null, input("androidImage", "system-images;android-36;google_apis;arm64-v8a")),
			)}
		</ui.box>
	);
}
