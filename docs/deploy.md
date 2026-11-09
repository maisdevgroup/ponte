# Deploy

## 1. Local (single host, zero infra)

```bash
cd mcp-server && npm install
PONTE_AGENT=me npm start
```

State lives in `./ponte-data.json` (override with `PONTE_DB`). Good for one
machine driving several chats/agents.

## 2. Supabase / Postgres (shared across machines)

```bash
# once:
psql "$DATABASE_URL" -f schema/postgres.sql
# then run the bus:
cd mcp-server && npm install pg
DATABASE_URL="postgres://user:pass@host:5432/db" PONTE_AGENT=orchestrator npm start
```

On Supabase, use the connection string from *Project → Database → Connection
string*. Task claiming uses `FOR UPDATE SKIP LOCKED`, so any number of workers
can share the queue safely.

## 3. VPS (always-on autonomy)

Run the bus and one or more workers under a process manager:

```bash
# bus
DATABASE_URL=… pm2 start mcp-server/src/index.js --name ponte-bus
# an autonomous worker (see examples/agent-sdk)
ANTHROPIC_API_KEY=… DATABASE_URL=… pm2 start examples/agent-sdk/worker.js --name agente-uniid
```

This is where real autonomy lives: the worker loops `claim → act → complete`
on its own, no chat required.

## 4. Cloudflare (event-driven)

Front the bus with a Worker that turns webhooks (WhatsApp via Evolution API, an
Instagram comment, a form submit) into `ponte_task_enqueue` calls against your
Postgres. The autonomous worker drains the queue. Keep the MCP bus itself on a
Node host; Cloudflare Workers are the ingestion edge.

## Wiring clients

- **Claude Code:** `claude mcp add ponte -- node /abs/path/mcp-server/src/index.js`
- **Claude Desktop:** add to `claude_desktop_config.json` (see root README).
- **Agent SDK / API worker:** connect as an MCP client, or hit Postgres directly
  with the same table contract.

## Operational notes

- Back up the Postgres database (or the JSON file) — it is your shared memory.
- Never commit `ponte-data.json` (it's in `.gitignore`).
- Put `ANTHROPIC_API_KEY`, `DATABASE_URL` and channel tokens in environment /
  secrets, never in flows or messages.
