import type { Brief, Finding, ImpactReport, ReviewResult, RiskBreakdown } from '@quorum/shared';

export type { Brief, Finding, ImpactReport, ReviewResult, RiskBreakdown };

export type RunStatus = 'queued' | 'running' | 'succeeded' | 'failed' | 'canceled';

export interface RunRecord {
  id: string;
  tenantId: string;
  repo: string;
  prNumber: number;
  headSha: string | null;
  status: RunStatus;
  reason: string | null;
  trigger: 'webhook' | 'jira_assign' | 'jira_mention' | 'manual' | 'precheck' | 'demo';
  result: ReviewResult | null;
  error: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface RunSummary {
  id: string;
  repo: string;
  prNumber: number;
  status: RunStatus;
  riskBand: string | null;
  checkConclusion: string | null;
  createdAt: string;
}

export interface DemoLoad {
  tenantId: string;
  repo: string;
  prNumber: number;
  files: number;
  prUrl: string;
}

export interface DemoStatus {
  runs: RunRecord[];
  latest: RunRecord | null;
}

export interface SelfTest {
  ok: boolean;
  checks: Record<string, boolean>;
}

export interface MetricsOverview {
  runs: number;
  byStatus: Record<string, number>;
  findings: number;
  bySeverity: Record<string, number>;
  costUsd: number;
  degradedRuns: number;
}

export type ReviewerSource =
  | { kind: 'peer'; selection: 'round_robin' | 'least_recent' | 'path_match' }
  | { kind: 'manager_of_author'; hops: number }
  | { kind: 'codeowners'; maxOwners: number }
  | { kind: 'node'; nodeId: string }
  | { kind: 'house_style' };

export type PolicyMode = 'agent_review' | 'agent_brief_for_human' | 'skip';

export interface PolicyLevel {
  level: number;
  id: string;
  name: string;
  mode: PolicyMode;
  reviewerSource: ReviewerSource;
  fallbackProfile: 'team_house_style' | 'org_house_style';
  focus: Finding['category'][];
  enterWhen: 'always' | string[];
  humanRequired: boolean;
  blocking: boolean;
  maxComments: number;
}

export interface ReviewPolicy {
  version: 1;
  levels: PolicyLevel[];
  triggers: {
    riskAtLeast: number;
    blastRadiusSymbols: number;
    largeChangeLoc: number;
    lowConfidenceBelow: number;
    sensitivePaths: { glob: string; weight: number; forceLevel?: number }[];
  };
  trivial: {
    docsOnly: boolean;
    formattingOnly: boolean;
    stopAtLevel: number;
  };
  gates: {
    checkRunName: string;
    failOn: 'blocker' | 'major';
    requireHumanAckForHumanLevels: boolean;
    agentApprovalCountsAsReview: boolean;
    failClosedOnEngineError: boolean;
  };
  budgets: {
    commentBudget: number;
    nitBudget: number;
    perRunCostCapUsd: number;
    maxChangedLoc: number;
  };
  ignore: { paths: string[] };
  reviewDrafts: boolean;
}

export interface PolicyResponse {
  version: number;
  policy: ReviewPolicy;
}

export interface AuthConfig {
  githubOAuth: boolean;
  billing: boolean;
  devAuth: boolean;
  signupTokenRequired: boolean;
}

export interface SessionUser {
  id: string;
  email: string;
  name: string;
  avatar: string | null;
}

export interface WorkspaceSummary {
  tenantId: string;
  name: string;
  slug: string;
  plan: string;
  role: string;
}

export interface Entitlements {
  plan: {
    id: string;
    name: string;
    priceMonthlyUsd: number | null;
    includedSeats: number;
    maxPrivateRepos: number | null;
    maxMonthlyReviews: number | null;
    trialDays: number;
    features: Record<string, boolean>;
  };
  subscription: {
    plan: string;
    status: string;
    seats: number;
    currentPeriodEnd: string | null;
    trialEndsAt: string | null;
  } | null;
  trialing: boolean;
  active: boolean;
  reviewQuota: number | null;
  reviewsUsed: number;
  privateRepos: boolean;
  githubAppPublishing: boolean;
}

export interface SessionInfo {
  authenticated: boolean;
  user?: SessionUser;
  tenantId?: string | null;
  role?: string | null;
  scopes?: string[];
  workspaces?: WorkspaceSummary[];
  installUrl?: string | null;
  entitlements?: Entitlements | null;
}

export interface ByokStatus {
  configured: boolean;
  provider: string | null;
  maskedKey: string | null;
  model: string | null;
  baseUrl: string | null;
  updatedAt: string | null;
}

export interface DataDeletionRequest {
  id: string;
  tenantId: string;
  requestedBy: string | null;
  status: string;
  note: string | null;
  createdAt: string;
  scheduledFor: string;
  completedAt: string | null;
}

export interface TenantSettings {
  llm: {
    enabled: boolean;
    provider: 'anthropic';
    byokKeyRef?: string;
  };
  deepwiki: {
    enabled: boolean;
    usePrivateEndpoint: boolean;
  };
  contextScopes: {
    jiraProjects: string[] | '*';
    confluenceSpaces: string[] | '*';
  };
  redaction: {
    patterns: string[];
    maskEmails: boolean;
    maxContextKB: number;
  };
  output: {
    commentBudget: number;
    nitBudget: number;
    displayMode: 'role' | 'attributed';
    checkRunName: string;
  };
  gating: {
    agentApprovalCountsAsReview: boolean;
  };
  retention: {
    exemplarDays: number;
    findingDays: number;
  };
  demoMode: boolean;
}
