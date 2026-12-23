// The agents' tools: design_*, each an action of ops.ts on the calling
// thread's design.
import { tool, type ToolContent, type ToolContext } from "swarm";
import { toBase64 } from "./engine";
import { choose, type Choose } from "./choose";
import * as ops from "./ops";

function designTool<A>(name: string, fn: (a: A, ctx: ToolContext) => Promise<ops.Out> | ops.Out) {
	tool<A>(name, async (a, ctx) => {
		try {
			const o = await fn(a ?? ({} as A), ctx);
			const content: ToolContent[] = [{ type: "text", text: o.text }];
			for (const image of o.images ?? (o.image ? [o.image] : [])) content.push({ type: "image", data: toBase64(image), mimeType: "image/png" });
			return { content, isError: false };
		} catch (e) {
			return { content: [{ type: "text", text: ops.said(e) }], isError: true };
		}
	});
}

export function registerTools() {
	designTool<{ all?: boolean }>("status", (a, ctx) => ops.status(ctx.thread, !!a.all));
	designTool<{ title?: string }>("create", (a, ctx) => ops.create(ctx.thread, { title: a.title, project: ctx.project, agent: true }));
	designTool<{ design: string }>("open", (a, ctx) => ops.openWork(ctx.thread, String(a.design ?? "")));
	designTool<ops.Put>("frame", (a, ctx) => ops.putFrame(ctx.thread, a));
	designTool<ops.Read>("read", (a, ctx) => ops.read(ctx.thread, a));
	designTool<{ design?: string; frame?: string; operations: unknown[] }>("edit", (a, ctx) => ops.edit(ctx.thread, a));
	designTool<ops.Layout>("layout", (a, ctx) => ops.layout(ctx.thread, a));
	designTool<{ design?: string; frame?: string; element?: string; scale?: number; show?: boolean }>("screenshot", (a, ctx) => ops.screenshot(ctx.thread, a));
	designTool<ops.Play>("play", (a, ctx) => ops.play(ctx.thread, a));
	designTool<Choose>("choose", (a, ctx) => choose(ctx.thread, a));
	designTool<ops.Comments>("comments", (a, ctx) => ops.comments(ctx.thread, a));
	designTool<{ design?: string; path: string; name?: string }>("asset", (a, ctx) => ops.asset(ctx.thread, a, ctx.dir));
	designTool<ops.Export>("export", (a, ctx) => ops.exportFrame(ctx.thread, a, ctx.dir));
	designTool<{ query?: string; set?: string; limit?: number }>("icons", (a) => ops.icons(a));
}
