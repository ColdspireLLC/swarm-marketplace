import defaults from "./defaults.txt";
import rules from "./rules.txt";
import type { Profile } from "./team";

const spec = JSON.parse(rules);
const required = Object.keys(JSON.parse(defaults)[0]);
const allowed = new Set([
	...required,
	...Object.keys(spec.extras),
	...Object.keys(spec.appearance),
	"id",
	"looks",
	"count",
	"spread",
	"reverse",
]);
const looks = new Set([...spec.look, ...Object.keys(spec.appearance), "title", "favorite"]);
function valid(k: string, v: unknown) {
	if (spec.autoColors.includes(k)) return v === "auto" || (typeof v === "string" && /^#[a-f0-9]{6}$/i.test(v));
	if (k === "id") return typeof v === "string" && /^[a-z0-9_-]{1,64}$/i.test(v);
	if (k === "at") return typeof v === "string" && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(v);
	if (Object.hasOwn(spec.text, k))
		return typeof v === "string" && v.length <= spec.text[k] && (!["model", "provider"].includes(k) || !/[\x00-\x1f]/.test(v));
	if (Object.hasOwn(spec.numbers, k)) {
		const [lo, hi, step] = spec.numbers[k];
		return typeof v === "number" && v >= lo && v <= hi && Number.isInteger(v / step);
	}
	if (Object.hasOwn(spec.choices, k)) return spec.choices[k].includes(v);
	if (spec.colors.includes(k)) return typeof v === "string" && /^#[\da-f]{6}$/i.test(v);
	return spec.flags.includes(k) && typeof v === "boolean";
}
function isLook(v: unknown) {
	if (!v || typeof v !== "object" || Array.isArray(v)) return false;
	return spec.look.every((k: string) => Object.hasOwn(v, k)) && Object.entries(v).every(([k, x]) => looks.has(k) && valid(k, x));
}
export function validate(profiles: Profile[]) {
	if (!Array.isArray(profiles) || profiles.length > 24) throw new Error("Keep up to 24 profiles.");
	const ids = new Set(),
		names = new Set();
	for (const p of profiles) {
		if (!p || typeof p !== "object" || required.some((k) => !Object.hasOwn(p, k))) throw new Error("Incomplete profile.");
		for (const [k, v] of Object.entries(p)) {
			if (!allowed.has(k)) throw new Error("Unexpected profile field.");
			if (k === "looks" ? !Array.isArray(v) || v.length > 8 || !v.every(isLook) : !valid(k, v)) throw new Error("Invalid " + k + ".");
		}
		const name = p.name.trim().toLowerCase();
		if (!name || names.has(name)) throw new Error("Give every bot a unique name.");
		if (p.id && ids.has(p.id)) throw new Error("Duplicate profile ID.");
		names.add(name);
		if (p.id) ids.add(p.id);
	}
	if (profiles.some((p) => p.partner && (p.partner === p.id || !ids.has(p.partner))))
		throw Error("Choose another member of this team as a partner.");
}
// A code contains appearance only. Use the same allowlist and ranges as
// stored profiles, and never merge arbitrary JSON into a live draft.
// The original fit was shared by headwear, neckwear, audio and charms.
// Fill independent slots once for older looks before applying defaults.
export function withAppearance<T extends Record<string, unknown>>(p: T): T {
	const q = { ...spec.appearance, ...p };
	for (const slot of ["neck", "audioGear", "charm"])
		for (const key of ["offsetX", "offsetY", "scale", "angle"]) {
			const field = fitField(slot, key);
			if (!Object.hasOwn(p, field)) q[field] = q[key];
		}
	return q;
}
export function fitField(slot: string, key: string) {
	return slot === "extra" ? key : slot + key[0]!.toUpperCase() + key.slice(1);
}
const fields = [...new Set<string>([...spec.look, ...Object.keys(spec.appearance)])];
export function lookCode(p: Profile) {
	const normalized = withAppearance(p);
	const values = Object.fromEntries(
		fields.filter((k) => normalized[k] !== undefined && normalized[k] !== spec.appearance[k]).map((k) => [k, normalized[k]]),
	);
	return "buds1." + btoa(JSON.stringify(values)).replace(/=+$/, "");
}
export function parseLook(code: string): Record<string, unknown> {
	try {
		if (code.length > 4096 || !/^buds1\.[A-Za-z0-9+/]+$/.test(code)) throw Error();
		const data = code.slice(6);
		const value = JSON.parse(atob(data.padEnd(Math.ceil(data.length / 4) * 4, "=")));
		if (!value || typeof value !== "object" || Array.isArray(value) || Object.keys(value).some((k) => !fields.includes(k))) throw Error();
		const look = { ...spec.appearance, ...value };
		if (isLook(look)) return look;
	} catch {}
	throw Error("Use a complete Buds appearance code.");
}
