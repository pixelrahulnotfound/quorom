import { randomUUID } from 'node:crypto';
import type pg from 'pg';
import { Database } from './db.js';
import type {
  A2ATaskRow,
  ApiKey,
  AuditEvent,
  AuthSession,
  ByokKey,
  DataDeletionRequest,
  EmailOutboxItem,
  Finding,
  FindingInput,
  GithubPublication,
  GithubApiBudget,
  GithubApiBudgetSnapshot,
  Json,
  Membership,
  MembershipRole,
  PolicyRecord,
  ProfileRecord,
  Repo,
  ReviewSession,
  ReviewSessionStatus,
  ReviewSource,
  Run,
  RunStatus,
  Subscription,
  Tenant,
  TenantInvite,
  User,
  Verdict,
} from './types.js';

const now = () => new Date().toISOString();

function mapTenant(row: Record<string, unknown>): Tenant {
  return {
    id: String(row.id),
    name: String(row.name),
    slug: String(row.slug),
    plan: row.plan as Tenant['plan'],
    region: String(row.region),
    status: row.status as Tenant['status'],
    cloudId: (row.cloud_id as string | null) ?? null,
    installationId: row.installation_id == null ? null : Number(row.installation_id),
    createdAt: new Date(row.created_at as string).toISOString(),
    updatedAt: new Date((row.updated_at as string) ?? (row.created_at as string)).toISOString(),
    deletedAt: row.deleted_at ? new Date(row.deleted_at as string).toISOString() : null,
  };
}

function mapUser(row: Record<string, unknown>): User {
  return {
    id: String(row.id),
    email: String(row.email),
    name: (row.name as string | null) ?? null,
    avatar: (row.avatar as string | null) ?? null,
    status: row.status as User['status'],
    createdAt: new Date(row.created_at as string).toISOString(),
  };
}

function mapRepo(row: Record<string, unknown>): Repo {
  return {
    id: String(row.id),
    tenantId: String(row.tenant_id),
    provider: String(row.provider),
    externalId: String(row.external_id),
    fullName: String(row.full_name),
    defaultBranch: (row.default_branch as string | null) ?? null,
    isPrivate: Boolean(row.is_private),
    language: (row.language as string | null) ?? null,
    indexStatus: row.index_status as Repo['indexStatus'],
    createdAt: new Date(row.created_at as string).toISOString(),
  };
}

function mapSession(row: Record<string, unknown>): ReviewSession {
  return {
    id: String(row.id),
    tenantId: String(row.tenant_id),
    repoId: (row.repo_id as string | null) ?? null,
    repoFullName: String(row.repo_full_name),
    actorId: (row.actor_id as string | null) ?? null,
    source: row.source as ReviewSource,
    baseSha: String(row.base_sha),
    headSha: String(row.head_sha),
    prNumber: row.pr_number == null ? null : Number(row.pr_number),
    prUrl: (row.pr_url as string | null) ?? null,
    diffHash: String(row.diff_hash),
    diff: String(row.diff),
    revision: Number(row.revision),
    status: row.status as ReviewSessionStatus,
    policyVersionId: (row.policy_version_id as string | null) ?? null,
    createdAt: new Date(row.created_at as string).toISOString(),
    updatedAt: new Date(row.updated_at as string).toISOString(),
  };
}

function mapRun(row: Record<string, unknown>): Run {
  return {
    id: String(row.id),
    tenantId: String(row.tenant_id),
    sessionId: (row.session_id as string | null) ?? null,
    repoId: (row.repo_id as string | null) ?? null,
    repo: String(row.repo ?? row.repo_full_name ?? ''),
    prNumber: row.pr_number == null ? null : Number(row.pr_number),
    prUrl: (row.pr_url as string | null) ?? null,
    trigger: String(row.trigger),
    status: row.status as RunStatus,
    headSha: String(row.head_sha ?? ''),
    revision: Number(row.revision ?? 1),
    verdict: (row.verdict as Verdict | null) ?? null,
    riskScore: row.risk_score == null ? null : Number(row.risk_score),
    costUsd: Number(row.cost_usd ?? 0),
    tokensIn: Number(row.tokens_in ?? 0),
    tokensOut: Number(row.tokens_out ?? 0),
    degraded: (row.degraded as string[]) ?? [],
    error: (row.error as string | null) ?? null,
    result: (row.result as Json) ?? null,
    createdAt: new Date(row.created_at as string).toISOString(),
    startedAt: row.started_at ? new Date(row.started_at as string).toISOString() : null,
    finishedAt: row.finished_at ? new Date(row.finished_at as string).toISOString() : null,
    updatedAt: new Date((row.updated_at as string) ?? (row.created_at as string)).toISOString(),
  };
}

function mapFinding(row: Record<string, unknown>, evidence: Finding['evidence']): Finding {
  return {
    id: String(row.id),
    tenantId: String(row.tenant_id),
    runId: String(row.run_id),
    level: row.level == null ? null : Number(row.level),
    category: String(row.category),
    severity: row.severity as Finding['severity'],
    confidence: Number(row.confidence ?? 0.5),
    origin: String(row.origin ?? 'reviewer'),
    path: String(row.path ?? ''),
    lineStart: Number(row.line_start ?? 0),
    lineEnd: Number(row.line_end ?? 0),
    side: (row.side as string | null) ?? null,
    title: String(row.title),
    body: String(row.body),
    suggestion: (row.suggestion as string | null) ?? null,
    fingerprint: String(row.fingerprint),
    status: String(row.status ?? 'open'),
    tasteRuleId: (row.taste_rule_id as string | null) ?? null,
    evidence,
    createdAt: new Date(row.created_at as string).toISOString(),
    updatedAt: new Date((row.updated_at as string) ?? (row.created_at as string)).toISOString(),
  };
}

export interface CreateSessionInput {
  tenantId: string;
  repoId?: string | null;
  repoFullName: string;
  actorId?: string | null;
  source: ReviewSource;
  baseSha: string;
  headSha: string;
  prNumber?: number | null;
  prUrl?: string | null;
  diffHash: string;
  diff: string;
  revision: number;
  policyVersionId?: string | null;
}

export interface CreateRunInput {
  tenantId: string;
  sessionId?: string | null;
  repoId?: string | null;
  repo: string;
  trigger: string;
  headSha: string;
  revision?: number;
  status?: RunStatus;
  policyVersionId?: string | null;
}

export interface UpdateRunInput {
  status?: RunStatus;
  verdict?: Verdict | null;
  riskScore?: number | null;
  costUsd?: number;
  tokensIn?: number;
  tokensOut?: number;
  degraded?: string[];
  error?: string | null;
  result?: Json;
  startedAt?: Date | null;
  finishedAt?: Date | null;
}

export class Store {
  constructor(readonly db: Database) {}

  async healthy(): Promise<boolean> {
    return this.db.healthy();
  }

  async listActiveTenantIds(): Promise<string[]> {
    const result = await this.db.query<{ id: string }>('SELECT id FROM quorum_active_tenant_ids()');
    return result.rows.map((row) => String(row.id));
  }

  // --- tenants ------------------------------------------------------------

  async createTenant(name: string, slug: string, plan = 'team'): Promise<Tenant> {
    const result = await this.db.createTenant(name, slug, plan);
    return mapTenant(result.rows[0]!);
  }

  async createWorkspace(input: { name: string; slug: string; userId: string; trialEndsAt: Date }): Promise<Tenant> {
    return this.db.withClient(async (client) => {
      await client.query('BEGIN');
      try {
        const created = await client.query('SELECT * FROM quorum_create_tenant($1, $2, $3)', [input.name, input.slug, 'team']);
        const tenant = mapTenant(created.rows[0]!);
        await this.db.setTenantContext(client, tenant.id);
        await client.query(
          "INSERT INTO memberships (tenant_id, user_id, role) VALUES ($1, $2, 'owner')",
          [tenant.id, input.userId],
        );
        await client.query(
          `INSERT INTO subscriptions (tenant_id, plan, status, seats, trial_ends_at)
           VALUES ($1, 'team', 'trialing', 1, $2)`,
          [tenant.id, input.trialEndsAt],
        );
        await client.query('COMMIT');
        return tenant;
      } catch (error) {
        await client.query('ROLLBACK').catch(() => undefined);
        throw error;
      }
    });
  }

  async getTenant(id: string): Promise<Tenant | null> {
    return this.db.withTenant(id, async (client) => {
      const result = await client.query('SELECT * FROM tenants WHERE id = $1', [id]);
      return result.rows[0] ? mapTenant(result.rows[0]) : null;
    });
  }

  async tenantByCloudId(cloudId: string): Promise<Tenant | null> {
    const result = await this.db.tenantByCloudId(cloudId);
    return result.rows[0] ? mapTenant(result.rows[0]) : null;
  }

  async tenantByInstallationId(installationId: number): Promise<Tenant | null> {
    const result = await this.db.tenantByInstallationId(installationId);
    return result.rows[0] ? mapTenant(result.rows[0]) : null;
  }

  async linkInstallation(tenantId: string, installationId: number, accountLogin = 'unknown'): Promise<void> {
    await this.db.withTenant(tenantId, async (client) => {
      await client.query('UPDATE tenants SET installation_id = $2, updated_at = now() WHERE id = $1', [tenantId, installationId]);
      await client.query(
        `INSERT INTO github_installations (tenant_id, installation_id, account_login)
         VALUES ($1, $2, $3)
         ON CONFLICT (installation_id) DO UPDATE SET tenant_id = EXCLUDED.tenant_id, account_login = EXCLUDED.account_login, suspended = false`,
        [tenantId, installationId, accountLogin],
      );
    });
  }

