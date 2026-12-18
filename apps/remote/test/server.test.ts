import { afterEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { DEMO_DIFF_TEXT } from '@quorum/engine';
import { hmacHex } from '../src/auth';
import { devHeaders, makeTestServer, waitFor } from './helpers';

let app: FastifyInstance | null = null;

afterEach(async () => {
  await app?.close();
  app = null;
});

describe('remote server', () => {
  it('serves health and echoes a request id', async () => {
    const runtime = await makeTestServer();
    app = runtime.app;
    const response = await app.inject({ method: 'GET', url: '/healthz' });
    expect(response.statusCode).toBe(200);
    expect(response.headers['x-request-id']).toBeTruthy();
    expect(response.json()).toMatchObject({ status: 'ok' });
  });

  it('rejects unknown tenants unless lazy provisioning is enabled', async () => {
    const runtime = await makeTestServer();
    app = runtime.app;
    const denied = await app.inject({ method: 'GET', url: '/v1/selftest', headers: devHeaders('fresh-cloud') });
    expect(denied.statusCode).toBe(403);

    const lazyRuntime = await makeTestServer({ AUTO_PROVISION_TENANT: 'true' });
    app = lazyRuntime.app;
    const allowed = await app.inject({ method: 'GET', url: '/v1/selftest', headers: devHeaders('fresh-cloud') });
    expect(allowed.statusCode).toBe(200);
    expect(await lazyRuntime.store.getTenantByCloudId('fresh-cloud')).not.toBeNull();
  });

  it('registers a tenant through the FIT install endpoint in dev auth', async () => {
    const runtime = await makeTestServer();
    app = runtime.app;
    const response = await app.inject({
      method: 'POST',
      url: '/v1/forge/install',
      headers: devHeaders('acme-cloud'),
      payload: {
        relayUrl: 'https://acme.example/relay',
        secretB64: Buffer.from('0123456789abcdef0123456789abcdef').toString('base64'),
        siteUrl: 'https://acme.atlassian.net',
      },
    });
    expect(response.statusCode).toBe(200);
    const body = response.json();
    expect(body.tenantId).toBeTruthy();
    expect(body.githubInstallUrl).toContain('state=');
    const runs = await app.inject({ method: 'GET', url: '/v1/runs', headers: devHeaders('acme-cloud') });
    expect(runs.statusCode).toBe(200);
    expect(runs.json().items).toEqual([]);
  });

  it('runs the demo end-to-end and exposes findings', async () => {
    const runtime = await makeTestServer();
    app = runtime.app;
    const load = await app.inject({ method: 'POST', url: '/v1/demo/load', headers: devHeaders() });
    expect(load.statusCode).toBe(200);
    const run = await app.inject({ method: 'POST', url: '/v1/demo/run', headers: devHeaders() });
    expect(run.statusCode).toBe(202);
    const runId = run.json().runId as string;
    const record = await waitFor(async () => {
      const current = await runtime.store.getRun(runId);
      return current && current.status === 'succeeded' ? current : null;
    });
    expect(record.result?.findings.some((finding) => finding.category === 'security')).toBe(true);
    expect(record.result?.chain).toHaveLength(4);
    expect(record.result?.checkConclusion).toBe('failure');
  });

  it('accepts a signed GitHub webhook and starts a run', async () => {
    const runtime = await makeTestServer();
    app = runtime.app;
    const tenant = await runtime.demo.tenant();
    await runtime.store.linkInstallation(tenant.id, 42);
    const payload = {
      action: 'opened',
      installation: { id: 42 },
      repository: { full_name: 'quorum-demo/shop-api' },
      pull_request: { number: 114, head: { sha: 'head123' } },
    };
    const raw = JSON.stringify(payload);
    const response = await app.inject({
      method: 'POST',
      url: '/webhooks/github',
      headers: {
        'content-type': 'application/json',
        'x-github-event': 'pull_request',
        'x-hub-signature-256': `sha256=${hmacHex('test-secret', raw)}`,
      },
      payload: raw,
    });
    expect(response.statusCode).toBe(202);
    const runId = response.json().runId as string;
    const record = await waitFor(async () => {
      const current = await runtime.store.getRun(runId);
      return current && current.status === 'succeeded' ? current : null;
    });
    expect(record.result?.findings.length).toBeGreaterThan(0);
  });

  it('dedupes GitHub deliveries and skips drafts and opted-out labels', async () => {
    const runtime = await makeTestServer();
    app = runtime.app;
    const tenant = await runtime.demo.tenant();
    await runtime.store.linkInstallation(tenant.id, 43);
    const base = {
      action: 'opened',
      installation: { id: 43 },
      repository: { full_name: 'quorum-demo/shop-api' },
      pull_request: { number: 200, head: { sha: 'head200' }, draft: false, labels: [] as Array<{ name: string }> },
    };
    const send = (payload: unknown, delivery: string) => {
      const raw = JSON.stringify(payload);
      return app!.inject({
        method: 'POST',
        url: '/webhooks/github',
        headers: {
          'content-type': 'application/json',
          'x-github-event': 'pull_request',
          'x-github-delivery': delivery,
          'x-hub-signature-256': `sha256=${hmacHex('test-secret', raw)}`,
        },
        payload: raw,
      });
    };

    const first = await send(base, 'delivery-1');
    expect(first.statusCode).toBe(202);
    expect(first.json().runId).toBeTruthy();
    const duplicate = await send(base, 'delivery-1');
    expect(duplicate.json().duplicate).toBe(true);

    const draft = await send({ ...base, action: 'opened', pull_request: { ...base.pull_request, number: 201, draft: true } }, 'delivery-2');
    expect(draft.json().ignored).toBe('draft');

    const skipped = await send(
      { ...base, pull_request: { ...base.pull_request, number: 202, labels: [{ name: 'quorum:skip' }] } },
      'delivery-3',
    );
    expect(skipped.json().ignored).toBe('label:quorum:skip');
  });

  it('ignores /quorum review from users without write access', async () => {
    const runtime = await makeTestServer();
    app = runtime.app;
    const tenant = await runtime.demo.tenant();
    await runtime.store.linkInstallation(tenant.id, 44);
    const payload = {
      action: 'created',
      installation: { id: 44 },
      repository: { full_name: 'quorum-demo/shop-api' },
      comment: { body: '/quorum review', author_association: 'NONE' },
      issue: { number: 203, pull_request: {} },
    };
    const raw = JSON.stringify(payload);
    const response = await app.inject({
      method: 'POST',
      url: '/webhooks/github',
      headers: {
        'content-type': 'application/json',
        'x-github-event': 'issue_comment',
        'x-github-delivery': 'delivery-4',
        'x-hub-signature-256': `sha256=${hmacHex('test-secret', raw)}`,
      },
      payload: raw,
    });
    expect(response.statusCode).toBe(202);
    expect(response.json().ignored).toBe('issue_comment');
  });

  it('is idempotent per PR head sha', async () => {
    const runtime = await makeTestServer();
    app = runtime.app;
    const tenant = await runtime.demo.tenant();
    const input = {
      tenant,
      repo: 'quorum-demo/shop-api',
      prNumber: 300,
      reason: 'test',
      trigger: 'webhook' as const,
      headSha: 'head300',
    };
    const first = await runtime.runner.requestRun(input);
    const second = await runtime.runner.requestRun(input);
    expect(second.id).toBe(first.id);
  });

  it('isolates tenants on run reads', async () => {
    const runtime = await makeTestServer();
    app = runtime.app;
    const tenant = await runtime.demo.tenant();
    const run = await runtime.runner.requestRun({
      tenant,
      repo: 'quorum-demo/shop-api',
      prNumber: 400,
      reason: 'isolation test',
      trigger: 'manual',
      headSha: 'head400',
    });
    await app.inject({
      method: 'POST',
      url: '/v1/forge/install',
      headers: devHeaders('other-cloud'),
      payload: {
        relayUrl: 'https://other.example/relay',
        secretB64: Buffer.from('0123456789abcdef0123456789abcdef').toString('base64'),
        siteUrl: 'https://other.atlassian.net',
      },
    });
    const list = await app.inject({ method: 'GET', url: '/v1/runs', headers: devHeaders('other-cloud') });
    expect(list.statusCode).toBe(200);
    expect(list.json().items).toEqual([]);
    const direct = await app.inject({ method: 'GET', url: `/v1/runs/${run.id}`, headers: devHeaders('other-cloud') });
    expect(direct.statusCode).toBe(404);
  });

  it('runs a patch precheck and returns per-level objections', async () => {
    const runtime = await makeTestServer();
    app = runtime.app;
    await runtime.demo.tenant();
    const response = await app.inject({
      method: 'POST',
      url: '/v1/prechecks',
      headers: devHeaders(),
      payload: { repo: 'quorum-demo/shop-api', source: { patch: DEMO_DIFF_TEXT }, jiraKey: 'SHOP-114' },
    });
    expect(response.statusCode).toBe(202);
    const precheckId = response.json().precheckId as string;
    const record = await waitFor(async () => {
      const current = await runtime.store.getPrecheck(precheckId);
      return current && current.status === 'done' ? current : null;
    });
    expect(record.result?.perLevel.length).toBe(2);
    expect(record.result?.perLevel[0]!.likelyObjections.length).toBeGreaterThan(0);
  });

  it('rejects oversized patches', async () => {
    const runtime = await makeTestServer();
    app = runtime.app;
    await runtime.demo.tenant();
    const response = await app.inject({
      method: 'POST',
      url: '/v1/prechecks',
      headers: devHeaders(),
      payload: { repo: 'quorum-demo/shop-api', source: { patch: 'x'.repeat(61 * 1024) } },
    });
    expect(response.statusCode).toBe(422);
    expect(response.json().error.code).toBe('patch_too_large');
  });

  it('serves an A2A agent card and completes a review task', async () => {
    const runtime = await makeTestServer();
    app = runtime.app;
    await runtime.demo.tenant();
    const card = await app.inject({ method: 'GET', url: '/.well-known/agent-card.json' });
    expect(card.statusCode).toBe(200);
    expect(card.json().name).toBe('Quorum Reviewer');
    expect(card.json().capabilities.streaming).toBe(true);

    const response = await app.inject({
      method: 'POST',
      url: '/a2a',
      headers: devHeaders(),
      payload: {
        jsonrpc: '2.0',
        id: 'req-1',
        method: 'message/send',
        params: {
          message: {
            messageId: 'm1',
            contextId: 'ctx-1',
            role: 'user',
            parts: [{ text: 'review quorum-demo/shop-api#114' }],
          },
        },
      },
    });
    expect(response.statusCode).toBe(200);
    const task = response.json().result.task;
    expect(task.status.state).toBe('completed');
    expect(task.artifacts[0].parts[0].text).toContain('Quorum review');
  }, 30_000);
});
