import { createHmac, timingSafeEqual } from 'node:crypto';

export function verifyRelaySignature(secretB64: string, timestamp: string, body: string, signature: string, nowSeconds = Date.now() / 1000): boolean {
  const ts = Number(timestamp);
  if (!Number.isFinite(ts) || Math.abs(nowSeconds - ts) > 300) return false;
  const expected = createHmac('sha256', Buffer.from(secretB64, 'base64')).update(`${timestamp}.${body}`, 'utf8').digest('hex');
  if (expected.length !== signature.length) return false;
  try {
    return timingSafeEqual(Buffer.from(expected, 'hex'), Buffer.from(signature, 'hex'));
  } catch {
    return false;
  }
}

export function relaySignature(secretB64: string, timestamp: string, body: string): string {
  return createHmac('sha256', Buffer.from(secretB64, 'base64')).update(`${timestamp}.${body}`, 'utf8').digest('hex');
}