  async setInstallationSuspended(installationId: number, suspended: boolean): Promise<void> {
    await this.db.query('UPDATE github_installations SET suspended = $2 WHERE installation_id = $1', [installationId, suspended]);
  }

  async installationIsSuspended(installationId: number): Promise<boolean> {
    const result = await this.db.query('SELECT suspended FROM github_installations WHERE installation_id = $1', [installationId]);
    return Boolean(result.rows[0]?.suspended);
  }

  async unlinkInstallation(installationId: number): Promise<void> {
    const existing = await this.db.query('SELECT tenant_id FROM github_installations WHERE installation_id = $1', [installationId]);
    await this.db.query('DELETE FROM github_installations WHERE installation_id = $1', [installationId]);
    if (existing.rows[0]) await this.db.query('UPDATE tenants SET installation_id = NULL WHERE id = $1', [existing.rows[0].tenant_id]);
  }

  async softDeleteTenant(tenantId: string): Promise<void> {
    await this.db.withTenant(tenantId, async (client) => {
      await client.query("UPDATE tenants SET status = 'deleted', deleted_at = now(), updated_at = now() WHERE id = $1", [tenantId]);
    });
  }

  // --- users and memberships ---------------------------------------------

  async upsertUser(email: string, name?: string | null): Promise<User> {
    const result = await this.db.query(
      `INSERT INTO users (email, name) VALUES ($1, $2)
       ON CONFLICT (email) DO UPDATE SET name = COALESCE(EXCLUDED.name, users.name)
       RETURNING *`,
      [email.toLowerCase(), name ?? null],
    );
    return mapUser(result.rows[0]!);
  }

  async getUser(id: string): Promise<User | null> {
    const result = await this.db.query('SELECT * FROM users WHERE id = $1', [id]);
    return result.rows[0] ? mapUser(result.rows[0]) : null;
  }

  async getUserByEmail(email: string): Promise<User | null> {
    const result = await this.db.query('SELECT * FROM users WHERE email = $1', [email.toLowerCase()]);
    return result.rows[0] ? mapUser(result.rows[0]) : null;
  }

  async addMembership(tenantId: string, userId: string, role: MembershipRole): Promise<Membership> {
    return this.db.withTenant(tenantId, async (client) => {
      const result = await client.query(
        `INSERT INTO memberships (tenant_id, user_id, role) VALUES ($1, $2, $3)
         ON CONFLICT (tenant_id, user_id) DO UPDATE SET role = EXCLUDED.role
         RETURNING *`,
        [tenantId, userId, role],
      );
      const row = result.rows[0]!;
      return { tenantId: String(row.tenant_id), userId: String(row.user_id), role: row.role as MembershipRole, createdAt: new Date(row.created_at).toISOString() };
    });
  }

  async listMemberships(tenantId: string): Promise<Membership[]> {
    return this.db.withTenant(tenantId, async (client) => {
      const result = await client.query(
        `SELECT m.*, u.email, u.name FROM memberships m JOIN users u ON u.id = m.user_id
         WHERE m.tenant_id = $1 ORDER BY m.created_at`,
        [tenantId],
      );
      return result.rows.map((row) => ({
        tenantId: String(row.tenant_id),
        userId: String(row.user_id),
        role: row.role as MembershipRole,
        createdAt: new Date(row.created_at).toISOString(),
        email: row.email,
        name: row.name,
      }));
    });
  }

  async listUserMemberships(userId: string): Promise<Array<Membership & { tenantName: string; tenantSlug: string; tenantPlan: string }>> {
    const result = await this.db.query(
      `SELECT m.*, t.name AS tenant_name, t.slug AS tenant_slug, t.plan AS tenant_plan
       FROM memberships m JOIN tenants t ON t.id = m.tenant_id
       WHERE m.user_id = $1 AND t.status = 'active'
       ORDER BY m.created_at`,
      [userId],
    );
    return result.rows.map((row) => ({
      tenantId: String(row.tenant_id),
      userId: String(row.user_id),
      role: row.role as MembershipRole,
      createdAt: new Date(row.created_at).toISOString(),
      tenantName: String(row.tenant_name),
      tenantSlug: String(row.tenant_slug),
      tenantPlan: String(row.tenant_plan),
    }));
  }

  async getTenantBySlug(slug: string): Promise<Tenant | null> {
    const result = await this.db.query('SELECT * FROM tenants WHERE slug = $1', [slug]);
    return result.rows[0] ? mapTenant(result.rows[0]) : null;
  }

  async getMembership(tenantId: string, userId: string): Promise<Membership | null> {
    return this.db.withTenant(tenantId, async (client) => {
      const result = await client.query('SELECT * FROM memberships WHERE tenant_id = $1 AND user_id = $2', [tenantId, userId]);
      if (!result.rows[0]) return null;
      const row = result.rows[0];
      return { tenantId: String(row.tenant_id), userId: String(row.user_id), role: row.role as MembershipRole, createdAt: new Date(row.created_at).toISOString() };
    });
  }

  // --- API keys -----------------------------------------------------------

