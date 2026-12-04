import 'dotenv/config';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { Pool } from 'pg';
import { assertSupabaseProjectRef } from './supabase-project-ref.mjs';

const projectRef = 'rmmpadzgkuizshobvshl';
const version = '20261204134542';
const name = 'markethub_runtime_access';
const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl || process.env.MARKETHUB_SUPABASE_PROJECT_REF !== projectRef) {
  throw new Error('The private audit connection must target the MarketHub production project.');
}
assertSupabaseProjectRef(databaseUrl, projectRef);

const root = path.resolve(import.meta.dirname, '..');
const sql = readFileSync(path.join(root, 'supabase', 'migrations', `${version}_${name}.sql`), 'utf8');
const ca = readFileSync(path.join(root, 'certs', 'supabase-prod-ca-2021.crt'), 'utf8');
const pool = new Pool({ connectionString: databaseUrl, ssl: { ca, rejectUnauthorized: true }, max: 1, connectionTimeoutMillis: 10000 });

try {
  const identity = await pool.query('SELECT current_user AS role_name, current_database() AS database_name');
  if (identity.rows[0]?.role_name !== 'postgres' || identity.rows[0]?.database_name !== 'postgres') {
    throw new Error('The private audit connection is not the expected project owner connection.');
  }
  await pool.query(`
    INSERT INTO supabase_migrations.schema_migrations(version, statements, name)
    VALUES($1, ARRAY[$2]::text[], $3)
    ON CONFLICT (version) DO NOTHING
  `, [version, sql, name]);
  const recorded = await pool.query(
    'SELECT EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE version=$1 AND name=$2) AS ok',
    [version, name],
  );
  if (!recorded.rows[0]?.ok) throw new Error('Migration history verification failed.');
  console.log('Migration markethub_runtime_access enregistrée dans l’historique du projet.');
} finally {
  await pool.end();
}
