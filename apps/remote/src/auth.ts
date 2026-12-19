import { createHmac, timingSafeEqual } from 'node:crypto';
import { createRemoteJWKSet, jwtVerify, type JWTPayload } from 'jose';

export class AuthError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

export interface ForgeClaims {
  cloudId: string;
  installationId: string | null;
  environment: string | null;
  accountId: string | null;
  raw: JWTPayload;
}

export class FITVerifier {
  private jwks: ReturnType<typeof createRemoteJWKSet> | null = null;

  constructor(
    private readonly options: {
      appId: string;
      jwksUrl: string;
      allowDev: boolean;
      demoTenant?: string;
    },
  ) {}

  async verify(authorization: string | undefined, devTenant?: string): Promise<ForgeClaims> {
    if (devTenant && (this.options.allowDev || (this.options.demoTenant && devTenant === this.options.demoTenant))) {
      return { cloudId: devTenant, installationId: null, environment: 'development', accountId: null, raw: {} };
    }
    if (!authorization?.startsWith('Bearer ')) {
      throw new AuthError('missing_fit', 'Missing Forge Invocation Token.');
    }
    const token = authorization.slice('Bearer '.length).trim();
    if (!this.jwks) this.jwks = createRemoteJWKSet(new URL(this.options.jwksUrl));
    let payload: JWTPayload;
    try {
      const verified = await jwtVerify(token, this.jwks, {
        audience: this.options.appId,
        issuer: 'forge/invocation-token',
        algorithms: ['RS256'],
      });
      payload = verified.payload;
    } catch (error) {
      throw new AuthError('invalid_fit', `Forge Invocation Token rejected: ${(error as Error).message}`);
    }
    const context = (payload.context ?? {}) as Record<string, unknown>;
    const app = (payload.app ?? {}) as Record<string, unknown>;
    const appEnv = (app.environment ?? {}) as Record<string, unknown>;
    if (stringClaim(app.id) && stringClaim(app.id) !== this.options.appId) {
      throw new AuthError('invalid_fit', 'Forge Invocation Token app id does not match.');
    }
    const cloudId = stringClaim(payload.cloudId) ?? stringClaim(context.cloudId) ?? stringClaim(payload.cloud_id);
    if (!cloudId) throw new AuthError('missing_cloud_id', 'FIT did not contain a cloudId claim.');
    return {
      cloudId,
      installationId: stringClaim(app.installationId) ?? stringClaim(context.installationId) ?? stringClaim(payload.installationId),
      environment: stringClaim(appEnv.type) ?? stringClaim(context.environment) ?? stringClaim(payload.environment),
      accountId: stringClaim(context.accountId) ?? stringClaim(payload.accountId),
      raw: payload,
    };
  }
}

function stringClaim(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null;
}

export function hmacHex(secret: string | Buffer, payload: string): string {
  return createHmac('sha256', secret).update(payload, 'utf8').digest('hex');
}

export function safeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  try {
    return timingSafeEqual(Buffer.from(a, 'hex'), Buffer.from(b, 'hex'));
  } catch {
    return false;
  }
}

export function verifyGithubSignature(secret: string, rawBody: string, signature: string | undefined): boolean {
  if (!signature?.startsWith('sha256=')) return false;
  const expected = hmacHex(secret, rawBody);
  return safeEqualHex(expected, signature.slice('sha256='.length));
}

export function relaySignature(secretB64: string, timestamp: string, rawBody: string): string {
  return hmacHex(Buffer.from(secretB64, 'base64'), `${timestamp}.${rawBody}`);
}

export function verifyRelaySignature(
  secretB64: string,
  timestamp: string,
  rawBody: string,
  signature: string | undefined,
  nowSeconds = Math.floor(Date.now() / 1000),
): boolean {
  const ts = Number(timestamp);
  if (!Number.isFinite(ts) || Math.abs(nowSeconds - ts) > 300) return false;
  if (!signature) return false;
  return safeEqualHex(relaySignature(secretB64, timestamp, rawBody), signature);
}

export function signState(tenantId: string, secret: string, issuedAt = Date.now()): string {
  const ts = String(issuedAt);
  const sig = hmacHex(secret, `${tenantId}.${ts}`);
  return Buffer.from(`${tenantId}.${ts}.${sig}`).toString('base64url');
}

export function verifyState(
  state: string,
  secret: string,
  maxAgeMs = 15 * 60 * 1000,
): { tenantId: string; issuedAt: number } | null {
  try {
    const decoded = Buffer.from(state, 'base64url').toString('utf8');
    const [tenantId, tsRaw, sig] = decoded.split('.');
    if (!tenantId || !tsRaw || !sig) return null;
    if (!safeEqualHex(hmacHex(secret, `${tenantId}.${tsRaw}`), sig)) return null;
    const issuedAt = Number(tsRaw);
    if (!Number.isFinite(issuedAt) || Date.now() - issuedAt > maxAgeMs) return null;
    return { tenantId, issuedAt };
  } catch {
    return null;
  }
}
