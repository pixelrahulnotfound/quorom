import { createReadStream, existsSync, statSync } from 'node:fs';
import { extname, join, resolve, sep } from 'node:path';
import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from 'fastify';
import { z } from 'zod';
import { DEFAULT_POLICY, DEMO_PR } from '@quorum/engine';
import { ContextBundleSchema, ReviewPolicySchema, parseTenantSettings } from '@quorum/shared';
import { FITVerifier, signState, verifyGithubSignature, verifyState, type ForgeClaims } from './auth';
import type { A2AService, JsonRpcRequest } from './a2a';
import type { DemoService } from './demo';
import type { Env } from './env';
import type { JobQueue } from './queue';
import type { ReviewRunner } from './runner';
import type { Store } from './store';
import type { Tenant } from './types';

export interface ServerDeps {
  env: Env;
  store: Store;
  queue: JobQueue;
  runner: ReviewRunner;
  demo: DemoService;
  a2a: A2AService;
  fit: FITVerifier;
}

const RepoPattern = /^[\w.-]+\/[\w.-]+$/;

const InstallBody = z.object({
  relayUrl: z.string().url(),
  secretB64: z.string().min(16),
  siteUrl: z.string().url(),
});

const RunBody = z
  .object({
    repo: z.string().regex(RepoPattern).optional(),
    prNumber: z.number().int().positive().optional(),
    jiraKey: z.string().optional(),
    reason: z.string().max(500).optional(),
  })
  .refine((value) => (value.repo && value.prNumber) || value.jiraKey, {
    message: 'Provide repo + prNumber or a jiraKey',
  });

const PrecheckBody = z.object({
  repo: z.string().regex(RepoPattern),
  source: z.union([z.object({ branch: z.string().min(1) }), z.object({ patch: z.string().min(1) })]),
  baseBranch: z.string().optional(),
  jiraKey: z.string().optional(),
  levels: z.array(z.number().int().min(1).max(4)).optional(),
});

const FeedbackBody = z.object({ signal: z.enum(['helpful', 'not_helpful', 'dismiss', 'wrong']) });
const DismissBody = z.object({ reason: z.string().min(1).max(500) });
const PolicyBody = z.object({ repoId: z.string().nullable().optional(), policy: ReviewPolicySchema });
const SettingsBody = z.unknown();

