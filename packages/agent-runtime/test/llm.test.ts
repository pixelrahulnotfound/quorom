import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { DirectLLMRuntime, ProviderError, extractJson } from '../src/index.js';

const schema = z.object({ verdict: z.enum(['upheld', 'refuted']), reason: z.string() });

function request() {
  return {
    stage: 'verify' as const,
    model: 'fast' as const,
    system: 'system',
    user: 'user',
    schema,
    maxOutputTokens: 100,
    temperature: 0,
  };
}

describe('DirectLLMRuntime', () => {
  it('repairs a malformed JSON response once and reports usage', async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(JSON.stringify({ choices: [{ message: { content: 'not json' } }], usage: { prompt_tokens: 100, completion_tokens: 20 } }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ choices: [{ message: { content: '{"verdict":"upheld","reason":"ok"}' } }], usage: { prompt_tokens: 12, completion_tokens: 6 } }), { status: 200 }));
    const runtime = new DirectLLMRuntime({ provider: 'openai', baseUrl: 'https://example.test/v1', fastModel: 'gpt-4o-mini', fetchImpl, redact: false });
    const result = await runtime.generateJson(request());
    expect(result.data.verdict).toBe('upheld');
    expect(result.usage.in).toBe(12);
    expect(result.usage.usd).toBeGreaterThan(0);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it('retries transient provider errors', async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(JSON.stringify({ error: { message: 'busy' } }), { status: 503 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ choices: [{ message: { content: '{"verdict":"refuted","reason":"no"}' } }], usage: {} }), { status: 200 }));
    const runtime = new DirectLLMRuntime({ provider: 'openai', baseUrl: 'https://example.test/v1', fetchImpl, redact: false, maxRetries: 1 });
    const result = await runtime.generateJson(request());
    expect(result.data.verdict).toBe('refuted');
  });

  it('does not retry authentication failures', async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({ error: { message: 'bad key' } }), { status: 401 }));
    const runtime = new DirectLLMRuntime({ provider: 'openai', baseUrl: 'https://example.test/v1', fetchImpl, redact: false, maxRetries: 3 });
    await expect(runtime.generateJson(request())).rejects.toBeInstanceOf(ProviderError);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('does not start a request after cancellation', async () => {
    const fetchImpl = vi.fn<typeof fetch>();
    const runtime = new DirectLLMRuntime({ provider: 'openai', fetchImpl, redact: false });
    const controller = new AbortController();
    controller.abort(new Error('review canceled'));
    await expect(runtime.generateJson({ ...request(), signal: controller.signal })).rejects.toThrow('review canceled');
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('supports the Anthropic wire format', async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({ content: [{ type: 'text', text: '{"verdict":"upheld","reason":"ok"}' }], usage: { input_tokens: 5, output_tokens: 5 } }), { status: 200 }),
    );
    const runtime = new DirectLLMRuntime({ provider: 'anthropic', baseUrl: 'https://example.test/v1', apiKey: 'key', fetchImpl, redact: false });
    const result = await runtime.generateJson(request());
    expect(result.data.verdict).toBe('upheld');
    const init = (fetchImpl.mock.calls[0] as unknown as [string, RequestInit])[1];
    expect(init.headers).toMatchObject({ 'x-api-key': 'key', 'anthropic-version': '2023-06-01' });
  });

  it('extracts fenced JSON', () => {
    expect(extractJson('```json\n{"a":1}\n```')).toEqual({ a: 1 });
    expect(() => extractJson('nope')).toThrow();
  });
});
