// The Playbook's page: who the user is for, their voice's rules, the goal,
// each account, what agents may do without asking, and when sweeps run.
import { ui, type Child } from "swarm";
import * as db from "./db";
import { clock, commas, hourText } from "./fmt";
import { playbook, ruleId, savePlaybook, type Allow } from "./playbook";
import { data, PAGE, reload, syncNav } from "./store";
import { faint, list, objRow, phone, problem, sectionHead } from "./view";
import { mine, zoneCity, zoneKnown, zonesLike } from "./zone";

const form = ui.store<{ about: string | null; rule: string; ruleDetail: string; dont: boolean; goalAccount: string; goalFollowers: string; goalBy: string; handle: string; error: string; n: number }>(
	{ about: null, rule: "", ruleDetail: "", dont: false, goalAccount: "", goalFollowers: "", goalBy: "", handle: "", error: "", n: 0 },
	{ window: true },
);

async function change(ch: Parameters<typeof savePlaybook>[0]) {
	savePlaybook(ch);
	await reload();
	syncNav();
}

async function addRule() {
	const title = form.rule.trim();
	if (!title) return;
	await change({ rules: [...playbook().rules, { id: ruleId(), kind: form.dont ? "dont" : "do", title, detail: form.ruleDetail.trim(), by: "you", at: new Date().toISOString() }] });
	form.rule = "";
	form.ruleDetail = "";
	form.n++;
}

async function setGoal() {
	const followers = Math.round(Number(form.goalFollowers.replace(/[, ]/g, "")));
	const account = form.goalAccount || data.accounts[0]?.handle || "";
	if (!account) return void (form.error = "Add an account first.");
	if (!(followers > 0)) return void (form.error = "How many followers? A number.");
	if (!/^\d{4}-\d{2}-\d{2}$/.test(form.goalBy.trim())) return void (form.error = "By when? A date, as 2027-03-31.");
	form.error = "";
	await change({ goal: { account, followers, by: form.goalBy.trim() } });
	form.goalFollowers = "";
	form.goalBy = "";
	form.n++;
}

async function addAccount() {
	const h = db.cleanHandle(form.handle);
	if (!db.validHandle(h)) return void (form.error = `"${form.handle}" isn't an X handle.`);
	form.error = "";
	form.handle = "";
	form.n++;
	await db.addAccount(h);
	await reload();
	syncNav();
}

const ALLOW: { key: keyof Allow; title: string; sub: string }[] = [
	{ key: "sweep", title: "Sweep at its hours", sub: "Grok reads your accounts and watches, on your plan" },
	{ key: "schedule", title: "Schedule drafts", sub: "Agents put drafts on the calendar; else they leave them unplanned" },
	{ key: "threads", title: "Start threads", sub: "Draft a reply and the Crew's tasks start threads that write" },
	{ key: "playbook", title: "Change this Playbook", sub: "Off: each change an agent wants asks you in its thread" },
];

const COMMON = ["America/Los_Angeles", "America/Denver", "America/Chicago", "America/New_York", "America/Sao_Paulo", "Europe/London", "Europe/Paris", "Europe/Istanbul", "Asia/Dubai", "Asia/Kolkata", "Asia/Singapore", "Asia/Tokyo", "Australia/Sydney"];

const HOURS = [6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21];

