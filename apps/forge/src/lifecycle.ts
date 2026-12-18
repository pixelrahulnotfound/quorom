import { randomBytes } from 'node:crypto';
import { asApp, route, webTrigger } from '@forge/api';
import { kvs } from '@forge/kvs';
import { remoteJson } from './remote';

export interface StoredTenant {
  tenantId: string;
  secretB64: string;
  relayUrl: string;
  siteUrl: string;
}

async function resolveSiteUrl(contextSiteUrl: string | undefined): Promise<string> {
  if (contextSiteUrl) return contextSiteUrl;
  try {
    const response = await asApp().requestJira(route`/rest/api/3/serverInfo`);
    if (response.ok) {
      const info = (await response.json()) as { baseUrl?: string };
      if (info.baseUrl) return info.baseUrl;
    }
    console.error('[quorum] serverInfo failed', response.status);
  } catch (error) {
    console.error('[quorum] serverInfo error', error instanceof Error ? error.message : String(error));
  }
  return '';
}

export async function onInstall(event: unknown): Promise<void> {
  const context = (event as { context?: { siteUrl?: string; cloudId?: string } })?.context;
  const siteUrl = await resolveSiteUrl(context?.siteUrl);
  console.log('[quorum] onInstall start', JSON.stringify({ siteUrl, cloudId: context?.cloudId }));
  const relayUrl = await webTrigger.getUrl('quorum-relay');
  console.log('[quorum] onInstall relayUrl', relayUrl);
  const secretB64 = randomBytes(32).toString('base64');
  let lastError: unknown = null;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      const result = await remoteJson<{ tenantId: string }>('/v1/forge/install', 'POST', {
        relayUrl,
        secretB64,
        siteUrl,
      });
      console.log('[quorum] onInstall remote ok', result.tenantId);
      const stored: StoredTenant = { tenantId: result.tenantId, secretB64, relayUrl, siteUrl };
      await kvs.set('tenant', stored);
      await kvs.delete('install_error');
      return;
    } catch (error) {
      lastError = error;
      console.error('[quorum] onInstall attempt failed', attempt, error instanceof Error ? error.message : String(error));
      await new Promise((resolve) => setTimeout(resolve, 500 * (attempt + 1)));
    }
  }
  await kvs.set('install_error', lastError instanceof Error ? lastError.message : 'Remote install failed');
  throw lastError;
}

export async function onUninstall(): Promise<void> {
  console.log('[quorum] onUninstall start');
  try {
    await remoteJson('/v1/forge/uninstall', 'POST', {});
  } finally {
    await kvs.delete('tenant');
  }
}

export async function housekeeping(): Promise<{ ok: boolean }> {
  return { ok: true };
}

export async function getStoredTenant(): Promise<StoredTenant | null> {
  return (await kvs.get('tenant')) as StoredTenant | null;
}
