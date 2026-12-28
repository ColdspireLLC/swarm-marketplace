import { expect, test } from "swarm/test";
import { avdFiles, pickImage, pickModel, stepsScript, type Runtime } from "./devices";
import { avdId, avdOf, canTwin, chooseDevice, iosDevices, osOf, shelves, type Device } from "./picker";
import { LoanBook } from "./loan";
import { IDLE_MS } from "./pool";
import { Pool, PoolError, type Room } from "./pool";
import { findComputer, olderComputers, osFits, parseComputers, parseProbe, roomsOf, whyNot, type Standing } from "./computers";

/** One computer with n of each platform. */
const one = (n: number) => ({ rooms: (): Room[] => (n ? [{ host: "mini", cap: n, free: 8000 }] : []), cap: () => n });
import { androidPackagesOff, androidSettingsSet, parseIni, slimmedPackages, slimScript, unslimScript } from "./slimandroid";
import { IOS_CATEGORIES, iosLabelsOff, parseDisabled, parseKeep, slimmedLabels, slimmedPlist } from "./slimios";
import { androidScript, iosArgs, parseAndroid, parseIOS, stateText } from "./devset";

// A thread keeps its slot across calls, gets the one it had back once
// free, and waits in line where all are held; the first in line gets the
// next one given back. A turn's end gives back its slots, but a late end
// of an earlier turn doesn't.
test("the pool: one thread's each, back to who had it, a line", async () => {
	let now = 1000;
	const p = new Pool(one(2), undefined, () => now);
	const a = await p.take("A", "ios", { waitMs: 0, turn: 3 });
	expect([a.slot.n, a.fresh, a.created]).toEqual([1, true, true]);
	expect((await p.take("A", "ios", { waitMs: 0 })).slot).toBe(a.slot);
	const b = await p.take("B", "ios", { waitMs: 0 });
	expect(b.slot.n).toBe(2);
	await expect(p.take("C", "ios", { waitMs: 0 })).rejects.toThrow("other threads'");
	// Android's are apart.
	expect((await p.take("C", "android", { waitMs: 0 })).slot.n).toBe(1);

	p.turnEnded("A", 2); // an earlier turn's end, heard late
	expect(p.held("A", "ios")).toBe(a.slot);
	const c = p.take("C", "ios", { waitMs: 60_000 });
	p.turnEnded("A", 3);
	const got = await c;
	expect([got.slot, got.fresh]).toEqual([a.slot, true]);

	// B gives its back and gets it again, as it was.
	p.releaseAll("B");
	const again = await p.take("B", "ios", { waitMs: 0 });
	expect([again.slot, again.fresh]).toEqual([b.slot, false]);

	// An action running holds a slot past its turn's end.
	let done!: () => void;
	const running = p.using(again.slot, () => new Promise<void>((r) => (done = r)));
	p.turnEnded("B");
	expect(p.held("B", "ios")).toBe(again.slot);
	done();
	await running;
	expect(p.held("B", "ios")).toBe(undefined);

	// Held unused 10 minutes while another waits: bumped.
	const d = p.take("D", "ios", { waitMs: 60 * 60_000 });
	expect(p.waiting.length).toBe(0); // B's was free: D has it
	expect((await d).slot).toBe(b.slot);
	const e = p.take("E", "ios", { waitMs: 60 * 60_000 });
	now += 11 * 60_000;
	// The first bumped goes to E: nobody waits for the other, which its holder keeps.
	expect(p.sweep().bumped.length).toBe(1);
	expect((await e).slot.holder?.thread).toBe("E");

	// Two calls of a thread in line: the slot is the thread's, and neither stays in line.
	const q = new Pool(one(1), undefined, () => now);
	await q.take("A", "ios", { waitMs: 0 });
	const b1 = q.take("B", "ios", { waitMs: 60_000 });
	const b2 = q.take("B", "ios", { waitMs: 60_000 });
	q.releaseAll("A");
	expect((await b1).slot).toBe((await b2).slot);
	expect(q.waiting.length).toBe(0);

	// A call that stops waiting keeps its thread's place: the slot that comes up is held for it,
	// and its next call gets it.
	const r = new Pool(one(1), undefined, () => now);
	await r.take("A", "android", { waitMs: 0 });
	await expect(r.take("B", "android", { waitMs: 1 })).rejects.toThrow("#1 in line");
	await expect(r.take("C", "android", { waitMs: 1 })).rejects.toThrow("#2 in line");
	r.releaseAll("A");
	expect(r.held("B", "android")?.holder?.note).toBe("kept for its next call");
	const back = await r.take("B", "android", { waitMs: 0 });
	expect([back.slot.holder?.thread, r.waiting.map((w) => w.thread)]).toEqual(["B", ["C"]]);

	// None for agents.
	await expect(new Pool(one(0)).take("A", "ios", { waitMs: 0 })).rejects.toThrow("no computer");
	expect(new PoolError("busy", "x").code).toBe("busy");
});

