// Chrome's DevTools Protocol over its WebSocket: commands answered by
// their id, events told by their name, each of the browser's or of a
// tab's session (flattened: the session's id rides on every message).

/** What Chromium answered a command with, when it refused it. */
export class CdpError extends Error {
	constructor(
		readonly method: string,
		message: string,
	) {
		super(message);
		this.name = "CdpError";
	}
}

type Waiting = { resolve: (v: any) => void; reject: (e: Error) => void; method: string; timer: ReturnType<typeof setTimeout> };
type Listener = (params: any, session: string) => void;

export class Cdp {
	private n = 0;
	private waiting = new Map<number, Waiting>();
	private listeners = new Map<string, Set<Listener>>();
	closed = false;
	/** Told once, as the link to Chromium goes. */
	onClose: (() => void) | null = null;

	private constructor(private ws: WebSocket) {
		ws.onmessage = (ev: MessageEvent) => this.message(String(ev.data));
		ws.onclose = () => this.ended();
		ws.onerror = () => this.ended();
	}

	/** Connects to a browser's DevTools socket. */
	static connect(url: string, timeout = 10_000): Promise<Cdp> {
		return new Promise((resolve, reject) => {
			let ws: WebSocket;
			try {
				ws = new WebSocket(url);
			} catch (e) {
				reject(e instanceof Error ? e : new Error(String(e)));
				return;
			}
			const timer = setTimeout(() => {
				ws.close();
				reject(new Error("Chromium's DevTools didn't answer"));
			}, timeout);
			ws.onopen = () => {
				clearTimeout(timer);
				resolve(new Cdp(ws));
			};
			ws.onerror = () => {
				clearTimeout(timer);
				reject(new Error("couldn't reach Chromium's DevTools"));
			};
		});
	}

	private message(text: string) {
		let m: any;
		try {
			m = JSON.parse(text);
		} catch {
			return;
		}
		if (typeof m.id === "number") {
			const w = this.waiting.get(m.id);
			if (!w) return;
			this.waiting.delete(m.id);
			clearTimeout(w.timer);
			if (m.error) w.reject(new CdpError(w.method, String(m.error.message ?? "failed")));
			else w.resolve(m.result ?? {});
			return;
		}
		const fns = this.listeners.get(m.method);
		if (!fns) return;
		for (const fn of [...fns]) {
			try {
				fn(m.params ?? {}, m.sessionId ?? "");
			} catch (e) {
				console.error(`${m.method}: ${e instanceof Error ? e.message : e}`);
			}
		}
	}

	private ended() {
		if (this.closed) return;
		this.closed = true;
		for (const w of this.waiting.values()) {
			clearTimeout(w.timer);
			w.reject(new CdpError(w.method, "Chromium closed"));
		}
		this.waiting.clear();
		this.listeners.clear();
		this.onClose?.();
	}

	/** A command, of the browser's or of a tab's session: what it answers. */
	send<T = any>(method: string, params: object = {}, session = "", timeout = 30_000): Promise<T> {
		if (this.closed) return Promise.reject(new CdpError(method, "Chromium closed"));
		return new Promise<T>((resolve, reject) => {
			const id = ++this.n;
			const timer = setTimeout(() => {
				this.waiting.delete(id);
				reject(new CdpError(method, `${method} took more than ${Math.round(timeout / 1000)} s`));
			}, timeout);
			this.waiting.set(id, { resolve, reject, method, timer });
			try {
				this.ws.send(JSON.stringify(session ? { id, method, params, sessionId: session } : { id, method, params }));
			} catch (e) {
				this.waiting.delete(id);
				clearTimeout(timer);
				reject(new CdpError(method, e instanceof Error ? e.message : String(e)));
			}
		});
	}

	/** Told of each event of that name, with the session it's of ("" the browser's); the function returned stops it. */
	on(method: string, fn: Listener): () => void {
		let fns = this.listeners.get(method);
		if (!fns) this.listeners.set(method, (fns = new Set()));
		fns.add(fn);
		return () => void fns.delete(fn);
	}

	close() {
		try {
			this.ws.close();
		} catch {
			// gone already
		}
		this.ended();
	}
}
