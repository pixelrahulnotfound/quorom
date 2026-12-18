# Implementation Status

This file tracks delivery against `handout.md` §18. An item is only checked when code exists
and there is evidence in this repository. Aspirational documentation does not count.

## Phase 0 — Foundation

| Epic | Status | Evidence / remaining work |
|---|---|---|
| E0.1 Repo restructure | Partial | Production services live in `apps/api`, `apps/worker`, `apps/cli`; shared logic in `packages/db`, `packages/agent-runtime`, `packages/taste`, `packages/a2a`. The legacy Forge/contest app (`apps/forge`, `apps/remote`) still exists for the original demo and has not been moved under `integrations/`. |
| E0.2 Postgres and migrations | Done | `infra/migrations/0001`–`0010` cover tenants, users, memberships, scoped hashed API keys, repos, org nodes, profiles/rules/exemplars, policies, PRs, review sessions, runs, stages, findings/evidence/feedback, suppressions, human reviews, usage, A2A tasks, agent cards, webhook deliveries, outbox, pg-boss jobs, idempotency keys, launch accounts/billing/BYOK, PR references, data deletion schedules, retention, and GitHub API budgets. `Database.migrate()` is advisory-locked and idempotent. RLS is enabled and forced; tenant transactions run as `quorum_app` via `SET LOCAL ROLE`. Integration test proves tenant B sees zero tenant A sessions. |
| E0.3 Auth and tenancy | Partial | Scoped, hashed API keys (`qk_…`), GitHub OAuth, hashed server-side browser sessions, workspace creation/selection, invites, role changes, tenant resolution, dev-only tenant header auth, and production refusal of dev auth are implemented. New OAuth users can create their first workspace through `/onboarding`; real OAuth credentials and live identity flow remain unverified; SSO is not implemented. |
| E0.4 Observability baseline | Partial | Structured Fastify request logs, `/healthz`, dependency-aware `/readyz`, stage timings and usage persisted per run, audit log, metrics overview, and SSE status. No OpenTelemetry exporter, external error reporting, or dashboards yet. |

## Phase 1 — Review service

| Epic | Status | Evidence / remaining work |
|---|---|---|
| Deterministic-first engine | Done (reused) | Existing `packages/engine` pipeline is invoked by the worker; deterministic secret blocker verified end-to-end. |
| Hierarchical chain | Partial | Engine chain and personas are wired through the worker with an empty org model. Seeded org nodes, CODEOWNERS resolution, and taste-profile injection are not wired into production review creation yet. |
| Verifier / evidence gate | Partial | Engine grounding and evidence survive into findings and artifacts; production worker does not yet inject codegraph/context, so it records `codegraph` and `context` as degraded. |
| Queue and idempotency | Partial | pg-boss topics, configurable worker concurrency/retries, exponential backoff, a review dead-letter queue, per-run idempotent enqueue, HTTP `Idempotency-Key`, and A2A idempotency exist. Cancellation propagates into active model requests. A PostgreSQL integration test now forces a retry, verifies dead-letter routing, and confirms a finding is persisted once. Hosted load/crash recovery remains unverified. |
| API surface | Done (core) | `POST/GET /v1/reviews`, SSE events, artifact, cancel, findings/feedback, policies list/publish/simulate, repos, API keys, metrics, audit, signup, GitHub webhook, A2A card/send/stream/get/cancel. |
| Worker | Done (deterministic path) | Consumes `run-review`, runs engine, persists run result, findings, stages, usage, audit, and final verdict. Tenant-owned encrypted BYOK keys enable optional LLM explanations; cancellation aborts active model requests. |
| CLI | Done (core) | `review`, `status`, `explain`, `policy simulate`, `auth`, `hook install`; contract exit codes and `--json`; `QUORUM_SKIP=1`; read-only review path. |

## Phase 2 — Taste profiles

| Epic | Status | Evidence / remaining work |
|---|---|---|
| Profile schema and consent | Done | `quorum.taste/2` schema, consent gate, attribution gate, evidence-required approved rules. |
| Mining and ranking | Done (deterministic) | Bot/noise/duplicate filtering, 800-item cap, category classification, contradiction penalty, confidence formula, rule ranking, prompt budget (12 rules / 5 exemplars / 12k chars), and one-step severity bound with no taste-only blocker. |
| Persistence + mining job | Partial | API consent and mining routes enqueue a deduplicated `mine-profile` job; the worker walks selected repositories, distills comments into evidence-backed draft rules/exemplars, and stores versioned results. Person-scoped mining requires explicit consent, and revocation deletes active and draft versions plus their evidence. Owner review/approval UI and injection of active profiles into production reviews remain. |
| Evaluation | Partial | Agreement/false-positive/acceptance metrics implemented and unit-tested; no production feedback loop or nightly evaluation job yet. |

