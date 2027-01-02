// A Bud's own thread, drawn as the Bud's (ui.look): who it is, and the
// parts of it Buds draws in Swarm's place: its header, its face moving
// with what it's doing; its work, one calm line; its crew after its
// answers and across its thread; what Buds told it, a line of Buds'; its
// composer's chip; and its panel beside it. Its open questions are docked
// over its composer (ui.ask), and answered, a line where they were asked.
import { ui, type Child, type IconName, type LookNote, type LookReport, type LookSpan, type LookStep, type LookWork, type Remove, type ColorValue } from "swarm";
import { lookKey, portraitPng } from "../portrait";
import { answer, askId, inbox, saidWith, skip, type Item } from "../bot/inbox";
import { bots, profileOf, type Bot } from "../bot/store";
import { nextWake } from "../bot/schedules";
import { isOpening } from "../bot/context";
import { openSection } from "./bud";
import { Face, lookStatus, projectName, TONE_COLOR, wakeWords } from "./parts";
import { answerOf, labelOf } from "./question";
import { crew, own, resumesAt, resumeTime } from "../bot/crew";
import { STATE, stateOf } from "../bot/doing";

/** Its face, drawn once by look: bytes the window keeps by reference, not again with every change. */
const faces = new Map<string, { key: string; png?: Uint8Array; drawing?: boolean }>();

function faceOf(b: Bot, then: () => void): Uint8Array | undefined {
	const p = profileOf(b);
	if (!p) return undefined;
	const key = lookKey(p);
	const f = faces.get(b.id);
	if (f && f.key === key) return f.png;
	const next = { key, png: f?.png, drawing: true };
	faces.set(b.id, next);
	void portraitPng(p, 128)
		.then((png) => {
			if (faces.get(b.id) === next) {
				next.png = png;
				next.drawing = false;
				then();
			}
		})
		.catch(() => (next.drawing = false));
	return next.png;
}

/** What a Bud is about, after its name: its role, and where. */
export function lookAbout(b: Bot): string {
	const where = projectName(b.project);
	const role = b.role.trim();
	return role && where ? `${role} in ${where}` : role || (where ? `In ${where}` : "");
}

const drawn = new Set<string>();

/** Each Bud's thread drawn as the Bud's; a thread no Bud's any more, as any. */
export function syncLooks(again: () => void) {
	const now = new Set<string>();
	for (const b of bots.values()) {
		if (!b.thread) continue;
		now.add(b.thread);
		const color = profileOf(b)?.color;
		const id = b.id;
		ui.look(b.thread, {
			name: b.name,
			mark: faceOf(b, again),
			initial: b.name.slice(0, 1),
			// Its character's colour, for its mark where its picture isn't drawn yet.
			tint: typeof color === "string" && /^#[0-9a-f]{6}$/i.test(color) ? color : undefined,
			panel: "bud",
			panelIcon: "users",
			header: (c) => withBud(id, (b) => header(b, c.args.compact === "1")),
			work: (c) => work(c.data, c.args.compact === "1"),
			after: (c) => withBud(id, (b) => crewChip(b, c.data, c.args.compact === "1")),
			turn: (c) => withBud(id, (b) => ended(b, c.data.reason)),
			report: (c) => withBud(id, (b) => crewNote(b, c.data)),
			note: (c) => said(id, c.data, c.args.compact === "1") ?? opening(id, c.data, c.args.compact === "1") ?? note(c.data),
			composer: () => withBud(id, (b) => chip(b)),
		});
	}
	for (const t of drawn) if (!now.has(t)) ui.look(t, null);
	drawn.clear();
	for (const t of now) drawn.add(t);
}

/** What a Bud's part draws, as the Bud is now; nothing once it's gone. */
const withBud = (id: string, draw: (b: Bot) => Child): Child => {
	const b = bots.get(id);
	return b ? draw(b) : null;
};

