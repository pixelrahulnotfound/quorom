import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { GitHubApiBudgetError, GitHubAppClient, verifyWebhookSignature, type GitHubWebhookPayload } from '@quorum/github';
import { signState, verifyState } from '@quorum/shared/server';
import type { AppDeps } from './deps.js';
import { AuthError, atLeast, authenticate, authenticateBrowserSession } from './auth.js';
import { BillingError, assertReviewAllowed, entitlementsFor } from './billing.js';
import { CreateReviewSchema, createReview } from './reviews.js';

const PR_ACTIONS = new Set(['opened', 'synchronize', 'reopened', 'ready_for_review']);
const COMMENT_MARKER = '<!-- quorum-review -->';

export function githubClient(env: AppDeps['env'], store: AppDeps['store'], installationId: number): GitHubAppClient {
  if (!env.GITHUB_APP_ID || !env.GITHUB_PRIVATE_KEY) throw new Error('GitHub App credentials are not configured');
  return new GitHubAppClient({
    appId: env.GITHUB_APP_ID,
    privateKey: env.GITHUB_PRIVATE_KEY,
    beforeApiRequest: async (id) => {
      const budget = await store.getGithubApiBudget(id);
      if (!budget) return;
      const retryAt = budget.retryAt && new Date(budget.retryAt).getTime() > Date.now() ? budget.retryAt : null;
      const primaryLimitAt = budget.remaining !== null && budget.remaining <= 20 && budget.resetAt && new Date(budget.resetAt).getTime() > Date.now()
        ? budget.resetAt
        : null;
      const blockedUntil = [retryAt, primaryLimitAt].filter((value): value is string => value !== null).sort().at(-1);
      if (blockedUntil) throw new GitHubApiBudgetError(id, blockedUntil);
    },
    recordApiResponse: (id, snapshot) => store.recordGithubApiBudget(id, snapshot),
  }, installationId);
}

export function installUrlFor(env: AppDeps['env'], tenantId: string): string | null {
  if (!env.GITHUB_APP_SLUG) return null;
  const state = signState({ tenantId, purpose: 'install' }, env.SESSION_SECRET, 900);
  return `https://github.com/apps/${env.GITHUB_APP_SLUG}/installations/new?state=${encodeURIComponent(state)}`;
}

