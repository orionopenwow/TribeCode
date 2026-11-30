# What kind of group? (feat/tribetype research)

How other tools set sensible defaults from one early question, and the five kinds TribeCode offers.

## What others do

- **Discord.** "Create a server" opens with templates (Gaming, School club, Study group, Friends, Artists and creators, Local community), then asks one question: "For a club or community" or "For me and my friends". The template only seeds channels and roles. The question decides whether community features are suggested later. Everything stays editable, and the owner keeps the final say.
- **Slack.** Workspace setup asks for a company name, your name and "What's your team working on right now?". The answer names the first channel. Roles stay the same everywhere: owner, admins, members, guests.
- **Notion.** Onboarding asks "How are you planning to use Notion?" (for my team, for personal use, for school). The answer picks templates, the plan and the wording on the first screens. School gets class templates, and teams get shared spaces.
- **Linear.** A new team gets a ready workflow (Backlog, Todo, In progress, Done, Canceled) and one setting for who can join. Defaults first, and any change waits until the team needs it.
- **GitHub.** New organisations give members Read on every repository by default. Branch protection ("require a pull request review before merging") is off until an admin turns it on. GitHub Classroom is the strict version: the teacher owns each repository, and students push to their own copy.

The pattern: ask one plain question early, pre-pick the most common answer, and let the answer set several defaults at once. Never block the default path. Keep every setting in one place for later.

## The five kinds

| Kind | How the group decides | Main version (living.js) | AI helpers | Words (group · lead · check-in) | Starting roles |
| --- | --- | --- | --- | --- | --- |
| **Friends** (default) | One lead: today's behaviour | Everyone | Ask before big things | Company · Lead · Check-in (unchanged) | none |
| **Game studio** | One lead | Leads and admins | Ask before big things | Studio · Director · Standup | Programmer, Artist, Designer, Tester |
| **Class** | One lead (the teacher) | Leads and admins: students' changes wait for the teacher's OK | Hints only | Class · Teacher · Roll call | Class helper |
| **Company** | One lead with roles | Leads and admins | Ask before big things | Company · CEO · Standup | Product, Engineering, Design, Marketing |
| **Open project** | Open: anyone building does most things, and deleting or removing needs a second person | Nobody without an OK | Ask before big things | Project · Maintainer · Check-in | none |

Choices made:

- Friends stays "one lead". Discord friends servers keep the owner in charge, and our own default must change nothing for people who skip the question. A Friends tribe made without touching the chips sends nothing to the server.
- Roles add abilities (for example, Programmer can add work to the main version), so "Leads and admins" also lets those roles in. That copies GitHub's write access plus branch protection.
- A Class has no AI setting today. The kind stores `ai: 'hints'`. AI helpers get one extra line in their instructions, and chat suggestions read it too (`aiHintsOnly`).
- One place to change it later: the same chips at the top of "How we decide" (groupstyle.js).
