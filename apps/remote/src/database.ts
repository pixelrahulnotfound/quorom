import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const { Pool } = pg;
const migrationPath = resolve(dirname(fileURLToPath(import.meta.url)), '../../../infra/migrations/0001_tenant_foundation.sql');

export function createDatabase(connectionString: string) {
  const pool = new Pool({ connectionString, max: 10, idleTimeoutMillis: 30_000, connectionTimeoutMillis: 5_000 });

  return {
    async migrate() {
      const client = await pool.connect();
      try {
        await client.query('SELECT pg_advisory_lock($1)', [819274301]);
        await client.query(`CREATE TABLE IF NOT EXISTS quorum_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())`);
        const name = '0001_tenant_foundation';
        const applied = await client.query('SELECT 1 FROM quorum_migrations WHERE name = $1', [name]);
        if (applied.rowCount === 0) {
          const sql = await readFile(migrationPath, 'utf8');
          await client.query('BEGIN');
          try {
            await client.query(sql);
            await client.query('INSERT INTO quorum_migrations (name) VALUES ($1)', [name]);
            await client.query('COMMIT');
          } catch (error) {
            await client.query('ROLLBACK');
            throw error;
          }
        }
      } finally {
        await client.query('SELECT pg_advisory_unlock($1)', [819274301]).catch(() => undefined);
        client.release();
      }
    },
    async healthy() {
      try {
        await pool.query('SELECT 1');
        return true;
      } catch {
        return false;
      }
    },
    close: () => pool.end(),
  };
}
