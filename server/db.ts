import pg from 'pg';
import { readFile, readdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import type { Config } from './config.js';

export function createPool(c: Config) {
  const pool = new pg.Pool({
    connectionString: c.databaseUrl, max: 8, idleTimeoutMillis: 30_000, connectionTimeoutMillis: 15_000,
    // Avec DATABASE_CA_CERT (certificat Supabase), la chaîne est vérifiée ; sinon la liaison reste chiffrée.
    ssl: c.databaseSsl ? (c.databaseCa ? { ca: c.databaseCa, rejectUnauthorized: true } : { rejectUnauthorized: false }) : undefined,
  });
  pool.on('error', (e) => console.error('db', e.message));
  return pool;
}
export async function tx<T>(pool: pg.Pool, fn: (c: pg.PoolClient) => Promise<T>): Promise<T> {
  const c = await pool.connect();
  try { await c.query('BEGIN'); const r = await fn(c); await c.query('COMMIT'); return r; }
  catch (e) { await c.query('ROLLBACK').catch(() => {}); throw e; }
  finally { c.release(); }
}
export async function migrate(pool: pg.Pool) {
  const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), 'migrations');
  const c = await pool.connect();
  try {
    await c.query('SELECT pg_advisory_lock(727001)');
    await c.query('CREATE TABLE IF NOT EXISTS schema_migrations(name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())');
    for (const f of (await readdir(dir)).filter((f) => f.endsWith('.sql')).sort()) {
      if ((await c.query('SELECT 1 FROM schema_migrations WHERE name=$1', [f])).rowCount) continue;
      await c.query('BEGIN');
      try {
        await c.query(await readFile(path.join(dir, f), 'utf8'));
        await c.query('INSERT INTO schema_migrations(name) VALUES($1)', [f]);
        await c.query('COMMIT');
      } catch (e) { await c.query('ROLLBACK'); throw e; }
    }
    await c.query('ALTER TABLE schema_migrations ENABLE ROW LEVEL SECURITY');
  } finally { await c.query('SELECT pg_advisory_unlock(727001)'); c.release(); }
}
