// A bot's look, made in a studio: a dialog with the character on a stage
// beside its choices, so what a choice does shows as it's made. The stage
// holds it at rest, breathing (or at work, needing the user, asleep: each
// as Bots will show it, chosen on its floor), with Shuffle, Undo, Redo and
// Reset under it. Beside it, one scroll of every choice, each drawn on the
// bot's own body, in five parts, each with its own dice: Shape
// (its body, of 58), Colour and finish (its colour, tone, material, fur,
// its markings and their colour), Head (ears, what's on top), Face (its
// expression, eyes' ink, a nose, cheeks, brows, lashes, fangs or a
// mustache) and Wear (a hat, glasses, something at its neck, headphones, their
// colour). No pills of words: a choice is its picture.
//
// A bot's page opens it on the bot (Customize: saved together with its
// name and role); the form that makes one opens it on its draft (Done
// hands the look back).
import { ui, type Child, type Style } from "swarm";
import { BotError, setProfile, USER } from "./bots";
import { BROWS, CHEEKS, COLORS, colour, describe, EARS, FACES, FURS, generate, GLASSES, HATS, INKS, isHex, MARKINGS, MATERIALS, MOUTHS, NECKS, NOSES, plain, presetOf, retyped, shuffled, TONES, TOPPERS, TYPES, type Avatar, type BodyType, type Colour, type Part } from "./avatar";
import { SHAPES } from "./bundled";
import { ColorPicker, RAINBOW } from "./colorpicker";
import { BotAvatar, faint, line, phone, wash, type Mood } from "./parts";
import { markColour, OVERSCAN, SIZES } from "./render";
import { bots } from "./store";

/** What the studio is open on: a bot (saved), or the form's draft (handed back); its name, role and look, the look it opened with, and its undo and redo. */
const editing = ui.store({
	bot: "",
	name: "",
	role: "",
	avatar: null as Avatar | null,
	start: null as Avatar | null,
	past: [] as Avatar[],
	future: [] as Avatar[],
	error: "",
	/** The colour a thumb of the picker drags through, shown on the stage before it's chosen. */
	color: "",
	mood: "idle" as Mood,
	/** The part last chosen from: its tiles are drawn before the others'. */
	part: "shape" as Part,
});
/** Where the draft's look goes on Done: the form's. */
let handBack: ((o: { name: string; role: string; avatar: Avatar }) => void) | null = null;

/** As many steps back as Undo goes. */
const UNDO = 60;

function open(o: { bot: string; name: string; role: string; avatar: Avatar }) {
	Object.assign(editing, { ...o, avatar: { ...o.avatar }, start: { ...o.avatar }, past: [], future: [], error: "", color: "", mood: "idle", part: "shape" });
	ui.showOverlay("look");
}

/** Opens the studio on a bot: its name, role and look, saved together. */
export function openLook(id: string) {
	const b = bots.get(id);
	if (!b) return;
	handBack = null;
	open({ bot: id, name: b.name, role: b.role, avatar: b.avatar });
}

/** Opens the studio on a draft (the form's): done gets what it became. */
export function openDraftLook(o: { name: string; role: string; avatar: Avatar }, done: (o: { name: string; role: string; avatar: Avatar }) => void) {
	handBack = done;
	open({ bot: "", ...o });
}

const same = (a: Avatar, b: Avatar) => JSON.stringify(a) === JSON.stringify(b);

/** A change to the look, as what it makes of the look as it is then (two clicks before a render don't undo each other), undoable. */
function change(f: (a: Avatar) => Avatar) {
	const a = editing.avatar;
	if (!a) return;
	const b = f(a);
	if (same(a, b)) return;
	editing.past = [...editing.past.slice(-(UNDO - 1)), a];
	editing.future = [];
	editing.color = "";
	editing.avatar = b;
}
const set = (c: Partial<Avatar>) => change((a) => ({ ...a, ...c }));

function undo() {
	const a = editing.avatar;
	const b = editing.past[editing.past.length - 1];
	if (!a || !b) return;
	editing.past = editing.past.slice(0, -1);
	editing.future = [a, ...editing.future];
	editing.avatar = b;
}
function redo() {
	const a = editing.avatar;
	const b = editing.future[0];
	if (!a || !b) return;
	editing.future = editing.future.slice(1);
	editing.past = [...editing.past, a];
	editing.avatar = b;
}