// Several computers: a thread's own first, then the one with the most
// memory to spare; one line waits for them all, passing over a slot its
// first can't use; a computer that comes back serves it without anyone
// giving a slot back.
test("the pool over several computers", async () => {
	let now = 1000;
	let rooms: Room[] = [
		{ host: "mini", cap: 1, free: 3000 },
		{ host: "book", cap: 2, free: 30_000 },
	];
	let caps: Record<string, number> = { mini: 1, book: 2 };
	const up = new Set<unknown>();
	const p = new Pool({ rooms: () => rooms, cap: (_p, h) => caps[h] ?? 0, up: (s) => up.has(s), fits: osFits }, undefined, () => now);
	const a = (await p.take("A", "ios", { waitMs: 0 })).slot;
	const b = (await p.take("B", "ios", { waitMs: 0, want: { near: "mini" } })).slot;
	const c = (await p.take("C", "ios", { waitMs: 0, want: { near: "mini" } })).slot;
	// No two have the same number, on any computer: it's how one is named.
	expect([a, b, c].map((s) => `${s.host} ${s.n}`)).toEqual(["book 1", "mini 2", "book 3"]);

	// D wants the mini; E anything: B's end serves D, A's E, though D was first in line for longer.
	const d = p.take("D", "ios", { waitMs: 60_000, want: { hosts: ["mini"] } });
	const e = p.take("E", "ios", { waitMs: 60_000 });
	p.releaseAll("A");
	expect((await e).slot).toBe(a);
	expect(p.waiting.map((w) => w.thread)).toEqual(["D"]);
	p.releaseAll("B");
	expect((await d).slot).toBe(b);

	// Holding one, a thread asking for another computer's is told so, not given a second.
	await expect(p.take("D", "ios", { waitMs: 0, want: { hosts: ["book"] } })).rejects.toThrow("sim_release");

	// The mini away: its free slot isn't given; F waits, and is served as it comes back.
	p.releaseAll("D");
	rooms = [rooms[1]!];
	const f = p.take("F", "ios", { waitMs: 60_000 });
	p.serve();
	expect(p.waiting.length).toBe(1);
	rooms = [{ host: "mini", cap: 1, free: 3000 }, rooms[0]!];
	p.serve();
	expect([(await f).slot, (await f).fresh]).toEqual([b, true]);

	// Short of disk, the book gives only what runs there, while the mini could take one.
	p.releaseAll("C");
	rooms = [rooms[0]!, { ...rooms[1]!, tight: true }];
	await expect(p.take("G", "ios", { waitMs: 0 })).rejects.toThrow("other threads'");
	up.add(c);
	expect((await p.take("G", "ios", { waitMs: 0 })).slot).toBe(c);
	up.clear();
	p.releaseAll("G");
	// The only one, or the one asked for: used as it is.
	expect((await p.take("G", "ios", { waitMs: 0, want: { hosts: ["book"] } })).slot).toBe(c);

	// A lowered limit: the free ones past it go once unused a while, those held stay.
	p.releaseAll("G");
	caps = { mini: 1, book: 1 };
	expect(p.extra()).toEqual([]);
	now += IDLE_MS;
	expect(p.extra()).toEqual([c]);
	let deleted!: () => void;
	const gone = p.remove(c, () => new Promise<void>((r) => (deleted = r)));
	expect(p.extra()).toEqual([]);
	await expect(p.take("H", "ios", { waitMs: 0, want: { hosts: ["book"] } })).rejects.toThrow("other threads'");
	deleted();
	await gone;
	expect(p.slots).not.toContain(c);
	// One that couldn't be deleted (its computer away) is kept, for the next try.
	p.releaseAll("E");
	caps = {};
	now += IDLE_MS;
	await expect(p.remove(a, () => Promise.reject(new Error("away")))).rejects.toThrow("away");
	expect(p.extra()).toContain(a);
});

