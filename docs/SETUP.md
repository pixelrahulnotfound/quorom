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

`render.yaml` defines a Render free Docker web service named `quorum-remote-pixelrahul` with no
persistent disk. The free plan sleeps after 15 minutes without traffic and resets its filesystem
on restart, so the service runs with `AUTO_PROVISION_TENANT=true`: after a restart, the first
valid Forge Invocation Token recreates the tenant record automatically. Demo state is ephemeral.

1. Commit and push the repository to GitHub (`main`).
2. In the Render dashboard choose **New → Blueprint**, connect
   `https://github.com/pixelrahulnotfound/quorom`, and apply `render.yaml`.
3. Wait for the deploy to finish and confirm:
   `curl https://quorum-remote-pixelrahul.onrender.com/healthz` → `{"status":"ok",...}`.
4. If Render assigns a different service URL because the name is taken, update
   `PUBLIC_BASE_URL` in Render and `remotes[0].baseUrl` in `apps/forge/manifest.yml`.
5. Add a free uptime monitor (for example UptimeRobot or cron-job.org) that requests
   `https://quorum-remote-pixelrahul.onrender.com/healthz` every 5–10 minutes so the free
   instance does not sleep during judging. A sleeping instance cold-starts slowly and can time
   out Forge Remote requests.
6. Deploy the Forge app and upgrade the installation:

```bash
cd apps/forge
forge deploy -e production --approve SYSTEM_USER_CHANGE_RULE --non-interactive
forge install --upgrade -e production -s one-atlas-ojai.atlassian.net -p Jira --non-interactive --confirm-scopes
```

7. Reopen the app and run the live demo to confirm the new remote receives requests in Render
   logs. The old Tailscale Funnel remote can then be stopped.

The Render service runs with `NODE_ENV=development` to use the in-memory/file-backed demo store;
the Postgres/pg-boss production path remains `apps/api` + `apps/worker`. Lazy tenant provisioning
does not preserve the relay secret or demo history across Render restarts.

## Remote (hosted Forge Remote)

The hosted remote runs from `infra/docker-compose.prod.yml` as `quorum-remote-1`:

- host listener: `127.0.0.1:8788` → container `8787` (`FORGE_REMOTE_PORT=8788`)
- public HTTPS: `https://fedora-quorum.tail2cc2db.ts.net:8443` (Tailscale Funnel port 8443)
- persisted state: Docker volume `quorum_remote-data` mounted at `/data` (`REMOTE_STATE_FILE=/data/state.json`)
- FIT verification: `FORGE_APP_ID=ari:cloud:ecosystem::app/00ec985f-1f52-44ab-8f79-dc3bc5b4cdc2`,
  default JWKS `https://forge.cdn.prod.atlassian-dev.net/.well-known/jwks.json`

Start or rebuild:

```bash
docker compose --env-file .env -f infra/docker-compose.prod.yml up -d --build remote
curl https://fedora-quorum.tail2cc2db.ts.net:8443/healthz
```

Generate/activate the second Funnel port on the host:

```bash
~/.local/opt/tailscale/tailscale --socket="$HOME/.local/share/tailscale/tailscaled.sock" \
  funnel --bg --https=8443 --yes http://127.0.0.1:8788
```

Important environment for the remote:

| Variable | Purpose |
|---|---|
| `FORGE_APP_ID` | Forge app id used as FIT audience |
| `FORGE_JWKS_URL` | Forge JWKS endpoint (default is the production JWKS above) |
| `REMOTE_STATE_FILE` | JSON snapshot path for durable demo/tenant state |
| `ALLOW_DEV_AUTH=false` | disable the local tenant header |
| `DEMO_MODE_ENABLED=true` | expose `/v1/demo/*` |
| `GITHUB_APP_ID`, `GITHUB_PRIVATE_KEY`, `GITHUB_WEBHOOK_SECRET` | GitHub App (optional in demo) |
| `ANTHROPIC_API_KEY`, `ANTHROPIC_MODEL` | LLM (optional in demo) |

The hosted demo currently runs with `NODE_ENV=development` inside the container to bypass the
production refusal guard while using the file-backed store; `apps/api` and `apps/worker` remain
the Postgres/pg-boss production path.

## Forge app

The app is registered (`ari:cloud:ecosystem::app/00ec985f-1f52-44ab-8f79-dc3bc5b4cdc2`) and
installed on `one-atlas-ojai.atlassian.net`. Manifest `remotes[0].baseUrl` points at the hosted
remote above.

```bash
cd apps/forge
forge lint
forge deploy -e production --approve SYSTEM_USER_CHANGE_RULE --non-interactive
forge install -e production -s one-atlas-ojai.atlassian.net -p Jira --non-interactive --confirm-scopes
forge logs -e production --since 5m --non-interactive
```

Live URLs on `one-atlas-ojai.atlassian.net`:

- Hub: https://one-atlas-ojai.atlassian.net/jira/apps/00ec985f-1f52-44ab-8f79-dc3bc5b4cdc2/3032e930-054c-4953-8248-9cb158a31728
- Setup: https://one-atlas-ojai.atlassian.net/jira/settings/apps/00ec985f-1f52-44ab-8f79-dc3bc5b4cdc2/3032e930-054c-4953-8248-9cb158a31728

After opening the app, use **Run self-test** on the Setup page. `github` and `llm` will show
"off" on the demo remote; `store`, `queue`, `deepwiki`, and `relay` should be ready and the
deterministic demo path still runs.

Judge installation link: generate it in the Developer Console (**Distribution → Edit → Sharing →
Save changes**) and paste it here before submission.

Non-production `rovo:agentConnector` testing requires evaluator accounts to be added as app
contributors. External MCP access requires an admin to enable Quorum under Connected apps.

## Troubleshooting

- **401 from remote:** FIT verification failed. Check `FORGE_APP_ID`/JWKS, or set
  `ALLOW_DEV_AUTH=true` for local calls.
- **Webhook ignored:** signature mismatch or event not in `pull_request.opened|synchronize|reopened`.
- **Demo says "not loaded":** call `/v1/demo/load` first; hosted demo state is persisted in `/data/state.json` inside the remote container.
- **On-install fails with `Forge Invocation Token rejected: Expected 200 OK from the JSON Web Key Set`:** update `FORGE_JWKS_URL` to `https://forge.cdn.prod.atlassian-dev.net/.well-known/jwks.json` (the default in `apps/remote/src/env.ts`) and restart the remote.
- **On-install fails with `siteUrl: Invalid url`:** lifecycle events may omit `siteUrl`; `onInstall` resolves it via Jira `/rest/api/3/serverInfo` as a fallback.
- **Eval exits 1:** open `evals/report.md`; the fake runner fails on recall < 100%, precision
  < 100%, deterministic recall < 100%, or benign blockers/majors > 0.
