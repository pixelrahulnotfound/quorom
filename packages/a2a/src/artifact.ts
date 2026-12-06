import { z } from 'zod';

export const A2A_REVIEW_EXTENSION = 'https://quorum.example/a2a/review/v1';
export const REVIEW_SCHEMA = 'quorum.review/1';

export const EvidenceSchema = z.object({
  kind: z.enum(['diff', 'codegraph', 'jira', 'confluence', 'policy', 'test', 'secret', 'dependency', 'migration', 'exemplar', 'taste', 'deepwiki']),
  ref: z.string().min(1).max(200),
  detail: z.string().max(500).optional(),
});

export const FindingArtifactSchema = z.object({
  id: z.string(),
  fingerprint: z.string(),
  level: z.number().int().min(0).max(4),
  category: z.string(),
  severity: z.enum(['blocker', 'major', 'minor', 'nit']),
  confidence: z.number().min(0).max(1),
  title: z.string().max(90),
  body: z.string().max(700),
  path: z.string(),
  lineStart: z.number().int().nonnegative(),
  lineEnd: z.number().int().nonnegative(),
  suggestion: z.string().optional(),
  evidence: z.array(EvidenceSchema).min(1),
  status: z.string(),
});

export const ChainLevelSchema = z.object({
  level: z.number().int().min(0).max(4),
  label: z.string(),
  status: z.string(),
  findings: z.number().int().nonnegative(),
  enteredBecause: z.string(),
});

export const ReviewArtifactSchema = z.object({
  schema: z.literal(REVIEW_SCHEMA),
  reviewId: z.string(),
  sessionId: z.string().nullable(),
  revision: z.number().int().positive(),
  verdict: z.enum(['pass', 'warn', 'block', 'needs_human', 'error']),
  summary: z.string().max(2000),
  risk: z.object({
    score: z.number().min(0).max(100),
    band: z.enum(['low', 'medium', 'high', 'critical']),
    topFactors: z.array(z.string()).max(5),
  }),
  chain: z.array(ChainLevelSchema),
  findings: z.array(FindingArtifactSchema),
  nextActions: z.array(
    z.object({
      kind: z.enum(['fix', 'ask_human', 'review', 'rerun']),
      findingId: z.string().optional(),
      instruction: z.string().max(500),
    }),
  ),
  policyVersion: z.number().int().nullable(),
  profileVersions: z.record(z.number()),
  costUsd: z.number().nonnegative(),
  latencyMs: z.number().nonnegative(),
  degraded: z.array(z.string()),
  traceUrl: z.string().nullable(),
});

export type ReviewArtifact = z.infer<typeof ReviewArtifactSchema>;

export const TaskStatusEventSchema = z.object({
  state: z.enum(['submitted', 'working', 'input-required', 'completed', 'canceled', 'failed']),
  stage: z.string().optional(),
  progress: z.number().min(0).max(1).optional(),
  message: z.string().optional(),
});

export type TaskStatusEvent = z.infer<typeof TaskStatusEventSchema>;
