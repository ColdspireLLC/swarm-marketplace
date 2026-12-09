// A drawing worker: one of the pool render.ts draws its pictures with,
// off the plugin's own thread. It draws each still asked of it in turn,
// its material made first where it isn't, and keeps what it made for the
// bodies it drew (their forms, their fur, a large still's body), so the
// next picture of one of them is quick: render.ts sends a body's pictures
// to the worker that drew it last.
import type { Avatar } from "./avatar";
import { addPiles, loadDrawing, piling, stillBaked, takePiles, wasmMemory, type Kind } from "./paint";
import { setFurKeep } from "./vendor/bot-avatars/plastic";
import { setThreads } from "./canvas";

// A few bodies' piles kept, not two dozen: each worker keeps its own, in the plugin's one WebAssembly budget (five megabytes a large one). render.ts sends a body to the worker that drew it, so each sees half of them.
setFurKeep(2);
// Its canvas.wasm loaded once render.ts says it's compiled (go): loaded at once, while it compiles there, it's compiled here too.
let ready: Promise<boolean> | null = null;

self.onmessage = async (e: MessageEvent) => {
	if ((e.data as { go?: boolean }).go) {
		ready ??= loadDrawing();
		return;
	}
	// Piles another drawer baked (paint.ts), kept for when one is needed here.
	if ((e.data as { piles?: unknown }).piles) {
		addPiles((e.data as { piles: [string, Uint8Array][] }).piles);
		return;
	}
	const m = e.data as { id: number; a: Avatar; css: number; kind: Kind; dpr: number; ahead?: boolean };
	try {
		await (ready ??= loadDrawing());
		// A picture made ahead takes a thread or two of canvas.wasm's helpers, leaving the rest to a picture the user waits on, in another drawer.
		setThreads(m.ahead ? 1 : 7);
		const png = stillBaked(m.a, m.css, m.kind, m.dpr);
		// With how much of the plugin's WebAssembly memory it holds (render.ts starts it anew past so much).
		const packing = piling();
		self.postMessage({ id: m.id, png, memory: wasmMemory(), piling: packing }, png ? [png.buffer as ArrayBuffer] : []);
		// Then the piles and forms it made for it, packed now, for the others: the picture doesn't wait on their packing. Sent where it said it was packing, if none packed, so render.ts knows they're done.
		const piles = takePiles();
		if (piles.length || packing) self.postMessage({ piles });
	} catch (err) {
		self.postMessage({ id: m.id, error: err instanceof Error ? err.message : String(err) });
	}
};
