// What listens on a computer, as ss (Linux) and lsof (macOS) list it.

/** ss's listening sockets: each one's port, and the program that holds it. */
export function parseSs(out: string): { port: number; pid: number; name: string }[] {
	const found: { port: number; pid: number; name: string }[] = [];
	for (const l of out.split("\n")) {
		const m = /\s(\S+):(\d+)\s+\S+\s+users:\(\("([^"]+)",pid=(\d+)/.exec(l);
		if (!m) continue;
		const host = m[1]!;
		// What only another computer's address reaches isn't localhost's.
		if (!/^(\*|0\.0\.0\.0|127\.\d+\.\d+\.\d+|\[::\]|\[::1\]|localhost)(%\w+)?$/.test(host)) continue;
		found.push({ port: Number(m[2]), pid: Number(m[4]), name: m[3]! });
	}
	return found;
}

/** lsof -F's listening sockets (p pid, c command, n address), as macOS has them. */
export function parseLsof(out: string): { port: number; pid: number; name: string }[] {
	const found: { port: number; pid: number; name: string }[] = [];
	let pid = 0;
	let name = "";
	for (const l of out.split("\n")) {
		if (l[0] === "p") pid = Number(l.slice(1));
		else if (l[0] === "c") name = l.slice(1);
		else if (l[0] === "n") {
			const m = /^(.*):(\d+)$/.exec(l.slice(1));
			if (m && /^(\*|127\.\d+\.\d+\.\d+|\[::1?\]|localhost)$/.test(m[1]!)) found.push({ port: Number(m[2]), pid, name });
		}
	}
	return found;
}

/** Whether a program's folder is the thread's, or under it. */
export const within = (cwd: string, dir: string) => cwd === dir || cwd.startsWith(dir.endsWith("/") ? dir : dir + "/");
