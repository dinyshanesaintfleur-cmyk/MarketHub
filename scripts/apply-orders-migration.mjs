import 'dotenv/config';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { Pool } from 'pg';
import { assertSupabaseProjectRef } from './supabase-project-ref.mjs';

const projectRef = process.env.RINIVO_SUPABASE_PROJECT_REF;
const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl || !/^[a-z0-9]{20}$/.test(projectRef || '')) {
  throw new Error('Set the private DATABASE_URL and the expected Supabase project reference first.');
}
assertSupabaseProjectRef(databaseUrl, projectRef);

const root = path.resolve(import.meta.dirname, '..');
const version = '20261210100000';
const name = 'rinivo_orders';
const migration = readFileSync(path.join(root, 'supabase', 'migrations', `${version}_${name}.sql`), 'utf8');
const ca = readFileSync(path.join(root, 'certs', 'supabase-prod-ca-2021.crt'), 'utf8');
const pool = new Pool({
  connectionString: databaseUrl,
  ssl: { ca, rejectUnauthorized: true },
  max: 1,
  connectionTimeoutMillis: 10000,
});

try {
  const identity = await pool.query(`
    SELECT current_user AS role_name,
      current_database() AS database_name,
      to_regclass('public.orders') IS NOT NULL AS orders_exists,
      to_regclass('supabase_migrations.schema_migrations') IS NOT NULL AS history_exists
  `);
  const target = identity.rows[0];
  if (target.role_name !== 'postgres' || target.database_name !== 'postgres') {
    throw new Error('The migration connection is not the expected project owner connection.');
  }
  if (!target.history_exists) throw new Error('Supabase migration history is unavailable; no schema change was made.');

  const prior = await pool.query(
    'SELECT EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE version=$1) AS recorded',
    [version],
  );
  if (prior.rows[0]?.recorded && !target.orders_exists) {
    throw new Error('Migration history reports orders as applied, but the table is missing; reconcile migration history first.');
  }

  await pool.query(migration);
  await pool.query(`
    INSERT INTO supabase_migrations.schema_migrations(version, statements, name)
    VALUES($1, ARRAY[$2]::text[], $3)
    ON CONFLICT (version) DO NOTHING
  `, [version, migration, name]);

  const verification = await pool.query(`
    SELECT c.relrowsecurity AS rls_enabled,
      has_table_privilege('anon', 'public.orders', 'SELECT') AS anon_can_read,
      has_table_privilege('authenticated', 'public.orders', 'SELECT') AS authenticated_can_read,
      has_table_privilege('markethub_runtime', 'public.orders', 'SELECT') AS runtime_can_read,
      EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE version=$1 AND name=$2) AS migration_recorded
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname='public' AND c.relname='orders' AND c.relkind='r'
  `, [version, name]);
  const result = verification.rows[0];
  if (!result || !result.rls_enabled || result.anon_can_read || result.authenticated_can_read || !result.runtime_can_read || !result.migration_recorded) {
    throw new Error('Orders migration verification failed.');
  }
  console.log(`Orders migration applied and verified on Supabase project ${projectRef}.`);
} finally {
  await pool.end();
}
