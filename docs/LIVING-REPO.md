# The living repo

Every project keeps its own history. Each save becomes a small version with the name of the person who made it, a project can say who may change the main version, and when Backup on GitHub is on the history goes to GitHub as well. All of it works offline with no GitHub account.

Code: `server/living.js`, with `server/versions.js` (History), `server/sync.js` (GitHub), `server/approvals.js` (the card), `app/ui/versions.js` (the History sheet), `app/ui/ghconnect.js` (the Backup on GitHub card) and `app/ui/notify.js` (the inbox card). Test: `app/test/e2e_living_repo.py`.

## 1. Every save is a version

These saves become versions:

- the code editor in Files › Code, including an AI helper's saves through `PUT /api/code/file`;
- the website designer and App Creator, when they write the design's files into the project folder (`site/`, `app-web/`).

Each version is a git commit in the project's own history:

- **Where.** The project's `.git` when its folder has one. A plain folder, or a project with no folder at all, gets a private history in `.tribe/history`, and the folder never becomes a git repo.
- **Message.** Plain words: "Maya edited index.html · 3 changes". A message the person typed is kept as it is.
- **Author.** The person's name and email, or `name@users.noreply.tribecode` when they have no email. An AI helper is written as "Claude (Maya's AI)".
- **Bursts.** Saves by the same person within 45 seconds (`TRIBE_LIVING_SQUASH_MS`) fold into one version. A version is folded only while it is still on this computer: once it has been backed up or given a name, it is never rewritten.
- **Trailers.** Each version carries `Tribe-By`, `Tribe-Changes` and `Tribe-What` lines at the end of its message. History uses them; people never need to read them.
- **TribeCode's own files.** Files such as `TRIBE_CONTEXT.md` are saved as "TribeCode edited …".
- **Outside edits.** Changes made in another editor to a project that has its own `.git` are left to that person's own git. Outside edits in a plain folder become versions, as before (`versions.js`).

Docs, sheets and notes keep their own versions in their editors. They are not files in the project folder, so they are not part of this history.

## 2. Who can change the main version

Each project has one rule, set in the Backup on GitHub card. Leads pick it; everyone else can see it.

| Rule | What happens |
| --- | --- |
| Everyone (the default) | Every save goes straight into the main version. |
| Leads and admins | Saves by the owner, admins and anyone the roles grid gives "Merge into main" go straight in. Everyone else's changes wait for an OK. AI helpers always wait. |
| Nobody without an OK | Every change waits for a lead's OK, even a lead's own. |

The rule covers the designs too (App Creator, the website designer, Motion Studio). Under "Leads and admins" or "Nobody", only leads change a design directly. Everyone else's change waits as a suggestion for a lead, shown as a card in Design Studio's side panel and in Requests (`server/changereq.js`, `docs/STUDIO-AI-RESEARCH.md`).

"Leads" are the tribe's host and admins, the project's own host or admin, and anyone the roles grid gives `repo.merge` (company and group styles change that grid, so they change who counts as a lead).

When a change has to wait:

- It is written to the person's own line, a git branch called `people/<name>`. An AI helper's line is called `people/<helper>-<owner>-ai`.
- Nothing is asked yet: the person's saves wait as "not sent" until they press **Ask to add** (§5). An AI helper has no button, so its changes ask straight away.
- The working files stay as the main version, so nobody else sees the change yet.
- The person who made the change sees their own version when they open the file, and their next save builds on it.
- One card per person, titled "Maya asks to add 3 changes to Game", goes through `approvals.js`. It lists who made the changes, the files in plain words and a small `+12 −3` summary. It shows up in the inbox, on the dashboard's Right now card and as a phone push.
- More saves from the same person, while the request is open, update the same card.

What each choice on the card does:

- **Approve.** The person's line is added to the main version, as a fast-forward or a merge commit ("Added Maya's changes (OK from Camp)"), and Maya stays the author of her versions. If Backup is on, the result is backed up straight away.
- **Clash.** If both sides changed the same lines, nothing changes. The card and History say it needs a person, and a lead picks one of three:
  - Keep the main version;
  - Use their version;
  - Keep both: each side's lines are kept, the main version's first, with no conflict markers.
- **Ask for changes.** The card closes with the lead's note, and the person gets a notification. Their line stays, and they press Ask to add again when it is ready.
- **Discard.** The line is moved to `refs/tribe/discarded/<name>-<time>`. Nothing is deleted, and it can be brought back with git.

Approving or denying from the inbox, a phone or a push notification does the same thing: Approve adds the changes, and Deny counts as Ask for changes.

## 3. History

There is one History sheet. To open it:

- the Backup on GitHub card's **History**;
- the home pill;
- the project's right-click menu;
- Ctrl K "Versions";
- **History** on a file in Files › Code, which shows only that file.

What the sheet shows and does:

