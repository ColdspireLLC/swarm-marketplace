// The studio: how a Bud looks, as a dialog over the page it was opened
// from. Its character beside what's chosen, moving in the mood previewed;
// its character, colours, face and extras in tabs. Opened for a Bud of the
// team (Save writes its profile) or on a look not saved anywhere yet, New
// Bud's (Use this look hands it back).
import { fitField, withAppearance, lookCode, parseLook } from "./validation";
import catalog from "./collections.txt";
import { STATE_NAMES } from "./bot/doing";
import { ui, type Child, type Style } from "swarm";
import { read, write, type Team, type Profile } from "./team";
import { enhancedUI, avatar, thumbnail, portraitMark } from "./avatar";
import { run, session, tabStyle } from "./ui/parts";
import rules from "./rules.txt";
import presets from "./presets.txt";
import { CAST } from "./bot/templates";
import seasonal from "./seasonal.txt";

const families = JSON.parse(catalog) as Record<string, string[]>;
const spec = JSON.parse(rules);
const paints = ["#f85b9b", "#dc56d6", "#8941ed", "#4668ff", "#00adfa", "#04be9e", "#bbda08", "#ffcc29", "#ff765b"];
const labels = {
	shape: ["Bubble", "Trio", "Pillow", "Cloud", "Bloom", "Heart", "Butterfly", "Pear", "Daisy", "Pebble", "Diamond", "Star"],
	pet: [
		"Cat",
		"Bunny",
		"Frog",
		"Penguin",
		"Panda",
		"Bear",
		"Reindeer",
		"Fox",
		"Snowy owl",
		"Seal",
		"Husky",
		"Red panda",
		"Golden Retriever",
		"Corgi",
		"Shiba Inu",
		"Dalmatian",
		"Dachshund",
		"Chihuahua",
		"Tuxedo",
		"Calico",
		"Siamese",
		"Maine Coon",
	],
	eyes: ["Round", "Dashes", "Starry", "Shiny", "Tiny", "Bright", "Curious", "Happy", "Focused", "Lashes"],
	frames: [
		"None",
		"Round",
		"Square",
		"Shades",
		"Cat eye",
		"Oval",
		"Wayfarers",
		"Aviators",
		"Heart glasses",
		"Monocle",
		"Ski goggles",
		"Pilot goggles",
	],
	extra: [
		"None",
		"Headphones",
		"Bow tie",
		"Beret",
		"Sprout",
		"Halo",
		"Ribbon",
		"Cap",
		"Beanie",
		"Flower",
		"Crown",
		"Scarf",
		"Bucket hat",
		"Cowboy hat",
		"Wizard hat",
		"Sleeping cap",
		"Bandana",
		"Oversized scarf",
		"Cape",
		"Bell collar",
		"Santa hat",
		"Elf hat",
		"Snowy top hat",
		"Candy cane scarf",
		"Gingham bandana",
		"Heart collar",
		"Satin bow",
		"Twin bells",
		"Flower crown",
		"Detective cap",
		"Witch hat",
		"Snow cap",
		"Heart crown",
		"Gold chain",
		"Pearls",
		"Bow collar",
	],
	audioGear: ["None", "Headphones", "Earmuffs", "Studio headphones", "Earbuds", "Gaming headset"],
	charm: [
		"None",
		"Tiny duck",
		"Butterfly",
		"Mushroom",
		"Strawberry",
		"Cherries",
		"Holly",
		"Snowflake",
		"Peppermint",
		"Star clip",
		"Enamel pin",
		"Heart pin",
		"Star earrings",
		"Pumpkin pin",
	],
	jacket: ["None", "Hoodie", "Sweater", "Raincoat", "Pajamas", "Backpack", "Crossbody bag"],
	ink: ["Auto", "Navy", "White"],
};
/** The order "Play every mood" goes through the states in. */
const cycleOrder = [0, 1, 12, 2, 8, 4, 5, 9, 6, 10, 15, 13, 14, 11, 7, 3];
const names = [...labels.shape, ...labels.pet, ...Object.values(families).flat()];
const category = (id: number) =>
	id < 12 ? "Shapes" : id < 34 ? "Animals" : Object.keys(families).find((key) => families[key]!.includes(names[id]!))!;
const tabs = ["Character", "Body", "Colour", "Face", "Extras"] as const;
/** What Shuffle may keep, by its bit in a profile's locks. */
const lockKeys: [string, string][] = [
	["shape", "Character"],
	["color", "Colour"],
	["eyes", "Eyes"],
	["frames", "Glasses"],
	["extra", "Outfit"],
	["accent", "Accessory colour"],
];
/** An accessory's fit: its profile key, its name here, and its unit. */
const fitFields: [string, string, string?][] = [
	["scale", "Size", "%"],
	["offsetX", "Left/right"],
	["offsetY", "Up/down"],
	["angle", "Tilt", "°"],
];
const headwear = (spec.choices.extra as number[]).filter((i) => ![1, 2, 11].includes(i));
const itemColours: Record<string, Record<number, string>> = {
	jacket: { 1: "#3b83ea", 2: "#259468", 3: "#ffbd16", 4: "#8375d4", 5: "#e37a41", 6: "#a9563b" },
	extra: { 28: "#ed6d98", 29: "#aa6334", 30: "#5745ab", 31: "#ec3950", 32: "#ed4b65", 20: "#de2442", 21: "#12945d", 22: "#313457" },
	charm: { 13: "#f5892f", 6: "#ea2541", 7: "#85dcff", 8: "#de2442" },
	neck: { 33: "#fdbb30", 34: "#fff3dc", 35: "#ef5071", 23: "#de2442", 24: "#cf344d", 25: "#229f9e", 26: "#de426d", 27: "#41569d" },
};
const MAX_LOOKS = 8;
type Tab = (typeof tabs)[number];
const lookKeys = [...new Set<string>([...spec.look, ...Object.keys(spec.appearance)])];
const lookOf = (q: Profile) => Object.fromEntries(lookKeys.map((k) => [k, q[k]]));
const copy = <T,>(p: T): T => JSON.parse(JSON.stringify(p));

const made = JSON.parse(presets).map((q: Profile) => ({ ...spec.appearance, ...q })) as (Profile & { shape: number })[];
// As the gallery shows them: New Bud's cast, then the rest with faces of their own, the plain shapes last.
const first = CAST.map((c) => c.look);
const rank = (q: { shape: number }, i: number) => (first.includes(i) ? first.indexOf(i) : 100 + (q.shape < 12 ? 1000 : 0) + i);
const outfits = made
	.map((q, i) => ({ q, at: rank(q, i) }))
	.sort((a, b) => a.at - b.at)
	.map((x) => x.q);
