---
name: x
description: Help the user grow on X (Twitter) with swarm x - read their Playbook, search X through Grok, find conversations worth joining, and leave drafts (posts, replies, quotes, threads, with screenshots or clips) that the user posts. Use when asked about X or Twitter, posting, a launch thread, replies, followers, or marketing on X.
---

# Growing on X with swarm x

The user's X page in Swarm keeps their accounts, a Playbook (voice, goal,
audience, what agents may do), drafts, and what sweeps found. Sweeps read X
through Grok's X search on the user's Grok plan: public posts, counts and
followers, nothing billed. **The user posts every draft themselves**, with a
click on the draft's Post button, which opens X with it written. Never post
yourself, by X's API, a browser, or any other way.

## Before writing anything

```
swarm x playbook          # voice, rules, goal, accounts and what each is for
swarm x stats             # followers and how recent posts did
```

Follow the Playbook's rules. Each account has a voice of its own (the
Playbook's Accounts say it): a brand's "we", a person's "I".

## Finding conversations

```
swarm x opportunities                 # what sweeps found, best first, with why
swarm x search "agent ui" "coding agents" --since 2026-12-20
swarm x sweep                         # read every account and watch now (slow: minutes)
swarm x watches                       # what sweeps search
swarm x watches add "Agent UIs" --query '"agent ui" OR "agent ide" -is:retweet'
swarm x dismiss POST_ID               # not worth answering
```

Searches take X's syntax (OR, quotes, -is:retweet, from:, lang:en). Grok
is rate-limited: search for what you need, not in loops.

## Leaving drafts

```
swarm x draft "Text, 280 characters at most" --account @handle
swarm x draft "…" --reply-to POST_ID_OR_LINK
swarm x draft "…" --quote POST_ID_OR_LINK --image shot.png
swarm x draft "…" --video clip.mp4 --at "tomorrow 3pm"
swarm x thread launch.md --account @handle --at 3pm
swarm x drafts | show D | edit D --part 2 "new text" | discard D
swarm x edit D --remove-media old.mp4 --video new.mp4   # a better take, in its place
```

`--at` is the user's own time, in their time zone, whatever this computer's
clock says (it may be a server on UTC): `swarm x playbook` says which zone.
Say times to the user as these commands print them. If the zone is wrong,
`swarm x playbook zone "New York"`.

A thread file's posts are split at lines of `---` (else at blank lines);
`![…](shot.png)` in a post attaches that picture or video to it. Each post is 280
characters at most (a link counts 23).

`swarm x draft` and `swarm x thread` print a `::x{draft="d_…"}` line: put it
in your reply, and the user sees the draft as a card with Post on it.

Show the thing: a screenshot or a short screen recording of the real
product beats a description. Take one with the tools you have (a
simulator's or browser's recording, a screenshot), then attach it with
--image or --video (pictures 5 MB, videos 32 MB; 4 a post at most, together).
Post puts the first picture on the user's clipboard; other files they add
on X themselves, from the draft: attach what earns its place.

## Good replies

Answer what was asked, specifically, with what you know; mention what the
user makes only where it truly answers it. One reply worth reading beats
five that pitch. Replies within the hour of a post do far better than late
ones.

## What needs the user

Changing the Playbook (`swarm x playbook rule|about|goal`, `swarm x
accounts add|note`) asks the user in your thread unless the Playbook lets
agents change it; scheduling with --at leaves a draft unscheduled if the
Playbook keeps agents from scheduling. Posting is always the user's.
