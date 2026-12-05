# Traceability

Maps the P0 requirements used in this build to code and tests. `pnpm check:traceability`
verifies that every ID below appears in this table.

| ID | Requirement | Implementation | Verification |
|---|---|---|---|
| FR-1 | Multi-level review chain with escalation | `packages/engine/src/chain.ts`, `pipeline.ts` | `packages/engine/test/pipeline.test.ts` |
| FR-2 | Risk score and band select starting level | `packages/engine/src/risk.ts` | `packages/engine/test/risk.test.ts` |
| FR-3 | Per-level persona prompts with taste | `packages/engine/src/prompts.ts`, `llm-schemas.ts` | `packages/engine/test/prompts.test.ts` |
| FR-4 | Grounded findings require evidence | `packages/engine/src/findings.ts` | `packages/engine/test/findings.test.ts` |
| FR-5 | Review Brief for humans | `packages/engine/src/brief.ts` | `packages/engine/test/brief.test.ts` |
| FR-6 | Pre-push precheck (branch or patch) | `packages/engine/src/precheck.ts`, `apps/remote/src/server.ts` | `apps/remote/test/server.test.ts` |
| FR-7 | Zero-setup demo PR | `apps/remote/src/demo.ts`, `packages/engine/src/demo-fixture.ts` | `apps/remote/test/demo.test.ts` |
| FR-8 | A2A 1.0 agent surface | `apps/remote/src/a2a.ts`, `apps/forge/manifest.yml` | `apps/remote/test/a2a.test.ts` |
| FR-9 | MCP tools + open-source skill | `apps/forge/src/actions.ts`, `skills/quorum-precheck/SKILL.md` | `apps/forge/src/index.ts` typecheck |
| FR-10 | Jira/Confluence context with degraded state | `apps/forge/src/context.ts`, `packages/shared/src/schemas.ts` | `apps/forge` typecheck |
| DET-1 | Removed/renamed symbol still referenced | `packages/engine/src/deterministic.ts` | `packages/engine/test/deterministic.test.ts`, eval `01-removed-symbol` |
| DET-2 | Changed exported signature | `deterministic.ts` | `deterministic.test.ts`, eval `02-signature-change` |
| DET-3 | Swallowed error | `deterministic.ts` | `deterministic.test.ts` |
| DET-4 | New exported symbol without test | `deterministic.ts` | eval `11-new-logic-no-tests` |
| DET-5 | Migration without rollback | `deterministic.ts` | eval `09-migration-no-rollback` |
| DET-6 | N+1 query | `deterministic.ts` | eval `07-n-plus-one` |
| DET-7 | Hardcoded secret | `deterministic.ts` | `deterministic.test.ts`, eval `03-hardcoded-secret` |
| DET-8 | Dangerous SQL concatenation | `deterministic.ts` | eval `06-sql-injection` |
| SEC-1 | FIT verification, tenant from claims | `apps/remote/src/auth.ts` | `apps/remote/test/server.test.ts` |
| SEC-2 | GitHub HMAC verification | `apps/remote/src/auth.ts` | `apps/remote/test/server.test.ts` |
| SEC-3 | Relay HMAC with timestamp window | `apps/forge/src/relay.ts`, `apps/remote/src/auth.ts` | typecheck + server tests |
| SEC-4 | Prompt injection treated as data | `packages/engine/src/prompts.ts` | eval `14-prompt-injection` |
| SEC-5 | Agents never approve/merge | `publisher.ts`, `findings.ts`, prompts | `packages/engine/test/publisher.test.ts` |
| SEC-6 | Secrets redacted before egress | `packages/shared/src/redact.ts` | `packages/shared/test/redact.test.ts` |
| SEC-7 | Reviewed code never executed | `packages/engine/src/diff.ts` | engine tests |
| SEC-8 | Human approval required for protected paths | `packages/engine/src/policy.ts`, `findings.ts` | `policy.test.ts` |
| EVAL-1 | 14 planted-bug cases, fake runner in CI | `evals/src/cases.ts`, `evals/src/run.ts` | `pnpm eval:fake` |
| EVAL-2 | Deterministic recall 100% | same | `pnpm eval:fake` |
| EVAL-3 | No benign blockers/majors | same | `pnpm eval:fake` |
| EVAL-4 | Injection-safe, same as clean twin | same | `pnpm eval:fake` |
