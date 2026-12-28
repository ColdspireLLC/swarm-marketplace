// The user's own simulators, for the Simulator page: listed from simctl on
// each Mac of the list (hosts.ts) and from the Android SDK where there's
// one, each device with its computer; booted as the user
// picks one, and made, erased, deleted, given a 120 Hz twin or switched
// between light and dark from the page. The agents' pool (pool.ts) is
// apart: its devices show on the page only to be watched.
import { settings, storage, ui } from "swarm";
export type { Device } from "./picker";
import { sdk as findSdk, type Sdk } from "./android";
import { avdId, avdOf, type Place } from "./picker";
import { fleet, labelOf, refreshHosts, type Host } from "./hosts";
import { findComputer } from "./computers";
import { launch as iosLaunch, mac, readSettings as iosRead, setting as iosSetting, terminate as iosTerminate } from "./ios";
import { openURL as androidOpenURL, readSettings as androidRead, relaunch as androidRelaunch, setting as androidSetting, terminate as androidTerminate } from "./android";
import type { DevState, Perm } from "./devset";
import { pngSize, unbase64 } from "./devices";
import { chooseDevice, iosDevices, isAgentName, TWIN_SCRIPT, TWIN_SUFFIX, twinTypeId, type Device, type Used } from "./picker";
import { message, pool, where } from "./state";
import type { Where } from "./where";

/** What the page shows: the devices as last listed, and where they are. */
export const page = ui.store({
	devices: [] as Device[],
	/** When they were last listed; 0 never. */
	at: 0,
	loading: false,
	/** The computers they're on, in the list's order; mac: iOS simulators can be made there. */
	places: [] as (Place & { mac: boolean })[],
	/** Why a computer's couldn't be listed (no Xcode, it's away), by its id. */
	problems: {} as Record<string, string>,
	/** What's under way on a device: id → "Booting", "Erasing"… */
	busy: {} as Record<string, string>,
});

/** What the user did on the page, in a window: the last action's failure, said over the screen until the next, and the picker's search. Each window's own (window), so a failure or a search on a desktop isn't on the phone. */
export const own = ui.store({ error: "", query: "" }, { window: true });

interface Saved {
	picked?: string;
	used: Used;
}
const SAVE = "page";
export const saved = (): Saved => storage.get<Saved>(SAVE) ?? { used: {} };
function save(patch: Partial<Saved>) {
	storage.set(SAVE, { ...saved(), ...patch });
}

/** The device the page shows now. */
export const current = (): Device | undefined => chooseDevice(page.devices, saved().picked, String(settings.get("defaultDevice") ?? ""));

/** The computer a device is on, as said. */
export const placeName = (d: Pick<Device, "host">) => labelOf(d.host);

/** The computers' names, as said where none is meant: "Anthonys-Mac-mini", "your computers". */
export const placesSaid = () => (page.places.length === 1 ? page.places[0]!.name : page.places.length ? "your computers" : "the Mac");

/** Why none could be listed: each computer's reason, named where there are several; "" where one was. */
export function problem(): string {
	const list = page.places.filter((p) => page.problems[p.id]);
	if (page.at && !page.places.some((p) => p.mac) && !page.devices.length) return "No Mac is in the Simulators settings: iOS simulators run on a Mac with Xcode, joined to Swarm.";
	if (!list.length || list.length < page.places.length) return "";
	return list.map((p) => page.problems[p.id]!).join(" ");
}

/** The Macs a simulator can be made on now. */
export const macs = () => page.places.filter((p) => p.mac && !page.problems[p.id]);

/**
 * An agents' simulator that's none of this Swarm's pool: left by a list
 * from before, or another Swarm's. The user may shut it down and delete
 * it. By its name and computer, which are known before it's looked at;
 * bb's are bb's.
 */
export const stray = (d: Device) => {
	const n = Number((d.platform === "ios" ? /^Swarm agent (\d+) · /.exec(d.name) : /^swarm_agent_(\d+)$/.exec(avdOf(d)))?.[1] ?? 0);
	return !!d.agent && n > 0 && !pool.slots.some((s) => s.platform === d.platform && s.n === n && (!s.host || s.host === d.host));
};

