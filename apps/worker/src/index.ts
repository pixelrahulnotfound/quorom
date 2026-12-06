import { PgBossQueue, Store, createDatabase, QUEUE_TOPICS, type Json } from '@quorum/db';
import { DirectLLMRuntime } from '@quorum/agent-runtime';
import { loadConfig } from './config.js';
import { executeReview, type RunReviewJob } from './runner.js';

async function main(): Promise<void> {
  const config = loadConfig();
  const db = createDatabase(config.DATABASE_URL);
  await db.migrate();
  const store = new Store(db);
  const queue = new PgBossQueue(config.DATABASE_URL, `quorum-worker-${process.pid}`);

  const llm = config.LLM_ENABLED && config.LLM_API_KEY
    ? new DirectLLMRuntime({
        provider: config.LLM_PROVIDER,
        apiKey: config.LLM_API_KEY,
        baseUrl: config.LLM_BASE_URL,
        fastModel: config.LLM_FAST_MODEL,
        reviewModel: config.LLM_REVIEW_MODEL,
      })
    : null;

  if (config.LLM_ENABLED && !llm) {
    console.warn('[worker] LLM_ENABLED=true but LLM_API_KEY missing; running deterministic-only reviews');
  }

  await queue.start();

  await queue.work<Record<string, Json>>(QUEUE_TOPICS.runReview, async (job) => {
    const payload = job.payload as unknown as RunReviewJob;
    if (!payload?.runId || !payload.sessionId) return;
    console.info(`[worker] run-review ${payload.runId}`);
    await executeReview({ store, llm }, payload);
  });

  await queue.work(QUEUE_TOPICS.notify, async (job) => {
    console.info(`[worker] notify ${job.id}`);
  });

  await queue.work(QUEUE_TOPICS.housekeeping, async (job) => {
    console.info(`[worker] housekeeping ${job.id}`);
  });

  const timer = setInterval(async () => {
    const healthy = await queue.healthy().catch(() => false);
    if (!healthy) console.error('[worker] queue health check failed');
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

  console.info(`[worker] ready (concurrency=${config.WORKER_CONCURRENCY}, llm=${Boolean(llm)})`);
}

main().catch((error) => {
  console.error('[worker] fatal', error);
  process.exit(1);
});