export async function buildServer(deps: ServerDeps): Promise<FastifyInstance> {
  const app = Fastify({ logger: { level: deps.env.LOG_LEVEL }, bodyLimit: 2_000_000 });
  const idempotency = new Map<string, string>();

  app.addContentTypeParser('application/json', { parseAs: 'string' }, (request, body, done) => {
    const raw = typeof body === 'string' ? body : body.toString('utf8');
    request.rawBody = raw;
    if (raw.length === 0) {
      request.body = {};
      done(null, {});
      return;
    }
    try {
      done(null, JSON.parse(raw));
    } catch (error) {
      done(error as Error);
    }
  });

  app.addHook('onRequest', async (request, reply) => {
    reply.header('x-request-id', request.id);
  });

  app.setErrorHandler((error, request, reply) => {
    const err = error as { statusCode?: number; message?: string };
    const status = err.statusCode && err.statusCode < 500 ? err.statusCode : 500;
    const message = status === 500 ? 'Internal server error.' : (err.message ?? 'Bad request.');
    if (status === 500) request.log.error(error);
    reply.code(status).send({ error: { code: status === 500 ? 'internal_error' : 'bad_request', message, requestId: request.id } });
  });

  app.setNotFoundHandler((request, reply) => {
    fail(reply, 404, 'not_found', `No route for ${request.method} ${request.url}`);
  });

  app.get('/healthz', async () => ({ status: 'ok', service: 'quorum-remote' }));

  app.get('/privacy', async (_request, reply) => {
    const policy = `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Quorum Privacy Policy</title></head>
<body style="font-family:system-ui,sans-serif;max-width:760px;margin:40px auto;padding:0 20px;line-height:1.6;color:#172b4d">
<h1>Quorum Privacy Policy</h1>
<p><strong>Effective date:</strong> December 18, 2026</p>
<p>Quorum is a hackathon prototype operated by Rahul Kumar. This policy describes the data the Quorum Forge app and its Forge Remote process.</p>
<h2>Data we process</h2>
<ul>
<li>Atlassian site URL, cloud ID, installation ID, app ID, and user account ID supplied by Forge invocation tokens.</li>
<li>Configuration data needed to connect the Forge app to its remote, including a relay URL and a generated shared secret.</li>
<li>Demo review data: repository name, pull request number, synthetic diff, findings, review results, and timestamps. The public demo uses synthetic fixture data.</li>
<li>Operational logs containing request paths, status codes, timings, and errors. Logs do not intentionally contain raw source code or model prompts.</li>
</ul>
<h2>How we use data</h2>
<p>We use this data only to provide and secure the Quorum review experience, diagnose failures, and respond to support requests. We do not sell personal data or use it for advertising.</p>
<h2>Storage and sharing</h2>
<p>Forge platform data is processed by Atlassian under Atlassian's terms. The Quorum Forge Remote stores tenant and demo state on a self-hosted server in a private Docker volume. We do not share data with third parties except infrastructure providers needed to run the service or when required by law.</p>
<h2>Retention and deletion</h2>
<p>Demo review data is retained while the demo service is running. Uninstalling the app marks the associated tenant inactive. To request deletion of tenant data or ask a privacy question, email <a href="mailto:pg.rahul.015@gmail.com">pg.rahul.015@gmail.com</a>. Residual copies may remain in backups until they expire.</p>
<h2>Security</h2>
<p>Forge Invocation Tokens are verified against Atlassian's JWKS, and relay requests are authenticated with a shared secret. No method of transmission or storage is completely secure.</p>
<h2>Changes</h2>
<p>We may update this policy as the prototype changes. The effective date above will be revised when we do.</p>
</body>
</html>`;
    return reply.type('text/html; charset=utf-8').send(policy);
  });

  const webDist = deps.env.WEB_DIST ? resolve(deps.env.WEB_DIST) : null;
  if (webDist && existsSync(join(webDist, 'index.html'))) {
    const indexFile = join(webDist, 'index.html');
    const mime: Record<string, string> = {
      '.html': 'text/html; charset=utf-8',
      '.js': 'text/javascript; charset=utf-8',
      '.css': 'text/css; charset=utf-8',
      '.json': 'application/json; charset=utf-8',
      '.svg': 'image/svg+xml',
      '.png': 'image/png',
      '.jpg': 'image/jpeg',
      '.ico': 'image/x-icon',
      '.txt': 'text/plain; charset=utf-8',
      '.woff': 'font/woff',
      '.woff2': 'font/woff2',
    };
    app.get('/', async (_request, reply) => {
      reply.header('cache-control', 'no-cache');
      return reply.type('text/html; charset=utf-8').send(createReadStream(indexFile));
    });
    app.get('/*', async (request, reply) => {
      const raw = decodeURIComponent((request.params as { '*': string })['*'] ?? '');
      const candidate = resolve(webDist, raw.replace(/^\/+/, ''));
      if ((candidate === webDist || candidate.startsWith(webDist + sep)) && existsSync(candidate) && statSync(candidate).isFile()) {
        const type = mime[extname(candidate).toLowerCase()];
        if (type) reply.type(type);
        reply.header(
          'cache-control',
          candidate.includes(`${sep}assets${sep}`) ? 'public, max-age=31536000, immutable' : 'no-cache',
        );
        return reply.send(createReadStream(candidate));
      }
      if (!extname(raw)) {
        reply.header('cache-control', 'no-cache');
        return reply.type('text/html; charset=utf-8').send(createReadStream(indexFile));
      }
      return fail(reply, 404, 'not_found', `No route for ${request.method} ${request.url}`);
    });
  }

  app.get('/readyz', async (_request, reply) => {
    const [storeOk] = await Promise.all([deps.store.healthy()]);
    const ok = storeOk && deps.queue.healthy();
    return reply.code(ok ? 200 : 503).send({ status: ok ? 'ready' : 'not_ready', store: storeOk, queue: deps.queue.healthy() });
  });

  app.post('/webhooks/github', async (request, reply) => {
    const raw = request.rawBody ?? '';
    const signature = header(request, 'x-hub-signature-256');
    if (deps.env.GITHUB_WEBHOOK_SECRET) {
      if (!verifyGithubSignature(deps.env.GITHUB_WEBHOOK_SECRET, raw, signature)) {
        return fail(reply, 401, 'invalid_signature', 'GitHub webhook signature did not match.');
      }
    } else if (deps.env.NODE_ENV === 'production') {
      return fail(reply, 500, 'webhook_secret_missing', 'GITHUB_WEBHOOK_SECRET is required in production.');
    }
    const delivery = header(request, 'x-github-delivery');
    if (delivery && !(await deps.store.claimDelivery(delivery))) {
      return reply.code(202).send({ accepted: true, duplicate: true });
    }
    const event = header(request, 'x-github-event');
    const payload = request.body as Record<string, any>;
    const installationId = Number(payload.installation?.id ?? 0);
    const tenant = installationId ? await deps.store.getTenantByInstallation(installationId) : null;

    if (event === 'pull_request' && tenant) {
      const action = String(payload.action ?? '');
      if (!['opened', 'synchronize', 'reopened', 'ready_for_review'].includes(action)) {
        return reply.code(202).send({ accepted: true, ignored: `pull_request.${action}` });
      }
      const labels = (payload.pull_request.labels ?? []).map((label: { name?: string }) => label.name);
      if (labels.includes('quorum:skip')) {
        return reply.code(202).send({ accepted: true, ignored: 'label:quorum:skip' });
      }
      const policyRecord = await deps.store.getPolicy(tenant.id, null);
      const reviewDrafts = Boolean((policyRecord?.policy as Record<string, unknown> | undefined)?.reviewDrafts ?? DEFAULT_POLICY.reviewDrafts);
      if (payload.pull_request.draft && !reviewDrafts) {
        return reply.code(202).send({ accepted: true, ignored: 'draft' });
      }
      const run = await deps.runner.requestRun({
        tenant,
        repo: String(payload.repository.full_name),
        prNumber: Number(payload.pull_request.number),
        reason: `GitHub ${action}`,
        trigger: 'webhook',
        headSha: payload.pull_request.head?.sha ?? null,
      });
      return reply.code(202).send({ accepted: true, runId: run.id });
    }

    if (event === 'issue_comment' && tenant && payload.action === 'created') {
      const body = String(payload.comment?.body ?? '');
      const association = String(payload.comment?.author_association ?? '');
      const canCommand = ['OWNER', 'MEMBER', 'COLLABORATOR'].includes(association);
      if (canCommand && /^\/quorum\s+review\b/i.test(body) && payload.issue?.pull_request) {
        const run = await deps.runner.requestRun({
          tenant,
          repo: String(payload.repository.full_name),
          prNumber: Number(payload.issue.number),
          reason: 'PR comment /quorum review',
          trigger: 'manual',
        });
        return reply.code(202).send({ accepted: true, runId: run.id });
      }
      return reply.code(202).send({ accepted: true, ignored: 'issue_comment' });
    }

    if (event === 'check_run' && tenant && payload.action === 'rerequested') {
      const prNumber = payload.check_run?.pull_requests?.[0]?.number;
      if (!prNumber) return reply.code(202).send({ accepted: true, ignored: 'check_run without PR' });
      const run = await deps.runner.requestRun({
        tenant,
        repo: String(payload.repository.full_name),
        prNumber: Number(prNumber),
        reason: 'Check re-requested',
        trigger: 'manual',
      });
      return reply.code(202).send({ accepted: true, runId: run.id });
    }

    return reply.code(202).send({ accepted: true, ignored: event ?? 'unknown' });
  });

  app.get('/github/setup', async (request, reply) => {
    const query = request.query as { state?: string; installation_id?: string };
    const secret = deps.env.GITHUB_WEBHOOK_SECRET ?? 'quorum-dev-state';
    const parsed = query.state ? verifyState(query.state, secret) : null;
    if (!parsed || !query.installation_id) {
      return reply.code(400).type('text/html').send('<h1>Quorum setup failed</h1><p>The state is missing or expired.</p>');
    }
    await deps.store.linkInstallation(parsed.tenantId, Number(query.installation_id));
    return reply
      .type('text/html')
      .send('<h1>Quorum is connected to GitHub</h1><p>You can close this window and return to Jira.</p>');
  });

  app.post('/v1/forge/install', async (request, reply) => {
    const auth = await authenticate(deps, request, reply, false);
    if (!auth) return reply;
    const parsed = InstallBody.safeParse(request.body);
    if (!parsed.success) return invalid(reply, parsed.error);
    const tenant = await deps.store.upsertTenant({ cloudId: auth.claims.cloudId, ...parsed.data });
    const stateSecret = deps.env.GITHUB_WEBHOOK_SECRET ?? parsed.data.secretB64;
    const state = signState(tenant.id, stateSecret);
    return {
      tenantId: tenant.id,
      githubInstallUrl: `https://github.com/apps/${deps.env.GITHUB_APP_SLUG}/installations/new?state=${encodeURIComponent(state)}`,
    };
  });

  app.post('/v1/forge/uninstall', async (request, reply) => {
    const auth = await authenticate(deps, request, reply);
    if (!auth) return reply;
    await deps.store.softDeleteTenant(auth.tenant!.id);
    return { ok: true, deletionScheduledAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString() };
  });

  app.post('/v1/forge/context', async (request, reply) => {
    const auth = await authenticate(deps, request, reply);
    if (!auth) return reply;
    const parsed = z
      .object({ requestId: z.string().min(1), bundle: ContextBundleSchema, redactionReport: z.unknown().optional() })
      .safeParse(request.body);
    if (!parsed.success) return invalid(reply, parsed.error);
    await deps.store.putContext(parsed.data.requestId, parsed.data.bundle);
    return { ok: true };
  });

  app.get('/v1/prs', async (request, reply) => {
    const auth = await authenticate(deps, request, reply);
    if (!auth) return reply;
    const limit = clampLimit((request.query as { limit?: string }).limit);
    return { items: await deps.store.listPrs(auth.tenant!.id, limit), nextCursor: null };
  });

  app.get('/v1/prs/:id', async (request, reply) => {
    const auth = await authenticate(deps, request, reply);
    if (!auth) return reply;
    const run = await deps.store.getRun((request.params as { id: string }).id);
    if (!run || run.tenantId !== auth.tenant!.id) return fail(reply, 404, 'not_found', 'PR not found.');
    return run;
  });

  app.get('/v1/runs', async (request, reply) => {
    const auth = await authenticate(deps, request, reply);
    if (!auth) return reply;
    const query = request.query as { prId?: string; status?: string; limit?: string; repo?: string };
    const runs = await deps.store.listRuns({
      tenantId: auth.tenant!.id,
      repo: query.repo,
      status: query.status,
      limit: clampLimit(query.limit),
    });
    return { items: runs, nextCursor: null };
  });

  app.get('/v1/runs/:id', async (request, reply) => {
    const auth = await authenticate(deps, request, reply);
    if (!auth) return reply;
    const run = await deps.store.getRun((request.params as { id: string }).id);
    if (!run || run.tenantId !== auth.tenant!.id) return fail(reply, 404, 'not_found', 'Run not found.');
    return run;
  });

  app.post('/v1/runs', async (request, reply) => {
    const auth = await authenticate(deps, request, reply);
    if (!auth) return reply;
    const parsed = RunBody.safeParse(request.body);
    if (!parsed.success) return invalid(reply, parsed.error);
    const tenant = auth.tenant!;
    let repo = parsed.data.repo;
    let prNumber = parsed.data.prNumber;
    if (!repo || !prNumber) {
      if (parsed.data.jiraKey === 'SHOP-114' || parsed.data.jiraKey === 'SHOP-114 ') {
        repo = DEMO_PR.repoFullName;
        prNumber = DEMO_PR.number;
      } else {
        return fail(reply, 404, 'no_linked_pr', 'No linked pull request for that Jira issue. Pass repo and prNumber.');
      }
    }
    const key = header(request, 'idempotency-key');
    if (key) {
      const existing = idempotency.get(`${tenant.id}:${key}`);
      if (existing) {
        const run = await deps.store.getRun(existing);
        if (run) return reply.code(202).send({ runId: run.id, status: run.status });
      }
    }
    const run = await deps.runner.requestRun({
      tenant,
      repo,
      prNumber,
      reason: parsed.data.reason ?? null,
      trigger: 'manual',
    });
    if (key) idempotency.set(`${tenant.id}:${key}`, run.id);
    return reply.code(202).send({ runId: run.id, status: run.status });
  });

  app.post('/v1/runs/:id/cancel', async (request, reply) => {
    const auth = await authenticate(deps, request, reply);
    if (!auth) return reply;
    const run = await deps.store.getRun((request.params as { id: string }).id);
    if (!run || run.tenantId !== auth.tenant!.id) return fail(reply, 404, 'not_found', 'Run not found.');
    if (run.status === 'queued' || run.status === 'running') {
      await deps.store.updateRun(run.id, { status: 'canceled' });
    }
    return { ok: true, status: 'canceled' };
  });

  app.get('/v1/findings/:id', async (request, reply) => {
    const auth = await authenticate(deps, request, reply);
    if (!auth) return reply;
    const found = await deps.store.findFinding(auth.tenant!.id, (request.params as { id: string }).id);
    if (!found) return fail(reply, 404, 'not_found', 'Finding not found.');
    return found.finding;
  });

  app.post('/v1/findings/:id/dismiss', async (request, reply) => {
    const auth = await authenticate(deps, request, reply);
    if (!auth) return reply;
    const parsed = DismissBody.safeParse(request.body);
    if (!parsed.success) return invalid(reply, parsed.error);
    const found = await deps.store.findFinding(auth.tenant!.id, (request.params as { id: string }).id);
    if (!found) return fail(reply, 404, 'not_found', 'Finding not found.');
    const record = await deps.store.dismissFinding({
      tenantId: auth.tenant!.id,
      findingId: found.finding.id,
      reason: parsed.data.reason,
    });
    return { ok: true, dismissedAt: record.at };
  });

  app.post('/v1/findings/:id/feedback', async (request, reply) => {
    const auth = await authenticate(deps, request, reply);
    if (!auth) return reply;
    const parsed = FeedbackBody.safeParse(request.body);
    if (!parsed.success) return invalid(reply, parsed.error);
    return { ok: true, signal: parsed.data.signal };
  });

  app.post('/v1/prechecks', async (request, reply) => {
    const auth = await authenticate(deps, request, reply);
    if (!auth) return reply;
    const parsed = PrecheckBody.safeParse(request.body);
    if (!parsed.success) return invalid(reply, parsed.error);
    if ('patch' in parsed.data.source && Buffer.byteLength(parsed.data.source.patch, 'utf8') > 60 * 1024) {
      return fail(reply, 422, 'patch_too_large', 'The patch must be 60 KB or smaller.');
    }
    const record = await deps.store.createPrecheck({
      tenantId: auth.tenant!.id,
      repo: parsed.data.repo,
      branch: 'branch' in parsed.data.source ? parsed.data.source.branch : null,
      patch: 'patch' in parsed.data.source ? parsed.data.source.patch : null,
      baseBranch: parsed.data.baseBranch ?? null,
      jiraKey: parsed.data.jiraKey ?? null,
    });
    await deps.queue.enqueue({ type: 'precheck', precheckId: record.id });
    return reply.code(202).send({ precheckId: record.id, status: 'queued' });
  });

  app.get('/v1/prechecks/:id', async (request, reply) => {
    const auth = await authenticate(deps, request, reply);
    if (!auth) return reply;
    const record = await deps.store.getPrecheck((request.params as { id: string }).id);
    if (!record || record.tenantId !== auth.tenant!.id) return fail(reply, 404, 'not_found', 'Precheck not found.');
    return {
      status: record.status,
      progress: record.progress,
      ...(record.result ? { result: record.result } : {}),
      ...(record.error ? { error: record.error } : {}),
    };
  });

  app.get('/v1/policy', async (request, reply) => {
    const auth = await authenticate(deps, request, reply);
    if (!auth) return reply;
    const repoId = (request.query as { repoId?: string }).repoId ?? null;
    const stored = await deps.store.getPolicy(auth.tenant!.id, repoId);
    return { version: stored?.version ?? 0, policy: stored?.policy ?? DEFAULT_POLICY };
  });

  app.put('/v1/policy', async (request, reply) => {
    const auth = await authenticate(deps, request, reply);
    if (!auth) return reply;
    const parsed = PolicyBody.safeParse(request.body);
    if (!parsed.success) return invalid(reply, parsed.error);
    const record = await deps.store.putPolicy({
      tenantId: auth.tenant!.id,
      repoId: parsed.data.repoId ?? null,
      version: 0,
      policy: parsed.data.policy,
    });
    return { version: record.version, policy: record.policy };
  });

  app.get('/v1/settings', async (request, reply) => {
    const auth = await authenticate(deps, request, reply);
    if (!auth) return reply;
    const stored = await deps.store.getSettings(auth.tenant!.id);
    return parseTenantSettings(stored?.settings ?? {});
  });

  app.put('/v1/settings', async (request, reply) => {
    const auth = await authenticate(deps, request, reply);
    if (!auth) return reply;
    const parsed = SettingsBody.safeParse(request.body);
    if (!parsed.success) return invalid(reply, parsed.error);
    try {
      const settings = parseTenantSettings(parsed.data);
      await deps.store.putSettings(auth.tenant!.id, settings);
      return settings;
    } catch (error) {
      return fail(reply, 422, 'invalid_settings', (error as Error).message);
    }
  });

  app.get('/v1/metrics/overview', async (request, reply) => {
    const auth = await authenticate(deps, request, reply);
    if (!auth) return reply;
    const runs = await deps.store.listRuns({ tenantId: auth.tenant!.id, limit: 100 });
    const findings = runs.flatMap((run) => run.result?.findings ?? []);
    return {
      runs: runs.length,
      byStatus: countBy(runs.map((run) => run.status)),
      findings: findings.length,
      bySeverity: countBy(findings.map((finding) => finding.severity)),
      costUsd: runs.reduce((sum, run) => sum + (run.result?.costUsd ?? 0), 0),
      degradedRuns: runs.filter((run) => (run.result?.degraded.length ?? 0) > 0).length,
    };
  });

  app.get('/v1/selftest', async (request, reply) => {
    const auth = await authenticate(deps, request, reply);
    if (!auth) return reply;
    const checks = {
      store: await deps.store.healthy(),
      queue: deps.queue.healthy(),
      github: Boolean(deps.env.GITHUB_APP_ID && deps.env.GITHUB_PRIVATE_KEY),
      llm: Boolean(deps.env.ANTHROPIC_API_KEY),
      deepwiki: Boolean(deps.env.DEEPWIKI_URL),
      codegraph: Boolean(deps.env.CODEGRAPH_BIN),
      relay: Boolean(auth.tenant!.relayUrl),
    };
    return { ok: Object.values(checks).every(Boolean), checks };
  });

  app.post('/v1/demo/load', async (request, reply) => {
    const auth = await authenticate(deps, request, reply, false);
    if (!auth) return reply;
    if (!deps.env.DEMO_MODE_ENABLED) return fail(reply, 404, 'demo_disabled', 'Demo mode is disabled.');
    await deps.demo.tenant();
    return deps.demo.load();
  });

  app.post('/v1/demo/run', async (request, reply) => {
    const auth = await authenticate(deps, request, reply, false);
    if (!auth) return reply;
    if (!deps.env.DEMO_MODE_ENABLED) return fail(reply, 404, 'demo_disabled', 'Demo mode is disabled.');
    const run = await deps.demo.run();
    return reply.code(202).send({ runId: run.id, status: run.status });
  });

  app.get('/v1/demo/status', async (request, reply) => {
    const auth = await authenticate(deps, request, reply, false);
    if (!auth) return reply;
    if (!deps.env.DEMO_MODE_ENABLED) return fail(reply, 404, 'demo_disabled', 'Demo mode is disabled.');
    await deps.demo.tenant();
    return deps.demo.status();
  });

  app.get('/.well-known/agent-card.json', async () => agentCard(deps.env));
  app.get('/a2a/agent-card', async () => agentCard(deps.env));

  app.post('/a2a', async (request, reply) => {
    const auth = await authenticate(deps, request, reply);
    if (!auth) return reply;
    const body = request.body as JsonRpcRequest;
    const result = await deps.a2a.handle(auth.tenant!, body);
    if (result.sse) {
      reply.hijack();
      reply.raw.writeHead(200, {
        'content-type': 'text/event-stream',
        'cache-control': 'no-cache',
        connection: 'keep-alive',
      });
      for (const event of result.sse) reply.raw.write(`data: ${JSON.stringify(event)}\n\n`);
      reply.raw.end();
      return reply;
    }
    return result.body;
  });

  return app;
}

