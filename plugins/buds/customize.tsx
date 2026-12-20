import { ui, type Child, type Style } from "swarm";
import { read, write, type Team, type Profile } from "./team";
import { setApproval, editsAllowed } from "./bindings";
import { enhancedUI, avatar, thumbnail } from "./avatar";
import { go, page, options, session, compose, run, sid } from "./workspace";
import rules from "./rules.txt";
import defaults from "./defaults.txt";
const spec = JSON.parse(rules);
const paints = ["#f85b9b", "#dc56d6", "#8941ed", "#4668ff", "#00adfa", "#04be9e", "#bbda08", "#ffcc29", "#ff765b"];
const labels = {
	shape: ["Bubble", "Trio", "Pillow", "Cloud", "Bloom", "Heart", "Butterfly", "Pear", "Daisy", "Pebble", "Diamond", "Star"],
	pet: ["Cat", "Bunny", "Frog", "Penguin", "Panda", "Bear", "Reindeer", "Fox", "Snowy owl", "Seal", "Husky", "Red panda"],
	eyes: ["Round", "Dashes", "Starry", "Shiny", "Tiny", "Bright", "Curious", "Happy", "Focused", "Lashes"],
	frames: ["None", "Round", "Square", "Shades", "Cat eye", "Oval", "Wayfarers"],
	extra: ["None", "Headphones", "Bow tie", "Beret", "Sprout", "Halo", "Ribbon", "Cap", "Beanie", "Flower", "Crown", "Scarf"],
};
const states = [
	"Idle",
	"Listening",
	"Thinking",
	"Done",
	"Researching",
	"Coding",
	"Waiting",
	"Sleeping",
	"Reading",
	"Testing",
	"Error",
	"Excited",
	"Curious",
	"Surprised",
	"Relieved",
	"Confused",
];
const lookKeys = [...new Set<string>([...spec.look, ...Object.keys(spec.appearance)])];
// The Bud being changed, as it's changed: each window's own (window), so
// one changed on a desktop isn't on the phone. One object (e) changed in
// place: a render that starts it for no window, before Swarm renders the
// page for each, starts no window's.
const editing = ui.store({ e: {
	id: "",
	pages: {} as Record<string, number>,
	hex: {} as Record<string, string>,
	start: 0,
	rev: -1,
	p: null as Profile | null,
	tab: "Profile",
	mode: 0,
	cycle: false,
	paused: false,
	lookTitle: "",
	undo: [] as Profile[],
	redo: [] as Profile[],
} }, { window: true, shallow: true });
const copy = <T,>(p: T): T => JSON.parse(JSON.stringify(p));

const outfits = (
	[
		[4, "#ffad18", 3, 1, 3, "#262436"],
		[0, "#04be9e", 5, 0, 1, "#262436"],
		[3, "#43a5ff", 2, 0, 0],
		[5, "#f65896", 1, 3, 0],
		[1, "#ffcd32", 7, 5, 2],
		[7, "#b6dc2d", 4, 0, 4, "#298d58"],
		[8, "#ac72f1", 6, 0, 9, "#f7e9de"],
		[10, "#e95164", 9, 0, 10, "#ffce37"],
		[2, "#7951ef", 5, 2, 0],
		[9, "#ff7b4f", 8, 0, 7, "#3b41e8"],
		[11, "#ffc533", 0, 0, 0],
		[6, "#cc51cc", 7, 0, 6, "#ffbb11"],
		[18, "#d5894c", 5, 0, 11, "#008b82"],
		[19, "#ff702d", 0, 0, 0],
		[20, "#c8d6ea", 5, 0, 0],
		[21, "#a6c8df", 1, 0, 8, "#f04159"],
		[22, "#62688d", 5, 0, 0],
		[23, "#cf522d", 0, 0, 0],
		[12, "#ff9131", 5, 0, 0],
		[14, "#76cf33", 0, 0, 2, "#372333"],
		[13, "#ffb6cb", 3, 0, 0],
		[15, "#325eb4", 0, 0, 0],
		[16, "#e0e2eb", 0, 0, 0],
		[17, "#c57844", 4, 0, 6, "#df5353"],
	] as [number, string, number, number, number, string?][]
).map(([shape, color, eyes, frames, extra, accent = "#262436"]) => ({
	...spec.appearance,
	shape,
	color,
	eyes,
	frames,
	extra,
	accent,
	rim: "#211e2b",
	ink: "auto",
}));
const seasons = (
	[
		["Spring", 13, "#ffc4c9", 9, "#fff6eb", 0],
		["Summer", 15, "#3951b1", 7, "#ff7057", 0],
		["Autumn", 19, "#f96b25", 3, "#853321", 2],
		["Winter", 18, "#d5894c", 0, "#282932", 11],
	] as [string, number, string, number, string, number][]
).map(([name, shape, color, extra, accent, neck]) => ({
	name,
	look: { ...outfits.find((q) => q.shape === shape), color, extra, accent, neck },
}));
const palette = ["#b4bbcd", "#00adfa", "#ffcc29", "#dc56d6", "#bbda08", "#f85b9b", "#8941ed", "#04be9e", "#ff765b", "#4668ff"];
function tileStyle(selected: boolean): Style {
	return {
		flex: 1,
		minWidth: 0,
		alignItems: "center",
		justifyContent: "center",
		borderRadius: 20,
		backgroundColor: selected ? "selected" : "transparent",
		hover: selected ? undefined : { backgroundColor: "hover" },
		transition: { colors: true, duration: 140 },
	};
}

