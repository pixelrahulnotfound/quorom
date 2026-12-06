import { randomUUID } from 'node:crypto';
import type pg from 'pg';
import { Database } from './db.js';
import type {
  A2ATaskRow,
  ApiKey,
  AuditEvent,
  Finding,
  FindingInput,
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
  Tenant,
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

  // --- tenants ------------------------------------------------------------

  async createTenant(name: string, slug: string, plan = 'team'): Promise<Tenant> {
    const result = await this.db.createTenant(name, slug, plan);
    return mapTenant(result.rows[0]!);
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
         ON CONFLICT (installation_id) DO UPDATE SET tenant_id = EXCLUDED.tenant_id, account_login = EXCLUDED.account_login`,
        [tenantId, installationId, accountLogin],
      );
    });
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
           (tenant_id, repo_id, repo_full_name, actor_id, source, base_sha, head_sha, diff_hash, diff, revision, policy_version_id)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
         RETURNING *`,
        [
          input.tenantId,
          input.repoId ?? null,
          input.repoFullName,
          input.actorId ?? null,
          input.source,
          input.baseSha,
          input.headSha,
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
      const result = await client.query('SELECT * FROM review_runs WHERE tenant_id = $1 AND id = $2', [tenantId, id]);
      return result.rows[0] ? mapRun(result.rows[0]) : null;
    });
  }

  async listRuns(tenantId: string, limit = 25, sessionId?: string): Promise<Run[]> {
    return this.db.withTenant(tenantId, async (client) => {
      const result = sessionId
        ? await client.query('SELECT * FROM review_runs WHERE tenant_id = $1 AND session_id = $2 ORDER BY created_at DESC LIMIT $3', [tenantId, sessionId, limit])
        : await client.query('SELECT * FROM review_runs WHERE tenant_id = $1 ORDER BY created_at DESC LIMIT $2', [tenantId, limit]);
      return result.rows.map(mapRun);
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
  }): Promise<{ id: string; version: number; status: string }> {
    return this.db.withTenant(input.tenantId, async (client) => {
      const next = await client.query('SELECT COALESCE(MAX(version), 0) + 1 AS next FROM profile_versions WHERE profile_id = $1', [input.profileId]);
      const version = Number(next.rows[0].next);
      const status = input.status ?? 'draft';
      const result = await client.query(
        `INSERT INTO profile_versions (tenant_id, profile_id, version, body, status, published_by, published_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
        [
          input.tenantId,
          input.profileId,
          version,
          JSON.stringify(input.body),
          status,
          input.publishedBy ?? null,
          status === 'active' ? new Date() : null,
        ],
      );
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
        await client.query('DELETE FROM taste_exemplars WHERE tenant_id = $1 AND profile_version_id IN (SELECT id FROM profile_versions WHERE profile_id = $2)', [tenantId, profileId]);
        await client.query("DELETE FROM profile_versions WHERE tenant_id = $1 AND profile_id = $2 AND status = 'draft'", [tenantId, profileId]);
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
