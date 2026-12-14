import { describe, expect, it } from 'vitest';
import type { ReviewSession, Run, Store } from '@quorum/db';
import type { GitHubAppClient } from '@quorum/github';
import type { ReviewResult } from '@quorum/shared';
import { publishGithubReview } from '../src/publish.js';

const run: Run = {
  id: 'run-1', tenantId: 'tenant-1', sessionId: 'session-1', repoId: null,
  repo: 'acme/app', prNumber: 14, prUrl: 'https://github.com/acme/app/pull/14',
  trigger: 'github', status: 'succeeded', headSha: 'abc123', revision: 1,
  verdict: 'warn', riskScore: 42, costUsd: 0, tokensIn: 0, tokensOut: 0,
  degraded: [], error: null, result: null, createdAt: '2026-01-01T00:00:00.000Z',
  startedAt: null, finishedAt: null, updatedAt: '2026-01-01T00:00:00.000Z',
};

const session: ReviewSession = {
  id: 'session-1', tenantId: 'tenant-1', repoId: null, repoFullName: 'acme/app',
  actorId: null, source: 'github', baseSha: 'base123', headSha: 'abc123',
  prNumber: 14, prUrl: run.prUrl, diffHash: 'hash', diff: '', revision: 1,
  status: 'completed', policyVersionId: null, createdAt: run.createdAt, updatedAt: run.updatedAt,
};

const result: ReviewResult = {
  runId: run.id,
  status: 'passed',
  risk: { score: 42, band: 'medium', components: { blast: 0, sensitivity: 0, size: 0, complexity: 0, testGap: 0, novelty: 0 }, topFactors: [] },
  chain: [],
  findings: [{
    id: 'finding-1', category: 'correctness', severity: 'major', confidence: 0.9,
    path: 'src/index.ts', lineStart: 10, lineEnd: 12, side: 'RIGHT', title: 'Handle missing value',
    body: 'This value can be undefined.', suggestion: 'Add a guard.', evidence: [{ kind: 'diff', ref: 'H1' }],
    fingerprint: 'finding-hash', level: 1, personaLabel: 'Reviewer', origin: 'deterministic', status: 'open',
  }],
  checkConclusion: 'neutral', degraded: [], contextDegraded: false,
  costUsd: 0, tokensIn: 0, tokensOut: 0, impact: null, summary: 'One issue needs attention.',
};

describe('GitHub review publication', () => {
  it('records independent publish failures as degraded and continues remaining surfaces', async () => {
    let publication: Record<string, unknown> | null = null;
    const store = {
      getPublication: async () => null,
      putPublication: async (_tenantId: string, _runId: string, value: Record<string, unknown>) => { publication = value; },
    } as unknown as Store;
    const client = {
      createCheckRun: async () => { throw new Error('check API unavailable'); },
      createReview: async () => { throw new Error('review API unavailable'); },
      postIssueComment: async () => 456,
    } as unknown as GitHubAppClient;

    const outcome = await publishGithubReview({ store, client }, run, session, result, 'warn');

    expect(outcome.degraded).toEqual(['github_check_run', 'github_inline_review']);
    expect(outcome.commentId).toBe(456);
    expect(publication).toMatchObject({ status: 'degraded', error: 'github_check_run,github_inline_review', commentId: 456 });
  });
});
