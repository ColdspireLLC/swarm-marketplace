// What the Flux plugin draws (SWARM-188): an issue as bb's Flux panel
// shows it, in Swarm's look: its key, title and parent, its properties
// as pickers opening Swarm's own menus, its description with task lists,
// code and links, its sub-issues and its activity. Colors are the
// theme's tokens, so it follows the user's theme, dark and contrast;
// icons are Swarm's and Nucleo's, and Flux's status and priority glyphs
// are drawn on canvases.
import { ui, type Child, type ColorValue, type Style } from "swarm";
import type { Comment, Issue, IssueDetail, Label, Member, Project } from "./contract";
import type { CommentAgent } from "./agent";
import { agentLogo } from "./agentlogos";
import { COLORS, PRIORITIES, PRIORITY_LABELS, SEARCH, STATUSES, STATUS_LABELS, type ColorName, type Priority, type Status } from "./flux";
import { asIcon, colorOf, emojiSrc, glyphBytes, MARK_HEX } from "./marks";
export { colorOf };
import { loadVideo, pictureBytes, sourceOf, videoOf, type PictureSource } from "./pictures";
import { isVideoUrl } from "./assets";
import { STATUS_COLOR, labelMark, memberMark, priorityMark, statusMark } from "./menumarks";
import { dayDelta, dueLabel } from "./dates";
import { dueItems } from "./due";
import { phone, TAP } from "./phone";
import { HTML_IMAGE, readImageTag, type ImageTag } from "./markdown";

/** "N waiting to send": a click opens the changes, oldest first, in a menu. */
export function PendingMenu({ items }: { items: { seq: number; label: string }[] }) {
	if (items.length === 0) return null;
	const title = `${items.length} waiting to send`;
	return (
		<ui.menu label={title} wide style={{ flexDirection: "row", gap: 6, alignItems: "center", height: 24, paddingLeft: 6, paddingRight: 6, flexShrink: 0, borderRadius: "control", color: "text2", backgroundColor: "transparent", hover: { backgroundColor: "hover", color: "text" }, checked: { backgroundColor: "hover", color: "text" } }}>
			<ui.icon icon="clock" style={{ width: 12, height: 12, color: "currentColor", flexShrink: 0 }} />
			<ui.text style={{ fontSize: 12, color: "currentColor" }}>{title}</ui.text>
			<ui.heading>Sent when Flux is back</ui.heading>
			{items.map((item) => <ui.item key={item.seq}>{item.label}</ui.item>)}
		</ui.menu>
	);
}

/** Flux's status glyph: a ring, filled as far as the work has come. */
export function StatusIcon({ status, size = 14 }: { status: Status; size?: number }) {
	const c = STATUS_COLOR[status];
	return (
		<ui.canvas label={STATUS_LABELS[status]} width={14} height={14} style={{ width: size, height: size, flexShrink: 0 }}
			draw={(g) => {
				switch (status) {
					case "backlog":
						for (let i = 0; i < 12; i++) g.arc(7, 7, 6, i * 30 - 90, i * 30 - 77, { stroke: c, lineWidth: 1.5 });
						break;
					case "todo":
						g.circle(7, 7, 6, { stroke: c, lineWidth: 1.5 });
						break;
					case "progress":
					case "review":
						g.circle(7, 7, 6, { stroke: c, lineWidth: 1.5 });
						g.arc(7, 7, 4, -90, status === "progress" ? 180 : 90, { fill: c });
						break;
					case "complete":
						g.circle(7, 7, 6, { fill: c });
						g.path("M4.2 7.15 L6.15 9.1 L9.8 5.25", { stroke: "bg", lineWidth: 1.5 });
						break;
					case "canceled":
						g.circle(7, 7, 6, { fill: c });
						g.path("M5 5 L9 9 M9 5 L5 9", { stroke: "bg", lineWidth: 1.5 });
						break;
				}
			}} />
	);
}

/** Flux's priority glyph: bars as high as it is; urgent, a red mark. */
export function PriorityIcon({ priority, size = 14 }: { priority: Priority; size?: number }) {
	if (priority === "none") return <ui.text style={{ fontSize: 14, color: "text2", width: size, textAlign: "center" }}>–</ui.text>;
	const level = { urgent: 4, high: 3, medium: 2, low: 1 }[priority];
	return (
		<ui.canvas label={PRIORITY_LABELS[priority]} width={14} height={14} style={{ width: size, height: size, flexShrink: 0 }}
			draw={(g) => {
				if (priority === "urgent") {
					g.rect(0.5, 0.5, 13, 13, "red", { radius: 3 });
					g.rect(6.2, 3, 1.6, 5.5, "white", { radius: 0.8 });
					g.rect(6.2, 9.6, 1.6, 1.6, "white", { radius: 0.8 });
					return;
				}
				for (let i = 0; i < 3; i++) g.rect(1.5 + i * 4, 10 - i * 3.2, 3, 3 + i * 3.2, i < level ? "text" : "borderStrong", { radius: 1 });
			}} />
	);
}

/**
 * A member's avatar, as Flux's (WorkspaceAvatar): their picture, read with
 * the token where it's Flux's, or their initial on their color while it
 * comes or when there's none, in a rounded square. No member is Flux's
 * unassigned mark.
 */
export function Avatar({ member, size = 18 }: { member: Member | undefined; size?: number }) {
	if (!member) return <Unassigned size={size} />;
	const bytes = pictureBytes(member.avatarUrl);
	const box = { width: size, height: size, borderRadius: size >= 28 ? 6 : 4, flexShrink: 0, overflow: "hidden", alignItems: "center", justifyContent: "center" } as const;
	if (bytes) return <ui.image src={bytes} alt="" tooltip={member.name} style={{ ...box, objectFit: "cover" }} />;
	return (
		<ui.box label={member.name} style={{ ...box, backgroundColor: colorOf[member.avatarColor] }}>
			<ui.text style={{ color: "white", fontSize: Math.max(9, Math.round(size * 0.55)), fontWeight: 600 }}>{(member.name || member.username).trim().slice(0, 1).toUpperCase()}</ui.text>
		</ui.box>
	);
}