function initial(p?: Profile) {
	const data = p
		? copy(p)
		: { ...JSON.parse(defaults)[1], name: "", role: "", instructions: "", shape: 0, color: "#9077ff", frames: 0, extra: 0 };
	return { ...spec.appearance, ...spec.extras, ...data } as Profile;
}
function init(t: Team, p?: Profile) {
	Object.assign(editing.e, {
		id: p ? sid(p) : "add",
		p: initial(p),
		rev: t.revision,
		pages: {},
		hex: {},
		paused: false,
		tab: p ? "Appearance" : "Profile",
		mode: 0,
		cycle: false,
		lookTitle: "",
		undo: [],
		redo: [],
	});
}
export function customize(t: Team, id: string, compact: boolean, changed: (t: Team) => void) {
	const original = t.profiles.find((p) => p.id === id);
	if (id !== "add" && !original) return page(<ui.text>This Bud is no longer in the team.</ui.text>);
	const e = editing.e;
	if (e.id !== id || !e.p) init(t, original);
	const p = e.p!;
	const mode =
		e.tab === "Motion" && e.cycle && !e.paused ? (e.mode + Math.floor((ui.now(2000) - e.start) / 2000)) % states.length : e.mode;
	function commit(profiles: Profile[]) {
		const saved = write({ revision: e.rev, profiles });
		changed(saved);
		e.id = "";
		go("team", "Your team", true);
	}
	function save() {
		return run(async () => {
			if (!p.name.trim()) throw Error("Choose a name first.");
			p.name = p.name.trim();
			commit(original ? t.profiles.map((q) => (q.id === id ? p : q)) : [...t.profiles, p]);
		});
	}
	const input = (k: string, title: string, multi = false) => (
		<ui.column gap="s2" key={k}>
			<ui.text weight={550}>{title}</ui.text>
			<ui.field
				value={String(p[k] ?? "")}
				multiline={multi}
				placeholder={title}
				style={multi ? { height: 98 } : undefined}
				onChange={(v) => {
					p[k] = v.slice(0, spec.text[k] || 5);
				}}
			/>
		</ui.column>
	);
	const toggle = (k: string, title: string) => (
		<ui.toggle
			key={k}
			label={title}
			checked={!!p[k]}
			onChange={(v) => {
				p[k] = v;
			}}
		/>
	);
	function record() {
		e.hex = {};
		e.undo = [...e.undo.slice(-15), copy(p)];
		e.redo = [];
	}
	const pick = (k: string, title: string, items?: string[], numeric = false) => {
		const values: (string | number)[] = items ? items.map((s, i) => (numeric ? i : s)) : spec.choices[k];
		return (
			<ui.row align="center" gap="s3" key={k}>
				<ui.text>{title}</ui.text>
				<ui.spacer />
				<ui.select
					label={title}
					value={String(p[k])}
					options={values.map((v, i) => ({ value: String(v), label: items?.[i] || String(v) }))}
					onChange={(v) => {
						record();
						p[k] = values.find((x) => String(x) === v);
					}}
				/>
			</ui.row>
		);
	};
	const number = (k: string, title: string) => {
		const [min, max, step] = spec.numbers[k];
		return (
			<ui.row key={k} gap="s3" align="center">
				<ui.text>{title}</ui.text>
				<ui.spacer />
				<ui.number
					label={title}
					value={Number(p[k])}
					min={min}
					max={max}
					step={step}
					onChange={(v) => {
						record();
						p[k] = v;
					}}
				/>
			</ui.row>
		);
	};
	const color = (k: string, title: string) => (
		<ui.column key={k} gap="s2">
			<ui.row align="center">
				<ui.text weight={550}>{title}</ui.text>
				<ui.spacer />
				<ui.field
					key={k}
					value={e.hex[k] ?? String(p[k])}
					placeholder="#rrggbb"
					width={110}
					onChange={(v) => {
						e.hex[k] = v;
						if (/^#[a-f0-9]{6}$/i.test(v)) {
							record();
							p[k] = v;
						}
					}}
				/>
			</ui.row>
			<ui.row wrap gap="s2">
				{[...new Set([String(p[k]), ...paints, "#d5894c", "#211e2b", "#fff0c9"])].map((c) => (
					<ui.pressable
						label={title + " " + c}
						role="radio"
						checked={c === p[k]}
						tooltip={c}
						key={c}
						onClick={() => {
							record();
							p[k] = c;
						}}
						style={{
							height: compact ? 36 : 27,
							width: compact ? 36 : 27,
							backgroundColor: c as `#${string}`,
							borderWidth: 1,
							borderColor: "edge",
							borderRadius: "full",
							alignItems: "center",
							justifyContent: "center",
						}}
					>
						{c === p[k] ? (
							<ui.box style={{ backgroundColor: "bg", borderRadius: "full", padding: 2 }}>
								<ui.icon icon="check" size="sm" />
							</ui.box>
						) : null}
					</ui.pressable>
				))}
			</ui.row>
		</ui.column>
	);
	const looks = (p.looks || []) as Record<string, unknown>[];
	const lockKeys = ["shape", "color", "eyes", "frames", "extra", "accent"];
	const random = (count: number) => Math.floor(Math.random() * count);
	function shuffle() {
		record();
		for (const [i, key] of lockKeys.entries())
			if (!(Number(p.locks) & (1 << i)))
				p[key] = key === "color" || key === "accent" ? paints[random(paints.length)] : random(spec.numbers[key][1] + 1);
	}
	function lookOf(q: Profile) {
		return Object.fromEntries(lookKeys.map((k) => [k, q[k]]));
	}
	function undo(from: Profile[], to: Profile[]) {
		const q = from.pop();
		if (q) {
			e.hex = {};
			to.push(copy(p));
			Object.assign(p, lookOf(q));
		}
	}

	function browse(title: string, values: (() => Child)[], count: number, first?: Child) {
		const total = Math.ceil(values.length / count),
			index = e.pages[title] || 0;
		const step = (d: number) => {
			e.pages[title] = (index + d + total) % total;
		};
		return (
			<ui.column gap="s3" key={title}>
				<ui.row align="center">
					<ui.text weight={550} style={{ fontSize: 16 }}>
						{title}
					</ui.text>
					<ui.spacer />
					{total > 1 ? (
						<>
							<ui.box style={{ transform: "rotate(180deg)" }}>
								<ui.iconButton icon="chevron-right" label={"Previous " + title} onClick={() => step(-1)} />
							</ui.box>
							<ui.iconButton icon="chevron-right" label={"Next " + title} onClick={() => step(1)} />
						</>
					) : null}
				</ui.row>
				<ui.row align="center" justify="between" gap="s1">
					{first}
					{values.slice(index * count, index * count + count).map((render) => render())}
				</ui.row>
			</ui.column>
		);
	}
	function tile(name: string, look: Profile, selected: boolean, apply: () => void) {
		return (
			<ui.pressable
				key={name}
				label={name}
				role="radio"
				checked={selected}
				tooltip={name}
				onClick={apply}
				style={{ ...tileStyle(selected), padding: 2 }}
			>
				{thumbnail(look)}
			</ui.pressable>
		);
	}
	function collection(pets: boolean) {
		const title = pets ? "Pets" : "Characters",
			group = pets ? outfits.slice(12) : outfits.slice(0, 12);
		return browse(
			title,
			group.map(
				(q) => () =>
					tile([...labels.shape, ...labels.pet][q.shape], { ...p, ...q }, p.shape === q.shape, () => {
						record();
						Object.assign(p, q);
					}),
			),
			4,
			<ui.pressable
				label={"Shuffle " + title}
				tooltip={"Shuffle " + title}
				onClick={() => {
					const look = group[random(group.length)];
					record();
					lockKeys.forEach((k, i) => {
						if (!(Number(p.locks) & (1 << i))) p[k] = look[k];
					});
				}}
				style={{ flex: 1, minWidth: 0, alignItems: "center", justifyContent: "center" }}
			>
				<ui.box
					style={{
						backgroundColor: "hover",
						borderRadius: "full",
						width: 54,
						height: 54,
						alignItems: "center",
						justifyContent: "center",
						hover: { backgroundColor: "selected" },
					}}
				>
					<ui.icon icon={pets ? "sparkle" : "wand"} size="md" />
				</ui.box>
			</ui.pressable>,
		);
	}
	function wardrobe(k: "frames" | "extra", title: string) {
		return browse(
			title,
			labels[k].map(
				(label, i) => () =>
					tile(title + " · " + label, { ...p, [k]: i }, p[k] === i, () => {
						record();
						p[k] = i;
					}),
			),
			4,
		);
	}
	function controls(): Child {
		switch (e.tab) {
			case "Appearance":
				return (
					<>
						{browse(
							"Colors",
							palette.map((c) => () => (
								<ui.pressable
									key={c}
									label={"Body color " + c}
									role="radio"
									checked={p.color === c}
									onClick={() => {
										record();
										p.color = c;
									}}
									style={{ ...tileStyle(p.color === c), height: 84 }}
								>
									<ui.box
										style={{
											height: 72,
											width: 72,
											borderRadius: "full",
											borderWidth: 20,
											borderColor: c as `#${string}`,
											alignItems: "center",
											justifyContent: "center",
											media: [
												{ maxWidth: 830, style: { height: 54, width: 54, borderWidth: 16 } },
												{ maxWidth: 380, style: { height: 38, width: 38, borderWidth: 11 } },
											],
										}}
									>
										{p.color === c ? <ui.icon icon="check" /> : null}
									</ui.box>
								</ui.pressable>
							)),
							5,
						)}
						{collection(false)}
						{collection(true)}
					</>
				);
			case "Edit look":
				return (
					<>
						{pick("shape", "Character", [...labels.shape, ...labels.pet], true)}
						{color("color", "Body color")}
						{pick("pattern", "Pattern")}
						{p.pattern !== "Solid" ? color("coat", "Coat color") : null}
						{pick("eyes", "Eyes", labels.eyes, true)}
						<ui.row align="center">
							<ui.text>Right eye</ui.text>
							<ui.spacer />
							<ui.select
								label="Right eye"
								value={String(p.rightEye)}
								options={["Match", ...labels.eyes].map((label, i) => ({ label, value: String(i - 1) }))}
								onChange={(v) => {
									record();
									p.rightEye = Number(v);
								}}
							/>
						</ui.row>
						{pick("ink", "Eye color")}
						{pick("mouth", "Mouth")}
						{pick("brows", "Brows")}
						{pick("crest", "Ears and horns")}
						{pick("tail", "Tail")}
						{pick("mark", "Markings")}
						{color("detail", "Detail color")}
						<ui.text weight={600}>Keep when shuffling</ui.text>
						<ui.row gap="s3" wrap>
							{lockKeys.map((k, i) => (
								<ui.checkbox
									key={k}
									label={k}
									checked={!!(Number(p.locks) & (1 << i))}
									onChange={() => {
										p.locks = Number(p.locks) ^ (1 << i);
									}}
								/>
							))}
						</ui.row>
					</>
				);
			case "Wardrobe":
				return (
					<>
						{wardrobe("frames", "Glasses")}
						{color("rim", "Frames")}
						{wardrobe("extra", "Accessories")}
						{color("accent", "Accessory color")}
						<ui.row align="center">
							<ui.text>Neckwear</ui.text>
							<ui.spacer />
							<ui.select
								label="Neckwear"
								value={String(p.neck)}
								options={[0, 2, 11].map((i) => ({ value: String(i), label: labels.extra[i] }))}
								onChange={(v) => {
									record();
									p.neck = Number(v);
								}}
							/>
						</ui.row>
						{color("neckColor", "Neckwear color")}
						{browse(
							"Seasonal looks",
							seasons.map(
								({ name, look }) =>
									() =>
										tile(name, { ...p, ...look }, Object.entries(look).every(([k, value]) => p[k] === value), () => {
											record();
											Object.assign(p, look);
										}),
							),
							4,
						)}
						{number("offsetX", "Horizontal offset")}
						{number("offsetY", "Vertical offset")}
						{number("angle", "Angle")}
						{number("scale", "Scale")}
						<ui.divider />
						<ui.text weight={600}>Saved looks</ui.text>
						{looks.map((q, i) => (
							<ui.row align="center" key={i} gap="s2">
								{avatar({ ...p, ...q }, 42, 0, false)}
								<ui.button
									kind="ghost"
									onClick={() => {
										record();
										Object.assign(p, lookOf({ ...initial(), ...q }));
									}}
								>
									{String(q.title || "Look " + (i + 1))}
								</ui.button>
								<ui.spacer />
								<ui.iconButton
									label="Favorite look"
									icon={q.favorite ? "heart" : "star"}
									onClick={() => {
										q.favorite = !q.favorite;
									}}
								/>
								<ui.iconButton
									label="Remove look"
									icon="trash"
									onClick={() => {
										p.looks = looks.filter((x) => x !== q);
									}}
								/>
							</ui.row>
						))}
						<ui.row gap="s2">
							<ui.field
								grow={1}
								value={e.lookTitle}
								placeholder="Name this look"
								onChange={(v) => {
									e.lookTitle = v.slice(0, 32);
								}}
							/>
							<ui.button
								disabled={looks.length >= 8}
								icon="plus"
								onClick={() => {
									p.looks = [...looks, { ...lookOf(p), title: e.lookTitle || "Look " + (looks.length + 1) }];
									e.lookTitle = "";
								}}
							>
								Save look
							</ui.button>
						</ui.row>
					</>
				);
			case "Motion":
				return (
					<>
						{pick("temper", "Personality")}
						{number("speed", "Animation speed")}
						{enhancedUI ? toggle("tracking", "Follow pointer") : null}
						{toggle("celebrate", "Celebration sparkles")}
						{toggle("sound", "Reaction sounds")}
						<ui.button
							icon={e.cycle ? "pause" : "play"}
							onClick={() => {
								e.mode = mode;
								e.start = Date.now();
								e.cycle = !e.cycle;
								e.paused = false;
							}}
						>
							{e.cycle ? "Stop cycle" : "Play full cycle"}
						</ui.button>
						<ui.row gap="s2" wrap>
							{states.map((name, i) => (
								<ui.button
									key={i}
									kind={mode === i ? "primary" : "ghost"}
									onClick={() => {
										e.cycle = false;
										e.mode = i;
										if (p.sound) ui.playSound("completion.wav", { volume: 0.3 });
									}}
								>
									{name}
								</ui.button>
							))}
						</ui.row>
					</>
				);
			case "Behavior":
				return (
					<>
						{pick("tone", "Tone")}
						{input("rules", "Working rules", true)}
						{input("tools", "Preferred tools")}
						{input("memory", "Private memory", true)}
						<ui.text tone="muted">Future sessions with this Bud can use these notes across projects.</ui.text>
						{toggle("plan", "Planning skill")}
						{toggle("review", "Review skill")}
						{toggle("signal", "Show activity")}
						{toggle("consult", "Consult partner")}
						<ui.select
							label="Partner"
							options={[{ value: "", label: "No partner" }, ...options(t.profiles.filter((v) => v.id !== id))]}
							value={String(p.partner || "")}
							onChange={(v) => {
								p.partner = v;
							}}
						/>
					</>
				);
			case "Preferences":
				return (
					<>
						<ui.text weight={600}>Provider for new threads</ui.text>
						<ui.select
							label="Provider"
							kind="field"
							options={[
								{ value: "", label: "Project default" },
								...session.providers.map((v) => ({ value: v.id, label: v.name })),
							]}
							value={String(p.provider || "")}
							onChange={(v) => {
								p.provider = v;
								p.model = "";
							}}
						/>
						{input("model", "Model override")}
						{pick("checkin", "Check-in days")}
						{input("at", "Local time (HH:mm)")}
						<ui.text tone="muted">
							Changing the schedule clears the current routine. Set the task in Routines after saving.
						</ui.text>
						{original ? (
							<ui.toggle
								label="Allow edits for new individual threads"
								checked={editsAllowed(original)}
								onChange={(v) =>
									run(async () => {
										if (
											v &&
											!(await ui.confirm({
												title: "Allow edits for " + original.name + "?",
												text: "New individual threads can edit without asking in any project. This permission takes effect immediately.",
												action: "Allow edits",
												danger: true,
											}))
										)
											return;
										if (read().profiles.some((q) => q.id === id)) setApproval(original, v ? "edits" : "ask");
									})
								}
							/>
						) : null}
					</>
				);
			default:
				return (
					<>
						{input("name", "Name")}
						{input("role", "Role")}
						{input("instructions", "Instructions", true)}
						{original ? (
							<>
								<ui.divider />
								<ui.row gap="s2" wrap>
									<ui.button icon="message" kind="secondary" onClick={() => compose([id])}>
										Message
									</ui.button>
									<ui.button
										icon="copy"
										disabled={t.profiles.length >= 24}
										onClick={() =>
											run(async () => {
												const q: Profile = { ...p, name: p.name.slice(0, 22) + " copy" };
												delete q.id;
												commit([...t.profiles, q]);
											})
										}
									>
										Duplicate
									</ui.button>
									<ui.spacer />
									<ui.button
										kind="danger"
										disabled={t.profiles.length < 2}
										onClick={() =>
											run(async () => {
												if (
													await ui.confirm({
														title: "Remove " + original.name + "?",
														text: "This clears the Bud’s assignments, routine and notes. Existing threads remain available in Swarm.",
														action: "Remove",
														danger: true,
													})
												)
													commit(
														t.profiles.filter((q) => q.id !== id).map((q) => (q.partner === id ? { ...q, partner: "" } : q)),
													);
											})
										}
									>
										Remove
									</ui.button>
								</ui.row>
							</>
						) : null}
					</>
				);
		}
	}

	const tab = (name: string) => (
		<ui.button
			kind={e.tab === name ? "soft" : "ghost"}
			onClick={() => {
				e.tab = name;
			}}
		>
			{name}
		</ui.button>
	);
	const gallery = e.tab === "Appearance";
	const preview = (
		<ui.column
			align="center"
			gap="s2"
			style={{
				backgroundColor: "hover",
				padding: compact ? 10 : 20,
				width: compact ? "100%" : "40%",
				justifyContent: "center",
				media: [{ maxWidth: 730, style: { width: "100%", padding: 10 } }],
			}}
		>
			<ui.row align="center" style={{ width: "100%" }}>
				<ui.iconButton icon="undo" label="Undo" disabled={!e.undo.length} onClick={() => undo(e.undo, e.redo)} />
				<ui.iconButton icon="redo" label="Redo" disabled={!e.redo.length} onClick={() => undo(e.redo, e.undo)} />
				<ui.iconButton
					icon={e.paused ? "play" : "pause"}
					label={e.paused ? "Play" : "Pause"}
					onClick={() => {
						e.mode = mode;
						e.start = Date.now();
						e.paused = !e.paused;
					}}
				/>
				<ui.spacer />
				<ui.iconButton
					label="Close"
					icon="x"
					onClick={() => {
						e.id = "";
						go("team", "Your team", true);
					}}
				/>
			</ui.row>
			<ui.spacer />
			<ui.box
				style={{
					alignItems: "center",
					gap: 10,
					flexDirection: compact ? "row-reverse" : "column",
					media: [{ maxWidth: 730, style: { flexDirection: "row-reverse" } }],
				}}
			>
				<ui.column align="center" gap="s2" style={{ minWidth: 0, flexShrink: 1 }}>
					<ui.text weight={700} style={{ fontSize: compact ? 24 : 40, media: [{ maxWidth: 730, style: { fontSize: 24 } }] }}>
						{p.name || "New Bud"}
					</ui.text>
					{p.name ? <ui.text tone="muted">{"@" + p.name}</ui.text> : null}
					<ui.box style={{ backgroundColor: "hover", padding: 4, paddingLeft: 12, paddingRight: 12, borderRadius: "full" }}>
						<ui.text size="small">{String(p.temper)}</ui.text>
					</ui.box>
				</ui.column>
				<ui.pressable
					label={"Preview " + [...labels.shape, ...labels.pet][Number(p.shape)]}
					tooltip="Next expression"
					onClick={() => {
						e.cycle = false;
						e.mode = (mode + 1) % states.length;
					}}
				>
					{avatar(p, compact ? 148 : 254, mode, !e.paused)}
				</ui.pressable>
			</ui.box>
			{e.tab === "Motion" ? (
				<ui.select
					label="Expression"
					value={String(mode)}
					options={states.map((label, i) => ({ label, value: String(i) }))}
					onChange={(v) => {
						e.cycle = false;
						e.mode = Number(v);
					}}
				/>
			) : null}
			<ui.spacer />
			<ui.row wrap justify="center">
				{tab("Edit look")}
				{tab("Wardrobe")}
				<ui.button icon="sparkle" kind="ghost" onClick={shuffle}>
					Shuffle
				</ui.button>
			</ui.row>
			<ui.pressable
				label="Save changes"
				disabled={e.rev !== t.revision || session.pending}
				onClick={save}
				style={{
					width: "94%",
					backgroundColor: "text",
					borderRadius: "full",
					height: 44,
					alignItems: "center",
					justifyContent: "center",
					hover: { opacity: 0.88 },
				}}
			>
				<ui.text weight={550} style={{ color: "bg" }}>
					Save changes
				</ui.text>
			</ui.pressable>
		</ui.column>
	);
	const form = (
		<ui.column
			style={{
				minWidth: 0,
				flex: compact ? undefined : 1,
				padding: compact ? 12 : 24,
				gap: gallery ? 38 : 14,
				overflowY: compact ? undefined : "auto",
				media: [{ maxWidth: 730, style: { padding: 12, gap: 14, flex: "none", overflowY: "visible" } }],
			}}
		>
			<ui.row align="center" wrap>
				{gallery ? (
					<ui.text weight={700} style={{ fontSize: 24 }}>
						Customize your bot
					</ui.text>
				) : (
					<>
						{tab("Appearance")}
						<ui.text weight={600} size="title">
							{e.tab}
						</ui.text>
					</>
				)}
				<ui.spacer />
				{e.tab !== "Motion" ? tab("Motion") : null}
				<ui.menu label="" tooltip="Settings" icon="settings" kind="ghost">
					{["Profile", "Behavior", "Preferences"].map((name) => (
						<ui.item
							key={name}
							label={name}
							onClick={() => {
								e.tab = name;
							}}
						/>
					))}
					<ui.item label="Reset" onClick={() => init(t, original)} />
				</ui.menu>
			</ui.row>
			{e.rev !== t.revision ? (
				<ui.text tone="amber">The team changed elsewhere. Reset to load the latest settings.</ui.text>
			) : null}
			{controls()}
		</ui.column>
	);
	return (
		<ui.column
			trackPointer={enhancedUI || undefined}
			style={{ flex: 1, minHeight: 0, overflowY: "auto", alignItems: "center", padding: compact ? 4 : 14 }}
		>
			<ui.box
				style={{
					width: "100%",
					maxWidth: 1060,
					flexDirection: compact ? "column-reverse" : "row",
					height: compact ? undefined : 610,
					borderWidth: 1,
					borderColor: "edge",
					borderRadius: 22,
					overflow: "hidden",
					media: [{ maxWidth: 730, style: { flexDirection: "column-reverse", height: "auto" } }],
				}}
			>
				{form}
				{preview}
			</ui.box>
		</ui.column>
	);
}
