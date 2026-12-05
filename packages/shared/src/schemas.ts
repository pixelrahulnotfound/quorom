import { z } from 'zod';

export const CATEGORIES = [
  'correctness',
  'error-handling',
  'concurrency',
  'security',
  'privacy',
  'performance',
  'api-contract',
  'data-migration',
  'testing',
  'readability',
  'naming',
  'design',
  'consistency',
  'dependency',
  'observability',
  'docs',
  'scope',
] as const;
export const CategorySchema = z.enum(CATEGORIES);
export type Category = z.infer<typeof CategorySchema>;

export const SEVERITIES = ['blocker', 'major', 'minor', 'nit'] as const;
export const SeveritySchema = z.enum(SEVERITIES);
export type Severity = z.infer<typeof SeveritySchema>;

export const OriginSchema = z.enum(['deterministic', 'llm', 'llm_verified']);
export type Origin = z.infer<typeof OriginSchema>;

export const SideSchema = z.enum(['RIGHT', 'LEFT']);
export type Side = z.infer<typeof SideSchema>;

export const EVIDENCE_KINDS = [
  'diff',
  'codegraph',
  'jira',
  'confluence',
  'twg',
  'deepwiki',
  'taste_rule',
  'exemplar',
  'prior_finding',
] as const;
export const EvidenceKindSchema = z.enum(EVIDENCE_KINDS);
export type EvidenceKind = z.infer<typeof EvidenceKindSchema>;

export const EvidenceSchema = z.object({
  kind: EvidenceKindSchema,
  ref: z.string().min(1),
  detail: z.string().optional(),
});
export type Evidence = z.infer<typeof EvidenceSchema>;

export const FindingDraftSchema = z.object({
  category: CategorySchema,
  severity: SeveritySchema,
  confidence: z.number().min(0).max(1),
  path: z.string().min(1),
  lineStart: z.number().int().positive(),
  lineEnd: z.number().int().positive(),
  side: SideSchema.default('RIGHT'),
  title: z.string().min(1).max(90),
  body: z.string().min(1).max(700),
  suggestion: z.string().optional(),
  evidence: z.array(EvidenceSchema).min(1),
  tasteRuleId: z.string().optional(),
});
export type FindingDraft = z.infer<typeof FindingDraftSchema>;

export const FINDING_STATUSES = ['open', 'addressed', 'resolved', 'dismissed', 'superseded'] as const;
export const FindingStatusSchema = z.enum(FINDING_STATUSES);
export type FindingStatus = z.infer<typeof FindingStatusSchema>;

export const FindingSchema = FindingDraftSchema.extend({
  id: z.string(),
  fingerprint: z.string(),
  level: z.number().int().min(1).max(4),
  personaLabel: z.string(),
  origin: OriginSchema,
  status: FindingStatusSchema.default('open'),
  ghCommentId: z.number().optional(),
  ghThreadId: z.string().optional(),
  createdAt: z.string().optional(),
});
export type Finding = z.infer<typeof FindingSchema>;

export const RiskBreakdownSchema = z.object({
  score: z.number().min(0).max(100),
  band: z.enum(['low', 'medium', 'high', 'critical']),
  components: z.object({
    blast: z.number(),
    sensitivity: z.number(),
    size: z.number(),
    complexity: z.number(),
    testGap: z.number(),
    novelty: z.number(),
  }),
  topFactors: z.array(z.string()).max(3),
});
export type RiskBreakdown = z.infer<typeof RiskBreakdownSchema>;

export const ChangedSymbolSchema = z.object({
  id: z.string(),
  name: z.string(),
  kind: z.string(),
  path: z.string(),
  exported: z.boolean(),
  change: z.enum(['added', 'modified', 'removed', 'signature_changed']),
});
export type ChangedSymbol = z.infer<typeof ChangedSymbolSchema>;

export const ImpactReportSchema = z.object({
  changedSymbols: z.array(ChangedSymbolSchema),
  callersOutsideDiff: z.array(
    z.object({
      symbol: z.string(),
      callers: z.array(z.object({ name: z.string(), path: z.string(), line: z.number().optional() })),
    }),
  ),
  impactedSymbolCount: z.number().int(),
  impactedFiles: z.array(z.string()),
  crossModuleEdges: z.number().int(),
  publicApiChanged: z.boolean(),
  affectedTests: z.array(z.string()),
  testsInDiff: z.array(z.string()),
  notable: z.array(z.string()),
  truncated: z.boolean(),
  tool: z.object({ name: z.string(), version: z.string() }),
  durationMs: z.number(),
});
export type ImpactReport = z.infer<typeof ImpactReportSchema>;

