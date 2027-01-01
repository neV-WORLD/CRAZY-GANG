import pg from 'pg';
import { readFile, readdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import type { Config } from './config.js';

export function createPool(c: Config) {
  const pool = new pg.Pool({
    connectionString: c.databaseUrl, max: 8, idleTimeoutMillis: 30_000, connectionTimeoutMillis: 15_000,
    // Verify the server certificate by default. A supplied CA is only needed for a private/custom trust chain.
    ssl: c.databaseSsl ? { ...(c.databaseCa ? { ca: c.databaseCa } : {}), rejectUnauthorized: true } : undefined,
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

/**
 * Keep the advisory lock inside one explicit transaction. Session-level advisory
 * locks are not safe with transaction-pooling proxies such as Neon PgBouncer.
 */
export async function migrate(pool: pg.Pool) {
  const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), 'migrations');
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    await c.query('SELECT pg_advisory_xact_lock(727001)');
    await c.query('CREATE TABLE IF NOT EXISTS schema_migrations(name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())');
    for (const f of (await readdir(dir)).filter((f) => f.endsWith('.sql')).sort()) {
      if ((await c.query('SELECT 1 FROM schema_migrations WHERE name=$1', [f])).rowCount) continue;
      await c.query(await readFile(path.join(dir, f), 'utf8'));
      await c.query('INSERT INTO schema_migrations(name) VALUES($1)', [f]);
    }
    await c.query('ALTER TABLE schema_migrations ENABLE ROW LEVEL SECURITY');
    await c.query('COMMIT');
  } catch (e) {
    await c.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    c.release();
  }
}
