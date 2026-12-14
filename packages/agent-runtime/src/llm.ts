import { redactText } from '@quorum/shared';
import type { LLMPort, LLMRequest, LLMUsage } from '@quorum/engine';

export interface DirectLLMConfig {
  provider?: 'openai' | 'anthropic' | 'openai-compatible';
  apiKey?: string;
  baseUrl?: string;
  fastModel?: string;
  reviewModel?: string;
  timeoutMs?: number;
  maxRetries?: number;
  redact?: boolean;
  fetchImpl?: typeof fetch;
}

interface Completion {
  text: string;
  tokensIn: number;
  tokensOut: number;
  model: string;
}

const DEFAULT_BASE_URL: Record<string, string> = {
  openai: 'https://api.openai.com/v1',
  'openai-compatible': 'http://localhost:11434/v1',
  anthropic: 'https://api.anthropic.com/v1',
};

const PRICES: Record<string, { in: number; out: number }> = {
  'gpt-4.1': { in: 2, out: 8 },
  'gpt-4.1-mini': { in: 0.4, out: 1.6 },
  'gpt-4o': { in: 2.5, out: 10 },
  'gpt-4o-mini': { in: 0.15, out: 0.6 },
  'claude-sonnet-4-5': { in: 3, out: 15 },
  'claude-haiku-4-5': { in: 1, out: 5 },
  'claude-3-5-haiku-latest': { in: 0.8, out: 4 },
  'claude-sonnet-4-20250514': { in: 3, out: 15 },
};

export function estimateCost(model: string, tokensIn: number, tokensOut: number): number {
  const price = PRICES[model] ?? { in: 3, out: 15 };
  const usd = (tokensIn / 1_000_000) * price.in + (tokensOut / 1_000_000) * price.out;
  return Math.round(usd * 1_000_000) / 1_000_000;
}

class CircuitBreaker {
  private failures = 0;
  private openUntil = 0;

  constructor(
    private readonly threshold = 3,
    private readonly cooldownMs = 30_000,
  ) {}

  check(): void {
    if (Date.now() < this.openUntil) {
      throw new Error('model provider circuit is open; retry later');
    }
  }

  success(): void {
    this.failures = 0;
  }

  failure(): void {
    this.failures += 1;
    if (this.failures >= this.threshold) this.openUntil = Date.now() + this.cooldownMs;
  }
}

/**
 * Provider-agnostic JSON LLM adapter. It never logs prompts, retries transient
 * provider failures with jitter, repairs one malformed JSON response, and
 * reports token/cost usage to the caller.
 */
export class DirectLLMRuntime implements LLMPort {
  private readonly provider: 'openai' | 'anthropic' | 'openai-compatible';
  private readonly apiKey: string;
  private readonly baseUrl: string;
  private readonly fastModel: string;
  private readonly reviewModel: string;
  private readonly timeoutMs: number;
  private readonly maxRetries: number;
  private readonly redact: boolean;
  private readonly fetchImpl: typeof fetch;
  private readonly breaker = new CircuitBreaker();

  constructor(config: DirectLLMConfig = {}) {
    this.provider = config.provider ?? (process.env.QUORUM_LLM_PROVIDER as DirectLLMConfig['provider']) ?? 'openai-compatible';
    this.apiKey = config.apiKey ?? process.env.QUORUM_LLM_API_KEY ?? '';
    this.baseUrl = (config.baseUrl ?? process.env.QUORUM_LLM_BASE_URL ?? DEFAULT_BASE_URL[this.provider] ?? '').replace(/\/$/, '');
    this.fastModel = config.fastModel ?? process.env.QUORUM_LLM_FAST_MODEL ?? (this.provider === 'anthropic' ? 'claude-haiku-4-5' : 'gpt-4o-mini');
    this.reviewModel = config.reviewModel ?? process.env.QUORUM_LLM_REVIEW_MODEL ?? (this.provider === 'anthropic' ? 'claude-sonnet-4-5' : 'gpt-4.1');
    this.timeoutMs = config.timeoutMs ?? Number(process.env.QUORUM_LLM_TIMEOUT_MS ?? 90_000);
    this.maxRetries = config.maxRetries ?? Number(process.env.QUORUM_LLM_MAX_RETRIES ?? 3);
    this.redact = config.redact ?? process.env.QUORUM_REDACT_PROMPTS !== '0';
    this.fetchImpl = config.fetchImpl ?? fetch;
  }

