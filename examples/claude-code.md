# Use Ponte from Claude Code

## One-liner

```bash
claude mcp add ponte -- node /abs/path/to/ponte/mcp-server/src/index.js
```

## Or `.mcp.json` in your project root

```json
{
  "mcpServers": {
    "ponte": {
      "command": "node",
      "args": ["/abs/path/to/ponte/mcp-server/src/index.js"],
      "env": { "PONTE_AGENT": "claude-code", "PONTE_DB": "/abs/path/shared/ponte-data.json" }
    }
  }
}
```

Point `PONTE_DB` (or `DATABASE_URL`) at the **same** store your other agents use,
so everyone shares one bus.

## Then just ask

> "List the ponte flows and continue the `uniid` one. Update the flow when done."

Claude will call `ponte_flow_list`, work, and `ponte_flow_upsert`.

Install the skill so this becomes a habit: copy
[`../skill/ponte-entre-chats`](../skill/ponte-entre-chats) into your skills folder.
