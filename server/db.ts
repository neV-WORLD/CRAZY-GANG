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

const APP_ROLE = 'crazy_gang_app';

/**
 * Migrations sous verrou transactionnel (compatible avec le pooler Neon).
 * Aucun ordre réservé au propriétaire n'est exécuté quand la base est déjà à jour :
 * le serveur peut donc tourner avec un rôle applicatif limité.
 */
export async function migrate(pool: pg.Pool) {
  const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), 'migrations');
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    await c.query('SELECT pg_advisory_xact_lock(727001)');
    const owner = (await c.query(
      `SELECT to_regclass('public.users') IS NULL OR pg_has_role(current_user,
         (SELECT tableowner FROM pg_tables WHERE schemaname='public' AND tablename='users'),'MEMBER') AS ok`)).rows[0].ok as boolean;
    if (!(await c.query(`SELECT to_regclass('public.schema_migrations') AS t`)).rows[0].t)
      await c.query('CREATE TABLE schema_migrations(name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())');
    const done = new Set((await c.query('SELECT name FROM schema_migrations')).rows.map((r) => r.name));
    const pending = (await readdir(dir)).filter((f) => f.endsWith('.sql') && !done.has(f)).sort();
    if (pending.length && !owner)
      throw new Error('Migration en attente : définir MIGRATION_DATABASE_URL avec le rôle propriétaire de la base.');
    for (const f of pending) {
      await c.query(await readFile(path.join(dir, f), 'utf8'));
      await c.query('INSERT INTO schema_migrations(name) VALUES($1)', [f]);
    }
    if (owner) await secure(c);
    await c.query('COMMIT');
  } catch (e) {
    await c.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    c.release();
  }
}

/** RLS fermée par défaut ; seul le rôle applicatif (s'il existe) reçoit droits et politique. Idempotent. */
async function secure(c: pg.PoolClient) {
  await c.query(`DO $$ DECLARE t record; app boolean := EXISTS(SELECT 1 FROM pg_roles WHERE rolname='${APP_ROLE}'); BEGIN
    FOR t IN SELECT tablename, rowsecurity FROM pg_tables WHERE schemaname='public' AND tableowner=current_user LOOP
      IF NOT t.rowsecurity THEN EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t.tablename); END IF;
      IF app AND NOT EXISTS(SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename=t.tablename AND policyname='crazy_gang_app_all') THEN
        EXECUTE format('GRANT SELECT,INSERT,UPDATE,DELETE ON %I TO ${APP_ROLE}', t.tablename);
        EXECUTE format('CREATE POLICY crazy_gang_app_all ON %I TO ${APP_ROLE} USING (true) WITH CHECK (true)', t.tablename);
      END IF;
    END LOOP;
    IF app THEN GRANT USAGE,SELECT ON ALL SEQUENCES IN SCHEMA public TO ${APP_ROLE}; END IF;
  END $$`);
}