const seasons = (JSON.parse(seasonal) as { name: string; look: Record<string, unknown> }[]).map(({ name, look }) => ({
	name,
	look: { ...spec.appearance, ...look },
}));
// These choices only change the fur. Keep the same face, accessories
// and pattern across a coat change, including a shuffle with locks.
const coats: Record<number, Record<string, string>> = {
	12: { "Ginger tabby": "#ff9131", "Black cat": "#302e3b", "Silver tabby": "#a7b4ca", Snow: "#fff7e7" },
	22: { Slate: "#62688d", Wolf: "#949da6", Copper: "#b16345", Coal: "#393442" },
	24: { Honey: "#ffba46", Cream: "#ffe2ae", Caramel: "#df8942", Maple: "#b96a35" },
	25: { Fawn: "#e88933", Sable: "#a65632", Red: "#d75d32", Tricolour: "#433746" },
	26: { Red: "#ee7534", Sesame: "#aa6e51", Cream: "#ffe5bc", "Black and tan": "#42343c" },
	27: { Ivory: "#fffcf3", Pearl: "#f2edf0", Biscuit: "#ffdca8", Blue: "#c1d6e9" },
	28: { Chestnut: "#87422f", Cocoa: "#643838", Ebony: "#3c303a", Caramel: "#ba6b38" },
	29: { Fawn: "#f2ac65", Chocolate: "#754031", Cream: "#ffe4b9", "Black and tan": "#40323b" },
	30: { Midnight: "#353446", Smoke: "#71748c", Ginger: "#ec8b4a", Mocha: "#79504a" },
	31: { Cream: "#fff4d9", "Dilute calico": "#e9e7ef", Peach: "#ffd7b9" },
	32: { "Seal point": "#ffe2b9", "Blue point": "#eceaf5", "Lilac point": "#f7e3ed" },
	33: { Silver: "#8796b5", Brown: "#ac7957", Ginger: "#e79050", Smoke: "#606174" },
};
const palette = ["#b4bbcd", ...paints, "#ffad18", "#252538", "#a76440"];
const seconds = ["#fff0c9", "#ffffff", "#f6d6c2", "#d5894c", "#a76440", "#211e2b", ...paints];

// What a window has open in the studio, as it's changed: each window's own,
// so a look changed on a desktop isn't changing on the phone.
const editing = ui.store(
	{
		editor: {
			/** The Bud whose look it is; "" for a draft (New Bud's). */
			id: "",
			/** The draft's apply, by its key in drafts. */
			draft: "",
			name: "",
			role: "",
			p: null as Profile | null,
			slot: "extra",
			tab: "Character" as Tab,
			category: "All",
			compare: false,
			original: null as Profile | null,
			code: "",
			error: "",
			importing: false,
			copied: false,
			shelf: "All",
			mode: 5,
			cycle: false,
			start: 0,
			trigger: 0,
			custom: "",
			hex: "",
			undo: [] as Record<string, unknown>[],
			redo: [] as Record<string, unknown>[],
		},
		open: false,
	},
	{ window: true, shallow: true },
);
/** What each open draft's "Use this look" hands its look to, until it closes. */
const drafts = new Map<string, (look: Profile) => void>();
let draftSeq = 0;

function initial(p: Profile) {
	const q = withAppearance({ ...spec.extras, ...copy(p) }) as Profile;
	// Older looks wore a bow tie or a scarf as their accessory: it's neckwear now.
	if (!q.neck && (q.extra === 2 || q.extra === 11)) Object.assign(q, { neck: q.extra, neckColor: q.accent, extra: 0, accent: "#262436" });
	if (q.extra === 1 && !q.audioGear) Object.assign(q, { audioGear: 1, audioColor: q.accent, extra: 0 });
	return q;
}
function begin(p: Profile, o: { id: string; draft: string; name: string; role: string }) {
	const was = editing.editor.draft;
	if (was && was !== o.draft) drafts.delete(was);
	Object.assign(editing.editor, {
		...o,
		p: initial(p),
		original: initial(p),
		compare: false,
		code: "",
		error: "",
		importing: false,
		copied: false,
		shelf: "All",
		slot: "extra",
		tab: "Character",
		category: "All",
		mode: 5,
		cycle: false,
		start: 0,
		custom: "",
		hex: "",
		undo: [],
		redo: [],
	});
	editing.open = true;
	ui.showOverlay("studio");
}
function closeStudio() {
	const e = editing.editor;
	if (e.draft) drafts.delete(e.draft);
	Object.assign(e, { id: "", draft: "", p: null, original: null, code: "", undo: [], redo: [], cycle: false });
	editing.open = false;
}

/** Opens the studio on a Bud of the team: Save look writes its look to its profile. */
export function openStudio(t: Team, id: string) {
	const p = t.profiles.find((q) => q.id === id);
	if (!p) return;
	begin(p, { id, draft: "", name: p.name, role: String(p.role ?? "") });
}

/** Opens the studio on a look saved nowhere yet (New Bud's form): Use this look hands apply the edited profile; Cancel hands it nothing. */
export function openLookDraft(look: Profile, name: string, role: string, apply: (look: Profile) => void) {
	const key = "draft" + ++draftSeq;
	// A window closed with its studio open never closes it: keep the newest few.
	while (drafts.size >= 8) drafts.delete(drafts.keys().next().value!);
	drafts.set(key, apply);
	begin(look, { id: "", draft: key, name, role });
}

export function registerStudio(changed: (t: Team) => void, returnToDraft: () => void) {
	ui.overlay({
		id: "studio",
		title: "Look",
		width: 1080,
		bare: true,
		onClose: () => {
			const draft = editing.editor.draft;
			closeStudio();
			if (draft) returnToDraft();
		},
		render: ({ args }) => (editing.open && editing.editor.p ? studio(args.compact === "1", changed, returnToDraft) : null),
	});
}

const isLocked = (p: Profile, i: number) => !!(Number(p.locks) & (1 << i));
export const allLocked = (p: Profile) => lockKeys.every((_, i) => isLocked(p, i));

