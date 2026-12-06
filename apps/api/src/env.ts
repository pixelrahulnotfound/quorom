import { z } from 'zod';

const bool = z.preprocess((value) => (value === 'true' || value === true ? true : value === 'false' || value === false ? false : value), z.boolean());

const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(8080),
  HOST: z.string().default('0.0.0.0'),
  DATABASE_URL: z.string().default('postgres://quorum:quorum-local@localhost:5432/quorum'),
  PUBLIC_BASE_URL: z.string().default('http://localhost:8080'),
  ALLOW_DEV_AUTH: bool.default(true),
  QUORUM_BOOTSTRAP_SIGNUP_TOKEN: z.string().optional(),
  GITHUB_WEBHOOK_SECRET: z.string().optional(),
  GITHUB_TOKEN: z.string().optional(),
  RATE_LIMIT_PER_MINUTE: z.coerce.number().int().positive().default(120),
  REVIEW_WAIT_MS: z.coerce.number().int().positive().default(20_000),
  LLM_ENABLED: bool.default(false),
});

export type Env = z.infer<typeof EnvSchema>;

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const env = EnvSchema.parse(source);
  if (env.NODE_ENV === 'production' && env.ALLOW_DEV_AUTH) {
    throw new Error('ALLOW_DEV_AUTH must be false in production');
  }
  return env;
}