/** A workspace as its mark needs it: a connection's, or one a token reaches. */
export interface WorkspaceLook {
	name: string;
	color?: string;
	imageUrl?: string | null;
}

/** A workspace's color, as Flux keeps it. */
function workspaceColor(workspace: WorkspaceLook | null): ColorName {
	const c = workspace?.color;
	return (COLORS as readonly string[]).includes(c ?? "") ? (c as ColorName) : "gray";
}

/** A workspace's initial, as Flux's WorkspaceAvatar draws it without a logo; fallback's (its URL) without a name. */
function workspaceInitial(workspace: WorkspaceLook | null, fallback: string): string {
	return (workspace?.name || fallback || "F").replace(/^https?:\/\//, "").trim().slice(0, 1).toUpperCase();
}

/**
 * A workspace's mark, as Flux's WorkspaceAvatar: its logo, read through
 * from (the workspace's own Flux), else its initial on its color, in a
 * rounded square.
 */
export function WorkspaceLogo({ workspace, fallback = "", from, size }: { workspace: WorkspaceLook | null; fallback?: string; from: PictureSource; size: number }) {
	const box = { width: size, height: size, flexShrink: 0, borderRadius: Math.round(size / 4), overflow: "hidden", alignItems: "center", justifyContent: "center" } as const;
	const logo = pictureBytes(workspace?.imageUrl, from);
	if (logo) return <ui.image src={logo} alt="" style={{ ...box, objectFit: "cover" }} />;
	return (
		<ui.box style={{ ...box, backgroundColor: colorOf[workspaceColor(workspace)] }}>
			<ui.text style={{ color: "white", fontSize: Math.round(size * 0.6), fontWeight: 600 }}>{workspaceInitial(workspace, fallback)}</ui.text>
		</ui.box>
	);
}

/** The same, as a menu item's mark. */
export function workspaceMenuMark(workspace: WorkspaceLook | null, fallback: string, from: PictureSource): { mark: Uint8Array } | { initial: string; tint: string } {
	const logo = pictureBytes(workspace?.imageUrl, from);
	return logo ? { mark: logo } : { initial: workspaceInitial(workspace, fallback), tint: MARK_HEX[workspaceColor(workspace)] };
}

/**
 * A coding agent's avatar, as Flux's (AgentAvatar): its provider's mark in
 * the provider's color, the light theme's or the dark's, on a neutral tile;
 * its initial where it has no mark.
 */
export function AgentAvatar({ agent: said, size = 20 }: { agent: CommentAgent; size?: number }) {
	// A comment whose agent has no mark is drawn with its provider's, as Swarm has it.
	const agent = said.icon ? said : { ...said, ...agentLogo(said.provider) };
	const box = { width: size, height: size, borderRadius: 4, flexShrink: 0, alignItems: "center", justifyContent: "center", backgroundColor: "color-mix(in srgb, text 8%, transparent)" } as const;
	const mark = Math.round(size * 0.7);
	const light = agentMark(agent, "light");
	const dark = agentMark(agent, "dark");
	return (
		<ui.box label={agent.name} tooltip={agent.name} style={box}>
			{light && dark ? [
				<ui.image key="light" src={light} alt="" style={{ width: mark, height: mark, dark: { display: "none" } }} />,
				<ui.image key="dark" src={dark} alt="" style={{ width: mark, height: mark, display: "none", dark: { display: "flex" } }} />,
			] : <ui.text style={{ fontSize: Math.max(9, Math.round(size * 0.55)), fontWeight: 600 }}>{agent.name.trim().slice(0, 1).toUpperCase() || "?"}</ui.text>}
		</ui.box>
	);
}

// Flux draws an agent's mark as a mask: its shape in the tint, whatever
// colors the SVG has. A picture here is the SVG with each of its colors
// the tint, made once each.
const agentMarks = new Map<string, Uint8Array | null>();
function agentMark(agent: CommentAgent, theme: "light" | "dark"): Uint8Array | null {
	if (!agent.icon) return null;
	const tint = agent.tint?.[theme] ?? (theme === "dark" ? "#ececec" : "#1f1f1f");
	const key = tint + agent.icon;
	if (agentMarks.has(key)) return agentMarks.get(key)!;
	let bytes: Uint8Array | null = null;
	try {
		const svg = new TextDecoder().decode(Uint8Array.fromBase64(agent.icon.slice(agent.icon.indexOf(",") + 1)));
		const tinted = svg
			.replace(/\b(fill|stroke|stop-color)\s*=\s*"(?!none")[^"]*"/gi, `$1="${tint}"`)
			.replace(/\b(fill|stroke|stop-color)\s*:\s*(?!none)[^;"']+/gi, `$1:${tint}`)
			.replace(/<svg\b(?![^>]*\bfill\s*=)/i, `<svg fill="${tint}"`);
		if (/<svg\b/i.test(tinted)) bytes = new TextEncoder().encode(tinted);
	} catch {
		bytes = null;
	}
	agentMarks.set(key, bytes);
	return bytes;
}

/** Flux's unassigned mark (UnassignedAvatar): a dotted square round a person. */
export function Unassigned({ size = 18 }: { size?: number }) {
	return (
		<ui.canvas width={20} height={20} label="Unassigned" style={{ width: size, height: size, flexShrink: 0 }} draw={(g) => {
			for (let i = 0; i < 24; i++) {
				// The dotted outline: dots along a rounded square, as its dash does.
				const t = (i / 24) * 4;
				const side = Math.floor(t);
				const f = t - side;
				const at = 2.5 + f * 15;
				const [x, y] = side === 0 ? [at, 0.6] : side === 1 ? [19.4, at] : side === 2 ? [20 - at, 19.4] : [0.6, 20 - at];
				g.circle(x, y, 0.6, "text3");
			}
			g.circle(10, 7.65, 1.85, "text3");
			g.path("M6.45 13.7c.4-1.75 1.75-2.75 3.55-2.75s3.15 1 3.55 2.75c.08.32-.16.65-.5.65H6.95c-.34 0-.58-.33-.5-.65Z", "text3");
		}} />
	);
}

/** Flux's own mark: the three chevrons, in the text's color. */
export function FluxMark({ size = 14, color = "text2" }: { size?: number; color?: ColorValue }) {
	return <ui.icon icon="icon.svg" style={{ width: size, height: size, color, flexShrink: 0 }} />;
}

/** A project's mark: its emoji or icon, or its key's first letter in its color. No project is Flux's own mark. */
export function ProjectMark({ project, size = 14 }: { project: Project | undefined; size?: number }) {
	if (!project) return <FluxMark size={size} />;
	const box = { width: size, height: size, flexShrink: 0 } as const;
	const emoji = emojiSrc(project.emoji);
	if (emoji) return <ui.image src={emoji} alt="" tooltip={project.name} style={box} />;
	const icon = asIcon(project?.icon);
	if (icon && project) return <ui.icon icon={icon} style={{ ...box, color: colorOf[project.color] }} />;
	const glyph = glyphBytes(project.icon, MARK_HEX[project.color]);
	if (glyph) return <ui.image src={glyph} alt="" tooltip={project.name} style={box} />;
	return (
		<ui.box style={{ width: size, height: size, borderRadius: 3, backgroundColor: project ? colorOf[project.color] : "text3", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
			<ui.text style={{ color: "white", fontSize: Math.round(size * 0.6), fontWeight: 700 }}>{(project?.key ?? "?").slice(0, 1)}</ui.text>
		</ui.box>
	);
}

/** A property's chip, as bb's, in Swarm's look: it opens Swarm's menu of the choices. */
/**
 * Under the pointer, a control on the raised surface: a little of the
 * text's color over it. The theme's hover is for the page, and on the
 * raised surface, already as light in the dark theme, it doesn't show.
 */
export const RAISED_HOVER = "color-mix(in srgb, text 8%, raised)";

const CHIP: Style = {
	height: 28, paddingLeft: 9, paddingRight: 10, gap: 6, borderRadius: "control", flexDirection: "row", alignItems: "center",
	border: "1px solid border", backgroundColor: "raised", color: "text",
	hover: { backgroundColor: RAISED_HOVER, borderColor: "borderStrong" }, checked: { backgroundColor: RAISED_HOVER, borderColor: "borderStrong" },
	// No ring of its own: Swarm's shows as the keys reach it, not as a
	// click or its menu closing leaves it the focus, as the other menus'.
	transition: { duration: 120, colors: true },
};
const SQUARE: Style = { ...CHIP, width: 28, paddingLeft: 0, paddingRight: 0, justifyContent: "center" };
const CHIP_PHONE: Style = { ...CHIP, height: 34, paddingLeft: 11, paddingRight: 12 };
const SQUARE_PHONE: Style = { ...SQUARE, width: 34, height: 34 };

/** What the panel changes an issue with. */
export interface Edits {
	update(patch: Partial<Pick<Issue, "status" | "priority" | "assigneeIds" | "labelIds" | "dueDate">>): unknown;
}

/** The issue's properties, each a picker. */
export function Properties({ issue, project, members, labels, me, edits, start }: {
	issue: Issue; project?: Project; members: Member[]; labels: Label[]; me?: string; edits: Edits; start?: () => unknown;
}) {
	const assignees = members.filter((m) => issue.assigneeIds.includes(m.id));
	const chosen = labels.filter((l) => issue.labelIds.includes(l.id));
	// A finger's size on a phone, a little more room around the words.
	const chip = phone ? CHIP_PHONE : CHIP;
	const square = phone ? SQUARE_PHONE : SQUARE;
	const toggle = (list: string[], id: string) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);
	return (
		<ui.box style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
			{project && (
				<ui.box style={chip} label={"Project: " + project.name}>
					<ProjectMark project={project} />
					<ui.text style={{ fontSize: 13 }}>{project.name}</ui.text>
				</ui.box>
			)}
			<ui.menu label={"Status: " + STATUS_LABELS[issue.status]} style={chip}>
				<StatusIcon status={issue.status} />
				<ui.text style={{ fontSize: 13 }}>{STATUS_LABELS[issue.status]}</ui.text>
				{() => STATUSES.map((s) => <ui.item key={s} {...statusMark(s)} checked={issue.status === s} onClick={() => edits.update({ status: s })}>{STATUS_LABELS[s]}</ui.item>)}
			</ui.menu>
			<ui.menu label={"Priority: " + PRIORITY_LABELS[issue.priority]} tooltip={PRIORITY_LABELS[issue.priority]} style={issue.priority === "none" ? square : chip}>
				<PriorityIcon priority={issue.priority} />
				{issue.priority !== "none" && <ui.text style={{ fontSize: 13 }}>{PRIORITY_LABELS[issue.priority]}</ui.text>}
				{() => PRIORITIES.map((p) => <ui.item key={p} {...priorityMark(p)} checked={issue.priority === p} onClick={() => edits.update({ priority: p })}>{PRIORITY_LABELS[p]}</ui.item>)}
			</ui.menu>
			<ui.menu label={assignees.length ? "Assignees: " + assignees.map((m) => m.name).join(", ") : "Assign"} tooltip="Assignees" search={SEARCH.assignees} style={assignees.length === 1 ? square : chip}>
				{assignees.length === 0 ? <Unassigned size={16} /> : assignees.slice(0, 3).map((m) => <Avatar key={"av-" + m.id} member={m} />)}
				{assignees.length > 1 && <ui.text style={{ fontSize: 13 }}>{String(assignees.length)}</ui.text>}
				{() => [
					me && <ui.item key="me" icon="user" onClick={() => edits.update({ assigneeIds: toggle(issue.assigneeIds, me) })}>{issue.assigneeIds.includes(me) ? "Unassign me" : "Assign to me"}</ui.item>,
					me && <ui.separator key="sep" />,
					members.map((m) => <ui.item key={m.id} {...memberMark(m)} checked={issue.assigneeIds.includes(m.id)} detail={"@" + m.username} onClick={() => edits.update({ assigneeIds: toggle(issue.assigneeIds, m.id) })}>{m.name}</ui.item>),
				]}
			</ui.menu>
			<ui.menu label={chosen.length ? "Labels: " + chosen.map((l) => l.name).join(", ") : "Labels"} tooltip="Labels" search={SEARCH.labels} style={chosen.length ? chip : square}>
				{chosen.length === 0 && <ui.icon icon="tag" style={{ width: 14, height: 14, color: "text2" }} />}
				{chosen.map((l) => (
					<ui.box key={"lb-" + l.id} style={{ flexDirection: "row", gap: 5, alignItems: "center" }}>
						<ui.box style={{ width: 7, height: 7, borderRadius: "full", backgroundColor: colorOf[l.color] }} />
						<ui.text style={{ fontSize: 13 }}>{l.name}</ui.text>
					</ui.box>
				))}
				{() => labels.length === 0 ? <ui.item key="none" disabled>No labels yet</ui.item> : labels.map((l) => <ui.item key={l.id} {...labelMark(l.color)} checked={issue.labelIds.includes(l.id)} onClick={() => edits.update({ labelIds: toggle(issue.labelIds, l.id) })}>{l.name}</ui.item>)}
			</ui.menu>
			<ui.menu label={issue.dueDate ? "Due " + dueLabel(issue.dueDate) : "Due date"} tooltip="Due date" style={issue.dueDate ? chip : square}>
				<ui.icon icon="calendar" style={{ width: 14, height: 14, color: issue.dueDate && dayDelta(issue.dueDate) < 0 ? "red" : "text2" }} />
				{issue.dueDate && <ui.text style={{ fontSize: 13 }}>{dueLabel(issue.dueDate)}</ui.text>}
				{() => dueItems(issue.dueDate, (dueDate) => edits.update({ dueDate }))}
			</ui.menu>
			{start && (
				<ui.pressable label="Start agent" onClick={start} style={chip}>
					<ui.icon icon="robot" style={{ width: 14, height: 14, color: "text2" }} />
					<ui.text style={{ fontSize: 13 }}>Start agent</ui.text>
				</ui.pressable>
			)}
		</ui.box>
	);
}

/** Markdown's inline: `code`, [links](url), **bold** and *emphasis*, as one paragraph's runs. */
/** What an @name is: a member, or a project (which a click opens); null for neither, left as text. */
export type MentionOf = (name: string) => { kind: "member" } | { kind: "project"; open: () => void } | null;

const mentionChip: Style = { backgroundColor: "hover", borderRadius: 4, fontWeight: 500 };

export function inlineText(text: string, mention?: MentionOf): Child[] {
	const out: Child[] = [];
	const re = /`([^`]+)`|\[([^\]]+)\]\(([^)]+)\)|\*\*([^*]+)\*\*|(?<![\w*])\*([^*\n]+)\*(?!\w)|(?<![\w@])@([\w][\w.-]*[\w]|[\w])/g;
	let at = 0;
	for (let m; (m = re.exec(text)); ) {
		if (m.index > at) out.push(text.slice(at, m.index));
		if (m[1] !== undefined) out.push(<ui.text style={{ fontFamily: "mono", fontSize: "small", backgroundColor: "hover", borderRadius: 4 }}>{m[1]}</ui.text>);
		else if (m[2] !== undefined) out.push(<ui.link href={m[3]}>{m[2]}</ui.link>);
		else if (m[4] !== undefined) out.push(<ui.text style={{ fontWeight: 600 }}>{m[4]}</ui.text>);
		else if (m[5] !== undefined) out.push(<ui.text style={{ fontStyle: "italic" }}>{m[5]}</ui.text>);
		else {
			// A mention, as Flux's chip; a project's opens it.
			const what = mention?.(m[6]!);
			if (!what) out.push(m[0]);
			else if (what.kind === "project") out.push(<ui.text style={mentionChip} onClick={what.open}>{m[0]}</ui.text>);
			else out.push(<ui.text style={mentionChip}>{m[0]}</ui.text>);
		}
		at = m.index + m[0].length;
	}
	if (at < text.length) out.push(text.slice(at));
	return out;
}

const prose: Style = { fontSize: "prose", lineHeight: 1.7, color: "text" };

/** What a picture's src shows: its bytes, a URL the window reads, or null while it comes. */
export type ImageOf = (src: string) => string | Uint8Array | null;

/**
 * Markdown as the panel shows it: paragraphs, headings, task lists (whose
 * boxes tick, when given what does), bullets and numbered lists, quotes,
 * code blocks and images.
 */
export function Markdown({ md, onTask, image, mention }: { md: string; onTask?: (index: number, done: boolean) => unknown; image?: ImageOf; mention?: MentionOf }) {
	const inline = (text: string) => inlineText(text, mention);
	const blocks: Child[] = [];
	// A picture at its size and alignment, as Flux shows it; a click opens
	// it in Swarm's viewer, as Flux's lightbox.
	const picture = (key: string, src: string, alt: string, tag?: ImageTag | null): Child => {
		if (isVideoUrl(src)) return <Video key={key} src={src} name={alt} from={sourceOf(image)} />;
		const got = image ? image(src) : src;
		const alignSelf = tag?.align === "center" ? "center" : tag?.align === "right" ? "flex-end" : "flex-start";
		const width = tag?.width;
		if (got === null) return <ui.box key={key} label={alt || "A picture"} style={{ height: width && tag?.height ? tag.height : 120, width: width ?? "100%", maxWidth: "100%", alignSelf, borderRadius: "control", backgroundColor: "hover", animation: { name: "shimmer" } }} />;
		return <ui.image key={key} src={got} alt={alt || "A picture"} viewer style={{ ...(width ? { width } : {}), maxWidth: "100%", borderRadius: "control", alignSelf }} />;
	};
	let task = 0;
	const lines = md.replace(/\r/g, "").split("\n");
	for (let i = 0; i < lines.length; ) {
		const l = lines[i]!;
		if (l.trim() === "") {
			i++;
			continue;
		}
		if (/^\s*\|.*\|\s*$/.test(l) && /^\s*\|[\s:|-]+\|\s*$/.test(lines[i + 1] ?? "")) {
			// A GFM table: its header, then its rows, in bordered cells.
			const cells = (row: string) => row.trim().replace(/^\||\|$/g, "").split(/(?<!\\)\|/).map((cell) => cell.trim().replace(/\\\|/g, "|"));
			const head = cells(l);
			const body: string[][] = [];
			for (i += 2; i < lines.length && /^\s*\|.*\|\s*$/.test(lines[i]!); i++) body.push(cells(lines[i]!));
			const row = (r: string[], n: number, header: boolean) => (
				<ui.box key={"r" + n} style={{ flexDirection: "row", borderTop: n === 0 ? "none" : "1px solid border", backgroundColor: header ? "hover" : "transparent" }}>
					{head.map((_, c) => (
						<ui.box key={"c" + c} style={{ flex: 1, minWidth: 0, padding: "s3 s4", borderLeft: c === 0 ? "none" : "1px solid border" }}>
							<ui.text style={{ ...prose, fontWeight: header ? 600 : 400 }}>{inline(r[c] ?? "")}</ui.text>
						</ui.box>
					))}
				</ui.box>
			);
			blocks.push(
				<ui.box key={"table" + i} style={{ borderRadius: "control", border: "1px solid border", overflow: "hidden" }}>
					{row(head, 0, true)}
					{body.map((r, n) => row(r, n + 1, false))}
				</ui.box>,
			);
			continue;
		}
		if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(l)) {
			blocks.push(<ui.box key={"hr" + i} style={{ height: 1, backgroundColor: "border", marginTop: 8, marginBottom: 8 }} />);
			i++;
			continue;
		}
		if (l.startsWith("```")) {
			const code: string[] = [];
			for (i++; i < lines.length && !lines[i]!.startsWith("```"); i++) code.push(lines[i]!);
			i++;
			blocks.push(
				<ui.scroll key={"code" + i} style={{ maxHeight: 320, overflowX: "auto", padding: "s4 s5", borderRadius: "control", backgroundColor: "field", border: "1px solid border" }}>
					<ui.text style={{ fontFamily: "mono", fontSize: "small", whiteSpace: "pre", userSelect: "text" }}>{code.join("\n")}</ui.text>
				</ui.scroll>,
			);
			continue;
		}
		const heading = /^(#{1,4})\s+(.*)$/.exec(l);
		if (heading) {
			blocks.push(<ui.text key={"h" + i} style={{ fontSize: heading[1]!.length === 1 ? "title" : "prose", fontWeight: 600, marginTop: 6 }}>{inline(heading[2]!)}</ui.text>);
			i++;
			continue;
		}
		const img = /^!\[([^\]]*)\]\(([^)\s]+)[^)]*\)\s*$/.exec(l);
		if (img) {
			blocks.push(picture("img" + i, img[2]!, img[1]!));
			i++;
			continue;
		}
		const tag = /^\s*<img\b/i.test(l) && l.trim().endsWith(">") ? readImageTag(l.trim()) : null;
		if (tag) {
			blocks.push(picture("img" + i, tag.src, tag.alt, tag));
			i++;
			continue;
		}
		if (/^\s*([-*+]|\d+\.)\s/.test(l)) {
			const items: Child[] = [];
			for (; i < lines.length && /^\s*([-*+]|\d+\.)\s/.test(lines[i]!); i++) {
				const item = lines[i]!;
				const t = /^\s*[-*+]\s+\[([ xX])\]\s+(.*)$/.exec(item);
				const depth = Math.min(Math.floor((item.length - item.trimStart().length) / 2), 4);
				if (t) {
					const n = task++;
					const done = t[1] !== " ";
					items.push(
						<ui.box key={"t" + n} style={{ flexDirection: "row", gap: 9, alignItems: "flex-start", paddingLeft: depth * 18 }}>
							<ui.pressable role="checkbox" checked={done} label={t[2]!.slice(0, 80)} disabled={!onTask} onClick={() => onTask?.(n, !done)}
								style={{
									width: 14, height: 14, marginTop: 5, borderRadius: 4, border: "1.5px solid borderStrong", justifyContent: "center", flexShrink: 0, cursor: onTask ? "pointer" : "default",
									checked: { backgroundColor: "accent", borderColor: "accent" }, hover: { borderColor: "text3" },
								}}>
								{done && <ui.icon icon="check" style={{ width: 10, height: 10, color: "accentText" }} />}
							</ui.pressable>
							<ui.text style={{ ...prose, flex: 1, ...(done ? { color: "text3", textDecoration: "line-through" } : {}) }}>{inline(t[2]!)}</ui.text>
						</ui.box>,
					);
				} else {
					const num = /^\s*(\d+)\.\s+/.exec(item);
					items.push(
						<ui.box key={"li" + i} style={{ flexDirection: "row", gap: 8, paddingLeft: depth * 18 }}>
							<ui.text style={{ ...prose, color: "text3", minWidth: 12 }}>{num ? num[1] + "." : "•"}</ui.text>
							<ui.text style={{ ...prose, flex: 1 }}>{inline(item.replace(/^\s*([-*+]|\d+\.)\s+/, ""))}</ui.text>
						</ui.box>,
					);
				}
			}
			blocks.push(<ui.box key={"list" + i} style={{ gap: 2 }}>{items}</ui.box>);
			continue;
		}
		if (l.startsWith(">")) {
			const quote: string[] = [];
			for (; i < lines.length && lines[i]!.startsWith(">"); i++) quote.push(lines[i]!.replace(/^>\s?/, ""));
			blocks.push(
				<ui.box key={"q" + i} style={{ borderLeft: "3px solid border", paddingLeft: 12 }}>
					<ui.text style={{ ...prose, color: "text2" }}>{inline(quote.join(" "))}</ui.text>
				</ui.box>,
			);
			continue;
		}
		const para: string[] = [];
		for (; i < lines.length && lines[i]!.trim() !== "" && !/^(```|#{1,4}\s|>|\s*([-*+]|\d+\.)\s)/.test(lines[i]!); i++) para.push(lines[i]!.trim());
		// Pictures in a paragraph follow its words.
		const pics: Child[] = [];
		const words = para.join(" ").replace(/!\[([^\]]*)\]\(([^)\s]+)[^)]*\)/g, (_, alt: string, src: string) => {
			pics.push(picture("pic" + i + "-" + pics.length, src, alt));
			return "";
		}).replace(HTML_IMAGE, (whole) => {
			const tag = readImageTag(whole);
			if (!tag) return whole;
			pics.push(picture("pic" + i + "-" + pics.length, tag.src, tag.alt, tag));
			return "";
		}).trim();
		if (words) blocks.push(<ui.text key={"p" + i} style={prose}>{inline(words)}</ui.text>);
		blocks.push(...pics);
	}
	return <ui.box style={{ gap: 10 }}>{blocks}</ui.box>;
}

/**
 * A video of an issue's, as Flux shows one: its name on a dark tile until
 * it's played, since a video is read whole (32 MB at most) to play it, then
 * Swarm's player. One plays at a time; the one before goes back to its tile.
 */
export function Video({ src, name, from }: { src: string; name: string; from: PictureSource }) {
	const video = videoOf(src, from);
	const label = name || "Video";
	if (video.state === "ready") return <ui.video src={video.bytes} alt={label} style={{ maxWidth: phone ? "100%" : 640, borderRadius: "control", alignSelf: "flex-start" }} />;
	const loading = video.state === "loading";
	const failed = video.state === "failed";
	return (
		<ui.pressable label={loading ? `Loading ${label}` : `Load ${label}`} disabled={loading} onClick={() => loadVideo(src, from)}
			style={{ width: "100%", maxWidth: phone ? "100%" : 640, aspectRatio: 16 / 9, flexDirection: "column", alignSelf: "flex-start", alignItems: "center", justifyContent: "center", gap: 10, padding: "s5", borderRadius: "control", backgroundColor: "#000000", cursor: loading ? "default" : "pointer" }}>
			{loading ? <ui.spinner /> : (
				<ui.box style={{ width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center", backgroundColor: "rgba(255,255,255,0.16)" }}>
					<ui.icon icon={failed ? "refresh" : "play"} style={{ width: 18, height: 18, color: "#ffffff" }} />
				</ui.box>
			)}
			<ui.text maxLines={2} style={{ fontSize: "small", color: "rgba(255,255,255,0.85)", textAlign: "center" }}>{loading ? `Loading ${label}…` : failed ? `Couldn't load ${label}: ${video.why}` : label}</ui.text>
		</ui.pressable>
	);
}

