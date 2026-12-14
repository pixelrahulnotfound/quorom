-- Review sessions need the code-host pull request reference so the worker can
-- publish a check run, inline review, and summary comment back to the PR.
ALTER TABLE review_sessions ADD COLUMN IF NOT EXISTS pr_number integer;
ALTER TABLE review_sessions ADD COLUMN IF NOT EXISTS pr_url text;
