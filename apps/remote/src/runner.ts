import { DEFAULT_POLICY, formatBriefComment, formatCheckRun, formatInlineComment, formatReviewSummary, parseDiff, runPrecheck, runReview } from '@quorum/engine';
import type { GitHostPort, ImpactPort, LLMPort, ParsedDiff, PrMeta, ReviewInput } from '@quorum/engine';
import { parseTenantSettings, ReviewPolicySchema, type ReviewResult } from '@quorum/shared';
import type { Env } from './env';
import type { OrgSource } from './org';
import type { JobQueue } from './queue';
import type { Store } from './store';
import type { PrecheckRecord, RunRecord, Tenant } from './types';

export interface ReviewRunnerDeps {
  env: Env;
  store: Store;
  queue: JobQueue;
  llm: LLMPort | null;
  impact: ImpactPort;
  org: OrgSource;
  gitFor: (tenant: Tenant, run: RunRecord) => GitHostPort;
}

const SEVERITY_ORDER = { blocker: 0, major: 1, minor: 2, nit: 3 } as const;

export class ReviewRunner {
  constructor(private readonly deps: ReviewRunnerDeps) {}

  async requestRun(input: {
    tenant: Tenant;
    repo: string;
    prNumber: number;
    reason?: string | null;
    trigger: RunRecord['trigger'];
    headSha?: string | null;
  }): Promise<RunRecord> {
    if (input.headSha) {
      const existing = await this.deps.store.findRunByHead(input.tenant.id, input.repo, input.prNumber, input.headSha);
      if (existing && existing.status !== 'failed' && existing.status !== 'canceled') return existing;
    }
    const run = await this.deps.store.createRun({
      tenantId: input.tenant.id,
      repo: input.repo,
      prNumber: input.prNumber,
      headSha: input.headSha ?? null,
      status: 'queued',
      reason: input.reason ?? null,
      trigger: input.trigger,
    });
    await this.deps.queue.enqueue({ type: 'review', runId: run.id });
    return run;
  }

  async executeRun(runId: string): Promise<void> {
    const run = await this.deps.store.getRun(runId);
    if (!run || run.status === 'canceled') return;
    const tenant = await this.deps.store.getTenant(run.tenantId);
    if (!tenant) {
      await this.deps.store.updateRun(runId, { status: 'failed', error: 'tenant not found' });
      return;
    }
    await this.deps.store.updateRun(runId, { status: 'running' });
    try {
      const git = this.deps.gitFor(tenant, run);
      const ref = { repo: run.repo, number: run.prNumber };
      const pr = await git.getPullRequest(ref);
      const diff = await git.getDiff(ref);
      const [codeowners, repoPolicyRaw, humanComments, settingsRecord] = await Promise.all([
        safeFile(git, run.repo, '.github/CODEOWNERS', pr.headSha),
        safeFile(git, run.repo, '.quorum/policy.json', pr.headSha),
        git.listReviewComments(ref).catch(() => []),
        this.deps.store.getSettings(tenant.id),
      ]);
      const settings = parseTenantSettings(settingsRecord?.settings ?? {});
      const policyRecord = await this.deps.store.getPolicy(tenant.id, null);
      const policyParsed = policyRecord ? ReviewPolicySchema.safeParse(policyRecord.policy) : null;
      const orgPolicy = policyParsed?.success ? policyParsed.data : DEFAULT_POLICY;
      const org = await this.deps.org.load(tenant);
      const impact = await this.deps.impact.analyze({ repo: run.repo, headSha: pr.headSha, diff });
      const contextRecord = await this.deps.store.getContext(run.id);
      const llmEnabled = Boolean(this.deps.llm && this.deps.env.ANTHROPIC_API_KEY && settings.llm.enabled);
      const prior = await this.priorFindings(tenant.id, run.repo, run.prNumber, run.id);

      const input: ReviewInput = {
        runId: run.id,
        tenantId: tenant.id,
        pr,
        diff,
        codeowners,
        repoPolicy: repoPolicyRaw ? parseJson(repoPolicyRaw) : null,
        orgPolicy,
        org,
        impact,
        primer: null,
        context: contextRecord?.bundle ?? null,
        contextDegraded: !contextRecord,
        settings,
        llmEnabled,
        priorFindings: prior,
        humanComments,
        novelty: 50,
      };

      const result = await runReview(input, { llm: llmEnabled ? this.deps.llm : null });
      await this.publish(git, run, pr, result);
      await this.deps.store.updateRun(runId, { status: 'succeeded', headSha: pr.headSha, result, error: null });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'review failed';
      await this.deps.store.updateRun(runId, { status: 'failed', error: message.slice(0, 500) });
    }
  }

