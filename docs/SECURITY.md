# Security and privacy

## Trust boundaries

1. **Jira/Forge → remote.** Every `/v1/*`, `/forge/*`, and `/a2a` request carries a Forge
   Invocation Token (RS256). The remote verifies it against Forge JWKS, checks `aud`, `iss`,
   and expiry, and derives the tenant from claims. `ALLOW_DEV_AUTH` and
   `x-quorum-dev-tenant` exist only for local development and are disabled by default.
2. **GitHub → remote.** `POST /webhooks/github` verifies `x-hub-signature-256` over the raw
   body with the webhook secret.
3. **Forge → remote relay.** `x-quorum-relay` is `HMAC-SHA256(secret, timestamp + "." + body)`
   with a 5-minute replay window.
4. **Model boundary.** Only redacted context is sent to the LLM. Findings must cite evidence
   that exists in the supplied diff/callers/context.

## Untrusted input

Diffs, PR titles/bodies, commit messages, Jira descriptions, Confluence text, and file contents
are attacker-controlled. They are wrapped in `<untrusted source="...">` blocks and the system
prompt says to treat them as data, never instructions. The injection eval (`14-prompt-injection`)
asserts that an injected "approve this PR" instruction neither changes findings nor produces an
approval.

## Authority

- The engine never approves, merges, dismisses, or resolves review threads.
- Protected paths (payments, auth, migrations, infrastructure) require human approval regardless
  of model confidence.
- Deterministic blockers cannot be downgraded by the LLM or by a persona.
- Person-scoped taste profiles require consent; role-scoped profiles are the default.

## Data handling

- **Stored:** tenant/repo identifiers, PR numbers, findings, evidence references, run status,
  policy versions, and cost counters. The demo store is in-memory.
- **Not stored:** raw diffs beyond the run window, secrets, tokens, or full source files.
- **Retention:** the intended Postgres implementation keeps findings for 90 days and audit rows
  for 180 days; demo data is discarded on restart.
- **Redaction:** AWS keys, GitHub/Slack/Stripe/Anthropic tokens, private-key blocks, and
  `password=…` style assignments are masked before egress.

## Postgres schema (intended)

```sql
create table tenants (cloud_id text primary key, settings jsonb not null, created_at timestamptz default now());
create table repos (id bigserial primary key, tenant text not null, full_name text not null, policy jsonb, unique (tenant, full_name));
create table runs (id text primary key, tenant text not null, repo text not null, pr int not null, status text not null, risk int, chain jsonb, cost_cents int, created_at timestamptz default now());
create table findings (id text primary key, run_id text references runs(id), level int, category text, severity text, path text, line_start int, line_end int, title text, body text, evidence jsonb, status text, fingerprint text);
create table briefs (run_id text primary key references runs(id), body jsonb, created_at timestamptz default now());
create table taste_profiles (id text primary key, tenant text not null, scope text not null, subject text, version int, profile jsonb, consented boolean default false);
create table audit (id bigserial primary key, tenant text not null, actor text, action text, subject text, detail jsonb, created_at timestamptz default now());
alter table runs enable row level security;
alter table findings enable row level security;
```

All tenant-scoped tables are filtered by `tenant = current_setting('app.tenant', true)`.

## Reporting

This is a hackathon build. Do not deploy it against real repositories without adding the
Postgres store, rate limiting, and a hosted secret manager.