  async createApiKey(input: {
    tenantId: string;
    userId?: string | null;
    name: string;
    hashedKey: Buffer;
    scopes: string[];
    expiresAt?: Date | null;
  }): Promise<ApiKey> {
    return this.db.withTenant(input.tenantId, async (client) => {
      const result = await client.query(
        `INSERT INTO api_keys (tenant_id, user_id, name, hashed_key, scopes, expires_at)
         VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
        [input.tenantId, input.userId ?? null, input.name, input.hashedKey, input.scopes, input.expiresAt ?? null],
      );
      const row = result.rows[0]!;
      return {
        id: String(row.id),
        tenantId: String(row.tenant_id),
        userId: (row.user_id as string | null) ?? null,
        name: (row.name as string | null) ?? null,
        scopes: (row.scopes as string[]) ?? [],
        createdAt: new Date(row.created_at).toISOString(),
        lastUsedAt: null,
        expiresAt: row.expires_at ? new Date(row.expires_at).toISOString() : null,
      };
    });
  }

  async findApiKeyByHash(hashedKey: Buffer): Promise<ApiKey | null> {
    // API-key auth happens before the tenant is known; the hash is the lookup key.
    const result = await this.db.query('SELECT * FROM api_keys WHERE hashed_key = $1', [hashedKey]);
    if (!result.rows[0]) return null;
    const row = result.rows[0];
    return {
      id: String(row.id),
      tenantId: String(row.tenant_id),
      userId: (row.user_id as string | null) ?? null,
      name: (row.name as string | null) ?? null,
      scopes: (row.scopes as string[]) ?? [],
      createdAt: new Date(row.created_at).toISOString(),
      lastUsedAt: row.last_used_at ? new Date(row.last_used_at).toISOString() : null,
      expiresAt: row.expires_at ? new Date(row.expires_at).toISOString() : null,
    };
  }

  async touchApiKey(id: string): Promise<void> {
    await this.db.query('UPDATE api_keys SET last_used_at = now() WHERE id = $1', [id]);
  }

  async listApiKeys(tenantId: string): Promise<ApiKey[]> {
    return this.db.withTenant(tenantId, async (client) => {
      const result = await client.query('SELECT * FROM api_keys WHERE tenant_id = $1 ORDER BY created_at DESC', [tenantId]);
      return result.rows.map((row) => ({
        id: String(row.id),
        tenantId: String(row.tenant_id),
        userId: (row.user_id as string | null) ?? null,
        name: (row.name as string | null) ?? null,
        scopes: (row.scopes as string[]) ?? [],
        createdAt: new Date(row.created_at).toISOString(),
        lastUsedAt: row.last_used_at ? new Date(row.last_used_at).toISOString() : null,
        expiresAt: row.expires_at ? new Date(row.expires_at).toISOString() : null,
      }));
    });
  }

  async revokeApiKey(tenantId: string, id: string): Promise<boolean> {
    return this.db.withTenant(tenantId, async (client) => {
      const result = await client.query('DELETE FROM api_keys WHERE tenant_id = $1 AND id = $2', [tenantId, id]);
      return (result.rowCount ?? 0) > 0;
    });
  }

  // --- repos --------------------------------------------------------------

  async upsertRepo(input: {
    tenantId: string;
    provider?: string;
    externalId: string;
    fullName: string;
    defaultBranch?: string | null;
    isPrivate?: boolean;
    language?: string | null;
  }): Promise<Repo> {
    return this.db.withTenant(input.tenantId, async (client) => {
      const result = await client.query(
        `INSERT INTO repos (tenant_id, provider, external_id, full_name, default_branch, is_private, language)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         ON CONFLICT (tenant_id, provider, external_id) DO UPDATE
           SET full_name = EXCLUDED.full_name,
               default_branch = COALESCE(EXCLUDED.default_branch, repos.default_branch),
               is_private = EXCLUDED.is_private,
               language = COALESCE(EXCLUDED.language, repos.language)
         RETURNING *`,
        [
          input.tenantId,
          input.provider ?? 'github',
          input.externalId,
          input.fullName,
          input.defaultBranch ?? null,
          input.isPrivate ?? true,
          input.language ?? null,
        ],
      );
      return mapRepo(result.rows[0]!);
    });
  }

  async listRepos(tenantId: string): Promise<Repo[]> {
    return this.db.withTenant(tenantId, async (client) => {
      const result = await client.query('SELECT * FROM repos WHERE tenant_id = $1 ORDER BY full_name', [tenantId]);
      return result.rows.map(mapRepo);
    });
  }

  async deleteRepoByFullName(tenantId: string, fullName: string): Promise<void> {
    await this.db.withTenant(tenantId, async (client) => {
      await client.query('DELETE FROM repos WHERE tenant_id = $1 AND full_name = $2', [tenantId, fullName]);
    });
  }

  async getRepo(tenantId: string, id: string): Promise<Repo | null> {
    return this.db.withTenant(tenantId, async (client) => {
      const result = await client.query('SELECT * FROM repos WHERE tenant_id = $1 AND id = $2', [tenantId, id]);
      return result.rows[0] ? mapRepo(result.rows[0]) : null;
    });
  }

  // --- review sessions ----------------------------------------------------

  async createReviewSession(input: CreateSessionInput): Promise<ReviewSession> {
    return this.db.withTenant(input.tenantId, async (client) => {
      const result = await client.query(
        `INSERT INTO review_sessions
           (tenant_id, repo_id, repo_full_name, actor_id, source, base_sha, head_sha, pr_number, pr_url, diff_hash, diff, revision, policy_version_id)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
         RETURNING *`,
        [
          input.tenantId,
          input.repoId ?? null,
          input.repoFullName,
          input.actorId ?? null,
          input.source,
          input.baseSha,
          input.headSha,
          input.prNumber ?? null,
          input.prUrl ?? null,
          input.diffHash,
          input.diff,
          input.revision,
          input.policyVersionId ?? null,
        ],
      );
      return mapSession(result.rows[0]!);
    });
  }

  async getReviewSession(tenantId: string, id: string): Promise<ReviewSession | null> {
    return this.db.withTenant(tenantId, async (client) => {
      const result = await client.query('SELECT * FROM review_sessions WHERE tenant_id = $1 AND id = $2', [tenantId, id]);
      return result.rows[0] ? mapSession(result.rows[0]) : null;
    });
  }

  async findSessionByHead(tenantId: string, repoFullName: string, headSha: string): Promise<ReviewSession | null> {
    return this.db.withTenant(tenantId, async (client) => {
      const result = await client.query(
        'SELECT * FROM review_sessions WHERE tenant_id = $1 AND repo_full_name = $2 AND head_sha = $3 ORDER BY revision DESC LIMIT 1',
        [tenantId, repoFullName, headSha],
      );
      return result.rows[0] ? mapSession(result.rows[0]) : null;
    });
  }

  async updateReviewSessionStatus(tenantId: string, id: string, status: ReviewSessionStatus): Promise<void> {
    await this.db.withTenant(tenantId, async (client) => {
      await client.query('UPDATE review_sessions SET status = $3, updated_at = now() WHERE tenant_id = $1 AND id = $2', [tenantId, id, status]);
    });
  }

  async listReviewSessions(tenantId: string, limit = 25): Promise<ReviewSession[]> {
    return this.db.withTenant(tenantId, async (client) => {
      const result = await client.query('SELECT * FROM review_sessions WHERE tenant_id = $1 ORDER BY created_at DESC LIMIT $2', [tenantId, limit]);
      return result.rows.map(mapSession);
    });
  }

  // --- runs ---------------------------------------------------------------

  async createRun(input: CreateRunInput): Promise<Run> {
    return this.db.withTenant(input.tenantId, async (client) => {
      if (input.sessionId) {
        const existing = await client.query(
          'SELECT * FROM review_runs WHERE tenant_id = $1 AND session_id = $2 AND head_sha = $3 AND trigger = $4 AND revision = $5 LIMIT 1',
          [input.tenantId, input.sessionId, input.headSha, input.trigger, input.revision ?? 1],
        );
        if (existing.rows[0]) return mapRun({ ...existing.rows[0], repo: input.repo });
      }
      const result = await client.query(
        `INSERT INTO review_runs
           (tenant_id, session_id, repo_id, repo, trigger, status, head_sha, revision, policy_version_id)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
         RETURNING *`,
        [
          input.tenantId,
          input.sessionId ?? null,
          input.repoId ?? null,
          input.repo,
          input.trigger,
          input.status ?? 'queued',
          input.headSha,
          input.revision ?? 1,
          input.policyVersionId ?? null,
        ],
      );
      return mapRun(result.rows[0]!);
    });
  }

  async updateRun(tenantId: string, id: string, patch: UpdateRunInput): Promise<Run | null> {
    return this.db.withTenant(tenantId, async (client) => {
      const sets: string[] = ['updated_at = now()'];
      const values: unknown[] = [];
      const set = (column: string, value: unknown) => {
        values.push(value);
        sets.push(`${column} = $${values.length}`);
      };
      if (patch.status !== undefined) {
        set('status', patch.status);
        if (patch.status === 'running' && patch.startedAt === undefined) sets.push('started_at = COALESCE(started_at, now())');
        if (['succeeded', 'failed', 'canceled'].includes(patch.status) && patch.finishedAt === undefined) sets.push('finished_at = now()');
      }
      if (patch.verdict !== undefined) set('verdict', patch.verdict);
      if (patch.riskScore !== undefined) set('risk_score', patch.riskScore);
      if (patch.costUsd !== undefined) set('cost_usd', patch.costUsd);
      if (patch.tokensIn !== undefined) set('tokens_in', patch.tokensIn);
      if (patch.tokensOut !== undefined) set('tokens_out', patch.tokensOut);
      if (patch.degraded !== undefined) set('degraded', JSON.stringify(patch.degraded));
      if (patch.error !== undefined) set('error', patch.error);
      if (patch.result !== undefined) set('result', JSON.stringify(patch.result));
      if (patch.startedAt !== undefined) set('started_at', patch.startedAt);
      if (patch.finishedAt !== undefined) set('finished_at', patch.finishedAt);
      values.push(tenantId, id);
      const result = await client.query(
        `UPDATE review_runs SET ${sets.join(', ')} WHERE tenant_id = $${values.length - 1} AND id = $${values.length} RETURNING *`,
        values,
      );
      return result.rows[0] ? mapRun(result.rows[0]) : null;
    });
  }

  async getRun(tenantId: string, id: string): Promise<Run | null> {
    return this.db.withTenant(tenantId, async (client) => {
      const result = await client.query(
        `SELECT r.*, s.pr_number, s.pr_url
           FROM review_runs r LEFT JOIN review_sessions s ON s.id = r.session_id
          WHERE r.tenant_id = $1 AND r.id = $2`,
        [tenantId, id],
      );
      return result.rows[0] ? mapRun(result.rows[0]) : null;
    });
  }

  async listRuns(tenantId: string, limit = 25, sessionId?: string): Promise<Run[]> {
    return this.db.withTenant(tenantId, async (client) => {
      const result = sessionId
        ? await client.query(
            `SELECT r.*, s.pr_number, s.pr_url
               FROM review_runs r LEFT JOIN review_sessions s ON s.id = r.session_id
              WHERE r.tenant_id = $1 AND r.session_id = $2
              ORDER BY r.created_at DESC LIMIT $3`,
            [tenantId, sessionId, limit],
          )
        : await client.query(
            `SELECT r.*, s.pr_number, s.pr_url
               FROM review_runs r LEFT JOIN review_sessions s ON s.id = r.session_id
              WHERE r.tenant_id = $1
              ORDER BY r.created_at DESC LIMIT $2`,
            [tenantId, limit],
          );
      return result.rows.map(mapRun);
    });
  }

  async listRunsPage(input: {
    tenantId: string;
    limit: number;
    cursor?: { createdAt: string; id: string };
    status?: string;
  }): Promise<{ runs: Run[]; hasMore: boolean }> {
    return this.db.withTenant(input.tenantId, async (client) => {
      const result = await client.query(
        `SELECT r.*, s.pr_number, s.pr_url
           FROM review_runs r LEFT JOIN review_sessions s ON s.id = r.session_id
          WHERE r.tenant_id = $1
            AND ($2::text IS NULL OR r.status = $2)
            AND ($3::timestamptz IS NULL OR (r.created_at, r.id) < ($3::timestamptz, $4::uuid))
          ORDER BY r.created_at DESC, r.id DESC
          LIMIT $5`,
        [input.tenantId, input.status ?? null, input.cursor?.createdAt ?? null, input.cursor?.id ?? null, input.limit + 1],
      );
      const hasMore = result.rows.length > input.limit;
      return { runs: result.rows.slice(0, input.limit).map(mapRun), hasMore };
    });
  }

  async insertStage(input: {
    tenantId: string;
    runId: string;
    stage: string;
    status: string;
    ms?: number;
    tokensIn?: number;
    tokensOut?: number;
    usd?: number;
    degraded?: string[];
    detail?: Json;
  }): Promise<void> {
    await this.db.withTenant(input.tenantId, async (client) => {
      await client.query(
        `INSERT INTO run_stages (tenant_id, run_id, stage, status, ms, tokens_in, tokens_out, usd, degraded, detail)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
        [
          input.tenantId,
          input.runId,
          input.stage,
          input.status,
          input.ms ?? 0,
          input.tokensIn ?? 0,
          input.tokensOut ?? 0,
          input.usd ?? 0,
          JSON.stringify(input.degraded ?? []),
          input.detail === undefined ? null : JSON.stringify(input.detail),
        ],
      );
    });
  }

  // --- findings -----------------------------------------------------------