/** Ticks a task of Markdown: the nth box. */
export function tickTask(md: string, n: number, done: boolean): string {
	let seen = -1;
	return md.replace(/^(\s*[-*+]\s+)\[([ xX])\]/gm, (all, lead: string) => {
		seen++;
		return seen === n ? `${lead}[${done ? "x" : " "}]` : all;
	});
}

/** How long ago, as bb says it: now, 5m, 3h, 2d, then the date. In a render, it says it anew each minute (ui.now). */
export function ago(iso: string, now = ui.now()): string {
	const s = Math.max(0, (now - Date.parse(iso)) / 1000);
	if (s < 60) return "now";
	if (s < 3600) return Math.floor(s / 60) + "m";
	if (s < 86400) return Math.floor(s / 3600) + "h";
	if (s < 86400 * 7) return Math.floor(s / 86400) + "d";
	return iso.slice(0, 10);
}

/** An issue as a row: its status, key and title, its priority and assignee. */
export function IssueRow({ issue, members, right, onOpen }: { issue: Issue; members: Member[]; right?: Child; onOpen?: () => unknown }) {
	const who = members.find((m) => issue.assigneeIds[0] === m.id);
	return (
		<ui.pressable key={issue.id} label={`${issue.key} ${issue.title}`} onClick={onOpen ?? (() => {})}
			style={{ width: "100%", height: 36, gap: 8, paddingLeft: 6, paddingRight: 6, borderRadius: "control", flexDirection: "row", alignItems: "center", hover: { backgroundColor: "hover" }, cursor: onOpen ? "pointer" : "default" }}>
			<StatusIcon status={issue.status} size={14} />
			<ui.text style={{ fontSize: 12, color: "text3", flexShrink: 0 }}>{issue.key}</ui.text>
			<ui.text style={{ fontSize: "body", flex: 1, whiteSpace: "nowrap", textOverflow: "ellipsis", ...(issue.status === "complete" || issue.status === "canceled" ? { color: "text3", textDecoration: "line-through" } : {}) }}>{issue.title}</ui.text>
			{who && <Avatar member={who} size={20} />}
			{right}
		</ui.pressable>
	);
}

