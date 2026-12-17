// Authentication only. A successful response says nothing about channel
// membership or permission to post. Never forward a service error or body.
export async function checkSlackToken(
	token: string,
	request: (url: string, init: RequestInit) => Promise<Pick<Response, "ok" | "json">> = fetch,
) {
	if (!token) return { ok: false, message: "Add a Slack bot token in Buds settings." };
	try {
		const res = await request("https://slack.com/api/auth.test", {
			method: "POST",
			headers: { Authorization: "Bearer " + token },
			redirect: "error",
			signal: AbortSignal.timeout(10000),
		});
		const reply = (await res.json()) as { ok?: boolean; bot_id?: string; error?: string };
		if (res.ok && reply.ok === true) {
			if (!reply.bot_id) return { ok: false, message: "This token does not identify a Slack bot." };
			return { ok: true, message: "Slack verified the bot token. Channel access is still unverified." };
		}
		if (["invalid_auth", "token_revoked", "token_expired", "account_inactive"].includes(reply.error || ""))
			return { ok: false, message: "Slack rejected the bot token. Check Buds settings." };
	} catch {
		// Transport errors may contain sensitive request information.
	}
	return { ok: false, message: "Couldn’t verify Slack. Check your connection and the slack.com grant." };
}

// A receipt is reserved synchronously after the last check, before network I/O.
// On a lost response the request might have succeeded. Never retry it automatically.
export async function postDraft(
	id: string,
	port: {
		ready(): Promise<void>;
		validate(): void;
		confirm(): Promise<boolean>;
		save(status: string): void;
		clear(): void;
		send(): Promise<{ ok: boolean; json(): Promise<unknown> }>;
	},
) {
	await port.ready();
	port.validate();
	if (!(await port.confirm())) return { sent: false };
	await port.ready();
	port.validate();
	port.save("Check Slack");
	try {
		const res = await port.send();
		const reply = (await res.json()) as { ok?: boolean; channel?: string };
		if (reply.ok === false) {
			port.clear();
			return { sent: false, error: "Slack declined the post. Check channel membership and token permissions." };
		}
		if (!res.ok || reply.ok !== true || reply.channel !== id) throw Error();
		port.save("Posted");
		return { sent: true };
	} catch {
		throw Error("Delivery unconfirmed. Check Slack before posting another version.");
	}
}
