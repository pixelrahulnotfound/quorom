import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import type { ContextBundle, ReviewResult } from '@quorum/shared';
import type {
  A2ATask,
  ContextRecord,
  DismissedFinding,
  PolicyRecord,
  PrecheckRecord,
  RunRecord,
  RunSummary,
  SettingsRecord,
  Tenant,
} from './types';

export interface TenantInstallInput {
  cloudId: string;
  siteUrl: string;
  relayUrl: string;
  secretB64: string;
}

export interface RunFilter {
  tenantId: string;
  repo?: string;
  prNumber?: number;
  status?: string;
  limit?: number;
}

export interface Store {
  healthy(): Promise<boolean>;
  upsertTenant(input: TenantInstallInput): Promise<Tenant>;
  getTenant(id: string): Promise<Tenant | null>;
  getTenantByCloudId(cloudId: string): Promise<Tenant | null>;
  getTenantByInstallation(installationId: number): Promise<Tenant | null>;
  linkInstallation(tenantId: string, installationId: number): Promise<void>;
  claimDelivery(deliveryId: string): Promise<boolean>;
  findRunByHead(tenantId: string, repo: string, prNumber: number, headSha: string): Promise<RunRecord | null>;
  softDeleteTenant(tenantId: string): Promise<void>;

  createRun(input: Omit<RunRecord, 'id' | 'createdAt' | 'updatedAt' | 'result' | 'error'>): Promise<RunRecord>;
  updateRun(id: string, patch: Partial<Pick<RunRecord, 'status' | 'result' | 'error' | 'headSha'>>): Promise<RunRecord | null>;
  getRun(id: string): Promise<RunRecord | null>;
  listRuns(filter: RunFilter): Promise<RunRecord[]>;
  listPrs(tenantId: string, limit: number): Promise<RunSummary[]>;

  createPrecheck(input: Omit<PrecheckRecord, 'id' | 'createdAt' | 'updatedAt' | 'status' | 'progress' | 'result' | 'error'>): Promise<PrecheckRecord>;
  updatePrecheck(id: string, patch: Partial<Pick<PrecheckRecord, 'status' | 'progress' | 'result' | 'error'>>): Promise<PrecheckRecord | null>;
  getPrecheck(id: string): Promise<PrecheckRecord | null>;

  putContext(requestId: string, bundle: ContextBundle): Promise<ContextRecord>;
  getContext(requestId: string): Promise<ContextRecord | null>;

  dismissFinding(input: Omit<DismissedFinding, 'at'>): Promise<DismissedFinding>;
  listDismissed(tenantId: string): Promise<DismissedFinding[]>;

  putPolicy(input: Omit<PolicyRecord, 'updatedAt'>): Promise<PolicyRecord>;
  getPolicy(tenantId: string, repoId: string | null): Promise<PolicyRecord | null>;
  putSettings(tenantId: string, settings: unknown): Promise<SettingsRecord>;
  getSettings(tenantId: string): Promise<SettingsRecord | null>;

  putA2ATask(task: A2ATask): Promise<A2ATask>;
  getA2ATask(id: string): Promise<A2ATask | null>;

  findFinding(tenantId: string, findingId: string): Promise<{ run: RunRecord; finding: ReviewResult['findings'][number] } | null>;
}

const now = () => new Date().toISOString();

export class MemoryStore implements Store {
  private tenants = new Map<string, Tenant>();
  private runs = new Map<string, RunRecord>();
  private prechecks = new Map<string, PrecheckRecord>();
  private contexts = new Map<string, ContextRecord>();
  private dismissed = new Map<string, DismissedFinding>();
  private policies = new Map<string, PolicyRecord>();
  private settings = new Map<string, SettingsRecord>();
  private a2a = new Map<string, A2ATask>();
  private deliveries = new Map<string, number>();

  constructor(private readonly stateFile?: string) {
    if (this.stateFile) this.restore();
  }

  private restore(): void {
    if (!this.stateFile || !existsSync(this.stateFile)) return;
    try {
      const raw = JSON.parse(readFileSync(this.stateFile, 'utf8')) as Record<string, unknown>;
      const load = <T>(key: string): Array<[string, T]> => {
        const value = raw[key];
        return Array.isArray(value) ? (value as Array<[string, T]>) : [];
      };
      this.tenants = new Map(load<Tenant>('tenants'));
      this.runs = new Map(load<RunRecord>('runs'));
      this.prechecks = new Map(load<PrecheckRecord>('prechecks'));
      this.contexts = new Map(load<ContextRecord>('contexts'));
      this.dismissed = new Map(load<DismissedFinding>('dismissed'));
      this.policies = new Map(load<PolicyRecord>('policies'));
      this.settings = new Map(load<SettingsRecord>('settings'));
      this.a2a = new Map(load<A2ATask>('a2a'));
      this.deliveries = new Map(load<number>('deliveries'));
    } catch (error) {
      console.error('failed to restore remote state; starting empty', error);
    }
  }

