-- Quorum production core schema.
-- Extends 0001_tenant_foundation with the full tenant-owned model, immutable
-- policy/profile versions, durable jobs, and row-level security.
-- All tenant-owned tables are protected by FORCE ROW LEVEL SECURITY and keyed
-- by app.tenant_id, which the application sets per transaction.

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ---------------------------------------------------------------------------
-- Tenants and global identity
-- ---------------------------------------------------------------------------

ALTER TABLE tenants ADD COLUMN IF NOT EXISTS cloud_id text;
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS installation_id bigint;
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();
CREATE UNIQUE INDEX IF NOT EXISTS tenants_cloud_id_key ON tenants (cloud_id) WHERE cloud_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS tenants_installation_id_key ON tenants (installation_id) WHERE installation_id IS NOT NULL;

ALTER TABLE api_keys ADD COLUMN IF NOT EXISTS name text;
ALTER TABLE audit_log ADD COLUMN IF NOT EXISTS ip inet;
ALTER TABLE audit_log ADD COLUMN IF NOT EXISTS user_agent text;
ALTER TABLE audit_log ADD COLUMN IF NOT EXISTS before jsonb;
ALTER TABLE audit_log ADD COLUMN IF NOT EXISTS after jsonb;

CREATE TABLE IF NOT EXISTS github_installations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  installation_id bigint NOT NULL,
  account_login text NOT NULL,
  account_type text NOT NULL DEFAULT 'Organization',
  suspended boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, installation_id),
  UNIQUE (installation_id)
);

CREATE TABLE IF NOT EXISTS repo_settings (
  repo_id uuid PRIMARY KEY REFERENCES repos(id) ON DELETE CASCADE,
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  policy_id uuid,
  profile_overrides jsonb NOT NULL DEFAULT '{}'::jsonb,
  pre_push_enabled boolean NOT NULL DEFAULT true,
  test_execution_enabled boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS org_nodes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  type text NOT NULL CHECK (type IN ('person', 'team', 'role')),
  name text NOT NULL,
  parent_id uuid REFERENCES org_nodes(id) ON DELETE SET NULL,
  identity_id uuid,
  profile_id uuid,
  attrs jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS identities (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  github_login text,
  atlassian_account_id text,
  display_name text,
  is_bot boolean NOT NULL DEFAULT false,
  link_status text NOT NULL DEFAULT 'asserted' CHECK (link_status IN ('asserted', 'confirmed')),
  created_at timestamptz NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------------
-- Taste profiles (versioned, immutable snapshots)
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS profiles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  subject_kind text NOT NULL CHECK (subject_kind IN ('person', 'team', 'role', 'org')),
  subject_id text NOT NULL,
  scope text NOT NULL CHECK (scope IN ('person', 'team', 'role', 'org')),
  consent_status text NOT NULL DEFAULT 'none' CHECK (consent_status IN ('none', 'requested', 'granted', 'revoked')),
  visibility text NOT NULL DEFAULT 'team' CHECK (visibility IN ('private-owner', 'team', 'org')),
  display_mode text NOT NULL DEFAULT 'role' CHECK (display_mode IN ('role', 'attributed')),
  active_version_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS profile_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  profile_id uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  version integer NOT NULL,
  body jsonb NOT NULL,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'active', 'suspended', 'archived')),
  published_by uuid REFERENCES users(id) ON DELETE SET NULL,
  published_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (profile_id, version)
);

CREATE TABLE IF NOT EXISTS taste_rules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  profile_version_id uuid NOT NULL REFERENCES profile_versions(id) ON DELETE CASCADE,
  category text NOT NULL,
  statement text NOT NULL,
  severity text NOT NULL CHECK (severity IN ('blocker', 'major', 'minor', 'nit')),
  confidence numeric(4, 3) NOT NULL DEFAULT 0.5,
  evidence jsonb NOT NULL DEFAULT '[]'::jsonb,
  status text NOT NULL DEFAULT 'candidate' CHECK (status IN ('candidate', 'active', 'suspended', 'disabled'))
);

CREATE TABLE IF NOT EXISTS taste_exemplars (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  profile_version_id uuid NOT NULL REFERENCES profile_versions(id) ON DELETE CASCADE,
  body text NOT NULL,
  diff_context text,
  category text NOT NULL,
  evidence jsonb NOT NULL DEFAULT '[]'::jsonb
);

