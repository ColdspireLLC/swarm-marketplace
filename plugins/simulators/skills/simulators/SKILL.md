---
name: simulators
description: "Test an iOS or Android app on a simulator of your own: take one (made, slimmed and booted for you), build and install for its UDID or adb serial, look at it, tap and type, change its appearance, location, permissions or status bar, read app logs, and show the user screenshots. Use when a task needs an app run on an iOS simulator or Android emulator."
---

# Simulators

Each thread gets its own simulator from a pool the user sizes
(Settings, Plugins, Simulators): never the user's, never another
thread's. It's yours from your first sim_* call until your turn ends;
next turn you get the same one back as you left it, unless another
thread took it meanwhile (then it's cleared: apps quit, permissions and
overrides reset). When all are busy, a call waits in line (`wait`
minutes, default 4).

## The flow

1. `sim_take` (platform `ios` or `android`, with a `note` of what you
   test). It answers with the device's name, its UDID or adb serial, and
   the computer it runs on (a Mac for iOS). There may be several: it's
   on your own where that can take one, else where there's the most room.
   Name one with `computer` (your build is there), or an iOS version with
   `os` (a bug of 26.5), only when it matters: you may wait longer.
   `sim_status` lists the computers, their iOS versions and Xcode, and why
   one takes none now. A cold boot can take a few
   minutes on a busy Mac: each call answers within a minute, saying it's
   still booting (or that you're #N in line, your place kept), and goes
   on meanwhile. Call again; don't end your turn, which gives it back.
2. Build and install there, for that device:
   - iOS: `xcodebuild … -destination id=UDID -derivedDataPath <yours>`,
     `npx expo run:ios --device UDID`, or `xcrun simctl install UDID App.app`.
     `sim_app install` takes an .app path on that Mac.
   - Android: `adb -s SERIAL install -r app.apk`, or
     `npx expo run:android --device SERIAL`.
   Build for the computer it says, each turn: next turn's may be another,
   with another Xcode, where your app isn't installed yet.
   Your shell may be elsewhere than the simulators: `sim_app install`
   takes the build where you made it and copies it over.
   For a dev server (Metro, say), `sim_forward` with its port makes the
   device's localhost:PORT reach your computer's (to: host:port or
   another port); it stays across the emulator's reboots and goes when
   the device does.
3. `sim_app launch TARGET` (bundle id or package), or `openurl` a deep link.
4. `sim_describe` for the elements and where to tap; `sim_drive` with
   steps in screenshot pixels (`tap X Y`, `doubletap X Y`, `long X Y`,
   `swipe X1 Y1 X2 Y2`, `scroll down`, `type TEXT`, `key home`,
   `rotate`), or an element by its name (`tap "Sign in"`); `capture:
   true` for a screenshot after. `sim_capture settle: 500` waits for an
   animation first.
5. Show the user: `sim_capture show: true` for what you saw, or
   `sim_record start` with a `title`, do it, `sim_record stop` for a clip
   (up to 3 minutes); put the line each gives in your reply. `keep: true`
   also saves it to their captures (the Simulator page): only when they
   ask.
6. `sim_release` when done early; your turn ending gives it back anyway.

## The user's own simulator

Yours is a fresh one; theirs has their apps, accounts and data. When the
task needs theirs (a bug that only shows signed in, "look at what I have
open"), `sim_device borrow` with `value` saying why: they're asked in the
thread, and once they lend it, your calls on that platform use theirs.
Look and test; never sign in or out of their accounts, change their
settings past what the task needs, or delete their apps or data. You
can't shut it down or erase it; they take it back when they like. When
the user takes over a simulator you have, your calls on it are refused
until they hand it back: wait, or say so in your reply.

## Commands and files on it

- `sim_shell`: a command on your device. Android: its shell; `root: true`
  through su (sqlite3 on an app's database, pm, settings, logcat). Don't
  `adb root`: it restarts adbd and drops your forwards. iOS: on the Mac,
  in the simulator's data folder, `$UDID` and `$DATA` set (`xcrun simctl
  get_app_container $UDID BUNDLE data`, sqlite3).
- `sim_files`: `put` a file from your computer onto the device, `get` one
  back. Android: a device path (root outside /sdcard). iOS:
  `app:BUNDLE/Documents/…`, or a path in the simulator's data folder.
- Drive it with the plugin's tools, never adb or simctl through another
  tool (Test machines): that's another thread's way in.

## The device

`sim_device`: `state` (all of these as they are, the app in front and
each permission it has), `appearance dark|light`, `text-size`,
`reduce-motion`, `increase-contrast`, `bold-text` and (iOS)
`reduce-transparency` `on|off`, (Android) `colour-filter
none|grayscale|protanomaly|deuteranomaly|tritanomaly` and `offline on|off`,
`location LAT,LON` (or `clear`), `permission grant|revoke|reset SERVICE` with `app`,
`push` (JSON, iOS) with `app`, `status-bar clean|clear`; `reboot`,
`erase` (no apps, no data), `shutdown`, `measure` (its memory).
`sim_app logs TARGET` reads an app's recent logs; `sim_app relaunch
TARGET` starts it again, as iOS's accessibility switches need before the
app sees them.

## Slim

The agents' simulators run with services they rarely need turned off,
for a third of the memory: `swarm simulators slimming` lists what, by
category. If the app depends on one (push, iCloud, Maps, HealthKit,
Google's apps…), tell the user: they keep it on in the plugin's Keep
setting, and it applies as the simulator next boots. Don't work around
it.

## The command line

`swarm simulators status | computers | take (--on, --os) | release | describe | drive | app |
device | shell | files | forward | slimming` does the same from your
shell, on your thread's simulator; `--help` at each level.

`swarm simulators devices` lists the user's own simulators and
emulators, as their Simulator page does (`--json` too). They're the
user's: look, don't touch. Booting, erasing, deleting or making one
(`open`, `boot`, `shutdown`, `erase`, `delete`, `create`, `twin`,
`appearance`) is theirs to run, from their terminal or the page; an
agent is refused. So are changes to the computers (`computers add`,
`set`, `remove`).
