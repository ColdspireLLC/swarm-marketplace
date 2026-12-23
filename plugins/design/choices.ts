// What the user chooses between: an agent's questions, each with two or
// more frames, answered two at a time. The one kept stays where it is and
// the next takes the other's place, until one is left. Pure: a deck in, a
// deck out, so a pick can be taken back and what's kept of it is all it is.

export type Question = { text: string; context: string; frames: string[] };

/** How far a question is. */
export type Run = {
	/** The two shown, by their side. */
	pair: string[];
	wait: string[];
	out: string[];
	/** The one last kept: brought back, another takes the other's side. */
	held: string;
	pick: string;
	/** None of them will do. */
	none: boolean;
	note: string;
};

/** The questions still open, by their place in the deck, the first the one shown; and each question's run. */
export type Progress = { queue: number[]; runs: Run[] };

export type Deck = {
	questions: Question[];
	now: Progress;
	/** How it was before each pick, the latest last. */
	past: Progress[];
	/** The frames' names as they were chosen between: one deleted since is still named. */
	names: Record<string, string>;
};

const PAST = 60;

const fresh = (q: Question): Run => ({ pair: q.frames.slice(0, 2), wait: q.frames.slice(2), out: [], held: "", pick: "", none: false, note: "" });

export const start = (questions: Question[], names: Record<string, string>): Deck => ({ questions, now: { queue: questions.map((_, i) => i), runs: questions.map(fresh) }, past: [], names });

/** The question shown, or null once each is answered. */
export function current(d: Deck): { i: number; q: Question; run: Run } | null {
	const i = d.now.queue[0];
	return i === undefined ? null : { i, q: d.questions[i]!, run: d.now.runs[i]! };
}

export const done = (d: Deck) => d.now.queue.length === 0;

/** The deck with the question shown changed, how it was remembered for undo. */
function step(d: Deck, change: (run: Run) => Run, answered: boolean): Deck {
	const at = current(d);
	if (!at) return d;
	const run = change(at.run);
	return { ...d, now: { queue: answered ? d.now.queue.slice(1) : d.now.queue, runs: d.now.runs.map((r, i) => (i === at.i ? run : r)) }, past: [...d.past, d.now].slice(-PAST) };
}

/** Whether keeping one of the two shown answers the question. */
export const last = (run: Run) => run.wait.length === 0;

/** Keeps one of the two shown: the next takes the other's side; with none left, it's the pick. */
export function keep(d: Deck, frame: string): Deck {
	const run = current(d)?.run;
	if (!run || !run.pair.includes(frame)) return d;
	const loser = run.pair.find((f) => f !== frame);
	const out = loser ? [...run.out, loser] : run.out;
	if (last(run)) return step(d, (r) => ({ ...r, out, pick: frame }), true);
	const [next, ...wait] = run.wait as [string, ...string[]];
	return step(d, (r) => ({ ...r, pair: r.pair.map((f) => (f === frame ? f : next)), wait, out, held: frame }), false);
}

/** Picks one of the question's frames outright, where they're all looked at one by one: on a phone. */
export function pick(d: Deck, frame: string): Deck {
	const at = current(d);
	if (!at || !at.q.frames.includes(frame)) return d;
	return step(d, (r) => ({ ...r, wait: [], out: at.q.frames.filter((f) => f !== frame), pick: frame }), true);
}

/** Shows one again that's out, or not come yet, against the one kept: the other waits its turn. */
export function bring(d: Deck, frame: string): Deck {
	const at = current(d);
	if (!at || at.run.pair.includes(frame) || !at.q.frames.includes(frame)) return d;
	const { pair, held } = at.run;
	const goes = pair.find((f) => f !== (held || pair[0])) ?? "";
	return step(d, (r) => ({ ...r, pair: r.pair.map((f) => (f === goes ? frame : f)), wait: [goes, ...r.wait.filter((f) => f !== frame)], out: r.out.filter((f) => f !== frame) }), false);
}

export const none = (d: Deck): Deck => step(d, (r) => ({ ...r, none: true }), true);

/** Leaves the question shown for after the others. */
export function later(d: Deck): Deck {
	const [first, ...rest] = d.now.queue;
	if (first === undefined || !rest.length) return d;
	return { ...d, now: { ...d.now, queue: [...rest, first] }, past: [...d.past, d.now].slice(-PAST) };
}