/** An issue whole: bb's Flux panel's, in Swarm's look. */
export function IssueView(props: {
	detail: IssueDetail; project?: Project; members: Member[]; labels: Label[]; me?: string; url: string; working: boolean;
	edits: Edits; onTask?: (index: number, done: boolean) => unknown; detach?: () => unknown; start?: () => unknown; open?: (issue: Issue) => unknown;
	image?: ImageOf;
	description?: Child;
	comment?: Child;
}) {
	const { detail: d, members } = props;
	const issue = d.issue;
	const name = (id: string | null) => members.find((m) => m.id === id);
	return (
		<ui.box style={{ gap: 0 }}>
			<ui.box style={{ flexDirection: "row", alignItems: "center", gap: 6, height: phone ? TAP : 22 }}>
				<ProjectMark project={props.project} size={13} />
				<ui.text style={{ fontSize: "small", color: "text2", letterSpacing: 0.2, userSelect: "text" }}>{issue.key}</ui.text>
				<ui.box style={{ flexDirection: "row", marginLeft: "auto", gap: 2, alignItems: "center", ...(phone ? { marginRight: -8 } : null) }}>
					<ui.iconButton icon="external" label="Open in Flux" href={props.url} disabled={!props.url} style={phone ? { width: TAP, height: TAP } : undefined} />
					{props.detach && (
						<ui.menu label="" icon="more" tooltip={"More of " + issue.key}>
							<ui.item icon="x" onClick={props.detach}>Detach this thread</ui.item>
						</ui.menu>
					)}
				</ui.box>
			</ui.box>
			<ui.text style={{ fontSize: "title", fontWeight: 600, lineHeight: 1.35, marginTop: 8, userSelect: "text" }}>{issue.title}</ui.text>

			{d.parent && (
				<ui.box style={{ marginTop: 10, gap: 4 }}>
					<ui.text style={{ fontSize: "small", color: "text2" }}>Sub-issue of</ui.text>
					<ui.pressable label={`${d.parent.key} ${d.parent.title}`} onClick={() => props.open?.(d.parent!)}
						style={{ flexDirection: "row", gap: 7, alignItems: "center", color: "text", hover: { color: "accent" } }}>
						<StatusIcon status={d.parent.status} size={13} />
						<ui.text style={{ fontSize: "body", flex: 1, whiteSpace: "nowrap", textOverflow: "ellipsis", color: "currentColor" }}>{`${d.parent.key} ${d.parent.title}`}</ui.text>
					</ui.pressable>
					{d.parent.subIssueCount > 0 && (
						<ui.box style={{ flexDirection: "row" }}>
							<ui.box label={`${d.parent.subIssueDoneCount} of ${d.parent.subIssueCount} sub-issues done`} style={{ ...CHIP, height: 22, paddingLeft: 6, paddingRight: 7, gap: 5, cursor: "default", hover: {} }}>
								<ui.canvas label="Progress" width={14} height={14} style={{ width: 12, height: 12 }}
									draw={(g) => {
										g.circle(7, 7, 5.5, { stroke: "borderStrong", lineWidth: 2.2 });
										g.arc(7, 7, 5.5, -90, -90 + (360 * d.parent!.subIssueDoneCount) / d.parent!.subIssueCount, { stroke: "text2", lineWidth: 2.2 });
									}} />
								<ui.text style={{ fontSize: "small" }}>{`${d.parent.subIssueDoneCount}/${d.parent.subIssueCount}`}</ui.text>
							</ui.box>
						</ui.box>
					)}
				</ui.box>
			)}

			<ui.box style={{ marginTop: 14, gap: 6 }}>
				<Properties issue={issue} project={props.project} members={members} labels={props.labels} me={props.me} edits={props.edits} start={props.start} />
				{props.working && (
					<ui.box style={{ flexDirection: "row" }}>
						<ui.box label="An agent works on it" style={{ ...CHIP, cursor: "default", border: "1px solid color-mix(in srgb, green 45%, transparent)", backgroundColor: "greenSoft", hover: {} }}>
							<ui.box style={{ width: 7, height: 7, borderRadius: "full", backgroundColor: "green", animation: { name: "pulse" } }} />
							<ui.text style={{ fontSize: 13 }}>Working</ui.text>
						</ui.box>
					</ui.box>
				)}
			</ui.box>

			<ui.box style={{ marginTop: 20 }}>
				{props.description ?? (d.descriptionMarkdown.trim() ? <Markdown md={d.descriptionMarkdown} onTask={props.onTask} image={props.image} /> : <ui.text style={{ ...prose, color: "text3" }}>No description.</ui.text>)}
			</ui.box>

			{d.subIssues.length > 0 && (
				<ui.box style={{ marginTop: 22, gap: 2 }}>
					<ui.box style={{ flexDirection: "row", alignItems: "center", gap: 8, marginBottom: 4 }}>
						<ui.text style={{ fontSize: "small", fontWeight: 600 }}>Sub-issues</ui.text>
						<ui.text style={{ fontSize: "small", color: "text3" }}>{`${issue.subIssueDoneCount}/${issue.subIssueCount}`}</ui.text>
					</ui.box>
					{d.subIssues.map((s) => <IssueRow key={s.id} issue={s} members={members} onOpen={props.open ? () => props.open!(s) : undefined} />)}
				</ui.box>
			)}

			<ui.box style={{ marginTop: 22, paddingTop: 16, borderTop: "1px solid divider", gap: 14 }}>
				<ui.text style={{ fontSize: "small", fontWeight: 600 }}>Activity</ui.text>
				<ui.box style={{ flexDirection: "row", gap: 8, alignItems: "center" }}>
					<Avatar member={name(issue.creatorId)} size={18} />
					<ui.text style={{ fontSize: "small", color: "text2" }}>
						<ui.text style={{ fontWeight: 600, color: "text" }}>{name(issue.creatorId)?.name ?? "Someone"}</ui.text>
						{" created the issue · " + ago(issue.createdAt)}
					</ui.text>
				</ui.box>
				{d.comments.map((c: Comment) => {
					const who = name(c.authorId);
					return (
						<ui.box key={c.id} style={{ gap: 6 }}>
							<ui.box style={{ flexDirection: "row", gap: 8, alignItems: "center" }}>
								{c.agent ? <AgentAvatar agent={c.agent} size={18} /> : <Avatar member={who} />}
								<ui.text style={{ fontSize: "small", color: "text2" }}>
									<ui.text style={{ fontWeight: 600, color: "text" }}>{c.agent ? c.agent.name : (who?.name ?? "Someone")}</ui.text>
									{(c.agent && who ? " for " + who.name : "") + " · " + ago(c.createdAt)}
								</ui.text>
							</ui.box>
							<ui.box style={{ paddingLeft: 26 }}>
								<Markdown md={c.markdown} image={props.image} />
							</ui.box>
						</ui.box>
					);
				})}
				{props.comment}
			</ui.box>
		</ui.box>
	);
}

