import { describe, expect, it } from 'vitest';
import {
  decryptSecret,
  decryptSecretWithKeyring,
  encryptionKeyring,
  encryptSecret,
  loadRuntimeConfig,
  maskSecret,
  signState,
  verifyState,
} from '../src/server.js';

describe('server shared utilities', () => {
  it('encrypts and decrypts BYOK secrets with AES-256-GCM', () => {
    const master = 'test-master-key-with-at-least-32-chars';
    const raw = 'sk-ant-api03-very-secret-token-123456';
    const encrypted = encryptSecret(raw, master);
    expect(encrypted).not.toContain(raw);
    expect(encrypted.startsWith('v1:')).toBe(true);
    expect(decryptSecret(encrypted, master)).toBe(raw);
    expect(() => decryptSecret(encrypted, 'wrong-master-key-with-32-characters')).toThrow();
    expect(maskSecret(raw)).toBe('sk-ant...3456');
  });

  it('decrypts with the current or previous key and identifies values to rotate', () => {
    const oldKey = 'previous-encryption-key-with-32-chars';
    const currentKey = 'current-encryption-key-with-32-chars';
    const encrypted = encryptSecret('provider-token', oldKey);
    const keys = encryptionKeyring(currentKey, ` ${oldKey},${currentKey} `);

    expect(keys).toEqual([currentKey, oldKey]);
    expect(decryptSecretWithKeyring(encrypted, keys)).toEqual({ plaintext: 'provider-token', keyIndex: 1 });
    expect(decryptSecretWithKeyring(encryptSecret('new-token', currentKey), keys).keyIndex).toBe(0);
    expect(() => decryptSecretWithKeyring(encrypted, [currentKey])).toThrow(/configured encryption keys/);
  });

  it('signs and verifies state tokens with expiration', () => {
    const secret = 'signing-secret-1234567890';
    const token = signState({ tenantId: 't-1', action: 'install' }, secret, 60);
    const verified = verifyState<{ tenantId: string; action: string }>(token, secret);
    expect(verified?.tenantId).toBe('t-1');
    expect(verifyState(`${token}tampered`, secret)).toBeNull();
    const expired = signState({ tenantId: 't-1' }, secret, -5);
    expect(verifyState(expired, secret)).toBeNull();
  });

  it('enforces production secret rules', () => {
    expect(() =>
      loadRuntimeConfig({
        NODE_ENV: 'production',
        ALLOW_DEV_AUTH: 'false',
        SESSION_SECRET: 'dev-short',
      }),
    ).toThrow(/SESSION_SECRET/);
    expect(() => loadRuntimeConfig({
      NODE_ENV: 'production',
      ALLOW_DEV_AUTH: 'false',
      SESSION_SECRET: 'session-secret-that-is-long-enough-for-production',
      ENCRYPTION_MASTER_KEY: 'current-encryption-secret-long-enough-for-prod',
      ENCRYPTION_PREVIOUS_KEYS: 'short-key',
    })).toThrow(/ENCRYPTION_PREVIOUS_KEYS/);
  });
});
