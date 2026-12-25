// The agents' simulators: a pool of slots for each platform, each slot one
// simulator (or emulator) of the plugin's, a thread's alone while it holds
// it, after simlock's leases and bb's agent pool. A thread holds one from
// its first call that needs it until its turn ends, it releases it, or it
// sits unused IDLE_MS while another waits; a command still running keeps
// it until it's done. Given back, a slot goes to the first in line, and
// else stays free for the thread that had it: it gets it back as it was.
// The slots are on several computers (computers.ts), each with a limit of
// its own, and one line waits for them all: whoever is first in it gets the
// first slot to come up on a computer it can use.
// No Swarm here, for the tests: onChange tells the plugin to redraw.

export type Platform = "ios" | "android";

export const IDLE_MS = 10 * 60_000;
/** How long a thread's place in line is kept after its call stopped waiting, for its next call. */
export const KEEP_MS = 3 * 60_000;
/** How long a slot that came up for a kept place is held for that thread, unused, before the next gets it. */
export const RESERVE_MS = 90_000;

export class PoolError extends Error {
	constructor(
		readonly code: "busy" | "timeout" | "full" | "held",
		message: string,
	) {
		super(message);
		this.name = "PoolError";
	}
}

/** A computer a platform's simulators may start on now. */
export interface Room {
	host: string;
	/** How many the agents may have there. */
	cap: number;
	/** Memory to spare, in MB: the most first. -1 where it isn't known. */
	free: number;
	/** Short of disk or memory: only what runs there already, while another computer could take it. */
	tight?: boolean;
}

/** Which simulators do, where not just any does. */
export interface Want {
	/** The computers that do, by id. */
	hosts?: string[];
	/** An iOS version: one of that version first, else one made anew. */
	os?: string;
	/** The computer to take one on where there's room: the thread's own. */
	near?: string;
}

export interface Take {
	waitMs: number;
	note?: string;
	turn?: number;
	want?: Want;
}

export interface Slot {
	platform: Platform;
	/** 1, 2…: the simulator's number, in its name; no two of a platform have the same, on any computer. */
	n: number;
	/** The computer it's on, by id; "" for one kept from before there were several, until it's known (adopt). */
	host: string;
	/** Its iOS version, once known. */
	os?: string;
	/** fresh: what's on it is another thread's, until its holder's call has it cleared. */
	holder: { thread: string; since: number; note: string; turn?: number; fresh?: boolean } | null;
	/** The thread that held it last, which it's kept for while free. */
	last: string;
	/** When it was last used, held or not. */
	used: number;
	/** What runs on it now, by any thread: an action holds it past its turn's end. */
	running: number;
	/** Its turn ended while an action ran: given back as that's done. */
	over: boolean;
	/** Its simulator is being deleted: nobody's any more. */
	going?: boolean;
}

interface Waiter {
	thread: string;
	platform: Platform;
	since: number;
	o: Take;
	resolve: (s: Slot) => void;
	reject: (e: Error) => void;
	timer: ReturnType<typeof setTimeout>;
	/** A kept place: no call waits on it, until the thread's next (KEEP_MS). */
	kept?: boolean;
}

export class Pool {
	readonly slots: Slot[] = [];
	readonly waiting: Waiter[] = [];

	constructor(
		/** The computers a platform's simulators may start on now, and those it may have at all (one that's away too). */
		private on: { rooms: (p: Platform) => Room[]; cap: (p: Platform, host: string) => number; up?: (s: Slot) => boolean; fits?: (version: string | undefined, want: string) => boolean },
		private onChange: () => void = () => {},
		private now: () => number = Date.now,
	) {}

	/** The slot a thread holds on a platform. */
	held(thread: string, platform: Platform): Slot | undefined {
		return this.slots.find((s) => s.platform === platform && s.holder?.thread === thread);
	}

	/** Every slot a thread holds. */
	heldBy(thread: string): Slot[] {
		return this.slots.filter((s) => s.holder?.thread === thread);
	}

	private of(p: Platform, host?: string): Slot[] {
		return this.slots.filter((s) => s.platform === p && (host === undefined || s.host === host));
	}

	private suits(s: Slot, want: Want | undefined): boolean {
		if (want?.hosts && !want.hosts.includes(s.host)) return false;
		return !want?.os || !s.os || !this.on.fits || this.on.fits(s.os, want.os);
	}