// ---- Listing ----

/** Lists them again where the last list is older than maxAge. */
export function refreshIfStale(maxAge = 30_000) {
	if (page.loading || Date.now() - page.at < maxAge) return;
	void refresh();
}

let listing: Promise<void> | null = null;

/** Lists every device again, each computer's as it answers: one that's slow doesn't hold the others'. */
export function refresh(): Promise<void> {
	listing ??= (async () => {
		page.loading = true;
		try {
			const list = await refreshHosts();
			const mac = (h: Host) => h.os === "darwin" || h.probe?.os === "darwin" || (h.os === undefined && h.probe?.os !== "linux");
			page.places = list.map((h) => ({ id: h.id, name: h.name, mac: mac(h) }));
			const here = new Set(list.map((h) => h.id));
			page.devices = page.devices.filter((d) => here.has(d.host));
			page.problems = Object.fromEntries(Object.entries(page.problems).filter(([id]) => here.has(id)));
			await Promise.all(
				list.map(async (h) => {
					const was = page.devices.filter((d) => d.host === h.id);
					const [ios, android] = h.offline ? [was, []] : await Promise.all([mac(h) ? listIOS(h) : [], listAndroid(h.where, h.id)]);
					if (h.offline) said(h.id, `${h.name} isn't connected to Swarm just now.`);
					else if (!mac(h)) said(h.id, "");
					const nth = (d: Device) => list.findIndex((x) => x.id === d.host);
					page.devices = [...page.devices.filter((d) => d.host !== h.id), ...ios, ...android].sort((a, b) => nth(a) - nth(b));
				}),
			);
		} finally {
			page.at = Date.now();
			page.loading = false;
			listing = null;
		}
	})();
	return listing;
}

function said(host: string, why: string) {
	if ((page.problems[host] ?? "") === why) return;
	const { [host]: _, ...rest } = page.problems;
	page.problems = why ? { ...rest, [host]: why } : rest;
}

async function listIOS(h: Host): Promise<Device[]> {
	try {
		const list = iosDevices(await mac(h.where, `xcrun simctl list devices available -j`), h.id);
		said(h.id, "");
		return list;
	} catch (e) {
		said(h.id, /xcrun|simctl|xcode-select/i.test(message(e)) ? `Xcode isn't set up on ${h.name}: install it, open it once, and choose its command line tools (xcode-select).` : `${h.name}: ${message(e)}`);
		return [];
	}
}

/** Android's SDK on a computer, or null where there's none (its Android is then left out, quietly). */
async function sdkAt(w: Where): Promise<Sdk | null> {
	if (w.offline) return null;
	try {
		return await findSdk(w, String(settings.get("androidSdk") ?? ""), "-");
	} catch {
		return null;
	}
}

/** Android's SDK where a device is. */
async function androidAt(d: Device): Promise<{ w: Where; s: Sdk } | null> {
	const w = await where(d);
	const s = await sdkAt(w);
	return s && { w, s };
}

/** Android's version of an API level: 36 → 16. */
const androidVersion = (api: number) => (api >= 30 ? String(api - 20) : api >= 29 ? "10" : api >= 28 ? "9" : String(api));

/**
 * The user's own AVDs (in ~/.android/avd, or $ANDROID_AVD_HOME as they set
 * it), not the agents', each with its API level and its serial while it
 * runs.
 */
