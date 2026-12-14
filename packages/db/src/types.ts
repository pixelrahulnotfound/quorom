export type Json = null | boolean | number | string | Json[] | { [key: string]: Json };

export type TenantPlan = 'team' | 'business' | 'enterprise' | 'open_source';
export type MembershipRole = 'owner' | 'admin' | 'maintainer' | 'reviewer' | 'viewer';

export interface Tenant {
  id: string;
  name: string;
  slug: string;
  plan: TenantPlan;
  region: string;
  status: 'active' | 'suspended' | 'deleted';
  cloudId: string | null;
  installationId: number | null;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
}

export interface User {
  id: string;
  email: string;
  name: string | null;
  avatar: string | null;
  status: 'active' | 'disabled';
  createdAt: string;
}

export interface Membership {
  tenantId: string;
  userId: string;
  role: MembershipRole;
  createdAt: string;
  email?: string;
  name?: string | null;
}

export interface ApiKey {
  id: string;
  tenantId: string;
  userId: string | null;
  name: string | null;
  scopes: string[];
  createdAt: string;
  lastUsedAt: string | null;
  expiresAt: string | null;
}

export interface Repo {
  id: string;
  tenantId: string;
  provider: string;
  externalId: string;
  fullName: string;
  defaultBranch: string | null;
  isPrivate: boolean;
  language: string | null;
  indexStatus: 'none' | 'pending' | 'ready' | 'failed';
  createdAt: string;
}

export type ReviewSource = 'cli' | 'mcp' | 'a2a' | 'github' | 'api';
export type ReviewSessionStatus = 'queued' | 'running' | 'completed' | 'failed' | 'canceled';

export interface ReviewSession {
  id: string;
  tenantId: string;
  repoId: string | null;
  repoFullName: string;
  actorId: string | null;
  source: ReviewSource;
  baseSha: string;
  headSha: string;
  prNumber: number | null;
  prUrl: string | null;
  diffHash: string;
  diff: string;
  revision: number;
  status: ReviewSessionStatus;
  policyVersionId: string | null;
  createdAt: string;
  updatedAt: string;
}

export type RunStatus = 'queued' | 'running' | 'succeeded' | 'failed' | 'canceled';
export type Verdict = 'pass' | 'warn' | 'block' | 'needs_human' | 'error';

export interface Run {
  id: string;
  tenantId: string;
  sessionId: string | null;
  repoId: string | null;
  repo: string;
  prNumber: number | null;
  prUrl: string | null;
  trigger: string;
  status: RunStatus;
  headSha: string;
  revision: number;
  verdict: Verdict | null;
  riskScore: number | null;
  costUsd: number;
  tokensIn: number;
  tokensOut: number;
  degraded: string[];
  error: string | null;
  result: Json;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
  updatedAt: string;
}

export type Severity = 'blocker' | 'major' | 'minor' | 'nit';

export interface FindingInput {
  level: number | null;
  category: string;
  severity: Severity;
  confidence: number;
  origin: string;
  path: string;
  lineStart: number;
  lineEnd: number;
  side: string | null;
  title: string;
  body: string;
  suggestion: string | null;
  fingerprint: string;
  status?: string;
  tasteRuleId?: string | null;
  evidence: Array<{ kind: string; ref: string; detail?: string | null }>;
}

export interface Finding extends FindingInput {
  id: string;
  tenantId: string;
  runId: string;
  createdAt: string;
  updatedAt: string;
}

export interface AuditEvent {
  id: string;
  tenantId: string;
  actorId: string | null;
  actorType: string;
  action: string;
  resourceType: string;
  resourceId: string | null;
  before: Json;
  after: Json;
  ip: string | null;
  userAgent: string | null;
  createdAt: string;
}

export interface A2ATaskRow {
  id: string;
  tenantId: string;
  contextId: string;
  state: string;
  skill: string | null;
  request: Json;
  result: Json;
  error: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface Job<T = Json> {
  id: string;
  tenantId: string | null;
  topic: string;
  payload: T;
  priority: number;
  attempts: number;
  maxAttempts: number;
  runAt: string;
  createdAt: string;
}

export interface JobOptions {
  tenantId?: string | null;
  priority?: number;
  runAt?: Date;
  maxAttempts?: number;
  dedupeKey?: string;
}

export interface PolicyRecord {
  id: string;
  tenantId: string;
  repoId: string | null;
  name: string;
  versionId: string | null;
  version: number | null;
  body: Json;
  createdAt: string;
}

export interface ProfileRecord {
  id: string;
  tenantId: string;
  subjectKind: string;
  subjectId: string;
  scope: string;
  consentStatus: string;
  visibility: string;
  displayMode: string;
  activeVersionId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AuthSession {
  id: string;
  userId: string;
  tenantId: string | null;
  tokenHash: string;
  userAgent: string | null;
  ip: string | null;
  createdAt: string;
  expiresAt: string;
  revokedAt: string | null;
}

export interface TenantInvite {
  id: string;
  tenantId: string;
  email: string;
  role: MembershipRole;
  tokenHash: string;
  invitedBy: string | null;
  createdAt: string;
  expiresAt: string;
  acceptedAt: string | null;
}

export interface Subscription {
  tenantId: string;
  plan: string;
  status: string;
  stripeCustomerId: string | null;
  stripeSubscriptionId: string | null;
  seats: number;
  currentPeriodEnd: string | null;
  trialEndsAt: string | null;
  cancelAtPeriodEnd: boolean;
  updatedAt: string;
}

export interface GithubPublication {
  runId: string;
  tenantId: string;
  checkRunId: number | null;
  reviewId: number | null;
  commentId: number | null;
  status: string;
  error: string | null;
  updatedAt: string;
}

export interface GithubApiBudget {
  installationId: number;
  limit: number | null;
  remaining: number | null;
  resetAt: string | null;
  retryAt: string | null;
  resource: string | null;
  updatedAt: string;
}

export interface GithubApiBudgetSnapshot extends Omit<GithubApiBudget, 'installationId' | 'updatedAt'> {
  status: number;
}

export interface ByokKey {
  tenantId: string;
  provider: string;
  encryptedKey: string;
  model: string | null;
  baseUrl: string | null;
  updatedBy: string | null;
  updatedAt: string;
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

export interface EmailOutboxItem {
  id: string;
  tenantId: string | null;
  toEmail: string;
  subject: string;
  body: string;
  status: string;
  createdAt: string;
  sentAt: string | null;
}
