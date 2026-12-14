import type {
  Brief,
  Finding,
  FindingDraft,
  ImpactReport,
  PersonaSpec,
  ReviewPolicy,
  ReviewResult,
  RiskBreakdown,
} from '@quorum/shared';
import { BriefSchema } from '@quorum/shared';
import { buildBrief } from './brief';
import { evaluateEscalation, resolveChain } from './chain';
import { diffLoc, filterDiff, isTrivialChange, topFilesByLoc } from './diff';
import { runDeterministicChecks } from './deterministic';
import {
  applyBudget,
  applyVerdict,
  dedupeAcrossLevels,
  dropHumanDuplicates,
  filterDismissed,
  groundFindings,
  materializeFindings,
  SEVERITY_RANK,
} from './findings';
import {
  PersonaResponseSchema,
  TriageResponseSchema,
  VerdictResponseSchema,
  type PersonaResponse,
  type TriageResponse,
  type VerdictResponse,
} from './llm-schemas';
import { mergePolicyTightenOnly } from './policy';
import type { LLMPort, LLMRequest, LLMUsage } from './ports';
import { preamble, renderNamedPrompt } from './prompts';
import { computeRisk } from './risk';
import type { Fact, ParsedDiff, ReviewInput, StageLog } from './types';

export interface PipelineDeps {
  llm?: LLMPort | null;
  log?: (log: StageLog) => void;
  now?: () => Date;
  signal?: AbortSignal;
}

interface Ledger {
  usd: number;
  tokensIn: number;
  tokensOut: number;
  exhausted: boolean;
}

interface FactPack {
  facts: Fact[];
  factText: Map<string, string>;
  diffFacts: string;
  codegraphFacts: string;
  jiraFacts: string;
  conventionFacts: string;
  priorFacts: string;
}

function buildFacts(
  diff: ParsedDiff,
  impact: ImpactReport | null,
  input: ReviewInput,
  priorFindings: Finding[],
): FactPack {
  const facts: Fact[] = [];
  let h = 1;
  for (const file of diff.files) {
    for (const hunk of file.hunks) {
      const id = `H${h++}`;
      const lines = hunk.lines
        .map((line) => {
          if (line.type === 'add') return `+${line.newLine}: ${line.content}`;
          if (line.type === 'del') return `-${line.oldLine}: ${line.content}`;
          return ` ${line.newLine}: ${line.content}`;
        })
        .join('\n');
      facts.push({ id, kind: 'diff', text: `[${id}] ${file.path} ${hunk.header}\n${lines}` });
    }
  }

  let c = 1;
  if (impact) {
    for (const symbol of impact.changedSymbols) {
      facts.push({
        id: `C${c++}`,
        kind: 'codegraph',
        text: `[C${c - 1}] ${symbol.change} ${symbol.kind} ${symbol.name} in ${symbol.path}${symbol.exported ? ' (exported)' : ''}`,
      });
    }
    for (const entry of impact.callersOutsideDiff) {
      facts.push({
        id: `C${c++}`,
        kind: 'codegraph',
        text: `[C${c - 1}] callers of ${entry.symbol} outside the diff: ${entry.callers.map((x) => `${x.path}:${x.name}`).join(', ')}`,
      });
    }
  }

  let j = 1;
  if (input.context) {
    for (const item of input.context.workItems) {
      facts.push({
        id: `J${j++}`,
        kind: 'jira',
        text: `[J${j - 1}] ${item.key} ${item.summary} (${item.type}, ${item.status})${item.acceptanceCriteria ? `; acceptance: ${item.acceptanceCriteria}` : ''}`,
      });
    }
  }

  let k = 1;
  if (input.primer) {
    facts.push({ id: `K${k++}`, kind: 'deepwiki', text: `[K${k - 1}] architecture: ${input.primer.architecture}` });
    for (const convention of input.primer.conventions.slice(0, 6)) {
      facts.push({ id: `K${k++}`, kind: 'deepwiki', text: `[K${k - 1}] convention: ${convention}` });
    }
  }
  if (input.context) {
    for (const doc of input.context.docs.slice(0, 5)) {
      facts.push({ id: `K${k++}`, kind: 'confluence', text: `[K${k - 1}] ${doc.title}: ${doc.excerpt.slice(0, 600)}` });
    }
    for (const decision of input.context.decisions.slice(0, 5)) {
      facts.push({ id: `K${k++}`, kind: 'confluence', text: `[K${k - 1}] decision: ${decision}` });
    }
  }

  const prior: Fact[] = priorFindings.map((finding, index) => ({
    id: `P${index + 1}`,
    kind: 'prior_finding',
    text: `[P${index + 1}] L${finding.level} ${finding.severity} ${finding.path}:${finding.lineStart} — ${finding.title}`,
  }));

  const all = [...facts, ...prior];
  const factText = new Map(all.map((fact) => [fact.id, fact.text]));
  const ofKind = (kind: Fact['kind']) => all.filter((fact) => fact.kind === kind).map((fact) => fact.text).join('\n') || '(none)';

  return {
    facts: all,
    factText,
    diffFacts: ofKind('diff'),
    codegraphFacts: ofKind('codegraph'),
    jiraFacts: ofKind('jira'),
    conventionFacts: [...all.filter((f) => f.kind === 'deepwiki' || f.kind === 'confluence')].map((f) => f.text).join('\n') || '(none)',
    priorFacts: prior.map((fact) => fact.text).join('\n') || '(none)',
  };
}

