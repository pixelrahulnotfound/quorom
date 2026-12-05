import { describe, expect, it } from 'vitest';
import { DEFAULT_POLICY } from '../src/policy';
import { codeownersOwnersForPath, evaluateEscalation, parseCodeowners, resolveChain } from '../src/chain';
import { parseDiff } from '../src/diff';
import { computeRisk } from '../src/risk';
import { IDENTITIES, makeImpact, NODES, ORDERS_DIFF, PAYMENTS_DIFF, PR, PROFILES, SECRET_DIFF } from './fixtures';

const codeowners = `* @dev\nsrc/payments/ @maya\n`;

describe('CODEOWNERS', () => {
  it('uses the last matching pattern', () => {
    const rules = parseCodeowners(codeowners);
    expect(codeownersOwnersForPath(rules, 'src/orders.ts')).toEqual(['@dev']);
    expect(codeownersOwnersForPath(rules, 'src/payments/refund.ts')).toEqual(['@maya']);
  });
});

describe('resolveChain', () => {
  const diff = parseDiff(`${ORDERS_DIFF}\n${SECRET_DIFF}\n${PAYMENTS_DIFF}`);
  const impact = makeImpact();
  const risk = computeRisk({ diff, ignorePaths: [], sensitivePaths: DEFAULT_POLICY.triggers.sensitivePaths, impact });
  const chain = resolveChain({
    policy: DEFAULT_POLICY,
    pr: PR,
    diff,
    impact,
    risk,
    org: { nodes: NODES, identities: IDENTITIES, profiles: PROFILES },
    codeowners,
    displayMode: 'role',
  });

  it('resolves one persona per policy level', () => {
    expect(chain.map((c) => c.level)).toEqual([1, 2, 3, 4]);
  });

  it('picks the least-recently-assigned peer and the team lead', () => {
    expect(chain[0]!.profileVersionId).toBe('pv-maya-1');
    expect(chain[1]!.profileVersionId).toBe('pv-team-1');
    expect(chain[3]!.profileVersionId).toBe('pv-guild-1');
  });

  it('uses role labels by default and never impersonates a human', () => {
    expect(chain[0]!.displayLabel).toContain('persona');
    expect(chain[0]!.displayLabel).not.toContain("'s documented");
  });
});

describe('evaluateEscalation', () => {
  const diff = parseDiff(`${ORDERS_DIFF}\n${PAYMENTS_DIFF}`);
  const impact = makeImpact();
  const risk = computeRisk({ diff, ignorePaths: [], sensitivePaths: DEFAULT_POLICY.triggers.sensitivePaths, impact });

  it('forces the guild level for sensitive payment paths', () => {
    const guild = resolveChain({
      policy: DEFAULT_POLICY,
      pr: PR,
      diff,
      impact,
      risk,
      org: { nodes: NODES, identities: IDENTITIES, profiles: PROFILES },
      codeowners,
      displayMode: 'role',
    })[3]!;
    const result = evaluateEscalation({
      policy: DEFAULT_POLICY,
      level: guild,
      risk,
      diff,
      impact,
      changedLoc: 20,
      priorFindings: [],
      trivial: false,
    });
    expect(result.enter).toBe(true);
    expect(result.reasons).toContain('forced_sensitive_path');
  });
});
