// A Bud's own thread, drawn as the Bud's (ui.look): who it is, and the
// parts of it Buds draws in Swarm's place: its header, its face moving
// with what it's doing; its work, one calm line; its crew after its
// answers and across its thread; what Buds told it, a line of Buds'; its
// composer's chip; and its panel beside it. Its open questions are docked
// over its composer (ui.ask), and answered, a line where they were asked.
import { ui, type Child, type IconName, type LookNote, type LookReport, type LookSpan, type LookStep, type LookWork, type Remove, type ColorValue, type Style } from "swarm";
import { lookKey, portraitPng } from "../portrait";
import { avatar } from "../avatar";
import { answer, inbox, type Item } from "../bot/inbox";
import { bots, profileOf, type Bot } from "../bot/store";
import { crewAtWork, crewOpen, Face, moodOf, needsOf, projectName, run, wakeWords, type Mood } from "./parts";
import { crew } from "../bot/crew";
import { STATE, STATE_NAMES, stateOf } from "../bot/doing";
import { nextWake } from "../bot/schedules";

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

/** What a Bud's doing, as its thread's header says it, and its dot's tone. */
export function lookStatus(b: Bot, mood: Mood = moodOf(b)): { text: string; tone: "accent" | "amber" | "muted" | "red" | "green" } {
	// In its state's words, as its face shows it (doing.ts).
	const state = stateOf(b);
	const open = crewOpen(b).length;
	const left = crewAtWork(b).length;
	const crewLeft = open > 1 && left ? ` · ${left} of ${open} left` : "";
	switch (state) {
		case STATE.waiting: {
			const n = needsOf(b);
			return { text: n.questions.length ? "Needs you · a question" : "Needs you", tone: "amber" };
		}
		case STATE.error:
			return { text: mood === "gone" ? "Its thread is gone" : "Stopped on an error", tone: "red" };
		case STATE.done:
			return { text: "Done" + crewLeft, tone: "green" };
		case STATE.relieved:
			return { text: "Done, after a snag" + crewLeft, tone: "green" };
		case STATE.excited:
			return { text: "Its crew's work merged" + crewLeft, tone: "green" };
		case STATE.confused:
			return { text: "Hit a snag", tone: "amber" };
		case STATE.surprised:
			return { text: "Someone wrote to it", tone: "accent" };
		case STATE.curious:
			return { text: "Watching its crew" + crewLeft, tone: "accent" };
		case STATE.idle:
		case STATE.sleeping: {
			const wake = nextWake(b.id);
			return { text: STATE_NAMES[state]! + (wake ? " · " + wakeWords(wake).toLowerCase() : ""), tone: "muted" };
		}
	}
	return { text: STATE_NAMES[state]! + crewLeft, tone: "accent" };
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
			turn: () => null,
			report: (c) => withBud(id, (b) => crewNote(b, c.data)),
			note: (c) => note(c.data),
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

/** What's open of a Bud's thread, in this window: its work's steps and the lines it opens, by their keys. */
const opened = ui.store({ keys: [] as string[] }, { window: true });
const isOpen = (key: string) => opened.keys.includes(key);
const toggle = (key: string) => {
	opened.keys = isOpen(key) ? opened.keys.filter((k) => k !== key) : [...opened.keys.slice(-63), key];
};

const TONE_COLOR = { accent: "accent", amber: "amber", red: "red", green: "green", muted: "text3" } as const;

/** Its header's title: its face, moving, its name and what it's about, and what it's doing; a phone's bar, its face with what it's doing as a dot on its corner, its name, and what it's doing under it. */
function header(b: Bot, phone: boolean): Child {
	const p = profileOf(b);
	const s = lookStatus(b);
	const face = (size: number) => (p ? <Face p={p} size={size} state={stateOf(b)} /> : <ui.box style={{ width: size, height: size, flexShrink: 0 }} />);
	if (phone) {
		return (
			<ui.row align="center" gap="s4" style={{ minWidth: 0 }}>
				<ui.box style={{ width: 40, height: 40, flexShrink: 0, position: "relative" }}>
					{face(40)}
					<ui.box
						style={{
							position: "absolute",
							right: -1,
							bottom: -1,
							width: 13,
							height: 13,
							borderRadius: "full",
							backgroundColor: TONE_COLOR[s.tone],
							borderWidth: 2.5,
							borderColor: "bg",
						}}
					/>
				</ui.box>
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
	// Stopped on an error, Swarm's header says so itself.
	const pill = stateOf(b) !== STATE.error && s.text;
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
				// Its mark as its header and the sidebar draw it, which a new
				// look shows at once: not a picture of its own, decoded anew.
				avatar(p, 20, 0, false)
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

const ICONS: { [k in LookStep["kind"]]: IconName } = {
	read: "file-text",
	edit: "pencil",
	search: "search",
	run: "terminal",
	fetch: "globe",
	plan: "list",
	ask: "help",
	other: "sparkle",
	think: "thought",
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

/** Swarm telling it what its crew did, as a line across its thread: "Crew finished 2 of 3 · 9:52", or who failed or needs it; pressed, each of them, which opens its thread. */
function crewNote(b: Bot, r: LookReport): Child {
	const key = "report/" + b.thread + "/" + (r.time ?? 0);
	const open = isOpen(key);
	const odd = r.children.filter((n) => n.what !== "finished").map((n) => n.title + " " + n.what);
	let say = odd.join(", ");
	if (!odd.length) {
		const all = crew.get(b.id) ?? [];
		const done = all.filter((m) => m.status !== "running" && m.status !== "starting").length;
		say = "Crew finished" + (all.length > 1 ? ` ${Math.min(done, all.length)} of ${all.length}` : "");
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
 * away; answered (there, on the Team page, in the Inbox, or by what the
 * user wrote), a line where it was asked, saying what they chose.
 */
export function syncCards() {
	const want = new Map<string, { item: Item; b: Bot }>();
	const open = new Map<string, { item: Item; b: Bot }>();
	for (const item of inbox.items) {
		const b = item.kind === "question" ? bots.get(item.bud) : undefined;
		if (!b?.thread) continue;
		// Answered: placed where it was asked, or at the thread's end.
		if (item.answer) want.set(item.id, { item, b });
		else open.set(item.id, { item, b });
	}
	for (const [id, a] of asking) {
		const o = open.get(id);
		if (!o || o.b.thread !== a.thread) {
			asking.delete(id);
			a.close();
		}
	}
	// Oldest first, as Swarm docks them: the one shown is the one the composer answers (settle).
	for (const [id, { item, b }] of [...open].reverse()) {
		if (asking.has(id)) continue;
		const q = ui.ask<string>(b.thread, {
			id: "q-" + id,
			title: `${b.name} asks`,
			icon: "help",
			// Folded, what it asks.
			summary: item.title,
			render: ({ args, answer: pick }) => {
				const now = inbox.items.find((i) => i.id === id);
				return now && !now.answer ? questionCard(now, args?.compact === "1", (o) => pick?.(o)) : null;
			},
		});
		asking.set(id, { thread: b.thread, close: q.close });
		void q.then((o) => {
			if (asking.get(id)?.close !== q.close) return;
			asking.delete(id);
			if (typeof o === "string") void run(() => answer(id, o));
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
				return now ? questionCard(now, args?.compact === "1") : null;
			},
		});
		cards.set(id, { thread: b.thread, after: item.after ?? 0, said, ...h });
	}
}

/** A question in its Bud's thread: what it asks, why, and its answers to tap (pick, the dock's answer, else answered here); answered, the one the user chose. */
function questionCard(q: Item, compact: boolean, pick?: (o: string) => void): Child {
	const choose = (o: string) => (pick ? pick(o) : run(() => answer(q.id, o)));
	const opts = q.options ?? [];
	if (q.answer) {
		return (
			<ui.row
				align="center"
				gap="s3"
				style={{ borderRadius: compact ? 14 : 12, backgroundColor: "hover", padding: compact ? "12 14" : "10 14", minWidth: 0 }}
			>
				<ui.icon icon="check" size="sm" style={{ color: "green", flexShrink: 0 }} />
				<ui.text size={compact ? "md" : "small"} tone="muted" style={{ flexGrow: 1, flexShrink: 1, minWidth: 0 }} maxLines={2}>
					{q.title}
				</ui.text>
				{/* Whole while the question wraps to make room, then cut with "…" past most of the row, which leaves the question room. */}
				<ui.text size={compact ? "md" : "small"} weight={500} maxLines={1} style={{ flexShrink: 0.02, minWidth: 0, maxWidth: "60%" }}>
					{q.answer}
				</ui.text>
			</ui.row>
		);
	}
	// Docked (pick), the dock is its card: no card of its own inside it.
	const frame: Style = pick
		? { padding: compact ? "2 4 4" : "0 2 2", gap: compact ? 8 : 6 }
		: { borderRadius: compact ? 18 : 12, backgroundColor: "hover", padding: compact ? 16 : "14 16", gap: compact ? 8 : 6 };
	return (
		<ui.column style={frame}>
			<ui.text weight={600} style={{ fontSize: compact ? 17 : 14, lineHeight: compact ? 1.35 : 1.4 }}>
				{q.title}
			</ui.text>
			{q.detail ? (
				<ui.text size={compact ? "md" : "small"} tone="muted" style={{ lineHeight: 1.5 }}>
					{q.detail}
				</ui.text>
			) : null}
			{opts.length ? (
				compact ? (
					// Two a row, as the design's, where they fit; one a row where one's long.
					<ui.box
						style={{ display: "grid", gridTemplateColumns: opts.some((o) => o.length > 14) ? "1fr" : "1fr 1fr", gap: 8, marginTop: 6 }}
					>
						{opts.map((o) => (
							<ui.button key={o} kind="secondary" style={{ width: "100%" }} onClick={() => choose(o)}>
								{o}
							</ui.button>
						))}
					</ui.box>
				) : (
					<ui.row gap="s2" wrap style={{ marginTop: 6 }}>
						{opts.map((o) => (
							<ui.button key={o} kind="secondary" size="sm" onClick={() => choose(o)}>
								{o}
							</ui.button>
						))}
					</ui.row>
				)
			) : null}
			{/* Docked, the composer below answers it too, as an agent's question's does; elsewhere it isn't below. */}
			{pick ? (
				<ui.text size="small" tone="muted" style={{ marginTop: opts.length ? 2 : 0 }}>
					{opts.length ? "Or type your own answer below" : "Type your answer below"}
				</ui.text>
			) : !opts.length ? (
				<ui.text size="small" tone="muted">
					Answer it in the composer.
				</ui.text>
			) : null}
		</ui.column>
	);
}
