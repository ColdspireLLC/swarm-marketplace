# Buds

Buds are animated agents you name and keep, after Capy's Captains (and
Swarm's Bots, whose engine Buds carries). Each one owns an area of your
work, in a project or none: it is a thread of its own, which you chat with in Buds, drawn
as the Bud's (Swarm's `ui.look`, whose parts Buds draws: its face, moving,
and what it's doing in its header, its work as one calm line that opens on
its steps, its crew after its answers, its panel beside it) and out of
Swarm's sidebar,
in a folder of its own; the threads it starts are its **crew**, which
Swarm's thread family tells it about as each finishes or needs you, out
of the sidebar with it; and what it must remember is its **drive** (its
rules, its crew's rules and its notes), given to it and its crew as
their messages go. When it needs a decision it asks you, and the
question shows in its thread, where it asked, and on Buds' Team page
and Inbox, with its answers to pick from, the one it recommends first.

Everything is drawn with Swarm's native UI. A phone gets the same
pages, laid out for its width (`args.compact`).

## The pages

- **Team** (Buds' home): what needs you, newest first — the Buds'
  questions, answered in place, and their threads waiting on a
  permission, a question of their agent's or a plan, or that failed —
  then each Bud as a card: its character in its mood (working, needs
  you, resting), what it's doing, and its crew at work.
- **A Bud's thread**, which its row in the sidebar opens (`UINavItem.thread`),
  Buds' sidebar beside it, its panel beside that: its face and name on
  each answer, its status in the header, its steps, its crew's rows and
  its questions as cards where it asked them. On a phone it opens over
  Team, its panel a sheet from the bar.
- **Inbox**: what the Buds asked and said lately (a line of each reply
  as its turn ends), and what reached them from Flux, Ember or a
  webhook. A desktop shows the one chosen beside the list; a phone opens
  it as a page.
- **A Bud's page** (`bud/ID/drive`, under its row; the panel's Edit): its drive, editable in place; its crew; its
  schedule; and its settings, as a phone's Settings has them: its name,
  role and what it owns; its look (the studio); its voice (personality,
  tone, how it talks) and motion (animation, celebrations, sounds); and
  making it a plain thread again or deleting it. Beside the drive, how work reaches it (mentions, its schedule, its
  webhook) and what it works as.
- **New Bud**: a persona to start from, the character on a stage that
  previews its moods (Shuffle, and Customize look for the studio on its
  draft), its name, project and what it owns, what it works as (Swarm's
  own agent and approval pickers) and its ways in.
- **Schedules** and **Team memory**, at the sidebar's foot.

Beside a Bud's thread, the **Bud** panel shows its character, crew,
rules and ways in. Above its composer, what needs you, while something
does; above a crew thread's, whose crew it's on. Each thread's menu has
**Make this thread a Bud…** and **Give to a Bud**.

## How it's built

- `bot/store.ts`: what makes a Bud a bot (its thread, project, area,
  drive, webhook key), keyed by its profile in the team (`team.ts`),
  which holds its name, role and look. A profile with no record is a Bud
  not started yet.
- `bot/bots.ts`: making, starting and changing Buds, and who may: the
  user anything; an agent may make a Bud no more able than itself, and
  tell one; a Bud changes its own drive, asks and lets its crew go.
- `bot/context.ts`: what the message hook adds, whole as the drive
  changes and every few messages, a line and its crew's state between.
- `bot/crew.ts`: each Bud's thread and crew, read from Swarm's threads
  as they change, kept slim.
- `bot/inbox.ts`, `bot/schedules.ts`, `bot/connectors.ts` (Flux and
  Ember), `bot/cli.ts` (`swarm buds …`), `bot/templates.ts` (personas).
- `ui/`: the pages, the sidebar and the thread's parts. What a window
  is doing (a tab, a draft, a filter) is its own (`ui.store` with
  `window: true`), and is written only by what the user does, never as
  a page renders.
- The characters: `avatar.tsx`, `motion.ts`, `material.ts`, `art.js`
  and the studio, `customize.tsx`.

## The command line

```bash
swarm buds list | show [BUD] | personas
swarm buds create --name N --persona ID --owns "…" [--project P] [--approval ask|edits|auto]
swarm buds tell BUD "…"
swarm buds ask --question "…" [--context "…"] --option "A | what it means" --option B --recommend A [--multiple]   # from a Bud's own thread
swarm buds questions | answer ID "…" | reopen ID | inbox
swarm buds rules|crew-rules|notes [BUD] [--set "…" | --append "…" | --file F]
swarm buds owns [BUD] [--set "…"]
swarm buds crew [BUD] | adopt BUD THREAD | release THREAD
swarm buds schedule [BUD] [--task "…" --days Weekdays --at 09:00 | --remove ID]
swarm buds memory [--project P] [--buds A,B --text "…"]
swarm buds webhook [BUD] [--on | --off | --rotate] | outside [BUD] [--on | --off]
swarm buds introduce BUD | ember
swarm buds promote THREAD [--name N --role R --persona ID] | start BUD
swarm buds look [BUD] --json
swarm buds profile [BUD] --name … --role … --look CODE | demote BUD --yes | delete BUD --yes
```

Every command takes `--json`.

## Permissions

Buds needs to see your threads and run them (`api:read`, `api:threads`,
`threads`), and its own data (`storage`). Its message hook
(`hook:message`) tells each Bud who it is and its drive; without it the
Buds aren't told, and `swarm buds show` says so. `hook:turnEnd` puts
their replies in the Inbox and sends answers back to Flux and Ember.
`http` serves the webhooks, `http:public` Ember's callbacks, `rpc:flux`
reads Flux's comments through the Flux plugin, and `network:*` posts to
Ember's webhook.

## Verification

`swarm plugin test .` runs the plugin in a Swarm of its own, with its
demo agent: a Bud told who it is and its drive as it changes, its crew,
who may do what and the webhook, a question answered from the Team page,
a Bud made and edited on its page, its schedule, and Flux and Ember
stood in for. The phone's layout is checked on the Android app against
a demo host (`args.compact` renders only there).

## Change a Bud's look

On a Bud's page, choose **Change look**, or **Look** in its Settings. Choose any of the 16 activities from the menu under the character. **Play every mood** cycles through them. Click the character to step forward. The smaller previews show the still that appears in the sidebar and the moving face above a reply at their actual sizes.

- **Character** offers 70 characters and 14 seasonal outfits. Browse the full collection or choose a group such as Abstract, Cosmic, Objects, Wildlife or Fantasy. A preset replaces the whole look. Pick individual pieces under **Extras** to keep your character.
- **Body** changes the proportions, movement and surface. Choose Plush, Matte, Jelly or Glossy. Add arms, feet, ears, fur, tails, patterns and effects. Some characters have their own controls, like the number of points on Nova.
- **Colour** includes coat choices for existing cats and dogs. Change the body, secondary colour or markings and tint individual features such as the ears and paws.
- **Face** lets you adjust eye size and spacing, style each eye, choose a mouth, brows, nose, whiskers and teeth, or turn off the face.
- **Extras** combines headwear, glasses, decorations, audio, clothes and neckwear. Adjust each layer's colour, size, position and tilt independently. The material applies to all accessories except glasses. Use the heart to save a piece in **Favorites**. **Recent** shows recently selected pieces in that category.

Choose **Compare** to see the original appearance, then **Show current** to return to your edit. **Copy look** copies the appearance alone. In another Bud's editor, select **Import**, paste the code and choose **Apply code**. The same code is available from `swarm buds look NAME --json`. The user can apply it with `swarm buds profile NAME --look CODE`. Names, tasks, settings, favorites and saved outfits stay with the original Bud.

**Save this look** keeps up to eight outfits per Bud, including its character, colours, face and fit. Choose one under **Character** or **Extras** to restore it. Select the heart under a look to pin it ahead of the other outfits. Select it again to unpin it. Right-click a saved look or press and hold it to remove it. Save the changes to the Bud to keep the outfits.

**Shuffle** changes all unlocked categories. On the New Bud page it keeps saved looks and honours the same locks after you apply a custom look. When a breed has coat choices, it picks from those colours. Use the arrow beside it to shuffle just one category. The lock menu keeps your choice of character, colour, eyes, glasses, outfit or accessory colour. Undo and redo keep up to 16 appearance edits.

**Save look** writes the appearance, outfits and locks onto the Bud's profile. Cancel, Close or Escape discards the changes. In New Bud, **Use this look** returns the changes to the draft.

The six personalities have different movement speeds and ranges. Dogs perk up and wag when you interact with them. Cats knead, slow-blink and flick their tails. Idle teammates glance toward each other. They can also pause for a drink, follow a butterfly or sneeze. Complex outfits may skip idle gestures to stay within the native animation limit. In a thread, writing, reading, research, tests, completion and waiting have distinct activity cues. With **Follow pointer**, the eyes and face follow movement within the page. Tracking pauses while the character sleeps. Pointer coordinates stay in the window.

## Building the artwork

The 70 presets use 214 × 214 gallery tiles. The original studio art uses 620 × 620 body layers. The native material renderer supplies the newer characters and their gallery tiles. On format 40 a shared native clock drives the layers and their clip paths. Changing expression blends from the visible pose. Offscreen characters suspend their clocks. The asset lookup uses the geometry of each part so a change of glasses can reuse existing artwork for the body. A single worker shades custom silhouettes with the bundled WebAssembly module. Each silhouette shows a vector preview until its texture arrives. The plugin retains up to 48 custom PNGs within 4 MiB, and animates the layers without running WebAssembly each frame.

To regenerate the gallery and animated layers from an exported, trusted Buds customizer frame, run `node renderer/artwork.mjs path/to/customizer.html` in the plugin directory with Playwright Core and Chromium available. This is an offline art preparation step.

To rebuild the custom shading module from the Buds folder, use Rust with the `wasm32-wasip1` target and Node 24. The generator runs only during development.

```sh
cargo test --manifest-path renderer/Cargo.toml --locked --target-dir "$TMPDIR/buds-wasm"
cargo build --manifest-path renderer/Cargo.toml --locked --release --target wasm32-wasip1 --target-dir "$TMPDIR/buds-wasm"
cp "$TMPDIR/buds-wasm/wasm32-wasip1/release/buds_material.wasm" material.wasm
node renderer/defaults.mjs
```
