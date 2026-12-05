import { randomBytes } from 'node:crypto';
import { webTrigger } from '@forge/api';
import { kvs } from '@forge/kvs';
import { remoteJson } from './remote';

export interface StoredTenant {
  tenantId: string;
  secretB64: string;
  relayUrl: string;
  siteUrl: string;
}

export async function onInstall(event: unknown): Promise<void> {
  const context = (event as { context?: { siteUrl?: string } })?.context;
  const relayUrl = await webTrigger.getUrl('quorum-relay');
  const secretB64 = randomBytes(32).toString('base64');
  const siteUrl = context?.siteUrl ?? '';
  let lastError: unknown = null;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      const result = await remoteJson<{ tenantId: string }>('/v1/forge/install', 'POST', {
        relayUrl,
        secretB64,
        siteUrl,
      });
      const stored: StoredTenant = { tenantId: result.tenantId, secretB64, relayUrl, siteUrl };
      await kvs.set('tenant', stored);
      await kvs.set('install_error', null);
      return;
    } catch (error) {
      lastError = error;
      await new Promise((resolve) => setTimeout(resolve, 500 * (attempt + 1)));
    }
  }
  await kvs.set('install_error', lastError instanceof Error ? lastError.message : 'Remote install failed');
  throw lastError;
}

export async function onUninstall(): Promise<void> {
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
