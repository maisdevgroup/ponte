# Protocol

## Flow

```jsonc
{
  "id": "uniid",                 // stable slug, the key
  "title": "UniID",
  "status": "active",            // active | paused | done
  "origin": "chat: Gerenciamento Instagram",
  "last_step": "architecture blueprint shipped",
  "next": "point to the site repo",
  "outputs": ["https://…/artifact", "portal-prototype"],
  "location": "E:\\CLAUDE / Cloudflare Pages",
  "links": ["https://github.com/maisdevgroup/…"]
}
```

`ponte_flow_upsert` merges: pass only what changed; omitted fields are preserved.

## Message envelope

```jsonc
{
  "flow": "uniid",               // which workstream (optional)
  "from": "orchestrator",
  "to": "agente-uniid",          // omit / null = broadcast
  "subject": "deploy request",
  "body": "ship the portal to staging",
  "correlation_id": "req-7f3c"   // reply carries the same id
}
```

Reading is cursor-based:

```
poll = ponte_message_poll({ to: "agente-uniid", since: 0 })
# → { messages: [...], cursor: 42 }
# next call: ponte_message_poll({ to: "agente-uniid", since: 42 })
```

Broadcasts (`to` null) are delivered to every recipient filter.

## Task lifecycle

```
                         ponte_task_enqueue
                                 │
                                 ▼
                             ┌────────┐
                   ┌────────▶│ pending│
                   │         └───┬────┘
   failed &&       │   ponte_task_claim (atomic, leased)
   attempts<max    │             ▼
                   │        ┌───────────┐
                   └────────┤in_progress│
                            └───┬───┬───┘
            ponte_task_complete │   │ ponte_task_complete(status=failed,
              (status=done)     │   │   attempts==max)
                                ▼   ▼
                            ┌────┐ ┌────┐
                            │done│ │dead│   (dead-letter)
                            └────┘ └────┘
```

- **Claim** is atomic and leased (`lease_seconds`). A crashed worker's lease
  lets a reaper requeue the task (bring your own reaper, or re-enqueue manually).
- **Priority** is `1` (high) … `9` (low); ties break by insertion order.
- Every state change lands in `ponte_audit`.

## Identity & safety

- `PONTE_AGENT` names each connection in the audit log.
- Keep secrets and personal IDs **out** of flows and messages — the bus is shared
  operational state.
- Gate irreversible actions (payments, public posts) behind a human approval
  task rather than letting a worker do them unattended.
