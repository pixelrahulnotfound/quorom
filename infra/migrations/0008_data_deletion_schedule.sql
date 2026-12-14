ALTER TABLE data_deletion_requests
  ADD COLUMN IF NOT EXISTS scheduled_for timestamptz NOT NULL DEFAULT (now() + interval '30 days');

CREATE INDEX IF NOT EXISTS data_deletion_pending_idx
  ON data_deletion_requests (scheduled_for)
  WHERE status = 'pending';
