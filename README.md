# Quorum

[![CI](https://github.com/pixelrahulnotfound/quorom/actions/workflows/ci.yml/badge.svg)](https://github.com/pixelrahulnotfound/quorom/actions/workflows/ci.yml)
[![License](https://img.shields.io/badge/license-Apache--2.0-blue.svg)](LICENSE)

Quorum reviews a pull request through the same chain of command that owns the code. A change
starts with a peer, moves to the team lead, then to the CODEOWNERS domain owner, and finally to
the security and architecture guild. Each level reviews the diff and the evidence behind it, and
policy decides which levels must be human.

Deterministic checks run before any model does. Quorum catches removed symbols with stale
callers, committed secrets, missing migrations, and missing tests without an LLM. A model is
optional; when it runs, it explains findings and cannot invent a blocker on its own.

![Quorum CLI blocking a committed secret](docs/assets/demo.gif)

> Status: working prototype. The review engine, self-hosted API/worker/CLI, A2A endpoint,
> Postgres/RLS store, Atlassian Forge app, hosted Forge Remote, and web showcase are implemented
> and tested. The Forge app is deployed to the production Forge environment on
> `one-atlas-ojai.atlassian.net`; see [IMPLEMENTATION_STATUS.md](IMPLEMENTATION_STATUS.md) and
> [docs/DEVIATIONS.md](docs/DEVIATIONS.md) for exact gaps.

## How the review works

- The hierarchy is L1 peer, L2 lead, L3 CODEOWNERS/domain owner, and L4 security and architecture
  guild. Each level has a scope and escalation triggers.
- Deterministic checks run first. A model may explain a finding but cannot create a blocker.
- Findings carry diff and evidence references. The API publishes a versioned `quorum.review/1`
  artifact.
- Taste profiles are mined from review history, versioned, and consent-gated. Person-scoped
  profiles default to role labels.
- Agents can call Quorum through A2A 1.0 (`message/send`, `message/stream`, `tasks/get`,
  `tasks/cancel`) or the CLI hook.

## What works today

| Area | State |
|---|---|
| Review engine | Deterministic checks, risk, hierarchical chain, adjudication, verifier, briefs |
| API | API-key auth, tenant RBAC, reviews, SSE, artifacts, findings/feedback, policies, metrics, audit |
| Worker | pg-boss consumer, persisted findings/verdicts/stages/usage, deterministic and optional LLM modes |
| CLI | `review`, `status`, `explain`, `policy simulate`, `auth`, `hook install` |
| Database | Postgres migrations, forced RLS, tenant-scoped store, idempotency |
| Taste | Consent-gated schema, deterministic mining, ranking, prompt budget, severity bounds, agreement metrics |
| A2A | Agent card, JSON-RPC, SSE replay, task lifecycle, `quorum.review/1` artifact |
| GitHub | Webhook HMAC, delivery dedupe, installation lookup, public diff fetch |
| Forge app | Deployed to production: Hub demo runner, risk/chain/findings/brief, setup self-test, issue panel, lifecycle, Rovo agent/MCP modules |
| Web showcase | Vite dashboard over the demo remote: risk, chain, findings, brief, artifacts |

Not wired yet in the hosted demo: GitHub App credentials and live Anthropic calls (the Forge demo
uses fixtures and deterministic checks), live DeepWiki/CodeGraph adapters, OpenCode server, OIDC
browser sessions, Marketplace listing, and CI coverage for the Postgres integration test. Details
in `IMPLEMENTATION_STATUS.md` and `docs/DEVIATIONS.md`.

## Atlassian app and web showcase

`apps/forge` is a Jira Forge app built with UI Kit 2. Its resolvers call `apps/remote` through
`invokeRemote`. The hub runs the demo review and renders the verdict, risk, chain, findings, and
human brief. The setup page runs the remote self-test. The issue panel lists recent runs.

`apps/web-remote` is a standalone Vite dashboard for the same remote, styled from `DESIGN.md`. The
hosted remote builds it and serves it at `/` on the Render URL. `apps/web` is the newer SaaS
console for the self-hosted control plane (`apps/api`).

```text
Jira (apps/forge, UI Kit) --invokeRemote--> apps/remote
browser (apps/web, Vite)  --HTTP--------> apps/remote
```

Run both locally:

```bash
pnpm dev:demo-remote   # terminal 1, port 8787
pnpm dev:web-remote    # terminal 2, port 5173
```

Open the web dashboard and select Run demo review. The remote also serves the Forge resolvers.

The Forge app is registered under app id `ari:cloud:ecosystem::app/00ec985f-1f52-44ab-8f79-dc3bc5b4cdc2`
and deployed to the production environment. The hosted remote runs at
`https://quorum-remote-pixelrahul.onrender.com` on Render's free tier (`render.yaml`), verifies
Forge Invocation Tokens against Atlassian's JWKS, and re-provisions the demo tenant from valid FIT
claims after free-tier restarts. Add a free uptime ping to keep the free instance awake during
judging.

Live Jira install on `one-atlas-ojai.atlassian.net`:
- Hub: https://one-atlas-ojai.atlassian.net/jira/apps/00ec985f-1f52-44ab-8f79-dc3bc5b4cdc2/3032e930-054c-4953-8248-9cb158a31728
- Setup: https://one-atlas-ojai.atlassian.net/jira/settings/apps/00ec985f-1f52-44ab-8f79-dc3bc5b4cdc2/3032e930-054c-4953-8248-9cb158a31728

The demo remote uses fixture GitHub/LLM adapters and an in-memory queue; see
[docs/DEVIATIONS.md](docs/DEVIATIONS.md).

## Quickstart

Requires Node 20+ (22 tested), pnpm 11, and Docker for local Postgres.

```bash
pnpm install
docker compose -f infra/docker-compose.yml up -d postgres
pnpm migrate

pnpm start:api      # terminal 1
pnpm start:worker   # terminal 2
```

Bootstrap a tenant:

```bash
curl -X POST localhost:8080/v1/signup -H 'content-type: application/json' \
  -d '{"name":"Acme","slug":"acme","email":"dev@acme.test","token":"devtoken"}'
# {"tenantId":"...","apiKey":{"token":"qk_..."}}
```

Review a diff:

```bash
export QUORUM_API_URL=http://localhost:8080
export QUORUM_API_KEY=qk_...

printf '%s\n' 'diff --git a/a.ts b/a.ts' '--- a/a.ts' '+++ b/a.ts' \
  '@@ -1 +1 @@' '-const x = 1;' '+const apiKey = "sk_live_example1234567890";' > change.diff
pnpm exec tsx apps/cli/src/index.ts review --diff change.diff --json
```

Or run the scripted end-to-end demo:

```bash
./scripts/demo.sh
```

`QUORUM_BOOTSTRAP_SIGNUP_TOKEN` must be set on the API to enable `/v1/signup`; the local demo
uses `devtoken`.

## CLI contract

- Exit `0`: pass or warn
- Exit `2`: block
- Exit `3`: needs human
- Exit `1`: error
- `--json`: `quorum.review/1` artifact on stdout, human text on stderr
- `QUORUM_SKIP=1`: bypass the hook and record a `review.bypassed` audit event when the API is
  reachable
- The review command never mutates the repository

## API and A2A

```text
GET  /healthz                 liveness
GET  /readyz                  database + queue readiness
GET  /.well-known/agent-card.json
POST /a2a                     JSON-RPC 1.0
POST /v1/reviews              create a review (Idempotency-Key supported)
GET  /v1/reviews/:id          run status + result + findings
GET  /v1/reviews/:id/events   SSE status stream
GET  /v1/reviews/:id/artifact quorum.review/1 artifact
POST /v1/reviews/:id/cancel
POST /v1/findings/:id/feedback
GET/POST /v1/policies
POST /v1/policies/simulate
GET  /v1/metrics/overview
GET  /v1/audit
POST /webhooks/github
```

Authentication is a scoped, hashed API key (`Authorization: Bearer qk_...`). `ALLOW_DEV_AUTH`
trusts `x-quorum-tenant` for local testing and is rejected when `NODE_ENV=production`.

## Architecture

```text
CLI / MCP / A2A / GitHub webhook
              |
              v
        apps/api (Fastify)
   auth, RBAC, reviews, SSE, audit
              |
              v
     Postgres + pg-boss queue
     RLS via SET LOCAL ROLE quorum_app
              |
              v
       apps/worker (consumer)
              |
              v
   packages/engine: triage -> deterministic
   -> hierarchy personas -> adjudicate
   -> verify -> verdict + artifact
```

- `packages/shared` holds zod domain contracts: findings, policy, taste, context, A2A state.
- `packages/engine` holds the pure review pipeline, risk, policy merge, chain resolver,
  deterministic checks, grounding, prompts, and publisher.
- `packages/db` holds migrations, the advisory-locked runner, the production `Store`, and the
  pg-boss queue.
- `packages/taste` holds mining, ranking, prompt assembly, severity bounds, and agreement
  evaluation.
- `packages/a2a` holds the artifact schema, agent card, JSON-RPC, SSE, and task transitions.
- `packages/agent-runtime` holds the direct OpenAI/Anthropic JSON runtime and the OpenCode bridge
  contract.
- `apps/api`, `apps/worker`, and `apps/cli` are the self-hosted control plane.
- `apps/forge` is the Jira Forge app; `apps/remote` is its remote service and the web API.
- `apps/web` is the standalone Vite dashboard for the remote.
- `evals` has 14 planted-bug cases with a scripted fake LLM.
- `fixtures/demo/shop-api` is the demo repository snapshot.

## Tests

```bash
pnpm -r typecheck
pnpm -r test
TEST_DATABASE_URL='postgres://quorum:quorum-local@localhost:5432/quorum' \
  pnpm --filter @quorum/db test
pnpm eval:fake
pnpm build:web
```

The database integration suite is skipped unless `TEST_DATABASE_URL` is set; it asserts RLS
tenant isolation, idempotent runs, findings/evidence, and terminal run updates.

## Security model

- Tenant data is protected by RLS; app transactions run as a non-superuser `quorum_app` role.
- API keys are stored only as SHA-256 hashes and carry scopes.
- GitHub webhooks are HMAC-SHA256 verified and delivery-deduped.
- Reviewed code is parsed, never executed.
- Untrusted diff/PR text is wrapped as untrusted input; secrets are redacted before context
  leaves the process.
- Demo credentials and data are synthetic.

## Deploying the Forge app

The Forge app is the Atlassian submission surface. The self-hosted control plane in `apps/api` and
`apps/worker` remains the production SaaS path. The registered app manifest already points at the
hosted remote and uses the production app id.

```bash
cd apps/forge
forge deploy -e production --approve SYSTEM_USER_CHANGE_RULE --non-interactive
forge install -e production -s one-atlas-ojai.atlassian.net -p Jira --non-interactive --confirm-scopes
```

For local remote setup, environment details, and troubleshooting see [docs/SETUP.md](docs/SETUP.md).

## License

Apache-2.0. See [LICENSE](LICENSE).
