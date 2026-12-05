import { estimateUsd, roundUsd } from '@quorum/shared';
import type { LLMPort, LLMRequest, LLMUsage } from '@quorum/engine';
import type { Env } from './env';

interface AnthropicResponse {
  content?: Array<{ type: string; text?: string }>;
  usage?: { input_tokens?: number; output_tokens?: number };
  error?: { type?: string; message?: string };
}

export class AnthropicLLM implements LLMPort {
  constructor(private readonly env: Env) {}

  async generateJson<T>(request: LLMRequest<T>): Promise<{ data: T; usage: LLMUsage }> {
    if (!this.env.ANTHROPIC_API_KEY) throw new Error('ANTHROPIC_API_KEY is not configured');
    const model =
      request.model === 'fast' ? this.env.ANTHROPIC_FAST_MODEL : this.env.ANTHROPIC_REVIEW_MODEL;
    let lastError: Error | null = null;
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const user =
        attempt === 0
          ? request.user
          : `${request.user}\n\nYour previous response was not valid JSON. Return ONLY one JSON object matching the schema.`;
      const response = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-api-key': this.env.ANTHROPIC_API_KEY,
          'anthropic-version': '2023-06-01',
        },
        body: JSON.stringify({
          model,
          max_tokens: request.maxOutputTokens,
          temperature: request.temperature,
          system: request.system,
          messages: [{ role: 'user', content: user }],
        }),
        signal: AbortSignal.timeout(90_000),
      });
      const body = (await response.json()) as AnthropicResponse;
      if (!response.ok) {
        throw new Error(`Anthropic ${response.status}: ${body.error?.message ?? 'request failed'}`);
      }
      const text = (body.content ?? [])
        .filter((block) => block.type === 'text')
        .map((block) => block.text ?? '')
        .join('');
      const tokensIn = body.usage?.input_tokens ?? 0;
      const tokensOut = body.usage?.output_tokens ?? 0;
      const usage = { in: tokensIn, out: tokensOut, usd: roundUsd(estimateUsd(model, tokensIn, tokensOut)) };
      try {
        const parsed = request.schema.parse(extractJson(text));
        return { data: parsed, usage };
      } catch (error) {
        lastError = error as Error;
      }
    }
    throw new Error(`LLM returned invalid JSON after retry: ${lastError?.message ?? 'unknown error'}`);
  }
}

export function extractJson(text: string): unknown {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1]! : text;
  const start = candidate.indexOf('{');
  const end = candidate.lastIndexOf('}');
  if (start === -1 || end <= start) throw new Error('no JSON object in response');
  return JSON.parse(candidate.slice(start, end + 1));
}
