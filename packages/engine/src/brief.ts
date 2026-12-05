import type { Brief, ContextBundle, Finding, ImpactReport, RepoPrimer, RiskBreakdown } from '@quorum/shared';
import type { ParsedDiff, PrMeta } from './types';

export interface BriefInput {
  pr: PrMeta;
  diff: ParsedDiff;
  risk: RiskBreakdown;
  impact: ImpactReport | null;
  context: ContextBundle | null;
  primer: RepoPrimer | null;
  priorFindings: Finding[];
  personaLabel: string;
  level: number;
}

export function buildBrief(input: BriefInput): Brief {
  const { pr, diff, risk, impact, context, priorFindings, personaLabel, level } = input;
  const topFiles = diff.files
    .slice()
    .sort((a, b) => b.additions + b.deletions - (a.additions + a.deletions))
    .slice(0, 5);

  const intent = context?.workItems.map((w) => `${w.key}: ${w.summary}`).join('; ');
  const decisions = context?.decisions.slice(0, 2).join(' ');

  const focusAreas: Brief['focusAreas'] = priorFindings.slice(0, 5).map((f) => ({
    path: f.path,
    line: f.lineStart,
    question: `${f.title} — ${f.body.slice(0, 160)}`,
  }));
  if (focusAreas.length === 0) {
    for (const file of topFiles.slice(0, 3)) {
      focusAreas.push({
        path: file.path,
        question: `Does the change in this file preserve the existing behavior and contracts?`,
      });
    }
  }

  const bySeverity = priorFindings.reduce<Record<string, number>>((acc, f) => {
    acc[f.severity] = (acc[f.severity] ?? 0) + 1;
    return acc;
  }, {});

  const openFindingIds = priorFindings.map((f) => f.id);
  const estimated = Math.min(60, Math.max(5, 5 + priorFindings.length * 3 + Math.floor((impact?.impactedSymbolCount ?? 0) / 10)));

  return {
    headline: `${pr.title} — ${risk.band} risk, ${priorFindings.length} open finding(s) for ${personaLabel}`.slice(0, 100),
    whatChanged: topFiles.map((f) => `${f.path} (+${f.additions}/-${f.deletions})`),
    whyItMatters:
      (intent ? `Linked work: ${intent}. ` : '') +
      (decisions ? `Recorded decisions: ${decisions} ` : '') +
      `Risk is ${risk.band} (${risk.score}/100), driven by ${risk.topFactors.join(', ')}.`,
    risk: { band: risk.band, topFactors: risk.topFactors },
    focusAreas,
    priorLevelsSummary:
      priorFindings.length === 0
        ? 'Earlier levels were clear within their scope.'
        : `Levels before L${level} raised ${priorFindings.length} finding(s): ${Object.entries(bySeverity)
            .map(([sev, count]) => `${count} ${sev}`)
            .join(', ')}.`,
    openFindingIds,
    blastRadius: {
      symbols: impact?.impactedSymbolCount ?? 0,
      files: impact?.impactedFiles.length ?? 0,
      notable: impact?.notable.slice(0, 5) ?? [],
    },
    suggestedQuestions: [
      ...(context?.workItems[0]?.acceptanceCriteria ? [`Does the change meet: ${context.workItems[0].acceptanceCriteria.slice(0, 120)}?`] : []),
      'Are the callers of the changed symbols updated and tested?',
      'Is the error handling correct for the new failure modes?',
      'Does this change need a migration or rollout note?',
    ].slice(0, 4),
    estimatedReviewMinutes: estimated,
  };
}
