// A device's settings as the drawer beside it and sim_device read them:
// how each reads on iOS (simctl ui, the Accessibility defaults, TCC) and
// Android (settings, dumpsys), what each OS has (what one lacks isn't
// offered there), and the app in front with what it may use. Pure: the
// scripts that read them, and what their output says. No Swarm here, for
// the tests.

import { SimError } from "./devices";

export type OS = "ios" | "android";
export type PermState = "allowed" | "denied" | "asks";

export interface Perm {
	/** What grants it: simctl privacy's service (photos), Android's permission (android.permission.CAMERA). */
	id: string;
	label: string;
	state: PermState;
}

/** A device's settings as they are; a setting left out isn't on that OS, or couldn't be read. */
export interface DevState {
	/** The user's app in front (Android: resumed; iOS: the last of theirs started that runs), null for none. */
	app: { id: string; name: string } | null;
	appearance?: "light" | "dark";
	/** iOS's content size (large), Android's font scale (1.0). */
	textSize?: string;
	/** Android's colour correction: none, grayscale, protanomaly, deuteranomaly, tritanomaly. */
	filter?: string;
	motion?: boolean;
	contrast?: boolean;
	transparency?: boolean;
	bold?: boolean;
	offline?: boolean;
	/** What the app in front may use, as it asked in its Info.plist or manifest. */
	perms: Perm[];
}

/** The switches each OS has, by sim_device's action: the drawer's Accessibility and Network rows. */
export const SWITCHES: { action: string; key: keyof DevState; label: string; os: OS[] }[] = [
	{ action: "reduce-motion", key: "motion", label: "Reduce motion", os: ["ios", "android"] },
	{ action: "increase-contrast", key: "contrast", label: "Increase contrast", os: ["ios", "android"] },
	{ action: "reduce-transparency", key: "transparency", label: "Reduce transparency", os: ["ios"] },
	{ action: "bold-text", key: "bold", label: "Bold text", os: ["ios", "android"] },
	{ action: "offline", key: "offline", label: "Offline", os: ["android"] },
];

export const FILTERS: [string, string][] = [
	["none", "None"],
	["grayscale", "Grayscale"],
	["protanomaly", "Red-green (protanomaly)"],
	["deuteranomaly", "Green-red (deuteranomaly)"],
	["tritanomaly", "Blue-yellow (tritanomaly)"],
];
/** Android's accessibility_display_daltonizer for each filter. */
const DALTONIZER: Record<string, string> = { grayscale: "0", protanomaly: "11", deuteranomaly: "12", tritanomaly: "13" };

/** iOS's Accessibility defaults (com.apple.Accessibility), by the switch they are. */
export const IOS_AX: Record<string, string> = { motion: "ReduceMotionEnabled", transparency: "EnhancedBackgroundContrastEnabled", bold: "EnhancedTextLegibilityEnabled" };

/** What iOS asks before an app uses, as TCC names it, its Info.plist's key, and simctl privacy's service. */
const IOS_SERVICES: { tcc: string; plist: string[]; id: string; label: string }[] = [
	{ tcc: "kTCCServicePhotos", plist: ["NSPhotoLibraryUsageDescription"], id: "photos", label: "Photos" },
	{ tcc: "kTCCServicePhotosAdd", plist: ["NSPhotoLibraryAddUsageDescription"], id: "photos-add", label: "Adding photos" },
	{ tcc: "kTCCServiceAddressBook", plist: ["NSContactsUsageDescription"], id: "contacts", label: "Contacts" },
	{ tcc: "kTCCServiceCalendar", plist: ["NSCalendarsUsageDescription", "NSCalendarsFullAccessUsageDescription", "NSCalendarsWriteOnlyAccessUsageDescription"], id: "calendar", label: "Calendars" },
	{ tcc: "kTCCServiceReminders", plist: ["NSRemindersUsageDescription", "NSRemindersFullAccessUsageDescription"], id: "reminders", label: "Reminders" },
	{ tcc: "kTCCServiceMicrophone", plist: ["NSMicrophoneUsageDescription"], id: "microphone", label: "Microphone" },
	{ tcc: "kTCCServiceMotion", plist: ["NSMotionUsageDescription"], id: "motion", label: "Motion and fitness" },
	{ tcc: "kTCCServiceMediaLibrary", plist: ["NSAppleMusicUsageDescription"], id: "media-library", label: "Media library" },
	{ tcc: "kTCCServiceSiri", plist: ["NSSiriUsageDescription"], id: "siri", label: "Siri" },
];

