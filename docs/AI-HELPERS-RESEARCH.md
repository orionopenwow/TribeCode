# AI helpers in TribeCode: what MCP can really do (research, 2026-11-30)

One page. Why the "Your AI" features are built the way they are (feat/agentyoke).

## The MCP spec (revision 2025-11-25; 2026-07-28 is the next one)
- **Server gives**: tools (the model calls them), resources (read-only text the client may attach), prompts (templates a
  person picks, often as a slash command), resource subscriptions and `list_changed` notifications, and `instructions`
  in the initialize answer.
- **Client gives**: roots (folders), sampling (the server asks the client's model to write something), elicitation (the
  server asks the person a question through the client) and, since 2025-11-25, experimental tasks (long-running calls).
- **Transports**: stdio (the client starts a program) and Streamable HTTP (POST, optional SSE). Old HTTP+SSE is deprecated.

## Which clients support what
From the `mcp-client-capabilities` table (npm 0.0.14) and each tool's MCP docs (links in server/agentshub.js). Tables
like this go stale fast, so treat a missing tick as "not confirmed".

| Client | Tools | Resources | Prompts | Sampling | Elicitation | HTTP | stdio |
|---|---|---|---|---|---|---|---|
| Claude Code | yes | yes | yes (slash) | no | no | yes | yes |
| Claude Desktop / claude.ai | yes | yes | yes | no | no | connectors (remote) | Desktop: yes |
| Cursor | yes | yes | yes | no | yes | yes | yes |
| VS Code (Copilot) | yes | yes | yes | yes | yes | yes | yes |
| Windsurf | yes | no | no | no | no | yes | yes |
| Zed | yes | no | yes | no | no | yes | yes |
| Codex CLI | yes | no | no | no | yes | yes | yes |
| Gemini CLI | yes | no | yes | no | no | yes | yes |
| Cline | yes | yes | no | no | no | yes | yes |

## How others expose "pick up work"
- **Linear**: `list_my_issues`, `get_issue`, `update_issue`, `create_comment`. The agent asks; nothing is pushed.
- **GitHub**: `get_me`, `list_notifications`, `list_issues`, assign and comment tools, `create_pull_request`. The agent
  polls notifications.
- **Slack**: read history or search, then post. No server push to the model.
- Long waits: none of them block. The agent calls again later, or the client runs it on a schedule. MCP tasks are new,
  and no major client listed above relies on them yet.

## Honest limits
- MCP clients **pull**. A server cannot make an agent think on its own. Sampling would allow it, but only VS Code
  supports sampling here, and it still asks the person first.
- So "near real time" only works while the agent is **looping**: Claude Code, Codex and Gemini CLI keep working between
  steps. `wait_for_owner(seconds ≤ 55)` is a long-poll that returns the moment the person writes. Chat apps (ChatGPT,
  claude.ai) answer only when their person talks to them.
- Resources and prompts are bonuses. Every lesson is also a tool (`learn_tribecode`), because Windsurf, Codex and Gemini
  CLI read no resources.
- No client can watch a person type in TribeCode. Typing help is "Ask <AI>" (the draft goes to the private thread) plus
  the tribe's own brain (Ollama or the person's key) when it is on.

## What we built from this
1. First-class tools for common jobs (tasks, calendar, requests, submit for an OK, suggestions, profile and picture),
   each behind the same scope gate and the owner's role. List: docs/ai/TOOLS.md.
2. A learning pack: `learn_tribecode(topic)`, `tribecode://learn/*` resources and the prompt "Get to know this tribe",
   with a version stamp. `tribe_overview` says what is new since the agent last looked.
3. Any MCP app joins: per-client steps, the HTTP JSON, and `tribecode-mcp.js`, a stdio bridge with no dependencies. The
   key comes from an env var or a file, never from the command line or a URL.
4. "You and <AI>": a private thread. The AI reads it with `my_inbox` or `wait_for_owner` and answers with `reply_owner`.
   When it is not running, the thread says it reads this next time it is open.

Sources: modelcontextprotocol.io (spec 2025-11-25, client concepts), the mcp-client-capabilities README on jsdelivr,
Linear, GitHub and Slack MCP server docs, and each client's MCP docs as linked in server/agentshub.js.
