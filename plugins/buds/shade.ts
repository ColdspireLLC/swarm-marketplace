import { wasm } from "swarm";

let ready: ReturnType<typeof wasm.load> | undefined;
self.onmessage = async (e: MessageEvent) => {
	try {
		const mod = await (ready ??= wasm.load("material.wasm"));
		const text = typeof e.data === "string" ? e.data : (e.data as { layers: string[] }).layers.join("\0");
		const input = new TextEncoder().encode(text);
		if (input.length > 65536) throw new Error("Silhouette exceeds the renderer's input buffer.");
		const api = mod.exports;
		mod.memory!.write(api.input(), input);
		// A string is a body to shade; { layers } a whole character, as one picture (portrait.ts).
		const n = typeof e.data === "string" ? api.render(input.length, 310) : api.compose(input.length, (e.data as { size: number }).size);
		if (!n) throw new Error("Invalid silhouette.");
		const png = mod.memory!.read(api.output(), n).slice();
		self.postMessage({ png }, [png.buffer as ArrayBuffer]);
	} catch (err) {
		self.postMessage({ error: String(err) });
	}
};
