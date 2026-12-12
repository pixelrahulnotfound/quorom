import type { RunStatus } from '../types';

export function classNames(...values: Array<string | false | null | undefined>): string {
  return values.filter(Boolean).join(' ');
}

export function verdictLabel(status: string): string {
  switch (status) {
    case 'passed':
      return 'Passed';
    case 'failed':
      return 'Blocked';
    case 'awaiting_human':
      return 'Needs human';
    case 'error':
      return 'Error';
    default:
      return status;
  }
}

export function statusLabel(status: string): string {
  switch (status) {
    case 'queued':
      return 'Queued';
    case 'running':
      return 'Running';
    case 'succeeded':
      return 'Succeeded';
    case 'failed':
      return 'Failed';
    case 'canceled':
      return 'Canceled';
    default:
      return status;
  }
}

export function verdictTone(status: string): 'ok' | 'warn' | 'bad' | 'neutral' {
  switch (status) {
    case 'passed':
      return 'ok';
    case 'awaiting_human':
      return 'warn';
    case 'failed':
    case 'error':
      return 'bad';
    default:
      return 'neutral';
  }
}

export function statusTone(status: RunStatus | string): 'ok' | 'warn' | 'bad' | 'neutral' {
  switch (status) {
    case 'succeeded':
      return 'ok';
    case 'running':
    case 'queued':
      return 'warn';
    case 'failed':
      return 'bad';
    default:
      return 'neutral';
  }
}

export function bandTone(band: string): 'ok' | 'warn' | 'bad' | 'neutral' {
  switch (band) {
    case 'low':
      return 'ok';
    case 'medium':
      return 'warn';
    case 'high':
    case 'critical':
      return 'bad';
    default:
      return 'neutral';
  }
}

export function severityTone(severity: string): 'ok' | 'warn' | 'bad' | 'neutral' {
  switch (severity) {
    case 'blocker':
      return 'bad';
    case 'major':
      return 'warn';
    case 'minor':
      return 'neutral';
    default:
      return 'neutral';
  }
}

export function chainTone(status: string): 'ok' | 'warn' | 'bad' | 'neutral' {
  switch (status) {
    case 'clear':
      return 'ok';
    case 'awaiting_human':
    case 'running':
      return 'warn';
    case 'blocked':
    case 'error':
      return 'bad';
    default:
      return 'neutral';
  }
}

export function chainLabel(status: string): string {
  switch (status) {
    case 'clear':
      return 'Clear';
    case 'awaiting_human':
      return 'Needs human';
    case 'blocked':
      return 'Blocked';
    case 'running':
      return 'Running';
    case 'pending':
      return 'Pending';
    case 'skipped':
      return 'Skipped';
    case 'error':
      return 'Error';
    default:
      return status;
  }
}

export function modeLabel(mode: string): string {
  return mode.replace(/_/g, ' ');
}

export function formatNumber(value: number): string {
  return new Intl.NumberFormat('en-US').format(value);
}

export function formatMoney(value: number): string {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value);
}

export function formatDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(date);
}

export function timeAgo(value: string): string {
  const date = new Date(value).getTime();
  if (Number.isNaN(date)) return value;
  const diff = Date.now() - date;
  const minutes = Math.round(diff / 60000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.round(hours / 24);
  if (days < 30) return `${days}d ago`;
  return formatDate(value);
}

export function prUrl(repo: string, prNumber: number): string {
  return `https://github.com/${repo}/pull/${prNumber}`;
}

export function percent(part: number, total: number): number {
  if (total <= 0) return 0;
  return Math.round((part / total) * 100);
}
