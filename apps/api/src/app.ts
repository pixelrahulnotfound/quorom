import { randomBytes } from 'node:crypto';
import Fastify, { type FastifyInstance, type FastifyRequest } from 'fastify';
import { z } from 'zod';
import { buildAgentCard, A2AProtocol } from '@quorum/a2a';
import { DEFAULT_POLICY, parseDiff, runDeterministicChecks } from '@quorum/engine';
import { ReviewPolicySchema } from '@quorum/shared';
import { AuthError, atLeast, authenticate, hashApiKey, requireScope, type Principal } from './auth.js';
import { A2AGateway } from './a2a-gateway.js';
import { buildArtifact, parseResult } from './artifact.js';
import { BillingError, assertReviewAllowed } from './billing.js';
import { registerAccountRoutes } from './account.js';
import { registerBillingRoutes } from './billing-routes.js';
import { registerGithubRoutes } from './github-webhooks.js';
import { registerTasteRoutes } from './taste-routes.js';
import { DistributedRateLimiter } from './rate-limit.js';
import { auditEventsToCsv } from './audit-export.js';
import { CreateReviewSchema, createReview } from './reviews.js';
import { billingConfigured, githubAppConfigured } from './env.js';
import type { AppDeps } from './deps.js';

export type { AppDeps } from './deps.js';

