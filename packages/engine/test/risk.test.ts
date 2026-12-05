import { describe, expect, it } from 'vitest';
import { parseDiff } from '../src/diff';
import { computeRisk } from '../src/risk';
import { makeImpact } from './fixtures';

const SENSITIVE = [
  { glob: '**/payments/**', weight: 100, forceLevel: 4 as const },
  { glob: '**/auth/**', weight: 100, forceLevel: 4 as const },
];

describe('computeRisk', () => {
  it('produces a bounded score with weighted components', () => {
    const diff = parseDiff(`diff --git a/src/payments/refund.ts b/src/payments/refund.ts
new file mode 100644
--- /dev/null
+++ b/src/payments/refund.ts
@@ -0,0 +1,8 @@
+export function refund(id: string) {
+  if (!id) { throw new Error("missing"); }
+  for (let i = 0; i < 2; i++) { console.log(i); }
+  return id;
+}
`);
    const risk = computeRisk({ diff, ignorePaths: [], sensitivePaths: SENSITIVE, impact: makeImpact() });
    expect(risk.score).toBeGreaterThanOrEqual(0);
    expect(risk.score).toBeLessThanOrEqual(100);
    expect(risk.components.sensitivity).toBe(100);
    expect(risk.topFactors.length).toBe(3);
    expect(['low', 'medium', 'high', 'critical']).toContain(risk.band);
  });

  it('caps trivial changes at 10', () => {
    const diff = parseDiff(`diff --git a/README.md b/README.md
--- a/README.md
+++ b/README.md
@@ -1,1 +1,2 @@
 # Quorum
+More docs.
`);
    const risk = computeRisk({ diff, ignorePaths: [], sensitivePaths: SENSITIVE, impact: null });
    expect(risk.score).toBeLessThanOrEqual(10);
    expect(risk.band).toBe('low');
  });
});
