// A VM's screen: VNC spoken by the plugin's own WebAssembly module
// (vnc/, built to vnc.wasm), its bytes over Proxmox's vncwebsocket, its
// picture in a framebuffer of the plugin's (swarm.framebuffer). The
// module takes what the server sent and what's done on the screen, and
// says what to send, what to draw, and how it went, as events (vnc/
// events.go has its face); this joins them. Apart from Swarm's own
// objects, so it's tested with a socket and a framebuffer of a test's.
import type { FramebufferInput, WasmModule } from "swarm";
import { scancodeOf } from "./keys";

/** The socket it speaks over: a WebSocket's, or a test's. Messages are the server's bytes. */
export interface ByteSock {
	send(data: Uint8Array): void;
	close(): void;
	onopen: (() => void) | null;
	onmessage: ((data: ArrayBuffer) => void) | null;
	onclose: ((why: string) => void) | null;
}

/** The picture it draws in: an OpenFramebuffer, or a test's. */
export interface Picture {
	put(x: number, y: number, w: number, h: number, pixels: Uint8Array): void;
	copy(sx: number, sy: number, w: number, h: number, dx: number, dy: number): void;
	resize(w: number, h: number): void;
	cursor(visible: boolean): void;
	close(): void;
}

// The module's events (vnc/events.go).
const SEND = 1, RECT = 2, COPY = 3, RESIZE = 4, READY = 5, END = 6, CURSOR = 7;

/** VNC's pointer buttons, from MouseEvent.buttons': its middle and secondary are the other way round. */
export const vncButtons = (b: number) => (b & 1) | (b & 4 ? 2 : 0) | (b & 2 ? 4 : 0);

/** A wheel's notch as VNC's button: 4 up, 5 down, 6 left, 7 right (their bits). */
const wheelButton = (w: { dx: number; dy: number }) => (w.dy < 0 ? 8 : w.dy > 0 ? 16 : w.dx < 0 ? 32 : w.dx > 0 ? 64 : 0);

export interface Screen {
	/** Gives it the pointer and keys done on its picture: a framebuffer's onInput. */
	input(e: FramebufferInput): void;
	/** Ends it: the session, the socket, the picture and the module. */
	close(): void;
}

/**
 * Joins a socket to the module and a picture: signs in with password as
 * the socket opens, opens the picture (open, at the screen's size) as
 * the server says its size, and draws what it sends. ready is told once
 * it's open, with the server's name; ended once, as it ends, with why
 * ("" as asked).
 */
export function screen(m: WasmModule, sock: ByteSock, password: string, open: (w: number, h: number) => Picture, ready: (name: string) => void, ended: (why: string) => void): Screen {
	const x = m.exports, mem = m.memory!;
	const enc = new TextEncoder(), dec = new TextDecoder();
	let pic: Picture | undefined;
	let done = false;
	let px = new Uint8Array(0);

	const end = (why: string) => {
		if (done) return;
		done = true;
		sock.onmessage = sock.onclose = null;
		sock.close();
		pic?.close();
		m.close();
		ended(why);
	};
	/** The bytes at ptr, len: in a buffer kept for it, which the next call reuses. */
	const bytes = (ptr: number, len: number) => {
		if (px.length < len) px = new Uint8Array(Math.max(len, 2 * px.length));
		const b = px.subarray(0, len);
		mem.readInto(ptr >>> 0, b);
		return b;
	};
	/** Puts bytes in the module's buffer, as it asks for them. */
	const write = (b: Uint8Array) => {
		const at = x.buf!(b.length) >>> 0;
		if (b.length) mem.write(at, b);
		return b.length;
	};
	/** Does what the module says, until it says nothing more. */
	const drain = () => {
		for (let k = x.next!(); k && !done; k = x.next!()) {
			switch (k) {
				case SEND:
					sock.send(mem.read(x.ev_ptr!() >>> 0, x.ev_len!()));
					break;
				case RECT:
					pic?.put(x.ev_x!(), x.ev_y!(), x.ev_w!(), x.ev_h!(), bytes(x.ev_ptr!(), x.ev_len!()));
					break;
				case COPY:
					pic?.copy(x.ev_sx!(), x.ev_sy!(), x.ev_w!(), x.ev_h!(), x.ev_x!(), x.ev_y!());
					break;
				case RESIZE:
					if (pic) pic.resize(x.ev_w!(), x.ev_h!());
					else pic = open(x.ev_w!(), x.ev_h!());
					break;
				case CURSOR:
					// The server's pointer is drawn in the picture: the window's goes over it.
					pic?.cursor(x.ev_w!() === 0);
					break;
				case READY:
					ready(dec.decode(bytes(x.ev_ptr!(), x.ev_len!())));
					break;
				case END:
					end(dec.decode(bytes(x.ev_ptr!(), x.ev_len!())));
					break;
			}
		}
	};
	const guarded = (f: () => void) => {
		if (done) return;
		try {
			f();
			drain();
		} catch (e) {
			end(e instanceof Error ? e.message : String(e));
		}
	};

	sock.onopen = () => guarded(() => x.open!(write(enc.encode(password))));
	sock.onmessage = (data) => guarded(() => x.feed!(write(new Uint8Array(data))));
	sock.onclose = (why) => end(why || "Proxmox closed it");
	return {
		input: (e) =>
			guarded(() => {
				if (e.type === "key") {
					x.key!(e.keysym, scancodeOf(e.code), e.down ? 1 : 0);
					return;
				}
				const held = vncButtons(e.buttons);
				const notch = e.wheel ? wheelButton(e.wheel) : 0;
				if (notch) x.pointer!(e.x, e.y, held | notch);
				x.pointer!(e.x, e.y, held);
			}),
		close: () => {
			if (done) return;
			try {
				x.close!();
			} catch {
				// Closing anyway.
			}
			end("");
		},
	};
}
