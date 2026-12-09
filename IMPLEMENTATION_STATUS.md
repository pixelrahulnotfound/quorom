# Implementation Status

This file tracks delivery against `handout.md` §18. An item is only checked when code exists
and there is evidence in this repository. Aspirational documentation does not count.

## Phase 0 — Foundation

| Epic | Status | Evidence / remaining work |
|---|---|---|
| E0.1 Repo restructure | Partial | Production services live in `apps/api`, `apps/worker`, `apps/cli`; shared logic in `packages/db`, `packages/agent-runtime`, `packages/taste`, `packages/a2a`. The legacy Forge/contest app (`apps/forge`, `apps/remote`) still exists for the original demo and has not been moved under `integrations/`. |
| E0.2 Postgres and migrations | Done | `infra/migrations/0001`–`0004` cover tenants, users, memberships, scoped hashed API keys, repos, org nodes, profiles/rules/exemplars, policies, PRs, review sessions, runs, stages, findings/evidence/feedback, suppressions, human reviews, usage, A2A tasks, agent cards, webhook deliveries, outbox, pg-boss jobs, and idempotency keys. `Database.migrate()` is advisory-locked and idempotent. RLS is enabled and forced; tenant transactions run as `quorum_app` via `SET LOCAL ROLE`. Integration test proves tenant B sees zero tenant A sessions. |
| E0.3 Auth and tenancy | Partial | Scoped, hashed API keys (`qk_…`), role checks (owner/admin/maintainer/reviewer/viewer), tenant resolution before data access, dev-only tenant header auth, signup token bootstrap, and production refusal of dev auth. OIDC browser sessions and SSO are **not implemented**. |
| E0.4 Observability baseline | Partial | Structured Fastify request logs, `/healthz`, dependency-aware `/readyz`, stage timings and usage persisted per run, audit log, metrics overview, and SSE status. No OpenTelemetry exporter, external error reporting, or dashboards yet. |

## Phase 1 — Review service

| Epic | Status | Evidence / remaining work |
|---|---|---|
| Deterministic-first engine | Done (reused) | Existing `packages/engine` pipeline is invoked by the worker; deterministic secret blocker verified end-to-end. |
| Hierarchical chain | Partial | Engine chain and personas are wired through the worker with an empty org model. Seeded org nodes, CODEOWNERS resolution, and taste-profile injection are not wired into production review creation yet. |
| Verifier / evidence gate | Partial | Engine grounding and evidence survive into findings and artifacts; production worker does not yet inject codegraph/context, so it records `codegraph` and `context` as degraded. |
| Queue and idempotency | Done | pg-boss topics, dedupe keys, per-run idempotent job enqueue, HTTP `Idempotency-Key` for review creation, and A2A idempotency. |
| API surface | Done (core) | `POST/GET /v1/reviews`, SSE events, artifact, cancel, findings/feedback, policies list/publish/simulate, repos, API keys, metrics, audit, signup, GitHub webhook, A2A card/send/stream/get/cancel. |
| Worker | Done (deterministic path) | Consumes `run-review`, runs engine, persists run result, findings, stages, usage, audit, and final verdict. LLM is optional via `LLM_ENABLED` + `LLM_API_KEY`. |
| CLI | Done (core) | `review`, `status`, `explain`, `policy simulate`, `auth`, `hook install`; contract exit codes and `--json`; `QUORUM_SKIP=1`; read-only review path. |

## Phase 2 — Taste profiles

| Epic | Status | Evidence / remaining work |
|---|---|---|
| Profile schema and consent | Done | `quorum.taste/2` schema, consent gate, attribution gate, evidence-required approved rules. |
| Mining and ranking | Done (deterministic) | Bot/noise/duplicate filtering, 800-item cap, category classification, contradiction penalty, confidence formula, rule ranking, prompt budget (12 rules / 5 exemplars / 12k chars), and one-step severity bound with no taste-only blocker. |
| Persistence + mining job | Partial | Store methods and `mine-profile` topic exist; the GitHub history walker and the worker handler that writes mined versions are **not implemented**. |
| Evaluation | Partial | Agreement/false-positive/acceptance metrics implemented and unit-tested; no production feedback loop or nightly evaluation job yet. |

## Phase 3 — Integrations

| Epic | Status | Evidence / remaining work |
|---|---|---|
| GitHub webhook | Partial | HMAC verification, delivery dedupe, installation→tenant lookup, and unauthenticated/public diff fetch. GitHub App JWT, installation tokens, check runs, and review publishing are **not implemented**. |
| A2A 1.0 | Done (core) | Agent card, JSON-RPC methods, `quorum.review/1` artifact, task lifecycle, SSE replay/heartbeat, idempotency, `tasks/get`, `tasks/cancel`. |
| OpenCode runtime | Partial | Bridge client contract exists with session/review/cancel/trace endpoints; no deployed OpenCode server or worker wiring yet. |
| Codegraph / DeepWiki / Jira / Confluence | Not started | Engine ports exist; production adapters and indexing are absent, so reviews run degraded. |
| Web dashboard | Demo | `apps/web` (Vite) and the Forge hub render demo reviews: risk, chain, findings, brief, artifacts. The self-hosted API dashboard is not built. |

## Verification

Commands run successfully:

```bash
pnpm -r typecheck
pnpm -r test
TEST_DATABASE_URL='postgres://quorum:quorum-local@localhost:5432/quorum' pnpm --filter @quorum/db test
```

Manual end-to-end against local Postgres:

1. Started API + worker with dev auth.
2. Bootstrapped tenant via `/v1/signup`.
3. `POST /v1/reviews` with a secret-bearing diff → worker persisted a blocker, verdict `block`,
   degraded `codegraph,context,llm`, and `quorum.review/1` artifact.
4. CLI returned exit code `2` and the artifact.
5. A2A `message/send` returned `completed` with a `block` artifact.
6. Repeated `POST /v1/reviews` with the same `Idempotency-Key` returned the same review id.

## Current constraints and honest gaps

- External credentials are unavailable: GitHub App registration/private key, hosted LLM keys,
  public HTTPS staging, OIDC provider, and OpenCode server are unverified.
- Production worker intentionally runs degraded without codegraph/context/taste wiring.
- `apps/remote` still contains in-memory/fixture paths and is **not** the production entrypoint.
- Database access uses `pg` with hand-written SQL; `drizzle-orm` is installed but not adopted.
- Signup is not transactional across tenant/user/API-key creation; a failure can leave a tenant
  without an owner. Duplicate slugs now return `409`.
- `WORKER_CONCURRENCY` is not applied by the pg-boss adapter (batch size is fixed at 1).
- No Docker production image/compose service for api/worker, no CI workflow, no web dashboard.
- No rate-limit persistence (in-process fixed window only) and no distributed cache.
