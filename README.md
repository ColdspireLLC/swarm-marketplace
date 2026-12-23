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

A release of a signed plugin (Buds, Flux, Stripe, Coolify) is signed in
CI, by the `sign` job, with a release key that no computer an agent runs
on has. **`swarm plugin pack` on your own computer is for testing only: it
signs with that computer's key, and the `plugin.sig` it writes must never
be committed for a release.** `git checkout -- plugins/ID/plugin.sig` puts
the committed one back, and `--unsigned` packs without writing one.

1. Make the release's merge request, not signed. Bump `version` in
   `plugins/ID/plugin.json`. A plugin that keeps its bundle
   (`.swarm-bundle.js`) runs from it, as an install has no
   `node_modules`: write it with `ci/bundle.sh ID`, with the newest Swarm
   release, and commit it. Its pipeline fails at "plugin.sig against git"
   until step 4, as its `plugin.sig` is still the last release's.
2. Read what you're about to sign, on a computer no agent uses. The job
   runs the scripts of the commit it signs, with the key at hand, so a
   release changes nothing of CI's. This prints nothing:

   ```
   git fetch origin
   git diff --stat origin/main...origin/BRANCH -- .gitlab-ci.yml ci ':!ci/rekey'
   ```

   If it prints something, merge that on its own first, read. Then read
   the plugin's own changes.
3. Push that same commit as `sign/ID-vX.Y.Z` (the release's version, or
   the job fails), and start `sign` by hand in its pipeline:

   ```
   git push origin origin/BRANCH:refs/heads/sign/ID-vX.Y.Z
   ```

   No pipeline there means the branch isn't protected. The job fails
   unless the release key signed it, for exactly the files git has at that
   commit. With two releases to sign, finish one before you push the next:
   GitLab won't run an older deployment's job after a newer one.
4. Download the job's artifact, which is `plugins/ID/plugin.sig` alone and
   is kept a day, and commit it on the merge request's branch, with
   nothing else: a change to the plugin's files after this needs signing
   again. The pipeline goes green. Merge, and delete the `sign/` branch.
5. Tag the merge `ID/vX.Y.Z` (`git tag flux/v1.1.0 && git push origin flux/v1.1.0`).
6. The tag reaches GitHub with the mirror, and Swarms that installed it
   find the update (`swarm plugin outdated`, or the plugin's page).

A plugin that isn't signed (it has no `plugin.sig`) skips steps 2 to 4.
CI checks a `plugin.sig`'s files while its version isn't tagged yet;
between releases, once it is, edits don't need a new one.

A plugin keeps its key: `ci/sigs` fails a release signed by another key
than the one before it, or no longer signed, since every Swarm that has it
would say its author changed. A planned move to a new key is a line of
[`ci/rekey`](ci/rekey), `ID VERSION KEY`, in that release's merge request
before it's signed. `ci/test-sign.sh` tests all of this with throwaway keys.

### What the sign job needs in GitLab

- **Protected branch** `sign/*` (Settings, Repository): who may push and
  merge is who may start the job. No force push.
- **Variables** (Settings, CI/CD), both protected, for the environment
  `plugin-signing` alone, not expanded: `SWARM_PLUGIN_SIGNING_KEY`, of
  type **File**, an ed25519 seed in base64, masked and hidden; `SWARM_PLUGIN_RELEASE_PUBKEY`,
  its public key in base64, as a `plugin.sig` has it.
- **Protected environment** `plugin-signing`, with an approval, where
  GitLab has them (Premium): Community Edition doesn't, and there only the
  protected branch guards the key.

A tag is never moved: Swarm refuses a tag that points at a new commit.

The range is what every Swarm is offered; `engines.swarm` in a release's
`plugin.json` says which Swarms take it, and a Swarm takes the newest
release in the range it fits. So when a Swarm changes what a plugin
relies on, the release built for it says `"swarm": ">=0.12.0"`, and the
range spans both it and the last release for the Swarm before, as
Buds' `>=0.18.2 <0.20.0` does: 0.11 takes 0.18.2 (`<0.12.0`), 0.12 takes 0.19. Tag
the new release before that Swarm goes out, or it's offered the old
one. `ci/check.sh` holds each range to its plugin's version here.
