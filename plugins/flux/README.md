# Flux

Flux issues in Swarm. Agents read and update issues with `swarm flux …`
(its skill says how); a thread attached to an issue (`swarm flux start
ABC-12`, or its Flux panel) is told to keep it current;
`::flux{key="ABC-12"}` in a reply shows the issue's card.

What it shares with Flux's other clients: the Flux client, Markdown and HTML
(`marked`, `turndown`), descriptions written into the issue's live Yjs
document through Flux's WebSocket (`yjs`, TipTap's schema, `domino` for a
DOM), the prompts and the CLI's output. What's Swarm's: the copy of the
workspace in the plugin's storage, kept live on Flux's event stream
(`GET /sync/events`, and a pull every half minute where a Flux has no
stream); the board and the issue page; descriptions and comments in the
editor Swarm draws; several Flux connections; uploads. `swarm flux`
takes `--flux NAME` for one of them. A thread started on an issue is
linked both ways, and the issue's status follows that thread's merge
request: opened or merged, the issue is In Review; closed unmerged, back
In Progress. A merge never completes it, as merged isn't released: the
agent or you complete it once it's out. The sidebar's projects drag into a new order, as Flux's.

Pictures and videos: in the Markdown `swarm flux create`, `update` and
`comment` take, an image whose address is a file's path uploads that
file to Flux (`src/attach.ts`): a PNG, JPEG, GIF or WebP up to 25 MB, an
MP4, MOV or WebM up to 1 GB. Swarm reads the file for the command,
wherever it is and on whichever machine the agent runs, since the
command line named it, and sends it to Flux itself (`io.sendFile`): the
plugin asks for no files, and never holds one. A video's URL ends with
its extension (`/assets/<id>.mp4`), which is how Markdown, where both
are `![name](url)`, tells it from an image. A video is at home wherever
a picture is: on the issue's page and in the editors it's Swarm's
player in its place, its first picture showing, which Swarm's host
reads from Flux a piece at a time as it plays, with the token
(`ui.video({url, headers})`); and the editors take one pasted, dropped
or picked with /Video, which the window hands Swarm's host and Swarm
sends on (`swarm.uploads`). An agent reads one as `[Video N]`, and
`issue_images` saves it to a file with the thread, to take frames from.

Other plugins use the first Flux through this one's connection and
token, with Swarm's rpc (`src/rpc.ts`), once you grant Flux Answer other
plugins and the caller its call to `flux` (`rpcTo`): `status` is whether
it's connected, its URL, workspace and account; `comments {since?}` the
comments new in the workspace after a cursor it gave, oldest first, 50 at
most, with each one's issue, author, Markdown and agent, and the cursor
past them (without `since`, none and a cursor for now). It answers from
the copy, by the sync version each comment was written at, kept as they
come and across a restart, the latest 500; one posted here comes at once.
`comment {issue, markdown, agent?}` comments as the account, as `swarm
flux comment` does; with an agent `{name, icon?, tint?, url?, threadId?}`
it's that agent's comment, its provider `plugin:` and the caller's id,
which Swarm says, and what fails Flux's checks left out.
`changes {since?, project?}` is the same for issues (`src/changes.ts`):
those created, and those whose labels changed, after a cursor it gave,
oldest first, 50 at most, a project's alone where it names one, each with
its key, title, project, status, priority and labels, the labels given and
taken off, who made it where that's known (a new issue's creator, or this
account for its own change: Flux's sync doesn't say who changed an issue)
and when, the cursor past them, and `more` where there's more to ask for
now. Kept as comments are, the latest 500, across a restart; it reads only
those, so a call when nothing changed costs nothing.
`swarm flux comments [--since CURSOR]` and `swarm flux changes [--since
CURSOR] [--project KEY]` are the same feeds for a script.

Its page of Settings (Settings, Plugins, Flux; or Flux settings… in the
board's Flux menu) connects it: a Flux's URL and an API token, tried with
Flux before they're kept, more Fluxes beside it (each kept on its
workspace, by its id; a token for all your workspaces lists them, to
tick the ones to add, each a connection of its own), Resync and Disconnect,
and the Flux projects: each one's icon, Delete, and which
Swarm project its agents work in. New project (there, in the board's
project menu, or the palette) makes one as Flux's own dialog does: its
name, a key from the name until one's typed, and an icon in one of
Flux's colors or an emoji, from Swarm's gallery. A project's settings
(the board's project menu) rename it, change its mark, and change its
key, the old one kept, so ABC-12 still finds its issue. A Flux on
your own network, a LAN's address or Tailscale's, needs Reach your own
network granted (Settings, Plugins, Flux), as Swarm keeps plugins off
your network unless you say. From the
command line:

```
swarm plugin install examples/plugins/flux
swarm plugin set flux url https://flux.example.com
swarm plugin set flux token -           # paste a token (Flux: Settings, API tokens), then Ctrl+D
swarm plugin set flux workspace ID      # optional: which workspace, for a token for all yours; kept as it first connects
swarm plugin grant flux --all
swarm plugin enable flux
swarm flux status
```

`.swarm-bundle.js` is the plugin bundled, kept so that it runs without its
`node_modules`. After changing its sources, `npm ci` here and
`go test ./internal/plugins -run TestExampleBundles -update-bundles`.
`swarm plugin test examples/plugins/flux` runs its tests against a Flux of
the test's own.
