# Quorum Product Roadmap

Purpose: turn the current hackathon prototype into a product a team will pay for.

This document is a gap analysis and delivery plan. It is grounded in the code and in the
honest status already recorded in `IMPLEMENTATION_STATUS.md`, `docs/DEVIATIONS.md`, and
`docs/LAUNCH.md`. An item is only "done" when it runs in the production path, is covered by
tests, and is deployed to staging.

Current verdict: the review engine, risk model, chain, policy evaluation, and the polished web
UI are real. The product around them is not. There are two backends (a demo and a production
one), no hosted deployment, no accounts, no billing, and the production path does not publish to
GitHub. Until those exist, this is a prototype, matching `docs/LAUNCH.md:5`.

---

## 1. Decision: what are we selling

Pick one primary motion before building. The remaining work differs substantially.

| Model | Buyer | What must be built | Fit with current code |
|---|---|---|---|
| GitHub PR-review SaaS | Engineering teams | GitHub App, accounts, billing, hosted dashboard | Best. Engine and `GitHubClient` already exist. |
| Atlassian / Jira add-on | Jira admins | Forge Marketplace listing, Jira/Confluence context, Rovo polish | Forge app is a demo hub today. |
| Self-hosted enterprise engine | Platform/security teams | Packaging, license keys, offline mode, support | Removes billing/auth work, adds distribution work. |

Recommendation: **GitHub-first SaaS**, with Jira/Atlassian as a later integration. The engine,
risk scoring, review chain, and GitHub client are the strongest assets and map directly to a
GitHub-first product.

Decision gate (M0): **DECIDED (2026-12-13)**.

- **Primary motion:** GitHub PR-review SaaS (with optional Jira/Atlassian integration later).
- **Initial customer profile (ICP):** Startup and growth engineering teams (5–50 engineers), hosted SaaS.
- **Pricing model:** Per active reviewer seat — Free Open Source tier ($0, public repos, deterministic checks), Team ($24/reviewer/month, 14-day trial, private repos, policy gates, GitHub App, dashboard & metrics), Enterprise (custom annual, SSO/SAML, custom adapters, dedicated support).
- **LLM strategy:** BYOK-only — deterministic checks, secret blocking, risk scoring, and chain routing run free without a model key; customers supply their own encrypted Anthropic/OpenAI/compatible key for LLM explanations and briefs.
- **v1 scope:** Full Sellable v1 (M0–M4: P0-1 through P0-12, plus real legal/security pages and <5-minute onboarding).

---

## 2. Honest current state

Implementation status was re-audited against the worktree on 2026-12-13. The detailed item-by-item
map, test evidence, and remaining gates are in [`docs/ROADMAP_STATUS.md`](docs/ROADMAP_STATUS.md).
Code in this repository is not evidence of a hosted release or customer acceptance.

### Implemented and locally verified

- Deterministic-first review engine with secret detection, risk scoring, chain personas, policy
  evaluation, and evidence-backed results (`packages/engine`).
- Taste profile schemas, consent, ranking, deterministic mining primitives, and evaluation
  (`packages/taste`); production mining and injection remain incomplete.
- A2A 1.0 agent card, JSON-RPC, task lifecycle, artifacts, SSE replay and cancellation
  (`packages/a2a`).
- Postgres tenant schema, forced RLS, accounts, memberships, reviews, findings, billing, audit,
  retention, deletion scheduling, rate-limit counters, idempotency and GitHub API budget state
  (`infra/migrations/0001`–`0010`).
- Production Fastify API and pg-boss worker (`apps/api`, `apps/worker`, `packages/db`). Local
  Postgres integration tests cover tenant isolation, workspace creation, retention, queue retries,
  dead-letter routing, and shared counters across separate clients.
- GitHub App installation-token client, signed webhooks, repo sync, review enqueue, check runs,
  inline reviews and summary comments (`packages/github`, `apps/api`, `apps/worker`). Live GitHub
  credentials and real-PR acceptance are outstanding.
- Browser GitHub OAuth/session handling, workspace and invite flows, a production-API dashboard,
  BYOK settings, billing routes, and first-workspace onboarding (`apps/api`, `apps/web`).
- CLI review/status/explain/policy/auth workflows (`apps/cli`). CI typechecks and tests the
  production service graph and builds API/worker images.

### Demo-only or degraded

- `apps/remote` is a demo backend with in-memory state and is not the production entrypoint.
- The Forge app remains a demo hub with placeholder deployment configuration.
- Production reviews still run without Jira/Confluence, CodeGraph, DeepWiki, or mined taste context;
  these stages are absent or degraded.

### Requires external systems or owner decisions