// Only return fields that changed so the editor and New Bud keep
// the same locks, saved outfits and non-visual profile fields.
export function shuffleChanges(p: Profile, only?: string) {
	const random = (count: number) => Math.floor(Math.random() * count);

	const different = <T,>(choices: T[], current: unknown) => {
		const other = choices.filter((v) => v !== current);
		return other[random(other.length)];
	};
	const index = (key: string) =>
		different(
			Array.from({ length: spec.numbers[key][1] + 1 }, (_, i) => i),
			p[key],
		);
	const change: Record<string, unknown> = {};
	const pick: Record<string, () => Record<string, unknown>> = {
		shape: () => ({ shape: index("shape") }),
		color: () => {
			const options = coats[Number(change.shape ?? p.shape)];
			return { color: different(options ? Object.values(options) : paints, p.color) };
		},
		eyes: () => ({ eyes: index("eyes"), rightEye: -1 }),
		frames: () => ({ frames: index("frames") }),
		extra: () => ({
			extra: different(headwear, p.extra),
			jacket: random(3) ? 0 : random(labels.jacket.length),
			neck: spec.choices.neck[random(spec.choices.neck.length)],
			charm: random(3) ? 0 : random(labels.charm.length),
			audioGear: random(4) ? 0 : random(labels.audioGear.length),
		}),
		accent: () => ({
			accent: different(paints, p.accent),
			jacketColor: different(paints, p.jacketColor),
			charmColor: different(paints, p.charmColor),
			neckColor: different(paints, p.neckColor),
			audioColor: different(paints, p.audioColor),
		}),
	};
	lockKeys.forEach(([k], i) => {
		if (!isLocked(p, i) && (!only || only === k)) Object.assign(change, pick[k]!());
	});

	return change;
}

