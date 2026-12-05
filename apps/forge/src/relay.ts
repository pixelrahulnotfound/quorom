import { createHmac, timingSafeEqual } from 'node:crypto';
import { requestJira, route } from '@forge/api';
import { getStoredTenant } from './lifecycle';

export interface WebtriggerRequest {
  method?: string;
  path?: string;
  body?: string;
  headers?: Record<string, string>;
}

interface NotifyBody {
  issueKeys?: string[];
  message?: string;
  prUrl?: string;
}

export async function relayWebtrigger(request: WebtriggerRequest): Promise<{
  statusCode: number;
  headers?: Record<string, string>;
  body: string;
}> {
  const tenant = await getStoredTenant();
  if (!tenant) return response(503, { error: 'Quorum is not installed for this site.' });
  const body = request.body ?? '';
  const ts = request.headers?.['x-quorum-ts'] ?? request.headers?.['X-Quorum-Ts'] ?? '';
  const sig = request.headers?.['x-quorum-sig'] ?? request.headers?.['X-Quorum-Sig'] ?? '';
  if (!verify(tenant.secretB64, ts, body, sig)) return response(401, { error: 'Invalid relay signature.' });

  const path = request.path ?? '';
  if (!path.endsWith('/notify')) return response(200, { ok: true });
  let payload: NotifyBody;
  try {
    payload = JSON.parse(body || '{}') as NotifyBody;
  } catch {
    return response(400, { error: 'Invalid JSON.' });
  }
  const message = payload.message ?? 'Quorum finished a review.';
  for (const issueKey of payload.issueKeys ?? []) {
    try {
      await requestJira(route`/rest/api/3/issue/${issueKey}/comment`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ body: toAdf(message, payload.prUrl) }),
      });
    } catch {
      // Notifications are best effort; never fail the relay because one comment failed.
    }
  }
  return response(200, { ok: true });
}

function verify(secretB64: string, timestamp: string, body: string, signature: string): boolean {
  const ts = Number(timestamp);
  if (!Number.isFinite(ts) || Math.abs(Date.now() / 1000 - ts) > 300) return false;
  const expected = createHmac('sha256', Buffer.from(secretB64, 'base64')).update(`${timestamp}.${body}`, 'utf8').digest('hex');
  if (expected.length !== signature.length) return false;
  try {
    return timingSafeEqual(Buffer.from(expected, 'hex'), Buffer.from(signature, 'hex'));
  } catch {
    return false;
  }
}

function toAdf(message: string, prUrl?: string): Record<string, unknown> {
  const content: Array<Record<string, unknown>> = [
    { type: 'paragraph', content: [{ type: 'text', text: message }] },
  ];
  if (prUrl) {
    content.push({
      type: 'paragraph',
      content: [{ type: 'text', text: 'Pull request: ', marks: [{ type: 'strong' }] }, { type: 'text', text: prUrl }],
    });
  }
  return { type: 'doc', version: 1, content };
}

function response(statusCode: number, body: unknown) {
  return { statusCode, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) };
}
