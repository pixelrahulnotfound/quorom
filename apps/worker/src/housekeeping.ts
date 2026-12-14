import type { Store } from '@quorum/db';
import { parseTenantSettings } from '@quorum/shared';
import { decryptSecretWithKeyring, encryptSecret, encryptionKeyring } from '@quorum/shared/server';

export interface PurgeTenantJob {
  action: 'purge-tenant';
  tenantId: string;
  requestId: string;
}

export async function processHousekeepingJob(store: Store, payload: unknown): Promise<boolean> {
  if (!payload || typeof payload !== 'object') return false;
  const job = payload as Partial<PurgeTenantJob>;
  if (job.action !== 'purge-tenant' || !job.tenantId || !job.requestId) return false;

  const request = await store.getDataDeletionRequest(job.tenantId, job.requestId);
  if (!request || request.status !== 'pending') return false;
  if (Date.parse(request.scheduledFor) > Date.now()) throw new Error('tenant deletion job ran before its scheduled date');

  await store.appendAudit({
    tenantId: job.tenantId,
    actorType: 'system',
    action: 'data.deletion_executed',
    resourceType: 'tenant',
    resourceId: job.tenantId,
    after: { requestId: request.id },
  });
  await store.purgeTenant(job.tenantId);
  return true;
}

export async function processRetentionSweep(store: Store, now = new Date()): Promise<{
  tenants: number;
  findings: number;
  sessions: number;
  exemplars: number;
}> {
  const tenantIds = await store.listActiveTenantIds();
  const total = { tenants: 0, findings: 0, sessions: 0, exemplars: 0 };

  for (const tenantId of tenantIds) {
    const settings = parseTenantSettings(await store.getTenantSettings(tenantId));
    const findingsBefore = new Date(now.getTime() - settings.retention.findingDays * 86_400_000);
    const exemplarsBefore = new Date(now.getTime() - settings.retention.exemplarDays * 86_400_000);
    const removed = await store.pruneTenantRetention(tenantId, findingsBefore, exemplarsBefore);
    total.tenants += 1;
    total.findings += removed.findings;
    total.sessions += removed.sessions;
    total.exemplars += removed.exemplars;
  }

  return total;
}

export async function processEncryptionKeyRotationSweep(
  store: Store,
  primaryKey: string,
  previousKeys: string,
): Promise<{ tenants: number; rotated: number; unreadable: number }> {
  const tenantIds = await store.listActiveTenantIds();
  const keys = encryptionKeyring(primaryKey, previousKeys);
  const total = { tenants: tenantIds.length, rotated: 0, unreadable: 0 };

  for (const tenantId of tenantIds) {
    const byok = await store.getByok(tenantId);
    if (!byok) continue;
    let plaintext: string;
    let keyIndex: number;
    try {
      ({ plaintext, keyIndex } = decryptSecretWithKeyring(byok.encryptedKey, keys));
    } catch {
      total.unreadable += 1;
      continue;
    }
    if (keyIndex === 0) continue;

    const rotated = await store.rotateByokKey(tenantId, byok.encryptedKey, encryptSecret(plaintext, primaryKey));
    if (rotated) total.rotated += 1;
  }

  return total;
}
