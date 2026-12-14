export interface GitHubAppConfig {
  appId: string;
  privateKey: string;
  appSlug?: string;
  apiBaseUrl?: string;
  fetchImpl?: typeof fetch;
  now?: () => number;
  beforeApiRequest?: (installationId: number) => Promise<void>;
  recordApiResponse?: (installationId: number, snapshot: GitHubRateLimitSnapshot) => Promise<void>;
}

export interface GitHubRateLimitSnapshot {
  status: number;
  limit: number | null;
  remaining: number | null;
  resetAt: string | null;
  retryAt: string | null;
  resource: string | null;
}

export interface GitHubInstallation {
  id: number;
  accountLogin: string;
  accountType: string;
  repositorySelection: string;
}

export interface GitHubRepo {
  id: number;
  fullName: string;
  private: boolean;
  defaultBranch: string;
  language: string | null;
  htmlUrl: string;
}

export interface GitHubWebhookPayload {
  action?: string;
  installation?: {
    id: number;
    account?: { login?: string; type?: string };
    repository_selection?: string;
    suspended_at?: string | null;
  };
  repositories?: Array<{ id: number; full_name: string; private: boolean; default_branch?: string; language?: string | null }>;
  repositories_added?: Array<{ id: number; full_name: string; private: boolean; default_branch?: string; language?: string | null }>;
  repositories_removed?: Array<{ id: number; full_name: string }>;
  repository?: {
    id: number;
    full_name: string;
    private: boolean;
    default_branch?: string;
    language?: string | null;
  };
  pull_request?: {
    id: number;
    number: number;
    title: string;
    body: string | null;
    user: { login: string };
    state: string;
    draft: boolean;
    merged: boolean;
    merged_at: string | null;
    base: { ref: string; sha: string };
    head: { ref: string; sha: string };
    additions: number;
    deletions: number;
    changed_files: number;
    html_url: string;
    labels: Array<{ name: string }>;
    created_at: string;
    updated_at: string;
    diff_url?: string;
    head_repo?: { full_name: string } | null;
  };
  issue?: {
    number: number;
    pull_request?: { url: string };
  };
  comment?: {
    id: number;
    body: string;
    user: { login: string; type?: string };
  };
  check_run?: {
    id: number;
    external_id?: string | null;
    head_sha: string;
    conclusion: string | null;
    app?: { id: number } | null;
    pull_requests?: Array<{ number: number }>;
  };
  sender?: { login: string; type?: string };
}

export type GitHubWebhookEventName =
  | 'installation'
  | 'installation_repositories'
  | 'pull_request'
  | 'issue_comment'
  | 'check_run'
  | 'ping'
  | string;

export interface VerifyWebhookInput {
  secret: string;
  rawBody: string;
  signatureHeader: string | string[] | undefined;
}
