# Keep the tribe going on GitHub when everyone's offline

Research and the reasons behind each choice: GITHUB-MAILBOX-RESEARCH.md. Code: `server/ghmailbox.js` (the tribe's
computer), `app/ui/ghmailbox.js` (a friend's device and the card), `app/ui/ghmailcore.js` (shared: layout, merge, a
small GitHub client).

## What people see

In the **Backup on GitHub** card (Agents & office › Get set up, Where it lives), once a backup is connected:

- **Keep the tribe going on GitHub when everyone's offline**, a switch, off by default. Only the owner or a project lead
  turns it on, and only when the owner is signed in to GitHub on the tribe's computer. Three lines under it:
  - Updates about every minute, not live.
  - GitHub stores these messages. The copy is private, but GitHub can read it.
  - Each friend needs a GitHub account to write.
- **Connect GitHub on this device** (friends, when it is on): the Connect GitHub sheet in device mode. The friend pastes a
  token for the backup. "Your token stays on this device. It never goes to the tribe's computer." It is kept in this
  browser's storage, sent only to GitHub, never logged. **Remove** forgets it.
- **Website on GitHub · Publish**: the website (or, without one, the app) goes to a `gh-pages` line of the same
  repository and GitHub Pages is turned on from it. The live address shows with **Copy**. With GitHub Free, Pages works
  only for a public repository; Publish says so when GitHub doesn't turn Pages on.

While the tribe's computer is off and this device has a token, the status line says **Through GitHub · updates every
minute** ("Camp's computer is off. Messages and tasks go through your tribe's GitHub copy"). Without a token it stays
**Offline · saved here**: read-only from the device's copy, and the outbox waits, as before.

## How it works

- One orphan line, `tribe-data`, in the backup repository. Layout and rules: the header of `app/ui/ghmailcore.js`.
  Each writer writes only its own files; readers union them by id and sort by time.
- The tribe's computer mirrors the project's channel (last 300 messages) and task list every ~30 s when something
  changed, and folds in friends' events on start, every tick and when a friend reconnects (`POST /api/ghmailbox/catchup`).
  Folded events go through `postChat` and `saveTask` with the original id, so nobody sees a message twice.
- Checks on fold-in: the author is a member who can see the project, not a spectator, AI helper or muted person; the file
  is the author's own; changing someone else's task needs "triage tasks". Refused events are counted
  (`GET /api/ghmailbox` `rejected`) and never retried.
- Never on GitHub: DMs, created channels, #agents, sealed messages, media, sign-ins, keys, invites, or text that looks like
  a token or private key.
- A friend's device polls every ~45 s (`If-None-Match`, so an unchanged line costs nothing), shows new messages and
  tasks as if live, and writes project chat from the outbox and tasks made offline to its own files a moment later.
  What reached GitHub leaves the outbox.

## Limits

Docs and designs are not written through GitHub yet (their edits wait on the device). A collaborator with write access
could edit any file in the repository; the name check stops casual forgery, signed events would stop all of it. A
one-repo (fine-grained) token only works when the backup is in the friend's own account or a shared organization;
otherwise GitHub needs a classic token with repo access.

## Tested

`app/test/ghmailbox_test.js` (layout, union and dedupe, private items, fold-in checks, status words) and
`app/test/e2e_ghmailbox.py` with a local fake of the GitHub API (`app/test/fakegithub.js`, pointed at with
`TRIBE_GITHUB_API` on the server and `window.TRIBE_GITHUB_API` in the page).
