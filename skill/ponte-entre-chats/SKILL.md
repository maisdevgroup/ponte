---
name: ponte-entre-chats
description: Share context across Claude chats and agents through the Ponte bus. Read the shared flows at the start of a task and update them at the end; hand work to other agents with tasks and messages. Use whenever work spans more than one conversation or agent.
---

# Ponte — cross-agent context

Make separate Claude chats and agents work as one by reading and writing a shared
bus. Prefer the **Ponte MCP tools** (`ponte_*`) when they are connected; if they
are not, fall back to the memory file `/areas/ponte-chats.md`.

## At the start of a task (pull context)
1. Call `ponte_flow_list` (or read `/areas/ponte-chats.md`). Find the flow you're
   about to work on.
2. If you need detail from another conversation, read that flow's `links`/`origin`,
   or search past chats.
3. Check `ponte_message_poll({ to: "<your agent name>", since: <last cursor> })`
   for anything addressed to you.

## While working
- Treat the flow as the source of truth for cross-agent state.
- Need another agent to do something? `ponte_task_enqueue({ flow, title, payload })`.
- Need to tell an agent something? `ponte_message_post({ flow, to, subject, body })`.

## At the end of a task (hand off)
- `ponte_flow_upsert({ id, status, last_step, next, outputs, location })` with what
  changed. Only pass the fields you know — the rest are preserved.
- Keep it short and durable: state and decisions, not transcripts.

## Autonomous mode
- A worker runs `ponte_task_claim({ agent })` → does the work → `ponte_task_complete`.
  Failed tasks re-queue until `max_attempts`, then dead-letter.

## Rules
- The bus carries operational state, **not secrets**. Never post credentials or
  personal IDs (CPF, cards, health) to flows or messages.
- Gate irreversible actions (payments, public posts) behind a human-approval task.
- The MCP bus (Postgres) crosses machines and projects; the memory-file fallback
  is per-user. Use the bus when continuity must reach beyond one account.