// What another thread left on a slot is cleared before anyone uses it: a
// slot held for a kept place says so to the call that comes for it, and one
// whose clearing failed says so again, to the same thread too.
test("a slot not cleared yet is never passed off as clean", async () => {
	const p = new Pool(one(1));
	await p.take("A", "ios", { waitMs: 0 });
	await expect(p.take("B", "ios", { waitMs: 1 })).rejects.toThrow("#1 in line");
	p.releaseAll("A");
	const b = await p.take("B", "ios", { waitMs: 0 });
	expect([b.slot.holder?.thread, b.fresh]).toEqual(["B", true]);
	expect((await p.take("B", "ios", { waitMs: 0 })).fresh).toBe(false);
	p.uncleared(b.slot);
	expect(p.save()[0]!.last).toBe("");
	p.releaseAll("B");
	expect((await p.take("B", "ios", { waitMs: 0 })).fresh).toBe(true);
});

// An iOS version asked for: a simulator of it before another's made anew;
// the thread's own, of another version, isn't it.
test("an iOS version asked for", async () => {
	const p = new Pool({ rooms: () => [{ host: "book", cap: 2, free: 1 }], cap: () => 2, fits: osFits });
	const a = (await p.take("A", "ios", { waitMs: 0 })).slot;
	const b = (await p.take("B", "ios", { waitMs: 0 })).slot;
	a.os = "27.0";
	b.os = "26.5";
	p.releaseAll("A");
	p.releaseAll("B");
	expect((await p.take("A", "ios", { waitMs: 0, want: { os: "26" } })).slot).toBe(b);
	// Only a 27.0 is left: it's given to be made anew, its version not known until it is.
	expect((await p.take("B", "ios", { waitMs: 0, want: { os: "26.5" } })).slot).toBe(a);
	expect(a.os).toBe(undefined);
	expect([osFits("26.5.1", "26.5"), osFits("26.5", "iOS 26"), osFits("26.5", "26.50"), osFits("26.5", "2"), osFits(undefined, "26")]).toEqual([true, true, false, false, false]);
});

// What was kept before there were several computers: the older settings make
// a list of one or two, and the pool's slots are where they ran then.
test("from the settings of one computer to a list", async () => {
	const mini = { id: "m1", name: "Mac mini" };
	expect(olderComputers(mini, mini, { ios: 2, android: 1 })).toEqual([{ ...mini, ios: 2, android: 1, onPower: false }]);
	expect(olderComputers(null, { id: "server", name: "devbox" }, { ios: 2, android: 1 })).toEqual([{ id: "server", name: "devbox", ios: 0, android: 1, onPower: false }]);
	const p = new Pool({ rooms: () => [{ host: "m1", cap: 2, free: -1 }], cap: () => 2 });
	p.restore([{ platform: "ios", n: 1, last: "A" }]);
	// Until it's known where they are, none is given nor deleted.
	expect(p.extra()).toEqual([]);
	p.adopt(() => "m1");
	const a = await p.take("A", "ios", { waitMs: 0 });
	expect([a.slot.n, a.slot.host, a.fresh]).toEqual([1, "m1", false]);
	expect(p.save()).toEqual([{ platform: "ios", n: 1, host: "m1", os: undefined, last: "A" }]);

	// The list as it's kept: none written isn't an empty one, and what can't be read isn't either.
	expect([parseComputers(""), parseComputers("{"), parseComputers("[]")]).toEqual([null, null, []]);
	expect(parseComputers('[{"id":"m1","name":"Mac mini","ios":99,"android":-1},{"id":"m1"},{"name":"x"},{"id":"ssh:me@mac"}]')).toEqual([
		{ id: "m1", name: "Mac mini", ios: 8, android: 0, onPower: true },
		{ id: "ssh:me@mac", name: "me@mac", ios: 0, android: 0, onPower: true },
	]);
	const list = [{ id: "m1", name: "Anthonys-Mac-mini" }, { id: "m2", name: "Anthonys-MacBook-Pro" }];
	expect([findComputer(list, "anthonys mac mini"), findComputer(list, "macbook"), findComputer(list, "anthonys"), findComputer(list, "")].map((c) => c?.id)).toEqual(["m1", "m2", undefined, undefined]);
});

