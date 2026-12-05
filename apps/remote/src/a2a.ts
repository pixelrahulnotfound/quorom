import { createHash, randomUUID } from 'node:crypto';
import type { A2ATaskState } from '@quorum/shared';
import type { ReviewRunner } from './runner';
import type { Store } from './store';
import type { A2ATask, RunRecord, Tenant } from './types';

export interface JsonRpcRequest {
  jsonrpc?: string;
  id?: string | number | null;
  method?: string;
  params?: Record<string, unknown>;
}

export interface A2AHandleResult {
  body: Record<string, unknown>;
  sse?: Array<Record<string, unknown>>;
}

export class A2AService {
  constructor(
    private readonly store: Store,
    private readonly runner: ReviewRunner,
  ) {}

  async handle(tenant: Tenant, request: JsonRpcRequest): Promise<A2AHandleResult> {
    const id = request.id ?? null;
    if (request.method === 'tasks/get') {
      const taskId = String((request.params as { id?: string } | undefined)?.id ?? '');
      const task = await this.store.getA2ATask(taskId);
      if (!task) return { body: rpcError(id, -32001, 'Task not found') };
      const run = task.runId ? await this.store.getRun(task.runId) : null;
      return { body: rpcResult(id, { task: await this.taskPayload(task, run) }) };
    }
    if (request.method !== 'message/send' && request.method !== 'message/stream') {
      return { body: rpcError(id, -32601, `Unsupported method: ${request.method ?? 'missing'}`) };
    }

    const message = (request.params?.message ?? {}) as {
      messageId?: string;
      contextId?: string;
      parts?: Array<{ text?: string; data?: Record<string, unknown> }>;
    };
    const text = (message.parts ?? []).map((part) => part.text ?? '').join('\n').trim();
    const data = (message.parts ?? []).map((part) => part.data ?? {}).reduce<Record<string, unknown>>((acc, part) => ({ ...acc, ...part }), {});
    const issueKey = typeof data.issueKey === 'string' ? data.issueKey : extractIssueKey(text);
    const repoPr = extractRepoPr(text);
    const contextId = message.contextId ?? randomUUID();
    const taskId = createHash('sha256')
      .update(`${contextId}:${issueKey ?? ''}:${repoPr?.repo ?? ''}:${repoPr?.number ?? ''}`)
      .digest('hex')
      .slice(0, 32);

    const existing = await this.store.getA2ATask(taskId);
    if (existing) {
      const run = existing.runId ? await this.store.getRun(existing.runId) : null;
      return { body: rpcResult(id, { task: await this.taskPayload(existing, run) }) };
    }

    const wantsStatus = /\b(status|what happened|verdict)\b/i.test(text) && !/\breview\b/i.test(text);
    if (wantsStatus) {
      const latest = (await this.store.listRuns({ tenantId: tenant.id, limit: 1 }))[0] ?? null;
      if (!latest) return this.inputRequired(id, tenant, contextId, taskId, 'No review runs yet. Send a PR as `owner/repo#123` or assign this issue to Quorum Reviewer.');
      const task = await this.saveTask(tenant, contextId, taskId, issueKey, latest);
      return { body: rpcResult(id, { task: await this.taskPayload(task, latest) }) };
    }

    if (!repoPr) {
      const task = await this.store.putA2ATask({
        id: taskId,
        contextId,
        tenantId: tenant.id,
        state: 'input-required',
        jiraIssueKey: issueKey,
        headSha: null,
        runId: null,
        message: 'I need a pull request. Reply with `owner/repo#123` or a PR URL, or link the PR to this Jira issue.',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });
      return { body: rpcResult(id, { task: await this.taskPayload(task, null) }) };
    }

    const run = await this.runner.requestRun({
      tenant,
      repo: repoPr.repo,
      prNumber: repoPr.number,
      trigger: 'jira_assign',
      reason: `A2A ${issueKey ?? 'chat'}`,
    });
    const task = await this.saveTask(tenant, contextId, taskId, issueKey, run);
    const completed = await waitForRun(this.store, run.id, 25_000);
    const finalTask = await this.saveTask(tenant, contextId, taskId, issueKey, completed);
    const payload = await this.taskPayload(finalTask, completed);
    if (request.method === 'message/stream') {
      return {
        body: rpcResult(id, { task: payload }),
        sse: [
          { jsonrpc: '2.0', id, result: { task: { ...payload, status: { state: 'working' } } } },
          { jsonrpc: '2.0', id, result: { task: payload } },
        ],
      };
    }
    return { body: rpcResult(id, { task: payload }) };
  }

