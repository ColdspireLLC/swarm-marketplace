import { ui } from "swarm";
import assets from "./textures.txt";
const textures: Record<string, string> = JSON.parse(assets);

// Render only the visible portrait bodies. A cache hit reads a tracked value
// so a worker reply repaints just the surfaces showing that silhouette.
const finished = ui.store(new Map<string, Uint8Array>());
const pending = new Set<string>();
let worker: Worker | undefined,
	current = "",
	bytes = 0,
	failed = false;
function stop(error: string) {
	failed = true;
	worker?.terminate();
	worker = undefined;
	current = "";
	pending.clear();
	console.warn("Using vector portraits. " + error);
}
function pump() {
	if (current || !pending.size || failed) return;
	try {
		if (!worker) {
			worker = new Worker("shade.ts", { type: "module" });
			worker.onerror = (e: ErrorEvent) => stop(e.message);
			worker.onmessage = (e: MessageEvent) => {
				const { png, error } = e.data as { png: Uint8Array; error?: string };
				if (error) return stop(error);

				const key = current;
				current = "";
				while (finished.size && (finished.size >= 48 || bytes + png.length > 4 * 1024 * 1024)) {
					const oldest = finished.keys().next().value!;
					bytes -= finished.get(oldest)!.byteLength;
					finished.delete(oldest);
				}
				bytes += png.length;
				finished.set(key, png);
				pump();
			};
		}
		current = pending.values().next().value!;
		pending.delete(current);
		worker.postMessage(atob(current.slice(current.indexOf(",") + 1)));
	} catch (err) {
		stop(String(err));
	}
}
export function material(svg: string) {
	if (textures[svg]) return textures[svg];
	const cached = finished.get(svg);
	if (cached) return cached;
	if (!failed && current !== svg && !pending.has(svg) && pending.size < 32) {
		pending.add(svg);
		if (pending.size === 1) void Promise.resolve().then(pump);
	}
	return svg;
}
