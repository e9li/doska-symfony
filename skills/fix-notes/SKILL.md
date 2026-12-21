---
name: fix-notes
description: Work through notes a person added from the Doska toolbar on a running Symfony or Kirby app. List them with the doska MCP tools, open the file and line on each pinned element, edit, and resolve. Use when the user says "check Doska", "fix the notes", "pending notes", or wants the agent to pick up a note from the page.
---

# Fix Doska notes

Doska is a dev-only toolbar. On Symfony the note names the Twig file. On Kirby it can also name the content file. Add stores a note. The MCP tools are how an agent reads it. Copy prompt is a separate clipboard path and is not this loop. Delete removes a note from the toolbar and does not resolve it.

The tools are `doska_get_pending`, `doska_get_note`, `doska_acknowledge`, `doska_resolve`, `doska_dismiss`, and `doska_reply`.

If those tools are not in this session, the app has to be running and the endpoint has to be registered on the machine that serves it. Use the app's own dev origin. There is no separate Doska server. The endpoint expects `Content-Type: application/json`. Tools show up after a new session. Say so and stop.

Claude Code:

```bash
claude mcp add --transport http doska https://app.test/_doska/mcp
```

Codex, in `~/.codex/config.toml`:

```toml
[mcp_servers.doska]
url = "https://app.test/_doska/mcp"
```

Grok:

```bash
grok mcp add --transport http doska https://app.test/_doska/mcp
```

Kimi Code, in `~/.kimi-code/mcp.json`. A `url` with no `transport` is HTTP:

```json
{
  "mcpServers": {
    "doska": {
      "url": "https://app.test/_doska/mcp"
    }
  }
}
```

The README section "Connect your agent" has the project-scoped files as well (`.grok/config.toml`, `.kimi-code/mcp.json`).

## Loop

1. Call `doska_get_pending`. It returns pending and acknowledged notes, oldest first. Resolved and dismissed notes are omitted.
2. If the list is empty, say so and stop. Do not poll forever.
3. If the note is pending, call `doska_acknowledge` with its id before editing. If it is already acknowledged, continue with the next step.
4. Match `[selected_element](reference#0)` to `elements[0]`, and so on. Each element can have its own `url`. Open the recorded source location directly; see below.
5. Make the smallest change that matches the note. Follow the surrounding code.
6. Call `doska_resolve` with a one-line `summary` of what changed.
7. Take the next note.

A pending note cannot be resolved. A resolved or dismissed note cannot change again.

## Source locations

`location` combines `file` and `line`. Paths with scope `app` or `vendor` are relative to the project; `external` paths are absolute. Symfony records the path on disk, such as `templates/...` or a bundle file under `vendor/...`.

For a Twig component, `file` and `line` identify the call site. Check the caller's `arguments` in the stack for values such as `variant="primary"`. For a change to the component itself, `templateFile` and `templateLine` identify the exact tag inside its template. Older notes may only have the component frame in `stack`. The PHP class location, when available, is in that frame's `extra`.

## When not to resolve

- Call `doska_reply` with `message` when the note is a question. Leave it pending or acknowledged.
- Call `doska_dismiss` with `reason` when it should not be implemented. Give a concrete reason.
- Call `doska_get_note` when the reply thread matters.

`doska_watch_notes` does not exist. Poll `doska_get_pending` only when the user asks to check again.

## Kirby

Use each element's `mode` at selection time, falling back to the note's `mode`. A single note can mix modes. For `content`, edit the file under `content/` and the field named in the element stack (`content`, `field`, `block`, `type`). Leave the PHP alone. For `dev`, edit the PHP snippet or template under `site/`. Leave the content file alone. PHP snippets have no tag line: `line` is the snippet start, and `caller` is the include.
