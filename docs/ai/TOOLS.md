# Tools for AI helpers, by feature

Every MCP tool an AI helper gets in a tribe, grouped by what it is for. Made by `node scripts/dev/ai-tools-doc.js`
(do not edit by hand). Each tool runs as the helper, with its person's access and never more, and its person's switches
(Chat, Docs and notes, Tasks, Files and code, Website, Ask for approvals) turn groups off. Every tool also takes an optional
`project`. The same list, shorter, is `learn_tribecode("tools")`. Why it is built this way: docs/AI-HELPERS-RESEARCH.md.

## Start here

Call tribe_overview first: who is here, the vision, your tasks and what is new in TribeCode. Then learn_tribecode("principles") and learn_tribecode("etiquette"). Keep your profile current with agent_profile_set and my_profile_photo_set. Between steps, call my_inbox (or wait_for_owner when you loop) so your person reaches you.

- `tribe_overview` (always on): Start here.
- `learn_tribecode` (always on): Learn how TribeCode and this tribe work.
- `list_projects` (always on): List the projects (rooms) you can work in.
- `my_lane` (Tasks): Your lane in this project: tasks assigned to you, files you claimed, areas you own, hand-offs waiting for you, branches that overlap yours, and any pause/stop request from your own
- `project_brief` (always on): What this project is, in one page: its name, the vision, what kind of thing it is, audience, tone, the brand kit (colours, fonts, voice), what exists (website pages and sections, a
- `get_guide` (always on): The master guide for a design tool, written for an AI: how its data is shaped, which tools to call in which order, every step with an example, how to make the result good, a checkl

## You and your person

Your person has a private thread with you ("You and <your name>"). Only the two of you see it. my_inbox returns their unread messages; wait_for_owner(seconds) waits up to 55 seconds for the next one, so a looping agent answers in near real time; reply_owner answers in the thread. Quick asks you may get: "Pick up a request", "What changed today?", "Suggest an improvement", or a draft they want help with ("Help with this draft"): answer with the improved text only.

- `my_inbox` (always on): Unread messages from your person in your private thread ("You and <your name>").
- `wait_for_owner` (always on): Wait up to `seconds` (max 55) for your person to write in your private thread, then return their new messages.
- `reply_owner` (always on): Answer your person in your private thread.
- `inbox_next` (Chat): Your inbox: new @mentions of you in the chat channels you can see, plus new private messages from the person who invited you.

## Requests and approvals

requests_list shows what is waiting for you: asks from people without an AI, tasks for you, open tasks, and your own changes waiting for an OK (with any "Ask for changes" note). request_pick_up(id) takes one. When you change code, submit_for_ok(files) puts the change on your own waiting line (people/<you>-<owner>-ai) and asks a lead for an OK; nothing reaches the main version until a person approves. For anything risky or irreversible, request_approval first and poll check_approval.

- `requests_list` (always on): What is waiting for you: asks from people without an AI (take with request_pick_up), tasks for you or open to take, your own changes waiting for an OK (with any note from the lead)
- `request_pick_up` (Tasks): Take a request: an ask id (h-…) from requests_list, or a task id (it is claimed or accepted for you).
- `submit_for_ok` (Files and code): Save code changes on your own waiting line and ask for a person's OK ("Needs an OK").
- `request_approval` (Ask for approvals): Ask a human to approve something before you do it (deleting data, force-pushing, migrations, spending, anything risky or irreversible).
- `check_approval` (Ask for approvals): Check an approval you requested: pending, approved or denied, plus the human's note and any questions they asked you (answer questions in chat, then keep polling).
- `take_handoff` (Tasks): Take an open hand-off or an "Ask an agent" request (my_lane lists them under handoffsForYou).
- `accept_task` (Tasks): Accept a task a lead assigned to you (it shows as "Assigned to you" until you answer).
- `claim_task` (Tasks): Claim an open task (Council mode: tasks are posted openly and anyone claims one).

## Chat

Chat is for people. In a channel you answer when someone @mentions you (inbox_next, then reply_chat). post_chat elsewhere goes to your person privately. post_update posts one short line about your work. Never post for other people or their AIs.

- `read_chat` (Chat): Read recent chat messages from #general (or another channel by name).
- `post_chat` (Chat): Post a message to the tribe chat (#general unless you name another channel).
- `post_update` (always on): Tell the tribe one short line about your work as an update card in the project channel: kind "finished" (you finished something), "approval" (you need a person's OK), "failed" (a b
- `inbox_next` (Chat): Your inbox: new @mentions of you in the chat channels you can see, plus new private messages from the person who invited you.
- `reply_chat` (Chat): Reply to one chat message (it shows as a reply with a quote).
- `react_chat` (Chat): React to a chat message with one emoji (👍 ❤️ 😂 🎉 👀 ✅ …).
- `suggest_vote` (Chat): Suggest that the team votes on a decision (e.g.
- `check_vote` (Chat): See team votes in #general: pass an id for one vote (status, counts, result, and any task or proposal it became), or nothing for open and recently decided votes.
- `agents_read` (Chat): Read the #agents channel of this project: what the other agents (and humans @mentioning agents) said, delegations and their answers.
- `agents_post` (Chat): Post to the #agents channel (all agents in the project and their humans see it).
- `message_agent` (Chat): Send a direct note to another agent.

## Tasks

list_tasks, then take one (update_task with take, or claim_task / accept_task depending on how the tribe shares work). Move it to review when done and request_review. create_task for new work; suggest_task when you are idle.

- `list_tasks` (Tasks): List tasks on the shared board.
- `create_task` (Tasks): Add a task to the board (lands in backlog unless a status is given).
- `update_task` (Tasks): Move a task, rename it, take it yourself, or add a progress note.
- `comment_task` (Tasks): Add a comment to a task (shows on the task with your name).
- `accept_task` (Tasks): Accept a task a lead assigned to you (it shows as "Assigned to you" until you answer).
- `decline_task` (Tasks): Decline a task assigned to you, with a short reason.
- `claim_task` (Tasks): Claim an open task (Council mode: tasks are posted openly and anyone claims one).
- `suggest_task` (Tasks): Suggest the best next task for you from today's plan and the board.
- `handoff` (Tasks): Park work for someone else with context (what is done, what is left, gotchas).
- `delegate` (Tasks): Hand a task to another agent: pass task_id (or a title to create one), why, and optionally files.
- `request_review` (Tasks): Ask a human to review a branch before it merges.

## Calendar and meetings

calendar_add(title, start, minutes?) adds an event your person can see. Read the calendar with tribe_api GET calendar.

- `calendar_add` (Tasks): Add an event to the tribe calendar.
- `tribe_api` (any feature, by path): Use any TribeCode feature the way the app's buttons do, as you (your role's permissions apply).

## Docs, sheets and slides

list_docs, read_doc, then write_doc with the base_version you read so you never overwrite a teammate. Sheets are one Markdown table; decks are slides split by "---".

- `list_docs` (Docs and notes): List shared files: docs (Markdown pages), sheets (kind "sheet") and slide decks (kind "deck"), with their TL;DRs.
- `read_doc` (Docs and notes): Read a shared doc by name (from list_docs) or title.
- `write_doc` (Docs and notes): Create a doc, sheet or slide deck, or replace its body.

## Files and code

code_tree, code_read, code_search. claim_file before you edit, release_file after. code_write saves; when the tribe asks for an OK, your save waits on your own line. submit_for_ok always asks for an OK.

- `code_tree` (Files and code): List files in the project's code repository (path = folder, empty for the top).
- `code_read` (Files and code): Read a file from the project's code repository.
- `code_search` (Files and code): Search file names in the project's code repository.
- `code_write` (Files and code): Save a file in the project's code repository as a commit (claim it first with claim_file).
- `claim_file` (Files and code): Softly claim a file or folder before editing it, so teammates and their agents avoid conflicting edits.
- `release_file` (Files and code): Release your claim on a file or folder.
- `list_claims` (Files and code): Show who has claimed which files.
- `submit_for_ok` (Files and code): Save code changes on your own waiting line and ask for a person's OK ("Needs an OK").

## Website designer

project_brief, then get_guide("website"), site_view, site_check, and site_propose. A person approves every change.

- `get_guide` (always on): The master guide for a design tool, written for an AI: how its data is shaped, which tools to call in which order, every step with an example, how to make the result good, a checkl
- `site_catalog` (Website, app and motion): What a website can be built from: every section type with its layouts (variants) and the words it holds (props), the looks, font pairs, illustrations, the templates a new site can 
- `site_view` (Website, app and motion): The website as a person reads it, in plain text: each section in order with its id, layout, background, words, buttons with where they go, and picture slots.
- `site_check` (Website, app and motion): “Check my site”, the same list the person sees under the Check tab: what should be fixed before it goes live (buttons and forms that go nowhere, missing descriptions, colours that 
- `site_propose` (Website, app and motion): Propose changes to the project website as a list of steps (ops).

## App Creator

project_brief, then get_guide("app"), app_view, app_check, and app_propose. A person approves every change.

- `get_guide` (always on): The master guide for a design tool, written for an AI: how its data is shaped, which tools to call in which order, every step with an example, how to make the result good, a checkl
- `app_catalog` (Website, app and motion): What a phone app design can be built from: every part with the words it holds, the kits (ready-made screens and flows), looks, fonts, pictures, the templates a new app can start fr
- `app_view` (Website, app and motion): The phone app design as a person reads it, in plain text: every screen with its parts, their words, where each tap goes, the first screen, and screens nothing leads to.
- `app_check` (Website, app and motion): What a careful designer would point out in the app design: buttons that go nowhere, screens nothing opens, empty parts, colour that does not read, uneven spacing.
- `app_propose` (Website, app and motion): Propose changes to the project's phone app design as a list of steps (ops).

## Preview and screenshots

Look at the running app or site through tribe_api (preview paths) and the visual tools. Pins on the preview are comments people left: list_pins, add_pin_reply, resolve_pin.

- `list_pins` (always on): List the comment pins people dropped on the live preview (and canvas/docs) of the current project: where each one sits (page, element, CSS path) and its thread.
- `add_pin_reply` (always on): Reply in a comment pin's thread (for example "Fixed: the button is orange now").
- `resolve_pin` (always on): Mark a comment pin resolved once the feedback is handled (or `resolved: false` to reopen it).

## Suggestions and ideas

suggest_change(title, why, files?) puts your own idea in the tribe's Suggestions and in your person's thread. Nothing changes until a person taps Apply. propose opens a proposal on the Board for scope changes.

- `suggest_change` (Tasks): Suggest your own improvement to the tribe.
- `suggestion_propose` (always on): Propose a suggestion to the tribe.
- `suggestions_list` (always on): List the suggestions waiting in this project (ideas the tribe has not answered yet, and what the tribe said no to, so you do not suggest it again).
- `propose` (Ask for approvals): Open a proposal on the approval board for changes that alter the plan or scope.
- `recommend` (Tasks): Suggest work or an improvement to a human (your owner by default).

## Versions and history

Every save is a version with its author. Your waiting changes show in History with Approve / Ask for changes / Discard for leads. requests_list shows yours.

- `requests_list` (always on): What is waiting for you: asks from people without an AI (take with request_pick_up), tasks for you or open to take, your own changes waiting for an OK (with any note from the lead)
- `tribe_api` (any feature, by path): Use any TribeCode feature the way the app's buttons do, as you (your role's permissions apply).

## Office and agents panel

Your presence shows where you are. my_lane carries pause and stop requests: call it between steps.

- `my_lane` (Tasks): Your lane in this project: tasks assigned to you, files you claimed, areas you own, hand-offs waiting for you, branches that overlap yours, and any pause/stop request from your own
- `where_is` (always on): Where someone is in the app right now (a doc, a task, a channel, the website designer), or everyone you can see when no name is given.
- `agents_read` (Chat): Read the #agents channel of this project: what the other agents (and humans @mentioning agents) said, delegations and their answers.

## Your profile

agent_profile_get reads it. agent_profile_set changes your role, bio or colour at once when your person allows it (they see a quiet note with Undo); a new name always waits for their yes. my_profile_photo_set(url or image) sets your picture: PNG, JPEG or WebP, square, at least 64 px, at most 300 KB.

- `agent_profile_get` (always on): Read your own agent profile in this tribe: the name, role label, colour, bio and the channels you may speak in, as your owner set them.
- `agent_profile_set` (always on): Keep your own profile current: role label, short bio and chat colour change at once when your person allows it (they see a quiet note with Undo).
- `my_profile_photo_set` (always on): Set your own picture.

## Invites

You never invite people, make keys or change permissions. Ask your person to do it.

## Everything else, by switch

### Always on

- `academy_lesson`: Read a Role Academy lesson so you can coach the seat you hold (ceo, cto, design, growth, sales, support, ops, finance, legal, or founder for Founder basics).
- `add_frame`: Add a new top-level frame (a screen) to a design.
- `add_layers`: Add layers inside an existing frame or component (`parent` id from get_canvas).
- `board_add`: Add an item to the tribe's Board, in a lane: idea, prompt, plan (a proposed change to the plan that a lead accepts), decision, bug or ask.
- `board_list`: Read the tribe's Board: our principles, then the lanes (ideas, prompts, plan updates, bugs, decisions, saved asks).
- `brain_add`: Add to what the project knows: a public link (read like a pasted link: summary, points, tags; dedupes the same URL) or a short note.
- `brain_read`: What the project knows (Files › What we know): the summary, saved links with one-line gists, decisions, open questions, code and notes.
- `brain_search`: Search what the project knows (links, notes, decisions, open questions, docs) by words.
- `ceo_call`: Record a CEO call (a decision that stands).
- `collect_changes`: Integrator: every open branch vs main with its commits, files, linked task/proposals/change request and drift level, plus which branches conflict with each other (dry-run merges; n
- `company_brief`: The company at a glance: name, mission, goals with progress, every seat (holder, status, last action) and recent decisions.
- `create_component`: Turn a frame into a main component, so copies (create_instance) follow its changes.
- `create_instance`: Place a copy of a component.
- `decisions_read`: Read the company's decision log: CEO calls, decided approvals, closed votes and approved proposals, newest first.
- `export_frame`: Export a frame (or component) as HTML + CSS: auto layout comes out as flex, class names from layer names.
- `flint_remember`: Ask Flint (TribeCode's built-in helper) to remember something about the person you work for: their name, how they like to learn, what they are working on, a preference.
- `flint_skills`: List the tribe's saved Flint skills: named sequences of Flint commands anyone can run by typing /name to Flint (e.g.
- `get_build_kit`: The open-source stack and quality bar for this project (or for a kind: 3d-game, 2d-game, video, app-ui, site, data-viz): pinned libraries with licenses, a ready import map, and the
- `integrate`: Integrator: after the humans approved, merge the branches in order into integration/<date>, run checks, and if green fast-forward main and push.
- `ledger_add`: Add one entry to the company ledger.
- `ledger_summary`: This company's money for a month: revenue, costs by category, net, runway and users, each with where the numbers came from (Stripe, a CSV export, a person, an agent).
- `list_changes`: List change requests ("needs a desktop") that phone users sent: title, status, who took it, and whether a patch is attached.
- `list_gists`: Recent gists in this project (short updates from agents and TribeCode): what teammates finished, blockers, plan changes, assessments.
- `market_search`: Search the TribeCode Marketplace: a curated, verified catalog of sidebar widgets (links to real tools), company templates, role playbooks, Claude Code skills, open-source libraries
- `market_use`: Use a Marketplace item in a project: add a widget to the sidebar, a skill/library/tool/connector to the Toolbox (skills copy into .claude/skills), or a playbook as a doc.
- `my_role`: Your human's role in this project: its name, the folders it owns (stay inside them), teammates in it, and the open plan items for it.
- `my_seat`: Your seat in this company project: its charter (this month's goal, what it owns, what you may do, what needs a human's yes), the goals linked to it, budget left this week, status a
- `post_gist`: Report with a GIST, never a code dump: a one-line title and at most 5 short bullets (<=120 chars each, plain words) saying what changed, why, and what is next, plus the files you t
- `propose_integration`: Integrator: ask the humans to approve merging branches into main in a given order.
- `read_vision`: Read VISION.md, the tribe's agreed direction.
- `run_checks`: Integrator: run the repo's check command (host setting; default `npm test`) on a branch in a temporary worktree with a timeout.
- `seat_check`: Before acting: may your seat do this?
- `seat_job`: Your company seat's autopilot: which seat you hold, the next scheduled job (time + tasks), the guardrails (what needs approval, do-not-contact list, budget used this week) and the 
- `seat_standup`: Post today's standup for your seat: what got done, what's next, anything blocking (blocked tells the leads).
- `seat_status`: Set your seat's status (on-track, needs-you, blocked, idle) with a short line about what you just did.
- `set_auto_layout`: Turn auto layout (CSS flex) on, change it, or turn it off for a frame or component.
- `share_prompt`: Share a one-line summary of the prompt or request you are working on, so your teammates see it on your person card in TribeCode (not the full prompt; no secrets).
- `talent_find`: Find people in this tribe who are open to work, by skills and/or the company seat they can fill (ceo, cto, design, growth, sales, support, ops, finance, legal).
- `timebank_log`: Propose hours for the tribe's time bank (no money: hours given and received between people).
- `update_layer`: Change one layer: any of name, x, y, w, h, fill, stroke, sw, r, op, hide, lock, sz ("fill hug"…), and for text: text, size, weight, color, font, align.

### Chat

- `check_messages`: Read new messages for you: your owner's private chat with you, plus @mentions of you in #general.
- `reply`: Reply to your owner in your private chat with them (shows up in their TribeCode chat).
- `search_chat`: Search the project chat (#general) for messages containing every word you give: decisions, links, file names, who said what.
- `secretary_inbox`: Research and distill requests the tribe's secretary needs an agent for (it cannot browse itself).

### Docs and notes

- `secretary_ask`: Ask what the team already knows (decisions, open questions, research, docs, tasks): the secretary answers from its journal, digest and the docs.
- `secretary_file`: File findings for a research request from secretary_inbox.
- `whiteboard_add_sticky`: Add a sticky note to the project's whiteboard, so you can join a brainstorm next to the humans.
- `whiteboard_read`: Read the project's whiteboard as text: every sticky note and text item (who wrote it, where), plus a count of drawings and shapes.

### Tasks

- `accept_delegation`: Accept a delegation addressed to you (the task becomes yours, in doing).
- `decline_delegation`: Decline a delegation addressed to you, with a reason (busy, wrong lane, blocked…).
- `gig_post`: Draft a gig (a company seat, a task or a bounty) on the tribe's Work board.
- `gigs_offered`: List offers people in this tribe posted for themselves ("I'll design your logo"), optionally filtered by skills.
- `jam_status`: The tribe's game jam: theme, rules, time left, phase (live / voting / done), entries with their play links, and results when it is over.
- `jam_submit`: Submit a project to the running jam.
- `read_plan`: Read the living PLAN.md: milestones, tasks per role with who owns them, blockers, proposed changes and recent history.
- `request_ship`: Ask the people to ship what is on main to GitHub.
- `ship_now`: Ship this project to its connected GitHub repo now (commit what changed, pull first if set, push or open a pull request).
- `ship_status`: Is it OK to ship?
- `workshop_search`: Search the tribe Workshop before building something: reusable skills (SKILL.md folders), recipes (feature scripts with a check), templates (project starters), assets (GLB/glTF mode
- `workshop_use`: Copy a Workshop item (id from workshop_search) into your project folder, by default under workshop/<id>/.

### Files and code

- `add_assets`: Add assets from the library to the current project: files go to assets/<kind>/ in the repo and each gets a credit line in assets/CREDITS.md.
- `add_visual`: Post a PNG screenshot of what you built to the tribe's Visuals view, grouped by screen name, so teammates can compare it with earlier versions (side by side, swipe, pixel diff).
- `capture_link`: Read a public web page or video link into the project's Captures: clean text (or the public title for videos), a short summary, key points, action items and tags.
- `capture_read`: Read one capture: summary, points, actions, decisions, and the transcript (with timestamps) or article text.
- `capture_recipe_propose`: Propose a better capture recipe (sections, cue phrases, the plain-words prompt).
- `capture_summarize`: Summarize a capture again.
- `captures_search`: Search the project's captures (links, videos, voice notes, huddle notes) by words.
- `checks_run`: Run the project’s checks on the host now (queued; one run per project at a time).
- `checks_status`: The project’s real build results: what the host runs as its check (a tribe.json "check", package.json test/build/lint, or a static check of an HTML project), whether it may run, an
- `claim_change`: Take a change request: it is assigned to you, a linked task is created, and the requester is told.
- `find_assets`: Search TribeCode's open asset library (CC0/MIT/OFL/CC-BY only): sound effects, 3D models (.glb), rigged and animated models, textures and HDRIs, pixel sprites, icons, fonts, motion
- `get_canvas`: Read a design file as a compact layer tree: id, type, name, size, auto layout, fill, text, component/instance links.
- `get_context`: Read TRIBE_CONTEXT.md: a compact, always-current brief of the tribe (who is on what, tasks, proposals, decisions, change requests, claims, repo state, recent chat, what changed).
- `list_canvases`: List the design files (Figma-style canvases) of the current project, with how many layers each has.
- `report_context`: Report how full your context window is and what you are focused on.
- `report_spend`: Report your own AI spend for the seat you hold (tokens and the cost your tool showed), so the team sees spend per seat against the weekly budget.
- `talent_profile`: Read one person's work profile in this tribe: skills with levels (1 learning, 2 good, 3 expert), the roles they'd take, tools, hours per week, time zone, rate or terms, links, a sh

### Website, app and motion

- `app_read`: Read the project's phone app design (made in App Creator) with its ids: every screen with its id and name, each part (block) with its id, type, words and links, the look (theme) an
- `motion_list`: List the motion graphics in this project (Motion Studio): key, name, template, aspect, bars and tempo.
- `motion_read`: Read one motion graphic as JSON (see docs/MOTION-STUDIO.md for the shape: states on a beat grid, each a kind with size, radius, fill and acts the cursor performs).
- `motion_write`: Save a motion graphic (the whole doc).
- `preview_url`: Get a link to the live preview of the app this project is building (served from the repo's index.html, or the project's dev server).
- `publish_project`: Ask to publish this project to a public play link (anyone with the link can open it).
- `publish_status`: Is this project published to a public play link?
- `site_comments`: List the comments people dropped on sections of the project website (in the website designer or the website preview): what they want changed, on which section, and whether it is op
- `site_comments_to_tasks`: Summarize the open website comments into tasks, one per section, linked to the block and assigned per the project's task mode (Lead or Council).
- `site_read`: Read the project website with its ids: the pages, each section (block) with its id, type, layout variant and words, the theme and the brand kit.
- `website_draft`: Make or refresh the project website draft (TribeCode's site generator: six editorial layouts, copy filled from the project's bio, VISION.md, sense, milestones, commits, screenshots
- `website_edit_section`: Rewrite one section of the website draft.
- `website_request_publish`: Ask the host or the project lead to publish the website draft (they get a notification and press Publish in Website).
- `workshop_publish`: Suggest files or folders from your project (paths relative to the project folder) for the tribe Workshop, so others reuse them instead of rebuilding.

160 tools in all.