async function authenticate(
  deps: ServerDeps,
  request: FastifyRequest,
  reply: FastifyReply,
  requireTenant = true,
): Promise<{ claims: ForgeClaims; tenant: Tenant | null } | null> {
  const devHeader = header(request, 'x-quorum-dev-tenant');
  try {
    const claims = await deps.fit.verify(request.headers.authorization, devHeader);
    let tenant = await deps.store.getTenantByCloudId(claims.cloudId);
    if (requireTenant && !tenant && deps.env.AUTO_PROVISION_TENANT) {
      const context = (claims.raw.context ?? {}) as Record<string, unknown>;
      const siteUrl =
        typeof context.siteUrl === 'string' && /^https?:\/\//.test(context.siteUrl)
          ? context.siteUrl
          : 'https://unknown.atlassian.net';
      tenant = await deps.store.upsertTenant({
        cloudId: claims.cloudId,
        siteUrl,
        relayUrl: '',
        secretB64: '',
      });
    }
    if (requireTenant && !tenant) {
      fail(reply, 403, 'unknown_tenant', 'This Atlassian site is not installed. Install Quorum from the Marketplace or run the demo setup.');
      return null;
    }
    request.claims = claims;
    if (tenant) request.tenant = tenant;
    return { claims, tenant };
  } catch (error) {
    const code = (error as { code?: string }).code ?? 'invalid_fit';
    fail(reply, 401, code, (error as Error).message);
    return null;
  }
}

