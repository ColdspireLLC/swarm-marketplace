# X

Growing on X with agents, with no X API: Grok Build's X tools read X on
the user's own Grok plan, and the user posts every draft through X's
compose page (its web intent).

- **Reading X** (`grok.ts`, `sweep.ts`): `grok -p PROMPT --json-schema
  SCHEMA --output-format json --disable-web-search`, which answers with
  the schema's JSON in its text (the last object that parses: Grok
  writes an empty one first after a rate-limited call it retried). A
  sweep, at the Playbook's hours or asked for, reads each account
  (`x_user_search` for its followers, `from:HANDLE -is:retweet` for its
  posts and their counts, `@HANDLE -from:HANDLE` for its mentions) and
  each watch's searches, judged against the Playbook (kind, fit, why).
  After it, drafts opened on X are matched to the posts found by their
  text, so a draft is marked posted with no link pasted back.
- **Posting** (`post.ts`): Post opens `x.com/intent/post` with the
  part's text, `in_reply_to` the post it answers (or the part before),
  `url` the post it quotes; its first picture goes to the clipboard
  (`ui.copyImage`), and the rest, videos too, are listed to copy or save
  while it's being posted, as the page takes no files (`media.tsx`).
  Files are read as a draft is shown, not at the click: Swarm copies and
  saves only in the click itself. Nothing posts by itself.
- **Its page** (`page.tsx` and a file a view): Home, Drafts (a draft
  opened beside the list), Opportunities, Calendar, Performance, Crew,
  Playbook; each account and each watch. On a phone the views are in
  the bar's menu.
- **For agents** (`cli.ts`, `skills/x`, `AGENTS.md`, `directive.tsx`):
  `swarm x …`; `::x{draft="…"}` and `::x{post="…"}` cards. A Playbook
  change from an agent asks the user in its thread (`ui.ask`) unless
  the Playbook allows it.
- **Times** (`zone.ts`, `clock.ts`, `fmt.ts`): said and read in the
  user's zone, never the computer's (often a server on UTC): the one
  picked in the Playbook, else their window's (`Prefs.timeZone`), on
  Swarm's 12- or 24-hour clock. Never Date's local getters.
- **What's kept** (`db.ts`): accounts and a follower count a day, posts,
  opportunities, watches, drafts and their pictures (base64, pictures
  5 MB, videos 32 MB), sweeps, the threads it started; the Playbook in
  storage. Dismissed and answered opportunities, others' posts and
  closed drafts go after a month.

Tests run against `fake.ts`, Grok's answers set as the hidden
`grokAnswers` setting, never the user's plan.
