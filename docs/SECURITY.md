# Security and data handling

This document describes controls present in this repository. Quorum has no hosted production
service or completed security certification at this time. A deployment is only as secure as its
operator's network, database, secret storage, and backup configuration.

## Architecture and trust boundaries

- The production path is `apps/api` + `apps/worker` + Postgres/pg-boss. `apps/remote` is a
  separate demo implementation and is not the production API.
- The API scopes tenant-owned database operations with `Database.withTenant()` and Postgres RLS.
  Migrations `0001`–`0010` define the production schema and policies.
- GitHub webhooks are verified against the raw request body with HMAC-SHA256 and deduplicated by
  delivery id. GitHub App installation tokens are minted from the configured App credentials.
- GitHub OAuth uses signed, expiring state. Browser session tokens are random and only their
  SHA-256 hashes are stored. Production cookies are HttpOnly and Secure when served over HTTPS.
- API keys are scoped and stored as hashes. BYOK model keys are encrypted with AES-256-GCM using
  `ENCRYPTION_MASTER_KEY`; the API decrypts only to return a masked display value, and the worker
  decrypts them when a review uses the configured model. Compatible providers may have a
  tenant-configured endpoint.
- `ALLOW_DEV_AUTH` must be false in production. The API rejects production startup when it is
  enabled or when session/encryption secrets still use development defaults.

## Customer data

The production store persists review sessions, including PR diffs, runs, findings, evidence,
policies, feedback, usage, audit events, GitHub publication references, and tenant settings. The
worker does not execute repository code. The review pipeline redacts recognized secrets from
model prompts when it calls a model, but redaction is not a guarantee that every secret is found.

Workspace retention preferences are applied by a daily worker job: old findings, evidence,
feedback, stored review diffs, finding payloads in run artifacts, and taste exemplars are purged
according to the tenant's configured windows. An owner can also schedule workspace deletion;
pg-boss runs a durable purge job after a 30-day grace period, and an owner can cancel before it is
due. Hard deletion cascades through tenant-owned records. Backups remain subject to the operator's
separate backup-retention policy.

Personal review-history mining requires consent from the linked GitHub user. Revoking consent
clears the profile's active version and its draft/active rules, exemplars, and evidence. The worker
checks consent before fetching history, and the database rechecks it in the transaction that saves
a mined version.

Workspace admins can export the most recent audit events as CSV from `GET /v1/audit/export` (up to
10,000 events per export). CSV cells are quoted and spreadsheet formula prefixes are neutralized.

## Deployment requirements

- Put the API behind HTTPS and use a private network for Postgres and the worker.
- Supply unique, high-entropy `SESSION_SECRET` and `ENCRYPTION_MASTER_KEY` values through a secret
  manager. Back up the encryption key separately. To rotate it, set the new primary value and put
  old keys in comma-separated `ENCRYPTION_PREVIOUS_KEYS`; the daily worker sweep re-encrypts BYOK
  values and records an audit event. Keep previous keys configured until the sweep reports zero
  rotated keys and no unreadable values.
- Scope the GitHub App to only required repository permissions and configure webhook secret
  rotation. Keep Stripe and OAuth credentials out of logs and source control.
- Restrict database and object-storage access, encrypt persistent volumes and backups, and define
  backup retention before connecting customer repositories.
- Review logs and traces before enabling external telemetry. Request logs should not contain raw
  diffs or model prompts.

## Current gaps

- No public HTTPS staging deployment, external secret manager integration, key rotation acceptance,
  dependency/container scan gate, penetration test, or
  independent security review has been verified.
- OpenTelemetry exporters, external error reporting, alerting, SLOs, and a restore drill are not
  complete.
- Terms, privacy notice, DPA, subprocessors, and a customer-facing trust center require legal and
  operational review. This repository does not claim SOC 2, ISO 27001, or other certification.

Report vulnerabilities privately to `security@quorum.dev` before opening a public issue.
