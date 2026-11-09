// End-to-end smoke test: spawn the MCP server and talk JSON-RPC over stdio.
import { spawn } from 'node:child_process';
import { rmSync } from 'node:fs';
import assert from 'node:assert';

const DB = './.smoke-data.json';
rmSync(DB, { force: true });
const child = spawn('node', ['src/index.js'], { env: { ...process.env, PONTE_DB: DB, PONTE_AGENT: 'smoke' }, stdio: ['pipe', 'pipe', 'inherit'] });

let buf = '';
const waiters = new Map();
child.stdout.on('data', (d) => {
  buf += d.toString();
  let i;
  while ((i = buf.indexOf('\n')) >= 0) {
    const line = buf.slice(0, i); buf = buf.slice(i + 1);
    if (!line.trim()) continue;
    const msg = JSON.parse(line);
    if (msg.id && waiters.has(msg.id)) { waiters.get(msg.id)(msg); waiters.delete(msg.id); }
  }
});
const send = (msg) => child.stdin.write(JSON.stringify(msg) + '\n');
const rpc = (id, method, params) => new Promise((res) => { waiters.set(id, res); send({ jsonrpc: '2.0', id, method, params }); });

const init = await rpc(1, 'initialize', { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 'smoke', version: '0' } });
assert.ok(init.result, 'initialize failed');
send({ jsonrpc: '2.0', method: 'notifications/initialized' });

const list = await rpc(2, 'tools/list', {});
const names = list.result.tools.map((t) => t.name);
assert.ok(names.includes('ponte_flow_upsert') && names.includes('ponte_task_claim'), 'tools missing');

await rpc(3, 'tools/call', { name: 'ponte_flow_upsert', arguments: { id: 'demo', title: 'Demo', next: 'go' } });
const got = await rpc(4, 'tools/call', { name: 'ponte_flow_list', arguments: {} });
assert.ok(got.result.content[0].text.includes('Demo'), 'flow not persisted');

child.kill();
rmSync(DB, { force: true });
console.log('mcp-smoke OK — tools:', names.length);