// Which computers simulators start on: not one that's away, on its battery
// (where the user says so) or without what they need; one short of disk or
// memory only where no other could (tight).
test("why a computer takes none", () => {
	const probe = parseProbe("os Darwin\ndisk 8026\nmemory 34406\nlaptop 1\nbattery 1\nxcode 26.6\n", 5);
	expect(probe).toEqual({ at: 5, os: "darwin", memory: 34_406, disk: 8026, laptop: true, battery: true, xcode: "26.6" });
	const c: Standing = { id: "b", name: "book", ios: 1, android: 1, onPower: true, offline: false, probe };
	expect(whyNot(c, "ios", 1024)).toEqual({ why: "is on its battery" });
	expect(whyNot({ ...c, onPower: false }, "ios", 1024)).toEqual({ why: "has only 7.8 GB of disk free", tight: true });
	const fine = { ...c, probe: { ...probe, battery: false, disk: 50_000 } };
	expect([whyNot(fine, "ios", 1024).why, whyNot(fine, "ios", 40_000).tight, whyNot({ ...fine, offline: true }, "ios", 1).why]).toEqual(["", true, "isn't connected to Swarm"]);
	// It didn't say, or wasn't looked at yet: used.
	expect([whyNot({ ...fine, probe: undefined }, "ios", 1024).why, whyNot({ ...fine, probe: parseProbe("", 1) }, "ios", 1024).why]).toEqual(["", ""]);
	expect(roomsOf([c, { ...fine, id: "f", android: 0, androidProblem: "x" }, { ...fine, id: "g", ios: 0, androidProblem: "has no image" }], "ios", 1024)).toEqual([{ host: "f", cap: 1, free: 34_406, tight: false }]);
	expect(roomsOf([{ ...fine, id: "g", androidProblem: "has no image" }], "android", 1024)).toEqual([]);
});

// The overrides launchd_sim reads: slimming's labels set, the device's
// other entries kept as they were; stock again takes slimming's away and
// leaves the rest. A category kept keeps its labels on, even those
// another category lists too (financed: store and other).
test("iOS slimming writes launchd's overrides, keeping the device's own", () => {
	const keep = parseKeep("store, web, com.apple.healthd, bogus", IOS_CATEGORIES);
	expect(keep).toEqual({ categories: ["store", "web"], labels: ["com.apple.healthd"], unknown: ["bogus"] });
	const off = iosLabelsOff(keep);
	expect(off).toContain("com.apple.searchd");
	expect(off).not.toContain("com.apple.financed");
	expect(off).not.toContain("com.apple.healthd");
	expect(off).not.toContain("com.apple.gamed");

	const theirs = `<?xml version="1.0"?><plist version="1.0"><dict><key>com.example.mine</key><true/><key>com.apple.searchd</key><false/></dict></plist>`;
	const slim = slimmedPlist(theirs, off);
	const entries = parseDisabled(slim);
	expect(entries.get("com.example.mine")).toBe(true);
	expect(entries.get("com.apple.searchd")).toBe(true);
	expect(slimmedLabels(slim).length).toBe(off.length);
	const stock = parseDisabled(slimmedPlist(slim, []));
	expect([...stock]).toEqual([["com.example.mine", true]]);
});