  async insertFindings(tenantId: string, runId: string, findings: FindingInput[]): Promise<Finding[]> {
    if (findings.length === 0) return [];
    return this.db.withTenant(tenantId, async (client) => {
      const inserted: Finding[] = [];
      for (const finding of findings) {
        const result = await client.query(
          `INSERT INTO findings
             (tenant_id, run_id, level, category, severity, confidence, origin, path, line_start, line_end,
              side, title, body, suggestion, fingerprint, status, taste_rule_id)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)
           ON CONFLICT (tenant_id, run_id, fingerprint) DO UPDATE SET updated_at = now()
           RETURNING *`,
          [
            tenantId,
            runId,
            finding.level,
            finding.category,
            finding.severity,
            finding.confidence,
            finding.origin,
            finding.path,
            finding.lineStart,
            finding.lineEnd,
            finding.side,
            finding.title,
            finding.body,
            finding.suggestion,
            finding.fingerprint,
            finding.status ?? 'open',
            finding.tasteRuleId ?? null,
          ],
        );
        const row = result.rows[0]!;
        const evidence: Finding['evidence'] = [];
        for (const item of finding.evidence) {
          const evidenceRow = await client.query(
            'INSERT INTO finding_evidence (tenant_id, finding_id, kind, ref, detail) VALUES ($1,$2,$3,$4,$5) RETURNING *',
            [tenantId, row.id, item.kind, item.ref, item.detail ?? null],
          );
          evidence.push({ kind: evidenceRow.rows[0].kind, ref: evidenceRow.rows[0].ref, detail: evidenceRow.rows[0].detail });
        }
        inserted.push(mapFinding(row, evidence));
      }
      return inserted;
    });
  }

  async listFindings(tenantId: string, runId: string): Promise<Finding[]> {
    return this.db.withTenant(tenantId, async (client) => {
      const result = await client.query('SELECT * FROM findings WHERE tenant_id = $1 AND run_id = $2 ORDER BY severity, created_at', [tenantId, runId]);
      const findings: Finding[] = [];
      for (const row of result.rows) {
        const evidenceRows = await client.query('SELECT kind, ref, detail FROM finding_evidence WHERE tenant_id = $1 AND finding_id = $2', [tenantId, row.id]);
        findings.push(mapFinding(row, evidenceRows.rows as Finding['evidence']));
      }
      return findings;
    });
  }

  async getFinding(tenantId: string, id: string): Promise<Finding | null> {
    return this.db.withTenant(tenantId, async (client) => {
      const result = await client.query('SELECT * FROM findings WHERE tenant_id = $1 AND id = $2', [tenantId, id]);
      if (!result.rows[0]) return null;
      const evidenceRows = await client.query('SELECT kind, ref, detail FROM finding_evidence WHERE tenant_id = $1 AND finding_id = $2', [tenantId, id]);
      return mapFinding(result.rows[0], evidenceRows.rows as Finding['evidence']);
    });
  }

  async dismissFinding(tenantId: string, id: string, _reason: string): Promise<boolean> {
    return this.db.withTenant(tenantId, async (client) => {
      const result = await client.query("UPDATE findings SET status = 'dismissed', updated_at = now() WHERE tenant_id = $1 AND id = $2", [tenantId, id]);
      return (result.rowCount ?? 0) > 0;
    });
  }

  async addFindingFeedback(input: {
    tenantId: string;
    findingId: string;
    actorId?: string | null;
    signal: string;
    reason?: string | null;
  }): Promise<void> {
    await this.db.withTenant(input.tenantId, async (client) => {
      await client.query(
        'INSERT INTO finding_feedback (tenant_id, finding_id, actor_id, signal, reason) VALUES ($1,$2,$3,$4,$5)',
        [input.tenantId, input.findingId, input.actorId ?? null, input.signal, input.reason ?? null],
      );
    });
  }

  // --- audit and usage ----------------------------------------------------

  async appendAudit(input: {
    tenantId: string;
    actorId?: string | null;
    actorType: string;
    action: string;
    resourceType: string;
    resourceId?: string | null;
    before?: Json;
    after?: Json;
    ip?: string | null;
    userAgent?: string | null;
  }): Promise<void> {
    await this.db.withTenant(input.tenantId, async (client) => {
      await client.query(
        `INSERT INTO audit_log (tenant_id, actor_id, actor_type, action, resource_type, resource_id, before, after, ip, user_agent)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
        [
          input.tenantId,
          input.actorId ?? null,
          input.actorType,
          input.action,
          input.resourceType,
          input.resourceId ?? null,
          input.before === undefined ? null : JSON.stringify(input.before),
          input.after === undefined ? null : JSON.stringify(input.after),
          input.ip ?? null,
          input.userAgent ?? null,
        ],
      );
    });
  }

  async listAudit(tenantId: string, limit = 50): Promise<AuditEvent[]> {
    return this.db.withTenant(tenantId, async (client) => {
      const result = await client.query('SELECT * FROM audit_log WHERE tenant_id = $1 ORDER BY created_at DESC LIMIT $2', [tenantId, limit]);
      return result.rows.map((row) => ({
        id: String(row.id),
        tenantId: String(row.tenant_id),
        actorId: (row.actor_id as string | null) ?? null,
        actorType: String(row.actor_type),
        action: String(row.action),
        resourceType: String(row.resource_type),
        resourceId: (row.resource_id as string | null) ?? null,
        before: (row.before as Json) ?? null,
        after: (row.after as Json) ?? null,
        ip: (row.ip as string | null) ?? null,
        userAgent: (row.user_agent as string | null) ?? null,
        createdAt: new Date(row.created_at as string).toISOString(),
      }));
    });
  }

  async recordUsage(input: {
    tenantId: string;
    runId?: string | null;
    kind: string;
    quantity: number;
    unit: string;
    metadata?: Json;
  }): Promise<void> {
    await this.db.withTenant(input.tenantId, async (client) => {
      await client.query(
        'INSERT INTO usage_events (tenant_id, run_id, kind, quantity, unit, metadata) VALUES ($1,$2,$3,$4,$5,$6)',
        [input.tenantId, input.runId ?? null, input.kind, input.quantity, input.unit, JSON.stringify(input.metadata ?? {})],
      );
    });
  }

  // --- A2A ----------------------------------------------------------------

  async putA2ATask(input: {
    id: string;
    tenantId: string;
    contextId: string;
    state: string;
    skill?: string | null;
    request?: Json;
    result?: Json;
    error?: string | null;
  }): Promise<A2ATaskRow> {
    return this.db.withTenant(input.tenantId, async (client) => {
      const result = await client.query(
        `INSERT INTO a2a_tasks (id, tenant_id, context_id, state, skill, request, result, error)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
         ON CONFLICT (id) DO UPDATE SET state = EXCLUDED.state, result = EXCLUDED.result, error = EXCLUDED.error, updated_at = now()
         RETURNING *`,
        [
          input.id,
          input.tenantId,
          input.contextId,
          input.state,
          input.skill ?? null,
          JSON.stringify(input.request ?? {}),
          input.result === undefined ? null : JSON.stringify(input.result),
          input.error ?? null,
        ],
      );
      return mapA2ATask(result.rows[0]!);
    });
  }

  async getA2ATask(tenantId: string, id: string): Promise<A2ATaskRow | null> {
    return this.db.withTenant(tenantId, async (client) => {
      const result = await client.query('SELECT * FROM a2a_tasks WHERE tenant_id = $1 AND id = $2', [tenantId, id]);
      return result.rows[0] ? mapA2ATask(result.rows[0]) : null;
    });
  }

  // --- webhooks -----------------------------------------------------------

  async releaseDelivery(provider: string, deliveryId: string): Promise<void> {
    await this.db.query('DELETE FROM webhook_deliveries WHERE provider = $1 AND delivery_id = $2', [provider, deliveryId]);
  }

  async claimDelivery(provider: string, deliveryId: string, event: string): Promise<boolean> {
    const result = await this.db.query(
      `INSERT INTO webhook_deliveries (provider, delivery_id, event)
       VALUES ($1, $2, $3) ON CONFLICT (provider, delivery_id) DO NOTHING RETURNING id`,
      [provider, deliveryId, event],
    );
    return (result.rowCount ?? 0) > 0;
  }

  // --- policies -----------------------------------------------------------

  async putPolicy(input: {
    tenantId: string;
    repoId?: string | null;
    name?: string;
    body: Json;
    createdBy?: string | null;
  }): Promise<PolicyRecord> {
    return this.db.withTenant(input.tenantId, async (client) => {
      const existing = await client.query(
        'SELECT * FROM policies WHERE tenant_id = $1 AND (repo_id = $2 OR (repo_id IS NULL AND $2::uuid IS NULL)) ORDER BY created_at LIMIT 1',
        [input.tenantId, input.repoId ?? null],
      );
      let policyId: string;
      if (existing.rows[0]) {
        policyId = String(existing.rows[0].id);
      } else {
        const created = await client.query(
          'INSERT INTO policies (tenant_id, repo_id, name) VALUES ($1,$2,$3) RETURNING *',
          [input.tenantId, input.repoId ?? null, input.name ?? 'Default policy'],
        );
        policyId = String(created.rows[0].id);
      }
      const versionRow = await client.query('SELECT COALESCE(MAX(version), 0) + 1 AS next FROM policy_versions WHERE policy_id = $1', [policyId]);
      const version = Number(versionRow.rows[0].next);
      const versionResult = await client.query(
        'INSERT INTO policy_versions (tenant_id, policy_id, version, body, created_by) VALUES ($1,$2,$3,$4,$5) RETURNING *',
        [input.tenantId, policyId, version, JSON.stringify(input.body), input.createdBy ?? null],
      );
      await client.query('UPDATE policies SET active_version_id = $1 WHERE id = $2', [versionResult.rows[0].id, policyId]);
      return {
        id: policyId,
        tenantId: input.tenantId,
        repoId: input.repoId ?? null,
        name: input.name ?? 'Default policy',
        versionId: String(versionResult.rows[0].id),
        version,
        body: input.body,
        createdAt: new Date(versionResult.rows[0].created_at as string).toISOString(),
      };
    });
  }

  async getActivePolicy(tenantId: string, repoId?: string | null): Promise<PolicyRecord | null> {
    return this.db.withTenant(tenantId, async (client) => {
      const result = await client.query(
        `SELECT p.id, p.tenant_id, p.repo_id, p.name, p.created_at, v.id AS version_id, v.version, v.body
         FROM policies p
         JOIN policy_versions v ON v.id = p.active_version_id
         WHERE p.tenant_id = $1 AND (p.repo_id = $2 OR p.repo_id IS NULL)
         ORDER BY (p.repo_id IS NOT NULL) DESC, p.created_at
         LIMIT 1`,
        [tenantId, repoId ?? null],
      );
      if (!result.rows[0]) return null;
      const row = result.rows[0];
      return {
        id: String(row.id),
        tenantId: String(row.tenant_id),
        repoId: (row.repo_id as string | null) ?? null,
        name: String(row.name),
        versionId: String(row.version_id),
        version: Number(row.version),
        body: row.body as Json,
        createdAt: new Date(row.created_at as string).toISOString(),
      };
    });
  }

  // --- taste profiles -----------------------------------------------------

  async createProfile(input: {
    tenantId: string;
    subjectKind: 'person' | 'team' | 'role' | 'org';
    subjectId: string;
    scope: 'person' | 'team' | 'role' | 'org';
    consentStatus?: string;
    visibility?: string;
    displayMode?: string;
  }): Promise<ProfileRecord> {
    return this.db.withTenant(input.tenantId, async (client) => {
      const result = await client.query(
        `INSERT INTO profiles (tenant_id, subject_kind, subject_id, scope, consent_status, visibility, display_mode)
         VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
        [
          input.tenantId,
          input.subjectKind,
          input.subjectId,
          input.scope,
          input.consentStatus ?? (input.scope === 'person' ? 'requested' : 'granted'),
          input.visibility ?? (input.scope === 'person' ? 'private-owner' : 'team'),
          input.displayMode ?? 'role',
        ],
      );
      return mapProfile(result.rows[0]!);
    });
  }

