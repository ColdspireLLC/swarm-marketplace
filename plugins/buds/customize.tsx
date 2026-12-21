// The studio: how a Bud looks, as a dialog over the page it was opened
// from. Its character beside what's chosen, moving in the mood previewed;
// its character, colours, face and extras in tabs. Opened for a Bud of the
// team (Save writes its profile) or on a look not saved anywhere yet, New
// Bud's (Use this look hands it back).
import { STATE_NAMES } from "./bot/doing";
import { ui, type Child, type Style } from "swarm";
import { read, write, type Team, type Profile } from "./team";
import { enhancedUI, avatar, thumbnail, portraitMark } from "./avatar";
import { run, session } from "./ui/parts";
import rules from "./rules.txt";
import presets from "./presets.txt";
import seasonal from "./seasonal.txt";

const spec = JSON.parse(rules);
const paints = ["#f85b9b", "#dc56d6", "#8941ed", "#4668ff", "#00adfa", "#04be9e", "#bbda08", "#ffcc29", "#ff765b"];
const labels = {
	shape: ["Bubble", "Trio", "Pillow", "Cloud", "Bloom", "Heart", "Butterfly", "Pear", "Daisy", "Pebble", "Diamond", "Star"],
	pet: ["Cat", "Bunny", "Frog", "Penguin", "Panda", "Bear", "Reindeer", "Fox", "Snowy owl", "Seal", "Husky", "Red panda"],
	eyes: ["Round", "Dashes", "Starry", "Shiny", "Tiny", "Bright", "Curious", "Happy", "Focused", "Lashes"],
	frames: ["None", "Round", "Square", "Shades", "Cat eye", "Oval", "Wayfarers", "Aviators", "Heart glasses", "Monocle", "Ski goggles"],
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
	],
	audioGear: ["None", "Headphones", "Earmuffs", "Studio headphones", "Earbuds", "Gaming headset"],
	charm: ["None", "Tiny duck", "Butterfly", "Mushroom", "Strawberry", "Cherries", "Holly", "Snowflake", "Peppermint"],
	ink: ["Auto", "Navy", "White"],
};
/** The order "Play every mood" goes through the states in. */
const cycleOrder = [0, 1, 12, 2, 8, 4, 5, 9, 6, 10, 15, 13, 14, 11, 7, 3];
const tabs = ["Character", "Colour", "Face", "Extras"] as const;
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
const fits: [string, string, string?][] = [
	["scale", "Size", "%"],
	["offsetX", "Left/right"],
	["offsetY", "Up/down"],
	["angle", "Tilt", "°"],
];
const headwear = (spec.choices.extra as number[]).filter((i) => ![1, 2, 11].includes(i));
const holidayColours: Record<string, Record<number, string>> = {
	extra: { 20: "#de2442", 21: "#12945d", 22: "#313457" },
	charm: { 6: "#ea2541", 7: "#85dcff", 8: "#de2442" },
	neck: { 23: "#de2442" },
};
const MAX_LOOKS = 8;
type Tab = (typeof tabs)[number];
const lookKeys = [...new Set<string>([...spec.look, ...Object.keys(spec.appearance)])];
const lookOf = (q: Profile) => Object.fromEntries(lookKeys.map((k) => [k, q[k]]));
const copy = <T,>(p: T): T => JSON.parse(JSON.stringify(p));

const outfits = JSON.parse(presets).map((q: Profile) => ({ ...spec.appearance, ...q })) as (Profile & { shape: number })[];
const seasons = (JSON.parse(seasonal) as { name: string; look: Record<string, unknown> }[]).map(({ name, look }) => ({
	name,
	look: { ...spec.appearance, ...look },
}));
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
	const q = { ...spec.appearance, ...spec.extras, ...copy(p) } as Profile;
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
		slot: "extra",
		tab: "Character",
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
	Object.assign(e, { id: "", draft: "", p: null, undo: [], redo: [], cycle: false });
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

export function registerStudio(changed: (t: Team) => void) {
	ui.overlay({
		id: "studio",
		title: "Look",
		width: 1080,
		bare: true,
		onClose: closeStudio,
		render: ({ args }) => (editing.open && editing.editor.p ? studio(args.compact === "1", changed) : null),
	});
}

