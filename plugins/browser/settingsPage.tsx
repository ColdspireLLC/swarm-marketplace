// The plugin's page of Settings: the Chromium it runs, its profiles and
// what each keeps, the sign-ins it copies from the user's own browser,
// and how pages open. The settings are plugin.json's, hidden from the
// plain list, which this page lays out beside what they're about.
import { settings, ui, type Child, type IconName, type Style } from "swarm";
import { clearWindowData, addProfile, allViews, chooseProfile, chosenProfile, DEFAULT, isRunning, message, PageError, profileFolder, profileOf, profiles, removeProfile, retry, state, stopBrowser, view, type Profile } from "./browser";
import { ChromiumError, clearProfile, download, kept, newer, profileSize, removeDownloaded, stable, sweepDownloaded } from "./chromium";
import { importFrom, ImportError, importSaid, sources, type Place, type Source } from "./import";

const said = (e: unknown) => (e instanceof ChromiumError || e instanceof PageError || e instanceof ImportError ? e.message : `Couldn't: ${message(e)}`);
const mb = (n: number) => (n >= 1 << 30 ? `${(n / (1 << 30)).toFixed(1)} GB` : n < 1 << 20 ? (n ? "Under 1 MB" : "Nothing kept yet") : `${Math.round(n / (1 << 20))} MB`);

/** What the page shows that's read off the disk, and what it's doing: looked up as it first shows, and after each thing done. Every window's: what's done to the disk is done for all. */
const disk = ui.store({ looked: false, chromium: 0, version: "", latest: "", busy: "", sources: [] as Source[], places: [] as Place[], failed: [] as { place: Place; why: string }[], looking: false, sizes: {} as Record<string, number> });
/** The profile sign-ins are imported into, and the new profile's name as it's typed: each window's own (window), so what's typed on a desktop isn't on the phone. */
const form = ui.store({ into: "", naming: "" }, { window: true });
/** Text settings being edited, saved with Enter or Save: each window's own. */
const draft = ui.store(new Map<string, string>(), { shallow: true, window: true });

async function measure() {
	const k = await kept();
	disk.chromium = k.chromium;
	disk.version = k.version;
	// The newest there is, to offer an update only where there's one: "" while it isn't known.
	if (k.version) void stable().then((s) => void (disk.latest = s.version), () => void (disk.latest = ""));
	const sizes: Record<string, number> = {};
	for (const p of profiles()) sizes[p.id] = await profileSize(profileFolder(p.id));
	disk.sizes = sizes;
}

/** Looks for browsers on this computer and each machine joined to Swarm: apart from measure, as a far machine may take a while. */
async function look() {
	if (disk.looking) return;
	disk.looking = true;
	try {
		const r = await sources();
		disk.sources = r.found;
		disk.places = r.looked;
		disk.failed = r.failed;
	} catch (e) {
		ui.toast(said(e));
	}
	disk.looking = false;
}

/** Does one thing at a time, its button saying so, then looks at the disk again. */
async function run(what: string, fn: () => Promise<unknown>) {
	disk.busy = what;
	try {
		await fn();
	} catch (e) {
		ui.toast(said(e));
	}
	disk.busy = "";
	await measure();
	retry();
}

/** Whether the page is drawn on a phone (args.compact): its cards a phone's, a wide control under its row's words. */
let compact = false;
/** A card's fill, as Swarm's settings cards: the background a shade toward the text, a little more on a phone. */
const card = (): Style["backgroundColor"] => `color-mix(in srgb, text ${compact ? 5 : 4}%, transparent)`;

/** A row's mark: its icon plain, beside the row's first line, as Swarm's settings rows have it. */
const MARK = { width: 16, height: 18, alignItems: "center", justifyContent: "center", flexShrink: 0, alignSelf: "flex-start" } as const;

/** The picture of a browser, by what it's called: Chromium's for one it doesn't know. */
function browserIcon(name: string): string {
	const n = name.toLowerCase();
	return `icons/${n.includes("firefox") ? "firefox" : n.includes("brave") ? "brave" : n.includes("edge") ? "edge" : n.includes("chromium") ? "chromium" : n.includes("chrome") ? "chrome" : "chromium"}.svg`;
}