  async generateJson<T>(request: LLMRequest<T>): Promise<{ data: T; usage: LLMUsage }> {
    const model = request.model === 'fast' ? this.fastModel : this.reviewModel;
    const system = this.redact ? redactText(request.system).text : request.system;
    const user = this.redact ? redactText(request.user).text : request.user;

    this.breaker.check();
    let repair = false;
    let lastError: Error | null = null;
    for (let attempt = 0; attempt <= this.maxRetries; attempt += 1) {
      try {
        request.signal?.throwIfAborted();
        const completion = await this.complete(model, system, user, request, repair);
        const usage: LLMUsage = {
          in: completion.tokensIn,
          out: completion.tokensOut,
          usd: estimateCost(model, completion.tokensIn, completion.tokensOut),
        };
        try {
          return { data: request.schema.parse(extractJson(completion.text)), usage };
        } catch (error) {
          lastError = error as Error;
          if (!repair) {
            repair = true;
            continue;
          }
          throw new Error(`model returned invalid JSON after repair: ${lastError.message}`);
        }
      } catch (error) {
        lastError = error as Error;
        request.signal?.throwIfAborted();
        if (isNonRetryable(lastError) || attempt === this.maxRetries) {
          this.breaker.failure();
          throw lastError;
        }
        await sleep(backoffMs(attempt));
      }
    }
    this.breaker.failure();
    throw lastError ?? new Error('model request failed');
  }

  private async complete<T>(model: string, system: string, user: string, request: LLMRequest<T>, repair: boolean): Promise<Completion> {
    const userText = repair
      ? `${user}\n\nYour previous response was not valid JSON. Return ONLY one JSON object that matches the schema.`
      : user;
    if (this.provider === 'anthropic') {
      return this.anthropic(model, system, userText, request);
    }
    return this.openai(model, system, userText, request);
  }

  private async openai<T>(model: string, system: string, user: string, request: LLMRequest<T>): Promise<Completion> {
    const response = await this.fetchImpl(`${this.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...(this.apiKey ? { authorization: `Bearer ${this.apiKey}` } : {}),
      },
      body: JSON.stringify({
        model,
        temperature: request.temperature,
        max_tokens: request.maxOutputTokens,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: user },
        ],
      }),
      signal: request.signal ? AbortSignal.any([AbortSignal.timeout(this.timeoutMs), request.signal]) : AbortSignal.timeout(this.timeoutMs),
    });
    const body = (await response.json().catch(() => ({}))) as {
      choices?: Array<{ message?: { content?: string } }>;
      usage?: { prompt_tokens?: number; completion_tokens?: number };
      error?: { message?: string };
    };
    if (!response.ok) throw new ProviderError(response.status, body.error?.message ?? 'model request failed');
    return {
      text: body.choices?.[0]?.message?.content ?? '',
      tokensIn: body.usage?.prompt_tokens ?? 0,
      tokensOut: body.usage?.completion_tokens ?? 0,
      model,
    };
  }

  private async anthropic<T>(model: string, system: string, user: string, request: LLMRequest<T>): Promise<Completion> {
    const response = await this.fetchImpl(`${this.baseUrl}/messages`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': this.apiKey,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model,
        max_tokens: request.maxOutputTokens,
        temperature: request.temperature,
        system,
        messages: [{ role: 'user', content: user }],
      }),
      signal: request.signal ? AbortSignal.any([AbortSignal.timeout(this.timeoutMs), request.signal]) : AbortSignal.timeout(this.timeoutMs),
    });
    const body = (await response.json().catch(() => ({}))) as {
      content?: Array<{ type: string; text?: string }>;
      usage?: { input_tokens?: number; output_tokens?: number };
      error?: { message?: string };
    };
    if (!response.ok) throw new ProviderError(response.status, body.error?.message ?? 'model request failed');
    return {
      text: (body.content ?? []).filter((block) => block.type === 'text').map((block) => block.text ?? '').join(''),
      tokensIn: body.usage?.input_tokens ?? 0,
      tokensOut: body.usage?.output_tokens ?? 0,
      model,
    };
  }
}

export class ProviderError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

function isNonRetryable(error: Error): boolean {
  if (error instanceof ProviderError) return error.status >= 400 && error.status < 500 && error.status !== 429;
  return error.name === 'AbortError' && error.message.includes('invalid') ? true : false;
}

function backoffMs(attempt: number): number {
  return Math.min(30_000, 500 * 2 ** attempt) + Math.floor(Math.random() * 250);
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function extractJson(text: string): unknown {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1]! : text;
  const start = candidate.indexOf('{');
  const end = candidate.lastIndexOf('}');
  if (start === -1 || end <= start) throw new Error('no JSON object in model response');
  return JSON.parse(candidate.slice(start, end + 1));
}
