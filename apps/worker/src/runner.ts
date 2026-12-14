import type { LLMPort, ParsedDiff, PrMeta, ReviewInput, StageLog } from '@quorum/engine';
import { DEFAULT_POLICY, parseDiff, runReview } from '@quorum/engine';
import type { ReviewPolicy, ReviewResult, TenantSettings } from '@quorum/shared';
import { parseTenantSettings, ReviewPolicySchema } from '@quorum/shared';
import type { FindingInput, Json, Store, Verdict, ReviewSession, Run } from '@quorum/db';

export interface RunReviewJob {
  tenantId: string;
  runId: string;
  sessionId: string;
}

export interface PublishHook {
  (run: Run, session: ReviewSession, result: ReviewResult, verdict: Verdict): Promise<{ degraded: string[] }>;
}

export interface RunnerDeps {
  store: Store;
  llm?: LLMPort | null;
  now?: () => Date;
  publish?: PublishHook;
}

export function toFindingInputs(result: ReviewResult): FindingInput[] {
  return result.findings.map((finding) => ({
    level: Math.min(4, Math.max(1, finding.level)),
    category: finding.category,
    severity: finding.severity,
    confidence: finding.confidence,
    origin: finding.origin,
    path: finding.path,
    lineStart: Math.max(1, finding.lineStart),
    lineEnd: Math.max(Math.max(1, finding.lineStart), finding.lineEnd),
    side: finding.side,
    title: finding.title.slice(0, 90),
    body: finding.body.slice(0, 700),
    suggestion: finding.suggestion ?? null,
    fingerprint: finding.fingerprint,
    status: finding.status,
    tasteRuleId: finding.tasteRuleId ?? null,
    evidence: finding.evidence.map((evidence) => ({ kind: evidence.kind, ref: evidence.ref, detail: evidence.detail ?? null })),
  }));
}

export function verdictFor(result: ReviewResult): Verdict {
  if (result.status === 'error') return 'error';
  if (result.status === 'awaiting_human') return 'needs_human';
  if (result.status === 'failed' || result.checkConclusion === 'failure') return 'block';
  return result.findings.length > 0 ? 'warn' : 'pass';
}

export function synthesizePr(session: ReviewSession, diff: ParsedDiff): PrMeta {
  const additions = diff.files.reduce((sum, file) => sum + file.additions, 0);
  const deletions = diff.files.reduce((sum, file) => sum + file.deletions, 0);
  return {
    id: 0,
    number: 0,
    title: `${session.repoFullName} ${session.baseSha.slice(0, 7)}..${session.headSha.slice(0, 7)}`,
    body: '',
    authorLogin: session.actorId ?? 'unknown',
    state: 'open',
    baseRef: session.baseSha,
    headRef: session.headSha,
    baseSha: session.baseSha,
    headSha: session.headSha,
    additions,
    deletions,
    changedFiles: diff.files.length,
    htmlUrl: '',
    repoFullName: session.repoFullName,
    draft: false,
    labels: [],
    createdAt: session.createdAt,
    updatedAt: session.updatedAt,
  };
}

export function policyFromBody(body: unknown): ReviewPolicy {
  const parsed = ReviewPolicySchema.safeParse(body);
  return parsed.success ? parsed.data : DEFAULT_POLICY;
}

export function settingsFromBody(body: unknown): TenantSettings {
  return parseTenantSettings(body ?? {});
}

