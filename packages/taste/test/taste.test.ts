import { describe, expect, it } from 'vitest';
import {
  TasteProfileSchema,
  assembleTastePrompt,
  assertPublishable,
  boundedSeverity,
  distill,
  evaluate,
  filterComments,
  rankRules,
  type MinedCommentLike,
  type TasteRule,
} from '../src/index.js';

function comment(overrides: Partial<MinedCommentLike>): MinedCommentLike {
  return {
    id: String(Math.random()),
    body: 'Please add a test for this branch because the coverage is missing.',
    author: 'alice',
    path: 'src/a.ts',
    createdAt: '2026-01-01T00:00:00.000Z',
    url: 'https://example.test/c/1',
    language: 'ts',
    ...overrides,
  };
}

describe('taste mining', () => {
  it('filters bots, noise, short comments, and near-duplicates', () => {
    const filtered = filterComments([
      comment({ id: '1', body: 'Please add a test for this branch.' }),
      comment({ id: '2', body: 'Please add a test for this branch.', author: 'bob' }),
      comment({ id: '3', body: 'lgtm' }),
      comment({ id: '4', body: 'short' }),
      comment({ id: '5', body: 'A bot comment that is long enough to pass.', isBot: true }),
    ]);
    expect(filtered.map((c) => c.id)).toEqual(['1']);
  });

  it('distills candidate rules with evidence and confidence', () => {
    const { rules, exemplars } = distill([
      comment({ id: '1', body: 'Please add a unit test for the retry path in this handler.' }),
      comment({ id: '2', body: 'Add a test for the retry path when the provider fails.' }),
    ]);
    expect(rules).toHaveLength(1);
    expect(rules[0]!.status).toBe('candidate');
    expect(rules[0]!.category).toBe('tests');
    expect(rules[0]!.evidence.length).toBeGreaterThanOrEqual(2);
    expect(rules[0]!.ownerApproved).toBe(false);
    expect(rules[0]!.confidence).toBeGreaterThan(0.25);
    expect(exemplars).toHaveLength(1);
  });
});

describe('taste ranking and bounds', () => {
  const rules: TasteRule[] = [
    { id: 'a', category: 'security', statement: 'Never log secrets.', defaultSeverity: 'blocker', confidence: 0.9, frequency: 5, status: 'active', evidence: [{ kind: 'comment', ref: 'x' }], ownerApproved: true },
    { id: 'b', category: 'readability', statement: 'Prefer early returns.', defaultSeverity: 'nit', confidence: 0.6, frequency: 2, status: 'candidate', evidence: [{ kind: 'comment', ref: 'y' }], ownerApproved: false },
    { id: 'c', category: 'style', statement: 'Use two spaces.', defaultSeverity: 'nit', confidence: 0.4, frequency: 1, status: 'disabled', evidence: [], ownerApproved: false },
  ];

  it('ranks by confidence and applicability and omits disabled rules', () => {
    const ranked = rankRules(rules, { language: 'ts', paths: ['src/a.ts'], changeTypes: ['feature'] });
    expect(ranked.map((r) => r.id)).toContain('a');
    expect(ranked.map((r) => r.id)).not.toContain('c');
  });

  it('bounds severity shifts to one step and refuses taste-only blockers', () => {
    expect(boundedSeverity('minor', 'blocker', true)).toBe('major');
    expect(boundedSeverity('minor', 'blocker', false)).toBe('major');
    expect(boundedSeverity('major', 'blocker', true)).toBe('blocker');
    expect(boundedSeverity('major', 'unknown' as never, true)).toBe('major');
  });

  it('assembles a token-bounded prompt', () => {
    const prompt = assembleTastePrompt({
      profile: { subject: { label: 'L2 · Tech lead' }, displayMode: 'role', style: { verbosity: 'balanced', tone: 'direct', asksQuestions: 0.2, suggestsPatches: 0.4 }, suppressions: [{ statement: 'Do not flag formatting.', reason: 'Formatted by tooling.' }] },
      rules,
      exemplars: [{ id: 'e', body: 'Prefer early returns.', category: 'readability', evidence: [] }],
      context: { language: 'ts', paths: ['src/a.ts'], changeTypes: ['feature'] },
      budget: { maxChars: 500, maxRules: 1 },
    });
    expect(prompt).toContain('TASTE PROFILE');
    expect(prompt.length).toBeLessThanOrEqual(500);
  });
});

describe('taste governance', () => {
  it('requires consent for person-scoped profiles', () => {
    const profile = TasteProfileSchema.parse({
      schema: 'quorum.taste/2',
      id: 'p1',
      tenantId: 't1',
      subject: { kind: 'person', id: 'u1', label: 'Alice' },
      scope: 'person',
      consent: { status: 'requested' },
      visibility: 'private-owner',
      displayMode: 'role',
      version: 1,
      status: 'draft',
      focus: ['correctness'],
      rules: [],
      suppressions: [],
      style: { verbosity: 'terse', tone: 'direct', asksQuestions: 0, suggestsPatches: 0 },
      exemplars: [],
      provenance: { sources: ['history'], commentCount: 0, repos: [], from: '2025-01-01', to: '2026-01-01', minedAt: '2026-01-01T00:00:00.000Z', model: 'fast' },
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    });
    expect(() => assertPublishable(profile)).toThrow(/consent/);
  });

  it('computes agreement and false-positive rate', () => {
    const report = evaluate(
      [
        { path: 'a.ts', line: 10, category: 'tests', severity: 'minor' },
        { path: 'b.ts', line: 20, category: 'style', severity: 'nit', dismissed: true },
      ],
      [{ path: 'a.ts', line: 12, category: 'tests' }],
    );
    expect(report.matched).toBe(1);
    expect(report.agreement).toBe(1);
    expect(report.falsePositiveRate).toBe(0.5);
  });
});