/** A row's mark of a browser: its picture, and a dot on its corner where it says how it is. */
function browserMark(name: string, dot?: "green" | "amber" | "text3"): Child {
	return (
		<ui.box style={{ ...MARK, position: "relative" }}>
			<ui.image src={browserIcon(name)} alt={name} style={{ width: 16, height: 16 }} />
			{dot ? <ui.box style={{ position: "absolute", right: -3, bottom: -2, width: 7, height: 7, borderRadius: "full", backgroundColor: dot }} /> : null}
		</ui.box>
	);
}

/** A row of a section: what it's of in a mark, its title and what it says, and its control; below, what takes the row's width. */
function row(o: { key?: string; icon?: IconName; mark?: Child; title: Child; about?: Child; control?: Child; below?: Child }): Child {
	return (
		<ui.box key={o.key} style={{ gap: compact ? 10 : 8, padding: compact ? "12px 16px" : "s5 s6" }}>
			<ui.box style={{ flexDirection: "row", gap: "s5", alignItems: "center" }}>
				{o.mark ??
					(o.icon ? (
						// Beside the row's first line, not its middle, as a card's mark sits.
						<ui.box style={MARK}>
							<ui.icon icon={o.icon} style={{ width: 16, height: 16, color: "text2" }} />
						</ui.box>
					) : null)}
				<ui.box style={{ flex: 1, minWidth: 0, gap: 2 }}>
					{typeof o.title === "string" ? <ui.text style={{ fontWeight: 500 }}>{o.title}</ui.text> : o.title}
					{o.about ? <ui.text style={{ fontSize: "small", color: "text2" }}>{o.about}</ui.text> : null}
				</ui.box>
				{o.control ? <ui.box style={{ flexDirection: "row", alignItems: "center", gap: 6, flexShrink: 0 }}>{o.control}</ui.box> : null}
			</ui.box>
			{o.below}
		</ui.box>
	);
}

/** A section: its name, what it's for in a line, and its rows in a card. */
function section(title: string, about: string, ...rows: Child[]): Child {
	return groups(title, about, [{ rows }]);
}

/** A section of several cards, each under a name of its own where it has one: a computer's browsers. */
function groups(title: string, about: string, cards: { key?: string; label?: Child; rows: Child[] }[]): Child {
	return (
		<ui.box style={{ gap: 8 }}>
			<ui.box style={{ gap: 2, paddingLeft: 4 }}>
				<ui.text style={compact ? { fontSize: "small", fontWeight: 500, color: "text3" } : { fontSize: "small", fontWeight: 600, color: "text2" }}>{title}</ui.text>
				{about ? <ui.text style={{ fontSize: "small", color: "text3" }}>{about}</ui.text> : null}
			</ui.box>
			{cards.map((c, n) => (
				<ui.box key={c.key ?? n} style={{ gap: 6 }}>
					{c.label ? <ui.box style={{ flexDirection: "row", alignItems: "center", gap: 6, paddingLeft: 4, paddingTop: n ? 6 : 0 }}>{c.label}</ui.box> : null}
					<ui.box style={{ borderRadius: "panel", backgroundColor: card(), overflow: "hidden" }}>
						{c.rows.filter(Boolean).map((r, i) => (
							// A line between rows: across the card, or on a phone in from both its sides.
							<ui.box key={i} style={i && !compact ? { borderTop: "1px solid divider" } : {}}>
								{i && compact ? <ui.box style={{ height: 1, marginLeft: 16, marginRight: 16, backgroundColor: "divider" }} /> : null}
								{r}
							</ui.box>
						))}
					</ui.box>
				</ui.box>
			))}
		</ui.box>
	);
}

