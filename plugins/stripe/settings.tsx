// Stripe's page of Settings, and the form that connects it on the page:
// a test key and a live key (secret or restricted), each tried before it's
// kept and checked to be of the same account; what tells you as it happens
// in live mode; and webhook forwarding's secret and endpoint.
import { ui, type Child, type RenderContext } from "swarm";
import * as api from "./stripe";
import { ensureEndpoint, fwd, newSigningSecret, retireEndpoint, signingSecret, stopAll } from "./forward";
import { baseFor, forget, keys, message, mode, PAGE, saveKeys, setMode, syncNav, type Keys } from "./store";
import { fact, faint, idChip, line, list, phone, problem, sectionHead, setPhone } from "./view";
import { notifyOn, setNotify } from "./watch";

export const settingsHref = `swarm://settings/${PAGE}/${PAGE}`;

type Form = { test: string; live: string; busy: boolean; error: string };
/**
 * The keys' forms, by where they are (Settings, the page): each window's
 * own (window), so keys typed on a desktop aren't on the phone. Made in
 * place (by): a render that makes one for no window, before Swarm renders
 * the page for each, makes no window's.
 */
const forms = ui.store({ by: {} as { [where: string]: Form } }, { window: true, shallow: true });
const formOf = (where: string) => (forms.by[where] ??= { test: "", live: "", busy: false, error: "" });

/** What a key reaches: its account, where it may read it. */
async function check(key: string): Promise<{ mode: api.Mode; account?: Keys["account"] }> {
	const kk = api.keyKind(key);
	if (kk.problem) throw new Error(kk.problem);
	const c: api.Conn = { key: key.trim(), mode: kk.mode!, base: baseFor(key.trim()) };
	try {
		const a = await api.req<api.Account>(c, "GET", "/v1/account");
		return { mode: kk.mode!, account: { id: a.id, name: a.settings?.dashboard?.display_name || a.business_profile?.name || a.email || a.id, country: a.country, currency: a.default_currency } };
	} catch (e) {
		// A restricted key may not read the account: its balance says it's good.
		if (!(e instanceof api.StripeError) || e.status !== 403) throw e;
		await api.req(c, "GET", "/v1/balance");
		return { mode: kk.mode! };
	}
}

async function connect(where: string) {
	const f = formOf(where);
	if (f.busy) return;
	const now = keys();
	const test = f.test.trim();
	const live = f.live.trim();
	if (!test && !live) {
		f.error = "Give a key: a test key to try things, a live key to see your business.";
		return ui.update();
	}
	f.busy = true;
	f.error = "";
	ui.update();
	try {
		const next: Keys = { ...now };
		for (const [want, key] of [["test", test], ["live", live]] as const) {
			if (!key) continue;
			const r = await check(key);
			if (r.mode !== want) throw new Error(`That's a ${r.mode} key (${api.keyHint(key)}): give it as the ${r.mode} key.`);
			// The other key, as it'll be kept: the one given with this one, else the one there.
			const other = want === "test" ? (live ? undefined : next.live) : next.test;
			if (r.account && next.account && r.account.id !== next.account.id && other && (want === "live" || !live)) throw new Error(`That key is of another account (${r.account.name}) than the ${want === "test" ? "live" : "test"} key's (${next.account.name}). Both keys must be of one account.`);
			next[want] = key;
			if (r.account) next.account = r.account;
		}
		const switched = !!now.account?.id && next.account?.id !== now.account.id;
		// The old account's endpoint goes with its key, before the new keys take its place.
		if (switched || (test && now.test && test !== now.test)) await retireEndpoint();
		saveKeys(next);
		if (fwd.list.length) void ensureEndpoint().catch(() => undefined);
		forget();
		if (live && !test) setMode("live");
		else if (test && !live) setMode("test");
		f.test = "";
		f.live = "";
		ui.toast(`Connected to ${next.account?.name ?? "Stripe"}.`);
		syncNav();
	} catch (e) {
		f.error = message(e);
	}
	f.busy = false;
	ui.update();
}

