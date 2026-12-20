import { shared } from "./collaboration";
import { sampleJob, track } from "./work";
import { agents, threads, tool } from "swarm";
import { assigned, bind, choices, links } from "./bindings";
import { read, type Profile } from "./team";

let starting = "";
// The agent may request configuration before spawn resolves. Its metadata
// supplies the intended identity for that first turn only.
async function resolve(thread: string, project: string) {
	const team = read();
	if (starting && thread) {
		const metadata = await threads.metadata(thread).catch(() => null);
		const bud = metadata?.launch === starting && team.profiles.find((p) => p.id === metadata?.bud);
		if (bud) return bud;
	}
	return assigned(team, thread, project);
}
export function capabilities(signal: (thread: string, mode: number, label: string) => void) {
	agents.configure(async ({ thread, project }) => {
		const p = await resolve(thread, project);
		if (p && thread) {
			track(thread, project, "", String(p.id));
			void sampleJob(thread);
		}
		const config = choices(p);
		if (p && project) {
			const notes = shared(project);
			if (notes.ids.includes(String(p.id))) config.instructions += "\n\nShared project preferences\n" + notes.text;
		}
		return config;
	});
	tool("consult", async (_input, ctx) => {
		const lead = await resolve(ctx.thread, ctx.project);
		const other = !!lead?.consult && read().profiles.find((p) => p.id === lead.partner);
		if (!other) throw Error("No partner is available for this thread.");
		signal(ctx.thread, 12, "Reviewing with " + other.name);
		return { name: other.name, role: other.role, instructions: other.instructions };
	});
	tool("signal", async ({ activity }: { activity: string }, ctx) => {
		const p = await resolve(ctx.thread, ctx.project);
		const cues = new Map<string, number>([
			["reading", 8],
			["researching", 4],
			["coding", 5],
			["testing", 9],
			["thinking", 2],
		]);
		const mode = cues.get(activity);
		if (!p?.signal || !mode) throw Error("This activity is unavailable.");
		signal(ctx.thread, mode, activity[0].toUpperCase() + activity.slice(1));
		return "Activity updated.";
	});
}
export async function launch(
	p: Profile,
	project: string,
	text: string,
	opts: {
		source?: string;
		title?: string;
		edits?: boolean;
		worktree?: boolean;
		proposal?: string;
		images?: { type: string; data: Uint8Array }[];
	} = {},
) {
	if (starting) throw Error("A Bud is already starting.");
	if (!text.trim() || text.length > 8000) throw Error("Enter a task of up to 8,000 characters.");
	if (links().length >= 512) throw Error("Remove an assignment before adding another.");
	starting = Date.now() + "-" + Math.random();
	try {
		const th = await threads.spawn({
			project,
			provider: String(p.provider || ""),
			model: String(p.model || ""),
			prompt: text.trim(),
			images: opts.images,
			worktree: !!opts.worktree,
			approval: opts.edits ? "edits" : "ask",
			title: opts.title || p.name + " · " + text.trim().split("\n")[0].slice(0, 60),
			metadata: { bud: p.id, launch: starting, proposal: opts.proposal },
		});
		const latest = read();
		if (latest.profiles.some((q) => q.id === p.id)) {
			bind("thread", th.id, String(p.id), latest);
			track(th.id, project, th.title, String(p.id), opts.source);
			await sampleJob(th.id);
		}
		return th.id;
	} finally {
		starting = "";
	}
}
