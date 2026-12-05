import { A2AService } from '../src/a2a';
import { FITVerifier } from '../src/auth';
import { DemoService } from '../src/demo';
import { loadEnv, type Env } from '../src/env';
import { FixtureGitHub } from '../src/github-fixture';
import { HeuristicImpact } from '../src/impact';
import { DemoOrgSource } from '../src/org';
import { InMemoryQueue } from '../src/queue';
import { ReviewRunner } from '../src/runner';
import { buildServer } from '../src/server';
import { MemoryStore } from '../src/store';

export async function makeTestServer(overrides: Record<string, string> = {}) {
  const env: Env = loadEnv({
    NODE_ENV: 'test',
    ALLOW_DEV_AUTH: 'true',
    DEMO_MODE_ENABLED: 'true',
    GITHUB_WEBHOOK_SECRET: 'test-secret',
    PUBLIC_BASE_URL: 'http://localhost:8787',
    LOG_LEVEL: 'silent',
    ...overrides,
  });
  const store = new MemoryStore();
  const queue = new InMemoryQueue();
  const runner = new ReviewRunner({
    env,
    store,
    queue,
    llm: null,
    impact: new HeuristicImpact(),
    org: new DemoOrgSource(),
    gitFor: (tenant, run) => {
      if (tenant.cloudId === 'demo-cloud' || run.trigger === 'demo') return new FixtureGitHub();
      throw new Error('GitHub is not configured in tests');
    },
  });
  const demo = new DemoService(store, runner);
  const a2a = new A2AService(store, runner);
  const fit = new FITVerifier({ appId: env.FORGE_APP_ID, jwksUrl: env.FORGE_JWKS_URL, allowDev: env.ALLOW_DEV_AUTH });
  queue.start(async (job) => {
    if (job.type === 'review') await runner.executeRun(job.runId);
    else await runner.executePrecheck(job.precheckId);
  });
  const app = await buildServer({ env, store, queue, runner, demo, a2a, fit });
  return { app, store, queue, env, runner, demo };
}

export const devHeaders = (tenant = 'demo-cloud') => ({ 'x-quorum-dev-tenant': tenant });

export async function waitFor<T>(fn: () => Promise<T | null | undefined>, timeoutMs = 10_000): Promise<T> {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const value = await fn();
    if (value) return value;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error('timed out waiting for condition');
}
