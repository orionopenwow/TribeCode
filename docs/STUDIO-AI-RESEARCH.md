# Design Studio: who is working, which AI, and who says yes

How other tools show who changed what, and how they handle approvals. We picked the simplest patterns for Design Studio's side panel (`app/ui/studioai.js`, `server/studioai.js`).

## What the others do

| Tool | Who is here | Which AI did it | How changes get in |
| --- | --- | --- | --- |
| Figma | Avatars at the top. Live cursors with name tags, and selections outlined in each person's colour. Click an avatar to follow that person. | Figma AI edits appear as ordinary edits in version history, by the person who asked. | Branches: a branch is reviewed as a before and after, then merged by an editor. Comments pin to a spot. |
| Canva | Avatars and cursors while editing together. | Magic tools act for the person who asked. | Comments and "assign" on an element. Brand controls limit who can change templates. |
| Framer AI | Avatars and cursors on the canvas. | AI output shows up as a generated section that the person then keeps or replaces. | Editors publish. Others can comment. |
| v0, Lovable, Bolt | Mostly one person per chat. Lovable and Bolt add shared projects. | Each AI reply is a version card in the chat, with a preview and "restore this version". | The person who asked keeps or rolls back. Teams use GitHub pull requests for review. |
| Replit | Multiplayer cursors in files, avatars at the top. The Agent shows a live checklist of what it is doing. | Agent work is a checkpoint with a summary. Anyone can roll back to a checkpoint. | Whoever is in the project can accept. Teams use Git branches. |
| Cursor | One person. | The agent's edits are diffs, tagged as AI. | Accept or reject per change or per file, with Undo. |

## The patterns we kept

1. **Say who you are talking to, in one place.** One switch at the top of the panel: Flint, your own AI, or Group. The header shows that one's picture and state ("ready · built in", "working…", "reads this next time it's open", "3 here"). This replaces separate buttons for each AI.
2. **Avatars at the top, cursors on the canvas, one line for what is happening.** This follows Figma: people and AIs share one row, and AIs carry their own picture, colour and an AI tag. The line says "Maya is editing Home screen" or "Pixel is looking at Home screen…". Phones show the avatars and the line, with no cursors.
3. **An AI's work is a card, not a silent edit.** This follows Cursor and v0. Each card shows who or which AI ("Pixel", "Camp's AI"), what changed in plain words, a before and after picture, and Apply / Discard. Undo appears once a change is applied.
4. **One way to say yes.** Cards are change requests (`server/changereq.js`), so they also appear in the inbox, on phone push and in Requests. If you may put a change in, the button says Apply. If not, your draft gets "Ask to add" and goes to a lead, who sees Approve. The project's "who can change the main version" rule covers the designs too: under "Leads and admins", only leads put changes in directly.
5. **History says who, in one line.** "Pixel changed the look · Maya added a screen". The line opens History, and app versions name the AI: "Pixel (Camp's AI)".
6. **Chat sits next to the work.** Group is the project's #design channel, so the same messages show in Messages. @flint and @ an AI work there, and a message that asks for a change gets "Suggest this change".

## What we left out

- Following a person's view, and branches for designs. The cards and Undo cover the review need for now.
- Using another person's AI. The server only sends to your own AI. To get help from someone else's AI, ask that person in Group.
