# Browser

A browser beside each thread, after t3code's built-in one: pages live in
a side panel, to click and type in, and tools for the agents to open,
read, drive and screenshot them.

A page lives in one of two engines:

- **The window** (`swarm.webview`, the `webview` grant), while one of
  Swarm's windows is open on a computer: the window's own web view
  (WebView2, WKWebView, WebKitGTK), which the panel places with
  `ui.webview`. It's live and native: the user's pointer and keys go to
  it as to any page. It opens with `reach`, so its localhost is the
  host's (and a thread on another machine has that machine's, through
  `reach.ts` first); the thread's servers' other ports are forwarded as
  it wakes. The agent drives the same page (`native.ts`): its snapshot
  is a script's outline of the DOM in the accessibility tree's shape
  (`dom.ts`), its refs ids of a registry the script keeps in the page,
  its clicks and keys the window's input, which the page takes as the
  user's own; its console is kept by a preload, and read as asked. A
  file chooser the agent's press opens is held in the page and answered
  as Chromium's is. A thread's color scheme other than the window's is a
  script's, which answers the page's own stylesheets' and matchMedia's
  `prefers-color-scheme`. A window that shows a page another holds
  (a phone that came to the front) takes it: the page closes there
  ("gone", `moved`) and opens again here, at its address. Until then it
  draws `ui.webview`'s children: a framebuffer of the holder's pictures
  of it, ten a second while it's drawn, whose pointer and keys go to the
  page as input. The window going, or a phone's app going to the
  background, closes its pages ("gone"); they wake again where the
  thread's next used, and a window coming takes the tabs Chromium had.
- **Chromium**, while no window holds pages: a headless Chromium on the
  machine the agents work on, whose picture the panel shows. What
  follows is that engine's.

- **Chromium** (`chromium.ts`): the one the user names (`chromePath`),
  else the one downloaded (Chrome for Testing's headless shell, the
  stable one, with `curl` and `unzip` into `~/.cache/swarm-browser`),
  else a Chrome, Chromium, Edge or Brave installed there. Started
  headless with a profile of its own (`~/.cache/swarm-browser/profile`),
  driven over its DevTools socket on the loopback (`cdp.ts`). It starts
  as the first tab needs it and stops a minute after the last sleeps.
- **Tabs** (`browser.ts`): a thread's own, kept as address and title
  (`storage`), so they outlive a restart. A tab's page lives in Chromium
  while the thread's panel shows it or its agent uses it, and sleeps
  after a quarter of an hour of neither; a thread deleted or archived
  loses its tabs. A page that opens a window gets a tab.
- **The picture**: the current tab's screencast (JPEG frames, each
  acknowledged once drawn, so Chromium sends no faster than they're
  taken), put in a framebuffer (`swarm.framebuffer`) the panel draws.
  The framebuffer's `size` event says how large the panel draws it, and
  the page is sized to that (Fits the panel), at the display's pixels up
  to 3.2 MP a frame; `shown` says whether any window draws it, and
  nothing is cast while none does. The window's pointer and keys there
  go to the page as input events (`keys.ts`). `theme` says how the window
  looks: pages left to the system's color scheme take Swarm's.
- **Agents** (`ops.ts`, `page.ts`): `browser_status`, `browser_open`,
  `browser_navigate`, `browser_snapshot`, `browser_act`,
  `browser_evaluate`, `browser_wait_for`, `browser_console`,
  `browser_dialog`, `browser_emulate`, `browser_record`,
  `browser_close`; `swarm browser …`
  the same from a shell. A snapshot is Chromium's accessibility tree as
  an outline (`snapshot.ts`), each element with a ref an action takes.
  A command that would wait behind a script's dialog gives up as the
  dialog opens, and says so.
- **The user**: the panel (`panel.tsx`), a row above the composer while
  the agent uses a page no window shows, and Settings > Browser for what
  it keeps: `swarm browser doctor`, `download` and `clear` do the same.
