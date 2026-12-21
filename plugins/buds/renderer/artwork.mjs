// Development only. Run from the plugin folder with an exported studio
// frame to bake transparent layers. The native plugin loads the PNGs.
import fs from "node:fs";
import { tile, shade } from "./material.mjs";
import { chromium } from "playwright-core";
import { hasTail, headOffset, faceLayout, naturalMouth, penguinArt, portrait } from "../art.js";
if (!process.argv[2]) throw Error("Pass the exported Buds customizer HTML");
const source = fs.readFileSync(process.argv[2], "utf8");
if (!source.includes("function painter() {") || !source.includes("// A companion never needs")) throw Error("Missing studio painter");
// Keep the studio's fabric, lighting and layout. Pull the animal drawing
// functions from the native painter so every contour and layer stays in sync.
const vector = fs.readFileSync(new URL("../art.js", import.meta.url), "utf8");
function section(text, from, until) {
	const start = text.indexOf(from),
		end = text.indexOf(until, start + 1);
	if (start < 0 || end < 0) throw Error("Missing painter section " + from);
	return text.slice(start, end);
}
const studio = section(source, "function painter() {", "// A companion never needs");
const original = studio
	.replace(
		section(studio, "const shift =", 'if (part === "shape") {'),
		'if(i===18||p.crest==="Antlers") c.scale(0.92,0.92); c.translate(0,headOffset(part==="shape"?{...p,extra:0}:p));',
	)
	// Overlay the fitted extras from the native painter after baking the coat.
	.replace(section(studio, "if (!neutral && p.neck)", "// The glint travels"), "}\n")
	.replace(section(studio, "function accessory(", "function dimensions("), "")
	.replace(
		"function painter() {",
		`function painter() { const hasTail=(${hasTail}), naturalMouth=(${naturalMouth}),headOffset=(${headOffset}),faceLayout=(${faceLayout}), penguin = (${penguinArt})(path, oval, tone);`,
	)
	.replace(section(studio, "function dimensions(", "function flippers("), section(vector, "function dimensions(", "function flippers("))
	.replace("const bodyShape = i === 12 && !natural ? 17 : i;", "const bodyShape=i;")
	.replace(section(studio, "function silhouette(", "function rgb("), section(vector, "function silhouette(", "function rgb("))
	.replace(section(studio, "function tail(", "function crest("), section(vector, "function naturalTail(", "function crest("))
	.replace(
		section(studio, "function petBack(", "function coatDetails("),
		section(vector, "function petBack(", "function paws(") + section(vector, "const bibs =", "function fabric("),
	)
	.replace(section(studio, "const bib = i === 19", "if (bib) {"), "const bib=bibs[i];")
	.replace(section(studio, "} else if(i===12) {", "function glasses("), "} }" + section(vector, "function paws(", "function glasses("))
	.replace("petFace(p);", 'petFace(p, !p.mouth || p.mouth==="Natural");')
	.replace(section(studio, "const rise = i === 1", "local(turn * 28"), "if(!neutral)paws(p);const {rise,distance,eyeY}=faceLayout(p);")
	.replace(section(studio, "const distance = p.frames", "const fit ="), "")
	.replace("i === 14 && !p.frames ? -9 : 0", "eyeY")
	.replace('c = canvas.getContext("2d");', 'c = canvas.getContext("2d");c.layer=()=>{};');
const painter = original
	.replace("c.layer=()=>{};", "c.split=true;c.layer=key=>active=key;")
	.replace("if (!neutral) tail(p);", 'if(i>=12 && i!==21)active="material";if (!neutral) tail(p);')
	.replace("if(!neutral)paws(p);", 'active="paws";if(!neutral)paws(p);')
	.replace("function painter() {", 'function painter() { let active="body";')
	.replace(
		'c = canvas.getContext("2d");',
		`active="body";
 c=new Proxy(canvas.getContext("2d"),{get(o,k){if (["fill","stroke","drawImage","fillRect"].includes(k)&&canvas.only&&active!==canvas.only) return ()=>{}; const v=o[k];return typeof v==="function"?v.bind(o):v},set(o,k,v){o[k]=v;return true}});`,
	)
	.replace("if (i === 21) flippers(q.color, false);", 'if (i === 21) {flippers(q.color, false);active="body";}')
	.replace(
		"const rest = -0.3 + 0.13 * sin(3 * t + side);",
		'active=side<0?"leftFlipper":"rightFlipper";const rest = -0.3 + 0.13 * sin(3 * t + side);',
	)
	.replace("if (neutral) silhouette(i, q.color);", 'active="material"; if (neutral) silhouette(i, q.color);')
	.replace("const {rise,distance,eyeY}", 'active="face";const {rise,distance,eyeY}')
	.replace('if (!neutral || part === "eyes")', 'active="eyes";if (!neutral || part === "eyes")')
	.replace('if (!neutral || part === "frames")', 'active="outfit";if (!neutral || part === "frames")');