async function removeKey(which: api.Mode) {
	const k = keys();
	const yes = await ui.confirm({ title: `Remove the ${which} key?`, text: `Swarm forgets ${api.keyHint(k[which] ?? "")}. ${which === "test" ? "Webhook forwarding stops." : "The live dashboard and its notifications stop."} The key itself stays good in Stripe: roll it there if it leaked.`, action: "Remove", danger: true });
	if (!yes) return;
	if (which === "test") {
		// Forwarding stops, its endpoint deleted while the key can still reach it.
		await retireEndpoint();
		stopAll();
	}
	delete k[which];
	if (!k.test && !k.live) delete k.account;
	saveKeys(k);
	forget();
	syncNav();
	ui.update();
}

/** A key's field: its hint while one's kept, typed over to change it. */
function keyField(where: string, which: api.Mode): Child {
	const f = formOf(where);
	const kept = keys()[which];
	return (
		<ui.box key={which} style={{ gap: 6 }}>
			<ui.box style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
				<ui.text style={{ fontWeight: 500 }}>{which === "test" ? "Test key" : "Live key"}</ui.text>
				{kept ? <ui.text style={{ ...faint, fontFamily: "mono" }}>{api.keyHint(kept)}</ui.text> : null}
				<ui.spacer />
				{kept ? <ui.button size="sm" kind="ghost" onClick={() => void removeKey(which)}>Remove</ui.button> : null}
			</ui.box>
			<ui.field key={`${where}-${which}`} secret value={f[which]} placeholder={kept ? "Paste a new one to change it" : which === "test" ? "sk_test_… or rk_test_…" : "rk_live_… (a restricted key) or sk_live_…"} onChange={(v) => void (f[which] = v)} onSubmit={() => void connect(where)} style={{ fontFamily: "mono" }} />
		</ui.box>
	);
}

/** Connecting: the keys, what they're for, and Connect. On the page as it's first opened, and in Settings. */
export function setupCard(where: "page" | "settings"): Child {
	const f = formOf(where);
	const k = keys();
	return (
		<ui.card padding={phone.on ? "s5" : "s6"} gap="s5" style={{ width: "100%", maxWidth: where === "page" ? 520 : undefined, alignSelf: "center" }}>
			{where === "page" ? (
				<ui.box style={{ gap: 6, alignItems: "flex-start" }}>
					<ui.icon icon="stripe:logo" style={{ width: 28, height: 28, color: "#635bff", marginBottom: 4 }} />
					<ui.text style={{ fontSize: 17, fontWeight: 600 }}>Connect Stripe</ui.text>
					<ui.text style={{ color: "text2", whiteSpace: "normal" }}>Your revenue, subscribers and payments here, every customer and invoice a click away, and webhooks forwarded to each thread's dev server. Agents get the same through swarm stripe, never seeing the key.</ui.text>
				</ui.box>
			) : null}
			{keyField(where, "test")}
			{keyField(where, "live")}
			<ui.text style={{ fontSize: "small", color: "text2", whiteSpace: "normal" }}>
				{"From Stripe's dashboard: Developers, API keys. For live, make a restricted key: Read on everything shows the dashboard; Write on Subscriptions, Invoices, Refunds and Disputes lets you act from here. Keys stay in your keychain, and agents never see them; live changes always ask you first."}
			</ui.text>
			{f.error ? problem(f.error) : null}
			<ui.box style={{ flexDirection: "row", gap: 8, alignItems: "center" }}>
				<ui.button kind="primary" disabled={f.busy} onClick={() => void connect(where)}>{f.busy ? "Checking…" : k.test || k.live ? "Save" : "Connect"}</ui.button>
				<ui.button kind="ghost" icon="external" href="https://dashboard.stripe.com/apikeys">Get keys</ui.button>
			</ui.box>
		</ui.card>
	);
}

