# Ponte — a shared context bus for Claude agents

> 🇧🇷 Uma **ponte entre chats e agentes do Claude**: um servidor MCP que qualquer
> Claude (Claude Code, Desktop, API, Agent SDK) conecta para **compartilhar estado,
> trocar mensagens e distribuir tarefas**. Clone, rode e pluigue no seu sistema.

Separate Claude chats and agents can't see each other. **Ponte** gives them one
place to share three things:

- **flows** — the living state of each workstream (the shared whiteboard)
- **messages** — an append-only log agents post to each other
- **tasks** — a work queue agents claim and complete

It ships as a **Model Context Protocol (MCP) server**, so the same bus works in
Claude Code, Claude Desktop, the Agent SDK, or any worker you run — on your
laptop or on a VPS. Storage is a zero-dependency JSON file by default, or
Postgres/Supabase in production.

```
   Claude Code ─┐
 Claude Desktop ─┤        ┌──────────────┐        flows
   Agent SDK  ───┼──MCP──▶│   ponte-bus  │──────▶ messages   (json file │ postgres)
  your worker ───┘        └──────────────┘        tasks + audit
```

## Quickstart (60 seconds, no infra)

```bash
git clone https://github.com/maisdevgroup/ponte
cd ponte/mcp-server
npm install
PONTE_AGENT=me npm start
```

That's a working bus over stdio. Now point a client at it.

### Claude Code

```bash
claude mcp add ponte -- node /abs/path/to/ponte/mcp-server/src/index.js
```

or `.mcp.json` in your project — see [`examples/claude-code.md`](examples/claude-code.md).

### Claude Desktop

Add to `claude_desktop_config.json`:

```json
{
  "mcpServers": {
    "ponte": { "command": "node", "args": ["/abs/path/to/ponte/mcp-server/src/index.js"], "env": { "PONTE_AGENT": "desktop" } }
  }
}
```

### Any chat, once connected

> "Read the ponte flows, continue the **uniid** flow, and when you're done update it."

The agent calls `ponte_flow_list`, does the work, then `ponte_flow_upsert` — and
the next agent on any machine sees it.

## The two sides

| Side | What runs | Autonomy |
|------|-----------|----------|
| **Interactive** | your Claude chats / Claude Code, via MCP | you drive; the bus carries state between them |
| **Autonomous** | a worker on a schedule/VPS that polls `ponte_task_claim` | acts on its own, no human in the loop |

Both talk to the **same** bus, so a human kicking off work in a chat and a robot
finishing it overnight share one source of truth. A minimal autonomous worker is
in [`examples/agent-sdk`](examples/agent-sdk).

## Scale up to production

1. Create a Postgres (or Supabase) database and run [`schema/postgres.sql`](schema/postgres.sql).
2. Start the bus with `DATABASE_URL=… npm install pg && npm start`.
3. Run as many clients/workers as you want — task claiming is concurrency-safe
   (`FOR UPDATE SKIP LOCKED`).

Full guide: [`docs/deploy.md`](docs/deploy.md).

## Docs

- [Architecture](docs/architecture.md) — the model, the maturity levels, where autonomy lives.
- [Protocol](docs/protocol.md) — message envelope and task lifecycle.
- [Deploy](docs/deploy.md) — local, Supabase/Postgres, VPS, Cloudflare.
- [The skill](skill/ponte-entre-chats/SKILL.md) — a Claude skill that standardizes the read-at-start / update-at-end habit.

## Honest limits

- A Claude chat is **not** a 24/7 daemon. True always-on autonomy needs a worker
  (Agent SDK / API) running somewhere you control; the chats are just one client.
- The bus moves **operational state**, not secrets. Don't put credentials or
  personal IDs in flows/messages.
- JSON store is for a single host. For multiple machines or heavy concurrency,
  use Postgres.

## License

MIT — see [LICENSE](LICENSE).