  private async inputRequired(
    id: string | number | null,
    tenant: Tenant,
    contextId: string,
    taskId: string,
    message: string,
  ): Promise<A2AHandleResult> {
    const task = await this.store.putA2ATask({
      id: taskId,
      contextId,
      tenantId: tenant.id,
      state: 'input-required',
      jiraIssueKey: null,
      headSha: null,
      runId: null,
      message,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });
    return { body: rpcResult(id, { task: await this.taskPayload(task, null) }) };
  }

  private async saveTask(
    tenant: Tenant,
    contextId: string,
    taskId: string,
    issueKey: string | null,
    run: RunRecord,
  ): Promise<A2ATask> {
    const state: A2ATaskState =
      run.status === 'succeeded'
        ? 'completed'
        : run.status === 'failed'
          ? 'failed'
          : run.status === 'canceled'
            ? 'canceled'
            : 'working';
    const task: A2ATask = {
      id: taskId,
      contextId,
      tenantId: tenant.id,
      state,
      jiraIssueKey: issueKey,
      headSha: run.headSha,
      runId: run.id,
      message: run.result ? reportFor(run) : 'Review is running.',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    return this.store.putA2ATask(task);
  }

  private async taskPayload(task: A2ATask, run: RunRecord | null): Promise<Record<string, unknown>> {
    const text = run?.result ? reportFor(run) : task.message;
    const state = run
      ? run.status === 'succeeded'
        ? 'completed'
        : run.status === 'failed'
          ? 'failed'
          : run.status === 'canceled'
            ? 'canceled'
            : 'working'
      : task.state;
    return {
      id: task.id,
      contextId: task.contextId,
      status: {
        state,
        message: { role: 'agent', parts: [{ text }] },
      },
      artifacts: run?.result
        ? [{ artifactId: `${task.id}-report`, name: 'quorum-review-report', parts: [{ text }] }]
        : [],
      metadata: run ? { runId: run.id, repo: run.repo, prNumber: run.prNumber } : {},
    };
  }
}

export function reportFor(run: RunRecord): string {
  const result = run.result;
  if (!result) return `Quorum review ${run.status}.`;
  const top = result.findings
    .slice()
    .sort((a, b) => severityRank(a.severity) - severityRank(b.severity))
    .slice(0, 5)
    .map((finding) => `- **${finding.severity}** \`${finding.path}:${finding.lineStart}\` — ${finding.title}`);
  const chain = result.chain
    .map((level) => `L${level.level} ${level.persona}: ${level.status} (${level.findings.length})`)
    .join(' · ');
  return [
    `**Quorum review — ${result.checkConclusion.replace('_', ' ')}**`,
    '',
    `Risk: **${result.risk.band}** (${result.risk.score}/100) · ${result.risk.topFactors.join(', ')}`,
    `Chain: ${chain}`,
    '',
    top.length > 0 ? '**Top findings**' : 'No findings.',
    ...top,
    '',
    `[${run.repo}#${run.prNumber}](https://github.com/${run.repo}/pull/${run.prNumber})`,
    '',
    '<sub>🤖 AI-generated by Quorum. Evidence links are in each finding. This is not a human approval.</sub>',
  ].join('\n');
}

function severityRank(severity: string): number {
  return severity === 'blocker' ? 0 : severity === 'major' ? 1 : severity === 'minor' ? 2 : 3;
}

function extractIssueKey(text: string): string | null {
  const match = /\b([A-Z][A-Z0-9]+-\d+)\b/.exec(text);
  return match ? match[1]! : null;
}

function extractRepoPr(text: string): { repo: string; number: number } | null {
  const direct = /\b([\w.-]+\/[\w.-]+)#(\d+)\b/.exec(text);
  if (direct) return { repo: direct[1]!, number: Number(direct[2]) };
  const url = /github\.com\/([\w.-]+\/[\w.-]+)\/pull\/(\d+)/i.exec(text);
  if (url) return { repo: url[1]!, number: Number(url[2]) };
  return null;
}

async function waitForRun(store: Store, runId: string, timeoutMs: number): Promise<RunRecord> {
  const started = Date.now();
  let run = await store.getRun(runId);
  while (run && ['queued', 'running'].includes(run.status) && Date.now() - started < timeoutMs) {
    await new Promise((resolve) => setTimeout(resolve, 250));
    run = await store.getRun(runId);
  }
  return run ?? (await store.getRun(runId))!;
}

function rpcResult(id: string | number | null, result: unknown): Record<string, unknown> {
  return { jsonrpc: '2.0', id, result };
}

function rpcError(id: string | number | null, code: number, message: string): Record<string, unknown> {
  return { jsonrpc: '2.0', id, error: { code, message } };
}
