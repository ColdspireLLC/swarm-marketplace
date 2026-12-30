---
name: flux
description: "Read, create, and update issues in the Flux tracker with `swarm flux`, including issue keys such as ABC-12, and report progress on the issue you're working on. Use it to track planned work, follow-ups, and plans instead of TODO or plan Markdown files."
---

# Flux

Flux is the team's issue tracker. Use the `swarm flux` command to read issues, keep
them current while you work, and file new ones. Add `--json` to any command
whose output another command or script will read. `swarm flux help` lists the commands.

## Work an issue

1. Read the issue before acting. The output includes the description,
   sub-issues, the latest comments, and a link:

   ```sh
   swarm flux show ABC-12
   ```

   In a thread that is attached to an issue (from its Flux panel, or after
   `swarm flux start`), you can drop the key: `swarm flux show`.

   Images in the issue read `[Image N]`: Flux shows them only to its
   members, so look at them with the Flux plugin's `issue_images` tool (`flux_issue_images`) rather than
   fetching a link. Videos read `[Video N]`: the same tool saves one to a
   file (`videos: [1]`), which you can take frames from with `ffmpeg` to
   look at.

2. Whenever you work on an issue, attach this thread to it, including one
   you file yourself for the work you're about to do. That shows the thread
   on the issue, and moves a Backlog or Todo issue to In Progress:

   ```sh
   swarm flux start ABC-12
   swarm flux create --project ABC --title "Retry pushes after a 409" --start   # file and attach in one go
   ```

   Attach only the issue you're working on now. Leave follow-ups for later
   unattached, and file the steps of one piece of work as sub-issues
   (`--parent ABC-12`), not as separate top-level issues.

