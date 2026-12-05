import type { PrecheckResult } from '@quorum/shared';
import { runReview, type PipelineDeps } from './pipeline';
import type { ReviewInput } from './types';
import type { ReviewResult } from '@quorum/shared';

export interface PrecheckOptions {
  levels?: number[];
  maxObjectionsPerLevel?: number;
}

export async function runPrecheck(
  input: ReviewInput,
  deps: PipelineDeps,
  options: PrecheckOptions = {},
): Promise<{ result: PrecheckResult; review: ReviewResult }> {
  const review = await runReview(input, deps);
  const levels = options.levels ?? [1, 2];
  const maxPerLevel = options.maxObjectionsPerLevel ?? 8;
  const perLevel = review.chain
    .filter((level) => levels.includes(level.level))
    .map((level) => ({
      level: level.level,
      persona: level.persona,
      likelyObjections: review.findings
        .filter((finding) => finding.level === level.level)
        .slice(0, maxPerLevel)
        .map((finding) => ({
          title: finding.title,
          severity: finding.severity,
          path: finding.path,
          line: finding.lineStart,
          why: finding.body,
          ...(finding.suggestion ? { suggestion: finding.suggestion } : {}),
        })),
    }));

  const entered = review.chain.filter((level) => level.status !== 'skipped').map((level) => level.level);
  const highest = entered.length > 0 ? Math.max(...entered) : 1;
  const blastRadius = review.impact
    ? { symbols: review.impact.impactedSymbolCount, files: review.impact.impactedFiles.length }
    : { symbols: 0, files: input.diff.files.length };

  const result: PrecheckResult = {
    riskBand: review.risk.band,
    perLevel,
    blastRadius,
    wouldEscalateTo: `L${highest}` as PrecheckResult['wouldEscalateTo'],
    summary:
      review.findings.length === 0
        ? 'No likely objections were found in the requested levels.'
        : `${review.findings.length} likely objection(s); ${review.findings.filter((f) => f.severity === 'blocker').length} blocker(s).`,
  };
  return { result, review };
}