/** What a computer is called above its browsers: its name, and what it runs. */
function placeLabel(p: Place): Child {
	const os = p.os === "darwin" ? "macOS" : p.os === "windows" ? "Windows" : "Linux";
	return (
		<>
			<ui.icon icon={p.machine ? "computer" : "server"} style={{ width: 13, height: 13, color: "text3" }} />
			<ui.text style={{ fontSize: "small", fontWeight: 500, color: "text2" }}>{p.name}</ui.text>
			<ui.text style={{ fontSize: "small", color: "text3" }}>{p.machine ? os : `${os}, Swarm's computer`}</ui.text>
		</>
	);
}

/** A word in a tag beside a name, as Swarm's: Default, Running. */
function pill(text: string, tone: "accent" | "green"): Child {
	return <ui.tag text={text} tone={tone} />;
}

/** A text setting, typed and saved with Enter or Save. */
function input(key: string, placeholder: string): Child {
	const now = String(settings.get(key) ?? "");
	const value = draft.has(key) ? draft.get(key)! : now;
	const save = () => {
		if (!draft.has(key)) return;
		settings.set({ [key]: draft.get(key)!.trim() });
		draft.delete(key);
	};
	return (
		<ui.box style={{ flexDirection: "row", gap: 8, alignItems: "center" }}>
			<ui.field key={key} value={value} placeholder={placeholder} style={{ flex: 1, fontFamily: "mono" }} onChange={(v) => void draft.set(key, v)} onSubmit={save} />
			{draft.has(key) && draft.get(key) !== now ? <ui.button label="Save" size="sm" kind="primary" onClick={save} /> : null}
		</ui.box>
	);
}

/** How the Chromium is, as a dot and a line. */
function chromium(): Child {
	const running = isRunning();
	const color = running ? "green" : state.missing ? "amber" : "text3";
	const says = running ? `Running ${state.label}.` : state.missing ? "None on this computer yet: download one, or install Chrome, Chromium or Edge." : state.error || "Not running: it starts with the first tab, and stops a minute after the last one sleeps.";
	return row({
		// The browser it runs, or would: the one downloaded is Chromium, as one not yet known is drawn.
		mark: browserMark(running ? state.label : "Chromium", color),
		title: "Chromium",
		about: says,
		control: chromiumControl(),
	});
}

/** The Chromium's download: Download with none, Update to a newer one where there is one, else that it's the newest. */
function chromiumControl(): Child {
	const has = !!disk.version;
	if (has && disk.latest && !newer(disk.latest, disk.version) && disk.busy !== "download") return <ui.text style={{ fontSize: "small", color: "text3" }}>Up to date</ui.text>;
	const update = has && !!disk.latest;
	return (
		<ui.button
			label={disk.busy === "download" ? (has ? "Updating…" : "Downloading…") : update ? `Update to ${disk.latest}` : has ? "Check for update" : "Download"}
			icon={has && !update ? "refresh" : "download"}
			kind={state.missing || update ? "primary" : "secondary"}
			size="sm"
			disabled={!!disk.busy}
			onClick={() =>
				void run("download", async () => {
					const got = await download();
					disk.latest = got.version;
					if (!got.updated) return ui.toast(`${got.label} is the newest: there's nothing to update.`);
					// The next tab runs the new one.
					await stopBrowser();
					await sweepDownloaded();
					ui.toast(`${has ? "Updated to" : "Downloaded"} ${got.label}.`);
				})
			}
		/>
	);
}

