// Making a bot's avatar: its preview at work, Shuffle, and four tabs of
// choices, each drawn as it would look on it: Shape (its body, of 36),
// Body (its colour, tone, material, fur, ears, what's on its head), Face
// (eyes or a mouth, their ink, a nose, cheeks, brows, lashes) and Wear (a
// hat, glasses, headphones, a bow tie, their colour). A tab at a time: a
// window keeps 64 pictures decoded, and all of them at once are more. The
// form has it inline; a bot's page opens it in a dialog (Customize), with
// its name and role.
import { ui, type Child, type Style } from "swarm";
import { BotError, setProfile, USER } from "./bots";
import { BROWS, CHEEKS, COLORS, colour, describe, EARS, FACES, FURS, generate, GLASSES, HATS, INKS, isHex, MATERIALS, NOSES, plain, presetOf, TONES, TOPPERS, TYPES, type Avatar, type Colour } from "./avatar";
import { ColorPicker, RAINBOW } from "./colorpicker";
import { BotAvatar, faint, line, phone, wash } from "./parts";
import { SIZES } from "./render";
import { bots } from "./store";

/** The colour a thumb of the picker drags through, shown on the preview before it's chosen; and the tab shown. */
const live = ui.store({ color: "", tab: "shape" });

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

function row(label: string, extra: Child, children: Child[]): Child {
	return (
		<ui.box key={label} style={{ gap: 8 }}>
			<ui.box style={{ flexDirection: "row", gap: 8, alignItems: "center", minHeight: 24 }}>
				<ui.text style={{ fontSize: "small", fontWeight: 500, color: "text2" }}>{label}</ui.text>
				<ui.spacer />
				{extra}
			</ui.box>
			<ui.box style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>{children}</ui.box>
		</ui.box>
	);
}

/**
 * The editor: value is the avatar, name what it's of (for its shuffles);
 * onChange is given each change as what it makes of the avatar as it is
 * then, so that two clicks before a render don't undo each other.
 */
