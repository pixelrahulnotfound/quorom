import type { ContextBundle, PrecheckResult, ReviewResult } from '@quorum/shared';

export interface Tenant {
  id: string;
  cloudId: string;
  siteUrl: string;
  relayUrl: string | null;
  secretB64: string | null;
  installationId: number | null;
  createdAt: string;
  deletedAt: string | null;
}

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

export type PrecheckStatus = 'queued' | 'running' | 'done' | 'failed';

export interface PrecheckRecord {
  id: string;
  tenantId: string;
  repo: string;
  branch: string | null;
  patch: string | null;
  baseBranch: string | null;
  jiraKey: string | null;
  status: PrecheckStatus;
  progress: string;
  result: PrecheckResult | null;
  error: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ContextRecord {
  requestId: string;
  bundle: ContextBundle;
  receivedAt: string;
}

export interface DismissedFinding {
  findingId: string;
  tenantId: string;
  reason: string;
  at: string;
}

export interface PolicyRecord {
  tenantId: string;
  repoId: string | null;
  version: number;
  policy: unknown;
  updatedAt: string;
}

export interface SettingsRecord {
  tenantId: string;
  settings: unknown;
  updatedAt: string;
}

export interface A2ATask {
  id: string;
  contextId: string;
  tenantId: string;
  state: string;
  jiraIssueKey: string | null;
  headSha: string | null;
  runId: string | null;
  message: string;
  createdAt: string;
  updatedAt: string;
}

export interface GithubInstallState {
  tenantId: string;
  issuedAt: number;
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
