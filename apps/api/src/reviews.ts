import { createHash } from 'node:crypto';
import { z } from 'zod';
import type { QueuePort, ReviewSession, Run, Store } from '@quorum/db';
import { QUEUE_TOPICS } from '@quorum/db';
import type { ReviewSource } from '@quorum/db';

export const CreateReviewSchema = z.object({
  source: z.enum(['cli', 'mcp', 'a2a', 'github', 'api']).default('api'),
  repoFullName: z.string().min(1).max(255).default('local/repo'),
  repoId: z.string().uuid().optional(),
  baseSha: z.string().min(1).max(80).default('HEAD~1'),
  headSha: z.string().min(1).max(80).default('HEAD'),
  prNumber: z.number().int().positive().optional(),
  prUrl: z.string().max(500).optional(),
  diff: z.string().min(1).max(5_000_000),
  sessionId: z.string().uuid().optional(),
  revision: z.number().int().positive().optional(),
  policyId: z.string().uuid().nullish(),
  idempotencyKey: z.string().min(1).max(200).nullish(),
  /** Force a fresh review even when an identical head/diff was already reviewed. */
  force: z.boolean().optional(),
});

export type CreateReviewInput = z.input<typeof CreateReviewSchema>;

export function diffHash(diff: string): string {
  return createHash('sha256').update(diff, 'utf8').digest('hex');
}

export interface CreatedReview {
  run: Run;
  session: ReviewSession;
  reused: boolean;
}

export async function createReview(
  store: Store,
  queue: QueuePort,
  tenantId: string,
  actorId: string | null,
  input: z.output<typeof CreateReviewSchema>,
  options: { existingCheckRunId?: number } = {},
): Promise<CreatedReview> {
  let session: ReviewSession | null = null;
  if (input.sessionId && !input.force) session = await store.getReviewSession(tenantId, input.sessionId);

  const hash = diffHash(input.diff);
  const revision = input.revision ?? (session ? session.revision + 1 : 1);

  if (!session && !input.force) {
    const existing = await store.findSessionByHead(tenantId, input.repoFullName, input.headSha);
    if (existing && existing.diffHash === hash) {
      session = existing;
    }
  }

  if (!session) {
    const policy = await store.getActivePolicy(tenantId, null);
    session = await store.createReviewSession({
      tenantId,
      repoId: input.repoId ?? null,
      repoFullName: input.repoFullName,
      actorId,
      source: input.source as ReviewSource,
      baseSha: input.baseSha,
      headSha: input.headSha,
      prNumber: input.prNumber ?? null,
      prUrl: input.prUrl ?? null,
      diffHash: hash,
      diff: input.diff,
      revision,
      policyVersionId: policy?.versionId ?? null,
    });
    await store.updateReviewSessionStatus(tenantId, session.id, 'queued');
  }

  const run = await store.createRun({
    tenantId,
    sessionId: session.id,
    repoId: session.repoId,
    repo: session.repoFullName,
    trigger: input.source,
    headSha: session.headSha,
    revision: session.revision,
    policyVersionId: session.policyVersionId,
  });

  const existingRun = await store.getRun(tenantId, run.id);
  const reusable = existingRun?.status === 'succeeded' || existingRun?.status === 'running';

  if (!reusable) {
    if (options.existingCheckRunId !== undefined) {
      await store.putPublication(tenantId, run.id, { checkRunId: options.existingCheckRunId, status: 'pending' });
    }
    await queue.enqueue(
      QUEUE_TOPICS.runReview,
      { tenantId, runId: run.id, sessionId: session.id },
      { tenantId, dedupeKey: `run:${run.id}`, priority: 8 },
    );
    await store.appendAudit({
      tenantId,
      actorId,
      actorType: actorId ? 'user' : 'system',
      action: 'review.created',
      resourceType: 'review_run',
      resourceId: run.id,
      after: { sessionId: session.id, revision: session.revision, source: input.source },
    });
  }

  return { run: existingRun ?? run, session, reused: reusable };
}
