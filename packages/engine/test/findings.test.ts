import { describe, expect, it } from 'vitest';
import type { Finding, FindingDraft } from '@quorum/shared';
import { parseDiff } from '../src/diff';
import { applyBudget, dedupeAcrossLevels, fingerprintFor, groundFindings, materializeFindings } from '../src/findings';
import { DEFAULT_POLICY } from '../src/policy';
import { ORDERS_DIFF } from './fixtures';

const diff = parseDiff(ORDERS_DIFF);

const draft = (overrides: Partial<FindingDraft> = {}): FindingDraft => ({
  category: 'correctness',
  severity: 'major',
  confidence: 0.8,
  path: 'src/orders.ts',
  lineStart: 11,
  lineEnd: 11,
  side: 'RIGHT',
  title: 'Missing null check',
  body: 'The order may be null.',
  evidence: [{ kind: 'diff', ref: 'H1' }],
  ...overrides,
});

describe('findings', () => {
  it('fingerprints stably across runs', () => {
    const a = fingerprintFor(draft(), diff);
    const b = fingerprintFor(draft({ body: 'different body' }), diff);
    expect(a).toBe(b);
  });

  it('drops findings outside the diff hunks', () => {
    const { kept, dropped } = groundFindings([draft({ lineStart: 999, lineEnd: 999 })], {
      diff,
      factIds: new Set(['H1']),
    });
    expect(kept).toHaveLength(0);
    expect(dropped[0]!.reason).toContain('outside');
  });

  it('drops unknown evidence refs and weak evidence for major findings', () => {
    const unknown = groundFindings([draft({ evidence: [{ kind: 'diff', ref: 'H99' }] })], {
      diff,
      factIds: new Set(['H1']),
    });
    expect(unknown.kept).toHaveLength(0);

    const weak = groundFindings([draft({ evidence: [{ kind: 'exemplar', ref: 'X1' }] })], {
      diff,
      factIds: new Set(['X1']),
    });
    expect(weak.kept).toHaveLength(0);
  });

  it('keeps the lowest level when the same finding repeats', () => {
    const findings = materializeFindings([draft(), draft()], {
      level: 1,
      personaLabel: 'L1',
      origin: 'llm',
      diff,
    });
    const l2 = { ...findings[0]!, id: 'other', level: 2 };
    const deduped = dedupeAcrossLevels([...findings, l2]);
    expect(deduped).toHaveLength(1);
    expect(deduped[0]!.level).toBe(1);
  });

  it('enforces comment and nit budgets', () => {
    const findings: Finding[] = [];
    for (let i = 0; i < 20; i += 1) {
      findings.push({
        ...draft({ title: `Issue ${i}` }),
        id: `id-${i}`,
        fingerprint: `fp-${i}`,
        level: 1,
        personaLabel: 'L1',
        origin: 'deterministic',
        status: 'open',
      });
    }
    for (let i = 0; i < 10; i += 1) {
      findings.push({
        ...draft({ title: `Nit ${i}`, severity: 'nit' }),
        id: `nit-${i}`,
        fingerprint: `nitfp-${i}`,
        level: 1,
        personaLabel: 'L1',
        origin: 'deterministic',
        status: 'open',
      });
    }
    const budgeted = applyBudget(findings, DEFAULT_POLICY);
    expect(budgeted.kept.length).toBeLessThanOrEqual(DEFAULT_POLICY.budgets.commentBudget);
    expect(budgeted.overflow).toBeGreaterThan(0);
  });
});