async function done() {
	const a = editing.avatar;
	if (!a) return;
	if (handBack) {
		handBack({ name: editing.name, role: editing.role, avatar: a });
		handBack = null;
		ui.hideOverlay("look");
		return;
	}
	const b = bots.get(editing.bot);
	if (!b) return;
	try {
		await setProfile(b, { name: editing.name, role: editing.role, avatar: a }, USER);
		ui.hideOverlay("look");
	} catch (e) {
		editing.error = e instanceof BotError ? e.message : String(e);
	}
}

// ---- The stage ----

/** At rest it breathes: up a little and back, slowly, its shadow under it narrowing as it rises. */
const BREATHE = { keyframes: { "0%": { transform: "translate(0px, 0px)" }, "50%": { transform: "translate(0px, -3px)" }, "100%": { transform: "translate(0px, 0px)" } }, duration: 3200, iterationCount: "infinite", easing: "ease-in-out" } as const;
const SHADOW = { keyframes: { "0%": { transform: "scale(1)", opacity: 1 }, "50%": { transform: "scale(0.9)", opacity: 0.75 }, "100%": { transform: "scale(1)", opacity: 1 } }, duration: 3200, iterationCount: "infinite", easing: "ease-in-out" } as const;

const MOODS: { id: Mood; name: string; icon: string; says: string }[] = [
	{ id: "idle", name: "At rest", icon: "coffee", says: "At rest, between jobs" },
	{ id: "working", name: "At work", icon: "bolt", says: "At work: it hops as it goes" },
	{ id: "needs", name: "Needs you", icon: "bell", says: "Waiting on you: it frets" },
	{ id: "gone", name: "Asleep", icon: "moon", says: "Its thread gone: asleep" },
];

/** The moods to show it in, as round buttons: the one shown lifted, in the page's colour. */
function moodButtons(): Child {
	return (
		<ui.box key="moodButtons" style={{ flexDirection: "row", gap: 6 }}>
			{MOODS.map((m) => {
				const on = editing.mood === m.id;
				return (
					<ui.pressable key={m.id} label={m.name} tooltip={m.name} role="radio" checked={on} onClick={() => (editing.mood = m.id)} style={{ width: 32, height: 32, borderRadius: 16, alignItems: "center", justifyContent: "center", backgroundColor: on ? "bg" : undefined, boxShadow: on ? "0 1px 3px rgba(0,0,0,0.14)" : undefined, hover: { backgroundColor: on ? "bg" : "hover" }, transition: { duration: 140, colors: true } }}>
						<ui.icon icon={m.icon as never} style={{ width: 15, height: 15, color: on ? "text" : "text2" }} />
					</ui.pressable>
				);
			})}
		</ui.box>
	);
}

/** The character on a wash of its colour, on a soft floor, in the mood chosen; the moods on its floor where it's large enough. */
function Stage({ a, side, size }: { a: Avatar; side: number; size: number }) {
	const hex = colour(a).hex;
	const resting = editing.mood === "idle";
	return (
		<ui.box style={{ width: side, height: side, borderRadius: Math.round(side * 0.16), backgroundColor: wash(hex, 18), alignItems: "center", justifyContent: "center", overflow: "hidden", flexShrink: 0, position: "relative", transition: { duration: 220, colors: true } }}>
			{/* A pool of light behind it (lighter than its stage in either theme), and the floor it stands on. */}
			<ui.box style={{ position: "absolute", left: Math.round(side * 0.14), top: Math.round(side * 0.08), width: Math.round(side * 0.72), height: Math.round(side * 0.72), borderRadius: side, backgroundColor: wash(hex, 8), dark: { backgroundColor: wash(hex, 30) } }} />
			<ui.box style={{ position: "absolute", left: 0, right: 0, bottom: 0, height: Math.round(side * 0.27), backgroundColor: wash(hex, 26) }} />
			<ui.box style={{ position: "absolute", left: Math.round((side - size * 0.7) / 2), top: Math.round(side / 2 - side * 0.04 + size * 0.42), width: Math.round(size * 0.7), height: Math.max(6, Math.round(size * 0.1)), borderRadius: size, backgroundColor: "rgba(0,0,0,0.13)", animation: resting ? SHADOW : undefined }} />
			{/* Placed as the floor and the light are, after them: drawn over them. */}
			<ui.box style={{ position: "absolute", left: Math.round((side - size) / 2), top: Math.round((side - size) / 2 - side * 0.04), width: size, height: size, animation: resting ? BREATHE : undefined }}>
				<BotAvatar avatar={a} size={size} mood={editing.mood} bare hold="stage" first />
			</ui.box>
			{side >= 200 ? <ui.box style={{ position: "absolute", left: 0, right: 0, bottom: 12, alignItems: "center" }}>{moodButtons()}</ui.box> : null}
		</ui.box>
	);
}