function notifications(): Child {
	const opts: { key: "problems" | "sales" | "cancels"; title: string; detail: string }[] = [
		{ key: "problems", title: "Problems", detail: "A dispute, a failed payment or payout, an early fraud warning" },
		{ key: "sales", title: "Sales", detail: "A new subscriber, a payment" },
		{ key: "cancels", title: "Cancellations", detail: "A subscription cancelled or set to cancel" },
	];
	return list(
		opts.map((o) => (
			<ui.box key={o.key} style={{ flexDirection: "row", alignItems: "center", gap: 12, padding: phone.on ? "10 14" : "s4 s5" }}>
				<ui.box style={{ flex: 1, minWidth: 0, gap: 2 }}>
					<ui.text style={{ fontWeight: 500 }}>{o.title}</ui.text>
					<ui.text style={{ ...faint, ...line }}>{o.detail}</ui.text>
				</ui.box>
				<ui.toggle tooltip={`Notify me of ${o.title.toLowerCase()}`} checked={notifyOn(o.key)} onChange={(v) => setNotify(o.key, v)} />
			</ui.box>
		)),
	);
}

async function newSecret() {
	const yes = await ui.confirm({ title: "Make a new signing secret?", text: "Forwarded events are signed with the new one from now on: each dev server's STRIPE_WEBHOOK_SECRET needs it, or it refuses them.", action: "Make a new one", danger: true });
	if (!yes) return;
	newSigningSecret();
	ui.update();
}

export function settingsPage({ args }: RenderContext): Child {
	setPhone(args);
	const k = keys();
	return (
		<ui.box style={{ gap: 20 }}>
			{k.account ? (
				<ui.box style={{ gap: 6 }}>
					{sectionHead("Account")}
					{list([
						fact("Account", <ui.text style={line}>{k.account.name}</ui.text>),
						fact("ID", idChip(k.account.id)),
						k.account.currency ? fact("Currency", <ui.text>{k.account.currency.toUpperCase()}</ui.text>) : null,
						fact("Shown", <ui.text>{mode() === "live" ? "Live mode" : "Test mode"}</ui.text>),
					].filter(Boolean) as Child[])}
				</ui.box>
			) : null}
			<ui.box style={{ gap: 6 }}>
				{sectionHead("Keys")}
				{setupCard("settings")}
			</ui.box>
			<ui.box style={{ gap: 6 }}>
				{sectionHead("Tell me as it happens")}
				<ui.text style={{ fontSize: "small", color: "text2", whiteSpace: "normal" }}>In live mode, Swarm looks at your account's events every minute while it runs, and notifies you of these.</ui.text>
				{notifications()}
			</ui.box>
			<ui.box style={{ gap: 6 }}>
				{sectionHead("Webhook forwarding")}
				{list([
					fact("Signing secret", idChip(signingSecret())),
					fact("Endpoint", <ui.text style={{ ...line, color: "text2" }}>{fwd.endpoint.status === "on" ? "On: Stripe sends test events to Swarm" : fwd.endpoint.status === "off" ? "Off while nothing forwards" : fwd.endpoint.status === "error" ? fwd.endpoint.err : "Made as forwarding first starts"}</ui.text>),
					fact("Forwarding", <ui.text style={{ color: "text2" }}>{fwd.list.length ? `${fwd.list.length} forward${fwd.list.length === 1 ? "" : "s"} now` : "None now"}</ui.text>),
				])}
				<ui.text style={{ fontSize: "small", color: "text2", whiteSpace: "normal" }}>Set each dev server's STRIPE_WEBHOOK_SECRET to the signing secret once: it stays the same for every thread.</ui.text>
				<ui.box style={{ flexDirection: "row" }}>
					<ui.button size="sm" kind="ghost" onClick={() => void newSecret()}>Make a new secret…</ui.button>
				</ui.box>
			</ui.box>
		</ui.box>
	);
}
