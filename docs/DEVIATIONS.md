# Deviations from `specs.md`

This build targets the demo and the evaluation harness end to end. The items below are the
places where the implementation intentionally differs from the written spec, with the reason
and the upgrade path.

## Infrastructure

1. **Hosted Forge Remote store is in-memory/file-backed and the queue is in-memory.**
   `apps/api` and `apps/worker` use Postgres with forced RLS and pg-boss, but the separate
   `apps/remote` Forge Remote service uses `MemoryStore` and `InMemoryQueue`. The local Compose
   setup can mount a JSON snapshot; the Render free service has an ephemeral filesystem and runs
   with `AUTO_PROVISION_TENANT=true` so the first valid Forge Invocation Token after a restart
   recreates the tenant. Demo history and the relay secret reset on restart. Upgrade: back
   `apps/remote/src/store.ts` and `queue.ts` with Postgres/pg-boss when scaling beyond the demo.

2. **Node 22 locally; Forge runtime is `nodejs24.x`.**
   The manifest declares the Forge-supported runtime. CI and local development use Node 22
   (22.23.4 for the Forge CLI), which is the tested floor (`engines.node >= 20`). No
   Node-24-only API is used.

3. **Hosted remote runs on Render's free tier, not managed production infrastructure.**
   The Forge app is registered (app id `ari:cloud:ecosystem::app/00ec985f-1f52-44ab-8f79-dc3bc5b4cdc2`)
   and deployed to production. The remote is reachable at
   `https://quorum-remote-pixelrahul.onrender.com` via `render.yaml`. Render free instances sleep
   after 15 minutes without traffic and reset their filesystem, so judges rely on an uptime ping
   to keep the instance warm and lazy tenant provisioning to recover after restarts. GitHub App
   and Anthropic credentials are not configured in the hosted remote; deterministic demo fixtures
   are used.

## Integrations

4. **CodeGraph and DeepWiki are ports with recorded/heuristic data.**
   `apps/remote/src/impact.ts` uses a heuristic impact provider; the demo returns recorded
   `DEMO_IMPACT`. There is no live CodeGraph binary or DeepWiki MCP client in this build.
   The ports and prompt contracts are in place so adapters can be swapped without touching the
   engine.

5. **Teamwork Graph is a Forge-side adapter with a Jira REST fallback.**
   The context assembler labels `source.teamworkGraph` as `true`, `false`, or `unavailable`.
   The demo uses a fixture; a live tenant uses Jira REST when the graph is unavailable.
   No Teamwork Graph credentials were available for this submission.

6. **GitHub and Anthropic clients use `fetch`, not Octokit or the SDK.**
   This keeps the remote image small and dependency-light. Both are behind ports and can be
   replaced without engine changes.

7. **A2A streaming sends final-state SSE events, not per-stage increments.**
   `message/stream` emits working/completed events and the final artifact. Per-level progress
   events are a follow-up.

8. **External MCP enablement is admin-gated.**
   `rovo:mcp` tools work for internal Rovo agents. External coding-agent access requires an
   admin to enable Quorum under Connected apps; the skill documents this.

## Evaluation and UI

9. **Eval cases are inline.**
   The 14 cases live in `evals/src/cases.ts` rather than `evals/cases/<id>/` directories.
   The runner and report are unchanged. The real-LLM run requires `ANTHROPIC_API_KEY`.

10. **UI Kit pages are intentionally compact.**
    Setup, hub, and issue-panel cover the demo path (demo run, PR list, findings, policy
    status). Settings tabs for taste mining, cost caps, and audit views are not built.

11. **No marketplace submission packaging.**
    The marketplace bonus is not targeted; installation uses a Developer Console sharing link.
    `forge lint` reports only the non-blocking `app.rovo` warning and the approved
    `SYSTEM_USER_CHANGE_RULE`; production deploy has been run.

## Scope notes

12. **Person-scoped taste mining is not enabled by default.**
    Profiles default to role labels; person-scoped mining is opt-in and requires consent, as
    specified. The consent/audit storage lands with the Postgres store.

13. **Traceability IDs are listed in the checker, not parsed from `specs.md`.**
    `scripts/check-traceability.ts` holds the required P0 ID list because `specs.md` is a
gitignored hackathon input and is absent in a clean clone/CI. The checker still fails when a
required ID has no row in `docs/TRACEABILITY.md`.

14. **Re-review does not resolve prior threads.**
    Prior findings are fed back into prompts and escalation, and fingerprints prevent duplicates, but
the `addressed`/`superseded` transitions and GitHub `resolveReviewThread` calls are not wired.

15. **Demo repo mirror and DeepWiki indexing are external.**
    `fixtures/demo/shop-api` is the source snapshot. The public mirror
    `quorum-demo/shop-api` and its deepwiki.com index must be created outside this repo before
    a live demo that relies on DeepWiki.
