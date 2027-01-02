# Buds

Buds are animated agents you name and keep. Each one owns an area of
your work and has its own thread. The Buds section above the ordinary
thread list opens those conversations directly. The threads a Bud
starts are its **crew**. Each Bud keeps a **drive** with rules, crew
rules and notes that follow the work across conversations.

Everything is drawn with Swarm's native UI. A phone gets the same
pages, laid out for its width (`args.compact`).

## The pages

They're laid out as Swarm's own (`ui/parts.tsx`: `page`, `section`,
`rows`, `row`): the page's name in its bar, Settings' column, small
headings over outlined cards of rows, quiet buttons. Use those for a new
page rather than styles of its own.

- **New Bud** opens a dialog on desktop and a page on a phone. Who it is
  comes first: its face on a tile of its colour, which opens the studio,
  a name to type over, and its role (eight to start from, or your own),
  then six characters and a shuffle. Its project, model and permissions
  are in a line at the foot, as the composer's. More options has
  mentions, a schedule and a webhook.
- **Team** leads with what needs you, then what's new since you last
  looked, the Buds, the latest of each (its older updates fold under it)
  and what's scheduled next.
- **Chat** opens with who the Bud is, its settings and the brief it was
  given. In the sidebars each Bud's row has what it said last and when,
  or what it's at or needs; a right-click has its settings, look and
  ends. Chat shows a Bud's current work, its steps and questions. The
  desktop panel shows current steps, branch status, recent changes and
  upcoming plans as Swarm reports them. Select a crew member to see the
  last 12 messages and change summaries from a page of 36 items. Send a follow-up, or hand a brief to another Bud. Open the full thread for history
  and approvals. On a phone, the panel opens as a sheet.
- **Inbox** keeps questions, replies, handoffs, merges and messages from Flux,
  Ember and webhooks. Resolved shows answered decisions and observed
  merges: a reply or an idle thread alone never resolves work.
- **Memories** holds up to 24 dated observations of 360 characters each.
  A repeat updates the count. Save an answer from Inbox or add, edit
  and forget entries on the Bud's Memory tab. Changes apply to future
  context and leave previously sent messages in their threads.
- **A Bud's settings** open over the chat on a desktop, and as a page on
  a phone. They have five tabs: Rules (its rules, crew rules and
  notes), Memory, Crew, Schedule and Settings (its profile, look, ways in,
  what it runs as, voice and motion). A phone has Memory under Rules.
- **Schedules** lists the team's tasks. Choose one or more days, edit an
  existing task or pause it. **Team memory** holds shared project notes.

Above its composer, what needs you, while something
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
swarm buds remember [BUD] [--text "…" [--edit ID] | --forget ID]
swarm buds owns [BUD] [--set "…"]
swarm buds crew [BUD] | adopt BUD THREAD | release THREAD
swarm buds schedule [BUD] [--task "…" --days Monday,Thursday --at 09:00 [--edit ID] | --remove ID]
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