/** Takes the last pick back. A note isn't a pick: what's written stays. */
export function undo(d: Deck): Deck {
	const was = d.past[d.past.length - 1];
	if (!was) return d;
	return { ...d, now: { ...was, runs: was.runs.map((r, i) => ({ ...r, note: d.now.runs[i]!.note })) }, past: d.past.slice(0, -1) };
}

export function note(d: Deck, i: number, text: string): Deck {
	return { ...d, now: { ...d.now, runs: d.now.runs.map((r, n) => (n === i ? { ...r, note: text } : r)) } };
}

/**
 * The deck without a frame that was deleted: what waited comes in its
 * place, then what was out. A question left with one frame, or none, asks
 * nothing anymore and goes, answered or not by the frame deleted; null
 * once no question is left.
 */
export function without(d: Deck, frame: string): Deck | null {
	if (!d.questions.some((q) => q.frames.includes(frame))) return d;
	const stays: number[] = [];
	const questions: Question[] = [];
	const runs: Run[] = [];
	d.questions.forEach((q, i) => {
		const run = d.now.runs[i]!;
		const open = d.now.queue.includes(i);
		if (!q.frames.includes(frame)) {
			stays.push(i);
			questions.push(q);
			runs.push(run);
			return;
		}
		const frames = q.frames.filter((f) => f !== frame);
		// Answered with another of its frames, the answer stands however few are left.
		if (open || run.pick === frame ? frames.length < 2 : !frames.length) return;
		stays.push(i);
		questions.push({ ...q, frames });
		if (run.pick === frame) {
			runs.push({ ...fresh({ ...q, frames }), note: run.note });
			return;
		}
		const wait = run.wait.filter((f) => f !== frame);
		const out = run.out.filter((f) => f !== frame);
		const pair = run.pair.map((f) => (f === frame && open ? (wait.shift() ?? out.pop() ?? "") : f)).filter((f) => f && f !== frame);
		runs.push({ ...run, pair, wait, out, held: run.held === frame ? "" : run.held });
	});
	if (!questions.length) return null;
	const queue = d.now.queue.filter((i) => stays.includes(i)).map((i) => stays.indexOf(i));
	// One whose pick was deleted is asked again.
	runs.forEach((r, i) => {
		if (!r.pick && !r.none && !queue.includes(i)) queue.push(i);
	});
	return { ...d, questions, now: { queue, runs }, past: [] };
}

/** The frames picked, in the questions' order. */
export const picks = (d: Deck): string[] => [...new Set(d.now.runs.map((r) => r.pick).filter(Boolean))];

/** The frames that lost: picked for no question, and of one that has a pick. */
export function rejected(d: Deck): string[] {
	const won = new Set(picks(d));
	const out = new Set<string>();
	d.questions.forEach((q, i) => {
		if (d.now.runs[i]!.pick) for (const f of q.frames) if (!won.has(f)) out.add(f);
	});
	// One that's still among the frames of a question none of whose will do stays where it is.
	d.questions.forEach((q, i) => {
		if (d.now.runs[i]!.none) for (const f of q.frames) out.delete(f);
	});
	return [...out];
}

/** Each question with its answer, in the user's own words: what's sent as their message. */
export function told(d: Deck): string {
	// By its name alone, but where another has the same.
	const name = (f: string) => (Object.values(d.names).filter((n) => n === d.names[f]).length === 1 ? d.names[f]! : `${d.names[f] ?? "a frame"} (${f})`);
	return d.questions
		.map((q, i) => {
			const r = d.now.runs[i]!;
			const note = r.note.trim();
			return [q.text, r.none ? "None of these" : name(r.pick), ...(note ? [`“${note}”`] : [])].join("\n");
		})
		.join("\n\n");
}

/** Each question with its answer, as the agent reads it. */
export function answers(d: Deck): string[] {
	const name = (f: string) => `${d.names[f] || "a frame"} (${f})`;
	return d.questions.map((q, i) => {
		const r = d.now.runs[i]!;
		const others = q.frames.filter((f) => f !== r.pick).map(name);
		const said = r.none ? `none of ${others.join(", ")}` : r.pick ? `${name(r.pick)}${others.length ? `, not ${others.join(", ")}` : ""}` : "not answered yet";
		const text = r.note.trim();
		return `- ${q.text} ${said}.${text ? ` Their note: ${text}` : ""}`;
	});
}
