import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { MemoryStore } from '../src/store';

const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('MemoryStore persistence', () => {
  it('persists tenants and runs to the state file and restores them', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'quorum-remote-'));
    dirs.push(dir);
    const stateFile = join(dir, 'state.json');
    const first = new MemoryStore(stateFile);
    const tenant = await first.upsertTenant({
      cloudId: 'cloud-persist',
      siteUrl: 'https://persist.atlassian.net',
      relayUrl: 'https://persist.example/relay',
      secretB64: 'c2VjcmV0LXNlY3JldC1zZWNyZXQ=',
    });
    const run = await first.createRun({
      tenantId: tenant.id,
      repo: 'quorum-demo/shop-api',
      prNumber: 7,
      trigger: 'demo',
      reason: 'test',
      status: 'queued',
      headSha: 'abc123',
    });

    const second = new MemoryStore(stateFile);
    const restoredTenant = await second.getTenantByCloudId('cloud-persist');
    expect(restoredTenant?.id).toBe(tenant.id);
    expect(restoredTenant?.relayUrl).toBe('https://persist.example/relay');
    const restoredRun = await second.getRun(run.id);
    expect(restoredRun?.prNumber).toBe(7);
  });
});
