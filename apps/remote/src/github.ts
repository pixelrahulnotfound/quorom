import { SignJWT, importPKCS8 } from 'jose';
import { parseDiff } from '@quorum/engine';
import type { GitHostPort, MinedComment, ParsedDiff, PrMeta, PullRequestRef, ReviewComment } from '@quorum/engine';
import type { Env } from './env';

interface GitHubPull {
  id: number;
  number: number;
  title: string;
  body: string | null;
  user: { login: string };
  state: string;
  draft: boolean;
  base: { ref: string; sha: string };
  head: { ref: string; sha: string };
  additions: number;
  deletions: number;
  changed_files: number;
  html_url: string;
  labels: Array<{ name: string }>;
  created_at: string;
  updated_at: string;
  merged: boolean;
}

interface GitHubComment {
  id: number;
  path: string;
  line?: number | null;
  body: string;
  user: { login: string };
  created_at: string;
  html_url: string;
  diff_hunk?: string;
}

export class GitHubClient implements GitHostPort {
  private token: { value: string; expiresAt: number } | null = null;
  private appJwt: string | null = null;
  private lastRepo: string | null = null;

  constructor(
    private readonly env: Env,
    private readonly installationId: number,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {}

  private async getAppJwt(): Promise<string> {
    if (this.appJwt) return this.appJwt;
    if (!this.env.GITHUB_APP_ID || !this.env.GITHUB_PRIVATE_KEY) {
      throw new Error('GitHub App credentials are not configured');
    }
    const key = this.env.GITHUB_PRIVATE_KEY.includes('BEGIN')
      ? this.env.GITHUB_PRIVATE_KEY.replace(/\\n/g, '\n')
      : Buffer.from(this.env.GITHUB_PRIVATE_KEY, 'base64').toString('utf8');
    const privateKey = await importPKCS8(key, 'RS256');
    const now = Math.floor(Date.now() / 1000);
    this.appJwt = await new SignJWT({})
      .setProtectedHeader({ alg: 'RS256' })
      .setIssuedAt(now - 60)
      .setExpirationTime(now + 9 * 60)
      .setIssuer(this.env.GITHUB_APP_ID)
      .sign(privateKey);
    return this.appJwt;
  }

  private async getToken(): Promise<string> {
    if (this.token && this.token.expiresAt > Date.now() + 60_000) return this.token.value;
    const jwt = await this.getAppJwt();
    const response = await this.fetchImpl(
      `https://api.github.com/app/installations/${this.installationId}/access_tokens`,
      {
        method: 'POST',
        headers: {
          authorization: `Bearer ${jwt}`,
          accept: 'application/vnd.github+json',
          'user-agent': 'quorum-review',
          'x-github-api-version': '2022-11-28',
        },
      },
    );
    if (!response.ok) throw new Error(`GitHub installation token failed: ${response.status}`);
    const body = (await response.json()) as { token: string; expires_at: string };
    this.token = { value: body.token, expiresAt: new Date(body.expires_at).getTime() };
    return body.token;
  }

  private async request(path: string, init: RequestInit = {}): Promise<Response> {
    const token = await this.getToken();
    const headers = new Headers(init.headers);
    headers.set('authorization', `Bearer ${token}`);
    headers.set('accept', headers.get('accept') ?? 'application/vnd.github+json');
    headers.set('user-agent', 'quorum-review');
    headers.set('x-github-api-version', '2022-11-28');
    if (init.body && !headers.has('content-type')) headers.set('content-type', 'application/json');
    const response = await this.fetchImpl(`https://api.github.com${path}`, { ...init, headers });
    if (!response.ok) {
      const text = await response.text();
      throw new Error(`GitHub ${init.method ?? 'GET'} ${path} failed: ${response.status} ${text.slice(0, 300)}`);
    }
    return response;
  }

  async getPullRequest(ref: PullRequestRef): Promise<PrMeta> {
    this.lastRepo = ref.repo;
    const response = await this.request(`/repos/${ref.repo}/pulls/${ref.number}`);
    const pull = (await response.json()) as GitHubPull;
    return {
      id: pull.id,
      number: pull.number,
      title: pull.title,
      body: pull.body ?? '',
      authorLogin: pull.user.login,
      state: pull.merged ? 'merged' : pull.state === 'closed' ? 'closed' : pull.draft ? 'draft' : 'open',
      baseRef: pull.base.ref,
      headRef: pull.head.ref,
      baseSha: pull.base.sha,
      headSha: pull.head.sha,
      additions: pull.additions,
      deletions: pull.deletions,
      changedFiles: pull.changed_files,
      htmlUrl: pull.html_url,
      repoFullName: ref.repo,
      draft: pull.draft,
      labels: pull.labels.map((label) => label.name),
      createdAt: pull.created_at,
      updatedAt: pull.updated_at,
    };
  }

  async getDiff(ref: PullRequestRef): Promise<ParsedDiff> {
    const response = await this.request(`/repos/${ref.repo}/pulls/${ref.number}`, {
      headers: { accept: 'application/vnd.github.v3.diff' },
    });
    return parseDiff(await response.text());
  }

  async getBranchDiff(repo: string, branch: string, baseBranch: string): Promise<ParsedDiff> {
    const response = await this.request(`/repos/${repo}/compare/${encodeURIComponent(baseBranch)}...${encodeURIComponent(branch)}`, {
      headers: { accept: 'application/vnd.github.v3.diff' },
    });
    return parseDiff(await response.text());
  }

  async listReviewComments(ref: PullRequestRef): Promise<ReviewComment[]> {
    const response = await this.request(`/repos/${ref.repo}/pulls/${ref.number}/comments?per_page=100`);
    const rows = (await response.json()) as GitHubComment[];
    return rows.map((row) => ({
      id: String(row.id),
      path: row.path,
      line: row.line ?? undefined,
      body: row.body,
      author: row.user.login,
    }));
  }

  async getFile(repo: string, path: string, ref: string): Promise<string | null> {
    const response = await this.fetchImpl(`https://api.github.com/repos/${repo}/contents/${encodeURIComponent(path)}?ref=${encodeURIComponent(ref)}`, {
      headers: {
        authorization: `Bearer ${await this.getToken()}`,
        accept: 'application/vnd.github.raw+json',
        'user-agent': 'quorum-review',
        'x-github-api-version': '2022-11-28',
      },
    });
    if (response.status === 404) return null;
    if (!response.ok) throw new Error(`GitHub getFile ${path} failed: ${response.status}`);
    return response.text();
  }

  async createCheckRun(input: Parameters<GitHostPort['createCheckRun']>[0]): Promise<number> {
    const response = await this.request(`/repos/${input.repo}/check-runs`, {
      method: 'POST',
      body: JSON.stringify({
        name: 'Quorum',
        head_sha: input.headSha,
        status: input.status,
        ...(input.conclusion ? { conclusion: input.conclusion } : {}),
        ...(input.detailsUrl ? { details_url: input.detailsUrl } : {}),
        ...(input.externalId ? { external_id: input.externalId } : {}),
        output: {
          title: input.title,
          summary: input.summary,
          annotations: input.annotations?.slice(0, 50),
        },
      }),
    });
    const body = (await response.json()) as { id: number };
    return body.id;
  }

  async createReview(input: Parameters<GitHostPort['createReview']>[0]): Promise<number> {
    const response = await this.request(`/repos/${input.repo}/pulls/${input.number}/reviews`, {
      method: 'POST',
      body: JSON.stringify({
        commit_id: input.commitSha,
        body: input.body,
        event: 'COMMENT',
        comments: input.comments,
      }),
    });
    const body = (await response.json()) as { id: number };
    return body.id;
  }

  async postIssueComment(ref: PullRequestRef, body: string): Promise<number> {
    const response = await this.request(`/repos/${ref.repo}/issues/${ref.number}/comments`, {
      method: 'POST',
      body: JSON.stringify({ body }),
    });
    const row = (await response.json()) as { id: number };
    return row.id;
  }

  async updateComment(id: number, body: string): Promise<void> {
    if (!this.lastRepo) throw new Error('updateComment requires a prior getPullRequest call');
    await this.request(`/repos/${this.lastRepo}/issues/comments/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ body }),
    });
  }

  async resolveThread(_threadNodeId: string): Promise<void> {
    return;
  }

  async *listUserReviewComments(
    repo: string,
    login: string,
    sinceISO: string,
    max: number,
  ): AsyncIterable<MinedComment> {
    let yielded = 0;
    for (let page = 1; page <= 8 && yielded < max; page += 1) {
      const response = await this.request(
        `/repos/${repo}/pulls/comments?per_page=100&sort=created&direction=desc&since=${encodeURIComponent(sinceISO)}&page=${page}`,
      );
      const rows = (await response.json()) as GitHubComment[];
      if (rows.length === 0) break;
      for (const row of rows) {
        if (row.user.login !== login) continue;
        yielded += 1;
        yield {
          id: String(row.id),
          url: row.html_url,
          path: row.path,
          body: row.body,
          diffHunk: row.diff_hunk,
          createdAt: row.created_at,
          repo,
        };
        if (yielded >= max) break;
      }
    }
  }
}
