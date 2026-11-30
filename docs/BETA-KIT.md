# Beta kit

What Camp needs to run a small first beta safely and learn from it (feat/betakit). Code: `server/betakit.js`,
`app/ui/betakit.js` + `betakit.css`. Test: `app/test/e2e_beta_kit.py`.

## Research: the simplest patterns (Nov 2026)

**Kick and invite revoke (Discord, Slack).**
- Discord: Kick is one item on a member's profile menu with a confirm that names them and an optional reason. Ban adds
  "Delete message history" (none / last hours / last 7 days), off by default. The person's sessions in that server end
  at once; their messages stay unless that box is ticked. Invites live in Server Settings › Invites: a list with
  inviter, code, uses, expires, and a one-click revoke per row. A vanity link is renamed or removed separately.
- Slack: "Deactivate account" (admins) signs the person out of every device right away and keeps their messages;
  deleting messages is a separate, deliberate action. Invite links show in Manage invitations with "Deactivate link";
  a new link can be made at once, and the old one stops working.
- Picked: one confirm sheet naming the person, every device signed out, their bots go too, messages kept unless a box
  is ticked (and, since there is no undo, their name typed). One list of active links with who made it, uses and
  expiry, and a "Turn off" per row. Turning off the tribe link makes a new one immediately, the way Slack does.

**One-tap in-app beta feedback (TestFlight, Linear, Raycast).**
- TestFlight: a screenshot or a shake opens "Share Beta Feedback": the screenshot (markable), a comment box, and the
  device, OS, app version, battery and connection attached automatically. Crashes ask for an optional comment.
- Linear: Help › "Send feedback" (also in Cmd K): one text box, optional attachment, sent to the team; no form fields.
- Raycast: "Send Feedback" command in the launcher; a text box, an "include logs" choice, and the app version and macOS
  version attached.
- Picked: one "Send feedback" item in the ? menu and Ctrl K. A text box, an optional picture of this screen with a
  preview to check, an "Include a short log" switch (version, device and OS, which screen, recent errors; never keys,
  tokens or message text), and Send. It goes to the tribe's owner and admins only, with a push, and waits in the
  outbox while offline.

## What was built

- **Remove from tribe**: the profile card's "…" menu, a person's panel in People and the Members window open one sheet:
  "Remove <name> from <tribe>?". Their devices are signed out, their AI helpers' keys end, a quiet line goes to chat.
  "Also remove their messages" is off; turning it on needs their name typed and blanks what they wrote in every
  channel. `POST /api/beta/remove`.
- **Turn off a link**: "Active links" in the invite sheet (A friend) and Settings › Tribe & admin › Invites. Rows:
  the tribe link and one-time links and guest passes, with who made it, uses and when it ends. Turning off the tribe
  link gives it a new code and a new name, so the old long link and the old `/t/<name>` stop at once.
  `GET /api/beta/links`, `POST /api/beta/links/off`.
- **Send feedback**: the picture is drawn from the app's own page (an SVG foreignObject with the app's styles, no
  outside library). Pictures from other sites and custom fonts may be missing; if the browser refuses, a picture can be
  pasted or picked. The log is scrubbed on the device and again on the server. It lands in the bug list as a private
  "Feedback" entry (the sender, the owner and admins see it; it is not broadcast or posted in chat).
  `POST /api/beta/feedback`.
- **What testers should know**: the last lines of the one-time "How this tribe works" card. The owner edits the text
  in Settings › Tribe & admin › Note for new people (default under 60 words). `GET /api/beta`, `PUT /api/beta/note`.
- **Start fresh on this device**: Settings › Storage & data › This device, and `?fresh=1`. Signs this device out of
  every tribe, clears its copies, outbox, address book and first-time flags (localStorage, sessionStorage and the
  `tribecode*` IndexedDB databases), then opens the very first screen. Nothing on any tribe's computer changes.
- **Leave tribe** is in the profile menu (it was only in Settings › Account). It signs out all that member's devices.

## Left for later
- Feedback cannot be marked up (arrows, boxes) before sending.
- The picture skips images from other sites and web fonts; a real screen capture still needs the browser's own prompt
  (Report a bug does that).