// The moving version uses the same painter and canvas coordinates,
// split only where two parts have different pivots or time functions.
const moving = painter
	.replace("c.split=true;", "c.split=true;c.rig=true;")
	.replace('if(i>=12 && i!==21)active="material";', "")
	.replace(
		"coatDetails(bodyShape);",
		'if(bibs[bodyShape]){active="bib";c.drawImage(fabric(bodyShape,bodyShape===15?"#fff6de":"#fff5df"),-112,-112,224,224)}else coatDetails(bodyShape);',
	)
	.replace('if (p.crest === "Cat ears") {', 'if (p.crest === "Cat ears") {active="cat"+side;')
	.replace('if (!natural && p.crest !== "Antlers") crest(q);', 'active="crest";if (!natural && p.crest !== "Antlers") crest(q);')
	.replace("if (!neutral) shadow(0.7);", 'active="eye"+s;if (!neutral) shadow(0.7);')
	.replace("if (show > 0)", "if (false)");
const looks = JSON.parse(fs.readFileSync("presets.txt"));
const seasons = JSON.parse(fs.readFileSync("seasonal.txt"));
const browser = await chromium.launch();
try {
	const page = await browser.newPage();
	// Keep the original painter intact for the gallery, including the seal’s asymmetric flippers.
	const still = original.replace("if(!neutral)paws(p);", "if(!neutral&&!c.canvas.deferPaws)paws(p);");
	await page.addScriptTag({ content: still + ";window.still=painter()" });
	await page.addScriptTag({ content: painter + ";window.draw=painter()" });
	await page.addScriptTag({ content: moving + ";window.motion=painter()" });
	const index = {};
	fs.mkdirSync("artwork", { recursive: true });
	for (const { name, look } of [...looks.map((look) => ({ name: "tile" + look.shape, look })), ...seasons]) {
		const p = { ...JSON.parse(fs.readFileSync("rules.txt")).appearance, ...look };
		// The newer pets use the native painter for every pose. Bake their
		// gallery tiles and cache the same materials the worker would shade.
		if (look.shape >= 24) {
			const filename = "artwork/" + (name.startsWith("tile") ? p.shape : name) + "-tile.png";
			// As in layersOf, give the shader the body first. The cape's back
			// panel composites behind it using the data-behind flag.
			const layers = portrait(p, 0, "compose", "tile");
			const ordered = [...layers.filter(([key]) => key === "material"), ...layers.filter(([key]) => key !== "material")];
			fs.writeFileSync(filename, tile(ordered.map(([, svg]) => svg)));
			index[name] = filename;
			if (!name.startsWith("tile") || look.shape >= 34) continue;
			for (const split of [true, "motion"]) {
				for (const [part, svg] of portrait(p, 0, split)) {
					if (!/^(material|bib|paw|drop|ear)/.test(part)) continue;
					const key = part + ":" + svg;
					if (index[key]) continue;
					const file = "artwork/" + p.shape + (split === true ? "-" : "-motion-") + part + ".png";
					fs.writeFileSync(file, shade(svg));
					index[key] = file;
				}
			}
			continue;
		}
		for (const rig of [false, true]) {
			const layers = portrait(p, 0, rig ? "motion" : true);
			for (const [part, svg] of [...layers, ["tile", ""]]) {
				let key = part === "tile" ? name : part + ":" + svg;
				if (index[key]) continue;
				const extra = part === "tile" ? portrait(p, 0, true, "tile").find(([k]) => k === "collar")?.[1] : undefined;
				const png = /^(neck|collar|ear|cat|roundEar)/.test(part)
					? shade(svg).toString("base64")
					: await page.evaluate(
							async ({ part, p, rig, overlay, deferPaws }) => {
								const c = document.createElement("canvas");
								c.width = c.height = part === "tile" ? 214 : 620;
								c.deferPaws = deferPaws;
								c.only = part === "tile" ? "" : part;
								if (part === "tile") window.still(c, p, 0, undefined, 0, 0, "tile");
								else (rig ? window.motion : window.draw)(c, p);
								if (overlay) {
									const img = new Image();
									img.src = "data:image/png;base64," + overlay;
									await img.decode();
									const ctx = c.getContext("2d");
									ctx.resetTransform();
									ctx.drawImage(img, 0, 0, c.width, c.height);
									if (deferPaws) {
										const hands = document.createElement("canvas");
										hands.width = hands.height = c.width;
										hands.only = "paws";
										window.draw(hands, p, 0, undefined, 0, 0, "tile");
										ctx.drawImage(hands, 0, 0);
									}
								}
								return c.toDataURL().split(",")[1];
							},
							// Leave the mouth out of the animated face texture only.
							{
								part,
								deferPaws: !!extra && layers.some(([k]) => k === "paws"),
								overlay: extra ? shade(extra).toString("base64") : undefined,
								p: rig && part === "face" && naturalMouth(p) ? { ...p, mouth: "None" } : p,
								rig,
							},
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
