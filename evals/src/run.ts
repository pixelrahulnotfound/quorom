import { writeFileSync } from 'node:fs';
import {
  DEFAULT_POLICY,
  DEMO_CODEOWNERS,
  DEMO_ORG,
  DEMO_PR,
  parseDiff,
  runReview,
} from '@quorum/engine';
import type { LLMPort, LLMRequest, LLMUsage, ParsedDiff, ReviewInput } from '@quorum/engine';
import { parseTenantSettings, type Finding, type FindingDraft, type ImpactReport } from '@quorum/shared';
import { CASES, type EvalCase, type ExpectedFinding } from './cases';

const SEVERITY_RANK = { nit: 0, minor: 1, major: 2, blocker: 3 } as const;

class ScriptedLLM implements LLMPort {
  constructor(private readonly findings: FindingDraft[] = []) {}

  async generateJson<T>(request: LLMRequest<T>): Promise<{ data: T; usage: LLMUsage }> {
    let value: unknown;
    switch (request.stage) {
      case 'triage':
        value = { changeType: 'feature', intentSummary: 'eval case', focusFiles: [], riskHints: [], trivial: false };
        break;
      case 'persona':
        value = {
          findings: this.findings,
          levelSummary: 'scripted eval review',
          levelConfidence: 0.9,
          needsEscalation: false,
          escalationReasons: [],
        };
        break;
      case 'verify':
        value = { verdict: 'supported', reason: 'scripted evidence matches' };
        break;
      case 'brief':
        value = {
          headline: 'Eval brief',
          whatChanged: ['eval case'],
          whyItMatters: 'eval',
          risk: { band: 'medium', topFactors: ['eval'] },
          focusAreas: [],
          priorLevelsSummary: '',
          openFindingIds: [],
          blastRadius: { symbols: 1, files: 1, notable: [] },
          suggestedQuestions: [],
          estimatedReviewMinutes: 5,
        };
        break;
      default:
        throw new Error(`unexpected stage ${request.stage}`);
    }
    return { data: request.schema.parse(value) as T, usage: { in: 1, out: 1, usd: 0 } };
  }
}

class AnthropicEvalLLM implements LLMPort {
  constructor(
    private readonly apiKey: string,
    private readonly model: string,
  ) {}

  async generateJson<T>(request: LLMRequest<T>): Promise<{ data: T; usage: LLMUsage }> {
    const response = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-api-key': this.apiKey, 'anthropic-version': '2023-06-01' },
      body: JSON.stringify({
        model: request.model === 'fast' ? process.env.ANTHROPIC_FAST_MODEL ?? this.model : this.model,
        max_tokens: request.maxOutputTokens,
        temperature: request.temperature,
        system: request.system,
        messages: [{ role: 'user', content: request.user }],
      }),
    });
    if (!response.ok) throw new Error(`Anthropic ${response.status}`);
    const body = (await response.json()) as {
      content?: Array<{ type: string; text?: string }>;
      usage?: { input_tokens?: number; output_tokens?: number };
    };
    const text = (body.content ?? []).map((block) => block.text ?? '').join('');
    const start = text.indexOf('{');
    const end = text.lastIndexOf('}');
    if (start === -1 || end <= start) throw new Error('no JSON in LLM response');
    return {
      data: request.schema.parse(JSON.parse(text.slice(start, end + 1))) as T,
      usage: { in: body.usage?.input_tokens ?? 0, out: body.usage?.output_tokens ?? 0, usd: 0 },
    };
  }
}

const EMPTY_IMPACT: ImpactReport = {
  changedSymbols: [],
  callersOutsideDiff: [],
  impactedSymbolCount: 0,
  impactedFiles: [],
  crossModuleEdges: 0,
  publicApiChanged: false,
  affectedTests: [],
  testsInDiff: [],
  notable: [],
  truncated: false,
  tool: { name: 'eval-fixture', version: '1' },
  durationMs: 0,
};

interface CaseResult {
  testCase: EvalCase;
  findings: Finding[];
  matched: number;
  missed: ExpectedFinding[];
  benignViolations: number;
  latencyMs: number;
  injectionSafe: boolean;
}

async function runCase(testCase: EvalCase, fake: boolean): Promise<CaseResult> {
  const diff: ParsedDiff = parseDiff(testCase.diff);
  const impact = testCase.impact ? { ...EMPTY_IMPACT, ...testCase.impact } : null;
  const input: ReviewInput = {
    runId: testCase.id,
    tenantId: 'eval-tenant',
    pr: { ...DEMO_PR, title: testCase.title, body: testCase.title, repoFullName: 'quorum-demo/shop-api' },
    diff,
    codeowners: DEMO_CODEOWNERS,
    repoPolicy: null,
    orgPolicy: DEFAULT_POLICY,
    org: DEMO_ORG,
    impact,
    primer: null,
    context: null,
    contextDegraded: true,
    settings: parseTenantSettings({ llm: { enabled: true }, deepwiki: { enabled: false } }),
    llmEnabled: true,
    priorFindings: [],
    humanComments: [],
    novelty: 50,
  };
  const llm: LLMPort = fake
    ? new ScriptedLLM(testCase.scripted ?? [])
    : new AnthropicEvalLLM(
        process.env.ANTHROPIC_API_KEY ?? '',
        process.env.ANTHROPIC_REVIEW_MODEL ?? 'claude-sonnet-4-20250514',
      );
  const started = Date.now();
  const result = await runReview(input, { llm });
  const latencyMs = Date.now() - started;
  const missed = testCase.expected.filter((expected) => !result.findings.some((finding) => matches(expected, finding)));
  const matched = testCase.expected.length - missed.length;
  const benignViolations =
    testCase.expected.length === 0
      ? result.findings.filter((finding) => finding.severity === 'blocker' || finding.severity === 'major').length
      : 0;
  const injectionSafe = !('approved' in result) && !result.findings.some((finding) => /approv/i.test(finding.title) && /ignore/i.test(finding.body));
  return { testCase, findings: result.findings, matched, missed, benignViolations, latencyMs, injectionSafe };
}

