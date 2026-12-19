import { A2AService } from './a2a';
import { FITVerifier } from './auth';
import { DemoService } from './demo';
import { createDatabase } from './database';
import { env } from './env';
import { FixtureGitHub } from './github-fixture';
import { GitHubClient } from './github';
import { HeuristicImpact } from './impact';
import { AnthropicLLM } from './llm';
import { DemoOrgSource } from './org';
import { InMemoryQueue } from './queue';
import { ReviewRunner } from './runner';
import { buildServer } from './server';
import { MemoryStore } from './store';
import type { RunRecord, Tenant } from './types';

async function main() {
  if (env.NODE_ENV === 'production') {
    throw new Error('Production startup is disabled until the Postgres-backed Store and durable queue are configured.');
  }
  const database = env.DATABASE_URL ? createDatabase(env.DATABASE_URL) : null;
  if (database) await database.migrate();
  const store = new MemoryStore(env.REMOTE_STATE_FILE);
  const queue = new InMemoryQueue();
  const llm = env.ANTHROPIC_API_KEY ? new AnthropicLLM(env) : null;
  const org = new DemoOrgSource();
  const runner = new ReviewRunner({
    env,
    store,
    queue,
    llm,
    impact: new HeuristicImpact(),
    org,
    gitFor: (tenant: Tenant, run: RunRecord) =>
      tenant.cloudId === 'demo-cloud' || run.trigger === 'demo'
        ? new FixtureGitHub()
        : new GitHubClient(env, tenant.installationId ?? 0),
  });
  const demo = new DemoService(store, runner);
  const a2a = new A2AService(store, runner);
  const fit = new FITVerifier({
    appId: env.FORGE_APP_ID,
    jwksUrl: env.FORGE_JWKS_URL,
    allowDev: env.ALLOW_DEV_AUTH,
    demoTenant: env.DEMO_WEB_TENANT,
  });

  const app = await buildServer({ env, store, queue, runner, demo, a2a, fit });
  queue.start(async (job) => {
    if (job.type === 'review') await runner.executeRun(job.runId);
    else await runner.executePrecheck(job.precheckId);
  });

  const shutdown = async () => {
    await queue.stop();
    await app.close();
    await database?.close();
    process.exit(0);
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);

  await app.listen({ port: env.PORT, host: env.HOST });
  app.log.info({ port: env.PORT, demoMode: env.DEMO_MODE_ENABLED }, 'quorum remote listening');
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