- GitHub App/OAuth registration, Stripe account and webhook configuration, public HTTPS staging,
  managed secrets, and a hosted PostgreSQL deployment.
- Live installation, real-PR publishing, identity, billing, restore, security-review, and
  under-five-minute onboarding acceptance.
- Legal terms, privacy/DPA language, pricing validation, support commitments, and marketplace
  accounts.

---

## 3. Production path and remaining delivery risk

The production path is `apps/web` → `apps/api` → Postgres/pg-boss → `apps/worker`. The separate
`apps/remote` backend is retained for demos and is excluded from the production CI/deploy graph.
The production path now includes GitHub App publication, accounts, billing, retention, and shared
rate counters. The main delivery risk is incomplete external acceptance and operational readiness:
there is no hosted staging environment, real-account evidence, full context-adapter coverage,
observability/SLO stack, or completed trust/legal package. Do not describe a code implementation
as a shipped service until those gates have evidence.

---

## 4. P0: blockers before anyone pays

Each ticket lists why it matters, where the work lands, and the acceptance test.
For current implementation and local verification status, see the
[`roadmap status snapshot`](docs/ROADMAP_STATUS.md).

### P0-1 Converge on one backend

- Why: production and demo backends must stay clearly separated to avoid state and security drift.
- Where: `apps/api`, `apps/worker`, `packages/db`, CI and deployment configuration. The production
  graph now uses the Postgres services; keep `apps/remote` demo-only and outside deploy paths.
- Done when: no production route depends on in-memory state; CI builds only the production
  system; the web app talks to the production API.

### P0-2 Real GitHub App in the production path

- Why: the product's promise is a review on the PR, and the real-account publication flow has not
  yet been accepted end to end.
- Where: shared client in `packages/github`, webhook routes in `apps/api`, and publication in
  `apps/worker`. The code path and configuration exist; provide GitHub credentials and verify it
  against a real pull request.
- Scope: installation token minting, `getPullRequest`, `getDiff`, `getFile`, `createCheckRun`,
  `createReview` (inline comments), `postIssueComment` for briefs.
- Done when: a real PR receives a Quorum check run, inline comments, and a summary review, and
  failures are recorded as degraded instead of crashing the run.

### P0-3 Installation lifecycle and repo access

- Why: customers install, update, suspend, and uninstall the app. State must survive restarts.
- Where: webhooks in `apps/api/src/app.ts:388`, store methods in `packages/db/src/store.ts`.
- Scope: `installation`, `installation_repositories`, `pull_request`, `issue_comment`,
  `check_run` events; installation-to-tenant linking with a signed state; suspend and uninstall
  handling; repo selection UI; store installs in Postgres, not memory.
- Done when: install, add repo, remove repo, suspend, and uninstall all work across a restart.

### P0-4 Hosted production deployment

- Why: Forge Remote and GitHub webhooks require public HTTPS; no hosted staging environment exists.
- Where: Dockerfiles for `apps/api` and `apps/worker`, IaC or a documented platform config,
  `infra/`. Managed Postgres, secret manager, object storage.
- Scope: TLS/ingress, migrations on deploy, health and readiness probes, autoscaling for API,
  separate worker pool, object storage for diffs and artifacts (MinIO is currently unused in
  `infra/docker-compose.yml`).
- Done when: a repeatable deploy puts a public staging URL behind HTTPS, runs migrations, and
  serves health and readiness.

### P0-5 Accounts, sessions, and team management

- Why: the implemented GitHub OAuth and workspace flow still needs a configured provider and
  real-identity acceptance.
- Where: `apps/api/src/account.ts`, `apps/api/src/auth.ts`, and `apps/web` login/onboarding pages.
- Scope: OIDC (GitHub/Google) or email magic link, server-side sessions or short-lived tokens,
  invite and membership management, role assignment (roles already exist in the DB), logout,
  session revocation.
- Done when: a user signs in with a real identity, creates or joins a workspace, and sees only
  their tenant's data.

### P0-6 Dashboard on the production API

- Why: the production dashboard needs real-tenant and hosted acceptance across all states.
- Where: `apps/web/src/api.ts`, production endpoints, and `apps/web/src/pages/app/*`.
- Scope: auth-aware client, install and repo connect, real run list and detail, live status,
  policy get/put, metrics, settings, findings feedback, pagination, empty and error states.
- Done when: every console page works against `apps/api` for a real tenant and no page calls
  `/v1/demo/*`.

### P0-7 Billing, plans, and entitlements

- Why: checkout, webhook synchronization and limits are implemented, while real Stripe acceptance,
  invoice/tax behavior, and dunning remain incomplete.