async function listAndroid(w: Where, host: string): Promise<Device[]> {
	const s = await sdkAt(w);
	if (!s) return [];
	const o = await mac(
		w,
		`adb="$1"; home="\${ANDROID_AVD_HOME:-$HOME/.android/avd}"
for f in "$home"/*.ini; do [ -f "$f" ] || continue; n=$(basename "$f" .ini)
  p=$(sed -n 's/^path=//p' "$f" | head -1); [ -n "$p" ] || p="$home/$n.avd"
  api=$(sed -n 's|^image.sysdir.1=system-images/android-\\([0-9]*\\).*|\\1|p' "$p/config.ini" 2>/dev/null | head -1)
  dn=$(sed -n 's/^avd.ini.displayname=//p' "$p/config.ini" 2>/dev/null | head -1)
  echo "avd	$n	\${api:-0}	$dn"
done
for x in $("$adb" devices 2>/dev/null | awk '/^emulator-[0-9]+/ && $2=="device" {print $1}'); do echo "run	$x	$("$adb" -s "$x" emu avd name 2>/dev/null | head -1 | tr -d '\\r')"; done; exit 0`,
		[s.adb],
	).catch(() => "");
	const runningSerial = new Map<string, string>();
	const avds: Device[] = [];
	for (const l of o.split("\n")) {
		const [k, x, y, z] = l.split("\t");
		if (k === "run" && x && y) runningSerial.set(y.trim(), x);
		if (k === "avd" && x && !isAgentName(x)) avds.push({ id: avdId(host, x), host, platform: "android", name: z?.trim() || x.replace(/_/g, " "), state: "Shutdown", os: Number(y) ? `Android ${androidVersion(Number(y))}` : "Android" });
	}
	for (const d of avds) {
		const serial = runningSerial.get(avdOf(d));
		if (serial) Object.assign(d, { state: "Booted", serial });
	}
	return avds;
}

// ---- Acting ----

/** Runs what the user asked of a device, said as busy meanwhile; a failure said over the screen, and returned (null: done). */
async function doing(d: Device, what: string, fn: () => Promise<unknown>): Promise<string | null> {
	if (page.busy[d.id]) return `${d.name} is ${page.busy[d.id]!.toLowerCase()} already.`;
	page.busy = { ...page.busy, [d.id]: what };
	own.error = "";
	try {
		await fn();
		return null;
	} catch (e) {
		own.error = `${d.name}: ${message(e)}`;
		return message(e);
	} finally {
		const { [d.id]: _, ...rest } = page.busy;
		page.busy = rest;
		await refresh();
	}
}

/** The Mac a device is on, reached; an error where it's away. */
async function iosAt(d: Pick<Device, "host">): Promise<Where> {
	const w = await where(d);
	if (w.offline) throw new Error(`${w.label} isn't connected to Swarm just now`);
	return w;
}

/** Shows d on the page, booting it if it's shut down. */
export function pick(d: Device): Promise<string | null> {
	save({ picked: d.id, used: { ...saved().used, [d.id]: Date.now() } });
	own.error = "";
	return d.state === "Shutdown" && !d.agent ? boot(d) : Promise.resolve(null);
}

/**
 * The devices someone means: by UDID, AVD name, or name (a whole one, else
 * the start of one), the user's before agents'; NAME@COMPUTER for one
 * computer's. Several only where more than one computer has it.
 */
export function find(q: string): Device[] {
	const cut = q.lastIndexOf("@");
	const at = cut > 0 ? findComputer(page.places, q.slice(cut + 1)) : undefined;
	const l = (at ? q.slice(0, cut) : q).trim().toLowerCase();
	if (!l) return [];
	const ds = page.devices.filter((d) => !at || d.host === at.id).sort((a, b) => Number(!!a.agent) - Number(!!b.agent));
	const tries: ((d: Device) => boolean)[] = [(d) => d.id.toLowerCase() === l, (d) => d.platform === "android" && avdOf(d).toLowerCase() === l, (d) => d.name.toLowerCase() === l, (d) => d.name.toLowerCase().startsWith(l)];
	for (const t of tries) {
		const hit = ds.filter(t);
		const mine = hit.filter((d) => !!d.agent === !!hit[0]!.agent);
		if (hit.length) return mine.filter((d, i) => mine.findIndex((x) => x.host === d.host) === i);
	}
	return [];
}

export function boot(d: Device) {
	save({ used: { ...saved().used, [d.id]: Date.now() } });
	return doing(d, "Booting", async () => {
		if (d.platform === "ios") {
			const w = await iosAt(d);
			// A first boot takes a minute or more; it's said as booting meanwhile, the list showing it so.
			setTimeout(() => void refresh(), 1500);
			await mac(w, `xcrun simctl boot "$1" 2>&1 | grep -v 'current state: Booted' >&2; xcrun simctl bootstatus "$1" -b >/dev/null`, [d.id], { timeout: 300_000 });
			return;
		}
		const a = await androidAt(d);
		if (!a) throw new Error(`no Android SDK with an emulator on ${placeName(d)}`);
		await bootAvd(a.w, a.s, avdOf(d));
	});
}

