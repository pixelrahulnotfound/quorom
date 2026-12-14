import { PgBoss } from 'pg-boss';
import type { Job as PgBossJob } from 'pg-boss';
import type { Job, JobOptions, Json } from './types.js';

export const QUEUE_TOPICS = {
  runReview: 'run-review',
  refreshIndex: 'refresh-index',
  mineProfile: 'mine-profile',
  notify: 'notify',
  housekeeping: 'housekeeping',
  deadLetter: 'run-review-dead',
} as const;

export type QueueTopic = (typeof QUEUE_TOPICS)[keyof typeof QUEUE_TOPICS];

export interface QueuePort {
  enqueue<T extends Json>(topic: string, payload: T, options?: JobOptions): Promise<string | null>;
  work<T extends Json>(topic: string, handler: (job: Job<T>) => Promise<void>): Promise<void>;
  start(): Promise<void>;
  stop(): Promise<void>;
  healthy(): Promise<boolean>;
  deadLetterCount(): Promise<number>;
}

const PRIORITY: Record<string, number> = {
  precheck: 10,
  'run-review': 8,
  manual: 8,
  webhook: 5,
  notify: 3,
  'refresh-index': 3,
  'mine-profile': 2,
  housekeeping: 1,
};

export class PgBossQueue implements QueuePort {
  private readonly boss: PgBoss;
  private started = false;
  private readonly topics = new Set<string>();

  private readonly concurrency: number;
  private readonly maxAttempts: number;
  private readonly retryDelaySeconds: number;

  constructor(
    connectionString: string,
    private readonly workerId = `quorum-${process.pid}`,
    options: { concurrency?: number; maxAttempts?: number; retryDelaySeconds?: number } = {},
  ) {
    this.concurrency = Math.max(1, Math.floor(options.concurrency ?? 1));
    this.maxAttempts = Math.max(1, Math.floor(options.maxAttempts ?? 3));
    this.retryDelaySeconds = Math.max(1, Math.floor(options.retryDelaySeconds ?? 10));
    this.boss = new PgBoss({ connectionString, application_name: this.workerId, max: Math.max(10, this.concurrency + 2) });
  }

  async start(): Promise<void> {
    if (this.started) return;
    await this.boss.start();
    for (const topic of Object.values(QUEUE_TOPICS)) await this.ensureQueue(topic);
    this.started = true;
  }

  private async ensureQueue(topic: string): Promise<void> {
    if (this.topics.has(topic)) return;
    if (topic === QUEUE_TOPICS.runReview) {
      await this.boss.createQueue(QUEUE_TOPICS.deadLetter);
      await this.boss.createQueue(topic, { deadLetter: QUEUE_TOPICS.deadLetter });
      // createQueue is a no-op when the queue already exists, so existing installs
      // would otherwise never get the dead-letter link.
      await this.boss.updateQueue(topic, { deadLetter: QUEUE_TOPICS.deadLetter });
    } else {
      await this.boss.createQueue(topic);
    }
    this.topics.add(topic);
  }

  async enqueue<T extends Json>(topic: string, payload: T, options: JobOptions = {}): Promise<string | null> {
    if (!this.started) await this.start();
    await this.ensureQueue(topic);
    const maxAttempts = Math.max(1, Math.floor(options.maxAttempts ?? this.maxAttempts));
    return this.boss.send(topic, payload as unknown as object, {
      priority: options.priority ?? PRIORITY[topic] ?? 5,
      retryLimit: maxAttempts - 1,
      retryDelay: this.retryDelaySeconds,
      retryBackoff: true,
      singletonKey: options.dedupeKey,
      startAfter: options.runAt,
    });
  }

  async schedule<T extends Json>(topic: string, cron: string, payload: T, key: string): Promise<void> {
    if (!this.started) await this.start();
    await this.ensureQueue(topic);
    await this.boss.schedule(topic, cron, payload as unknown as object, { key, tz: 'UTC', missed: 'once' });
  }

  async work<T extends Json>(topic: string, handler: (job: Job<T>) => Promise<void>): Promise<void> {
    if (!this.started) await this.start();
    await this.ensureQueue(topic);
    await this.boss.work<T>(topic, { batchSize: this.concurrency }, async (jobs: PgBossJob<T>[]) => {
      await Promise.all(
        jobs.map((job) =>
          handler({
            id: job.id,
            tenantId: (job.data as { tenantId?: string })?.tenantId ?? null,
            topic: job.name,
            payload: job.data,
            priority: PRIORITY[topic] ?? 5,
            attempts: job.retryCount,
            maxAttempts: this.maxAttempts,
            runAt: new Date().toISOString(),
            createdAt: new Date().toISOString(),
          }),
        ),
      );
    });
  }

  async healthy(): Promise<boolean> {
    if (!this.started) return false;
    try {
      return await this.boss.isInstalled();
    } catch {
      return false;
    }
  }

  async deadLetterCount(): Promise<number> {
    if (!this.started) return 0;
    const [stats] = await this.boss.getQueueStats(QUEUE_TOPICS.deadLetter, { force: true });
    return stats?.queuedCount ?? 0;
  }

  async stop(): Promise<void> {
    if (!this.started) return;
    await this.boss.stop({ graceful: true, close: true, timeout: 30_000 });
    this.started = false;
  }
}

export class InMemoryQueue implements QueuePort {
  private handlers = new Map<string, (job: Job<Json>) => Promise<void>>();
  private pending: Job<Json>[] = [];
  private running = false;
  private stopped = false;

  async start(): Promise<void> {
    this.stopped = false;
  }

  async enqueue<T extends Json>(topic: string, payload: T, options: JobOptions = {}): Promise<string | null> {
    const job: Job<Json> = {
      id: crypto.randomUUID(),
      tenantId: options.tenantId ?? null,
      topic,
      payload,
      priority: options.priority ?? 5,
      attempts: 0,
      maxAttempts: options.maxAttempts ?? 3,
      runAt: (options.runAt ?? new Date()).toISOString(),
      createdAt: new Date().toISOString(),
    };
    this.pending.push(job);
    void this.drain();
    return job.id;
  }

  async work<T extends Json>(topic: string, handler: (job: Job<T>) => Promise<void>): Promise<void> {
    this.handlers.set(topic, handler as (job: Job<Json>) => Promise<void>);
    void this.drain();
  }

  async healthy(): Promise<boolean> {
    return !this.stopped;
  }

  async deadLetterCount(): Promise<number> {
    return 0;
  }

  async stop(): Promise<void> {
    this.stopped = true;
    this.handlers.clear();
  }

  private async drain(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      while (!this.stopped && this.pending.length > 0) {
        this.pending.sort((a, b) => b.priority - a.priority);
        const job = this.pending.shift()!;
        const handler = this.handlers.get(job.topic);
        if (!handler) {
          this.pending.push(job);
          await new Promise((resolve) => setTimeout(resolve, 25));
          continue;
        }
        try {
          await handler(job);
        } catch (error) {
          job.attempts += 1;
          if (job.attempts < job.maxAttempts) {
            this.pending.push(job);
          } else {
            console.error(`job ${job.id} (${job.topic}) exhausted retries`, error);
          }
        }
      }
    } finally {
      this.running = false;
    }
  }
}
