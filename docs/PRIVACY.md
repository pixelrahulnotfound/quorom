# Quorum Privacy Policy

**Effective date:** December 18, 2026

Quorum is a hackathon prototype operated by Rahul Kumar. This policy describes the data the
Quorum Forge app and its Forge Remote process.

## Data we process

- Atlassian site URL, cloud ID, installation ID, app ID, and user account ID supplied by Forge
  invocation tokens.
- Configuration data needed to connect the Forge app to its remote, including a relay URL and a
  generated shared secret.
- Demo review data: repository name, pull request number, synthetic diff, findings, review
  results, and timestamps. The public demo uses synthetic fixture data.
- Operational logs containing request paths, status codes, timings, and errors. Logs do not
  intentionally contain raw source code or model prompts.

## How we use data

We use this data only to provide and secure the Quorum review experience, diagnose failures, and
respond to support requests. We do not sell personal data or use it for advertising.

## Storage and sharing

Forge platform data is processed by Atlassian under Atlassian's terms. The Quorum Forge Remote
stores tenant and demo state on its hosting provider in a private persistent volume. We do not
share data with third parties except infrastructure providers needed to run the service or when
required by law.

## Retention and deletion

Demo review data is retained while the demo service is running. Uninstalling the app marks the
associated tenant inactive. To request deletion of tenant data or ask a privacy question, email
[pg.rahul.015@gmail.com](mailto:pg.rahul.015@gmail.com). Residual copies may remain in backups
until they expire.

## Security

Forge Invocation Tokens are verified against Atlassian's JWKS, and relay requests are
authenticated with a shared secret. No method of transmission or storage is completely secure.

## Changes

We may update this policy as the prototype changes. The effective date above will be revised
when we do.
