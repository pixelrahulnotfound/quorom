import { describe, expect, it } from 'vitest';
import type { QueuePort, Store } from '@quorum/db';
import { buildApp } from '../src/app.js';
import { loadEnv } from '../src/env.js';

const tenantId = '11111111-1111-4111-8111-111111111111';
const repoId = '22222222-2222-4222-8222-222222222222';

describe('personal taste profile routes', () => {
  it('requires consent and queues mining only for the linked GitHub user', async () => {
    let profile: Record<string, unknown> | null = null;
    const jobs: Array<{ topic: string; payload: unknown; options: unknown }> = [];
    const store = {
      healthy: async () => true,
      incrementRateLimit: async () => 1,
      getTenant: async () => ({ id: tenantId, status: 'active', installationId: 99 }),
      getProviderLogin: async () => 'octocat',
      getProfileBySubject: async () => profile,
      createProfile: async (input: Record<string, unknown>) => {
        profile = { ...input, id: 'profile-1', consentStatus: input.consentStatus, scope: input.scope, subjectId: input.subjectId };
        return profile;
      },
      recordConsent: async (_tenant: string, _id: string, status: string) => { if (profile) profile.consentStatus = status; },
      appendAudit: async () => undefined,
      installationIsSuspended: async () => false,
      listRepos: async () => [{ id: repoId, fullName: 'acme/app' }],
    } as unknown as Store;
    const queue = {
      healthy: async () => true,
      enqueue: async (topic: string, payload: unknown, options: unknown) => { jobs.push({ topic, payload, options }); return 'job-1'; },
    } as unknown as QueuePort;
    const server = buildApp({
      store, queue, db: {} as never,
      env: loadEnv({ NODE_ENV: 'test', ALLOW_DEV_AUTH: 'true' }),
    });
    const headers = { 'x-quorum-tenant': tenantId, 'x-quorum-user': 'user-1' };

    try {
      const created = await server.inject({ method: 'POST', url: '/v1/taste/profile', headers });
      expect(created.statusCode).toBe(201);
      expect(created.json()).toMatchObject({ profile: { subjectId: 'octocat', consentStatus: 'requested' } });

      const denied = await server.inject({ method: 'POST', url: '/v1/taste/profile/mine', headers, payload: { repoIds: [repoId] } });
      expect(denied.statusCode).toBe(403);
      expect(jobs).toHaveLength(0);

      const consent = await server.inject({ method: 'PUT', url: '/v1/taste/profile/consent', headers, payload: { status: 'granted' } });
      expect(consent.statusCode).toBe(200);
      const queued = await server.inject({ method: 'POST', url: '/v1/taste/profile/mine', headers, payload: { repoIds: [repoId] } });
      expect(queued.statusCode).toBe(202);
      expect(jobs[0]).toMatchObject({ topic: 'mine-profile', payload: { profileId: 'profile-1', repoIds: [repoId] } });
    } finally {
      await server.close();
    }
  });
});
