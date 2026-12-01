# Board and sidebar pass (feat/boardnav)

Camp, on the Board (desktop, v0.51.0): "simplify and upgrade the board design" and "take a look at our left pane
options and see if they need name change or more accurate or whatever".

## 1. Why Camp still saw the old tab row

Camp's screenshot showed an eyebrow "BOARD", the tab row "Board · Bugs · Proposals · Milestones · Calendar · Code
repository · Vi…" and a big "Board" title over it. The source of v0.51.0 cannot draw that:

- The tab label "Code repository" and the "BOARD" eyebrow over the Board's tabs were removed by e0855217
  (Simplicity pass), which is in v0.51.0 and on `main`. No other file draws `#view-tabs` (checked every
  `role="tablist"` in `app/ui`). No width or breakpoint brings the old labels back: they no longer exist in the code.
- So the screens Camp saw were an older copy of the app's files than the version it reported: a server left
  running from an older checkout (a `TribeCode-Start-Test-Project.bat` clone that only clones on its first run, or a
  `npm run live` checkout on another branch), or an older tribe host whose screens a friend's link opens. The
  version label comes from the app, the screens come from whichever server the window talks to.
- How to check on Camp's computer: Settings › TribeCode › "This install" must show the same build for the app, the
  server and the screens. If not, "Repair install" (same section) restarts the server and clears the stored files.

The real fix in this pass does not depend on that row any more: the Board has no tab row at all. Its header's
••• lists every other view (two taps), and the sidebar's Board row always opens the Board itself (it used to reopen
the last view, so a remembered "Bugs" could look like a different screen).

## 2. How calm work lists do it (research)

- **Linear (Issues, Triage):** one header line (view name, a count, filter and display buttons, one "New issue");
  one filter/view row; the list grouped by status with the count in each group header; rows are one 36px line
  (id, title, labels, assignee avatar, date) with actions on hover and in a context menu. Display options (list or
  board, grouping, show sub-issues) live in one "Display" popover, not on the page.
- **Things 3:** the title is the page; no toolbar until you need it; a "+" opens a new to-do in place; the
  project's notes sit as one quiet line under the title and open in place.
- **Todoist:** the header is the project name plus a "View" menu (list or board, grouping, completed tasks) and a
  ••• menu; sections carry their counts; "Add task" is one line that grows its chips (date, priority, labels) only
  while you type.
- **GitHub Projects:** view tabs only for views the team made; table, board and roadmap live in the view's menu;
  the item count is in each group header; field filters sit in one bar.
- **Claude app sidebar:** New, Search, a few sections, then Recents; every label is a plain noun for what is
  behind it (Projects, Chats, Artifacts), and a section never shares a name with a page inside another section.

What we take: one header line with one primary action and one •••; display choices (List or Columns, stats) inside
the •••; one filter row; the list first, grouped, with counts in group headers; rows one line with the action on
hover; the add line's chips only while typing; notes (our principles) as one line that opens in place.

## 3. The Board now

Before: eyebrow, tab row, title + count + List | Board + New task, the principles card (4 bullets), lane chips, a
5-column counts strip, the add line, 8 chips + "Plan this week with Flint", then groups with outlined Assign buttons.

After (top to bottom):

1. **Header, one line:** Board · "3 tasks · 0 done · shared with your tribe" · "Lead assigns ▾" (How work is shared)
   · **New ▾** · **•••**. New makes a task (as before: suggested tasks open beside it on desktop, the quick sheet on
   phones); its ▾ adds a Task, Idea, Prompt, Bug, Decision or Plan update (opens that lane with its add line ready).
   ••• holds List | Columns, Plan this week with Flint, Show stats, then Calendar, Milestones, Proposals, Bug inbox,
   Code, Screenshots, Roles and Requests (with the waiting count on •••).
2. **Our principles · the first one · Show 4**: one quiet line; it opens in place, and leads edit once it is open.
3. **One lane row:** All · Tasks · Requests · Ideas · Prompts · Plan · Bugs · Decisions, a segmented row with a count
   only when it is above zero. On a narrow desktop column the last lanes fold into "More · n" instead of being cut
   off; phones scroll the chips.
