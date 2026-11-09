#!/usr/bin/env node
// Ponte — a shared context bus for Claude agents, exposed as an MCP server.
//
// Any MCP client (Claude Code, Claude Desktop, the Agent SDK, or your own API
// worker) connects over stdio and shares three things with every other client:
//   flows     — the living state of each workstream
//   messages  — an append-only log agents post to each other
//   tasks     — a work queue agents claim and complete
//
// Storage is pluggable (JSON file by default, Postgres when DATABASE_URL is set).

import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { ListToolsRequestSchema, CallToolRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import { createStore } from './store.js';

const ACTOR = process.env.PONTE_AGENT || 'anon'; // who this connection is, for the audit log
const store = await createStore();

const S = (o = {}) => ({ type: 'object', properties: o });
const str = (description) => ({ type: 'string', description });
const num = (description) => ({ type: 'number', description });

const TOOLS = [
  { name: 'ponte_flow_list', description: 'List every workstream (flow) and its current state.', inputSchema: S() },
  { name: 'ponte_flow_get', description: 'Get one flow by id.', inputSchema: S({ id: str('flow id') }), required: ['id'] },
  {
    name: 'ponte_flow_upsert',
    description: 'Create or update a flow. Only the fields you pass are changed. This is the shared "whiteboard" every agent reads.',
    inputSchema: S({
      id: str('stable slug, e.g. "uniid"'), title: str('human title'),
      status: str('active | paused | done'), origin: str('chat/agent of origin (title or link)'),
      last_step: str('what just got done'), next: str('next action'),
      outputs: { type: 'array', items: { type: 'string' }, description: 'files, artifacts, URLs produced' },
      location: str('where it lives: folder, repo, Cloudflare…'),
      links: { type: 'array', items: { type: 'string' } },
    }), required: ['id'],
  },
  {
    name: 'ponte_message_post',
    description: 'Post a message onto the bus for other agents. Leave "to" empty to broadcast.',
    inputSchema: S({ flow: str('flow id'), from: str('sender'), to: str('recipient agent, or empty to broadcast'), subject: str(''), body: str(''), correlation_id: str('ties a reply to a request') }),
    required: ['body'],
  },
  {
    name: 'ponte_message_poll',
    description: 'Read new messages since a cursor. Returns {messages, cursor}; pass the cursor back next time.',
    inputSchema: S({ flow: str('filter by flow'), to: str('filter by recipient (also returns broadcasts)'), since: num('last cursor (0 = from start)'), limit: num('max rows (default 100)') }),
  },
  {
    name: 'ponte_task_enqueue',
    description: 'Add a task to the shared queue for an autonomous agent to pick up later.',
    inputSchema: S({ flow: str('flow id'), title: str('short title'), payload: { type: 'object', description: 'arbitrary job data' }, priority: num('1=high … 9=low (default 5)'), max_attempts: num('retries before dead-letter (default 5)') }),
    required: ['title'],
  },
  {
    name: 'ponte_task_claim',
    description: 'Atomically claim the next pending task (highest priority, oldest first). Safe across many concurrent workers.',
    inputSchema: S({ flow: str('restrict to a flow'), agent: str('who is claiming'), lease_seconds: num('how long the claim is held (default 300)') }),
    required: ['agent'],
  },
  {
    name: 'ponte_task_complete',
    description: 'Finish a claimed task. status "failed" re-queues it until max_attempts, then dead-letters it.',
    inputSchema: S({ id: str('task id'), status: str('done | failed (default done)'), result: { type: 'object', description: 'output or error' } }),
    required: ['id'],
  },
  { name: 'ponte_task_list', description: 'List tasks, optionally by flow and/or status.', inputSchema: S({ flow: str(''), status: str('pending | in_progress | done | dead'), limit: num('') }) },
  { name: 'ponte_audit_tail', description: 'Read the tail of the append-only audit log (who did what, when).', inputSchema: S({ limit: num('default 50') }) },
];

const handlers = {
  ponte_flow_list: () => store.flowList(),
  ponte_flow_get: (a) => store.flowGet(a.id),
  ponte_flow_upsert: (a) => store.flowUpsert(ACTOR, a),
  ponte_message_post: (a) => store.messagePost(ACTOR, a),
  ponte_message_poll: (a) => store.messagePoll(a),
  ponte_task_enqueue: (a) => store.taskEnqueue(ACTOR, a),
  ponte_task_claim: (a) => store.taskClaim(ACTOR, a),
  ponte_task_complete: (a) => store.taskComplete(ACTOR, a),
  ponte_task_list: (a) => store.taskList(a),
  ponte_audit_tail: (a) => store.auditTail(a),
};

const server = new Server({ name: 'ponte', version: '0.1.0' }, { capabilities: { tools: {} } });

server.setRequestHandler(ListToolsRequestSchema, async () => ({
  tools: TOOLS.map(({ name, description, inputSchema, required }) => ({
    name, description, inputSchema: required ? { ...inputSchema, required } : inputSchema,
  })),
}));

server.setRequestHandler(CallToolRequestSchema, async (req) => {
  const fn = handlers[req.params.name];
  if (!fn) return { isError: true, content: [{ type: 'text', text: `unknown tool: ${req.params.name}` }] };
  try {
    const out = await fn(req.params.arguments || {});
    return { content: [{ type: 'text', text: JSON.stringify(out, null, 2) }] };
  } catch (e) {
    return { isError: true, content: [{ type: 'text', text: `error: ${e?.message || e}` }] };
  }
});

await server.connect(new StdioServerTransport());
process.stderr.write(`[ponte] bus online as "${ACTOR}" — ${process.env.DATABASE_URL ? 'postgres' : 'json:' + (process.env.PONTE_DB || './ponte-data.json')}\n`);
