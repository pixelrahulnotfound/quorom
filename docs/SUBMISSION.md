# Quorum — Devpost submission draft

## Elevator pitch

Quorum replays your organization's real review hierarchy on a pull request — peer, lead,
domain owner, security guild — with each level grounded in the diff, call graph, repo knowledge,
and Jira context. Agents advise; policy decides; humans approve.

## Inspiration

Every team has review taste that lives in people's heads: "we always ask for a test here,"
"that path needs security," "don't rename that symbol without checking callers." Generic AI
reviewers flatten that into one voice and hallucinate line comments. We wanted an agent system
that models the chain of command, explains escalation, and never pretends to be the approver.

## What it does

- **Hierarchical review.** L1 peer → L2 lead → L3 CODEOWNERS/domain owner → L4 Security &
  Architecture Guild. Risk and sensitive paths decide which levels enter.
- **Deterministic facts first.** Eight no-LLM checks catch removed symbols with stale callers,
  changed signatures, swallowed errors, missing tests, migrations without rollback, N+1 queries,
  hardcoded secrets, and SQL concatenation.
- **Grounded LLM findings.** Each level gets a persona card, policy, diff, callers/tests, and
  trusted context. Findings must cite evidence that exists in the inputs or they are dropped.
- **A human Brief.** Summary, blockers, open questions, risk, policy, and cost — so a reviewer
  knows where to look first.
- **Pre-push precheck.** A `rovo:mcp` tool and an open-source skill let Claude Code, Cursor, or
  Copilot ask which reviewers will object before a PR exists.
- **Assignable in Jira.** A `rovo:agentConnector` A2A 1.0 agent, plus a Concierge agent with
  actions for setup, demo, and review.
- **Zero-setup demo.** A seeded PR (`quorum-demo/shop-api#114`) shows a hardcoded key, a removed
  `getOrder` still called by `cart` and `checkout`, and a payments path that escalates to L4.

## How we built it

- **Forge app** (`apps/forge`): registered and deployed to production; manifest with UI Kit
  pages, triggers, consumer, lifecycle, actions, agent connector, agent, MCP; HMAC relay; context
  assembler with Teamwork Graph and Jira REST fallback.
- **Forge Remote** (`apps/remote`): hosted on HTTPS (`quorum-remote-pixelrahul.onrender.com`);
  Fastify, Forge Invocation Token/JWKS verification, GitHub HMAC, A2A JSON-RPC and SSE, GitHub App
  client, Anthropic adapter, in-memory/file-backed demo state with lazy tenant recovery after
  free-tier restarts, and an in-memory queue behind ports, demo mode.
- **Engine** (`packages/engine`): pure TypeScript pipeline — triage, deterministic checks, chain
  resolution, persona prompts, adjudication, evidence verification, publisher.
- **Shared contracts** (`packages/shared`): zod schemas, risk/pricing, redaction.
- **Evals** (`evals`): 14 planted-bug cases, a scripted fake LLM for CI, and a real-LLM runner.

## Challenges

- Keeping findings grounded: the verifier rejects evidence that is not in the diff/callers/
  context, which forced the prompts to be strict JSON and the deterministic layer to carry the
  demo.
- Modeling hierarchy without inventing authority: policy gates run after generation, and agents
  have no approve/merge tool.
- Making the demo deterministic: recorded impact plus fixture GitHub data lets the whole chain
  run without external credentials.

## Accomplishments

- 100% recall and precision on 14 eval cases with the fake runner, including a prompt-injection
  twin that produces the same findings as its clean counterpart.
- A live Forge app in Jira (`one-atlas-ojai.atlassian.net`) wired to a hosted Forge Remote with
  verified invocation tokens, install lifecycle, lazy tenant recovery, and a seeded demo path
  from PR to check run, review, and human Brief with no GitHub or Anthropic key.
- Three bonus surfaces wired in one manifest: assignable agent, MCP tools + skill, and a
  Teamwork Graph integration boundary with explicit trust labels.

## What we learned

- Deterministic checks buy credibility; the LLM is best at taste and context, not at finding
  removed symbols.
- Review hierarchy is a policy problem more than a prompt problem.
- Injection defense is mostly architecture: separate untrusted data, constrain the output schema,
  and never expose an approval tool.

## What's next

- Move the hosted remote from the Render free in-memory/file-backed demo store to the
  Postgres/pg-boss path already implemented in `apps/api` and `apps/worker`.
- Configure live GitHub App and Anthropic credentials for the hosted remote and verify a real PR.
- Live CodeGraph and DeepWiki adapters; public demo mirror and index.
- Consent-based taste mining from review history with versioned profiles.
- Record and publish the demo video; publish the Developer Console sharing link.

## Built with

TypeScript, Node.js, pnpm, Fastify, zod, React (UI Kit), Forge, GitHub Apps, Anthropic Claude,
A2A 1.0, MCP, Jira REST, Teamwork Graph, Vitest, Docker.

## Try it

