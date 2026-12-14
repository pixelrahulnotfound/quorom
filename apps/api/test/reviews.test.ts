import { describe, expect, it } from 'vitest';
import { QUEUE_TOPICS, type QueuePort, type Store } from '@quorum/db';
import { createReview, CreateReviewSchema } from '../src/reviews.js';

describe('createReview publication association', () => {
  it('stores an existing GitHub check run before enqueueing the review', async () => {
    const events: string[] = [];
    const session = {
      id: 'session-1', tenantId: 'tenant-1', repoId: 'repo-1', repoFullName: 'acme/app',
      source: 'github', baseSha: 'base', headSha: 'head', prNumber: 14,
      prUrl: 'https://github.com/acme/app/pull/14', diffHash: 'hash', diff: 'diff', revision: 2,
      status: 'queued', policyVersionId: null, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
    };
    const run = {
      id: 'run-1', tenantId: 'tenant-1', sessionId: session.id, repoId: session.repoId,
      repo: session.repoFullName, prNumber: 14, prUrl: session.prUrl, trigger: 'github',
      status: 'queued', headSha: session.headSha, revision: 2, verdict: null, riskScore: null,
      costUsd: 0, tokensIn: 0, tokensOut: 0, degraded: [], error: null, result: null,
      createdAt: session.createdAt, startedAt: null, finishedAt: null, updatedAt: session.updatedAt,
    };
    const store = {
      getActivePolicy: async () => null,
      createReviewSession: async () => session,
      updateReviewSessionStatus: async () => undefined,
      createRun: async () => run,
      getRun: async () => run,
      putPublication: async (_tenantId: string, runId: string, publication: { checkRunId?: number }) => {
        events.push(`publication:${runId}:${publication.checkRunId}`);
      },
      appendAudit: async () => { events.push('audit'); },
    } as unknown as Store;
    const queue = {
      enqueue: async (topic: string) => { events.push(`enqueue:${topic}`); return 'job-1'; },
    } as unknown as QueuePort;

    await createReview(store, queue, 'tenant-1', null, CreateReviewSchema.parse({
      source: 'github', repoFullName: 'acme/app', repoId: '00000000-0000-0000-0000-000000000001',
      baseSha: 'base', headSha: 'head', prNumber: 14, diff: 'diff', force: true,
    }), { existingCheckRunId: 456 });

    expect(events).toEqual([
      'publication:run-1:456',
      `enqueue:${QUEUE_TOPICS.runReview}`,
      'audit',
    ]);
  });
});