	/**
	 * The slot a thread would get now, or null: the free one it had last;
	 * else on the best computer with room (the thread's own, then the most
	 * memory to spare) a free one, or a new one under its limit. A computer
	 * short of disk or memory gives only what runs there, unless every
	 * one that would do is.
	 */
	private pick(thread: string, p: Platform, want: Want | undefined): { slot: Slot; created: boolean } | null {
		const rooms = this.on.rooms(p).filter((r) => !want?.hosts || want.hosts.includes(r.host));
		const strict = rooms.some((r) => !r.tight);
		const offers: { r: Room; free: Slot[]; more: boolean }[] = [];
		for (const r of rooms) {
			const here = this.of(p, r.host);
			if (here.filter((s) => s.holder).length >= r.cap) continue;
			const shut = strict && !!r.tight;
			const free = here.filter((s) => !s.holder && !s.going && (!shut || !!this.on.up?.(s)));
			const more = !shut && here.length < r.cap;
			if (free.length || more) offers.push({ r, free, more });
		}
		const own = offers.flatMap((o) => o.free).find((s) => s.last === thread && this.suits(s, want));
		if (own) return { slot: own, created: false };
		const near = (o: { r: Room }) => Number(o.r.host === want?.near);
		// One of the version asked for, there or to be made, before one of another's made anew.
		const can = (o: { free: Slot[]; more: boolean }) => Number(o.more || o.free.some((s) => this.suits(s, want)));
		offers.sort((a, b) => can(b) - can(a) || near(b) - near(a) || b.r.free - a.r.free);
		const o = offers[0];
		if (!o) return null;
		const next = (list: Slot[]) => list.filter((s) => !s.last).sort((a, b) => a.n - b.n)[0] ?? [...list].sort((a, b) => a.used - b.used)[0];
		const fit = next(o.free.filter((s) => this.suits(s, want)));
		if (fit) return { slot: fit, created: false };
		if (o.more) {
			const slot: Slot = { platform: p, n: this.nextN(p), host: o.r.host, holder: null, last: "", used: 0, running: 0, over: false };
			this.slots.push(slot);
			return { slot, created: true };
		}
		// One of another iOS version: its simulator is made anew, its version not known until then.
		const other = next(o.free)!;
		other.os = undefined;
		return { slot: other, created: false };
	}

	/**
	 * The thread's slot on a platform, waiting in line up to waitMs for one
	 * where all are held: the one it holds, else as pick says. fresh says
	 * the slot comes to it from another thread, or new: what was on it is
	 * someone else's.
	 */
	async take(thread: string, platform: Platform, o: Take): Promise<{ slot: Slot; fresh: boolean; created: boolean }> {
		// Whoever is in line has first what came up since: what's free after it, they can't use.
		this.serve();
		const have = this.held(thread, platform);
		if (have) {
			if (!this.suits(have, o.want)) throw new PoolError("held", "You hold another simulator already: sim_release it first, then take the one you want.");
			have.used = this.now();
			if (o.note) have.holder!.note = o.note;
			if (o.turn !== undefined) have.holder!.turn = o.turn;
			return { slot: have, fresh: this.unseal(have), created: false };
		}
		const direct = this.pick(thread, platform, o.want);
		if (direct) {
			this.give(direct.slot, thread, o);
			return { slot: direct.slot, fresh: this.unseal(direct.slot), created: direct.created };
		}
		if (!this.on.rooms(platform).length) throw new PoolError("full", `No ${platform === "ios" ? "iOS simulators" : "Android emulators"} for agents just now: no computer of the Simulators settings can run one.`);
		// A place kept from the thread's last call: this one takes it over, where it was in line.
		const kept = this.waiting.find((x) => x.thread === thread && x.platform === platform && x.kept);
		if (o.waitMs <= 0 && !kept) throw new PoolError("busy", this.busyMessage(platform));
		const got = await new Promise<Slot>((resolve, reject) => {
			const w: Waiter = {
				thread,
				platform,
				since: kept?.since ?? this.now(),
				o,
				resolve,
				reject,
				timer: setTimeout(() => {
					// The call stops waiting; the thread's place doesn't, a while (KEEP_MS), unless
					// another of its calls still waits there.
					const i = this.waiting.indexOf(w);
					const others = this.waiting.some((x) => x !== w && x.thread === thread && x.platform === platform && !x.kept);
					if (i >= 0 && !others) {
						w.kept = true;
						w.resolve = (slot) => this.reserve(slot, thread);
						w.o = { ...o, note: "kept for its next call" };
						w.reject = () => {};
						w.timer = setTimeout(() => this.dropWaiter(w), KEEP_MS);
						this.onChange();
					} else this.dropWaiter(w);
					const place = this.waiting.filter((x) => x.platform === platform).indexOf(w) + 1;
					reject(
						new PoolError(
							"timeout",
							place > 0
								? `You're #${place} in line for ${platform === "ios" ? "an iOS simulator" : "an Android emulator"}: ${this.busyMessage(platform)} Your place is kept ${KEEP_MS / 60_000} minutes: call again in a minute.`
								: `Still in line: ${this.busyMessage(platform)}`,
						),
					);
				}, Math.max(o.waitMs, 0)),
			};
			if (kept) {
				clearTimeout(kept.timer);
				this.waiting.splice(this.waiting.indexOf(kept), 1, w);
			} else this.waiting.push(w);
			this.onChange();
		});
		if (o.note) got.holder!.note = o.note;
		return { slot: got, fresh: this.unseal(got), created: false };
	}

