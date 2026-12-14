import type { Store } from '@quorum/db';

interface Bucket {
  count: number;
  resetAt: number;
}

/**
 * Fixed-window limiter shared across API instances. Counters live in Postgres
 * so they survive restarts and are consistent behind a load balancer. Falls
 * back to a per-process window only if the database is unreachable, so a
 * database blip cannot turn into an open door.
 */
export class DistributedRateLimiter {
  private readonly fallback = new Map<string, Bucket>();

  constructor(
    private readonly store: Store,
    private readonly perMinute: number,
  ) {}

  async allow(key: string | string[]): Promise<boolean> {
    const windowStart = new Date(Math.floor(Date.now() / 60_000) * 60_000);
    const keys = [...new Set(Array.isArray(key) ? key : [key])];
    try {
      const counts = await Promise.all(
        keys.map((entry) => this.store.incrementRateLimit(`${entry}:${this.perMinute}`, windowStart)),
      );
      return counts.every((count) => count <= this.perMinute);
    } catch {
      return keys.map((entry) => this.allowInMemory(entry)).every(Boolean);
    }
  }

  private allowInMemory(key: string): boolean {
    const now = Date.now();
    const current = this.fallback.get(key);
    if (!current || current.resetAt <= now) {
      this.fallback.set(key, { count: 1, resetAt: now + 60_000 });
      return true;
    }
    current.count += 1;
    return current.count <= this.perMinute;
  }
}
