# Design

Designs the agents draw on a canvas beside each thread, after Synara
Design and Claude Code's `/design` (docs/references.md): frames
(artboards) of static HTML and CSS, which the user pans, zooms,
selects, edits and comments on, and the agents read and revise.

Swarm has no webview, so a design isn't drawn in the window: a headless
Chromium on the machine the agents work on draws it, and the panel
shows its picture.

- **Chromium** (`chromium.ts`, `cdp.ts`): the one the user names
  (`chromePath`), else the one Design downloaded (Chrome for Testing's
  headless shell, into `~/.cache/swarm-design`), else the Browser
  plugin's download, else a Chrome, Chromium, Edge or Brave installed
  there. Headless, with a profile of its own, driven over its DevTools
  socket on the loopback. It starts as the first design opens and stops
  a minute after the last canvas closes.
- **The canvas** (`stage.txt`): the page Chromium draws for an open
  design. JavaScript loaded as text and evaluated in that page, never
  in the plugin's engine. Each frame is an iframe of its own document,
  so a 390-wide frame is a 390-wide viewport to its CSS; the frames sit
  on a world the camera pans and zooms, and the page draws the titles,
  the selection, the handles and the comments' pins over them. It keeps
  the selection, hit-tests the pointer, and tells the plugin what the
  user did through a binding. On it the user drags a frame by its
  title and sizes it by its handles; sizes an element by its handles,
  drags one that flows to another place among its siblings or into
  another box (a line shows where), and one placed by its own left and
  top to where it goes; edits a text in place, a part of it styled
  (bold, italic, underline, a color) as a span; copies, cuts, pastes,
  duplicates and reorders elements from the keys.
- **What a frame may hold**: the canvas cleans what an agent writes
  with the browser's own parser (`sanitize`): scripts, event handlers,
  iframes, media, links to stylesheets other than Google Fonts and
  every address that isn't a `data:` picture or one of the design's
  own (`asset:NAME`) are taken out, and listed in the tool's result.
  Then two more walls: the iframe is sandboxed without scripts, and its
  document carries a Content-Security-Policy that loads nothing but
  Google Fonts. An exported page is cleaned a second time and keeps
  that policy.
- **The picture** (`engine.ts`): the canvas page's screencast (JPEG
  frames, each acknowledged once drawn), put in a `swarm.framebuffer`.
  The window's pointer and keys there go to the page as input events
  (`keys.ts`). Chromium casts a page at one pixel a CSS pixel whatever
  scale it's told, so the page is laid out in the display's pixels and
  draws its own parts `k` times larger. A framebuffer's `size` event
  says how large the place is, and the page is sized to it; a Swarm
  from before that event gets a picture of a fixed shape, which the
  element takes. One canvas a design, four pictures on screen at once.
- **A frame drawn alone** (`capture`): a second page, scripts off, that
  loads one frame's document for an agent's screenshot, the lists'
  small pictures, and the PNG and PDF exports: nothing of the canvas
  over it.
- **Opening by itself**: as an agent starts a design, takes one, or
  first changes one in a turn, Design asks Swarm for its panel beside
  that thread (`ui.showPanel`): there at once where the thread is on
  screen, else as the window next comes to it, and never with the
  keyboard. Once a turn, so one closed stays closed until the next. A
  Swarm from before the call leaves it to the turn's card and the row
  above the composer.
- **Pages**: a design's frames are on pages, each its own canvas with a
  camera of its own; the first is always there. The canvas's page loads
  every frame and shows one page's, so an agent reads and changes any
  frame, and the canvas goes with it to the page it draws on.
- **Its look**: the color behind the frames and the accent of what's
  selected are the window's own (a framebuffer's `theme` event), so the
  canvas turns dark with Swarm and takes a theme's accent; the Canvas
  setting holds it light or dark instead.
- **What's kept** (`store.ts`): the plugin's SQLite database: designs,
  frames (their HTML, CSS, fonts and place), comments, pictures, which
  design each thread works on, and what each turn changed (each frame
  as it was before, for Restore previous version; a thread's last
  forty). The lists the window draws are mirrored in memory; a frame's
  document is read when a canvas opens it.
- **Agents** (`ops.ts`, `tools.ts`, `cli.ts`): `design_status`,
  `design_create`, `design_open`, `design_frame`, `design_read`,
  `design_edit`, `design_layout`, `design_screenshot`,
  `design_comments`, `design_asset`, `design_export`; `swarm design …`
  the same from a shell, with `select`, `undo`, `redo`, `doctor`,
  `download` and `clear`. Elements have ids (`data-d="e12"`) that reads
  list and edits take; an edit's operations apply whole or not at all.
  The skill (`skills/design`) is the method: the project's own design
  system first, a brief, one frame at a time, a screenshot reviewed
  before going on.
- **The user** (`view.tsx`, `inspector.tsx`, `kit.tsx`): the Design panel
  beside a thread and Design's page (the library, and one design full
  size), laid out as a design tool's and drawn with Swarm's own parts
  and tokens. The tools and undo float at the canvas's foot, the zoom at
  its corner. On the page the layers are at its left (the design's
  name, its pages, the page's frames, the frame in hand's elements as a
  tree, each with what it is: a text, a row, a picture; a row selects,
  its eye hides, its lock has the canvas pick what's behind it)
  and the inspector at its right; on a narrow window, a phone or beside
  a thread, the inspector is under the canvas, with the pages and layers
  in it while nothing is selected. On a phone a finger drags as the
  pointer does (selects, moves, pans), a pinch zooms, and the keyboard
  comes up only to edit a text in place. The inspector goes group
  by group: Layout (size, how what it holds is laid out, gap, padding),
  Type, Fill, Stroke, Effects, and any CSS. A field shows a style as a
  designer reads it and takes it as one types it (`values.ts`: lengths
  without their px, colors as hex, an opacity as a percentage), and a
  color's swatch offers the colors the frame already uses. A turn's
  card sits in the timeline, and a row above the composer says what's
  selected, which the `message` hook sends with the next message for
  the agent alone, or that the agent is drawing while no window has the
  canvas up. `/design BRIEF` sends the brief with a line pointing the
  agent at the skill.
- **Undo**: every change, the user's or an agent's, is a step on the
  open canvas's stack (forty steps, 8 MB), which goes when the canvas
  closes. A turn's snapshot outlives it.

## What it needs of the machine

A Chromium (above). On Linux, Chromium needs its libraries (`libnss3`,
`libatk-bridge2.0-0`, `libgbm1` and the rest) and, for its sandbox,
unprivileged user namespaces: where they're restricted (a container,
Ubuntu 23.10 and later), turn Sandbox off in the plugin's settings.

Anything on the computer can reach Chromium's DevTools port while it
runs, as with any browser started for automation: it listens on the
loopback, on a port the system picks.

`~/.cache/swarm-design` holds the downloaded Chromium and its profile
(the fonts it fetched, 64 MB at most). `swarm design clear` removes
both; removing the plugin doesn't.

## Tests

`swarm plugin test examples/plugins/design`. The tests that draw skip
where no Chromium is on the computer; on a machine with Playwright's:

```
PATH="$PATH:$HOME/.cache/ms-playwright/chromium_headless_shell-1254/chrome-headless-shell-linux64" \
  swarm plugin test examples/plugins/design
```

## Not there yet

Folders in the library (search and Archive are what it has), a layer's
row lighting its element as the pointer comes over it (a plugin's rows
are told no pointer), and a design shared between computers: it lives
on the host that drew it.
