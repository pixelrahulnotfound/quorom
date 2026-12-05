import { requestJira, route } from '@forge/api';
import { ContextBundleSchema, redactJson, type ContextBundle } from '@quorum/shared';
import { remoteJson } from './remote';

interface JiraIssue {
  key: string;
  fields?: {
    summary?: string;
    description?: unknown;
    issuetype?: { name?: string };
    status?: { name?: string };
    priority?: { name?: string };
    labels?: string[];
    components?: Array<{ name?: string }>;
    parent?: { key?: string };
    issuelinks?: Array<{ type?: { name?: string }; outwardIssue?: { key?: string }; inwardIssue?: { key?: string } }>;
  };
}

export async function contextAssembler(event: unknown): Promise<void> {
  const payload = parseEvent(event);
  const requestId = String(payload.requestId ?? payload.runId ?? `ctx-${Date.now()}`);
  const jiraKeys = Array.isArray(payload.jiraKeys) ? payload.jiraKeys.map(String) : [];
  const workItems: ContextBundle['workItems'] = [];
  const degraded: string[] = [];

  for (const key of jiraKeys.slice(0, 5)) {
    try {
      const response = await requestJira(route`/rest/api/3/issue/${key}`);
      if (!response.ok) throw new Error(`Jira ${response.status}`);
      const issue = (await response.json()) as JiraIssue;
      const fields = issue.fields ?? {};
      workItems.push({
        key: issue.key,
        url: `https://jira/issue/${issue.key}`,
        summary: fields.summary ?? '',
        type: fields.issuetype?.name ?? 'Task',
        status: fields.status?.name ?? 'Unknown',
        ...(fields.priority?.name ? { priority: fields.priority.name } : {}),
        labels: fields.labels ?? [],
        components: (fields.components ?? []).map((component) => component.name ?? '').filter(Boolean),
        descriptionExcerpt: excerpt(fields.description),
        ...(fields.parent?.key ? { parentKey: fields.parent.key } : {}),
        links: (fields.issuelinks ?? []).map((link) => ({
          type: link.type?.name ?? 'relates',
          key: link.outwardIssue?.key ?? link.inwardIssue?.key ?? '',
        })),
      });
    } catch (error) {
      degraded.push(`jira:${key}: ${(error as Error).message}`);
    }
  }

  const bundle = ContextBundleSchema.parse({
    requestId,
    assembledAt: new Date().toISOString(),
    source: {
      teamworkGraph: 'unavailable',
      jiraRest: workItems.length > 0 ? 'used' : 'error',
      confluenceRest: 'skipped',
    },
    workItems,
    docs: [],
    relatedPrs: [],
    people: [],
    decisions: [],
    degraded: [...degraded, 'Teamwork Graph adapter not configured; used Jira REST fallback.'],
  });
  const { value: redacted, report } = redactJson(bundle);
  await remoteJson('/v1/forge/context', 'POST', {
    requestId,
    bundle: redacted,
    redactionReport: report,
  });
}

function parseEvent(event: unknown): Record<string, unknown> {
  if (!event || typeof event !== 'object') return {};
  const record = event as Record<string, unknown>;
  if (typeof record.body === 'string') {
    try {
      return JSON.parse(record.body) as Record<string, unknown>;
    } catch {
      return record;
    }
  }
  return record;
}

function excerpt(description: unknown): string {
  if (!description) return '';
  if (typeof description === 'string') return description.slice(0, 1500);
  try {
    return JSON.stringify(description).slice(0, 1500);
  } catch {
    return '';
  }
}
