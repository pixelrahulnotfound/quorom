import type { DemoLoad, DemoStatus } from './types';

export const API_URL = (import.meta.env.VITE_QUORUM_API_URL ?? 'http://localhost:8787').replace(/\/$/, '');
export const TENANT = import.meta.env.VITE_QUORUM_TENANT ?? 'demo-cloud';

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${API_URL}${path}`, {
    ...init,
    headers: {
      'content-type': 'application/json',
      'x-quorum-dev-tenant': TENANT,
      ...(init?.headers ?? {}),
    },
  });

  if (!response.ok) {
    let message = `Request failed (${response.status})`;
    try {
      const body = (await response.json()) as { error?: { message?: string } };
      message = body.error?.message ?? message;
    } catch {
      // keep the status message
    }
    throw new Error(message);
  }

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

export async function waitForRun(attempts = 40): Promise<DemoStatus> {
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    const status = await getDemoStatus();
    const latest = status.latest;
    if (latest && latest.status !== 'queued' && latest.status !== 'running') {
      return status;
    }
    await new Promise((resolve) => setTimeout(resolve, 700));
  }
  return getDemoStatus();
}
