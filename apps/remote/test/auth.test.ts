import { describe, expect, it } from 'vitest';
import { hmacHex, relaySignature, signState, verifyGithubSignature, verifyRelaySignature, verifyState } from '../src/auth';

describe('auth helpers', () => {
  it('verifies GitHub sha256 signatures', () => {
    const body = JSON.stringify({ hello: 'world' });
    const sig = `sha256=${hmacHex('secret', body)}`;
    expect(verifyGithubSignature('secret', body, sig)).toBe(true);
    expect(verifyGithubSignature('secret', `${body}!`, sig)).toBe(false);
    expect(verifyGithubSignature('secret', body, undefined)).toBe(false);
  });

  it('signs and verifies relay payloads with a timestamp window', () => {
    const secret = Buffer.from('0123456789abcdef0123456789abcdef').toString('base64');
    const ts = String(Math.floor(Date.now() / 1000));
    const body = '{"runId":"1"}';
    const sig = relaySignature(secret, ts, body);
    expect(verifyRelaySignature(secret, ts, body, sig)).toBe(true);
    expect(verifyRelaySignature(secret, ts, body, sig, Number(ts) + 301)).toBe(false);
  });

  it('signs and verifies GitHub setup state with a TTL', () => {
    const state = signState('tenant-1', 'state-secret');
    expect(verifyState(state, 'state-secret')?.tenantId).toBe('tenant-1');
    expect(verifyState(state, 'wrong-secret')).toBeNull();
    const old = signState('tenant-1', 'state-secret', Date.now() - 16 * 60 * 1000);
    expect(verifyState(old, 'state-secret')).toBeNull();
  });
});
