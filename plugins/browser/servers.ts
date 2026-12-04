// A thread's servers: what listens on this computer from a program
// started in the thread's folder (its agent's dev server, a terminal's),
// as t3code lists them, to open with a click instead of a port number.
import { process } from "swarm";
import { parseLsof, parseSs, within } from "./listening";

export type Server = { port: number; name: string };

/** The servers of the programs started in dir, by port: on this computer, or on a machine joined to Swarm, where the thread's agent works. */
export async function servers(dir: string, machine = ""): Promise<Server[]> {
	if (!dir || (!machine && process.platform === "windows")) return [];
	const on = machine ? { machine, timeout: 8000 } : { timeout: 5000 };
	try {
		let listening: { port: number; pid: number; name: string }[] = [];
		const cwds = new Map<number, string>();
		// ss where there's one (Linux), else lsof (macOS): a machine says which by having it.
		const ss = !machine && process.platform === "darwin" ? null : await process.run("ss", ["-ltnpH"], on).catch(() => null);
		if (ss && ss.code === 0) {
			listening = parseSs(ss.stdout);
			const pids = [...new Set(listening.map((s) => s.pid))];
			if (!pids.length) return [];
			const c = await process.run("sh", ["-c", 'for p in "$@"; do printf "%s %s\\n" "$p" "$(readlink "/proc/$p/cwd" 2>/dev/null)"; done', "sh", ...pids.map(String)], on);
			for (const l of c.stdout.split("\n")) {
				const i = l.indexOf(" ");
				if (i > 0) cwds.set(Number(l.slice(0, i)), l.slice(i + 1));
			}
		} else {
			const r = await process.run("lsof", ["-nP", "-iTCP", "-sTCP:LISTEN", "-Fpcn"], on);
			listening = parseLsof(r.stdout);
			const pids = [...new Set(listening.map((s) => s.pid))];
			if (!pids.length) return [];
			const c = await process.run("lsof", ["-a", "-d", "cwd", "-Fpn", "-p", pids.join(",")], on);
			let pid = 0;
			for (const l of c.stdout.split("\n")) {
				if (l[0] === "p") pid = Number(l.slice(1));
				else if (l[0] === "n") cwds.set(pid, l.slice(1));
			}
		}
		const out = new Map<number, Server>();
		for (const s of listening) if (within(cwds.get(s.pid) ?? "", dir) && !out.has(s.port)) out.set(s.port, { port: s.port, name: s.name });
		return [...out.values()].sort((a, b) => a.port - b.port).slice(0, 12);
	} catch {
		return []; // no ss or lsof there: no list, and the address bar still takes a port
	}
}