export function buildApp(deps: AppDeps): FastifyInstance {
  const { store, queue, env, db } = deps;
  const app = Fastify({ logger: env.NODE_ENV !== 'test', bodyLimit: 6_000_000 });
  const gateway = new A2AGateway(store, queue, env.REVIEW_WAIT_MS);
  const a2a = deps.a2a ?? new A2AProtocol({ gateway });
  const limiter = new DistributedRateLimiter(store, env.RATE_LIMIT_PER_MINUTE);
  const startedAt = Date.now();

  app.addContentTypeParser('application/json', { parseAs: 'string' }, (request, body, done) => {
    const raw = typeof body === 'string' ? body : body.toString('utf8');
    (request as FastifyRequest & { rawBody?: string }).rawBody = raw;
    if (!raw) return done(null, {});
    try {
      done(null, JSON.parse(raw));
    } catch (error) {
      done(error as Error, undefined);
    }
  });

  app.addHook('onRequest', async (request, reply) => {
    reply.header('x-content-type-options', 'nosniff');
    reply.header('x-frame-options', 'DENY');
    reply.header('referrer-policy', 'no-referrer');
    if (
      request.url.startsWith('/healthz') ||
      request.url.startsWith('/readyz') ||
      request.url.startsWith('/.well-known') ||
      request.url.startsWith('/webhooks/')
    ) {
      return;
    }
    const keys = clientKeys(request);
    const authorization = request.headers.authorization;
    const hasCredential = Boolean(
      (typeof authorization === 'string' && authorization.startsWith('Bearer qk_')) ||
      request.headers.cookie?.includes('quorum_session=') ||
      request.headers['x-quorum-tenant'],
    );
    if (hasCredential) {
      try {
        const principal = await authenticate(store, env, request);
        keys.push(`tenant:${principal.tenantId}`);
        if (principal.via === 'api-key' && typeof authorization === 'string') {
          const token = authorization.slice('Bearer '.length).trim();
          keys.push(`api-key:${hashApiKey(token).toString('hex')}`);
        }
      } catch {
        // Invalid credentials remain limited by the source IP and are rejected by route auth.
      }
    }
    if (!(await limiter.allow(keys))) {
      reply.code(429).send({ error: { code: 'rate_limited', message: 'Too many requests' } });
    }
  });

  app.setErrorHandler((error, request, reply) => {
    if (error instanceof AuthError) {
      reply.code(error.statusCode).send({ error: { code: 'unauthorized', message: error.message } });
      return;
    }
    if (error instanceof BillingError) {
      reply.code(error.statusCode).send({ error: { code: error.code, message: error.message } });
      return;
    }
    if (error instanceof z.ZodError) {
      reply.code(400).send({ error: { code: 'invalid_request', message: 'Invalid request', details: error.issues } });
      return;
    }
    if ((error as { statusCode?: number }).statusCode && (error as { statusCode: number }).statusCode < 500) {
      reply.code((error as { statusCode: number }).statusCode).send({ error: { code: 'bad_request', message: (error as Error).message } });
      return;
    }
    request.log.error({ err: error }, 'unhandled request error');
    reply.code(500).send({ error: { code: 'internal_error', message: 'Internal server error' } });
  });

  async function guard(request: FastifyRequest, role: Principal['role'] = 'reviewer', scope = 'review:read'): Promise<Principal> {
    const principal = await authenticate(store, env, request);
    if (!atLeast(principal.role, role)) throw new AuthError(403, `${role} role required`);
    requireScope(principal, scope);
    return principal;
  }

  app.get('/healthz', async () => ({ ok: true, version: '1.0.0', uptimeMs: Date.now() - startedAt }));

  app.get('/readyz', async (_request, reply) => {
    const [database, jobs] = await Promise.all([store.healthy(), queue.healthy()]);
    const ready = database && jobs;
    reply.code(ready ? 200 : 503).send({ ready, database, queue: jobs });
  });

  app.get('/.well-known/agent-card.json', async () => buildAgentCard({ baseUrl: env.PUBLIC_BASE_URL, streaming: true }));

  app.post('/a2a', async (request, reply) => {
    const principal = await guard(request, 'reviewer', 'review:write');
    const response = await a2a.handle(principal.tenantId, principal.userId, request.body);
    if (response.sse?.length) {
      reply.header('content-type', 'text/event-stream').header('cache-control', 'no-cache');
      return response.sse
        .map((event) => `id: ${event.id}\nevent: ${event.event}\ndata: ${typeof event.data === 'string' ? event.data : JSON.stringify(event.data)}\n\n`)
        .join('');
    }
    return response.body ?? { jsonrpc: '2.0', id: null, error: { code: -32603, message: 'empty response' } };
  });

  app.get('/a2a/tasks/:id/events', async (request, reply) => {
    const principal = await guard(request, 'viewer', 'review:read');
    const { id } = request.params as { id: string };
    reply.header('content-type', 'text/event-stream').header('cache-control', 'no-cache');
    return a2a.streamTask(principal.tenantId, id, (request.headers['last-event-id'] as string | undefined) ?? null).join('');
  });

  app.get('/v1/me', async (request) => {
    const principal = await guard(request, 'viewer');
    const tenant = await store.getTenant(principal.tenantId);
    return { principal: { tenantId: principal.tenantId, userId: principal.userId, role: principal.role, scopes: principal.scopes, via: principal.via }, tenant };
  });

  app.post('/v1/signup', async (request, reply) => {
    const body = z.object({ name: z.string().min(1).max(120), slug: z.string().regex(/^[a-z0-9-]{2,50}$/), email: z.string().email(), token: z.string().optional() }).parse(request.body);
    if (!env.QUORUM_BOOTSTRAP_SIGNUP_TOKEN || body.token !== env.QUORUM_BOOTSTRAP_SIGNUP_TOKEN) {
      throw new AuthError(401, 'signup token required');
    }
    const existingTenant = await db.query('SELECT id FROM tenants WHERE slug = $1', [body.slug]);
    if ((existingTenant.rowCount ?? 0) > 0) {
      return reply.code(409).send({ error: { code: 'slug_taken', message: 'Tenant slug already exists' } });
    }
    const created = await db.query<{ id: string }>('SELECT (quorum_create_tenant($1,$2,$3)).id', [body.name, body.slug, 'team']);
    const tenantId = created.rows[0]!.id;
    const user = await store.upsertUser(body.email);
    await store.addMembership(tenantId, user.id, 'owner');
    const raw = `qk_${randomBytes(24).toString('hex')}`;
    const key = await store.createApiKey({ tenantId, userId: user.id, name: 'bootstrap', hashedKey: hashApiKey(raw), scopes: ['admin', 'review:write', 'review:read', 'policy:write'] });
    reply.code(201);
    return { tenantId, apiKey: { id: key.id, token: raw } };
  });

  app.get('/v1/api-keys', async (request) => {
    const principal = await guard(request, 'admin');
    return { keys: await store.listApiKeys(principal.tenantId) };
  });

  app.post('/v1/api-keys', async (request, reply) => {
    const principal = await guard(request, 'admin', 'admin');
    const body = z.object({ name: z.string().min(1).max(80), scopes: z.array(z.string()).default(['review:read', 'review:write']), expiresAt: z.string().datetime().optional() }).parse(request.body);
    const raw = `qk_${randomBytes(24).toString('hex')}`;
    const key = await store.createApiKey({
      tenantId: principal.tenantId,
      userId: principal.userId,
      name: body.name,
      hashedKey: hashApiKey(raw),
      scopes: body.scopes,
      expiresAt: body.expiresAt ? new Date(body.expiresAt) : null,
    });
    await store.appendAudit({ tenantId: principal.tenantId, actorId: principal.userId, actorType: 'user', action: 'api_key.created', resourceType: 'api_key', resourceId: key.id });
    reply.code(201);
    return { key: { ...key, token: raw } };
  });

  app.delete('/v1/api-keys/:id', async (request, reply) => {
    const principal = await guard(request, 'admin', 'admin');
    const { id } = request.params as { id: string };
    const revoked = await store.revokeApiKey(principal.tenantId, id);
    if (!revoked) return reply.code(404).send({ error: { code: 'not_found', message: 'API key not found' } });
    await store.appendAudit({ tenantId: principal.tenantId, actorId: principal.userId, actorType: 'user', action: 'api_key.revoked', resourceType: 'api_key', resourceId: id });
    return { revoked: true };
  });

  app.post('/v1/bypass', async (request) => {
    const principal = await guard(request, 'reviewer', 'review:write');
    const body = z.object({ reason: z.string().max(500).optional() }).parse(request.body ?? {});
    await store.appendAudit({
      tenantId: principal.tenantId,
      actorId: principal.userId,
      actorType: principal.userId ? 'user' : 'api_key',
      action: 'review.bypassed',
      resourceType: 'review_bypass',
      after: { reason: body.reason ?? 'QUORUM_SKIP=1' },
      ip: request.ip,
      userAgent: typeof request.headers['user-agent'] === 'string' ? request.headers['user-agent'] : null,
    });
    return { recorded: true };
  });

  app.get('/v1/repos', async (request) => {
    const principal = await guard(request, 'viewer');
    return { repos: await store.listRepos(principal.tenantId) };
  });

  app.post('/v1/repos', async (request, reply) => {
    const principal = await guard(request, 'maintainer', 'review:write');
    const body = z.object({ provider: z.string().default('github'), externalId: z.string().min(1), fullName: z.string().min(1), defaultBranch: z.string().optional(), isPrivate: z.boolean().optional(), language: z.string().optional() }).parse(request.body);
    const repo = await store.upsertRepo({ tenantId: principal.tenantId, ...body });
    reply.code(201);
    return { repo };
  });

  app.get('/v1/reviews', async (request) => {
    const principal = await guard(request, 'viewer');
    const query = z.object({
      limit: z.coerce.number().int().positive().max(100).default(25),
      cursor: z.string().max(512).optional(),
      status: z.enum(['queued', 'running', 'succeeded', 'failed', 'canceled']).optional(),
    }).parse(request.query);
    let cursor: { createdAt: string; id: string } | undefined;
    if (query.cursor) {
      try {
        const decoded = JSON.parse(Buffer.from(query.cursor, 'base64url').toString('utf8')) as { createdAt?: unknown; id?: unknown };
        if (typeof decoded.createdAt !== 'string' || !Number.isFinite(Date.parse(decoded.createdAt)) || typeof decoded.id !== 'string' || !z.string().uuid().safeParse(decoded.id).success) {
          throw new Error('invalid cursor');
        }
        cursor = { createdAt: decoded.createdAt, id: decoded.id };
      } catch {
        throw new AuthError(400, 'invalid review cursor');
      }
    }
    const page = await store.listRunsPage({ tenantId: principal.tenantId, limit: query.limit, cursor, status: query.status });
    const last = page.runs.at(-1);
    const nextCursor = page.hasMore && last
      ? Buffer.from(JSON.stringify({ createdAt: last.createdAt, id: last.id }), 'utf8').toString('base64url')
      : null;
    return { runs: page.runs, nextCursor };
  });

  app.post('/v1/reviews', async (request, reply) => {
    const principal = await guard(request, 'reviewer', 'review:write');
    const body = CreateReviewSchema.parse(request.body);
    const idempotency = (request.headers['idempotency-key'] as string | undefined) ?? body.idempotencyKey ?? null;
    if (idempotency) {
      const cached = await store.getIdempotent(principal.tenantId, idempotency);
      if (cached) return reply.code(cached.status).send(cached.response);
    }
    await assertReviewAllowed(store, principal.tenantId);
    const created = await createReview(store, queue, principal.tenantId, principal.userId, body);
    const payload = {
      reviewId: created.run.id,
      sessionId: created.session.id,
      revision: created.session.revision,
      status: created.run.status,
      reused: created.reused,
      streamUrl: `/v1/reviews/${created.run.id}/events`,
      artifactUrl: `/v1/reviews/${created.run.id}/artifact`,
    };
    if (idempotency) await store.putIdempotent(principal.tenantId, idempotency, 202, payload as never);
    reply.code(202);
    return payload;
  });

  app.get('/v1/reviews/:id', async (request, reply) => {
    const principal = await guard(request, 'viewer');
    const { id } = request.params as { id: string };
    const run = await store.getRun(principal.tenantId, id);
    if (!run) return reply.code(404).send({ error: { code: 'not_found', message: 'Review not found' } });
    const result = parseResult(run);
    const findings = await store.listFindings(principal.tenantId, id);
    return { review: run, result, findings };
  });

  app.get('/v1/reviews/:id/artifact', async (request, reply) => {
    const principal = await guard(request, 'viewer');
    const { id } = request.params as { id: string };
    const run = await store.getRun(principal.tenantId, id);
    if (!run) return reply.code(404).send({ error: { code: 'not_found', message: 'Review not found' } });
    const result = parseResult(run);
    if (!result) return reply.code(409).send({ error: { code: 'not_ready', message: `Review is ${run.status}` } });
    return { artifact: buildArtifact(run, result) };
  });

  app.get('/v1/reviews/:id/events', async (request, reply) => {
    const principal = await guard(request, 'viewer');
    const { id } = request.params as { id: string };
    const run = await store.getRun(principal.tenantId, id);
    if (!run) {
      reply.code(404).send({ error: { code: 'not_found', message: 'Review not found' } });
      return reply;
    }
    reply.hijack();
    const raw = reply.raw;
    raw.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive', 'x-accel-buffering': 'no' });
    const heartbeat = setInterval(() => raw.write(': ping\n\n'), 15_000);
    let closed = false;
    request.raw.on('close', () => {
      closed = true;
      clearInterval(heartbeat);
    });
    const start = Date.now();
    let last = '';
    while (!closed) {
      const current = await store.getRun(principal.tenantId, id);
      if (!current) break;
      const snapshot = JSON.stringify({ status: current.status, verdict: current.verdict, riskScore: current.riskScore, degraded: current.degraded });
      if (snapshot !== last) {
        last = snapshot;
        raw.write(`event: status\ndata: ${snapshot}\n\n`);
      }
      if (current.status === 'succeeded' || current.status === 'failed' || current.status === 'canceled') {
        const result = parseResult(current);
        raw.write(`event: complete\ndata: ${JSON.stringify({ status: current.status, verdict: current.verdict, findings: result?.findings.length ?? 0 })}\n\n`);
        break;
      }
      if (Date.now() - start > 15 * 60_000) break;
      await sleep(1_000);
    }
    clearInterval(heartbeat);
    if (!closed) raw.end();
    return reply;
  });

  app.post('/v1/reviews/:id/cancel', async (request, reply) => {
    const principal = await guard(request, 'reviewer', 'review:write');
    const { id } = request.params as { id: string };
    const run = await store.getRun(principal.tenantId, id);
    if (!run) return reply.code(404).send({ error: { code: 'not_found', message: 'Review not found' } });
    if (run.status !== 'queued' && run.status !== 'running') {
      return reply.code(409).send({ error: { code: 'not_cancelable', message: `Review is ${run.status}` } });
    }
    await store.updateRun(principal.tenantId, id, { status: 'canceled', error: 'canceled by user' });
    if (run.sessionId) await store.updateReviewSessionStatus(principal.tenantId, run.sessionId, 'canceled');
    await store.appendAudit({ tenantId: principal.tenantId, actorId: principal.userId, actorType: 'user', action: 'review.canceled', resourceType: 'review_run', resourceId: id });
    return { canceled: true };
  });

  app.get('/v1/findings/:id', async (request, reply) => {
    const principal = await guard(request, 'viewer');
    const { id } = request.params as { id: string };
    const finding = await store.getFinding(principal.tenantId, id);
    if (!finding) return reply.code(404).send({ error: { code: 'not_found', message: 'Finding not found' } });
    return { finding };
  });

  app.post('/v1/findings/:id/feedback', async (request, reply) => {
    const principal = await guard(request, 'reviewer', 'review:write');
    const { id } = request.params as { id: string };
    const body = z.object({ kind: z.enum(['accepted', 'dismissed', 'false_positive', 'addressed', 'not_reproducible']), reason: z.string().max(500).optional() }).parse(request.body);
    const finding = await store.getFinding(principal.tenantId, id);
    if (!finding) return reply.code(404).send({ error: { code: 'not_found', message: 'Finding not found' } });
    if (body.kind === 'dismissed' || body.kind === 'false_positive') {
      await store.dismissFinding(principal.tenantId, id, body.reason ?? body.kind);
    }
    await store.addFindingFeedback({ tenantId: principal.tenantId, findingId: id, actorId: principal.userId, signal: body.kind, reason: body.reason ?? null });
    await store.appendAudit({ tenantId: principal.tenantId, actorId: principal.userId, actorType: 'user', action: `finding.${body.kind}`, resourceType: 'finding', resourceId: id, after: { reason: body.reason ?? null } });
    return { ok: true };
  });

  app.get('/v1/policies', async (request) => {
    const principal = await guard(request, 'viewer');
    return { active: await store.getActivePolicy(principal.tenantId, null), defaultPolicy: DEFAULT_POLICY };
  });

  app.post('/v1/policies', async (request, reply) => {
    const principal = await guard(request, 'admin', 'policy:write');
    const body = z.object({ name: z.string().min(1).max(120).optional(), repoId: z.string().uuid().nullish(), policy: ReviewPolicySchema }).parse(request.body);
    const record = await store.putPolicy({ tenantId: principal.tenantId, repoId: body.repoId ?? null, name: body.name, body: body.policy as never, createdBy: principal.userId });
    await store.appendAudit({ tenantId: principal.tenantId, actorId: principal.userId, actorType: 'user', action: 'policy.published', resourceType: 'policy', resourceId: record.id, after: { version: record.version } });
    reply.code(201);
    return { policy: record };
  });

  app.post('/v1/policies/simulate', async (request) => {
    const principal = await guard(request, 'viewer');
    const body = z.object({ diff: z.string().min(1).max(5_000_000), policy: ReviewPolicySchema.optional() }).parse(request.body);
    const active = await store.getActivePolicy(principal.tenantId, null);
    const parsedPolicy = body.policy
      ? body.policy
      : ReviewPolicySchema.safeParse(active?.body).success
        ? ReviewPolicySchema.parse(active!.body)
        : DEFAULT_POLICY;
    const diff = parseDiff(body.diff);
    const additions = diff.files.reduce((sum, file) => sum + file.additions, 0);
    const deletions = diff.files.reduce((sum, file) => sum + file.deletions, 0);
    const pr = {
      id: 0,
      number: 0,
      title: 'policy simulation',
      body: '',
      authorLogin: 'simulation',
      state: 'open' as const,
      baseRef: 'base',
      headRef: 'head',
      baseSha: 'base',
      headSha: 'head',
      additions,
      deletions,
      changedFiles: diff.files.length,
      htmlUrl: '',
      repoFullName: 'simulation/repo',
      draft: false,
      labels: [],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    const output = runDeterministicChecks({ pr, diff, impact: null, policy: parsedPolicy });
    return { simulated: true, degraded: ['codegraph'], findings: output.findings, notes: output.notes };
  });

  app.get('/v1/metrics/overview', async (request) => {
    const principal = await guard(request, 'viewer');
    const runs = await store.listRuns(principal.tenantId, 200);
    const verdicts = { pass: 0, warn: 0, block: 0, needs_human: 0, error: 0 };
    const byStatus: Record<string, number> = {};
    const bySeverity: Record<string, number> = {};
    let findings = 0;
    let degradedRuns = 0;
    for (const run of runs) {
      if (run.verdict) verdicts[run.verdict] += 1;
      byStatus[run.status] = (byStatus[run.status] ?? 0) + 1;
      if (run.degraded.length > 0) degradedRuns += 1;
      const result = parseResult(run);
      if (!result) continue;
      findings += result.findings.length;
      for (const finding of result.findings) bySeverity[finding.severity] = (bySeverity[finding.severity] ?? 0) + 1;
    }
    return {
      runs: runs.length,
      verdicts,
      byStatus,
      findings,
      bySeverity,
      degradedRuns,
      completed: runs.filter((run) => run.status === 'succeeded').length,
      failed: runs.filter((run) => run.status === 'failed').length,
      costUsd: Math.round(runs.reduce((sum, run) => sum + run.costUsd, 0) * 1_000_000) / 1_000_000,
      p50LatencyMs: percentile(runs.filter((run) => run.finishedAt).map((run) => new Date(run.finishedAt!).getTime() - new Date(run.createdAt).getTime()), 0.5),
      p95LatencyMs: percentile(runs.filter((run) => run.finishedAt).map((run) => new Date(run.finishedAt!).getTime() - new Date(run.createdAt).getTime()), 0.95),
    };
  });

  app.get('/v1/selftest', async (request) => {
    const principal = await guard(request, 'viewer');
    const byok = await store.getByok(principal.tenantId).catch(() => null);
    const checks = {
      store: await store.healthy().catch(() => false),
      queue: await queue.healthy().catch(() => false),
      github: githubAppConfigured(env),
      llm: env.LLM_ENABLED && Boolean(byok),
      billing: billingConfigured(env),
    };
    return { ok: checks.store && checks.queue, checks };
  });

  app.get('/v1/audit', async (request) => {
    const principal = await guard(request, 'admin');
    const limit = Math.min(Number((request.query as { limit?: string }).limit ?? 50), 200);
    return { events: await store.listAudit(principal.tenantId, limit) };
  });

  app.get('/v1/audit/export', async (request, reply) => {
    const principal = await guard(request, 'admin');
    const query = z.object({ limit: z.coerce.number().int().positive().max(10_000).default(10_000) }).parse(request.query);
    const events = await store.listAudit(principal.tenantId, query.limit);
    return reply
      .type('text/csv; charset=utf-8')
      .header('content-disposition', 'attachment; filename="quorum-audit.csv"')
      .send(auditEventsToCsv(events));
  });

  registerAccountRoutes(app, deps);
  registerBillingRoutes(app, deps);
  registerGithubRoutes(app, deps);
  registerTasteRoutes(app, deps);

  return app;
}

function clientKeys(request: FastifyRequest): string[] {
  return [`ip:${request.ip}`];
}

function percentile(values: number[], p: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))]!;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
