// What the user sees: beside a thread, the Browser panel (an address
// bar, the thread's tabs, and the current tab's page live, to click,
// scroll and type in), the row above the composer while the agent uses
// a page nobody watches, and a page of Settings for what the browser
// keeps on this computer.
import { settings, ui, type Child, type IconName, type Style } from "swarm";
import { films, finds, guards, openFind, inWindowOf, sizeOf, wake, activate, activeTab, addProfile, answer, bump, chooseProfile, chosenProfile, closeTab, DEFAULT, driving, emulate, PageError, PREVIEW, profileFolder, profileOf, profiles, removeProfile, setControl, useProfile, userHolds, ZOOMS, isRunning, message, navigate, openTab, picture, PRESETS, retry, state, stopBrowser, threadView, travel, view, viewportLabel, type Scheme, type Tab, type ThreadView } from "./browser";
import { ChromiumError, download, isDownloading } from "./chromium";
import { address } from "./address";
import { lookForServers } from "./ops";
import * as page from "./page";
import { dropPicked, setPicking } from "./pick";
import { recordingOf, said as recSaid, startRecording, stopRecording } from "./rec";

const line = { flexShrink: 1, minWidth: 0, textOverflow: "ellipsis", whiteSpace: "nowrap" } as const;

/** A menu's button in the toolbar, as an icon button is. */
const menuButton = { width: 28, height: 28, alignItems: "center", justifyContent: "center", borderRadius: "button", color: "text2", flexShrink: 0, hover: { backgroundColor: "hover", color: "text" } } as const;

/** What the user is typing where the address goes, by thread, until it's gone to: each window's own (window), so what's typed on a desktop isn't on the phone. */
const drafts = ui.store(new Map<string, string>(), { window: true });
/** What they're typing as a dialog's answer, by tab: each window's own. */
const answers = ui.store(new Map<string, string>(), { window: true });
/** Why the window's download of Chromium failed: the window's whose user asked for it. */
const downloadError = ui.state("", { window: true });

const said = (e: unknown) => (e instanceof ChromiumError || e instanceof PageError ? e.message : `Couldn't: ${message(e)}`);

function goTo(tv: ThreadView, text: string) {
	const url = address(text, String(settings.get("searchEngine") ?? "google"));
	drafts.delete(tv.thread);
	const t = activeTab(tv);
	if (t) void navigate(t, url).catch((e) => fail(tv, e));
	else openTab(tv.thread, url);
	bump();
}

function fail(tv: ThreadView, e: unknown) {
	tv.error = said(e);
	bump();
}

async function getChromium() {
	downloadError.value = "";
	bump();
	try {
		await download();
		await stopBrowser();
		retry();
	} catch (e) {
		downloadError.value = said(e);
	}
	bump();
}

/** A picture of the page, added to the thread's message: the window's own of a page it holds, else the frame last drawn. */
async function attachShot(tv: ThreadView, t: Tab | null) {
	try {
		if (t?.native) ui.attach(tv.thread, { name: "page.png", data: await t.native.capture() });
		else if (tv.lastFrame) ui.attach(tv.thread, { name: "page.jpg", data: tv.lastFrame });
	} catch (e) {
		ui.toast(`Couldn't take the page's picture: ${message(e)}`);
	}
}

const clock = (ms: number) => `${Math.floor(ms / 60_000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, "0")}`;

async function endRecording(tv: ThreadView) {
	try {
		films.set(tv.thread, await stopRecording(tv));
	} catch (e) {
		ui.toast(recSaid(e));
	}
	bump();
}

