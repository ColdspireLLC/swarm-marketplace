// What tools/pictures.ts needs of Swarm's plugin API, in Node: a store,
// canvas.wasm loaded, and a database that keeps nothing.
import { readFileSync } from "node:fs";
export const ui = { store: (o) => o, untracked: (f) => f() };

/** The least and most pages of the memory a module imports, from its import section. */
function importedMemory(b) {
	let i = 8;
	const leb = () => {
		let v = 0, s = 0, c;
		do {
			c = b[i++];
			v += (c & 0x7f) * 2 ** s;
			s += 7;
		} while (c & 0x80);
		return v;
	};
	const name = () => {
		const n = leb();
		i += n;
	};
	while (i < b.length) {
		const id = b[i++], n = leb(), end = i + n;
		if (id === 2) {
			for (let k = leb(); k > 0; k--) {
				name();
				name();
				const kind = b[i++];
				if (kind === 0) leb();
				else if (kind === 1) {
					i++;
					const f = leb();
					leb();
					if (f & 1) leb();
				} else if (kind === 2) {
					const f = leb(), min = leb(), max = f & 1 ? leb() : undefined;
					return { initial: min, maximum: max, shared: (f & 2) !== 0 };
				} else if (kind === 3) i += 2;
			}
		}
		i = end;
	}
	return null;
}

export const wasm = {
	async load(p) {
		const bytes = readFileSync(new URL("../" + p, import.meta.url.replace(/tools\/[^/]*$/, "tools/")));
		// A module of threads imports its memory, shared; here it runs on one (thread-spawn fails, and it does the work itself).
		const shape = importedMemory(bytes);
		const memory = shape ? new WebAssembly.Memory(shape) : null;
		let inst;
		const buf = () => (memory ?? inst.exports.memory).buffer;
		const wasi = {
			environ_get: () => 0,
			environ_sizes_get: (a, b) => {
				const v = new DataView(buf());
				v.setUint32(a, 0, true);
				v.setUint32(b, 0, true);
				return 0;
			},
			clock_time_get: (_id, _prec, at) => {
				new DataView(buf()).setBigUint64(at, BigInt(Math.round(performance.now() * 1e6)), true);
				return 0;
			},
			// Its output dropped, as all of it written.
			fd_write: (_fd, iovs, n, written) => {
				const v = new DataView(buf());
				let all = 0;
				for (let k = 0; k < n; k++) all += v.getUint32(iovs + 8 * k + 4, true);
				v.setUint32(written, all, true);
				return 0;
			},
			sched_yield: () => 0,
			proc_exit: () => {
				throw new Error("exit");
			},
		};
		const env = { wasi_snapshot_preview1: new Proxy(wasi, { get: (o, k) => o[k] ?? (() => 52) }), wasi: { "thread-spawn": () => -6 }, env: { memory } };
		const { instance } = await WebAssembly.instantiate(bytes, env);
		inst = instance;
		instance.exports._initialize?.();
		const mem = () => new Uint8Array(buf());
		return { exports: instance.exports, memory: { read: (ptr, n) => mem().slice(ptr, ptr + n), write: (ptr, b) => { const u = b instanceof Uint8Array ? b : new Uint8Array(b.buffer ?? b, b.byteOffset ?? 0, b.byteLength); mem().set(u, ptr); return u.length; } } };
	},
};
export const storage = { database: () => ({ migrate: async () => {}, get: async () => null, exec: async () => ({}), all: async () => [] }) };