export function registerGithubRoutes(app: FastifyInstance, deps: AppDeps): void {
  const { store, env, queue } = deps;

  app.post('/webhooks/github', async (request, reply) => {
    const secret = env.GITHUB_WEBHOOK_SECRET;
    if (!secret) return reply.code(503).send({ error: { code: 'webhook_disabled', message: 'GITHUB_WEBHOOK_SECRET is not configured' } });
    const rawBody = (request as FastifyRequest & { rawBody?: string }).rawBody ?? '';
    const signature = request.headers['x-hub-signature-256'];
    if (!verifyWebhookSignature({ secret, rawBody, signatureHeader: signature })) {
      return reply.code(401).send({ error: { code: 'invalid_signature', message: 'Invalid signature' } });
    }
    const deliveryId = String(request.headers['x-github-delivery'] ?? '');
    const event = String(request.headers['x-github-event'] ?? '');
    if (!deliveryId || !event) return reply.code(400).send({ error: { code: 'missing_headers', message: 'Missing delivery or event header' } });
    if (!(await store.claimDelivery('github', deliveryId, event))) return reply.code(202).send({ duplicate: true });
    const payload = request.body as GitHubWebhookPayload;
    try {
      const result = await handleEvent(event, payload);
      return reply.code(202).send(result ?? { received: true });
    } catch (error) {
      await store.releaseDelivery('github', deliveryId);
      request.log.error({ err: error, event, deliveryId }, 'github webhook failed');
      return reply.code(500).send({ error: { code: 'webhook_failed', message: 'Webhook processing failed' } });
    }
  });

  async function handleEvent(event: string, payload: GitHubWebhookPayload): Promise<Record<string, unknown> | void> {
    switch (event) {
      case 'ping':
        return { pong: true };
      case 'installation':
        return handleInstallation(payload);
      case 'installation_repositories':
        return handleInstallationRepos(payload);
      case 'pull_request':
        return handlePullRequest(payload);
      case 'issue_comment':
        return handleIssueComment(payload);
      case 'check_run':
        return handleCheckRun(payload);
      default:
        return { ignored: event };
    }
  }

  async function handleInstallation(payload: GitHubWebhookPayload): Promise<Record<string, unknown>> {
    const installation = payload.installation;
    if (!installation) return { ignored: 'no installation' };
    const action = payload.action ?? '';
    if (action === 'deleted') {
      await store.unlinkInstallation(installation.id);
      return { unlinked: installation.id };
    }
    if (action === 'suspend') {
      await store.setInstallationSuspended(installation.id, true);
      return { suspended: installation.id };
    }
    if (action === 'unsuspend') {
      await store.setInstallationSuspended(installation.id, false);
      return { unsuspended: installation.id };
    }
    const tenant = await store.tenantByInstallationId(installation.id);
    if (!tenant) return { ignored: 'unlinked installation (waiting for setup redirect)' };
    await store.linkInstallation(tenant.id, installation.id, installation.account?.login ?? 'unknown');
    if (tenant.status !== 'active') return { ignored: 'tenant inactive' };
    return { linked: installation.id };
  }

  async function handleInstallationRepos(payload: GitHubWebhookPayload): Promise<Record<string, unknown>> {
    const installation = payload.installation;
    if (!installation) return { ignored: 'no installation' };
    const tenant = await store.tenantByInstallationId(installation.id);
    if (!tenant) return { ignored: 'unlinked installation' };
    for (const repo of payload.repositories_added ?? payload.repositories ?? []) {
      await store.upsertRepo({
        tenantId: tenant.id,
        externalId: String(repo.id),
        fullName: repo.full_name,
        defaultBranch: repo.default_branch ?? null,
        isPrivate: repo.private,
        language: repo.language ?? null,
      });
    }
    for (const repo of payload.repositories_removed ?? []) {
      await store.deleteRepoByFullName(tenant.id, repo.full_name);
    }
    return { synced: true };
  }

  async function handlePullRequest(payload: GitHubWebhookPayload): Promise<Record<string, unknown>> {
    const installation = payload.installation;
    const pr = payload.pull_request;
    const repository = payload.repository;
    const action = payload.action ?? '';
    if (!installation || !pr || !repository) return { ignored: 'missing payload' };
    if (!PR_ACTIONS.has(action)) return { ignored: action };
    if (pr.user?.login && /\[bot\]$/.test(pr.user.login)) return { ignored: 'bot author' };
    const tenant = await store.tenantByInstallationId(installation.id);
    if (!tenant) return { ignored: 'unlinked installation' };
    if (await store.installationIsSuspended(installation.id)) return { ignored: 'installation suspended' };
    if (tenant.status !== 'active') return { ignored: 'tenant inactive' };

    const entitlements = await entitlementsFor(store, tenant.id);
    if (!entitlements.githubAppPublishing) return { ignored: 'publishing_disabled' };
    if (repository.private && !entitlements.privateRepos) return { ignored: 'private_repos_not_in_plan' };

    try {
      await assertReviewAllowed(store, tenant.id);
    } catch (error) {
      if (error instanceof BillingError) {
        await store.appendAudit({ tenantId: tenant.id, actorType: 'system', action: 'review.quota_blocked', resourceType: 'review_run', after: { code: error.code } });
        return { ignored: 'quota_exceeded' };
      }
      throw error;
    }

    const client = githubClient(env, store, installation.id);
    const repoFullName = repository.full_name;
    const repo = await store.upsertRepo({
      tenantId: tenant.id,
      externalId: String(repository.id),
      fullName: repoFullName,
      defaultBranch: repository.default_branch ?? null,
      isPrivate: repository.private,
      language: repository.language ?? null,
    });

    const diff = await client.getDiffText({ repo: repoFullName, number: pr.number });
    if (!diff.trim()) return { ignored: 'empty diff' };

    const created = await createReview(
      store,
      queue,
      tenant.id,
      null,
      CreateReviewSchema.parse({
        source: 'github',
        repoFullName,
        repoId: repo.id,
        baseSha: pr.base.sha,
        headSha: pr.head.sha,
        prNumber: pr.number,
        prUrl: pr.html_url,
        diff,
        force: action === 'reopened',
      }),
    );

    try {
      const checkRunId = await client.createCheckRun({
        repo: repoFullName,
        headSha: pr.head.sha,
        status: 'in_progress',
        title: 'Quorum review',
        summary: 'Quorum is reviewing this pull request.',
        detailsUrl: `${env.PUBLIC_BASE_URL.replace(/\/$/, '')}/app/reviews/${created.run.id}`,
        externalId: created.run.id,
      });
      await store.putPublication(tenant.id, created.run.id, { checkRunId, status: 'pending' });
    } catch (error) {
      await store.putPublication(tenant.id, created.run.id, { status: 'pending', error: (error as Error).message });
    }

    await store.appendAudit({
      tenantId: tenant.id,
      actorType: 'system',
      action: 'github.review_queued',
      resourceType: 'review_run',
      resourceId: created.run.id,
      after: { repo: repoFullName, pr: pr.number, action },
    });
    return { reviewId: created.run.id, reused: created.reused };
  }

  async function handleIssueComment(payload: GitHubWebhookPayload): Promise<Record<string, unknown>> {
    const installation = payload.installation;
    const repo = payload.repository;
    const issue = payload.issue;
    const comment = payload.comment;
    if (!installation || !repo || !issue?.pull_request || !comment) return { ignored: 'not a pull request comment' };
    if (payload.action !== 'created') return { ignored: payload.action };
    if (payload.sender?.type === 'Bot' || comment.user.type === 'Bot') return { ignored: 'bot comment' };
    if (comment.body.includes(COMMENT_MARKER)) return { ignored: 'quorum comment' };
    if (!/\/(quorum)\s+(review|re-review)/i.test(comment.body)) return { ignored: 'no command' };
    const tenant = await store.tenantByInstallationId(installation.id);
    if (!tenant || tenant.status !== 'active') return { ignored: 'unlinked installation' };
    if (await store.installationIsSuspended(installation.id)) return { ignored: 'installation suspended' };
    try {
      await assertReviewAllowed(store, tenant.id);
    } catch (error) {
      if (error instanceof BillingError) return { ignored: 'quota_exceeded' };
      throw error;
    }
    const client = githubClient(env, store, installation.id);
    const ref = { repo: repo.full_name, number: issue.number };
    const meta = await client.getPullRequest(ref);
    const diff = await client.getDiffText(ref);
    const storedRepo = await store.upsertRepo({
      tenantId: tenant.id,
      externalId: String(repo.id),
      fullName: repo.full_name,
      defaultBranch: repo.default_branch ?? null,
      isPrivate: repo.private,
      language: repo.language ?? null,
    });
    const created = await createReview(
      store,
      queue,
      tenant.id,
      null,
      CreateReviewSchema.parse({
        source: 'github',
        repoFullName: repo.full_name,
        repoId: storedRepo.id,
        baseSha: meta.baseSha,
        headSha: meta.headSha,
        prNumber: meta.number,
        prUrl: meta.htmlUrl,
        diff,
        force: true,
      }),
    );
    return { reviewId: created.run.id, reason: 'command' };
  }

  async function handleCheckRun(payload: GitHubWebhookPayload): Promise<Record<string, unknown>> {
    const installation = payload.installation;
    const repo = payload.repository;
    const checkRun = payload.check_run;
    if (payload.action !== 'rerequested') return { ignored: payload.action ?? 'check_run' };
    if (!installation || !repo || !checkRun?.external_id || !checkRun.pull_requests?.[0]) {
      return { ignored: 'missing review reference' };
    }
    if (checkRun.app?.id && String(checkRun.app.id) !== env.GITHUB_APP_ID) return { ignored: 'foreign check run' };

    const tenant = await store.tenantByInstallationId(installation.id);
    if (!tenant || tenant.status !== 'active') return { ignored: 'unlinked installation' };
    if (await store.installationIsSuspended(installation.id)) return { ignored: 'installation suspended' };
    const previousRun = await store.getRun(tenant.id, checkRun.external_id);
    if (!previousRun?.sessionId) return { ignored: 'review run not found' };
    const previousSession = await store.getReviewSession(tenant.id, previousRun.sessionId);
    if (
      !previousSession ||
      previousSession.source !== 'github' ||
      previousSession.repoFullName !== repo.full_name ||
      previousSession.headSha !== checkRun.head_sha
    ) {
      return { ignored: 'stale or unrelated check run' };
    }

    const entitlements = await entitlementsFor(store, tenant.id);
    if (!entitlements.githubAppPublishing) return { ignored: 'publishing_disabled' };
    if (repo.private && !entitlements.privateRepos) return { ignored: 'private_repos_not_in_plan' };
    try {
      await assertReviewAllowed(store, tenant.id);
    } catch (error) {
      if (error instanceof BillingError) return { ignored: 'quota_exceeded' };
      throw error;
    }

    const client = githubClient(env, store, installation.id);
    const ref = { repo: repo.full_name, number: checkRun.pull_requests[0].number };
    const pullRequest = await client.getPullRequest(ref);
    if (pullRequest.headSha !== checkRun.head_sha) return { ignored: 'pull request head changed' };
    const diff = await client.getDiffText(ref);
    if (!diff.trim()) return { ignored: 'empty diff' };
    const storedRepo = await store.upsertRepo({
      tenantId: tenant.id,
      externalId: String(repo.id),
      fullName: repo.full_name,
      defaultBranch: repo.default_branch ?? null,
      isPrivate: repo.private,
      language: repo.language ?? null,
    });

    await client.updateCheckRun(checkRun.id, {
      repo: repo.full_name,
      headSha: checkRun.head_sha,
      status: 'in_progress',
      title: 'Quorum review',
      summary: 'Quorum is reviewing this pull request again.',
      externalId: checkRun.external_id,
    });
    const created = await createReview(
      store,
      queue,
      tenant.id,
      null,
      CreateReviewSchema.parse({
        source: 'github',
        repoFullName: repo.full_name,
        repoId: storedRepo.id,
        baseSha: pullRequest.baseSha,
        headSha: pullRequest.headSha,
        prNumber: pullRequest.number,
        prUrl: pullRequest.htmlUrl,
        diff,
        revision: previousSession.revision + 1,
        force: true,
      }),
      { existingCheckRunId: checkRun.id },
    );
    await store.appendAudit({
      tenantId: tenant.id,
      actorType: 'system',
      action: 'github.review_rerequested',
      resourceType: 'review_run',
      resourceId: created.run.id,
      after: { previousRunId: previousRun.id, repo: repo.full_name, pr: pullRequest.number },
    });
    return { reviewId: created.run.id, reason: 'check_run_rerequested' };
  }

  // Installation redirect target. GitHub sends installation_id and the signed
  // state we attached to the install URL, in the same browser session.
  app.get('/v1/github/setup', async (request, reply) => {
    const query = request.query as { installation_id?: string; state?: string };
    if (!query.installation_id) throw new AuthError(400, 'missing installation_id');
    const state = query.state ? verifyState<{ tenantId: string; purpose: string }>(query.state, env.SESSION_SECRET) : null;
    if (!state || state.purpose !== 'install') throw new AuthError(400, 'invalid or expired install state');
    const browser = await authenticateBrowserSession(store, request);
    if (!browser) throw new AuthError(401, 'sign in before linking an installation');
    const membership = await store.getMembership(state.tenantId, browser.user.id);
    if (!membership || !atLeast(membership.role, 'admin')) throw new AuthError(403, 'admin role required to link an installation');
    const installationId = Number(query.installation_id);
    const client = githubClient(env, store, installationId);
    const installation = await client.getInstallation();
    await store.linkInstallation(state.tenantId, installationId, installation.accountLogin);
    const repos = await client.listInstallationRepos();
    for (const repo of repos) {
      await store.upsertRepo({
        tenantId: state.tenantId,
        externalId: String(repo.id),
        fullName: repo.fullName,
        defaultBranch: repo.defaultBranch,
        isPrivate: repo.private,
        language: repo.language,
      });
    }
    await store.appendAudit({
      tenantId: state.tenantId,
      actorId: browser.user.id,
      actorType: 'user',
      action: 'github.installed',
      resourceType: 'github_installation',
      resourceId: String(installationId),
      after: { account: installation.accountLogin, repos: repos.length },
    });
    return reply.redirect(`${env.WEB_BASE_URL.replace(/\/$/, '')}/app/integrations?installed=1`);
  });

  app.get('/v1/github/install-url', async (request) => {
    const principal = await authenticate(store, env, request);
    if (!atLeast(principal.role, 'admin')) throw new AuthError(403, 'admin role required');
    return { url: installUrlFor(env, principal.tenantId) };
  });

  app.get('/v1/github/status', async (request) => {
    const principal = await authenticate(store, env, request);
    const tenant = await store.getTenant(principal.tenantId);
    const repos = await store.listRepos(principal.tenantId);
    const suspended = tenant?.installationId ? await store.installationIsSuspended(tenant.installationId) : false;
    return { installed: Boolean(tenant?.installationId), suspended, repositoryCount: repos.length };
  });

  app.post('/v1/github/sync', async (request) => {
    const principal = await authenticate(store, env, request);
    if (!atLeast(principal.role, 'admin')) throw new AuthError(403, 'admin role required');
    const tenant = await store.getTenant(principal.tenantId);
    if (!tenant?.installationId) throw new AuthError(409, 'no GitHub App installation linked');
    if (await store.installationIsSuspended(tenant.installationId)) throw new AuthError(409, 'GitHub App installation is suspended');
    const client = githubClient(env, store, tenant.installationId);
    const repos = await client.listInstallationRepos();
    for (const repo of repos) {
      await store.upsertRepo({
        tenantId: tenant.id,
        externalId: String(repo.id),
        fullName: repo.fullName,
        defaultBranch: repo.defaultBranch,
        isPrivate: repo.private,
        language: repo.language,
      });
    }
    await store.appendAudit({ tenantId: tenant.id, actorId: principal.userId, actorType: 'user', action: 'github.repos_synced', resourceType: 'repo', after: { count: repos.length } });
    return { synced: repos.length, repos: await store.listRepos(tenant.id) };
  });

  app.post('/v1/github/review', async (request, reply) => {
    const principal = await authenticate(store, env, request);
    if (!atLeast(principal.role, 'reviewer')) throw new AuthError(403, 'reviewer role required');
    const body = z
      .object({
        repo: z.string().regex(/^[^/\s]+\/[^/\s]+$/),
        prNumber: z.number().int().positive(),
        reason: z.string().max(300).optional(),
      })
      .parse(request.body);
    const tenant = await store.getTenant(principal.tenantId);
    if (!tenant?.installationId) throw new AuthError(409, 'no GitHub App installation linked');
    if (await store.installationIsSuspended(tenant.installationId)) throw new AuthError(409, 'GitHub App installation is suspended');
    const entitlements = await entitlementsFor(store, tenant.id);
    if (!entitlements.githubAppPublishing) {
      throw new BillingError(402, 'plan_limit', 'GitHub review publishing is not available on this plan');
    }
    await assertReviewAllowed(store, tenant.id);
    const client = githubClient(env, store, tenant.installationId);
    const ref = { repo: body.repo, number: body.prNumber };
    const pr = await client.getPullRequest(ref);
    const diff = await client.getDiffText(ref);
    if (!diff.trim()) throw new AuthError(422, 'pull request has an empty diff');
    const created = await createReview(
      store,
      queue,
      tenant.id,
      principal.userId,
      CreateReviewSchema.parse({
        source: 'github',
        repo: body.repo,
        baseSha: pr.baseSha,
        headSha: pr.headSha,
        prNumber: pr.number,
        prUrl: pr.htmlUrl,
        diff,
        force: true,
        reason: body.reason ?? 'Requested from the dashboard',
      }),
    );
    reply.code(202);
    return { runId: created.run.id, sessionId: created.session.id, status: created.run.status };
  });
}
