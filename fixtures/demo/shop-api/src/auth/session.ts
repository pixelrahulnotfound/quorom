import { randomBytes } from 'node:crypto';

const sessions = new Map<string, { accountId: string; expiresAt: number }>();

export function createSession(accountId: string): string {
  const token = randomBytes(24).toString('base64url');
  sessions.set(token, { accountId, expiresAt: Date.now() + 60 * 60 * 1000 });
  return token;
}

export function readSession(token: string): { accountId: string } | null {
  const session = sessions.get(token);
  if (!session || session.expiresAt < Date.now()) return null;
  return { accountId: session.accountId };
}
