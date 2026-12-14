import { createHash } from 'node:crypto';
import type { FastifyRequest } from 'fastify';
import type { AuthSession, Store, User } from '@quorum/db';
import type { MembershipRole } from '@quorum/db';
import type { Env } from './env.js';

export interface Principal {
  tenantId: string;
  userId: string | null;
  role: MembershipRole;
  scopes: string[];
  via: 'api-key' | 'session' | 'dev';
}

export interface BrowserSession {
  user: User;
  session: AuthSession;
}

export const SESSION_COOKIE = 'quorum_session';
const requestPrincipals = new WeakMap<FastifyRequest, Promise<Principal>>();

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

export function scopesForRole(role: MembershipRole): string[] {
  switch (role) {
    case 'owner':
    case 'admin':
      return ['admin', 'review:write', 'review:read', 'policy:write', 'billing:write'];
    case 'maintainer':
      return ['review:write', 'review:read', 'policy:write'];
    case 'reviewer':
      return ['review:write', 'review:read'];
    default:
      return ['review:read'];
  }
}

export function hashApiKey(token: string): Buffer {
  return createHash('sha256').update(token, 'utf8').digest();
}

export function hashSessionToken(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex');
}

export function parseCookies(header: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!header) return out;
  for (const pair of header.split(';')) {
    const index = pair.indexOf('=');
    if (index <= 0) continue;
    const key = pair.slice(0, index).trim();
    const value = pair.slice(index + 1).trim();
    if (key) out[key] = decodeURIComponent(value);
  }
  return out;
}

export function sessionTokenFromRequest(request: FastifyRequest): string | null {
  const header = request.headers.cookie;
  const cookies = parseCookies(Array.isArray(header) ? header.join('; ') : header);
  return cookies[SESSION_COOKIE] ?? null;
}

export function sessionCookie(token: string, maxAgeSeconds: number, secure: boolean): string {
  const parts = [`${SESSION_COOKIE}=${encodeURIComponent(token)}`, 'Path=/', 'HttpOnly', 'SameSite=Lax', `Max-Age=${maxAgeSeconds}`];
  if (secure) parts.push('Secure');
  return parts.join('; ');
}

export function clearSessionCookie(secure: boolean): string {
  const parts = [`${SESSION_COOKIE}=`, 'Path=/', 'HttpOnly', 'SameSite=Lax', 'Max-Age=0'];
  if (secure) parts.push('Secure');
  return parts.join('; ');
}

export async function authenticateBrowserSession(store: Store, request: FastifyRequest): Promise<BrowserSession | null> {
  const token = sessionTokenFromRequest(request);
  if (!token) return null;
  const found = await store.findAuthSessionByHash(hashSessionToken(token));
  if (!found) return null;
  if (found.user.status !== 'active') return null;
  return found;
}

export function authenticate(
  store: Store,
  env: Env,
  request: FastifyRequest,
): Promise<Principal> {
  const cached = requestPrincipals.get(request);
  if (cached) return cached;
  const resolved = authenticateRequest(store, env, request);
  requestPrincipals.set(request, resolved);
  return resolved;
}

async function authenticateRequest(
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

  const browser = await authenticateBrowserSession(store, request);
  if (browser) {
    const { user, session } = browser;
    let tenantId = session.tenantId;
    if (!tenantId) {
      const memberships = await store.listUserMemberships(user.id);
      if (memberships.length > 0) {
        tenantId = memberships[0]!.tenantId;
        await store.setSessionTenant(session.id, tenantId);
      }
    }
    if (!tenantId) throw new AuthError(403, 'no workspace');
    const membership = await store.getMembership(tenantId, user.id);
    if (!membership) throw new AuthError(403, 'no access to workspace');
    return {
      tenantId,
      userId: user.id,
      role: membership.role,
      scopes: scopesForRole(membership.role),
      via: 'session',
    };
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
      scopes: ['admin', 'review:write', 'review:read', 'policy:write', 'billing:write'],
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
