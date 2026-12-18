# Five-minute judge path

## Live Forge app

1. **Install the app** from the sharing link in the Devpost submission (Developer Console →
   Distribution → Sharing; add link here: `https://developer.atlassian.com/console/install/00ec985f-1f52-44ab-8f79-dc3bc5b4cdc2?signature=AYABeK3agKWvLpaRelbQfwlWej4AAAADAAdhd3Mta21zAEthcm46YXdzOmttczp1cy13ZXN0LTI6NzA5NTg3ODM1MjQzOmtleS83MDVlZDY3MC1mNTdjLTQxYjUtOWY5Yi1lM2YyZGNjMTQ2ZTcAuAECAQB4CxqLTo9l4lqXuFjNim1xJM%2Bp%2F3TVP9xHS2BrU5DRRucBL07E4%2B0J4yN14171aukbjgAAAH4wfAYJKoZIhvcNAQcGoG8wbQIBADBoBgkqhkiG9w0BBwEwHgYJYIZIAWUDBAEuMBEEDDrctKfPHoYPDd8NjgIBEIA7Ru8PdQZvdV5v6fmaQ7qzGLp9X11UvFpSgx0MGBM4eEhEU5lnkGSo1CxeOWcQZWO4pDvvZbe4V73oQ3sAB2F3cy1rbXMAS2Fybjphd3M6a21zOmV1LXdlc3QtMTo3MDk1ODc4MzUyNDM6a2V5LzQ2MzBjZTZiLTAwYzMtNGRlMi04NzdiLTYyN2UyMDYwZTVjYwC4AQICAHi9bVMAkme4qVQX1fQHo6ePw3H40A7cGfz7yrmSfBWMXgHOFBUrGFKD%2FrdbVH3piiZGAAAAfjB8BgkqhkiG9w0BBwagbzBtAgEAMGgGCSqGSIb3DQEHATAeBglghkgBZQMEAS4wEQQMb8fNYpDzQiJEC%2BIqAgEQgDtQW0y%2B8%2B%2FbxrVAFNzygb3VSqT89Kz1QNQeLeHS%2BwHx3gLpct6zbYPGnaLpKwWlDYrKQv0TJ5akYW2BQQAHYXdzLWttcwBLYXJuOmF3czprbXM6dXMtZWFzdC0xOjcwOTU4NzgzNTI0MzprZXkvNmMxMjBiYTAtNGNkNS00OTg1LWI4MmUtNDBhMDQ5NTJjYzU3ALgBAgIAeDYASx0XCjkny4iLV6vz%2BKtEGSGT6kdt0QRpkn6D%2FlVEAcggBYweR5I7kTQk7IP095oAAAB%2BMHwGCSqGSIb3DQEHBqBvMG0CAQAwaAYJKoZIhvcNAQcBMB4GCWCGSAFlAwQBLjARBAzHSBtOlkcAlDz84CsCARCAO6LhKWXt3wMGJAkf9WAyHf37ZdxsanMbUjYr7L56f7qDvqogbXsw7IloodWBE4rZwS4tf%2FMjKk60ah9TAgAAAAAMAAAQAAAAAAAAAAAAAAAAAGkrHYIV5aAtk5wOCt%2BYr%2Bj%2F%2F%2F%2F%2FAAAAAQAAAAAAAAAAAAAAAQAAADI3skBXHb3OloXSZ7PDYTJ9eIC%2BRcJVxeM4vEPbvTxF%2FtyRKA0m5B3Covqfkrnr8ZaUowSTJSRrEJAWJVRMYEoII%2FI%3D&product=jira`), choosing Jira on your Atlassian
   site. The app requests `read/write:jira-work`, `read:jira-user`, `read:confluence-content.all`,
   `search:confluence`, and `storage:app`, and exchanges data with
   `quorum-remote-pixelrahul.onrender.com`.
2. **Open Quorum Hub** from the Jira apps menu (or the Setup page under Jira Settings → Apps →
   Quorum). **Setup → Run self-test** should report `store`, `queue`, `deepwiki`, and `relay`
   ready (GitHub and LLM stay off in the zero-config demo). On **Quorum Hub**, select
   **Load demo PR** then **Run demo review**; inspect risk, the four-level chain, deterministic
   blockers, findings, and the human Brief. The issue panel shows recent demo runs.
3. **Live deployment details:** Forge production environment, app id
   `ari:cloud:ecosystem::app/00ec985f-1f52-44ab-8f79-dc3bc5b4cdc2`, reference site
   `one-atlas-ojai.atlassian.net`, hosted remote `https://quorum-remote-pixelrahul.onrender.com`
   (Render free tier; see `docs/DEVIATIONS.md`). Privacy policy:
   https://github.com/pixelrahulnotfound/quorom/blob/main/docs/PRIVACY.md.

## Local proof (no Atlassian account needed)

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
- `apps/remote/src/auth.ts` — Forge Invocation Token verification against the production JWKS.
- `evals/src/cases.ts` — planted bugs, benign twins, and the injection pair.
