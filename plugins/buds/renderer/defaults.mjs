// Run from the plugin directory after changing the renderer or default looks.
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { shade } from "./material.mjs";
import { portrait } from "../art.js";

const appearance = JSON.parse(readFileSync("rules.txt")).appearance;
const assets = {};
mkdirSync("textures", { recursive: true });
for (const profile of JSON.parse(readFileSync("defaults.txt"))) {
	const [, body] = portrait({ ...appearance, ...profile }, 0, true).find(([id]) => id === "material");
	const path = "textures/" + profile.name + ".png";
	writeFileSync(path, shade(body));
	assets["data:image/svg+xml;base64," + Buffer.from(body).toString("base64")] = path;
}
writeFileSync("textures.txt", JSON.stringify(assets, null, 2) + "\n");
