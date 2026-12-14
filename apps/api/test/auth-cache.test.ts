import { describe, expect, it } from 'vitest';
import type { Store } from '@quorum/db';
import { buildApp } from '../src/app.js';
import { loadEnv } from '../src/env.js';

describe('request authentication cache', () => {
  it('resolves a valid API key once while applying tenant rate limits', async () => {
    let lookups = 0;
    let touches = 0;
    const store = {
      incrementRateLimit: async () => 1,
      findApiKeyByHash: async () => {
        lookups += 1;
        return { id: 'key-1', tenantId: 'tenant-1', userId: null, name: 'test', scopes: ['admin'], createdAt: new Date().toISOString(), lastUsedAt: null, expiresAt: null };
      },
      touchApiKey: async () => { touches += 1; },
      getTenant: async () => ({ id: 'tenant-1', name: 'Tenant', slug: 'tenant', plan: 'team', region: 'us', status: 'active', cloudId: null, installationId: null, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), deletedAt: null }),
    } as unknown as Store;
    const app = buildApp({
      store,
      queue: { healthy: async () => true } as never,
      db: { healthy: async () => true } as never,
      env: loadEnv({ NODE_ENV: 'test', ALLOW_DEV_AUTH: 'false' }),
    });

    const response = await app.inject({ method: 'GET', url: '/v1/me', headers: { authorization: 'Bearer qk_valid-test-key' } });

    expect(response.statusCode).toBe(200);
    expect(response.json().principal.tenantId).toBe('tenant-1');
    expect(lookups).toBe(1);
    expect(touches).toBe(1);
    await app.close();
  });
});
