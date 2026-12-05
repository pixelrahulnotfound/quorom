import type { ImpactReport, RiskBreakdown } from '@quorum/shared';
import { countAddedBranches, diffLoc, isTrivialChange } from './diff';
import { isTestPath, matchesAnyGlob } from './glob';
import type { ParsedDiff } from './types';

export const DEFAULT_SENSITIVE_PATHS: Array<{ glob: string; weight: number; forceLevel?: 1 | 2 | 3 | 4 }> = [
  { glob: '**/auth/**', weight: 100, forceLevel: 4 },
  { glob: '**/security/**', weight: 100, forceLevel: 4 },
  { glob: '**/crypto/**', weight: 100, forceLevel: 4 },
  { glob: '**/payments/**', weight: 100, forceLevel: 4 },
  { glob: '**/billing/**', weight: 100, forceLevel: 4 },
  { glob: '**/migrations/**', weight: 90 },
  { glob: '**/db/**', weight: 90 },
  { glob: '.github/workflows/**', weight: 80 },
  { glob: '**/infra/**', weight: 80 },
  { glob: '**/terraform/**', weight: 80 },
  { glob: 'Dockerfile*', weight: 80 },
  { glob: '**/config/**', weight: 50 },
];

export function bandFor(score: number): RiskBreakdown['band'] {
  if (score < 30) return 'low';
  if (score < 60) return 'medium';
  if (score < 80) return 'high';
  return 'critical';
}

function clamp(value: number, min = 0, max = 100): number {
  return Math.min(max, Math.max(min, value));
}

export interface RiskInput {
  diff: ParsedDiff;
  ignorePaths: string[];
  sensitivePaths: Array<{ glob: string; weight: number }>;
  impact: ImpactReport | null;
  novelty?: number;
  isFirstTimeAuthor?: boolean;
}

export function computeRisk(input: RiskInput): RiskBreakdown {
  const loc = diffLoc(input.diff, input.ignorePaths);
  const trivial = isTrivialChange(input.diff, input.ignorePaths);

  let blast = 50;
  if (input.impact) {
    blast = (100 * Math.log10(1 + input.impact.impactedSymbolCount)) / Math.log10(1 + 500);
    if (input.impact.crossModuleEdges >= 3) blast += 10;
    if (input.impact.publicApiChanged) blast += 15;
  }
  blast = clamp(blast);

  let sensitivity = 0;
  for (const file of loc.files) {
    if (isTestPath(file.path) || /\.(md|mdx|txt|rst)$/i.test(file.path)) continue;
    for (const pattern of input.sensitivePaths) {
      if (matchesAnyGlob(file.path, [pattern.glob])) sensitivity = Math.max(sensitivity, pattern.weight);
    }
  }
  sensitivity = clamp(sensitivity);

  const size = (100 * Math.log10(1 + loc.loc)) / Math.log10(1 + 1500);

  const branches = countAddedBranches(input.diff);
  const complexity = clamp(100 * Math.min(1, branches / 40));

  const testGap = loc.prodLoc === 0 ? 0 : clamp(100 * (1 - Math.min(1, loc.testLoc / loc.prodLoc / 0.5)));

  const novelty = clamp(input.novelty ?? (input.isFirstTimeAuthor ? 100 : 30));

  let score =
    0.3 * blast + 0.2 * sensitivity + 0.15 * size + 0.15 * complexity + 0.1 * testGap + 0.1 * novelty;

  if (trivial.trivial) score = Math.min(score, 10);
  score = Math.round(clamp(score));

  const contributions: Array<{ label: string; value: number }> = [
    { label: `Blast radius ${Math.round(blast)}`, value: 0.3 * blast },
    { label: `Sensitive paths ${Math.round(sensitivity)}`, value: 0.2 * sensitivity },
    { label: `Change size ${Math.round(size)}`, value: 0.15 * size },
    { label: `Complexity ${Math.round(complexity)}`, value: 0.15 * complexity },
    { label: `Test gap ${Math.round(testGap)}`, value: 0.1 * testGap },
    { label: `Author novelty ${Math.round(novelty)}`, value: 0.1 * novelty },
  ];
  const topFactors = trivial.trivial
    ? ['Trivial change (docs/formatting/lockfile)']
    : contributions
        .slice()
        .sort((a, b) => b.value - a.value)
        .slice(0, 3)
        .map((c) => c.label);

  return {
    score,
    band: bandFor(score),
    components: { blast, sensitivity, size, complexity, testGap, novelty },
    topFactors,
  };
}
