import type { Brief, Finding, ReviewResult } from '@quorum/shared';

export type { Brief, Finding, ReviewResult };

export interface RunRecord {
  id: string;
  repo: string;
  prNumber: number;
  status: string;
  result: ReviewResult | null;
  error: string | null;
  createdAt: string;
}

export interface DemoStatus {
  runs: RunRecord[];
  latest: RunRecord | null;
}

export interface SetupStatus {
  connected: boolean;
  selftest?: { ok?: boolean; checks?: Record<string, boolean> };
  error?: string;
}

export type LozengeAppearance =
  | 'default'
  | 'inprogress'
  | 'moved'
  | 'new'
  | 'removed'
  | 'success';

const SEVERITY_ORDER: Record<Finding['severity'], number> = {
  blocker: 0,
  major: 1,
  minor: 2,
  nit: 3,
};

export function sortFindings(findings: Finding[]): Finding[] {
  return [...findings].sort((a, b) => {
    const bySeverity = SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity];
    if (bySeverity !== 0) return bySeverity;
    if (a.path !== b.path) return a.path.localeCompare(b.path);
    return a.lineStart - b.lineStart;
  });
}

export function verdictText(status: ReviewResult['status']): string {
  switch (status) {
    case 'passed':
      return 'Passed';
    case 'failed':
      return 'Blocked';
    case 'awaiting_human':
      return 'Needs human';
    default:
      return 'Error';
  }
}

export function verdictAppearance(status: ReviewResult['status']): LozengeAppearance {
  switch (status) {
    case 'passed':
      return 'success';
    case 'failed':
      return 'removed';
    case 'awaiting_human':
      return 'moved';
    default:
      return 'default';
  }
}

export function bandAppearance(band: string): LozengeAppearance {
  switch (band) {
    case 'low':
      return 'success';
    case 'medium':
      return 'inprogress';
    case 'high':
      return 'moved';
    case 'critical':
      return 'removed';
    default:
      return 'default';
  }
}

export function severityAppearance(severity: Finding['severity']): LozengeAppearance {
  switch (severity) {
    case 'blocker':
      return 'removed';
    case 'major':
      return 'moved';
    case 'minor':
      return 'inprogress';
    default:
      return 'default';
  }
}

export function chainText(status: string): string {
  switch (status) {
    case 'clear':
      return 'Clear';
    case 'blocked':
      return 'Blocked';
    case 'awaiting_human':
      return 'Needs human';
    case 'running':
      return 'Running';
    case 'pending':
      return 'Pending';
    case 'skipped':
      return 'Skipped';
    default:
      return 'Error';
  }
}

export function chainAppearance(status: string): LozengeAppearance {
  switch (status) {
    case 'clear':
      return 'success';
    case 'blocked':
      return 'removed';
    case 'awaiting_human':
      return 'moved';
    case 'running':
      return 'inprogress';
    default:
      return 'default';
  }
}

export function runAppearance(status: string): LozengeAppearance {
  switch (status) {
    case 'succeeded':
      return 'success';
    case 'failed':
      return 'removed';
    case 'running':
    case 'queued':
      return 'inprogress';
    default:
      return 'default';
  }
}

export function checkLabel(check: string): string {
  const labels: Record<string, string> = {
    store: 'Review store',
    queue: 'Job queue',
    github: 'GitHub App',
    llm: 'Language model',
    deepwiki: 'DeepWiki',
    codegraph: 'Code graph',
    relay: 'Forge relay',
  };
  return labels[check] ?? check;
}
