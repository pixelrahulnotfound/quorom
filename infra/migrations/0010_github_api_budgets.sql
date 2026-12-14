-- Keep a conservative per-installation API budget snapshot so separate API and
-- worker processes can avoid exhausting GitHub's primary or secondary limits.
CREATE TABLE IF NOT EXISTS github_api_budgets (
  installation_id bigint PRIMARY KEY,
  rate_limit integer,
  remaining integer,
  reset_at timestamptz,
  retry_at timestamptz,
  resource text,
  updated_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT, UPDATE, DELETE ON github_api_budgets TO quorum_app;
