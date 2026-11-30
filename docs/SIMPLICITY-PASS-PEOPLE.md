# Simplicity pass: people, joining and chat

Camp's goal: "a UI/UX simplicity pass without losing function". This pass covers first run and the create-a-tribe sheet,
the join pages, the invite sheet, chat and DMs (with "You and Pixel" and the composer's +), profiles and People, the
status card, and the help and feedback sheets. Dashboard, Board, Files, Design Studio, Agents & office and Settings had
their own pass at the same time.

Every screen was shot at 1400x900 and 390x844, before and after (the scratchpad's `wave/simple/people/before|after`).

## How calm apps do it (short)

- **Discord invite:** one link with Copy. "Edit invite link" is a small link under it, and the friend list is below.
  There's no second QR button, and the settings are folded away.
- **Claude app:** one composer with a + menu. Your account things sit in one profile menu, and help sits in a separate
  menu. Each row uses one plain verb.
- **Linear onboarding:** one question per screen, a clear primary button, and Skip always present. Labels are never
  repeated by the title.

Rules we took from them:

- Each screen has one primary button. The rest are icon buttons, links or a ••• menu.
- A title never repeats its field label.
- A row that does something is its own link.

## Audit: problems found, per screen

| Screen | Problems (before) |
| --- | --- |
| Create sheet | The title "Name it and pick an icon" was repeated by the labels "Name" and "Icon". The hint ran to 2 lines. Twelve 66px icon squares took half the sheet. |
| Join page (/join) | "invited you to My Tribe in My Tribe" repeated the name. The header had a stray "INVITE" tag. Under the field, a "You" card repeated the name. The footer showed the raw code and the role word "builder". "Signed in on another device? Have a code?" asked two questions on a 16px-high link. |
| go.html | A monospace "TRIBECODE" eyebrow repeated the logo. "Have a code?" was a full-width second button that competed with Continue. |
| Invite sheet | The QR was shown, and a "QR" button sat next to it as well. The tribe-link blurb ran to 3 lines, and "Share beyond my Wi-Fi" to 3 lines. "Friends somewhere else? More ways to share" overlapped the Wi-Fi switch. Done was cut off at the bottom. |
| Invite: AI helper | The steps were numbered "1 Your AI", then jumped to "4 Give it a first job". A "Bring an AI helper" eyebrow repeated the tab "An AI helper". |
| Chat header | 7 icons. Share screen repeated the call bar's own share button. "Host" (a banned word) was the role pill on every message. |
| DM header (phone) | Squashed to "< #g M Pri…": the back chip, the name and the privacy pill fought for 390px. On desktop, "#general" was bigger than the person's name. |
| + menu | Every description was cut off with "…" ("Photos and files go in the chat, notes go…", "The next connected agent picks it up, n…"). |
| You and Pixel | A setting checkbox sat under the composer. The send button was a chunky "> Send". |
| Profile card | 4 stacked indigo buttons (Message, Call, Add friend, Ask…) plus 2 links. Your own card had 3 equal buttons. The "HOST" badge used a banned word. The agent row's avatar was squashed into a wide ellipse. |
| Edit profile | "Name › Display name" and "About › About me" each repeated a word. |
| People pane | A "🛡️ MOD TOOLS" eyebrow put emoji in chrome. Mute, Remove from project and Remove from tribe were loose, misaligned and always visible. |
| Profile menu | 17 rows. "Connect your AI" and "Your AI tools" were 2 ways to the same place. "TribeCode website" and "Check for updates" repeated the ? menu. Three different rows used the same placeholder asterisk icon. The role read "Host". |
| Status card ("Where your tribe lives") | "Invite a friend" and "How we're connected" appeared twice: on the card and in the "You are here" step. A jargon line said "never need a mode switch". |
| Friend welcome card | "Add TribeCode to your Home Screen" plus a link "Add to Home Screen" said the same thing twice, and so did "Bring your AI" plus a link "Bring your AI". The plain sentences were bold like headlines. |
| Agent profile | Save, "You and Pixel" and Cancel were three buttons side by side. |
| Help menu | "Quick guides" and "Learn: Quick guides, paths…" repeated each other. One flag icon was used for three different rows. |
| Tap targets (phone) | `#have-code` was 16px tall, the friend card links 32px, the DM back chip 32px and the privacy pill 22px. |

## Fixes: what moved where (nothing removed)

| What | Before | Now (and how to reach it) |
| --- | --- | --- |
| Create sheet labels | "Name" and "Icon" labels | Kept for screen readers only. The title says it. Icons are two short rows of 44px. |
| Join page | Repeated tribe name, "Invite" tag, code and role in the footer | The project is named once. The footer reads "This link works for 24 h". The code link reads "Have a sign-in code?" (36px). |
| go.html "Have a code?" | A second full-width button | A quiet link under Continue, in the sans font. The eyebrow reads "Invite link". |
| Invite QR button | Always shown | Phones only. Desktop already shows the QR. |
| Invite copy | 3-line blurbs | One line each. "More ways to share" is the same fold. Done stays in view (sticky). |
| Invite: AI helper numbering | 1 … 4 | 1, 2, 3 in order. "Give it a first job" has no number after hello. |
| Chat header Share screen | Header icon | The call bar (`#h-share`), one tap after Call. The header has 3 buttons plus search, bell and ✦. |
| DM header | "#general" as the title | The person is the title. "#general" is a quiet back chip. Phones show the arrow and lock only, and the full privacy line opens with a tap on the lock (unchanged `#dm-priv`). |
| + menu | Cut-off descriptions | 2 to 5 words each, so nothing is cut off. |
| You and Pixel self-edit setting | Checkbox under the composer | ••• in the thread header (`#yk-self`, the same switch). Send is a round arrow. |
| Profile card | 4 big buttons | Message (primary), then Call, Add friend and Ask their AI as 36px icon buttons with a name on hover and for screen readers. "Ask Maya to change something" and Invite are quiet rows under it. Activity and "Abilities and work" are links. Your own card has Edit profile, then the links My activity and Your character. Mute, Schedule a call, Copy ID and Report stay in •••. |
| People pane moderation | Loose buttons with 🛡️ | One quiet "Manage Maya" fold, 1 tap. The emoji is gone from roles.js too. |
| Profile menu | 17 rows | 13 rows. "Your AI tools" opens from the sidebar's Agents & office (1 tap). "TribeCode website" is in the ? menu footer (1 tap). "Check for updates" is in ? › Something's wrong (2 taps) and in Settings › Updates. Every row has its own icon. |
| Status card | Invite and How we're connected twice | Inside "Where your tribe lives", the card keeps only Try again. Invite and How we're connected are in the "You are here" step. "Who can reach you" and "How your tribe works" are one row of links. The popover outside the ladder is unchanged. |
| Friend welcome card | Title plus a repeated link | The row itself is the link (`[data-th=install]`, `#th-ai`). The plain sentences use normal weight. |
| Agent profile | 3 buttons | Save and Cancel, then "You and Pixel" as a link at the end of the row. |
| Role word | "Host" (pill, profile badge, profile menu, People) | "Owner", matching Members. |
| Help menu | Repeated words and icons | Learn reads "Paths, skills and tours, in one place". Next, Feedback and What's new have distinct icons. |
| Edit profile | Repeated labels | "Shown as" and "A line or two". |

New short strings have rows in `i18n-more.js` for all seven languages.

## Status line wording (decided)

The status line has one wording for a tribe on this computer with nobody else in it: **"Just you · on this computer"**
(on a phone, "Just you · on this phone"). It says both who is there and where. `tribestatus.js`, the ladder and
e2e_local_first already use it, and e2e_accounts now expects it too.

## Left for the Dashboard/Settings pass or for Camp

- The sidebar shows both "Invite friends" and "Invite your agent". That is shell.js, outside this pass. Both open the
  same invite sheet on a different tab, so one row could do.
- "What testers should know" (betakit.js) is a long paragraph on the friend card.
- In the ladder, step 1 says "Always on" twice (tribeladder.js).
- The tribe-type line under the group chips (tribetype.js) runs to 2 lines on phones.

## Tests

These ran one at a time with `TRIBE_PORT_OFFSET=67` and all passed:

- e2e_create_join_flow, e2e_tribe_type, e2e_beta_join, e2e_friend, e2e_signin_device
- e2e_invite_agent, e2e_agent_yoke, e2e_chatsense, e2e_chat2
- e2e_beta_kit, e2e_stable_links, ui_smoke, e2e_accounts
- Also: e2e_people, e2e_private_dms, e2e_profiles, e2e_ai_invite2, e2e_chat_people

Test changes:

- e2e_chat2 expects 3 header buttons.
- e2e_people expects "Owner".
- e2e_accounts expects "Just you · on this computer".
