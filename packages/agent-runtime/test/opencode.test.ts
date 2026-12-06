import { createServer, type Server } from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { OpenCodeRuntime, FakeRuntime } from '../src/index.js';

describe('OpenCodeRuntime', () => {
  let server: Server;
  let baseUrl: string;
  const calls: string[] = [];

  beforeAll(async () => {
    server = createServer((req, res) => {
      calls.push(`${req.method} ${req.url}`);
      res.setHeader('content-type', 'application/json');
      if (req.method === 'POST' && req.url === '/quorum/sessions') {
        res.end(JSON.stringify({ sessionId: 's_1', createdAt: new Date().toISOString() }));
        return;
      }
      if (req.method === 'POST' && req.url === '/quorum/sessions/s_1/review') {
        res.end(JSON.stringify({ data: { findings: [] }, usage: { in: 100, out: 20, usd: 0.02 }, traceId: 't_1' }));
        return;
      }
      if (req.method === 'POST' && req.url === '/quorum/sessions/s_1/cancel') {
        res.end(JSON.stringify({ ok: true }));
        return;
      }
      if (req.method === 'GET' && req.url === '/quorum/sessions/s_1/trace') {
        res.end(JSON.stringify({ events: [{ at: new Date().toISOString(), kind: 'reviewed' }], usage: { in: 1, out: 1, usd: 0 } }));
        return;
      }
      res.statusCode = 404;
      res.end(JSON.stringify({ error: 'not found' }));
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    baseUrl = `http://127.0.0.1:${typeof address === 'object' && address ? address.port : 0}`;
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it('creates, reviews, traces, and cancels a session over the bridge', async () => {
    const runtime = new OpenCodeRuntime({ baseUrl });
    const session = await runtime.createSession({
      tenantId: 't1',
      runId: 'r1',
      repoDir: '/repo',
      level: 1,
      persona: { label: 'L1', rules: [], exemplars: [] },
      model: { provider: 'opencode', model: 'fast' },
      tools: { read: true, grep: true, glob: true, write: false, edit: false, bash: false, webfetch: false },
      budget: { maxTokens: 1000, maxUsd: 1, deadlineMs: 1000 },
    });
    expect(session.id).toBe('s_1');

    const review = await runtime.review<{ findings: unknown[] }>(session, {
      prompt: 'p',
      system: 's',
      schemaName: 'PersonaResponse',
      contextPack: 'c',
    });
    expect(review.data.findings).toEqual([]);
    expect(review.usage.usd).toBe(0.02);

    const trace = await runtime.trace(session);
    expect(trace.events).toHaveLength(1);
    await runtime.cancel(session);
    expect(calls).toContain('POST /quorum/sessions/s_1/cancel');
  });
});

describe('FakeRuntime', () => {
  it('returns configured findings and records cancellation', async () => {
    const runtime = new FakeRuntime(() => ({ findings: [{ title: 'x' }] }));
    const session = await runtime.createSession({
      tenantId: 't1',
      runId: 'r1',
      repoDir: '/repo',
      level: 1,
      persona: { label: 'L1', rules: [], exemplars: [] },
      model: { provider: 'fake', model: 'fake' },
      tools: { read: true, grep: true, glob: true, write: false, edit: false, bash: false, webfetch: false },
      budget: { maxTokens: 10, maxUsd: 1, deadlineMs: 1000 },
    });
    const result = await runtime.review<{ findings: Array<{ title: string }> }>(session, { prompt: '', system: '', schemaName: 'x', contextPack: '' });
    expect(result.data.findings[0]!.title).toBe('x');
    await runtime.cancel(session);
    await expect(runtime.review(session, { prompt: '', system: '', schemaName: 'x', contextPack: '' })).rejects.toThrow('cancelled');
  });
});
