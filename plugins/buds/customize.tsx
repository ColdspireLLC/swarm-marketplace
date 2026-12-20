import { ui, type Child, type Style } from "swarm";
import { templates, duplicate, without, read, write, type Team, type Profile } from "./team";
import { setApproval, editsAllowed } from "./bindings";
import { enhancedUI, avatar, thumbnail } from "./avatar";
import { go, page, options, session, compose, run, sid, accentAction } from "./workspace";
import rules from "./rules.txt";
import presets from "./presets.txt";
import seasonal from "./seasonal.txt";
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
const cycleOrder = [0, 1, 12, 2, 8, 4, 5, 9, 6, 10, 15, 13, 14, 11, 7, 3];
const lookKeys = [...new Set<string>([...spec.look, ...Object.keys(spec.appearance)])];
// The Bud a window is changing, as it's changed, and the studio it has open
// for it: each window's own, so one changed on a desktop isn't on the phone.
const editing = ui.store(
	{
		editor: {
			id: "",
			pages: {} as Record<string, number>,
			hex: {} as Record<string, string>,
			start: 0,
			rev: -1,
			p: null as Profile | null,
			tab: "Profile",
			part: "shape" as "shape" | "eyes" | "frames" | "extra",
			neckPicker: false,
			custom: false,
			expanded: false,
			mode: 0,
			trigger: 0,
			cycle: false,
			paused: false,
			lookTitle: "",
			undo: [] as Record<string, unknown>[],
			redo: [] as Record<string, unknown>[],
		},
		studioID: "",
		snapshot: undefined as Profile | undefined,
		embedded: false,
	},
	{ window: true, shallow: true },
);
const copy = <T,>(p: T): T => JSON.parse(JSON.stringify(p));

const outfits = JSON.parse(presets).map((q: Profile) => ({ ...spec.appearance, ...q })) as (Profile & { shape: number })[];
const seasons = (JSON.parse(seasonal) as { name: string; look: Record<string, unknown> }[]).map(({ name, look }) => ({
	name,
	look: { ...spec.appearance, ...look },
}));
const palette = [
	"#b4bbcd",
	"#00adfa",
	"#ffcc29",
	"#dc56d6",
	"#bbda08",
	"#f85b9b",
	"#8941ed",
	"#04be9e",
	"#ff765b",
	"#4668ff",
	"#ffad18",
	"#252538",
	"#a76440",
];
function tileStyle(selected: boolean): Style {
	return {
		flex: 1,
		minWidth: 0,
		alignItems: "center",
		justifyContent: "center",
		borderRadius: 20,
		backgroundColor: selected ? "color-mix(in srgb, text 7%, bg)" : "transparent",
		hover: selected ? undefined : { backgroundColor: "hover" },
		transition: { colors: true, duration: 140 },
	};
}