## Phase 3 — Integrations

| Epic | Status | Evidence / remaining work |
|---|---|---|
| GitHub App and webhook | Partial | Shared GitHub App JWT/installation-token client, HMAC verification, delivery dedupe, installation→tenant linking, repo sync, PR review enqueue, check runs, inline review and summary comment publication are implemented. Suspended installations are blocked from new reviews and publishing; the production console shows install status, synced repositories, a setup checklist, and a real repository selector. Live GitHub credentials and real PR acceptance are **not verified**. |
| A2A 1.0 | Done (core) | Agent card, JSON-RPC methods, `quorum.review/1` artifact, task lifecycle, SSE replay/heartbeat, idempotency, `tasks/get`, `tasks/cancel`. |
| OpenCode runtime | Partial | Bridge client contract exists with session/review/cancel/trace endpoints; no deployed OpenCode server or worker wiring yet. |
| Codegraph / DeepWiki / Jira / Confluence | Not started | Engine ports exist; production adapters and indexing are absent, so reviews run degraded. |
| Web dashboard | Partial | The Vite console now calls production API routes for sessions, workspaces, runs, policies, metrics, settings, billing and GitHub integration. Verify every page with a real tenant and live deployment; the Forge hub remains demo-oriented. |

## Verification

Commands run successfully:

```bash
pnpm -r typecheck
pnpm -r test
TEST_DATABASE_URL='postgres://quorum:quorum-local@localhost:5432/quorum' pnpm --filter @quorum/db test
pnpm check:traceability
pnpm build:web
docker build -f apps/api/Dockerfile -t quorum-api .
docker build -f apps/worker/Dockerfile -t quorum-worker .
```

Manual end-to-end against local Postgres:

1. Started API + worker with dev auth.
2. Browser-session path verified: `POST /v1/auth/dev-login` cookie → `POST /v1/workspaces` →
   `GET /v1/selftest` returned `store`/`queue` ready.
3. `POST /v1/reviews` with a secret-bearing diff → worker persisted a blocker, verdict `block`,
   degraded `codegraph,context,llm`, and `quorum.review/1` artifact.
4. CLI returned exit code `2` and the artifact.
5. A2A `message/send` returned `completed` with a `block` artifact.
6. Repeated `POST /v1/reviews` with the same `Idempotency-Key` returned the same review id.
7. `apps/api` image boots under `NODE_ENV=production` with dev auth disabled, runs migrations,
   and passes `/healthz`. `apps/worker` image builds from the same lockfile.

## Current constraints and honest gaps

- External credentials are unavailable: GitHub App registration/private key, GitHub OAuth app,
  Stripe account, public HTTPS staging, and OpenCode server are unverified. Tenant model keys are
  stored encrypted and used through BYOK when the LLM feature flag is enabled.
- Production worker intentionally runs degraded without codegraph/context/taste wiring.
- `apps/remote` is the hosted Forge Remote entrypoint (Render free tier at
  `https://quorum-remote-pixelrahul.onrender.com`) with verified Forge Invocation Tokens,
  in-memory/file-backed demo state with lazy tenant recovery, and fixture GitHub/LLM adapters;
  it is not the Postgres/pg-boss production path, which remains `apps/api` + `apps/worker`.
- Database access uses `pg` with hand-written SQL; `drizzle-orm` is installed but not adopted.
- Workspace creation now atomically creates the tenant, owner membership, and trial subscription;
  session selection and audit logging happen after that transaction. Duplicate slugs return `409`.
- Workspace deletion supports a durable 30-day grace period, owner cancellation, and worker purge;
  daily tenant-configured finding/exemplar retention runs through pg-boss. Postgres integration
  coverage passed against an isolated local PostgreSQL 18.3 cluster.
- Docker images and an `app` compose profile exist; `apps/remote` is live on Render free for the
  Forge app, but there is no managed deployment, secret manager, TLS ingress, autoscaling, or
  backup/restore drill for the production control plane.
- No external tracing/error reporting/alerting or third-party security review has been completed.
- Distributed rate-limit counters use Postgres. GitHub API budget tracking is persisted and
  enforced per installation, but has not been validated against a live GitHub rate-limit event.
