import { createHash, randomUUID } from 'node:crypto';
import type { Finding, FindingDraft, ReviewPolicy, Severity } from '@quorum/shared';
import { enclosingSymbol, isInsideHunk } from './diff';
import type { ParsedDiff, ReviewComment } from './types';

export const SEVERITY_RANK: Record<Severity, number> = { blocker: 4, major: 3, minor: 2, nit: 1 };

export function normalizeTitle(title: string): string {
  return title
    .toLowerCase()
    .replace(/`[^`]*`/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function fingerprintFor(draft: FindingDraft, diff: ParsedDiff): string {
  const symbol = enclosingSymbol(diff, draft.path, draft.lineStart);
  const anchor = symbol ?? `${draft.path}:${draft.lineStart}`;
  const raw = `${draft.path}|${anchor}|${draft.category}|${normalizeTitle(draft.title)}`;
  return createHash('sha1').update(raw).digest('hex');
}

export function materializeFindings(
  drafts: FindingDraft[],
  meta: { level: number; personaLabel: string; origin: Finding['origin']; diff: ParsedDiff },
): Finding[] {
  return drafts.map((draft) => ({
    ...draft,
    id: randomUUID(),
    fingerprint: fingerprintFor(draft, meta.diff),
    level: meta.level,
    personaLabel: meta.personaLabel,
    origin: meta.origin,
    status: 'open' as const,
    createdAt: new Date().toISOString(),
  }));
}

export interface GroundingOptions {
  diff: ParsedDiff;
  factIds: Set<string>;
  checkEvidence?: boolean;
}

export function groundFindings(drafts: FindingDraft[], opts: GroundingOptions): { kept: FindingDraft[]; dropped: Array<{ draft: FindingDraft; reason: string }> } {
  const kept: FindingDraft[] = [];
  const dropped: Array<{ draft: FindingDraft; reason: string }> = [];
  for (const draft of drafts) {
    if (!isInsideHunk(opts.diff, draft.path, draft.lineStart, draft.lineEnd, 'RIGHT') && !isInsideHunk(opts.diff, draft.path, draft.lineStart, draft.lineEnd, 'LEFT')) {
      dropped.push({ draft, reason: 'range outside diff hunks' });
      continue;
    }
    if (!draft.evidence || draft.evidence.length === 0) {
      dropped.push({ draft, reason: 'no evidence' });
      continue;
    }
    if (opts.checkEvidence !== false) {
      const unknown = draft.evidence.filter((e) => !opts.factIds.has(e.ref) && !e.ref.startsWith('H:') && !e.ref.startsWith('C:') && !e.ref.startsWith('http'));
      if (unknown.length > 0) {
        dropped.push({ draft, reason: `unknown evidence refs: ${unknown.map((u) => u.ref).join(',')}` });
        continue;
      }
    }
    if (SEVERITY_RANK[draft.severity] >= SEVERITY_RANK.major) {
      const strong = draft.evidence.some((e) => ['diff', 'codegraph', 'jira', 'confluence', 'twg'].includes(e.kind));
      if (!strong) {
        dropped.push({ draft, reason: 'major+ finding lacks diff/codegraph/jira/confluence/twg evidence' });
        continue;
      }
    }
    if (draft.suggestion && draft.suggestion.split('\n').length > 25) {
      dropped.push({ draft, reason: 'suggestion longer than 25 lines' });
      continue;
    }
    kept.push(draft);
  }
  return { kept, dropped };
}

export type Verdict = 'supported' | 'unclear' | 'unsupported';

export function applyVerdict(finding: Finding, verdict: Verdict): Finding | null {
  if (verdict === 'unsupported') return null;
  if (verdict === 'unclear') {
    const order: Severity[] = ['nit', 'minor', 'major', 'blocker'];
    const idx = Math.max(0, order.indexOf(finding.severity) - 1);
    return { ...finding, severity: order[idx]!, confidence: finding.confidence * 0.7 };
  }
  return { ...finding, origin: 'llm_verified' };
}

export function tokenize(text: string): Set<string> {
  return new Set(
    text
      .toLowerCase()
      .replace(/`[^`]*`/g, ' ')
      .split(/[^a-z0-9_]+/)
      .filter((t) => t.length > 2),
  );
}

export function jaccard(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 && b.size === 0) return 1;
  let intersection = 0;
  for (const token of a) if (b.has(token)) intersection += 1;
  const union = a.size + b.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

export function dropHumanDuplicates(
  findings: Finding[],
  comments: ReviewComment[],
): Finding[] {
  return findings.filter((finding) => {
    for (const comment of comments) {
      if (comment.path !== finding.path) continue;
      if (comment.line !== undefined && Math.abs(comment.line - finding.lineStart) > 3) continue;
      if (jaccard(tokenize(finding.title + ' ' + finding.body), tokenize(comment.body)) >= 0.5) return false;
    }
    return true;
  });
}

export function dedupeAcrossLevels(findings: Finding[]): Finding[] {
  const byFingerprint = new Map<string, Finding>();
  for (const finding of findings) {
    const existing = byFingerprint.get(finding.fingerprint);
    if (!existing || finding.level < existing.level) byFingerprint.set(finding.fingerprint, finding);
  }
  return Array.from(byFingerprint.values());
}

export function filterDismissed(findings: Finding[], dismissedFingerprints: Set<string>): Finding[] {
  return findings.filter((f) => !dismissedFingerprints.has(f.fingerprint));
}

export interface BudgetResult {
  kept: Finding[];
  overflow: number;
  nitsKept: number;
}

export function applyBudget(findings: Finding[], policy: ReviewPolicy): BudgetResult {
  const sorted = findings
    .slice()
    .sort(
      (a, b) =>
        SEVERITY_RANK[b.severity] - SEVERITY_RANK[a.severity] ||
        b.confidence - a.confidence ||
        a.level - b.level,
    );
  const budget = policy.budgets.commentBudget;
  const nonNits = sorted.filter((f) => f.severity !== 'nit');
  const nits = sorted.filter((f) => f.severity === 'nit');
  const nitsAllowed = nonNits.length < budget / 2 ? policy.budgets.nitBudget : 0;
  const kept = [...nonNits.slice(0, budget), ...nits.slice(0, Math.min(nitsAllowed, budget))].sort(
    (a, b) => SEVERITY_RANK[b.severity] - SEVERITY_RANK[a.severity] || a.level - b.level,
  );
  return { kept, overflow: findings.length - kept.length, nitsKept: kept.filter((f) => f.severity === 'nit').length };
}

export function meanConfidence(findings: Finding[]): number {
  if (findings.length === 0) return 1;
  return findings.reduce((sum, f) => sum + f.confidence, 0) / findings.length;
}