export async function executeReview(deps: RunnerDeps, job: RunReviewJob): Promise<ReviewResult> {
  const { store } = deps;
  const run = await store.getRun(job.tenantId, job.runId);
  if (!run) throw new Error(`run ${job.runId} not found`);
  const session = run.sessionId ? await store.getReviewSession(job.tenantId, run.sessionId) : null;
  if (!session) throw new Error(`review session for run ${job.runId} not found`);

  if (run.status === 'canceled') {
    return {
      runId: run.id,
      status: 'error',
      risk: { score: 0, band: 'low', components: { blast: 0, sensitivity: 0, size: 0, complexity: 0, testGap: 0, novelty: 0 }, topFactors: [] },
      chain: [],
      findings: [],
      checkConclusion: 'neutral',
      degraded: ['canceled'],
      contextDegraded: false,
      costUsd: 0,
      tokensIn: 0,
      tokensOut: 0,
      impact: null,
      summary: 'Review was canceled before execution.',
    };
  }

  await store.updateRun(job.tenantId, run.id, { status: 'running' });
  await store.updateReviewSessionStatus(job.tenantId, session.id, 'running');

  const stages: StageLog[] = [];
  const log = (stage: StageLog) => {
    stages.push(stage);
    void store.insertStage({
      tenantId: job.tenantId,
      runId: run.id,
      stage: stage.stage,
      status: 'ok',
      ms: stage.ms,
      tokensIn: stage.tokensIn,
      tokensOut: stage.tokensOut,
      usd: stage.usd,
      degraded: stage.degraded ?? [],
    }).catch(() => undefined);
  };

  const diff = parseDiff(session.diff);
  const policyRecord = await store.getActivePolicy(job.tenantId, session.repoId);
  const activePolicy = policyFromBody(policyRecord?.body);

  const tenantSettings = settingsFromBody(await store.getTenantSettings(job.tenantId));
  const input: ReviewInput = {
    runId: run.id,
    tenantId: job.tenantId,
    pr: synthesizePr(session, diff),
    diff,
    codeowners: null,
    repoPolicy: null,
    orgPolicy: activePolicy,
    org: { nodes: [], identities: [], profiles: [] },
    impact: null,
    primer: null,
    context: null,
    contextDegraded: true,
    settings: tenantSettings,
    llmEnabled: Boolean(deps.llm) && tenantSettings.llm.enabled,
    now: deps.now?.(),
  };

  try {
    const cancellation = new AbortController();
    let polling = false;
    const cancelPoll = setInterval(() => {
      if (polling) return;
      polling = true;
      void store.getRun(job.tenantId, run.id)
        .then((latest) => {
          if (latest?.status === 'canceled') cancellation.abort(new Error('review canceled'));
        })
        .catch(() => undefined)
        .finally(() => { polling = false; });
    }, 500);
    cancelPoll.unref?.();
    let result: ReviewResult;
    try {
      result = await runReview(input, { llm: deps.llm ?? null, log, signal: cancellation.signal });
    } finally {
      clearInterval(cancelPoll);
    }

    const latest = await store.getRun(job.tenantId, run.id);
    if (latest?.status === 'canceled') {
      await store.updateReviewSessionStatus(job.tenantId, session.id, 'canceled');
      await store.appendAudit({
        tenantId: job.tenantId,
        actorType: 'system',
        action: 'review.canceled',
        resourceType: 'review_run',
        resourceId: run.id,
        after: { stage: 'post_engine' },
      });
      return {
        ...result,
        status: 'error',
        checkConclusion: 'neutral',
        degraded: [...new Set([...result.degraded, 'canceled'])],
        summary: 'Review was canceled during execution.',
      };
    }

    const verdict = verdictFor(result);
    await store.insertFindings(job.tenantId, run.id, toFindingInputs(result));
    await store.updateRun(job.tenantId, run.id, {
      status: result.status === 'error' ? 'failed' : 'succeeded',
      verdict,
      riskScore: result.risk.score,
      costUsd: result.costUsd,
      tokensIn: result.tokensIn,
      tokensOut: result.tokensOut,
      degraded: result.degraded,
      error: result.status === 'error' ? result.summary : null,
      result: result as unknown as Json,
      finishedAt: new Date(),
    });
    await store.updateReviewSessionStatus(job.tenantId, session.id, 'completed');
    await store.recordUsage({
      tenantId: job.tenantId,
      runId: run.id,
      kind: 'review',
      quantity: result.risk.score,
      unit: 'risk_score',
      metadata: { costUsd: result.costUsd, tokensIn: result.tokensIn, tokensOut: result.tokensOut, degraded: result.degraded },
    });
    await store.appendAudit({
      tenantId: job.tenantId,
      actorType: 'system',
      action: 'review.completed',
      resourceType: 'review_run',
      resourceId: run.id,
      after: { verdict, risk: result.risk.score, findings: result.findings.length },
    });

    if (deps.publish) {
      let degraded: string[] = [];
      try {
        const outcome = await deps.publish(run, session, result, verdict);
        degraded = outcome.degraded;
      } catch (error) {
        degraded = ['github_publish'];
        console.warn('[worker] publish hook failed', error instanceof Error ? error.message : error);
      }
      if (degraded.length > 0) {
        result.degraded = [...new Set([...result.degraded, ...degraded])];
        await store
          .updateRun(job.tenantId, run.id, { degraded: result.degraded, result: result as unknown as Json })
          .catch(() => undefined);
      }
    }

    return result;
  } catch (error) {
    const message = error instanceof Error ? error.message : 'review failed';
    await store.updateRun(job.tenantId, run.id, { status: 'failed', verdict: 'error', error: message, finishedAt: new Date() });
    await store.updateReviewSessionStatus(job.tenantId, session.id, 'failed');
    await store.appendAudit({
      tenantId: job.tenantId,
      actorType: 'system',
      action: 'review.failed',
      resourceType: 'review_run',
      resourceId: run.id,
      after: { error: message },
    });
    throw error;
  }
}
