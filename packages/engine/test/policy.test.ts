import { describe, expect, it } from 'vitest';
import { DEFAULT_POLICY, mergePolicyTightenOnly, policyPreset } from '../src/policy';

describe('mergePolicyTightenOnly', () => {
  it('never lets a repo file loosen org review', () => {
    const merged = mergePolicyTightenOnly(DEFAULT_POLICY, {
      levels: [{ level: 1, id: 'l1-peer', name: 'Peer', mode: 'skip', maxComments: 1 }],
      triggers: { riskAtLeast: 95, blastRadiusSymbols: 500, largeChangeLoc: 9999 },
      budgets: { commentBudget: 99, nitBudget: 99, maxChangedLoc: 9999, perRunCostCapUsd: 99 },
    });
    const l1 = merged.levels.find((l) => l.level === 1)!;
    expect(l1.mode).toBe('agent_review');
    expect(l1.maxComments).toBe(1);
    expect(merged.triggers.riskAtLeast).toBe(60);
    expect(merged.triggers.blastRadiusSymbols).toBe(40);
    expect(merged.triggers.largeChangeLoc).toBe(600);
    expect(merged.budgets.commentBudget).toBe(15);
    expect(merged.budgets.maxChangedLoc).toBe(1500);
  });

  it('unions sensitive paths and removes conflicting ignores', () => {
    const merged = mergePolicyTightenOnly(DEFAULT_POLICY, {
      triggers: { sensitivePaths: [{ glob: '**/ledger/**', weight: 100, forceLevel: 4 }] },
      ignore: { paths: ['**/ledger/**', '**/generated/**'] },
    });
    expect(merged.triggers.sensitivePaths.some((p) => p.glob === '**/ledger/**')).toBe(true);
    expect(merged.ignore.paths).not.toContain('**/ledger/**');
  });

  it('supports canned presets', () => {
    expect(policyPreset('strict').triggers.riskAtLeast).toBeLessThan(DEFAULT_POLICY.triggers.riskAtLeast);
    expect(policyPreset('light').levels.find((l) => l.level === 3)!.mode).toBe('skip');
  });
});
