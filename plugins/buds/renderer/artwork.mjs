// Development only. Run from the plugin folder with an exported studio
// frame to bake transparent layers. The native plugin loads the PNGs.
import fs from "node:fs";
import { chromium } from "playwright-core";
import { portrait } from "../art.js";
if (!process.argv[2]) throw Error("Pass the exported Buds customizer HTML");
const source = fs.readFileSync(process.argv[2], "utf8");
if (!source.includes("function painter() {") || !source.includes("// A companion never needs")) throw Error("Missing studio painter");
const original = source.slice(source.indexOf("function painter() {"), source.indexOf("// A companion never needs")).trim();
const painter = original
	.replace("function painter() {", 'function painter() { let active="body";')
	.replace(
		'c = canvas.getContext("2d");',
		`active="body";
 c=new Proxy(canvas.getContext("2d"),{get(o,k){if (["fill","stroke","drawImage","fillRect"].includes(k)&&canvas.only&&active!==canvas.only) return ()=>{}; const v=o[k];return typeof v==="function"?v.bind(o):v},set(o,k,v){o[k]=v;return true}});`,
	)
	.replace("if (i === 21) flippers(q.color, false);", 'if (i === 21) flippers(q.color, false);active="body";')
	.replace(
		"const rest = -0.3 + 0.13 * sin(3 * t + side);",
		'active=side<0?"leftFlipper":"rightFlipper";const rest = -0.3 + 0.13 * sin(3 * t + side);',
	)
	.replace("if (neutral) silhouette(i, q.color);", 'active="material"; if (neutral) silhouette(i, q.color);')
	.replace("const rise = i === 1", 'active="face";const rise = i === 1')
	.replace('if (!neutral || part === "eyes")', 'active="eyes";if (!neutral || part === "eyes")')
	.replace('if (!neutral || part === "frames")', 'active="outfit";if (!neutral || part === "frames")')
	.replace("if (!neutral && p.neck)", 'active="collar";if (!neutral && p.neck)');
const looks = JSON.parse(fs.readFileSync("presets.txt"));
const seasons = JSON.parse(fs.readFileSync("seasonal.txt"));
const browser = await chromium.launch();
try {
	const page = await browser.newPage();
	// Keep the original painter intact for the gallery, including the seal’s asymmetric flippers.
	await page.addScriptTag({ content: original + ";window.still=painter()" });
	await page.addScriptTag({ content: painter + ";window.draw=painter()" });
	const index = {};
	fs.mkdirSync("artwork", { recursive: true });
	for (const { name, look } of [...looks.map((look) => ({ name: "tile" + look.shape, look })), ...seasons]) {
		const p = { ...JSON.parse(fs.readFileSync("rules.txt")).appearance, ...look };
		const layers = portrait(p, 0, true);
		for (const [part, svg] of [...layers, ["tile", ""]]) {
			let key = part === "tile" ? name : part + ":" + svg;
			if (index[key]) continue;
			const png = await page.evaluate(
				({ part, p }) => {
					const c = document.createElement("canvas");
					c.width = c.height = part === "tile" ? 214 : 620;
					c.only = part === "tile" ? "" : part;
					if (part === "tile") window.still(c, p, 0, undefined, 0, 0, "tile");
					else window.draw(c, p);
					return c.toDataURL().split(",")[1];
				},
				{ part, p },
			);
			const filename = "artwork/" + (name.startsWith("tile") ? p.shape : name) + "-" + part + ".png";
			fs.writeFileSync(filename, Buffer.from(png, "base64"));
			index[key] = filename;
		}
	}
	const hash = (k) => {
		let v = 2166136261;
		for (let i = 0; i < k.length; i++) v = Math.imul(v ^ k.charCodeAt(i), 16777619);
		return (v >>> 0).toString(36);
	};
	const entries = Object.entries(index).map(([key, file]) => [key.includes(":") ? hash(key) : key, file]);
	if (new Set(entries.map(([k]) => k)).size !== entries.length) throw Error("collision");
	fs.writeFileSync("artwork.txt", JSON.stringify(Object.fromEntries(entries), null, 2) + "\n");
	console.log(entries.length);
} finally {
	await browser.close();
}
