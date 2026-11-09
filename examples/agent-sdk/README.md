# Autonomous worker example

A ~60-line worker that connects to the Ponte bus and runs `claim → act → complete`
on a loop — the autonomous half of the system.

## Run it

```bash
npm install @modelcontextprotocol/sdk        # required
# optional, for real work instead of a stub:
npm install @anthropic-ai/sdk && export ANTHROPIC_API_KEY=sk-...

PONTE_AGENT=agente-uniid \
PONTE_DB=../../mcp-server/ponte-data.json \
node worker.js
```

## See it work

In another terminal, enqueue a task (via any connected Claude, or a tiny script):

```bash
cd ../../mcp-server
node -e "import('./src/store.js').then(async m=>{process.env.PONTE_DB='./ponte-data.json';const s=await m.createStore();console.log(await s.taskEnqueue('me',{flow:'uniid',title:'say hello',priority:1}))})"
```

The worker claims it, acts, completes it, and posts a result message back to the
`orchestrator`. Without an API key it runs a stub so you can watch the loop;
with a key, `act()` calls Claude.

## Make it yours

- Replace `act(task)` with your real logic (call tools, run a build, hit an API).
- Run several workers with different `PONTE_AGENT` names for a mesh.
- On a VPS, keep each worker alive with `pm2` or a systemd unit.
- For irreversible steps, enqueue an `APPROVE: …` task a human completes first.
