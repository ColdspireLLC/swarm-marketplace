// What tools/pictures.ts needs of Swarm's plugin API, in Node: a store,
// canvas.wasm loaded, and a database that keeps nothing.
import { readFileSync } from "node:fs";
export const ui = { store: (o) => o, untracked: (f) => f() };
export const wasm = {
	async load(p) {
		let inst;
		const env = { wasi_snapshot_preview1: { environ_get: () => 0, environ_sizes_get: (a, b) => { const v = new DataView(inst.exports.memory.buffer); v.setUint32(a, 0, true); v.setUint32(b, 0, true); return 0; }, fd_write: () => 0, proc_exit: () => { throw new Error("exit"); } } };
		const { instance } = await WebAssembly.instantiate(readFileSync(new URL("../" + p, import.meta.url.replace(/tools\/[^/]*$/, "tools/"))), env);
		inst = instance;
		const mem = () => new Uint8Array(instance.exports.memory.buffer);
		return { exports: instance.exports, memory: { read: (ptr, n) => mem().slice(ptr, ptr + n), write: (ptr, b) => { const u = b instanceof Uint8Array ? b : new Uint8Array(b.buffer ?? b, b.byteOffset ?? 0, b.byteLength); mem().set(u, ptr); return u.length; } } };
	},
};
export const storage = { database: () => ({ migrate: async () => {}, get: async () => null, exec: async () => ({}), all: async () => [] }) };