/**
 * Boots one of the user's AVDs headless, on the host's GPU, and waits
 * until Android's up. Cold, as the agents' are: one restored from a
 * snapshot on a Mac's GPU draws nothing headless.
 */
async function bootAvd(w: Where, s: Sdk, name: string) {
	const gpu = s.os === "darwin" ? "host" : s.headless ? "swiftshader_indirect" : "auto";
	await mac(
		w,
		`adb="$1"; root="$2"; name="$3"; gpu="$4"
used=$("$adb" devices | awk '/^emulator-/ {sub("emulator-","",$1); print $1}')
port=5554; while echo "$used" | grep -qx "$port" || nc -z 127.0.0.1 $port 2>/dev/null; do port=$((port+2)); done
log="\${TMPDIR:-/tmp}/swarm-avd-$name.log"
ANDROID_HOME="$root" ANDROID_SDK_ROOT="$root" nohup "$root/emulator/emulator" -avd "$name" -port $port -no-window -no-snapshot-load -no-boot-anim -gpu "$gpu" < /dev/null > "$log" 2>&1 &
pid=$!; serial=emulator-$port
for i in $(seq 270); do
  kill -0 $pid 2>/dev/null || { tail -15 "$log" >&2; exit 1; }
  [ "$("$adb" -s $serial shell getprop sys.boot_completed 2>/dev/null | tr -d '\\r')" = 1 ] && exit 0
  sleep 2
done
echo "it didn't boot in 9 minutes: $log there says why" >&2; exit 1`,
		[s.adb, s.root, name, gpu],
		{ timeout: 580_000 },
	);
}

export function shutdown(d: Device) {
	return doing(d, "Shutting down", async () => {
		if (d.platform === "ios") {
			await mac(await iosAt(d), `xcrun simctl shutdown "$1" 2>&1 | grep -v 'current state: Shutdown' >&2; exit 0`, [d.id]);
			return;
		}
		const a = await androidAt(d);
		if (a && d.serial) await mac(a.w, `"$1" -s "$2" emu kill >/dev/null 2>&1; for i in $(seq 30); do "$1" devices | grep -q "^$2\\b" || exit 0; sleep 1; done`, [a.s.adb, d.serial], { timeout: 60_000 });
	});
}

/** The AVD's folder there, from its .ini. */
const AVD_DIR = `home="\${ANDROID_AVD_HOME:-$HOME/.android/avd}"; dir=$(sed -n 's/^path=//p' "$home/$1.ini" | head -1); [ -n "$dir" ] || dir="$home/$1.avd"`;

/** Erases it: shut down, its apps, data and settings gone, as new. */
export function erase(d: Device) {
	return doing(d, "Erasing", async () => {
		if (d.platform === "ios") {
			const w = await iosAt(d);
			await mac(w, `xcrun simctl shutdown "$1" >/dev/null 2>&1; xcrun simctl erase "$1"`, [d.id], { timeout: 120_000 });
			return;
		}
		const a = await androidAt(d);
		if (!a) throw new Error("no Android SDK there");
		if (d.serial) await mac(a.w, `"$1" -s "$2" emu kill >/dev/null 2>&1; sleep 3; exit 0`, [a.s.adb, d.serial]);
		await mac(a.w, `${AVD_DIR}; rm -rf "$dir"/userdata-qemu.img* "$dir"/cache.img* "$dir"/snapshots "$dir"/*.lock`, [avdOf(d)]);
	});
}

/** Deletes it from the Mac for good (erasing only clears it). */
export function remove(d: Device) {
	return doing(d, "Deleting", async () => {
		if (d.platform === "ios") {
			const w = await iosAt(d);
			await mac(w, `xcrun simctl shutdown "$1" >/dev/null 2>&1; xcrun simctl delete "$1"`, [d.id], { timeout: 120_000 });
		} else {
			const a = await androidAt(d);
			if (!a) throw new Error("no Android SDK there");
			if (d.serial) await mac(a.w, `"$1" -s "$2" emu kill >/dev/null 2>&1; sleep 3; exit 0`, [a.s.adb, d.serial]);
			await mac(a.w, `${AVD_DIR}; rm -rf "$dir" "$home/$1.ini"`, [avdOf(d)]);
		}
		if (saved().picked === d.id) save({ picked: undefined });
	});
}

