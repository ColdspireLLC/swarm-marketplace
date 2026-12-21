// Development only. Run from the plugin folder with an exported studio
// frame to bake transparent layers. The native plugin loads the PNGs.
import fs from "node:fs";
import { chromium } from "playwright-core";
import { naturalMouth, penguinArt, portrait } from "../art.js";
if (!process.argv[2]) throw Error("Pass the exported Buds customizer HTML");
const source = fs.readFileSync(process.argv[2], "utf8");
if (!source.includes("function painter() {") || !source.includes("// A companion never needs")) throw Error("Missing studio painter");
const original = source
	.slice(source.indexOf("function painter() {"), source.indexOf("// A companion never needs"))
	.trim()
	.replace("function painter() {", `function painter() { const penguin = (${penguinArt})(path, oval, tone);`)
	.replace("oval(0, 0, 82, 96, color);", "path(penguin.body, color);")
	.replace('"M0 -39C-59 -92 -101 58 0 73C101 58 59 -92 0 -39"', "penguin.bib")
	.replace(
		'if (i === 18 || p.crest === "Antlers") {',
		'if (i === 15) penguin.back(p, side, () => {}); if (i === 18 || p.crest === "Antlers") {',
	)
	.replace('path("M-14 14Q0 8 14 14L0 26Z", "#ff9c20");', "penguin.face(p);")
	.replace("if (p.shape === 16 && e === 0)", "if (p.shape === 15 && e === 0) oval(-4,-5,3.8,3.8,shine); if (p.shape === 16 && e === 0)")
	.replace("i >= 18 ? 31 : p.eyes", "i === 15 || i >= 18 ? 31 : p.eyes")
	.replace("i === 14 ? -19 : i >= 12", "i === 14 ? -19 : i === 15 ? -12 : i >= 12");
const painter = original
	.replace("penguin.back(p, side, () => {})", 'penguin.back(p, side, () => active = "material")')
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
// The moving version uses the same painter and canvas coordinates,
// split only where two parts have different pivots or time functions.
const moving = painter
	.replace('() => active = "material"', "key => active = key")
	.replace(
		"coatDetails(bodyShape);",
		'if([15,19,22,23].includes(bodyShape)){active="bib";c.drawImage(fabric(bodyShape,bodyShape===15?"#fff6de":"#fff5df"),-112,-112,224,224)}else coatDetails(bodyShape);',
	)
	.replace("if (!neutral) tail(p);", "")
	.replace('if (p.crest === "Cat ears") {', 'if (p.crest === "Cat ears") {active="cat"+side;')
	.replace("local(39, -52,", 'active="antler"+side;local(39, -52,')
	.replace("const twitch =", 'active="ear"+side;const twitch =')
	.replace("if (i === 19 || i === 22) {", 'if (i === 19 || i === 22) {active="ear"+side;')
	.replace("local(71, 23,", 'active="wing"+side;local(71, 23,')
	.replace("local(37, -45,", 'active="ear"+side;local(37, -45,')
	.replace('if (!natural && p.crest !== "Antlers") crest(q);', 'active="crest";if (!natural && p.crest !== "Antlers") crest(q);')
	.replace("const distance = p.frames", 'active="eye"+s;const distance = p.frames')
	.replace("oval(turn * 4, 1,", 'active="pupil"+s;oval(turn * 4, 1,')
	.replace("oval(-6 + turn * 4,", 'active="pupil"+s;oval(-6 + turn * 4,')
	.replace("star(-2, -5,", 'active="shine"+s;star(-2, -5,')
	.replace("oval(6, 6, 2.8", 'active="eye"+s;oval(6, 6, 2.8')
	.replace("if (show > 0)", "if (false)")
	.replace('active="collar";if (!neutral && p.neck)', 'active="neck";if (!neutral && p.neck)')
	.replace('if (!neutral || part === "extra") {', 'active="collar";if (!neutral || part === "extra") {')
	.replace("local(34, 4,", 'const slot=active;active=slot+"Scarf";local(34, 4,')
	.replace('const band = "M-55', 'active=slot+"Band";const band = "M-55');
const looks = JSON.parse(fs.readFileSync("presets.txt"));
const seasons = JSON.parse(fs.readFileSync("seasonal.txt"));
const browser = await chromium.launch();
try {
	const page = await browser.newPage();
	// Keep the original painter intact for the gallery, including the seal’s asymmetric flippers.
	await page.addScriptTag({ content: original + ";window.still=painter()" });
	await page.addScriptTag({ content: painter + ";window.draw=painter()" });
	await page.addScriptTag({ content: moving + ";window.motion=painter()" });
	const index = {};
	fs.mkdirSync("artwork", { recursive: true });
	for (const { name, look } of [...looks.map((look) => ({ name: "tile" + look.shape, look })), ...seasons]) {
		const p = { ...JSON.parse(fs.readFileSync("rules.txt")).appearance, ...look };
		for (const rig of [false, true]) {
			const layers = portrait(p, 0, rig ? "motion" : true);
			for (const [part, svg] of [...layers, ["tile", ""]]) {
				let key = part === "tile" ? name : part + ":" + svg;
				if (index[key]) continue;
				const png = await page.evaluate(
					({ part, p, rig }) => {
						const c = document.createElement("canvas");
						c.width = c.height = part === "tile" ? 214 : 620;
						c.only = part === "tile" ? "" : part;
						if (part === "tile") window.still(c, p, 0, undefined, 0, 0, "tile");
						else (rig ? window.motion : window.draw)(c, p);
						return c.toDataURL().split(",")[1];
					},
					// Leave the mouth out of the animated face texture only.
					{ part, p: rig && part === "face" && naturalMouth(p) ? { ...p, mouth: "None" } : p, rig },
				);
				const filename = "artwork/" + (name.startsWith("tile") ? p.shape : name) + (rig ? "-motion-" : "-") + part + ".png";
				fs.writeFileSync(filename, Buffer.from(png, "base64"));
				index[key] = filename;
			}
		}
	}
	// Draw the glass at the origin so its pulse and moving highlight can
	// be composited independently of the character.
	const bulb = original.replace(
		'c = canvas.getContext("2d");',
		'c=canvas.getContext("2d");size=canvas.width;c.setTransform(2,0,0,2,310,310);oval(0,24,6,5,"#434056");path("M-18 7Q-10 15 -10 21H10Q10 15 18 7Z","#ffae24");plush(0,-4,21.5,21.5,"#ffb72e");return;',
	);
	await page.addScriptTag({ content: bulb + ";window.glass=painter()" });
	const png = await page.evaluate(() => {
		const c = document.createElement("canvas");
		c.width = c.height = 620;
		window.glass(c, {});
		return c.toDataURL().split(",")[1];
	});
	index.glass = "artwork/glass.png";
	fs.writeFileSync(index.glass, Buffer.from(png, "base64"));
	// Keep the two bubble glyphs independent of the host's default font.
	for (const [key, label] of [
		["sleep", "Zz"],
		["question", "?"],
	]) {
		const pixels = await page.evaluate((label) => {
			const c = document.createElement("canvas");
			c.width = c.height = 620;
			const g = c.getContext("2d");
			g.setTransform(2, 0, 0, 2, 310, 310);
			g.fillStyle = "white";
			g.font = "bold 27px sans-serif";
			g.textAlign = "center";
			g.fillText(label, 0, 9);
			return c.toDataURL().split(",")[1];
		}, label);
		index[key] = "artwork/" + key + ".png";
		fs.writeFileSync(index[key], Buffer.from(pixels, "base64"));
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
