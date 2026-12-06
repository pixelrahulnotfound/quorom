import { z } from 'zod';

export const CATEGORIES = [
  'correctness',
  'security',
  'api-contract',
  'performance',
  'data-migration',
  'concurrency',
  'observability',
  'tests',
  'readability',
  'naming',
  'docs',
  'dependencies',
  'architecture',
  'style',
] as const;

export const CategorySchema = z.enum(CATEGORIES);
export const SeveritySchema = z.enum(['blocker', 'major', 'minor', 'nit']);

export const EvidenceRefSchema = z.object({
  kind: z.enum(['comment', 'doc', 'lint', 'adr', 'policy', 'link']),
  ref: z.string().min(1).max(500),
  excerpt: z.string().max(600).optional(),
  date: z.string().optional(),
});

export const TasteRuleSchema = z.object({
  id: z.string(),
  category: CategorySchema,
  statement: z.string().min(1).max(200),
  appliesTo: z
    .object({
      languages: z.array(z.string()).optional(),
      pathGlobs: z.array(z.string()).optional(),
      changeTypes: z.array(z.string()).optional(),
    })
    .optional(),
  defaultSeverity: SeveritySchema,
  confidence: z.number().min(0).max(1),
  frequency: z.number().min(0),
  status: z.enum(['candidate', 'active', 'suspended', 'disabled']),
  evidence: z.array(EvidenceRefSchema),
  good: z.string().optional(),
  bad: z.string().optional(),
  ownerApproved: z.boolean(),
});

export const TasteExemplarSchema = z.object({
  id: z.string(),
  body: z.string().max(600),
  diffContext: z.string().max(600).optional(),
  category: CategorySchema,
  evidence: z.array(EvidenceRefSchema),
});

export const TasteProfileSchema = z.object({
  schema: z.literal('quorum.taste/2'),
  id: z.string(),
  tenantId: z.string(),
  subject: z.object({
    kind: z.enum(['person', 'team', 'role', 'org']),
    id: z.string(),
    label: z.string(),
  }),
  scope: z.enum(['person', 'team', 'role', 'org']),
  consent: z.object({
    status: z.enum(['none', 'requested', 'granted', 'revoked']),
    grantedBy: z.string().optional(),
    grantedAt: z.string().optional(),
    evidenceUrl: z.string().url().optional(),
  }),
  visibility: z.enum(['private-owner', 'team', 'org']),
  displayMode: z.enum(['role', 'attributed']),
  version: z.number().int().positive(),
  status: z.enum(['draft', 'active', 'suspended', 'archived']),
  focus: z.array(CategorySchema),
  rules: z.array(TasteRuleSchema),
  severityCalibration: z.record(z.string(), SeveritySchema).default({}),
  suppressions: z.array(
    z.object({
      id: z.string(),
      statement: z.string().max(200),
      reason: z.string().max(400),
      evidence: z.array(EvidenceRefSchema),
    }),
  ),
  style: z.object({
    verbosity: z.enum(['terse', 'balanced', 'detailed']),
    tone: z.enum(['direct', 'collaborative', 'socratic']),
    asksQuestions: z.number().min(0).max(1),
    suggestsPatches: z.number().min(0).max(1),
  }),
  exemplars: z.array(TasteExemplarSchema),
  provenance: z.object({
    sources: z.array(z.enum(['explicit', 'history', 'repo-docs', 'team-standards', 'feedback'])),
    commentCount: z.number().int().nonnegative(),
    repos: z.array(z.string()),
    from: z.string(),
    to: z.string(),
    minedAt: z.string(),
    model: z.string(),
  }),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export type EvidenceRef = z.infer<typeof EvidenceRefSchema>;
export type TasteProfile = z.infer<typeof TasteProfileSchema>;
export type TasteRule = z.infer<typeof TasteRuleSchema>;
export type TasteExemplar = z.infer<typeof TasteExemplarSchema>;
export type Category = z.infer<typeof CategorySchema>;
export type Severity = z.infer<typeof SeveritySchema>;

export function assertPublishable(profile: TasteProfile): void {
  if (profile.scope === 'person' && profile.consent.status !== 'granted') {
    throw new Error('person-scoped taste requires granted consent');
  }
  if (profile.displayMode === 'attributed' && profile.consent.status !== 'granted') {
    throw new Error('attributed display requires granted consent');
  }
  for (const rule of profile.rules.filter((r) => r.ownerApproved)) {
    if (rule.evidence.length === 0) throw new Error(`rule ${rule.id} has no evidence`);
  }
}
