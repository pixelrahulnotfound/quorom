import { createVerify, generateKeyPairSync } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { createAppJwt, normalizePrivateKey } from '../src/jwt.js';

const { privateKey, publicKey } = generateKeyPairSync('rsa', {
  modulusLength: 2048,
  publicKeyEncoding: { type: 'spki', format: 'pem' },
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
});

function decode(part: string): Record<string, unknown> {
  return JSON.parse(Buffer.from(part, 'base64url').toString('utf8')) as Record<string, unknown>;
}

describe('GitHub App JWT', () => {
  it('signs a valid RS256 app token', () => {
    const jwt = createAppJwt('12345', privateKey, Date.UTC(2026, 0, 1));
    const [header, payload, signature] = jwt.split('.');
    expect(decode(header!).alg).toBe('RS256');
    expect(decode(payload!).iss).toBe('12345');
    expect(Number(decode(payload!).exp)).toBeGreaterThan(Number(decode(payload!).iat));
    const verifier = createVerify('RSA-SHA256');
    verifier.update(`${header}.${payload}`);
    verifier.end();
    expect(verifier.verify(publicKey, Buffer.from(signature!, 'base64url'))).toBe(true);
  });

  it('accepts PEM with escaped newlines and base64 PEM', () => {
    const escaped = privateKey.replace(/\n/g, '\\n');
    expect(normalizePrivateKey(escaped)).toContain('BEGIN PRIVATE KEY');
    const encoded = Buffer.from(privateKey).toString('base64');
    expect(normalizePrivateKey(encoded)).toContain('BEGIN PRIVATE KEY');
  });
});
