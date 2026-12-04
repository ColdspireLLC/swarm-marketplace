// Keys as Chromium's Input.dispatchKeyEvent takes them: the window's
// (a framebuffer's key events, as the web names them) and an agent's
// ("Enter", "Control+A").

/** Windows' virtual key codes, which Chromium acts on for keys that type nothing. */
const VK: Record<string, number> = {
	Backspace: 8, Tab: 9, Enter: 13, Shift: 16, Control: 17, Alt: 18, Pause: 19, CapsLock: 20, Escape: 27, " ": 32,
	PageUp: 33, PageDown: 34, End: 35, Home: 36, ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40,
	Insert: 45, Delete: 46, Meta: 91, ContextMenu: 93,
};
const VK_CODE: Record<string, number> = {
	Semicolon: 186, Equal: 187, Comma: 188, Minus: 189, Period: 190, Slash: 191, Backquote: 192,
	BracketLeft: 219, Backslash: 220, BracketRight: 221, Quote: 222, Space: 32,
};
/** Where a character is on a US keyboard, for a key named by what it types. */
const CODE_OF: Record<string, string> = {
	" ": "Space", ";": "Semicolon", ":": "Semicolon", "=": "Equal", "+": "Equal", ",": "Comma", "<": "Comma", "-": "Minus", _: "Minus",
	".": "Period", ">": "Period", "/": "Slash", "?": "Slash", "`": "Backquote", "~": "Backquote", "[": "BracketLeft", "{": "BracketLeft",
	"\\": "Backslash", "|": "Backslash", "]": "BracketRight", "}": "BracketRight", "'": "Quote", '"': "Quote",
};

function vk(key: string, code: string): number {
	if (VK[key] !== undefined) return VK[key]!;
	if (VK_CODE[code] !== undefined) return VK_CODE[code]!;
	const f = /^F(\d{1,2})$/.exec(key);
	if (f) return 111 + Number(f[1]);
	if (/^Key[A-Z]$/.test(code)) return code.charCodeAt(3);
	if (/^Digit\d$/.test(code)) return code.charCodeAt(5);
	if (key.length === 1) {
		const c = key.toUpperCase().charCodeAt(0);
		if ((c >= 48 && c <= 57) || (c >= 65 && c <= 90)) return c;
	}
	return 0;
}

/** The editing commands macOS's Chromium takes no key for when it's driven: named, with the key. */
const EDITING: Record<string, string> = { a: "selectAll", c: "copy", v: "paste", x: "cut", z: "undo", y: "redo", b: "toggleBold", i: "toggleItalic", u: "toggleUnderline" };

export type Mods = { shift?: boolean; ctrl?: boolean; alt?: boolean; meta?: boolean };
export type KeyIn = Mods & { down: boolean; key: string; code: string; text?: string };

const modifiers = (m: Mods) => (m.alt ? 1 : 0) | (m.ctrl ? 2 : 0) | (m.meta ? 4 : 0) | (m.shift ? 8 : 0);

/** Input.dispatchKeyEvent's parameters for a key going down or up. */
export function keyEvent(e: KeyIn, platform: string): Record<string, unknown> {
	const code = e.code || CODE_OF[e.key] || (/^[a-z]$/i.test(e.key) ? `Key${e.key.toUpperCase()}` : /^\d$/.test(e.key) ? `Digit${e.key}` : e.key.length > 1 ? e.key : "");
	const out: Record<string, unknown> = { modifiers: modifiers(e), key: e.key, code, windowsVirtualKeyCode: vk(e.key, code) };
	if (!e.down) return { ...out, type: "keyUp" };
	// What it types: the text the window says, Enter's return, nothing with a command's modifier held.
	let text = e.ctrl || e.meta || e.alt ? "" : (e.text ?? (e.key.length === 1 ? e.key : ""));
	if (e.key === "Enter" && !e.ctrl && !e.meta && !e.alt) text = "\r";
	if (text) {
		out.text = text;
		out.unmodifiedText = text;
	}
	if (platform === "darwin" && (e.ctrl || e.meta) && !e.alt) {
		const command = e.shift && e.key.toLowerCase() === "z" ? "redo" : EDITING[e.key.toLowerCase()];
		if (command) out.commands = [command];
	}
	return { ...out, type: text ? "keyDown" : "rawKeyDown" };
}

const NAMES: Record<string, string> = {
	enter: "Enter", return: "Enter", tab: "Tab", escape: "Escape", esc: "Escape", backspace: "Backspace", delete: "Delete", del: "Delete",
	space: " ", up: "ArrowUp", down: "ArrowDown", left: "ArrowLeft", right: "ArrowRight", arrowup: "ArrowUp", arrowdown: "ArrowDown",
	arrowleft: "ArrowLeft", arrowright: "ArrowRight", home: "Home", end: "End", pageup: "PageUp", pagedown: "PageDown", insert: "Insert",
};
const MOD_NAMES: Record<string, keyof Mods> = { shift: "shift", control: "ctrl", ctrl: "ctrl", alt: "alt", option: "alt", meta: "meta", cmd: "meta", command: "meta", super: "meta" };

/** A key as an agent names it ("Enter", "a", "Control+Shift+K", "F5"): the key and its modifiers, null for none it knows. */
export function parseKey(combo: string): (Mods & { key: string }) | null {
	const parts = combo === "+" ? ["+"] : combo.split("+").map((p) => p.trim());
	if (combo.endsWith("++")) parts.splice(-2, 2, "+");
	const last = parts.pop();
	if (!last) return null;
	const mods: Mods = {};
	for (const p of parts) {
		const m = MOD_NAMES[p.toLowerCase()];
		if (!m) return null;
		mods[m] = true;
	}
	let key = NAMES[last.toLowerCase()] ?? last;
	if (/^f\d{1,2}$/i.test(key)) key = key.toUpperCase();
	if (key.length > 1 && VK[key] === undefined && !/^F\d{1,2}$/.test(key)) return null;
	if (key.length === 1 && mods.shift) key = key.toUpperCase();
	return { ...mods, key };
}