// Flux's empty issues art (app/src/components/issues-empty.tsx): four
// status coins, one in progress, one done, one waiting and one started.
// Drawn once in each theme's colors, as Flux's are set per theme.
const COIN = {
	light: { accent: "#4a4a4d", check: "text", done: "#d4d4d6", pie: "#7a7a7d", side: "#b0b0b3" },
	dark: { accent: "#e6e6e8", check: "bg", done: "#e6e6e8", pie: "#9b9b9e", side: "#5c5c5f" },
} as const;

function drawCoins(g: Parameters<NonNullable<Parameters<typeof ui.canvas>[0]>["draw"]>[0], c: (typeof COIN)["light"] | (typeof COIN)["dark"]) {
	const side = { stroke: c.side, lineWidth: 1.5 } as const;
	const face = { fill: "bg", stroke: c.side, lineWidth: 1.5 } as const;
	const coin = (x: number, y: number) => {
		g.path(`M${x} ${y + 19.5}c-9.39 0-17-5.96-17-13.3V${y + 1}h34v5.2c0 7.34-7.61 13.3-17 13.3Z`, side);
		g.ellipse(x, y + 0.05, 17, 13.05, face);
	};
	// Top left: dotted, not started.
	coin(18, 14);
	for (let i = 0; i < 18; i++) {
		const a = (i / 18) * Math.PI * 2;
		g.circle(18 + 13 * Math.cos(a), 14 + 9 * Math.sin(a), 0.75, c.accent);
	}
	// Bottom right: done.
	coin(62, 53.5);
	g.ellipse(62, 53.5, 13, 9, { fill: c.done, stroke: c.accent, lineWidth: 1.5 });
	g.path("m55.5 53.64 3.05 2.39a1 1 0 0 0 1.22.01l8.73-6.54", { stroke: c.check, lineWidth: 2.5 });
	// Top right: to do.
	coin(62, 14);
	g.ellipse(62, 14, 13, 9, { stroke: c.accent, lineWidth: 1.5 });
	// Bottom left: in progress, a slice filled.
	g.path("M18 73C8.61 73 1 67.04 1 59.7v-5.2h34v5.2C35 67.03 27.39 73 18 73Z", face);
	g.ellipse(18, 53.55, 17, 13.05, face);
	g.ellipse(18, 53.5, 13, 9, { stroke: c.accent, lineWidth: 1.5 });
	g.path("M28 53.5c0 3.31-4.48 6-10 6v-12c5.52 0 10 2.69 10 6Z", { fill: c.pie });
}

