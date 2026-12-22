// Stripe in a thread: a segment of the row above the composer, in a thread
// that forwards webhooks or of a project that has (it uses Stripe): where
// events go and how the last one went, a dot of its state (pulsing as one's
// sent), Stop or Forward at its end; and under it each forward's last
// deliveries, a few triggers, and the signing secret. Its agent is told how
// to reach Stripe and where the last forward went.
import { agents, call, ui, type Child } from "swarm";
import * as api from "./stripe";
import { forwardsOf, fwd, listen, NEEDS_HTTP, ok, remembered, signingSecret, stop, stripeProjects, type Delivery, type Forward } from "./forward";
import { connOf, message, PAGE } from "./store";
import { trigger } from "./triggers";
import { dot, faint, line } from "./view";

/** Each thread's project, as it's asked once. */
const projects = new Map<string, string>();
const asking = new Set<string>();

function projectOf(thread: string): string {
	const p = projects.get(thread);
	if (p !== undefined || asking.has(thread)) return p ?? "";
	asking.add(thread);
	void call("ThreadInfo", { thread })
		.then((t) => projects.set(thread, t.project))
		.catch(() => projects.set(thread, ""))
		.finally(() => {
			asking.delete(thread);
			ui.update();
		});
	return "";
}

/** The threads asked of, let go as Swarm lets threads go: never more than the last hundred. */
function trim() {
	while (projects.size > 100) projects.delete(projects.keys().next().value!);
}

const lastOf = (fs: Forward[]): Delivery | undefined =>
	fs
		.map((f) => fwd.deliveries.get(f.id)?.[0])
		.filter((d): d is Delivery => !!d)
		.sort((a, b) => b.at - a.at)[0];