  async getProfile(tenantId: string, id: string): Promise<ProfileRecord | null> {
    return this.db.withTenant(tenantId, async (client) => {
      const result = await client.query('SELECT * FROM profiles WHERE tenant_id = $1 AND id = $2', [tenantId, id]);
      return result.rows[0] ? mapProfile(result.rows[0]) : null;
    });
  }

  async getProfileBySubject(tenantId: string, subjectKind: string, subjectId: string): Promise<ProfileRecord | null> {
    return this.db.withTenant(tenantId, async (client) => {
      const result = await client.query(
        'SELECT * FROM profiles WHERE tenant_id = $1 AND subject_kind = $2 AND subject_id = $3 ORDER BY created_at LIMIT 1',
        [tenantId, subjectKind, subjectId],
      );
      return result.rows[0] ? mapProfile(result.rows[0]) : null;
    });
  }

  async listProfiles(tenantId: string): Promise<ProfileRecord[]> {
    return this.db.withTenant(tenantId, async (client) => {
      const result = await client.query('SELECT * FROM profiles WHERE tenant_id = $1 ORDER BY created_at DESC', [tenantId]);
      return result.rows.map(mapProfile);
    });
  }

  async putProfileVersion(input: {
    tenantId: string;
    profileId: string;
    body: Json;
    status?: 'draft' | 'active' | 'suspended' | 'archived';
    publishedBy?: string | null;
    rules?: Array<{ category: string; statement: string; severity: string; confidence: number; evidence: Json }>;
    exemplars?: Array<{ body: string; diffContext?: string; category: string; evidence: Json }>;
  }): Promise<{ id: string; version: number; status: string }> {
    return this.db.withTenant(input.tenantId, async (client) => {
      const profile = await client.query(
        'SELECT scope, consent_status FROM profiles WHERE tenant_id = $1 AND id = $2 FOR UPDATE',
        [input.tenantId, input.profileId],
      );
      if (!profile.rows[0]) throw new Error('taste profile not found');
      if (profile.rows[0].scope === 'person' && profile.rows[0].consent_status !== 'granted') {
        throw new Error('person-scoped taste requires granted consent');
      }
      const next = await client.query('SELECT COALESCE(MAX(version), 0) + 1 AS next FROM profile_versions WHERE profile_id = $1', [input.profileId]);
      const version = Number(next.rows[0].next);
      const status = input.status ?? 'draft';
      const body = input.body && typeof input.body === 'object' && !Array.isArray(input.body)
        ? { ...input.body, version }
        : input.body;
      const result = await client.query(
        `INSERT INTO profile_versions (tenant_id, profile_id, version, body, status, published_by, published_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
        [
          input.tenantId,
          input.profileId,
          version,
          JSON.stringify(body),
          status,
          input.publishedBy ?? null,
          status === 'active' ? new Date() : null,
        ],
      );
      for (const rule of input.rules ?? []) {
        await client.query(
          `INSERT INTO taste_rules (tenant_id, profile_version_id, category, statement, severity, confidence, evidence)
           VALUES ($1,$2,$3,$4,$5,$6,$7)`,
          [input.tenantId, result.rows[0].id, rule.category, rule.statement, rule.severity, rule.confidence, JSON.stringify(rule.evidence)],
        );
      }
      for (const exemplar of input.exemplars ?? []) {
        await client.query(
          `INSERT INTO taste_exemplars (tenant_id, profile_version_id, body, diff_context, category, evidence)
           VALUES ($1,$2,$3,$4,$5,$6)`,
          [input.tenantId, result.rows[0].id, exemplar.body, exemplar.diffContext ?? null, exemplar.category, JSON.stringify(exemplar.evidence)],
        );
      }
      if (status === 'active') {
        await client.query('UPDATE profiles SET active_version_id = $1, updated_at = now() WHERE tenant_id = $2 AND id = $3', [result.rows[0].id, input.tenantId, input.profileId]);
        await client.query("UPDATE profile_versions SET status = 'archived' WHERE profile_id = $1 AND id <> $2 AND status = 'active'", [input.profileId, result.rows[0].id]);
      }
      return { id: String(result.rows[0].id), version, status };
    });
  }

  async recordConsent(tenantId: string, profileId: string, status: 'none' | 'requested' | 'granted' | 'revoked'): Promise<void> {
    await this.db.withTenant(tenantId, async (client) => {
      await client.query('UPDATE profiles SET consent_status = $3, updated_at = now() WHERE tenant_id = $1 AND id = $2', [tenantId, profileId, status]);
      if (status === 'revoked') {
        await client.query('UPDATE profiles SET active_version_id = NULL WHERE tenant_id = $1 AND id = $2', [tenantId, profileId]);
        await client.query('DELETE FROM profile_versions WHERE tenant_id = $1 AND profile_id = $2', [tenantId, profileId]);
      }
    });
  }

  async deleteProfile(tenantId: string, profileId: string): Promise<void> {
    await this.db.withTenant(tenantId, async (client) => {
      await client.query('DELETE FROM profiles WHERE tenant_id = $1 AND id = $2', [tenantId, profileId]);
    });
  }

  // --- idempotency --------------------------------------------------------

  async getIdempotent(tenantId: string, key: string): Promise<{ status: number; response: Json } | null> {
    return this.db.withTenant(tenantId, async (client) => {
      const result = await client.query('SELECT status, response FROM idempotency_keys WHERE tenant_id = $1 AND key = $2', [tenantId, key]);
      if (!result.rows[0]) return null;
      return { status: Number(result.rows[0].status), response: result.rows[0].response as Json };
    });
  }

  async putIdempotent(tenantId: string, key: string, status: number, response: Json): Promise<void> {
    await this.db.withTenant(tenantId, async (client) => {
      await client.query(
        `INSERT INTO idempotency_keys (tenant_id, key, status, response) VALUES ($1,$2,$3,$4)
         ON CONFLICT (tenant_id, key) DO NOTHING`,
        [tenantId, key, status, JSON.stringify(response)],
      );
    });
  }

  // --- browser sessions ---------------------------------------------------

  async createAuthSession(input: {
    userId: string;
    tenantId?: string | null;
    tokenHash: string;
    userAgent?: string | null;
    ip?: string | null;
    expiresAt: Date;
  }): Promise<AuthSession> {
    const result = await this.db.query(
      `INSERT INTO auth_sessions (user_id, tenant_id, token_hash, user_agent, ip, expires_at)
       VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`,
      [input.userId, input.tenantId ?? null, input.tokenHash, input.userAgent ?? null, input.ip ?? null, input.expiresAt],
    );
    return mapAuthSession(result.rows[0]!);
  }

  async findAuthSessionByHash(tokenHash: string): Promise<{ session: AuthSession; user: User } | null> {
    const result = await this.db.query(
      `SELECT s.*, u.email AS u_email, u.name AS u_name, u.avatar AS u_avatar, u.status AS u_status, u.created_at AS u_created_at
       FROM auth_sessions s JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = $1 AND s.revoked_at IS NULL AND s.expires_at > now()
       LIMIT 1`,
      [tokenHash],
    );
    if (!result.rows[0]) return null;
    const row = result.rows[0];
    const user: User = {
      id: String(row.user_id),
      email: String(row.u_email),
      name: (row.u_name as string | null) ?? null,
      avatar: (row.u_avatar as string | null) ?? null,
      status: row.u_status as User['status'],
      createdAt: new Date(row.u_created_at as string).toISOString(),
    };
    return { session: mapAuthSession(row), user };
  }

  async setSessionTenant(sessionId: string, tenantId: string): Promise<void> {
    await this.db.query('UPDATE auth_sessions SET tenant_id = $2 WHERE id = $1', [sessionId, tenantId]);
  }

  async revokeAuthSessionByHash(tokenHash: string): Promise<void> {
    await this.db.query('UPDATE auth_sessions SET revoked_at = now() WHERE token_hash = $1 AND revoked_at IS NULL', [tokenHash]);
  }

  async revokeUserSessions(userId: string): Promise<void> {
    await this.db.query('UPDATE auth_sessions SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL', [userId]);
  }

  async purgeExpiredSessions(): Promise<number> {
    const result = await this.db.query("DELETE FROM auth_sessions WHERE expires_at < now() - interval '7 days' OR revoked_at < now() - interval '7 days'");
    return result.rowCount ?? 0;
  }

  // --- external identities ------------------------------------------------

  async upsertIdentityUser(input: {
    provider: string;
    providerUserId: string;
    login: string;
    email: string | null;
    name: string | null;
    avatar: string | null;
  }): Promise<User> {
    const linked = await this.db.query(
      'SELECT u.* FROM user_identities i JOIN users u ON u.id = i.user_id WHERE i.provider = $1 AND i.provider_user_id = $2',
      [input.provider, input.providerUserId],
    );
    if (linked.rows[0]) {
      await this.db.query(
        'UPDATE user_identities SET login = $3, avatar_url = COALESCE($4, avatar_url) WHERE provider = $1 AND provider_user_id = $2',
        [input.provider, input.providerUserId, input.login, input.avatar],
      );
      return mapUser(linked.rows[0]);
    }

    const email = (input.email ?? `${input.provider}-${input.providerUserId}@users.noreply.quorum.invalid`).toLowerCase();
    const emailHolder = await this.db.query('SELECT * FROM users WHERE email = $1', [email]);
    let user: User;
    if (emailHolder.rows[0]) {
      user = mapUser(emailHolder.rows[0]);
      await this.db.query('UPDATE users SET name = COALESCE(name, $2), avatar = COALESCE($3, avatar) WHERE id = $1', [user.id, input.name, input.avatar]);
    } else {
      const created = await this.db.query('INSERT INTO users (email, name, avatar) VALUES ($1,$2,$3) RETURNING *', [email, input.name, input.avatar]);
      user = mapUser(created.rows[0]!);
    }
    await this.db.query(
      `INSERT INTO user_identities (user_id, provider, provider_user_id, login, avatar_url)
       VALUES ($1,$2,$3,$4,$5)
       ON CONFLICT (provider, provider_user_id) DO UPDATE SET login = EXCLUDED.login, avatar_url = EXCLUDED.avatar_url`,
      [user.id, input.provider, input.providerUserId, input.login, input.avatar],
    );
    return user;
  }

  async getProviderLogin(userId: string, provider: string): Promise<string | null> {
    const result = await this.db.query('SELECT login FROM user_identities WHERE user_id = $1 AND provider = $2', [userId, provider]);
    return (result.rows[0]?.login as string | null) ?? null;
  }

  // --- invitations and membership ----------------------------------------

  async createInvite(input: {
    tenantId: string;
    email: string;
    role: MembershipRole;
    tokenHash: string;
    invitedBy?: string | null;
    expiresAt: Date;
  }): Promise<TenantInvite> {
    return this.db.withTenant(input.tenantId, async (client) => {
      const result = await client.query(
        `INSERT INTO tenant_invites (tenant_id, email, role, token_hash, invited_by, expires_at)
         VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`,
        [input.tenantId, input.email.toLowerCase(), input.role, input.tokenHash, input.invitedBy ?? null, input.expiresAt],
      );
      return mapInvite(result.rows[0]!);
    });
  }

  async getInviteByHash(tokenHash: string): Promise<(TenantInvite & { tenantName: string; tenantSlug: string }) | null> {
    const result = await this.db.query(
      `SELECT i.*, t.name AS tenant_name, t.slug AS tenant_slug
       FROM tenant_invites i JOIN tenants t ON t.id = i.tenant_id
       WHERE i.token_hash = $1 AND i.accepted_at IS NULL AND i.expires_at > now() LIMIT 1`,
      [tokenHash],
    );
    if (!result.rows[0]) return null;
    const row = result.rows[0];
    return { ...mapInvite(row), tenantName: String(row.tenant_name), tenantSlug: String(row.tenant_slug) };
  }

  async acceptInvite(tenantId: string, id: string): Promise<void> {
    await this.db.withTenant(tenantId, async (client) => {
      await client.query('UPDATE tenant_invites SET accepted_at = now() WHERE tenant_id = $1 AND id = $2 AND accepted_at IS NULL', [tenantId, id]);
    });
  }

  async listInvites(tenantId: string): Promise<TenantInvite[]> {
    return this.db.withTenant(tenantId, async (client) => {
      const result = await client.query('SELECT * FROM tenant_invites WHERE tenant_id = $1 ORDER BY created_at DESC LIMIT 100', [tenantId]);
      return result.rows.map(mapInvite);
    });
  }

  async deleteInvite(tenantId: string, id: string): Promise<boolean> {
    return this.db.withTenant(tenantId, async (client) => {
      const result = await client.query('DELETE FROM tenant_invites WHERE tenant_id = $1 AND id = $2', [tenantId, id]);
      return (result.rowCount ?? 0) > 0;
    });
  }

  async removeMembership(tenantId: string, userId: string): Promise<boolean> {
    return this.db.withTenant(tenantId, async (client) => {
      const result = await client.query('DELETE FROM memberships WHERE tenant_id = $1 AND user_id = $2', [tenantId, userId]);
      return (result.rowCount ?? 0) > 0;
    });
  }

  async updateMembershipRole(tenantId: string, userId: string, role: MembershipRole): Promise<boolean> {
    return this.db.withTenant(tenantId, async (client) => {
      const result = await client.query('UPDATE memberships SET role = $3 WHERE tenant_id = $1 AND user_id = $2', [tenantId, userId, role]);
      return (result.rowCount ?? 0) > 0;
    });
  }

  // --- subscriptions and entitlements ------------------------------------

  async getSubscription(tenantId: string): Promise<Subscription | null> {
    return this.db.withTenant(tenantId, async (client) => {
      const result = await client.query('SELECT * FROM subscriptions WHERE tenant_id = $1', [tenantId]);
      return result.rows[0] ? mapSubscription(result.rows[0]) : null;
    });
  }

  async putSubscription(tenantId: string, input: Partial<Omit<Subscription, 'tenantId' | 'updatedAt'>>): Promise<Subscription> {
    return this.db.withTenant(tenantId, async (client) => {
      const existing = await client.query('SELECT * FROM subscriptions WHERE tenant_id = $1', [tenantId]);
      if (existing.rows[0]) {
        const current = mapSubscription(existing.rows[0]);
        const result = await client.query(
          `UPDATE subscriptions SET
             plan = $2, status = $3, stripe_customer_id = $4, stripe_subscription_id = $5, seats = $6,
             current_period_end = $7, trial_ends_at = $8, cancel_at_period_end = $9, updated_at = now()
           WHERE tenant_id = $1 RETURNING *`,
          [
            tenantId,
            input.plan ?? current.plan,
            input.status ?? current.status,
            input.stripeCustomerId ?? current.stripeCustomerId,
            input.stripeSubscriptionId ?? current.stripeSubscriptionId,
            input.seats ?? current.seats,
            input.currentPeriodEnd ?? current.currentPeriodEnd,
            input.trialEndsAt ?? current.trialEndsAt,
            input.cancelAtPeriodEnd ?? current.cancelAtPeriodEnd,
          ],
        );
        return mapSubscription(result.rows[0]!);
      }
      const result = await client.query(
        `INSERT INTO subscriptions (tenant_id, plan, status, stripe_customer_id, stripe_subscription_id, seats, current_period_end, trial_ends_at, cancel_at_period_end)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
        [
          tenantId,
          input.plan ?? 'open_source',
          input.status ?? 'active',
          input.stripeCustomerId ?? null,
          input.stripeSubscriptionId ?? null,
          input.seats ?? 1,
          input.currentPeriodEnd ?? null,
          input.trialEndsAt ?? null,
          input.cancelAtPeriodEnd ?? false,
        ],
      );
      return mapSubscription(result.rows[0]!);
    });
  }

