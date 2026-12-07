// Webhooks' signatures, as Stripe makes and checks them, and which events a
// forward takes: apart from forward.ts, which reaches Swarm, so the tests
// check them alone.

/** What a forward takes: the event types it was given. */
export interface Takes {
	events: string[];
}

/** Whether a forward takes an event's type. */
export const takes = (f: Takes, type: string) => f.events.some((e) => e === "*" || e === type || (e.endsWith(".*") && type.startsWith(e.slice(0, -1))));

const enc = new TextEncoder();

async function hmac(secret: string, text: string): Promise<string> {
	const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
	const sig = new Uint8Array(await crypto.subtle.sign("HMAC", key, enc.encode(text)));
	return [...sig].map((x) => x.toString(16).padStart(2, "0")).join("");
}

/** Stripe-Signature's value for a body, at a time, as Stripe makes it: t=…,v1=HMAC-SHA256(secret, "t.body"). */
export async function sign(secret: string, body: string, t = Math.floor(Date.now() / 1000)): Promise<string> {
	return `t=${t},v1=${await hmac(secret, `${t}.${body}`)}`;
}

/** How old a signature Stripe's may be: its libraries' five minutes. */
const TOLERANCE = 300;

/** Whether a Stripe-Signature header signs body with secret, within five minutes. */
export async function verify(header: string, body: string, secret: string, now = Math.floor(Date.now() / 1000)): Promise<boolean> {
	const parts = header.split(",").map((p) => p.trim().split("="));
	const t = Number(parts.find(([k]) => k === "t")?.[1]);
	const sigs = parts.filter(([k]) => k === "v1").map(([, v]) => v ?? "");
	if (!t || !sigs.length || Math.abs(now - t) > TOLERANCE) return false;
	const want = await hmac(secret, `${t}.${body}`);
	return sigs.some((s) => s.length === want.length && [...s].reduce((d, ch, i) => d | (ch.charCodeAt(0) ^ want.charCodeAt(i)), 0) === 0);
}

