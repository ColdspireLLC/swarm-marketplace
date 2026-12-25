// The computers the simulators run on, decided away from Swarm so the rules
// are tested: the list the user keeps (each with how many the agents may
// run there), what a look at one says (its memory, disk, power, Xcode), and
// why one isn't used just now.
import type { Platform, Room } from "./pool";

/** A computer of the list. Its id is Swarm's for a joined one, "server" for Swarm's own, "ssh:TARGET" for one over ssh. */
export interface Computer {
	id: string;
	/** What it was called when it was added, for one Swarm no longer knows. */
	name: string;
	/** How many iOS simulators and Android emulators the agents may run there at once; 0 and 0: only the user's own show. */
	ios: number;
	android: number;
	/** A laptop: the agents start none there while it's on its battery. */
	onPower: boolean;
}

export const IOS_MAX = 8;
export const ANDROID_MAX = 6;

const count = (v: unknown, max: number) => Math.min(max, Math.max(0, Math.floor(Number(v) || 0)));

/** The setting's list; null where it was never written (the older settings say then) or can't be read. */
export function parseComputers(text: string): Computer[] | null {
	if (!text.trim()) return null;
	let j: unknown;
	try {
		j = JSON.parse(text);
	} catch {
		return null;
	}
	if (!Array.isArray(j)) return null;
	const out: Computer[] = [];
	for (const c of j as Partial<Computer>[]) {
		if (!c || typeof c.id !== "string" || !c.id || out.some((x) => x.id === c.id)) continue;
		out.push({ id: c.id, name: String(c.name || c.id.replace(/^ssh:/, "")), ios: count(c.ios, IOS_MAX), android: count(c.android, ANDROID_MAX), onPower: c.onPower !== false });
	}
	return out;
}

/** The list the settings from before it add up to: a Mac, and where Android's run, often the same one. */
export function olderComputers(ios: { id: string; name: string } | null, android: { id: string; name: string } | null, counts: { ios: number; android: number }): Computer[] {
	const out: Computer[] = [];
	if (ios) out.push({ ...ios, ios: count(counts.ios, IOS_MAX), android: 0, onPower: false });
	if (android) {
		const same = out.find((c) => c.id === android.id);
		if (same) same.android = count(counts.android, ANDROID_MAX);
		else out.push({ ...android, ios: 0, android: count(counts.android, ANDROID_MAX), onPower: false });
	}
	return out;
}

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

/** The computer someone names: its id or name, whole, else the start or a part of just one's. */
export function findComputer<C extends { id: string; name: string }>(list: C[], q: string): C | undefined {
	const want = slug(q);
	if (!want) return undefined;
	const whole = list.find((c) => c.id === q.trim() || slug(c.name) === want || slug(c.id.replace(/^ssh:/, "")) === want);
	if (whole) return whole;
	const some = list.filter((c) => slug(c.name).includes(want));
	return some.length === 1 ? some[0] : undefined;
}

/** Whether an iOS version is the one asked for: 26.5.1 is 26.5 and 26. */
export function osFits(version: string | undefined, want: string): boolean {
	const w = want.trim().replace(/^ios\s*/i, "");
	return !!version && (version === w || version.startsWith(w + "."));
}

// ---- A look at one ----

/** What a computer said of itself, in MB. */
export interface Probe {
	at: number;
	os: "darwin" | "linux" | "";
	/** Memory to spare; -1 where it didn't say. */
	memory: number;
	disk: number;
	/** It has a battery. */
	laptop: boolean;
	/** It runs on it. */
	battery: boolean;
	xcode: string;
}

/** Asked of each before a simulator starts on it: a fraction of a second. */
export const PROBE = `os=$(uname -s); echo "os $os"
df -Pk "$HOME" | awk 'NR==2 {print "disk " int($4/1024)}'
if [ "$os" = Darwin ]; then
  echo "memory $(( $(sysctl -n hw.memsize) / 1048576 * $(sysctl -n kern.memorystatus_level) / 100 ))"
  b=$(pmset -g batt 2>/dev/null)
  case "$b" in *InternalBattery*) echo "laptop 1";; esac
  case "$b" in *"'Battery Power'"*) echo "battery 1";; esac
  echo "xcode $(defaults read "$(xcode-select -p 2>/dev/null)/../version" CFBundleShortVersionString 2>/dev/null)"
else
  awk '/^MemAvailable/ {print "memory " int($2/1024)}' /proc/meminfo
  if ls /sys/class/power_supply/BAT* >/dev/null 2>&1; then echo "laptop 1"; cat /sys/class/power_supply/A*/online 2>/dev/null | grep -q 1 || echo "battery 1"; fi
fi
exit 0`;

export function parseProbe(o: string, at: number): Probe {
	const v = (k: string) => o.split("\n").find((l) => l.startsWith(k + " "))?.slice(k.length + 1).trim() ?? "";
	const n = (k: string) => (/^\d+$/.test(v(k)) ? Number(v(k)) : -1);
	const os = v("os");
	return { at, os: os === "Darwin" ? "darwin" : os === "Linux" ? "linux" : "", memory: n("memory"), disk: n("disk"), laptop: v("laptop") === "1", battery: v("battery") === "1", xcode: v("xcode") };
}

/** The least free disk a simulator is started with where another computer could take it, in MB: a first boot writes a few GB. */
export const DISK_MIN = 10_000;

export interface Standing extends Computer {
	offline: boolean;
	/** Why it couldn't be looked at. */
	problem?: string;
	/** Why it has no Android emulators. */
	androidProblem?: string;
	probe?: Probe;
}

const gb = (mb: number) => `${(mb / 1024).toFixed(1).replace(/\.0$/, "")} GB`;

/**
 * Why a platform's simulators don't start there now, "" where they do.
 * tight: it's short of disk or memory, and still used where no other could.
 */
export function whyNot(c: Standing, p: Platform, need: number): { why: string; tight?: boolean } {
	if (c.offline) return { why: "isn't connected to Swarm" };
	if (c.problem) return { why: `can't be reached: ${c.problem}` };
	if (p === "ios" && c.probe?.os === "linux") return { why: "isn't a Mac" };
	if (p === "android" && c.androidProblem) return { why: c.androidProblem };
	if (c.onPower && c.probe?.battery) return { why: "is on its battery" };
	if (c.probe && c.probe.disk >= 0 && c.probe.disk < DISK_MIN) return { why: `has only ${gb(c.probe.disk)} of disk free`, tight: true };
	if (c.probe && c.probe.memory >= 0 && c.probe.memory < need) return { why: `has only ${gb(c.probe.memory)} of memory free`, tight: true };
	return { why: "" };
}

/** The computers a platform's simulators may start on now, as the pool takes them. */
export function roomsOf(list: Standing[], p: Platform, need: number): Room[] {
	const out: Room[] = [];
	for (const c of list) {
		const cap = p === "ios" ? c.ios : c.android;
		if (cap <= 0) continue;
		const { why, tight } = whyNot(c, p, need);
		if (why && !tight) continue;
		out.push({ host: c.id, cap, free: c.probe?.memory ?? -1, tight: !!tight });
	}
	return out;
}
