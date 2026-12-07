import { expect, test } from "swarm/test";
import { LINUX_BUS } from "./desktop-scripts";

const call = (name: string, args: object) => `tool test-machines_${name} ${JSON.stringify(args)}`;

// swarm serve runs with its session bus "disabled:", to keep its secrets out of GNOME's keyring:
// the Linux helper still reaches the user's own bus, where Mutter is, and keeps a real address
// it's given. Run as the helper runs, on this computer, under each environment.
test("the Linux helper finds the user's session bus", async (t) => {
	await t.set("bb", false);
	await t.set("thisComputer", true);
	const py = `import os\n${LINUX_BUS}\nprint("bus" + "=" + os.environ["DBUS_SESSION_BUS_ADDRESS"])`;
	const bus = async (env: string) => {
		const th = await t.thread(call("machine_run", { machine: "this-computer", command: `env ${env} python3 -c '${py}'` }));
		await th.see("Exit code 0.\nbus=");
		return (await th.text()).match(/\nbus=(\S+)/)![1];
	};
	expect(await bus("XDG_RUNTIME_DIR=/run/user/4242 DBUS_SESSION_BUS_ADDRESS=disabled:")).toBe("unix:path=/run/user/4242/bus");
	expect(await bus("XDG_RUNTIME_DIR=/run/user/4242 DBUS_SESSION_BUS_ADDRESS=")).toBe("unix:path=/run/user/4242/bus");
	expect(await bus("XDG_RUNTIME_DIR= DBUS_SESSION_BUS_ADDRESS=disabled:")).toMatch(/^unix:path=\/run\/user\/\d+\/bus$/);
	expect(await bus("XDG_RUNTIME_DIR=/run/user/4242 DBUS_SESSION_BUS_ADDRESS=unix:path=/elsewhere")).toBe("unix:path=/elsewhere");
});