// The guest's script records what it changes before changing it, only
// once (a second run keeps the first originals), and the undo puts each
// back; nothing reaches the shell that isn't a package or a setting.
test("Android slimming is undone from what it recorded", () => {
	const packages = androidPackagesOff({ categories: ["media"], labels: ["com.google.android.tts"] });
	expect(packages).toContain("com.google.android.googlequicksearchbox");
	expect(packages).not.toContain("com.google.android.youtube");
	expect(packages).not.toContain("com.google.android.tts");
	expect(packages).not.toContain("com.google.android.gms");
	const settings = androidSettingsSet({ categories: ["location"] });
	expect(settings.some(([, name]) => name === "location_mode")).toBe(false);

	const script = slimScript(packages, settings);
	expect(script).toContain(`grep -q '^set global auto_sync ' /data/local/tmp/swarm-slim-state || echo "set global auto_sync $(settings get global auto_sync)"`);
	expect(script.indexOf(`echo "pkg $p" >>`)).toBeLessThan(script.indexOf("pm disable-user"));
	// One kept since it was disabled is enabled again, and forgotten.
	expect(script).toContain(`pm enable --user 0 "$p"`);
	expect(() => slimScript(["com.x; reboot"], [])).toThrow("not a package");
	expect(unslimScript()).toContain(`pm enable --user 0 "$a"`);
	expect(slimmedPackages("pkg com.a\nset global auto_sync 1\npkg com.b\npkg com.a\n")).toEqual(["com.a", "com.b"]);
});

test("an agent's AVD, slim or stock", () => {
	const image = pickImage(["system-images;android-35;google_apis;arm64-v8a", "system-images;android-36;google_apis_playstore;arm64-v8a", "system-images;android-36;google_apis_ps16k;arm64-v8a", "system-images;android-36;google_apis;arm64-v8a", "system-images;android-36;google_apis;x86_64"], "arm64-v8a");
	expect(image).toBe("system-images;android-36;google_apis;arm64-v8a");
	const stock = parseIni(avdFiles("/h/avd", "swarm_agent_1", 1, image, { os: "darwin", headless: true, memory: 3072 }, false).config);
	const slim = avdFiles("/h/avd", "swarm_agent_1", 1, image, { os: "darwin", headless: true, memory: 3072 }, true);
	const s = parseIni(slim.config);
	expect([stock.get("hw.ramSize"), s.get("hw.ramSize"), s.get("hw.gpu.mode"), s.get("image.sysdir.1")]).toEqual(["3072", "3072", "host", "system-images/android-36/google_apis/arm64-v8a/"]);
	expect(parseIni(slim.pointer).get("path")).toBe("/h/avd/swarm_agent_1.avd");
});

// What an agent types reaches Android's input text, not the shell.
test("Android input steps, the text escaped", () => {
	expect(stepsScript(["tap 10.4 20", "type hi there; reboot $(id)", "key back", "swipe 1 2 3 4"])).toBe(
		["input tap 10 20", "input text hi%sthere\\;%sreboot%s\\$\\(id\\)", "input keyevent KEYCODE_BACK", "input swipe 1 2 3 4 300"].join("\n"),
	);
	expect(() => stepsScript(["tap x 1"])).toThrow("tap x 1");
	expect(stepsScript(["doubletap 5 6", "scroll down", "scroll left 10 20"])).toBe(
		[
			"input tap 5 6; input tap 5 6",
			"s=$(wm size | tail -1 | sed 's/.*: //'); W=${s%x*}; H=${s#*x}; x=$((W/2)); y=$((H/2)); x2=$x; y2=$((y-H/3)); input swipe $x $y $x2 $y2 150",
			"s=$(wm size | tail -1 | sed 's/.*: //'); W=${s%x*}; H=${s#*x}; x=10; y=20; x2=$((x+W/3)); y2=$y; input swipe $x $y $x2 $y2 150",
		].join("\n"),
	);
	expect(() => stepsScript(["scroll sideways"])).toThrow("scroll up|down|left|right");
});