function initial(p?: Profile) {
	const data = p ? copy(p) : { ...templates[1], name: "", role: "", instructions: "", shape: 0, color: "#9077ff", frames: 0, extra: 0 };
	const q = { ...spec.appearance, ...spec.extras, ...data } as Profile;
	if (!q.neck && (q.extra === 2 || q.extra === 11)) Object.assign(q, { neck: q.extra, neckColor: q.accent, extra: 0, accent: "#262436" });
	return q;
}
function init(t: Team, p?: Profile, template?: Profile) {
	Object.assign(editing.editor, {
		id: p ? sid(p) : "add" + (template?.name || ""),
		p: initial(p || template),
		rev: t.revision,
		pages: {},
		hex: {},
		paused: false,
		tab: p ? "Appearance" : "Profile",
		part: "shape",
		neckPicker: false,
		custom: false,
		expanded: false,
		mode: 0,
		cycle: false,
		lookTitle: "",
		undo: [],
		redo: [],
	});
}
function closeStudio(cancel: boolean) {
	if (!editing.studioID) return;
	if (cancel && editing.snapshot) editing.editor.p = editing.snapshot;
	if (!editing.embedded) editing.editor.id = "";
	editing.studioID = "";
	editing.snapshot = undefined;
	editing.embedded = false;
}
export function openStudio(t: Team, id: string, keepDraft = false, tab: "Appearance" | "Preferences" = "Appearance") {
	const p = t.profiles.find((q) => q.id === id);
	if (!keepDraft) init(t, p);
	editing.embedded = keepDraft;
	editing.studioID = id;
	editing.snapshot = keepDraft && editing.editor.p ? copy(editing.editor.p) : undefined;
	Object.assign(editing.editor, {
		tab,
		mode: 0,
		cycle: false,
		expanded: false,
		paused: false,
		undo: [],
		redo: [],
		pages: {},
		hex: {},
	});
	ui.showOverlay("studio");
}
export function registerStudio(changed: (t: Team) => void) {
	ui.font({ family: "Studio Heading", src: "fonts/DejaVuSans-Bold.ttf" });
	ui.overlay({
		id: "studio",
		title: "Customize your bot",
		width: 1120,
		radius: 28,
		bare: true,
		onClose: () => closeStudio(true),
		render: ({ args }) =>
			editing.studioID ? customize(read(), editing.studioID, args.compact === "1", changed, undefined, "studio") : null,
	});
}
export function customize(
	t: Team,
	id: string,
	compact: boolean,
	changed: (t: Team) => void,
	template?: Profile,
	surface: "studio" | "profile" | "header" = "profile",
) {
	const studio = surface === "studio";
	const original = t.profiles.find((p) => p.id === id);
	if (id !== "add" && !original) return page(<ui.text>This Bud is no longer in the team.</ui.text>);
	const e = editing.editor;
	if (!studio && (e.id !== (original ? id : "add" + (template?.name || "")) || !e.p)) init(t, original, template);
	const p = e.p!;
	const interval = ui.format >= 40 ? Math.round(2000 / Number(p.speed || 1)) : 2000;
	const mode =
		e.tab === "Motion" && e.cycle && !e.paused
			? cycleOrder[(cycleOrder.indexOf(e.mode) + Math.max(0, Math.floor((ui.now(interval) - e.start) / interval))) % cycleOrder.length]
			: e.mode;
	function commit(profiles: Profile[]) {
		const saved = write({ revision: e.rev, profiles });
		if (studio) {
			closeStudio(false);
			ui.hideOverlay("studio");
		}
		changed(saved);
		e.id = "";
		if (!studio || !profiles.length) go(t.profiles.length && profiles.length ? "team" : "new", "Buds", true);
	}
	function save() {
		return run(async () => {
			if (studio && editing.embedded) {
				closeStudio(false);
				ui.hideOverlay("studio");
				ui.update();
				return;
			}
			if (!p.name.trim()) {
				e.tab = "Profile";
				e.expanded = false;
				throw Error("Choose a name first.");
			}
			p.name = p.name.trim();
			commit(original ? t.profiles.map((q) => (q.id === id ? p : q)) : [...t.profiles, p]);
		});
	}
	if (surface === "header")
		return (
			<ui.row align="center" gap="s2">
				{compact ? null : (
					<ui.button
						kind="ghost"
						onClick={() => {
							e.id = "";
							go(t.profiles.length ? "team" : "new", "Buds", true);
						}}
					>
						Cancel
					</ui.button>
				)}
				{accentAction("Save changes", save, session.pending || e.rev !== t.revision, undefined, true)}
			</ui.row>
		);
	const input = (k: string, title: string, multi = false) => (
		<ui.column gap="s2" key={k}>
			<ui.text weight={550}>{title}</ui.text>
			<ui.field
				value={String(p[k] ?? "")}
				multiline={multi}
				placeholder={title}
				style={
					studio
						? multi
							? { height: 98 }
							: undefined
						: { height: multi ? 102 : 39, borderWidth: 1, borderColor: "border", borderRadius: "control", backgroundColor: "raised" }
				}
				onChange={(v) => {
					p[k] = v.slice(0, spec.text[k] || 5);
				}}
			/>
		</ui.column>
	);
	const toggle = (k: string, title: string) =>
		!studio ? (
			<ui.row align="center" style={{ minHeight: 24 }}>
				<ui.checkbox
					label={title}
					checked={!!p[k]}
					onChange={(v) => {
						p[k] = v;
					}}
				/>
			</ui.row>
		) : (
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
		e.undo = [...e.undo.slice(-15), lookOf(p)];
		e.redo = [];
	}
	const pick = (k: string, title: string, items?: string[], numeric = false) => {
		const values: (string | number)[] = items ? items.map((s, i) => (numeric ? i : s)) : spec.choices[k];
		return (
			<ui.column gap="s2" key={k}>
				<ui.text>{title}</ui.text>

				<ui.select
					kind="field"
					label={title}
					value={String(p[k])}
					options={values.map((v, i) => ({ value: String(v), label: items?.[i] || String(v) }))}
					onChange={(v) => {
						record();
						p[k] = values.find((x) => String(x) === v);
					}}
				/>
			</ui.column>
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
			if (!(Number(p.locks) & (1 << i))) {
				if (key === "extra") {
					p.extra = [0, 1, 3, 4, 5, 6, 7, 8, 9, 10][random(10)];
					p.neck = [0, 2, 11][random(3)];
				} else p[key] = key === "color" || key === "accent" ? paints[random(paints.length)] : random(spec.numbers[key][1] + 1);
			}
	}
	function lookOf(q: Profile) {
		return Object.fromEntries(lookKeys.map((k) => [k, q[k]]));
	}
	function undo(from: typeof e.undo, to: typeof e.redo) {
		const q = from.pop();
		if (q) {
			e.hex = {};
			to.push(lookOf(p));
			Object.assign(p, q);
		}
	}

	function browse(title: string, values: (() => Child)[], count: number, peek: (index: number) => Child, first?: Child) {
		const total = Math.ceil(values.length / count),
			index = e.pages[title] || 0;
		const next = (index + 1) * count;
		const step = (d: number) => {
			e.pages[title] = Math.min(total - 1, Math.max(0, index + d));
		};
		return (
			<ui.column key={title} style={{ gap: 9 }}>
				<ui.row align="center" style={{ height: 30, paddingRight: compact ? 0 : 28 }}>
					<ui.text weight={400} style={{ fontSize: 18, letterSpacing: "-.025em" }}>
						{title}
					</ui.text>
					<ui.spacer />
					<ui.box style={{ transform: "rotate(180deg)" }}>
						<ui.iconButton
							icon="chevron-right"
							disabled={!index}
							label={"Previous " + title}
							onClick={() => step(-1)}
							style={{ width: 36 }}
						/>
					</ui.box>
					<ui.iconButton
						icon="chevron-right"
						disabled={index === total - 1}
						label={"Next " + title}
						onClick={() => step(1)}
						style={{ width: 36 }}
					/>
				</ui.row>
				<ui.box style={{ overflow: "hidden", position: "relative" }}>
					<ui.row align="center" style={{ gap: 8, width: "92%", media: [{ maxWidth: 1050, style: { width: "100%", gap: 4 } }] }}>
						{first}
						{values.slice(index * count, next).map((render) => render())}
						{Array.from({ length: Math.max(0, next - values.length) }, (_, i) => (
							<ui.box key={"space" + i} style={{ flex: 1 }} />
						))}
					</ui.row>
					{next < values.length ? (
						<ui.box
							style={{
								position: "absolute",
								left: "93%",
								top: 0,
								bottom: 0,
								width: "17.4%",
								alignItems: "center",
								justifyContent: "center",
								pointerEvents: "none",
								media: [{ maxWidth: 1050, style: { display: "none" } }],
							}}
						>
							{peek(next)}
							<ui.box
								style={{
									position: "absolute",
									left: 0,
									top: 0,
									bottom: 0,
									width: "41%",
									backgroundImage: "linear-gradient(to right, transparent, bg)",
								}}
							/>
						</ui.box>
					) : null}
				</ui.box>
			</ui.column>
		);
	}
	function ring(c: string) {
		return (
			<ui.box
				style={{
					height: 85,
					width: 85,
					borderRadius: "full",
					borderWidth: 25,
					borderColor: c as `#${string}`,
					alignItems: "center",
					justifyContent: "center",
					media: [
						{ maxWidth: 1050, style: { height: 70, width: 70, borderWidth: 21 } },
						{ maxWidth: 920, style: { height: 54, width: 54, borderWidth: 16 } },
						{ maxWidth: 380, style: { height: 38, width: 38, borderWidth: 11 } },
					],
				}}
			/>
		);
	}
	function tile(name: string, look: Profile, selected: boolean, apply: () => void, preset = "", large = false, part = "") {
		return (
			<ui.pressable
				key={name}
				label={name}
				role="radio"
				checked={selected}
				tooltip={name}
				onClick={apply}
				style={{ ...tileStyle(selected), padding: large ? 2 : 0 }}
			>
				{thumbnail(look, large, preset, part)}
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
					tile(
						[...labels.shape, ...labels.pet][q.shape],
						{ ...p, ...q },
						Object.keys(q).every((k) => p[k] === q[k]),
						() => {
							record();
							Object.assign(p, q);
						},
						"tile" + q.shape,
					),
			),
			4,
			(i) => thumbnail(group[i], false, "tile" + group[i].shape),
			<ui.pressable
				label={pets ? "Customize a pet" : "Create a character"}
				onClick={() => {
					if (Number(p.shape) >= 12 !== pets) {
						record();
						if (pets) Object.assign(p, group[0]);
						else p.shape = 0;
					}
					openTab("Edit look");
				}}
				style={{ flex: 1, minWidth: 0, alignItems: "center", justifyContent: "center" }}
			>
				<ui.box
					style={{
						backgroundColor: "hover",
						borderRadius: "full",
						width: 85,
						height: 85,
						media: [
							{ maxWidth: 965, style: { width: 54, height: 54 } },
							{ maxWidth: 380, style: { width: 38, height: 38 } },
						],
						alignItems: "center",
						justifyContent: "center",
						hover: { backgroundColor: "selected" },
					}}
				>
					<ui.icon
						icon={pets ? "sparkle" : "wand"}
						style={{
							width: 33,
							height: 33,
							color: "text",
							media: [
								{ maxWidth: 920, style: { width: 22, height: 22 } },
								{ maxWidth: 380, style: { width: 16, height: 16 } },
							],
						}}
					/>
				</ui.box>
			</ui.pressable>,
		);
	}
	function openTab(name: string) {
		e.tab = name;
		e.expanded = false;
		e.custom = false;
		e.neckPicker = false;
		if (name === "Edit look") e.part = "shape";
		if (name !== "Motion") {
			e.cycle = false;
			e.mode = 0;
		}
	}
	const parts = { shape: Number(p.shape) >= 12 ? "Pet" : "Shape", eyes: "Eyes", frames: "Glasses", extra: "Accessories" };
	function visualChoices() {
		const k = e.part;
		const pet = k === "shape" && Number(p.shape) >= 12;
		const values = pet ? outfits.slice(12).map((q) => q.shape) : labels[k].map((_, i) => i);
		const name = (i: number) => (pet ? labels.pet[i - 12] : labels[k][i]);
		return (
			<ui.box
				key={k}
				style={{ display: "grid", gridTemplateColumns: 4, gap: 8, media: [{ maxWidth: 470, style: { gridTemplateColumns: 3 } }] }}
			>
				{values.map((i) => {
					const neck = k === "extra" && (i === 2 || i === 11);
					const update = neck
						? { neck: i }
						: k === "extra" && !i
							? { extra: 0, neck: 0 }
							: k === "eyes"
								? { eyes: i, rightEye: -1 }
								: { [k]: i };
					const selected = neck ? p.neck === i : k === "extra" && !i ? !p.extra && !p.neck : p[k] === i;
					const preview: Profile = { ...p, ...update };
					if (pet) Object.assign(preview, { extra: 0, eyes: 0, rightEye: -1, frames: 0 });
					if (k === "extra") Object.assign(preview, { extra: i, neck: 0, accent: neck ? p.neckColor : p.accent });
					if (k === "shape" && !pet) preview.crest = "None";
					return tile(
						name(i),
						preview,
						selected,
						() => {
							record();
							e.neckPicker = neck;
							Object.assign(p, update);
							if (neck && selected) p.neck = 0;
						},
						"",
						true,
						pet ? "" : k,
					);
				})}
			</ui.box>
		);
	}
	function swatches() {
		const k =
			e.part === "eyes" ? "ink" : e.part === "frames" ? "rim" : e.part === "extra" ? (e.neckPicker ? "neckColor" : "accent") : "color";
		const colors: string[] = k === "ink" ? spec.choices.ink : k === "color" ? paints : [...paints, "#211e2b", "#a76440"];
		const custom = k !== "ink" && !colors.includes(String(p[k]));
		return (
			<ui.column gap="s2">
				{e.custom && k !== "ink" ? color(k, "Custom color") : null}
				<ui.row
					align="center"
					gap="s2"
					style={{
						justifyContent: k === "ink" ? "space-around" : "space-between",
						borderColor: "edge",
						borderWidth: 1,
						borderRadius: "full",
						padding: 10,
					}}
				>
					{[...colors, ...(k === "ink" ? [] : ["+"])].map((c) => {
						const selected = c === "+" ? custom : p[k] === c;
						return (
							<ui.pressable
								key={c}
								label={c === "+" ? "Custom color" : parts[e.part] + " " + c}
								tooltip={c === "+" ? "Custom color" : c}
								role="radio"
								checked={selected}
								onClick={() => {
									if (c === "+") {
										e.custom = !e.custom;
										return;
									}
									e.custom = false;
									record();
									p[k] = c;
								}}
								style={{
									flex: 1,
									maxWidth: 46,
									aspectRatio: 1,
									borderRadius: "full",
									borderWidth: 1,
									borderColor: "edge",
									backgroundColor: c === "auto" || (c === "+" && !custom) ? "hover" : ((c === "+" ? String(p[k]) : c) as `#${string}`),
									alignItems: "center",
									justifyContent: "center",
									position: "relative",
								}}
							>
								{c === "auto" ? <ui.text size="small">Auto</ui.text> : c === "+" ? <ui.icon icon="plus" /> : null}
								{selected ? (
									<ui.box
										style={{ position: "absolute", right: -2, bottom: -2, backgroundColor: "text", borderRadius: "full", padding: 2 }}
									>
										<ui.icon icon="check" size="sm" style={{ color: "bg" }} />
									</ui.box>
								) : null}
							</ui.pressable>
						);
					})}
				</ui.row>
			</ui.column>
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
									style={{
										...tileStyle(p.color === c),
										height: 110,
										media: [
											{ maxWidth: 920, style: { height: 78 } },
											{ maxWidth: 520, style: { height: 58 } },
										],
									}}
								>
									{ring(c)}
								</ui.pressable>
							)),
							5,
							(i) => ring(palette[i]),
						)}
						{collection(false)}
						{collection(true)}
					</>
				);
			case "Edit look":
				return visualChoices();
			case "Wardrobe":
				return (
					<>
						<ui.text weight={650} style={{ fontSize: 18 }}>
							Seasonal looks
						</ui.text>
						<ui.row gap="s2">
							{seasons.map(({ name, look }) => (
								<ui.pressable
									label={name}
									key={name}
									style={{
										...tileStyle(false),
										backgroundColor: Object.entries(look).every(([k, v]) => p[k] === v) ? "selected" : "hover",
										gap: 4,
										flexDirection: "column",
										paddingBottom: 12,
									}}
									onClick={() => {
										record();
										Object.assign(p, look);
									}}
								>
									{thumbnail({ ...p, ...look }, false, name)}
									<ui.text>{name}</ui.text>
								</ui.pressable>
							))}
						</ui.row>
						<ui.divider />
						<ui.text weight={650} style={{ fontSize: 17 }}>
							Face &amp; coat
						</ui.text>
						<ui.box
							style={{ display: "grid", gridTemplateColumns: 2, gap: 16, media: [{ maxWidth: 500, style: { gridTemplateColumns: 1 } }] }}
						>
							{pick("eyes", "Left eye", labels.eyes, true)}

							<ui.column gap="s2">
								<ui.text>Right eye</ui.text>
								<ui.select
									kind="field"
									label="Right eye"
									value={String(p.rightEye)}
									options={["Match left", ...labels.eyes].map((label, i) => ({ label, value: String(i - 1) }))}
									onChange={(v) => {
										record();
										p.rightEye = Number(v);
									}}
								/>
							</ui.column>

							{pick("mouth", "Mouth")}
							{pick("brows", "Eyebrows")}
							{pick("pattern", "Coat pattern")}
							{pick("ink", "Eye color")}
							{pick("crest", "Ears and horns")}
							{pick("tail", "Tail")}
							{pick("mark", "Markings")}
						</ui.box>
						{color("coat", "Second color")}
						{color("detail", "Marking color")}
						<ui.divider />
						<ui.text weight={650} style={{ fontSize: 17 }}>
							Accessories &amp; fit
						</ui.text>
						{pick("frames", "Glasses", labels.frames, true)}
						{color("rim", "Frames")}
						<ui.column gap="s2">
							<ui.text>Accessories</ui.text>
							<ui.select
								kind="field"
								label="Accessories"
								value={String(p.extra)}
								options={labels.extra.map((label, i) => ({ label, value: String(i) })).filter((v) => v.value !== "2" && v.value !== "11")}
								onChange={(v) => {
									record();
									p.extra = Number(v);
								}}
							/>
						</ui.column>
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
						{number("offsetX", "Horizontal offset")}
						{number("offsetY", "Vertical offset")}
						{number("angle", "Angle")}
						{number("scale", "Scale")}
						<ui.divider />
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
								e.mode = !e.cycle && ui.format >= 40 ? 1 : mode;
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
							options={[{ value: "", label: "Project default" }, ...session.providers.map((v) => ({ value: v.id, label: v.name }))]}
							value={String(p.provider || "")}
							onChange={(v) => {
								p.provider = v;
								p.model = "";
							}}
						/>
						{input("model", "Model override")}
						{pick("checkin", "Check-in days")}
						{input("at", "Local time (HH:mm)")}
						<ui.text tone="muted">Changing the schedule clears the current routine. Set the task in Routines after saving.</ui.text>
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
						<ui.button kind="secondary" onClick={() => init(t, original, template)}>
							Reset changes
						</ui.button>
						{original ? (
							<>
								<ui.divider />
								<ui.row gap="s2" wrap>
									<ui.button
										icon="message"
										kind="secondary"
										onClick={() => {
											closeStudio(false);
											ui.hideOverlay("studio");
											compose([id]);
										}}
									>
										Message
									</ui.button>
									<ui.button
										icon="copy"
										disabled={t.profiles.length >= 24}
										onClick={() =>
											run(async () => {
												commit(duplicate(t, p));
											})
										}
									>
										Duplicate
									</ui.button>
									<ui.spacer />
									<ui.button
										kind="danger"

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
													commit(without(t, id));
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

	if (!studio) {
		const customizeLook = () => openStudio(t, id, true);
		function setting(title: string, text: string, icon: import("swarm").IconName, action: string, click: () => void) {
			return (
				<ui.pressable
					label={title}
					onClick={click}
					style={{ width: "100%", padding: 6, borderRadius: "button", hover: { backgroundColor: "hover" } }}
				>
					<ui.row gap="s4" align="center" style={{ width: "100%", minHeight: 44 }}>
						<ui.icon icon={icon} tone="muted" />
						<ui.column gap="s1" style={{ flex: 1, minWidth: 0 }}>
							<ui.text weight={550} style={{ fontSize: 14 }}>
								{title}
							</ui.text>
							<ui.text tone="muted">{text}</ui.text>
						</ui.column>
						<ui.box
							style={{
								borderWidth: 1,
								borderColor: "border",
								borderRadius: "button",
								padding: 7,
								paddingLeft: 12,
								paddingRight: 12,
								media: [{ maxWidth: 490, style: { display: "none" } }],
							}}
						>
							<ui.text weight={500}>{action}</ui.text>
						</ui.box>
					</ui.row>
				</ui.pressable>
			);
		}
		return page(
			<ui.box
				style={{
					flexDirection: compact ? "column" : "row",
					gap: 40,
					paddingTop: compact ? 0 : 18,
					media: [{ maxWidth: 780, style: { flexDirection: "column" } }],
				}}
			>
				<ui.column
					gap="s4"
					style={{
						flex: compact ? undefined : 1,
						gap: compact ? 12 : 16,
						minWidth: 0,
						media: [{ maxWidth: 780, style: { flex: "none" } }],
					}}
				>
					<ui.row gap="s3" align="center">
						<ui.pressable label="Customize appearance" onClick={customizeLook}>
							{avatar(p, 98)}
						</ui.pressable>
						<ui.column gap="s1" style={{ flex: 1, minWidth: 0 }}>
							<ui.text style={{ fontSize: 23 }} weight={650} maxLines={1}>
								{p.name || "New Bud"}
							</ui.text>
							<ui.text tone="muted" maxLines={1}>
								{String(p.role || "Choose a role")}
							</ui.text>
						</ui.column>
						{original ? (
							<ui.button kind="secondary" icon="message" onClick={() => compose([id])}>
								Message
							</ui.button>
						) : (
							<ui.menu label="Templates" kind="secondary">
								{templates.map((q, i) => (
									<ui.item
										key={i}
										label={String(q.role)}
										detail={q.name}
										onClick={async () => {
											if (
												JSON.stringify(initial(template)) !== JSON.stringify(p) &&
												!(await ui.confirm({
													title: "Use the " + q.name + " template?",
													text: "This will replace your unsaved draft.",
													action: "Use template",
												}))
											)
												return;
											e.id = "";
											go("add/" + i, "Add Bud", true);
										}}
									/>
								))}
							</ui.menu>
						)}
					</ui.row>
					<ui.box
						style={{
							display: "grid",
							gridTemplateColumns: compact ? 1 : 2,
							gap: 12,
							media: [{ maxWidth: 540, style: { gridTemplateColumns: 1 } }],
						}}
					>
						{input("name", "Name")}
						{input("role", "Role")}
					</ui.box>
					{input("instructions", "Instructions", true)}
					<ui.text weight={650} style={{ fontSize: 17 }}>
						{p.name ? "How " + p.name + " works" : "How this Bud works"}
					</ui.text>
					<ui.row align="center" gap="s2">
						<ui.icon icon="bot" tone="muted" />
						<ui.column gap="s1" style={{ flex: 1, minWidth: 0 }}>
							<ui.text weight={550} style={{ fontSize: 14 }}>
								Agent
							</ui.text>
							<ui.text tone="muted">The provider and model this Bud uses.</ui.text>
						</ui.column>
						<ui.select
							label="Agent provider"
							kind="field"
							style={{ maxWidth: "45%" }}
							options={[{ value: "", label: "Project default" }, ...session.providers.map((v) => ({ value: v.id, label: v.name }))]}
							value={String(p.provider || "")}
							onChange={(v) => {
								p.provider = v;
								p.model = "";
							}}
						/>
					</ui.row>
					<ui.divider />
					{setting(
						"Model and permissions",
						String(p.model || "Project default") + " · " + (original && editsAllowed(original) ? "Edits allowed" : "Ask first"),
						"sliders",
						"Preferences",
						() => {
							customizeLook();
							openTab("Preferences");
						},
					)}
					<ui.divider />
					{setting("Appearance", "Edit the character, wardrobe and motion.", "pencil", "Customize", customizeLook)}
					<ui.divider />
					{setting("Behavior", "Tone, working rules and partner preferences.", "brain", "Behavior", () => {
						customizeLook();
						openTab("Behavior");
					})}
					<ui.divider />
					{setting("External actions", "Posting and account access are controlled by Swarm.", "shield", "Tools and access", () =>
						go("access"),
					)}
					{e.rev !== t.revision ? <ui.button onClick={() => init(t, original, template)}>Reload changed profile</ui.button> : null}
				</ui.column>
				<ui.column
					gap="s4"
					style={{
						width: compact ? "100%" : 294,
						padding: 18,
						gap: 16,

						media: [{ maxWidth: 780, style: { width: "100%" } }],
					}}
				>
					{compact ? null : (
						<ui.box
							style={{
								position: "absolute",
								left: 0,
								top: 0,
								height: "100%",
								width: 1,
								backgroundColor: "border",
								media: [{ maxWidth: 780, style: { display: "none" } }],
							}}
						/>
					)}
					<ui.text weight={600}>Workspace</ui.text>
					<ui.text tone="muted">{session.projects.find((q) => q.id === session.project)?.name || "All projects"}</ui.text>
					<ui.divider />
					<ui.text weight={600}>Buds tools and skills</ui.text>
					{toggle("plan", "Planner")}
					{toggle("review", "Reviewer")}
					{toggle("signal", "Activity signals")}
					{toggle("consult", "Consult partner")}
					<ui.divider />
					<ui.text weight={600} style={{ fontSize: 16 }}>
						Memory
					</ui.text>
					{input("memory", "Private notes", true)}
					{original ? (
						<ui.button kind="ghost" onClick={() => go("memory")}>
							View team memory
						</ui.button>
					) : null}
				</ui.column>
			</ui.box>,
			1030,
		);
	}
	const tab = (name: string) => (
		<ui.button
			icon={name === "Edit look" || name === "Gallery" ? "pencil" : undefined}
			kind={e.tab === name ? "soft" : "ghost"}
			style={{ fontSize: 15, height: 36, paddingLeft: compact ? 4 : 12, paddingRight: compact ? 4 : 12 }}
			onClick={() => {
				openTab(name === "Gallery" ? "Appearance" : name);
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
				paddingBottom: compact ? 12 : 40,
				width: compact || e.expanded ? "100%" : "40%",
				justifyContent: "center",
				media: [{ maxWidth: 800, style: { width: "100%", padding: 10 } }],
			}}
		>
			<ui.row align="center" style={{ width: "100%", gap: 10, height: 36 }}>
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
				<ui.iconButton
					icon={e.expanded ? "minimize" : "maximize"}
					label={e.expanded ? "Exit preview" : "Expand preview"}
					onClick={() => {
						e.expanded = !e.expanded;
					}}
				/>
				<ui.spacer />
				<ui.iconButton
					label="Close"
					icon="x"
					onClick={() => {
						closeStudio(true);
						ui.hideOverlay("studio");
					}}
				/>
			</ui.row>
			<ui.spacer />
			<ui.box
				style={{
					alignItems: "center",
					marginTop: compact ? 0 : 16,
					gap: 10,
					flexDirection: compact ? "row-reverse" : "column",
					media: [{ maxWidth: 800, style: { flexDirection: "row-reverse" } }],
				}}
			>
				<ui.column align="center" gap="s2" style={{ minWidth: 0, flexShrink: 1 }}>
					<ui.text
						maxLines={1}
						weight={700}
						style={{
							fontSize: compact ? 24 : p.name.length > 16 ? 20 : p.name.length > 9 ? 32 : 56,
							fontFamily: "Studio Heading",
							letterSpacing: "-.055em",
							media: [{ maxWidth: 800, style: { fontSize: 24 } }],
						}}
					>
						{p.name || "New Bud"}
					</ui.text>
					{p.name ? (
						<ui.text tone="muted" style={{ fontSize: 14 }}>
							{"@" +
								p.name
									.trim()
									.toLowerCase()
									.replace(/[^\p{L}\p{N}]+/gu, "-")}
						</ui.text>
					) : null}
					<ui.box style={{ backgroundColor: "hover", padding: 4, paddingLeft: 12, paddingRight: 12, borderRadius: "full" }}>
						<ui.text style={{ fontSize: 13 }}>{String(p.temper)}</ui.text>
					</ui.box>
				</ui.column>
				<ui.pressable
					label={"Preview " + [...labels.shape, ...labels.pet][Number(p.shape)]}
					tooltip="Next expression"
					onClick={() => {
						e.cycle = false;
						if (!e.paused) e.trigger++;
						e.mode = (mode + 1) % states.length;
					}}
				>
					{avatar(p, e.expanded ? 360 : compact ? 128 : 310, mode, !e.paused, 0, { cycle: e.cycle, trigger: e.trigger })}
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
			<ui.row wrap justify="center" gap="s1">
				{tab(e.tab === "Edit look" ? "Gallery" : "Edit look")}
				{tab("Wardrobe")}
				<ui.button
					icon="sparkle"
					kind="ghost"
					onClick={shuffle}
					style={{ fontSize: 15, height: 36, paddingLeft: compact ? 4 : 12, paddingRight: compact ? 4 : 12 }}
				>
					Shuffle
				</ui.button>
			</ui.row>
			<ui.pressable
				label={editing.embedded ? "Apply look" : "Save changes"}
				disabled={e.rev !== t.revision || session.pending}
				onClick={save}
				style={{
					width: "88%",
					marginTop: compact ? 0 : 12,
					backgroundColor: "text",
					borderRadius: "full",
					height: 49,
					alignItems: "center",
					justifyContent: "center",
					hover: { opacity: 0.88 },
				}}
			>
				<ui.text weight={500} style={{ color: "bg", fontSize: 18 }}>
					{editing.embedded ? "Apply look" : "Save"}
				</ui.text>
			</ui.pressable>
		</ui.column>
	);
	const form = (
		<ui.column
			style={{
				minWidth: 0,
				flex: compact ? undefined : 1,
				padding: compact ? 12 : 30,
				...(gallery && !compact ? { padding: 0, paddingLeft: 32, paddingTop: 12, paddingBottom: 24 } : {}),
				gap: gallery ? 25 : 16,
				overflowY: compact ? undefined : "auto",
				media: [{ maxWidth: 800, style: { padding: 12, gap: 14, flex: "none", overflowY: "visible" } }],
			}}
		>
			<ui.row
				align="center"
				gap="s2"
				wrap
				style={
					gallery && !compact
						? { height: 64, paddingRight: 28, media: [{ maxWidth: 800, style: { height: "auto", paddingRight: 0 } }] }
						: undefined
				}
			>
				{gallery ? (
					<ui.text
						weight={700}
						style={{ fontSize: compact ? 21 : 31, fontFamily: "Studio Heading", letterSpacing: "-.045em", marginTop: compact ? 0 : 10 }}
					>
						Customize your bot
					</ui.text>
				) : (
					<>
						<ui.box style={{ transform: "rotate(180deg)" }}>
							<ui.iconButton label="Appearance" icon="arrow-right" onClick={() => openTab("Appearance")} />
						</ui.box>
						{e.tab === "Edit look"
							? (Object.keys(parts) as (keyof typeof parts)[]).map((k) => (
									<ui.pressable
										key={k}
										label={parts[k]}
										role="radio"
										checked={k === e.part}
										onClick={() => {
											e.part = k;
											e.neckPicker = false;
											e.custom = false;
										}}
										style={{ padding: compact ? 4 : 7, borderRadius: "button", hover: { backgroundColor: "hover" } }}
									>
										<ui.text
											weight={k === e.part ? 650 : 450}
											tone={k === e.part ? undefined : "muted"}
											style={{ fontSize: compact ? 13 : 16 }}
										>
											{parts[k]}
										</ui.text>
									</ui.pressable>
								))
							: ["Profile", "Behavior", "Preferences", "Motion", "Wardrobe"].map((name) => (
									<ui.pressable
										label={name}
										key={name}
										onClick={() => openTab(name)}
										style={{ padding: 4, borderRadius: "button", hover: { backgroundColor: "hover" } }}
									>
										<ui.text weight={name === e.tab ? 650 : 450} tone={name === e.tab ? undefined : "muted"}>
											{name}
										</ui.text>
									</ui.pressable>
								))}
					</>
				)}
				<ui.spacer />
				{gallery ? <ui.iconButton label="Bud settings" icon="settings" onClick={() => openTab("Profile")} /> : null}
			</ui.row>
			{e.rev !== t.revision ? <ui.button onClick={() => init(t, original, template)}>Reload changed profile</ui.button> : null}
			{e.tab === "Edit look" ? (
				<>
					<ui.column
						key={e.part}
						style={{
							flex: compact ? undefined : 1,
							overflowY: "auto",
							minHeight: 0,
							media: [{ maxWidth: 800, style: { flex: "none", overflowY: "visible" } }],
						}}
					>
						{controls()}
					</ui.column>
					{swatches()}
				</>
			) : (
				<ui.column key={e.tab} style={{ gap: gallery ? 44 : 16, media: [{ maxWidth: 920, style: { gap: 18 } }] }}>
					{controls()}
				</ui.column>
			)}
		</ui.column>
	);
	return (
		<ui.column trackPointer={enhancedUI || undefined} style={{ minHeight: 0, flexShrink: 1, overflowY: "auto", alignItems: "center" }}>
			<ui.box
				style={{
					width: "100%",
					maxWidth: 1120,
					flexDirection: compact ? "column-reverse" : "row",
					height: compact ? undefined : 680,
					flexShrink: 0,
					backgroundColor: "bg",
					overflow: "hidden",
					media: [{ maxWidth: 800, style: { flexDirection: "column-reverse", height: "auto" } }],
				}}
			>
				{e.expanded ? null : form}
				{preview}
			</ui.box>
		</ui.column>
	);
}
