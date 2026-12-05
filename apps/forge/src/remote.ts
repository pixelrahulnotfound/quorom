import { invokeRemote } from '@forge/api';

export class RemoteError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export async function remoteJson<T>(
  path: string,
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE' = 'GET',
  body?: unknown,
): Promise<T> {
  const response = await invokeRemote('quorum-remote', {
    path,
    method,
    ...(body === undefined
      ? {}
      : { body: JSON.stringify(body), headers: { 'content-type': 'application/json' } }),
  });
  const text = await response.text();
  if (!response.ok) {
    let message = text;
    try {
      const parsed = JSON.parse(text) as { error?: { message?: string } };
      message = parsed.error?.message ?? text;
    } catch {
      // keep raw text
    }
    throw new RemoteError(response.status, message || `Remote request failed (${response.status})`);
  }
  return text.length > 0 ? (JSON.parse(text) as T) : ({} as T);
}

export function actionResult<T>(data: T): { ok: true; data: T } {
  return { ok: true, data };
}

export function actionError(error: unknown): { ok: false; error: string } {
  const message = error instanceof Error ? error.message : 'Unexpected error';
  return { ok: false, error: message };
}
