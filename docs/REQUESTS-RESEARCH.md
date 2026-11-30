# Requests: how other tools make "propose, review, accept" feel simple

Short research for TribeCode's Requests (Add to main / Ask to add). November 2026.

## What the tools do

| Tool | Propose | Review | Accept | Notable wording |
| --- | --- | --- | --- | --- |
| Google Docs | Switch to Suggesting; edits show in colour, deletions crossed out | Each suggestion is a card in the margin | Accept / Reject per card, or Accept all | "Suggest edits", "Review suggested edits" |
| Notion | Suggested edits, same model as Docs | Margin cards with the author's avatar | Accept / Reject, Accept all | "Suggest", "Accept all" |
| Figma branching | "Request review" from the branch menu, with a short description | One review sheet: summary on the left, changes by page in the middle | Approve or Suggest changes for the whole branch; then Merge | Badges "Approved" / "Changes suggested" beside the branch name |
| GitHub Desktop | One primary button that changes with state: Commit → Push origin → Preview / Create pull request | Opens GitHub | On GitHub | The button label is the instruction |
| Linear | Issues move through a few named states; review is a status | The issue page | Status change | Few states, each a plain word |
| Replit | Live multiplayer: everyone edits one copy. Checkpoints are automatic | None for friends; Git pane for experts | n/a | "Checkpoint", "Restore" |
| Glitch | Remix makes your own copy; share it back by link | Look at the remix | Copy over by hand | "Remix" |

Sources: [Google Docs: Suggest edits](https://support.google.com/docs/answer/6033474), [Figma: Review branch changes](https://help.figma.com/hc/en-us/articles/5693123873687), [GitHub Desktop: Creating a pull request](https://docs.github.com/en/desktop/working-with-your-remote-repository-on-github-or-github-enterprise/creating-an-issue-or-pull-request-from-github-desktop), [Replit Git pane](https://docs.replit.com/references/version-control/git-interface).

## Patterns that make it feel simple

1. **One button whose label says what happens.** GitHub Desktop never shows "push" and "pull request" side by side. Its one button changes label. → We use one primary action: **Add to main** or **Ask to add**, chosen by the project's rule.
2. **A count on the button.** "Push origin ↑3" tells you something is waiting before you read anything else. → "Ask to add · 3" with the count of your unsent changes.
3. **A short note, prefilled.** Figma asks for a description, and GitHub fills the title from the first commit. → A one-line box, prefilled in plain words ("Changed style.css and about.html"). The person can keep it as it is.
4. **Whole-request decisions with three answers.** Figma reviews the whole branch: Approve or Suggest changes. Docs adds Reject. → **Approve / Ask for changes / Discard** for the whole request. There are no per-line decisions.
5. **Few states, shown as one word beside the thing.** Figma shows "Approved" or "Changes suggested" badges. Linear has a few named statuses. → A request is *Not sent* (yours only), *Waiting for Camp*, *Asked for changes* or *Needs a person*. Once it is added or discarded, it leaves the list.
6. **The author's face and the change in colour.** Docs and Notion lead each suggestion with an avatar and colour the change. → Each row reads "Maya asks to add 3 changes to Game", with her avatar, the file names in plain words and a green/rose `+12 −3`.
7. **Notify the decider, and tell the author the answer.** Figma emails and pings the reviewer, and the author sees the result as a badge. → The leads get one inbox card and a phone push. "Ask for changes" notifies the author with the note.
8. **The live copy stays the default.** Replit keeps everyone on one copy. Asking is only for people who have to. → Under the default rule, "Everyone", saves still go straight in. Requests appear only when the project asks for an OK.

## What we use and where

- Files › Code and the project dashboard get one bar: the count, the note box and the one button. That is the only way to send.
- The Requests list is one component. It appears at the top of the inbox and as a dashboard card. Leads get the three actions; everyone else sees the status.
- **Ask Maya to change this** makes a task for Maya with the file linked. If Maya set her AI helper to "Work on its own on tasks I give it", the task goes to that helper, and Maya still says yes before it starts.
- With Backup on GitHub, each request is also a GitHub pull request titled the same way. Deciding in either place closes it in both. Only GitHub's own pages say "pull request".
