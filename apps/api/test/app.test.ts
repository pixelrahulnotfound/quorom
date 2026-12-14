import { describe, expect, it } from 'vitest';
import type { Database, QueuePort, Store } from '@quorum/db';
import { buildApp } from '../src/app.js';
import { loadEnv } from '../src/env.js';
import { buildArtifact, parseResult, verdictFromResult } from '../src/artifact.js';
import type { Run } from '@quorum/db';

const fakeDb = {} as Database;
const fakeStore = { healthy: async () => true } as unknown as Store;
const fakeQueue = { healthy: async () => true } as unknown as QueuePort;

function app(envOverrides: Record<string, string> = {}) {
  return buildApp({
    store: fakeStore,
    queue: fakeQueue,
    env: loadEnv({ NODE_ENV: 'test', ALLOW_DEV_AUTH: 'false', ...envOverrides }),
    db: fakeDb,
  });
}

describe('api surface', () => {
  it('serves liveness without authentication', async () => {
    const server = app();
    const response = await server.inject({ method: 'GET', url: '/healthz' });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ ok: true });
    await server.close();
  });

  it('reports readiness from dependencies', async () => {
    const server = app();
    const response = await server.inject({ method: 'GET', url: '/readyz' });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ ready: true, database: true, queue: true });
    await server.close();
  });

  it('requires authentication for review endpoints', async () => {
    const server = app();
    const response = await server.inject({ method: 'POST', url: '/v1/reviews', payload: { diff: 'x' } });
    expect(response.statusCode).toBe(401);
    await server.close();
  });

  it('publishes an agent card', async () => {
    const server = app({ PUBLIC_BASE_URL: 'https://quorum.test' });
    const response = await server.inject({ method: 'GET', url: '/.well-known/agent-card.json' });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ protocolVersion: '1.0', url: 'https://quorum.test/a2a' });
    await server.close();
  });

  it('refuses dev auth in production', () => {
    expect(() => loadEnv({ NODE_ENV: 'production', ALLOW_DEV_AUTH: 'true' })).toThrow(/ALLOW_DEV_AUTH/);
  });
});

describe('artifact mapping', () => {
  const run: Run = {
    id: 'r1',
    tenantId: 't1',
    sessionId: 's1',
    repoId: null,
    repo: 'acme/app',
    prNumber: 1,
    prUrl: 'https://github.com/acme/app/pull/1',
    trigger: 'api',
    status: 'succeeded',
    headSha: 'abc',
    revision: 1,
    verdict: 'block',
    riskScore: 80,
    costUsd: 0.001,
    tokensIn: 100,
    tokensOut: 50,
    degraded: ['codegraph'],
    error: null,
    result: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    startedAt: '2026-01-01T00:00:01.000Z',
    finishedAt: '2026-01-01T00:00:05.000Z',
    updatedAt: '2026-01-01T00:00:05.000Z',
  };

  it('maps a failed review to a block artifact', () => {
    const result = parseResult({ ...run, result: fixtureResult() })!;
    expect(verdictFromResult(result)).toBe('block');
    const artifact = buildArtifact({ ...run, result: fixtureResult() }, result);
    expect(artifact.schema).toBe('quorum.review/1');
    expect(artifact.verdict).toBe('block');
    expect(artifact.latencyMs).toBe(5000);
    expect(artifact.findings[0]!.evidence.length).toBeGreaterThan(0);
  });
});

function fixtureResult() {
  return {
    runId: 'r1',
    status: 'failed' as const,
    risk: { score: 80, band: 'high' as const, components: { blast: 1, sensitivity: 1, size: 1, complexity: 1, testGap: 1, novelty: 1 }, topFactors: ['auth touched'] },
    chain: [{ level: 1, persona: 'L1 · Reviewer', mode: 'agent_review', status: 'blocked' as const, findings: [] }],
    findings: [
      {
        id: 'f1',
        fingerprint: 'fp1',
        level: 1,
        personaLabel: 'L1',
        origin: 'deterministic' as const,
        status: 'open' as const,
        category: 'security' as const,
        severity: 'major' as const,
        confidence: 0.9,
        path: 'src/auth.ts',
        lineStart: 10,
        lineEnd: 12,
        side: 'RIGHT' as const,
        title: 'Token logged',
        body: 'The token is written to the log.',
        evidence: [{ kind: 'diff' as const, ref: 'src/auth.ts' }],
      },
    ],
    checkConclusion: 'failure' as const,
    degraded: ['codegraph'],
    contextDegraded: true,
    costUsd: 0.001,
    tokensIn: 100,
    tokensOut: 50,
    impact: null,
    summary: 'Blocked on security.',
  };
}
