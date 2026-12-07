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

> Status: working self-hosted prototype. The core review path, API, worker, CLI, A2A endpoint,
> Postgres/RLS store, and taste logic are implemented and tested. It is not a production SaaS
> yet; see [IMPLEMENTATION_STATUS.md](IMPLEMENTATION_STATUS.md) for exact gaps.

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

Not wired yet: GitHub App JWT/check publishing, codegraph/DeepWiki/Jira/Confluence adapters,
OpenCode server, OIDC browser sessions, profile-mining worker, dashboard, Docker service image,
and CI coverage for the Postgres integration test. Details in `IMPLEMENTATION_STATUS.md`.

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
- `apps/remote` and `apps/forge` are the legacy Atlassian/contest demo, kept for reference.
- `evals` has 14 planted-bug cases with a scripted fake LLM.
- `fixtures/demo/shop-api` is the demo repository snapshot.

## Tests

```bash
pnpm -r typecheck
pnpm -r test
TEST_DATABASE_URL='postgres://quorum:quorum-local@localhost:5432/quorum' \
  pnpm --filter @quorum/db test
pnpm eval:fake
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

## Legacy contest app

The original Atlassian Codegeist demo lives in `apps/forge` and `apps/remote`. It still runs and
has its own demo mode, but it uses in-memory adapters and fixture paths. The production path is
`apps/api` + `apps/worker` + `packages/db`.

```bash
pnpm eval:fake
pnpm dev:remote   # legacy demo service
pnpm dev:forge
```

## License

Apache-2.0. See [LICENSE](LICENSE).