/** Light or dark, as it is now: iOS's appearance, Android's night mode; null where it can't say (shut down). */
export const looks = ui.store(new Map<string, "light" | "dark">(), { shallow: true });

export async function readLook(d: Device) {
	try {
		const o =
			d.platform === "ios"
				? await mac(await iosAt(d), `xcrun simctl ui "$1" appearance`, [d.id])
				: await (async () => {
						const a = await androidAt(d);
						return a && d.serial ? mac(a.w, `"$1" -s "$2" shell cmd uimode night`, [a.s.adb, d.serial]) : "";
					})();
		const v = /dark|yes/i.test(o) ? "dark" : /light|no/i.test(o) ? "light" : null;
		if (v && looks.get(d.id) !== v) looks.set(d.id, v);
	} catch {}
}

/** Switches it between light and dark. */
export function toggleLook(d: Device) {
	const next = looks.get(d.id) === "dark" ? "light" : "dark";
	looks.set(d.id, next);
	return doing(d, next === "dark" ? "Going dark" : "Going light", async () => {
		if (d.platform === "ios") await mac(await iosAt(d), `xcrun simctl ui "$1" appearance "$2"`, [d.id, next]);
		else {
			const a = await androidAt(d);
			if (a && d.serial) await mac(a.w, `"$1" -s "$2" shell cmd uimode night "$3"`, [a.s.adb, d.serial, next === "dark" ? "yes" : "no"]);
		}
	});
}

/** A device setting, as the agents' tools change theirs: text-size, location, status-bar… */
export function deviceSetting(d: Device, what: string, value: string, busy = "Changing it", app?: string) {
	return doing(d, busy, async () => {
		if (d.platform === "ios") await iosSetting(await iosAt(d), d.id, what, value, app);
		else {
			const a = await androidAt(d);
			if (!a || !d.serial) throw new Error("it isn't running");
			await androidSetting(a.w, a.s, d.serial, what, value, app);
		}
		if (what === "status-bar") cleanBars.set(d.id, value !== "clear");
		if (what === "location") placed.set(d.id, value);
	});
}

// ---- Its settings, for the drawer beside it ----

/** Each running device's settings as last read, by its id. */
export const devStates = ui.store(new Map<string, { at: number; state: DevState | null; problem: string }>(), { shallow: true });
const reading = new Set<string>();

/** Reads a running device's settings again: as the drawer opens, as Refresh is pressed, after each change made there. */
export async function readState(d: Device) {
	if (reading.has(d.id) || d.state !== "Booted") return;
	reading.add(d.id);
	try {
		let state: DevState;
		if (d.platform === "ios") state = await iosRead(await iosAt(d), d.id);
		else {
			const a = await androidAt(d);
			if (!a || !d.serial) throw new Error("it isn't running");
			state = await androidRead(a.w, a.s, d.serial);
		}
		devStates.set(d.id, { at: Date.now(), state, problem: "" });
		if (state.appearance && looks.get(d.id) !== state.appearance) looks.set(d.id, state.appearance);
	} catch (e) {
		devStates.set(d.id, { at: Date.now(), state: devStates.get(d.id)?.state ?? null, problem: message(e) });
	} finally {
		reading.delete(d.id);
	}
}

/** A setting changed from the drawer, shown at once, then read back from the device. */
export async function changeSetting(d: Device, what: string, value: string, patch: Partial<DevState>, busy = "Changing it") {
	const had = devStates.get(d.id);
	if (had?.state) devStates.set(d.id, { ...had, state: { ...had.state, ...patch } });
	const err = await deviceSetting(d, what, value, busy);
	await readState(d);
	return err;
}

/** Where each device was put from the page, by its id: what Location says, as neither OS tells it back. */
export const placed = ui.store(new Map<string, string>(), { shallow: true });

