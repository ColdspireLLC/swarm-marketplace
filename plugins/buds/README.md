# Buds

Buds adds animated teammates to Swarm. It uses Swarm’s native sidebar, pages, fields, thread panel and companion popover. Swarm animates vector layers and textured bodies directly in the window. Buds uses no webview.

## Get started

In Swarm 0.10.0 or later, install Buds from the marketplace or a signed ZIP. For development, run `swarm plugin link .` from this folder. Review permissions, then enable Buds. Local storage holds profiles and assignments. API read access enables project lookup and live thread activity. Grant thread creation to launch requests, reviews and check-ins. The threads API grant enables stopping work and sending follow-ups. Mentions, skills, tools, instructions and Slack access are optional.

Buds 0.12 uses Swarm UI format 38 for pointer tracking, larger sidebar portraits, request details, preview images and offscreen animation suspension. Format 40 adds the sidebar search button, pinned workspace actions, desktop dialog corners and synchronized motion. The format 38 and 39 animation fallback uses independent keyframes. Earlier builds keep the search field and standard navigation. Builds before format 38 use vector artwork.

Start with **Create a Bud** or choose a single starter template. Edit its name, role and instructions, customize its look and choose **Save changes**. A new workspace starts empty. An upgrade preserves saved teams and keeps previously implicit profiles referenced by assignments, work, routines, shared notes or edit preferences.

Opening **Buds** in the rail switches Swarm’s sidebar to recent requests, teammates and workspace tools. Choose **Threads** to return to the ordinary project list. The native thread panel and sidebar popover replace the standalone browser companion in 0.10. Existing profile IDs and saved looks use the same storage.

On Swarm UI format 40 or later, open the **Buds** menu to manage the team or its backups. Use the magnifying glass or Ctrl+F (⌘F on Mac) to search. Escape restores the full list. Activity, Tools and access, Team memory and Routines stay at the bottom as you scroll. Earlier versions show the search field, a **Manage team** button and a **Workspace** section.

## Give the team a request

1. Open **Buds → New request** and select a project. Pick up to four Buds, click an animated character, or type an exact @name. Names you type appear in the recipient row as you write. A mention replaces the default lead and keeps anyone you selected explicitly. Remove the @name from the request to remove that mention. Review the final recipients before launching. A mention in Swarm’s regular composer adds that Bud’s name, role and working instructions as context without assigning the thread or launching another agent.
2. Write a task or try a starter. The **@** menu adds teammates. In Git projects the branch menu lets you select a shared checkout or separate worktrees. Automatic uses separate worktrees for groups. When suggestions are open, Enter or Tab completes the first @mention. Otherwise Enter or the up arrow opens **Review request**. Shift+Enter adds a line break. In review you can check your selection, edit each teammate’s focus and choose separate Git worktrees. Sharing a checkout can cause conflicting edits. Each launch starts a separate Swarm thread and may incur provider charges. Group requests use approval mode Ask.
3. To delegate planning, select a single Bud and select **Ask … to divide the work**, then **Create plan** for a request of up to 4,000 characters. The planning thread receives the team names and roles. If the model returns a valid plan, the conversation shows each proposed teammate and task. Choose **Review assignments** to edit the tasks. Use the arrow beside a name to reassign or remove a task, or choose **Add assignment**. Launching the whole plan marks its reply reviewed. For a free-form reply, use the regular team picker.
4. Choose a recent request in the sidebar, or use **Activity** to filter recent work. **Team details** shows individual work threads. Open a thread for full history and approval requests. **Stop all** stops the request’s active threads. If a launch partially succeeds, check the threads before retrying.
5. **Review draft** opens the document with related work and verification replies. **Edit draft** lets you revise a temporary copy. **Copy draft** puts the text on your clipboard. **Save Markdown** exports the current draft as a file. Copying stays local. Optional Slack delivery requires a separate confirmation. **Request changes** sends your draft and instructions back to the same Bud after you confirm. **Combine replies** asks a Bud you select to summarize excerpts of completed replies in a new thread. This sends the excerpts to its provider. Check the original threads for full replies.

### Activity and review

Activity groups up to 64 recent work threads by request. **Needs you** comes first. **Respond** or **Review in thread** opens the question or permission request in Swarm. Use the arrow beside a group to inspect each thread. Search matches teammates, projects, assignments and status as well as request titles.

**Ready for review** collects planning replies and completed team recaps. Open a request and choose **Conversation options → Mark reviewed** to move it to Completed. **Reopen review** puts it back. New work clears the acknowledgment. Reviewing a request never approves a tool, posts a draft or changes the original threads.