  async findSubscriptionByStripeId(stripeSubscriptionId: string): Promise<Subscription | null> {
    const result = await this.db.query('SELECT * FROM subscriptions WHERE stripe_subscription_id = $1 LIMIT 1', [stripeSubscriptionId]);
    return result.rows[0] ? mapSubscription(result.rows[0]) : null;
  }

  async findSubscriptionByCustomer(stripeCustomerId: string): Promise<Subscription | null> {
    const result = await this.db.query('SELECT * FROM subscriptions WHERE stripe_customer_id = $1 LIMIT 1', [stripeCustomerId]);
    return result.rows[0] ? mapSubscription(result.rows[0]) : null;
  }

  async setTenantPlan(tenantId: string, plan: string): Promise<void> {
    await this.db.withTenant(tenantId, async (client) => {
      await client.query('UPDATE tenants SET plan = $2, updated_at = now() WHERE id = $1', [tenantId, plan]);
    });
  }

  async countRunsSince(tenantId: string, since: Date): Promise<number> {
    return this.db.withTenant(tenantId, async (client) => {
      const result = await client.query('SELECT count(*)::int AS count FROM review_runs WHERE tenant_id = $1 AND created_at >= $2', [tenantId, since]);
      return Number(result.rows[0].count);
    });
  }

