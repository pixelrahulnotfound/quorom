# Setup

## Local checks

```bash
pnpm install
pnpm typecheck
pnpm test
pnpm check:traceability
pnpm eval:fake
```

Node 20+ and pnpm 11 are required.

## Remote (local, no external accounts)

```bash
cp .env.example .env
```

Set at least:

```dotenv
ALLOW_DEV_AUTH=true
PORT=8787
```

Then:

```bash
pnpm dev:remote
curl localhost:8787/healthz
```

With dev auth on, send `x-quorum-dev-tenant: demo-cloud` on every `/v1/*` call. This bypass is
ignored when `ALLOW_DEV_AUTH` is not `true`.

## Demo

```bash
curl -X POST localhost:8787/v1/demo/load -H 'x-quorum-dev-tenant: demo-cloud'
curl -X POST localhost:8787/v1/demo/run  -H 'x-quorum-dev-tenant: demo-cloud'
curl localhost:8787/v1/demo/status       -H 'x-quorum-dev-tenant: demo-cloud'
```

Expected: a high-risk run on `quorum-demo/shop-api#114`, deterministic blockers for the hardcoded
key and the removed `getOrder`, an L1→L4 chain, and a Brief.

## Render deployment (free tier)

The live hosted remote runs on Render from `render.yaml`: Docker web service
`quorum-remote-pixelrahul` at `https://quorum-remote-pixelrahul.onrender.com`.

- Free plan: sleeps after 15 minutes without traffic and has an ephemeral filesystem.
- `AUTO_PROVISION_TENANT=true`: the first valid Forge Invocation Token after a restart recreates
  the tenant record automatically. Demo history and the relay secret reset on restart.
- Add a free uptime monitor (for example UptimeRobot or cron-job.org) requesting
  `https://quorum-remote-pixelrahul.onrender.com/healthz` every 5–10 minutes during judging so
  the instance does not sleep.
- `GET /privacy` serves the hosted privacy page; the canonical policy is
  https://github.com/pixelrahulnotfound/quorom/blob/main/docs/PRIVACY.md.

Redeploying the remote: change the repo on `main`; Render auto-deploys from `main` (or use
**Manual Deploy** in the Render dashboard). To recreate the service, use **New → Blueprint** with
`https://github.com/pixelrahulnotfound/quorom`.

Deploy/upgrade the Forge app after changing the remote URL:

```bash
cd apps/forge
forge deploy -e production --approve SYSTEM_USER_CHANGE_RULE --non-interactive
forge install --upgrade -e production -s one-atlas-ojai.atlassian.net -p Jira --non-interactive --confirm-scopes
```

The Render service runs with `NODE_ENV=development` to use the in-memory/file-backed demo store;
the Postgres/pg-boss production path remains `apps/api` + `apps/worker`. Local
`infra/docker-compose.prod.yml` plus Tailscale Funnel remains available as a fallback for testing.

## Remote environment and local fallback

For local development run `pnpm --filter @quorum/remote dev`. For a local Docker fallback:

```bash
docker compose --env-file .env -f infra/docker-compose.prod.yml up -d --build remote
curl http://127.0.0.1:8788/healthz
```

To expose that local fallback through Tailscale Funnel on port 8443:

```bash
~/.local/opt/tailscale/tailscale --socket="$HOME/.local/share/tailscale/tailscaled.sock" \
  funnel --bg --https=8443 --yes http://127.0.0.1:8788
```

Important environment for the remote:

| Variable | Purpose |
|---|---|
| `FORGE_APP_ID` | Forge app id used as FIT audience |
| `FORGE_JWKS_URL` | Forge JWKS endpoint (default is the production JWKS above) |
| `AUTO_PROVISION_TENANT` | recreate missing tenant from valid FIT claims on ephemeral hosts |
| `REMOTE_STATE_FILE` | optional JSON snapshot path for durable local demo/tenant state |
| `ALLOW_DEV_AUTH=false` | disable the local tenant header |
| `DEMO_MODE_ENABLED=true` | expose `/v1/demo/*` |
| `GITHUB_APP_ID`, `GITHUB_PRIVATE_KEY`, `GITHUB_WEBHOOK_SECRET` | GitHub App (optional in demo) |
| `ANTHROPIC_API_KEY`, `ANTHROPIC_MODEL` | LLM (optional in demo) |

The hosted demo runs with `NODE_ENV=development` to bypass the production refusal guard;
`apps/api` and `apps/worker` remain the Postgres/pg-boss production path.

## Troubleshooting

- **401 from remote:** FIT verification failed. Check `FORGE_APP_ID`/JWKS, or set
  `ALLOW_DEV_AUTH=true` for local calls.
- **Webhook ignored:** signature mismatch or event not in `pull_request.opened|synchronize|reopened`.
- **Demo says "not loaded":** call `/v1/demo/load` first; hosted demo state is persisted in `/data/state.json` inside the remote container.
- **On-install fails with `Forge Invocation Token rejected: Expected 200 OK from the JSON Web Key Set`:** update `FORGE_JWKS_URL` to `https://forge.cdn.prod.atlassian-dev.net/.well-known/jwks.json` (the default in `apps/remote/src/env.ts`) and restart the remote.
- **On-install fails with `siteUrl: Invalid url`:** lifecycle events may omit `siteUrl`; `onInstall` resolves it via Jira `/rest/api/3/serverInfo` as a fallback.
- **Eval exits 1:** open `evals/report.md`; the fake runner fails on recall < 100%, precision
  < 100%, deterministic recall < 100%, or benign blockers/majors > 0.
