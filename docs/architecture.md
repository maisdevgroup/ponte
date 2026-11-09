# Architecture

Ponte is deliberately small: one bus, three primitives, pluggable storage. The
value is the *contract*, not the code size.

## Primitives

- **Flow** — a workstream with durable state: `status`, `last_step`, `next`,
  `outputs`, `location`. This is the shared whiteboard. Idempotent upsert: an
  agent writes only the fields it knows.
- **Message** — an append-only note from one agent to another (or broadcast).
  Carries a `correlation_id` so a reply can be tied to a request.
- **Task** — a unit of work on a queue. An agent **claims** it atomically, does
  it, and **completes** it. Failures re-queue until `max_attempts`, then
  dead-letter.
- **Audit** — every mutation is appended here, never edited.

## Maturity levels

You can adopt as much as you need:

1. **Shared state** — chats read `ponte_flow_list` at start and `ponte_flow_upsert`
   at end. Instant continuity between conversations. (Human-driven.)
2. **Triggers** — a scheduled worker polls `ponte_task_claim`; webhooks (WhatsApp,
   Instagram, a DB row) call `ponte_task_enqueue`. The system now acts without a
   chat being opened.
3. **Agent mesh** — named agents with roles (orchestrator + specialists) pass work
   through tasks and messages. The orchestrator decomposes a goal and routes it.
4. **Governed autonomy** — scoped permissions per agent, a human gate on
   irreversible actions, the append-only audit as the trail, retries and
   dead-letter for resilience.

## Where autonomy lives

```
            interactive                         autonomous
   ┌───────────────────────────┐   ┌──────────────────────────────┐
   │ Claude Code / Desktop chat │   │ worker (Agent SDK / API)      │
   │  calls ponte_* via MCP     │   │  loop: claim → act → complete │
   └──────────────┬────────────┘   └───────────────┬──────────────┘
                  └─────────────┬──────────────────┘
                                ▼
                        ┌──────────────┐
                        │   ponte-bus   │   (same bus, same data)
                        └──────┬───────┘
                      json file │ postgres
```

A chat gives you *interactive* continuity. A worker running on a schedule or a
VPS gives you *autonomy*. They are the same bus with two kinds of client, which
is the whole point: a person starts something in a chat and a robot can finish
it later.

## Design choices

- **MCP as the interface** so the bus is portable across every Claude surface
  without custom glue.
- **Idempotent flow upsert** so concurrent writers don't clobber each other's fields.
- **`FOR UPDATE SKIP LOCKED`** (Postgres) so many workers claim tasks without
  double-processing.
- **Storage behind one interface** so local (JSON) and production (Postgres) are
  the same code path.
