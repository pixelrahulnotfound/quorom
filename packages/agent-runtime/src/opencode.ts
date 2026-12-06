import type {
  AgentReviewOutput,
  AgentRuntimePort,
  AgentSession,
  AgentTrace,
  ReviewTask,
} from './types.js';

export interface OpenCodeRuntimeConfig {
  baseUrl?: string;
  token?: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

/**
 * Adapter around a read-only OpenCode review server. The server is expected to
 * expose the Quorum reviewer bridge:
 *
 *   POST /quorum/sessions
 *   POST /quorum/sessions/{id}/review
 *   POST /quorum/sessions/{id}/cancel
 *   GET  /quorum/sessions/{id}/trace
 *
 * The bridge is a thin wrapper around `opencode serve` that pins the
 * `quorum-reviewer` read-only agent and forwards the structured JSON schema.
 * Keeping the bridge boundary explicit means the engine never scrapes the TUI
 * and a DirectLLMRuntime remains a complete fallback.
 */
export class OpenCodeRuntime implements AgentRuntimePort {
  private readonly baseUrl: string;
  private readonly token: string | undefined;
  private readonly timeoutMs: number;
  private readonly fetchImpl: typeof fetch;

  constructor(config: OpenCodeRuntimeConfig = {}) {
    this.baseUrl = (config.baseUrl ?? process.env.QUORUM_OPENCODE_URL ?? 'http://localhost:4096').replace(/\/$/, '');
    this.token = config.token ?? process.env.QUORUM_OPENCODE_TOKEN;
    this.timeoutMs = config.timeoutMs ?? 90_000;
    this.fetchImpl = config.fetchImpl ?? fetch;
  }

  async createSession(input: Parameters<AgentRuntimePort['createSession']>[0]): Promise<AgentSession> {
    const response = await this.request('/quorum/sessions', {
      method: 'POST',
      body: JSON.stringify({
        tenantId: input.tenantId,
        runId: input.runId,
        repoDir: input.repoDir,
        level: input.level,
        persona: input.persona,
        model: input.model,
        tools: input.tools,
        budget: input.budget,
      }),
    });
    const body = (await response.json()) as { sessionId?: string; createdAt?: string };
    if (!body.sessionId) throw new Error('OpenCode bridge did not return a session id');
    return {
      id: body.sessionId,
      tenantId: input.tenantId,
      runId: input.runId,
      level: input.level,
      repoDir: input.repoDir,
      model: input.model,
      budget: input.budget,
      createdAt: body.createdAt ?? new Date().toISOString(),
    };
  }

  async review<T>(session: AgentSession, input: ReviewTask): Promise<AgentReviewOutput<T>> {
    const response = await this.request(`/quorum/sessions/${encodeURIComponent(session.id)}/review`, {
      method: 'POST',
      body: JSON.stringify(input),
    });
    const body = (await response.json()) as {
      data?: T;
      usage?: { in?: number; out?: number; usd?: number };
      traceId?: string;
      error?: string;
    };
    if (!response.ok || body.error) throw new Error(`OpenCode review failed: ${body.error ?? response.status}`);
    return {
      data: body.data as T,
      usage: { in: body.usage?.in ?? 0, out: body.usage?.out ?? 0, usd: body.usage?.usd ?? 0 },
      traceId: body.traceId ?? session.id,
    };
  }

  async cancel(session: AgentSession): Promise<void> {
    await this.request(`/quorum/sessions/${encodeURIComponent(session.id)}/cancel`, { method: 'POST' });
  }

  async trace(session: AgentSession): Promise<AgentTrace> {
    const response = await this.request(`/quorum/sessions/${encodeURIComponent(session.id)}/trace`, { method: 'GET' });
    const body = (await response.json()) as AgentTrace;
    return {
      sessionId: session.id,
      events: body.events ?? [],
      usage: body.usage ?? { in: 0, out: 0, usd: 0 },
    };
  }

  private async request(path: string, init: RequestInit): Promise<Response> {
    const response = await this.fetchImpl(`${this.baseUrl}${path}`, {
      ...init,
      headers: {
        'content-type': 'application/json',
        ...(this.token ? { authorization: `Bearer ${this.token}` } : {}),
        ...(init.headers ?? {}),
      },
      signal: AbortSignal.timeout(this.timeoutMs),
    });
    if (response.status >= 500) throw new Error(`OpenCode bridge error: ${response.status}`);
    return response;
  }
}