- Where: billing routes in `apps/api`, subscription storage in `packages/db`, and the web settings page.
- Scope: Stripe subscriptions, seats, plan tiers, trial, usage metering from the existing
  `usage` table, entitlement checks before a review runs, invoices, dunning, tax.
- Done when: a customer can start a trial, add seats, hit a plan limit, upgrade, and be billed.

### P0-8 Durable queue, retries, and cancellation

- Why: retries, dead-letter routing, cancellation, and idempotency have local tests; hosted
  crash-recovery and load behavior still need operational acceptance.
- Where: worker config and queue adapter.
- Scope: configurable concurrency, exponential backoff, max attempts, dead-letter handling,
  cancellation propagation to in-flight runs, idempotent re-delivery.
- Done when: a forced failure retries and lands in a dead-letter state without duplicate
  findings, and cancel stops a running review.

### P0-9 Distributed rate limits and quotas

- Why: shared Postgres counters and plan quotas are implemented and tested; GitHub API budget
  snapshots and a shared installation cooldown guard are implemented, with hosted GitHub load
  acceptance still outstanding.
- Where: API middleware and Postgres counter storage.
- Scope: shared counters, per-tenant and per-key limits, per-plan review quotas, GitHub API
  budget awareness.
- Done when: limits hold across multiple API instances.

### P0-10 Security and compliance baseline

- Why: customers will ask before they connect source code.
- Where: across API, worker, infra, and docs.
- Scope: secret manager, key rotation, encryption at rest and in transit, least-privilege GitHub
  permissions, log redaction review (`packages/shared/src/redact.ts`), retention and deletion
  jobs, audit export, dependency and container scanning, a security review or pen test.
- Done when: a written security posture exists, controls are tested, and data deletion is
  verified.

### P0-11 Observability, SLOs, and support signals

- Why: request logs, health/readiness and persisted run metrics exist; tracing, alerting, SLOs,
  status reporting and restore-drill evidence are missing.
- Where: API and worker.
- Scope: OpenTelemetry traces, error reporting (Sentry or equivalent), dashboards, alerts on
  queue depth and failure rate, SLOs, status page, backup and restore drill.
- Done when: a failed run is traceable end to end and alerts fire before customers report.

### P0-12 Onboarding to first review in under five minutes

- Why: activation decides whether trials convert.
- Where: `apps/web`.
- Scope: install GitHub App, pick repos, open or sync a PR, see the check appear, explain
  permissions, a sample repo for evaluation, a clear first-run checklist.
- Done when: a new user with no context reaches a posted review without talking to support.

---

## 5. P1: needed to compete

- **Jira and Confluence context.** Wire context assembly and Jira REST into the production
  worker. Today the worker passes an empty org and no context
  (`apps/worker/src/runner.ts:135-139`).
- **CodeGraph adapter.** Replace the heuristic provider with a real index so impact analysis is
  not degraded (`apps/remote/src/impact.ts` is heuristic).
- **DeepWiki adapter.** Live MCP client instead of recorded data (`docs/DEVIATIONS.md` 4).
- **Taste mining job.** The consent-gated GitHub history walker and worker handler now write
  evidence-backed draft profile versions (`IMPLEMENTATION_STATUS.md` Phase 2). Add owner review and
  approval, wire active profiles into production reviews, and verify those decisions end to end.
- **Re-review lifecycle.** GitHub check re-requests and `/quorum re-review` can trigger a fresh
  review. Still mark prior findings addressed or superseded and call GitHub `resolveReviewThread`
  (`docs/DEVIATIONS.md` 14).
- **Notifications.** Email and Slack summaries, weekly digests, and failure alerts.
- **Admin console.** Tenant list, usage, cost caps, BYOK keys, feature flags, impersonation with
  audit.
- **LLM cost control.** Central budget enforcement, model routing, BYOK, per-run caps.
- **Large-change performance.** Incremental review, monorepo handling, fork PR support, diff
  size limits, caching.
- **Policy authoring.** Real-data simulator and templates, not just a JSON form.
- **Product analytics.** Funnel from install to first review, retention, false-positive rate.

---

## 6. P2: enterprise and scale

- SSO/SAML, SCIM provisioning, custom roles, audit export.
- Self-hosted or on-prem image and air-gapped mode, if that model is chosen.
- SOC 2 Type II or ISO 27001, external penetration test, DPA and subprocessor list.
- Data residency options.
- GitHub Marketplace and Atlassian Marketplace listings with compliant packaging.
- Public customer API and outbound webhooks.
- SLAs, support tiers, dedicated success for top accounts.
- Status page, changelog, public roadmap.

---

