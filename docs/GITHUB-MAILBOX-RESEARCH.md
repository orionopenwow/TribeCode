# GitHub as the tribe's mailbox: research and design

Goal: when no computer that runs the tribe is on, friends keep chatting and adding tasks through a private GitHub copy,
and the tribe's computer catches up from it when it is back. Plus one-tap Publish of the tribe's website to GitHub Pages.
Opt-in, off by default: "Keep the tribe going on GitHub when everyone's offline".

## What GitHub allows from a browser

- **CORS.** `api.github.com` answers cross-origin requests from any origin, including ones with an `Authorization`
  header, and exposes `ETag`, `Link` and the `X-RateLimit-*` headers. A page can read and write a repository directly
  with no server in between. The OAuth device flow endpoints on `github.com` do **not** allow CORS, so a browser alone
  cannot run "Sign in with GitHub"; the friend's device uses a token.
- **Tokens.** A fine-grained personal access token can be limited to one repository with only *Contents: read and
  write* (plus *Pages: write* for Publish). Two limits matter:
  - a fine-grained token only reaches repositories owned by its *resource owner* (the person, or an organization they
    belong to). GitHub's docs list "contribute to repositories where the user is an outside or repository collaborator"
    as not supported. So a friend can use a one-repo token only when the backup lives in their own account or in a
    shared GitHub organization (free organizations work). For a repo in Camp's personal account, a friend needs a
    classic token with the `repo` scope, which reaches all their repositories. We say this plainly.
  - an organization can require an admin to approve fine-grained tokens; until then the token is `pending`.
- **Contents API vs Git data API.** The contents API (`PUT /repos/{o}/{r}/contents/{path}`) writes one file per commit
  and needs the file's current `sha`; there is no append, so the whole file is re-sent. The Git data API
  (`POST git/trees` with `base_tree` and inline `content`, `POST git/commits`, `PATCH git/refs/heads/{branch}`) writes
  many files in one commit, can start a branch with no parents (an orphan line that never touches the code), and
  `PATCH` without `force` refuses a non-fast-forward update (HTTP 422), which is our compare-and-swap. We use the Git
  data API for every write: 3 writes per batch, however many files.