	/** Whether what's on a held slot is another thread's, said once: to the call that then clears it. */
	private unseal(s: Slot): boolean {
		const fresh = !!s.holder?.fresh;
		if (s.holder) s.holder.fresh = false;
		this.onChange();
		return fresh;
	}

	/**
	 * Gives those in line, the first first, what they can use now: as a slot
	 * comes back, a computer does, or a limit is raised.
	 */
	serve() {
		for (const w of [...this.waiting]) {
			if (!this.waiting.includes(w)) continue;
			const got = this.pick(w.thread, w.platform, w.o.want);
			if (!got) continue;
			// Its own before the next in line is looked at, and every call of that thread's in line
			// gets it: it's the thread's, not the call's.
			this.give(got.slot, w.thread, w.o);
			for (const x of this.waiting.filter((x) => x.thread === w.thread && x.platform === w.platform)) {
				clearTimeout(x.timer);
				this.waiting.splice(this.waiting.indexOf(x), 1);
				if (this.suits(got.slot, x.o.want)) x.resolve(got.slot);
				else x.reject(new PoolError("held", "Another call of yours has a simulator now, not one this call can use: sim_release it first."));
			}
		}
	}

	/**
	 * A slot came up for a thread's kept place, no call of its waiting: it's
	 * held for the thread RESERVE_MS, for its next call, then goes on.
	 */
	private reserve(slot: Slot, thread: string) {
		const at = slot.used;
		setTimeout(() => {
			if (slot.holder?.thread === thread && slot.used === at && slot.running === 0) this.release(slot);
		}, RESERVE_MS);
	}

	private give(slot: Slot, thread: string, o: { note?: string; turn?: number }): Slot {
		slot.holder = { thread, since: this.now(), note: o.note ?? "", turn: o.turn, fresh: slot.last !== thread };
		slot.used = this.now();
		slot.over = false;
		this.onChange();
		return slot;
	}

	private nextN(platform: Platform): number {
		const taken = new Set(this.slots.filter((s) => s.platform === platform).map((s) => s.n));
		let n = 1;
		while (taken.has(n)) n++;
		return n;
	}

	private dropWaiter(w: Waiter) {
		const i = this.waiting.indexOf(w);
		if (i >= 0) this.waiting.splice(i, 1);
		this.onChange();
	}

	private busyMessage(platform: Platform): string {
		const held = this.slots.filter((s) => s.platform === platform && s.holder);
		return `all ${held.length} of the agents' ${platform === "ios" ? "iOS simulators" : "Android emulators"} are other threads' just now. Try again later, or ask the user for more (the Simulators settings).`;
	}

	/** Gives a slot back: to the first in line who can use it, else free, kept for its last thread. */
	release(slot: Slot) {
		if (!slot.holder) return;
		if (slot.running > 0) {
			slot.over = true;
			this.onChange();
			return;
		}
		// Never cleared of the thread's before it: the next is told so, whoever it is.
		slot.last = slot.holder.fresh ? "" : slot.holder.thread;
		slot.holder = null;
		slot.over = false;
		slot.used = this.now();
		this.serve();
		this.onChange();
	}

	/** A held slot wasn't cleared after all (making it ready failed): the next call on it is told so, this thread's too. */
	uncleared(slot: Slot) {
		if (slot.holder) slot.holder.fresh = true;
	}