## 7. Business, legal, and go-to-market

- **Legal entity and contracts.** Terms of service, privacy policy, DPA, subprocessors, and a
  real security page. The current `/security` and `/pricing` pages are placeholders.
- **License posture.** The repo is Apache-2.0. Choose open-core (paid hosted plus enterprise
  features) or relicense before traction. Document it.
- **Pricing validation.** Test per-seat vs per-repo vs per-review with design partners. Keep a
  free tier for evaluation.
- **Trust center.** Security questionnaire answers, architecture overview, data-flow diagram,
  and retention policy.
- **GTM.** A short demo video, a sample repo, design-partner program, and two or three case
  studies before broader launch.
- **Support.** Shared inbox or helpdesk, documented response times, status page, changelog.
- **Brand.** Domain, trademark check, and consistent product naming.

---

## 8. Milestones and sequencing

| Milestone | Scope | Exit criteria |
|---|---|---|
| M0 Decision | Product model, ICP, pricing model | Written in this file |
| M1 Real GitHub staging | P0-1 to P0-4 | Public staging; real PR gets check and review; survives restart |
| M2 Accounts and dashboard | P0-5, P0-6, P0-12 | User signs in, installs, sees reviews in the console |
| M3 Monetization | P0-7, P0-9 | Trial, seats, limits, and billing work |
| M4 Hardening | P0-8, P0-10, P0-11 | Retries, security review, dashboards, SLOs |
| M5 Differentiation | P1 context, taste, re-review, notifications | Reviews are materially better than diff-only competitors |
| M6 Enterprise | P2 | SSO, compliance, marketplace, support tiers |

Do not start M5 integrations before M2 onboarding works. Context does not matter if nobody can
install the product.

---

## 9. Definition of sellable v1

A stranger can, without help:

- [ ] Install the GitHub App on a real repo.
- [ ] Open a PR and receive a Quorum check, inline comments, and a summary.
- [ ] Sign in with a real identity and see only their workspace.
- [ ] Connect repos, view runs, and edit policy in the dashboard.
- [ ] Start a trial, invite teammates, and pay by card.
- [ ] See failures and status in dashboards; support can trace a run.
- [ ] Request deletion of their data and have it honored.
- [ ] Read real terms, privacy, and security documentation.

---

## 10. Risks and open questions

Risks:

- Maintaining two backends wastes effort and creates security drift.
- Broad GitHub permissions reduce installs; scope them and explain them.
- False positives destroy trust faster than missed findings.
- LLM cost and latency can make the product unprofitable without caps.
- Handling customer source code raises privacy and compliance expectations early.
- Fork PRs and secrets require careful token scoping.
- Competing with funded review vendors demands a clear wedge. The chain-of-command and
  org-taste angle is the differentiator; protect it.

Resolved at M0 (2026-12-13):

- ICP: Startup & growth engineering teams (5–50 engineers).
- Deployment posture: Hosted SaaS first (`apps/api`, `apps/worker`, `apps/web` behind TLS ingress).
- Code host: GitHub App first; GitLab/Bitbucket deferred past v1.
- Pricing: Per active reviewer seat ($24/reviewer/mo Team + Free Open Source tier + Custom Enterprise).
- LLM strategy: BYOK-only (encrypted tenant-owned keys; deterministic path requires no model key).

---

## Appendix A: file map for the first three milestones

- Production API: `apps/api/src/app.ts`, `apps/api/src/auth.ts`, `apps/api/src/reviews.ts`.
- Production worker: `apps/worker/src/index.ts`, `apps/worker/src/runner.ts`,
  `apps/worker/src/config.ts`.
- Persistence and queue: `packages/db/src/store.ts`, `packages/db/src/queue.ts`,
  `infra/migrations/`.
- GitHub App client to port: `apps/remote/src/github.ts`.
- Demo backend to retire: `apps/remote/`.
- Web client and console: `apps/web/src/api.ts`, `apps/web/src/pages/app/`.
- Engine and ports: `packages/engine/`.
- Shared contracts and redaction: `packages/shared/`.
- Forge app: `apps/forge/manifest.yml`, `apps/forge/src/frontend/`.
- Deploy config: `infra/docker-compose.yml`, `.github/workflows/ci.yml`.

## Appendix B: configuration to standardize

Today `apps/api`, `apps/worker`, and `apps/remote` each define their own env schemas. Merge
into one documented config surface covering:

- Database, queue, and object storage.
- GitHub App id, private key, webhook secret, slug.
- Auth provider, session signing, and bootstrap.
- LLM provider, models, budget caps, BYOK.
- Observability endpoints and error reporting.
- Public base URL and allowed origins.
