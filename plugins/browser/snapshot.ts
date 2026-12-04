// A page as an agent reads it: Chromium's accessibility tree as an
// outline of roles and names, each element with a ref to act on it by,
// as Playwright's and t3code's snapshots are.

/** A node of Accessibility.getFullAXTree's. */
export type AXNode = {
	nodeId: string;
	ignored?: boolean;
	role?: { value?: string };
	name?: { value?: unknown };
	value?: { value?: unknown };
	properties?: { name: string; value?: { value?: unknown } }[];
	childIds?: string[];
	backendDOMNodeId?: number;
};

export type Snapshot = {
	text: string;
	/** Each ref's element, by Chromium's backend node id. */
	refs: Map<string, number>;
	/** Whether the outline was cut to fit. */
	cut: boolean;
};

/** Roles that say nothing themselves: what's under them is listed in their place. */
const THROUGH = new Set(["none", "generic", "GenericContainer", "RootWebArea", "presentation", "Section", "group", "LayoutTable", "LayoutTableRow", "LayoutTableCell", "Ignored", "IframePresentational"]);
/** Roles left out, with what's under them. */
const DROPPED = new Set(["InlineTextBox", "LineBreak", "ListMarker", "RubyAnnotation"]);
/** Roles whose value is what the user set, said after their name. */
const VALUED = new Set(["textbox", "searchbox", "combobox", "spinbutton", "slider", "TextField", "ComboBoxSelect"]);

const LIMIT = 20_000;

const clip = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1) + "…" : s);
const one = (v: unknown) => String(v ?? "").replace(/\s+/g, " ").trim();
const quoted = (s: string) => JSON.stringify(s);

type Item = { text: string } | { line: string; children: Item[] };

/**
 * The outline of nodes, from the element of backend id only when given
 * (a part of a long page), every element named with a ref: e1 on, or
 * from the number after from, indented as deep as indent says.
 */
export function outline(nodes: AXNode[], options: { only?: number; limit?: number; from?: number; indent?: number } = {}): Snapshot {
	const byId = new Map(nodes.map((n) => [n.nodeId, n]));
	const refs = new Map<string, number>();
	// Refs go on from the outline before it: a frame's after its page's.
	let n = options.from ?? 0;
	const prop = (node: AXNode, name: string) => node.properties?.find((p) => p.name === name)?.value?.value;

	const walk = (node: AXNode): Item[] => {
		const role = node.role?.value ?? "";
		if (DROPPED.has(role)) return [];
		const kids = () => (node.childIds ?? []).flatMap((id) => {
			const c = byId.get(id);
			return c ? walk(c) : [];
		});
		if (role === "StaticText") {
			const text = one(node.name?.value);
			return text ? [{ text }] : [];
		}
		const name = one(node.name?.value);
		if (node.ignored || (THROUGH.has(role) && !name)) return kids();
		if (THROUGH.has(role) && role !== "group") return kids();

		let line = role || "element";
		if (name) line += ` ${quoted(clip(name, 200))}`;
		const level = prop(node, "level");
		if (level !== undefined) line += ` [level=${level}]`;
		const checked = prop(node, "checked");
		if (checked === "true" || checked === true) line += " [checked]";
		if (checked === "mixed") line += " [mixed]";
		const pressed = prop(node, "pressed");
		if (pressed === "true" || pressed === true) line += " [pressed]";
		const expanded = prop(node, "expanded");
		if (expanded === true) line += " [expanded]";
		if (expanded === false) line += " [collapsed]";
		if (prop(node, "selected") === true) line += " [selected]";
		if (prop(node, "disabled") === true) line += " [disabled]";
		if (prop(node, "required") === true) line += " [required]";
		if (prop(node, "focused") === true) line += " [focused]";
		if (prop(node, "invalid") && prop(node, "invalid") !== "false") line += " [invalid]";
		if (node.backendDOMNodeId) {
			const ref = `e${++n}`;
			refs.set(ref, node.backendDOMNodeId);
			line += ` [ref=${ref}]`;
		}
		const url = one(prop(node, "url"));
		if (role === "link" && url) line += ` → ${clip(url, 160)}`;

		let children = kids();
		// What's under it only says its name again: a link's or a button's own text.
		const texts = children.every((c) => "text" in c) ? children.map((c) => (c as { text: string }).text).join(" ") : null;
		if (texts !== null) {
			children = [];
			const value = VALUED.has(role) ? one(node.value?.value) : "";
			const said = value || (texts && texts !== name && !name.includes(texts) ? texts : "");
			if (said) line += `: ${clip(said, 400)}`;
		} else if (VALUED.has(role) && one(node.value?.value)) {
			line += `: ${clip(one(node.value?.value), 400)}`;
		}
		return [{ line, children }];
	};

	let roots = nodes.filter((x) => x.role?.value === "RootWebArea").slice(0, 1);
	if (!roots.length && nodes.length) roots = [nodes[0]!];
	if (options.only !== undefined) {
		const at = nodes.find((x) => x.backendDOMNodeId === options.only);
		roots = at ? [at] : [];
	}
	const items = roots.flatMap(walk);

	const limit = options.limit ?? LIMIT;
	const lines: string[] = [];
	let size = 0;
	let cut = false;
	const put = (list: Item[], depth: number) => {
		for (const it of list) {
			if (cut) return;
			const line = "  ".repeat(depth) + ("text" in it ? `- text: ${clip(it.text, 400)}` : `- ${it.line}`);
			if (size + line.length + 1 > limit) {
				cut = true;
				return;
			}
			lines.push(line);
			size += line.length + 1;
			if (!("text" in it)) put(it.children, depth + 1);
		}
	};
	put(items, options.indent ?? 0);
	return { text: lines.join("\n"), refs, cut };
}
