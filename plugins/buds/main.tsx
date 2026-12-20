import { registerPictures } from "./attachments";
import { ui, on, storage } from "swarm";
import { catalog } from "./requests";
import { commands, read, migrateTeam, templates } from "./team";
import { presence, refreshBuds } from "./presence";
import { beginWork, history } from "./work";
import { coordinate } from "./coordination";
import { integrate, refreshImages, syncCards } from "./dashboard";
import { sidebarControls, age, nav, projectPicker, home, assignment, go, refreshDirectory, page, entry, label } from "./workspace";
import { registerStudio, customize } from "./customize";
import { manage, registerMemory, compactAction } from "./manage";
import { room, roomHead, registerChanges, invalidate, leave } from "./room";

let ready = false,
	navKey = "";
function updateNavigation() {
	if (!ready) return;
	const t = read();
	const key =
		t.revision +
		"|" +
		JSON.stringify(
			history().map((j) => [
				j.thread,
				j.group,
				j.leadThread,
				label(j),
				j.bud,
				j.stage,
				j.reviewed,
				j.planning,
				j.focus,
				j.progress,
				j.label,
				j.mode,
				age(j.updated),
			]),
		);
	if (navKey !== key) {
		ui.navItems("buds", nav(t));
		navKey = key;
	}
}
function changed() {
	refreshBuds();
	refreshImages();
	updateNavigation();
	ui.update();
}
export function activate() {
	// Remove the superseded raster cache, leaving team profiles and outfits intact.
	if (storage.keys().includes("portraits")) storage.delete("portraits");
	migrateTeam();
	registerStudio(changed);
	registerPictures();
	registerChanges();
	registerMemory();
	ui.overlay({ id: "review", title: "Review request", width: 570, radius: 18, render: () => assignment(read()) });
	catalog();
	beginWork(() => {
		syncCards();
		updateNavigation();
		invalidate();
	}, updateNavigation);
	presence();
	coordinate();
	try {
		on("event", (e) => {
			if (e.type === "project.added" || e.type === "project.removed") void refreshDirectory();
			if (e.thread && ["turn.ended", "thread.deleted", "thread.archived"].includes(e.type)) coordinate(e.thread);
			if (e.type === "turn.ended" && e.thread) {
				const j = history().find((j) => j.thread === e.thread);
				if (j && read().profiles.find((p) => p.id === j.bud)?.sound) ui.playSound("completion.wav", { volume: 0.3 });
			}
			if (e.thread && (e.type.startsWith("item.") || ["tool.updated", "turn.ended", "thread.rewound", "turn.reverted"].includes(e.type)))
				invalidate(e.thread);
		});
	} catch {
		/* Local profiles still work without optional API access. */
	}
	commands(changed);
	integrate(changed);
	void refreshDirectory();
	ui.nav({
		id: "buds",
		title: "Buds",
		icon: "bot",
		search: "Search Buds",
		...(sidebarControls ? { searchButton: true, sideTitle: true } : {}),
		items: nav(read()),
		side: true,
		sections: true,
		fill: true,
		bare: true,
		render: ({ args }) => {
			if (args.slot === "sideTitle")
				return (
					<ui.menu
						label="Buds menu"
						style={{
							flexDirection: "row",
							alignItems: "center",
							gap: 6,
							height: 32,
							paddingLeft: 6,
							paddingRight: 6,
							borderRadius: "button",
							hover: { backgroundColor: "hover" },
						}}
					>
						<ui.text weight={600} style={{ fontSize: 15 }}>
							Buds
						</ui.text>
						<ui.icon icon="chevron-down" tone="muted" size="sm" />
						<ui.item label="Manage team" icon="users" onClick={() => go("team", "Your team")} />
						<ui.item label="Add Bud" icon="plus" onClick={() => go("add", "Add Bud")} />
						<ui.item label="Play together" icon="play" onClick={() => go("play", "Play together")} />
						<ui.item label="Backups" icon="database" onClick={() => go("backups", "Backups")} />
						<ui.item label="Get started" icon="help" onClick={() => go("welcome", "Get started")} />
					</ui.menu>
				);
			if (args.slot === "side")
				return (
					<ui.iconButton
						icon="compose"
						label="New request"
						style={{ backgroundColor: "raised", borderRadius: 9, width: 34, height: 34 }}
						onClick={() => go("new", "New request")}
					/>
				);
			if (args.slot === "section")
				return args.section === "Team" ? (
					<ui.row gap="s1" align="center" style={sidebarControls ? { height: 33 } : undefined}>
						{!sidebarControls ? <ui.iconButton icon="users" label="Manage team" onClick={() => go("team", "Your team")} /> : null}
						<ui.iconButton icon="plus" label="Add teammate" onClick={() => go("add", "Add Bud")} />
					</ui.row>
				) : sidebarControls ? (
					<ui.box style={{ height: 33 }} />
				) : null;
			const path = args.path || "new",
				compact = args.compact === "1",
				t = read();
			const [view, id] = path.split("/");
			const selected = t.profiles.find((p) => p.id === id);
			const title =
				(
					{
						new: t.profiles.length ? "New request" : "Get started",
						team: "Team",
						bud: selected ? "Bud profile" : "Buds",
						assign: "Review request",
						room: labelOf(id),
						activity: "Activity",
						memory: "Team memory",
						routines: "Routines",
						access: "Tools and access",
						welcome: "Get started",
						add: "Add Bud",
						backups: "Backups",
						play: "Play together",
					} as Record<string, string | undefined>
				)[view] || "Buds";
			if (args.slot === "head" && view === "room") return roomHead(id, compact, labelOf(id));
			if (args.slot === "head")
				return (
					<ui.row align="center" gap="s3" grow={1} style={{ paddingLeft: compact ? 0 : 16, paddingRight: 8 }}>
						{!compact ? (
							<>
								{["new", "team", "access", "routines", "activity", "bud", "welcome"].includes(view) ? (
									<ui.row align="center" gap="s1">
										<ui.icon icon="folder" tone="muted" />
										{projectPicker()}
									</ui.row>
								) : (
									<ui.text tone="muted">Buds</ui.text>
								)}
								<ui.icon icon="chevron-right" tone="muted" size="sm" />
								<ui.text weight={600} maxLines={1}>
									{title}
								</ui.text>
								<ui.spacer />
							</>
						) : null}
						{view === "add" || (view === "bud" && selected) ? (
							customize(
								t,
								view === "add" ? "add" : id,
								compact,
								changed,
								view === "add" && id ? templates[Number(id)] : undefined,
								"header",
							)
						) : ["new", "team", "welcome", "routines", "access", "activity", "memory"].includes(view) ? (
							compact ? (
								compactAction(view, !!t.profiles.length)
							) : (
								<ui.button kind="secondary" icon="plus" label="Add Bud" onClick={() => go("add", "Add Bud")} />
							)
						) : (
							<ui.iconButton icon="compose" label="New request" onClick={() => go("new", "New request")} />
						)}
					</ui.row>
				);
			if (view === "room") return room(id, t, compact);
			leave();
			if (view === "new" && t.profiles.length) return home(t, compact);
			if (view === "assign") return assignment(t);
			return manage(view, id, t, compact, changed) ?? page(entry("New request", "Open the workspace", () => go("new")));
		},
	});
	ready = true;
}
function labelOf(id: string) {
	const item = history().find((j) => (j.group || j.thread) === id);
	return item ? label(item) : "Conversation";
}