// ---- The choices ----

/** A choice's tile: no outline, no mark; the one chosen is filled with the bot's colour, mixed into the page's. */
const tile = (on: boolean, size: number, hex: string): Style => ({
	width: size,
	height: size,
	borderRadius: 12,
	alignItems: "center",
	justifyContent: "center",
	backgroundColor: on ? wash(hex, 30) : undefined,
	hover: { backgroundColor: on ? wash(hex, 30) : "field" },
	transition: { duration: 140, colors: true },
});

/** The chosen colour's mark: a white ring inside its swatch, which grows in as it's chosen, as conduish's (a 3.5-wide ring of radius 12.25 in its 40). */
function Ring() {
	return <ui.box style={{ width: 21, height: 21, borderRadius: 11, boxShadow: "inset 0 0 0 2.6px #FFFFFF", transition: { enter: { scale: 0.75, opacity: 0 }, exit: { scale: 0.75, opacity: 0 }, duration: 150, ease: "out" } }} />;
}

/** A row of choices under its label, with what's chosen named beside it. */
function row(label: string, chosen: string, children: Child[]): Child {
	return (
		<ui.box key={label} style={{ gap: 8 }}>
			<ui.box style={{ flexDirection: "row", gap: 8, alignItems: "baseline", minHeight: 22 }}>
				<ui.text style={{ fontSize: "small", fontWeight: 600, color: "text2", whiteSpace: "nowrap" }}>{label}</ui.text>
				<ui.text style={{ ...faint, ...line }}>{chosen}</ui.text>
			</ui.box>
			<ui.box style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>{children}</ui.box>
		</ui.box>
	);
}

const swatch: Style = { width: 30, height: 30, borderRadius: 15, alignItems: "center", justifyContent: "center", hover: { opacity: 0.85 }, transition: { duration: 120, colors: true } };

function swatchOf(key: string, name: string, hex: string, on: boolean, pick: () => void): Child {
	return (
		<ui.box key={key} style={{ width: 30, height: 30 }}>
			<ui.pressable label={name} tooltip={name} checked={on} onClick={pick} style={{ ...swatch, backgroundColor: hex as Style["backgroundColor"] }}>
				{on ? <Ring /> : null}
			</ui.pressable>
		</ui.box>
	);
}

const nameOf = (xs: { id: string; name: string }[], id: string) => xs.find((x) => x.id === id)?.name ?? "";

/** A shape's tile: its plain look, a cell of the shapes' one picture (bundled.ts' SHAPES); drawn as any avatar where the picture hasn't it. */
function shapeTile(type: BodyType, size: number): Child {
	const i = SHAPES.at[type];
	if (i === undefined || !SHAPES.src) return <BotAvatar avatar={plain(type)} size={size} still />;
	const cell = Math.round(size * OVERSCAN), off = Math.round((size - cell) / 2);
	const rows = Math.ceil(Object.keys(SHAPES.at).length / SHAPES.cols);
	return (
		<ui.box label="" style={{ width: size, height: size, flexShrink: 0, position: "relative" }}>
			<ui.box style={{ position: "absolute", left: off, top: off, width: cell, height: cell, overflow: "hidden" }}>
				{/* The picture in a box its size, moved to this one's cell under the clip. */}
				<ui.box style={{ position: "absolute", left: -(i % SHAPES.cols) * cell, top: -Math.floor(i / SHAPES.cols) * cell, width: cell * SHAPES.cols, height: cell * rows }}>
					<ui.image src={SHAPES.src} alt="" style={{ width: cell * SHAPES.cols, height: cell * rows }} />
				</ui.box>
			</ui.box>
		</ui.box>
	);
}
const PARTS: { id: Part; name: string; says: string }[] = [
	{ id: "shape", name: "Shape", says: "its shape" },
	{ id: "colour", name: "Colour and finish", says: "its colour and finish" },
	{ id: "head", name: "Head", says: "what's on its head" },
	{ id: "face", name: "Face", says: "its face" },
	{ id: "wear", name: "Wear", says: "what it wears" },
];

