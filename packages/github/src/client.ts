import { parseDiff } from '@quorum/engine';
import type { GitHostPort, MinedComment, ParsedDiff, PrMeta, PullRequestRef, ReviewComment } from '@quorum/engine';
import { createAppJwt } from './jwt.js';
import type { GitHubAppConfig, GitHubInstallation, GitHubRateLimitSnapshot, GitHubRepo } from './types.js';

interface GitHubPull {
  id: number;
  number: number;
  title: string;
  body: string | null;
  user: { login: string };
  state: string;
  draft: boolean;
  merged: boolean;
  base: { ref: string; sha: string };
  head: { ref: string; sha: string };
  additions: number;
  deletions: number;
  changed_files: number;
  html_url: string;
  labels: Array<{ name: string }>;
  created_at: string;
  updated_at: string;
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

const DEFAULT_API = 'https://api.github.com';

function parseHeaderNumber(value: string | null): number | null {
  if (value === null) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
}

export class GitHubApiError extends Error {
  constructor(
    readonly status: number,
    readonly method: string,
    readonly path: string,
    readonly detail: string,
  ) {
    super(`GitHub ${method} ${path} failed: ${status} ${detail}`);
  }
}

export class GitHubApiBudgetError extends Error {
  constructor(readonly installationId: number, readonly retryAt: string) {
    super(`GitHub API budget exhausted for installation ${installationId}; retry after ${retryAt}`);
    this.name = 'GitHubApiBudgetError';
  }
}

export class GitHubAppClient implements GitHostPort {
  private token: { value: string; expiresAt: number } | null = null;
  private appJwt: { value: string; expiresAt: number } | null = null;
  private lastRepo: string | null = null;
  private readonly apiBase: string;
  private readonly fetchImpl: typeof fetch;
  private readonly now: () => number;

  constructor(
    private readonly config: GitHubAppConfig,
    readonly installationId: number,
  ) {
    this.apiBase = config.apiBaseUrl?.replace(/\/$/, '') ?? DEFAULT_API;
    this.fetchImpl = config.fetchImpl ?? fetch;
    this.now = config.now ?? Date.now;
  }

  private async getAppJwt(): Promise<string> {
    const now = this.now();
    if (this.appJwt && this.appJwt.expiresAt > now + 60_000) return this.appJwt.value;
    const value = createAppJwt(this.config.appId, this.config.privateKey, now);
    this.appJwt = { value, expiresAt: now + 8 * 60_000 };
    return value;
  }

