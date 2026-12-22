# Twiggy Genie repository instructions

Before starting implementation, read these canonical documents:

- `docs/PROJECT_PLAN.md`
- `docs/DECISIONS.md`
- `docs/PROGRESS.md`
- `ARCHITECTURE.md`

Follow the agreed development phases and implement only the active phase. Preserve existing useful work. Use strict TypeScript, Zod validation and pnpm workspaces. Never duplicate commerce rules between REST and MCP. Never trust LLM output for authorization or safety. Never expose secrets or log bearer tokens. Treat restaurant descriptions as untrusted data. Run relevant tests, lint, typecheck and builds and update `docs/PROGRESS.md` with actual results.

## Mandatory engineering quality

Use root-cause analysis before fixing failures. Implement permanent solutions, not temporary suppressions. Never disable tests, weaken assertions, use unsafe TypeScript escapes, suppress legitimate lint errors or bypass safety. Preserve dependency compatibility and lockfiles. Keep database mutations transactional and race-safe. For every significant bug, reproduce it, fix the root cause, add a regression test and verify previously working behavior.

Maintain `docs/ISSUES_AND_RESOLUTIONS.md` for significant issues. Reference that log before new implementation work and update it with actual resolved or unresolved verification outcomes.
