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