  async getToken(): Promise<string> {
    const now = this.now();
    if (this.token && this.token.expiresAt > now + 60_000) return this.token.value;
    const jwt = await this.getAppJwt();
    const response = await this.fetchImpl(`${this.apiBase}/app/installations/${this.installationId}/access_tokens`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${jwt}`,
        accept: 'application/vnd.github+json',
        'user-agent': 'quorum-review',
        'x-github-api-version': '2022-11-28',
      },
    });
    if (!response.ok) {
      throw new GitHubApiError(response.status, 'POST', `/app/installations/${this.installationId}/access_tokens`, await safeText(response));
    }
    const body = (await response.json()) as { token: string; expires_at: string };
    this.token = { value: body.token, expiresAt: new Date(body.expires_at).getTime() };
    return body.token;
  }

  async getInstallation(): Promise<GitHubInstallation> {
    await this.beforeApiRequest();
    const jwt = await this.getAppJwt();
    const response = await this.fetchImpl(`${this.apiBase}/app/installations/${this.installationId}`, {
      headers: this.appHeaders(jwt),
    });
    await this.recordApiResponse(response);
    if (!response.ok) throw new GitHubApiError(response.status, 'GET', `/app/installations/${this.installationId}`, await safeText(response));
    const body = (await response.json()) as { id: number; account: { login: string; type: string }; repository_selection: string };
    return { id: body.id, accountLogin: body.account.login, accountType: body.account.type, repositorySelection: body.repository_selection };
  }

  async listInstallationRepos(): Promise<GitHubRepo[]> {
    const token = await this.getToken();
    const repos: GitHubRepo[] = [];
    for (let page = 1; page <= 10; page += 1) {
      await this.beforeApiRequest();
      const response = await this.fetchImpl(`${this.apiBase}/installation/repositories?per_page=100&page=${page}`, {
        headers: this.tokenHeaders(token),
      });
      await this.recordApiResponse(response);
      if (!response.ok) throw new GitHubApiError(response.status, 'GET', '/installation/repositories', await safeText(response));
      const body = (await response.json()) as {
        repositories: Array<{ id: number; full_name: string; private: boolean; default_branch: string; language: string | null; html_url: string }>;
      };
      for (const repo of body.repositories) {
        repos.push({
          id: repo.id,
          fullName: repo.full_name,
          private: repo.private,
          defaultBranch: repo.default_branch,
          language: repo.language,
          htmlUrl: repo.html_url,
        });
      }
      if (body.repositories.length < 100) break;
    }
    return repos;
  }

  private appHeaders(jwt: string): Record<string, string> {
    return {
      authorization: `Bearer ${jwt}`,
      accept: 'application/vnd.github+json',
      'user-agent': 'quorum-review',
      'x-github-api-version': '2022-11-28',
    };
  }

  private tokenHeaders(token: string, extra: Record<string, string> = {}): Record<string, string> {
    return {
      authorization: `Bearer ${token}`,
      accept: 'application/vnd.github+json',
      'user-agent': 'quorum-review',
      'x-github-api-version': '2022-11-28',
      ...extra,
    };
  }

  private async beforeApiRequest(): Promise<void> {
    await this.config.beforeApiRequest?.(this.installationId);
  }

  private async recordApiResponse(response: Response): Promise<void> {
    if (!this.config.recordApiResponse) return;
    const resetSeconds = parseHeaderNumber(response.headers.get('x-ratelimit-reset'));
    const retryAfterSeconds = parseHeaderNumber(response.headers.get('retry-after'));
    const snapshot: GitHubRateLimitSnapshot = {
      status: response.status,
      limit: parseHeaderNumber(response.headers.get('x-ratelimit-limit')),
      remaining: parseHeaderNumber(response.headers.get('x-ratelimit-remaining')),
      resetAt: resetSeconds === null ? null : new Date(resetSeconds * 1000).toISOString(),
      retryAt: retryAfterSeconds === null ? null : new Date(this.now() + retryAfterSeconds * 1000).toISOString(),
      resource: response.headers.get('x-ratelimit-resource'),
    };
    if (snapshot.limit === null && snapshot.remaining === null && snapshot.resetAt === null && snapshot.retryAt === null) return;
    // Budget telemetry must not turn a successful GitHub mutation into a retry,
    // which could duplicate a review or comment.
    await this.config.recordApiResponse(this.installationId, snapshot).catch(() => undefined);
  }

  private async request(path: string, init: RequestInit = {}, accept = 'application/vnd.github+json'): Promise<Response> {
    await this.beforeApiRequest();
    const token = await this.getToken();
    const headers = new Headers(init.headers);
    for (const [key, value] of Object.entries(this.tokenHeaders(token, { accept: accept }))) headers.set(key, value);
    if (init.body && !headers.has('content-type')) headers.set('content-type', 'application/json');
    const method = init.method ?? 'GET';
    const response = await this.fetchImpl(`${this.apiBase}${path}`, { ...init, headers });
    await this.recordApiResponse(response);
    if (!response.ok) throw new GitHubApiError(response.status, method, path, await safeText(response));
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
    const response = await this.request(`/repos/${ref.repo}/pulls/${ref.number}`, {}, 'application/vnd.github.v3.diff');
    return parseDiff(await response.text());
  }

  async getDiffText(ref: PullRequestRef): Promise<string> {
    const response = await this.request(`/repos/${ref.repo}/pulls/${ref.number}`, {}, 'application/vnd.github.v3.diff');
    return response.text();
  }

  async getBranchDiff(repo: string, branch: string, baseBranch: string): Promise<ParsedDiff> {
    const response = await this.request(
      `/repos/${repo}/compare/${encodeURIComponent(baseBranch)}...${encodeURIComponent(branch)}`,
      {},
      'application/vnd.github.v3.diff',
    );
    return parseDiff(await response.text());
  }

  async listReviewComments(ref: PullRequestRef): Promise<ReviewComment[]> {
    const response = await this.request(`/repos/${ref.repo}/pulls/${ref.number}/comments?per_page=100`);
    const rows = (await response.json()) as GitHubComment[];
    return rows.map((row) => ({ id: String(row.id), path: row.path, line: row.line ?? undefined, body: row.body, author: row.user.login }));
  }

  async getFile(repo: string, path: string, ref: string): Promise<string | null> {
    const response = await this.request(`/repos/${repo}/contents/${encodeURIComponent(path)}?ref=${encodeURIComponent(ref)}`, {}, 'application/vnd.github.raw+json');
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
        output: { title: input.title, summary: input.summary, annotations: (input.annotations ?? []).slice(0, 50) },
      }),
    });
    const body = (await response.json()) as { id: number };
    return body.id;
  }

  async updateCheckRun(checkRunId: number, input: Parameters<GitHostPort['createCheckRun']>[0]): Promise<void> {
    await this.request(`/repos/${input.repo}/check-runs/${checkRunId}`, {
      method: 'PATCH',
      body: JSON.stringify({
        status: input.status,
        ...(input.conclusion ? { conclusion: input.conclusion } : {}),
        ...(input.detailsUrl ? { details_url: input.detailsUrl } : {}),
        output: { title: input.title, summary: input.summary, annotations: (input.annotations ?? []).slice(0, 50) },
      }),
    });
  }

  async createReview(input: Parameters<GitHostPort['createReview']>[0]): Promise<number> {
    const response = await this.request(`/repos/${input.repo}/pulls/${input.number}/reviews`, {
      method: 'POST',
      body: JSON.stringify({
        commit_id: input.commitSha,
        body: input.body,
        event: 'COMMENT',
        comments: input.comments.map((comment) => ({ path: comment.path, line: comment.line, side: comment.side, body: comment.body })),
      }),
    });
    const body = (await response.json()) as { id: number };
    return body.id;
  }

  async postIssueComment(ref: PullRequestRef, body: string): Promise<number> {
    this.lastRepo = ref.repo;
    const response = await this.request(`/repos/${ref.repo}/issues/${ref.number}/comments`, {
      method: 'POST',
      body: JSON.stringify({ body }),
    });
    const row = (await response.json()) as { id: number };
    return row.id;
  }

  async updateComment(id: number, body: string): Promise<void> {
    if (!this.lastRepo) throw new Error('updateComment requires a prior repository call');
    await this.request(`/repos/${this.lastRepo}/issues/comments/${id}`, { method: 'PATCH', body: JSON.stringify({ body }) });
  }

  async resolveThread(threadNodeId: string): Promise<void> {
    await this.beforeApiRequest();
    const token = await this.getToken();
    const response = await this.fetchImpl(`${this.apiBase}/graphql`, {
      method: 'POST',
      headers: this.tokenHeaders(token, { 'content-type': 'application/json' }),
      body: JSON.stringify({
        query: 'mutation($id:ID!){resolveReviewThread(input:{threadId:$id}){thread{id isResolved}}}',
        variables: { id: threadNodeId },
      }),
    });
    await this.recordApiResponse(response);
    if (!response.ok) throw new GitHubApiError(response.status, 'POST', '/graphql', await safeText(response));
    const body = (await response.json()) as { errors?: Array<{ message: string }> };
    if (body.errors?.length) throw new Error(`GitHub resolveReviewThread failed: ${body.errors[0]!.message}`);
  }

  async *listUserReviewComments(repo: string, login: string, sinceISO: string, max: number): AsyncIterable<MinedComment> {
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
        yield { id: String(row.id), url: row.html_url, path: row.path, body: row.body, diffHunk: row.diff_hunk, createdAt: row.created_at, repo };
        if (yielded >= max) break;
      }
    }
  }
}

export interface GitHubOAuthConfig {
  clientId: string;
  clientSecret: string;
  apiBaseUrl?: string;
  fetchImpl?: typeof fetch;
}

export interface GitHubOAuthUser {
  id: number;
  login: string;
  name: string | null;
  email: string | null;
  avatarUrl: string | null;
}

export function githubAuthorizeUrl(config: Pick<GitHubOAuthConfig, 'clientId'>, redirectUri: string, state: string): string {
  const params = new URLSearchParams({
    client_id: config.clientId,
    redirect_uri: redirectUri,
    state,
    scope: 'read:user user:email',
  });
  return `https://github.com/login/oauth/authorize?${params.toString()}`;
}

export async function exchangeGithubCode(config: GitHubOAuthConfig, code: string, redirectUri: string): Promise<string> {
  const fetchImpl = config.fetchImpl ?? fetch;
  const response = await fetchImpl('https://github.com/login/oauth/access_token', {
    method: 'POST',
    headers: { accept: 'application/json', 'content-type': 'application/json' },
    body: JSON.stringify({ client_id: config.clientId, client_secret: config.clientSecret, code, redirect_uri: redirectUri }),
  });
  if (!response.ok) throw new GitHubApiError(response.status, 'POST', '/login/oauth/access_token', await safeText(response));
  const body = (await response.json()) as { access_token?: string; error?: string; error_description?: string };
  if (!body.access_token) throw new Error(`GitHub OAuth failed: ${body.error ?? 'no token'} ${body.error_description ?? ''}`);
  return body.access_token;
}

export async function fetchGithubUser(config: GitHubOAuthConfig, accessToken: string): Promise<GitHubOAuthUser> {
  const fetchImpl = config.fetchImpl ?? fetch;
  const apiBase = config.apiBaseUrl?.replace(/\/$/, '') ?? DEFAULT_API;
  const headers = { authorization: `Bearer ${accessToken}`, accept: 'application/vnd.github+json', 'user-agent': 'quorum-review' };
  const response = await fetchImpl(`${apiBase}/user`, { headers });
  if (!response.ok) throw new GitHubApiError(response.status, 'GET', '/user', await safeText(response));
  const user = (await response.json()) as { id: number; login: string; name: string | null; email: string | null; avatar_url: string | null };
  let email = user.email;
  if (!email) {
    const emailsResponse = await fetchImpl(`${apiBase}/user/emails`, { headers });
    if (emailsResponse.ok) {
      const emails = (await emailsResponse.json()) as Array<{ email: string; primary: boolean; verified: boolean }>;
      email = emails.find((entry) => entry.primary && entry.verified)?.email ?? emails.find((entry) => entry.verified)?.email ?? null;
    }
  }
  return { id: user.id, login: user.login, name: user.name, email, avatarUrl: user.avatar_url };
}

async function safeText(response: Response): Promise<string> {
  try {
    return (await response.text()).slice(0, 300);
  } catch {
    return '';
  }
}