/** A part's section: its name, a dice for it, and its rows. */
function section(part: Part, rows: () => Child[]): Child {
	const p = PARTS.find((x) => x.id === part)!;
	drawing = part;
	const made = rows();
	return (
		<ui.box key={part} style={{ gap: 14, paddingTop: part === "shape" ? 0 : 18, borderTop: part === "shape" ? undefined : "1px solid divider" }}>
			<ui.box style={{ flexDirection: "row", alignItems: "center", gap: 8, minHeight: 28 }}>
				<ui.text style={{ fontWeight: 600 }}>{p.name}</ui.text>
				<ui.spacer />
				<ui.iconButton icon="dice" label={`Shuffle ${p.says}`} onClick={from(() => change((b) => shuffled(b, part, Math.floor(Math.random() * 1e9))))} />
			</ui.box>
			{made}
		</ui.box>
	);
}

/** The part whose rows are being made (section): what a choice of them is of. */
let drawing: Part = "shape";
/** A choice's click: notes the part it's of, whose tiles are then drawn before the others' (editing.part). */
function from(pick: () => void): () => void {
	const part = drawing;
	return () => {
		editing.part = part;
		pick();
	};
}

/** Every choice for a, part by part, each drawn as a would look with it. */
function choices(a: Avatar): Child[] {
	// Its tiles' avatars at SIZES.tile, which ship drawn for the shapes.
	const t = SIZES.tile + 12;
	const hex = colour(a).hex;
	const custom = isHex(a.color);
	/** A tile of a choice: the avatar as it would be with it; close on its face, for a face's (zoom); named under it, where it says what a picture can't (caption). Each keeps its last picture while it's drawn again in a new colour. */
	const choice = (key: string, label: string, on: boolean, look: Avatar, pick: () => void, o: { size?: number; zoom?: boolean; caption?: boolean; art?: Child } = {}) => {
		const size = o.size ?? t;
		const big = Math.round(size * 1.7);
		// Those of the part last chosen from are drawn before the others': where the eye is.
		const soon = editing.part === drawing;
		pick = from(pick);
		const art = o.art ? (
			o.art
		) : o.zoom ? (
			// Its face in the middle: the body's middle sits a tenth below the box's.
			[
				<ui.box key="face" style={{ position: "absolute", left: Math.round((size - big) / 2), top: Math.round((size - big) / 2 - big * 0.06), width: big, height: big }}>
					{/* Drawn at two thirds: its picture is of its whole body, and a face's worth of it is shown. */}
					<BotAvatar avatar={look} size={big} still hold={"z:" + key} res={0.66} soon={soon} />
				</ui.box>,
				// The one chosen ringed, over the face that fills the tile.
				on ? <ui.box key="ring" style={{ position: "absolute", left: 0, top: 0, width: size, height: size, borderRadius: 12, border: `2px solid ${hex}` as Style["border"] }} /> : null,
			]
		) : (
			<BotAvatar avatar={look} size={size - 12} still hold={"t:" + key} soon={soon} />
		);
		if (!o.caption)
			return (
				<ui.pressable key={key} label={label} tooltip={label} checked={on} onClick={pick} style={{ ...tile(on, size, hex), overflow: "hidden" }}>
					{art}
				</ui.pressable>
			);
		return (
			<ui.pressable key={key} label={label} checked={on} onClick={pick} style={{ ...tile(on, size, hex), flexDirection: "column", height: size + 22, justifyContent: "flex-start", paddingTop: 2, overflow: "hidden" }}>
				{/* The picture over its name. */}
				<ui.box style={{ width: size, height: size, flexShrink: 0, alignItems: "center", justifyContent: "center", position: "relative", overflow: "hidden" }}>{art}</ui.box>
				<ui.text style={{ fontSize: "caption", fontWeight: on ? 600 : 400, color: on ? "text" : "text2", whiteSpace: "nowrap" }}>{label}</ui.text>
			</ui.pressable>
		);
	};
	const swatches = (label: string, current: string, own: { hex: string; name: string }, list: Colour[], on: (id: string) => void) =>
		row(label, current === "" ? own.name : (list.find((c) => c.id === current)?.name ?? ""), [swatchOf("own", own.name, own.hex, current === "", from(() => on(""))), ...list.map((c) => swatchOf(c.id, c.name, c.hex, current === c.id, from(() => on(c.id))))]);
	const named = { size: t + 16, caption: true };
	// A tile shows its own choice on the bot's body alone (its shape, colour, finish, markings, ears and eyes), nothing else worn or on its face: what the choice is, at a glance, and choosing one changes no other tile's picture, where every tile drawn with the whole look was drawn again at each click, seventy of them, for seconds. The stage shows them all together.
	const body: Avatar = { ...a, topper: "none", nose: "none", cheeks: "none", brows: "none", lashes: false, mouth: "none", hat: "none", glasses: "none", headphones: false, neck: "none", accent: "" };
	const worn: Avatar = { ...body, accent: a.accent };
	return [
		section("shape", () => [
			row(
				`${presetOf(a.type).label}`,
				`${TYPES.length} to choose from`,
				// Each in its own look (its colour and markings, nothing worn), the same whatever this one's is: cells of one picture that ships drawn. Another body takes its own look with it (a penguin's front, its beak).
				TYPES.map((x) => choice(x.id, x.name, a.type === x.id, plain(x.id), () => change((b) => retyped(b, x.id)), { art: shapeTile(x.id, t - 12) })),
			),
		]),
		section("colour", () => [
			<ui.box key="colour" style={{ gap: 10 }}>
				{row("Colour", custom ? a.color : a.color === "" ? `Its own (${presetOf(a.type).label}'s)` : nameOf(COLORS, a.color), [
					swatchOf("own", `Its own (${presetOf(a.type).label}'s)`, presetOf(a.type).color, a.color === "", from(() => set({ color: "" }))),
					...COLORS.map((c) => swatchOf(c.id, c.name, c.hex, a.color === c.id, from(() => set({ color: c.id })))),
					// A colour of its own is dragged for (the box's press): a window before format 31 offers the colours alone.
					ui.format < 31 ? null : (
						<ui.box key="custom" style={{ width: 30, height: 30 }}>
							<ui.pressable label="A colour of its own" tooltip="Custom" checked={custom} onClick={from(() => (custom ? undefined : set({ color: hex })))} style={{ ...swatch, backgroundImage: RAINBOW as never }}>
								{custom ? <Ring /> : <ui.icon icon="plus" style={{ width: 14, height: 14, color: "#ffffff" }} />}
							</ui.pressable>
						</ui.box>
					),
				])}
				{custom ? <ColorPicker value={a.color} onLive={(h) => (editing.color = h)} onChange={(h) => set({ color: h })} /> : null}
			</ui.box>,
			row("Tone", nameOf(TONES, a.tone), TONES.map((x) => choice("tone-" + x.id, x.name, a.tone === x.id, { ...body, tone: x.id }, () => set({ tone: x.id }), named))),
			row("Material", nameOf(MATERIALS, a.material), MATERIALS.map((x) => choice("mat-" + x.id, x.name, a.material === x.id, { ...body, material: x.id }, () => set({ material: x.id }), named))),
			a.material === "fabric" ? row("Fur", nameOf(FURS, a.fur), FURS.map((x) => choice("fur-" + x.id, x.name, a.fur === x.id, { ...body, fur: x.id }, () => set({ fur: x.id }), named))) : null,
			// Its markings, in a second colour: its type's own where it has any, and the kinds any body takes.
			row(
				"Markings",
				a.marking === "own" && !presetOf(a.type).marks ? "No markings" : nameOf(MARKINGS, a.marking),
				MARKINGS.filter((x) => x.id !== "own" || presetOf(a.type).marks).map((x) => choice("mark-" + x.id, x.id === "none" ? "None" : x.name, a.marking === x.id || (x.id === "none" && a.marking === "own" && !presetOf(a.type).marks), { ...body, marking: x.id }, () => set({ marking: x.id }), named)),
			),
			a.marking !== "none" && (a.marking !== "own" || presetOf(a.type).marks)
				? swatches("Markings' colour", a.mark, { hex: markColour({ ...a, mark: "" }), name: a.marking === "own" ? "Its own" : "To suit its colour" }, COLORS, (id) => set({ mark: id }))
				: null,
		]),
		section("head", () => [
			// Ears make a body of their own, whose fur would bake: shown in clay, which draws at once. A body drawn from a path of its own has none.
			presetOf(a.type).path === undefined
				? row(
						"Ears",
						nameOf(EARS, a.ears),
						EARS.map((x) => choice("ears-" + x.id, x.name, a.ears === x.id, { ...body, ears: x.id, material: "smooth" }, () => set({ ears: x.id }))),
					)
				: null,
			row(
				"On top",
				// Under a hat it's hidden: said, and shown here without the hat.
				nameOf(TOPPERS, a.topper) + (a.topper !== "none" && a.hat !== "none" ? ", under its hat" : ""),
				TOPPERS.map((x) => choice("top-" + x.id, x.name, a.topper === x.id, { ...body, topper: x.id }, () => set({ topper: x.id }))),
			),
		]),
		section("face", () => [
			row("Expression", nameOf(FACES, a.face), FACES.map((x) => choice("face-" + x.id, x.id === "eyes" ? "Calm" : "Smiling", a.face === x.id, { ...body, face: x.id }, () => set({ face: x.id }), { size: t + 16, zoom: true }))),
			swatches("Eyes", a.eyes, { hex: "#1E1A33", name: "Ink" }, INKS.slice(1), (id) => set({ eyes: id })),
			row(
				"Nose",
				nameOf(NOSES, a.nose),
				NOSES.map((x) => choice("nose-" + x.id, x.name, a.nose === x.id, { ...body, nose: x.id }, () => set({ nose: x.id }), { size: t + 8, zoom: true })),
			),
			row(
				"Cheeks",
				nameOf(CHEEKS, a.cheeks),
				CHEEKS.map((x) => choice("cheeks-" + x.id, x.name, a.cheeks === x.id, { ...body, cheeks: x.id }, () => set({ cheeks: x.id }), { size: t + 8, zoom: true })),
			),
			row("Brows and lashes", [nameOf(BROWS, a.brows), a.lashes ? "lashes" : ""].filter(Boolean).join(", "), [
				...BROWS.map((x) => choice("brows-" + x.id, x.name, a.brows === x.id, { ...body, brows: x.id }, () => set({ brows: x.id }), { size: t + 8, zoom: true })),
				choice("lashes", "Lashes", a.lashes, { ...body, lashes: true }, () => change((b) => ({ ...b, lashes: !b.lashes })), { size: t + 8, zoom: true }),
			]),
			row(
				"At its mouth",
				nameOf(MOUTHS, a.mouth),
				// Fangs, teeth and a tongue want a mouth: choosing one gives it its smile.
				MOUTHS.map((x) => choice("mouth-" + x.id, x.name, a.mouth === x.id, { ...body, mouth: x.id, face: x.id === "none" || x.id === "mustache" ? a.face : "mouth" }, () => change((b) => ({ ...b, mouth: x.id, face: x.id === "none" || x.id === "mustache" ? b.face : "mouth" })), { size: t + 8, zoom: true })),
			),
		]),
		section("wear", () => [
			row(
				"Hat",
				nameOf(HATS, a.hat),
				HATS.map((x) => choice("hat-" + x.id, x.id === "none" ? "No hat" : x.name, a.hat === x.id, { ...worn, hat: x.id }, () => set({ hat: x.id }))),
			),
			row(
				"Glasses",
				nameOf(GLASSES, a.glasses),
				GLASSES.map((x) => choice("glasses-" + x.id, x.id === "none" ? "No glasses" : x.name, a.glasses === x.id, { ...worn, glasses: x.id }, () => set({ glasses: x.id }))),
			),
			row(
				"At its neck",
				nameOf(NECKS, a.neck),
				NECKS.map((x) => choice("neck-" + x.id, x.id === "none" ? "Nothing at its neck" : x.name, a.neck === x.id, { ...worn, neck: x.id }, () => set({ neck: x.id }))),
			),
			row("Headphones", a.headphones ? "On" : "Off", [
				choice("headphones", "Headphones", a.headphones, { ...worn, headphones: true }, () => change((b) => ({ ...b, headphones: !b.headphones }))),
			]),
			swatches("What it wears' colour", a.accent, { hex: "#27272b", name: "Soft black" }, COLORS, (id) => set({ accent: id })),
		]),
	];
}

