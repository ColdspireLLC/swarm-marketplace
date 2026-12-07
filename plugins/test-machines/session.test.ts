import { expect, test } from "swarm/test";
import { LINUX_SESSION } from "./desktop-scripts";

const call = (name: string, args: object) => `tool test-machines_${name} ${JSON.stringify(args)}`;

// swarm serve runs with its session bus "disabled:", to keep its secrets out of GNOME's keyring,
// and with no display: the Linux helper still reaches the user's own bus, where Mutter is, and the
// desktop's display (here, its Wayland socket: a runtime folder of the test's own has no systemd),
// and keeps what it's given; ssh's "tty" isn't a desktop's type. Run as the helper runs, on this computer, under each environment.
test("the Linux helper finds the user's desktop session", async (t) => {
	await t.set("bb", false);
	await t.set("thisComputer", true);
	const sh = async (command: string) => {
		const th = await t.thread(call("machine_run", { machine: "this-computer", command }));
		await th.see("The tool said: Exit code ");
		return (await th.text()).split("The tool said: ").pop()!;
	};
	// The helper's python3: where it isn't, there's nothing of it to check (Go's image has it only through mercurial).
	if ((await sh("command -v python3 >/dev/null && echo python-here || echo python-missing")).includes("python-missing")) {
		console.log("skipped: no python3 here");
		return;
	}
	const run = `${t.project}/run`;
	expect(await sh(`mkdir -p '${run}' && : > '${run}/wayland-1' && : > '${run}/wayland-1.lock' && echo made`)).toContain("made");
	const py = `import os, subprocess\n${LINUX_SESSION}\nfor k in ("DBUS_SESSION_BUS_ADDRESS", "WAYLAND_DISPLAY", "DISPLAY", "XDG_SESSION_TYPE"):\n    print(k + "=" + os.environ.get(k, "-"))`;
	const session = async (env: string) => {
		const out = await sh(`echo ${btoa(py)} | base64 -d | env -u WAYLAND_DISPLAY -u DISPLAY -u XDG_SESSION_TYPE ${env} python3 -`);
		expect(out).toContain("Exit code 0.");
		return Object.fromEntries([...out.matchAll(/^(\w+)=(\S*)$/gm)].map((m) => [m[1], m[2]]));
	};
	expect(await session(`XDG_RUNTIME_DIR='${run}' DBUS_SESSION_BUS_ADDRESS=disabled: XDG_SESSION_TYPE=tty`)).toEqual({
		DBUS_SESSION_BUS_ADDRESS: `unix:path=${run}/bus`,
		WAYLAND_DISPLAY: "wayland-1",
		DISPLAY: "-",
		XDG_SESSION_TYPE: "wayland",
	});
	expect((await session(`XDG_RUNTIME_DIR='${run}' DBUS_SESSION_BUS_ADDRESS=`)).DBUS_SESSION_BUS_ADDRESS).toBe(`unix:path=${run}/bus`);
	expect((await session("XDG_RUNTIME_DIR= DBUS_SESSION_BUS_ADDRESS=disabled:")).DBUS_SESSION_BUS_ADDRESS).toMatch(/^unix:path=\/run\/user\/\d+\/bus$/);
	expect(await session(`XDG_RUNTIME_DIR='${run}' DBUS_SESSION_BUS_ADDRESS=unix:path=/elsewhere DISPLAY=:5 XDG_SESSION_TYPE=x11`)).toEqual({
		DBUS_SESSION_BUS_ADDRESS: "unix:path=/elsewhere",
		WAYLAND_DISPLAY: "-",
		DISPLAY: ":5",
		XDG_SESSION_TYPE: "x11",
	});
});
