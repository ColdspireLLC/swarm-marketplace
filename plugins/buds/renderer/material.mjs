// Use the same material pass as the native portrait worker when baking presets.
import { readFileSync } from "node:fs";
import { WASI } from "node:wasi";

const wasi = new WASI({ version: "preview1" });
const { instance } = await WebAssembly.instantiate(readFileSync("material.wasm"), wasi.getImportObject());
wasi.initialize(instance);
const api = instance.exports;

export function shade(svg) {
	const data = Buffer.from(svg);
	if (data.length > 65536) throw Error("Oversized silhouette");
	new Uint8Array(api.memory.buffer, api.input(), data.length).set(data);
	const len = api.render(data.length, 310);
	if (!len) throw Error("Invalid silhouette");
	return Buffer.from(new Uint8Array(api.memory.buffer, api.output(), len));
}