  // --- GitHub publication state ------------------------------------------

  async getPublication(tenantId: string, runId: string): Promise<GithubPublication | null> {
    return this.db.withTenant(tenantId, async (client) => {
      const result = await client.query('SELECT * FROM github_publications WHERE tenant_id = $1 AND run_id = $2', [tenantId, runId]);
      return result.rows[0] ? mapPublication(result.rows[0]) : null;
    });
  }

  async putPublication(
    tenantId: string,
    runId: string,
    input: { checkRunId?: number | null; reviewId?: number | null; commentId?: number | null; status: string; error?: string | null },
  ): Promise<GithubPublication> {
    return this.db.withTenant(tenantId, async (client) => {
      const result = await client.query(
        `INSERT INTO github_publications (run_id, tenant_id, check_run_id, review_id, comment_id, status, error)
         VALUES ($1,$2,$3,$4,$5,$6,$7)
         ON CONFLICT (run_id) DO UPDATE SET
           check_run_id = COALESCE(EXCLUDED.check_run_id, github_publications.check_run_id),
           review_id = COALESCE(EXCLUDED.review_id, github_publications.review_id),
           comment_id = COALESCE(EXCLUDED.comment_id, github_publications.comment_id),
           status = EXCLUDED.status,
           error = EXCLUDED.error,
           updated_at = now()
         RETURNING *`,
        [
          runId,
          tenantId,
          input.checkRunId ?? null,
          input.reviewId ?? null,
          input.commentId ?? null,
          input.status,
          input.error ?? null,
        ],
      );
      return mapPublication(result.rows[0]!);
    });
  }

  // --- BYOK keys ----------------------------------------------------------

  async getByok(tenantId: string): Promise<ByokKey | null> {
    return this.db.withTenant(tenantId, async (client) => {
      const result = await client.query('SELECT * FROM byok_keys WHERE tenant_id = $1', [tenantId]);
      return result.rows[0] ? mapByok(result.rows[0]) : null;
    });
  }

  async putByok(input: { tenantId: string; provider: string; encryptedKey: string; model?: string | null; baseUrl?: string | null; updatedBy?: string | null }): Promise<ByokKey> {
    return this.db.withTenant(input.tenantId, async (client) => {
      const result = await client.query(
        `INSERT INTO byok_keys (tenant_id, provider, encrypted_key, model, base_url, updated_by)
         VALUES ($1,$2,$3,$4,$5,$6)
         ON CONFLICT (tenant_id) DO UPDATE SET provider = EXCLUDED.provider, encrypted_key = EXCLUDED.encrypted_key, model = EXCLUDED.model, base_url = EXCLUDED.base_url, updated_by = EXCLUDED.updated_by, updated_at = now()
         RETURNING *`,
        [input.tenantId, input.provider, input.encryptedKey, input.model ?? null, input.baseUrl ?? null, input.updatedBy ?? null],
      );
      return mapByok(result.rows[0]!);
    });
  }

  async rotateByokKey(tenantId: string, previousCiphertext: string, encryptedKey: string): Promise<boolean> {
    return this.db.withTenant(tenantId, async (client) => {
      const updated = await client.query(
        `UPDATE byok_keys SET encrypted_key = $3, updated_at = now()
         WHERE tenant_id = $1 AND encrypted_key = $2 RETURNING tenant_id`,
        [tenantId, previousCiphertext, encryptedKey],
      );
      if ((updated.rowCount ?? 0) === 0) return false;
      await client.query(
        `INSERT INTO audit_log (tenant_id, actor_type, action, resource_type, resource_id, after)
         VALUES ($1, 'system', 'byok.key_rotated', 'byok_key', $2, $3)`,
        [tenantId, tenantId, JSON.stringify({ reason: 'encryption_key_rotation' })],
      );
      return true;
    });
  }

  async deleteByok(tenantId: string): Promise<void> {
    await this.db.withTenant(tenantId, async (client) => {
      await client.query('DELETE FROM byok_keys WHERE tenant_id = $1', [tenantId]);
    });
  }

  // --- tenant settings ----------------------------------------------------

  async getTenantSettings(tenantId: string): Promise<Json | null> {
    return this.db.withTenant(tenantId, async (client) => {
      const result = await client.query('SELECT body FROM tenant_settings WHERE tenant_id = $1', [tenantId]);
      return result.rows[0] ? (result.rows[0].body as Json) : null;
    });
  }

  async putTenantSettings(tenantId: string, body: Json, updatedBy?: string | null): Promise<Json> {
    return this.db.withTenant(tenantId, async (client) => {
      const result = await client.query(
        `INSERT INTO tenant_settings (tenant_id, body, updated_by) VALUES ($1,$2,$3)
         ON CONFLICT (tenant_id) DO UPDATE SET body = EXCLUDED.body, updated_by = EXCLUDED.updated_by, updated_at = now()
         RETURNING body`,
        [tenantId, JSON.stringify(body), updatedBy ?? null],
      );
      return result.rows[0].body as Json;
    });
  }

  async pruneTenantRetention(tenantId: string, findingsBefore: Date, exemplarsBefore: Date): Promise<{ findings: number; sessions: number; exemplars: number }> {
    return this.db.withTenant(tenantId, async (client) => {
      await client.query(
        `UPDATE review_runs SET result = jsonb_set(result, '{findings}', '[]'::jsonb, true)
         WHERE tenant_id = $1 AND created_at < $2
           AND status IN ('succeeded', 'failed', 'canceled') AND result IS NOT NULL
           AND result ? 'findings' AND result->'findings' <> '[]'::jsonb`,
        [tenantId, findingsBefore],
      );
      const sessions = await client.query(
        `UPDATE review_sessions s SET diff = '', updated_at = now()
         WHERE s.tenant_id = $1 AND s.created_at < $2 AND s.diff <> ''
           AND EXISTS (SELECT 1 FROM review_runs r WHERE r.tenant_id = $1 AND r.session_id = s.id AND r.status IN ('succeeded', 'failed', 'canceled'))`,
        [tenantId, findingsBefore],
      );
      const findings = await client.query(
        `DELETE FROM findings f USING review_runs r
         WHERE f.tenant_id = $1 AND f.created_at < $2 AND r.id = f.run_id AND r.tenant_id = $1
           AND r.status IN ('succeeded', 'failed', 'canceled')`,
        [tenantId, findingsBefore],
      );
      const exemplars = await client.query(
        `DELETE FROM taste_exemplars WHERE tenant_id = $1 AND created_at < $2`,
        [tenantId, exemplarsBefore],
      );
      return {
        findings: findings.rowCount ?? 0,
        sessions: sessions.rowCount ?? 0,
        exemplars: exemplars.rowCount ?? 0,
      };
    });
  }

  // --- email outbox -------------------------------------------------------

  async enqueueEmail(input: { tenantId?: string | null; toEmail: string; subject: string; body: string }): Promise<string> {
    const result = await this.db.query(
      'INSERT INTO email_outbox (tenant_id, to_email, subject, body) VALUES ($1,$2,$3,$4) RETURNING id',
      [input.tenantId ?? null, input.toEmail, input.subject, input.body],
    );
    return String(result.rows[0].id);
  }

  async listPendingEmails(limit = 25): Promise<EmailOutboxItem[]> {
    const result = await this.db.query("SELECT * FROM email_outbox WHERE status = 'pending' ORDER BY created_at LIMIT $1", [limit]);
    return result.rows.map(mapEmail);
  }

  async markEmailSent(id: string): Promise<void> {
    await this.db.query("UPDATE email_outbox SET status = 'sent', sent_at = now() WHERE id = $1", [id]);
  }

  // --- data deletion ------------------------------------------------------

  async requestDataDeletion(input: { tenantId: string; requestedBy?: string | null; note?: string | null; scheduledFor: Date }): Promise<DataDeletionRequest> {
    return this.db.withTenant(input.tenantId, async (client) => {
      const result = await client.query(
        'INSERT INTO data_deletion_requests (tenant_id, requested_by, note, scheduled_for) VALUES ($1,$2,$3,$4) RETURNING *',
        [input.tenantId, input.requestedBy ?? null, input.note ?? null, input.scheduledFor],
      );
      return mapDeletion(result.rows[0]!);
    });
  }

  async listDataDeletionRequests(tenantId: string): Promise<DataDeletionRequest[]> {
    return this.db.withTenant(tenantId, async (client) => {
      const result = await client.query('SELECT * FROM data_deletion_requests WHERE tenant_id = $1 ORDER BY created_at DESC', [tenantId]);
      return result.rows.map(mapDeletion);
    });
  }

