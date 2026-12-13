# Bots

Long-lived agents you name and keep, after Capy's Captains
(docs.capy.ai/captains), with ideas from Orca's and Devin's bots: each
owns an area of a project, runs threads of its own (its crew) for the
work, and keeps rules and notes on how it's done.

- **A bot has an identity**: a name, a role ("Feature lead"), and an
  avatar (`avatar.ts`): a 3D character drawn by
  [bot-avatars](https://libraries.dev/bots) (Jakub Antalik's, MIT). Its
  body is one of 58: bot-avatars' eighteen (a clover, a cat, a droid, a
  ghost…) and forty of Bots' own (`shapes.ts`: a bunny, a fox, an owl, a
  penguin, a panda, a dog, a lion, a tiger, an elephant, a shark, a bee,
  an axolotl, a mushroom, a UFO, a cactus…), outlines bot-avatars
  inflates, lights and furs as its own; `tools/boxes.ts` measures a new
  one's box. A stock body takes ears (pointy, round, bunny, mouse,
  floppy, antlers, wings: joined to its outline, so they're furred with
  it), and any body something on its head (an antenna, two, horns, a
  unicorn's horn, a sprout, a flower, a bow, a mohawk, a tuft, a heart or
  a star on a stem: bot-avatars' thin parts, their stems as wide as its
  own antennae, since a thinner piece is all edge and its edge's shade).
  Ears stand where a head is wide enough for them: on a drop's shoulders,
  not its tip. It's plush fur in a style
  (classic, short, shaggy, curly, sleek), plastic, clay, toon or flat; in
  its type's own colour, the palette's or one of its own
  (`colorpicker.tsx`), soft, bright or vivid.

  It has markings, in a second colour: its type's own (a penguin's white
  front, a panda's ears and eye patches, a tiger's stripes, a bee's
  bands), or a kind any body takes (a belly, face and belly, a muzzle, a
  mask, eye patches, stripes, spots, dipped), in its own colour or one
  chosen; left to itself the colour suits the kind (a mask and stripes
  dark, a belly pale, and on a pale body a soft shade of it). They aren't
  painted on: the body is drawn a second time in the
  marking's colour, its fur and light with it, and cut to the marking's
  patches (`coat.ts`, through a call added to bot-avatars' drawing),
  those of its face going round the head as its eyes do. What's drawn on
  a marking is inked for it: a panda's eyes pale on its black patches.
  Another body takes its own look with it (`retyped`): its markings, a
  penguin's beak, a sheep's curly fur; what was chosen stays.

  Its face is its eyes alone or a mouth too, in an ink, with a nose (a
  button, a heart, a snout, a beak, whiskers, a big one, a clown's),
  cheeks (a blush, freckles), brows, lashes, and at its mouth fangs, buck
  teeth, its tongue or a mustache (`features.ts`, through one call added
  to bot-avatars' face); and it wears a hat (bot-avatars' beret, beanie,
  party hat and crown, and nine of Bots' own: a top hat, a cowboy's, a
  wizard's, a cap, a chef's, Santa's, a Viking's helmet, a crown of
  flowers, a halo), glasses (round, square, shades, aviators, tiny ones,
  a visor) or a monocle or an eye patch, headphones, and at its neck a
  bow tie, a tie, a bandana, a bell or a medal, in a colour. Bots' own
  hats and neckwear are in `wearmore.ts`, made of bot-avatars' pieces
  (`wearKit`) and drawn through two hooks added to its `wear.ts`
  (`Wear.more`); those with a colour of their own (Santa's red, a chef's
  white) wear it until another is chosen. A new bot gets a look of its
  own from its name.

  One look for all of them. What a body wears is fitted to its head (its
  outline's first piece, without its ears, flippers or arms:
  `headOutline`), where bot-avatars seats and sizes it by the whole
  outline (a beanie came down over a penguin's eyes, as wide as its
  flippers). Its headphones' cups are beside its eyes, the band over its
  top, and over its ears where they're short (`earLevel`): bot-avatars
  puts them at an outline's widest, a fox's top corners, a penguin's
  belly. They're sized by its head's height over its ears as well as its
  width: on a wide, low head (a pill, a frog) cups as tall as the head
  left the band flat across it, a bar. A halo floats over short ears as
  the band arches over them. A tie is shorter where there's little body
  under it. A hat never sits lower than just over its eyes, or its glasses,
  and hides what stands on its head, which would stick out of it. A bow
  tie sits on its body under its face, not in the gap between a tooth's
  roots. A head as wide at
  its top as anywhere (a fox's between its ears, a square's flat top)
  wears a smaller hat, on its crown, where that width would make it a
  lid (a body's `hat`, `STOCK_HATS`). Its eyes stay on its
  body when it's turned (`tools/eyes.ts` checks every body, after a new
  one is drawn or a face moved). A character whose ears, or what stands
  on its head, would leave bot-avatars' box is shrunk to fit it
  (`fitOf`): cut off at its edge, an antenna came out black.

  `tools/review.ts` draws any bodies in a set of looks side by side
  (what's worn, each hat, neckwear, eyewear, headphones, glasses, toppers,
  ears, markings, materials, noses, mouths, moods; or every body in one
  look; `SIZE=160` for a closer one): look a sheet over
  after changing how anything is worn, placed or drawn. That's how the
  above was found.

  It's made in a studio (`look.tsx`), a dialog the bot's page (Customize)
  and the form that makes one both open: the character on a stage beside
  its choices, so what a choice does shows as it's made; the stage, a
  light of its colour from above, also shows it working, needing you or
  asleep, as Bots will (named under it). Shuffle makes a whole new look,
  each part's dice a new one of that part (`shuffled`); Undo, Redo, and
  back to how it was. Its choices are beside the stage, a part at a time
  (shape, colour and finish, head, face, what it wears: tabs), every one
  a picture of what it is, named under it where the picture can't say
  (tone, material, fur): no pills of words.

  Nothing in it waits, and nothing in it is soft:

  - The choices' pictures ship drawn (`choices.ts`: every choice on one
    figure, the same for every bot; cells of one sheet, `CHOICES` in
    `bundled.ts`), as the shapes' do. A studio draws none of them. Drawn
    on the bot's own body they were a hundred pictures made again at
    each change of its body or colour, for seconds, the studio drawn
    again as each landed.
  - The stage's picture is always its own, at its full sharpness, or
    the one before it while it's made: never a smaller one enlarged.
  - What the stage may show next is made ahead of the click: each
    choice of each part on the look as it is, the part last chosen from
    first, then its shapes and colours (`nextLooks`, `render.ts`'
    `ahead`), by the drawing workers, while the studio is looked at. A
    click on one shows it in the draw the click sets off. One not made
    yet is asked for before any other picture, and shows a moment
    later: the choice marked and the stage coloured meanwhile.
  - A large still's body is kept as it was drawn (`paint.ts`' layers,
    `draw.ts`' `cfg.body`): with another hat the hat alone is drawn on
    it, some thirty milliseconds. A body's pictures go to the worker
    that drew it last, which has it.
  - Its picture is made ahead where the studio may be opened from (a
    bot's page, the form: `readyLook`), so it opens with it.
  - On a phone, whose display has three pixels to a point, every picture
    is drawn for that: avatars, the stage's, the sheets (`@3x`).

  On a phone the studio's Shuffle, Undo, Redo and back to how it was are
  a row under its stage, the screen's width. Bots moves there as on a
  computer: its motion only moves and fades, which a window plays in
  frames that only paint. A bot
  kept before these is given the nearest, its ears, antenna, nose and
  smile kept (`avatarOf`).

  bot-avatars' own renderer draws them, unchanged
  (`vendor/bot-avatars`, its README says how to update it): its rig
  turns, hops and spins a body inflated from its outline, lit, its fur a
  pile of strands baked once per type. It draws on a 2D canvas, which a
  plugin's QuickJS hasn't: `canvas.ts` is one (OffscreenCanvas, its 2d
  context, Path2D, ImageData, as much as the renderer uses), its pixels
  `canvas.wasm`'s, built from `canvas/` on tiny-skia. Its pictures match
  Chrome's. The renderer's heaviest work, too slow in QuickJS, is done
  there in its place, ported to Rust: the fur's bake (`canvas/src/fur.rs`,
  some fifty milliseconds where QuickJS took five seconds), the lit
  spheres it shades a body from (`matcap.rs`), and a body's form, its
  soft mask and its texels' shading (`form.rs`: half a second of the
  first picture of a body, a few milliseconds there), the same pixels as
  the library's own (`tools/nativecheck.ts` compares them), as are the
  measures of a shape it took dozens of milliseconds over the first
  time it drew one: its relief, its rim, a hat's seat on it, felt's
  grain (`shape.rs`), and the surfaces of what a bot wears, a hat's
  dozens of lit strips in one call (`paint.rs`, its materials tagged
  with what they are in `mesh.ts`). It runs on threads (wasi-threads, which Swarm
  gives a module): the bake's passes over its pixels and its layers'
  hairs, and a large draw's rows, are split in bands across helpers a
  job starts as it can use them, which end once idle, leaving the
  plugin's threads to the drawing worker that draws next (`par.rs`), the
  same pixels as on one. A picture the user waits on takes up to seven;
  one made ahead one (`drawer.ts` sets it before each), so a studio's
  click isn't held up by the looks drawn ahead in the other workers. Rebuild it after changing `canvas/src`:

  ```
  cd canvas && RUSTFLAGS="-C target-feature=+simd128" CARGO_TARGET_DIR=$TMPDIR/canvas-target \
    cargo build --release --target wasm32-wasip1-threads --locked
  cp $TMPDIR/canvas-target/wasm32-wasip1-threads/release/canvas.wasm ../canvas.wasm
  ```

  A pile is of a body's outline, size, light and fur alone, so it's baked
  once: packed small in canvas.wasm (its layers' alphas, deflated, half a
  megabyte), it's handed from the drawing worker that baked it to the
  others and to one started anew, and kept in the database for when Bots
  starts again (`paint.ts`' pileOf, `render.ts`' sharePiles); unpacking
  one takes three milliseconds where baking it takes forty. A body's
  form (ten milliseconds) is kept and handed on the same way. render.ts
  hands a drawer a body's piles and forms as it's about to draw the body
  (from disk the first time). Bump `PILE_VERSION` with any change to
  what `fur.rs` bakes or `form.rs` builds.

  `render.ts` has the pictures made, off the plugin's own thread, by a
  pool of drawing workers (`drawer.ts`, standard Web Workers, each with
  its own engine and its own canvas.wasm, drawing with `paint.ts`), four
  at once, in three ranks: the studio's stage's, those on screen, and
  those made ahead of a click. Nothing the plugin does waits on them: a
  render reads what's there and asks for the rest. A
  still per state (idle, turned a little; worried, its brows up, when it
  needs the user; asleep; at work). A bot at work hops, three hops round
  (on the third, where bot-avatars spins a whole turn, it shimmies to one
  side and the other: from its side an inflated body is a slab): its
  still, moved, squashed and narrowed as bot-avatars' rig moves a body at
  work (`hopMotion`, sampled from its `Sim`), about its foot. As sharp as
  the still at any size, at once as its bot starts work, and a picture
  less to make: it was thirty frames in a sheet, a second or two to draw
  and soft past a size. A
  still takes under a tenth of a second; until one is there its outline
  in its colour shows (`silhouette`), or where a bot's shown the look it
  last had there, faint (`BotAvatar`'s `hold`). The shapes' tiles and the
  studio's choices' (a sheet each: a window keeps only so many pictures,
  and the studio shows them all at once) and the templates ship drawn
  (`pictures/`, `bundled.ts`, by `tools/pictures.ts`, which says how to
  run it, and packs them small): a first look at Bots draws nothing. Run
  it again after changing how they're drawn. Each picture is kept
  in the plugin's database (48 MB at most, the oldest used going first),
  so it's drawn once. Pictures go to the window as bytes, not data:
  URLs, which would swell a surface's recording past its 1 MB. The
  window shows a grey box while it fetches one, so for a moment after
  one's made (`isFresh`) an avatar larger than a mark keeps showing what
  it did, the new one fetched unseen beside it, and swaps when it's
  there; the studio's stage, its one picture, shows it at once for that
  moment as a data: URL (`staged`).

  What keeps drawing quick, each measured in Swarm's own runtime: stills
  are drawn on a canvas a size, kept, so bot-avatars draws the next
  picture of a body from what it made for the last; a large still's body
  is kept as a layer besides (above); pictures made are shown a few at a
  time (`land`), not each as it's made, since each one shown draws every
  surface with avatars again; those asked for are looked for on disk in
  one question, and written there without the next one waiting (their
  base64 the host's own, sixty milliseconds of script a picture
  otherwise).

  It moves only while its bot works: a window draws every frame while
  anything animates, and a bot may sit in the sidebar for weeks. Needing
  the user, it wobbles a few times as it's shown, with an amber dot; its
  thread gone, it sleeps, dimmed, with a red one.
- **In the sidebar, over the threads** (`sidebar.tsx`), as Capy lists
  its Captains first. Bots fill the thread list's slot `top` with a row
  each, which opens the bot's chat. They claim their threads (the
  list's rpc `claim`, made again each minute), so the list leaves those
  out of its own rows and never archives them by itself. A bot shows
  once, as itself. Turned off, the claim runs out within three minutes,
  and they're threads in the list again.
- **What a bot is up to is what Swarm tells of its threads** (`statusLine`,
  `tagOf` in `parts.tsx`): a thread's state, what it waits on the user
  for (`waiting`: permission, a question, a plan), its title, its
  request, and when Automations next wakes the bot. Never a count or a
  sentence the plugin can't stand behind. "Needs you", over the bots,
  names the kind of wait and the thread, never what it asks: that's the
  thread's to show. A crew row has one tag; green is only a request left
  to merge. A bot's chat says only how many of its threads need you, and
  only while some do (its Crew panel has the rest).
- **A bot's page** (`page.tsx`): who it is, a line of counts, Chat and
  Customize; then its tabs: Crew, Rules & notes, Schedules, Ways in.
  The form that makes one (`form.tsx`) is one column that fits a
  laptop's screen: its look on a stage, the personas under it (named on
  hover), its name, what it's for, and where and how it works.
