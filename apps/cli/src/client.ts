export interface ClientOptions {
  apiUrl: string;
  apiKey?: string;
  fetchImpl?: typeof fetch;
}

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly body?: unknown,
  ) {
    super(message);
  }
}

export class QuorumClient {
  readonly base: string;
  private readonly fetchImpl: typeof fetch;

  constructor(private readonly options: ClientOptions) {
    this.base = options.apiUrl.replace(/\/$/, '');
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  private headers(): Record<string, string> {
    const headers: Record<string, string> = { 'content-type': 'application/json' };
    if (this.options.apiKey) headers.authorization = `Bearer ${this.options.apiKey}`;
    return headers;
  }

  async request<T>(method: string, path: string, body?: unknown): Promise<T> {
    const response = await this.fetchImpl(`${this.base}${path}`, {
      method,
      headers: this.headers(),
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await response.text();
    const parsed = text ? safeJson(text) : null;
    if (!response.ok) {
      const message = (parsed as { error?: { message?: string } } | null)?.error?.message ?? `HTTP ${response.status}`;
      throw new ApiError(response.status, message, parsed);
    }
    return parsed as T;
  }

  async createReview(input: {
    diff: string;
    repoFullName?: string;
    baseSha?: string;
    headSha?: string;
    source?: 'cli';
    idempotencyKey?: string;
  }): Promise<{ reviewId: string; sessionId: string; status: string; artifactUrl: string }> {
    return this.request('POST', '/v1/reviews', {
      source: input.source ?? 'cli',
      repoFullName: input.repoFullName ?? 'local/repo',
      baseSha: input.baseSha ?? 'HEAD~1',
      headSha: input.headSha ?? 'HEAD',
      diff: input.diff,
      idempotencyKey: input.idempotencyKey,
    });
  }

  async getReview(id: string): Promise<{ review: { id: string; status: string; verdict: string | null; error: string | null; degraded: string[] } }> {
    return this.request('GET', `/v1/reviews/${id}`);
  }

  async getArtifact(id: string): Promise<unknown> {
    return this.request('GET', `/v1/reviews/${id}/artifact`);
  }

  async getFinding(id: string): Promise<{ finding: unknown }> {
    return this.request('GET', `/v1/findings/${id}`);
  }

  async cancelReview(id: string): Promise<unknown> {
    return this.request('POST', `/v1/reviews/${id}/cancel`);
  }

  async recordBypass(reason: string): Promise<unknown> {
    return this.request('POST', '/v1/bypass', { reason });
  }

  async simulate(diff: string, policy?: unknown): Promise<unknown> {
    return this.request('POST', '/v1/policies/simulate', { diff, policy });
  }
}

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}
