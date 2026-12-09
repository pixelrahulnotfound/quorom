import type { Finding, ReviewResult } from '../types';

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

export function verdictLabel(status: ReviewResult['status']): string {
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

export function verdictTone(status: ReviewResult['status']): string {
  switch (status) {
    case 'passed':
      return 'green';
    case 'failed':
      return 'yellow';
    case 'awaiting_human':
      return 'mint';
    default:
      return 'slate';
  }
}

export function chainStatusLabel(status: string): string {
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

export function chainTone(status: string): string {
  switch (status) {
    case 'clear':
      return 'green';
    case 'blocked':
      return 'yellow';
    case 'awaiting_human':
      return 'mint';
    case 'running':
    case 'pending':
      return 'outline';
    default:
      return 'slate';
  }
}

export function bandTone(band: string): string {
  switch (band) {
    case 'low':
      return 'green';
    case 'medium':
      return 'mint';
    case 'high':
    case 'critical':
      return 'yellow';
    default:
      return 'outline';
  }
}

export function formatMoney(value: number): string {
  return `$${value.toFixed(4)}`;
}

export function formatNumber(value: number): string {
  return new Intl.NumberFormat('en-US').format(value);
}
