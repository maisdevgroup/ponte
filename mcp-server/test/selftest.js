// Minimal self-test for the storage layer (no MCP transport needed).
// Run: npm run selftest
import { createStore } from '../src/store.js';
import { rmSync } from 'node:fs';
import assert from 'node:assert';

process.env.PONTE_DB = './.selftest-data.json';
rmSync(process.env.PONTE_DB, { force: true });

const store = await createStore();

// flows
await store.flowUpsert('a', { id: 'uniid', title: 'UniID', next: 'ship it' });
await store.flowUpsert('b', { id: 'uniid', status: 'active' }); // partial update keeps title
const f = await store.flowGet('uniid');
assert.equal(f.title, 'UniID'); assert.equal(f.status, 'active'); assert.equal(f.next, 'ship it');

// messages + cursor
await store.messagePost('a', { flow: 'uniid', to: 'worker', subject: 'hi', body: 'start' });
let poll = await store.messagePoll({ to: 'worker', since: 0 });
assert.equal(poll.messages.length, 1);
poll = await store.messagePoll({ to: 'worker', since: poll.cursor });
assert.equal(poll.messages.length, 0); // nothing new after cursor

// tasks: enqueue → claim (atomic) → second claim gets nothing → complete
await store.taskEnqueue('a', { flow: 'uniid', title: 'build', priority: 1 });
const t1 = await store.taskClaim('w1', { agent: 'w1' });
assert.equal(t1.title, 'build'); assert.equal(t1.status, 'in_progress');
const t2 = await store.taskClaim('w2', { agent: 'w2' });
assert.equal(t2, null); // already claimed
const done = await store.taskComplete('w1', { id: t1.id, status: 'done', result: { ok: true } });
assert.equal(done.status, 'done');

// retry path
const r = await store.taskEnqueue('a', { title: 'flaky', max_attempts: 2 });
const c = await store.taskClaim('w1', { agent: 'w1' });
const back = await store.taskComplete('w1', { id: c.id, status: 'failed' });
assert.equal(back.status, 'pending'); // re-queued, attempts 1 < 2

const audit = await store.auditTail({ limit: 100 });
assert.ok(audit.length >= 6);

rmSync(process.env.PONTE_DB, { force: true });
console.log('selftest OK —', audit.length, 'audit entries');
