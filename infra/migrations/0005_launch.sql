-- Sellable v1 additions: browser sessions, invites, billing, GitHub publishing
-- state, BYOK keys, distributed rate limits, tenant settings, and data
-- deletion requests. Tenant-owned tables get the same tenant_isolation RLS
-- policy as the rest of the control plane.

-- Browser sessions (looked up by token hash before the tenant is known).
CREATE TABLE IF NOT EXISTS auth_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  tenant_id uuid REFERENCES tenants(id) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE,
  user_agent text,
  ip inet,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz
);

CREATE INDEX IF NOT EXISTS auth_sessions_user_idx ON auth_sessions (user_id);
CREATE INDEX IF NOT EXISTS auth_sessions_expiry_idx ON auth_sessions (expires_at);

-- External identities linked to a user (GitHub OAuth today).
CREATE TABLE IF NOT EXISTS user_identities (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  provider text NOT NULL,
  provider_user_id text NOT NULL,
  login text,
  avatar_url text,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (provider, provider_user_id)
);

CREATE INDEX IF NOT EXISTS user_identities_user_idx ON user_identities (user_id);

-- Workspace invitations.
CREATE TABLE IF NOT EXISTS tenant_invites (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  email text NOT NULL,
  role text NOT NULL DEFAULT 'reviewer',
  token_hash text NOT NULL UNIQUE,
  invited_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  accepted_at timestamptz
);

CREATE INDEX IF NOT EXISTS tenant_invites_tenant_idx ON tenant_invites (tenant_id, created_at DESC);

-- Subscription state mirrored from Stripe.
CREATE TABLE IF NOT EXISTS subscriptions (
  tenant_id uuid PRIMARY KEY REFERENCES tenants(id) ON DELETE CASCADE,
  plan text NOT NULL DEFAULT 'open_source',
  status text NOT NULL DEFAULT 'active',
  stripe_customer_id text,
  stripe_subscription_id text UNIQUE,
  seats integer NOT NULL DEFAULT 1,
  current_period_end timestamptz,
  trial_ends_at timestamptz,
  cancel_at_period_end boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS subscriptions_stripe_customer_idx ON subscriptions (stripe_customer_id);

-- Publication state for GitHub check runs, reviews, and summary comments.
CREATE TABLE IF NOT EXISTS github_publications (
  run_id uuid PRIMARY KEY REFERENCES review_runs(id) ON DELETE CASCADE,
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  check_run_id bigint,
  review_id bigint,
  comment_id bigint,
  status text NOT NULL DEFAULT 'pending',
  error text,
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Encrypted tenant-owned model keys (BYOK).
CREATE TABLE IF NOT EXISTS byok_keys (
  tenant_id uuid PRIMARY KEY REFERENCES tenants(id) ON DELETE CASCADE,
  provider text NOT NULL,
  encrypted_key text NOT NULL,
  model text,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Tenant-level settings mirrored from the settings page.
CREATE TABLE IF NOT EXISTS tenant_settings (
  tenant_id uuid PRIMARY KEY REFERENCES tenants(id) ON DELETE CASCADE,
  body jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Outbound email queue (invites, magic links, failure notices).
CREATE TABLE IF NOT EXISTS email_outbox (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid REFERENCES tenants(id) ON DELETE CASCADE,
  to_email text NOT NULL,
  subject text NOT NULL,
  body text NOT NULL,
  status text NOT NULL DEFAULT 'pending',
  created_at timestamptz NOT NULL DEFAULT now(),
  sent_at timestamptz
);

CREATE INDEX IF NOT EXISTS email_outbox_pending_idx ON email_outbox (status, created_at);

-- Customer data deletion requests.
CREATE TABLE IF NOT EXISTS data_deletion_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  requested_by uuid REFERENCES users(id) ON DELETE SET NULL,
  status text NOT NULL DEFAULT 'pending',
  note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz
);

CREATE INDEX IF NOT EXISTS data_deletion_requests_tenant_idx ON data_deletion_requests (tenant_id, created_at DESC);

-- Fixed-window counters shared across API instances.
CREATE TABLE IF NOT EXISTS rate_limit_counters (
  bucket text NOT NULL,
  window_start timestamptz NOT NULL,
  count integer NOT NULL DEFAULT 0,
  PRIMARY KEY (bucket, window_start)
);

CREATE INDEX IF NOT EXISTS rate_limit_counters_window_idx ON rate_limit_counters (window_start);

-- Apply tenant isolation to every tenant-owned table added above.
DO $$
DECLARE table_name text;
BEGIN
  FOREACH table_name IN ARRAY ARRAY[
    'tenant_invites',
    'subscriptions',
    'github_publications',
    'byok_keys',
    'tenant_settings',
    'email_outbox',
    'data_deletion_requests'
  ] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', table_name);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', table_name);
    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation ON %I', table_name);
    EXECUTE format(
      'CREATE POLICY tenant_isolation ON %I USING (tenant_id = nullif(current_setting(''app.tenant_id'', true), '''')::uuid) WITH CHECK (tenant_id = nullif(current_setting(''app.tenant_id'', true), '''')::uuid)',
      table_name
    );
  END LOOP;
END
$$;

-- auth_sessions, user_identities, and rate_limit_counters are resolved before
-- a tenant context exists, so they are intentionally not tenant-isolated. They
-- are only queried by hash or by the owning session and never expose tenant
-- data to another tenant's request.
GRANT SELECT, INSERT, UPDATE, DELETE ON auth_sessions TO quorum_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON user_identities TO quorum_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON rate_limit_counters TO quorum_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON tenant_invites TO quorum_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON subscriptions TO quorum_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON github_publications TO quorum_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON byok_keys TO quorum_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON tenant_settings TO quorum_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON email_outbox TO quorum_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON data_deletion_requests TO quorum_app;
