import { describe, expect, it } from 'vitest';
import type { DataDeletionRequest, Store } from '@quorum/db';
import { decryptSecret, encryptSecret } from '@quorum/shared/server';
import { processEncryptionKeyRotationSweep, processHousekeepingJob, processRetentionSweep } from '../src/housekeeping.js';

const deletionRequest: DataDeletionRequest = {
  id: 'delete-1',
  tenantId: 'tenant-1',
  requestedBy: 'user-1',
  status: 'pending',
  note: null,
  createdAt: '2026-01-01T00:00:00.000Z',
  scheduledFor: '2026-01-02T00:00:00.000Z',
  completedAt: null,
};

describe('housekeeping', () => {
  it('purges a tenant only when its deletion request is due and pending', async () => {
    let purged = false;
    let audited = false;
    const store = {
      getDataDeletionRequest: async () => deletionRequest,
      appendAudit: async () => { audited = true; },
      purgeTenant: async () => { purged = true; },
    } as unknown as Store;

    expect(await processHousekeepingJob(store, { action: 'purge-tenant', tenantId: deletionRequest.tenantId, requestId: deletionRequest.id })).toBe(true);
    expect(audited).toBe(true);
    expect(purged).toBe(true);
  });

  it('does not purge when a request was canceled or is missing', async () => {
    let purged = false;
    const store = {
      getDataDeletionRequest: async () => ({ ...deletionRequest, status: 'cancelled' }),
      purgeTenant: async () => { purged = true; },
    } as unknown as Store;

    expect(await processHousekeepingJob(store, { action: 'purge-tenant', tenantId: deletionRequest.tenantId, requestId: deletionRequest.id })).toBe(false);
    expect(await processHousekeepingJob(store, { action: 'other', tenantId: deletionRequest.tenantId, requestId: deletionRequest.id })).toBe(false);
    expect(purged).toBe(false);
  });

  it('fails an early purge job so the durable queue can retry it', async () => {
    const store = {
      getDataDeletionRequest: async () => ({ ...deletionRequest, scheduledFor: '2999-01-01T00:00:00.000Z' }),
    } as unknown as Store;
    await expect(processHousekeepingJob(store, { action: 'purge-tenant', tenantId: deletionRequest.tenantId, requestId: deletionRequest.id })).rejects.toThrow('before its scheduled date');
  });

  it('applies each tenant retention window during the daily sweep', async () => {
    const cutoffs: Array<{ tenantId: string; findingsBefore: Date; exemplarsBefore: Date }> = [];
    const store = {
      listActiveTenantIds: async () => ['tenant-a', 'tenant-b'],
      getTenantSettings: async (tenantId: string) => tenantId === 'tenant-a'
        ? { retention: { findingDays: 2, exemplarDays: 10 } }
        : { retention: { findingDays: 5, exemplarDays: 20 } },
      pruneTenantRetention: async (tenantId: string, findingsBefore: Date, exemplarsBefore: Date) => {
        cutoffs.push({ tenantId, findingsBefore, exemplarsBefore });
        return { findings: 2, sessions: 1, exemplars: 3 };
      },
    } as unknown as Store;
    const now = new Date('2026-12-13T00:00:00.000Z');

    const summary = await processRetentionSweep(store, now);
    expect(summary).toEqual({ tenants: 2, findings: 4, sessions: 2, exemplars: 6 });
    expect(cutoffs[0]).toEqual({
      tenantId: 'tenant-a',
      findingsBefore: new Date('2026-12-11T00:00:00.000Z'),
      exemplarsBefore: new Date('2026-12-03T00:00:00.000Z'),
    });
    expect(cutoffs[1]).toEqual({
      tenantId: 'tenant-b',
      findingsBefore: new Date('2026-12-08T00:00:00.000Z'),
      exemplarsBefore: new Date('2026-11-23T00:00:00.000Z'),
    });
  });

  it('rotates old BYOK ciphertext to the primary key and audits the update', async () => {
    const previousKey = 'previous-key-for-housekeeping-test-32';
    const primaryKey = 'primary-key-for-housekeeping-test-32x';
    const secrets = new Map([
      ['tenant-old', { tenantId: 'tenant-old', provider: 'openai', encryptedKey: encryptSecret('old-provider-key', previousKey), model: 'gpt-test', baseUrl: null, updatedBy: 'user-1', updatedAt: '2026-01-01T00:00:00.000Z' }],
      ['tenant-current', { tenantId: 'tenant-current', provider: 'anthropic', encryptedKey: encryptSecret('current-provider-key', primaryKey), model: null, baseUrl: null, updatedBy: null, updatedAt: '2026-01-01T00:00:00.000Z' }],
    ]);
    let auditedRotations = 0;
    const store = {
      listActiveTenantIds: async () => [...secrets.keys()],
      getByok: async (tenantId: string) => secrets.get(tenantId) ?? null,
      rotateByokKey: async (tenantId: string, previousCiphertext: string, encryptedKey: string) => {
        const current = secrets.get(tenantId);
        if (!current || current.encryptedKey !== previousCiphertext) return false;
        secrets.set(tenantId, { ...current, encryptedKey });
        auditedRotations += 1;
        return true;
      },
    } as unknown as Store;

    const result = await processEncryptionKeyRotationSweep(store, primaryKey, previousKey);

    expect(result).toEqual({ tenants: 2, rotated: 1, unreadable: 0 });
    expect(decryptSecret(secrets.get('tenant-old')!.encryptedKey, primaryKey)).toBe('old-provider-key');
    expect(decryptSecret(secrets.get('tenant-current')!.encryptedKey, primaryKey)).toBe('current-provider-key');
    expect(auditedRotations).toBe(1);
  });
});
