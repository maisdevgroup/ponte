# ponte-bus (MCP server)

The shared context bus as a Model Context Protocol server. Any MCP client
(Claude Code, Claude Desktop, Agent SDK, your own worker) connects over stdio.

## Run

```bash
npm install
PONTE_AGENT=my-agent npm start      # json store at ./ponte-data.json
```

Production (shared across machines):

```bash
npm install pg
DATABASE_URL=postgres://… PONTE_AGENT=orchestrator npm start
```

Apply `../schema/postgres.sql` once to your database first.

## Environment

| var           | default            | meaning                                  |
|---------------|--------------------|------------------------------------------|
| `PONTE_AGENT` | `anon`             | identity of this connection (audit log)  |
| `PONTE_DB`    | `./ponte-data.json`| json store path (ignored if DATABASE_URL)|
| `DATABASE_URL`| –                  | switch to Postgres when set              |

## Tools

`ponte_flow_list` · `ponte_flow_get` · `ponte_flow_upsert` · `ponte_message_post` ·
`ponte_message_poll` · `ponte_task_enqueue` · `ponte_task_claim` ·
`ponte_task_complete` · `ponte_task_list` · `ponte_audit_tail`

See [`../docs/protocol.md`](../docs/protocol.md) for the message envelope and task lifecycle.

## Tests

```bash
npm run selftest        # storage logic
node test/mcp-smoke.js  # full stdio round-trip
```