/** A profile's row: what it holds, who uses it, and what's done with it. */
function profileRow(p: Profile, chosen: string): Child {
	const threads = allViews().filter((tv) => tv.tabs.length && profileOf(tv).id === p.id).length;
	const about = [mb(disk.sizes[p.id] ?? 0), threads ? `${threads} ${threads === 1 ? "thread's" : "threads'"} tabs` : ""].filter(Boolean).join(" · ");
	return row({
		key: p.id,
		icon: "user",
		title: (
			<ui.box style={{ flexDirection: "row", alignItems: "center", gap: 8, minWidth: 0 }}>
				<ui.text style={{ fontWeight: 500, flexShrink: 1, minWidth: 0, textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{p.name}</ui.text>
				{p.id === chosen ? pill("Default", "accent") : null}
				{isRunning(p.id) ? pill("Running", "green") : null}
			</ui.box>
		),
		about,
		control: (
			<>
				{p.id !== chosen ? <ui.button label="Make default" kind="ghost" size="sm" disabled={!!disk.busy} onClick={() => chooseProfile(p.id)} /> : null}
				<ui.menu label={`More for the profile ${p.name}`} tooltip="More" style={{ width: 28, height: 28, alignItems: "center", justifyContent: "center", borderRadius: "button", color: "text2", hover: { backgroundColor: "hover", color: "text" } }}>
					<ui.icon icon="more" style={{ width: 14, height: 14, color: "currentColor" }} />
					<ui.item
						icon="trash"
						label="Clear its data…"
						disabled={!!disk.busy}
						onClick={async () => {
							if (!(await ui.confirm({ title: `Clear ${p.name}'s data?`, text: "Its cookies, logins, history and site data go: its pages are signed out. The tabs stay.", action: "Clear", danger: true }))) return;
							void run("clear", async () => { await stopBrowser(p.id); await clearProfile(profileFolder(p.id)); await clearWindowData(p.id); });
						}}
					/>
					{p.id !== DEFAULT.id ? (
						<ui.item
							icon="x"
							label="Remove the profile…"
							danger
							disabled={!!disk.busy}
							onClick={async () => {
								if (!(await ui.confirm({ title: `Remove the profile ${p.name}?`, text: "Its cookies, logins and site data go with it. The threads that used it use the default one.", action: "Remove", danger: true }))) return;
								void run("remove", async () => { await removeProfile(p.id); await clearProfile(profileFolder(p.id)); await clearWindowData(p.id); });
							}}
						/>
					) : null}
				</ui.menu>
			</>
		),
	});
}

/** A browser to copy sign-ins from, on this computer or a machine. */
function sourceRow(src: Source, into: Profile, several: boolean): Child {
	const where = src.place.machine ? ` on ${src.place.name}` : "";
	const keyring = src.place.os === "darwin" ? `allow the keychain${src.place.machine ? ` on ${src.place.name}'s screen` : ""} when it asks` : src.place.os === "windows" ? "" : "allow the keyring if it asks";
	return row({
		key: src.id,
		mark: browserMark(src.label),
		title: src.label,
		about: src.appBound ? `${src.dir}. ${src.label} locks its newer cookies to itself (app-bound encryption): only older ones import. Sign in to the rest in the panel.` : src.dir,
		control: (
			<ui.button
				label={disk.busy === src.id ? "Importing…" : "Import…"}
				kind="secondary"
				size="sm"
				disabled={!!disk.busy}
				onClick={async () => {
					if (!(await ui.confirm({ title: `Import ${src.label}'s sign-ins${where}${several ? ` into ${into.name}` : ""}?`, text: `Its cookies are copied into Browser: the agents' pages open signed in as you. Close ${src.label}${where} first${keyring ? `, and ${keyring}` : ""}.`, action: "Import" }))) return;
					void run(src.id, async () => {
						ui.toast(importSaid(await importFrom(src, false, into.id), src));
					});
				}}
			/>
		),
	});
}

export function settingsPage({ args }: { args: { [name: string]: string } }): Child {
	void view.v;
	compact = args.compact === "1";
	if (!disk.looked) {
		disk.looked = true;
		void measure();
		void look();
	}
	const all = profiles();
	const chosen = chosenProfile().id;
	const into = all.find((p) => p.id === form.into) ?? chosenProfile();
	const add = () => {
		try {
			addProfile(form.naming);
			form.naming = "";
			void measure();
		} catch (e) {
			ui.toast(said(e));
		}
	};
	return (
		<ui.box style={{ gap: compact ? 24 : 22, maxWidth: 680 }}>
			<ui.text style={{ color: "text2" }}>Pages beside your threads, for you and their agents, in a headless Chromium on this computer. What it keeps is in ~/.cache/swarm-browser, apart from your own browser's.</ui.text>
			{section(
				"Chromium",
				"",
				chromium(),
				disk.chromium > 0
					? row({ mark: browserMark("Chromium"), title: `Downloaded Chromium ${disk.version}`, about: `${mb(disk.chromium)}. Without it, Browser runs the Chrome, Chromium or Edge installed here.`, control: <ui.button label="Remove" kind="ghost" size="sm" disabled={!!disk.busy} onClick={() => void run("remove", async () => { await stopBrowser(); await removeDownloaded(); })} /> })
					: null,
				row({ icon: "folder", title: "Another Chromium", about: "The Chrome, Chromium, Edge or Brave to run instead, by its path. Empty: the one downloaded, else the one installed.", below: input("chromePath", "/usr/bin/chromium") }),
				row({ icon: "shield", title: "Sandbox", about: "Run Chromium with its sandbox. Turn it off only where it can't start: a container, or an Ubuntu that restricts user namespaces.", control: <ui.toggle checked={settings.get("sandbox") !== false} onChange={(on) => void settings.set({ sandbox: on })} /> }),
			)}
			{section(
				"Profiles",
				"Each keeps cookies, logins, history and site data of its own. A thread's pages use the default one, unless its panel's menu chooses another.",
				...all.map((p) => profileRow(p, chosen)),
				row({
					icon: "plus",
					title: (
						<ui.box style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
							<ui.field key="new-profile" value={form.naming} placeholder="A new profile: Work, Staging…" style={{ flex: 1, maxWidth: 280 }} onChange={(v) => void (form.naming = v)} onSubmit={add} />
							<ui.button label="Add" kind="secondary" size="sm" disabled={!form.naming.trim() || all.length > 8} onClick={add} />
						</ui.box>
					),
				}),
			)}
			{groups(
				"Sign-ins from your browser",
				"Copy a browser's cookies into a profile, once, so its pages are signed in where you are: the agents' too. What you sign in to later stays apart.",
				[
					...(all.length > 1 && disk.sources.length ? [{ key: "into", rows: [row({ icon: "user", title: "Import into", about: "The profile the cookies are copied to.", control: <ui.select value={into.id} options={all.map((p) => ({ value: p.id, label: p.name }))} onChange={(v) => void (form.into = v)} /> })] }] : []),
					...disk.places
						.map((p) => ({ p, found: disk.sources.filter((src) => src.place.machine === p.machine) }))
						.filter((g) => g.found.length)
						.map((g) => ({ key: g.p.machine || "here", label: placeLabel(g.p), rows: g.found.map((src) => sourceRow(src, into, all.length > 1)) })),
					{
						key: "more",
						rows: [
							...disk.failed.map((f) => row({ key: f.place.machine, icon: "alert", title: `Couldn't look on ${f.place.name}`, about: f.why })),
							disk.looking
								? row({ icon: "hourglass", title: "Looking for browsers…", about: disk.places.length > 1 ? `On ${disk.places.map((p) => p.name).join(", ")}.` : "On this computer and the machines joined to Swarm." })
								: row({
										icon: "globe",
										title: disk.sources.length ? `Looked on ${disk.places.length} ${disk.places.length === 1 ? "computer" : "computers"}` : "No browser found",
										about: `Chrome, Chromium, Brave, Edge and Firefox, on ${disk.places.map((p) => p.name).join(", ") || "this computer"}: Swarm's computer and the machines joined to it that are on. From a terminal, swarm browser import --from takes a profile's folder.`,
										control: <ui.button label="Look again" icon="refresh" kind="ghost" size="sm" disabled={disk.looking} onClick={() => void look()} />,
									}),
						],
					},
				],
			)}
			{section(
				"Pages",
				"",
				row({
					icon: "search",
					title: "Search with",
					about: "Where words typed in the address bar are searched for.",
					control: <ui.select value={String(settings.get("searchEngine") ?? "google")} options={[{ value: "google", label: "Google", icon: "icons/google.svg" }, { value: "duckduckgo", label: "DuckDuckGo", icon: "icons/duckduckgo.svg" }, { value: "bing", label: "Bing", icon: "icons/bing.svg" }]} onChange={(v) => void settings.set({ searchEngine: v })} />,
				}),
			)}
		</ui.box>
	);
}