function ruleTriage(input: ReviewInput, loc: { loc: number }, risk: RiskBreakdown): TriageResponse {
  const paths = input.diff.files.map((f) => f.path);
  let changeType: TriageResponse['changeType'] = 'feature';
  if (paths.every((p) => /\.(md|mdx|txt|rst)$/i.test(p))) changeType = 'docs';
  else if (paths.some((p) => /(^|\/)test(s)?\//.test(p) || /\.(test|spec)\./.test(p))) changeType = 'test';
  else if (paths.some((p) => /(package\.json|requirements\.txt|go\.mod|Cargo\.toml|pom\.xml|build\.gradle)$/.test(p))) changeType = 'deps';
  else if (paths.some((p) => /(Dockerfile|\.github\/workflows|terraform|infra)/i.test(p))) changeType = 'infra';
  else if (paths.some((p) => /migrations?\//i.test(p))) changeType = 'migration';
  else if (/^(refactor|cleanup|rename)/i.test(input.pr.title)) changeType = 'refactor';
  else if (/^(fix|bug|hotfix)/i.test(input.pr.title)) changeType = 'bugfix';
  return {
    changeType,
    intentSummary: input.pr.title.slice(0, 200),
    focusFiles: topFilesByLoc(input.diff, [], 10).map((f) => f.path),
    riskHints: risk.topFactors,
    trivial: isTrivialChange(input.diff, []).trivial,
  };
}

function personaRules(persona: PersonaSpec): string {
  const rules = (persona.profile?.rules ?? [])
    .filter((rule) => rule.status === 'active')
    .slice()
    .sort((a, b) => b.confidence - a.confidence)
    .slice(0, 12);
  if (rules.length === 0) return 'No documented rules; apply general engineering best practices.';
  return rules
    .map((rule) => `${rule.id} · ${rule.defaultSeverity} · ${rule.statement} · evidence ${rule.evidence.length}`)
    .join('\n');
}

export async function runReview(input: ReviewInput, deps: PipelineDeps = {}): Promise<ReviewResult> {
  const policy = mergePolicyTightenOnly(input.orgPolicy, input.repoPolicy);
  const filtered = filterDiff(input.diff, policy.ignore.paths);
  const loc = diffLoc(filtered, policy.ignore.paths);
  const trivial = isTrivialChange(filtered, policy.ignore.paths);

  const degraded = new Set<string>();
  if (!input.impact) degraded.add('codegraph');
  if (!input.context || input.contextDegraded) degraded.add('context');
  if (input.settings.deepwiki.enabled && !input.primer) degraded.add('deepwiki');
  if (!input.llmEnabled || !deps.llm) degraded.add('llm');

  const risk = computeRisk({
    diff: filtered,
    ignorePaths: policy.ignore.paths,
    sensitivePaths: policy.triggers.sensitivePaths,
    impact: input.impact,
    novelty: input.novelty,
    isFirstTimeAuthor: input.isFirstTimeAuthor,
  });

  const ledger: Ledger = { usd: 0, tokensIn: 0, tokensOut: 0, exhausted: false };
  const cap = policy.budgets.perRunCostCapUsd;
  const logStage = (stage: string, started: number, usage?: LLMUsage, extraDegraded: string[] = []) => {
    deps.log?.({
      runId: input.runId,
      stage,
      ms: Date.now() - started,
      tokensIn: usage?.in ?? 0,
      tokensOut: usage?.out ?? 0,
      usd: usage?.usd ?? 0,
      degraded: extraDegraded.length ? extraDegraded : undefined,
    });
  };

  const callLlm = async <T>(request: LLMRequest<T>): Promise<T | null> => {
    deps.signal?.throwIfAborted();
    if (!input.llmEnabled || !deps.llm || ledger.exhausted) return null;
    if (ledger.usd >= cap) {
      ledger.exhausted = true;
      degraded.add('budget_exhausted');
      return null;
    }
    try {
      const response = await deps.llm.generateJson({ ...request, signal: deps.signal });
      ledger.usd += response.usage.usd;
      ledger.tokensIn += response.usage.in;
      ledger.tokensOut += response.usage.out;
      if (ledger.usd >= cap) {
        ledger.exhausted = true;
        degraded.add('budget_exhausted');
      }
      return response.data;
    } catch {
      deps.signal?.throwIfAborted();
      degraded.add(`llm_${request.stage}`);
      return null;
    }
  };

  const makeBrief = async (persona: PersonaSpec, priorFindings: Finding[]): Promise<Brief> => {
    const fallback = buildBrief({
      pr: input.pr,
      diff: filtered,
      risk,
      impact: input.impact,
      context: input.context,
      primer: input.primer,
      priorFindings,
      personaLabel: persona.displayLabel,
      level: persona.level,
    });
    if (!input.llmEnabled || !deps.llm || ledger.exhausted) return fallback;
    const user = renderNamedPrompt('brief', {
      preamble: '',
      levelName: persona.name,
      inputs: JSON.stringify({
        pr: { title: input.pr.title, repo: input.pr.repoFullName, number: input.pr.number },
        risk,
        workItems: input.context?.workItems ?? [],
        priorFindings: priorFindings.map((f) => ({ severity: f.severity, path: f.path, line: f.lineStart, title: f.title })),
        impact: input.impact
          ? { impactedSymbols: input.impact.impactedSymbolCount, impactedFiles: input.impact.impactedFiles.length, notable: input.impact.notable }
          : null,
        changedFiles: filtered.files.map((f) => `${f.path} (+${f.additions}/-${f.deletions})`),
      }).slice(0, 12000),
    });
    const data = await callLlm<Brief>({
      stage: 'brief',
      model: 'review',
      system: preamble(),
      user,
      schema: BriefSchema,
      maxOutputTokens: 2000,
      temperature: 0.2,
    });
    return data ?? fallback;
  };

  try {
    let stageStarted = Date.now();
    const deterministic = runDeterministicChecks({
      pr: input.pr,
      diff: filtered,
      impact: input.impact,
      policy,
    });
    logStage('deterministic', stageStarted);

    const facts = buildFacts(filtered, input.impact, input, input.priorFindings ?? []);

    stageStarted = Date.now();
    let triage: TriageResponse = ruleTriage(input, loc, risk);
    if (input.llmEnabled && deps.llm) {
      const user = renderNamedPrompt('triage', {
        preamble: '',
        title: input.pr.title,
        body: input.pr.body.slice(0, 2000),
        branch: input.pr.headRef,
        fileTable: filtered.files.map((f) => `${f.path}, +${f.additions}/-${f.deletions}`).join('\n'),
        workItemSummaries: input.context?.workItems.map((w) => `${w.key}: ${w.summary}`).join('\n') ?? '(none)',
        loc: loc.loc,
        risk: risk.score,
        paths: policy.triggers.sensitivePaths.filter((p) => filtered.files.some((f) => f.path.includes(p.glob.replace(/\*/g, '')))).map((p) => p.glob).join(', ') || '(none)',
        publicApiChanged: String(input.impact?.publicApiChanged ?? false),
      });
      const data = await callLlm<TriageResponse>({
        stage: 'triage',
        model: 'fast',
        system: preamble(),
        user,
        schema: TriageResponseSchema,
        maxOutputTokens: 1000,
        temperature: 0,
      });
      if (data) triage = data;
    }
    logStage('triage', stageStarted);

    const chain = resolveChain({
      policy,
      pr: input.pr,
      diff: filtered,
      impact: input.impact,
      risk,
      org: input.org,
      codeowners: input.codeowners,
      displayMode: input.settings.output.displayMode,
    });

    const levelRuns: ReviewResult['chain'] = [];
    let allFindings: Finding[] = [];
    let priorForEscalation: Finding[] = [];
    let blockingFailure = false;
    let humanPending = false;

    const deterministicFindings = materializeFindings(deterministic.findings, {
      level: 1,
      personaLabel: 'Deterministic checks',
      origin: 'deterministic',
      diff: filtered,
    });

    for (const persona of chain) {
      deps.signal?.throwIfAborted();
      const escalation = evaluateEscalation({
        policy,
        level: persona,
        risk,
        diff: filtered,
        impact: input.impact,
        changedLoc: loc.loc,
        novelty: input.novelty,
        isFirstTimeAuthor: input.isFirstTimeAuthor,
        priorFindings: priorForEscalation,
        trivial: trivial.trivial,
      });

      if (!escalation.enter) {
        levelRuns.push({
          level: persona.level,
          persona: persona.displayLabel,
          mode: persona.mode,
          status: 'skipped',
          findings: [],
          summary: `Not entered (${escalation.reasons.join(', ') || 'no trigger'}).`,
        });
        continue;
      }

      if (persona.mode === 'skip') {
        levelRuns.push({
          level: persona.level,
          persona: persona.displayLabel,
          mode: persona.mode,
          status: 'skipped',
          findings: [],
          summary: 'Skipped by policy.',
        });
        continue;
      }

      if (persona.mode === 'agent_brief_for_human') {
        const brief = await makeBrief(persona, priorForEscalation);
        if (persona.humanRequired) humanPending = true;
        levelRuns.push({
          level: persona.level,
          persona: persona.displayLabel,
          mode: persona.mode,
          status: 'awaiting_human',
          findings: [],
          summary: brief.headline,
          brief,
        });
        continue;
      }

      stageStarted = Date.now();
      let levelFindings: Finding[] = persona.level === 1 ? [...deterministicFindings] : [];
      let levelSummary = persona.level === 1 ? 'Deterministic call-graph and safety checks.' : '';

      if (input.llmEnabled && deps.llm && !ledger.exhausted) {
        const style = persona.profile?.style ?? {
          strictness: 0.5,
          nitpickiness: 0.5,
          verbosity: 'balanced' as const,
          tone: 'direct' as const,
          asksQuestions: 0.3,
          suggestsPatches: 0.3,
          praise: 0.1,
        };
        const system = renderNamedPrompt('persona', {
          preamble: preamble(),
          levelName: persona.name,
          level: persona.level,
          totalLevels: chain.length,
          focus: persona.focus.join(', '),
          strictness: style.strictness,
          nitpickiness: style.nitpickiness,
          verbosity: style.verbosity,
          tone: style.tone,
          rules: personaRules(persona),
          blockers: persona.profile?.blockers.join('; ') || 'None beyond general blockers.',
          neverFlag: persona.profile?.neverFlag.join('; ') || 'None.',
          exemplars: '(none available for this run)',
          maxComments: persona.maxComments,
        });
        const user = renderNamedPrompt('persona.user', {
          title: input.pr.title,
          jiraFacts: facts.jiraFacts,
          conventionFacts: facts.conventionFacts,
          codegraphFacts: facts.codegraphFacts,
          priorFacts: facts.priorFacts,
          diffFacts: facts.diffFacts,
        });
        const response = await callLlm<PersonaResponse>({
          stage: 'persona',
          model: 'review',
          system,
          user,
          schema: PersonaResponseSchema,
          maxOutputTokens: 4000,
          temperature: 0.2,
        });
        if (response) {
          const grounded = groundFindings(response.findings, {
            diff: filtered,
            factIds: new Set(facts.facts.map((f) => f.id)),
          });
          const llmFindings = materializeFindings(grounded.kept, {
            level: persona.level,
            personaLabel: persona.displayLabel,
            origin: 'llm',
            diff: filtered,
          });

          const verified: Finding[] = [];
          for (const finding of llmFindings) {
            if (SEVERITY_RANK[finding.severity] >= SEVERITY_RANK.major && !ledger.exhausted) {
              const evidenceText = finding.evidence
                .map((e) => facts.factText.get(e.ref) ?? `${e.kind} ${e.ref}${e.detail ? `: ${e.detail}` : ''}`)
                .join('\n');
              const userPrompt = renderNamedPrompt('verify', {
                preamble: '',
                finding: JSON.stringify(finding),
                evidence: evidenceText,
              });
              const verdict = await callLlm<VerdictResponse>({
                stage: 'verify',
                model: 'fast',
                system: preamble(),
                user: userPrompt,
                schema: VerdictResponseSchema,
                maxOutputTokens: 500,
                temperature: 0,
              });
              if (!verdict) {
                verified.push(finding);
                continue;
              }
              const updated = applyVerdict(finding, verdict.verdict);
              if (updated) verified.push(updated);
            } else {
              verified.push(finding);
            }
          }
          levelFindings = [...levelFindings, ...verified];
          levelSummary = response.levelSummary;
        }
      }
      logStage(`level:${persona.level}`, stageStarted);

      const blocking = persona.blocking && levelFindings.some(
        (f) => f.severity === 'blocker' || (policy.gates.failOn === 'major' && f.severity === 'major'),
      );
      if (blocking) blockingFailure = true;
      if (persona.humanRequired) humanPending = true;

      const status: ReviewResult['chain'][number]['status'] = blocking
        ? 'blocked'
        : persona.humanRequired
          ? 'awaiting_human'
          : 'clear';

      levelRuns.push({
        level: persona.level,
        persona: persona.displayLabel,
        mode: persona.mode,
        status,
        findings: levelFindings,
        summary: levelSummary || `${levelFindings.length} finding(s) within this level's scope.`,
      });
      allFindings.push(...levelFindings);
      priorForEscalation = [...priorForEscalation, ...levelFindings];
    }

    const dismissed = new Set(
      (input.priorFindings ?? []).filter((f) => f.status === 'dismissed').map((f) => f.fingerprint),
    );
    let finalFindings = dedupeAcrossLevels(allFindings);
    finalFindings = dropHumanDuplicates(finalFindings, input.humanComments ?? []);
    finalFindings = filterDismissed(finalFindings, dismissed);
    const budgeted = applyBudget(finalFindings, policy);
    finalFindings = budgeted.kept;

    const keptIds = new Set(finalFindings.map((f) => f.id));
    for (const level of levelRuns) {
      level.findings = level.findings.filter((f) => keptIds.has(f.id));
    }

    const status: ReviewResult['status'] = blockingFailure
      ? 'failed'
      : humanPending && policy.gates.requireHumanAckForHumanLevels
        ? 'awaiting_human'
        : 'passed';
    const checkConclusion: ReviewResult['checkConclusion'] =
      status === 'failed'
        ? 'failure'
        : status === 'awaiting_human'
          ? 'action_required'
          : 'success';

    const overflowNote = budgeted.overflow > 0 ? ` ${budgeted.overflow} lower-ranked finding(s) omitted by budget.` : '';
    const summary = `Reviewed ${loc.loc} changed line(s) across ${loc.files.length} file(s); ${finalFindings.length} finding(s). Risk ${risk.band} (${risk.score}/100).${overflowNote}${
      degraded.size ? ` Degraded: ${Array.from(degraded).join(', ')}.` : ''
    }`;

    return {
      runId: input.runId,
      status,
      risk,
      chain: levelRuns,
      findings: finalFindings,
      checkConclusion,
      degraded: Array.from(degraded),
      contextDegraded: degraded.has('context'),
      costUsd: Math.round(ledger.usd * 10000) / 10000,
      tokensIn: ledger.tokensIn,
      tokensOut: ledger.tokensOut,
      impact: input.impact,
      summary,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : 'unknown engine error';
    return {
      runId: input.runId,
      status: 'error',
      risk,
      chain: [],
      findings: [],
      checkConclusion: policy.gates.failClosedOnEngineError ? 'failure' : 'neutral',
      degraded: Array.from(new Set([...degraded, 'engine_error'])),
      contextDegraded: true,
      costUsd: Math.round(ledger.usd * 10000) / 10000,
      tokensIn: ledger.tokensIn,
      tokensOut: ledger.tokensOut,
      impact: input.impact,
      summary: `Quorum engine error: ${message}`,
    };
  }
}

