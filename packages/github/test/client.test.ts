import { generateKeyPairSync } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { GitHubApiBudgetError, GitHubAppClient, type GitHubAppConfig } from '../src/index.js';

const { privateKey } = generateKeyPairSync('rsa', {
  modulusLength: 2048,
  publicKeyEncoding: { type: 'spki', format: 'pem' },
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
});

interface Call {
  method: string;
  url: string;
  body?: string;
  authorization?: string;
  accept?: string;
}

function fakeFetch(handler: (call: Call) => { status?: number; body: unknown; headers?: Record<string, string> }) {
  const calls: Call[] = [];
  const impl = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    const headers = new Headers(init?.headers);
    const call: Call = {
      method: init?.method ?? 'GET',
      url,
      body: typeof init?.body === 'string' ? init.body : undefined,
      authorization: headers.get('authorization') ?? undefined,
      accept: headers.get('accept') ?? undefined,
    };
    calls.push(call);
    const result = handler(call);
    return new Response(JSON.stringify(result.body), { status: result.status ?? 200, headers: { 'content-type': 'application/json', ...result.headers } });
  }) as unknown as typeof fetch;
  return { impl, calls };
}

function config(fetchImpl: typeof fetch): GitHubAppConfig {
  return { appId: '42', privateKey, fetchImpl, now: () => Date.UTC(2026, 0, 1) };
}

const tokenResponse = { token: 'inst-token', expires_at: '2026-01-01T01:00:00Z' };

describe('GitHubAppClient', () => {
  it('mints an installation token and maps a pull request', async () => {
    const { impl, calls } = fakeFetch((call) => {
      if (call.url.endsWith('/access_tokens')) return { body: tokenResponse };
      return {
        body: {
          id: 9,
          number: 7,
          title: 'Add auth',
          body: 'desc',
          user: { login: 'octocat' },
          state: 'open',
          draft: false,
          merged: false,
          base: { ref: 'main', sha: 'base-sha' },
          head: { ref: 'feature', sha: 'head-sha' },
          additions: 3,
          deletions: 1,
          changed_files: 2,
          html_url: 'https://github.com/acme/app/pull/7',
          labels: [{ name: 'bug' }],
          created_at: '2026-01-01T00:00:00Z',
          updated_at: '2026-01-01T00:00:00Z',
        },
      };
    });
    const client = new GitHubAppClient(config(impl), 99);
    const pr = await client.getPullRequest({ repo: 'acme/app', number: 7 });
    expect(pr).toMatchObject({ number: 7, repoFullName: 'acme/app', baseSha: 'base-sha', headSha: 'head-sha', labels: ['bug'] });
    expect(calls[0]!.url).toContain('/app/installations/99/access_tokens');
    expect(calls[1]!.authorization).toBe('Bearer inst-token');
  });

  it('caps check-run annotations and posts inline review comments', async () => {
    const { impl, calls } = fakeFetch((call) => {
      if (call.url.endsWith('/access_tokens')) return { body: tokenResponse };
      return { body: { id: 555 } };
    });
    const client = new GitHubAppClient(config(impl), 99);
    const annotations = Array.from({ length: 60 }, (_, index) => ({
      path: 'src/a.ts',
      startLine: index + 1,
      endLine: index + 1,
      level: 'warning' as const,
      message: 'm',
      title: 't',
    }));
    await client.createCheckRun({ repo: 'acme/app', headSha: 'sha', status: 'completed', conclusion: 'neutral', title: 'Quorum', summary: 's', annotations });
    const checkBody = JSON.parse(calls[1]!.body!) as { output: { annotations: unknown[] } };
    expect(checkBody.output.annotations).toHaveLength(50);

    await client.createReview({ repo: 'acme/app', number: 7, commitSha: 'sha', body: 'summary', comments: [{ path: 'src/a.ts', line: 3, side: 'RIGHT', body: 'fix' }] });
    const reviewBody = JSON.parse(calls[2]!.body!) as { event: string; comments: Array<{ path: string; line: number }> };
    expect(reviewBody.event).toBe('COMMENT');
    expect(reviewBody.comments[0]).toMatchObject({ path: 'src/a.ts', line: 3 });
  });

  it('lists installation repositories across pages', async () => {
    let page = 0;
    const { impl } = fakeFetch((call) => {
      if (call.url.endsWith('/access_tokens')) return { body: tokenResponse };
      page += 1;
      if (page === 1) return { body: { repositories: [{ id: 1, full_name: 'acme/a', private: true, default_branch: 'main', language: 'TS', html_url: 'u' }] } };
      return { body: { repositories: [] } };
    });
    const client = new GitHubAppClient(config(impl), 99);
    const repos = await client.listInstallationRepos();
    expect(repos).toEqual([{ id: 1, fullName: 'acme/a', private: true, defaultBranch: 'main', language: 'TS', htmlUrl: 'u' }]);
  });

  it('records GitHub rate-limit headers for the installation', async () => {
    const snapshots: Array<{ status: number; limit: number | null; remaining: number | null; resetAt: string | null }> = [];
    const { impl } = fakeFetch((call) => {
      if (call.url.endsWith('/access_tokens')) return { body: tokenResponse };
      return {
        body: { id: 9, number: 7, title: 'Budget', body: null, user: { login: 'octocat' }, state: 'open', draft: false, merged: false,
          base: { ref: 'main', sha: 'base' }, head: { ref: 'feature', sha: 'head' }, additions: 1, deletions: 0, changed_files: 1,
          html_url: 'https://github.com/acme/app/pull/7', labels: [], created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z' },
        headers: { 'x-ratelimit-limit': '5000', 'x-ratelimit-remaining': '17', 'x-ratelimit-reset': '1767229200', 'x-ratelimit-resource': 'core' },
      };
    });
    const client = new GitHubAppClient({
      ...config(impl),
      beforeApiRequest: async (installationId) => { expect(installationId).toBe(99); },
      recordApiResponse: async (installationId, snapshot) => {
        expect(installationId).toBe(99);
        snapshots.push(snapshot);
      },
    }, 99);

    await client.getPullRequest({ repo: 'acme/app', number: 7 });
    expect(snapshots).toEqual([{ status: 200, limit: 5000, remaining: 17, resetAt: '2026-01-01T01:00:00.000Z', retryAt: null, resource: 'core' }]);
  });

  it('blocks API calls when the shared budget guard reports exhaustion', async () => {
    const { impl, calls } = fakeFetch((call) => ({ body: call.url.endsWith('/access_tokens') ? tokenResponse : {} }));
    const client = new GitHubAppClient({
      ...config(impl),
      beforeApiRequest: async () => { throw new GitHubApiBudgetError(99, '2026-01-01T01:00:00.000Z'); },
    }, 99);

    await expect(client.getPullRequest({ repo: 'acme/app', number: 7 })).rejects.toBeInstanceOf(GitHubApiBudgetError);
    expect(calls).toHaveLength(0);
  });
});
