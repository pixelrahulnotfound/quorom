# Product Roadmap Status

Snapshot of the repository against [`product_roadmap.md`](../product_roadmap.md), based on the
current worktree. “Implemented” means a code path exists; it does not imply production deployment
or external acceptance criteria have been met. Several files in this snapshot are uncommitted.

## Existing product foundation

| Area | Current implementation | Evidence |
|---|---|---|
| Review engine | Deterministic checks, risk, chain, policy and evidence-backed results | `packages/engine`, `packages/taste` |
| Production service | Fastify API, Postgres/RLS store, pg-boss worker, API keys, A2A and CLI | `apps/api`, `apps/worker`, `packages/db`, `apps/cli` |
| GitHub | Shared App JWT/installation client, signed webhook handling, PR review enqueue, check/review/comment publishing | `packages/github`, `apps/api/src/github-webhooks.ts`, `apps/worker/src/publish.ts` |
| Accounts | GitHub OAuth, hashed server sessions, workspaces, invitations, member roles and session revocation | `apps/api/src/account.ts`, migrations `0005`–`0006` |
| Dashboard | Auth-aware production API client and console pages for runs, policies, metrics, integrations and settings | `apps/web/src/api.ts`, `apps/web/src/pages/app` |
| Monetization and BYOK | Plan definitions, trial initialization, Stripe Checkout/Portal/webhooks, usage and entitlement checks; tenant keys are encrypted at rest, managed in settings, decrypted by the API only for masked display, and decrypted by the worker for model calls. BYOK supports Anthropic, OpenAI and configured compatible endpoints | `packages/shared/src/plans.ts`, `apps/api/src/billing*`, `apps/worker/src/index.ts`, migration `0007` |
| Operations baseline | API/worker Dockerfiles, local Compose, health/readiness routes, DB-backed rate-limit counters | `apps/api/Dockerfile`, `apps/worker/Dockerfile`, `infra/docker-compose.yml` |

## P0 delivery map

| Item | Status | Remaining evidence or work |
|---|---|---|
| P0-1 Backend convergence | **Mostly implemented** | Production web client no longer calls `/v1/demo/*`; the docs page labels its legacy demo commands. CI now typechecks/tests the production API/worker/web/CLI and their dependencies, while Docker builds API/worker images. `apps/remote` remains available as a separate demo. |
| P0-2 GitHub App | **Code implemented and failure behavior tested; live acceptance blocked** | App credentials and a real PR are needed to verify installation tokens, check runs, inline review and summary publication. A worker test forces check-run and inline-review failures and verifies they are recorded as degraded while summary publication continues. |
| P0-3 Install lifecycle | **Partial; persistence paths integration tested** | Signed setup state, install linking, suspension/uninstall, repo sync and selection exist. Suspended installations no longer enqueue or publish reviews, and the console shows the paused state. Postgres tests verify installation association, suspension, repo removal and uninstall across separate database clients. A `check_run.rerequested` event now reuses the existing check run for a fresh review, with a unit test proving association precedes enqueue. Live GitHub add/reinstall events remain unverified. |
| P0-4 Hosted deployment | **Partial** | Images and local Compose exist. No hosted HTTPS staging, managed secret setup, object-storage integration, deploy/migration procedure or autoscaling configuration is present. |
| P0-5 Accounts and teams | **Mostly implemented; workspace creation atomic** | GitHub OAuth, sessions, workspace creation/switching, invites and role changes exist. Tenant, owner membership and trial subscription are created in one transaction. Requires configured OAuth credentials and end-to-end identity verification. |
| P0-6 Production dashboard | **Mostly implemented; pagination added** | Dashboard calls production endpoints and has real run/policy/metrics/settings/integration data paths. Run history now uses tenant-scoped keyset pagination and exposes a load-more control. Verify every page's loading, empty and error states against a live tenant. |
| P0-7 Billing | **Partial; subscription ordering hardened** | Checkout, portal, Stripe event processing, trials, seat input, usage and review entitlement checks exist. A regression test verifies a late checkout completion preserves the subscription event's status and seat count. Tenant BYOK flows through the production worker and settings UI. Real Stripe acceptance, invoices/tax/dunning behavior and live seat reconciliation remain incomplete or unverified. |
| P0-8 Queue reliability | **Implemented and Postgres integration verified** | pg-boss concurrency, total-attempt limits, exponential retry, review dead-letter routing and visibility, idempotent persistence, and cancellation propagation into active LLM requests are covered by unit/integration tests. A local PostgreSQL 18.3 run verified forced retry, terminal dead-letter routing and one finding after retry. Hosted queue-load and crash-recovery acceptance remains. |
| P0-9 Rate limits and quotas | **Partial; multi-instance limits and GitHub budget guard implemented** | Authenticated requests count against IP, tenant and hashed API-key buckets; plan review quotas are enforced separately. GitHub REST rate-limit headers and secondary cooldowns are persisted per installation, and API/worker clients pause requests when the shared budget is exhausted. Postgres integration tests verify shared state across database clients. GitHub-specific request/load acceptance remains. |
| P0-10 Security baseline | **Partial; rotation, audit export and retention code implemented** | RLS, signed sessions/webhooks, secret redaction utilities, encrypted BYOK storage and audit exist. Admins can export up to 10,000 CSV audit events; formula prefixes are neutralized. A daily worker sweep re-encrypts tenant BYOK keys from configured previous keys to the current primary and atomically records audit events. Unit and Postgres integration tests cover rotation, retention and 30-day deletion. Secret-manager rotation acceptance, container/dependency scanning and security review evidence remain missing. |
| P0-11 Observability | **Partial** | Structured request logs, health/readiness, persisted stages/usage, audit and metrics endpoint exist. No distributed tracing, external error reporting, alerting/dashboard/SLO, status page or restore-drill evidence. |
| P0-12 Onboarding | **Partial; first-run path added** | New OAuth users now reach workspace creation, app routes guide them to integrations, and the page has an install/sync/review checklist with connected-repository selection. No verified under-five-minute first review, sample/evaluation flow or end-to-end onboarding evidence with real GitHub credentials. |

