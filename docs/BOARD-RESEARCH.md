# Board: how small groups capture and sort without process

Short research for TribeCode's Board (one place for Requests, Ideas, Prompts, Plan, Bugs and Decisions). November 2026.

## What the tools do

| Tool | Capture | Sort | What keeps it light |
| --- | --- | --- | --- |
| Linear (Triage) | Anything from Slack, email or a form lands in one Triage inbox | One person accepts, merges, declines or snoozes each item | Nothing is "on the board" until someone says yes; few statuses |
| GitHub Projects | Issues and draft items, added from anywhere | One table, saved views filtered by a field (Status, Type) | One list of items; columns are just a view of a field |
| Notion databases | A row per item; a page per row | Filters and tabs over one database ("Ideas", "Bugs", "Decisions") | One store, many views; a template per kind |
| Trello | A card in a list | Columns are the sorting | Very visual, but wide boards scroll sideways on a phone |
| Discord forum channels | A post with tags | Tag chips at the top filter the list | A single vertical list; tags instead of columns; works well on phones |
| Slack (Save for later, Lists) | Save a message in one tap; Lists hold rows with a link back | Saved items: In progress / Archived / Completed | Capture is one tap from the message; the link back keeps context |
| FigJam | Stickies, then "Sort stickies" by colour or author | Clusters on a canvas | Fast for a session; poor as a long-lived record |
| Basecamp (Hill Charts) | A to-do list per piece of work | A dot on a hill: figuring it out, then making it happen | One honest picture of progress, no numbers to maintain |

Sources: [Linear Triage](https://linear.app/docs/triage), [GitHub Projects views](https://docs.github.com/en/issues/planning-and-tracking-with-projects/customizing-views-in-your-project), [Notion database views](https://www.notion.so/help/views-filters-and-sorts), [Discord forum channels](https://support.discord.com/hc/en-us/articles/6208479917079), [Slack saved items](https://slack.com/help/articles/360042650274), [Basecamp Hill Charts](https://basecamp.com/hill-charts).

## Patterns worth keeping

1. **Capture is one tap from the conversation, with a link back.** Slack's Save and Linear's Slack intake keep the source. → "Save to board" sits under the message and in its ••• menu, and every item keeps a link to its message.
2. **Guess the kind, let a person fix it in one tap.** Linear's triage asks one question per item. → We guess the lane from the words ("let's go with" is a Decision, "what if" is an Idea) and show the other lanes as chips under the guess.
3. **One store, many filtered views.** GitHub Projects and Notion show the same items as tabs. → Each lane reads the store that already exists (bugs, suggestions, decisions, requests). Only Prompts and Plan updates get a small store of their own.
4. **Chips over columns on phones.** Discord's forum tags filter one vertical list. Trello's columns scroll sideways. → On a phone the Board is a single list with lane chips and counts at the top. On a desktop the same chips sit over the same list.
5. **A gate only where it matters.** Linear lets anyone file but one person accepts. → Anyone saves to the Board. Only a lead accepts a Plan update into the vision or edits the principles.
6. **One honest picture of the group.** Basecamp's Hill Chart and a short principles card answer "are we still on track?". → A short "Our principles" card tops the Board. Anyone can flag an item with "Doesn't fit our principles?", and a lead resolves the flag.

## The model we pick

One list with lane filter chips, not columns. Phones get the same layout, so there is one way to do it. Lanes: **Tasks · Requests · Ideas · Prompts · Plan · Bugs · Decisions**, plus **All** for the whole picture. The Task Board workspace becomes the Board, in the same place in the sidebar. Tasks stays the default lane, so nothing people know moves. Each row is calm: the title, who, when and one action for its lane (Approve, Use, Accept, Fix). It works with no AI: guesses are word rules, and AI helpers may add items only within their owner's switches.
