// Storage layer for the Ponte context bus.
//
// Two engines, same async interface:
//   - "json"     zero-dependency single-file store (default; great for local / a single agent host)
//   - "postgres" production store, enabled automatically when DATABASE_URL is set (needs: npm i pg)
//
// Everything that mutates state also appends to an append-only `audit` log.
// Writes are serialized through a tiny promise-chain mutex so concurrent tool
// calls on the JSON engine never interleave a read-modify-write.

import { readFile, writeFile, rename, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';

const nowISO = () => new Date().toISOString();

// ---------------------------------------------------------------- JSON engine
class JsonStore {
  constructor(file) {
    this.file = resolve(file);
    this.data = { flows: {}, messages: [], tasks: [], audit: [], seq: 0 };
    this._chain = Promise.resolve();
  }

  async init() {
    if (existsSync(this.file)) {
      this.data = JSON.parse(await readFile(this.file, 'utf8'));
      for (const k of ['flows', 'messages', 'tasks', 'audit']) this.data[k] ??= Array.isArray(this.data[k]) ? [] : {};
      this.data.seq ??= 0;
    } else {
      await mkdir(dirname(this.file), { recursive: true });
      await this._flush();
    }
    return this;
  }

  // run `fn` with exclusive access, then persist atomically
  _tx(fn) {
    this._chain = this._chain.then(async () => {
      const out = await fn();
      await this._flush();
      return out;
    });
    return this._chain;
  }

  async _flush() {
    const tmp = `${this.file}.${process.pid}.tmp`;
    await writeFile(tmp, JSON.stringify(this.data, null, 2));
    await rename(tmp, this.file); // atomic replace
  }

  _nextSeq() { return ++this.data.seq; }

  _audit(actor, action, ref) {
    this.data.audit.push({ seq: this._nextSeq(), ts: nowISO(), actor, action, ref });
  }

  // flows -------------------------------------------------------------------
  flowList() { return this._tx(() => Object.values(this.data.flows)); }
  flowGet(id) { return this._tx(() => this.data.flows[id] ?? null); }

  flowUpsert(actor, f) {
    return this._tx(() => {
      const prev = this.data.flows[f.id] ?? { id: f.id, created_at: nowISO() };
      const next = {
        ...prev,
        title: f.title ?? prev.title ?? f.id,
        status: f.status ?? prev.status ?? 'active',
        origin: f.origin ?? prev.origin ?? null,
        last_step: f.last_step ?? prev.last_step ?? null,
        next: f.next ?? prev.next ?? null,
        outputs: f.outputs ?? prev.outputs ?? [],
        location: f.location ?? prev.location ?? null,
        links: f.links ?? prev.links ?? [],
        updated_at: nowISO(),
      };
      this.data.flows[f.id] = next;
      this._audit(actor, 'flow_upsert', f.id);
      return next;
    });
  }

  // messages ----------------------------------------------------------------
  messagePost(actor, m) {
    return this._tx(() => {
      const msg = {
        seq: this._nextSeq(), id: randomUUID(), ts: nowISO(),
        flow: m.flow ?? null, from: m.from ?? actor, to: m.to ?? null,
        subject: m.subject ?? '', body: m.body ?? '',
        correlation_id: m.correlation_id ?? null,
      };
      this.data.messages.push(msg);
      this._audit(actor, 'message_post', msg.id);
      return msg;
    });
  }

  messagePoll({ flow, to, since = 0, limit = 100 }) {
    return this._tx(() => {
      const after = Number(since) || 0;
      const rows = this.data.messages.filter(x =>
        x.seq > after &&
        (flow ? x.flow === flow : true) &&
        (to ? (x.to === to || x.to === null) : true),
      ).slice(0, limit);
      const cursor = rows.length ? rows[rows.length - 1].seq : after;
      return { messages: rows, cursor };
    });
  }

  // tasks -------------------------------------------------------------------
  taskEnqueue(actor, t) {
    return this._tx(() => {
      const task = {
        seq: this._nextSeq(), id: randomUUID(), ts: nowISO(),
        flow: t.flow ?? null, title: t.title ?? '', payload: t.payload ?? {},
        priority: t.priority ?? 5, status: 'pending',
        agent: null, attempts: 0, max_attempts: t.max_attempts ?? 5,
        result: null, updated_at: nowISO(),
      };
      this.data.tasks.push(task);
      this._audit(actor, 'task_enqueue', task.id);
      return task;
    });
  }

  // atomically hand the next pending task to one agent
  taskClaim(actor, { flow, agent, lease_seconds = 300 }) {
    return this._tx(() => {
      const candidates = this.data.tasks
        .filter(x => x.status === 'pending' && (flow ? x.flow === flow : true))
        .sort((a, b) => a.priority - b.priority || a.seq - b.seq);
      const task = candidates[0];
      if (!task) return null;
      task.status = 'in_progress';
      task.agent = agent ?? actor;
      task.attempts += 1;
      task.lease_until = new Date(Date.now() + lease_seconds * 1000).toISOString();
      task.updated_at = nowISO();
      this._audit(agent ?? actor, 'task_claim', task.id);
      return task;
    });
  }

  taskComplete(actor, { id, status = 'done', result = null }) {
    return this._tx(() => {
      const task = this.data.tasks.find(x => x.id === id);
      if (!task) return null;
      if (status === 'failed' && task.attempts < task.max_attempts) {
        task.status = 'pending';          // retry
        task.agent = null; task.lease_until = null;
      } else {
        task.status = status === 'failed' ? 'dead' : 'done';
      }
      task.result = result;
      task.updated_at = nowISO();
      this._audit(actor, `task_${status}`, id);
      return task;
    });
  }

  taskList({ flow, status, limit = 100 }) {
    return this._tx(() => this.data.tasks
      .filter(x => (flow ? x.flow === flow : true) && (status ? x.status === status : true))
      .slice(-limit));
  }

  auditTail({ limit = 50 }) {
    return this._tx(() => this.data.audit.slice(-limit));
  }
}

// ------------------------------------------------------------ Postgres engine
// Thin adapter kept intentionally small; schema lives in schema/postgres.sql.
// Enabled when DATABASE_URL is set. Requires: npm i pg
class PostgresStore {
  constructor(url) { this.url = url; }
  async init() {
    let pg;
    try { pg = await import('pg'); }
    catch { throw new Error('DATABASE_URL is set but the "pg" package is not installed. Run: npm i pg'); }
    this.pool = new pg.default.Pool({ connectionString: this.url });
    return this;
  }
  async _audit(c, actor, action, ref) {
    await c.query('insert into ponte_audit(actor, action, ref) values($1,$2,$3)', [actor, action, ref]);
  }
  async flowList() { return (await this.pool.query('select * from ponte_flows order by updated_at desc')).rows; }
  async flowGet(id) { return (await this.pool.query('select * from ponte_flows where id=$1', [id])).rows[0] ?? null; }
  async flowUpsert(actor, f) {
    const c = await this.pool.connect();
    try {
      await c.query('begin');
      const { rows } = await c.query(
        `insert into ponte_flows(id,title,status,origin,last_step,next,outputs,location,links)
         values($1,$2,coalesce($3,'active'),$4,$5,$6,coalesce($7,'[]'::jsonb),$8,coalesce($9,'[]'::jsonb))
         on conflict(id) do update set
           title=coalesce(excluded.title,ponte_flows.title),
           status=coalesce(excluded.status,ponte_flows.status),
           origin=coalesce(excluded.origin,ponte_flows.origin),
           last_step=coalesce(excluded.last_step,ponte_flows.last_step),
           next=coalesce(excluded.next,ponte_flows.next),
           outputs=coalesce(excluded.outputs,ponte_flows.outputs),
           location=coalesce(excluded.location,ponte_flows.location),
           links=coalesce(excluded.links,ponte_flows.links),
           updated_at=now()
         returning *`,
        [f.id, f.title, f.status, f.origin, f.last_step, f.next,
         f.outputs ? JSON.stringify(f.outputs) : null, f.location,
         f.links ? JSON.stringify(f.links) : null]);
      await this._audit(c, actor, 'flow_upsert', f.id);
      await c.query('commit');
      return rows[0];
    } catch (e) { await c.query('rollback'); throw e; } finally { c.release(); }
  }
  async messagePost(actor, m) {
    const { rows } = await this.pool.query(
      `insert into ponte_messages(flow,"from","to",subject,body,correlation_id)
       values($1,$2,$3,$4,$5,$6) returning *`,
      [m.flow, m.from ?? actor, m.to, m.subject ?? '', m.body ?? '', m.correlation_id]);
    return rows[0];
  }
  async messagePoll({ flow, to, since = 0, limit = 100 }) {
    const { rows } = await this.pool.query(
      `select * from ponte_messages
       where seq > $1 and ($2::text is null or flow=$2) and ($3::text is null or "to"=$3 or "to" is null)
       order by seq asc limit $4`, [since, flow ?? null, to ?? null, limit]);
    return { messages: rows, cursor: rows.length ? rows[rows.length - 1].seq : Number(since) || 0 };
  }
  async taskEnqueue(actor, t) {
    const { rows } = await this.pool.query(
      `insert into ponte_tasks(flow,title,payload,priority,max_attempts)
       values($1,$2,$3,$4,$5) returning *`,
      [t.flow, t.title ?? '', JSON.stringify(t.payload ?? {}), t.priority ?? 5, t.max_attempts ?? 5]);
    return rows[0];
  }
  async taskClaim(actor, { flow, agent, lease_seconds = 300 }) {
    // SKIP LOCKED makes the claim safe across many concurrent workers
    const { rows } = await this.pool.query(
      `update ponte_tasks set status='in_progress', agent=$2, attempts=attempts+1,
         lease_until=now() + ($3 || ' seconds')::interval, updated_at=now()
       where id = (
         select id from ponte_tasks
         where status='pending' and ($1::text is null or flow=$1)
         order by priority asc, seq asc for update skip locked limit 1)
       returning *`, [flow ?? null, agent ?? actor, String(lease_seconds)]);
    return rows[0] ?? null;
  }
  async taskComplete(actor, { id, status = 'done', result = null }) {
    const { rows } = await this.pool.query(
      `update ponte_tasks set
         status = case when $2='failed' and attempts < max_attempts then 'pending'
                       when $2='failed' then 'dead' else 'done' end,
         agent = case when $2='failed' and attempts < max_attempts then null else agent end,
         result=$3, updated_at=now()
       where id=$1 returning *`, [id, status, result ? JSON.stringify(result) : null]);
    return rows[0] ?? null;
  }
  async taskList({ flow, status, limit = 100 }) {
    const { rows } = await this.pool.query(
      `select * from ponte_tasks where ($1::text is null or flow=$1)
       and ($2::text is null or status=$2) order by seq desc limit $3`,
      [flow ?? null, status ?? null, limit]);
    return rows;
  }
  async auditTail({ limit = 50 }) {
    return (await this.pool.query('select * from ponte_audit order by seq desc limit $1', [limit])).rows;
  }
}

export async function createStore() {
  if (process.env.DATABASE_URL) return new PostgresStore(process.env.DATABASE_URL).init();
  const file = process.env.PONTE_DB || './ponte-data.json';
  return new JsonStore(file).init();
}
