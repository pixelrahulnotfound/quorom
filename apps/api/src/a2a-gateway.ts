import { randomUUID } from 'node:crypto';
import type { A2AReviewGateway, SubmitInput, TaskView } from '@quorum/a2a';
import type { QueuePort, Run, Store } from '@quorum/db';
import { QUEUE_TOPICS } from '@quorum/db';
import { buildArtifact, parseResult } from './artifact.js';
import { CreateReviewSchema, createReview } from './reviews.js';

interface TaskResultRecord {
  runId?: string;
  sessionId?: string;
  artifact?: unknown;
}

export class A2AGateway implements A2AReviewGateway {
  constructor(
    private readonly store: Store,
    private readonly queue: QueuePort,
    private readonly waitMs = 20_000,
  ) {}

  async submit(input: SubmitInput): Promise<TaskView> {
    const data = input.data;
    const contextId = typeof data.contextId === 'string' ? data.contextId : randomUUID();
    if (input.idempotencyKey) {
      const cached = await this.store.getIdempotent(input.tenantId, `a2a:${input.idempotencyKey}`);
      const taskId = (cached?.response as { taskId?: string } | null)?.taskId;
      if (taskId) {
        const existing = await this.store.getA2ATask(input.tenantId, taskId);
        if (existing) return this.view(input.tenantId, existing);
      }
    }
    const id = randomUUID();

    if (input.skill === 'get-status') {
      const runId = typeof data.reviewId === 'string' ? data.reviewId : null;
      if (!runId) {
        const row = await this.store.putA2ATask({
          id,
          tenantId: input.tenantId,
          contextId,
          state: 'input-required',
          skill: input.skill,
          request: data as never,
          error: 'get-status requires reviewId',
        });
        return this.view(input.tenantId, row);
      }
      const row = await this.store.putA2ATask({
        id,
        tenantId: input.tenantId,
        contextId,
        state: 'working',
        skill: input.skill,
        request: data as never,
        result: { runId } as never,
      });
      return this.view(input.tenantId, row);
    }

    const diff = typeof data.diff === 'string' ? data.diff : null;
    if (!diff) {
      const row = await this.store.putA2ATask({
        id,
        tenantId: input.tenantId,
        contextId,
        state: 'input-required',
        skill: input.skill,
        request: data as never,
        error: 'review requires a unified diff in message data.diff',
      });
      return this.view(input.tenantId, row);
    }

    const parsed = CreateReviewSchema.safeParse({
      source: input.skill === 'review-pr' ? 'github' : 'a2a',
      repoFullName: data.repoFullName ?? data.repo ?? 'local/repo',
      baseSha: data.baseSha ?? 'HEAD~1',
      headSha: data.headSha ?? 'HEAD',
      diff,
      revision: data.revision,
      policyId: data.policyId,
    });
    if (!parsed.success) {
      const row = await this.store.putA2ATask({
        id,
        tenantId: input.tenantId,
        contextId,
        state: 'input-required',
        skill: input.skill,
        request: data as never,
        error: parsed.error.issues.map((issue) => issue.message).join('; '),
      });
      return this.view(input.tenantId, row);
    }

    await this.store.putA2ATask({
      id,
      tenantId: input.tenantId,
      contextId,
      state: 'submitted',
      skill: input.skill,
      request: data as never,
      result: {},
    });
    const { run, session } = await createReview(this.store, this.queue, input.tenantId, input.actorId, parsed.data);
    if (input.idempotencyKey) await this.store.putIdempotent(input.tenantId, `a2a:${input.idempotencyKey}`, 202, { taskId: id } as never);
    await this.store.putA2ATask({
      id,
      tenantId: input.tenantId,
      contextId,
      state: 'working',
      skill: input.skill,
      request: data as never,
      result: { runId: run.id, sessionId: session.id } as never,
    });

    await this.waitForRun(input.tenantId, run.id, this.waitMs);
    const latest = await this.store.getA2ATask(input.tenantId, id);
    return this.view(input.tenantId, latest!);
  }

  async get(tenantId: string, taskId: string): Promise<TaskView | null> {
    const row = await this.store.getA2ATask(tenantId, taskId);
    if (!row) return null;
    return this.view(tenantId, row);
  }

  async cancel(tenantId: string, taskId: string): Promise<TaskView | null> {
    const row = await this.store.getA2ATask(tenantId, taskId);
    if (!row) return null;
    const result = row.result as TaskResultRecord | null;
    if (result?.runId) {
      const run = await this.store.getRun(tenantId, result.runId);
      if (run && (run.status === 'queued' || run.status === 'running')) {
        await this.store.updateRun(tenantId, run.id, { status: 'canceled', error: 'canceled by client' });
      }
      if (result.sessionId) await this.store.updateReviewSessionStatus(tenantId, result.sessionId, 'canceled');
    }
    const updated = await this.store.putA2ATask({
      id: taskId,
      tenantId,
      contextId: row.contextId,
      state: 'canceled',
      skill: row.skill,
      request: row.request,
      result: row.result,
    });
    return this.view(tenantId, updated);
  }

  private async view(tenantId: string, row: { id: string; contextId: string; state: string; skill: string | null; request: unknown; result: unknown; error: string | null; createdAt: string; updatedAt: string }): Promise<TaskView> {
    const result = (row.result ?? {}) as TaskResultRecord;
    if (!result.runId) {
      return {
        id: row.id,
        contextId: row.contextId,
        state: row.state as TaskView['state'],
        skill: row.skill ?? 'review-diff',
        artifact: null,
        message: row.error,
        error: row.error,
        createdAt: row.createdAt,
        updatedAt: row.updatedAt,
      };
    }
    const run = await this.store.getRun(tenantId, result.runId);
    if (!run) {
      return {
        id: row.id,
        contextId: row.contextId,
        state: 'failed',
        skill: row.skill ?? 'review-diff',
        artifact: null,
        message: 'review run not found',
        error: 'review run not found',
        createdAt: row.createdAt,
        updatedAt: row.updatedAt,
      };
    }
    const artifact = this.artifactIfTerminal(run);
    if (artifact) {
      const state: TaskView['state'] = run.status === 'succeeded' ? 'completed' : run.status === 'canceled' ? 'canceled' : 'failed';
      await this.store.putA2ATask({
        id: row.id,
        tenantId,
        contextId: row.contextId,
        state,
        skill: row.skill,
        request: row.request as never,
        result: { ...result, artifact } as never,
        error: state === 'completed' ? null : run.error,
      });
      return {
        id: row.id,
        contextId: row.contextId,
        state,
        skill: row.skill ?? 'review-diff',
        artifact,
        message: artifact.summary,
        error: state === 'completed' ? null : run.error,
        createdAt: row.createdAt,
        updatedAt: new Date().toISOString(),
      };
    }
    return {
      id: row.id,
      contextId: row.contextId,
      state: 'working',
      skill: row.skill ?? 'review-diff',
      artifact: null,
      message: `Review in progress (${run.status}).`,
      error: null,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    };
  }

  private artifactIfTerminal(run: Run) {
    if (run.status !== 'succeeded' && run.status !== 'failed' && run.status !== 'canceled') return null;
    const result = parseResult(run);
    if (!result) return null;
    return buildArtifact(run, result);
  }

  private async waitForRun(tenantId: string, runId: string, timeoutMs: number): Promise<void> {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const run = await this.store.getRun(tenantId, runId);
      if (!run) return;
      if (run.status === 'succeeded' || run.status === 'failed' || run.status === 'canceled') return;
      await sleep(750);
    }
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