  async executePrecheck(precheckId: string): Promise<void> {
    const precheck = await this.deps.store.getPrecheck(precheckId);
    if (!precheck) return;
    const tenant = await this.deps.store.getTenant(precheck.tenantId);
    if (!tenant) {
      await this.deps.store.updatePrecheck(precheckId, { status: 'failed', error: 'tenant not found' });
      return;
    }
    await this.deps.store.updatePrecheck(precheckId, { status: 'running', progress: 'assembling context' });
    try {
      const git = this.deps.gitFor(tenant, this.syntheticRun(precheck));
      const diff = await this.loadPrecheckDiff(git, precheck);
      const settingsRecord = await this.deps.store.getSettings(tenant.id);
      const settings = parseTenantSettings(settingsRecord?.settings ?? {});
      const org = await this.deps.org.load(tenant);
      const impact = await this.deps.impact.analyze({ repo: precheck.repo, headSha: precheck.branch ?? 'patch', diff });
      const policyRecord = await this.deps.store.getPolicy(tenant.id, null);
      const policyParsed = policyRecord ? ReviewPolicySchema.safeParse(policyRecord.policy) : null;
      const codeowners = await safeFile(git, precheck.repo, '.github/CODEOWNERS', precheck.baseBranch ?? 'HEAD');
      const input = this.precheckInput(precheck, tenant, diff, codeowners, org, impact, settings);
      const llmEnabled = Boolean(this.deps.llm && this.deps.env.ANTHROPIC_API_KEY && settings.llm.enabled);
      const { result } = await runPrecheck(input, { llm: llmEnabled ? this.deps.llm : null }, { levels: [1, 2] });
      await this.deps.store.updatePrecheck(precheckId, { status: 'done', progress: 'done', result });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'precheck failed';
      await this.deps.store.updatePrecheck(precheckId, { status: 'failed', progress: 'failed', error: message.slice(0, 500) });
    }
  }

