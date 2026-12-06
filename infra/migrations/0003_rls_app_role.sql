-- Dedicated application role. RLS is enforced for this role because it is not
-- the table owner and does not have BYPASSRLS. Migrations and SECURITY DEFINER
-- helpers run as the owning role, which is the only role allowed to resolve a
-- tenant before app.tenant_id is known.

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'quorum_app') THEN
    CREATE ROLE quorum_app NOLOGIN;
  END IF;
END
$$;

GRANT USAGE ON SCHEMA public TO quorum_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO quorum_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO quorum_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO quorum_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO quorum_app;

-- Sanity check: the app role must not be able to bypass RLS.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_roles WHERE rolname = 'quorum_app' AND (rolsuper OR rolbypassrls)
  ) THEN
    RAISE EXCEPTION 'quorum_app must not be superuser or have BYPASSRLS';
  END IF;
END
$$;