/** Android's runtime permissions the drawer shows, in its order; the first of a label's is what's granted. */
const ANDROID_PERMS: [string, string][] = [
	["android.permission.CAMERA", "Camera"],
	["android.permission.POST_NOTIFICATIONS", "Notifications"],
	["android.permission.READ_MEDIA_IMAGES", "Photos"],
	["android.permission.READ_EXTERNAL_STORAGE", "Photos"],
	["android.permission.RECORD_AUDIO", "Microphone"],
	["android.permission.ACCESS_FINE_LOCATION", "Location"],
	["android.permission.ACCESS_COARSE_LOCATION", "Location"],
	["android.permission.READ_CONTACTS", "Contacts"],
	["android.permission.READ_CALENDAR", "Calendar"],
	["android.permission.ACTIVITY_RECOGNITION", "Physical activity"],
	["android.permission.BLUETOOTH_CONNECT", "Nearby devices"],
];

/**
 * Reads an iOS simulator's settings on its Mac: $1 its UDID. Its user
 * apps with their Info.plist's usage keys, the running ones, and what TCC
 * has of each.
 */
export const IOS_READ = `u="$1"; D="$HOME/Library/Developer/CoreSimulator/Devices/$u/data"
echo "appearance	$(xcrun simctl ui "$u" appearance 2>/dev/null)"
echo "text	$(xcrun simctl ui "$u" content_size 2>/dev/null)"
echo "contrast	$(xcrun simctl ui "$u" increase_contrast 2>/dev/null)"
for k in ${Object.values(IOS_AX).join(" ")}; do echo "ax	$k	$(xcrun simctl spawn "$u" defaults read com.apple.Accessibility "$k" 2>/dev/null)"; done
xcrun simctl listapps "$u" 2>/dev/null | plutil -convert json -o - - 2>/dev/null | /usr/bin/python3 -c '
import json, sys
for k, v in json.load(sys.stdin).items():
    if v.get("ApplicationType") != "User": continue
    print("app\\t%s\\t%s\\t%s" % (k, v.get("CFBundleDisplayName") or v.get("CFBundleName") or k, " ".join(x for x in v if x.endswith("UsageDescription"))))' 2>/dev/null
xcrun simctl spawn "$u" launchctl list 2>/dev/null | awk '$1 != "-" && $3 ~ /^UIKitApplication:/ {print "run\\t" $1 "\\t" $3}'
sqlite3 "$D/Library/TCC/TCC.db" "select service, client, auth_value from access where client not like 'com.apple.%'" 2>/dev/null | tr '|' '\\t' | sed 's/^/tcc	/'
exit 0`;

/** Reads an emulator's settings, in its shell: the app resumed, and its runtime permissions where it's the user's. */
export const ANDROID_READ = `echo "appearance	$(cmd uimode night 2>/dev/null)"
echo "text	$(settings get system font_scale)"
echo "dalt	$(settings get secure accessibility_display_daltonizer_enabled)	$(settings get secure accessibility_display_daltonizer)"
echo "anim	$(settings get global animator_duration_scale)"
echo "contrast	$(settings get secure high_text_contrast_enabled)"
echo "bold	$(settings get secure font_weight_adjustment)"
echo "airplane	$(settings get global airplane_mode_on)"
echo "sdk	$(getprop ro.build.version.sdk)"
p=$(dumpsys activity activities 2>/dev/null | grep -m1 -E 'topResumedActivity|mResumedActivity' | grep -oE '[A-Za-z0-9_.]+/' | head -1 | tr -d /)
if [ -n "$p" ] && pm list packages -3 2>/dev/null | grep -qx "package:$p"; then
  echo "front	$p	$(dumpsys package "$p" 2>/dev/null | grep -m1 -oE 'nonLocalizedLabel=[^ ]+' | cut -d= -f2)"
  dumpsys package "$p" 2>/dev/null | grep -E '^ +android\\.permission\\.[A-Z_]+: granted=' | sed 's/^ *//; s/^/perm	/'
fi
exit 0`;

