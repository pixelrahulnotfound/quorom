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
DEMO_MODE=true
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

## Remote (production)

Required environment:

| Variable | Purpose |
|---|---|
| `FORGE_APP_ID` | Forge app id used as FIT audience |
| `FORGE_JWKS_URL` | Forge JWKS endpoint |
| `GITHUB_APP_ID`, `GITHUB_PRIVATE_KEY`, `GITHUB_WEBHOOK_SECRET` | GitHub App |
| `ANTHROPIC_API_KEY`, `ANTHROPIC_MODEL` | LLM |
| `RELAY_SECRET_B64` | Forge → remote relay HMAC secret |
| `ALLOW_DEV_AUTH=false` | disable the local tenant header |

Deploy with:

```bash
docker build -f apps/remote/Dockerfile -t quorum-remote .
docker run -p 8787:8787 --env-file .env quorum-remote
```

Put the service behind HTTPS; Forge Remote requires a public HTTPS `baseUrl`.

## Forge app

1. `forge register` and replace `app.id` in `apps/forge/manifest.yml`.
2. Set `remotes[0].baseUrl` to the hosted remote.
3. `forge lint`.
4. `forge deploy` and `forge install --upgrade`.
5. Open the app → Setup → **Run self-test**.

Non-production `rovo:agentConnector` testing requires evaluator accounts to be added as app
contributors. External MCP access requires an admin to enable Quorum under Connected apps.

## Troubleshooting

- **401 from remote:** FIT verification failed. Check `FORGE_APP_ID`/JWKS, or set
  `ALLOW_DEV_AUTH=true` for local calls.
- **Webhook ignored:** signature mismatch or event not in `pull_request.opened|synchronize|reopened`.
- **Demo says "not loaded":** call `/v1/demo/load` first; demo state is in-memory.
- **Eval exits 1:** open `evals/report.md`; the fake runner fails on recall < 100%, precision
  < 100%, deterministic recall < 100%, or benign blockers/majors > 0.