function agentCard(env: Env) {
  return {
    protocolVersion: '1.0',
    name: 'Quorum Reviewer',
    description: 'Reviews pull requests with the documented taste of your review chain and explains likely objections.',
    url: `${env.PUBLIC_BASE_URL}/a2a`,
    version: '0.1.0',
    capabilities: { streaming: true, pushNotifications: false },
    defaultInputModes: ['text', 'data'],
    defaultOutputModes: ['text'],
    skills: [
      {
        id: 'review-pr',
        name: 'Review a pull request',
        description: 'Run the Quorum chain and return risk, chain status, and top findings.',
        tags: ['code-review', 'pull-request'],
      },
      {
        id: 'explain-status',
        name: 'Explain review status',
        description: 'Explain why a PR is blocked or escalated.',
        tags: ['status', 'escalation'],
      },
    ],
  };
}

function header(request: FastifyRequest, name: string): string | undefined {
  const value = request.headers[name];
  return Array.isArray(value) ? value[0] : value;
}

function clampLimit(raw: string | undefined): number {
  const value = Number(raw ?? 25);
  if (!Number.isFinite(value)) return 25;
  return Math.max(1, Math.min(100, Math.trunc(value)));
}

function fail(reply: FastifyReply, status: number, code: string, message: string) {
  return reply.code(status).send({ error: { code, message, requestId: reply.request.id } });
}

function invalid(reply: FastifyReply, error: z.ZodError) {
  return fail(reply, 400, 'validation_error', error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`).join('; '));
}

function countBy(values: string[]): Record<string, number> {
  return values.reduce<Record<string, number>>((acc, value) => {
    acc[value] = (acc[value] ?? 0) + 1;
    return acc;
  }, {});
}
