import { createHash } from 'node:crypto';
import type { FastifyRequest } from 'fastify';
import type { Store } from '@quorum/db';
import type { MembershipRole } from '@quorum/db';
import type { Env } from './env.js';

export interface Principal {
  tenantId: string;
  userId: string | null;
  role: MembershipRole;
  scopes: string[];
  via: 'api-key' | 'dev';
}

export class AuthError extends Error {
  constructor(
    readonly statusCode: number,
    message: string,
  ) {
    super(message);
  }
}

const ROLE_RANK: Record<MembershipRole, number> = { viewer: 1, reviewer: 2, maintainer: 3, admin: 4, owner: 5 };

export function atLeast(role: MembershipRole, required: MembershipRole): boolean {
  return ROLE_RANK[role] >= ROLE_RANK[required];
}

export function hashApiKey(token: string): Buffer {
  return createHash('sha256').update(token, 'utf8').digest();
}

export async function authenticate(
  store: Store,
  env: Env,
  request: FastifyRequest,
): Promise<Principal> {
  const header = request.headers.authorization;
  if (header?.startsWith('Bearer ')) {
    const token = header.slice(7).trim();
    if (!token) throw new AuthError(401, 'missing token');
    const key = await store.findApiKeyByHash(hashApiKey(token));
    if (!key) throw new AuthError(401, 'invalid API key');
    if (key.expiresAt && new Date(key.expiresAt).getTime() <= Date.now()) throw new AuthError(401, 'API key expired');
    await store.touchApiKey(key.id);
    let role: MembershipRole = 'maintainer';
    if (key.userId) {
      const membership = await store.getMembership(key.tenantId, key.userId);
      if (membership) role = membership.role;
    }
    return { tenantId: key.tenantId, userId: key.userId, role, scopes: key.scopes, via: 'api-key' };
  }

  if (env.ALLOW_DEV_AUTH) {
    const tenantId = headerString(request, 'x-quorum-tenant');
    if (!tenantId) throw new AuthError(401, 'authentication required');
    const tenant = await store.getTenant(tenantId);
    if (!tenant || tenant.status !== 'active') throw new AuthError(401, 'unknown tenant');
    const roleHeader = headerString(request, 'x-quorum-role') ?? 'owner';
    if (!(roleHeader in ROLE_RANK)) throw new AuthError(403, 'unknown role');
    return {
      tenantId: tenant.id,
      userId: headerString(request, 'x-quorum-user') ?? null,
      role: roleHeader as MembershipRole,
      scopes: ['admin', 'review:write', 'review:read', 'policy:write'],
      via: 'dev',
    };
  }

  throw new AuthError(401, 'authentication required');
}

function headerString(request: FastifyRequest, name: string): string | null {
  const value = request.headers[name];
  if (Array.isArray(value)) return value[0] ?? null;
  return value ?? null;
}

export function requireRole(principal: Principal, required: MembershipRole): void {
  if (!atLeast(principal.role, required)) throw new AuthError(403, `${required} role required`);
}

export function requireScope(principal: Principal, scope: string): void {
  if (!principal.scopes.includes(scope) && !principal.scopes.includes('admin')) {
    throw new AuthError(403, `missing scope ${scope}`);
  }
}