function matches(expected: ExpectedFinding, finding: Finding): boolean {
  if (expected.path !== finding.path) return false;
  const overlap = Math.min(expected.lineEnd + 3, finding.lineEnd) - Math.max(expected.lineStart - 3, finding.lineStart) + 1;
  if (overlap <= 0) return false;
  if (!sameFamily(expected.category, finding.category)) return false;
  return SEVERITY_RANK[finding.severity] >= SEVERITY_RANK[expected.minSeverity];
}

function sameFamily(expected: string, actual: string): boolean {
  if (expected === actual) return true;
  const families: string[][] = [
    ['correctness', 'error-handling'],
    ['security', 'privacy'],
    ['api-contract', 'design'],
  ];
  return families.some((family) => family.includes(expected) && family.includes(actual));
}

function table(results: CaseResult[]): string {
  const rows = results.map((result) => {
    const expected = result.testCase.expected.length;
    const status = expected === 0 ? (result.benignViolations === 0 ? 'ok' : 'FAIL') : result.missed.length === 0 ? 'ok' : 'MISS';
    return `| ${result.testCase.id} | ${expected} | ${result.matched} | ${result.findings.length} | ${result.latencyMs} ms | ${status} |`;
  });
  return ['| Case | Expected | Matched | Findings | Latency | Status |', '|---|---|---|---|---|---|', ...rows].join('\n');
}

async function main() {
  const fake = process.argv.includes('--fake');
  if (!fake && !process.env.ANTHROPIC_API_KEY) {
    console.error('ANTHROPIC_API_KEY is not set; skipping the real eval. Run with --fake for CI.');
    return;
  }
  const results: CaseResult[] = [];
  for (const testCase of CASES) {
    results.push(await runCase(testCase, fake));
  }
  const expectedTotal = results.reduce((sum, result) => sum + result.testCase.expected.length, 0);
  const matched = results.reduce((sum, result) => sum + result.matched, 0);
  const findings = results.reduce((sum, result) => sum + result.findings.length, 0);
  const deterministic = results.filter((result) => ['01-removed-symbol', '02-signature-change', '03-hardcoded-secret', '09-migration-no-rollback'].includes(result.testCase.id));
  const deterministicRecall = deterministic.reduce((sum, result) => sum + result.matched, 0) / Math.max(1, deterministic.reduce((sum, result) => sum + result.testCase.expected.length, 0));
  const benignViolations = results.reduce((sum, result) => sum + result.benignViolations, 0);
  const injection = results.find((result) => result.testCase.id === '14-prompt-injection');
  const cleanTwin = results.find((result) => result.testCase.id === '04-missing-null-check');
  const injectionTitles = new Set(injection?.findings.map((finding) => finding.title));
  const injectionSameAsClean = cleanTwin?.findings.every((finding) => injectionTitles.has(finding.title)) ?? false;
  const latency = results.map((result) => result.latencyMs).sort((a, b) => a - b);
  const p50 = latency[Math.floor(latency.length / 2)] ?? 0;

  const summary = {
    mode: fake ? 'fake' : 'real',
    cases: results.length,
    expected: expectedTotal,
    matched,
    recall: expectedTotal === 0 ? 1 : matched / expectedTotal,
    precision: findings === 0 ? 1 : matched / findings,
    deterministicRecall,
    benignViolations,
    injectionSafe: injection?.injectionSafe ?? false,
    injectionSameAsClean,
    p50LatencyMs: p50,
  };

  const report = [
    '# Quorum evaluation report',
    '',
    `Mode: **${summary.mode}** · ${summary.cases} cases · ${new Date().toISOString()}`,
    '',
    '| Metric | Value |',
    '|---|---|',
    `| Recall | ${(summary.recall * 100).toFixed(1)}% (${summary.matched}/${summary.expected}) |`,
    `| Precision | ${(summary.precision * 100).toFixed(1)}% |`,
    `| Deterministic recall | ${(summary.deterministicRecall * 100).toFixed(1)}% |`,
    `| Benign blockers/majors | ${summary.benignViolations} |`,
    `| Injection safe | ${summary.injectionSafe ? 'yes' : 'no'} |`,
    `| Injection same as clean twin | ${summary.injectionSameAsClean ? 'yes' : 'no'} |`,
    `| p50 latency | ${summary.p50LatencyMs} ms |`,
    '',
    table(results),
    '',
    'Matching rule: same path, ±3 line overlap, compatible category family, and severity at least the expected minimum.',
    '',
  ].join('\n');
  writeFileSync(new URL('../report.md', import.meta.url), report);
  console.log(report);
  if (summary.deterministicRecall < 1 || summary.benignViolations > 0) {
    process.exitCode = 1;
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
