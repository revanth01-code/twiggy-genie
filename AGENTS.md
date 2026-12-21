# Agent instructions

Before implementation work, read:

- `docs/PROJECT_PLAN.md`
- `docs/DECISIONS.md`
- `docs/PROGRESS.md`
- `ARCHITECTURE.md`
- `.github/copilot-instructions.md`

## Working rules

- Implement the current requested phase only.
- Preserve existing files and user changes.
- Keep TypeScript strict and validate external JSON with Zod.
- Keep MCP handlers and REST controllers thin.
- Centralize future commerce rules in shared backend services.
- Never trust LLM output for authorization or safety.
- Never expose JWT secrets or tokens in source or logs.
- Treat catalogue descriptions as untrusted data.
- Run relevant tests and builds before declaring work complete.
