import { z } from 'zod';

const bool = z.preprocess((value) => (value === 'true' || value === true ? true : value === 'false' || value === false ? false : value), z.boolean());

const ConfigSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  DATABASE_URL: z.string().default('postgres://quorum:quorum-local@localhost:5432/quorum'),
  WORKER_CONCURRENCY: z.coerce.number().int().positive().default(2),
  LLM_ENABLED: bool.default(false),
  LLM_PROVIDER: z.enum(['openai', 'anthropic', 'openai-compatible']).default('anthropic'),
  LLM_API_KEY: z.string().optional(),
  LLM_BASE_URL: z.string().optional(),
  LLM_FAST_MODEL: z.string().default('claude-haiku-4-5'),
  LLM_REVIEW_MODEL: z.string().default('claude-sonnet-4-5'),
  REPORT_INTERVAL_MS: z.coerce.number().int().positive().default(30_000),
});

export type WorkerConfig = z.infer<typeof ConfigSchema>;

export function loadConfig(source: NodeJS.ProcessEnv = process.env): WorkerConfig {
  return ConfigSchema.parse(source);
}
