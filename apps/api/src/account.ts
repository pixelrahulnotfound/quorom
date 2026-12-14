import { randomBytes } from 'node:crypto';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { parseTenantSettings, planFor, TenantSettingsSchema } from '@quorum/shared';
import { decryptSecretWithKeyring, encryptSecret, encryptionKeyring, maskSecret, signState, verifyState } from '@quorum/shared/server';
import type { AppDeps } from './deps.js';
import {
  AuthError,
  atLeast,
  authenticate,
  authenticateBrowserSession,
  clearSessionCookie,
  hashSessionToken,
  scopesForRole,
  sessionCookie,
  type Principal,
} from './auth.js';
import { entitlementsFor } from './billing.js';
import { githubAuthorizeUrl, exchangeGithubCode, fetchGithubUser } from '@quorum/github';
import { oauthConfigured } from './env.js';

const ROLE = z.enum(['owner', 'admin', 'maintainer', 'reviewer', 'viewer']);

export function registerAccountRoutes(app: FastifyInstance, deps: AppDeps): void {
  const { store, env } = deps;
  const secureCookie = env.NODE_ENV === 'production' || env.PUBLIC_BASE_URL.startsWith('https');
  const sessionTtlSeconds = env.SESSION_TTL_HOURS * 3600;

  async function guard(request: FastifyRequest, role: Principal['role'] = 'viewer', scope = 'review:read'): Promise<Principal> {
    const principal = await authenticate(store, env, request);
    if (!atLeast(principal.role, role)) throw new AuthError(403, `${role} role required`);
    if (!principal.scopes.includes(scope) && !principal.scopes.includes('admin')) throw new AuthError(403, `missing scope ${scope}`);
    return principal;
  }

  function requireBrowser(request: FastifyRequest) {
    return authenticateBrowserSession(store, request);
  }

  function issueSession(reply: FastifyReply, token: string): void {
    reply.header('set-cookie', sessionCookie(token, sessionTtlSeconds, secureCookie));
  }

  function redirectUri(): string {
    return `${env.PUBLIC_BASE_URL.replace(/\/$/, '')}/v1/auth/github/callback`;
  }

  function installUrl(tenantId: string): string | null {
    if (!env.GITHUB_APP_SLUG) return null;
    const state = signState({ tenantId, purpose: 'install' }, env.SESSION_SECRET, 900);
    return `https://github.com/apps/${env.GITHUB_APP_SLUG}/installations/new?state=${encodeURIComponent(state)}`;
  }

  async function createSessionForUser(userId: string, tenantId: string | null, request: FastifyRequest): Promise<string> {
    const raw = `qs_${randomBytes(32).toString('base64url')}`;
    await store.createAuthSession({
      userId,
      tenantId,
      tokenHash: hashSessionToken(raw),
      userAgent: typeof request.headers['user-agent'] === 'string' ? request.headers['user-agent'] : null,
      ip: request.ip,
      expiresAt: new Date(Date.now() + sessionTtlSeconds * 1000),
    });
    return raw;
  }

  app.get('/v1/auth/config', async () => ({
    githubOAuth: oauthConfigured(env),
    billing: Boolean(env.STRIPE_SECRET_KEY && env.STRIPE_TEAM_PRICE_ID),
    devAuth: env.ALLOW_DEV_AUTH,
    signupTokenRequired: Boolean(env.QUORUM_BOOTSTRAP_SIGNUP_TOKEN),
  }));

  app.get('/v1/auth/github/start', async (request, reply) => {
    if (!oauthConfigured(env)) throw new AuthError(503, 'GitHub OAuth is not configured');
    const query = request.query as { tenant?: string; redirect?: string };
    const state = signState(
      { purpose: 'login', tenantId: query.tenant ?? null, redirect: query.redirect ?? '/app' },
      env.SESSION_SECRET,
      600,
    );
    return reply.redirect(githubAuthorizeUrl({ clientId: env.GITHUB_CLIENT_ID! }, redirectUri(), state));
  });

  app.get('/v1/auth/github/callback', async (request, reply) => {
    if (!oauthConfigured(env)) throw new AuthError(503, 'GitHub OAuth is not configured');
    const query = request.query as { code?: string; state?: string };
    if (!query.code || !query.state) throw new AuthError(400, 'missing code or state');
    const state = verifyState<{ purpose: string; tenantId?: string | null; redirect?: string }>(query.state, env.SESSION_SECRET);
    if (!state || state.purpose !== 'login') throw new AuthError(400, 'invalid or expired state');
    const oauth = { clientId: env.GITHUB_CLIENT_ID!, clientSecret: env.GITHUB_CLIENT_SECRET! };
    const accessToken = await exchangeGithubCode(oauth, query.code, redirectUri());
    const githubUser = await fetchGithubUser(oauth, accessToken);
    const email = githubUser.email ?? `${githubUser.login}@users.noreply.github.com`;
    const user = await store.upsertIdentityUser({
      provider: 'github',
      providerUserId: String(githubUser.id),
      login: githubUser.login,
      email,
      name: githubUser.name ?? githubUser.login,
      avatar: githubUser.avatarUrl,
    });
    const memberships = await store.listUserMemberships(user.id);
    const requested = state.tenantId ? memberships.find((membership) => membership.tenantId === state.tenantId) : undefined;
    const tenantId = requested?.tenantId ?? memberships[0]?.tenantId ?? null;
    const token = await createSessionForUser(user.id, tenantId, request);
    issueSession(reply, token);
    const target = tenantId ? (state.redirect ?? '/app') : '/onboarding';
    return reply.redirect(`${env.WEB_BASE_URL.replace(/\/$/, '')}${target.startsWith('/') ? target : '/app'}`);
  });

  app.post('/v1/auth/dev-login', async (request, reply) => {
    if (!env.ALLOW_DEV_AUTH) throw new AuthError(404, 'not found');
    const body = z.object({ email: z.string().email(), name: z.string().max(120).optional(), tenantId: z.string().uuid().optional() }).parse(request.body);
    const user = await store.upsertUser(body.email, body.name ?? null);
    const memberships = await store.listUserMemberships(user.id);
    const tenantId = body.tenantId ?? memberships[0]?.tenantId ?? null;
    if (body.tenantId && !memberships.some((membership) => membership.tenantId === body.tenantId)) {
      throw new AuthError(403, 'not a member of that workspace');
    }
    const token = await createSessionForUser(user.id, tenantId, request);
    issueSession(reply, token);
    return { authenticated: true, user: { id: user.id, email: user.email, name: user.name }, tenantId };
  });

  app.post('/v1/auth/logout', async (request, reply) => {
    const header = request.headers.cookie;
    const match = header?.match(new RegExp('quorum_session=([^;]+)'));
    if (match?.[1]) await store.revokeAuthSessionByHash(hashSessionToken(decodeURIComponent(match[1])));
    reply.header('set-cookie', clearSessionCookie(secureCookie));
    return { ok: true };
  });

  app.get('/v1/auth/session', async (request) => {
    const browser = await requireBrowser(request);
    if (!browser) return { authenticated: false };
    const { user, session } = browser;
    const memberships = await store.listUserMemberships(user.id);
    const activeTenantId = session.tenantId ?? memberships[0]?.tenantId ?? null;
    const membership = memberships.find((entry) => entry.tenantId === activeTenantId);
    const entitlements = activeTenantId ? await entitlementsFor(store, activeTenantId) : null;
    return {
      authenticated: true,
      user: { id: user.id, email: user.email, name: user.name, avatar: user.avatar },
      tenantId: activeTenantId,
      role: membership?.role ?? null,
      scopes: membership ? scopesForRole(membership.role) : [],
      workspaces: memberships.map((entry) => ({
        tenantId: entry.tenantId,
        name: entry.tenantName,
        slug: entry.tenantSlug,
        plan: entry.tenantPlan,
        role: entry.role,
      })),
      installUrl: activeTenantId ? installUrl(activeTenantId) : null,
      entitlements,
    };
  });

  app.post('/v1/auth/select-workspace', async (request) => {
    const browser = await requireBrowser(request);
    if (!browser) throw new AuthError(401, 'authentication required');
    const body = z.object({ tenantId: z.string().uuid() }).parse(request.body);
    const membership = await store.getMembership(body.tenantId, browser.user.id);
    if (!membership) throw new AuthError(403, 'not a member of that workspace');
    await store.setSessionTenant(browser.session.id, body.tenantId);
    return { ok: true, tenantId: body.tenantId, role: membership.role };
  });

  app.get('/v1/invites/:token', async (request, reply) => {
    const { token } = request.params as { token: string };
    const invite = await store.getInviteByHash(hashSessionToken(token));
    if (!invite) return reply.code(404).send({ error: { code: 'not_found', message: 'Invite not found or expired' } });
    return { invite: { email: invite.email, role: invite.role, tenantName: invite.tenantName, tenantSlug: invite.tenantSlug } };
  });

  app.post('/v1/auth/accept-invite', async (request) => {
    const browser = await requireBrowser(request);
    if (!browser) throw new AuthError(401, 'authentication required');
    const body = z.object({ token: z.string().min(10) }).parse(request.body);
    const invite = await store.getInviteByHash(hashSessionToken(body.token));
    if (!invite) throw new AuthError(404, 'invite not found or expired');
    if (invite.email.toLowerCase() !== browser.user.email.toLowerCase()) {
      throw new AuthError(403, 'invite was issued to a different email address');
    }
    await store.addMembership(invite.tenantId, browser.user.id, invite.role);
    await store.acceptInvite(invite.tenantId, invite.id);
    await store.setSessionTenant(browser.session.id, invite.tenantId);
    await store.appendAudit({
      tenantId: invite.tenantId,
      actorId: browser.user.id,
      actorType: 'user',
      action: 'member.joined',
      resourceType: 'membership',
      resourceId: browser.user.id,
      after: { role: invite.role },
    });
    return { ok: true, tenantId: invite.tenantId, role: invite.role };
  });

  app.get('/v1/workspaces', async (request) => {
    const browser = await requireBrowser(request);
    if (!browser) throw new AuthError(401, 'authentication required');
    const memberships = await store.listUserMemberships(browser.user.id);
    return {
      workspaces: memberships.map((entry) => ({
        tenantId: entry.tenantId,
        name: entry.tenantName,
        slug: entry.tenantSlug,
        plan: entry.tenantPlan,
        role: entry.role,
      })),
    };
  });

  app.post('/v1/workspaces', async (request, reply) => {
    const browser = await requireBrowser(request);
    if (!browser) throw new AuthError(401, 'authentication required');
    const body = z
      .object({ name: z.string().min(1).max(120), slug: z.string().regex(/^[a-z0-9-]{2,50}$/), plan: z.enum(['open_source', 'team']).optional() })
      .parse(request.body);
    const existing = await store.getTenantBySlug(body.slug);
    if (existing) return reply.code(409).send({ error: { code: 'slug_taken', message: 'Workspace slug already exists' } });
    const trialDays = planFor('team').trialDays;
    const tenant = await store.createWorkspace({
      name: body.name,
      slug: body.slug,
      userId: browser.user.id,
      trialEndsAt: new Date(Date.now() + trialDays * 86_400_000),
    });
    await store.setSessionTenant(browser.session.id, tenant.id);
    await store.appendAudit({
      tenantId: tenant.id,
      actorId: browser.user.id,
      actorType: 'user',
      action: 'workspace.created',
      resourceType: 'tenant',
      resourceId: tenant.id,
      after: { name: body.name, slug: body.slug },
    });
    reply.code(201);
    return { tenantId: tenant.id, name: tenant.name, slug: tenant.slug, plan: tenant.plan, trialDays };
  });

  // --- members -----------------------------------------------------------

  app.get('/v1/members', async (request) => {
    const principal = await guard(request, 'viewer');
    return { members: await store.listMemberships(principal.tenantId) };
  });

  app.get('/v1/members/invites', async (request) => {
    const principal = await guard(request, 'admin');
    return { invites: await store.listInvites(principal.tenantId) };
  });

  app.post('/v1/members/invites', async (request, reply) => {
    const principal = await guard(request, 'admin', 'admin');
    const body = z.object({ email: z.string().email(), role: ROLE.default('reviewer') }).parse(request.body);
    if (body.role === 'owner') throw new AuthError(400, 'cannot invite a second owner');
    const token = `qi_${randomBytes(24).toString('base64url')}`;
    const invite = await store.createInvite({
      tenantId: principal.tenantId,
      email: body.email,
      role: body.role,
      tokenHash: hashSessionToken(token),
      invitedBy: principal.userId,
      expiresAt: new Date(Date.now() + 7 * 86_400_000),
    });
    const acceptUrl = `${env.WEB_BASE_URL.replace(/\/$/, '')}/login?invite=${encodeURIComponent(token)}`;
    await store.enqueueEmail({
      tenantId: principal.tenantId,
      toEmail: body.email,
      subject: 'You have been invited to a Quorum workspace',
      body: `Accept your invite: ${acceptUrl}`,
    });
    await store.appendAudit({
      tenantId: principal.tenantId,
      actorId: principal.userId,
      actorType: 'user',
      action: 'member.invited',
      resourceType: 'invite',
      resourceId: invite.id,
      after: { email: body.email, role: body.role },
    });
    reply.code(201);
    return { invite, acceptUrl };
  });

  app.delete('/v1/members/invites/:id', async (request, reply) => {
    const principal = await guard(request, 'admin', 'admin');
    const { id } = request.params as { id: string };
    const deleted = await store.deleteInvite(principal.tenantId, id);
    if (!deleted) return reply.code(404).send({ error: { code: 'not_found', message: 'Invite not found' } });
    return { deleted: true };
  });

  app.patch('/v1/members/:userId', async (request, reply) => {
    const principal = await guard(request, 'admin', 'admin');
    const { userId } = request.params as { userId: string };
    const body = z.object({ role: ROLE }).parse(request.body);
    const target = await store.getMembership(principal.tenantId, userId);
    if (!target) return reply.code(404).send({ error: { code: 'not_found', message: 'Member not found' } });
    if (target.role === 'owner' && body.role !== 'owner') {
      const members = await store.listMemberships(principal.tenantId);
      if (members.filter((member) => member.role === 'owner').length <= 1) {
        return reply.code(409).send({ error: { code: 'last_owner', message: 'Cannot demote the last owner' } });
      }
    }
    await store.updateMembershipRole(principal.tenantId, userId, body.role);
    await store.appendAudit({ tenantId: principal.tenantId, actorId: principal.userId, actorType: 'user', action: 'member.role_changed', resourceType: 'membership', resourceId: userId, after: { role: body.role } });
    return { ok: true, role: body.role };
  });

  app.delete('/v1/members/:userId', async (request, reply) => {
    const principal = await guard(request, 'admin', 'admin');
    const { userId } = request.params as { userId: string };
    if (userId === principal.userId) return reply.code(409).send({ error: { code: 'cannot_remove_self', message: 'Use another owner to remove yourself' } });
    const target = await store.getMembership(principal.tenantId, userId);
    if (!target) return reply.code(404).send({ error: { code: 'not_found', message: 'Member not found' } });
    await store.removeMembership(principal.tenantId, userId);
    await store.appendAudit({ tenantId: principal.tenantId, actorId: principal.userId, actorType: 'user', action: 'member.removed', resourceType: 'membership', resourceId: userId });
    return { removed: true };
  });

  // --- BYOK model keys ---------------------------------------------------

  app.get('/v1/byok', async (request) => {
    const principal = await guard(request, 'admin');
    const key = await store.getByok(principal.tenantId);
    if (!key) return { configured: false, provider: null, maskedKey: null, model: null, baseUrl: null, updatedAt: null };
    const plaintext = decryptSecretWithKeyring(key.encryptedKey, encryptionKeyring(env.ENCRYPTION_MASTER_KEY, env.ENCRYPTION_PREVIOUS_KEYS)).plaintext;
    return { configured: true, provider: key.provider, maskedKey: maskSecret(plaintext), model: key.model, baseUrl: key.baseUrl, updatedAt: key.updatedAt };
  });

  app.put('/v1/byok', async (request) => {
    const principal = await guard(request, 'admin', 'admin');
    const body = z
      .object({ provider: z.enum(['anthropic', 'openai', 'openai-compatible']), apiKey: z.string().min(12).max(500), model: z.string().max(120).optional(), baseUrl: z.string().url().max(500).optional() })
      .parse(request.body);
    const key = await store.putByok({
      tenantId: principal.tenantId,
      provider: body.provider,
      encryptedKey: encryptSecret(body.apiKey, env.ENCRYPTION_MASTER_KEY),
      model: body.model ?? null,
      baseUrl: body.provider === 'openai-compatible' ? body.baseUrl ?? null : null,
      updatedBy: principal.userId,
    });
    await store.appendAudit({ tenantId: principal.tenantId, actorId: principal.userId, actorType: 'user', action: 'byok.updated', resourceType: 'byok_key', resourceId: principal.tenantId, after: { provider: body.provider } });
    return { configured: true, provider: key.provider, maskedKey: maskSecret(body.apiKey), model: key.model, baseUrl: key.baseUrl };
  });

  app.delete('/v1/byok', async (request) => {
    const principal = await guard(request, 'admin', 'admin');
    await store.deleteByok(principal.tenantId);
    await store.appendAudit({ tenantId: principal.tenantId, actorId: principal.userId, actorType: 'user', action: 'byok.deleted', resourceType: 'byok_key', resourceId: principal.tenantId });
    return { configured: false, provider: null, maskedKey: null, model: null, baseUrl: null, updatedAt: null };
  });

  // --- settings ----------------------------------------------------------

  app.get('/v1/settings', async (request) => {
    const principal = await guard(request, 'viewer');
    const stored = await store.getTenantSettings(principal.tenantId);
    return { settings: parseTenantSettings(stored ?? {}), plan: await entitlementsFor(store, principal.tenantId) };
  });

  app.put('/v1/settings', async (request) => {
    const principal = await guard(request, 'admin', 'admin');
    const body = z.object({ settings: TenantSettingsSchema }).parse(request.body);
    const saved = await store.putTenantSettings(principal.tenantId, body.settings as never, principal.userId);
    await store.appendAudit({ tenantId: principal.tenantId, actorId: principal.userId, actorType: 'user', action: 'settings.updated', resourceType: 'tenant_settings', resourceId: principal.tenantId });
    return { settings: parseTenantSettings(saved) };
  });

  // --- data deletion -----------------------------------------------------

  app.post('/v1/data/deletion', async (request, reply) => {
    const principal = await guard(request, 'owner', 'admin');
    const body = z.object({ note: z.string().max(500).optional() }).parse(request.body ?? {});
    const scheduledFor = new Date(Date.now() + 30 * 86_400_000);
    const record = await store.requestDataDeletion({ tenantId: principal.tenantId, requestedBy: principal.userId, note: body.note ?? null, scheduledFor });
    try {
      await deps.queue.enqueue(
        'housekeeping',
        { action: 'purge-tenant', tenantId: principal.tenantId, requestId: record.id },
        { tenantId: principal.tenantId, runAt: scheduledFor, dedupeKey: `data-deletion:${record.id}` },
      );
    } catch (error) {
      await store.cancelDataDeletionRequest(principal.tenantId, record.id).catch(() => undefined);
      throw error;
    }
    await store.appendAudit({ tenantId: principal.tenantId, actorId: principal.userId, actorType: 'user', action: 'data.deletion_requested', resourceType: 'data_deletion_request', resourceId: record.id });
    reply.code(202);
    return { request: record };
  });

  app.get('/v1/data/deletion', async (request) => {
    const principal = await guard(request, 'admin');
    return { requests: await store.listDataDeletionRequests(principal.tenantId) };
  });

  app.delete('/v1/data/deletion/:id', async (request, reply) => {
    const principal = await guard(request, 'owner', 'admin');
    const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
    const canceled = await store.cancelDataDeletionRequest(principal.tenantId, id);
    if (!canceled) return reply.code(409).send({ error: { code: 'not_cancelable', message: 'Deletion request is missing, already processed, or past its cancellation window.' } });
    await store.appendAudit({ tenantId: principal.tenantId, actorId: principal.userId, actorType: 'user', action: 'data.deletion_cancelled', resourceType: 'data_deletion_request', resourceId: id });
    return { canceled: true };
  });
}
