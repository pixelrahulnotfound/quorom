import { describe, expect, it } from 'vitest';
import type { Store } from '@quorum/db';
import { DistributedRateLimiter } from '../src/rate-limit.js';

describe('DistributedRateLimiter', () => {
  it('shares IP, tenant, and API-key windows between instances', async () => {
    const counters = new Map<string, number>();
    const store = {
      incrementRateLimit: async (bucket: string, windowStart: Date) => {
        const key = `${bucket}:${windowStart.toISOString()}`;
        const count = (counters.get(key) ?? 0) + 1;
        counters.set(key, count);
        return count;
      },
    } as unknown as Store;
    const first = new DistributedRateLimiter(store, 2);
    const second = new DistributedRateLimiter(store, 2);

    const requestKeys = ['ip:203.0.113.8', 'tenant:tenant-a', 'api-key:key-hash'];
    expect(await first.allow(requestKeys)).toBe(true);
    expect(await second.allow(requestKeys)).toBe(true);
    expect(await first.allow(requestKeys)).toBe(false);

    // A different client and key still share the workspace-wide window.
    expect(await second.allow(['ip:203.0.113.9', 'tenant:tenant-a', 'api-key:other-hash'])).toBe(false);
  });
});
