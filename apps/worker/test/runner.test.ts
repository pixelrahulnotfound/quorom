import { describe, expect, it } from 'vitest';
import type { ReviewSession, Run, Store } from '@quorum/db';
import type { LLMPort } from '@quorum/engine';
import { DEFAULT_POLICY, parseDiff, runReview } from '@quorum/engine';
import { parseTenantSettings } from '@quorum/shared';
import { executeReview, synthesizePr, toFindingInputs, verdictFor } from '../src/runner.js';

const diff = `diff --git a/src/config.ts b/src/config.ts
--- a/src/config.ts
+++ b/src/config.ts
@@ -1,3 +1,4 @@
 export const config = {
+  apiKey: "AKIA0000000000000000",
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
  prNumber: 7,
  prUrl: 'https://github.com/acme/app/pull/7',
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
  prNumber: 7,
  prUrl: 'https://github.com/acme/app/pull/7',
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
      getTenantSettings: async () => null,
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

  it('aborts an in-flight model request when the run is canceled', async () => {
    let reads = 0;
    const controllerSignals: AbortSignal[] = [];
    let canceled = false;
    const fakeStore = {
      getRun: async () => {
        reads += 1;
        if (reads === 2) canceled = true;
        return { ...run, status: canceled ? 'canceled' : reads === 1 ? 'queued' : 'running' };
      },
      getReviewSession: async () => ({ ...session }),
      getActivePolicy: async () => null,
      getTenantSettings: async () => null,
      updateRun: async () => ({ ...run }),
      updateReviewSessionStatus: async () => undefined,
      insertFindings: async () => [],
      insertStage: async () => undefined,
      appendAudit: async () => undefined,
    } as unknown as Store;
    const llm: LLMPort = {
      generateJson: async (request) => {
        if (request.signal) controllerSignals.push(request.signal);
        await new Promise<void>((_resolve, reject) => {
          request.signal?.addEventListener('abort', () => reject(request.signal?.reason), { once: true });
        });
        throw new Error('expected cancellation');
      },
    };

    const result = await executeReview({ store: fakeStore, llm }, { tenantId: 't1', runId: 'r1', sessionId: 's1' });
    expect(controllerSignals[0]?.aborted).toBe(true);
    expect(result.degraded).toContain('canceled');
  });
});
