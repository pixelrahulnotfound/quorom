import { describe, expect, it, vi } from 'vitest';
import { exitCodeForVerdict, runCli, EXIT } from '../src/index.js';

function io(extra: Partial<Parameters<typeof runCli>[1]> = {}) {
  const out: string[] = [];
  const err: string[] = [];
  return {
    out,
    err,
    io: {
      stdout: (text: string) => out.push(text),
      stderr: (text: string) => err.push(text),
      env: { QUORUM_CONFIG: '/nonexistent/quorum-config.json', QUORUM_API_URL: 'http://api.test', QUORUM_API_KEY: 'qk_test', ...(extra.env ?? {}) },
      cwd: '/tmp',
      sleep: async () => undefined,
      ...extra,
    } as Parameters<typeof runCli>[1],
  };
}

describe('exit codes', () => {
  it('maps verdicts to the documented codes', () => {
    expect(exitCodeForVerdict('pass')).toBe(0);
    expect(exitCodeForVerdict('warn')).toBe(0);
    expect(exitCodeForVerdict('block')).toBe(2);
    expect(exitCodeForVerdict('needs_human')).toBe(3);
    expect(exitCodeForVerdict('error')).toBe(1);
    expect(exitCodeForVerdict(null)).toBe(1);
  });
});

describe('review command', () => {
  it('honors QUORUM_SKIP and records only a bypass audit event', async () => {
    const fetchImpl = vi.fn(async (_input: RequestInfo | URL) => Response.json({ recorded: true }));
    const { io: context, err } = io({ env: { QUORUM_SKIP: '1' }, fetchImpl });
    const code = await runCli(['review', '--diff', '/tmp/missing.diff'], context);
    expect(code).toBe(EXIT.ok);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(String(fetchImpl.mock.calls[0]![0])).toContain('/v1/bypass');
    expect(err.join('')).toContain('skipped');
  });

  it('runs a review and returns the artifact verdict code', async () => {
    const artifact = {
      schema: 'quorum.review/1',
      verdict: 'block',
      summary: 'One blocker.',
      risk: { score: 70, band: 'high' },
      findings: [{ id: 'f1', severity: 'blocker', title: 'Missing test', path: 'a.ts', lineStart: 4, category: 'tests' }],
      degraded: [],
    };
    const fetchImpl = vi.fn(async (url: RequestInfo | URL) => {
      const target = String(url);
      if (target.endsWith('/v1/reviews')) return Response.json({ reviewId: 'r1', sessionId: 's1', status: 'queued' }, { status: 202 });
      if (target.endsWith('/v1/reviews/r1')) return Response.json({ review: { id: 'r1', status: 'succeeded', verdict: 'block', error: null, degraded: [] } });
      if (target.endsWith('/v1/reviews/r1/artifact')) return Response.json({ artifact });
      return new Response('not found', { status: 404 });
    });
    const { io: context, out } = io({ fetchImpl });
    const { writeFile, mkdtemp } = await import('node:fs/promises');
    const { tmpdir } = await import('node:os');
    const { join } = await import('node:path');
    const dir = await mkdtemp(join(tmpdir(), 'quorum-cli-'));
    const diffPath = join(dir, 'change.diff');
    await writeFile(diffPath, '--- a/a.ts\n+++ b/a.ts\n@@ -1 +1 @@\n-a\n+b\n');
    const code = await runCli(['review', '--diff', diffPath, '--json'], context);
    expect(code).toBe(EXIT.block);
    expect(JSON.parse(out.join(''))).toMatchObject({ verdict: 'block' });
  });
});