test("the iOS model agents' simulators are made of", () => {
	const t = (name: string, family = "iPhone") => ({ identifier: `com.apple.${name.replace(/ /g, "-")}`, name, family });
	const rts: Runtime[] = [
		{ identifier: "ios-18", version: "18.6", name: "iOS 18.6", types: [t("iPhone 16 Pro"), t("iPhone 16")] },
		{ identifier: "ios-26", version: "26.5", name: "iOS 26.5", types: [t("iPhone 17"), t("iPhone 17 Pro"), t("iPhone 17e"), t("iPad Pro", "iPad")] },
	];
	expect(pickModel(rts, "")?.type.name).toBe("iPhone 17 Pro");
	expect(pickModel(rts, "iphone 16")?.runtime.version).toBe("18.6");
	expect(pickModel(rts, "Pixel")).toBe(null);
	expect([pickModel(rts, "", "18")?.type.name, pickModel(rts, "", "17")]).toEqual(["iPhone 16 Pro", null]);
});

// The Simulator page's devices: simctl's list read (agents' apart), the
// picker's shelves (running, recent, then by OS, newest first; agents'
// last), the device it opens on, and which can have a 120 Hz copy (a
// ProMotion model with none yet on its runtime; bb's twins count).
test("the page's devices: shelves, the default, 120 Hz copies", () => {
	const rt = (v: string) => `com.apple.CoreSimulator.SimRuntime.${v}`;
	const dt = (t: string) => `com.apple.CoreSimulator.SimDeviceType.${t}`;
	const list = iosDevices(
		JSON.stringify({
			devices: {
				[rt("iOS-26-5")]: [
					{ udid: "A", name: "iPhone 17 Pro", state: "Shutdown", deviceTypeIdentifier: dt("iPhone-17-Pro") },
					{ udid: "B", name: "iPhone 17", state: "Shutdown", deviceTypeIdentifier: dt("iPhone-17") },
					{ udid: "C", name: "iPhone 17 (120 Hz)", state: "Shutdown", deviceTypeIdentifier: "dev.bb.simulator.SimDeviceType.120Hz.iPhone-17" },
					{ udid: "D", name: "iPhone 16e", state: "Booted", deviceTypeIdentifier: dt("iPhone-16e") },
					{ udid: "E", name: "Swarm agent 1 · iPhone 17 Pro", state: "Booted", deviceTypeIdentifier: dt("iPhone-17-Pro") },
					{ udid: "F", name: "Gone", state: "Shutdown", isAvailable: false },
				],
				[rt("iOS-18-6")]: [{ udid: "G", name: "iPhone 16 Pro", state: "Shutdown", deviceTypeIdentifier: dt("iPhone-16-Pro") }],
				[rt("watchOS-26-0")]: [{ udid: "H", name: "Apple Watch Series 11 (46mm)", state: "Shutdown" }],
				[rt("xrOS-26-0")]: [{ udid: "I", name: "Apple Vision Pro", state: "Shutdown" }],
			},
		}),
		"mini",
	);
	expect(osOf(rt("iOS-26-5"))).toBe("iOS 26.5");
	expect(list.map((d) => d.id)).not.toContain("F");
	expect(list.find((d) => d.id === "E")!.agent).toBe(true);

	const now = 10 * 24 * 3600_000;
	const sh = shelves(list, { G: now - 3600_000, B: now - 30 * 24 * 3600_000 }, "", now);
	expect(sh.map((s) => `${s.title}: ${s.devices.map((d) => d.id).join("")}`)).toEqual(["Running: D", "Recent: G", "iOS 26.5: ACB", "watchOS 26.0: H", "visionOS 26.0: I", "Agents': E"]);
	expect(shelves(list, {}, "17 pro", now).flatMap((s) => s.devices.map((d) => d.id))).toEqual(["A", "E"]);

	// Picked last, then the setting, then one running, then the newest iPhone (a twin first).
	expect(chooseDevice(list, "G", "")!.id).toBe("G");
	expect(chooseDevice(list, "gone", "iphone 17 pro")!.id).toBe("A");
	expect(chooseDevice(list, undefined, "")!.id).toBe("D");
	expect(chooseDevice(list.filter((d) => d.id !== "D"), undefined, "")!.id).toBe("C");

	// Two computers: what runs and what was used lately first, whichever has it, then each one's in turn.
	const both = [...list, { id: "Z", host: "book", platform: "ios" as const, name: "iPhone 17 Pro", state: "Shutdown", os: "iOS 27.0", type: dt("iPhone-17-Pro"), runtime: rt("iOS-26-5") }];
	const places = [{ id: "book", name: "MacBook" }, { id: "mini", name: "Mac mini" }];
	expect(shelves(both, {}, "", now, places).map((s) => s.title)).toEqual(["Running", "MacBook · iOS 27.0", "Mac mini · iOS 26.5", "Mac mini · iOS 18.6", "Mac mini · watchOS 26.0", "Mac mini · visionOS 26.0", "Agents'"]);
	expect(shelves(both, {}, "macbook 17", now, places).flatMap((s) => s.devices.map((d) => d.id))).toEqual(["Z"]);
	expect([avdOf({ id: avdId("mini", "Pixel_9") }), avdId("mini", "Pixel_9") === avdId("book", "Pixel_9")]).toEqual(["Pixel_9", false]);

	const can = (id: string) => canTwin(list.find((d) => d.id === id)!, list);
	// iPhone 17 has bb's twin already; a 16e isn't ProMotion; an agent's isn't the user's.
	expect(["A", "B", "C", "D", "E", "G"].filter(can)).toEqual(["A", "G"]);
});