### Attach pictures

Use the paperclip in a request or follow-up. Paste a picture into the picker or choose Image from its slash menu, then select **Done**. You can attach up to three PNG, JPEG, GIF or WebP images of up to 1 MB each. Planning requires a text-only request.

Each selected Bud’s provider receives the pictures with the request. With automatic verification, only the specialists receive the pictures. The verifier and lead get text excerpts. For follow-ups, check the recipient control before sending. An @mention in a follow-up adds a name to the message. Use the recipient menu to change who receives it. The original Swarm threads retain attachments. Buds keeps no extra copy in its saved history.

## Verification and recap

For a team of three or four, **Verify and combine automatically** lets you choose a verifier and a different lead before starting. With the standard team, try **Prepare release notes**. The option starts checked when both roles are recognized. Uncheck it to run everyone independently.

One or two specialists work first. The verifier gets the request and excerpts from their completed replies. The lead then gets the request and excerpts including the verification findings. Each step uses the selected Bud’s provider and can incur charges. Only specialists use separate worktrees. Verification and recap threads start on the project checkout. They receive text, without merging any files. Check the original worktrees before applying changes.

Up to eight requests can be coordinated at once. The plugin keeps the request and remaining assignments locally while they run. It can pick up waiting work after reload. **Stop** cancels remaining handoffs and **Stop all** also stops active threads in that request. Team changes, extra turns, missing threads or interrupted launches can pause the sequence. Inspect the original threads and finish manually if this happens.

## Draft delivery

In **Tools and access**, expand **Agent providers**, **Slack** or **Team notifications** to review settings. Select a teammate to edit their profile. To enable Slack, allow network access to `slack.com` in Swarm and set the secret **Slack bot token** and **Slack channel ID** in Buds settings. The bot needs access to that channel and the `chat:write` scope. Leave these fields empty to use copy and review only.

