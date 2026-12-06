import { describe, expect, it } from 'vitest';
import type { ReviewSession, Run, Store } from '@quorum/db';
import { DEFAULT_POLICY, parseDiff, runReview } from '@quorum/engine';
import { parseTenantSettings } from '@quorum/shared';
import { executeReview, synthesizePr, toFindingInputs, verdictFor } from '../src/runner.js';

const diff = `diff --git a/src/config.ts b/src/config.ts
--- a/src/config.ts
+++ b/src/config.ts
@@ -1,3 +1,4 @@
 export const config = {
+  apiKey: "sk_live_1234567890abcdef",
   retries: 3,
 };
`;

const session: ReviewSession = {
  id: 's1',
  tenantId: 't1',
  repoId: null,
  repoFullName: 'acme/app',
  actorId: null,
  source: 'api',
  baseSha: 'base',
  headSha: 'head',
  diffHash: 'hash',
  diff,
  revision: 1,
  status: 'queued',
  policyVersionId: null,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

const run: Run = {
  id: 'r1',
  tenantId: 't1',
  sessionId: 's1',
  repoId: null,
  repo: 'acme/app',
  trigger: 'api',
  status: 'queued',
  headSha: 'head',
  revision: 1,
  verdict: null,
  riskScore: null,
  costUsd: 0,
  tokensIn: 0,
  tokensOut: 0,
  degraded: [],
  error: null,
  result: null,
  createdAt: '2026-01-01T00:00:00.000Z',
  startedAt: null,
  finishedAt: null,
  updatedAt: '2026-01-01T00:00:00.000Z',
};

describe('worker runner', () => {
  it('derives verdicts from engine results', async () => {
    const parsed = parseDiff(diff);
    const result = await runReview({
      runId: 'r1',
      tenantId: 't1',
      pr: synthesizePr(session, parsed),
      diff: parsed,
      codeowners: null,
      repoPolicy: null,
      orgPolicy: DEFAULT_POLICY,
      org: { nodes: [], identities: [], profiles: [] },
      impact: null,
      primer: null,
      context: null,
      contextDegraded: true,
      settings: parseTenantSettings({}),
      llmEnabled: false,
    }, { llm: null });
    expect(toFindingInputs(result).length).toBeGreaterThan(0);
    expect(['pass', 'warn', 'block', 'needs_human', 'error']).toContain(verdictFor(result));
  });

  it('executes a review and persists findings through the store port', async () => {
    const saved: unknown[] = [];
    const updates: unknown[] = [];
    const fakeStore = {
      getRun: async () => ({ ...run }),
      getReviewSession: async () => ({ ...session }),
      getActivePolicy: async () => null,
      updateRun: async (_tenant: string, _id: string, patch: unknown) => {
        updates.push(patch);
        return { ...run };
      },
      updateReviewSessionStatus: async () => undefined,
      insertFindings: async (_tenant: string, _runId: string, findings: unknown[]) => {
        saved.push(...findings);
        return [];
      },
      insertStage: async () => undefined,
      recordUsage: async () => undefined,
      appendAudit: async () => undefined,
    } as unknown as Store;

    const result = await executeReview({ store: fakeStore }, { tenantId: 't1', runId: 'r1', sessionId: 's1' });
    expect(result.runId).toBe('r1');
    expect(saved.length).toBeGreaterThan(0);
    expect(updates.some((patch) => (patch as { verdict?: string }).verdict === 'block')).toBe(true);
  });
});