export function LookEditor({ value, name, onChange }: { value: Avatar; name: string; onChange: (change: (a: Avatar) => Avatar) => void }) {
	const set = (c: Partial<Avatar>) => onChange((a) => ({ ...a, ...c }));
	// Its tiles' avatars at SIZES.tile, which ship drawn for the shapes.
	const t = SIZES.tile + 12;
	const shown = live.color ? { ...value, color: live.color } : value;
	const custom = isHex(value.color);
	const hex = colour(value).hex;
	// Every colour a circle of the same size; the one chosen has a white ring inside it, as conduish's swatches do.
	const swatch: Style = { width: 30, height: 30, borderRadius: 15, alignItems: "center", justifyContent: "center", hover: { opacity: 0.85 }, transition: { duration: 120, colors: true } };
	/** A tile of a choice: the avatar as it would be with it; close on its face, for a face's (zoom). */
	const choice = (key: string, label: string, on: boolean, look: Avatar, pick: () => void, size = t, zoom = false) => {
		const big = Math.round(size * 1.7);
		return (
			<ui.pressable key={key} label={label} tooltip={label} checked={on} onClick={pick} style={{ ...tile(on, size, hex), overflow: "hidden" }}>
				{zoom ? (
					// Its face in the middle: the body's middle sits a tenth below the box's.
					[
						<ui.box key="face" style={{ position: "absolute", left: Math.round((size - big) / 2), top: Math.round((size - big) / 2 - big * 0.06), width: big, height: big }}>
							{/* Its face alone: nothing worn over it. */}
							<BotAvatar avatar={{ ...look, hat: "none", glasses: "none", headphones: false }} size={big} still />
						</ui.box>,
						// The one chosen ringed, over the face that fills the tile.
						on ? <ui.box key="ring" style={{ position: "absolute", left: 0, top: 0, width: size, height: size, borderRadius: 12, border: `2px solid ${hex}` as Style["border"] }} /> : null,
					]
				) : (
					<BotAvatar avatar={look} size={size - 12} still />
				)}
			</ui.pressable>
		);
	};
	/** A row of swatches: "" (its own, drawn as own) first, then colours; on picks one. */
	const swatches = (label: string, current: string, own: { hex: string; name: string }, list: Colour[], on: (id: string) => void, extra?: Child) =>
		row(label, extra ?? null, [
			<ui.box key="own" style={{ width: 30, height: 30 }}>
				<ui.pressable label={own.name} tooltip={own.name} checked={current === ""} onClick={() => on("")} style={{ ...swatch, backgroundColor: own.hex as Style["backgroundColor"] }}>
					{current === "" ? <Ring /> : null}
				</ui.pressable>
			</ui.box>,
			...list.map((c) => (
				<ui.box key={c.id} style={{ width: 30, height: 30 }}>
					<ui.pressable label={c.name} tooltip={c.name} checked={current === c.id} onClick={() => on(c.id)} style={{ ...swatch, backgroundColor: c.hex as Style["backgroundColor"] }}>
						{current === c.id ? <Ring /> : null}
					</ui.pressable>
				</ui.box>
			)),
		]);
	const seg = (label: string, v: string, options: { id: string; name: string }[], on: (v: string) => void) => (
		<ui.box key={label} style={{ gap: 8 }}>
			<ui.text style={{ fontSize: "small", fontWeight: 500, color: "text2" }}>{label}</ui.text>
			<ui.segmented label={label} value={v} options={options.map((x) => ({ value: x.id, label: x.name }))} onChange={on} />
		</ui.box>
	);
	const tabs: { id: string; name: string }[] = [
		{ id: "shape", name: "Shape" },
		{ id: "body", name: "Body" },
		{ id: "face", name: "Face" },
		{ id: "wear", name: "Wear" },
	];
	let body: Child[];
	switch (live.tab) {
		case "body":
			body = [
				<ui.box key="colour" style={{ gap: 10 }}>
					{row("Colour", custom ? <ui.text style={{ ...faint, fontFamily: "mono" }}>{value.color}</ui.text> : null, [
						<ui.box key="own" style={{ width: 30, height: 30 }}>
							<ui.pressable label={`Its own (${presetOf(value.type).label}'s)`} tooltip="Its own" checked={value.color === ""} onClick={() => ((live.color = ""), set({ color: "" }))} style={{ ...swatch, backgroundColor: presetOf(value.type).color as Style["backgroundColor"] }}>
								{value.color === "" ? <Ring /> : null}
							</ui.pressable>
						</ui.box>,
						...COLORS.map((c) => (
							<ui.box key={c.id} style={{ width: 30, height: 30 }}>
								<ui.pressable label={c.name} tooltip={c.name} checked={value.color === c.id} onClick={() => ((live.color = ""), set({ color: c.id }))} style={{ ...swatch, backgroundColor: c.hex as Style["backgroundColor"] }}>
									{value.color === c.id ? <Ring /> : null}
								</ui.pressable>
							</ui.box>
						)),
						// A colour of its own is dragged for (the box's press): a window before format 31 offers the colours alone.
						ui.format < 31 ? null : (
							<ui.box key="custom" style={{ width: 30, height: 30 }}>
								<ui.pressable label="A colour of its own" tooltip="Custom" checked={custom} onClick={() => (custom ? undefined : set({ color: hex }))} style={{ ...swatch, backgroundImage: RAINBOW as never }}>
									{custom ? <Ring /> : <ui.icon icon="plus" style={{ width: 14, height: 14, color: "#ffffff" }} />}
								</ui.pressable>
							</ui.box>
						),
					])}
					{custom ? <ColorPicker value={value.color} onLive={(h) => (live.color = h)} onChange={(h) => ((live.color = ""), set({ color: h }))} /> : null}
				</ui.box>,
				<ui.box key="finish" style={{ flexDirection: "row", flexWrap: "wrap", gap: 16, alignItems: "flex-end" }}>
					{seg("Material", value.material, MATERIALS, (v) => set({ material: v as Avatar["material"] }))}
					{seg("Tone", value.tone, TONES, (v) => set({ tone: v as Avatar["tone"] }))}
				</ui.box>,
				value.material === "fabric" ? seg("Fur", value.fur, FURS, (v) => set({ fur: v as Avatar["fur"] })) : null,
				// Ears make a body of their own, whose fur would bake: shown in clay, which draws at once.
				row(
					"Ears",
					null,
					EARS.map((x) => choice("ears-" + x.id, x.name, value.ears === x.id, { ...value, ears: x.id, material: "smooth" }, () => set({ ears: x.id }))),
				),
				row(
					"On its head",
					null,
					TOPPERS.map((x) => choice("top-" + x.id, x.name, value.topper === x.id, { ...value, topper: x.id }, () => set({ topper: x.id }))),
				),
			];
			break;
		case "face":
			body = [
				seg("Face", value.face, FACES, (v) => set({ face: v as Avatar["face"] })),
				swatches("Eyes", value.eyes, { hex: value.eyes === "" ? "#1E1A33" : "#1E1A33", name: "Its own" }, INKS.slice(1), (id) => set({ eyes: id })),
				row(
					"Nose",
					null,
					NOSES.map((x) => choice("nose-" + x.id, x.name, value.nose === x.id, { ...value, nose: x.id }, () => set({ nose: x.id }), t + 8, true)),
				),
				row(
					"Cheeks",
					null,
					CHEEKS.map((x) => choice("cheeks-" + x.id, x.name, value.cheeks === x.id, { ...value, cheeks: x.id }, () => set({ cheeks: x.id }), t + 8, true)),
				),
				row("Brows and lashes", null, [
					...BROWS.map((x) => choice("brows-" + x.id, x.name, value.brows === x.id, { ...value, brows: x.id }, () => set({ brows: x.id }), t + 8, true)),
					choice("lashes", "Lashes", value.lashes, { ...value, lashes: true }, () => onChange((a) => ({ ...a, lashes: !a.lashes })), t + 8, true),
				]),
			];
			break;
		case "wear":
			body = [
				row(
					"Hat",
					null,
					HATS.map((x) => choice("hat-" + x.id, x.id === "none" ? "No hat" : x.name, value.hat === x.id, { ...value, hat: x.id }, () => set({ hat: x.id }))),
				),
				row(
					"Glasses",
					null,
					GLASSES.map((x) => choice("glasses-" + x.id, x.id === "none" ? "No glasses" : x.name, value.glasses === x.id, { ...value, glasses: x.id }, () => set({ glasses: x.id }))),
				),
				row("Extras", null, [
					choice("headphones", "Headphones", value.headphones, { ...value, headphones: true }, () => onChange((a) => ({ ...a, headphones: !a.headphones }))),
					choice("bowtie", "Bow tie", value.bowTie, { ...value, bowTie: true }, () => onChange((a) => ({ ...a, bowTie: !a.bowTie }))),
				]),
				swatches("Their colour", value.accent, { hex: "#27272b", name: "Soft black" }, COLORS, (id) => set({ accent: id })),
			];
			break;
		default:
			body = [
				row(
					"Shape",
					<ui.text style={faint}>{`${TYPES.length} to choose from`}</ui.text>,
					// Each in its own look (its colour, nothing worn), the same whatever this one's is: drawn once, kept.
					TYPES.map((x) => choice(x.id, x.name, value.type === x.id, { ...plain(x.id), material: value.material === "fabric" ? "fabric" : value.material }, () => set({ type: x.id }))),
				),
			];
	}
	return (
		<ui.box style={{ gap: 18 }}>
			<ui.box style={{ flexDirection: "row", gap: 16, alignItems: "center" }}>
				{/* Its stage: the character at work on a wash of its colour, as it'll hop in the sidebar while it works. */}
				<ui.box style={{ width: 120, height: 120, borderRadius: 28, alignItems: "center", justifyContent: "center", backgroundColor: wash(colour(shown).hex, 16), flexShrink: 0 }}>
					<BotAvatar avatar={shown} size={84} mood="working" />
				</ui.box>
				<ui.box style={{ flexGrow: 1, flexShrink: 1, minWidth: 0, gap: 8 }}>
					<ui.text style={{ fontSize: 18, fontWeight: 600, ...line }}>{name.trim() || "Your bot"}</ui.text>
					<ui.text style={{ ...faint, whiteSpace: "normal" }}>{describe(value)}</ui.text>
					<ui.box style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
						<ui.button kind="secondary" size="sm" icon="dice" onClick={() => ((live.color = ""), onChange(() => generate(name || "bot", Math.floor(Math.random() * 1e9))))}>
							Shuffle
						</ui.button>
					</ui.box>
				</ui.box>
			</ui.box>
			<ui.segmented label="Customize" value={live.tab} options={tabs.map((x) => ({ value: x.id, label: x.name }))} onChange={(v) => (live.tab = v)} style={{ alignSelf: "flex-start" }} />
			{body}
		</ui.box>
	);
}

