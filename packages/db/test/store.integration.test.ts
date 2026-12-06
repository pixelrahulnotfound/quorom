import { createHash } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDatabase, Store, type Database } from '../src/index.js';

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
    const version = await store.putProfileVersion({ tenantId: tenantA, profileId: profile.id, body: { rules: [] } });
    expect(version.version).toBe(1);
    await store.recordConsent(tenantA, profile.id, 'revoked');
    const loaded = await store.getProfile(tenantA, profile.id);
    expect(loaded?.consentStatus).toBe('revoked');
  });
});