  private persist(): void {
    if (!this.stateFile) return;
    try {
      mkdirSync(dirname(this.stateFile), { recursive: true });
      const state = {
        tenants: [...this.tenants.entries()],
        runs: [...this.runs.entries()],
        prechecks: [...this.prechecks.entries()],
        contexts: [...this.contexts.entries()],
        dismissed: [...this.dismissed.entries()],
        policies: [...this.policies.entries()],
        settings: [...this.settings.entries()],
        a2a: [...this.a2a.entries()],
        deliveries: [...this.deliveries.entries()],
      };
      const tempFile = `${this.stateFile}.${process.pid}.tmp`;
      writeFileSync(tempFile, JSON.stringify(state));
      renameSync(tempFile, this.stateFile);
    } catch (error) {
      console.error('failed to persist remote state', error);
    }
  }

  async healthy(): Promise<boolean> {
    return true;
  }

  async upsertTenant(input: TenantInstallInput): Promise<Tenant> {
    const existing = [...this.tenants.values()].find((t) => t.cloudId === input.cloudId && !t.deletedAt);
    if (existing) {
      existing.siteUrl = input.siteUrl;
      existing.relayUrl = input.relayUrl;
      existing.secretB64 = input.secretB64;
      existing.deletedAt = null;
      this.persist();
      return existing;
    }
    const tenant: Tenant = {
      id: randomUUID(),
      cloudId: input.cloudId,
      siteUrl: input.siteUrl,
      relayUrl: input.relayUrl,
      secretB64: input.secretB64,
      installationId: null,
      createdAt: now(),
      deletedAt: null,
    };
    this.tenants.set(tenant.id, tenant);
    this.persist();
    return tenant;
  }

  async getTenant(id: string): Promise<Tenant | null> {
    return this.tenants.get(id) ?? null;
  }

  async getTenantByCloudId(cloudId: string): Promise<Tenant | null> {
    return [...this.tenants.values()].find((t) => t.cloudId === cloudId && !t.deletedAt) ?? null;
  }

  async getTenantByInstallation(installationId: number): Promise<Tenant | null> {
    return [...this.tenants.values()].find((t) => t.installationId === installationId && !t.deletedAt) ?? null;
  }

  async linkInstallation(tenantId: string, installationId: number): Promise<void> {
    const tenant = this.tenants.get(tenantId);
    if (tenant) {
      tenant.installationId = installationId;
      this.persist();
    }
  }

  async claimDelivery(deliveryId: string): Promise<boolean> {
    const cutoff = Date.now() - 24 * 60 * 60 * 1000;
    for (const [id, at] of this.deliveries) {
      if (at < cutoff) this.deliveries.delete(id);
    }
    if (this.deliveries.has(deliveryId)) return false;
    this.deliveries.set(deliveryId, Date.now());
    this.persist();
    return true;
  }