- **Marking** (`marks.ts`, `markpage.ts`, `marking.tsx`): while it's on,
  the pointer presses nothing in the page: a script of ours there marks
  the element clicked, the area dragged over or what's drawn, outlined
  and numbered by an element of ours (Chromium's inspector overlay isn't
  in a headless page's picture), and keeps what was done for the plugin,
  which asks ten times a second. The plugin keeps the marks with the tab,
  so a page that loads again is given them again, and finds each element
  by its path, its classes and its words; one it can't find is said lost.
  They go in the thread's message as chips (`ui.quote`), each with its
  note, the element's selector, box, styles, HTML and the component that
  made it (React's fibers, Vue's components, Svelte's meta), and a picture
  of the place, taken as it's marked. `swarm browser marks` reads them before: a command alone,
  since a new tool would have every user allow the agents' tools again.
  What a page says of itself is told quoted, on one line and cut
  (`words.ts`).
- **Who has the page**: while the agent acts (four seconds after its
  last action), the user's presses and keys wait; Take control gives the
  page to the user, and the agent's acting tools refuse until it's
  handed back, or two minutes pass with nothing done to it; so they do
  while the user marks a page.
- **The clipboard**: a paste in the picture brings the user's clipboard
  (the framebuffer's `clipboard` event), typed into the page; a copy in
  the page (its `copy` and `cut` events, told from a world of ours, and
  Chromium's own clipboard read after a click, for a page's Copy button)
  goes to the window (`fb.clipboard`).
- **Recording** (`rec.ts`): the frames cast, one every tenth of a
  second, piped to `ffmpeg` as an H.264 MP4; clicks ringed in the page
  meanwhile. The agent's (`browser_record`) is kept with the thread for
  its reply; the user's goes to the message or a file.
- **Servers** (`servers.ts`): what listens on localhost (`ss`, or
  `lsof` on macOS) from a program whose folder is the thread's.
- **Profiles** (`browser.ts`): each a folder of the plugin's (`profile`
  the default one's, `profiles/pN` the others') and a Chromium of its
  own while its tabs are awake; a thread uses the default one, or the
  one its panel's menu gave it, and its tabs sleep and wake in the other
  Chromium as that changes.
- **A server's sign-in**: a page that came as a 401 (its navigation's
  `responseStatus`, or the load Chromium ended for the challenge) asks
  for a name and password in the panel; the page is loaded again with
  `Fetch` answering the challenge once, which is on only for that load.
  The agent is told it's the user's alone.
- **The preview**: the row above the composer, opened, shows the page
  live (the same framebuffer, at the page's shape); a place that small
  isn't one the page is sized to.
- **A thread on another machine** (`reach.ts`): its servers are looked
  for there (`process.run`'s `machine`), and each port of localhost a
  page is opened at is forwarded here (`swarm.machines.forward`), at
  the same number where it's free; the port it got instead is kept, to
  be asked for again after a restart. Its pages reach that and the
  internet, nothing else of this computer or its network, whatever a
  page does by itself: Swarm's guard, a proxy, makes every connection of
  theirs. The window's web view holds them to it on Windows and Linux
  (`swarm.webview.open`'s `thread`); elsewhere, a Mac's window among
  them, they run in a Chromium of that machine's threads, started to go
  through it (`swarm.machines.proxy`), and with no Chromium here they
  don't open. What they keep (cookies, logins) is apart from this
  computer's threads'; an import of sign-ins goes to both. Only the
  user gives such a page a file, which is this computer's.
  A Swarm without the guard (`guards`, by whether it has those two) opens
  such a page in its window as it ever did, and Browser runs none in
  Chromium.
- **Importing sign-ins** (`import.ts`, `cookies.ts`, `windows.ts`):
  browsers are looked for on Swarm's computer and on each machine
  joined to it that's on (`process.run`'s `machine`), so the browser
  the user signs in with on their laptop counts. On Linux and macOS the
  cookie file is read there with `sqlite3`, Chrome's and its kin's
  values decrypted with the key their keyring keeps (`secret-tool`,
  macOS's `security`, which asks on that Mac's screen, or the one
  Chromium uses where there's no keyring). On Windows, PowerShell sends
  the file here gzipped, with the key of a Chromium's Local State that
  DPAPI opens, and it's read here and removed (AES-GCM). App-bound
  cookies there (v20: Chrome's since mid-2024, Edge's too) only the
  browser itself opens: they're counted, the row says so up front, and
  the user is told to sign in to those in the panel; Brave and Firefox
  import whole. The cookies are given to Chromium
  (`Storage.setCookies`). Only the user starts it.

## What it needs of the machine

On Linux, Chromium needs its libraries (`libnss3`, `libatk-bridge2.0-0`,
`libgbm1` and the rest) and, for its sandbox, unprivileged user
namespaces: where they're restricted (a container, Ubuntu 23.10 and
later), turn Sandbox off in the plugin's settings. Its errors say which.

Anything on the computer can reach Chromium's DevTools port while it
runs, as with any browser started for automation: it listens on the
loopback only.

## Tests

`swarm plugin test .` runs the pure parts everywhere, and the rest
against a real Chromium where one is on the `PATH` (`chrome`,
`chromium`, `google-chrome`…), skipping it elsewhere, as the recording
does without `ffmpeg` and the import without `sqlite3`:

```
PATH="$PATH:$HOME/.cache/ms-playwright/chromium_headless_shell-NNNN/chrome-headless-shell-linux64" swarm plugin test .
```

## Not there yet

- A frame of another site is named in the outline, not read: it's
  another process's, and `browser_evaluate` doesn't reach into it either.
- A page's request for the camera, microphone or location is refused.
- Recording takes `ffmpeg`, and importing `sqlite3`, on the computer.
