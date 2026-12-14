import { describe, expect, it } from 'vitest';
import type { AuditEvent } from '@quorum/db';
import { auditEventsToCsv } from '../src/audit-export.js';

describe('auditEventsToCsv', () => {
  it('quotes fields, preserves JSON, and neutralizes spreadsheet formulas', () => {
    const event: AuditEvent = {
      id: 'event-1', tenantId: 'tenant-1', actorId: null, actorType: 'user',
      action: '=IMPORT("unsafe")', resourceType: 'workspace', resourceId: 'workspace,1',
      before: null, after: { note: 'line 1\nline 2' }, ip: null, userAgent: 'Quorum "test"',
      createdAt: '2026-01-01T00:00:00.000Z',
    };

    const csv = auditEventsToCsv([event]);

    expect(csv).toContain('"\'=IMPORT(""unsafe"")"');
    expect(csv).toContain('"workspace,1"');
    expect(csv).toContain('"{""note"":""line 1\\nline 2""}"');
    expect(csv).toContain('"Quorum ""test"""');
    expect(csv.split('\r\n')).toHaveLength(2);
  });
});
