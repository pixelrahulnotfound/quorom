import { z } from 'zod';
import { CATEGORIES, FindingDraftSchema, SeveritySchema } from '@quorum/shared';

export const ChangeTypeSchema = z.enum([
  'feature',
  'bugfix',
  'refactor',
  'chore',
  'docs',
  'test',
  'deps',
  'infra',
  'migration',
]);

export const TriageResponseSchema = z.object({
  changeType: ChangeTypeSchema,
  intentSummary: z.string().max(400),
  focusFiles: z.array(z.string()).max(10),
  riskHints: z.array(z.string()).max(3),
  trivial: z.boolean(),
});
export type TriageResponse = z.infer<typeof TriageResponseSchema>;

export const PersonaResponseSchema = z.object({
  findings: z.array(FindingDraftSchema),
  levelSummary: z.string().max(400),
  levelConfidence: z.number().min(0).max(1),
  needsEscalation: z.boolean(),
  escalationReasons: z.array(z.string()).max(3),
});
export type PersonaResponse = z.infer<typeof PersonaResponseSchema>;

export const PrecheckResponseSchema = z.object({
  findings: z.array(FindingDraftSchema),
  levelSummary: z.string().max(400),
  wouldEscalateTo: z.enum(['L1', 'L2', 'L3', 'L4']),
});
export type PrecheckResponse = z.infer<typeof PrecheckResponseSchema>;

export const VerdictResponseSchema = z.object({
  verdict: z.enum(['supported', 'unclear', 'unsupported']),
  reason: z.string().max(200),
});
export type VerdictResponse = z.infer<typeof VerdictResponseSchema>;

export const AdjudicateResponseSchema = z.object({
  groups: z.array(
    z.object({
      keep: z.string(),
      merge: z.array(z.string()),
      title: z.string().max(90).optional(),
      body: z.string().max(700).optional(),
    }),
  ),
});
export type AdjudicateResponse = z.infer<typeof AdjudicateResponseSchema>;

export const ClassifyResponseSchema = z.object({
  items: z.array(
    z.object({
      id: z.string(),
      category: z.enum(CATEGORIES),
      severityHint: SeveritySchema,
      language: z.enum(['ts', 'py', 'go', 'java', 'rs', 'other']),
      keyIdea: z.string().max(120),
      isSubstantive: z.boolean(),
    }),
  ),
});
export type ClassifyResponse = z.infer<typeof ClassifyResponseSchema>;

export const DistillResponseSchema = z.object({
  rules: z.array(
    z.object({
      id: z.string(),
      category: z.enum(CATEGORIES),
      statement: z.string().max(200),
      appliesTo: z
        .object({ languages: z.array(z.string()).optional(), pathGlobs: z.array(z.string()).optional() })
        .optional(),
      defaultSeverity: SeveritySchema,
      evidence: z.array(z.object({ url: z.string(), excerpt: z.string().max(240), date: z.string() })).min(1),
      good: z.string().optional(),
      bad: z.string().optional(),
    }),
  ),
  tone: z.enum(['direct', 'collaborative', 'socratic']),
});
export type DistillResponse = z.infer<typeof DistillResponseSchema>;

export const PrimerResponseSchema = z.object({
  architecture: z.string().max(1500),
  modules: z.array(z.object({ path: z.string(), purpose: z.string() })),
  conventions: z.array(z.string()),
  testing: z.array(z.string()),
  buildAndCI: z.array(z.string()),
  pitfalls: z.array(z.string()),
});
export type PrimerResponse = z.infer<typeof PrimerResponseSchema>;