export function renderPlaybook(): Child {
	const p = data.playbook;
	if (form.about === null) form.about = p.about;
	const about = form.about ?? "";
	const dos = p.rules.filter((r) => r.kind === "do");
	const donts = p.rules.filter((r) => r.kind === "dont");
	const ruleRow = (r: (typeof p.rules)[number]) =>
		objRow({
			key: r.id,
			icon: r.kind === "do" ? "check" : "x",
			iconTone: r.kind === "do" ? "green" : "red",
			title: r.title,
			sub: [r.detail, r.by && r.by !== "you" ? `added by ${r.by}` : ""].filter(Boolean).join(" · "),
			label: r.title,
			end: [<ui.iconButton key="rm" icon="trash" label={`Remove “${r.title}”`} onClick={() => void change({ rules: playbook().rules.filter((x) => x.id !== r.id) })} />],
		});
	return (
		<ui.box style={{ gap: phone.on ? 20 : 18 }}>
			<ui.text style={{ color: "text2", whiteSpace: "normal" }}>What every agent and Bud reads before it writes for you (swarm x playbook). Agents add to it only as this page lets them.</ui.text>
			<ui.box style={{ gap: 8 }}>
				{sectionHead("Who you're for")}
				<ui.field key="about" multiline value={about} placeholder="Who your audience is and what you offer. Sweeps judge what they find by it." onChange={(v) => void (form.about = v)} />
				{about !== p.about ? <ui.button kind="secondary" size="sm" style={{ alignSelf: "flex-start" }} onClick={() => void change({ about: about.trim() })}>Save</ui.button> : null}
			</ui.box>
			<ui.box style={{ gap: 8 }}>
				{sectionHead("Voice")}
				{list([
					...dos.map(ruleRow),
					...donts.map(ruleRow),
					<ui.box key="add" style={{ gap: 8, padding: "s4 s5" }}>
						<ui.box style={{ flexDirection: "row", gap: 8, alignItems: "center" }}>
							<ui.segmented label="Kind" value={form.dont ? "dont" : "do"} options={[{ value: "do", label: "Do" }, { value: "dont", label: "Don't" }]} onChange={(v) => void (form.dont = v === "dont")} />
							<ui.field key={`rule-${form.n}`} value={form.rule} placeholder="A rule: Show the thing" onChange={(v) => void (form.rule = v)} onSubmit={() => void addRule()} style={{ flex: 1 }} />
						</ui.box>
						<ui.box style={{ flexDirection: "row", gap: 8, alignItems: "center" }}>
							<ui.field key={`detail-${form.n}`} value={form.ruleDetail} placeholder="What it means, in a sentence (optional)" onChange={(v) => void (form.ruleDetail = v)} onSubmit={() => void addRule()} style={{ flex: 1 }} />
							<ui.button kind="secondary" disabled={!form.rule.trim()} onClick={() => void addRule()}>Add</ui.button>
						</ui.box>
					</ui.box>,
				])}
			</ui.box>
			<ui.box style={{ gap: 8 }}>
				{sectionHead("Goal")}
				{p.goal ? list([objRow({ key: "goal", icon: "target", title: `${commas(p.goal.followers)} followers on @${p.goal.account} by ${p.goal.by}`, label: "Goal", end: [<ui.iconButton key="rm" icon="trash" label="Remove the goal" onClick={() => void change({ goal: null })} />] })]) : null}
				<ui.box style={{ flexDirection: phone.on ? "column" : "row", gap: 8, alignItems: phone.on ? "stretch" : "center" }}>
					{data.accounts.length > 1 ? <ui.select label="Account" kind="field" value={form.goalAccount || data.accounts[0]!.handle} options={data.accounts.map((a) => ({ value: a.handle, label: `@${a.handle}` }))} onChange={(v) => void (form.goalAccount = v)} /> : null}
					<ui.field key={`followers-${form.n}`} value={form.goalFollowers} placeholder="Followers: 5,000" onChange={(v) => void (form.goalFollowers = v)} style={{ flex: 1 }} />
					<ui.field key={`by-${form.n}`} value={form.goalBy} placeholder="By: 2027-03-31" onChange={(v) => void (form.goalBy = v)} onSubmit={() => void setGoal()} style={{ flex: 1 }} />
					<ui.button kind="secondary" onClick={() => void setGoal()}>{p.goal ? "Change" : "Set"}</ui.button>
				</ui.box>
			</ui.box>
			<ui.box style={{ gap: 8 }}>
				{sectionHead("Accounts")}
				{list([
					...data.accounts.map((a) => objRow({ key: a.handle, title: `@${a.handle}`, sub: a.note || "Say what it's for on its page", label: `@${a.handle}`, onClick: () => ui.navTo(PAGE, `accounts/${a.handle}`), end: [<ui.icon key="c" icon="chevron-right" style={{ width: 14, height: 14, color: "text3" }} />] })),
					<ui.box key="add" style={{ flexDirection: "row", gap: 8, alignItems: "center", padding: "s4 s5" }}>
						<ui.field key={`handle-${form.n}`} value={form.handle} placeholder="@handle" onChange={(v) => void (form.handle = v)} onSubmit={() => void addAccount()} style={{ flex: 1 }} />
						<ui.button kind="secondary" onClick={() => void addAccount()}>Add</ui.button>
					</ui.box>,
				])}
			</ui.box>
			{form.error ? problem(form.error) : null}
			<ui.box style={{ gap: 8 }}>
				{sectionHead("What agents may do without asking")}
				{list([
					...ALLOW.map((a) => (
						<ui.pressable key={a.key} label={a.title} role="switch" checked={p.allow[a.key]} onClick={() => void change({ allow: { ...playbook().allow, [a.key]: !p.allow[a.key] } })} style={{ flexDirection: "row", gap: 12, alignItems: "center", padding: "s4 s5", hover: { backgroundColor: "hover" } }}>
							<ui.box style={{ flex: 1, minWidth: 0, gap: 2 }}>
								<ui.text style={{ fontWeight: 500 }}>{a.title}</ui.text>
								<ui.text style={{ ...faint, whiteSpace: "normal" }}>{a.sub}</ui.text>
							</ui.box>
							<ui.toggle checked={p.allow[a.key]} onChange={(v) => void change({ allow: { ...playbook().allow, [a.key]: v } })} />
						</ui.pressable>
					)),
					objRow({ key: "post", icon: "lock", title: "Post", sub: "Never: you post every draft yourself", label: "Post" }),
				])}
			</ui.box>
			<ui.box style={{ gap: 8 }}>
				{sectionHead("Time zone")}
				{zonePicker()}
				<ui.text style={{ ...faint, whiteSpace: "normal" }}>{`It's ${clock(Date.now())} in ${zoneCity()}. Every time here, and sweeps' hours, are in this zone.`}</ui.text>
			</ui.box>
			<ui.box style={{ gap: 8 }}>
				{sectionHead("Sweeps run at")}
				<ui.box style={{ flexDirection: "row", gap: 6, flexWrap: "wrap" }}>
					{HOURS.map((h) => {
						const on = p.sweepAt.includes(h);
						return (
							<ui.pressable key={h} label={hourText(h)} role="checkbox" checked={on} onClick={() => void change({ sweepAt: on ? p.sweepAt.filter((x) => x !== h) : [...p.sweepAt, h].sort((a, b) => a - b) })} style={{ height: 28, padding: "0 10", borderRadius: "button", justifyContent: "center", backgroundColor: on ? "accentSoft" : "color-mix(in srgb, text 5%, transparent)", hover: { backgroundColor: on ? "accentSoft" : "hover" } }}>
								<ui.text style={{ fontSize: "small", fontWeight: on ? 600 : 400, color: on ? "accent" : "text2" }}>{hourText(h)}</ui.text>
							</ui.pressable>
						);
					})}
				</ui.box>
				<ui.text style={{ ...faint, whiteSpace: "normal" }}>{`Each sweep is about ${3 * Math.max(1, data.accounts.length) + data.watches.reduce((n, w) => n + w.queries.length, 0)} searches of Grok's, on your plan. Its limits aren't published: start with two a day.`}</ui.text>
			</ui.box>
		</ui.box>
	);
}