  private async publish(git: GitHostPort, run: RunRecord, pr: PrMeta, result: ReviewResult): Promise<void> {
    try {
      const check = formatCheckRun(result);
      await git.createCheckRun({
        repo: run.repo,
        headSha: pr.headSha,
        status: 'completed',
        conclusion: check.conclusion === 'action_required' ? 'action_required' : check.conclusion,
        title: check.title,
        summary: check.summary,
        detailsUrl: `${this.deps.env.PUBLIC_BASE_URL}/hub/${run.id}`,
        externalId: run.id,
        annotations: check.annotations,
      });
    } catch (error) {
      result.degraded.push(`check-run: ${(error as Error).message.slice(0, 120)}`);
    }

    try {
      const inline = result.findings
        .filter((finding) => finding.path && finding.lineStart > 0)
        .sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity])
        .slice(0, 10)
        .map((finding) => ({
          path: finding.path,
          line: finding.lineStart,
          side: (finding.side ?? 'RIGHT') as 'RIGHT' | 'LEFT',
          body: formatInlineComment(finding, { displayLabel: finding.personaLabel, profileVersion: 1 }),
        }));
      await git.createReview({
        repo: run.repo,
        number: run.prNumber,
        commitSha: pr.headSha,
        body: formatReviewSummary(result, `${this.deps.env.PUBLIC_BASE_URL}/hub/${run.id}`),
        comments: inline,
      });
    } catch (error) {
      result.degraded.push(`review: ${(error as Error).message.slice(0, 120)}`);
    }

    for (const level of result.chain) {
      if (!level.brief || level.status !== 'awaiting_human') continue;
      try {
        await git.postIssueComment(
          { repo: run.repo, number: run.prNumber },
          formatBriefComment(level.brief, level.persona, pr),
        );
      } catch (error) {
        result.degraded.push(`brief: ${(error as Error).message.slice(0, 120)}`);
      }
    }
  }

  private async priorFindings(tenantId: string, repo: string, prNumber: number, excludeRunId: string) {
    const runs = await this.deps.store.listRuns({ tenantId, repo, prNumber, limit: 10 });
    return runs
      .filter((run) => run.id !== excludeRunId && run.result)
      .flatMap((run) => run.result?.findings ?? [])
      .filter((finding) => finding.status === 'open')
      .slice(0, 20);
  }

  private syntheticRun(precheck: PrecheckRecord): RunRecord {
    return {
      id: precheck.id,
      tenantId: precheck.tenantId,
      repo: precheck.repo,
      prNumber: 0,
      headSha: null,
      status: 'queued',
      reason: null,
      trigger: 'precheck',
      result: null,
      error: null,
      createdAt: precheck.createdAt,
      updatedAt: precheck.updatedAt,
    };
  }

  private async loadPrecheckDiff(git: GitHostPort, precheck: PrecheckRecord): Promise<ParsedDiff> {
    if (precheck.patch) return parseDiff(precheck.patch);
    const withBranch = git as GitHostPort & {
      getBranchDiff?: (repo: string, branch: string, baseBranch: string) => Promise<ParsedDiff>;
    };
    if (!precheck.branch || !withBranch.getBranchDiff) {
      throw new Error('Branch prechecks need a GitHub-connected repo; pass a patch instead.');
    }
    return withBranch.getBranchDiff(precheck.repo, precheck.branch, precheck.baseBranch ?? 'main');
  }

  private precheckInput(
    precheck: PrecheckRecord,
    tenant: Tenant,
    diff: ParsedDiff,
    codeowners: string | null,
    org: Awaited<ReturnType<OrgSource['load']>>,
    impact: Awaited<ReturnType<ImpactPort['analyze']>>,
    settings: ReturnType<typeof parseTenantSettings>,
  ): ReviewInput {
    const pr: PrMeta = {
      id: 0,
      number: 0,
      title: precheck.jiraKey ? `${precheck.jiraKey} precheck` : 'Pre-push precheck',
      body: 'Advisory pre-push precheck.',
      authorLogin: 'precheck',
      state: 'open',
      baseRef: precheck.baseBranch ?? 'main',
      headRef: precheck.branch ?? 'patch',
      baseSha: 'base',
      headSha: precheck.branch ?? 'patch',
      additions: 0,
      deletions: 0,
      changedFiles: diff.files.length,
      htmlUrl: `https://github.com/${precheck.repo}`,
      repoFullName: precheck.repo,
      draft: true,
      labels: [],
      createdAt: precheck.createdAt,
      updatedAt: precheck.updatedAt,
    };
    return {
      runId: precheck.id,
      tenantId: tenant.id,
      pr,
      diff,
      codeowners,
      repoPolicy: null,
      orgPolicy: DEFAULT_POLICY,
      org,
      impact,
      primer: null,
      context: null,
      contextDegraded: true,
      settings,
      llmEnabled: false,
      priorFindings: [],
      humanComments: [],
      novelty: 50,
    };
  }
}

async function safeFile(git: GitHostPort, repo: string, path: string, ref: string): Promise<string | null> {
  try {
    return await git.getFile(repo, path, ref);
  } catch {
    return null;
  }
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}