  async getDataDeletionRequest(tenantId: string, id: string): Promise<DataDeletionRequest | null> {
    return this.db.withTenant(tenantId, async (client) => {
      const result = await client.query('SELECT * FROM data_deletion_requests WHERE tenant_id = $1 AND id = $2', [tenantId, id]);
      return result.rows[0] ? mapDeletion(result.rows[0]) : null;
    });
  }

  async cancelDataDeletionRequest(tenantId: string, id: string): Promise<boolean> {
    return this.db.withTenant(tenantId, async (client) => {
      const result = await client.query(
        "UPDATE data_deletion_requests SET status = 'cancelled' WHERE tenant_id = $1 AND id = $2 AND status = 'pending' AND scheduled_for > now()",
        [tenantId, id],
      );
      return (result.rowCount ?? 0) > 0;
    });
  }

  async completeDataDeletion(tenantId: string, id: string): Promise<void> {
    await this.db.withTenant(tenantId, async (client) => {
      await client.query("UPDATE data_deletion_requests SET status = 'completed', completed_at = now() WHERE tenant_id = $1 AND id = $2", [tenantId, id]);
    });
  }

  /**
   * Hard-deletes a tenant and everything owned by it. Runs as the owning role
   * (not quorum_app) because the tenant row itself has no DELETE policy; every
   * child table cascades from tenants(id).
   */
  async purgeTenant(tenantId: string): Promise<void> {
    await this.db.query('DELETE FROM tenants WHERE id = $1', [tenantId]);
  }

  // --- distributed rate limiting -----------------------------------------

  async incrementRateLimit(bucket: string, windowStart: Date): Promise<number> {
    const result = await this.db.query(
      `INSERT INTO rate_limit_counters (bucket, window_start, count) VALUES ($1,$2,1)
       ON CONFLICT (bucket, window_start) DO UPDATE SET count = rate_limit_counters.count + 1
       RETURNING count`,
      [bucket, windowStart],
    );
    return Number(result.rows[0].count);
  }

  async pruneRateLimits(before: Date): Promise<void> {
    await this.db.query('DELETE FROM rate_limit_counters WHERE window_start < $1', [before]);
  }

  async getGithubApiBudget(installationId: number): Promise<GithubApiBudget | null> {
    const result = await this.db.query('SELECT * FROM github_api_budgets WHERE installation_id = $1', [installationId]);
    const row = result.rows[0] as Record<string, unknown> | undefined;
    if (!row) return null;
    return {
      installationId: Number(row.installation_id),
      limit: row.rate_limit == null ? null : Number(row.rate_limit),
      remaining: row.remaining == null ? null : Number(row.remaining),
      resetAt: row.reset_at ? new Date(row.reset_at as string).toISOString() : null,
      retryAt: row.retry_at ? new Date(row.retry_at as string).toISOString() : null,
      resource: (row.resource as string | null) ?? null,
      updatedAt: new Date(row.updated_at as string).toISOString(),
    };
  }

  async recordGithubApiBudget(installationId: number, snapshot: GithubApiBudgetSnapshot): Promise<void> {
    if (snapshot.status < 400 && snapshot.remaining !== null && snapshot.remaining > 100) return;
    await this.db.query(
      `INSERT INTO github_api_budgets (installation_id, rate_limit, remaining, reset_at, retry_at, resource)
       VALUES ($1,$2,$3,$4,$5,$6)
       ON CONFLICT (installation_id) DO UPDATE SET
         rate_limit = COALESCE(EXCLUDED.rate_limit, github_api_budgets.rate_limit),
         remaining = CASE
           WHEN EXCLUDED.reset_at IS NULL THEN COALESCE(EXCLUDED.remaining, github_api_budgets.remaining)
           WHEN github_api_budgets.reset_at = EXCLUDED.reset_at THEN LEAST(
             COALESCE(github_api_budgets.remaining, EXCLUDED.remaining),
             COALESCE(EXCLUDED.remaining, github_api_budgets.remaining)
           )
           ELSE EXCLUDED.remaining
         END,
         retry_at = CASE
           WHEN EXCLUDED.reset_at IS NOT NULL AND github_api_budgets.reset_at IS DISTINCT FROM EXCLUDED.reset_at THEN EXCLUDED.retry_at
           ELSE GREATEST(github_api_budgets.retry_at, EXCLUDED.retry_at)
         END,
         reset_at = COALESCE(EXCLUDED.reset_at, github_api_budgets.reset_at),
         resource = COALESCE(EXCLUDED.resource, github_api_budgets.resource),
         updated_at = now()`,
      [installationId, snapshot.limit, snapshot.remaining, snapshot.resetAt, snapshot.retryAt, snapshot.resource],
    );
  }
}

function mapA2ATask(row: Record<string, unknown>): A2ATaskRow {
  return {
    id: String(row.id),
    tenantId: String(row.tenant_id),
    contextId: String(row.context_id),
    state: String(row.state),
    skill: (row.skill as string | null) ?? null,
    request: (row.request as Json) ?? {},
    result: (row.result as Json) ?? null,
    error: (row.error as string | null) ?? null,
    createdAt: new Date(row.created_at as string).toISOString(),
    updatedAt: new Date(row.updated_at as string).toISOString(),
  };
}

function mapAuthSession(row: Record<string, unknown>): AuthSession {
  return {
    id: String(row.id),
    userId: String(row.user_id),
    tenantId: (row.tenant_id as string | null) ?? null,
    tokenHash: String(row.token_hash),
    userAgent: (row.user_agent as string | null) ?? null,
    ip: (row.ip as string | null) ?? null,
    createdAt: new Date(row.created_at as string).toISOString(),
    expiresAt: new Date(row.expires_at as string).toISOString(),
    revokedAt: row.revoked_at ? new Date(row.revoked_at as string).toISOString() : null,
  };
}

function mapInvite(row: Record<string, unknown>): TenantInvite {
  return {
    id: String(row.id),
    tenantId: String(row.tenant_id),
    email: String(row.email),
    role: row.role as MembershipRole,
    tokenHash: String(row.token_hash),
    invitedBy: (row.invited_by as string | null) ?? null,
    createdAt: new Date(row.created_at as string).toISOString(),
    expiresAt: new Date(row.expires_at as string).toISOString(),
    acceptedAt: row.accepted_at ? new Date(row.accepted_at as string).toISOString() : null,
  };
}

function mapSubscription(row: Record<string, unknown>): Subscription {
  return {
    tenantId: String(row.tenant_id),
    plan: String(row.plan),
    status: String(row.status),
    stripeCustomerId: (row.stripe_customer_id as string | null) ?? null,
    stripeSubscriptionId: (row.stripe_subscription_id as string | null) ?? null,
    seats: Number(row.seats ?? 1),
    currentPeriodEnd: row.current_period_end ? new Date(row.current_period_end as string).toISOString() : null,
    trialEndsAt: row.trial_ends_at ? new Date(row.trial_ends_at as string).toISOString() : null,
    cancelAtPeriodEnd: Boolean(row.cancel_at_period_end),
    updatedAt: new Date(row.updated_at as string).toISOString(),
  };
}

function mapPublication(row: Record<string, unknown>): GithubPublication {
  return {
    runId: String(row.run_id),
    tenantId: String(row.tenant_id),
    checkRunId: row.check_run_id == null ? null : Number(row.check_run_id),
    reviewId: row.review_id == null ? null : Number(row.review_id),
    commentId: row.comment_id == null ? null : Number(row.comment_id),
    status: String(row.status),
    error: (row.error as string | null) ?? null,
    updatedAt: new Date(row.updated_at as string).toISOString(),
  };
}

function mapByok(row: Record<string, unknown>): ByokKey {
  return {
    tenantId: String(row.tenant_id),
    provider: String(row.provider),
    encryptedKey: String(row.encrypted_key),
    model: (row.model as string | null) ?? null,
    baseUrl: (row.base_url as string | null) ?? null,
    updatedBy: (row.updated_by as string | null) ?? null,
    updatedAt: new Date(row.updated_at as string).toISOString(),
  };
}

function mapDeletion(row: Record<string, unknown>): DataDeletionRequest {
  return {
    id: String(row.id),
    tenantId: String(row.tenant_id),
    requestedBy: (row.requested_by as string | null) ?? null,
    status: String(row.status),
    note: (row.note as string | null) ?? null,
    createdAt: new Date(row.created_at as string).toISOString(),
    scheduledFor: new Date(row.scheduled_for as string).toISOString(),
    completedAt: row.completed_at ? new Date(row.completed_at as string).toISOString() : null,
  };
}

function mapEmail(row: Record<string, unknown>): EmailOutboxItem {
  return {
    id: String(row.id),
    tenantId: (row.tenant_id as string | null) ?? null,
    toEmail: String(row.to_email),
    subject: String(row.subject),
    body: String(row.body),
    status: String(row.status),
    createdAt: new Date(row.created_at as string).toISOString(),
    sentAt: row.sent_at ? new Date(row.sent_at as string).toISOString() : null,
  };
}

function mapProfile(row: Record<string, unknown>): ProfileRecord {
  return {
    id: String(row.id),
    tenantId: String(row.tenant_id),
    subjectKind: String(row.subject_kind),
    subjectId: String(row.subject_id),
    scope: String(row.scope),
    consentStatus: String(row.consent_status),
    visibility: String(row.visibility),
    displayMode: String(row.display_mode),
    activeVersionId: (row.active_version_id as string | null) ?? null,
    createdAt: new Date(row.created_at as string).toISOString(),
    updatedAt: new Date(row.updated_at as string).toISOString(),
  };
}

export type { pg };