// ---- The studio ----

const label: Style = { fontSize: "small", fontWeight: 500, color: "text2" };

function Studio(): Child {
	const a = editing.avatar;
	if (!a) return null;
	const shown = editing.color ? { ...a, color: editing.color } : a;
	const draft = !!handBack;
	const small = phone.on;
	const mood = MOODS.find((m) => m.id === editing.mood) ?? MOODS[0]!;
	const tools = (
		<ui.box key="tools" style={{ flexDirection: "row", gap: 4, alignItems: "center" }}>
			<ui.button kind="secondary" size="sm" icon="dice" onClick={() => change(() => generate(editing.name || "bot", Math.floor(Math.random() * 1e9)))}>
				Shuffle
			</ui.button>
			<ui.spacer />
			<ui.iconButton icon="undo" label="Undo" disabled={!editing.past.length} onClick={undo} />
			<ui.iconButton icon="redo" label="Redo" disabled={!editing.future.length} onClick={redo} />
			<ui.iconButton icon="history" label="Back to how it was" disabled={!editing.start || same(editing.start, a)} onClick={() => editing.start && change(() => ({ ...editing.start! }))} />
		</ui.box>
	);
	const moods = <ui.text key="moods" style={{ ...faint, alignSelf: small ? "flex-start" : "center" }}>{mood.says}</ui.text>;
	const who = (
		<ui.box key="who" style={{ gap: 10 }}>
			<ui.box style={{ gap: 6 }}>
				<ui.text style={label}>Name</ui.text>
				<ui.field key="name" value={editing.name} placeholder="Atlas, Scout, Nova…" onChange={(v) => (editing.name = v)} />
			</ui.box>
			<ui.box style={{ gap: 6 }}>
				<ui.text style={label}>Role</ui.text>
				<ui.field key="role" value={editing.role} placeholder="Feature lead, keeps the apps healthy…" onChange={(v) => (editing.role = v)} />
			</ui.box>
		</ui.box>
	);
	const list = (
		<ui.scroll key="choices" style={{ flexGrow: 1, flexShrink: 1, minHeight: 0, maxHeight: small ? "38vh" : "62vh" }}>
			<ui.box style={{ gap: 18, paddingRight: small ? 0 : 8, paddingTop: 4, paddingBottom: 8 }}>{choices(a)}</ui.box>
		</ui.scroll>
	);
	const footer = (
		<ui.box key="footer" style={{ flexDirection: "row", gap: 8, alignItems: "center", paddingTop: 12, borderTop: "1px solid divider" }}>
			{editing.error ? <ui.text style={{ fontSize: "small", color: "red", ...line }}>{editing.error}</ui.text> : <ui.text style={{ ...faint, ...line }}>{describe(shown)}</ui.text>}
			<ui.spacer />
			<ui.button kind="ghost" size="sm" onClick={() => ui.hideOverlay("look")}>
				Cancel
			</ui.button>
			{/* A bot's name is needed to save it; a draft's, only once the form makes it. */}
			<ui.button kind="primary" size="sm" disabled={!draft && !editing.name.trim()} onClick={() => done()}>
				{draft ? "Done" : "Save"}
			</ui.button>
		</ui.box>
	);
	if (small)
		return (
			<ui.box style={{ gap: 14, padding: "4 4 0 4" }}>
				<ui.box style={{ flexDirection: "row", gap: 14, alignItems: "center" }}>
					<Stage a={shown} side={132} size={84} />
					<ui.box style={{ flexGrow: 1, flexShrink: 1, minWidth: 0, gap: 10 }}>
						{moodButtons()}
						{moods}
					</ui.box>
				</ui.box>
				{/* Under them, the screen's width: beside the stage its last button (back to how it was) was past the screen's edge. */}
				{tools}
				{list}
				{draft ? null : who}
				{footer}
			</ui.box>
		);
	return (
		<ui.box style={{ gap: 16, padding: "4 4 0 4" }}>
			<ui.box style={{ flexDirection: "row", gap: 24, alignItems: "stretch" }}>
				<ui.box style={{ width: 252, flexShrink: 0, gap: 14 }}>
					<Stage a={shown} side={252} size={132} />
					{moods}
					{tools}
					<ui.box style={{ height: 1, backgroundColor: "divider" }} />
					{who}
				</ui.box>
				<ui.box style={{ flexGrow: 1, flexShrink: 1, minWidth: 0 }}>{list}</ui.box>
			</ui.box>
			{footer}
		</ui.box>
	);
}

export function registerLook() {
	ui.overlay({
		id: "look",
		title: "Customize",
		width: 880,
		onClose: () => {
			editing.bot = "";
			handBack = null;
		},
		render: ({ args }) => {
			phone.on = args.compact === "1";
			return Studio();
		},
	});
}
