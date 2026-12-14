import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { parseWebhook, verifyWebhookSignature } from '../src/webhook.js';

describe('GitHub webhook verification', () => {
  const secret = 'webhook-secret';
  const body = JSON.stringify({ action: 'opened' });
  const signature = `sha256=${createHmac('sha256', secret).update(body).digest('hex')}`;

  it('accepts a valid signature and rejects tampering', () => {
    expect(verifyWebhookSignature({ secret, rawBody: body, signatureHeader: signature })).toBe(true);
    expect(verifyWebhookSignature({ secret, rawBody: `${body} `, signatureHeader: signature })).toBe(false);
    expect(verifyWebhookSignature({ secret, rawBody: body, signatureHeader: undefined })).toBe(false);
  });

  it('parses event, delivery, and payload', () => {
    const parsed = parseWebhook(
      { 'x-github-event': 'pull_request', 'x-github-delivery': 'delivery-1' },
      { action: 'opened' },
    );
    expect(parsed).toEqual({ event: 'pull_request', deliveryId: 'delivery-1', payload: { action: 'opened' } });
    expect(parseWebhook({ 'x-github-event': 'pull_request' }, {})).toBeNull();
  });
});
