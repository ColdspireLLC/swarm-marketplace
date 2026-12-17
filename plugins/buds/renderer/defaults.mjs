// Run from the plugin directory after changing the renderer or default looks.
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { WASI } from "node:wasi";
import { portrait } from "../art.js";

const wasi = new WASI({ version: "preview1" });
const { instance } = await WebAssembly.instantiate(readFileSync("material.wasm"), wasi.getImportObject());
wasi.initialize(instance);
const api = instance.exports;
const appearance = JSON.parse(readFileSync("rules.txt")).appearance;
const assets = {};
mkdirSync("textures", { recursive: true });
for (const profile of JSON.parse(readFileSync("defaults.txt"))) {
	const [, body] = portrait({ ...appearance, ...profile }, 0, true).find(([id]) => id === "material");
	const data = Buffer.from(body);
	if (data.length > 65536) throw new Error("Oversized silhouette");
	new Uint8Array(api.memory.buffer, api.input(), data.length).set(data);
	const len = api.render(data.length, 310);
	if (!len) throw new Error("Invalid silhouette");
	const path = "textures/" + profile.name + ".png";
	writeFileSync(path, new Uint8Array(api.memory.buffer, api.output(), len));
	assets["data:image/svg+xml;base64," + data.toString("base64")] = path;
}
writeFileSync("textures.txt", JSON.stringify(assets, null, 2) + "\n");
