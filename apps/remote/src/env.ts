import { z } from 'zod';

const bool = (fallback: boolean) =>
  z
    .string()
    .optional()
    .transform((v) => (v === undefined ? fallback : /^(1|true|yes|on)$/i.test(v)));

const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(8787),
  HOST: z.string().default('0.0.0.0'),
  ROLE: z.enum(['api', 'worker', 'all']).default('all'),
  PUBLIC_BASE_URL: z.string().url().default('http://localhost:8787'),
  DATABASE_URL: z.string().optional(),
  REMOTE_STATE_FILE: z.string().optional(),
  DEMO_MODE_ENABLED: bool(true),
  ALLOW_DEV_AUTH: bool(false),
  DEMO_WEB_TENANT: z.string().optional(),
  WEB_DIST: z.string().optional(),
  AUTO_PROVISION_TENANT: bool(false),
  FORGE_APP_ID: z.string().default('dev-app'),
  FORGE_JWKS_URL: z.string().url().default('https://forge.cdn.prod.atlassian-dev.net/.well-known/jwks.json'),
  GITHUB_APP_ID: z.string().optional(),
  GITHUB_PRIVATE_KEY: z.string().optional(),
  GITHUB_WEBHOOK_SECRET: z.string().optional(),
  GITHUB_APP_SLUG: z.string().default('quorum-review'),
  ANTHROPIC_API_KEY: z.string().optional(),
  ANTHROPIC_FAST_MODEL: z.string().default('claude-3-5-haiku-latest'),
  ANTHROPIC_REVIEW_MODEL: z.string().default('claude-sonnet-4-20250514'),
  CODEGRAPH_BIN: z.string().optional(),
  DEEPWIKI_URL: z.string().default('https://mcp.deepwiki.com/mcp'),
  DEEPWIKI_TOKEN: z.string().optional(),
  LOG_LEVEL: z.string().default('info'),
  MAX_LLM_USD_PER_RUN: z.coerce.number().default(1.5),
});

export type Env = z.infer<typeof EnvSchema>;

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  return EnvSchema.parse(source);
}

export const env = loadEnv();