3. Comment at real milestones, not on every step: a settled plan, a change
   ready to check, or a blocker. Comments are Markdown; `@username` notifies
   that person (`swarm flux members` lists usernames), and a project's key
   (`@ABC`) mentions that project without notifying anyone:

   ```sh
   swarm flux comment ABC-12 --body "Fixed the race in the sync loop; added a regression test. @ada can you check the retry timing?"
   ```

   For a comment over several lines, see [Longer text](#longer-text).

   To fix or take back a comment, rather than posting another: `swarm flux
   show` prints each comment's id (`comment 1a2b3c4d`), and

   ```sh
   swarm flux comment ABC-12 --edit 1a2b3c4d --body "…"
   swarm flux comment ABC-12 --delete 1a2b3c4d
   ```

   change or remove one of the account's comments. Leave the ones people
   wrote themselves alone unless asked.

4. When the work is ready for review, say so on the issue:

   ```sh
   swarm flux update ABC-12 --status review
   ```

   Use `--status complete` only when nothing is left to check and the work
   has reached its users: merged isn't released when the project ships
   builds or deploys, so check it's in one first. A merge moves the issue
   to `review`, never to `complete`. If you can't finish, leave a comment
   that explains what's blocking and keep the status.

## Pictures and videos

To put a screenshot or a recording in a comment or a description, write
it as a Markdown image whose address is the file's path: `swarm flux`
uploads the file to Flux and shows it there, a video as a player. The
same line shows it in your reply in Swarm.

```sh
swarm flux comment ABC-12 --body "Fixed: the sheet no longer covers the button.

![The sign-in sheet, fixed](/path/to/sign-in.png)

![The whole flow](recordings/sign-in.mp4)"
```

- A path is absolute, from the home folder (`~/…`), or from the folder
  you run the command in: any file you can read, on the machine you run
  on. Put one with spaces in angle brackets: `![name](<my shot.png>)`.
- PNG, JPEG, GIF or WebP up to 25 MB; MP4, MOV or WebM up to 1 GB. Trim or
  scale down what's larger.
- Describe it in the brackets: that's the picture's alternative text, and
  the video's name.
- Show what the words can't: the screen after a UI change, the steps of a
  bug as a recording. Don't attach a picture of text you could quote.

## Longer text

`--body` and `--description` take Markdown over several lines. Pass it with a
quoted heredoc, which keeps backticks, quotes, and `$` as written:

```sh
swarm flux comment ABC-12 --body "$(cat <<'EOF'
Fixed the race in the sync loop.

- Added a regression test
- `retry()` now backs off
EOF
)"
```

Or from a file: `--body "$(cat notes.md)"`.

To follow what people say in the workspace, from a script or a loop:
`swarm flux comments --json` gives a cursor for now, and `swarm flux
comments --since CURSOR --json` the comments that came after it (each with
its issue, author, Markdown and agent), oldest first, 50 at most, and the
cursor to pass next. `swarm flux changes [--project KEY] --since CURSOR
--json` is the same for the issues created and those whose labels changed
(each with its key, title, labels, who made it where Flux says, and the
labels given and taken off).

## Find and file issues

```sh
swarm flux list                       # open issues in the project linked to this Swarm project
swarm flux list --assignee me --all   # everything assigned to you, closed included
swarm flux list --project ABC --status progress,review
swarm flux list -q "sync"             # search keys and titles
swarm flux create --project ABC --title "Retry pushes after a 409" \
  --description "Steps to reproduce…" --priority high --label Bug
swarm flux create --parent ABC-12 --title "Write the migration"   # sub-issue
```

Statuses: `backlog`, `todo`, `progress`, `review`, `complete`, `canceled`
(`in_progress`, `in_review`, and `done` also work). Priorities: `urgent`,
`high`, `medium`, `low`, `none`.

## Change an issue

```sh
swarm flux update ABC-12 --priority urgent --assign me --add-label Bug
swarm flux update ABC-12 --unassign ada --remove-label Bug --due 2026-11-01
swarm flux update ABC-12 --parent ABC-10     # or --parent none
swarm flux update ABC-12 --title "Clearer title"
swarm flux update ABC-12 --description "$(cat <<'EOF'
## Plan
- [x] Reproduce the race
- [ ] Fix the retry
EOF
)"
```

`--description` replaces the whole description with Markdown (read it with
`swarm flux show` first and keep what still holds). Keep an issue's plan there
and current as it changes, and use comments for progress and questions.

Labels have to exist before you can add them. If the one you want is missing,
check `swarm flux labels` for a close match (`Bug` rather than `Bugs`) before
making a new one, then create it on its own or as you add it:

```sh
swarm flux labels create Feature --color green   # color is optional
swarm flux update ABC-12 --add-label Feature --create-labels
swarm flux create --project ABC --title "…" --label Feature --create-labels
```

Colors: `gray`, `red`, `orange`, `yellow`, `green`, `cyan`, `blue`, `indigo`,
`purple`, `pink`. Without `--color`, a new label gets the color fewest labels
use, as in Flux.

## Several workspaces

Every Flux workspace connected in Swarm stays synced, whether or not it's
the one selected in Flux's page, and you can work in any of them.
`swarm flux status` lists them. An issue key (`SYN-4`) or a project key
(`--project SYN`) from another workspace is found there on its own; for the
rest (`list` with no project, `labels`, `members`, `projects`), pass
`--flux NAME` with the workspace's name or slug. Without it, commands use
the workspace of this thread's issue, else the one whose project is linked
to this Swarm project, else the selected one.

## Other commands

- `swarm flux projects`, `swarm flux labels`, `swarm flux members` list what you can
  refer to. `swarm flux labels create <name>` adds a label.
- `swarm flux open ABC-12` prints the issue's link in the Flux web app. Share it
  instead of pasting the whole issue.
- To show an issue in your reply, put `::flux{key="ABC-12"}` on its own line.
  Swarm shows it as a card with the issue's status and assignees.
- `swarm flux link ABC` links a Flux project to this thread's Swarm project,
  so `swarm flux list` and `swarm flux create` default to it there.
- `swarm flux detach ABC-12` detaches this thread from an issue.
- `swarm flux status` shows whether Swarm is connected to Flux. If commands
  fail saying Flux isn't set up, tell the user to set its URL and API token in
  Settings, Plugins, Flux, rather than retrying.
- While Flux can't be reached, reads answer from Swarm's last synced copy.
  A change that can wait is kept and sent when Flux is back. On the Flux
  page, "N waiting to send" opens them, and `swarm flux status` lists them.
  A change that needs Flux now (creating an issue, which Flux numbers) fails until it's back.
