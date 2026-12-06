import type { ReviewArtifact } from '@quorum/a2a';
import type { Run } from '@quorum/db';
import { REVIEW_SCHEMA } from '@quorum/a2a';
import { ReviewResultSchema, type ReviewResult } from '@quorum/shared';

export function parseResult(run: Run): ReviewResult | null {
  const parsed = ReviewResultSchema.safeParse(run.result);
  return parsed.success ? parsed.data : null;
}

export function verdictFromResult(result: ReviewResult): ReviewArtifact['verdict'] {
  if (result.status === 'error') return 'error';
  if (result.status === 'awaiting_human') return 'needs_human';
  if (result.checkConclusion === 'failure') return 'block';
  if (result.findings.some((finding) => finding.severity === 'blocker' || finding.severity === 'major')) return 'warn';
  return 'pass';
}

export function buildArtifact(run: Run, result: ReviewResult, traceUrl: string | null = null): ReviewArtifact {
  const latencyMs = run.finishedAt
    ? Math.max(0, new Date(run.finishedAt).getTime() - new Date(run.createdAt).getTime())
    : 0;
  const findings = result.findings.map((finding, index) => ({
    id: `${run.id}:${index + 1}`,
    fingerprint: finding.fingerprint,
    level: finding.level,
    category: finding.category,
    severity: finding.severity,
    confidence: finding.confidence,
    title: finding.title.slice(0, 90),
    body: finding.body.slice(0, 700),
    path: finding.path,
    lineStart: Math.max(0, finding.lineStart),
    lineEnd: Math.max(0, finding.lineEnd),
    ...(finding.suggestion ? { suggestion: finding.suggestion.slice(0, 500) } : {}),
    evidence: finding.evidence.length > 0
      ? finding.evidence.slice(0, 10).map((evidence) => ({
          kind: normalizeEvidenceKind(evidence.kind),
          ref: evidence.ref.slice(0, 200),
          ...(evidence.detail ? { detail: evidence.detail.slice(0, 500) } : {}),
        }))
      : [{ kind: 'diff' as const, ref: `${finding.path}:${finding.lineStart}` }],
    status: finding.status ?? 'open',
  }));

  const nextActions: ReviewArtifact['nextActions'] = [];
  for (const finding of findings) {
    if (finding.severity === 'blocker' || finding.severity === 'major') {
      nextActions.push({
        kind: 'fix',
        findingId: finding.id,
        instruction: `Address ${finding.severity}: ${finding.title}`.slice(0, 500),
      });
    }
  }
  if (result.status === 'awaiting_human') {
    nextActions.push({ kind: 'ask_human', instruction: 'A person must decide how to proceed before this review can pass.' });
  }
  if (result.degraded.length > 0) {
    nextActions.push({ kind: 'rerun', instruction: `Review ran degraded (${result.degraded.join(', ')}); rerun once dependencies recover.` });
  }

  return {
    schema: REVIEW_SCHEMA,
    reviewId: run.id,
    sessionId: run.sessionId,
    revision: run.revision,
    verdict: verdictFromResult(result),
    summary: result.summary.slice(0, 2000),
    risk: {
      score: clamp(result.risk.score, 0, 100),
      band: result.risk.band,
      topFactors: result.risk.topFactors.slice(0, 5).map((factor) => factor.slice(0, 120)),
    },
    chain: result.chain.slice(0, 4).map((level) => ({
      level: clamp(level.level, 0, 4),
      label: level.persona,
      status: level.status,
      findings: level.findings.length,
      enteredBecause: level.summary?.slice(0, 200) ?? 'resolved by hierarchy',
    })),
    findings,
    nextActions,
    policyVersion: null,
    profileVersions: {},
    costUsd: Math.round(result.costUsd * 1_000_000) / 1_000_000,
    latencyMs,
    degraded: result.degraded,
    traceUrl,
  };
}

function normalizeEvidenceKind(kind: string): 'diff' | 'codegraph' | 'jira' | 'confluence' | 'policy' | 'test' | 'secret' | 'dependency' | 'migration' | 'exemplar' | 'taste' | 'deepwiki' {
  const allowed = ['diff', 'codegraph', 'jira', 'confluence', 'policy', 'test', 'secret', 'dependency', 'migration', 'exemplar', 'taste', 'deepwiki'] as const;
  return (allowed as readonly string[]).includes(kind) ? (kind as (typeof allowed)[number]) : 'diff';
}

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}
