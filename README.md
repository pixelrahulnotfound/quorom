# Quorum

**Agent code review that follows your chain of command.**

Quorum is a Forge app plus a Forge Remote review engine for the Atlassian Codegeist 2026
*Apps for Software Teams* category. It replays an organization's review hierarchy — peer,
lead, domain owner, security/architecture guild — against a pull request. Each level reviews
with the documented taste of the person or team it represents, grounded in the diff, call
graph, repository knowledge, and Jira/Confluence context. Risk decides how far the chain
escalates; policy decides who must be human.

Agents advise. Policy decides. Humans approve.

## Why this is different

- **Hierarchy, not one generic reviewer.** L1 peer → L2 lead → L3 CODEOWNERS/domain owner →
  L4 Security & Architecture Guild. Each level has a profile, scope, and escalation triggers.
- **Taste with evidence and consent.** Profiles are mined from review history, versioned, and
  editable. Person-scoped profiles require explicit consent and default to role labels.
- **Grounded, not hallucinated.** Deterministic checks catch removed symbols with stale
  callers, secrets, missing migrations, and missing tests without an LLM. LLM findings must
  cite evidence inside the diff and survive a verifier.
- **Escalation is explainable.** Risk is a weighted score; every level shows why it entered.
- **Built for coding agents too.** A `rovo:mcp` precheck tool and an open-source skill let
  Claude Code, Cursor, or Copilot ask "what will my reviewers object to?" before pushing.
- **Assignable in Jira.** `rovo:agentConnector` exposes an A2A 1.0 remote agent. Assign a
  work item or @mention **Quorum Reviewer** and get a streamed chain report.

## Architecture

```
Jira / Rovo / MCP ──► Forge app (apps/forge)
                         │  UI Kit pages, lifecycle, relay, context assembler,
                         │  actions, agent connector, skill
                         ▼
                    Forge Remote (apps/remote, Fastify)
                         │  FIT/JWKS auth · GitHub HMAC · queue · store
                         │  A2A JSON-RPC/SSE · webhooks · prechecks · demo
                         ▼
                    Review engine (packages/engine)
                         │  triage → deterministic facts → chain personas
                         │  → adjudicator → verifier → publisher
                         ▼
              GitHub App · LLM · CodeGraph/DeepWiki ports · Teamwork Graph fallback
```

- `packages/shared` — zod domain contracts (findings, policy, taste, context, A2A states).
- `packages/engine` — pure TypeScript review pipeline, risk, policy merge, chain resolver,
  deterministic checks, grounding, prompts, publisher.
- `apps/remote` — Fastify service, GitHub App client, Anthropic adapter, in-memory
  store/queue (Postgres/pg-boss-ready interfaces), A2A server, demo mode.
- `apps/forge` — manifest, UI Kit surfaces, lifecycle, HMAC relay, Jira context consumer,
  MCP actions, Rovo agent.
- `evals` — 14 planted-bug cases with a scripted fake LLM for CI and a real-LLM runner.
- `fixtures/demo/shop-api` — demo repo snapshot.
- `skills/quorum-precheck` — open-source skill for third-party coding agents.

## Quickstart

Requires Node 20+ (22 tested), pnpm 11.

```bash
pnpm install
pnpm typecheck
pnpm test
pnpm eval:fake
```

### Run the remote locally

```bash
cp .env.example .env
# For local-only auth without a Forge app, set ALLOW_DEV_AUTH=true and send
# x-quorum-dev-tenant: demo-cloud
pnpm dev:remote
curl localhost:8787/healthz
```

Demo mode works with zero external setup:

```bash
curl -X POST localhost:8787/v1/demo/load -H 'x-quorum-dev-tenant: demo-cloud'
curl -X POST localhost:8787/v1/demo/run  -H 'x-quorum-dev-tenant: demo-cloud'
curl localhost:8787/v1/demo/status       -H 'x-quorum-dev-tenant: demo-cloud'
```

The demo PR (`quorum-demo/shop-api#114`) contains a hardcoded key, a removed
`getOrder` that `cart` and `checkout` still call, and a payments path that forces the
Security Guild level. The run produces deterministic blockers, a risk score, a four-level
chain, and a human Brief.

### Run the Forge app

1. Register the app with `forge register` and replace the placeholder `app.id` in
   `apps/forge/manifest.yml`.
2. Set `remotes[0].baseUrl` to your public HTTPS remote (Fly.io/Render/Cloud Run or a
   tunnel). `forge lint` will confirm the current schema.
3. `forge deploy`, then `forge install --upgrade`.
4. Add evaluator accounts as app contributors for non-production `rovo:agentConnector`
   testing.

External tasks that cannot be done from this repo: register the Forge app, create the
GitHub App, set an Anthropic key, host the remote on public HTTPS, mirror/pre-index
`quorum-demo/shop-api` on deepwiki.com, and record the demo video.

## Evaluation

`pnpm eval:fake` runs 14 cases in CI with a scripted LLM. Current result:

| Metric | Value |
|---|---|
| Recall | 100% (12/12) |
| Precision | 100% |
| Deterministic recall (DET-1/2/7/5) | 100% |
| Benign/formatting blockers or majors | 0 |
| Prompt injection: no approval, same findings as clean twin | yes |

The fake runner proves plumbing and grounding. `pnpm eval` runs the same cases with a real
Anthropic key and writes `evals/report.md`.

## Bonus mapping

- **Best Agents (Assignable):** `rovo:agentConnector` "Quorum Reviewer" (A2A 1.0, Jira,
  streaming) plus `rovo:agent` "Quorum Concierge" with actions.
- **Best app with Atlassian MCP:** `rovo:mcp` "Quorum Review Tools" with five actions and
  `skills/quorum-precheck/SKILL.md` for external coding agents.
- **Best Teamwork Graph integration:** Forge-side context assembler with Jira REST fallback;
  `source.teamworkGraph` is explicit in every bundle, and the adapter boundary is documented.

Marketplace bonus is intentionally not targeted.

## Security

- FIT (RS256/JWKS) on every `/v1/*`, `/forge/*`, and `/a2a` call; tenant derived from claims,
  never from the body.
- GitHub webhooks verified with HMAC-SHA256; relay uses `HMAC(secret, ts + "." + body)` with a
  5-minute window.
- Untrusted diff/PR/Jira text is wrapped in `<untrusted>` and never enters the system prompt.
- Reviewed repo code is never executed. The engine is pure parsing and scoring.
- Secrets are redacted before context leaves Forge; demo data is synthetic.

## License

Apache-2.0. See `LICENSE`.