const find = ui.store<{ zone: string }>({ zone: "" }, { window: true });

/** Chooses the user's time zone: their window's, or one found by its city. */
export function zonePicker(): Child {
	const pick = (timeZone: string) => {
		find.zone = "";
		void change({ timeZone });
	};
	return (
		<ui.menu label={mine.picked || !zoneKnown() ? zoneCity() : `Automatic: ${zoneCity()}`} icon="clock" kind="secondary" size={phone.on ? "md" : "sm"} search="Search cities" onChange={(q) => void (find.zone = q)} style={{ alignSelf: "flex-start" }}>
			{find.zone.trim() ? null : <ui.item key="auto" label="Automatic" checked={!mine.picked} onClick={() => pick("")} />}
			{(find.zone.trim() ? zonesLike(find.zone) : COMMON).map((z) => <ui.item key={z} label={zoneCity(z)} detail={z} checked={mine.picked === z} onClick={() => pick(z)} />)}
		</ui.menu>
	);
}

/** What to say by a time while the zone is only this computer's UTC, with the way to put it right; null once it's known. */
export function zoneNote(): Child {
	if (zoneKnown()) return null;
	return (
		<ui.box style={{ flexDirection: "row", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
			<ui.text style={faint}>Times are in UTC. Choose yours:</ui.text>
			{zonePicker()}
		</ui.box>
	);
}