const lines = (out: string) => out.split("\n").map((l) => l.replace(/\r$/, "").split("\t"));
const yes = (v: string | undefined) => /^(1|yes|true|enabled)$/i.test((v ?? "").trim());

/** What IOS_READ printed, as the drawer shows it; last is the app the user or an agent last launched there. */
export function parseIOS(out: string, last = ""): DevState {
	const s: DevState = { app: null, perms: [] };
	const apps = new Map<string, { name: string; keys: string[] }>();
	const running: { pid: number; id: string }[] = [];
	const tcc = new Map<string, number>();
	for (const [k, a = "", b = "", c = ""] of lines(out)) {
		if (k === "appearance" && /^(light|dark)$/.test(a.trim())) s.appearance = a.trim() as "light" | "dark";
		else if (k === "text" && /^[a-z-]+$/.test(a.trim()) && !/^(unknown|unsupported)$/.test(a.trim())) s.textSize = a.trim();
		else if (k === "contrast" && /^(enabled|disabled)$/.test(a.trim())) s.contrast = a.trim() === "enabled";
		else if (k === "ax") {
			const key = Object.entries(IOS_AX).find(([, v]) => v === a)?.[0] as keyof DevState | undefined;
			// Not written yet reads as off: iOS's default.
			if (key) (s as any)[key] = yes(b);
		} else if (k === "app" && a) apps.set(a, { name: b || a, keys: c.split(" ").filter(Boolean) });
		else if (k === "run") {
			const id = /^UIKitApplication:([^[]+)/.exec(b)?.[1];
			if (id && Number(a)) running.push({ pid: Number(a), id });
		} else if (k === "tcc" && a && b) tcc.set(`${a} ${b}`, Number(c));
	}
	const mine = running.filter((r) => apps.has(r.id)).sort((x, y) => y.pid - x.pid);
	const front = mine.find((r) => r.id === last) ?? mine[0];
	if (!front) return s;
	const app = apps.get(front.id)!;
	s.app = { id: front.id, name: app.name };
	for (const sv of IOS_SERVICES) {
		const v = tcc.get(`${sv.tcc} ${front.id}`);
		if (v === undefined && !sv.plist.some((k) => app.keys.includes(k))) continue;
		s.perms.push({ id: sv.id, label: sv.label, state: v === undefined ? "asks" : v >= 2 ? "allowed" : "denied" });
	}
	return s;
}

/** What ANDROID_READ printed, as the drawer shows it. */
export function parseAndroid(out: string): DevState {
	const s: DevState = { app: null, perms: [] };
	let sdk = 0;
	const perms = new Map<string, PermState>();
	for (const [k, a = "", b = ""] of lines(out)) {
		const v = a.trim();
		if (k === "appearance") s.appearance = /yes/i.test(v) ? "dark" : /no|auto/i.test(v) ? "light" : undefined;
		else if (k === "text" && /^\d/.test(v)) s.textSize = String(Number(v));
		else if (k === "dalt") s.filter = yes(v) ? (Object.entries(DALTONIZER).find(([, n]) => n === b.trim())?.[0] ?? "grayscale") : "none";
		else if (k === "anim") s.motion = v === "0" || v === "0.0";
		else if (k === "contrast") s.contrast = yes(v);
		else if (k === "bold") s.bold = Number(v) > 0;
		else if (k === "airplane") s.offline = yes(v);
		else if (k === "sdk") sdk = Number(v) || 0;
		else if (k === "front" && v) s.app = { id: v, name: b.trim() && b.trim() !== "null" ? b.trim() : v };
		else if (k === "perm") {
			const m = /^(android\.permission\.[A-Z_]+): granted=(true|false)(?:, flags=\[([^\]]*)\])?/.exec(a);
			if (m) perms.set(m[1]!, m[2] === "true" ? "allowed" : /USER_SET|USER_FIXED/.test(m[3] ?? "") ? "denied" : "asks");
		}
	}
	// Bold text came with Android 12.
	if (sdk && sdk < 31) delete s.bold;
	const seen = new Set<string>();
	for (const [id, label] of ANDROID_PERMS) {
		const st = perms.get(id);
		if (!st || seen.has(label)) continue;
		seen.add(label);
		s.perms.push({ id, label, state: st });
	}
	return s;
}

