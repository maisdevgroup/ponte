# Orchestrator pattern

One agent routes; specialists execute. All share the bus.

```
goal ─▶ orchestrator
          │  ponte_flow_upsert({id, status:"active"})
          │  split into steps
          ├─▶ ponte_task_enqueue({flow, title:"extract data", payload})      ─▶ agente-documentos
          ├─▶ ponte_task_enqueue({flow, title:"build portal page", payload}) ─▶ agente-uniid
          └─▶ ponte_task_enqueue({flow, title:"post update", payload})       ─▶ agente-instagram

each specialist (loop):
   t = ponte_task_claim({ agent: "agente-uniid" })
   …do the work…
   ponte_task_complete({ id: t.id, result })
   ponte_message_post({ flow, from:"agente-uniid", to:"orchestrator", subject:"done", body, correlation_id: t.id })

orchestrator (loop):
   ponte_message_poll({ to:"orchestrator", since: cursor })   # collect results
   when all steps done → ponte_flow_upsert({ id, status:"done", last_step, outputs })
```

Roles are just different `PONTE_AGENT` names and different system prompts. Add a
new specialist by giving it a name and pointing it at the same bus — nothing in
the core changes (the plugin pattern).

**Human gate:** for an irreversible step (send money, publish), enqueue a task
like `{ title: "APPROVE: publish post", payload }` that only a human marks
`done`; the specialist waits for it.
