import { wasm } from "swarm";

let ready: ReturnType<typeof wasm.load> | undefined;
self.onmessage = async (e: MessageEvent) => {
	try {
		const mod = await (ready ??= wasm.load("material.wasm"));
		const input = new TextEncoder().encode(e.data as string);
		if (input.length > 65536) throw new Error("Silhouette exceeds the renderer's input buffer.");
		const api = mod.exports;
		mod.memory!.write(api.input(), input);
		const n = api.render(input.length, 310);
		if (!n) throw new Error("Invalid silhouette.");
		const png = mod.memory!.read(api.output(), n).slice();
		self.postMessage({ png }, [png.buffer as ArrayBuffer]);
	} catch (err) {
		self.postMessage({ error: String(err) });
	}
};