/** A turn's end, where it says something its chat doesn't: a usage limit it stopped at, and when it carries on. */
function ended(b: Bot, reason?: string): Child {
	if (reason !== "usage_limit") return null;
	const o = own.get(b.id);
	return (
		<ui.row align="center" gap="s2">
			<ui.icon icon="hourglass" size="sm" tone="muted" />
			<ui.text size="small" tone="muted">
				{"Stopped at a usage limit" + (o && resumesAt(o) ? `. It carries on by itself ${resumeTime(o)}.` : ".")}
			</ui.text>
		</ui.row>
	);
}

/** What's open of a Bud's thread, in this window: its work's steps and the lines it opens, by their keys. */
const opened = ui.store({ keys: [] as string[] }, { window: true });
const isOpen = (key: string) => opened.keys.includes(key);
const toggle = (key: string) => {
	opened.keys = isOpen(key) ? opened.keys.filter((k) => k !== key) : [...opened.keys.slice(-63), key];
};

/** Its header's title: its face, moving, its name and what it's about, and what it's doing; a phone's bar, its face with what it's doing as a dot on its corner, its name, and what it's doing under it. */
function header(b: Bot, phone: boolean): Child {
	const p = profileOf(b);
	const s = lookStatus(b);
	const face = (size: number, ring?: "bg") =>
		p ? <Face p={p} b={b} size={size} ring={ring} /> : <ui.box style={{ width: size, height: size, flexShrink: 0 }} />;
	if (phone) {
		return (
			<ui.row align="center" gap="s4" style={{ minWidth: 0 }}>
				{face(40, "bg")}
				<ui.column style={{ gap: 1, flexShrink: 1, minWidth: 0 }}>
					<ui.text size="title" weight={600} maxLines={1}>
						{b.name}
					</ui.text>
					<ui.text size="small" tone="muted" maxLines={1}>
						{s.text}
					</ui.text>
				</ui.column>
			</ui.row>
		);
	}
	const about = lookAbout(b);
	// Stopped on an error, or until a limit is over, Swarm's header says so itself.
	const pill = stateOf(b) !== STATE.error && !resumesAt(own.get(b.id)) && s.text;
	return (
		<ui.row align="center" gap="s2" style={{ width: "100%", minWidth: 0, height: 24 }}>
			{face(22)}
			{/* Its name whole while what it's about has room, then cut with "…". */}
			<ui.text size="prose" weight={600} maxLines={1} style={{ flexShrink: 0.02, minWidth: 0 }}>
				{b.name}
			</ui.text>
			{about ? (
				<ui.text size="prose" tone="muted" maxLines={1} style={{ flexShrink: 1, minWidth: 0 }}>
					{"· " + about}
				</ui.text>
			) : null}
			{pill ? (
				<ui.row
					align="center"
					gap="s2"
					style={{ height: 20, paddingLeft: 4, paddingRight: 6, borderRadius: "full", backgroundColor: "field", flexShrink: 0 }}
				>
					<ui.box style={{ width: 7, height: 7, borderRadius: "full", backgroundColor: TONE_COLOR[s.tone], flexShrink: 0 }} />
					<ui.text size="caption" weight={500} style={{ whiteSpace: "nowrap", color: "text" }}>
						{s.text}
					</ui.text>
				</ui.row>
			) : null}
		</ui.row>
	);
}

