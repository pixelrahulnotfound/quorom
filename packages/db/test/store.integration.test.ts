import { createHash } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDatabase, PgBossQueue, QUEUE_TOPICS, Store, type Database, type FindingInput } from '../src/index.js';

const connectionString = process.env.TEST_DATABASE_URL;
const suite = connectionString ? describe : describe.skip;

suite('PostgresStore', () => {
  let db: Database;
  let store: Store;
  let tenantA: string;
  let tenantB: string;

  beforeAll(async () => {
    db = createDatabase(connectionString!, { maxConnections: 4 });
    await db.migrate();
    store = new Store(db);
    const suffix = Date.now().toString(36);
    const a = await store.createTenant('Tenant A', `tenant-a-${suffix}`);
    const b = await store.createTenant('Tenant B', `tenant-b-${suffix}`);
    tenantA = a.id;
    tenantB = b.id;
  });

  afterAll(async () => {
    await db.close();
  });

  it('creates tenants, users, and memberships', async () => {
    const user = await store.upsertUser(`owner-${Date.now()}@example.com`, 'Owner');
    const membership = await store.addMembership(tenantA, user.id, 'owner');
    expect(membership.role).toBe('owner');
    const loaded = await store.getMembership(tenantA, user.id);
    expect(loaded?.role).toBe('owner');
    const members = await store.listMemberships(tenantA);
    expect(members.some((m) => m.userId === user.id && m.email === user.email)).toBe(true);
  });

  it('creates a workspace with its owner and trial subscription in one transaction', async () => {
    const user = await store.upsertUser(`workspace-owner-${Date.now()}@example.com`, 'Workspace owner');
    const workspace = await store.createWorkspace({
      name: 'Atomic workspace',
      slug: `atomic-${Date.now().toString(36)}`,
      userId: user.id,
      trialEndsAt: new Date(Date.now() + 14 * 86_400_000),
    });

    expect((await store.getMembership(workspace.id, user.id))?.role).toBe('owner');
    const subscription = await store.getSubscription(workspace.id);
    expect(subscription?.status).toBe('trialing');
    expect(subscription?.plan).toBe('team');
  });

  it('stores review sessions, runs, findings, and evidence', async () => {
    const session = await store.createReviewSession({
      tenantId: tenantA,
      repoFullName: 'acme/widgets',
      source: 'cli',
      baseSha: 'base1',
      headSha: 'head1',
      diffHash: 'hash1',
      diff: 'diff --git a/a.ts b/a.ts',
      revision: 1,
    });
    expect(session.status).toBe('queued');

    const run = await store.createRun({ tenantId: tenantA, sessionId: session.id, repo: 'acme/widgets', trigger: 'pre_push', headSha: 'head1' });
    expect(run.status).toBe('queued');

    const again = await store.createRun({ tenantId: tenantA, sessionId: session.id, repo: 'acme/widgets', trigger: 'pre_push', headSha: 'head1' });
    expect(again.id).toBe(run.id);

    const findings = await store.insertFindings(tenantA, run.id, [
      {
        level: 0,
        category: 'security',
        severity: 'blocker',
        confidence: 0.99,
        origin: 'deterministic',
        path: 'a.ts',
        lineStart: 3,
        lineEnd: 4,
        side: 'RIGHT',
        title: 'Hardcoded secret',
        body: 'A credential was added.',
        suggestion: 'Remove and rotate the credential.',
        fingerprint: 'sha1:abc',
        evidence: [{ kind: 'diff', ref: 'H1', detail: 'const key = "..."' }],
      },
    ]);
    expect(findings).toHaveLength(1);
    expect(findings[0]!.evidence).toHaveLength(1);

    const loaded = await store.listFindings(tenantA, run.id);
    expect(loaded).toHaveLength(1);
    expect(loaded[0]!.severity).toBe('blocker');

    await store.updateRun(tenantA, run.id, { status: 'succeeded', verdict: 'block', riskScore: 80 });
    const finished = await store.getRun(tenantA, run.id);
    expect(finished?.verdict).toBe('block');
    expect(finished?.riskScore).toBe(80);

    const terminal = await store.updateRun(tenantA, run.id, {
      status: 'succeeded',
      verdict: 'warn',
      finishedAt: new Date('2026-01-01T00:00:05.000Z'),
    });
    expect(terminal?.finishedAt).toBe('2026-01-01T00:00:05.000Z');
  });

  it('enforces tenant isolation with RLS even without an explicit predicate', async () => {
    const crossTenant = await db.withTenant(tenantB, async (client) => {
      const result = await client.query('SELECT count(*)::int AS count FROM review_sessions');
      return Number(result.rows[0].count);
    });
    expect(crossTenant).toBe(0);

    const own = await db.withTenant(tenantA, async (client) => {
      const result = await client.query('SELECT count(*)::int AS count FROM review_sessions');
      return Number(result.rows[0].count);
    });
    expect(own).toBeGreaterThan(0);

    const none = await store.getReviewSession(tenantB, (await store.listReviewSessions(tenantA))[0]!.id);
    expect(none).toBeNull();
  });

  it('enumerates active tenants only through the maintenance helper', async () => {
    const tenantIds = await store.listActiveTenantIds();
    expect(tenantIds).toContain(tenantA);
    expect(tenantIds).toContain(tenantB);
  });

  it('applies finding and exemplar retention without deleting run history', async () => {
    const stamp = Date.now().toString(36);
    const session = await store.createReviewSession({
      tenantId: tenantA,
      repoFullName: 'acme/retention',
      source: 'api',
      baseSha: 'base-retention',
      headSha: `head-${stamp}`,
      diffHash: `hash-${stamp}`,
      diff: 'old source diff that must be removed',
      revision: 1,
    });
    const run = await store.createRun({
      tenantId: tenantA,
      sessionId: session.id,
      repo: 'acme/retention',
      trigger: 'api',
      headSha: session.headSha,
    });
    await store.insertFindings(tenantA, run.id, [{
      level: 1,
      category: 'security',
      severity: 'major',
      confidence: 0.9,
      origin: 'reviewer',
      path: 'src/old.ts',
      lineStart: 1,
      lineEnd: 1,
      side: 'RIGHT',
      title: 'Old finding',
      body: 'This content should age out.',
      suggestion: null,
      fingerprint: `retention-${stamp}`,
      evidence: [{ kind: 'diff', ref: 'H1', detail: 'old context' }],
    }]);
    await store.updateRun(tenantA, run.id, {
      status: 'succeeded',
      result: { findings: [{ title: 'Old finding' }], summary: 'Review summary' },
    });
    const profile = await store.createProfile({ tenantId: tenantA, subjectKind: 'role', subjectId: 'reviewer', scope: 'role' });
    const version = await store.putProfileVersion({ tenantId: tenantA, profileId: profile.id, body: { rules: [] } });

    await db.withTenant(tenantA, async (client) => {
      await client.query('UPDATE review_sessions SET created_at = $3 WHERE tenant_id = $1 AND id = $2', [tenantA, session.id, '2025-01-01T00:00:00.000Z']);
      await client.query('UPDATE review_runs SET created_at = $3 WHERE tenant_id = $1 AND id = $2', [tenantA, run.id, '2025-01-01T00:00:00.000Z']);
      await client.query('UPDATE findings SET created_at = $3 WHERE tenant_id = $1 AND run_id = $2', [tenantA, run.id, '2025-01-01T00:00:00.000Z']);
      await client.query(
        `INSERT INTO taste_exemplars (tenant_id, profile_version_id, body, category, created_at)
         VALUES ($1,$2,$3,$4,$5)`,
        [tenantA, version.id, 'old exemplar', 'style', '2025-01-01T00:00:00.000Z'],
      );
    });

    const purged = await store.pruneTenantRetention(tenantA, new Date('2026-01-01T00:00:00.000Z'), new Date('2026-01-01T00:00:00.000Z'));
    expect(purged).toEqual({ findings: 1, sessions: 1, exemplars: 1 });
    expect(await store.listFindings(tenantA, run.id)).toHaveLength(0);
    expect((await store.getReviewSession(tenantA, session.id))?.diff).toBe('');
    expect((await store.getRun(tenantA, run.id))?.result).toMatchObject({ findings: [], summary: 'Review summary' });
    const exemplarCount = await db.withTenant(tenantA, async (client) => {
      const result = await client.query('SELECT count(*)::int AS count FROM taste_exemplars WHERE tenant_id = $1 AND profile_version_id = $2', [tenantA, version.id]);
      return Number(result.rows[0].count);
    });
    expect(exemplarCount).toBe(0);
  });

  it('stores hashed API keys and never returns plaintext', async () => {
    const user = await store.upsertUser(`key-${Date.now()}@example.com`);
    const plaintext = `qk_test_${Date.now()}`;
    const hash = createHash('sha256').update(plaintext).digest();
    const key = await store.createApiKey({ tenantId: tenantA, userId: user.id, name: 'CI', hashedKey: hash, scopes: ['review:write'] });
    expect(JSON.stringify(key)).not.toContain(plaintext);
    const found = await store.findApiKeyByHash(hash);
    expect(found?.id).toBe(key.id);
    expect(found?.scopes).toContain('review:write');
  });

  it('versions policies immutably and exposes the active version', async () => {
    const first = await store.putPolicy({ tenantId: tenantA, body: { version: 1, failOn: 'major' } });
    const second = await store.putPolicy({ tenantId: tenantA, body: { version: 2, failOn: 'blocker' } });
    expect(first.version).toBe(1);
    expect(second.version).toBe(2);
    const active = await store.getActivePolicy(tenantA);
    expect(active?.version).toBe(2);
    expect((active?.body as { failOn: string }).failOn).toBe('blocker');
  });

  it('deduplicates webhook deliveries', async () => {
    const id = `delivery-${Date.now()}`;
    expect(await store.claimDelivery('github', id, 'pull_request')).toBe(true);
    expect(await store.claimDelivery('github', id, 'pull_request')).toBe(false);
  });

  it('shares atomic rate-limit counters across separate database clients', async () => {
    const secondDb = createDatabase(connectionString!, { maxConnections: 4 });
    const secondStore = new Store(secondDb);
    const bucket = `multi-instance-${Date.now().toString(36)}`;
    const windowStart = new Date(Math.floor(Date.now() / 60_000) * 60_000);
    try {
      const counts = await Promise.all(
        Array.from({ length: 24 }, (_, index) =>
          (index % 2 === 0 ? store : secondStore).incrementRateLimit(bucket, windowStart),
        ),
      );
      expect(counts.sort((a, b) => a - b)).toEqual(Array.from({ length: 24 }, (_, index) => index + 1));
    } finally {
      await secondDb.close();
    }
  });

  it('shares conservative GitHub API budgets across separate database clients', async () => {
    const otherDb = createDatabase(connectionString!, { maxConnections: 2 });
    const otherStore = new Store(otherDb);
    const installationId = Date.now();
    const resetAt = new Date(Date.now() + 60_000).toISOString();
    try {
      await store.recordGithubApiBudget(installationId, {
        status: 200, limit: 5000, remaining: 18, resetAt, retryAt: null, resource: 'core',
      });
      const budget = await otherStore.getGithubApiBudget(installationId);
      expect(budget).toMatchObject({ installationId, limit: 5000, remaining: 18, resetAt, resource: 'core' });

      await otherStore.recordGithubApiBudget(installationId, {
        status: 200, limit: 5000, remaining: 16, resetAt, retryAt: null, resource: 'core',
      });
      expect((await store.getGithubApiBudget(installationId))?.remaining).toBe(16);
    } finally {
      await otherDb.close();
    }
  });

  it('rotates BYOK ciphertext and records audit atomically', async () => {
    const stamp = Date.now().toString(36);
    const oldCiphertext = `old-ciphertext-${stamp}`;
    const newCiphertext = `new-ciphertext-${stamp}`;
    await store.putByok({ tenantId: tenantA, provider: 'openai', encryptedKey: oldCiphertext, model: 'test-model' });

    expect(await store.rotateByokKey(tenantA, oldCiphertext, newCiphertext)).toBe(true);
    expect(await store.rotateByokKey(tenantA, oldCiphertext, 'stale-update')).toBe(false);
    expect((await store.getByok(tenantA))?.encryptedKey).toBe(newCiphertext);
    expect((await store.listAudit(tenantA)).some((event) => event.action === 'byok.key_rotated')).toBe(true);
  });

  it('persists GitHub installation suspension, repository removal, and uninstall across clients', async () => {
    const secondDb = createDatabase(connectionString!, { maxConnections: 4 });
    const secondStore = new Store(secondDb);
    const installationId = Date.now();
    const repoName = `acme/lifecycle-${installationId}`;
    try {
      await store.linkInstallation(tenantA, installationId, 'acme');
      await store.upsertRepo({ tenantId: tenantA, externalId: String(installationId), fullName: repoName, isPrivate: true });

      expect((await secondStore.tenantByInstallationId(installationId))?.id).toBe(tenantA);
      await secondStore.setInstallationSuspended(installationId, true);
      expect(await store.installationIsSuspended(installationId)).toBe(true);
      await store.deleteRepoByFullName(tenantA, repoName);
      expect((await secondStore.listRepos(tenantA)).some((repo) => repo.fullName === repoName)).toBe(false);

      await secondStore.unlinkInstallation(installationId);
      expect((await store.getTenant(tenantA))?.installationId).toBeNull();
      expect(await store.tenantByInstallationId(installationId)).toBeNull();
    } finally {
      await secondDb.close();
    }
  });

  it('retries review jobs, dead-letters exhausted jobs, and keeps findings idempotent', async () => {
    const stamp = Date.now().toString(36);
    const session = await store.createReviewSession({
      tenantId: tenantA,
      repoFullName: 'acme/queue-retries',
      source: 'api',
      baseSha: `base-${stamp}`,
      headSha: `head-${stamp}`,
      diffHash: `diff-${stamp}`,
      diff: 'diff --git a/src/example.ts b/src/example.ts',
      revision: 1,
    });
    const run = await store.createRun({
      tenantId: tenantA,
      sessionId: session.id,
      repo: 'acme/queue-retries',
      trigger: 'api',
      headSha: session.headSha,
    });
    const finding: FindingInput = {
      level: 1,
      category: 'correctness',
      severity: 'major',
      confidence: 0.9,
      origin: 'reviewer',
      path: 'src/example.ts',
      lineStart: 1,
      lineEnd: 1,
      side: 'RIGHT',
      title: 'Retry-safe finding',
      body: 'This finding must persist once after a retry.',
      suggestion: null,
      fingerprint: `retry-${stamp}`,
      evidence: [{ kind: 'diff', ref: 'H1', detail: 'same input on each attempt' }],
    };
    const queue = new PgBossQueue(connectionString!, `test-queue-${stamp}`, {
      concurrency: 1,
      maxAttempts: 2,
      retryDelaySeconds: 1,
    });
    let failedAttempts = 0;
    let resolveExhausted!: () => void;
    const exhausted = new Promise<void>((resolve) => { resolveExhausted = resolve; });

    try {
      await queue.start();
      await queue.work<{ tenantId: string; kind: 'retry'; runId: string }>(QUEUE_TOPICS.runReview, async (job) => {
        failedAttempts += 1;
        await store.insertFindings(job.tenantId!, job.payload.runId, [finding]);
        if (failedAttempts === 2) resolveExhausted();
        throw new Error('forced review failure');
      });

      await queue.enqueue(QUEUE_TOPICS.runReview, { tenantId: tenantA, kind: 'retry', runId: run.id });
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('review retry timed out')), 10_000);
        exhausted.then(() => {
          clearTimeout(timer);
          resolve();
        }, reject);
      });
      expect(failedAttempts).toBe(2);
      expect(await store.listFindings(tenantA, run.id)).toHaveLength(1);

      const deadline = Date.now() + 10_000;
      let deadLettered = 0;
      while (Date.now() < deadline && deadLettered === 0) {
        await new Promise((resolve) => setTimeout(resolve, 100));
        const result = await db.query<{ count: number }>(
          `SELECT count(*)::int AS count FROM pgboss.job
           WHERE name = $1 AND state = 'created' AND data->>'kind' = 'retry' AND data->>'runId' = $2`,
          [QUEUE_TOPICS.deadLetter, run.id],
        );
        deadLettered = Number(result.rows[0]?.count ?? 0);
      }
      expect(deadLettered).toBe(1);
    } finally {
      await queue.stop();
    }
  }, 30_000);

  it('records audit events and usage', async () => {
    await store.appendAudit({
      tenantId: tenantA,
      actorType: 'user',
      action: 'review.created',
      resourceType: 'review_session',
      resourceId: 'rs_test',
      after: { verdict: 'pass' },
    });
    const events = await store.listAudit(tenantA);
    expect(events.some((event) => event.action === 'review.created')).toBe(true);

    await store.recordUsage({ tenantId: tenantA, kind: 'review', quantity: 1, unit: 'review' });
  });

  it('revokes person-scoped taste data', async () => {
    const profile = await store.createProfile({ tenantId: tenantA, subjectKind: 'person', subjectId: 'u1', scope: 'person' });
    expect(profile.consentStatus).toBe('requested');
    await store.recordConsent(tenantA, profile.id, 'granted');
    const version = await store.putProfileVersion({
      tenantId: tenantA,
      profileId: profile.id,
      body: { rules: [] },
      status: 'active',
      rules: [{ category: 'security', statement: 'Protect credentials', severity: 'major', confidence: 0.8, evidence: [] }],
      exemplars: [{ body: 'Use the secret manager', category: 'security', evidence: [] }],
    });
    expect(version.version).toBe(1);
    await store.recordConsent(tenantA, profile.id, 'revoked');
    const loaded = await store.getProfile(tenantA, profile.id);
    expect(loaded).toMatchObject({ consentStatus: 'revoked', activeVersionId: null });
    const persisted = await db.query<{ versions: number; rules: number; exemplars: number }>(
      `SELECT
         (SELECT count(*)::int FROM profile_versions WHERE profile_id = $1) AS versions,
         (SELECT count(*)::int FROM taste_rules WHERE profile_version_id = $2) AS rules,
         (SELECT count(*)::int FROM taste_exemplars WHERE profile_version_id = $2) AS exemplars`,
      [profile.id, version.id],
    );
    expect(persisted.rows[0]).toEqual({ versions: 0, rules: 0, exemplars: 0 });
  });
});
