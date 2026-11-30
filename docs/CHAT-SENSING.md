# Chat sensing: suggestion chips under messages

Sometimes a message implies an action, like "the jump is broken" or "let's finish by Friday". Chat then shows one quiet row of chips under that message for the people who can act on it. Nothing posts or acts until someone taps a chip. Chat sensing works with no AI, and the tribe's AI makes it better when it is on. The research behind the rules is in [CHAT-SENSING-RESEARCH.md](CHAT-SENSING-RESEARCH.md).

## What it notices

| Intent | Example | Chips (a builder in a friends group) |
|---|---|---|
| Bug report | "the jump is broken" | Report a bug · I'll take it |
| Task | "can someone fix the menu?" | Take it · Let my AI do it · Make a task |
| Deadline or date | "let's finish by Friday" | Add to calendar · Make a task |
| Request to a named person | "Maya can you change the colors" | Request this from Maya · Make a task |
| Someone else's AI | "Riley's Claude can you fix the map" | Ask Riley's Claude (Riley gets a one-tap OK first) |
| Approval | "looks good, put it in" | Approve and add to main (leads only, when a request waits) |
| Question for the AI | "how do I add a jump sound?" | Ask the AI (the answer lands in the chat) |
| Decision | "let's go with B" | Make a task |

Rules come first: `app/ui/chatsense-core.js` uses patterns, Flint's date reader (`flintnlu.js` `parseWhen`) and the member list. Jokes ("lol", "jk"), stories in the past ("I went there on Friday") and look-alikes ("my heart is broken", "fixed the bug") get nothing. When a message is unclear and the tribe's AI is on and you may use it, the host asks the AI to label it. The host does this at most four times a minute, and never for DMs or private messages.

## Who sees what

- **Leads (host, admins):** Approve and add to main, Assign an owner (company), Make a task, Take it.
- **Builders:** Take it, Let my AI do it (only when your AI is connected with Tasks on), Make a task, Report a bug.
- **Guests and spectators:** only Make a task. A lead confirms it first through an approval.
- **AI helpers** never get chips. An AI acts only when its owner tapped "Let my AI do it" or the task is assigned to it, within its permission switches. Nobody spends another person's AI without that person's one-tap OK.
- **Your own message:** chips show only when you wrote a date or a task.

## Group types

The group type comes from the existing settings. "Open" in How we decide gives open. A Teacher or Coach lead word, or a Class group word, gives class. A company with seats gives company. A project sensed as a game gives studio. Anything else is friends. A lead can pin one with `PUT /api/chatsense/settings { group }`.

- **friends:** at most two chips, casual words ("I'll take it").
- **company:** tasks carry the due date, and leads get Assign an owner.
- **class:** the teacher confirms tasks. With AI hints only (on by default in a class), "Let my AI do it" is hidden and Ask the AI becomes "Ask the AI for a hint".
- **studio:** adds Playtest (opens the preview) and Make a build (opens Publish).
- **open:** every task from someone who is not a lead waits for an OK.

## Quiet

- A message gets at most one row, with three chips at most. A channel shows at most one new row every 20 seconds and six every 10 minutes. Old messages never get chips.
- A row fades after 60 seconds if nobody touches it. A faded row counts as ignored. Five ignores of a chip type quiet it for you for a week.
- The ••• button opens "Not like this: <chip>", "Hide these" and "Turn off chat suggestions". Not like this turns that chip off for you, and the suggestion engine counts it as a strong no for the tribe (provider `chat`, kind `chat-<chip>`). A tribe weight under 0.35 hides a chip type for everyone.
- Settings › Notifications › Chat suggestions holds your own switch and "Bring them back".
- A DM's chips show only to its two people. A task made from a DM gets only its title, and the rest of the words stay in the DM. The host never reads private (end-to-end) messages.

## Files and HTTP

| File | What it does |
|---|---|
| `app/ui/chatsense-core.js` | The pure rules: `detect`, `chips`, `title`, `eventTitle`, `tierOf`, `groupOf`. Shared by the browser, the host and the unit test. |
| `app/ui/chatsense.js` + `.css` | `window.TribeChatSense`: watches live messages, draws the row, holds the Settings row. Every tap goes through one dispatcher, `act(kind, { id, channel, text, intent })`. `register(kind, { run })` adds a chip kind that runs on the device, like a later "Save to board". Each chip carries its intent kind (`chip.intent`, `data-cs-kind`). |
| `server/chatsense.js` | Checks every tap again and does the work through tasks, bugs (`bugs.report`), the calendar (`plan.create`), `@ai` (`askai.ask`) and approvals. |

- `GET /api/chatsense` returns `{ group, groupAuto, aiHintsOnly, tier, myAI, prefs, waiting, weights, ai, studio, canSet }`.
- `PUT /api/chatsense/prefs { muted?, off?, on?, reset? }` changes only your own preferences.
- `PUT /api/chatsense/settings { group?, aiHintsOnly? }` is for leads only.
- `POST /api/chatsense/feedback { chip, verdict: used|notlike|ignored, msgId? }` records how you answered.
- `POST /api/chatsense/refine { channel, msgId }` asks the AI to label a message, with a rate limit.
- `POST /api/chatsense/act { chip, channel, msgId, who?, waitingId? }` runs a chip. The message must exist, you must be able to read its channel, and the chip must be allowed for your role.

Two adapters live in `server/chatsense.js`, so the Requests work (feat/requests) can take them over:

- `requestFrom()`: for a lead, the person gets a task to accept or decline. For anyone else, the task waits on the board and the person gets a note.
- `waitingFor()` / `approveWaiting()`: these read and decide requests through `server/approvals.js` today.

## Tests

- `app/test/chatsense_test.js` has 88 unit cases. They cover intents, negatives, titles, chips per role, your own message, group types and learning.
- `app/test/e2e_chatsense.py` runs with a host, two builders and a guest on a phone. It checks role chips, the channel limit, the bug, request and calendar actions, your own messages, Not like this, a guest's task confirmed by a lead, Approve from chat, phone tap targets, the keyboard and muting.