- **Cheap polling.** `GET git/ref/heads/tribe-data` with `If-None-Match` returns `304 Not Modified` when nothing changed;
  an authorized 304 does not count against the primary rate limit. Only when the line moved do we read the tree
  (`GET git/trees/{sha}?recursive=1`, one call listing every file's blob sha) and fetch just the blobs whose sha changed
  (`GET git/blobs/{sha}`; blobs never change, so they are cached forever on the device).
- **Rate limits.** 5,000 requests an hour per user with a token (60 per IP without). Secondary limits: at most 100
  concurrent requests, 900 points a minute (GET 1, writes 5), and **80 content-generating requests a minute and 500 an
  hour**. A commit costs 3 content-generating requests, so writes are batched: the tribe's computer at most every
  ~30 s, a friend's device a few seconds after their last message. One friend chatting all evening stays far below 500
  an hour; polling every 30-60 s is mostly free 304s.
- **Sizes.** Repositories should stay under 1 GB (5 GB strongly recommended max); files over 50 MB warn and over 100 MB
  are refused; the contents API reads only up to 1 MB as JSON (blobs up to 100 MB). Our files are small text: the tribe's
  computer keeps a rolling window (the last 300 messages per channel); each person's own file only grows while the
  tribe's computer is off, and is trimmed to 30 days.

## GitHub Pages through the API

- `POST /repos/{o}/{r}/pages` with `{ "source": { "branch": "gh-pages", "path": "/" } }` turns Pages on from a branch
  (409 when it is already on; `PUT` changes the source). `GET /repos/{o}/{r}/pages` gives `html_url`. The alternative,
  a GitHub Actions workflow, needs the `workflow` permission and a build; a plain branch is enough for static files.
- **Honest limit:** with GitHub Free, Pages works only for **public** repositories. A private backup needs GitHub Pro,
  Team or Enterprise for Pages. And a Pages site is public on the internet even when the repository is private (only
  Enterprise Cloud has private Pages). Publish says so when GitHub refuses.
- Sites up to 1 GB, a soft 100 GB a month of traffic, and a soft 10 builds an hour. Not for commercial shops or SaaS.

## GitHub's terms

GitHub's Acceptable Use Policies forbid using repositories mainly as file hosting or a CDN, excessive bandwidth, and
automated bulk activity that burdens the service. A small private repository holding a group's own chat and task
history, written a few times a minute at most, is ordinary collaboration data (much like issues or discussions).
We keep it modest on purpose: one orphan line, small text files, batching, ETag polling, no media, and the feature is
opt-in. GitHub (the company) can read private repositories under its terms; the app says so in one line.

## Prior art

- **git-bug**: issues stored as git objects, offline-first, each edit an operation merged by time; bridges to GitHub.
- **Fossil**: one file holds code, wiki, tickets, forum and chat; sync is a union of artifacts.
- **git-appraise**: code review data in git notes, merged by appending.
- **Secure Scuttlebutt / Hypercore**: one append-only log per author; readers union the logs. Nobody writes another
  person's log, so there are no write conflicts.
- **Automerge / Yjs**: CRDTs whose changes can be stored as files and merged in any order. Their binary change logs
  would work over git too, but TribeCode has no npm dependencies and already has `merge3` for designs.
- **giscus / utterances**: comments kept in GitHub Discussions/Issues, written from the browser with the reader's own
  GitHub sign-in.

The common lesson: per-author append-only logs plus a union by id need no locks and no server to merge.

## The design

- **One orphan line, `tribe-data`**, in the project's Backup on GitHub repository. It never shares history with the code.
  Layout, all under the project's id:
  - `<pid>/chat/general/_tribe.jsonl`: the tribe's computer's rolling window of the project's channel (last 300).
  - `<pid>/chat/general/<personId>.jsonl`: what that person wrote through GitHub (append-only events).
  - `<pid>/tasks/_tribe.json`: the tribe's computer's snapshot of the task list.
  - `<pid>/tasks/<personId>.jsonl`: that person's task events (`task.add`, `task.set`).
  - `<pid>/tribe.json`: names for ids, the time of the last mirror.
- **Each writer writes only its own files**, so two writers never touch the same file. Readers read every file, union
  the events, drop duplicates by event id (and by person + client id), and sort by time.
- **Never written**: DMs, created channels with their own members, #agents, sealed (`enc`) messages, media, sign-ins,
  keys, invites, and anything `copies.js` marks private. Only the project's main channel and its tasks.
- **The tribe's computer** (switch on, backup connected, owner signed in to GitHub): mirrors every ~30 s when something
  changed; on start, every tick and when a friend reconnects, reads friends' files and folds in events it has not seen
  through the normal code paths: the author must be a member who can see the project, not a spectator, AI helper or
  muted person, and the file's person must be the event's author. Rejected events are counted and never retried.
- **A friend's device**: when the tribe can't be reached and the friend has connected their own GitHub on this device
  (a token kept only on the device, never sent to the tribe's computer, never logged), it polls every 45 s with ETags,
  shows new messages and tasks, and writes to its own files. Status: "Through GitHub · updates every minute". Without a
  token: read-only from the device's copy, as before; the outbox keeps working.
- **Publish**: the website (or app) files go to a `gh-pages` line in the same repository and Pages is turned on from it.

## Honest limits

- Updates about every minute, not live. No calls, typing dots or presence through GitHub.
- GitHub stores these messages. The copy is private, but GitHub can read it.
- Each friend needs a GitHub account with write access to the backup, and a token. A one-repo token only works when the
  backup is in their own account or a shared organization.
- Anyone with write access to the repository could write a file in another person's name. We check that the file's
  person matches the event's author and that they are a member, but GitHub cannot stop a collaborator from editing any
  file. Signing events with each device's key (the DM keys) would close this; not built.
- Docs and designs are not written through GitHub yet: friends read the latest design files (Get the latest from GitHub)
  and their edits wait on the device until the tribe is back.
- Pages from a private repository needs a paid GitHub plan, and the published site is public.