export const RepoPrimerSchema = z.object({
  architecture: z.string().max(1500),
  modules: z.array(z.object({ path: z.string(), purpose: z.string() })),
  conventions: z.array(z.string()),
  testing: z.array(z.string()),
  buildAndCI: z.array(z.string()),
  pitfalls: z.array(z.string()),
  source: z.enum(['deepwiki', 'synthesized']),
  commit: z.string().optional(),
  generatedAt: z.string(),
});
export type RepoPrimer = z.infer<typeof RepoPrimerSchema>;

export const ContextBundleSchema = z.object({
  requestId: z.string(),
  assembledAt: z.string(),
  source: z.object({
    teamworkGraph: z.enum(['used', 'unavailable', 'empty']),
    jiraRest: z.enum(['used', 'error']),
    confluenceRest: z.enum(['used', 'skipped', 'error']),
  }),
  workItems: z.array(
    z.object({
      key: z.string(),
      url: z.string(),
      summary: z.string(),
      type: z.string(),
      status: z.string(),
      priority: z.string().optional(),
      labels: z.array(z.string()),
      components: z.array(z.string()),
      acceptanceCriteria: z.string().optional(),
      descriptionExcerpt: z.string(),
      parentKey: z.string().optional(),
      links: z.array(z.object({ type: z.string(), key: z.string() })),
    }),
  ),
  docs: z.array(
    z.object({
      id: z.string(),
      title: z.string(),
      url: z.string(),
      space: z.string(),
      excerpt: z.string(),
      why: z.enum(['linked', 'search', 'twg', 'standards']),
    }),
  ),
  relatedPrs: z.array(
    z.object({ repo: z.string(), number: z.number(), title: z.string(), url: z.string(), state: z.string() }),
  ),
  people: z.array(
    z.object({
      accountId: z.string(),
      displayName: z.string(),
      role: z.enum(['author', 'assignee', 'reporter', 'frequent-collaborator']),
    }),
  ),
  decisions: z.array(z.string()),
  degraded: z.array(z.string()),
});
export type ContextBundle = z.infer<typeof ContextBundleSchema>;

export const BriefSchema = z.object({
  headline: z.string().max(100),
  whatChanged: z.array(z.string()).max(6),
  whyItMatters: z.string().max(400),
  risk: z.object({ band: z.string(), topFactors: z.array(z.string()).max(3) }),
  focusAreas: z.array(z.object({ path: z.string(), line: z.number().optional(), question: z.string() })),
  priorLevelsSummary: z.string(),
  openFindingIds: z.array(z.string()),
  blastRadius: z.object({ symbols: z.number(), files: z.number(), notable: z.array(z.string()) }),
  suggestedQuestions: z.array(z.string()).max(4),
  estimatedReviewMinutes: z.number(),
});
export type Brief = z.infer<typeof BriefSchema>;

export const TenantSettingsSchema = z.object({
  llm: z.object({
    enabled: z.boolean().default(true),
    provider: z.literal('anthropic').default('anthropic'),
    byokKeyRef: z.string().optional(),
  }).default({}),
  deepwiki: z.object({
    enabled: z.boolean().default(false),
    usePrivateEndpoint: z.boolean().default(false),
  }).default({}),
  contextScopes: z.object({
    jiraProjects: z.union([z.array(z.string()), z.literal('*')]).default([]),
    confluenceSpaces: z.union([z.array(z.string()), z.literal('*')]).default([]),
  }).default({}),
  redaction: z.object({
    patterns: z.array(z.string()).default([]),
    maskEmails: z.boolean().default(true),
    maxContextKB: z.number().int().positive().default(120),
  }).default({}),
  output: z.object({
    commentBudget: z.number().int().min(0).default(15),
    nitBudget: z.number().int().min(0).default(3),
    displayMode: z.enum(['role', 'attributed']).default('role'),
    checkRunName: z.string().default('Quorum'),
  }).default({}),
  gating: z.object({
    agentApprovalCountsAsReview: z.boolean().default(false),
  }).default({}),
  retention: z.object({
    exemplarDays: z.number().int().positive().default(365),
    findingDays: z.number().int().positive().default(180),
  }).default({}),
  demoMode: z.boolean().default(true),
});
export type TenantSettings = z.infer<typeof TenantSettingsSchema>;

