import { PgBossQueue, Store, createDatabase, QUEUE_TOPICS, type Json } from '@quorum/db';
import { DirectLLMRuntime } from '@quorum/agent-runtime';
import { GitHubApiBudgetError, GitHubAppClient } from '@quorum/github';
import { decryptSecretWithKeyring, encryptionKeyring } from '@quorum/shared/server';
import { githubAppConfigured, loadConfig } from './config.js';
import { publishGithubReview } from './publish.js';
import { processEncryptionKeyRotationSweep, processHousekeepingJob, processRetentionSweep } from './housekeeping.js';
import { executeReview, type PublishHook, type RunReviewJob } from './runner.js';
import { processTasteMiningJob, type MineTasteProfileJob } from './taste-mining.js';

async function main(): Promise<void> {
  const config = loadConfig();
  const db = createDatabase(config.DATABASE_URL);
  await db.migrate();
  const store = new Store(db);
  const queue = new PgBossQueue(config.DATABASE_URL, `quorum-worker-${process.pid}`, {
    concurrency: config.WORKER_CONCURRENCY,
    maxAttempts: config.JOB_MAX_ATTEMPTS,
  });

  if (config.LLM_ENABLED) console.info('[worker] model explanations are enabled when a tenant BYOK key is configured');

  await queue.start();
  await queue.schedule(QUEUE_TOPICS.housekeeping, '15 3 * * *', { action: 'retention-sweep' }, 'retention-sweep');
  await queue.schedule(QUEUE_TOPICS.housekeeping, '30 3 * * *', { action: 'encryption-key-rotation' }, 'encryption-key-rotation');

  const publish: PublishHook | undefined = githubAppConfigured(config)
    ? async (run, session, result, verdict) => {
        if (session.source !== 'github' || !session.prNumber) return { degraded: [] };
        const tenant = await store.getTenant(run.tenantId);
        if (!tenant?.installationId) return { degraded: [] };
        if (await store.installationIsSuspended(tenant.installationId)) return { degraded: ['GitHub App installation is suspended'] };
        const client = new GitHubAppClient(
          {
            appId: config.GITHUB_APP_ID!,
            privateKey: config.GITHUB_PRIVATE_KEY!,
            beforeApiRequest: async (installationId) => {
              const budget = await store.getGithubApiBudget(installationId);
              if (!budget) return;
              const now = Date.now();
              const retryAt = budget.retryAt && new Date(budget.retryAt).getTime() > now ? budget.retryAt : null;
              const primaryLimitAt = budget.remaining !== null && budget.remaining <= 20 && budget.resetAt && new Date(budget.resetAt).getTime() > now
                ? budget.resetAt
                : null;
              const blockedUntil = [retryAt, primaryLimitAt].filter((value): value is string => value !== null).sort().at(-1);
              if (blockedUntil) throw new GitHubApiBudgetError(installationId, blockedUntil);
            },
            recordApiResponse: (installationId, snapshot) => store.recordGithubApiBudget(installationId, snapshot),
          },
          tenant.installationId,
        );
        const outcome = await publishGithubReview(
          { store, client, webBaseUrl: config.WEB_BASE_URL },
          run,
          session,
          result,
          verdict,
        );
        return { degraded: outcome.degraded };
      }
    : undefined;

  await queue.work<Record<string, Json>>(QUEUE_TOPICS.runReview, async (job) => {
    const payload = job.payload as unknown as RunReviewJob;
    if (!payload?.runId || !payload.sessionId) return;
    console.info(`[worker] run-review ${payload.runId}`);
    let tenantLlm = null;
    if (config.LLM_ENABLED) {
      const byok = await store.getByok(payload.tenantId);
      if (byok) {
        try {
          tenantLlm = new DirectLLMRuntime({
            provider: byok.provider as 'openai' | 'anthropic' | 'openai-compatible',
            apiKey: decryptSecretWithKeyring(byok.encryptedKey, encryptionKeyring(config.ENCRYPTION_MASTER_KEY, config.ENCRYPTION_PREVIOUS_KEYS)).plaintext,
            baseUrl: byok.baseUrl ?? undefined,
            fastModel: config.LLM_FAST_MODEL,
            reviewModel: byok.model ?? config.LLM_REVIEW_MODEL,
          });
        } catch (error) {
          console.error(`[worker] could not load tenant model key for ${payload.tenantId}`, error instanceof Error ? error.message : error);
          tenantLlm = null;
        }
      }
    }
    await executeReview({ store, llm: tenantLlm, publish }, payload);
  });

  await queue.work(QUEUE_TOPICS.notify, async (job) => {
    console.info(`[worker] notify ${job.id}`);
  });

  await queue.work<Record<string, Json>>(QUEUE_TOPICS.mineProfile, async (job) => {
    if (!githubAppConfigured(config)) throw new Error('GitHub App credentials are required for taste mining');
    const payload = job.payload as unknown as MineTasteProfileJob;
    const tenant = await store.getTenant(payload.tenantId);
    if (!tenant?.installationId) throw new Error('taste mining requires a linked GitHub installation');
    const client = new GitHubAppClient({
      appId: config.GITHUB_APP_ID!,
      privateKey: config.GITHUB_PRIVATE_KEY!,
      beforeApiRequest: async (installationId) => {
        const budget = await store.getGithubApiBudget(installationId);
        if (!budget) return;
        const now = Date.now();
        const retryAt = budget.retryAt && new Date(budget.retryAt).getTime() > now ? budget.retryAt : null;
        const primaryLimitAt = budget.remaining !== null && budget.remaining <= 20 && budget.resetAt && new Date(budget.resetAt).getTime() > now
          ? budget.resetAt
          : null;
        const blockedUntil = [retryAt, primaryLimitAt].filter((value): value is string => value !== null).sort().at(-1);
        if (blockedUntil) throw new GitHubApiBudgetError(installationId, blockedUntil);
      },
      recordApiResponse: (installationId, snapshot) => store.recordGithubApiBudget(installationId, snapshot),
    }, tenant.installationId);
    const summary = await processTasteMiningJob(store, client, payload);
    console.info(`[worker] taste mining ${job.id} ${JSON.stringify(summary)}`);
  });

  await queue.work(QUEUE_TOPICS.housekeeping, async (job) => {
    const action = (job.payload as { action?: string })?.action;
    if (action === 'retention-sweep') {
      const summary = await processRetentionSweep(store);
      console.info(`[worker] retention sweep ${JSON.stringify(summary)}`);
      return;
    }
    if (action === 'encryption-key-rotation') {
      const summary = await processEncryptionKeyRotationSweep(store, config.ENCRYPTION_MASTER_KEY, config.ENCRYPTION_PREVIOUS_KEYS);
      console.info(`[worker] encryption key rotation ${JSON.stringify(summary)}`);
      return;
    }
    const deleted = await processHousekeepingJob(store, job.payload);
    console.info(`[worker] housekeeping ${job.id}${deleted ? ' purged tenant data' : ' no-op'}`);
  });

  const timer = setInterval(async () => {
    const healthy = await queue.healthy().catch(() => false);
    if (!healthy) console.error('[worker] queue health check failed');
    const deadLetters = await queue.deadLetterCount().catch(() => 0);
    if (deadLetters > 0) console.error(`[worker] ${deadLetters} review job(s) are waiting in the dead-letter queue`);
  }, config.REPORT_INTERVAL_MS);
  timer.unref();

  let stopping = false;
  const shutdown = async (signal: string) => {
    if (stopping) return;
    stopping = true;
    console.info(`[worker] ${signal} received, draining`);
    clearInterval(timer);
    await queue.stop().catch((error) => console.error('[worker] queue stop failed', error));
    await db.close().catch(() => undefined);
    process.exit(0);
  };
  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));

  console.info(`[worker] ready (concurrency=${config.WORKER_CONCURRENCY}, llm_enabled=${config.LLM_ENABLED}, tenant_byok=required)`);
}

main().catch((error) => {
  console.error('[worker] fatal', error);
  process.exit(1);
});
