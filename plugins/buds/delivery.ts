import { checkSlackToken, postDraft } from "./posting";
import { settings, ui, storage } from "swarm";
import { job } from "./work";
const channel = () => String(settings.get("slackChannel") || "").trim();
const token = () => String(settings.get("slackToken") || "").trim();
export async function checkSlack() {
	const secret = token();
	const result = await checkSlackToken(secret);
	if (secret !== token()) return { ok: false, message: "Slack settings changed. Check the new token." };
	return result;
}
export function connections() {
	const id = channel();
	const hasToken = !!token();
	return {
		channel: /^[CG][A-Z0-9]{8,15}$/.test(id) && hasToken ? id : "",
		hasToken,
		notifications: settings.get("notifications") !== false,
	};
}
type Receipt = { thread: string; updated: number; channel: string; status: string };
export const receipts = () => storage.get<Receipt[]>("delivery.v1") || [];
export async function deliver(thread: string, updated: number, text: string, expected: string, ready: () => Promise<void>) {
	const id = connections().channel,
		secret = token();
	if (!id || expected !== id) throw Error("Check the Slack channel in Buds settings.");
	if (!text?.trim() || text.length > 4000) throw Error("Choose a draft of 1 to 4,000 characters.");
	function validate() {
		if (job(thread)?.updated !== updated || channel() !== id || secret !== token())
			throw Error("The draft or destination changed. Reopen the request.");
		if (receipts().some((r) => r.thread === thread && r.updated === updated && r.channel === id))
			throw Error("This version was already submitted. Check Slack before sending again.");
	}
	const save = (status: string) =>
		storage.set(
			"delivery.v1",
			[
				{ thread, updated, channel: id, status },
				...receipts().filter((r) => r.thread !== thread || r.updated !== updated || r.channel !== id),
			].slice(0, 64),
		);

	return postDraft(id, {
		ready,
		validate,
		save,
		confirm: () => ui.confirm({ title: "Post to Slack · " + id + "?", text, action: "Post to Slack", danger: true }),
		clear: () =>
			storage.set(
				"delivery.v1",
				receipts().filter((r) => r.thread !== thread || r.updated !== updated || r.channel !== id),
			),
		send: () =>
			fetch("https://slack.com/api/chat.postMessage", {
				method: "POST",
				redirect: "error",
				signal: AbortSignal.timeout(30000),
				headers: { Authorization: "Bearer " + secret, "Content-Type": "application/json; charset=utf-8" },
				body: JSON.stringify({ channel: id, text, mrkdwn: false, parse: "none", unfurl_links: false, unfurl_media: false }),
			}),
	});
}