export function parseTenantSettings(input: unknown): TenantSettings {
  return TenantSettingsSchema.parse(input ?? {});
}

export const ENTER_WHEN = [
  'risk_high',
  'sensitive_path',
  'blast_radius',
  'public_api',
  'dependency',
  'large_change',
  'first_time_author',
  'prior_level_blocker',
  'low_confidence',
] as const;
export const EnterWhenSchema = z.enum(ENTER_WHEN);
export type EnterWhen = z.infer<typeof EnterWhenSchema>;

export const ReviewerSourceSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('peer'), selection: z.enum(['round_robin', 'least_recent', 'path_match']) }),
  z.object({ kind: z.literal('manager_of_author'), hops: z.number().int().min(1).max(4) }),
  z.object({ kind: z.literal('codeowners'), maxOwners: z.number().int().min(1).max(10) }),
  z.object({ kind: z.literal('node'), nodeId: z.string() }),
  z.object({ kind: z.literal('house_style') }),
]);
export type ReviewerSource = z.infer<typeof ReviewerSourceSchema>;

export const PolicyLevelSchema = z.object({
  level: z.number().int().min(1).max(4),
  id: z.string(),
  name: z.string(),
  mode: z.enum(['agent_review', 'agent_brief_for_human', 'skip']),
  reviewerSource: ReviewerSourceSchema,
  fallbackProfile: z.enum(['team_house_style', 'org_house_style']),
  focus: z.array(CategorySchema),
  enterWhen: z.union([z.literal('always'), z.array(EnterWhenSchema)]),
  humanRequired: z.boolean(),
  blocking: z.boolean(),
  maxComments: z.number().int().min(0).max(50),
});
export type PolicyLevel = z.infer<typeof PolicyLevelSchema>;

export const SensitivePathSchema = z.object({ glob: z.string(), weight: z.number(), forceLevel: z.number().int().min(1).max(4).optional() });

export const ReviewPolicySchema = z.object({
  version: z.literal(1),
  levels: z.array(PolicyLevelSchema).min(1),
  triggers: z.object({
    riskAtLeast: z.number().default(60),
    blastRadiusSymbols: z.number().default(40),
    largeChangeLoc: z.number().default(600),
    lowConfidenceBelow: z.number().default(0.5),
    sensitivePaths: z.array(SensitivePathSchema).default([]),
  }),
  trivial: z.object({
    docsOnly: z.boolean().default(true),
    formattingOnly: z.boolean().default(true),
    stopAtLevel: z.number().int().min(1).max(4).default(1),
  }),
  gates: z.object({
    checkRunName: z.string().default('Quorum'),
    failOn: z.enum(['blocker', 'major']).default('blocker'),
    requireHumanAckForHumanLevels: z.boolean().default(true),
    agentApprovalCountsAsReview: z.boolean().default(false),
    failClosedOnEngineError: z.boolean().default(false),
  }),
  budgets: z.object({
    commentBudget: z.number().int().default(15),
    nitBudget: z.number().int().default(3),
    perRunCostCapUsd: z.number().default(1.5),
    maxChangedLoc: z.number().int().default(1500),
  }),
  ignore: z.object({ paths: z.array(z.string()).default([]) }),
  reviewDrafts: z.boolean().default(false),
});
export type ReviewPolicy = z.infer<typeof ReviewPolicySchema>;

export const TasteRuleSchema = z.object({
  id: z.string(),
  category: CategorySchema,
  statement: z.string().max(200),
  appliesTo: z.object({ languages: z.array(z.string()).optional(), pathGlobs: z.array(z.string()).optional() }).optional(),
  defaultSeverity: SeveritySchema,
  confidence: z.number().min(0).max(1),
  frequency: z.number().int().nonnegative(),
  status: z.enum(['active', 'suspended', 'disabled']),
  evidence: z.array(z.object({ url: z.string(), excerpt: z.string().max(240), date: z.string() })).min(1),
  good: z.string().optional(),
  bad: z.string().optional(),
});
export type TasteRule = z.infer<typeof TasteRuleSchema>;