/** Its composer's chip: its picture and name, which show its panel. */
function chip(b: Bot): Child {
	const p = profileOf(b);
	const color = p?.color;
	const tint = (typeof color === "string" && /^#[0-9a-f]{6}$/i.test(color) ? color : "accent") as ColorValue;
	return (
		<ui.pressable
			href="swarm://panel/buds/bud"
			label={`Show ${b.name}'s panel`}
			style={{
				height: 28,
				gap: 4,
				paddingLeft: 2,
				paddingRight: 6,
				alignItems: "center",
				borderRadius: "button",
				backgroundColor: "field",
				// It gives way last in a narrow composer, after the model and access (SWARM-487): its name cut with "…".
				flexShrink: 1,
				minWidth: 0,
				hover: { backgroundColor: "hover" },
			}}
		>
			{p ? (
				// Its face as its header and the sidebar draw it, in what it's
				// doing (SWARM-507), which a new look shows at once: not a
				// picture of its own, decoded anew.
				<Face p={p} b={b} size={20} still />
			) : (
				// Its initial on its colour, as Swarm's marks have it, for a Bud with no character.
				<ui.box style={{ width: 20, height: 20, flexShrink: 0, borderRadius: 3, backgroundColor: tint, alignItems: "center", justifyContent: "center" }}>
					<ui.text weight={700} style={{ fontSize: 13, color: "#ffffff", whiteSpace: "nowrap" }}>
						{b.name.slice(0, 1)}
					</ui.text>
				</ui.box>
			)}
			<ui.text size="small" weight={500} maxLines={1} style={{ minWidth: 0 }}>
				{b.name}
			</ui.text>
		</ui.pressable>
	);
}

// Its work, told in its name, as Capy's Captains tell theirs.

/** A step of its work as it tells it: what it did (verb), to what (obj, code where mono), how much (detail; add and del for an edit's lines); a thought is its words alone. */
interface Story {
	id: number;
	icon: IconName;
	verb: string;
	obj: string;
	detail: string;
	add: number;
	del: number;
	mono: boolean;
	running: boolean;
	failed: boolean;
	side: boolean;
	thought: string;
}

/** The words a step's label starts with, which it says apart from what they act on. */
const VERBS = ["Reading", "Read", "Editing", "Edited", "Writing", "Wrote", "Creating", "Created", "Deleting", "Deleted", "Moving", "Moved",
	"Running", "Ran", "Searching for", "Searched for", "Searching", "Searched", "Fetching", "Fetched", "Failed:", "Denied by"];

const ICONS: { [k in LookStep["kind"] | "agent"]: IconName } = {
	read: "file-text",
	edit: "pencil",
	search: "search",
	run: "terminal",
	fetch: "globe",
	plan: "list",
	ask: "help",
	other: "sparkle",
	think: "thought",
	agent: "users",
};

function story(s: LookStep): Story {
	const st: Story = { id: s.id, icon: s.icon ?? ICONS[s.kind], verb: "", obj: s.label ?? "", detail: "", add: s.add ?? 0, del: s.del ?? 0, mono: false,
		running: !!s.running, failed: !!s.failed, side: !!s.side, thought: "" };
	if (s.kind === "think") {
		st.thought = (s.text ?? "").split(/\s+/).filter(Boolean).join(" ") || st.obj;
		return st;
	}
	for (const v of VERBS) {
		const label = s.label ?? "";
		if (label.startsWith(v) && (label.length === v.length || label[v.length] === " ")) {
			st.verb = v;
			st.obj = label.slice(v.length).trim();
			break;
		}
	}
	if (s.kind === "read" || s.kind === "edit") {
		const files = s.files ?? [];
		if (files.length > 1) st.obj = [...files.slice(0, 2), ...(files.length > 2 ? ["+" + (files.length - 2)] : [])].join(", ");
		st.mono = st.verb !== "";
	} else if (s.kind === "run") st.mono = !!s.code;
	if ((s.kind === "search" || s.kind === "fetch") && (s.count ?? 0) > 1) st.detail = `${s.count} times`;
	return st;
}

/** Its line's button: it opens and folds its steps, as its key keeps. */
function line(key: string, label: string, open: boolean, kids: Child[]): Child {
	return (
		<ui.pressable
			role="disclosure"
			checked={open}
			label={label}
			onClick={() => toggle(key)}
			style={{
				minHeight: 26,
				gap: 6,
				alignItems: "center",
				alignSelf: "flex-start",
				paddingLeft: 4,
				paddingRight: 6,
				marginLeft: -4,
				borderRadius: "button",
				minWidth: 0,
				maxWidth: "100%",
				hover: { backgroundColor: "hover" },
			}}
		>
			{kids}
		</ui.pressable>
	);
}

const chevron = (open: boolean) => <ui.icon icon={open ? "up" : "chevron-down"} style={{ width: 12, height: 12, color: "text3", flexShrink: 0 }} />;

/** A run of its work: while it works, one calm line that changes in place, the step it's on swept by light; once done, a line of how long it worked and what it did, failures counted. Either opens on its steps, its thoughts among them, which show only then. */
function work(w: LookWork, phone: boolean): Child {
	const steps = w.steps.map(story);
	const open = isOpen(w.key);
	const size = phone ? "body" : "small";
	if (w.live) {
		let verb = "Thinking", obj = "", mono = false, done = 0;
		for (const s of steps) if (!s.thought && !s.running) done++;
		for (let i = steps.length - 1; i >= 0; i--) {
			const s = steps[i]!;
			if (s.running && !s.thought) {
				// A label with no verb Buds knows is all what it acts on: it
				// gives way with "…", never past the line's end.
				verb = s.verb;
				obj = s.obj;
				mono = s.mono;
				break;
			}
		}
		return (
			<ui.column style={{ minWidth: 0 }}>
				{line(w.key, (verb + " " + obj).trim(), open, [
					<ui.spinner key="spin" tone="accent" />,
					verb ? (
						<ui.text key="verb" size={size} weight={500} style={{ whiteSpace: "nowrap", flexShrink: 0 }}>
							{verb}
						</ui.text>
					) : null,
					obj && !verb ? (
						<ui.text key="label" size={size} weight={500} maxLines={1} style={{ flexShrink: 1, minWidth: 0, animation: { name: "shimmer" } }}>
							{obj}
						</ui.text>
					) : null,
					obj && verb ? (
						<ui.text key="obj" size={mono ? "caption" : size} mono={mono} maxLines={1} style={{ color: "text2", flexShrink: 1, minWidth: 0, animation: { name: "shimmer" } }}>
							{obj}
						</ui.text>
					) : null,
					done > 0 ? (
						<ui.text key="done" size="small" style={{ color: "text3", whiteSpace: "nowrap", flexShrink: 0 }}>
							{`· ${done} ${done === 1 ? "step" : "steps"}`}
						</ui.text>
					) : null,
					<ui.box key="chev">{chevron(open)}</ui.box>,
				])}
				{open ? storySteps(steps, true, phone) : null}
			</ui.column>
		);
	}
	let title = (w.title ?? "").replace("Thought for ", "Worked ");
	if (w.summary) title += " · " + w.summary.slice(0, 1).toLowerCase() + w.summary.slice(1);
	const failed = steps.filter((s) => s.failed).length;
	if (failed > 0) title += `, ${failed} failed`;
	return (
		<ui.column style={{ minWidth: 0 }}>
			{line(w.key, title, open, [
				<ui.box key="chev">{chevron(open)}</ui.box>,
				<ui.text key="title" size="small" maxLines={1} style={{ color: "text3", flexShrink: 1, minWidth: 0 }}>
					{title}
				</ui.text>,
			])}
			{open ? storySteps(steps, false, phone) : null}
		</ui.column>
	);
}

/** Its steps, down a hairline at their left: a step's icon, what it did and to what, and how much at the end; a thought, its words, quiet, in italics. */
function storySteps(steps: Story[], live: boolean, phone: boolean): Child {
	const size = phone ? "body" : "small";
	const small = phone ? "small" : "caption";
	const rowH = phone ? 34 : 26;
	return (
		<ui.column style={{ marginTop: 4, marginBottom: 2, paddingLeft: 8, minWidth: 0, borderWidth: "0 0 0 1.5", borderColor: "divider" }}>
			{steps.map((s) => {
				if (s.thought) {
					return (
						<ui.row key={"t" + s.id} gap="s3" style={{ alignItems: "flex-start", paddingTop: 4, paddingBottom: 6, minWidth: 0 }}>
							<ui.icon icon="thought" style={{ width: 13, height: 13, color: "text3", flexShrink: 0, marginTop: 3 }} />
							<ui.text size={size} maxLines={4} style={{ color: "text3", fontStyle: "italic", flexShrink: 1, minWidth: 0 }}>
								{s.thought}
							</ui.text>
						</ui.row>
					);
				}
				const going = s.running && live;
				return (
					<ui.row key={"s" + s.id} align="center" gap="s3" style={{ minHeight: rowH, minWidth: 0, opacity: s.side && !s.running ? 0.55 : 1 }}>
						{going ? <ui.spinner tone="accent" /> : <ui.icon icon={s.icon} style={{ width: 13, height: 13, color: s.failed ? "red" : "text3", flexShrink: 0 }} />}
						{s.verb ? (
							<ui.text size={size} weight={500} style={{ whiteSpace: "nowrap", flexShrink: 0, color: "text" }}>
								{s.verb}
							</ui.text>
						) : null}
						{s.obj ? (
							<ui.text
								size={s.mono ? small : size}
								mono={s.mono}
								maxLines={1}
								style={{ color: "text2", flexShrink: 1, minWidth: 0, ...(going ? { animation: { name: "shimmer" } } : {}) }}
							>
								{s.obj}
							</ui.text>
						) : null}
						<ui.box style={{ flexGrow: 1 }} />
						{s.add > 0 || s.del > 0 ? (
							<ui.row gap="s2" style={{ flexShrink: 0 }}>
								{s.add > 0 ? <ui.text size={small} style={{ color: "green" }}>{"+" + s.add}</ui.text> : null}
								{s.del > 0 ? <ui.text size={small} style={{ color: "red" }}>{"−" + s.del}</ui.text> : null}
							</ui.row>
						) : s.detail ? (
							<ui.text size={small} style={{ color: "text3", flexShrink: 0 }}>
								{s.detail}
							</ui.text>
						) : null}
					</ui.row>
				);
			})}
		</ui.column>
	);
}

// Its crew, after its answers and across its thread.

/** The crew an answer of its started, from its start until what follows it: those still on its crew. */
function startedIn(b: Bot, span: LookSpan): { title: string }[] {
	const from = span.from ?? 0, to = span.to ?? Infinity;
	return (crew.get(b.id) ?? []).filter((m) => {
		const at = Date.parse(m.created);
		return at >= from && at < to;
	}).sort((x, y) => x.created.localeCompare(y.created));
}

/** What follows an answer of its: the crew it started meanwhile, how many and their titles; pressed, its panel shows them. */
function crewChip(b: Bot, span: LookSpan, phone: boolean): Child {
	const started = startedIn(b, span);
	if (!started.length) return null;
	const what = `Started ${started.length} crew ${started.length === 1 ? "thread" : "threads"}`;
	const titles = started.map((m) => m.title).join(" · ");
	const size = phone ? "body" : "small";
	return (
		<ui.pressable
			href="swarm://panel/buds/bud"
			label={what + ": " + titles}
			style={{
				minHeight: phone ? 24 : 32,
				gap: 6,
				alignItems: "center",
				paddingLeft: 8,
				paddingRight: 8,
				borderRadius: "card",
				backgroundColor: "field",
				minWidth: 0,
				hover: { backgroundColor: "hover" },
				...(phone ? {} : { alignSelf: "flex-start" }),
			}}
		>
			<ui.icon icon="fork" style={{ width: 14, height: 14, color: "text2", flexShrink: 0 }} />
			<ui.text size={size} style={{ color: "text2", whiteSpace: "nowrap", flexShrink: 0 }}>
				{what}
			</ui.text>
			{phone ? (
				<>
					<ui.box style={{ flexGrow: 1 }} />
					<ui.icon icon="chevron-right" style={{ width: 14, height: 14, color: "text3", flexShrink: 0 }} />
				</>
			) : (
				<ui.text size={size} maxLines={1} style={{ color: "text3", flexShrink: 1, minWidth: 0 }}>
					{titles}
				</ui.text>
			)}
		</ui.pressable>
	);
}

/** A time as Swarm's lines say it: the clock today, the day and clock this week, else the date. */
function stamp(ms: number | undefined): string {
	if (!ms) return "";
	const t = new Date(ms), now = new Date();
	const h = t.getHours(), m = t.getMinutes();
	const clock = `${h % 12 || 12}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
	if (t.toDateString() === now.toDateString()) return clock;
	if (t.getTime() < now.getTime() && now.getTime() - t.getTime() < 6 * 86400000) return ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][t.getDay()] + " " + clock;
	return ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][t.getMonth()] + " " + t.getDate() + ", " + clock;
}

const childIcon = (what: string): IconName => (what === "finished" ? "check-circle" : what === "failed" || what === "hit a usage limit" ? "alert-circle" : "alert");

/** A historical report describes the crew that replied then, independent of the current roster. */
function crewNote(b: Bot, r: LookReport): Child {
	const key = "report/" + b.thread + "/" + (r.time ?? 0);
	const open = isOpen(key);
	const odd = r.children.filter((n) => n.what !== "finished").map((n) => n.title + " " + n.what);
	let say = odd.join(", ");
	if (!odd.length) {
		say = r.children.length === 1 ? "Crew reported back" : r.children.length + " crew threads reported back";
	}
	say += " · " + stamp(r.time);
	const hair = <ui.box style={{ height: 1, flexGrow: 1, backgroundColor: "divider" }} />;
	return (
		<ui.column gap="s2">
			<ui.pressable role="disclosure" checked={open} label={say} onClick={() => toggle(key)} style={{ height: 24, gap: 6, alignItems: "center", width: "100%" }}>
				{hair}
				<ui.text size="caption" maxLines={1} style={{ color: "text3", flexShrink: 1, minWidth: 0 }}>
					{say}
				</ui.text>
				{hair}
			</ui.pressable>
			{open ? (
				<ui.column gap="s1" style={{ alignSelf: "center" }}>
					{r.children.map((n) => (
						<ui.pressable
							key={n.thread}
							label={n.title + " " + n.what}
							onClick={() => ui.openThread(n.thread)}
							style={{ height: 24, gap: 6, alignItems: "center", paddingLeft: 6, paddingRight: 6, borderRadius: "button", hover: { backgroundColor: "hover" } }}
						>
							<ui.icon icon={childIcon(n.what)} style={{ width: 13, height: 13, color: "text3" }} />
							<ui.text size="small" weight={500}>
								{n.title}
							</ui.text>
							<ui.text size="small" style={{ color: "text3" }}>
								{n.what}
							</ui.text>
						</ui.pressable>
					))}
				</ui.column>
			) : null}
		</ui.column>
	);
}

/** A message Buds sent for the user, as theirs: the question they answered on its card and what they chose; or what they wrote in the Inbox. undefined for Buds' own. */
function said(id: string, n: LookNote, compact: boolean): Child | undefined {
	const b = bots.get(id);
	const item = b && n.plugin === "buds" ? saidWith(b, n.id) : undefined;
	if (!item) return undefined;
	if (item.kind === "question") return answeredCard(item, compact);
	return (
		<ui.column style={{ alignSelf: "stretch", alignItems: "flex-end", gap: 4 }}>
			<ui.box style={{ maxWidth: "80%", padding: "9 13", borderRadius: "panel", backgroundColor: "accentSoft" }}>
				<ui.text selectable style={{ lineHeight: 1.5 }}>
					{n.text}
				</ui.text>
			</ui.box>
			<ui.text size="caption" tone="muted">
				From the Inbox
			</ui.text>
		</ui.column>
	);
}

/** Where its thread begins, who it is: its face, its name, what it's about, and its settings, in the place of the brief Buds sent it, which opens under it. undefined for any other message. */
function opening(id: string, n: LookNote, compact: boolean): Child | undefined {
	const b = bots.get(id);
	const p = b && profileOf(b);
	if (!b || !p || n.plugin !== "buds" || !isOpening(n.text)) return undefined;
	const key = "note/" + n.id;
	const open = isOpen(key);
	const wake = nextWake(b.id);
	const count = (crew.get(b.id) ?? []).filter((m) => !m.archived).length;
	const facts: [IconName, string][] = [["folder", projectName(b.project) || "No project"]];
	if (count) facts.push(["users", `${count} crew ${count === 1 ? "thread" : "threads"}`]);
	if (wake) facts.push(["calendar", wakeWords(wake)]);
	return (
		<ui.column style={{ alignItems: "center", gap: 4, width: "100%", padding: "12 0 16" }}>
			<Face p={p} b={b} size={88} />
			<ui.text size="display" weight={600}>
				{b.name}
			</ui.text>
			{b.role ? <ui.text tone="muted">{b.role}</ui.text> : null}
			<ui.row align="center" wrap style={{ gap: 14, justifyContent: "center", padding: "4 0 8" }}>
				{facts.map(([icon, text]) => (
					<ui.row key={icon} align="center" style={{ gap: 5 }}>
						<ui.icon icon={icon} size="sm" tone="faint" />
						<ui.text size="small" tone="muted">
							{text}
						</ui.text>
					</ui.row>
				))}
			</ui.row>
			<ui.row align="center" gap="s2">
				<ui.button kind="secondary" size="sm" icon="settings" onClick={() => openSection(b, "Settings", compact)}>
					Settings
				</ui.button>
				<ui.button kind="ghost" size="sm" onClick={() => toggle(key)}>
					{open ? "Hide brief" : "Show brief"}
				</ui.button>
			</ui.row>
			{open ? (
				<ui.text size="small" tone="muted" selectable style={{ lineHeight: 1.5, paddingTop: 8, alignSelf: "stretch" }}>
					{n.text}
				</ui.text>
			) : null}
		</ui.column>
	);
}

/** A message a plugin sent its thread (its brief, a wake, a word from outside): the plugin's to its own agent, not the user's, so a line saying whose, opened to read it. */
function note(n: LookNote): Child {
	const key = "note/" + n.id;
	const open = isOpen(key);
	const first = (n.text.trim().split("\n")[0] ?? "").trim().replace(/:$/, "");
	return (
		<ui.column gap="s2" style={{ minWidth: 0 }}>
			<ui.pressable
				role="disclosure"
				checked={open}
				label={`From ${n.name}: ${first}`}
				onClick={() => toggle(key)}
				style={{
					minHeight: 26,
					gap: 4,
					alignItems: "center",
					alignSelf: "flex-start",
					paddingLeft: 4,
					paddingRight: 6,
					marginLeft: -4,
					borderRadius: "button",
					minWidth: 0,
					maxWidth: "100%",
					hover: { backgroundColor: "hover" },
				}}
			>
				<ui.icon icon="puzzle" style={{ width: 12, height: 12, color: "text3", flexShrink: 0 }} />
				<ui.text size="small" style={{ color: "text2", whiteSpace: "nowrap", flexShrink: 0 }}>
					{"From " + n.name}
				</ui.text>
				<ui.text size="small" maxLines={1} style={{ color: "text3", minWidth: 0, flexShrink: 1 }}>
					{"· " + first}
				</ui.text>
				<ui.icon icon={open ? "up" : "down"} style={{ width: 11, height: 11, color: "text3", flexShrink: 0 }} />
			</ui.pressable>
			{open ? (
				<ui.text size="small" selectable style={{ lineHeight: 1.5, color: "text2", paddingTop: 4, paddingLeft: 16 }}>
					{n.text}
				</ui.text>
			) : null}
		</ui.column>
	);
}

// Its questions, in its thread.

const cards = new Map<string, { thread: string; after: number; said: string; update(): void; remove: Remove }>();
const asking = new Map<string, { thread: string; close(): void }>();

/**
 * Each question a Bud asked, in its thread: open, docked over its composer
 * as Swarm's own agents' questions are (ui.ask), where it can't scroll
 * away. Answered on a card, it shows in place of the message that took the
 * answer (said); by what the user wrote, a line where it was asked, their
 * own message saying the rest.
 */
export function syncCards() {
	const want = new Map<string, { item: Item; b: Bot }>();
	const open = new Map<string, { item: Item; b: Bot }>();
	for (const item of inbox.items) {
		const b = item.kind === "question" ? bots.get(item.bud) : undefined;
		if (!b?.thread) continue;
		// Answered: placed where it was asked, or at the thread's end.
		if (item.answer && !item.sent) want.set(item.id, { item, b });
		else if (item.answer) continue;
		else open.set(item.id, { item, b });
	}
	for (const [id, a] of asking) {
		const o = open.get(id);
		if (!o || o.b.thread !== a.thread) {
			asking.delete(id);
			a.close();
		}
	}
	// Oldest first, as Swarm docks them; what's typed in the composer answers them all (replying).
	for (const [id, { item, b }] of [...open].reverse()) {
		if (asking.has(id)) continue;
		const text = item.detail ? `${item.title}\n\n${item.detail}` : item.title;
		const labels = new Map((item.options ?? []).map((o) => [labelOf(item, o), o]));
		const q = ui.ask(b.thread, {
			id: askId(id),
			title: b.name,
			questions: [
				{ question: text, options: [...labels].map(([label, o]) => ({ label, description: item.about?.[o] })), multiSelect: item.multiple },
			],
		});
		asking.set(id, { thread: b.thread, close: q.close });
		void q.then((r) => {
			// Closed: answered elsewhere, or its thread is another now.
			if (!r || asking.get(id)?.close !== q.close) return;
			asking.delete(id);
			const got = r.answers[text];
			const a = got?.length ? answerOf(got.map((x) => labels.get(x) ?? x), r.notes[text] ?? "") : undefined;
			// It never went: asked again.
			(a ? answer(id, a.text, a.shown, r.images) : skip(id)).catch((e: unknown) => {
				ui.toast(e instanceof Error ? e.message : String(e));
				syncCards();
			});
		});
	}
	for (const [id, c] of cards) {
		const w = want.get(id);
		if (!w || w.b.thread !== c.thread || (w.item.after ?? 0) !== c.after) {
			c.remove();
			cards.delete(id);
		}
	}
	for (const [id, { item, b }] of want) {
		const had = cards.get(id);
		const said = JSON.stringify(item);
		if (had) {
			// Drawn again only as what it shows changes.
			if (had.said !== said) {
				had.said = said;
				had.update();
			}
			continue;
		}
		const h = ui.timelineCard(b.thread, {
			id: "q-" + id,
			after: item.after || undefined,
			render: ({ args }) => {
				const now = inbox.items.find((i) => i.id === id);
				return now?.answer ? answeredCard(now, args?.compact === "1") : null;
			},
		});
		cards.set(id, { thread: b.thread, after: item.after ?? 0, said, ...h });
	}
}

/** A question answered, in its Bud's thread, as an agent's answered question shows in any thread: what it asked, and what the user chose in a chip, both whole. */
function answeredCard(q: Item, compact: boolean): Child {
	const size = compact ? "md" : "small";
	const skipped = q.answer === "Skipped";
	// Answered by a message of theirs, that says it.
	const chose = q.typed ? "" : q.answer;
	return (
		<ui.row align="center" wrap style={{ minWidth: 0, columnGap: 8, rowGap: 6 }}>
			<ui.text size={size} tone="muted" selectable style={{ lineHeight: 1.45, minWidth: 0, flexShrink: 1 }}>
				{q.title}
			</ui.text>
			<ui.row
				align="start"
				style={{ gap: 5, minWidth: 0, flexShrink: 1, padding: compact ? "4 9" : "3 7", borderRadius: 7, border: "1px solid border" }}
			>
				<ui.box style={{ height: compact ? 22 : 19, justifyContent: "center", flexShrink: 0 }}>
					<ui.icon icon={skipped ? "x" : "check"} style={{ width: 12, height: 12, color: "text2" }} />
				</ui.box>
				<ui.text size={size} weight={skipped ? 400 : 500} selectable style={{ lineHeight: 1.45, minWidth: 0, flexShrink: 1, color: skipped ? "text2" : "text" }}>
					{chose || "Answered below"}
				</ui.text>
			</ui.row>
		</ui.row>
	);
}