- **A bot is a thread** (`bots.ts`). Making one spawns a thread in its own
  worktree, marked with the bot's id in its metadata. Its first message
  is what it's for, which is what the timeline shows. A thread you have
  can be made a bot too (Capy's Promote to Captain). It keeps its
  conversation, and the threads it started become its crew.
- **Its crew is Swarm's family** (`crew.ts`): the threads whose parent is
  the bot's thread. Those are the ones its agent started with `swarm
  thread spawn`, and those the user gave it (`SetParent`). Core already
  tells a parent as each child finishes, fails or needs the user, in one
  batched message, and holds a thread to 8 children at work and 16 under
  it, so the plugin adds no scheduler of its own. What the page shows is
  read from `Threads` for the bot's project. It is read again a moment
  after a followed thread's live state, attention or events change, and
  kept slim: a row's fields, never a reply.
- **Its drive goes as messages go** (`context.ts`). These are three
  bounded texts: its rules, its crew's rules and its notes. The `message`
  hook adds the bot's identity and drive to its thread's messages as
  context. They go whole when they change and every 8 messages after, so
  a compacted conversation gets them back. In between, only a line and
  its crew's state go, so the context doesn't fill with copies. A crew
  thread gets its bot's crew rules the same way.
- **Ways in.** Chat, which is the thread. Mentions: `@` in any composer
  offers the bots, and the mention tells that thread's agent how to ask
  one (`swarm bots tell`, which marks the message as from that thread so
  the bot answers it). A webhook: `POST /plugins/bots/hook?bot=ID&key=KEY`
  on this machine, 30 an hour, its body told the bot as information, not
  instructions. Schedules: the bot makes an automation that re-prompts
  its own thread (the Automations plugin).
- **Who may do what** (`bots.ts`):
  - The user may do anything.
  - An agent may make a bot no more able than itself (approval capped as
    an automation's) and tell one.
  - A bot changes its own drive and lets its crew go.
  - Giving a bot a thread is the user's alone. It gives the bot reach
    over that thread, and core keeps giving a thread another parent for
    the user too. So are a bot's name, role, avatar, webhook and end.
  - A bot's thread, or a crew thread, makes no bots.
  - Its webhook's key never leaves the plugin but to the user (`swarm bots
    webhook`, the page).

- **Flux and Ember** (`connectors.ts`), as Capy's @Capy and Orca's
  connectors.
  - **Flux:** through the Flux plugin, which keeps the workspace live and
    holds its token, so Bots needs neither a token nor a public address
    of its own. Bots asks it for the comments since its cursor every few
    seconds while there are bots (rpc `comments`, `rpcTo: ["flux"]`).
    `@NAME …` in a comment on an issue asks that bot, outside code and
    never from an agent's comment. Its answer is a comment there (rpc
    `comment`) with the bot as its agent: its name, and its silhouette
    (`avatar.ts`'s `mark`) in its colour.
  - **Ember:** it posts to a public address of Bots' route
    (`swarm.http.publicUrl`, through Swarm's relay, so no open port),
    asked for only once its secrets are set, and each request is checked
    by its signature and timestamp. Its two-way webhooks tell of replies
    to the webhook's own posts and of mentions of the names it posts
    under. So a bot posts in
    the channel as itself, with its name and avatar: an introduction (Post
    in Ember, `swarm bots introduce`) and then its answers, each keyed with
    its id. `@NAME …` in the channel, or a reply to any of its posts, asks
    it, and its answer is a reply in its name. Mentions need Ember's
    `mention` event (coldspire/ember!238); until a bot has posted, it's
    found by its name alone.
  - **Who may ask:** the Flux and Ember members the user lists, since a
    bot acts on this computer, as the user. Until then, in Flux only the
    account the Flux plugin is signed in as, and in Ember nobody.
  - **Loop guards:** a comment or post is told once, a bot's answers are
    never taken as requests (in Flux, no agent's comment is), and a
    comment older than an hour isn't taken after Bots was off.

Test: `swarm plugin test examples/plugins/bots`.
