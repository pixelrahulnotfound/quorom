import { readdir, readFile } from 'node:fs/promises';
import { dirname, extname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const { Pool } = pg;
const MIGRATION_LOCK = 819274301;

export interface DatabaseOptions {
  maxConnections?: number;
  migrationsDir?: string;
  connectionTimeoutMs?: number;
  /** Role used for tenant-scoped transactions so PostgreSQL RLS is enforced. */
  rlsRole?: string;
}

function defaultMigrationsDir(): string {
  if (process.env.QUORUM_MIGRATIONS_DIR) return process.env.QUORUM_MIGRATIONS_DIR;
  return resolve(dirname(fileURLToPath(import.meta.url)), '../../../infra/migrations');
}

export class Database {
  readonly pool: pg.Pool;
  private readonly migrationsDir: string;
  private readonly rlsRole: string;

  constructor(
    readonly connectionString: string,
    options: DatabaseOptions = {},
  ) {
    this.migrationsDir = options.migrationsDir ?? defaultMigrationsDir();
    this.rlsRole = options.rlsRole ?? process.env.QUORUM_RLS_ROLE ?? 'quorum_app';
    this.pool = new Pool({
      connectionString,
      max: options.maxConnections ?? 10,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: options.connectionTimeoutMs ?? 5_000,
    });
  }

  async migrate(): Promise<string[]> {
    const client = await this.pool.connect();
    const applied: string[] = [];
    try {
      await client.query('SELECT pg_advisory_lock($1)', [MIGRATION_LOCK]);
      await client.query(
        'CREATE TABLE IF NOT EXISTS quorum_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())',
      );
      const files = (await readdir(this.migrationsDir))
        .filter((file) => extname(file) === '.sql')
        .sort();
      for (const file of files) {
        const name = file.replace(/\.sql$/, '');
        const exists = await client.query('SELECT 1 FROM quorum_migrations WHERE name = $1', [name]);
        if ((exists.rowCount ?? 0) > 0) continue;
        const sql = await readFile(resolve(this.migrationsDir, file), 'utf8');
        await client.query('BEGIN');
        try {
          await client.query(sql);
          await client.query('INSERT INTO quorum_migrations (name) VALUES ($1)', [name]);
          await client.query('COMMIT');
          applied.push(name);
        } catch (error) {
          await client.query('ROLLBACK');
          throw new Error(`migration ${file} failed: ${(error as Error).message}`);
        }
      }
    } finally {
      await client.query('SELECT pg_advisory_unlock($1)', [MIGRATION_LOCK]).catch(() => undefined);
      client.release();
    }
    return applied;
  }

  async healthy(): Promise<boolean> {
    try {
      await this.pool.query('SELECT 1');
      return true;
    } catch {
      return false;
    }
  }

  query<T extends pg.QueryResultRow = pg.QueryResultRow>(text: string, params: unknown[] = []): Promise<pg.QueryResult<T>> {
    return this.pool.query<T>(text, params);
  }

  async withClient<T>(fn: (client: pg.PoolClient) => Promise<T>): Promise<T> {
    const client = await this.pool.connect();
    try {
      return await fn(client);
    } finally {
      client.release();
    }
  }

  /** Sets RLS context inside a caller-owned transaction. */
  async setTenantContext(client: pg.PoolClient, tenantId: string): Promise<void> {
    if (this.rlsRole) await client.query(`SET LOCAL ROLE ${quoteIdent(this.rlsRole)}`);
    await client.query("SELECT set_config('app.tenant_id', $1, true)", [tenantId]);
  }

  /**
   * Runs work inside a transaction with app.tenant_id set locally. Every
   * tenant-owned query must go through this helper so RLS can enforce isolation
   * even if a query forgets a tenant predicate.
   */
  async withTenant<T>(tenantId: string, fn: (client: pg.PoolClient) => Promise<T>): Promise<T> {
    return this.withClient(async (client) => {
      await client.query('BEGIN');
      try {
        await this.setTenantContext(client, tenantId);
        const value = await fn(client);
        await client.query('COMMIT');
        return value;
      } catch (error) {
        await client.query('ROLLBACK').catch(() => undefined);
        throw error;
      }
    });
  }

  async tenantByCloudId(cloudId: string): Promise<pg.QueryResult> {
    return this.pool.query('SELECT * FROM quorum_tenant_by_cloud_id($1)', [cloudId]);
  }

  async tenantByInstallationId(installationId: number): Promise<pg.QueryResult> {
    return this.pool.query('SELECT * FROM quorum_tenant_by_installation_id($1)', [installationId]);
  }

  async createTenant(name: string, slug: string, plan = 'team'): Promise<pg.QueryResult> {
    return this.pool.query('SELECT * FROM quorum_create_tenant($1, $2, $3)', [name, slug, plan]);
  }

  close(): Promise<void> {
    return this.pool.end();
  }
}

function quoteIdent(value: string): string {
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(value)) throw new Error(`invalid database role: ${value}`);
  return `"${value}"`;
}

export function createDatabase(connectionString: string, options?: DatabaseOptions): Database {
  return new Database(connectionString, options);
}
