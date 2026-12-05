import { describe, expect, it } from 'vitest';
import { relaySignature, verifyRelaySignature } from '../src/verify';

const secret = Buffer.from('demo-secret').toString('base64');
const body = JSON.stringify({ issueKeys: ['SHOP-114'], message: 'Quorum finished.' });

describe('relay signature', () => {
  it('accepts a fresh matching signature', () => {
    const ts = String(Math.floor(Date.now() / 1000));
    expect(verifyRelaySignature(secret, ts, body, relaySignature(secret, ts, body))).toBe(true);
  });

  it('rejects a stale timestamp', () => {
    const ts = '1000';
    expect(verifyRelaySignature(secret, ts, body, relaySignature(secret, ts, body), 2000)).toBe(false);
  });

  it('rejects a tampered body', () => {
    const ts = String(Math.floor(Date.now() / 1000));
    const sig = relaySignature(secret, ts, body);
    expect(verifyRelaySignature(secret, ts, `${body} `, sig)).toBe(false);
  });
});
