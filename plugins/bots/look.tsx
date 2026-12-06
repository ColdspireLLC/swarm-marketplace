// Making a bot's avatar: its preview, and a row each of shapes, faces and
// accessories drawn as they'd look on it, its colours (or one of its own,
// picked: colorpicker.tsx), a symbol or an emoji, and Shuffle. The form has it inline; a
// bot's page opens it in a dialog (Customize), with its name and role.
import { ui, type Child, type Style } from "swarm";
import { BotError, setProfile, USER } from "./bots";
import { ACCESSORIES, ANIMALS, COLORS, colour, FACES, MARKINGS, NOSES, TONES, generate, isHex, SHAPES, type Avatar, type Expression } from "./avatar";
import { ColorPicker, RAINBOW } from "./colorpicker";
import { BotAvatar, faint, line, phone, wash } from "./parts";

/** The colour a thumb of the picker drags through, shown on the preview before it's chosen. */
const live = ui.store({ color: "" });
import { bots } from "./store";

/** A choice's tile: no outline, no mark; the one chosen is filled with the bot's colour, mixed into the page's, and its avatar is drawn larger. */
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

/** The editor: value is the avatar, name what it's of (for its shuffles); onChange is told each change. */
export function LookEditor({ value, name, onChange }: { value: Avatar; name: string; onChange: (a: Avatar) => void }) {
	const set = (c: Partial<Avatar>) => onChange({ ...value, ...c });
	const t = phone.on ? 44 : 42;
	const shown = live.color ? { ...value, color: live.color } : value;
	const custom = isHex(value.color);
	const hex = colour(value.color).hex;
	// Every colour a circle of the same size; the one chosen has a white ring inside it, as conduish's swatches do.
	const swatch: Style = { width: 30, height: 30, borderRadius: 15, alignItems: "center", justifyContent: "center", hover: { opacity: 0.85 }, transition: { duration: 120, colors: true } };
	const faceTile = (id: Expression, title: string) => {
		const shown: Avatar = { ...value, face: id, icon: id === "icon" ? value.icon || "sparkle" : value.icon, emoji: id === "emoji" ? value.emoji || "🙂" : value.emoji };
		return (
			<ui.pressable key={id} label={title} tooltip={title} checked={value.face === id} onClick={() => set({ face: id, icon: shown.icon, emoji: shown.emoji })} style={tile(value.face === id, t, hex)}>
				<BotAvatar avatar={shown} size={value.face === id ? t - 8 : t - 12} />
			</ui.pressable>
		);
	};
	return (
		<ui.box style={{ gap: 18 }}>
			<ui.box style={{ flexDirection: "row", gap: 16, alignItems: "center" }}>
				{/* Its stage: the character at work on a wash of its colour, as it'll hop in the sidebar while it works. */}
				<ui.box style={{ width: 112, height: 112, borderRadius: 28, alignItems: "center", justifyContent: "center", backgroundColor: wash(hex, 16), flexShrink: 0 }}>
					<BotAvatar avatar={shown} size={92} mood="working" />
				</ui.box>
				<ui.box style={{ flexGrow: 1, flexShrink: 1, minWidth: 0, gap: 8 }}>
					<ui.text style={{ fontSize: 18, fontWeight: 600, ...line }}>{name.trim() || "Your bot"}</ui.text>
					<ui.text style={{ ...faint, whiteSpace: "normal" }}>{[`A ${custom ? "" : colour(value.color).name.toLowerCase() + " "}${SHAPES.find((s) => s.id === value.shape)?.name.toLowerCase()}`, value.accessory !== "none" ? `with ${value.accessory === "ears" || value.accessory === "horns" ? "" : "a "}${ACCESSORIES.find((x) => x.id === value.accessory)?.name.toLowerCase()}` : ""].filter(Boolean).join(" ")}</ui.text>
					<ui.box style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
						<ui.button kind="secondary" size="sm" icon="dice" onClick={() => onChange(generate(name || "bot", Math.floor(Math.random() * 1e9)))}>
							Shuffle
						</ui.button>
					</ui.box>
				</ui.box>
			</ui.box>
			{row(
				"Animals",
				null,
				ANIMALS.map((x) => {
					const look: Avatar = { ...x.avatar };
					const on = (Object.keys(x.avatar) as (keyof typeof x.avatar)[]).every((k) => value[k] === x.avatar[k]);
					return (
						<ui.pressable key={x.id} label={x.name} tooltip={x.name} checked={on} onClick={() => ((live.color = ""), onChange(look))} style={tile(on, t, colour(look.color).hex)}>
							<BotAvatar avatar={look} size={on ? t - 8 : t - 12} />
						</ui.pressable>
					);
				}),
			)}
			{row(
				"Shape",
				null,
				SHAPES.map((s) => (
					<ui.pressable key={s.id} label={s.name} tooltip={s.name} checked={value.shape === s.id} onClick={() => set({ shape: s.id })} style={tile(value.shape === s.id, t, hex)}>
						<BotAvatar avatar={{ ...value, shape: s.id }} size={value.shape === s.id ? t - 8 : t - 12} />
					</ui.pressable>
				)),
			)}
			<ui.box key="colour" style={{ gap: 10 }}>
				{row("Colour", custom ? <ui.text style={{ ...faint, fontFamily: "mono" }}>{value.color}</ui.text> : null, [
					...COLORS.map((c) => (
						<ui.box key={c.id} style={{ width: 30, height: 30 }}>
							<ui.pressable label={c.name} tooltip={c.name} checked={value.color === c.id} onClick={() => ((live.color = ""), set({ color: c.id }))} style={{ ...swatch, backgroundColor: c.hex as Style["backgroundColor"] }}>
								{value.color === c.id ? <Ring /> : null}
							</ui.pressable>
						</ui.box>
					)),
					// A colour of its own is dragged for (the box's press): a window before format 31 offers the colours alone.
					ui.format < 31 ? null : <ui.box key="custom" style={{ width: 30, height: 30 }}>
						<ui.pressable label="A colour of its own" tooltip="Custom" checked={custom} onClick={() => (custom ? undefined : set({ color: colour(value.color).hex }))} style={{ ...swatch, backgroundImage: RAINBOW as never }}>
							{custom ? <Ring /> : <ui.icon icon="plus" style={{ width: 14, height: 14, color: "#ffffff" }} />}
						</ui.pressable>
					</ui.box>,
				])}
				{custom ? <ColorPicker value={value.color} onLive={(hex) => (live.color = hex)} onChange={(hex) => ((live.color = ""), set({ color: hex }))} /> : null}
			</ui.box>
			{row(
				"Face",
				value.face === "icon" || value.face === "emoji" ? (
					<ui.iconPicker label={value.face === "icon" ? "Choose its symbol" : "Choose its emoji"} value={value.face === "icon" ? { icon: value.icon } : { emoji: value.emoji }} emoji={value.face === "emoji"} onChange={(m) => (m.emoji ? set({ face: "emoji", emoji: m.emoji }) : m.icon ? set({ face: "icon", icon: m.icon }) : undefined)} style={{ borderRadius: "control", padding: "2 8", hover: { backgroundColor: "hover" } }}>
						<ui.box style={{ flexDirection: "row", gap: 4, alignItems: "center" }}>
							<ui.text style={{ fontSize: "small", color: "accent" }}>{value.face === "icon" ? "Choose a symbol" : "Choose an emoji"}</ui.text>
							<ui.icon icon="chevron-down" style={{ width: 10, height: 10, color: "accent" }} />
						</ui.box>
					</ui.iconPicker>
				) : null,
				FACES.map((f) => faceTile(f.id, f.name)),
			)}
			{row(
				"Nose",
				null,
				NOSES.map((x) => (
					<ui.pressable key={x.id} label={x.name} tooltip={x.name} checked={value.nose === x.id} onClick={() => set({ nose: x.id })} style={tile(value.nose === x.id, t, hex)}>
						<BotAvatar avatar={{ ...value, nose: x.id }} size={value.nose === x.id ? t - 8 : t - 12} />
					</ui.pressable>
				)),
			)}
			{row(
				"Markings",
				value.marking === "none" ? null : <ui.segmented label="Their tone" value={value.tone} options={TONES.map((x) => ({ value: x.id, label: x.name }))} onChange={(v) => set({ tone: v as Avatar["tone"] })} />,
				MARKINGS.map((x) => (
					<ui.pressable key={x.id} label={x.name} tooltip={x.name} checked={value.marking === x.id} onClick={() => set({ marking: x.id })} style={tile(value.marking === x.id, t, hex)}>
						<BotAvatar avatar={{ ...value, marking: x.id }} size={value.marking === x.id ? t - 8 : t - 12} />
					</ui.pressable>
				)),
			)}
			{row(
				"Accessory",
				null,
				ACCESSORIES.map((x) => (
					<ui.pressable key={x.id} label={x.name} tooltip={x.name} checked={value.accessory === x.id} onClick={() => set({ accessory: x.id })} style={tile(value.accessory === x.id, t, hex)}>
						<BotAvatar avatar={{ ...value, accessory: x.id }} size={value.accessory === x.id ? t - 8 : t - 12} />
					</ui.pressable>
				)),
			)}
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
							<LookEditor value={a} name={editing.name} onChange={(v) => (editing.avatar = v)} />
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