## Later roadmap

- **P1:** production Jira/Confluence context, real CodeGraph/DeepWiki adapters, taste profile review/
  activation and use in production reviews, re-review thread resolution, notifications, admin console,
  centralized LLM budgets, large-change handling, policy templates/simulator and funnel analytics
  remain absent or partial. Taste history mining now has an explicit-consent API path, worker job,
  evidence-backed draft versions, and revocation deletion; it does not affect review decisions yet.
- **P2:** enterprise SSO/SCIM, compliance certifications and external penetration test, residency,
  marketplace packaging, public API/webhooks, SLAs/support tiers and public status/changelog remain.
- **Business/legal/GTM:** real terms, privacy policy, DPA/subprocessor list, trust center, pricing
  validation, support channel, domain/trademark review and customer case studies need owner review
  and external inputs. Existing marketing pages are not legal terms.

## Current verification

- `pnpm ci:typecheck` passed for the production service graph.
- `pnpm ci:test` passed when run with permission to bind localhost (the sandbox blocked the
  OpenCode test server with `EPERM` on initial attempts).
- `pnpm ci:test` passed with all 16 Postgres integration checks enabled against an isolated local
  PostgreSQL 18.3 cluster, including retention, atomic workspace creation, queue retry/dead-letter
  behavior, shared counters, installation lifecycle, BYOK key rotation and GitHub API budget sharing.
- `pnpm build:web` passed; `git diff --check` reported no whitespace errors.
- Code presence cannot satisfy the roadmap's real-credential, staging deployment, security review,
  or customer onboarding acceptance criteria.

## Suggested next implementation order

1. Deploy a public HTTPS staging environment and verify GitHub OAuth/App and Stripe flows with real
   credentials, including a real pull request and event replay.
2. Complete security review, dependency/container scanning, secret-manager rotation acceptance,
   and backup/restore evidence.
3. Add tracing/alerts/SLOs, then verify onboarding against a fresh tenant and record the
   first-review time.

