import type {
  AuthConfig,
  ByokStatus,
  DataDeletionRequest,
  DemoLoad,
  DemoStatus,
  Entitlements,
  MetricsOverview,
  PolicyResponse,
  ReviewPolicy,
  RunRecord,
  RunSummary,
  SelfTest,
  SessionInfo,
  TenantSettings,
  WorkspaceSummary,
} from './types';

export const API_URL = (import.meta.env.VITE_QUORUM_API_URL ?? '').replace(/\/$/, '');
export const DEFAULT_TENANT = import.meta.env.VITE_QUORUM_TENANT ?? 'demo-cloud';

const TENANT_KEY = 'quorum.tenant';

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly code?: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export function getTenant(): string {
  try {
    return window.localStorage.getItem(TENANT_KEY) ?? DEFAULT_TENANT;
  } catch {
    return DEFAULT_TENANT;
  }
}

export function setTenant(id: string): void {
  try {
    window.localStorage.setItem(TENANT_KEY, id);
  } catch {
    // storage can be unavailable in private mode
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${API_URL}${path}`, {
    ...init,
    credentials: 'include',
    headers: {
      'content-type': 'application/json',
      ...(getTenant() ? { 'x-quorum-tenant': getTenant() } : {}),
      ...(init?.headers ?? {}),
    },
  });

  if (!response.ok) {
    let message = `Request failed (${response.status})`;
    let code: string | undefined;
    try {
      const body = (await response.json()) as { error?: { message?: string; code?: string } };
      message = body.error?.message ?? message;
      code = body.error?.code;
    } catch {
      // keep the status message
    }
    throw new ApiError(response.status, message, code);
  }

  if (response.status === 204) return {} as T;
  return (await response.json()) as T;
}

interface ServerRun {
  id: string;
  tenantId: string;
  repo: string;
  prNumber: number | null;
  prUrl: string | null;
  headSha: string | null;
  status: RunRecord['status'];
  trigger: RunRecord['trigger'];
  result: RunRecord['result'];
  error: string | null;
  createdAt: string;
  updatedAt: string;
}

function toRunRecord(run: ServerRun): RunRecord {
  return {
    id: run.id,
    tenantId: run.tenantId,
    repo: run.repo,
    prNumber: run.prNumber ?? 0,
    headSha: run.headSha ?? null,
    status: run.status,
    reason: null,
    trigger: run.trigger as RunRecord['trigger'],
    result: run.result ?? null,
    error: run.error ?? null,
    createdAt: run.createdAt,
    updatedAt: run.updatedAt,
  };
}

// --- auth / account ------------------------------------------------------

export function getAuthConfig(): Promise<AuthConfig> {
  return request<AuthConfig>('/v1/auth/config');
}

export function getSession(): Promise<SessionInfo> {
  return request<SessionInfo>('/v1/auth/session');
}

export async function logout(): Promise<void> {
  await request('/v1/auth/logout', { method: 'POST', body: '{}' });
}

export function devLogin(input: { email: string; name?: string; tenantId?: string }): Promise<{
  authenticated: boolean;
  user: { id: string; email: string; name: string };
  tenantId: string | null;
}> {
  return request('/v1/auth/dev-login', { method: 'POST', body: JSON.stringify(input) });
}

export function selectWorkspace(tenantId: string): Promise<{ ok: boolean; tenantId: string; role: string }> {
  return request('/v1/auth/select-workspace', { method: 'POST', body: JSON.stringify({ tenantId }) });
}

export async function getWorkspaces(): Promise<WorkspaceSummary[]> {
  const response = await request<{ workspaces: WorkspaceSummary[] }>('/v1/workspaces');
  return response.workspaces;
}

export function createWorkspace(input: { name: string; slug: string; plan?: 'open_source' | 'team' }): Promise<{
  tenantId: string;
  name: string;
  slug: string;
  plan: string;
  trialDays: number;
}> {
  return request('/v1/workspaces', { method: 'POST', body: JSON.stringify(input) });
}

export function getBilling(): Promise<Entitlements> {
  return request<Entitlements>('/v1/billing');
}

export function startCheckout(seats?: number): Promise<{ url: string; mode: 'checkout' | 'portal' }> {
  return request('/v1/billing/checkout', {
    method: 'POST',
    body: JSON.stringify(seats ? { seats } : {}),
  });
}

export function openBillingPortal(): Promise<{ url: string }> {
  return request('/v1/billing/portal', { method: 'POST', body: '{}' });
}

export function getByok(): Promise<ByokStatus> {
  return request<ByokStatus>('/v1/byok');
}

export function saveByok(input: { provider: string; apiKey: string; model?: string; baseUrl?: string }): Promise<ByokStatus> {
  return request<ByokStatus>('/v1/byok', { method: 'PUT', body: JSON.stringify(input) });
}

export async function deleteByok(): Promise<void> {
  await request('/v1/byok', { method: 'DELETE' });
}

export async function getDataDeletionRequests(): Promise<DataDeletionRequest[]> {
  const response = await request<{ requests: DataDeletionRequest[] }>('/v1/data/deletion');
  return response.requests;
}

export async function requestDataDeletion(note?: string): Promise<DataDeletionRequest> {
  const response = await request<{ request: DataDeletionRequest }>('/v1/data/deletion', {
    method: 'POST',
    body: JSON.stringify(note ? { note } : {}),
  });
  return response.request;
}

export async function cancelDataDeletion(id: string): Promise<void> {
  await request(`/v1/data/deletion/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

// --- GitHub --------------------------------------------------------------

export function getInstallUrl(): Promise<{ url: string | null }> {
  return request('/v1/github/install-url');
}

export function getGithubStatus(): Promise<{ installed: boolean; suspended: boolean; repositoryCount: number }> {
  return request('/v1/github/status');
}

export function getRepos(): Promise<Array<{ id: string; fullName: string; isPrivate: boolean; defaultBranch: string | null }>> {
  return request<{ repos: Array<{ id: string; fullName: string; isPrivate: boolean; defaultBranch: string | null }> }>('/v1/repos')
    .then((response) => response.repos);
}

export function syncGithubRepos<T>(): Promise<{ synced: number; repos: T[] }> {
  return request('/v1/github/sync', { method: 'POST', body: '{}' });
}

// --- reviews / runs ------------------------------------------------------

export async function getRuns(params?: { status?: string; limit?: number; repo?: string; cursor?: string }): Promise<{
  items: RunRecord[];
  nextCursor: string | null;
}> {
  const limit = Math.min(params?.limit ?? 25, 100);
  const search = new URLSearchParams({ limit: String(limit) });
  if (params?.status) search.set('status', params.status);
  if (params?.cursor) search.set('cursor', params.cursor);
  const response = await request<{ runs: ServerRun[]; nextCursor: string | null }>(`/v1/reviews?${search}`);
  let items = response.runs.map(toRunRecord);
  if (params?.repo) items = items.filter((run) => run.repo === params.repo);
  return { items, nextCursor: response.nextCursor };
}

export async function getRun(id: string): Promise<RunRecord> {
  const response = await request<{ review: ServerRun }>(`/v1/reviews/${encodeURIComponent(id)}`);
  return toRunRecord(response.review);
}

export function requestReview(input: {
  repo: string;
  prNumber: number;
  reason?: string;
}): Promise<{ runId: string; status: string }> {
  return request('/v1/github/review', { method: 'POST', body: JSON.stringify(input) });
}

export function cancelRun(id: string): Promise<{ ok: boolean; status: string }> {
  return request(`/v1/reviews/${encodeURIComponent(id)}/cancel`, { method: 'POST', body: '{}' }).then(
    () => ({ ok: true, status: 'canceled' }),
  );
}

export function dismissFinding(id: string, reason: string): Promise<{ ok: boolean }> {
  return request(`/v1/findings/${encodeURIComponent(id)}/feedback`, {
    method: 'POST',
    body: JSON.stringify({ kind: 'dismissed', reason }),
  });
}

export function sendFeedback(
  id: string,
  signal: 'agree' | 'disagree' | 'false_positive',
): Promise<{ ok: boolean }> {
  const kind = signal === 'agree' ? 'accepted' : signal === 'false_positive' ? 'false_positive' : 'not_reproducible';
  return request(`/v1/findings/${encodeURIComponent(id)}/feedback`, {
    method: 'POST',
    body: JSON.stringify({ kind }),
  });
}

export async function getPrs(limit = 25): Promise<{ items: RunSummary[]; nextCursor: string | null }> {
  const response = await request<{ runs: ServerRun[] }>(`/v1/reviews?limit=${Math.min(limit, 100)}`);
  const items: RunSummary[] = response.runs.map((run) => ({
    id: run.id,
    repo: run.repo,
    prNumber: run.prNumber ?? 0,
    status: run.status,
    riskBand: run.result?.risk.band ?? null,
    checkConclusion: run.result?.checkConclusion ?? null,
    createdAt: run.createdAt,
  }));
  return { items, nextCursor: null };
}

// --- policy / settings / metrics ----------------------------------------

export async function getPolicy(): Promise<PolicyResponse> {
  const response = await request<{
    active: { version: number; body: ReviewPolicy } | null;
    defaultPolicy: ReviewPolicy;
  }>('/v1/policies');
  return {
    version: response.active?.version ?? 0,
    policy: response.active?.body ?? response.defaultPolicy,
  };
}

export async function savePolicy(policy: ReviewPolicy): Promise<PolicyResponse> {
  const response = await request<{ policy: { version: number; body: ReviewPolicy } }>('/v1/policies', {
    method: 'POST',
    body: JSON.stringify({ repoId: null, policy }),
  });
  return { version: response.policy.version, policy: response.policy.body };
}

export async function getSettings(): Promise<TenantSettings> {
  const response = await request<{ settings: TenantSettings }>('/v1/settings');
  return response.settings;
}

export async function saveSettings(settings: TenantSettings): Promise<TenantSettings> {
  const response = await request<{ settings: TenantSettings }>('/v1/settings', {
    method: 'PUT',
    body: JSON.stringify(settings),
  });
  return response.settings;
}

export function getMetrics(): Promise<MetricsOverview> {
  return request<MetricsOverview>('/v1/metrics/overview');
}

export function getSelfTest(): Promise<SelfTest> {
  return request<SelfTest>('/v1/selftest');
}

// --- demo ----------------------------------------------------------------

const DEMO_REPO = 'quorum-demo/shop-api';
const DEMO_DIFF = [
  'diff --git a/src/config.ts b/src/config.ts',
  'new file mode 100644',
  'index 0000000..1111111',
  '--- /dev/null',
  '+++ b/src/config.ts',
  '@@ -0,0 +1,3 @@',
  '+export const AWS_ACCESS_KEY_ID = "AKIA0000000000000000";',
  '+export const REGION = "us-east-1";',
  '+export const timeoutMs = 30000;',
  '',
].join('\n');

export function loadDemo(): Promise<DemoLoad> {
  return Promise.resolve({ tenantId: getTenant(), repo: DEMO_REPO, prNumber: 114, files: 1, prUrl: '' });
}

export async function runDemo(): Promise<{ runId: string; status: string }> {
  const created = await request<{ reviewId: string; status: string }>('/v1/reviews', {
    method: 'POST',
    body: JSON.stringify({
      source: 'api',
      repoFullName: DEMO_REPO,
      baseSha: 'demo-base',
      headSha: 'demo-head',
      diff: DEMO_DIFF,
    }),
  });
  return { runId: created.reviewId, status: created.status };
}

export async function getDemoStatus(): Promise<DemoStatus> {
  const runs = await getRuns({ limit: 5 });
  return { runs: runs.items, latest: runs.items[0] ?? null };
}

function isSettled(status: string): boolean {
  return status !== 'queued' && status !== 'running';
}

export async function waitForRun(id: string, attempts = 60): Promise<RunRecord> {
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    const run = await getRun(id);
    if (isSettled(run.status)) return run;
    await new Promise((resolve) => setTimeout(resolve, 700));
  }
  return getRun(id);
}

export async function waitForDemoRun(attempts = 60): Promise<DemoStatus> {
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    const status = await getDemoStatus();
    if (status.latest && isSettled(status.latest.status)) return status;
    await new Promise((resolve) => setTimeout(resolve, 700));
  }
  return getDemoStatus();
}