/** The app in front quit, or started again. */
export function frontApp(d: Device, id: string, act: "relaunch" | "quit") {
	return doing(d, act === "quit" ? "Quitting it" : "Relaunching it", async () => {
		if (d.platform === "ios") {
			const w = await iosAt(d);
			// Launch quits it first where it runs.
			await (act === "quit" ? iosTerminate(w, d.id, id) : iosLaunch(w, d.id, id));
		} else {
			const a = await androidAt(d);
			if (!a || !d.serial) throw new Error("it isn't running");
			await (act === "quit" ? androidTerminate(a.w, a.s, d.serial, id) : androidRelaunch(a.w, a.s, d.serial, id));
		}
	}).then(async (e) => (await readState(d), e));
}

/** A permission of the app in front, tapped: allowed, or denied where it was. */
export function togglePerm(d: Device, app: string, p: Perm) {
	const next = p.state === "allowed" ? "revoke" : "grant";
	const had = devStates.get(d.id);
	if (had?.state) devStates.set(d.id, { ...had, state: { ...had.state, perms: had.state.perms.map((x) => (x.id === p.id ? { ...x, state: next === "grant" ? "allowed" : "denied" } : x)) } });
	return deviceSetting(d, "permission", `${next} ${p.id}`, "Changing it", app).then(async (e) => (await readState(d), e));
}

/** Every permission of the app in front reset: it asks again. */
export function resetPerms(d: Device, app: string) {
	return deviceSetting(d, "permission", d.platform === "ios" ? "reset all" : "reset", "Resetting them", app).then(async (e) => (await readState(d), e));
}

/** Devices whose status bar shows 9:41 and full bars, as set from the page. */
export const cleanBars = ui.store(new Map<string, boolean>(), { shallow: true });

/** Opens a URL or deep link on it, as tapping a link would. */
export function openURL(d: Device, url: string) {
	return doing(d, "Opening it", async () => {
		if (d.platform === "ios") await mac(await iosAt(d), `xcrun simctl openurl "$1" "$2"`, [d.id, url]);
		else {
			const a = await androidAt(d);
			if (!a || !d.serial) throw new Error("it isn't running");
			await androidOpenURL(a.w, a.s, d.serial, url);
		}
	});
}

// ---- Unused ----

/** When each device was last on screen live (the page, a thread's panel). */
const watched = new Map<string, number>();
export const markWatched = (id: string) => void watched.set(id, Date.now());

/** How long a device the user watched may go unwatched before Shut down when unused shuts it down. */
export const UNUSED_MS = 30 * 60_000;

/**
 * Each minute, with Shut down when unused on: the user's own simulators
 * the page showed, unwatched for UNUSED_MS, shut down (not one lent, nor
 * one recording). Only those the page showed: one used in Simulator.app
 * alone is the user's business.
 */
export async function sweepUnused(busy: (d: Device) => boolean, now = Date.now()) {
	if (settings.get("shutdownUnused") !== true) return;
	for (const d of page.devices) {
		const at = watched.get(d.id);
		if (d.agent || d.state !== "Booted" || at === undefined || now - at < UNUSED_MS || busy(d)) continue;
		watched.delete(d.id);
		await shutdown(d);
	}
}

// ---- Its shape ----

/** Each device's screen in pixels, as it stands: for the page to give its live view the same shape. Kept: it doesn't change. */
export const dims = ui.store(new Map<string, { w: number; h: number }>(Object.entries(storage.get<Record<string, { w: number; h: number }>>("dims") ?? {})), { shallow: true });
const measuring = new Set<string>();

