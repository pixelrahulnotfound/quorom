import { createHmac, timingSafeEqual } from 'node:crypto';
import type { GitHubWebhookEventName, GitHubWebhookPayload, VerifyWebhookInput } from './types.js';

export function verifyWebhookSignature(input: VerifyWebhookInput): boolean {
  const header = Array.isArray(input.signatureHeader) ? input.signatureHeader[0] : input.signatureHeader;
  if (!header) return false;
  const expected = `sha256=${createHmac('sha256', input.secret).update(input.rawBody, 'utf8').digest('hex')}`;
  const a = Buffer.from(expected);
  const b = Buffer.from(header);
  return a.length === b.length && timingSafeEqual(a, b);
}

export interface ParsedWebhook {
  event: GitHubWebhookEventName;
  deliveryId: string;
  payload: GitHubWebhookPayload;
}

export function parseWebhook(headers: Record<string, string | string[] | undefined>, body: unknown): ParsedWebhook | null {
  const event = header(headers, 'x-github-event');
  const deliveryId = header(headers, 'x-github-delivery');
  if (!event || !deliveryId || typeof body !== 'object' || body === null) return null;
  return { event, deliveryId, payload: body as GitHubWebhookPayload };
}

function header(headers: Record<string, string | string[] | undefined>, name: string): string | null {
  const value = headers[name];
  if (Array.isArray(value)) return value[0] ?? null;
  return value ?? null;
}