// Lending: the user's simulator goes to one thread, for that platform
// only, as a slot of its own (0, outside the pool); it ends when taken
// back, after IDLE_MS unused, or with its thread. Taking over refuses the
// agent's calls on that simulator until it's handed back.
test("lending, and taking over", () => {
	const d: Device = { id: "U1", host: "mini", platform: "ios", name: "iPhone 17 Pro", state: "Booted", os: "iOS 26.5" };
	const b = new LoanBook();
	b.lend("T1", d, 1000);
	const s = b.lentTo("T1", "ios")!;
	expect([s.n, s.platform, s.holder!.thread]).toEqual([0, "ios", "T1"]);
	expect(b.lentTo("T1", "android")).toBeNull();
	expect(b.lentTo("T2", "ios")).toBeNull();
	expect(b.lentTo("T1", "ios")).toBe(s);

	b.takeOver("ios:0");
	expect(() => b.check("ios:0", d.name)).toThrow("took over");
	b.handBack("ios:0");
	b.check("ios:0", d.name);

	s.used = 5000;
	expect(b.sweep(5000 + IDLE_MS - 1)).toBe(false);
	s.running = 1; // an action under way keeps it
	expect(b.sweep(5000 + IDLE_MS)).toBe(false);
	s.running = 0;
	expect(b.sweep(5000 + IDLE_MS)).toBe(true);
	expect(b.now).toBeNull();

	b.lend("T3", d);
	b.threadGone("T2");
	expect(b.now?.thread).toBe("T3");
	b.threadGone("T3");
	expect(b.now).toBeNull();
});