- **The list.** Every version, with the author's avatar, the message, the time and how many files changed. A "Show" picker filters the list to one person.
- **Waiting changes.** The top of the sheet lists the changes waiting for an OK. Leads can open each one to see the diff and choose Approve, Ask for changes or Discard (or the clash choices).
- **A version.** Shows its files and diff, and offers:
  - **Restore this version**, which brings back how everything was then as a new version and never rewrites history;
  - **Restore this file**;
  - **Name it**;
  - **Compare** with another version;
  - **Download zip**.
- **Under "Leads and admins" or "Nobody".** Only leads can restore or save a version of the main copy. The buttons are hidden for everyone else, and the server refuses them too.

## 4. GitHub, both ways

When **Backup on GitHub** is on (`sync.js`, the card's switch):

- The main version goes to GitHub a moment after each save, and after each Approve.
- A person can also allow their waiting line to be backed up (`shareMine`); it is pushed as `people/<name>`.
- **Get the latest from GitHub** brings changes made on GitHub into the project on this computer (`POST /sync/pull`). A clash there uses the existing Keep mine / Take GitHub's choice.
- On a phone or a friend's device with no connection to the tribe's computer, the same button falls back to the read-only copy (`copies.js fromGitHub`).

What is never sent:

- **Secrets.** `.env` files, private keys, `.npmrc`, `secrets/` and `.tribe/`. They are never staged into a version, and the sync's own exclude list applies again on push.
- **Force-pushes.** None, ever. A line that was folded after it had already left this computer is simply not pushed again until it moves on.

The living repo and the sync share one queue per project, so a backup never runs in the middle of a save, an Approve or a clash being sorted out.

## 5. Requests: Add to main, Ask to add

Code: `server/living.js` (send), `server/requests.js` (the GitHub mirror and Ask to change), `app/ui/requests.js`. Research: `docs/REQUESTS-RESEARCH.md`. Test: `app/test/e2e_requests.py`.

- **One button.** Files › Code and the project dashboard show one bar when you have changes that are not in the main version yet. It has a count, a one-line note prefilled in plain words ("Changed style.css and about.html") and one primary button:
  - **Add to main** when the rule lets you straight in. Your own waiting line goes in, and for leads so do files an AI helper or another editor changed in the folder (TribeCode's own `TRIBE_CONTEXT.md` aside). Note: with Backup on GitHub set to automatic, a backup takes loose files with it as before.
  - **Ask to add** otherwise. It sends the one card to the leads. Your bar then says "Your 3 changes are waiting for Camp".
- **Requests.** One list: "Maya asks to add 3 changes to Game", with the avatar, the files, `+12 −3`, Open (the diff in History), and Approve / Ask for changes / Discard for leads. Everyone else sees the status. It sits at the top of the inbox and as a card on the project dashboard. The cards are the same `approvals.js` cards. `TribeRequests.mount(el, { project, bare })`, `list()` and `count()` let another view show the same list.
- **Ask Maya to change this.** From a file, a request or a person's profile. It makes a task for Maya with the file or request linked, waiting for her Accept. If Maya set her AI helper to "Work on its own on tasks I give it", the task goes to that helper, and Maya still accepts it.
- **GitHub.** With Backup on GitHub on (automatic), Ask to add also pushes `people/<name>` and opens a pull request with the same title, using the asker's own GitHub sign-in or else the owner's. Approve closes it with a note, Ask for changes comments, and Discard closes it. If it was merged or closed on GitHub, the next **Get the latest** catches up, as does opening Requests (checked every few minutes while they are on screen). If GitHub refuses, the request says so in one line and works on here.

## HTTP

| Method and path | Who | What |
| --- | --- | --- |
| `GET /api/projects/:id/living` | members | `{ rule, shareMine, can: { edit, main, decide }, waiting: [...], mine: { mode, unsent, files, suggestion, status, ... } }` |
| `PUT /api/projects/:id/living` `{ rule?, shareMine? }` | `rule`: leads; `shareMine`: yourself | change the rule, or allow your own waiting line to be backed up |
| `GET /api/projects/:id/living/waiting/:who` | members | files, `+`/`−` counts, versions and the diff against the main version |
| `POST /api/projects/:id/living/waiting/:who/approve` | leads | add the changes to the main version |
| `POST …/waiting/:who/changes` `{ note }` | leads | ask for changes |
| `POST …/waiting/:who/discard` | leads | put the line aside |
| `POST …/waiting/:who/resolve` `{ use: 'main' \| 'theirs' \| 'both' }` | leads | sort out a clash |
| `POST /api/projects/:id/living/send` `{ message }` | members | Add to main, or Ask to add (by the rule) |
| `POST /api/projects/:id/living/check` | members | catch up on requests merged or closed on GitHub |
| `POST /api/requests/change` `{ project, to, path?, request?, note? }` | people | Ask someone to change this: a task for them |
| `GET /api/requests/helpers` | members | who lets their AI helper take tasks on its own |
| `GET /api/projects/:id/versions?path=` | members | one file's history |

Each version in the list also carries `email`, `by` (the `Tribe-By` key) and `merge`.

## Not built yet

- Per-person drafts in the live designers: everyone edits the same design together, so the rule applies to code files, not to design saves.
- A per-file "Ask for changes" comment thread.