/** Learns a running device's screen size: an iOS screenshot's header, Android's wm size. */
export async function measureScreen(d: Device) {
	if (dims.has(d.id) || measuring.has(d.id)) return;
	measuring.add(d.id);
	try {
		let w = 0;
		let h = 0;
		if (d.platform === "ios") {
			const head = unbase64(await mac(await iosAt(d), `f=$(mktemp "\${TMPDIR:-/tmp}/swarm-sim.XXXXXX"); xcrun simctl io "$1" screenshot --type=png "$f" >/dev/null 2>&1 || exit 3; head -c 32 "$f" | base64; rm -f "$f"`, [d.id], { timeout: 30_000 }));
			({ width: w, height: h } = pngSize(head));
		} else {
			const a = await androidAt(d);
			const o = a && d.serial ? await mac(a.w, `"$1" -s "$2" shell wm size`, [a.s.adb, d.serial]) : "";
			const m = /(\d+)x(\d+)\s*$/.exec(o.trim());
			if (m) [w, h] = [Number(m[1]), Number(m[2])];
		}
		if (w > 0 && h > 0) {
			dims.set(d.id, { w, h });
			storage.set("dims", Object.fromEntries([...dims].slice(-100)));
		}
	} catch {
	} finally {
		measuring.delete(d.id);
	}
}

// ---- Making them ----

export interface Catalog {
	runtimes: { id: string; name: string; types: { id: string; name: string; family: string }[] }[];
}
/** Each Mac's, by its id. */
export const catalogs = ui.store(new Map<string, { at: number; value: Catalog | null; problem: string }>(), { shallow: true });

/** The models each runtime installed on a Mac can run, for New simulator. */
export async function loadCatalog(host: string, maxAge = 60_000) {
	const was = catalogs.get(host);
	if (was && Date.now() - was.at < maxAge) return;
	catalogs.set(host, { at: Date.now(), value: was?.value ?? null, problem: "" });
	try {
		const j = JSON.parse(await mac(await iosAt({ host }), `xcrun simctl list runtimes available -j`));
		const runtimes = (j.runtimes ?? [])
			.filter((r: any) => r.isAvailable !== false)
			.map((r: any) => ({ id: r.identifier, name: r.name, types: (r.supportedDeviceTypes ?? []).filter((t: any) => !/120Hz/.test(t.identifier)).map((t: any) => ({ id: t.identifier, name: t.name, family: t.productFamily ?? "" })) }))
			.sort((a: any, b: any) => (a.name.split(" ")[0] === "iOS" ? -1 : 0) - (b.name.split(" ")[0] === "iOS" ? -1 : 0) || b.name.localeCompare(a.name, undefined, { numeric: true }));
		catalogs.set(host, { at: Date.now(), value: { runtimes }, problem: "" });
	} catch (e) {
		catalogs.set(host, { at: 0, value: null, problem: message(e) });
	}
}

/** Makes a simulator of a model on a runtime of a Mac (simctl create), picks it and boots it. */
export async function create(host: string, name: string, type: string, runtime: string): Promise<string | null> {
	own.error = "";
	try {
		const udid = (await mac(await iosAt({ host }), `xcrun simctl create "$1" "$2" "$3"`, [name, type, runtime], { timeout: 120_000 })).trim();
		await refresh();
		const d = page.devices.find((x) => x.id === udid);
		if (d) void pick(d);
		return null;
	} catch (e) {
		return message(e);
	}
}

/**
 * Makes d's 120 Hz twin: its device type copied with the main display at
 * 120 Hz (once a model; bb's, if it made one, used as it is), and a
 * simulator of it on d's runtime, which the page then shows. Apple's own
 * types and d are left as they are, so what names them (Xcode schemes,
 * expo run:ios) still finds them.
 */
export async function makeTwin(d: Device): Promise<string | null> {
	let udid = "";
	const err = await doing(d, "Making a 120 Hz copy", async () => {
		if (!d.type || !d.runtime) throw new Error("its model isn't known");
		const w = await iosAt(d);
		const j = JSON.parse(await mac(w, `xcrun simctl list devicetypes -j`));
		const stock = (j.devicetypes ?? []).find((t: any) => t.identifier === d.type);
		if (!stock?.bundlePath) throw new Error("its device type isn't installed");
		udid = (await mac(w, TWIN_SCRIPT, [stock.bundlePath, twinTypeId(d.type), stock.name + TWIN_SUFFIX, d.runtime], { timeout: 120_000 })).trim().split("\n").pop()!;
		save({ picked: udid, used: { ...saved().used, [udid]: Date.now() } });
	});
	if (err) return err;
	const twin = page.devices.find((x) => x.id === udid);
	return twin ? boot(twin) : null;
}
