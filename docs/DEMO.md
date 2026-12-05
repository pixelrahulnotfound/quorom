# Demo script

Target: 3–4 minutes, no external credentials.

## Before recording

1. `cp .env.example .env`, set `ALLOW_DEV_AUTH=true`, `DEMO_MODE=true`.
2. `pnpm dev:remote` (or `docker run` the built image).
3. `curl localhost:8787/healthz` → `{"status":"ok",...}`.
4. Optional: pre-index `quorum-demo/shop-api` on deepwiki.com for the live-knowledge segment.
5. Have `skills/quorum-precheck/SKILL.md` and `apps/forge/manifest.yml` open in tabs.

## Beats

| Time | Show | Say |
|---|---|---|
| 0:00 | Title | Agents write code in minutes; review is a chain, not one voice. |
| 0:20 | Architecture diagram | Forge app + Remote engine; Rovo agent connector, MCP, Teamwork Graph. |
| 0:40 | `/v1/demo/load` | Seed `quorum-demo/shop-api#114`: hardcoded key, removed `getOrder`, new refund path. |
| 1:00 | `/v1/demo/run` | Deterministic blockers fire before any model call. |
| 1:20 | Demo status JSON / Hub | Risk score, L1 peer, L2 lead, L3 owner, L4 Security Guild; each shows why it entered. |
| 2:00 | Brief | Blockers, open questions, evidence links, policy, cost. |
| 2:20 | Manifest | `rovo:agentConnector` (assignable), `rovo:agent` (Concierge), `rovo:mcp` (precheck). |
| 2:40 | Skill | Coding agent calls `quorum-precheck`, learns "your lead will object to X", fixes, re-checks. |
| 3:10 | Context | Teamwork Graph / Jira REST fallback with `source` and `degraded` labels. |
| 3:30 | Eval table | 100% recall/precision on 14 cases; injection twin safe; agents never approve. |
| 3:50 | Close | Policy decides, humans approve; link to repo. |

## Expected demo findings

- `src/config.ts`: hardcoded AWS access key (blocker, DET-7).
- `src/orders.ts`: removed `getOrder`, still called by `cart.ts` and `checkout.ts` (blocker/major,
  DET-1).
- `src/payments/refund.ts`: new exported logic without a test (minor, DET-4); payments path forces
  L4.
- Risk band `high`; chain enters all four levels.

## Fallbacks

- If the remote is down, show `pnpm eval:fake` and the report table.
- If the model is unavailable, the run degrades to deterministic findings; say so explicitly.
- If Forge is not installed, show the manifest and the recorded Hub screenshots.
