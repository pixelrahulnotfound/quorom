import { describe, expect, it } from 'vitest';
import {
  A2AProtocol,
  EventBuffer,
  REVIEW_SCHEMA,
  ReviewArtifactSchema,
  buildAgentCard,
  canTransition,
  formatSse,
  toTaskPayload,
  type A2AReviewGateway,
  type TaskView,
} from '../src/index.js';

function gateway(): A2AReviewGateway & { tasks: Map<string, TaskView> } {
  const tasks = new Map<string, TaskView>();
  return {
    tasks,
    async submit(input) {
      const task: TaskView = {
        id: 'task_1',
        contextId: input.idempotencyKey ?? 'ctx_1',
        state: 'completed',
        skill: input.skill,
        artifact: artifact(),
        message: 'Review complete.',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      tasks.set(task.id, task);
      return task;
    },
    async get(_tenantId, taskId) {
      return tasks.get(taskId) ?? null;
    },
    async cancel(_tenantId, taskId) {
      const task = tasks.get(taskId);
      if (!task) return null;
      const updated = { ...task, state: 'canceled' as const };
      tasks.set(taskId, updated);
      return updated;
    },
  };
}

function artifact() {
  return ReviewArtifactSchema.parse({
    schema: REVIEW_SCHEMA,
    reviewId: 'rv_1',
    sessionId: null,
    revision: 1,
    verdict: 'block',
    summary: 'One blocker.',
    risk: { score: 80, band: 'high', topFactors: ['secret'] },
    chain: [{ level: 0, label: 'L0 · Deterministic', status: 'blocked', findings: 1, enteredBecause: 'always' }],
    findings: [
      {
        id: 'f_1',
        fingerprint: 'sha1:abc',
        level: 0,
        category: 'security',
        severity: 'blocker',
        confidence: 0.99,
        title: 'Secret',
        body: 'A secret was added.',
        path: 'a.ts',
        lineStart: 1,
        lineEnd: 1,
        evidence: [{ kind: 'diff', ref: 'H1' }],
        status: 'open',
      },
    ],
    nextActions: [{ kind: 'fix', findingId: 'f_1', instruction: 'Remove the secret.' }],
    policyVersion: 1,
    profileVersions: {},
    costUsd: 0,
    latencyMs: 12,
    degraded: [],
    traceUrl: null,
  });
}

describe('A2A protocol', () => {
  it('advertises the review extension and skills', () => {
    const card = buildAgentCard({ baseUrl: 'https://api.example.test/' });
    expect(card.url).toBe('https://api.example.test/a2a');
    expect(card.capabilities.streaming).toBe(true);
    expect(card.capabilities.extensions[0]!.uri).toContain('/a2a/review/v1');
    expect(card.skills.map((skill) => skill.id)).toContain('review-diff');
  });

  it('enforces task state transitions', () => {
    expect(canTransition('submitted', 'working')).toBe(true);
    expect(canTransition('completed', 'working')).toBe(false);
  });

  it('handles message/send and tasks/get with tenant scoping', async () => {
    const gw = gateway();
    const protocol = new A2AProtocol({ gateway: gw });
    const sent = await protocol.handle('tenant_a', 'actor', {
      jsonrpc: '2.0',
      id: 1,
      method: 'message/send',
      params: { message: { parts: [{ kind: 'text', text: 'review acme/widgets#1' }], metadata: { skill: 'review-diff' } } },
    });
    expect((sent.body as { result: { task: { id: string } } }).result.task.id).toBe('task_1');

    const got = await protocol.handle('tenant_a', 'actor', { jsonrpc: '2.0', id: 2, method: 'tasks/get', params: { id: 'task_1' } });
    expect((got.body as { result: { task: { status: { state: string } } } }).result.task.status.state).toBe('completed');

    const missing = await protocol.handle('tenant_a', 'actor', { jsonrpc: '2.0', id: 3, method: 'tasks/get', params: { id: 'nope' } });
    expect((missing.body as { error: { code: number } }).error.code).toBe(-32001);
  });

  it('rejects unknown skills and methods', async () => {
    const protocol = new A2AProtocol({ gateway: gateway() });
    const badSkill = await protocol.handle('t', null, {
      jsonrpc: '2.0',
      id: 1,
      method: 'message/send',
      params: { message: { parts: [{ text: 'x' }], metadata: { skill: 'hack' } } },
    });
    expect((badSkill.body as { error: { code: number } }).error.code).toBe(-32602);
    const badMethod = await protocol.handle('t', null, { jsonrpc: '2.0', id: 2, method: 'nope' });
    expect((badMethod.body as { error: { code: number } }).error.code).toBe(-32601);
  });

  it('streams artifact events and resumes from Last-Event-ID', async () => {
    const protocol = new A2AProtocol({ gateway: gateway() });
    const response = await protocol.handle('t', null, {
      jsonrpc: '2.0',
      id: 1,
      method: 'message/stream',
      params: { message: { parts: [{ text: 'review' }], metadata: { skill: 'review-diff' } } },
    });
    expect(response.sse?.length).toBeGreaterThan(0);
    expect(response.sse?.some((event) => event.event === 'artifact')).toBe(true);
    const replayed = protocol.streamTask('t', 'task_1', null);
    expect(replayed.join('')).toContain('event: artifact');
  });

  it('cancels a task', async () => {
    const gw = gateway();
    const protocol = new A2AProtocol({ gateway: gw });
    await protocol.handle('t', null, { jsonrpc: '2.0', id: 1, method: 'message/send', params: { message: { parts: [{ text: 'x' }] } } });
    const cancelled = await protocol.handle('t', null, { jsonrpc: '2.0', id: 2, method: 'tasks/cancel', params: { id: 'task_1' } });
    expect((cancelled.body as { result: { task: { status: { state: string } } } }).result.task.status.state).toBe('canceled');
  });
});

describe('SSE helpers', () => {
  it('formats events and replays a TTL buffer', () => {
    const buffer = new EventBuffer(2, 1000);
    buffer.append('t', { event: 'a', data: { n: 1 } });
    buffer.append('t', { event: 'b', data: { n: 2 } });
    buffer.append('t', { event: 'c', data: { n: 3 } });
    expect(buffer.replay('t')).toHaveLength(2);
    expect(buffer.replay('t', '2')).toHaveLength(1);
    expect(formatSse({ id: '1', event: 'x', data: { ok: true } })).toContain('id: 1');
  });
});
