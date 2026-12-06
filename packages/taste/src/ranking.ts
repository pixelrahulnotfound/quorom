import type { Category, Severity, TasteExemplar, TasteRule } from './schema.js';

export interface ReviewContext {
  language?: string;
  paths: string[];
  changeTypes: string[];
}

const STATUS_WEIGHT: Record<TasteRule['status'], number> = {
  active: 1,
  candidate: 0.5,
  suspended: 0,
  disabled: 0,
};

function globMatches(glob: string, path: string): boolean {
  const escaped = glob
    .replace(/[.+^${}()|[\]\\]/g, '\\$&')
    .replace(/\*\*/g, '\u0000')
    .replace(/\*/g, '[^/]*')
    .replace(/\u0000/g, '.*')
    .replace(/\?/g, '.');
  return new RegExp(`^${escaped}$`).test(path);
}

export function applicability(rule: TasteRule, context: ReviewContext): number {
  if (rule.status === 'disabled' || rule.status === 'suspended') return 0;
  let score = STATUS_WEIGHT[rule.status];
  if (rule.appliesTo?.languages?.length) {
    score *= context.language && rule.appliesTo.languages.includes(context.language) ? 1 : 0.15;
  }
  if (rule.appliesTo?.pathGlobs?.length) {
    const hit = context.paths.some((path) => rule.appliesTo!.pathGlobs!.some((glob) => globMatches(glob, path)));
    score *= hit ? 1 : 0.2;
  }
  if (rule.appliesTo?.changeTypes?.length) {
    const hit = context.changeTypes.some((type) => rule.appliesTo!.changeTypes!.includes(type));
    score *= hit ? 1 : 0.4;
  }
  return score;
}

export function rankRules(rules: TasteRule[], context: ReviewContext, limit = 12): TasteRule[] {
  return rules
    .map((rule) => ({ rule, score: rule.confidence * applicability(rule, context) }))
    .filter((entry) => entry.score > 0 && entry.rule.status !== 'disabled')
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((entry) => entry.rule);
}

export function pickExemplars(exemplars: TasteExemplar[], context: ReviewContext, limit = 5): TasteExemplar[] {
  const categories = new Set<Category>();
  const chosen: TasteExemplar[] = [];
  for (const exemplar of exemplars) {
    if (categories.has(exemplar.category) && chosen.length >= Math.ceil(limit / 2)) continue;
    categories.add(exemplar.category);
    chosen.push(exemplar);
    if (chosen.length >= limit) break;
  }
  return chosen;
}

const SEVERITY_ORDER: Severity[] = ['nit', 'minor', 'major', 'blocker'];

export function boundedSeverity(
  baseline: Severity,
  taste: Severity | undefined,
  hasCodeEvidence: boolean,
): Severity {
  if (!taste) return baseline;
  if (!SEVERITY_ORDER.includes(taste)) return baseline;
  if (taste === 'blocker' && !hasCodeEvidence) return baseline === 'blocker' ? 'blocker' : maxSeverity(baseline, 'major');
  const baseIndex = SEVERITY_ORDER.indexOf(baseline);
  const tasteIndex = SEVERITY_ORDER.indexOf(taste);
  const bounded = Math.max(0, Math.min(baseIndex + 1, tasteIndex));
  return SEVERITY_ORDER[Math.max(0, Math.min(SEVERITY_ORDER.length - 1, bounded))]!;
}

function maxSeverity(a: Severity, b: Severity): Severity {
  return SEVERITY_ORDER.indexOf(a) >= SEVERITY_ORDER.indexOf(b) ? a : b;
}

export interface PromptBudget {
  maxChars?: number;
  maxRules?: number;
  maxExemplars?: number;
}

export function assembleTastePrompt(input: {
  profile: {
    subject: { label: string };
    displayMode: 'role' | 'attributed';
    style: { verbosity: string; tone: string; asksQuestions: number; suggestsPatches: number };
    suppressions: Array<{ statement: string; reason: string }>;
  };
  rules: TasteRule[];
  exemplars: TasteExemplar[];
  context: ReviewContext;
  budget?: PromptBudget;
}): string {
  const maxChars = input.budget?.maxChars ?? 12_000;
  const rules = rankRules(input.rules, input.context, input.budget?.maxRules ?? 12);
  const exemplars = pickExemplars(input.exemplars, input.context, input.budget?.maxExemplars ?? 5);
  const label = input.profile.displayMode === 'attributed' ? input.profile.subject.label : 'the review role';
  const lines: string[] = [
    `TASTE PROFILE: ${label}`,
    `Style: ${input.profile.style.verbosity}, ${input.profile.style.tone}. Ask questions ${Math.round(input.profile.style.asksQuestions * 100)}% of the time; suggest patches ${Math.round(input.profile.style.suggestsPatches * 100)}%.`,
    '',
    'RULES (highest applicability first):',
    ...rules.map((rule, index) => `${index + 1}. [${rule.category}/${rule.defaultSeverity}] ${rule.statement} (confidence ${rule.confidence})`),
    '',
    'SUPPRESSIONS (never flag unless deterministic evidence overrides):',
    ...input.profile.suppressions.map((suppression) => `- ${suppression.statement} — ${suppression.reason}`),
    '',
    'EXEMPLARS:',
    ...exemplars.map((exemplar, index) => `${index + 1}. (${exemplar.category}) ${exemplar.body}`),
  ];
  let text = lines.join('\n');
  if (text.length > maxChars) text = `${text.slice(0, maxChars - 20)}\n[truncated]`;
  return text;
}
