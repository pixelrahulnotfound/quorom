-- Optional endpoint for OpenAI-compatible tenant providers.
ALTER TABLE byok_keys ADD COLUMN IF NOT EXISTS base_url text;