/** A switch's sim_device value: on or off (true, yes, 1, enabled…). */
export function onOff(value: string): boolean {
	const v = value.trim().toLowerCase();
	if (/^(on|true|yes|1|enabled|enable)$/.test(v)) return true;
	if (/^(off|false|no|0|disabled|disable)$/.test(v)) return false;
	throw new SimError(`${value}: on or off.`);
}

/** The emulator's shell lines that set a switch or the colour filter, by sim_device's action; null where Android has none. */
export function androidScript(action: string, value: string): string | null {
	if (action === "colour-filter" || action === "color-filter") {
		const v = value.trim().toLowerCase();
		if (v === "none" || v === "off") return "settings put secure accessibility_display_daltonizer_enabled 0";
		const n = DALTONIZER[v];
		if (n === undefined) throw new SimError(`colour-filter is ${FILTERS.map(([k]) => k).join(", ")}.`);
		return `settings put secure accessibility_display_daltonizer ${n}; settings put secure accessibility_display_daltonizer_enabled 1`;
	}
	switch (action) {
		case "reduce-motion": {
			const scale = onOff(value) ? "0" : "1";
			return ["window_animation_scale", "transition_animation_scale", "animator_duration_scale"].map((k) => `settings put global ${k} ${scale}`).join("; ");
		}
		case "increase-contrast":
			return `settings put secure high_text_contrast_enabled ${onOff(value) ? 1 : 0}`;
		case "bold-text":
			return `settings put secure font_weight_adjustment ${onOff(value) ? 300 : 0}`;
		case "offline":
			return `cmd connectivity airplane-mode ${onOff(value) ? "enable" : "disable"}`;
	}
	return null;
}

/** The Mac's command (simctl's arguments) that sets a switch on an iOS simulator, by sim_device's action; null where iOS has none. */
export function iosArgs(action: string, udid: string, value: string): string[] | null {
	switch (action) {
		case "increase-contrast":
			return ["ui", udid, "increase_contrast", onOff(value) ? "enabled" : "disabled"];
		case "reduce-motion":
		case "reduce-transparency":
		case "bold-text": {
			const key = IOS_AX[action === "reduce-motion" ? "motion" : action === "bold-text" ? "bold" : "transparency"]!;
			return ["spawn", udid, "defaults", "write", "com.apple.Accessibility", key, "-bool", onOff(value) ? "YES" : "NO"];
		}
	}
	return null;
}

/** A state as an agent reads it: a line each. */
export function stateText(name: string, os: OS, s: DevState): string {
	const on = (b: boolean | undefined) => (b === undefined ? undefined : b ? "on" : "off");
	const rows: [string, string | undefined][] = [
		["App in front", s.app ? `${s.app.name} (${s.app.id})` : "none of the user's apps"],
		["appearance", s.appearance],
		["text-size", s.textSize],
		["colour-filter", s.filter],
		...SWITCHES.filter((w) => w.os.includes(os)).map((w): [string, string | undefined] => [w.action, on(s[w.key] as boolean | undefined)]),
	];
	const perms = s.perms.map((p) => `${p.label} (${p.id}): ${p.state}`);
	return [`${name}:`, ...rows.filter(([, v]) => v !== undefined).map(([k, v]) => `${k}: ${v}`), ...(s.app ? [perms.length ? `${s.app.name} may use: ${perms.join("; ")}` : `${s.app.name} asks for nothing these settings change.`] : [])].join("\n");
}
