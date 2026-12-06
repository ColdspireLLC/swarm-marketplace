# Bots

Long-lived agents you name and keep, after Capy's Captains
(docs.capy.ai/captains), with ideas from Orca's and Devin's bots: each
owns an area of a project, runs threads of its own (its crew) for the
work, and keeps rules and notes on how it's done.

- **A bot has an identity**: a name, a role ("Feature lead"), and an
  avatar (`avatar.ts`). The avatar is a plush toy, whole, on nothing:
  a soft dome of fur in the bot's colour, lit from the top left, with
  fur standing off its edge and a fine nap over it, after libraries.dev's
  bot avatars. Its shape is one of 13 (an orb, a bean, a block, a blob, a
  ghost, a flower, a star, a hex, a drop, a cloud, a clover, a pebble, a
  triangle); its markings are dyed into its fur in a second tone (a
  tuxedo, a belly, a muzzle, eye patches, a stripe, spots: white, a light
  or dark shade, or black); its ears are sewn on behind, and what it
  wears (an antenna, a sprout, a halo, horns, a crown, a spark) is gold,
  horn or cloth. Animals are those put together (`ANIMALS`): a penguin,
  a fox, a panda, an owl, a cat, a bear, a pig, a chick, a frog. Its
  colour is one of 18, or one of its own (`colorpicker.tsx`), picked as
  conduish's theme designer picks one: a saturation and brightness
  square and a hue bar, each dragged through a box's press (UI format
  31), and a hex to type.

  `plush.wasm` draws it, from `plush/` (Rust): every part a
  distance field in a 64-unit box, its light from its shape's slope, at
  twice the size it's shown. The plugin's QuickJS took 1.2 s for a large
  one; the module takes milliseconds. Rebuild it after changing
  `plush/src/lib.rs`:

  ```
  cd plush && CARGO_TARGET_DIR=$TMPDIR/plush-target cargo build --release --target wasm32-wasip1 --locked
  cp $TMPDIR/plush-target/wasm32-wasip1/release/plush.wasm ../plush.wasm
  ```

  Its face is stitched on in the same module (`plush/src/face.rs`):
  eyes (and a worried one's brows) apart from the rest (cheeks, a nose
  or a beak), so that while it moves its eyes are a picture of their own
  that blinks and glances; still, it's one picture (a window keeps the
  last 64 pictures it decoded: the customize dialog's fifty-odd fit).
  What's kept is the choice; the pictures are drawn from it and the last
  few kept by key. A new bot gets one of
  its own from its name, and Shuffle makes another. The templates are
  personas: Atlas, Scout, Sweep, Hawk and Launch. While its bot works,
  the avatar hops, glances round and blinks; idle, it keeps still (a
  window draws every frame while anything moves); needing the user, it frets (brows, a few wobbles, an amber
  dot); its thread gone, it sleeps.
- **In the sidebar, over the threads** (`sidebar.tsx`), as Capy lists
  its Captains first. Bots fill the thread list's slot `top` with a row
  each, which opens the bot's chat. They claim their threads (the
  list's rpc `claim`, made again each minute), so the list leaves those
  out of its own rows and never archives them by itself. A bot shows
  once, as itself. Turned off, the claim runs out within three minutes,
  and they're threads in the list again.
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
