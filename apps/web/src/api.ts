import type {
  DemoLoad,
  DemoStatus,
  MetricsOverview,
  PolicyResponse,
  ReviewPolicy,
  RunRecord,
  RunSummary,
  SelfTest,
  TenantSettings,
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
    headers: {
      'content-type': 'application/json',
      'x-quorum-dev-tenant': getTenant(),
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

export function loadDemo(): Promise<DemoLoad> {
  return request<DemoLoad>('/v1/demo/load', { method: 'POST', body: '{}' });
}

export function runDemo(): Promise<{ runId: string; status: string }> {
  return request('/v1/demo/run', { method: 'POST', body: '{}' });
}

export function getDemoStatus(): Promise<DemoStatus> {
  return request<DemoStatus>('/v1/demo/status');
}

export function getRuns(params?: { status?: string; limit?: number; repo?: string }): Promise<{
  items: RunRecord[];
  nextCursor: string | null;
}> {
  const query = new URLSearchParams();
  if (params?.status) query.set('status', params.status);
  if (params?.limit) query.set('limit', String(params.limit));
  if (params?.repo) query.set('repo', params.repo);
  const suffix = query.toString();
  return request(`/v1/runs${suffix ? `?${suffix}` : ''}`);
}

export function getRun(id: string): Promise<RunRecord> {
  return request<RunRecord>(`/v1/runs/${encodeURIComponent(id)}`);
}

export function requestReview(input: {
  repo: string;
  prNumber: number;
  reason?: string;
}): Promise<{ runId: string; status: string }> {
  return request('/v1/runs', { method: 'POST', body: JSON.stringify(input) });
}

export function cancelRun(id: string): Promise<{ ok: boolean; status: string }> {
  return request(`/v1/runs/${encodeURIComponent(id)}/cancel`, { method: 'POST', body: '{}' });
}

export function dismissFinding(id: string, reason: string): Promise<{ ok: boolean }> {
  return request(`/v1/findings/${encodeURIComponent(id)}/dismiss`, {
    method: 'POST',
    body: JSON.stringify({ reason }),
  });
}

export function sendFeedback(
  id: string,
  signal: 'agree' | 'disagree' | 'false_positive',
): Promise<{ ok: boolean }> {
  return request(`/v1/findings/${encodeURIComponent(id)}/feedback`, {
    method: 'POST',
    body: JSON.stringify({ signal }),
  });
}

export function getPrs(limit = 25): Promise<{ items: RunSummary[]; nextCursor: string | null }> {
  return request(`/v1/prs?limit=${limit}`);
}

export function getPolicy(): Promise<PolicyResponse> {
  return request<PolicyResponse>('/v1/policy');
}

export function savePolicy(policy: ReviewPolicy): Promise<PolicyResponse> {
  return request<PolicyResponse>('/v1/policy', {
    method: 'PUT',
    body: JSON.stringify({ repoId: null, policy }),
  });
}

export function getSettings(): Promise<TenantSettings> {
  return request<TenantSettings>('/v1/settings');
}

export function saveSettings(settings: TenantSettings): Promise<TenantSettings> {
  return request<TenantSettings>('/v1/settings', {
    method: 'PUT',
    body: JSON.stringify(settings),
  });
}

export function getMetrics(): Promise<MetricsOverview> {
  return request<MetricsOverview>('/v1/metrics/overview');
}

export function getSelfTest(): Promise<SelfTest> {
  return request<SelfTest>('/v1/selftest');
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
