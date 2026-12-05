import { describe, expect, it } from 'vitest';
import { diffLoc, isInsideHunk, isTrivialChange, parseDiff } from '../src/diff';
import { ORDERS_DIFF } from './fixtures';

describe('parseDiff', () => {
  it('parses files, hunks and line numbers', () => {
    const diff = parseDiff(ORDERS_DIFF);
    expect(diff.files).toHaveLength(1);
    const file = diff.files[0]!;
    expect(file.path).toBe('src/orders.ts');
    expect(file.additions).toBe(3);
    expect(file.deletions).toBe(1);
    expect(file.hunks).toHaveLength(2);
    expect(file.hunks[0]!.newStart).toBe(10);
    expect(file.hunks[0]!.enclosingSymbol).toContain('fetchOrder');
  });

  it('detects line ranges inside hunks', () => {
    const diff = parseDiff(ORDERS_DIFF);
    expect(isInsideHunk(diff, 'src/orders.ts', 11, 11)).toBe(true);
    expect(isInsideHunk(diff, 'src/orders.ts', 999, 999)).toBe(false);
    expect(isInsideHunk(diff, 'src/other.ts', 11, 11)).toBe(false);
  });

  it('computes changed LOC excluding ignored paths', () => {
    const diff = parseDiff(ORDERS_DIFF);
    expect(diffLoc(diff).loc).toBe(4);
    expect(diffLoc(diff, ['src/**']).loc).toBe(0);
  });

  it('classifies docs-only and formatting-only changes as trivial', () => {
    const docs = parseDiff(`diff --git a/README.md b/README.md
--- a/README.md
+++ b/README.md
@@ -1,1 +1,2 @@
 # Quorum
+More docs.
`);
    expect(isTrivialChange(docs, []).trivial).toBe(true);

    const formatting = parseDiff(`diff --git a/src/a.ts b/src/a.ts
--- a/src/a.ts
+++ b/src/a.ts
@@ -1,2 +1,2 @@
-const a = 1;
+const a   = 1;
`);
    expect(isTrivialChange(formatting, []).trivial).toBe(true);
  });
});
