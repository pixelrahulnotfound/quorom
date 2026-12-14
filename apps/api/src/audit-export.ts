import type { AuditEvent } from '@quorum/db';

const COLUMNS: Array<[string, (event: AuditEvent) => unknown]> = [
  ['created_at', (event) => event.createdAt],
  ['action', (event) => event.action],
  ['actor_type', (event) => event.actorType],
  ['actor_id', (event) => event.actorId],
  ['resource_type', (event) => event.resourceType],
  ['resource_id', (event) => event.resourceId],
  ['before', (event) => event.before],
  ['after', (event) => event.after],
  ['ip', (event) => event.ip],
  ['user_agent', (event) => event.userAgent],
];

function cell(value: unknown): string {
  let text = value == null ? '' : typeof value === 'string' ? value : JSON.stringify(value);
  if (/^[\t\r\n ]*[=+@-]/.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
}

export function auditEventsToCsv(events: AuditEvent[]): string {
  const header = COLUMNS.map(([name]) => cell(name)).join(',');
  const rows = events.map((event) => COLUMNS.map(([, value]) => cell(value(event))).join(','));
  return [header, ...rows].join('\r\n');
}
