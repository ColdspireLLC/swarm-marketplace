# Swarm's marketplace

The plugins Coldspire reviews for [Swarm](https://github.com/ColdspireLLC/swarm),
and the catalog Swarm reads them from. Every Swarm lists it first, as
**Swarm**, under Settings, Plugins, Marketplaces, and installs from it
with `swarm plugin install marketplace:swarm/ID`.

It's on GitHub, [ColdspireLLC/swarm-marketplace](https://github.com/ColdspireLLC/swarm-marketplace),
which is where Swarm reads it:
`https://raw.githubusercontent.com/ColdspireLLC/swarm-marketplace/main/marketplace.json`.

## What's here

- `marketplace.json`: the catalog, as Swarm's `docs/plugins.md` (Marketplaces)
  describes it. Each entry names its plugin's source: a git repository
  and a range of its tags, or an npm package.
- `plugins/ID/`: the plugins Coldspire keeps here. Each is released as a
  tag `ID/vX.Y.Z` of this repository, which its entry follows with
  `"subdir": "plugins/ID"`, `"tagPrefix": "ID/"` and a range.
- `ci/check.sh`: what CI runs on every merge request. It reads the
  catalog as Swarm does, checks that each entry kept here matches its
  plugin, installs each plugin as users get it (from a clean clone of the
  commit, through its tag on a release's pipeline), and runs each plugin's
  `swarm plugin check`, `pack` (which holds its `PLUGIN_OVERVIEW.md` to
  the listing's rules) and `test`, each plugin on the newest Swarm release
  its `engines.swarm` takes (main for one made for a Swarm not out yet).

| Plugin | What it does |
| --- | --- |
| [Flux](plugins/flux) | Flux issues in Swarm, for you and your agents. |
| [Test machines](plugins/test-machines) | Shared test machines and phones for your agents, one thread at a time. |
| [Browser](plugins/browser) | A browser beside each thread, live in a side panel, with tools for its agent to open, read and drive pages. |
| [Automations](plugins/automations) | Scheduled work: an agent's prompt or a script, on a cron or once. |
| [Proxmox](plugins/proxmox) | Your Proxmox VE: nodes, VMs and containers, snapshots and tasks, for you and your agents. |
| [Stripe](plugins/stripe) | Your Stripe: revenue, subscribers and payments, webhooks forwarded to each thread's dev server, for you and your agents. |
| [Buds](plugins/buds) | Animated agents you name and keep, each owning an area of a project with a crew of threads, asking you when it needs a call. |

Swarm's own plugins, Inline visualizations, Plugin development and the
Thread list, come with Swarm, not here: they're updated with Swarm, and
their IDs are reserved.

## Listing a plugin

Open a pull request on GitHub,
[ColdspireLLC/swarm-marketplace](https://github.com/ColdspireLLC/swarm-marketplace).
It adds
your plugin's entry to `marketplace.json`, with its icon (an SVG glyph in
`currentColor`, which Swarm tints, or a PNG; 1 MB at most) and its
`PLUGIN_OVERVIEW.md` in `listings/ID/`, and its `category`, the shelf
Discover lists it on (`Infrastructure`, `Testing & devices`, `Planning`,
`Design & web`, `Automation`, `Business`). A `preview`, a picture of it at
work about 860 by 336 pixels, is welcome: Coldspire may feature it at the
top of Discover. The code stays in your repository
or package: the entry points at a public git repository and a range of
its tags (`"range": "^1.0.0"`), or an npm package, so updates come as you
tag them. Coldspire reviews it, and merges it on its side, so your pull
request closes as the change comes back to this repository.

The **Plugin development** plugin, which comes with Swarm, gives an agent the
`submit-a-plugin` skill, which does all of this with you.

Before you open it:

1. Run your plugin's tests, `swarm plugin check .` and `swarm plugin pack .`.
2. Write its `PLUGIN_OVERVIEW.md`: what it does and what it asks for, in
   plain words, with no title, images, HTML or tables.
3. Ask for what it needs and no more. Coldspire reads the code at the
   tag your range allows, and what it asks to be granted, before it
   merges; a new major version that asks for more is reviewed again.
4. A plugin with npm packages installed from git runs from its kept
   bundle, `.swarm-bundle.js`: commit it (`swarm plugin pack`, and copy
   it out of the .zip).
5. Run `ci/check.sh` with your Swarm: `ci/check.sh $(command -v swarm)`.

Swarm reads the catalog from GitHub's raw files, which GitHub caches for
five minutes: a change reaches Swarms within that, as they read it again.

## Releasing a plugin kept here

1. Bump `version` in `plugins/ID/plugin.json`. A plugin with packages
   (a `package.json`) runs from its kept bundle, as an install has no
   `node_modules`: write it with `ci/bundle.sh ID` and commit it.
   Pack (`swarm plugin pack`) from a clean folder, with `git status` empty and no `plugin.schema.json` or `swarm.d.ts` left by `swarm plugin types`; The `plugin.sig` must sign exactly the files git keeps at the release commit; CI checks it while the version isn't tagged yet (between releases, once it is, edits don't need a new sig). Merge.
2. Tag the merge `ID/vX.Y.Z` (`git tag flux/v1.1.0 && git push origin flux/v1.1.0`).
3. The tag reaches GitHub with the mirror, and Swarms that installed it
   find the update (`swarm plugin outdated`, or the plugin's page).

A tag is never moved: Swarm refuses a tag that points at a new commit.

The range is what every Swarm is offered; `engines.swarm` in a release's
`plugin.json` says which Swarms take it, and a Swarm takes the newest
release in the range it fits. So when a Swarm changes what a plugin
relies on, the release built for it says `"swarm": ">=0.12.0"`, and the
range spans both it and the last release for the Swarm before, as
Buds' `>=0.18.2 <0.20.0` does: 0.11 takes 0.18.2 (`<0.12.0`), 0.12 takes 0.19. Tag
the new release before that Swarm goes out, or it's offered the old
one. `ci/check.sh` holds each range to its plugin's version here.
