import type { ImpactReport, ReviewPolicy, TasteProfile } from '@quorum/shared';
import { parseTenantSettings } from '@quorum/shared';
import { DEFAULT_POLICY } from '../src/policy';
import type { Identity, OrgNode, ParsedDiff, PrMeta, ProfileRecord, ReviewInput } from '../src/types';
import { parseDiff } from '../src/diff';

export const ORDERS_DIFF = `diff --git a/src/orders.ts b/src/orders.ts
index 1111111..2222222 100644
--- a/src/orders.ts
+++ b/src/orders.ts
@@ -10,7 +10,9 @@ export function fetchOrder(id: string) {
   const order = db.get(id);
-  return order;
+  if (!order) return null;
+  return order;
 }
@@ -30,3 +32,4 @@ export function listOrders() {
   return orders;
 }
+export function refundOrder(id: string) { return db.refund(id); }
`;

export const SECRET_DIFF = `diff --git a/src/config.ts b/src/config.ts
index 3333333..4444444 100644
--- a/src/config.ts
+++ b/src/config.ts
@@ -1,3 +1,4 @@
 export const config = {
+  apiKey: "AKIAABCDEFGHIJKLMNOP",
   region: "us-east-1",
 };
`;

export const PAYMENTS_DIFF = `diff --git a/src/payments/refund.ts b/src/payments/refund.ts
new file mode 100644
index 0000000..5555555
--- /dev/null
+++ b/src/payments/refund.ts
@@ -0,0 +1,6 @@
+export function refund(orderId: string, amount: number) {
+  console.log("refunding", orderId);
+  return gateway.refund(orderId, amount);
+}
`;

export const PR: PrMeta = {
  id: 1,
  number: 114,
  title: 'SHOP-114 Add refund endpoint',
  body: 'Adds a refund endpoint for the payments service.',
  authorLogin: 'dev',
  state: 'open',
  baseRef: 'main',
  headRef: 'feature/refund-endpoint',
  baseSha: 'base123',
  headSha: 'head123',
  additions: 20,
  deletions: 5,
  changedFiles: 3,
  htmlUrl: 'https://github.com/quorum-demo/shop-api/pull/114',
  repoFullName: 'quorum-demo/shop-api',
  draft: false,
  labels: [],
  createdAt: '2026-12-10T10:00:00Z',
  updatedAt: '2026-12-10T10:00:00Z',
};

function taste(label: string, kind: 'person' | 'team' | 'org', rules: TasteProfile['rules'] = []): TasteProfile {
  return {
    schema: 'quorum.taste/1',
    subject: { kind, label },
    style: {
      strictness: 0.6,
      nitpickiness: 0.3,
      verbosity: 'balanced',
      tone: 'direct',
      asksQuestions: 0.3,
      suggestsPatches: 0.3,
      praise: 0.1,
    },
    rules,
    blockers: [],
    peeves: [],
    neverFlag: [],
    provenance: { commentCount: 0, repos: [], from: '', to: '', minedAt: '', model: 'test' },
  };
}

const rule = (id: string, category: TasteProfile['rules'][number]['category'], statement: string) => ({
  id,
  category,
  statement,
  defaultSeverity: 'major' as const,
  confidence: 0.8,
  frequency: 2,
  status: 'active' as const,
  evidence: [{ url: 'https://example.invalid/1', excerpt: 'example', date: '2026-01-01' }],
});

export const IDENTITIES: Identity[] = [
  { id: 'id-dev', githubLogin: 'dev', displayName: 'Dev Patel', isBot: false, linkStatus: 'confirmed' },
  { id: 'id-maya', githubLogin: 'maya', displayName: 'Maya Chen', isBot: false, linkStatus: 'confirmed' },
  { id: 'id-sam', githubLogin: 'sam', displayName: 'Sam Ortiz', isBot: false, linkStatus: 'confirmed' },
];

