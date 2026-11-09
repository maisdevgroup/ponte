// Minimal autonomous worker: claim → act → complete, forever.
//
// It connects to the Ponte bus as an MCP client and drains the task queue.
// The "act" step calls Claude when ANTHROPIC_API_KEY is set (and @anthropic-ai/sdk
// is installed); otherwise it runs a stub so you can see the loop work with no key.
//
//   npm install @modelcontextprotocol/sdk          # required
//   npm install @anthropic-ai/sdk                  # optional, for real work
//   PONTE_AGENT=agente-uniid PONTE_DB=../../mcp-server/ponte-data.json node worker.js
//
// Point PONTE_DB / DATABASE_URL at the SAME store the rest of your agents use.

import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const AGENT = process.env.PONTE_AGENT || 'worker';
const BUS = process.env.PONTE_BUS || new URL('../../mcp-server/src/index.js', import.meta.url).pathname;
const POLL_MS = Number(process.env.PONTE_POLL_MS || 3000);

// start the bus as a subprocess and speak MCP to it
const transport = new StdioClientTransport({
  command: 'node', args: [BUS],
  env: { ...process.env, PONTE_AGENT: AGENT },
});
const client = new Client({ name: `${AGENT}-worker`, version: '0.1.0' }, { capabilities: {} });
await client.connect(transport);

const call = async (name, args = {}) => {
  const r = await client.callTool({ name, arguments: args });
  const text = r.content?.[0]?.text ?? 'null';
  try { return JSON.parse(text); } catch { return text; }
};

// the actual work — replace with your own logic
async function act(task) {
  if (process.env.ANTHROPIC_API_KEY) {
    try {
      const { default: Anthropic } = await import('@anthropic-ai/sdk');
      const a = new Anthropic();
      const msg = await a.messages.create({
        model: process.env.PONTE_MODEL || 'claude-sonnet-4-5',
        max_tokens: 1024,
        messages: [{ role: 'user', content: `Task: ${task.title}\nPayload: ${JSON.stringify(task.payload)}` }],
      });
      return { ok: true, output: msg.content.map((c) => c.text).join('') };
    } catch (e) {
      return { ok: false, error: String(e?.message || e) };
    }
  }
  // stub so the loop is visible without a key
  return { ok: true, output: `stub handled "${task.title}"` };
}

let running = true;
process.on('SIGINT', () => { running = false; });
console.error(`[${AGENT}] draining tasks every ${POLL_MS}ms — Ctrl+C to stop`);

while (running) {
  const task = await call('ponte_task_claim', { agent: AGENT });
  if (!task) { await new Promise((r) => setTimeout(r, POLL_MS)); continue; }
  console.error(`[${AGENT}] claimed ${task.id} — ${task.title}`);
  const result = await act(task);
  await call('ponte_task_complete', { id: task.id, status: result.ok ? 'done' : 'failed', result });
  if (task.flow) {
    await call('ponte_message_post', {
      flow: task.flow, from: AGENT, to: 'orchestrator',
      subject: result.ok ? 'done' : 'failed', body: task.title, correlation_id: task.id,
    });
  }
  console.error(`[${AGENT}] ${result.ok ? 'done' : 'failed'} ${task.id}`);
}

await client.close();
