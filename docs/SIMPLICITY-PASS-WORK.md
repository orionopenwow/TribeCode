# Simplicity pass: work screens (2026-11-30)

Scope: the shell (sidebar, top bar, right panel, phone rack), the project Dashboard and Home, the Board (lanes, tasks,
bugs, proposals, requests), Files and Files › Code, Design Studio's entry, Agents & office, Settings, Flint's lines and
the tours, the GitHub card, History. Goal (Camp): calm, obvious and bare without losing a feature.

Before and after shots (1400x900 and 390x844) live in the wave scratchpad (`simple/work/before`, `simple/work/after`).

## How calm apps do it (short)

- **Claude app sidebar:** a few fixed rows (New, Search, a handful of sections), then lists. Rare things sit behind one
  "More" or in Settings. Labels are one or two words and never repeat the page title.
- **Linear:** the view tabs are the page header. Filters are one row of chips. Secondary views live in a "•••" menu or
  in the command palette, never as ten tabs. One primary button per header.
- **Discord:** one row per place. Invite is one action that opens one sheet with choices inside it. Dense lists use
  quiet rows, not outlined buttons.

## Audit: what was wrong, per screen

### Shell and sidebar
- "Code `local repo`": monospace text in the UI and the banned word "repo".
- "+ Add" was an outlined loose button between plain rows, indented 14px off the row grid.
- Two invite rows ("Invite friends", "Invite your agent") opened the same sheet on different choices.
- Ctrl K listed "Board" twice (the row and its first tab).

### Board
- Two navigation rows: tabs (Board · Bugs · Proposals · Milestones · Calendar · Code repository · Visuals) and lane
  chips (All · Tasks · Requests · Ideas · Prompts · Plan · Bugs · Decisions). "Bugs" appeared in both; "Proposals"
  overlapped "Ideas"; "Requests" was a tab and a lane.
- "Board" three times on one screen: the eyebrow, the active tab and the h1 with its icon.
- The lane chips wrapped to two rows on desktop; empty lanes showed "0".
- Under the add line: seven type chips, For me, Due, Lead assigns and Plan this week, all at once.
- Every other view had its own h1 with an emoji ("Bug inbox" 🐞, "Approval board" 📦, "Code repository" 🌿).
- Tab label "Code repository" (banned "repository" style wording).

### Requests view
- Four cards in a three-column grid squeezed Approvals to one word per line.

### Dashboard (project)
- Many cards of equal weight: preview sketch, Flint, Add files, Needs attention, the counts, Requests, Sharing with the
  link, Share it, Inspiration board, Recent changes / Up next, Shape it.
- The same change request showed twice: "Approve: Maya asks…" in Needs attention and again in the Requests card.
- Recent changes and Up next had coloured top edges (blue, teal) and the Inspiration board a pink edge and tint,
  competing with the one hero.
- The Sharing card had the invite link as a second hero (eyebrow, 15px mono link, big Copy).

### Files › Code (the code page)
- The go-live card was full of emoji (🚀 📤 🌿 👍 👎 🗳️ 👑 🙌 🤝 ⚡) and ship words ("Ship it", "Ask to ship", "Host").

### Agents & office
- "Add an AI helper" offered three times at once: the head button, the Next step card and the floor tag.

### Settings
- Eyebrows repeated the title ("Notifications / Notifications", "Accessibility / Accessibility", "Workspace /
  Workspace"); one said "Host and admins"; "Profile & look" › "Your profile" › "Profile".
- Section headings at 11.5px (reported by the UI lint).

### Flint, tours and intros
- "Task Board" in Flint's answers, the tour, the screen intro, the director tour, toasts and empty cards.
- Flint said "host", "hosting", "repository" in plain lines ("Only the host can…", "Host or join").

### Tests
- e2e_nav expected "Design" (the product says "Design Studio") and an old Files tab set (Website, Captures, Skills
  moved out in p14).
- e2e_ui_lint: 23 small-text hits and one 28px phone target. Most hits were uppercase eyebrows that used to be mono:
  the lint keyed the 11px label floor on a monospace font, which the UI no longer uses.

## What changed, and where things went

| Before | After | Where it is now |
| --- | --- | --- |
| Board tabs: 7–9 of them | **Board · Calendar · More** (the open view shows as a tab while open) | More (•••, right of the tabs) holds Bugs inbox, Proposals, Milestones, Code, Visuals, Roles, Requests, with the waiting count. Two taps. Ctrl K and deep links (`#/tasks/bugs`) unchanged. |
| Eyebrow + tab + h1 all "Board" | The tab row is the title; each view's h1 is hidden while tabbed | Counts and actions stay in the header row. |
| Lane chips wrapped, "0" counts | One row, empty lanes show their name only | Same chips, same selectors. |
| Type / For me / Due chips always shown | Shown while you type a task (desktop) | Click the add line. Phones keep the one scroller. |
| "Code repository" tab, "Code `local repo`" row | **Code** in both, sans | The branch is in the row's tooltip. |
| "+ Add" outlined | A quiet row on the same grid | Same place. |
| Invite friends + Invite your agent | **Invite** (one row, one sheet) | Your agent: the sheet's "An AI helper" choice, Agents & office (Add an AI helper), Flint ("invite my agent"). The old row stays hidden in the DOM for links that click it. |
| Needs attention repeated a request | The request shows once, in the Requests card with Approve | Needs attention says "All clear" when that was the only item. |
| Dashboard order | Preview (hero) + Flint → Needs attention → Requests → counts → Recent changes / Up next → Sharing → Share it, suggestions, Inspiration board, Shape it → More about | Nothing removed. |
| Coloured edges on Recent / Up next / Inspiration | Plain cards | The preview stays the one hero. |
| Sharing card link block | One quiet row: link · Copy · QR, note under it | Invite friends and More options unchanged. |
| Requests: three squeezed columns | One calm column (max 760px) | Same cards. |
| Go-live card emoji and ship words | Plain words: "Ready to go live", "Go live", "Ask to go live", "Owner / Majority / Everyone", "Yes · Maya" | Same buttons and selectors. |
| Office: Add an AI helper ×3 | The head button hides while the Next step card offers it | Invite a friend stays in the head. |
| Settings eyebrows | You · Helpers · This app · Your tribe · This device · TribeCode | Same tabs and ids. |
| "Task Board" everywhere | "Board" | Flint, flinttour, screenintro, director tour, toasts, empty cards. |
| Flint's "host" lines | "the tribe's computer", "the tribe's owner", "Start or join", "Stop sharing" | Same actions. |
| Proposals palette label "Proposals & board"; "Board" twice in Ctrl K | "Proposals"; the Board tab is "Tasks" in Ctrl K | Ctrl K finds every place once. |

## Left for later

- The Code page itself (repo.js: branches, integrations, autopilot) still uses developer words (branch, merge, push).
  It now sits under Board › More and the pinned Code row; a plain-words rewrite is a bigger job.
- The glance counts ("2 new messages", "3 open") partly repeat Flint's card and Up next.
- The presence line in the right panel still says "Task Board" (server side, outside this pass).