function toolbar(tv: ThreadView, t: Tab | null): Child {
	const rec = recordingOf(tv);
	const shown = drafts.get(tv.thread) ?? (t && t.url !== "about:blank" ? t.url : "");
	return (
		<ui.box style={{ flexDirection: "row", alignItems: "center", gap: 2, padding: "6px 8px", flexShrink: 0 }}>
			<ui.iconButton icon="arrow-left.svg" label="Back" disabled={!t?.canBack} onClick={() => t && void travel(t, "back").catch((e) => fail(tv, e))} />
			<ui.iconButton icon="arrow-right" label="Forward" disabled={!t?.canForward} onClick={() => t && void travel(t, "forward").catch((e) => fail(tv, e))} />
			<ui.iconButton icon="refresh" label={t?.loading ? "Loading…" : "Reload"} busy={!!t?.loading} disabled={!t} onClick={() => t && void travel(t, "reload").catch((e) => fail(tv, e))} />
			<ui.box style={{ flex: 1, minWidth: 0, marginLeft: 4, marginRight: 4 }}>
				<ui.field key="address" selectOnFocus value={shown} placeholder="Search or enter an address" onChange={(v) => void drafts.set(tv.thread, v)} onSubmit={(v) => goTo(tv, v)} />
			</ui.box>
			{rec ? (
				<ui.box style={{ flexDirection: "row", alignItems: "center", gap: 4, paddingLeft: 8, paddingRight: 2, height: 28, borderRadius: "button", backgroundColor: "color-mix(in srgb, red 12%, transparent)", flexShrink: 0 }}>
					<ui.box style={{ width: 7, height: 7, borderRadius: "full", backgroundColor: "red", animation: { name: "pulse" } }} />
					<ui.text style={{ fontSize: "small", color: "red", fontWeight: 500 }}>{clock(Date.now() - rec.began)}</ui.text>
					{rec.by === "user" ? <ui.iconButton icon="stop" label="Stop recording" onClick={() => void endRecording(tv)} /> : <ui.text style={{ fontSize: "small", color: "red", paddingRight: 6 }}>the agent's</ui.text>}
				</ui.box>
			) : null}
			<ui.iconButton
				icon="crosshairs"
				label={tv.picking ? "Stop picking" : "Pick an element or an area for your message"}
				disabled={!t?.target}
				onClick={() => void setPicking(tv, t, !tv.picking)}
				style={tv.picking ? { backgroundColor: "color-mix(in srgb, accent 16%, transparent)", color: "accent" } : undefined}
			/>
			<ui.menu label={`Viewport: ${viewportLabel(tv)}`} tooltip={`Viewport: ${viewportLabel(tv)}`} style={menuButton}>
				<ui.icon icon={tv.viewport === "phone" || tv.viewport === "tablet" ? "mobile" : "monitor"} style={{ width: 14, height: 14, color: "currentColor" }} />
				<ui.item label="Fits the panel" checked={tv.viewport === "fill"} onClick={() => void emulate(tv, { viewport: "fill" })} />
				{Object.entries(PRESETS).map(([id, p]) => (
					<ui.item key={id} label={p.label} detail={`${p.width}×${p.height}`} checked={tv.viewport === id} onClick={() => void emulate(tv, { viewport: id })} />
				))}
				<ui.separator />
				{tv.viewport === "fill" ? (
					<>
						<ui.item icon="plus" label="Zoom in" detail={`${Math.round(tv.zoom * 100)}%`} keepOpen disabled={tv.zoom >= ZOOMS[ZOOMS.length - 1]!} onClick={() => void emulate(tv, { zoom: ZOOMS.find((z) => z > tv.zoom + 0.001) })} />
						<ui.item label="Zoom out" keepOpen disabled={tv.zoom <= ZOOMS[0]!} onClick={() => void emulate(tv, { zoom: [...ZOOMS].reverse().find((z) => z < tv.zoom - 0.001) })} />
						<ui.item label="Actual size" disabled={tv.zoom === 1} onClick={() => void emulate(tv, { zoom: 1 })} />
					</>
				) : (
					<ui.item icon="refresh" label="Turn it on its side" checked={tv.rotated} onClick={() => void emulate(tv, { rotated: !tv.rotated })} />
				)}
				<ui.separator />
				{(["system", "light", "dark"] as Scheme[]).map((s) => (
					<ui.item key={s} label={s === "system" ? "Color scheme as the page has it" : s === "light" ? "Light color scheme" : "Dark color scheme"} checked={tv.scheme === s} onClick={() => void emulate(tv, { scheme: s })} />
				))}
			</ui.menu>
			<ui.menu label="More" tooltip="More" style={menuButton}>
				<ui.icon icon="more" style={{ width: 14, height: 14, color: "currentColor" }} />
				<ui.item icon="plus" label="New tab" onClick={() => void openTab(tv.thread, "about:blank")} />
				<ui.item icon="search" label="Find on page…" shortcut="Mod+F" disabled={!t?.target} onClick={() => openFind(tv.thread)} />
				{tv.servers.length ? <ui.separator /> : null}
				{tv.servers.map((sv) => (
					<ui.item key={`server-${sv.port}`} icon="server" label={`Open localhost:${sv.port}`} detail={sv.name} onClick={() => goTo(tv, `localhost:${sv.port}`)} />
				))}
				<ui.separator />
				<ui.item icon="video" label={rec ? "Recording…" : "Record the page"} disabled={!t?.target || !!rec} onClick={() => void startRecording(tv, "user").catch((e) => ui.toast(recSaid(e)))} />
				<ui.item icon="camera" label="Add a screenshot to your message" disabled={!t?.native && !tv.lastFrame} onClick={() => void attachShot(tv, t)} />
				<ui.item icon="copy" label="Copy the address" disabled={!t?.url} onClick={() => t && ui.copy(t.url)} />
				<ui.item icon="external" label="Open in your own browser" disabled={!t || !/^https?:/.test(t.url)} href={t && /^https?:/.test(t.url) ? t.url : undefined} />
				{profiles().length > 1 ? <ui.separator /> : null}
				{profiles().length > 1
					? profiles().map((p) => (
							<ui.item key={`profile-${p.id}`} icon="user" label={`Use the profile ${p.name}`} detail={p.id === chosenProfile().id ? "Default" : undefined} checked={profileOf(tv).id === p.id} onClick={() => void useProfile(tv, p.id === chosenProfile().id ? "" : p.id).catch((e) => ui.toast(said(e)))} />
						))
					: null}
				<ui.separator />
				<ui.item icon="x" label="Close this tab" disabled={!t} onClick={() => t && void closeTab(t)} />
			</ui.menu>
		</ui.box>
	);
}

/** What floats over the page, solid as Swarm's popovers: an edge, a soft shadow. */
const surface = { backgroundColor: "overlay", border: "1px solid border", boxShadow: "0 8px 24px rgba(0,0,0,0.12), 0 2px 6px rgba(0,0,0,0.06)" } as const;
/** Over the page: floats, so the page keeps its size under it. */
const floating = { position: "absolute", top: 8, left: 8, right: 8, zIndex: 1, borderRadius: "panel", ...surface } as const;

const megabytes = (n: number) => (n < 1 << 20 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / (1 << 20)).toFixed(1)} MB`);

/** A film the user recorded: into the message, to a file, or let go. */
function film(tv: ThreadView): Child {
	const f = films.get(tv.thread)!;
	const drop = () => {
		films.delete(tv.thread);
		bump();
	};
	return (
		<ui.box style={{ ...floating, padding: 10, gap: 10 }}>
			<ui.box style={{ flexDirection: "row", gap: 10, alignItems: "center" }}>
				<ui.icon icon="video" style={{ width: 16, height: 16, color: "text2", flexShrink: 0 }} />
				<ui.box style={{ flex: 1, minWidth: 0, gap: 2 }}>
					<ui.text style={{ fontSize: "small", fontWeight: 600 }}>Recording</ui.text>
					<ui.text style={{ fontSize: "small", color: "text2" }}>{`${clock(f.seconds * 1000)} · ${megabytes(f.data.length)}`}</ui.text>
				</ui.box>
				<ui.iconButton icon="x" label="Let it go" onClick={drop} />
			</ui.box>
			<ui.box style={{ flexDirection: "row", gap: 8, justifyContent: "flex-end" }}>
				<ui.button label="Save…" kind="ghost" size="sm" onClick={() => ui.saveFile("recording.mp4", f.data)} />
				<ui.button label="Add to message" icon="plus" kind="primary" size="sm" onClick={() => { ui.attach(tv.thread, { name: "recording.mp4", data: f.data }); drop(); }} />
			</ui.box>
		</ui.box>
	);
}

/** Find on page: what's looked for, the next and the one before, how many there are. */
function findBar(tv: ThreadView, t: Tab): Child {
	const f = finds.get(tv.thread)!;
	const look = (back: boolean) => {
		void page
			.find(t, f.text, back)
			.then((n) => {
				f.count = n;
				bump();
			})
			.catch(() => {});
	};
	const close = () => {
		f.open = false;
		f.count = 0;
		void page.find(t, "").catch(() => {}); // the page's highlight goes with the bar
		bump();
	};
	return (
		<ui.box style={{ position: "absolute", top: 8, right: 8, zIndex: 1, width: 300, maxWidth: "90%", flexDirection: "row", alignItems: "center", gap: 2, padding: 4, borderRadius: "panel", ...surface }}>
			<ui.box style={{ flex: 1, minWidth: 0 }}>
				<ui.field key={`find-${t.id}`} autoFocus selectOnFocus value={f.text} placeholder="Find on page" onChange={(v) => { f.text = v; f.count = 0; }} onSubmit={() => look(false)} />
			</ui.box>
			{f.text ? <ui.text style={{ fontSize: "small", color: "text2", flexShrink: 0, padding: "0 4px" }}>{f.count ? `${f.count} found` : "Enter finds"}</ui.text> : null}
			<ui.iconButton icon="up" label="The one before" disabled={!f.text} onClick={() => look(true)} />
			<ui.iconButton icon="down" label="The next" disabled={!f.text} onClick={() => look(false)} />
			<ui.iconButton icon="x" label="Close find" onClick={close} />
		</ui.box>
	);
}

/** Who has the page: the agent while it acts, or the user once they took it. */
function control(tv: ThreadView, t: Tab): Child {
	const held = userHolds(tv);
	if (!held && !driving(t)) return null;
	return (
		<ui.box style={{ position: "absolute", bottom: 12, left: 0, right: 0, zIndex: 1, alignItems: "center" }}>
			<ui.box style={{ flexDirection: "row", alignItems: "center", gap: 8, padding: "4px 4px 4px 12px", borderRadius: "panel", ...surface }}>
				<ui.box style={{ width: 6, height: 6, borderRadius: "full", backgroundColor: held ? "green" : "accent", animation: held ? undefined : { name: "pulse" } }} />
				<ui.text style={{ fontSize: "small", color: "text2" }}>{held ? "You have the page: the agent waits" : "The agent is using this page"}</ui.text>
				<ui.button label={held ? "Hand it back" : "Take control"} kind="soft" size="sm" onClick={() => setControl(tv, !held)} />
			</ui.box>
		</ui.box>
	);
}

/** What was picked, to add to the message: a picture of it and the page's words for it. */
function picked(tv: ThreadView, t: Tab | null): Child {
	const p = tv.picked!;
	const add = () => {
		if (p.image) ui.attach(tv.thread, { name: `${p.name}.png`, data: p.image });
		ui.attach(tv.thread, { name: `${p.name}.md`, data: new TextEncoder().encode(p.markdown) });
		void dropPicked(tv, t);
	};
	return (
		<ui.box style={{ ...floating, padding: 10, gap: 10 }}>
			<ui.box style={{ flexDirection: "row", gap: 10, alignItems: "center" }}>
				{p.image ? (
					<ui.box style={{ width: 56, height: 40, borderRadius: "control", overflow: "hidden", backgroundColor: "field", boxShadow: "inset 0 0 0 1px divider", flexShrink: 0 }}>
						<ui.image src={p.image} alt="What was picked" style={{ width: "100%", height: "100%", objectFit: "contain" }} />
					</ui.box>
				) : null}
				<ui.box style={{ flex: 1, minWidth: 0, gap: 2 }}>
					<ui.text style={{ fontSize: "small", fontWeight: 600, ...line }}>{p.title}</ui.text>
					<ui.text style={{ fontSize: "small", color: "text2", ...line }}>{p.detail}</ui.text>
				</ui.box>
				<ui.iconButton icon="x" label="Let it go" onClick={() => void dropPicked(tv, t)} />
			</ui.box>
			<ui.box style={{ flexDirection: "row", gap: 8, justifyContent: "flex-end" }}>
				<ui.button label="Pick another" kind="ghost" size="sm" onClick={() => { void dropPicked(tv, t).then(() => setPicking(tv, t, true)); }} />
				<ui.button label="Add to message" icon="plus" kind="primary" size="sm" onClick={add} />
			</ui.box>
		</ui.box>
	);
}

function tabs(tv: ThreadView): Child {
	return (
		<ui.box style={{ flexDirection: "row", alignItems: "center", gap: 4, padding: "0 8px 6px", flexShrink: 0, minWidth: 0 }}>
			{tv.tabs.map((t) => {
				const on = t.id === tv.active;
				return (
					<ui.box key={t.id} style={{ flexDirection: "row", alignItems: "center", gap: 2, flex: 1, minWidth: 0, maxWidth: 200, borderRadius: "button", backgroundColor: on ? "selected" : "transparent", paddingLeft: 8, paddingRight: 2, height: 26 }}>
						<ui.pressable label={`Show ${t.title || t.url || "the new tab"}`} role="tab" onClick={() => activate(tv, t.id)} style={{ flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", gap: 6, height: "100%" }}>
							{t.loading ? <ui.spinner style={{ width: 10, height: 10, flexShrink: 0 }} /> : null}
							<ui.text style={{ fontSize: "small", color: on ? "text" : "text2", ...line }}>{t.title || t.url.replace(/^https?:\/\//, "") || "New tab"}</ui.text>
						</ui.pressable>
						<ui.iconButton icon="x" label={`Close ${t.title || "this tab"}`} onClick={() => void closeTab(t)} style={{ width: 20, height: 20, flexShrink: 0 }} />
					</ui.box>
				);
			})}
			<ui.iconButton icon="plus" label="New tab" onClick={() => void openTab(tv.thread, "about:blank")} />
		</ui.box>
	);
}

/** What the page waits on: a script's dialog, a file to choose, or its server's sign-in, answered here. */
function dialog(tv: ThreadView, t: Tab): Child {
	const d = t.dialog!;
	const typed = answers.get(t.id) ?? d.value;
	const secret = answers.get(`${t.id}:password`) ?? "";
	const done = (accept: boolean) => {
		answers.delete(t.id);
		answers.delete(`${t.id}:password`);
		void answer(t, accept, d.kind === "auth" ? `${typed}\n${secret}` : typed).catch((e) => fail(tv, e));
	};
	const asks = d.kind === "prompt" || d.kind === "file";
	return (
		<ui.box style={{ ...floating, padding: 12, gap: 10 }}>
			<ui.text style={{ fontSize: "small", fontWeight: 600 }}>{d.kind === "auth" ? "Sign in" : d.kind === "file" ? "The page asks for a file" : "The page says"}</ui.text>
			<ui.text style={{ fontSize: "small", color: "text2" }}>{d.kind === "file" ? `Its path on this computer${d.multiple ? ", or several, one a line" : ""}.` : d.message || "(nothing)"}</ui.text>
			{asks ? <ui.field key={`answer-${t.id}`} autoFocus multiline={d.kind === "file" && !!d.multiple} value={typed} placeholder={d.kind === "file" ? "/path/to/file" : ""} onChange={(v) => void answers.set(t.id, v)} onSubmit={() => done(true)} /> : null}
			{d.kind === "auth" ? (
				<>
					<ui.field key={`user-${t.id}`} autoFocus value={typed} placeholder="Name" onChange={(v) => void answers.set(t.id, v)} onSubmit={() => done(true)} />
					<ui.field key={`password-${t.id}`} secret value={secret} placeholder="Password" onChange={(v) => void answers.set(`${t.id}:password`, v)} onSubmit={() => done(true)} />
				</>
			) : null}
			<ui.box style={{ flexDirection: "row", gap: 8, justifyContent: "flex-end" }}>
				{d.kind !== "alert" ? <ui.button label="Cancel" kind="ghost" size="sm" onClick={() => done(false)} /> : null}
				<ui.button label={d.kind === "auth" ? "Sign in" : d.kind === "file" ? "Attach" : "OK"} kind="primary" size="sm" onClick={() => done(true)} />
			</ui.box>
		</ui.box>
	);
}

function notice(icon: IconName, title: string, text: string, more?: Child): Child {
	return (
		<ui.box style={{ flex: 1, alignItems: "center", justifyContent: "center", padding: "s8 s6" }}>
			<ui.box style={{ maxWidth: 340, gap: 6, alignItems: "center" }}>
				<ui.box style={{ width: 40, height: 40, borderRadius: "card", backgroundColor: "field", boxShadow: "inset 0 0 0 1px divider", alignItems: "center", justifyContent: "center", marginBottom: 4 }}>
					<ui.icon icon={icon} style={{ width: 18, height: 18, color: "text2" }} />
				</ui.box>
				<ui.text style={{ fontWeight: 500, textAlign: "center" }}>{title}</ui.text>
				<ui.text style={{ fontSize: "small", color: "text2", textAlign: "center" }}>{text}</ui.text>
				{more}
			</ui.box>
		</ui.box>
	);
}

/** Whether this Swarm tells a framebuffer's plugin how large it's drawn and whether it's watched: what the live page takes. */
const LIVE = (ui.format ?? 0) >= 27;

function body(tv: ThreadView, t: Tab | null): Child {
	if (!LIVE) return notice("globe", "Update Swarm to see pages here", "This Swarm can't yet fit a plugin's picture to its panel. The agents' browser tools work meanwhile, and their screenshots show in the thread.");
	// No Chromium matters only where pages can't be in the window.
	if (state.missing && !t?.native && !inWindowOf(tv)) {
		return notice(
			"globe",
			"Browser needs a Chromium",
			downloadError.value || `${tv.machine ? "This thread works on another computer, and this window can't hold its pages to it: they run in a Chromium on Swarm's computer, which has none." : "Pages run in a headless Chromium on this computer, and it has none."} Download one, or install Chrome, Chromium or Edge; Settings takes the path of another.`,
			<ui.box style={{ marginTop: 8 }}>
				<ui.button label={isDownloading() ? "Downloading Chromium…" : "Download Chromium (about 120 MB)"} icon="download" kind="primary" disabled={isDownloading()} onClick={() => void getChromium()} />
			</ui.box>,
		);
	}
	const wrong = tv.error || (!isRunning(profileOf(tv).id) && !state.starting ? state.error : "");
	if (wrong && !t?.target) {
		return notice("alert", tv.machine && !guards ? "This thread's pages need a window" : "The browser couldn't start", wrong, <ui.box style={{ marginTop: 8 }}><ui.button label="Try again" icon="refresh" kind="secondary" onClick={() => retry()} /></ui.box>);
	}
	if (!t) {
		return notice(
			"globe",
			"Open a page",
			tv.servers.length ? "This thread's servers, or type an address above. Pages the agent opens show here too." : "Type an address above: localhost:3000 for this thread's dev server, or any site. Pages the agent opens show here too.",
			tv.servers.length ? (
				<ui.box style={{ marginTop: 10, gap: 6, alignSelf: "stretch" }}>
					{tv.servers.map((sv) => (
						<ui.button key={sv.port} label={`localhost:${sv.port}`} icon="server" kind="secondary" onClick={() => goTo(tv, `localhost:${sv.port}`)} />
					))}
				</ui.box>
			) : undefined,
		);
	}
	if (t.failed && !t.target) {
		return notice("alert", "This page stopped", t.failed, <ui.box style={{ marginTop: 8 }}><ui.button label="Reload" icon="refresh" kind="secondary" onClick={() => void travel(t, "reload").catch((e) => fail(tv, e))} /></ui.box>);
	}
	const style = { flex: 1, minHeight: 0, width: "100%", alignSelf: "stretch", borderRadius: 0 } as const;
	// A page asleep wakes as a window shows it: in that window, where it can.
	if (!t.target && !t.waking && inWindowOf(tv)) queueMicrotask(() => void wake(t).catch((e) => fail(tv, e)));
	if (t.native) return livePage(tv, t, "The page", style);
	const fb = picture(tv);
	if (!fb) return notice("globe", "Four pages are on screen", "Browser draws four pages at once: close the Browser panel of another thread's window to see this one.");
	return <ui.framebuffer framebuffer={fb} label="The page" style={style} />;
}

/**
 * A tab's page in the window, live: the window's own web view, laid out
 * at the viewport's size when it has one, and fitted into the place.
 * A window that doesn't hold it (a phone's) draws its picture instead,
 * and its pointer and keys reach the page through it.
 */
function livePage(tv: ThreadView, t: Tab, label: string, style: Style): Child {
	const sized = tv.viewport !== "fill";
	const z = sizeOf(tv);
	const fb = picture(tv);
	return (
		<ui.webview webview={t.native!.id} label={label} pageWidth={sized ? z.width : undefined} pageHeight={sized ? z.height : undefined} style={style}>
			{fb ? <ui.framebuffer framebuffer={fb} label={label} style={{ flex: 1, minHeight: 0, width: "100%", alignSelf: "stretch", borderRadius: 0 }} /> : notice("globe", "Four pages are on screen", "Browser draws four pages at once: close the Browser panel of another thread's window to see this one.")}
		</ui.webview>
	);
}

function seen(tv: ThreadView) {
	if (!tv.unseen) return;
	tv.unseen = false;
	bump();
}

export function registerPanel() {
	ui.panel({
		id: "browser",
		title: "Browser",
		icon: "globe",
		render: ({ thread }) => {
			void view.v;
			const tv = threadView(thread);
			const t = activeTab(tv);
			// A window shows the panel: what the agent's on is in sight, whether or not Chromium drew it.
			if (tv.unseen) queueMicrotask(() => seen(tv));
			void lookForServers(thread);
			return (
				<ui.box style={{ flex: 1, minHeight: 0 }}>
					{toolbar(tv, t)}
					{tv.tabs.length > 1 ? tabs(tv) : null}
					{/* Over the page, not above it: the page keeps its size while it waits. */}
					<ui.box style={{ flex: 1, minHeight: 0, position: "relative" }}>
						{body(tv, t)}
						{t?.target ? control(tv, t) : null}
						{t?.dialog ? dialog(tv, t) : films.has(tv.thread) ? film(tv) : tv.picked ? picked(tv, t) : finds.get(tv.thread)?.open && t?.target ? findBar(tv, t) : tv.picking ? (
							<ui.box style={{ position: "absolute", top: 8, left: 0, right: 0, zIndex: 1, alignItems: "center" }}>
								<ui.box style={{ padding: "4px 10px", borderRadius: "panel", ...surface }}>
									<ui.text style={{ fontSize: "small", color: "text2" }}>Click an element, or drag over an area. Esc stops.</ui.text>
								</ui.box>
							</ui.box>
						) : null}
					</ui.box>
				</ui.box>
			);
		},
	});

	// While the agent uses a page no window shows: what it's on, and a way to watch.
	ui.context({
		id: "browser",
		title: "Browser",
		icon: "globe",
		group: "browser",
		summary: ({ thread }) => {
			void view.v;
			const tv = threadView(thread);
			const t = activeTab(tv);
			if (!tv.unseen || !t) return null;
			return (
				<ui.box label={`The agent's page: ${t.title || t.url}`} style={{ flexDirection: "row", gap: 6, alignItems: "center", minWidth: 0 }}>
					<ui.text style={{ fontWeight: 500, color: "accent", flexShrink: 0 }}>Browsing</ui.text>
					<ui.text style={{ fontWeight: 500, ...line }}>{t.title || t.url.replace(/^https?:\/\//, "")}</ui.text>
				</ui.box>
			);
		},
		action: ({ thread }) => {
			void view.v;
			const tv = threadView(thread);
			return tv.unseen && activeTab(tv) ? <ui.iconButton icon="eye" label="Watch the page in the Browser panel" href="swarm://panel/browser/browser" /> : null;
		},
		// The row opened: the page live above the composer, small, without the panel.
		details: ({ thread }) => {
			void view.v;
			const tv = threadView(thread);
			if (!LIVE || !tv.unseen || !activeTab(tv)) return null;
			// The page's own shape, as high as a preview is: no bars beside it.
			const z = tv.size;
			const style = { width: Math.round((PREVIEW * z.width) / z.height), maxWidth: "100%", aspectRatio: z.width / z.height, borderRadius: "card", boxShadow: "0 0 0 1px divider" } as const;
			const t = activeTab(tv)!;
			if (t.native) {
				// Laid out at its size, and drawn small: the page as the agent has it.
				return (
					<ui.webview webview={t.native.id} label="The agent's page" pageWidth={z.width} pageHeight={z.height} style={style}>
						{picture(tv) ? <ui.framebuffer framebuffer={picture(tv)} label="The agent's page" style={{ flex: 1, alignSelf: "stretch" }} /> : null}
					</ui.webview>
				);
			}
			const fb = picture(tv);
			if (!fb) return null;
			return <ui.framebuffer framebuffer={fb} label="The agent's page" style={style} />;
		},
	});
}
