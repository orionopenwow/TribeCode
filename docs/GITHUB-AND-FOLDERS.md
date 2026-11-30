# GitHub sign-in, Desktop folders and Home Screen apps

Three things that make a project feel like yours, with no terminal and no token pasting.

## 1. Connect GitHub (once, optional)

GitHub is optional. What it does, in the words the app uses:

- a private backup of your projects,
- history with everyone's name on their changes,
- friends can get the latest even when your computer is off.

**Connect GitHub** (the Backup on GitHub card, Settings › GitHub, or Ctrl K) opens one sheet with those three
lines and the one way in that fits this computer:

1. **Use my GitHub login on this computer.** Shown first when the GitHub CLI (`gh`) is installed and signed in
   on the computer that runs the tribe. One click, no code.
2. **Connect GitHub.** Shown when TribeCode has a GitHub app client id (see below). It shows a short code, big
   and already copied, with **Open GitHub** (github.com/login/device) and a "Waiting for GitHub" line. You paste
   the code and tap Authorize; the sheet finishes on its own with `@you`.
3. **Paste a token instead.** The main button when there is no client id and no CLI login. **Make a token on
   GitHub** opens GitHub's new fine-grained token page with the name, Contents, Administration and Workflows
   (read and write) and a 366-day life already filled in (GitHub's documented template URL). You pick
   **All repositories**, tap **Generate token** and paste it. TribeCode checks it with GitHub before saving it.
   A classic token with the `repo` scope works too.

After that, everything goes to GitHub by itself: a new project's private copy on GitHub, the backup after every
save, the autopilot and the integrator (they use the owner's sign-in).

**Friends** see "What this means for you" on the Backup on GitHub card: they don't need a GitHub account, and
their saves still carry their name in the history (commits are signed as the member). **Connect your own
GitHub** is optional: their changes then go to GitHub from their own account instead of the owner's.

The token stays on the computer that runs the tribe (`.tribe/secrets/<you>.json`, readable only by that user).
It never goes to a browser, isn't in backups, and isn't logged. **Sign out** removes it from TribeCode. To revoke
it on GitHub as well: GitHub › Settings › Applications (or Personal access tokens).

### TribeCode's own client id (Camp, once)

The device flow needs a GitHub OAuth App client id. It is public, not a secret (no client secret is used).
TribeCode reads it from one place: **`config/github-client-id`** in the repo, the first line that isn't empty
or a `#` comment. `scripts/bundle-server.js` bakes the same file into the desktop app's server, so a release
built after the id is filled in has one-tap Connect GitHub for everyone. Leave it empty until the app exists.

To register it (about 2 minutes):

1. github.com › your picture › **Settings › Developer settings › OAuth Apps › New OAuth App**
   (https://github.com/settings/applications/new). GitHub documents URL pre-filling only for GitHub Apps,
   not OAuth Apps, so fill the form by hand.
2. Application name `TribeCode`, Homepage URL `https://orionopenwow.github.io/TribeCode/`, Authorization
   callback URL `http://localhost:4747` (the device flow doesn't use it, but GitHub asks for one).
3. **Register application**, then tick **Enable Device Flow** and **Update application**.
4. Copy the **Client ID** (`Ov23li…`) into `config/github-client-id` and commit.

Order of precedence: `TRIBE_GITHUB_CLIENT_ID` (environment), then a tribe's own id (Settings › GitHub ›
Advanced, stored in `.tribe/github.json`), then `config/github-client-id`, then `BUILTIN_CLIENT_ID` in
`server/github-auth.js` (left empty). Everyone in the tribe signs in with the same app, each with their own
GitHub account.

## 2. The project as a folder on your Desktop (host computer)

On the pinned repo (Docs), click **Folder**:

- **Export a copy.** Files go to `Desktop/TribeCode Projects/<Project name>/`, and the folder opens afterwards.
  - *Just the files*: everything in the project that git doesn't ignore, including new files that aren't
    committed yet. No `.git` folder. Ready to zip or hand over.
  - *With history*: a git clone. Its `origin` is the project's GitHub repo, so you can keep working there
    and push.
  - If the folder already exists, the next one is `<Project name> 2`, and so on. Nothing is overwritten.
- **Keep a copy on my Desktop.** A git clone that follows the project. After every push, merge or autopilot
  commit, it fast-forwards a few seconds later. If you edit files in the copy, it stops updating until you
  commit or undo them, so your work is never overwritten. Turning it off leaves the folder in place.
  Remotes: `tribe` is the project on this computer and `origin` is GitHub.

These options only work from the host computer itself. A friend's browser, or anything coming through the
public link, gets "only on the host computer".

## 3. The app on a Home Screen or the Desktop

Each project has a stable, private app address: `/app/<key>/`. It opens the live app full screen, with
the project's name, picture (or its initials on the project color) and theme color, and it reloads as the
tribe builds.

- **Phone:** Docs › pinned repo › **Home Screen** (or the preview's phone button). Tap **Open the app**, then
  Share › **Add to Home Screen** (iPhone) or ⋮ › **Add to Home screen** (Android). The app page shows the
  same tip until it's installed.
- **Desktop (host computer):** **Shortcut** › **Create desktop shortcut**. This writes `<Project name>.url`
  (Windows), `.webloc` (Mac) or `.desktop` (Linux) on the Desktop, with the project's icon. To put the app on
  your phone, scan the QR code in the same sheet.

The key isn't your sign-in. It only opens this one project's app preview, which runs sandboxed and can't
reach TribeCode's API. Each launch checks again that you're still in the project. **Turn it off** in the
same sheet makes old icons stop working, and the next link you make is a new one.

## For developers

- Server: `server/github-auth.js` (device flow, gh CLI, token check, `pushAuth()` for the autopilot),
  `server/export.js` (export, live copy, shortcut files), `server/applink.js` (`/app/<key>/`, manifest, icons).
- UI: `app/ui/github.js`, `app/ui/folders.js`, `app/ui/folders.css`.
- Tests: `app/test/e2e_github_tap.py` (explain, code, connected; no client id; a friend's view) and
  `app/test/e2e_export.py` mocks GitHub (device flow, REST and git smart HTTP) and checks that the
  push is authenticated with the signed-in token.
- Environment variables: `TRIBE_GITHUB_CLIENT_ID`, `TRIBE_GITHUB_CLIENT_FILE` (tests: another file in place of
  `config/github-client-id`), `TRIBE_GITHUB_API`, `TRIBE_GITHUB_WEB`, `TRIBE_DESKTOP_DIR`,
  `TRIBE_NO_REVEAL`, `TRIBE_MIRROR_POLL_MS`, `TRIBE_MIRROR_DEBOUNCE_MS`, `TRIBE_SHORTCUT_KIND`, `TRIBE_APPLINK_TTL_MS`.