function drawTray(g: Parameters<NonNullable<Parameters<typeof ui.canvas>[0]>["draw"]>[0], c: (typeof COIN)["light"] | (typeof COIN)["dark"]) {
	g.path("m2.36 55.6 3.2 14.06A12 12 0 0 0 17.26 79h43.48a12 12 0 0 0 11.7-9.34l3.2-14.06", { stroke: c.side, lineWidth: 1.5 });
	g.path("M10.4 9.11A10 10 0 0 1 20.22 1h37.56a10 10 0 0 1 9.82 8.11l8.11 42.2a10 10 0 0 1-9.82 11.9H54.7a6.36 6.36 0 0 0-5.65 3.45 6.36 6.36 0 0 1-5.66 3.45H34.6a6.36 6.36 0 0 1-5.66-3.45 6.36 6.36 0 0 0-5.65-3.46H12.1a10 10 0 0 1-9.8-11.89l8.11-42.2Z", { fill: "bg", stroke: c.side, lineWidth: 1.5 });
	g.path("M14.3 9.03a5 5 0 0 1 4.91-4.08H58.8a5 5 0 0 1 4.91 4.08l8.07 43.22a6 6 0 0 1-5.9 7.1H52.76a5.72 5.72 0 0 0-5.24 3.41 5.72 5.72 0 0 1-5.23 3.42h-6.58a5.72 5.72 0 0 1-5.23-3.42 5.72 5.72 0 0 0-5.24-3.4h-13.1a6 6 0 0 1-5.9-7.1L14.3 9.02Z", { stroke: c.accent, lineWidth: 1.5 });
}

/** Flux's empty tray: nothing matches, or nothing in progress. */
export function TrayArt() {
	const box = { width: 78, height: 80, flexShrink: 0 } as const;
	return (
		<ui.box style={box}>
			<ui.canvas width={78} height={80} label="" style={{ ...box, dark: { display: "none" } }} draw={(g) => drawTray(g, COIN.light)} />
			<ui.canvas width={78} height={80} label="" style={{ ...box, display: "none", dark: { display: "flex" } }} draw={(g) => drawTray(g, COIN.dark)} />
		</ui.box>
	);
}

/** Flux's art over an empty list of issues, in the theme's colors. */
export function IssuesArt() {
	const box = { width: 80, height: 74, flexShrink: 0 } as const;
	return (
		<ui.box style={box}>
			<ui.canvas width={80} height={74} label="" style={{ ...box, dark: { display: "none" } }} draw={(g) => drawCoins(g, COIN.light)} />
			<ui.canvas width={80} height={74} label="" style={{ ...box, display: "none", dark: { display: "flex" } }} draw={(g) => drawCoins(g, COIN.dark)} />
		</ui.box>
	);
}