  async findRunByHead(tenantId: string, repo: string, prNumber: number, headSha: string): Promise<RunRecord | null> {
    return (
      [...this.runs.values()]
        .filter((run) => run.tenantId === tenantId && run.repo === repo && run.prNumber === prNumber && run.headSha === headSha)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0] ?? null
    );
  }

  async softDeleteTenant(tenantId: string): Promise<void> {
    const tenant = this.tenants.get(tenantId);
    if (tenant) {
      tenant.deletedAt = now();
      this.persist();
    }
  }

  async createRun(input: Omit<RunRecord, 'id' | 'createdAt' | 'updatedAt' | 'result' | 'error'>): Promise<RunRecord> {
    const run: RunRecord = { ...input, id: randomUUID(), result: null, error: null, createdAt: now(), updatedAt: now() };
    this.runs.set(run.id, run);
    this.persist();
    return run;
  }

  async updateRun(id: string, patch: Partial<Pick<RunRecord, 'status' | 'result' | 'error' | 'headSha'>>): Promise<RunRecord | null> {
    const run = this.runs.get(id);
    if (!run) return null;
    Object.assign(run, patch, { updatedAt: now() });
    this.persist();
    return run;
  }

  async getRun(id: string): Promise<RunRecord | null> {
    return this.runs.get(id) ?? null;
  }

  async listRuns(filter: RunFilter): Promise<RunRecord[]> {
    const rows = [...this.runs.values()]
      .filter((r) => r.tenantId === filter.tenantId)
      .filter((r) => (filter.repo ? r.repo === filter.repo : true))
      .filter((r) => (filter.prNumber ? r.prNumber === filter.prNumber : true))
      .filter((r) => (filter.status ? r.status === filter.status : true))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return rows.slice(0, filter.limit ?? 25);
  }

  async listPrs(tenantId: string, limit: number): Promise<RunSummary[]> {
    const seen = new Map<string, RunSummary>();
    for (const run of [...this.runs.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt))) {
      if (run.tenantId !== tenantId) continue;
      const key = `${run.repo}#${run.prNumber}`;
      if (seen.has(key)) continue;
      seen.set(key, {
        id: run.id,
        repo: run.repo,
        prNumber: run.prNumber,
        status: run.status,
        riskBand: run.result?.risk.band ?? null,
        checkConclusion: run.result?.checkConclusion ?? null,
        createdAt: run.createdAt,
      });
      if (seen.size >= limit) break;
    }
    return [...seen.values()];
  }

  async createPrecheck(input: Omit<PrecheckRecord, 'id' | 'createdAt' | 'updatedAt' | 'status' | 'progress' | 'result' | 'error'>): Promise<PrecheckRecord> {
    const record: PrecheckRecord = {
      ...input,
      id: randomUUID(),
      status: 'queued',
      progress: 'queued',
      result: null,
      error: null,
      createdAt: now(),
      updatedAt: now(),
    };
    this.prechecks.set(record.id, record);
    this.persist();
    return record;
  }

  async updatePrecheck(id: string, patch: Partial<Pick<PrecheckRecord, 'status' | 'progress' | 'result' | 'error'>>): Promise<PrecheckRecord | null> {
    const record = this.prechecks.get(id);
    if (!record) return null;
    Object.assign(record, patch, { updatedAt: now() });
    this.persist();
    return record;
  }

  async getPrecheck(id: string): Promise<PrecheckRecord | null> {
    return this.prechecks.get(id) ?? null;
  }

  async putContext(requestId: string, bundle: ContextBundle): Promise<ContextRecord> {
    const record = { requestId, bundle, receivedAt: now() };
    this.contexts.set(requestId, record);
    this.persist();
    return record;
  }

  async getContext(requestId: string): Promise<ContextRecord | null> {
    return this.contexts.get(requestId) ?? null;
  }

  async dismissFinding(input: Omit<DismissedFinding, 'at'>): Promise<DismissedFinding> {
    const record = { ...input, at: now() };
    this.dismissed.set(`${input.tenantId}:${input.findingId}`, record);
    this.persist();
    return record;
  }

  async listDismissed(tenantId: string): Promise<DismissedFinding[]> {
    return [...this.dismissed.values()].filter((d) => d.tenantId === tenantId);
  }

  async putPolicy(input: Omit<PolicyRecord, 'updatedAt'>): Promise<PolicyRecord> {
    const key = `${input.tenantId}:${input.repoId ?? '*'}`;
    const previous = this.policies.get(key);
    const record: PolicyRecord = { ...input, version: Math.max(input.version, (previous?.version ?? 0) + 1), updatedAt: now() };
    this.policies.set(key, record);
    this.persist();
    return record;
  }

  async getPolicy(tenantId: string, repoId: string | null): Promise<PolicyRecord | null> {
    return this.policies.get(`${tenantId}:${repoId ?? '*'}`) ?? this.policies.get(`${tenantId}:*`) ?? null;
  }

  async putSettings(tenantId: string, settings: unknown): Promise<SettingsRecord> {
    const record = { tenantId, settings, updatedAt: now() };
    this.settings.set(tenantId, record);
    this.persist();
    return record;
  }

  async getSettings(tenantId: string): Promise<SettingsRecord | null> {
    return this.settings.get(tenantId) ?? null;
  }

  async putA2ATask(task: A2ATask): Promise<A2ATask> {
    this.a2a.set(task.id, task);
    this.persist();
    return task;
  }

  async getA2ATask(id: string): Promise<A2ATask | null> {
    return this.a2a.get(id) ?? null;
  }

  async findFinding(tenantId: string, findingId: string) {
    for (const run of this.runs.values()) {
      if (run.tenantId !== tenantId || !run.result) continue;
      const finding = run.result.findings.find((f) => f.id === findingId);
      if (finding) return { run, finding };
    }
    return null;
  }
}
