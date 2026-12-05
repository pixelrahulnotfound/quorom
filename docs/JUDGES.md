# Five-minute judge path

1. **Read the thesis** (`README.md`, first 20 lines): hierarchy, grounded taste, agents advise.
2. **Run the proof.**
   ```bash
   pnpm install && pnpm test && pnpm eval:fake
   ```
   Expect green tests and 100% recall / 100% precision on 14 cases, including a prompt
   injection twin.
3. **Run the demo remote.**
   ```bash
   cp .env.example .env
   # set ALLOW_DEV_AUTH=true
   pnpm dev:remote
   curl -X POST localhost:8787/v1/demo/load -H 'x-quorum-dev-tenant: demo-cloud'
   curl -X POST localhost:8787/v1/demo/run  -H 'x-quorum-dev-tenant: demo-cloud'
   curl localhost:8787/v1/demo/status       -H 'x-quorum-dev-tenant: demo-cloud'
   ```
   Inspect the risk score, four-level chain, deterministic blockers (removed `getOrder`,
   hardcoded key), and the Brief.
4. **Inspect the Forge wiring** (`apps/forge/manifest.yml`): `rovo:agentConnector` (assignable
   A2A agent), `rovo:agent` (Concierge), `rovo:mcp` (precheck tools), UI Kit pages, triggers,
   context consumer, lifecycle.
5. **Inspect the skill** (`skills/quorum-precheck/SKILL.md`): the same precheck from Claude Code,
   Cursor, or Copilot, with a real transcript and safety rules.
6. **Check the deviations** (`docs/DEVIATIONS.md`): what is mocked and what the upgrade path is.

## What to look for

- `packages/engine/src/deterministic.ts` — the no-LLM checks that make the demo credible.
- `packages/engine/src/prompts.ts` — `<untrusted>` handling and per-level persona prompts.
- `packages/engine/src/findings.ts` — evidence validation and dedup before publish.
- `packages/engine/src/chain.ts` + `risk.ts` — explainable escalation.
- `apps/remote/src/server.ts` — FIT, HMAC, A2A, precheck, demo routes.
- `apps/forge/src/context.ts` — Teamwork Graph → Jira REST fallback with trust labels.
- `evals/src/cases.ts` — planted bugs, benign twins, and the injection pair.
