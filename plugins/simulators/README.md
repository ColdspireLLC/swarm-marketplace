# Simulators

iOS simulators and Android emulators of the agents' own, one thread's each,
slim: Swarm's port of bb's Simulator plugin's agent pool, with simlock's
leases and simslim's and avdslim's slimming.

- **The pool** (`pool.ts`, pure and tested): a slot per simulator, a
  thread's from its first call until its turn ends (the `turnEnd` hook),
  it releases, or it sits unused 10 minutes while another waits. An action
  running holds it past the turn. Free, a slot is kept for the thread that
  had it; another thread gets it cleared.
- **The computers** (`computers.ts`, pure and tested; `hosts.ts`): the
  list the user keeps (the `computers` setting, JSON, which the settings
  page and `swarm simulators computers` write), each with how many iOS
  simulators and Android emulators the agents may run there. While it's
  empty the settings from before it say (`iosHost`, `androidHost`,
  `iosAgents`, `androidAgents`): one Mac, the first joined, which stays
  the one. A thread gets back the slot it had; else one on its own
  computer, else where there's the most memory free. A computer that's
  away, or on its battery where the user says so, starts none; one short
  of disk (10 GB) or memory only what runs there already, unless no other
  could. Each is looked at (`PROBE`) as a thread takes one, at most every
  30 s, never on a timer. One line waits for them all; a waiter that named
  a computer or an iOS version is passed over for a slot it can't use.
  Slots past a lowered limit, or on a computer taken off the list, are
  deleted once unused 10 minutes. No two slots have the same number, on
  any computer, so `ios:3` is one simulator.
- **iOS** (`ios.ts`): `Swarm agent N · <model>` simulators in the default
  device set (so `xcodebuild -destination id=…` and `expo run:ios` find
  them), made with `simctl create`; screenshots with `simctl io`; apps and
  settings with `simctl`; touches, keys, rotation, pinch and the
  screen's elements through Swarm itself (`swarm.machines.screen`, its
  media module's SimulatorKit input and accessibility): no WebDriverAgent.
  A Swarm without it lets agents look (screenshots, apps, settings) but
  not tap. An older plugin's WebDriverAgent build and runs on the Mac are
  removed as it starts.
  A thread that asks for another iOS version than a slot's gets it made
  anew, of that version.
- **Android** (`android.ts`): `swarm_agent_N` AVDs in
  `~/.swarm-simulators/avd` (never the user's), written as their two files
  (no avdmanager, no Java), booted headless with the host's GPU, driven
  through adb. Swarm's window shows them live as it does any adb device.
  An emulator boots cold (a minute or two, more on a busy Mac): one
  restored from a snapshot on a Mac's GPU draws nothing. A call answers
  within 45 s, saying it's still booting, as an agent's client gives up
  on a tool after a minute; waiting in line too, its place kept.
- **Slimming**: `slimios.ts` writes launchd's `disabled.plist` for the
  device while it's shut down (simslim's categories; the device's other
  entries kept); `slimandroid.ts` tunes the AVD's config.ini and disables
  packages and settings in the guest, recording each original in
  `/data/local/tmp/swarm-slim-state` first, which `unslimScript` puts back.
  `swarm simulators slimming` lists the categories.
- **Agents**: `sim_status`, `sim_take`, `sim_release`, `sim_capture`,
  `sim_describe`, `sim_drive`, `sim_app`, `sim_device`, `sim_shell`,
  `sim_files`, `sim_forward`; `swarm simulators …` the same. Files go
  between the thread's computer and the simulators' through Swarm
  (`transfer.ts`, 8 MB chunks, checked by SHA-256); a forward is `adb
  reverse` (Android) onto a small forwarder on the simulators' computer
  to the thread's (`access.ts`). Test machines leaves the agents'
  emulators out, so only the thread holding one drives it.

**The Simulator page** (`page.tsx`, `mine.ts`; the rules in
`picker.ts`, tested): the user's own simulators, after bb's Simulator.
The device picker in the title bar lists them running first, then
recent, then by OS (Android's own AVDs too, and the agents' last, to
watch; each computer's OSes under its name, with several), with a search and New simulator (a model of a runtime,
`simctl create`). Picking one shows it live, filling the page in its own
shape, booting it first where it's shut down; the page opens on the one
picked last, else the Default device setting, else one running, else the
newest iPhone. Under it, Dark/Light and Shut down; More has a 120 Hz
copy, Erase and Delete (both asked first). A 120 Hz copy is a twin, as
bb makes them: the model's device type copied into
`~/Library/Developer/CoreSimulator/Profiles/DeviceTypes` with its main
display at 120 Hz, and a "… (120 Hz)" simulator of it; bb's twin types,
there already, are used as they are. `swarm simulators devices` lists
them; `open`, `boot`, `shutdown`, `erase`, `delete`, `create`, `twin` and
`appearance` act on them from the user's terminal only.

**Device settings** (`devpanel.tsx`; what each OS reads and sets in
`devset.ts`, tested): the sliders in the head open a drawer beside the
device (a sheet on a phone, from More): the user's app in front, with
Relaunch and Quit; Look (appearance, text size, Android's colour filter,
a clean status bar); Accessibility (reduce motion, increase contrast,
iOS's reduce transparency, bold text); Network and place (Android's
airplane mode, a location); what the app in front may use, each tapped
to allow or deny, Reset to ask again; and a push notification (iOS) or a
link to send it. iOS's are `simctl ui`, the Accessibility defaults (which
apps read as they start) and TCC; Android's `settings`, `cmd` and
`dumpsys`. What one OS has no way to do isn't offered there: an iOS
simulator has the Mac's network and draws no colour filter. The app in
front on iOS is the one last launched from here that runs, else the last
of the user's started. Agents read the same with `sim_device state` and
change it with `sim_device`, and relaunch an app with `sim_app relaunch`.

A simulator of an agent's that no slot of the pool is (left from before,
or another Swarm's) says it's left over, and can be shut down and deleted.
`NAME@COMPUTER` names one where two computers have the same.

**Live**: Swarm's window shows a slot's simulator live and takes its
touches (Watch live, `ui.screen` and `swarm://screen/<machine>?screen=<id>`,
the id Swarm lists the device's screen by, found by its serial or UDID
among `call("Machines", { screens: true })`'s; `where.ts`). An iOS
simulator's comes from Swarm's core: the media
module's `SimulatorScreens` reads its framebuffer and sends it touches and
keys through SimulatorKit. Agents' `sim_drive` and `sim_describe` go the
same way, through `swarm.machines.screen`; on Android, adb's input and
uiautomator where Swarm hasn't its own.
