-- Ponte context bus — Postgres / Supabase schema.
-- Enable by setting DATABASE_URL for the MCP server (and: npm i pg).

create extension if not exists pgcrypto;  -- for gen_random_uuid()

-- Workstreams: the shared "whiteboard" every agent reads and updates.
create table if not exists ponte_flows (
  id          text primary key,
  title       text,
  status      text default 'active',        -- active | paused | done
  origin      text,                          -- chat/agent of origin
  last_step   text,
  next        text,
  outputs     jsonb default '[]'::jsonb,
  location    text,                          -- folder, repo, Cloudflare…
  links       jsonb default '[]'::jsonb,
  created_at  timestamptz default now(),
  updated_at  timestamptz default now()
);

-- Append-only message log between agents.
create table if not exists ponte_messages (
  seq            bigserial primary key,
  id             uuid default gen_random_uuid(),
  flow           text,
  "from"         text,
  "to"           text,                        -- null = broadcast
  subject        text default '',
  body           text default '',
  correlation_id text,
  ts             timestamptz default now()
);
create index if not exists ponte_messages_poll on ponte_messages (seq);
create index if not exists ponte_messages_to on ponte_messages ("to", seq);

-- Shared work queue.
create table if not exists ponte_tasks (
  seq          bigserial,
  id           uuid primary key default gen_random_uuid(),
  flow         text,
  title        text default '',
  payload      jsonb default '{}'::jsonb,
  priority     int default 5,                 -- 1 high … 9 low
  status       text default 'pending',        -- pending | in_progress | done | dead
  agent        text,
  attempts     int default 0,
  max_attempts int default 5,
  lease_until  timestamptz,
  result       jsonb,
  ts           timestamptz default now(),
  updated_at   timestamptz default now()
);
create index if not exists ponte_tasks_claim on ponte_tasks (status, priority, seq);

-- Who did what, when — never updated, only appended.
create table if not exists ponte_audit (
  seq    bigserial primary key,
  actor  text,
  action text,
  ref    text,
  ts     timestamptz default now()
);