// The dialog a bot's page opens: its name, role and avatar, saved together.

const editing = ui.store({ bot: "", name: "", role: "", avatar: null as Avatar | null, error: "" });

export function openLook(id: string) {
	const b = bots.get(id);
	if (!b) return;
	Object.assign(editing, { bot: id, name: b.name, role: b.role, avatar: { ...b.avatar }, error: "" });
	ui.showOverlay("look");
}

async function save() {
	const b = bots.get(editing.bot);
	if (!b || !editing.avatar) return;
	try {
		await setProfile(b, { name: editing.name, role: editing.role, avatar: editing.avatar }, USER);
		ui.hideOverlay("look");
	} catch (e) {
		editing.error = e instanceof BotError ? e.message : String(e);
	}
}

export function registerLook() {
	ui.overlay({
		id: "look",
		title: "Customize",
		width: 560,
		onClose: () => void (editing.bot = ""),
		render: ({ args }) => {
			phone.on = args.compact === "1";
			const a = editing.avatar;
			if (!a) return null;
			return (
				<ui.box style={{ gap: 18, padding: "4 4 0 4" }}>
					<ui.box style={{ flexDirection: phone.on ? "column" : "row", gap: 10 }}>
						<ui.box style={phone.on ? { gap: 6 } : { flexGrow: 1, flexBasis: 0, gap: 6 }}>
							<ui.text style={{ fontSize: "small", fontWeight: 500, color: "text2" }}>Name</ui.text>
							<ui.field key="name" value={editing.name} onChange={(v) => (editing.name = v)} />
						</ui.box>
						<ui.box style={phone.on ? { gap: 6 } : { flexGrow: 1.4, flexBasis: 0, gap: 6 }}>
							<ui.text style={{ fontSize: "small", fontWeight: 500, color: "text2" }}>Role</ui.text>
							<ui.field key="role" value={editing.role} placeholder="Feature lead, keeps the apps healthy…" onChange={(v) => (editing.role = v)} />
						</ui.box>
					</ui.box>
					{/* The editor scrolls between the names and the buttons: open, the picker makes it taller than a short window. */}
					<ui.scroll style={{ maxHeight: "58vh", flexShrink: 1 }}>
						<ui.box style={{ paddingRight: 6, paddingTop: 4, paddingBottom: 4 }}>
							<LookEditor value={a} name={editing.name} onChange={(f) => (editing.avatar = f(editing.avatar ?? a))} />
						</ui.box>
					</ui.scroll>
					<ui.box style={{ flexDirection: "row", gap: 8, alignItems: "center", paddingTop: 12, borderTop: "1px solid divider" }}>
						{editing.error ? <ui.text style={{ fontSize: "small", color: "red", ...line }}>{editing.error}</ui.text> : null}
						<ui.spacer />
						<ui.button kind="ghost" size="sm" onClick={() => ui.hideOverlay("look")}>
							Cancel
						</ui.button>
						<ui.button kind="primary" size="sm" disabled={!editing.name.trim()} onClick={() => save()}>
							Save
						</ui.button>
					</ui.box>
				</ui.box>
			);
		},
	});
}
