import { describe, expect, it } from 'vitest';
import { parseDiff } from '../src/diff';
import { runDeterministicChecks } from '../src/deterministic';
import { DEFAULT_POLICY } from '../src/policy';
import { makeImpact, ORDERS_DIFF, PAYMENTS_DIFF, PR, SECRET_DIFF } from './fixtures';

describe('runDeterministicChecks', () => {
  const diff = parseDiff(`${ORDERS_DIFF}\n${SECRET_DIFF}\n${PAYMENTS_DIFF}`);
  const result = runDeterministicChecks({ pr: PR, diff, impact: makeImpact(), policy: DEFAULT_POLICY });

  it('flags removed symbols that still have callers (DET-1)', () => {
    const finding = result.findings.find((f) => f.title.includes('getOrder'));
    expect(finding).toBeDefined();
    expect(finding!.severity).toBe('blocker');
    expect(finding!.evidence.some((e) => e.kind === 'codegraph')).toBe(true);
  });

  it('flags committed secrets as blockers (DET-7)', () => {
    const finding = result.findings.find((f) => f.category === 'security');
    expect(finding).toBeDefined();
    expect(finding!.severity).toBe('blocker');
  });

  it('flags new exported symbols without tests (DET-4)', () => {
    const finding = result.findings.find((f) => f.title.includes('refundOrder'));
    expect(finding).toBeDefined();
    expect(finding!.severity).toBe('minor');
  });

  it('flags debug leftovers as nits (DET-8)', () => {
    const finding = result.findings.find((f) => f.title.includes('console.log'));
    expect(finding).toBeDefined();
    expect(finding!.severity).toBe('nit');
  });

  it('reports blast radius as a note, not a finding', () => {
    expect(result.notes.some((n) => n.includes('Blast radius'))).toBe(false);
  });
});
