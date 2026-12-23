# Design

Designs the agents draw on a canvas beside each thread, after Synara
Design and Claude Code's `/design` (docs/references.md): frames
(artboards) of HTML and CSS, which the user pans, zooms, selects, edits,
comments on and plays (their scripts, animations and links to other
frames running), and the agents read, revise and play too.

The canvas is a page in the user's window while one of Swarm's is open
on a computer: the window's own web view (`swarm.webview`, placed with
`ui.webview`), live and native in the panel, which takes the pointer and
keys itself. With no window open (only a phone, or none), a headless
Chromium on the machine the agents work on draws it instead, and the
panel shows its picture. A frame drawn by itself (screenshots, exports,
the lists' small pictures) is always Chromium's.

- **Chromium** (`chromium.ts`, `cdp.ts`): the one the user names
  (`chromePath`), else the one Design downloaded (Chrome for Testing's
  headless shell, into `~/.cache/swarm-design`), else the Browser
  plugin's download, else a Chrome, Chromium, Edge or Brave installed
  there. Headless, with a profile of its own, driven over its DevTools
  socket on the loopback. It starts as the first canvas or picture of a
  frame needs it and stops a minute after the last canvas in it closes.
- **The canvas** (`stage.txt`): the page that draws an open design, in
  the window or in Chromium. JavaScript loaded as text and evaluated in
  that page, never in the plugin's engine. Each frame is an iframe of its own document,
  so a 390-wide frame is a 390-wide viewport to its CSS; the frames sit
  on a world the camera pans and zooms, and the page draws the titles,
  the selection, the handles and the comments' pins over them. It keeps
  the selection, hit-tests the pointer, and tells the plugin what the
  user did: it queues what it tells, and the plugin keeps one call of
  `window.__design.__next` in flight for each canvas, which answers as
  soon as there's something (or with nothing after 20 s), then asks
  again: as soon as a binding would, in either engine, and stopping as
  the canvas closes. On it the user drags a frame by its
  title and sizes it by its handles; sizes an element by its handles,
  drags one that flows to another place among its siblings or into
  another box (a line shows where), and one placed by its own left and
  top to where it goes; edits a text in place, a part of it styled
  (bold, italic, underline, a color) as a span; copies, cuts, pastes,
  duplicates and reorders elements from the keys. Its drawing tools
  (frame, rectangle, ellipse, text, picture) make elements placed by
  their left and top in the frame they're drawn in, or a frame of their
  own off every frame; dragging and sizing snaps to the frames', the
  siblings' and the parent's edges and centres (`snapRect`, Ctrl or Cmd
  turns it off) with guides; Alt measures to the element under the
  pointer; the eyedropper reads the pixel under it (`colorUnder`: a
  picture's pixel, a text's color, an SVG's paint, a gradient's color
  there, else the ground); a picture dropped or pasted on it goes to the
  plugin as a data URL, to be kept as an asset (`asks.picture`). Its
  context menu is HTML drawn in the page, so it's the same in the
  window's web view and in Chromium.
- **Components** (`stage.txt`, the components' part): a main is an
  element marked `data-component` and named by `data-name`; each node
  of an instance names the main's node it follows (`data-of`). As any
  edit is kept (`edited`, an agent's `apply`, `put`), the mains it
  changed are compared with what they were (`syncComponents`), and each
  instance on every page, asleep or not, is made again from its main,
  keeping what differs in it from the main as it was (its styles,
  attributes and texts; its place). An instance's structure is locked
  but for an icon swapped.
- **Drawings**: an `<svg>` is one layer on the canvas, as Figma's
  vectors; its fill and stroke are painted on it and taken off its
  shapes that paint their own (`paintDrawing`).
- **The inspector** (`inspector.tsx`, `picker.tsx`, `fontpicker.tsx`):
  native rows over the selection's computed styles. The color picker
  (`color.ts` parses and writes CSS colors, gradients and shadows)
  previews as the pointer moves (`preview`, coalesced, nothing kept)
  and edits once it's let go, so a drag is one undo step. The font
  picker lists Google Fonts from `fonts.txt` (family, kind, weights,
  italic; most used first, from fonts.google.com/metadata/fonts), each
  row in its own face: a stylesheet of just its name's letters, fetched
  and given to `ui.font`, eight at a time, the last 240 kept. A font
  picked is linked into the frame (`add_font`) unless it's there.
- **The fonts a frame is set in** (`typeIn`, `linkFonts`, `typeReport`
  in the stage): a font named in CSS and never loaded is drawn as
  another, and neither the canvas nor a picture says so. So a frame's
  styles are read as its document is composed (its stylesheet, style
  attributes and variables, a tweak's options too), and each Google font
  that comes first among those there are in a `font-family` is linked,
  for a frame kept before this as well. Once it's drawn, its texts'
  computed families are checked, and the agent is told what has no font
  (`No font here is called …`), what didn't come, and when a new frame
  shares no font with the design's others.
- **A design's own fonts** (`fontfile.ts`, `asset`): a font file is kept
  beside the pictures (`assets.face`: its family, weight and style, read
  from its tables, or its name for WOFF and WOFF2), 24 files and 12 MB a
  design. The stage gives each loaded frame that names one a `FontFace`
  of its bytes (no address, so nothing for the frame's policy to let
  through); a picture, an export or a frame played has it in a
  `@font-face`, and a prototype holds each once for all its frames.
- **Icons** (`icons.ts`, `ops.withIcons`): `insert_icon` and `set_icon`
  fetch the icon's SVG from Iconify's API (cached, 400) and become
  `insert_html` and `replace_html` before the edit runs, so the canvas
  only ever gets inline SVG.
- **What a frame may hold**: the canvas cleans what an agent writes
  with the browser's own parser (`sanitize`): iframes, media, links to
  stylesheets other than Google Fonts, scripts from anywhere but the
  package CDNs (jsDelivr, unpkg, cdnjs, esm.sh), SVG animations of an
  address, a handler or a script, and every address that isn't a
  `data:` picture or one of the design's own (`asset:NAME`) are taken
  out, and listed in the tool's result. Scripts and handlers are kept
  inert while the frame is edited, two walls apart: a script's type is
  one no engine runs (`text/x-design-script`, its own beside it as
  `data-type`), a handler is `data-js-onclick`; and the document's
  Content-Security-Policy runs no script and loads nothing but Google
  Fonts (the edited iframe has `allow-same-origin allow-scripts` for the
  stage's own listeners, which WebKit needs: so these walls are what
  keeps a frame's script from the canvas). A script's element can't
  have its text or attributes set, only be replaced (and cleaned again).
  A still picture or export is cleaned a second time and keeps that
  policy; its finite CSS animations are finished before it's taken, the
  endless ones paused.
- **Played** (`play` in `stage.txt`): an iframe in a box over the frame,
  of its document with the scripts' types and the handlers back, under
  a policy that runs inline scripts and the CDNs' and loads nothing
  else (`connect-src` data and blob only, `form-action 'none'`), and
  sandboxed `allow-scripts allow-forms` without `allow-same-origin`: a
  frame of no origin, which reaches nothing of the canvas's and has no
  storage. A runtime runs first in it: `data-goto` (on a click, or as
  its `data-trigger` says: hover, press, a delay, a key) and
  `design.goto()` post a message the canvas acts on (another frame
  played, the camera following; one on another page through the
  plugin, `goto`, which shows that page and has the canvas play it from
  the one played, by the link's transition, `follow`), its
  errors and `console.error`s are posted to the canvas, which tells the
  plugin (`playlog`; the agent hears them once in `design_status`, the
  inspector shows the last), and the tweaks come to it as messages. The
  prototype's state (`data-set`, `design.set`) goes up to the player
  (the canvas's `held`, the prototype page's) as it changes and down to
  each frame as it starts, set on its `<html>` as `data-state-*`. The
  canvas takes messages from the played frame's window alone.
- **Transitions** (`motion` in `stage.txt`, run by the canvas, the
  prototype's page and each played frame): a link's `data-transition`,
  `data-duration` and `data-easing` (or `design.goto`'s options) are
  read into one (unknown ones said as warnings), and `back` reverses the
  one it came by. The next frame's iframe goes into the box beside the
  one shown, hidden by its opacity until its runtime says it's drawn,
  so nothing blank comes between; the two are then moved by the
  browser's own animations (a spring's sampled into keyframes), and the
  one before goes at the end. Smart animate is played inside the frames,
  across their origins by messages: the one shown measures what it has
  of a `data-name` or an id, the next pairs its own with those and moves
  each from there (a transform from its top left, nested ones
  compensated, colours mixed), fading what's new, while the one before
  fades its other parts over it. What would show stretched is laid out
  as it goes instead: what lays out lines of words itself (a paragraph,
  a card's text, a label) and changes size, its type or its words, and a
  box whose edges, shadow or picture would stretch as it changes shape.
  It's laid out apart for the while (out of the flow where it is, a
  stand-in of its size keeping its place): its box takes each size as
  it goes, its lines reflow at their own size, its type grows or shrinks
  evenly, and in a box, what's paired is laid out by it, each at the
  size it's going through, moving from where it was as the layout puts
  it. Words that changed cross-fade: the old ones, from the one before,
  in a copy of the box laid where it is. Where laying out apart would
  change how it or what's around it looks, a text fades in where it
  ends and a box is scaled. All of it is put back as it ends. Reduced
  motion makes each instant. Esc, the
  frame's ▶ (■ while played), the tools' Play and the inspector stop
  and start it; an agent's change to the frame plays it again from the
  start.
- **Choosing** (`choices.ts`, `choose.ts`, `choosing.tsx`, `compare` in
  `stage.txt`): an agent's `design_choose` keeps a deck of questions,
  one open to a design (`choices` in the database), and doesn't wait.
  `choices.ts` is the picks' rules alone: a deck in, a deck out, each
  pick remembered to be taken back. While it's open the canvas shows
  the two frames in place of its page, whichever pages they're on:
  each is *seated* side by side, or stacked where that shows them
  larger, and has its place on the canvas as its `home`, which is what
  is kept, told and changed meanwhile. They're the frames themselves:
  played (a link followed plays in the same seat), selected, edited and
  commented on. An agent that draws on another page meanwhile doesn't
  take the canvas away. The answers go to the thread as the user's
  message (Send picks), or in the context of the message they write
  (the `message` hook), and what lost goes to the page "Not chosen" as
  one change. "Show the whole canvas" puts it aside, for as long as
  they like. On a phone (`args.compact`) each frame is a picture of its
  own (`still`), sharp at the phone's size: one shows at a time, by its name, and is
  chosen outright (`pick`), since two by two is for where two are seen. A
  frame deleted leaves its question (`without`); a question with one
  frame left asks nothing and goes.
- **Tweaks**: a frame's controls, kept in its document as `<script
  type="application/json" data-tweaks>` (data, which no engine runs):
  each sets a CSS variable `--id` in a `<style id="design-tweaks">` and,
  for a choice or a toggle, an attribute on `<html>` (a name the canvas
  reads is refused). Values are cleaned for CSS (colors by pattern,
  numbers clamped, text quoted). The inspector's change is shown at
  once and kept as one edit 400 ms after the last.
- **An agent's play** (`playRun`, `design_play`): the prototype's page
  in Chromium's page of its own, scripts on, at the frame's size, each
  frame's played document asked for (a binding) as a link goes to it;
  `Fetch` intercepts every request and fails what isn't a font, a CDN's
  library or `data:`/`blob:` (a navigation too). Steps go in as real
  input (`Input.dispatchMouseEvent`, `insertText`, keys), each found by
  id, CSS selector or text in the frame shown, read through its runtime
  (which answers that page alone); a step waits out the transition it
  set off. Each link followed and its transition (and what a smart
  animate matched), what the runtime logged, pictures where asked and
  at the end, and with `keep` the document as it ended (scripts taken
  out) as a new frame. 40 steps, 8 pictures, 90 s at most.
- **Prototype export**: the prototype's page (`deck`): every frame's
  played document in one page, each shown in a sandboxed iframe as its
  links go, by their transitions, scaled to fit.
- **SVG export** (`export.txt`, the canvas page's too): the frame's
  document loaded alone in a hidden iframe of the page, its animations
  settled and fonts loaded, then walked in paint order and written as
  SVG: texts as `<text>` line by line where the browser broke them,
  boxes as shapes, gradients as SVG's own, shadows as the filters Figma
  writes, pictures inline. Its transforms are drawn as matrices, its
  pseudo-elements as elements. Form controls are drawn as Chromium's
  theme draws them, light or dark (its colors and sizes read off its own
  print of them to PDF), and dashed and dotted borders have their dashes
  where Chromium puts them at the PNG export's scale: from each side's
  corner on square boxes, along Skia's measure of the loop on rounded
  ones. What SVG can't draw as the frame does (a
  backdrop blur, a mask, a conic gradient as a picture) is said with
  it. An element's export is cut to what it draws.
- **Copy CSS and HTML**: an element's computed styles against the same
  tag's own in a shadow root under its parent, kept where they differ
  or the frame's CSS wrote them (as written: `-0.02em`, `1fr`),
  shorthands put back together; its HTML without the canvas's ids. Read
  again as the frame changes; the buttons wait for it.
- **In the window** (`engine.ts`): a page of the plugin's own
  (`swarm.webview.open`, its session `design`), in the window the user
  used last; the panel places it with `ui.webview`, and the tools and
  zoom float over it as native parts. It's laid out at the element's
  size at the display's own scale, which its `shown` event says, so the
  stage's scale is 1 and the camera is fitted to that. A window that
  shows the canvas while another holds it (a phone that came to the
  front) takes it, the canvas opening again there; until then it shows
  the element's children: a framebuffer fed with the page's captures,
  ten a second while it's drawn, whose pointer and keys go to the page
  as the user's (`page.input`). A window that closes, or a phone's app
  going to the background, takes its pages ("gone"):
  each canvas opens again where it's next drawn or used, in Chromium
  if no window is left, its undo kept; a window that opens takes
  Chromium's canvases. The window's theme is the page's color scheme,
  which the page tells, where a framebuffer's `theme` event tells
  colors too.
- **The picture, from Chromium** (`engine.ts`): the canvas page's
  screencast (JPEG frames, each acknowledged once drawn), put in a
  `swarm.framebuffer`.
  The window's pointer and keys there go to the page as input events
  (`keys.ts`). Chromium casts a page at one pixel a CSS pixel whatever
  scale it's told, so the page is laid out in the display's pixels and
  draws its own parts `k` times larger. A framebuffer's `size` event
  says how large the place is, and the page is sized to it; a Swarm
  from before that event gets a picture of a fixed shape, which the
  element takes. One canvas a design, four pictures on screen at once.
- **A frame drawn alone** (`capture`): a second page of Chromium's,
  scripts off, that loads one frame's document for an agent's
  screenshot, the lists' small pictures, and the PNG and PDF exports:
  nothing of the canvas over it, at the frame's own size, which a page
  in the window can't be laid out at while nothing shows it. Where no
  Chromium is there, those say so, and the lists show no picture; the
  canvas and HTML exports need none while a window is open.
- **Opening by itself**: as an agent starts a design, takes one, or
  first changes one in a turn, Design asks Swarm for its panel beside
  that thread (`ui.showPanel`): there at once where the thread is on
  screen, else as the window next comes to it, and never with the
  keyboard. Once a turn, so one closed stays closed until the next. A
  Swarm from before the call leaves it to the turn's card and the row
  above the composer.
- **Pages**: a design's frames are on pages, each its own canvas with a
  camera of its own; the first is always there. The canvas goes with an
  agent to the page it draws on. `swarm design copy --from` brings
  another design's pages (or frames) in, onto pages of the same titles,
  with the pictures they name.
- **Frames loaded, and asleep**: the canvas's page holds every frame's
  data but loads (an iframe, its document laid out) only the page it
  shows, and the frames of others an agent lately read, changed or
  measured, up to 1.5 MB of their HTML (`AWAKE` in `stage.txt`); the
  rest wait as data. Whatever reads a frame's layout (an outline, an
  element's styles, a `height: "fit"`, an edit) loads it first, unseen
  where it isn't on the page shown; a screenshot or an export draws its
  document alone and loads nothing. A page asked for is loaded unseen,
  then shown whole. A frame's document costs the page about 70 times its
  size in memory, so a design of a hundred frames costs what its page
  shown does (`swarm design doctor` lists what each canvas has loaded).
- **How much a design holds**: no fixed number of frames (a sanity cap
  of 1000), but a weight: its frames' HTML and CSS, 40 MB at most. Past
  24 MB what adds says how near the end it is, and the canvas shows a
  note; a page past 6 MB is said to be heavy to show. What would pass 40
  MB is refused; what makes a design lighter never is.
- **Its look**: the color behind the frames and the accent of what's
  selected are the window's own (a framebuffer's `theme` event; where
  only a native page has drawn, its color scheme: Swarm's light or dark
  look), so the canvas turns dark with Swarm and takes a theme's accent;
  the Canvas setting holds it light or dark instead.
- **What's kept** (`store.ts`): the plugin's SQLite database: designs,
  frames (their HTML, CSS, fonts and place), comments, pictures and font
  files, which
  design each thread works on, and what each turn changed: each frame it
  touched as it was before, a row a frame written once as the turn first
  touches it (`turn_frames`), for Restore previous version. A thread
  keeps its last forty turns, and 96 MB of their snapshots, the oldest
  going first. The lists the window draws are mirrored in memory; a frame's
  document is read when a canvas opens it.
- **Agents** (`ops.ts`, `tools.ts`, `cli.ts`): `design_status`,
  `design_create`, `design_open`, `design_frame`, `design_read`,
  `design_edit`, `design_layout`, `design_screenshot`, `design_play`,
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
  in it while nothing is selected. On a phone a finger pans the canvas
  (and drags what's selected, when it starts on it), a tap selects, a
  double tap edits a text in place, which is the only time the keyboard
  comes up, and two fingers pinch to zoom and pan together. The inspector goes group
  by group: Layout (size, how what it holds is laid out, gap, padding),
  Type, Fill, Stroke, Effects, Prototype (where it goes as it's played:
  its trigger, transition, duration and easing, written on it as
  `data-` attributes), and any CSS. A field shows a style as a
  designer reads it and takes it as one types it (`values.ts`: lengths
  without their px, colors as hex, an opacity as a percentage), and a
  color's swatch offers the colors the frame already uses. A turn's
  card sits in the timeline, and a row above the composer says what's
  selected, which the `message` hook sends with the next message for
  the agent alone, or that the agent is drawing while no window has the
  canvas up. `/design BRIEF` sends the brief with a line pointing the
  agent at the skill.
- **Undo**: every change, the user's or an agent's, is a step on the
  open canvas's stack (forty steps, 24 MB), which goes when the canvas
  closes, and is kept as it moves between the window and Chromium. A
  turn's snapshot outlives it.

## What it needs of the machine

A Chromium (above), for a canvas where no window of Swarm is open on a
computer, and for a frame drawn by itself. On Linux, Chromium needs its
libraries (`libnss3`, `libatk-bridge2.0-0`, `libgbm1` and the rest) and,
for its sandbox, unprivileged user namespaces: where they're restricted
(a container, Ubuntu 23.10 and later), turn Sandbox off in the plugin's
settings.

Anything on the computer can reach Chromium's DevTools port while it
runs, as with any browser started for automation: it listens on the
loopback, on a port the system picks.

`~/.cache/swarm-design` holds the downloaded Chromium and its profile
(the fonts it fetched, 64 MB at most). `swarm design clear` removes
both; removing the plugin doesn't.

## Tests

`swarm plugin test examples/plugins/design`. The test harness has no
window of its own pages, so its canvases are Chromium's; the tests that
draw skip where no Chromium is on the computer; on a machine with
Playwright's:

```
PATH="$PATH:$HOME/.cache/ms-playwright/chromium_headless_shell-1254/chrome-headless-shell-linux64" \
  swarm plugin test examples/plugins/design
```

or with the one Design downloaded, under `~/.cache/swarm-design/chromium/`.

## Not there yet

Folders in the library (search and Archive are what it has), a layer's
row lighting its element as the pointer comes over it (a plugin's rows
are told no pointer), and a design shared between computers: it lives
on the host that drew it.