Live Forge app: install from the sharing link `https://developer.atlassian.com/console/install/00ec985f-1f52-44ab-8f79-dc3bc5b4cdc2?signature=AYABeK3agKWvLpaRelbQfwlWej4AAAADAAdhd3Mta21zAEthcm46YXdzOmttczp1cy13ZXN0LTI6NzA5NTg3ODM1MjQzOmtleS83MDVlZDY3MC1mNTdjLTQxYjUtOWY5Yi1lM2YyZGNjMTQ2ZTcAuAECAQB4CxqLTo9l4lqXuFjNim1xJM%2Bp%2F3TVP9xHS2BrU5DRRucBL07E4%2B0J4yN14171aukbjgAAAH4wfAYJKoZIhvcNAQcGoG8wbQIBADBoBgkqhkiG9w0BBwEwHgYJYIZIAWUDBAEuMBEEDDrctKfPHoYPDd8NjgIBEIA7Ru8PdQZvdV5v6fmaQ7qzGLp9X11UvFpSgx0MGBM4eEhEU5lnkGSo1CxeOWcQZWO4pDvvZbe4V73oQ3sAB2F3cy1rbXMAS2Fybjphd3M6a21zOmV1LXdlc3QtMTo3MDk1ODc4MzUyNDM6a2V5LzQ2MzBjZTZiLTAwYzMtNGRlMi04NzdiLTYyN2UyMDYwZTVjYwC4AQICAHi9bVMAkme4qVQX1fQHo6ePw3H40A7cGfz7yrmSfBWMXgHOFBUrGFKD%2FrdbVH3piiZGAAAAfjB8BgkqhkiG9w0BBwagbzBtAgEAMGgGCSqGSIb3DQEHATAeBglghkgBZQMEAS4wEQQMb8fNYpDzQiJEC%2BIqAgEQgDtQW0y%2B8%2B%2FbxrVAFNzygb3VSqT89Kz1QNQeLeHS%2BwHx3gLpct6zbYPGnaLpKwWlDYrKQv0TJ5akYW2BQQAHYXdzLWttcwBLYXJuOmF3czprbXM6dXMtZWFzdC0xOjcwOTU4NzgzNTI0MzprZXkvNmMxMjBiYTAtNGNkNS00OTg1LWI4MmUtNDBhMDQ5NTJjYzU3ALgBAgIAeDYASx0XCjkny4iLV6vz%2BKtEGSGT6kdt0QRpkn6D%2FlVEAcggBYweR5I7kTQk7IP095oAAAB%2BMHwGCSqGSIb3DQEHBqBvMG0CAQAwaAYJKoZIhvcNAQcBMB4GCWCGSAFlAwQBLjARBAzHSBtOlkcAlDz84CsCARCAO6LhKWXt3wMGJAkf9WAyHf37ZdxsanMbUjYr7L56f7qDvqogbXsw7IloodWBE4rZwS4tf%2FMjKk60ah9TAgAAAAAMAAAQAAAAAAAAAAAAAAAAAGkrHYIV5aAtk5wOCt%2BYr%2Bj%2F%2F%2F%2F%2FAAAAAQAAAAAAAAAAAAAAAQAAADI3skBXHb3OloXSZ7PDYTJ9eIC%2BRcJVxeM4vEPbvTxF%2FtyRKA0m5B3Covqfkrnr8ZaUowSTJSRrEJAWJVRMYEoII%2FI%3D&product=jira`, open **Quorum Hub** in Jira,
and run **Load demo PR → Run demo review**. Reference site URLs:
- Hub: https://one-atlas-ojai.atlassian.net/jira/apps/00ec985f-1f52-44ab-8f79-dc3bc5b4cdc2/3032e930-054c-4953-8248-9cb158a31728
- Setup: https://one-atlas-ojai.atlassian.net/jira/settings/apps/00ec985f-1f52-44ab-8f79-dc3bc5b4cdc2/3032e930-054c-4953-8248-9cb158a31728

Judges need only install the app on a Jira site. No GitHub or Anthropic keys are required for
the deterministic demo; the hosted remote self-test reports GitHub and LLM as optional/off.
Privacy policy: https://github.com/pixelrahulnotfound/quorom/blob/main/docs/PRIVACY.md.
For Rovo Concierge/agent-connector and MCP surfaces, enable the app in Jira/Rovo as site admin.

Local proof:
```bash
pnpm install && pnpm test && pnpm eval:fake
cp .env.example .env   # set ALLOW_DEV_AUTH=true
pnpm dev:remote
curl -X POST localhost:8787/v1/demo/load -H 'x-quorum-dev-tenant: demo-cloud'
curl -X POST localhost:8787/v1/demo/run  -H 'x-quorum-dev-tenant: demo-cloud'
curl localhost:8787/v1/demo/status       -H 'x-quorum-dev-tenant: demo-cloud'
```

## Bonus categories

- **Best Agents (Assignable):** "Quorum Reviewer" via `rovo:agentConnector`, A2A 1.0, streaming.
- **Best app with Atlassian MCP:** "Quorum Review Tools" via `rovo:mcp` plus
  `skills/quorum-precheck/SKILL.md`.
- **Best Teamwork Graph integration:** Forge context assembler with graph/REST fallback and
  per-source trust metadata.
