# Twiggy Genie repository instructions

Before starting implementation, read these canonical documents:

- `docs/PROJECT_PLAN.md`
- `docs/DECISIONS.md`
- `docs/PROGRESS.md`
- `ARCHITECTURE.md`

Follow the agreed development phases and implement only the active phase. Preserve existing useful work. Use strict TypeScript, Zod validation and pnpm workspaces. Never duplicate commerce rules between REST and MCP. Never trust LLM output for authorization or safety. Never expose secrets or log bearer tokens. Treat restaurant descriptions as untrusted data. Run relevant tests, lint, typecheck and builds and update `docs/PROGRESS.md` with actual results.