function studio(compact: boolean, changed: (t: Team) => void): Child {
	const e = editing.editor;
	const p = e.p!;
	const draft = !e.id;
	const name = (e.name || "").trim() || (draft ? "Your Bud" : "This Bud");
	const interval = ui.format >= 40 ? Math.round(2000 / Number(p.speed || 1)) : 2000;
	const mode = e.cycle
		? cycleOrder[(cycleOrder.indexOf(e.mode) + Math.max(0, Math.floor((ui.now(interval) - e.start) / interval))) % cycleOrder.length]
		: e.mode;

	function record() {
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
		const q = from.pop();
		if (!q) return;
		to.push(lookOf(p));
		Object.assign(p, q);
		if (e.custom) e.hex = String(p[e.custom]);
	}
	const random = (count: number) => Math.floor(Math.random() * count);
	const locked = (i: number) => !!(Number(p.locks) & (1 << i));
	// The same six saved lock bits apply to both shuffle actions.
	function shuffle(only?: string) {
		const different = <T,>(choices: T[], current: unknown) => {
			const other = choices.filter((v) => v !== current);
			return other[random(other.length)];
		};
		const index = (key: string) =>
			different(
				Array.from({ length: spec.numbers[key][1] + 1 }, (_, i) => i),
				p[key],
			);
		const pick: Record<string, () => Record<string, unknown>> = {
			shape: () => ({ shape: index("shape") }),
			color: () => ({ color: different(paints, p.color) }),
			eyes: () => ({ eyes: index("eyes"), rightEye: -1 }),
			frames: () => ({ frames: index("frames") }),
			extra: () => ({
				extra: different(headwear, p.extra),
				neck: spec.choices.neck[random(spec.choices.neck.length)],
				charm: random(3) ? 0 : random(labels.charm.length),
				audioGear: random(4) ? 0 : random(labels.audioGear.length),
			}),
			accent: () => ({
				accent: different(paints, p.accent),
				charmColor: different(paints, p.charmColor),
				neckColor: different(paints, p.neckColor),
				audioColor: different(paints, p.audioColor),
			}),
		};
		const change = {};
		lockKeys.forEach(([k], i) => {
			if (!locked(i) && (!only || only === k)) Object.assign(change, pick[k]!());
		});
		set(change);
	}
	function cancel() {
		closeStudio();
		ui.hideOverlay("studio");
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
			const look = { ...lookOf(p), looks: p.looks ?? [], locks: Number(p.locks) || 0 };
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
			<ui.pressable
				key={title}
				label={title}
				tooltip={compact ? undefined : title}
				role="radio"
				checked={on}
				onClick={pick}
				style={tileStyle(on)}
			>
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
							<ui.text weight={on ? 550 : 400} style={{ color: on ? "text" : "text2" }}>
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
		const custom = !colors.includes(value);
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
	const saveLook = (
		<ui.button
			kind="ghost"
			size="sm"
			icon="plus"
			disabled={looks.length >= MAX_LOOKS}
			tooltip={looks.length >= MAX_LOOKS ? `${MAX_LOOKS} at most: remove one first` : undefined}
			onClick={() => {
				let n = 1;
				while (titles.has("Look " + n)) n++;
				p.looks = [...looks, { ...lookOf(p), title: "Look " + n }];
			}}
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
	function character(): Child {
		const all = outfits.map((q) =>
			tile(
				[...labels.shape, ...labels.pet][q.shape],
				p.shape === q.shape,
				() => {
					// The character comes as it's dressed: a new one replaces the look.
					if (p.shape !== q.shape) set(lookOf(initial({ ...q, name: p.name })));
				},
				thumbnail(q, false, "tile" + q.shape, "", picture),
			),
		);

		return (
			<>
				{looks.length
					? section("Saved", compact ? "hold one to remove it" : "right-click one to remove it", grid(savedTiles(), "saved"), saveLook)
					: null}
				{section("Characters", String(outfits.length), grid(all, "characters"), looks.length ? undefined : saveLook)}
				{section(
					"Seasonal",
					"an outfit over its character",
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
		);
	}
	function colour(): Child {
		return (
			<>
				{section("Colour", "its body", swatches("color", "Colour", palette))}
				{section("Second colour", "its face, belly and coat pattern", swatches("coat", "Second colour", seconds))}
				{section(
					"Marking colour",
					"its freckles, blush, stripes or stars",
					swatches("detail", "Marking colour", ["#e77862", ...seconds.slice(1)]),
				)}
			</>
		);
	}
	function face(): Child {
		return (
			<ui.column>
				{row(
					"Eyes",
					chips(
						"eyes",
						labels.eyes.map((_, i) => i),
						labels.eyes,
					),
					true,
				)}
				{row("Right eye", chips("rightEye", [-1, ...labels.eyes.map((_, i) => i)], ["Same as left", ...labels.eyes]))}
				{row("Mouth", chips("mouth", spec.choices.mouth, spec.choices.mouth))}
				{row("Eyebrows", chips("brows", spec.choices.brows, spec.choices.brows))}
				{row("Eye colour", chips("ink", spec.choices.ink, labels.ink))}
				{row("Markings", chips("mark", spec.choices.mark, spec.choices.mark))}
			</ui.column>
		);
	}
	// Where headwear, decorations, audio and neckwear sit, as rules.txt bounds them.
	function fit(): Child {
		const moved = fits.some(([k]) => Number(p[k]) !== Number(spec.appearance[k]));
		return section(
			"Fit",
			"headwear, decorations, audio and neckwear",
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
			["neck", "Neckwear", "neckColor", labels.extra, spec.choices.neck as number[]],
		] as const;
		const [slot, title, colour, names, options] = choices.find(([key]) => key === e.slot) ?? choices[0];
		const worn = !!(p.extra || p.charm || p.audioGear || p.neck);
		const reset = { extra: 0, neck: 0, frames: 0, audioGear: 0, charm: 0 };
		const items = options.map((i) => {
			const tint = holidayColours[slot]?.[i];
			const change = { [slot]: i, ...(tint && p[slot] !== i ? { [colour]: tint } : {}) };
			const q: Profile = { ...p, ...reset, ...change, offsetX: 0, offsetY: 0, scale: 100, angle: 0 };
			return tile(
				i ? names[i]! : "No " + title.toLowerCase(),
				p[slot] === i,
				() => set(change),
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
							e.custom = "";
						},
						(v) => v === e.slot,
					),
					saveLook,
				)}
				<ui.column gap="s3" key={slot}>
					{grid(items, slot, 7)}
					{p[slot] ? swatches(colour, title + " colour", [...paints, "#de2442", "#12945d", "#211e2b", "#a76440", "#fff6eb"]) : null}
				</ui.column>
				{worn ? section("Material", "all accessories except glasses", chips("finish", spec.choices.finish, spec.choices.finish)) : null}
				{worn ? fit() : null}
				{looks.length ? section("Saved outfits", undefined, grid(savedTiles(), "outfits")) : null}
				<ui.column>
					{row("Ears and horns", chips("crest", spec.choices.crest, spec.choices.crest), true)}
					{row("Tail", chips("tail", spec.choices.tail, spec.choices.tail))}
					{row("Coat pattern", chips("pattern", spec.choices.pattern, spec.choices.pattern))}
				</ui.column>
			</>
		);
	}
	const body = e.tab === "Colour" ? colour() : e.tab === "Face" ? face() : e.tab === "Extras" ? extras() : character();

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
	const character3d = (size: number) => (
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
					</ui.column>
					<ui.row style={{ padding: 3, gap: 3, borderRadius: "control", backgroundColor: "hover", flexShrink: 0 }}>
						{tabs.map((t) => {
							const on = e.tab === t;
							return (
								<ui.pressable
									key={t}
									role="tab"
									label={t}
									checked={on}
									onClick={() => {
										e.tab = t;
										e.custom = "";
									}}
									style={{
										flex: 1,
										height: 36,
										alignItems: "center",
										justifyContent: "center",
										borderRadius: "button",
										backgroundColor: on ? "bg" : "transparent",
										checked: { backgroundColor: "bg" },
									}}
								>
									<ui.text weight={on ? 600 : 450} style={{ color: on ? "text" : "text2" }}>
										{t}
									</ui.text>
								</ui.pressable>
							);
						})}
					</ui.row>
					<ui.column key={e.tab} style={{ gap: 20, flexShrink: 0 }}>
						{body}
					</ui.column>
				</ui.column>
			</ui.column>
		);
	}

	const stage = (
		<ui.column align="center" style={{ width: 380, flexShrink: 0, backgroundColor: "hover", padding: "22 24 20" }}>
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
							? "Pick its character and dress it: you can change it again any time."
							: `How ${name} looks everywhere: its thread, the team, the sidebar.`}
					</ui.text>
				</ui.column>
				<ui.iconButton icon="x" label="Close" onClick={cancel} />
			</ui.row>
			<ui.row gap="s1" style={{ padding: "14 28 0", borderBottom: "1px solid divider" }}>
				{tabs.map((t) => {
					const on = e.tab === t;
					return (
						<ui.pressable
							key={t}
							role="tab"
							label={t}
							checked={on}
							onClick={() => {
								e.tab = t;
								e.custom = "";
							}}
							style={{
								height: 36,
								padding: "0 10",
								alignItems: "center",
								justifyContent: "center",
								borderBottom: on ? "2px solid text" : "2px solid transparent",
								marginBottom: -1,
								checked: { backgroundColor: "transparent" },
								hover: { backgroundColor: "hover" },
							}}
						>
							<ui.text weight={on ? 550 : 400} style={{ color: on ? "text" : "text2" }}>
								{t}
							</ui.text>
						</ui.pressable>
					);
				})}
			</ui.row>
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
		<ui.row
			trackPointer={enhancedUI || undefined}
			style={{ height: 700, minHeight: 0, flexShrink: 1, alignItems: "stretch", overflow: "hidden" }}
		>
			{stage}
			{pane}
		</ui.row>
	);
}