// A device's settings as the drawer and sim_device read them: the user's
// app in front (the one last launched of theirs that runs, else the last
// of theirs started), and what it may use as TCC or dumpsys says, with
// what it asks for but hasn't been asked yet as asking.
test("a device's settings, read on iOS and Android", () => {
	const ios = parseIOS(
		[
			"appearance\tdark",
			"text\taccessibility-large",
			"contrast\tdisabled",
			"ax\tReduceMotionEnabled\t1",
			"ax\tEnhancedBackgroundContrastEnabled\t",
			"ax\tEnhancedTextLegibilityEnabled\t0",
			"app\tcom.coldspire.conduish\tConduish\tNSPhotoLibraryUsageDescription NSMicrophoneUsageDescription",
			"app\tcom.example.other\tOther\t",
			"run\t17060\tUIKitApplication:com.apple.mobilecal[0b65][rb-legacy]",
			"run\t17100\tUIKitApplication:com.coldspire.conduish[1a2b][rb-legacy]",
			"run\t17000\tUIKitApplication:com.example.other[3c4d][rb-legacy]",
			"tcc\tkTCCServicePhotos\tcom.coldspire.conduish\t2",
			"tcc\tkTCCServiceAddressBook\tcom.coldspire.conduish\t0",
		].join("\n"),
	);
	expect(ios).toEqual({
		app: { id: "com.coldspire.conduish", name: "Conduish" },
		appearance: "dark",
		textSize: "accessibility-large",
		contrast: false,
		motion: true,
		transparency: false,
		bold: false,
		perms: [
			{ id: "photos", label: "Photos", state: "allowed" },
			{ id: "contacts", label: "Contacts", state: "denied" },
			{ id: "microphone", label: "Microphone", state: "asks" },
		],
	});
	// The one last launched, where it runs, is in front; a system app never is.
	expect(parseIOS("app\ta\tA\t\napp\tb\tB\t\nrun\t9\tUIKitApplication:a[1]\nrun\t5\tUIKitApplication:b[2]", "b").app?.id).toBe("b");
	expect(parseIOS("run\t9\tUIKitApplication:com.apple.mobilecal[1]").app).toBeNull();

	const android = parseAndroid(
		[
			"appearance\tNight mode: yes",
			"text\t1.15",
			"dalt\t1\t12",
			"anim\t0.0",
			"contrast\t0",
			"bold\t300",
			"airplane\t1",
			"sdk\t35",
			"front\tcom.coldspire.conduish\tConduish",
			"perm\tandroid.permission.CAMERA: granted=true, flags=[ USER_SET|USER_SENSITIVE_WHEN_GRANTED]",
			"perm\tandroid.permission.POST_NOTIFICATIONS: granted=false, flags=[ USER_SENSITIVE_WHEN_GRANTED]",
			"perm\tandroid.permission.READ_MEDIA_IMAGES: granted=false, flags=[ USER_SET|USER_FIXED]",
			"perm\tandroid.permission.READ_EXTERNAL_STORAGE: granted=false, flags=[ ]",
			"perm\tandroid.permission.INTERNET: granted=true",
		].join("\r\n"),
	);
	expect(android).toEqual({
		app: { id: "com.coldspire.conduish", name: "Conduish" },
		appearance: "dark",
		textSize: "1.15",
		filter: "deuteranomaly",
		motion: true,
		contrast: false,
		bold: true,
		offline: true,
		perms: [
			{ id: "android.permission.CAMERA", label: "Camera", state: "allowed" },
			{ id: "android.permission.POST_NOTIFICATIONS", label: "Notifications", state: "asks" },
			{ id: "android.permission.READ_MEDIA_IMAGES", label: "Photos", state: "denied" },
		],
	});
	// Before Android 12 there's no Bold text to offer.
	expect(parseAndroid("bold\t0\nsdk\t30").bold).toBe(undefined);
});

// What each OS lacks isn't done there: a switch is one command on the OS
// that has it, none on the other, and a value that's neither on nor off
// is refused rather than taken as off.
test("a device's switches, as each OS sets them", () => {
	expect(iosArgs("increase-contrast", "U", "on")).toEqual(["ui", "U", "increase_contrast", "enabled"]);
	expect(iosArgs("bold-text", "U", "off")).toEqual(["spawn", "U", "defaults", "write", "com.apple.Accessibility", "EnhancedTextLegibilityEnabled", "-bool", "NO"]);
	expect(iosArgs("offline", "U", "on")).toBeNull();
	expect(iosArgs("colour-filter", "U", "grayscale")).toBeNull();
	expect(androidScript("reduce-transparency", "on")).toBeNull();
	expect(androidScript("reduce-motion", "yes")).toBe("settings put global window_animation_scale 0; settings put global transition_animation_scale 0; settings put global animator_duration_scale 0");
	expect(androidScript("offline", "off")).toBe("cmd connectivity airplane-mode disable");
	expect(androidScript("colour-filter", "grayscale")).toBe("settings put secure accessibility_display_daltonizer 0; settings put secure accessibility_display_daltonizer_enabled 1");
	expect(androidScript("colour-filter", "none")).toBe("settings put secure accessibility_display_daltonizer_enabled 0");
	expect(() => androidScript("colour-filter", "sepia")).toThrow("colour-filter is");
	expect(() => androidScript("bold-text", "maybe")).toThrow("on or off");
	expect(stateText("Agent 1", "android", parseAndroid("anim\t1\nfront\tcom.x\t"))).toContain("reduce-motion: off");
});
