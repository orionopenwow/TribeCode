# Chat sensing: how others suggest actions without being noisy

One page of research (November 2026) behind chat suggestion chips (`app/ui/chatsense.js`, docs/CHAT-SENSING.md).

## What the others do

| Product | How it surfaces an action | What keeps it quiet |
|---|---|---|
| **Slack** | Mostly *pull*: message shortcuts (More actions › Remind me, Create a workflow, app actions). Slackbot reminders start from "/remind" or the message menu. Slack AI recaps and summaries are asked for. | Nothing appears on a message unless you open its menu. Suggestions live in the AI panel, not in the timeline. |
| **Discord** | Pull only: Apps on a message's menu, slash commands, bots that reply when called. AutoMod acts, but only on rules a mod wrote. | No proactive chips at all. A loud bot that answers everything is the classic complaint. |
| **Microsoft Teams / Loop** | Copilot is invoked (added to a chat, asked a question); it then offers follow-up prompts. Loop task lists sync to To Do and Planner. Meeting recaps list "suggested tasks" with owners. | AI suggestions are private to the person who asked. Tasks carry an owner and a due date in work settings. |
| **Linear in Slack** | More actions › Create issue on any message, or @Linear in natural language; the agent infers the fields; the new issue keeps a synced thread under the message. | Only Linear users get the action. It is one deliberate tap, and the result links back to the message. |
| **GitHub** | "Reference in new issue" on any comment's ••• menu: the issue opens prefilled with the quote and a link back. | Pull, and the prefill is shown before anything is made. |
| **Gmail Smart Reply / chips** | Up to three short replies under a message, *only* when a separate triggering model is confident a short reply fits (the 2016 paper started at about 10% of mobile replies). Date text becomes a tappable link to add an event. | A trigger decides *whether* to show before *what* to show. Three at most, kept different from each other. Nothing sends until tapped. |
| **Google conversation design (chips)** | Verb + noun, at most 25 characters, relevant to the last turn, clear about where they lead. | Do not repeat options already on screen. Offer a way to decline. |
| **Notion AI** | Ask AI on a selection, the space bar on an empty line, or a slash command. | It never edits on its own. The result is a preview with Replace / Insert below / Discard. |

## Rules we took from them

1. **Trigger first, then pick.** Most messages get nothing. A message shows chips only when a clear pattern hits (Gmail's trigger model). Unclear messages get no chips. When the tribe's AI is on and allowed, it can check a few unclear ones a minute.
2. **Three at most, one row, verb first.** Chips read like "Report a bug" or "Add to calendar", short and different from each other. Friends see at most two.
3. **Place chips under the message they came from.** Never in a banner, a toast or a notification. A row fades after about 60 seconds if nobody touches it, because the moment has passed.
4. **Show chips only to people who can act.** Like Linear's "only Linear users", every chip checks the reader's role first. AI helpers never get chips. Readers whose role cannot make tasks get the one safe chip, which asks a lead.
5. **Nothing happens until a tap, and the result links back.** Each chip makes one thing (a task, a bug, an event, a request) with the message quoted and linked, as GitHub and Linear do. Someone else's AI is never spent without that person's one-tap OK, as with Teams Copilot's private-by-default answers.
6. **Learn from no as much as from yes.** "Not like this" turns that chip type off for that person and counts as a no for the tribe (the suggestion engine's learning). Ignored rows count too: a type that keeps getting ignored goes quiet for a week.
7. **Stay calm per channel.** At most one row per message. A channel gets at most one new row every 20 seconds and six every 10 minutes. Anyone can turn chat suggestions off for themselves.
8. **Privacy as a feature.** A DM's chips show only to its two people. DM and private text is never sent to an AI to refine. Nothing ever surfaces from someone else's private messages.
9. **Fit the group.** In work groups a task needs an owner and a due date (Teams/Planner). In a class the teacher confirms. In an open project every change waits for an OK. Friends get fewer chips and casual words.

## What we decided

Deterministic patterns first (no AI needed), in `app/ui/chatsense-core.js`, shared by the browser, the host and the unit test. One quiet row under the message, tuned by role and group type, with a ••• menu holding "Not like this" and "Turn off". The host checks every action again (`server/chatsense.js`). Details are in docs/CHAT-SENSING.md.

Sources: Linear's Slack docs (linear.app/docs/slack); Google conversation design, chips (developers.google.com/assistant/conversation-design/chips); Kannan et al., "Smart Reply: Automated Response Suggestion for Email" (KDD 2016); Microsoft support pages on Copilot in Loop and Teams chats; Slack's help pages on Slack AI and workflows.