/** A forward's URL as the row has room for: its port and path, the computer being this one. */
const shortUrl = (u: string) => u.replace(/^https?:\/\//, "").replace(/^(localhost|127\.0\.0\.1|\[::1\])/, "");

/** The URL typed into a thread's details, before it forwards, and the threads whose forward it's starting: each window's own (window), so what's typed on a desktop isn't on the phone. */
const typed = ui.store(new Map<string, string>(), { window: true, shallow: true });
const busy = ui.store(new Set<string>(), { window: true, shallow: true });

async function start(thread: string, url: string) {
	if (busy.has(thread)) return;
	busy.add(thread);
	ui.update();
	try {
		const r = remembered(projectOf(thread));
		const { warn } = await listen(thread, projectOf(thread), url, r?.url === url ? r.events : ["*"]);
		typed.delete(thread);
		ui.toast(warn || `Forwarding test events to ${shortUrl(url)}. Its signing secret is copied: set the server's STRIPE_WEBHOOK_SECRET to it.`);
		ui.copy(signingSecret());
	} catch (e) {
		ui.toast(message(e));
	}
	busy.delete(thread);
	ui.update();
}

async function fire(name: string) {
	const c = connOf("test");
	if (!c) return;
	try {
		const made = await trigger(c, name);
		ui.toast(made.note ?? `Made ${made.objects.map((o) => o.id).join(", ")}: its events are on their way.`);
	} catch (e) {
		ui.toast(message(e));
	}
}

const QUICK = [
	{ name: "payment_intent.succeeded", title: "Payment succeeded" },
	{ name: "payment_intent.payment_failed", title: "Payment declined" },
	{ name: "customer.subscription.created", title: "New subscription" },
	{ name: "invoice.payment_failed", title: "Invoice payment failed" },
	{ name: "customer.subscription.deleted", title: "Subscription canceled" },
	{ name: "subscription.renewal", title: "Subscription renews" },
];

function deliveryRow(d: Delivery): Child {
	return (
		<ui.box key={`${d.event}-${d.at}`} style={{ flexDirection: "row", gap: 8, alignItems: "center", minHeight: 24 }}>
			{dot(ok(d) ? "green" : "red", ok(d) ? "Delivered" : "Failed")}
			<ui.text style={{ fontFamily: "mono", fontSize: 12, ...line, flex: 1 }}>{d.type}</ui.text>
			<ui.text style={{ ...faint, color: ok(d) ? "text3" : "red", flexShrink: 0 }}>{d.status ? `${d.status} · ${d.ms}ms` : d.error}</ui.text>
			<ui.text style={{ ...faint, flexShrink: 0 }}>{api.ago(Math.floor(d.at / 1000))}</ui.text>
		</ui.box>
	);
}

export function registerContext() {
	ui.context({
		id: "stripe",
		title: "Stripe",
		icon: "stripe:logo",
		group: "stripe",
		summary: ({ thread }) => {
			if (!connOf("test")) return null;
			trim();
			const fs = forwardsOf(thread);
			if (!fs.length && !stripeProjects().includes(projectOf(thread))) return null;
			if (!fs.length) return <ui.text style={{ ...line, color: "text2" }}>Webhooks not forwarded</ui.text>;
			const last = lastOf(fs);
			return (
				<ui.box label={`Webhooks to ${fs.map((f) => f.url).join(", ")}`} style={{ flexDirection: "row", gap: 6, alignItems: "center", minWidth: 0 }}>
					<ui.text style={{ ...line, fontWeight: 500 }}>{`Webhooks → ${shortUrl(fs[0]!.url)}`}</ui.text>
					{fs.length > 1 ? <ui.text style={{ ...faint, flexShrink: 0 }}>{`+${fs.length - 1}`}</ui.text> : null}
					{last && !ok(last) ? <ui.text style={{ color: "red", flexShrink: 0, whiteSpace: "nowrap" }}>{last.status ? `${last.status} on ${last.type}` : "Not delivered"}</ui.text> : last ? <ui.text style={{ ...faint, ...line }}>{`${last.type} ${api.ago(Math.floor(last.at / 1000))}`}</ui.text> : null}
				</ui.box>
			);
		},
		badge: ({ thread }) => {
			const fs = forwardsOf(thread);
			if (!fs.length) return null;
			if (fs.some((f) => fwd.sending.has(f.id))) return dot("accent", "Sending an event", true);
			const last = lastOf(fs);
			if (fwd.endpoint.status === "error") return dot("red", fwd.endpoint.err);
			return last ? dot(ok(last) ? "green" : "red", ok(last) ? "Last event delivered" : "Last event failed") : dot("muted", "Waiting for events");
		},
		action: ({ thread }) => {
			if (!connOf("test")) return null;
			const fs = forwardsOf(thread);
			if (fs.length) return <ui.iconButton icon="stop" label="Stop forwarding webhooks" onClick={() => void stop(thread)} />;
			const r = fwd.routed ? remembered(projectOf(thread)) : undefined;
			return r ? <ui.iconButton icon="play" label={`Forward webhooks to ${shortUrl(r.url)}`} disabled={busy.has(thread)} onClick={() => void start(thread, r.url)} /> : null;
		},
		details: ({ thread }) => {
			const fs = forwardsOf(thread);
			if (!fs.length && !fwd.routed) return <ui.text style={{ fontSize: "small", color: "text2", whiteSpace: "normal" }}>{NEEDS_HTTP}</ui.text>;
			if (!fs.length) {
				const r = remembered(projectOf(thread));
				const url = typed.get(thread) ?? r?.url ?? "";
				return (
					<ui.box style={{ gap: 8 }}>
						<ui.text style={{ fontSize: "small", color: "text2", whiteSpace: "normal" }}>Forward Stripe's test events to this thread's dev server, signed as Stripe signs them. Its agent can start it too: swarm stripe listen URL.</ui.text>
						<ui.box style={{ flexDirection: "row", gap: 8, alignItems: "center" }}>
							<ui.field key={`fw-${thread}`} value={url} placeholder="localhost:3000/webhooks/stripe" onChange={(v) => void typed.set(thread, v)} onSubmit={(v) => void start(thread, v)} style={{ flex: 1, fontFamily: "mono" }} />
							<ui.button size="sm" kind="primary" disabled={busy.has(thread) || !url.trim()} onClick={() => void start(thread, typed.get(thread) ?? url)}>{busy.has(thread) ? "Starting…" : "Forward"}</ui.button>
						</ui.box>
					</ui.box>
				);
			}
			return (
				<ui.box style={{ gap: 10 }}>
					{fwd.endpoint.status === "error" ? <ui.text style={{ color: "red", whiteSpace: "normal" }}>{fwd.endpoint.err}</ui.text> : null}
					{fs.map((f) => {
						const ds = (fwd.deliveries.get(f.id) ?? []).slice(0, 5);
						const n = fwd.counts.get(f.id);
						return (
							<ui.box key={f.id} style={{ gap: 4 }}>
								<ui.box style={{ flexDirection: "row", gap: 8, alignItems: "center" }}>
									<ui.text style={{ fontFamily: "mono", fontSize: 12, fontWeight: 500, ...line, flex: 1 }}>{f.url}</ui.text>
									<ui.text style={{ ...faint, flexShrink: 0 }}>{n ? `${n.ok} delivered${n.failed ? `, ${n.failed} failed` : ""}` : f.events.includes("*") ? "Every event" : f.events.join(", ")}</ui.text>
									<ui.iconButton icon="x" label={`Stop forwarding to ${f.url}`} onClick={() => void stop(thread, f.url)} />
								</ui.box>
								{ds.length ? ds.map(deliveryRow) : <ui.text style={faint}>Waiting for an event: trigger one below, or do it in your app.</ui.text>}
							</ui.box>
						);
					})}
					<ui.box style={{ flexDirection: "row", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
						<ui.menu label="Trigger" icon="bolt" kind="secondary" size="sm">
							{QUICK.map((q) => <ui.item key={q.name} label={q.title} detail={q.name} onClick={() => void fire(q.name)} />)}
						</ui.menu>
						<ui.button size="sm" kind="ghost" icon="copy" onClick={() => { ui.copy(signingSecret()); ui.toast("Copied the signing secret: the server's STRIPE_WEBHOOK_SECRET."); }}>Signing secret</ui.button>
						<ui.spacer />
						<ui.iconButton icon="external" label="Events in Stripe's page" href={`swarm://plugin/${PAGE}/events`} />
					</ui.box>
				</ui.box>
			);
		},
	});

	agents.instructions(({ thread, project }) => {
		if (!connOf("test") && !connOf("live")) return null;
		const fs = forwardsOf(thread);
		if (fs.length) return `This thread forwards Stripe's test webhooks to ${fs.map((f) => f.url).join(", ")}, signed with ${signingSecret()} (the server's STRIPE_WEBHOOK_SECRET). \`swarm stripe trigger EVENT --wait\` makes one and shows what the server answered; the stripe skill says more.`;
		const r = remembered(project);
		if (!r) return null;
		if (!fwd.routed) return "This project uses Stripe. Forwarding its test webhooks to a dev server needs Stripe's Receive HTTP requests permission, granted in Plugins, Stripe, Permissions.";
		return `This project uses Stripe. To test its webhooks, forward test events to its dev server with \`swarm stripe listen ${shortUrl(r.url).replace(/^:/, "localhost:")}\` (as last time), signed with ${signingSecret()}; the stripe skill says more.`;
	});
}
