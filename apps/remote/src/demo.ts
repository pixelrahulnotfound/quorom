import { DEMO_DIFF, DEMO_PR } from '@quorum/engine';
import type { ReviewRunner } from './runner';
import type { Store } from './store';
import type { RunRecord, Tenant } from './types';

export const DEMO_CLOUD_ID = 'demo-cloud';

export class DemoService {
  constructor(
    private readonly store: Store,
    private readonly runner: ReviewRunner,
  ) {}

  async tenant(): Promise<Tenant> {
    return this.store.upsertTenant({
      cloudId: DEMO_CLOUD_ID,
      siteUrl: 'https://quorum-demo.atlassian.net',
      relayUrl: 'https://demo.invalid/relay',
      secretB64: Buffer.from('quorum-demo-secret').toString('base64'),
    });
  }

  async load(): Promise<{ tenantId: string; repo: string; prNumber: number; files: number; prUrl: string }> {
    const tenant = await this.tenant();
    return {
      tenantId: tenant.id,
      repo: DEMO_PR.repoFullName,
      prNumber: DEMO_PR.number,
      files: DEMO_DIFF.files.length,
      prUrl: DEMO_PR.htmlUrl,
    };
  }

  async run(): Promise<RunRecord> {
    const tenant = await this.tenant();
    return this.runner.requestRun({
      tenant,
      repo: DEMO_PR.repoFullName,
      prNumber: DEMO_PR.number,
      trigger: 'demo',
      reason: 'judge demo run',
      headSha: DEMO_PR.headSha,
    });
  }

  async status(): Promise<{ runs: RunRecord[]; latest: RunRecord | null }> {
    const tenant = await this.tenant();
    const runs = await this.store.listRuns({ tenantId: tenant.id, limit: 10 });
    return { runs, latest: runs[0] ?? null };
  }
}