Choose **Check bot token** to call [Slack’s authentication check](https://docs.slack.dev/reference/methods/auth.test/). It checks the configured bot identity without sending a draft. A successful check leaves channel membership and posting access unverified. The button appears when a token is configured. No Slack check runs automatically.

Once checks have finished, **Approve and post** opens a separate Swarm confirmation with the channel ID and exact text. Only confirming there sends the draft, up to 4,000 characters. The plugin stores up to 64 receipts with a thread ID, version, channel ID and status. If delivery is unconfirmed, check Slack before sending a new version. Buds blocks automatic retries. The shell command `connections` reports configuration and receipts without the token. It cannot send messages.

## Conversations

Select a Bud in the sidebar to edit its profile. **Appearance**, **Wardrobe** and **Motion** control how the character looks and moves. Choose **Team memory** for notes shared with specific Buds in a project. The conversation’s details show current notes for participating Buds. Older threads may have started with different notes.

The conversation brings recent messages together in time order. **Show activity** expands work threads and tool steps. It reads a limited page per thread with up to 6,000 characters per message. Open the original thread for older history, complete replies and approvals.

- **Reply** selects one recipient. Choose **Everyone** in the composer to send the same follow-up to every available participant. Each receives only your message in their own thread. The other conversations stay separate. A partial delivery names the recipients who already received it. Enter sends and Shift+Enter adds a line break. Up to eight unsent drafts are kept in the open conversation until it closes or reloads.
- **Hand off** starts a separate thread on the project checkout with your instructions and up to 4,000 characters from the last completed reply. The recipient uses its own provider, with approval mode Ask. The receiving conversation shows both teammates and a shortcut back to the original. Related requests link in both directions. A handoff shares text and does not transfer unmerged changes between worktrees.
- **Team details** shows activity, assigned focus and steps. Select a member to open its original thread. On narrow screens the team icon opens this panel. Changed files appear with the replies. Select a file to preview the current diff since that thread began. A shared checkout may include someone else’s work. Previews show up to 32,000 characters or 360 lines.
- **Combine replies** lets you request a summary once every participant has replied successfully. For a coordinated request, wait until the lead finishes the first recap. Choose a Bud to prepare it in a linked conversation.
- **Activity** opens recent work. Replies can show task lists, code, and a list of source links. Task checkmarks are local to the open conversation and do not edit the original reply.

## Customize a Bud

Choose **Manage team**, then select a character. **Appearance** offers 12 character outfits and 12 pets. Use the arrows to see each set. Selecting an outfit replaces the whole look, keeping the Bud’s name, instructions, motion preferences and saved looks. Undo and redo keep up to 16 edits for the open profile.

**Edit look** shows a visual grid for the shape or pet, eyes, glasses and accessories. Pick a color below the grid. **Wardrobe** has seasonal outfits, face and coat details, neckwear, fit controls, shuffle locks and eight saved looks per Bud. The gear opens **Profile**, **Behavior**, **Preferences** and **Motion**.

Preview all 16 expressions under **Motion**. Change speed, sounds, personality and celebration sparkles. Select an expression, click the character for the next pose or choose **Play full cycle**. Pause freezes the preview. The six personalities have different movement speeds and ranges. Idle teammates glance toward each other. In a thread, writing, reading, research, tests, completion and waiting have distinct activity cues. Turn on **Follow pointer** to have the eyes and face follow movement within the page. Tracking pauses while the character sleeps. Pointer coordinates stay in the window.

Choose **Save** in the studio. When you enter from a profile, **Apply look** returns to that draft and **Save changes** saves the whole profile. Each of the 24 possible members needs a unique name. **Reset changes** reloads the latest saved profile and discards its unsaved edits. **Play together** lets two characters play catch.

## Work in a thread

1. Set the role and instructions in **Profile**. Set tone, rules and notes in **Behavior**. The assigned agent receives this brief, including the notes. Keep secrets out of profiles.
2. Choose a partner and enable skills or tools under **Behavior**. Choose a provider and model in **Preferences** or leave them at their defaults. Save the profile.
3. Open the thread’s **Buds** panel. Assign a project default or pick a Bud for just this thread. Clearing the thread selection restores the project default. Renaming a Bud preserves its assignments.
4. To launch a new thread with that provider and model, enter a task and choose **Start thread**. Existing threads keep their model. Swarm still governs permissions and approvals. Each Bud starts in **Ask before acting**. Choosing **Allow edits** for a Bud requires confirmation and applies to future interactive tasks across projects. Editing this setting has no effect on existing threads, reviews or scheduled work.

The planner and reviewer skills belong to Buds. The signal tool lets the agent show an activity cue. The consult tool can read the selected partner’s name, role and working instructions. It excludes the partner’s memory and does not launch a second agent. These switches only control Buds capabilities. Preferred apps and times are guidance in the brief. They do not connect accounts or grant access.

## Memory, review and scheduled work

- In **Manage team → Shared memory**, choose a project and the Buds that can use its notes. Up to 2,000 characters per project can be shared with selected Buds in new sessions. Clear the text and save to remove it. These notes stay outside of team backups. Restoring a team replaces profile identities and removes shared notes.
- Select text in a message and choose **Remember with Buds**. Review the passage before saving. The assigned profile has space for 1,000 characters of notes, editable under **Behavior**. Future sessions assigned to that Bud can receive the notes across projects.
- Choose **Review with …** on an assigned thread after a successful turn. On confirmation, the partner receives up to 4,000 characters of that reply for review in a new thread in the same project. It can use a separate model and incur provider charges. Open the review from Threads or follow **Original** back. No reply gets sent automatically to the first agent.
- Set a day and time in **Preferences** and save. Choose **Routines → New routine** or use the thread panel to enter a recurring task. Confirm to start one recurring task per Bud. The schedule uses the Swarm host’s local clock while the plugin runs. Changing the time or days, removing the profile or restoring a backup cancels the schedule. Stop it at any time in **Routines**. A check-in is skipped if recent work shows the Bud busy in that project. Offline runs are not replayed. Swarm limits a plugin to eight unarchived threads that it started.
- **Activity** shows the 64 most recent assigned threads and step counts for plans the agent reports. Selecting an active character opens its thread. The 24 most recent threads have an activity card in the conversation. Choose **Buds** under **Appearance → Thread list** to see the characters beside their threads. Open the editor once to generate custom portraits.

## Companions and backups

The thread panel and sidebar companion respond to live status and recognized tool activity. For example, running a test can show a test board and an approval request shows a question mark. Command detection is approximate. The companion receives visual settings and simple cues, excluding task text, commands and profile notes.

Select the **Buds companion** in the sidebar footer to see the current Bud or open the **Buds** thread panel to change assignments. Click the character to open its native editor.

**Save backup** exports the saved profiles, including private notes and instructions. Keep the file private. In **Manage team → Backups**, paste the JSON from a trusted backup, then confirm replacement. Restoration creates fresh profile IDs, reconnects partners within the backup and clears existing thread and project assignments, automatic edit permissions and schedules. The installed plugin, standalone editor and Design preview have separate storage.

## Shell

Run these from a user terminal, substituting your own IDs. Agents can run `swarm buds current` for their own thread. Profile management and launching threads are user actions.

```sh
swarm buds templates
swarm buds list > team.json
swarm buds brief miso
swarm buds assign --project PROJECT_ID --name maple
swarm buds assign --thread THREAD_ID --name pip
swarm buds current --thread THREAD_ID
swarm buds assignments
swarm buds history
swarm buds history --requests
swarm buds reviewed --thread THREAD_ID
swarm buds reviewed --thread THREAD_ID --reopen
swarm buds shared --project PROJECT_ID --names maple,pip --text "Keep summaries short."
swarm buds shared --project PROJECT_ID
swarm buds shared --project PROJECT_ID --clear
swarm buds plan miso --project PROJECT_ID --task "Check release readiness"
swarm buds request --names pip --project PROJECT_ID --task "Check the layout" --image screenshot.png
swarm buds request --names maple,pip --project PROJECT_ID --worktrees --task "Check release readiness" --focus "Plan|Verify tests"
swarm buds request --names miso,fig,lulu,pip --lead miso --verifier pip --project PROJECT_ID --task "Draft and verify the release notes"
swarm buds connections
swarm buds connections --check-slack
swarm buds conversation --thread THREAD_ID
swarm buds conversation --thread THREAD_ID --file ui/search.ts
swarm buds message --thread THREAD_ID --names maple,pip --task "Summarize your checks"
swarm buds handoff fig --thread THREAD_ID --task "Check the references"
swarm buds recap --thread THREAD_ID
swarm buds recap --thread THREAD_ID --combine miso
swarm buds reply pip --thread THREAD_ID --task "Which tests still need attention?"
swarm buds stop --thread THREAD_ID --group
swarm buds remember maple --text "Use plain-language release notes."
swarm buds approval maple --mode ask
swarm buds review --thread THREAD_ID
# Choose days and time in Preferences first.
swarm buds routine maple --project PROJECT_ID --task "Summarize outstanding work"
swarm buds routines
swarm buds routine maple --clear
swarm buds assign --thread THREAD_ID --clear
swarm buds start maple --project PROJECT_ID --task "Summarize the open questions"
```

To edit profiles in place, keep the revision and IDs from `list`, then run `swarm buds save --team-stdin < team.json`. Swarm rejects stale revisions and invalid teams. Read the latest team before reapplying changes.

From this folder, run `swarm plugin types .`, `swarm plugin test . -v` and `swarm plugin check .`.

## Verification

The plugin tests use Swarm's isolated demo provider. They exercise project and thread assignments, persistent profiles, scheduling, recipient limits, memory scope, handoffs, group cancellation, approval checks and the specialist → verifier → recap workflow. The Slack tests check authorization, freshness and receipts using a stand-in transport. Verify a real model session and a separately confirmed post to a test channel before relying on those integrations in production.

The user commands `request` and `message` accept a separate `--image PATH` for each picture. The installed plugin uses Swarm’s configured providers. Starting a request can incur provider charges.

## Building the artwork

The 24 presets use the studio painter at its original sizes, 214 × 214 for gallery tiles and 620 × 620 for transparent animation layers. The studio headings use DejaVu Sans Bold, distributed with its license in `fonts/`. On format 40 a shared native clock drives the layers and their clip paths. Changing expression blends from the visible pose. Pausing holds the current frame, and selecting an expression while paused shows its still pose. Offscreen characters suspend their clocks. The asset lookup uses the geometry of each part so a change of glasses can reuse existing artwork for the body. A single worker shades custom silhouettes with the bundled WebAssembly module. Each silhouette shows a vector preview until its texture arrives. The plugin retains up to 48 custom PNGs within 4 MiB, and animates the layers without running WebAssembly each frame.

To regenerate the gallery and animated layers from an exported, trusted Buds customizer frame, run `node renderer/artwork.mjs path/to/customizer.html` in the plugin directory with Playwright Core and Chromium available. This is an offline art preparation step.

To rebuild the custom shading module from the Buds folder, use Rust with the `wasm32-wasip1` target and Node 24. The generator runs only during development.

```sh
cargo test --manifest-path renderer/Cargo.toml --locked --target-dir "$TMPDIR/buds-wasm"
cargo build --manifest-path renderer/Cargo.toml --locked --release --target wasm32-wasip1 --target-dir "$TMPDIR/buds-wasm"
cp "$TMPDIR/buds-wasm/wasm32-wasip1/release/buds_material.wasm" material.wasm
node renderer/defaults.mjs
```