function studio(compact: boolean, changed: (t: Team) => void, returnToDraft: () => void): Child {
	const e = editing.editor;
	const p = e.p!;
	const draft = !e.id;
	const name = (e.name || "").trim() || (draft ? "Your Bud" : "This Bud");
	const interval = ui.format >= 40 ? Math.round(2000 / Number(p.speed || 1)) : 2000;
	const mode = e.cycle
		? cycleOrder[(cycleOrder.indexOf(e.mode) + Math.max(0, Math.floor((ui.now(interval) - e.start) / interval))) % cycleOrder.length]
		: e.mode;

	function record() {
		e.copied = false;
		e.undo = [...e.undo.slice(-15), lookOf(p)];
		e.redo = [];
	}
	function set(update: Record<string, unknown>) {
		if (Object.entries(update).every(([k, v]) => p[k] === v)) return;
		record();
		Object.assign(p, update);
		if (e.custom) e.hex = String(p[e.custom]);
	}
	function step(from: typeof e.undo, to: typeof e.redo) {
		e.copied = false;
		const q = from.pop();
		if (!q) return;
		to.push(lookOf(p));
		Object.assign(p, q);
		if (e.custom) e.hex = String(p[e.custom]);
	}
	const locked = (i: number) => isLocked(p, i);
	function shuffle(only?: string) {
		const change = shuffleChanges(p, only);
		if (change.shape !== undefined && e.category !== "All") e.category = category(Number(change.shape));
		set(change);
	}
	function cancel() {
		closeStudio();
		ui.hideOverlay("studio");
		if (draft) returnToDraft();
	}
	function save() {
		return run(async () => {
			if (draft) {
				const apply = drafts.get(e.draft);
				const look = copy(p);
				cancel();
				apply?.(look);
				return;
			}
			// The look alone goes onto the profile as it stands now: what else
			// changed of it meanwhile (its name, its settings) stays.
			const t = read();
			if (!t.profiles.some((q) => q.id === e.id)) throw Error(name + " is no longer in the team.");
			// Its saved looks and what Shuffle keeps are the Bud's too.
			const look = { ...lookOf(p), looks: p.looks ?? [], itemStars: p.itemStars, itemHistory: p.itemHistory, locks: Number(p.locks) || 0 };
			const saved = write({ revision: t.revision, profiles: t.profiles.map((q) => (q.id === e.id ? { ...q, ...look } : q)) });
			cancel();
			changed(saved);
		});
	}
	const action = draft ? "Use this look" : "Save look";

	// Pieces.

	const label = (text: string, aside?: string) => (
		<ui.text size="small" weight={550} style={{ color: "text2", marginBottom: 10 }}>
			{text}
			{aside ? <ui.text style={{ color: "text3", fontWeight: 400 }}>{"  ·  " + aside}</ui.text> : null}
		</ui.text>
	);
	const tileStyle = (on: boolean): Style => ({
		aspectRatio: 1,
		minWidth: 0,
		borderRadius: "card",
		borderWidth: 2,
		borderColor: "transparent",
		backgroundColor: on ? "press" : "hover",
		alignItems: "center",
		justifyContent: "center",
		position: "relative",
		hover: on ? undefined : { backgroundColor: "press" },
		transition: { colors: true, duration: 120 },
	});
	const check = (
		<ui.box
			style={{
				position: "absolute",
				right: 4,
				top: 4,
				width: 16,
				height: 16,
				borderRadius: "full",
				backgroundColor: "text",
				alignItems: "center",
				justifyContent: "center",
			}}
		>
			<ui.icon icon="check" style={{ width: 10, height: 10, color: "bg" }} />
		</ui.box>
	);
	const picture: Style = { width: "78%", height: "78%" };
	const grid = (children: Child[], key: string, columns = 8) => (
		<ui.box key={key} style={{ display: "grid", gridTemplateColumns: compact ? 4 : columns, gap: 8 }}>
			{children}
		</ui.box>
	);
	function tile(title: string, on: boolean, pick: () => void, pic: Child) {
		return (
			<ui.pressable key={title} label={title} tooltip={compact ? undefined : title} role="radio" checked={on} onClick={pick} style={tileStyle(on)}>
				{pic}
				{on ? check : null}
			</ui.pressable>
		);
	}
	function chips(
		k: string,
		values: (string | number)[],
		names: string[],
		pick?: (v: string | number) => void,
		isOn?: (v: string | number) => boolean,
	) {
		return (
			<ui.row wrap style={{ gap: 6 }}>
				{values.map((v, i) => {
					const on = isOn ? isOn(v) : p[k] === v;
					return (
						<ui.pressable
							key={String(v)}
							label={names[i]}
							role="radio"
							checked={on}
							onClick={() => (pick ? pick(v) : set({ [k]: v }))}
							style={{
								height: compact ? 36 : 30,
								padding: "0 12",
								borderRadius: "button",
								borderWidth: 1.5,
								borderColor: "transparent",
								backgroundColor: on ? "press" : "hover",
								alignItems: "center",
								justifyContent: "center",
								hover: on ? undefined : { backgroundColor: "press" },
								transition: { colors: true, duration: 120 },
							}}
						>
							<ui.text weight={500} style={{ color: on ? "text" : "text2" }}>
								{names[i]}
							</ui.text>
						</ui.pressable>
					);
				})}
			</ui.row>
		);
	}
	function row(title: string, body: Child, first = false) {
		return (
			<ui.box
				key={title}
				style={{
					flexDirection: compact ? "column" : "row",
					alignItems: compact ? "stretch" : "center",
					gap: compact ? 8 : 12,
					padding: "10 0",
					borderTop: first ? undefined : "1px solid divider",
				}}
			>
				<ui.text style={{ color: "text2", width: compact ? undefined : 120, flexShrink: 0 }}>{title}</ui.text>
				<ui.box style={{ flex: 1, minWidth: 0 }}>{body}</ui.box>
			</ui.box>
		);
	}
	function swatches(k: string, title: string, colors: string[]) {
		const value = String(p[k]);
		const custom = value !== "auto" && !colors.includes(value);
		const swatch = (c: string, on: boolean, child?: Child, onClick?: () => void) => (
			<ui.pressable
				key={c}
				label={c === "+" ? "Custom " + title.toLowerCase() : title + " " + c}
				tooltip={compact ? undefined : c === "+" ? "Custom colour" : c}
				role="radio"
				checked={on}
				onClick={onClick ?? (() => set({ [k]: c }))}
				style={{
					width: compact ? 40 : 34,
					height: compact ? 40 : 34,
					padding: 2,
					borderRadius: "full",
					borderWidth: 2,
					borderColor: on ? "text" : "transparent",
				}}
			>
				<ui.box
					style={{
						width: compact ? 32 : 26,
						height: compact ? 32 : 26,
						borderRadius: "full",
						backgroundColor: (c === "+" ? (custom ? value : "hover") : c) as Style["backgroundColor"],
						borderWidth: 1,
						borderColor: "edge",
						alignItems: "center",
						justifyContent: "center",
					}}
				>
					{child}
				</ui.box>
			</ui.pressable>
		);
		return (
			<ui.column key={k} gap="s2">
				<ui.row wrap style={{ gap: 6 }}>
					{colors.map((c) => swatch(c, value === c))}
					{swatch("+", custom, custom ? null : <ui.icon icon="plus" size="sm" style={{ color: "text2" }} />, () => {
						e.custom = e.custom === k ? "" : k;
						e.hex = value;
					})}
				</ui.row>
				{e.custom === k ? (
					<ui.row gap="s2" align="center">
						<ui.field
							key={k + "hex"}
							value={e.hex}
							placeholder="#rrggbb"
							autoFocus
							width={120}
							onChange={(v) => {
								e.hex = v;
								if (/^#[a-f0-9]{6}$/i.test(v) && p[k] !== v) {
									record();
									p[k] = v.toLowerCase();
								}
							}}
						/>
						<ui.text size="small" tone="muted">
							A hex colour, as #ff765b
						</ui.text>
					</ui.row>
				) : null}
			</ui.column>
		);
	}
	const section = (title: string, aside: string | undefined, body: Child, end?: Child) => (
		<ui.column key={title}>
			{end ? (
				<ui.row align="center" gap="s2" style={{ marginTop: -6, marginBottom: 4 }}>
					<ui.box style={{ flex: 1, minWidth: 0, marginBottom: -10 }}>{label(title, aside)}</ui.box>
					{end}
				</ui.row>
			) : (
				label(title, aside)
			)}
			{body}
		</ui.column>
	);

	// The tabs.

	const looks = (Array.isArray(p.looks) ? p.looks : []) as Record<string, unknown>[];
	const titles = new Set(looks.map((q) => String(q.title)));
	const saveCurrent = () => {
		let n = 1;
		while (titles.has("Look " + n)) n++;
		p.looks = [...looks, { ...lookOf(p), title: "Look " + n }];
	};
	const saveLook = (
		<ui.button
			kind="ghost"
			size="sm"
			icon="plus"
			disabled={looks.length >= MAX_LOOKS}
			tooltip={looks.length >= MAX_LOOKS ? `${MAX_LOOKS} at most: remove one first` : undefined}
			onClick={saveCurrent}
		>
			Save this look
		</ui.button>
	);
	const savedTiles = () =>
		looks
			.map((q, i) => ({ q, i }))
			.sort((a, b) => Number(!!b.q.favorite) - Number(!!a.q.favorite))
			.map(({ q, i }) => {
				const title = String(q.title || "Look " + (i + 1));
				const look = lookOf(initial({ ...q, name: p.name }));
				const favorite = q.favorite ? "Unfavorite " : "Favorite ";
				return (
					<ui.column key={title} align="center" style={{ gap: 2, minWidth: 0 }}>
						<ui.box style={{ alignSelf: "stretch" }}>
							{tile(
								title,
								lookKeys.every((k) => p[k] === look[k]),
								() => set(look),
								<>
									{thumbnail({ ...p, ...look }, false, "", "", picture)}
									<ui.menu context>
										<ui.item
											icon="trash"
											danger
											label={"Remove " + title}
											onClick={() => {
												p.looks = looks.filter((x) => x !== q);
											}}
										/>
									</ui.menu>
								</>,
							)}
						</ui.box>
						<ui.pressable
							label={favorite + title}
							role="checkbox"
							checked={!!q.favorite}
							tooltip={favorite + title}
							onClick={() => {
								p.looks = looks.map((item, n) => (n === i ? { ...item, favorite: !item.favorite } : item));
							}}
							style={{
								height: compact ? 36 : 26,
								alignSelf: "stretch",
								flexDirection: "row",
								alignItems: "center",
								justifyContent: "center",
								gap: 3,
								borderRadius: "button",
								hover: { backgroundColor: "hover" },
							}}
						>
							<ui.icon icon="heart" style={{ width: 13, height: 13, color: q.favorite ? "red" : "text3" }} />
							<ui.text size="caption" style={{ color: q.favorite ? "text" : "text2" }}>
								{title}
							</ui.text>
						</ui.pressable>
					</ui.column>
				);
			});
	function numberControl(k: string, title: string) {
		const [lo, hi, step] = spec.numbers[k];
		return (
			<ui.column key={k} gap="s1" style={{ minWidth: 0 }}>
				<ui.text size="small" tone="muted">
					{title}
				</ui.text>
				<ui.number
					label={title}
					value={Number(p[k])}
					min={lo}
					max={hi}
					step={step}
					onChange={(v) => set({ [k]: Math.min(hi, Math.max(lo, Math.round(v / step) * step)) })}
				/>
			</ui.column>
		);
	}
	function captioned(q: Profile, title: string, preset = "") {
		return (
			<ui.column align="center" gap="s1" style={{ width: "100%", height: "92%" }}>
				{thumbnail(q, false, preset, "", { width: "100%", height: "74%" })}
				<ui.text weight={500} size="small" maxLines={1}>
					{title}
				</ui.text>
			</ui.column>
		);
	}
	function detailStrip(key: string, options: string[]) {
		const base = { ...p, frames: 0, extra: 0, neck: 0, jacket: 0, charm: 0, audioGear: 0 };
		return (
			<ui.box key={key} style={{ display: "grid", gridTemplateColumns: compact ? 3 : 5, gap: 8 }}>
				{options.map((label, j) => {
					const v = key === "eyes" ? j : label;
					const look = { ...base, face: "On", ...(key === "eyes" ? { rightEye: -1 } : {}), [key]: v };
					return tile(label, p[key] === v, () => set({ [key]: v }), captioned(look, label));
				})}
			</ui.box>
		);
	}
	function styleOptions(k: string, title: string) {
		return section(title, undefined, detailStrip(k, spec.choices[k]));
	}
	function bodySettings() {
		const id = Number(p.shape);
		return (
			<>
				{row("Build", chips("build", spec.choices.build, spec.choices.build), true)}
				{row("Motion", chips("movement", spec.choices.movement, spec.choices.movement))}
				{row("Surface", chips("bodyFinish", spec.choices.bodyFinish, spec.choices.bodyFinish))}
				<ui.box style={{ display: "grid", gridTemplateColumns: compact ? 2 : 3, gap: 12 }}>
					{numberControl("softness", "Squish %")}
					{[34, 40, 55].includes(id) ? numberControl("roundness", "Roundness") : null}
					{[38, 40].includes(id) ? numberControl("lobes", id === 40 ? "Points" : "Lobes") : null}
				</ui.box>
				{styleOptions("aura", "Around the body")}
				{row("Arms", chips("arms", spec.choices.arms, spec.choices.arms))}
				{row("Feet", chips("feet", spec.choices.feet, spec.choices.feet))}
				{styleOptions("fur", "Fur")}
				{styleOptions("crest", "Ears and horns")}
				{styleOptions("tail", "Tail")}
				{styleOptions("pattern", "Coat pattern")}
			</>
		);
	}
	function customTint(k: string, title: string) {
		return section(
			title,
			undefined,
			<ui.row align="center" wrap gap="s2">
				{chips(k, ["auto"], ["Auto"])}
				{swatches(k, title, seconds.slice(0, 9))}
			</ui.row>,
		);
	}
	function share() {
		return (
			<ui.column gap="s2" style={{ marginTop: 8 }}>
				<ui.row align="center" gap="s1" wrap>
					<ui.button
						kind="ghost"
						size="sm"
						icon="columns"
						onClick={() => {
							e.compare = !e.compare;
						}}
					>
						{e.compare ? "Show current" : "Compare"}
					</ui.button>
					<ui.button
						kind="ghost"
						size="sm"
						icon="copy"
						onClick={() => {
							ui.copy(lookCode(p));
							e.copied = true;
						}}
					>
						{e.copied ? "Copied" : "Copy look"}
					</ui.button>
					<ui.button
						kind="ghost"
						size="sm"
						icon="download"
						onClick={() => {
							e.importing = !e.importing;
							e.error = "";
						}}
					>
						Import
					</ui.button>
				</ui.row>
				{e.importing ? (
					<ui.column gap="s1">
						<ui.row gap="s1">
							<ui.field
								style={{ flex: 1, minWidth: 0 }}
								placeholder="Paste appearance code"
								value={e.code}
								onChange={(v) => {
									e.code = v.slice(0, 4097);
									e.error = "";
								}}
							/>
							<ui.button
								kind="secondary"
								size="sm"
								onClick={() => {
									try {
										set(parseLook(e.code.trim()));
										e.code = "";
										e.importing = false;
										e.category = "All";
									} catch {
										e.error = "Check the appearance code and try again.";
									}
								}}
							>
								Apply code
							</ui.button>
						</ui.row>
						{e.error ? (
							<ui.text size="small" tone="red">
								{e.error}
							</ui.text>
						) : null}
					</ui.column>
				) : null}
			</ui.column>
		);
	}
	function character(): Child {
		const groups = ["All", "Animals", "Shapes", ...Object.keys(families), "Seasonal"];
		const filtered = outfits.filter(
			(q) => e.category === "All" || e.category === category(q.shape) || (e.category === "Animals" && q.shape >= 56 && q.shape <= 65),
		);
		const named = filtered.length > 0 && filtered.length <= 12;
		const all = filtered.map((q) =>
			tile(
				names[q.shape],
				p.shape === q.shape,
				() => {
					// The character comes as it's dressed: a new one replaces the look.
					if (p.shape !== q.shape) set(lookOf(initial({ ...q, name: p.name })));
				},
				named ? captioned(q, names[q.shape]!, "tile" + q.shape) : thumbnail(q, false, "tile" + q.shape, "", picture),
			),
		);

		return (
			<>
				{looks.length ? section("Saved", compact ? "hold one to remove it" : "right-click one to remove it", grid(savedTiles(), "saved")) : null}
				<ui.row align="start" style={{ gap: 6 }}>
					<ui.box style={{ flex: 1, minWidth: 0 }}>
						{chips(
							"category",
							groups,
							groups,
							(v) => (e.category = String(v)),
							(v) => v === e.category,
						)}
					</ui.box>
					{compact ? <ui.iconButton label="Save this look" icon="plus" disabled={looks.length >= MAX_LOOKS} onClick={saveCurrent} /> : saveLook}
				</ui.row>
				{named ? (
					<ui.box key={e.category} style={{ display: "grid", gridTemplateColumns: compact ? 3 : 4, gap: 10 }}>
						{all}
					</ui.box>
				) : all.length ? (
					grid(all, e.category)
				) : null}
				{e.category === "Seasonal" || e.category === "All" ? (
					<>
						{section(
							"Seasonal",
							"includes the character and outfit",
							<ui.box style={{ display: "grid", gridTemplateColumns: 4, gap: 8 }}>
								{seasons.map(({ name: season, look }) => {
									const on = Object.entries(look).every(([k, v]) => p[k] === v);
									return (
										<ui.pressable
											key={season}
											label={season}
											role="radio"
											checked={on}
											onClick={() => set(look)}
											style={{
												...tileStyle(on),
												aspectRatio: undefined,
												flexDirection: "column",
												height: compact ? 88 : 92,
												gap: 2,
												paddingTop: 4,
											}}
										>
											{thumbnail({ ...p, ...look }, false, season, "", { width: 58, height: 58 })}
											<ui.text size="small" weight={500} style={{ color: on ? "text" : "text2" }}>
												{season}
											</ui.text>
										</ui.pressable>
									);
								})}
							</ui.box>,
						)}
					</>
				) : null}
			</>
		);
	}
	function colour(): Child {
		const options = coats[Number(p.shape)];
		const base = outfits.find((o) => o.shape === p.shape);
		return (
			<>
				{options && base
					? section(
							labels.pet[Number(p.shape) - 12] + " coats",
							undefined,
							<ui.box style={{ display: "grid", gridTemplateColumns: compact ? 2 : 4, gap: 8 }}>
								{Object.entries(options).map(([title, color]) => {
									const on = p.color === color;
									return (
										<ui.pressable
											key={title}
											label={title}
											role="radio"
											checked={on}
											onClick={() => set({ color })}
											style={{ ...tileStyle(on), aspectRatio: undefined, flexDirection: "column", height: compact ? 100 : 112, gap: 2 }}
										>
											{thumbnail({ ...base, color }, false, color === base.color ? "tile" + base.shape : "", "", {
												width: compact ? 64 : 78,
												height: compact ? 64 : 78,
											})}
											<ui.text size="small" weight={500}>
												{title}
											</ui.text>
											{on ? check : null}
										</ui.pressable>
									);
								})}
							</ui.box>,
						)
					: null}
				{section("Colour", "its body", swatches("color", "Colour", palette))}
				{section("Second colour", "its face, belly and coat pattern", swatches("coat", "Second colour", seconds))}
				{section("Marking colour", "its freckles, blush, stripes or stars", swatches("detail", "Marking colour", ["#e77862", ...seconds.slice(1)]))}
				{customTint("earColor", "Ears")}
				{customTint("pawColor", "Paws")}
				{customTint("muzzleColor", "Muzzle")}
				{customTint("bellyColor", "Belly")}
			</>
		);
	}
	function face(): Child {
		return (
			<ui.column gap="s3">
				{section("Eyes", undefined, detailStrip("eyes", labels.eyes))}
				{row("Show face", chips("face", spec.choices.face, spec.choices.face))}
				<ui.box style={{ display: "grid", gridTemplateColumns: 2, gap: 12, padding: "10 0" }}>
					{numberControl("eyeSize", "Eye size %")}
					{numberControl("spacing", "Eye spacing")}
				</ui.box>
				{row("Right eye", chips("rightEye", [-1, ...labels.eyes.map((_, i) => i)], ["Same as left", ...labels.eyes]))}
				{section("Mouth", undefined, detailStrip("mouth", spec.choices.mouth))}
				{section("Eyebrows", undefined, detailStrip("brows", spec.choices.brows))}
				{row("Eye colour", chips("ink", spec.choices.ink, labels.ink))}
				{section("Markings", undefined, detailStrip("mark", spec.choices.mark))}
				{section("Nose", undefined, detailStrip("nose", spec.choices.nose))}
				{section("Whiskers", undefined, detailStrip("whiskers", spec.choices.whiskers))}
				{section("Teeth", undefined, detailStrip("teeth", spec.choices.teeth))}
				{customTint("irisLeft", "Left iris")}
				{customTint("irisRight", "Right iris")}
			</ui.column>
		);
	}
	// Where headwear, decorations, audio and neckwear sit, as rules.txt bounds them.
	function fit(slot: string): Child {
		const fits = fitFields.map(([key, label, unit]) => [fitField(slot, key), label, unit] as [string, string, string?]);
		const moved = fits.some(([k]) => Number(p[k]) !== Number(spec.appearance[k]));
		return section(
			"Fit",
			"only the selected item",
			<ui.box style={{ display: "grid", gridTemplateColumns: compact ? 2 : 4, gap: 10 }}>
				{fits.map(([k, title, unit]) => {
					const [min, max, stepBy] = spec.numbers[k];
					return (
						<ui.column key={k} gap="s1" style={{ minWidth: 0 }}>
							<ui.text size="small" style={{ color: "text2" }}>
								{title}
							</ui.text>
							<ui.number
								label={title}
								value={Number(p[k])}
								min={min}
								max={max}
								step={stepBy}
								unit={unit}
								onChange={(v) => set({ [k]: Math.min(max, Math.max(min, v)) })}
							/>
						</ui.column>
					);
				})}
			</ui.box>,
			<ui.button
				kind="ghost"
				size="sm"
				icon="undo"
				disabled={!moved}
				onClick={() => set(Object.fromEntries(fits.map(([k]) => [k, spec.appearance[k]])))}
			>
				Reset fit
			</ui.button>,
		);
	}
	function extras(): Child {
		const choices = [
			["extra", "Headwear", "accent", labels.extra, headwear],
			["frames", "Glasses", "rim", labels.frames, labels.frames.map((_, i) => i)],
			["charm", "Decorations", "charmColor", labels.charm, labels.charm.map((_, i) => i)],
			["audioGear", "Audio", "audioColor", labels.audioGear, labels.audioGear.map((_, i) => i)],
			["jacket", "Clothes", "jacketColor", labels.jacket, labels.jacket.map((_, i) => i)],
			["neck", "Neckwear", "neckColor", labels.extra, spec.choices.neck as number[]],
		] as const;
		const [slot, title, colour, names, options] = choices.find(([key]) => key === e.slot) ?? choices[0];
		const worn = !!(p.extra || p.charm || p.audioGear || p.neck || p.jacket);
		const reset = { jacket: 0, extra: 0, neck: 0, frames: 0, audioGear: 0, charm: 0 };
		const recents = String(p.itemHistory || "")
			.split(",")
			.filter(Boolean);
		const stars = String(p.itemStars || "")
			.split(",")
			.filter(Boolean);
		const token = slot + "." + p[slot],
			starred = stars.includes(token);
		const shown =
			e.shelf === "All"
				? options
				: (e.shelf === "Recent" ? recents : stars)
						.filter((id) => id.startsWith(slot + "."))
						.map((id) => Number(id.split(".")[1]))
						.filter((i) => options.includes(i));
		const items = shown.map((i) => {
			const tint = itemColours[slot]?.[i];
			const change = { [slot]: i, ...(tint && p[slot] !== i ? { [colour]: tint } : {}) };
			const q: Profile = {
				...p,
				...reset,
				...change,
				...Object.fromEntries(fitFields.map(([k]) => [fitField(slot, k), spec.appearance[k]])),
			};
			return tile(
				i ? names[i]! : "No " + title.toLowerCase(),
				p[slot] === i,
				() => {
					set(change);
					if (i) {
						const id = slot + "." + i;
						p.itemHistory = [id, ...recents.filter((t) => t !== id)].slice(0, 12).join(",");
					}
				},
				thumbnail(q, true, "", slot === "frames" ? "frames" : "extra", picture),
			);
		});
		return (
			<>
				{section(
					"Outfit",
					undefined,
					chips(
						"slot",
						choices.map((v) => v[0]),
						choices.map((v) => v[1]),
						(v) => {
							e.slot = String(v);
							e.shelf = "All";
							e.custom = "";
						},
						(v) => v === e.slot,
					),
					saveLook,
				)}
				<ui.column gap="s3" key={slot}>
					<ui.row align="center" wrap gap="s1">
						{chips(
							"shelf",
							["All", "Favorites", "Recent"],
							["All", "Favorites", "Recent"],
							(v) => (e.shelf = String(v)),
							(v) => e.shelf === v,
						)}
						<ui.spacer />
						{p[slot] ? (
							<ui.iconButton
								label={(starred ? "Unfavorite " : "Favorite ") + names[Number(p[slot])]}
								icon="heart"
								style={{ color: starred ? "red" : "text2" }}
								onClick={() => {
									p.itemStars = (starred ? stars.filter((x) => x !== token) : [token, ...stars].slice(0, 18)).join(",");
								}}
							/>
						) : null}
					</ui.row>
					{items.length ? (
						grid(items, slot, 7)
					) : (
						<ui.text tone="muted" size="small">
							{"No " + e.shelf.toLowerCase() + " here yet."}
						</ui.text>
					)}
					{p[slot] ? swatches(colour, title + " colour", [...paints, "#de2442", "#12945d", "#211e2b", "#a76440", "#fff6eb"]) : null}
				</ui.column>
				{worn ? section("Material", "all accessories except glasses", chips("finish", spec.choices.finish, spec.choices.finish)) : null}
				{p[slot] ? fit(slot) : null}
				{looks.length ? section("Saved outfits", undefined, grid(savedTiles(), "outfits")) : null}
			</>
		);
	}
	const body =
		e.tab === "Body" ? bodySettings() : e.tab === "Colour" ? colour() : e.tab === "Face" ? face() : e.tab === "Extras" ? extras() : character();

	// The stage: the character large, in the mood previewed.

	const keeping = lockKeys.filter((_, i) => locked(i)).length;
	const keep = (
		<ui.menu
			label={keeping ? String(keeping) : ""}
			icon="lock"
			kind="ghost"
			tooltip={keeping ? `Keeping ${keeping} when shuffling` : "Keep when shuffling"}
		>
			<ui.heading text="Keep when shuffling" />
			{lockKeys.map(([k, title], i) => (
				<ui.item
					key={k}
					role="checkbox"
					checked={locked(i)}
					keepOpen
					label={title}
					onClick={() => {
						p.locks = Number(p.locks) ^ (1 << i);
					}}
				/>
			))}
		</ui.menu>
	);
	const shuffleOne = (
		<ui.menu kind="ghost" icon="chevron-down" tooltip="Shuffle one category" disabled={keeping === lockKeys.length}>
			<ui.heading text="Shuffle one category" />
			{lockKeys.map(([k, label], i) => (
				<ui.item
					key={k}
					label={"Shuffle " + label.toLowerCase()}
					icon={locked(i) ? "lock" : undefined}
					disabled={locked(i)}
					onClick={() => shuffle(k)}
				/>
			))}
		</ui.menu>
	);
	const undoRedo = (
		<>
			<ui.iconButton icon="undo" label="Undo" disabled={!e.undo.length} onClick={() => step(e.undo, e.redo)} />
			<ui.iconButton icon="redo" label="Redo" disabled={!e.redo.length} onClick={() => step(e.redo, e.undo)} />
		</>
	);
	const moodPicker = (
		<ui.select
			label="Activity"
			value={String(mode)}
			options={cycleOrder.map((v) => ({ value: String(v), label: STATE_NAMES[v] }))}
			onChange={(v) => {
				e.cycle = false;
				e.mode = Number(v);
			}}
		/>
	);
	// Match the still in ui/sidebar and the moving face above a reply.
	const replySize = compact ? 28 : 30;
	const actualSizes = (
		<ui.row align="center" style={{ gap: 18, marginTop: compact ? 0 : 16 }}>
			<ui.row align="center" gap="s1">
				<ui.image src={portraitMark(p, mode)} alt="" style={{ width: 32, height: 32 }} />
				<ui.text size="small" tone="muted">
					Sidebar
				</ui.text>
			</ui.row>
			<ui.row align="center" gap="s1">
				{avatar(p, replySize, mode, true, 0, undefined, false)}
				<ui.text size="small" tone="muted">
					Thread
				</ui.text>
			</ui.row>
		</ui.row>
	);
	const character3d = (size: number) =>
		e.compare ? (
			<ui.row align="center" gap="s1">
				{[e.original!, p].map((look, j) => (
					<ui.column align="center" key={String(j)}>
						{thumbnail(look, false, "", "", { width: compact ? 120 : 156, height: compact ? 120 : 156 })}
						<ui.text size="small" tone="muted">
							{j ? "Current" : "Before"}
						</ui.text>
					</ui.column>
				))}
			</ui.row>
		) : (
			<ui.pressable
				label={name + ", " + STATE_NAMES[mode]}
				tooltip={compact ? undefined : "Next mood"}
				onClick={() => {
					e.cycle = false;
					e.trigger++;
					e.mode = cycleOrder[(cycleOrder.indexOf(mode) + 1) % cycleOrder.length];
				}}
				style={{ width: size, height: size }}
			>
				{avatar(p, size, mode, true, 0, { cycle: e.cycle, trigger: e.trigger }, false)}
			</ui.pressable>
		);
	function toggleCycle() {
		e.mode = e.cycle ? mode : cycleOrder[0];
		e.start = Date.now();
		e.cycle = !e.cycle;
	}
	const playEvery = (
		<ui.row gap="s2" align="center" style={{ marginTop: compact ? 0 : 14 }}>
			{moodPicker}
			<ui.button kind="ghost" size="small" icon={e.cycle ? "pause" : "play"} onClick={toggleCycle}>
				{e.cycle ? "Stop" : "Play every mood"}
			</ui.button>
		</ui.row>
	);

	// Swarm's own: a phone's segmented control, its thumb sliding, or the
	// desktop's underline tab row, its bar sliding; every tab of one
	// weight, so choosing one moves none.
	const tabRow = (phone: boolean) => (
		<ui.segmented
			key={phone ? "segmented" : "tabs"}
			label="What to change"
			// A phone's, each as wide as its word, together the row's width: of one width, a narrow phone cut "Character".
			{...(phone ? {} : tabStyle(false))}
			value={e.tab}
			options={tabs.map((t) => ({ value: t, label: t }))}
			onChange={(t) => {
				e.tab = t as Tab;
				e.custom = "";
			}}
			style={phone ? { flexShrink: 0, alignSelf: "center" } : { padding: "14 28 0", flexShrink: 0 }}
		/>
	);
	if (compact) {
		return (
			<ui.column trackPointer={enhancedUI || undefined} style={{ minHeight: 0, flexShrink: 1, backgroundColor: "bg" }}>
				<ui.row align="center" style={{ height: 48, padding: "0 6", flexShrink: 0 }}>
					<ui.button kind="ghost" onClick={cancel}>
						Cancel
					</ui.button>
					<ui.text weight={600} size="body" maxLines={1} style={{ flex: 1, minWidth: 0, textAlign: "center" }}>
						{name + "'s look"}
					</ui.text>
					<ui.pressable
						label={action}
						disabled={session.pending}
						onClick={save}
						style={{ height: 36, padding: "0 10", borderRadius: "button", justifyContent: "center", hover: { backgroundColor: "hover" } }}
					>
						<ui.text weight={600} style={{ color: "accent" }}>
							{draft ? "Use" : "Save"}
						</ui.text>
					</ui.pressable>
				</ui.row>
				<ui.column style={{ minHeight: 0, flexShrink: 1, overflowY: "auto", padding: "4 16 24", gap: 14 }}>
					<ui.column
						align="center"
						style={{ borderRadius: "panel", backgroundColor: "hover", padding: "6 6 12", gap: 8, position: "relative", flexShrink: 0 }}
					>
						<ui.row align="center" style={{ alignSelf: "stretch" }}>
							{undoRedo}
							<ui.spacer />
							{keep}
							<ui.iconButton icon="refresh" label="Shuffle" disabled={keeping === lockKeys.length} onClick={() => shuffle()} />
							{shuffleOne}
						</ui.row>
						<ui.box style={{ marginTop: -20 }}>{character3d(140)}</ui.box>
						{playEvery}
						{actualSizes}
						{share()}
					</ui.column>
					{tabRow(true)}
					<ui.column key={e.tab} style={{ gap: 20, flexShrink: 0 }}>
						{body}
					</ui.column>
				</ui.column>
			</ui.column>
		);
	}

	const stage = (
		<ui.column align="center" style={{ overflowY: "auto", width: 380, flexShrink: 0, backgroundColor: "hover", padding: "22 24 20" }}>
			<ui.row align="center" gap="s1" style={{ alignSelf: "stretch" }}>
				{undoRedo}
				<ui.spacer />
				{keep}
				<ui.button kind="secondary" icon="refresh" disabled={keeping === lockKeys.length} onClick={() => shuffle()}>
					Shuffle
				</ui.button>
				{shuffleOne}
			</ui.row>
			<ui.box style={{ marginTop: 24 }}>{character3d(228)}</ui.box>
			<ui.text size="display" weight={600} maxLines={1} style={{ marginTop: 18, letterSpacing: "-.015em" }}>
				{name}
			</ui.text>
			{e.role ? (
				<ui.text tone="muted" maxLines={1} style={{ marginTop: 2 }}>
					{e.role}
				</ui.text>
			) : null}
			{playEvery}
			{actualSizes}
			{share()}
		</ui.column>
	);
	const pane = (
		<ui.column style={{ flex: 1, minWidth: 0, minHeight: 0 }}>
			<ui.row style={{ padding: "22 20 0 28", alignItems: "flex-start" }}>
				<ui.column style={{ flex: 1, minWidth: 0, gap: 3 }}>
					<ui.text size="title" weight={600} style={{ letterSpacing: "-.01em" }}>
						{name + "'s look"}
					</ui.text>
					<ui.text tone="muted">
						{draft
							? "Pick a character, then choose its colours and accessories."
							: `Choose how ${name} looks in threads, on the team and in the sidebar.`}
					</ui.text>
				</ui.column>
				<ui.iconButton icon="x" label="Close" onClick={cancel} />
			</ui.row>
			{tabRow(false)}
			<ui.column key={e.tab} style={{ flex: 1, minHeight: 0, overflowY: "auto", padding: "20 28", gap: 20 }}>
				{body}
			</ui.column>
			<ui.row align="center" gap="s2" style={{ padding: "14 28", borderTop: "1px solid divider" }}>
				<ui.text size="small" style={{ color: "text3", flex: 1, minWidth: 0 }} maxLines={1}>
					Changes show on the left as you make them.
				</ui.text>
				<ui.button kind="ghost" onClick={cancel}>
					Cancel
				</ui.button>
				<ui.button kind="primary" disabled={session.pending} onClick={save}>
					{action}
				</ui.button>
			</ui.row>
		</ui.column>
	);
	return (
		<ui.row trackPointer={enhancedUI || undefined} style={{ height: 700, minHeight: 0, flexShrink: 1, alignItems: "stretch", overflow: "hidden" }}>
			{stage}
			{pane}
		</ui.row>
	);
}
