// The agents' tools: browser_*, each an action of ops.ts on the calling
// thread's own tabs.
import { tool, type ToolContent, type ToolContext } from "swarm";
import { message, PageError } from "./browser";
import { CdpError } from "./cdp";
import { ChromiumError } from "./chromium";
import * as ops from "./ops";

function b64(data: Uint8Array): string {
	let bin = "";
	for (let i = 0; i < data.length; i += 0x8000) bin += String.fromCharCode(...data.subarray(i, i + 0x8000));
	return btoa(bin);
}

/** An error the agent reads as the action's, not a crash. */
export const said = (e: unknown) => (e instanceof PageError || e instanceof ChromiumError ? e.message : e instanceof CdpError ? `Chromium refused ${e.method}: ${e.message}` : `Failed: ${message(e)}`);

function browserTool<A>(name: string, fn: (a: A, ctx: ToolContext) => Promise<ops.Out> | ops.Out) {
	tool<A>(name, async (a, ctx) => {
		try {
			const o = await fn(a ?? ({} as A), ctx);
			const content: ToolContent[] = [{ type: "text", text: o.text }];
			if (o.image) content.push({ type: "image", data: b64(o.image), mimeType: "image/png" });
			return { content, isError: false };
		} catch (e) {
			return { content: [{ type: "text", text: said(e) }], isError: true };
		}
	});
}

export function registerTools() {
	browserTool("status", (_a, ctx) => ops.status(ctx.thread));
	browserTool<{ url: string; new_tab?: boolean }>("open", (a, ctx) => ops.open(ctx.thread, String(a.url ?? ""), { newTab: a.new_tab }));
	browserTool<{ action: "back" | "forward" | "reload"; tab?: string }>("navigate", (a, ctx) => ops.go(ctx.thread, a.action, a.tab));
	browserTool<ops.SnapshotOptions>("snapshot", (a, ctx) => ops.snapshot(ctx.thread, a));
	browserTool<{ tab?: string; mark?: number }>("marks", (a, ctx) => ops.marks(ctx.thread, a));
	browserTool<ops.Act>("act", (a, ctx) => ops.act(ctx.thread, a));
	browserTool<{ expression: string; tab?: string }>("evaluate", (a, ctx) => ops.evaluate(ctx.thread, String(a.expression ?? ""), a.tab));
	browserTool<{ text?: string; selector?: string; url?: string; gone?: boolean; timeout?: number; tab?: string }>("wait_for", (a, ctx) =>
		ops.waitFor(ctx.thread, { ...a, timeout: typeof a.timeout === "number" ? a.timeout * 1000 : undefined }),
	);
	browserTool<{ tab?: string; level?: string; clear?: boolean }>("console", (a, ctx) => ops.consoleLogs(ctx.thread, a));
	browserTool<{ accept: boolean; text?: string; tab?: string }>("dialog", (a, ctx) => ops.dialog(ctx.thread, a.accept !== false, a.text, a.tab));
	browserTool<{ viewport?: string; color_scheme?: string; landscape?: boolean; zoom?: number }>("emulate", (a, ctx) => ops.emulation(ctx.thread, a));
	browserTool<{ action: "start" | "stop"; tab?: string }>("record", (a, ctx) => ops.record(ctx.thread, a.action, a.tab));
	browserTool<{ tab?: string }>("close", (a, ctx) => ops.close(ctx.thread, a.tab));
}
