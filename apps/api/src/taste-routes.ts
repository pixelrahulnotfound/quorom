import { createHash } from 'node:crypto';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { QUEUE_TOPICS } from '@quorum/db';
import { z } from 'zod';
import { AuthError, authenticate } from './auth.js';
import type { AppDeps } from './deps.js';

const ConsentSchema = z.object({ status: z.enum(['granted', 'revoked']) });
const MineSchema = z.object({
  repoIds: z.array(z.string().uuid()).min(1).max(50).optional(),
  sinceISO: z.string().datetime().optional(),
});

export function registerTasteRoutes(app: FastifyInstance, deps: AppDeps): void {
  const { store, queue, env } = deps;

  async function ownProfile(request: FastifyRequest) {
    const principal = await authenticate(store, env, request);
    if (!principal.userId) throw new AuthError(403, 'a signed-in GitHub user is required');
    const login = await store.getProviderLogin(principal.userId, 'github');
    if (!login) throw new AuthError(403, 'a linked GitHub identity is required');
    const profile = await store.getProfileBySubject(principal.tenantId, 'person', login);
    return { principal, login, profile };
  }

  app.get('/v1/taste/profile', async (request) => {
    const { profile } = await ownProfile(request);
    return { profile };
  });

  app.post('/v1/taste/profile', async (request, reply) => {
    const { principal, login, profile } = await ownProfile(request);
    if (profile) return { profile, existing: true };
    const created = await store.createProfile({
      tenantId: principal.tenantId,
      subjectKind: 'person',
      subjectId: login,
      scope: 'person',
      consentStatus: 'requested',
      visibility: 'private-owner',
      displayMode: 'role',
    });
    await store.appendAudit({
      tenantId: principal.tenantId,
      actorId: principal.userId,
      actorType: 'user',
      action: 'taste.profile_created',
      resourceType: 'taste_profile',
      resourceId: created.id,
      after: { subject: login, consentStatus: 'requested' },
    });
    return reply.code(201).send({ profile: created });
  });

  app.put('/v1/taste/profile/consent', async (request) => {
    const { principal, profile } = await ownProfile(request);
    if (!profile) throw new AuthError(404, 'taste profile not found');
    const body = ConsentSchema.parse(request.body);
    await store.recordConsent(principal.tenantId, profile.id, body.status);
    await store.appendAudit({
      tenantId: principal.tenantId,
      actorId: principal.userId,
      actorType: 'user',
      action: body.status === 'granted' ? 'taste.consent_granted' : 'taste.consent_revoked',
      resourceType: 'taste_profile',
      resourceId: profile.id,
      after: { consentStatus: body.status },
    });
    return { ok: true, consentStatus: body.status };
  });

  app.post('/v1/taste/profile/mine', async (request, reply) => {
    const { principal, profile } = await ownProfile(request);
    if (!profile) throw new AuthError(404, 'create a taste profile first');
    if (profile.consentStatus !== 'granted') throw new AuthError(403, 'grant personal-data consent before mining review history');
    const tenant = await store.getTenant(principal.tenantId);
    if (!tenant?.installationId) throw new AuthError(409, 'connect a GitHub App installation before mining review history');
    if (await store.installationIsSuspended(tenant.installationId)) throw new AuthError(409, 'GitHub App installation is suspended');
    const body = MineSchema.parse(request.body ?? {});
    const allRepos = await store.listRepos(principal.tenantId);
    const repos = body.repoIds ? allRepos.filter((repo) => body.repoIds!.includes(repo.id)) : allRepos;
    if (repos.length === 0 || (body.repoIds && repos.length !== body.repoIds.length)) {
      throw new AuthError(400, 'select at least one connected repository');
    }
    const sinceISO = body.sinceISO ?? new Date(Date.now() - 90 * 86_400_000).toISOString();
    if (new Date(sinceISO).getTime() > Date.now()) throw new AuthError(400, 'history start must be in the past');
    const repoIds = repos.map((repo) => repo.id);
    const dedupeKey = `taste:${createHash('sha256').update(`${profile.id}|${sinceISO}|${repoIds.sort().join(',')}`).digest('hex')}`;
    const jobId = await queue.enqueue(QUEUE_TOPICS.mineProfile, {
      tenantId: principal.tenantId,
      profileId: profile.id,
      repoIds,
      sinceISO,
    }, { tenantId: principal.tenantId, dedupeKey });
    return reply.code(202).send({ queued: true, jobId });
  });
}
