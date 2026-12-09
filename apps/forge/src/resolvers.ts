import Resolver from '@forge/resolver';
import { remoteJson } from './remote';

const resolver = new Resolver();

resolver.define('getSetupStatus', async () => {
  try {
    const selftest = await remoteJson('/v1/selftest', 'GET');
    return { connected: true, selftest };
  } catch (error) {
    return { connected: false, error: error instanceof Error ? error.message : 'Remote unavailable' };
  }
});

resolver.define('runSelfTest', async () => {
  try {
    return await remoteJson('/v1/selftest', 'GET');
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : 'Remote unavailable' };
  }
});

resolver.define('getPrs', async () => {
  return remoteJson('/v1/prs', 'GET');
});

resolver.define('getRuns', async (request) => {
  const payload = (request.payload ?? {}) as { limit?: number; status?: string };
  const params = new URLSearchParams();
  if (payload.limit) params.set('limit', String(payload.limit));
  if (payload.status) params.set('status', payload.status);
  return remoteJson(`/v1/runs?${params.toString()}`, 'GET');
});

resolver.define('getRun', async (request) => {
  const payload = request.payload as { id?: string };
  if (!payload?.id) throw new Error('id is required');
  return remoteJson(`/v1/runs/${encodeURIComponent(payload.id)}`, 'GET');
});

resolver.define('requestReview', async (request) => {
  return remoteJson('/v1/runs', 'POST', request.payload ?? {});
});

resolver.define('getPolicy', async () => {
  return remoteJson('/v1/policy', 'GET');
});

resolver.define('savePolicy', async (request) => {
  return remoteJson('/v1/policy', 'PUT', request.payload ?? {});
});

resolver.define('getSettings', async () => {
  return remoteJson('/v1/settings', 'GET');
});

resolver.define('saveSettings', async (request) => {
  return remoteJson('/v1/settings', 'PUT', request.payload ?? {});
});

resolver.define('getMetrics', async () => {
  return remoteJson('/v1/metrics/overview', 'GET');
});

resolver.define('loadDemo', async () => {
  return remoteJson('/v1/demo/load', 'POST', {});
});

resolver.define('runDemo', async () => {
  return remoteJson('/v1/demo/run', 'POST', {});
});

resolver.define('demoStatus', async () => {
  return remoteJson('/v1/demo/status', 'GET');
});

resolver.define('getIssueReviews', async () => {
  const status = await remoteJson<{
    runs: Array<{
      id: string;
      repo: string;
      prNumber: number;
      status: string;
      result: {
        risk?: { band?: string };
        checkConclusion?: string;
        findings?: unknown[];
      } | null;
    }>;
  }>('/v1/demo/status', 'GET');

  const items = (status.runs ?? []).slice(0, 10).map((run) => ({
    id: run.id,
    repo: run.repo,
    prNumber: run.prNumber,
    status: run.status,
    riskBand: run.result?.risk?.band ?? null,
    checkConclusion: run.result?.checkConclusion ?? null,
    findings: run.result?.findings?.length ?? 0,
  }));

  return { items };
});

export const uiResolver = resolver.getDefinitions();
