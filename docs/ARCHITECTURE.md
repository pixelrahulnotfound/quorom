# Architecture

## Runtime surfaces

| Surface | Location | Purpose |
|---|---|---|
| Forge UI Kit pages | `apps/forge/src/pages/setup.tsx`, `hub.tsx`, `issue-panel.tsx` | Setup, review hub, issue-panel run |
| Forge backend | `apps/forge/src/{index,lifecycle,relay,context,actions,resolvers}.ts` | lifecycle, relay, context, MCP actions, resolvers |
| Forge Remote | `apps/remote/src/server.ts` | FIT-authenticated HTTP API |
| Review engine | `packages/engine/src/pipeline.ts` | deterministic + hierarchical review |
| A2A agent | `apps/remote/src/a2a.ts` | JSON-RPC `message/send`, `message/stream`, `tasks/get` |
| Demo | `apps/remote/src/demo.ts` | zero-setup seeded PR and run |
| Evals | `evals/src/run.ts` | fake/real planted-bug harness |

## Review flow

1. **Trigger.** A GitHub webhook (`pull_request.opened|synchronize|reopened`), a manual
   "Review this PR" action, a demo run, or an A2A message creates a run.
2. **Load.** The runner loads tenant settings, repo/org policy, CODEOWNERS, PR metadata, diff,
   prior findings, and human comments.
3. **Context.** Forge assembles Jira issue, linked issues, Confluence pages, and standards into
   a `ContextBundle` with explicit `source`, `degraded`, and trust markers. Teamwork Graph is
   used when available; Jira REST is the fallback.
4. **Triage.** `packages/engine/src/risk.ts` computes a 0–100 score from diff size, sensitive
   paths, ownership, migration risk, context gaps, and history. The band selects the starting
   level.
5. **Deterministic facts.** `deterministic.ts` runs DET-1…DET-8 with no model call:
   - DET-1 removed/renamed symbol still referenced
   - DET-2 changed exported signature
   - DET-3 swallowed error
   - DET-4 new exported symbol without a referencing test
   - DET-5 migration without rollback
   - DET-6 N+1 query
   - DET-7 hardcoded secret
   - DET-8 dangerous SQL concatenation
6. **Chain.** `chain.ts` resolves L1 peer → L2 lead → L3 domain owner → L4 guild. A level
   enters when `enterWhen` matches risk, sensitive paths, or lower-level escalation.
7. **Persona review.** Each entered level gets a grounded prompt: persona card, policy excerpt,
   diff, callers/tests, context with trust labels, prior findings, and the review ledger. The
   LLM returns strict JSON findings with `evidence[]` and a confidence.
8. **Adjudication.** Findings are deduplicated by fingerprint, checked for evidence that exists
   in the diff/callers/context, and filtered against policy thresholds. Missing evidence lowers
   or drops a finding rather than inventing support.
9. **Publish.** `publisher.ts` emits a GitHub check run with annotations, one review grouped by
   level, and a human Brief (summary, blockers, questions, risk, policy, cost). Agents never
   approve or merge.
10. **Learn.** Accepted/dismissed outcomes are recorded and can update taste profiles; profiles
    are versioned and require consent for person-scoped mining.

## Data contracts

`packages/shared/src/schemas.ts` is the single source of truth:

- `ReviewPolicy`, `RepoPolicy`, `OrgPolicy`
- `PersonaSpec` with `scope`, `taste`, `enterWhen`, `stopWhen`, `authority`
- `ReviewResult`, `Finding`, `Evidence`, `ReviewBrief`, `PrecheckResult`
- `ContextBundle` with `source.teamworkGraph`, `degraded`, `trust`
- A2A task states and `TenantSettings`

Every cross-process boundary is validated with zod before use.

## Ports and adapters

| Port | Adapter |
|---|---|
| `LLMClient` | `AnthropicLLM` (remote), `ScriptedLLM` (evals) |
| `GitHubClient` | `GitHubAppClient` (fetch), `FixtureGitHub` (demo) |
| `CodeGraph` | heuristic impact in `apps/remote/src/impact.ts`; live adapter pending |
| `RepoKnowledge` | DeepWiki port; recorded demo pages; live adapter pending |
| `OrgSource` | Teamwork Graph adapter with Jira REST fallback; demo org fixture |
| `Store` | `MemoryStore`; SQL schema in `docs/SECURITY.md` |
| `Queue` | `InMemoryQueue`; pg-boss-ready interface |

## Security boundaries

- Forge → remote: FIT RS256/JWKS, audience `appSystemToken`, tenant from claims.
- GitHub → remote: HMAC-SHA256 over raw body.
- Forge → remote relay: `HMAC(secret, timestamp + "." + body)` with a 5-minute window.
- External text: wrapped in `<untrusted>`; instructions inside are data.
- Repo code is parsed, never executed.
- The LLM sees redacted context; secrets never leave Forge unredacted.
- Policy gates: protected branches, required human approval, and authority limits are enforced
  after generation, not by the model.

## Failure behavior

Degraded context is a first-class state, not an error: the run continues, the Brief lists the
missing source, and `contextDegraded` is set. LLM failure falls back to deterministic findings
only. A failed publish marks the run failed and is retryable from the queue.