export const PROFILES: ProfileRecord[] = [
  {
    id: 'profile-sam',
    scope: 'person',
    ownerIdentityId: 'id-sam',
    name: 'Sam Ortiz',
    consentStatus: 'granted',
    displayMode: 'role',
    activeVersionId: 'pv-sam-1',
    activeVersion: 1,
    body: taste('Sam Ortiz', 'person', [rule('sam-errors', 'error-handling', 'Check error returns and add tests for failures.')]),
  },
  {
    id: 'profile-maya',
    scope: 'person',
    ownerIdentityId: 'id-maya',
    name: 'Maya Chen',
    consentStatus: 'granted',
    displayMode: 'role',
    activeVersionId: 'pv-maya-1',
    activeVersion: 1,
    body: taste('Maya Chen', 'person', [rule('maya-design', 'design', 'Keep API contracts consistent and scoped.')]),
  },
  {
    id: 'profile-team',
    scope: 'team',
    name: 'Checkout house style',
    consentStatus: 'none',
    displayMode: 'role',
    activeVersionId: 'pv-team-1',
    activeVersion: 1,
    body: taste('Checkout house style', 'team', [rule('team-tests', 'testing', 'New behavior needs a focused test.')]),
  },
  {
    id: 'profile-guild',
    scope: 'team',
    name: 'Security Guild',
    consentStatus: 'none',
    displayMode: 'role',
    activeVersionId: 'pv-guild-1',
    activeVersion: 1,
    body: taste('Security Guild', 'team', [rule('guild-authz', 'security', 'Validate input and never commit secrets.')]),
  },
  {
    id: 'profile-org',
    scope: 'org',
    name: 'Org house style',
    consentStatus: 'none',
    displayMode: 'role',
    activeVersionId: 'pv-org-1',
    activeVersion: 1,
    body: taste('Org house style', 'org', []),
  },
];

export const NODES: OrgNode[] = [
  { id: 'org-root', type: 'team', name: 'Quorum Demo', parentId: null },
  { id: 'team-checkout', type: 'team', name: 'Checkout', parentId: 'org-root', profileId: 'profile-team' },
  { id: 'node-dev', type: 'person', name: 'Dev Patel', parentId: 'team-checkout', identityId: 'id-dev' },
  {
    id: 'node-maya',
    type: 'person',
    name: 'Maya Chen',
    parentId: 'team-checkout',
    identityId: 'id-maya',
    profileId: 'profile-maya',
    attrs: { lastAssignedAt: '2026-01-01T00:00:00Z' },
  },
  {
    id: 'node-sam',
    type: 'person',
    name: 'Sam Ortiz',
    parentId: 'team-checkout',
    identityId: 'id-sam',
    profileId: 'profile-sam',
    attrs: { lastAssignedAt: '2026-06-01T00:00:00Z' },
  },
  { id: 'guild-security', type: 'team', name: 'Security Guild', parentId: 'org-root', profileId: 'profile-guild' },
];

export function makeImpact(overrides: Partial<ImpactReport> = {}): ImpactReport {
  return {
    changedSymbols: [
      {
        id: 'sym-getOrder',
        name: 'getOrder',
        kind: 'function',
        path: 'src/orders.ts',
        exported: true,
        change: 'removed',
      },
      {
        id: 'sym-refund',
        name: 'refundOrder',
        kind: 'function',
        path: 'src/orders.ts',
        exported: true,
        change: 'added',
      },
    ],
    callersOutsideDiff: [
      {
        symbol: 'getOrder',
        callers: [{ name: 'getOrder', path: 'src/cart.ts', line: 22 }],
      },
    ],
    impactedSymbolCount: 6,
    impactedFiles: ['src/cart.ts', 'src/checkout.ts'],
    crossModuleEdges: 2,
    publicApiChanged: true,
    affectedTests: ['test/orders.test.ts'],
    testsInDiff: [],
    notable: ['getOrder removed', 'refundOrder added'],
    truncated: false,
    tool: { name: 'fixture', version: '1' },
    durationMs: 1,
    ...overrides,
  };
}

export function makeInput(overrides: Partial<ReviewInput> = {}): ReviewInput {
  const diff: ParsedDiff = parseDiff(`${ORDERS_DIFF}\n${SECRET_DIFF}\n${PAYMENTS_DIFF}`);
  const policy: ReviewPolicy = structuredClone(DEFAULT_POLICY);
  return {
    runId: 'run-1',
    tenantId: 'tenant-1',
    pr: PR,
    diff,
    codeowners: `* @dev\nsrc/payments/ @maya\n`,
    repoPolicy: null,
    orgPolicy: policy,
    org: { nodes: NODES, identities: IDENTITIES, profiles: PROFILES },
    impact: makeImpact(),
    primer: null,
    context: null,
    contextDegraded: false,
    settings: parseTenantSettings({ llm: { enabled: false }, deepwiki: { enabled: false } }),
    llmEnabled: false,
    priorFindings: [],
    humanComments: [],
    novelty: 30,
    ...overrides,
  };
}