4. **Add a task**: the kind, For me and Due chips show only while you type.
5. **The list by status** (Needs someone · In progress · Waiting for review · Up next · Done) with the counts in the
   group headers. Overdue is a red "2 late" on its group that filters. The counts strip is off (••• › Show stats).
6. **Rows:** one 40px line (check, title, kind and due, avatar, the ✦), one quiet next step (Assign, Start, Send for
   review, Approve) on hover or keyboard focus, ••• for the rest. No outlined pills. Phones: 48px rows, the step
   always shown, Send back and Decline in the row's ••• and the drawer.
7. **Phones:** the same order (header, principles line, lane chips, add line, list); suggested tasks sit under the
   list; every tap is 36px or more.

Shots: `scratchpad/wave/boardnav/before-desktop.png`, `before-phone.png`, `board-nav-desktop.png`, `board-nav-phone.png`.

## 4. The left pane: names

What a newcomer expects behind each name, and the decision.

| Where | Was | Now | Why |
|---|---|---|---|
| Project row | Dashboard | **Overview** | Two homes: the tribe-wide start page is "Home", the phone rack said "Home", the flame says "Your dashboard" and Agents had a "Dashboard" tab too. "Overview" says what it is: this project at a glance (what's new, who's here, next step). |
| Project row | Messages | Messages | Channels and DMs; clear. |
| Project row | Files | Files | Clear; the tribe-wide row is also "Files" (its page says "Your files"), which is right: same thing, wider. |
| Project row | Design Studio | Design Studio | Decided "everywhere" (3294f0ff); a place to make apps, sites, games and designs. |
| Project row | Board | Board | Tasks plus ideas, prompts, decisions; "Tasks" would be too narrow. The phone rack now says Board too (was "Tasks"). |
| Project row | Agents & office | **AI helpers** | The product's own word everywhere ("Add an AI helper", "Connect your AI"); "office" is a picture, not a thing you look for. The page still shows the office with people and helpers at their desks. Phone rack: "AI helpers" (was "Agents"). |
| Project row | Company / Set up company | same | Only for leads until there is a company; the words say what the tap does. |
| Project row | Code | Code | The pinned code row; plain (no "repo"). |
| Project row | + Add | **Add a widget** | "Add" alone did not say what it adds; the tooltip already said "Add a widget to this project's sidebar". |
| Project row | Preview, Invite | same | Clear. |
| Tribe row | Home | Home | The one start page. |
| Tribe row | Files / Design Studio / Code | same | Same names as inside a project, across every project. |
| Tribe row | Work | Work | Kept: on the tribe-wide sidebar there is no Board to confuse it with, and its page says "Find help, offer help, trade time" right under the title (work-v2). |
| Tribe row | All agents & offices | **All AI helpers** | Follows the project row. |
| Board ••• | Bugs | **Bug inbox** | The lane row also has "Bugs"; the view's own title is "Bug inbox". |
| Board ••• | Visuals & screenshots | **Screenshots** | What it shows: screenshots of the app over time, compared. |
| AI helpers tabs | Agents dashboard (tab Dashboard) | **AI helpers overview** (tab Overview) | No second "Dashboard". |
| AI helpers tabs | Ownership map | **Who owns what** | Plain question the page answers. |
| AI helpers tabs | Conflict radar | **Conflicts** | Drop the metaphor; the tab already said Conflicts. |
| AI helpers tabs | Your AI tools, TribeCode MCP, Hand-offs, Reviews, Daily plan, Secretary | same | "MCP" is the exact word people who connect Claude Code or Cursor look for; the rest already work. |
| Bell | Updates | Updates | Clear. |

Keys and routes are unchanged (`home`, `ws-agents`, `#/agents/conflicts`, `#/tasks/visuals`…), so links keep
working. Every new word has a row in `app/ui/i18n-more.js` for all seven languages.