export const TasteProfileSchema = z.object({
  schema: z.literal('quorum.taste/1'),
  subject: z.object({ kind: z.enum(['person', 'team', 'org']), label: z.string() }),
  style: z.object({
    strictness: z.number().min(0).max(1),
    nitpickiness: z.number().min(0).max(1),
    verbosity: z.enum(['terse', 'balanced', 'detailed']),
    tone: z.enum(['direct', 'collaborative', 'socratic']),
    asksQuestions: z.number().min(0).max(1),
    suggestsPatches: z.number().min(0).max(1),
    praise: z.number().min(0).max(1),
  }),
  rules: z.array(TasteRuleSchema),
  blockers: z.array(z.string()),
  peeves: z.array(z.string()),
  neverFlag: z.array(z.string()),
  provenance: z.object({
    commentCount: z.number().int(),
    repos: z.array(z.string()),
    from: z.string(),
    to: z.string(),
    minedAt: z.string(),
    model: z.string(),
  }),
});
export type TasteProfile = z.infer<typeof TasteProfileSchema>;

export const PersonaSpecSchema = z.object({
  level: z.number().int().min(1).max(4),
  id: z.string(),
  name: z.string(),
  label: z.string(),
  displayLabel: z.string(),
  mode: z.enum(['agent_review', 'agent_brief_for_human', 'skip']),
  focus: z.array(CategorySchema),
  enterWhen: z.union([z.literal('always'), z.array(EnterWhenSchema)]),
  humanRequired: z.boolean(),
  blocking: z.boolean(),
  maxComments: z.number().int(),
  profileVersionId: z.string().nullable(),
  profile: TasteProfileSchema.nullable(),
  houseStyle: z.boolean(),
});
export type PersonaSpec = z.infer<typeof PersonaSpecSchema>;

export const ResolvedChainSchema = z.object({
  levels: z.array(PersonaSpecSchema),
  risk: RiskBreakdownSchema,
  reason: z.string(),
});
export type ResolvedChain = z.infer<typeof ResolvedChainSchema>;

export const ReviewResultSchema = z.object({
  runId: z.string(),
  status: z.enum(['passed', 'failed', 'awaiting_human', 'error']),
  risk: RiskBreakdownSchema,
  chain: z.array(
    z.object({
      level: z.number(),
      persona: z.string(),
      mode: z.string(),
      status: z.enum(['pending', 'running', 'clear', 'blocked', 'awaiting_human', 'skipped', 'error']),
      findings: z.array(FindingSchema),
      summary: z.string().optional(),
      brief: BriefSchema.optional(),
    }),
  ),
  findings: z.array(FindingSchema),
  checkConclusion: z.enum(['success', 'failure', 'action_required', 'neutral']),
  degraded: z.array(z.string()),
  contextDegraded: z.boolean(),
  costUsd: z.number(),
  tokensIn: z.number(),
  tokensOut: z.number(),
  impact: ImpactReportSchema.nullable(),
  summary: z.string(),
});
export type ReviewResult = z.infer<typeof ReviewResultSchema>;

export const PrecheckResultSchema = z.object({
  riskBand: z.enum(['low', 'medium', 'high', 'critical']),
  perLevel: z.array(
    z.object({
      level: z.number(),
      persona: z.string(),
      likelyObjections: z.array(
        z.object({
          title: z.string(),
          severity: SeveritySchema,
          path: z.string(),
          line: z.number(),
          why: z.string(),
          suggestion: z.string().optional(),
        }),
      ),
    }),
  ),
  blastRadius: z.object({ symbols: z.number(), files: z.number() }),
  wouldEscalateTo: z.enum(['L1', 'L2', 'L3', 'L4']),
  summary: z.string(),
});
export type PrecheckResult = z.infer<typeof PrecheckResultSchema>;

export const A2A_TASK_STATES = [
  'submitted',
  'working',
  'input-required',
  'completed',
  'canceled',
  'failed',
  'rejected',
  'auth-required',
  'unknown',
] as const;
export const A2ATaskStateSchema = z.enum(A2A_TASK_STATES);
export type A2ATaskState = z.infer<typeof A2ATaskStateSchema>;

export type JsonValue = string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue };
