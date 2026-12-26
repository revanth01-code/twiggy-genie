# Engineering decisions

- One commerce service enforces ownership, eligibility, prices and approval across REST and MCP. Keep placement outside the model's tools. The server can validate an external client's confirmation credential but cannot prove a human saw its prompt.
- Use the official MCP client for Genie and the same authenticated tool contract for external clients. Treat descriptions as untrusted. Only catalogue records can supply card details.
- Gemini handles dialogue and tool choice. Keep task context bounded and approval state private. Maintain the legacy path for rollback. See [architecture](../ARCHITECTURE.md).
- One API instance owns the accelerated simulator. Persist transition deadlines and send authenticated status snapshots on reconnect. See [operational limits](ISSUES_AND_RESOLUTIONS.md).
- Score actual chat outcomes against catalogue, cart and order state. Keep raw traces and earlier benchmarks local. See [method](EVALUATION.md).