-- ---------------------------------------------------------------------------
-- Policies (versioned, immutable snapshots)
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS policies (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  repo_id uuid REFERENCES repos(id) ON DELETE CASCADE,
  name text NOT NULL,
  active_version_id uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS policy_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  policy_id uuid NOT NULL REFERENCES policies(id) ON DELETE CASCADE,
  version integer NOT NULL,
  body jsonb NOT NULL,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (policy_id, version)
);

-- ---------------------------------------------------------------------------
-- Pull requests, pre-push sessions, runs
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS prs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  repo_id uuid REFERENCES repos(id) ON DELETE CASCADE,
  number integer NOT NULL,
  title text,
  author_login text,
  base_sha text,
  head_sha text,
  state text,
  draft boolean NOT NULL DEFAULT false,
  html_url text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, repo_id, number)
);

CREATE TABLE IF NOT EXISTS review_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  repo_id uuid REFERENCES repos(id) ON DELETE SET NULL,
  repo_full_name text NOT NULL,
  actor_id uuid REFERENCES users(id) ON DELETE SET NULL,
  source text NOT NULL CHECK (source IN ('cli', 'mcp', 'a2a', 'github', 'api')),
  base_sha text NOT NULL,
  head_sha text NOT NULL,
  diff_hash text NOT NULL,
  diff text NOT NULL,
  revision integer NOT NULL DEFAULT 1,
  status text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'running', 'completed', 'failed', 'canceled')),
  policy_version_id uuid REFERENCES policy_versions(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE review_runs ADD COLUMN IF NOT EXISTS session_id uuid REFERENCES review_sessions(id) ON DELETE CASCADE;
ALTER TABLE review_runs ADD COLUMN IF NOT EXISTS pr_id uuid REFERENCES prs(id) ON DELETE SET NULL;
ALTER TABLE review_runs ADD COLUMN IF NOT EXISTS revision integer NOT NULL DEFAULT 1;
ALTER TABLE review_runs ADD COLUMN IF NOT EXISTS risk_score integer;
ALTER TABLE review_runs ADD COLUMN IF NOT EXISTS cost_usd numeric(12, 6) NOT NULL DEFAULT 0;
ALTER TABLE review_runs ADD COLUMN IF NOT EXISTS tokens_in integer NOT NULL DEFAULT 0;
ALTER TABLE review_runs ADD COLUMN IF NOT EXISTS tokens_out integer NOT NULL DEFAULT 0;
ALTER TABLE review_runs ADD COLUMN IF NOT EXISTS policy_version_id uuid REFERENCES policy_versions(id) ON DELETE SET NULL;
ALTER TABLE review_runs ADD COLUMN IF NOT EXISTS result jsonb;
ALTER TABLE review_runs ADD COLUMN IF NOT EXISTS error text;
ALTER TABLE review_runs ADD COLUMN IF NOT EXISTS started_at timestamptz;
ALTER TABLE review_runs ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();
ALTER TABLE review_runs ADD COLUMN IF NOT EXISTS repo text;
CREATE UNIQUE INDEX IF NOT EXISTS runs_idempotency_key ON review_runs (tenant_id, repo, session_id, head_sha, trigger, revision)
  WHERE session_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS run_stages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  run_id uuid NOT NULL REFERENCES review_runs(id) ON DELETE CASCADE,
  stage text NOT NULL,
  status text NOT NULL,
  ms integer NOT NULL DEFAULT 0,
  tokens_in integer NOT NULL DEFAULT 0,
  tokens_out integer NOT NULL DEFAULT 0,
  usd numeric(12, 6) NOT NULL DEFAULT 0,
  degraded jsonb NOT NULL DEFAULT '[]'::jsonb,
  detail jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE findings ADD COLUMN IF NOT EXISTS level integer;
ALTER TABLE findings ADD COLUMN IF NOT EXISTS confidence numeric(4, 3);
ALTER TABLE findings ADD COLUMN IF NOT EXISTS origin text;
ALTER TABLE findings ADD COLUMN IF NOT EXISTS side text;
ALTER TABLE findings ADD COLUMN IF NOT EXISTS suggestion text;
ALTER TABLE findings ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'open';
ALTER TABLE findings ADD COLUMN IF NOT EXISTS taste_rule_id uuid;
ALTER TABLE findings ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

CREATE TABLE IF NOT EXISTS finding_evidence (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  finding_id uuid NOT NULL REFERENCES findings(id) ON DELETE CASCADE,
  kind text NOT NULL,
  ref text NOT NULL,
  detail text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS finding_feedback (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  finding_id uuid NOT NULL REFERENCES findings(id) ON DELETE CASCADE,
  actor_id uuid REFERENCES users(id) ON DELETE SET NULL,
  signal text NOT NULL CHECK (signal IN ('helpful', 'not_helpful', 'false_positive', 'fixed', 'accepted_risk')),
  reason text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS suppressions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  profile_id uuid REFERENCES profiles(id) ON DELETE CASCADE,
  fingerprint text NOT NULL,
  reason text NOT NULL,
  expires_at timestamptz,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS human_reviews (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  run_id uuid NOT NULL REFERENCES review_runs(id) ON DELETE CASCADE,
  level integer NOT NULL,
  reviewer_id uuid REFERENCES users(id) ON DELETE SET NULL,
  decision text NOT NULL CHECK (decision IN ('approve', 'changes_requested')),
  comment text,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------------
-- Usage, A2A, webhooks, outbox, durable jobs
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS usage_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  run_id uuid REFERENCES review_runs(id) ON DELETE SET NULL,
  kind text NOT NULL,
  quantity numeric(14, 4) NOT NULL,
  unit text NOT NULL,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS a2a_tasks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  context_id text NOT NULL,
  state text NOT NULL,
  skill text,
  request jsonb NOT NULL DEFAULT '{}'::jsonb,
  result jsonb,
  error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS agent_cards (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  name text NOT NULL,
  url text NOT NULL,
  card jsonb NOT NULL,
  public_key text,
  status text NOT NULL DEFAULT 'active',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS webhook_deliveries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid REFERENCES tenants(id) ON DELETE CASCADE,
  provider text NOT NULL,
  delivery_id text NOT NULL,
  event text NOT NULL,
  status text NOT NULL DEFAULT 'received',
  received_at timestamptz NOT NULL DEFAULT now(),
  processed_at timestamptz,
  UNIQUE (provider, delivery_id)
);

CREATE TABLE IF NOT EXISTS outbox (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid REFERENCES tenants(id) ON DELETE CASCADE,
  topic text NOT NULL,
  payload jsonb NOT NULL,
  status text NOT NULL DEFAULT 'pending',
  attempts integer NOT NULL DEFAULT 0,
  next_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS quorum_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid REFERENCES tenants(id) ON DELETE CASCADE,
  topic text NOT NULL,
  payload jsonb NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'active', 'done', 'failed')),
  priority integer NOT NULL DEFAULT 5,
  attempts integer NOT NULL DEFAULT 0,
  max_attempts integer NOT NULL DEFAULT 3,
  run_at timestamptz NOT NULL DEFAULT now(),
  locked_at timestamptz,
  locked_by text,
  last_error text,
  dedupe_key text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS quorum_jobs_claim_idx ON quorum_jobs (status, topic, run_at, priority);
CREATE INDEX IF NOT EXISTS quorum_jobs_tenant_idx ON quorum_jobs (tenant_id);
CREATE UNIQUE INDEX IF NOT EXISTS quorum_jobs_dedupe_key ON quorum_jobs (topic, dedupe_key) WHERE dedupe_key IS NOT NULL;

-- ---------------------------------------------------------------------------
-- Row-level security
-- ---------------------------------------------------------------------------

DO $$
DECLARE
  table_name text;
BEGIN
  FOREACH table_name IN ARRAY ARRAY[
    'memberships', 'api_keys', 'repos', 'review_runs', 'findings', 'audit_log',
    'github_installations', 'repo_settings', 'org_nodes', 'identities',
    'profiles', 'profile_versions', 'taste_rules', 'taste_exemplars',
    'policies', 'policy_versions', 'prs', 'review_sessions', 'run_stages',
    'finding_evidence', 'finding_feedback', 'suppressions', 'human_reviews',
    'usage_events', 'a2a_tasks', 'agent_cards', 'outbox'
  ] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', table_name);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', table_name);
    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation ON %I', table_name);
    EXECUTE format(
      'CREATE POLICY tenant_isolation ON %I USING (tenant_id = nullif(current_setting(''app.tenant_id'', true), '''')::uuid) WITH CHECK (tenant_id = nullif(current_setting(''app.tenant_id'', true), '''')::uuid)',
      table_name
    );
  END LOOP;

  -- tenants itself is tenant-scoped by primary key.
  EXECUTE 'ALTER TABLE tenants ENABLE ROW LEVEL SECURITY';
  EXECUTE 'ALTER TABLE tenants FORCE ROW LEVEL SECURITY';
  EXECUTE 'DROP POLICY IF EXISTS tenant_self_select ON tenants';
  EXECUTE 'DROP POLICY IF EXISTS tenant_self_write ON tenants';
  EXECUTE 'CREATE POLICY tenant_self_select ON tenants FOR SELECT USING (id = nullif(current_setting(''app.tenant_id'', true), '''')::uuid)';
  EXECUTE 'CREATE POLICY tenant_self_write ON tenants FOR UPDATE USING (id = nullif(current_setting(''app.tenant_id'', true), '''')::uuid) WITH CHECK (id = nullif(current_setting(''app.tenant_id'', true), '''')::uuid)';
END
$$;

-- webhook_deliveries and quorum_jobs are service-internal and intentionally
-- not tenant-RLS scoped: dedupe happens before tenant resolution and the queue
-- is only reachable by workers holding the database role.

-- ---------------------------------------------------------------------------
-- SECURITY DEFINER helpers for pre-tenant-context resolution and signup
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION quorum_tenant_by_cloud_id(p_cloud_id text)
RETURNS SETOF tenants
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT * FROM tenants WHERE cloud_id = p_cloud_id AND deleted_at IS NULL
$$;

CREATE OR REPLACE FUNCTION quorum_tenant_by_installation_id(p_installation_id bigint)
RETURNS SETOF tenants
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT t.* FROM tenants t
  WHERE t.deleted_at IS NULL
    AND (t.installation_id = p_installation_id
      OR EXISTS (
        SELECT 1 FROM github_installations g
        WHERE g.tenant_id = t.id AND g.installation_id = p_installation_id
      ))
  LIMIT 1
$$;

CREATE OR REPLACE FUNCTION quorum_create_tenant(p_name text, p_slug text, p_plan text DEFAULT 'team')
RETURNS tenants
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  created tenants;
BEGIN
  INSERT INTO tenants (name, slug, plan)
  VALUES (p_name, p_slug, COALESCE(p_plan, 'team'))
  RETURNING * INTO created;
  RETURN created;
END;
$$;

REVOKE ALL ON FUNCTION quorum_tenant_by_cloud_id(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION quorum_tenant_by_installation_id(bigint) FROM PUBLIC;
REVOKE ALL ON FUNCTION quorum_create_tenant(text, text, text) FROM PUBLIC;

-- ---------------------------------------------------------------------------
-- Indexes
-- ---------------------------------------------------------------------------

CREATE INDEX IF NOT EXISTS memberships_user_idx ON memberships (user_id);
CREATE INDEX IF NOT EXISTS review_sessions_tenant_created_idx ON review_sessions (tenant_id, created_at DESC);
CREATE INDEX IF NOT EXISTS review_sessions_tenant_repo_idx ON review_sessions (tenant_id, repo_full_name, head_sha);
CREATE INDEX IF NOT EXISTS run_stages_run_idx ON run_stages (tenant_id, run_id);
CREATE INDEX IF NOT EXISTS finding_evidence_finding_idx ON finding_evidence (tenant_id, finding_id);
CREATE INDEX IF NOT EXISTS usage_events_tenant_created_idx ON usage_events (tenant_id, created_at DESC);
CREATE INDEX IF NOT EXISTS a2a_tasks_tenant_idx ON a2a_tasks (tenant_id, context_id);
CREATE INDEX IF NOT EXISTS outbox_pending_idx ON outbox (status, next_at);
