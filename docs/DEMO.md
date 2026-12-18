# Demo script

Target: 3–4 minutes, no external credentials.

## Before recording (hosted live path — recommended)

1. Confirm the Forge app is installed on `one-atlas-ojai.atlassian.net` and the remote is up:
   `curl https://quorum-remote-pixelrahul.onrender.com/healthz` → `{"status":"ok",...}`.
2. In Jira, open **Quorum Hub**:
   https://one-atlas-ojai.atlassian.net/jira/apps/00ec985f-1f52-44ab-8f79-dc3bc5b4cdc2/3032e930-054c-4953-8248-9cb158a31728
3. Open **Setup** once and run **Run self-test** so the recording shows the live remote is healthy
   (`store`, `queue`, `deepwiki`, `relay` ready; GitHub/LLM off is expected for the zero-config demo).
4. Have `skills/quorum-precheck/SKILL.md`, `apps/forge/manifest.yml`, and `apps/remote/src/auth.ts`
   open in tabs for the architecture/trust segment.

## Before recording (local fallback)

1. `cp .env.example .env`, set `ALLOW_DEV_AUTH=true`, `DEMO_MODE=true`.
2. `pnpm dev:remote` (or `docker run` the built image).
3. `curl localhost:8787/healthz` → `{"status":"ok",...}`.
4. Optional: pre-index `quorum-demo/shop-api` on deepwiki.com for the live-knowledge segment.

## Beats

| Time | Show | Say |
|---|---|---|
| 0:00 | Title | Agents write code in minutes; review is a chain, not one voice. |
| 0:20 | Architecture diagram | Forge app + Remote engine; Rovo agent connector, MCP, Teamwork Graph. |
| 0:40 | Hub → **Load demo PR** | Seed `quorum-demo/shop-api#114`: hardcoded key, removed `getOrder`, new refund path. |
| 1:00 | Hub → **Run demo review** | Deterministic blockers fire before any model call. |
| 1:20 | Hub result / demo status | Risk score, L1 peer, L2 lead, L3 owner, L4 Security Guild; each shows why it entered. |
| 2:00 | Brief | Blockers, open questions, evidence links, policy, cost. |
| 2:20 | Manifest | `rovo:agentConnector` (assignable), `rovo:agent` (Concierge), `rovo:mcp` (precheck); lifecycle/FIT trust boundary in `lifecycle.ts` + `auth.ts`. |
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
