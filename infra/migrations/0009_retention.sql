ALTER TABLE taste_exemplars
  ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now();

CREATE INDEX IF NOT EXISTS findings_tenant_created_retention_idx
  ON findings (tenant_id, created_at);
CREATE INDEX IF NOT EXISTS taste_exemplars_tenant_created_retention_idx
  ON taste_exemplars (tenant_id, created_at);

-- A narrow SECURITY DEFINER helper lets the worker run tenant-scoped retention
-- without granting the application role unrestricted SELECT on tenants.
CREATE OR REPLACE FUNCTION quorum_active_tenant_ids()
RETURNS TABLE (id uuid)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT t.id FROM tenants t WHERE t.status = 'active' AND t.deleted_at IS NULL
$$;

REVOKE ALL ON FUNCTION quorum_active_tenant_ids() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION quorum_active_tenant_ids() TO quorum_app;
