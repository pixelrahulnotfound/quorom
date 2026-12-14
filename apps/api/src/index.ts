import { PgBossQueue, Store, createDatabase } from '@quorum/db';
import { buildApp } from './app.js';
import { loadEnv } from './env.js';

async function main(): Promise<void> {
  const env = loadEnv();
  const db = createDatabase(env.DATABASE_URL);
  await db.migrate();
  const store = new Store(db);
  const queue = new PgBossQueue(env.DATABASE_URL, `quorum-api-${process.pid}`, { maxAttempts: env.JOB_MAX_ATTEMPTS });
  await queue.start();

  const app = buildApp({ store, queue, env, db });
  await app.listen({ port: env.PORT, host: env.HOST });
  console.info(`[api] listening on ${env.PUBLIC_BASE_URL}`);

  const shutdown = async (signal: string) => {
    console.info(`[api] ${signal} received, shutting down`);
    await app.close().catch(() => undefined);
    await queue.stop().catch(() => undefined);
    await db.close().catch(() => undefined);
    process.exit(0);
  };
  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

main().catch((error) => {
  console.error('[api] fatal', error);
  process.exit(1);
});