	/** Gives back what a thread holds (on one platform, or all), and takes it out of line. */
	releaseAll(thread: string, platform?: Platform): Slot[] {
		const mine = this.heldBy(thread).filter((s) => !platform || s.platform === platform);
		for (const w of this.waiting.filter((x) => x.thread === thread && (!platform || x.platform === platform))) {
			clearTimeout(w.timer);
			this.dropWaiter(w);
			w.reject(new PoolError("busy", "You gave your simulators back while this waited."));
		}
		for (const s of mine) this.release(s);
		return mine;
	}

	/**
	 * A thread's turn ended: its slots go back, those taken for that turn or
	 * an earlier one. An end heard late, of a turn before the one a slot was
	 * taken for, keeps it.
	 */
	turnEnded(thread: string, turn?: number) {
		for (const s of this.heldBy(thread)) {
			const t = s.holder!.turn;
			if (t === undefined || turn === undefined || turn >= t) this.release(s);
		}
	}

	/** Runs fn on a slot, which holds it past its turn's end until fn's done. */
	async using<T>(slot: Slot, fn: () => Promise<T>): Promise<T> {
		slot.running++;
		slot.used = this.now();
		this.onChange();
		try {
			return await fn();
		} finally {
			slot.running--;
			slot.used = this.now();
			if (slot.running === 0 && slot.over) this.release(slot);
			else this.onChange();
		}
	}

	/**
	 * Gives back slots held unused IDLE_MS while another thread waits for one
	 * of their platform, and says which free slots have been unused that
	 * long (for their simulators to be shut down).
	 */
	sweep(): { bumped: Slot[]; idle: Slot[] } {
		const t = this.now();
		const bumped: Slot[] = [];
		for (const s of this.slots) {
			if (s.holder && s.running === 0 && t - s.used >= IDLE_MS && this.waiting.some((w) => w.platform === s.platform && w.thread !== s.holder!.thread && (!w.o.want?.hosts || w.o.want.hosts.includes(s.host)))) {
				bumped.push(s);
				this.release(s);
			}
		}
		const idle = this.slots.filter((s) => !s.holder && s.running === 0 && t - s.used >= IDLE_MS);
		return { bumped, idle };
	}

	/**
	 * The free slots past their computer's limit (lowered, or the computer
	 * taken off the list), unused IDLE_MS: their simulators are deleted.
	 */
	extra(): Slot[] {
		const out: Slot[] = [];
		const t = this.now();
		for (const s of [...this.slots].sort((a, b) => a.used - b.used)) {
			if (!s.host || s.holder || s.going || s.running || t - s.used < IDLE_MS) continue;
			const here = this.of(s.platform, s.host).filter((x) => !x.going && !out.includes(x));
			if (here.length > this.on.cap(s.platform, s.host)) out.push(s);
		}
		return out;
	}

	/** Deletes a free slot's simulator with fn, nobody getting it meanwhile, and forgets the slot; kept where fn fails. */
	async remove(slot: Slot, fn: () => Promise<unknown>) {
		if (slot.holder || slot.going) return;
		slot.going = true;
		try {
			await fn();
			const i = this.slots.indexOf(slot);
			if (i >= 0) this.slots.splice(i, 1);
		} finally {
			slot.going = false;
			this.serve();
			this.onChange();
		}
	}

	/** Says where the slots kept from before there were several computers are. */
	adopt(host: (p: Platform) => string) {
		let any = false;
		for (const s of this.slots) {
			if (s.host || !host(s.platform)) continue;
			s.host = host(s.platform);
			any = true;
		}
		if (any) this.onChange();
	}

	/** Slots as kept across restarts: where each is and who had it last, none held (a restart ends every turn). */
	save(): SavedSlot[] {
		return this.slots.map((s) => ({ platform: s.platform, n: s.n, host: s.host, os: s.os, last: s.holder ? (s.holder.fresh ? "" : s.holder.thread) : s.last }));
	}

	restore(saved: SavedSlot[]) {
		for (const x of saved) {
			if (this.slots.some((s) => s.platform === x.platform && s.n === x.n)) continue;
			this.slots.push({ platform: x.platform, n: x.n, host: x.host ?? "", os: x.os, holder: null, last: x.last, used: this.now(), running: 0, over: false });
		}
		this.onChange();
	}
}

export interface SavedSlot {
	platform: Platform;
	n: number;
	host?: string;
	os?: string;
	last: string;
}
