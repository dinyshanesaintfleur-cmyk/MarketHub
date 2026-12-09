import 'dotenv/config';
import { randomBytes } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { Pool } from 'pg';
import { assertSupabaseProjectRef } from './supabase-project-ref.mjs';

const projectRef = process.env.RINIVO_SUPABASE_PROJECT_REF;
const roleName = 'markethub_runtime';
const requiredTables = [
  'users', 'sessions', 'password_reset_tokens', 'products', 'follows',
  'conversations', 'messages', 'posts', 'post_likes', 'post_comments', 'stories',
];
const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) throw new Error('DATABASE_URL is required for the privileged setup connection.');
if (!/^[a-z0-9]{20}$/.test(projectRef || '')) {
  throw new Error('RINIVO_SUPABASE_PROJECT_REF must be a 20-character project reference.');
}
assertSupabaseProjectRef(databaseUrl, projectRef);

const root = path.resolve(import.meta.dirname, '..');
const envPath = path.join(root, '.env');
const migrationPath = path.join(root, 'supabase', 'migrations', '20261204134542_markethub_runtime_access.sql');
const migration = readFileSync(migrationPath, 'utf8');
const ca = readFileSync(path.join(root, 'certs', 'supabase-prod-ca-2021.crt'), 'utf8');
const admin = new Pool({ connectionString: databaseUrl, ssl: { ca, rejectUnauthorized: true }, max: 1, connectionTimeoutMillis: 10000 });
const password = randomBytes(48).toString('base64url');
let runtimeUrl;
let provisioned = false;

function updateEnv(contents, value) {
  const line = `RINIVO_RUNTIME_DATABASE_URL=${value}`;
  return /^RINIVO_RUNTIME_DATABASE_URL=.*$/m.test(contents)
    ? contents.replace(/^RINIVO_RUNTIME_DATABASE_URL=.*$/m, line)
    : `${contents.trimEnd()}\n${line}\n`;
}

try {
  const identity = await admin.query(`
    SELECT current_user AS role_name,
      EXISTS (SELECT 1 FROM pg_roles WHERE rolname = $1) AS runtime_exists,
      (SELECT rolcreaterole FROM pg_roles WHERE rolname = current_user) AS can_create_roles,
      current_database() AS database_name
  `, [roleName]);
  const actor = identity.rows[0];
  if (actor.database_name !== 'postgres' || actor.role_name !== 'postgres' || !actor.can_create_roles) {
    throw new Error('The setup connection is not the target project owner connection.');
  }
  if (actor.runtime_exists) throw new Error('markethub_runtime already exists; refusing to rotate or modify its secret automatically.');

  const security = await admin.query(`
    SELECT
      (SELECT count(*) = $1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
       WHERE n.nspname = 'public' AND c.relkind = 'r'
         AND c.relname = ANY($2::text[]) AND c.relrowsecurity) AS all_rls,
      (SELECT bool_and(NOT has_table_privilege(r.rolname, format('public.%I', t.table_name), 'SELECT'))
       FROM (VALUES ('anon'), ('authenticated')) r(rolname)
       CROSS JOIN unnest($2::text[]) AS t(table_name)) AS public_reads_blocked
  `, [requiredTables.length, requiredTables]);
  if (!security.rows[0]?.all_rls || !security.rows[0]?.public_reads_blocked) {
    throw new Error('The target schema or public-role grants differ from the reviewed secure baseline.');
  }

  const envBefore = readFileSync(envPath, 'utf8');
  const url = new URL(databaseUrl);
  const existingUsername = decodeURIComponent(url.username);
  url.username = existingUsername.includes('.') ? `${roleName}.${projectRef}` : roleName;
  url.password = password;
  runtimeUrl = url.toString();

  await admin.query(migration);
  await admin.query(`ALTER ROLE ${roleName} WITH LOGIN PASSWORD '${password}'`);
  provisioned = true;

  const verify = await admin.query(`
    SELECT r.rolcanlogin, r.rolsuper, r.rolbypassrls, r.rolcreaterole,
      (SELECT count(*) = $1 FROM pg_policies
       WHERE schemaname = 'public' AND policyname = 'markethub_runtime_access'
         AND tablename = ANY($2::text[])) AS all_runtime_policies,
      (SELECT bool_and(has_table_privilege($3, format('public.%I', table_name), 'SELECT,INSERT,UPDATE,DELETE'))
       FROM unnest($2::text[]) AS t(table_name)) AS all_runtime_grants,
      (SELECT bool_and(NOT has_table_privilege(r_public.rolname, format('public.%I', t.table_name), 'SELECT'))
       FROM (VALUES ('anon'), ('authenticated')) r_public(rolname)
       CROSS JOIN unnest($2::text[]) AS t(table_name)) AS public_reads_blocked
    FROM pg_roles r WHERE r.rolname = $3
  `, [requiredTables.length, requiredTables, roleName]);
  const flags = verify.rows[0];
  if (!flags?.rolcanlogin || flags.rolsuper || flags.rolbypassrls || flags.rolcreaterole
    || !flags.all_runtime_policies || !flags.all_runtime_grants || !flags.public_reads_blocked) {
    throw new Error('The provisioned database role did not pass the least-privilege checks.');
  }

  await admin.end();
  const runtime = new Pool({ connectionString: runtimeUrl, ssl: { ca, rejectUnauthorized: true }, max: 1, connectionTimeoutMillis: 10000 });
  try {
    await runtime.query('SELECT 1');
    for (const table of requiredTables) await runtime.query(`SELECT count(*) FROM public.${table}`);
  } finally {
    await runtime.end();
  }

  writeFileSync(envPath, updateEnv(envBefore, runtimeUrl), { mode: 0o600 });
  console.log('Rôle runtime Rinivo créé, limité aux 11 tables, accès RLS vérifié, connexion TLS testée. Secret enregistré uniquement dans le fichier local .env.');
} catch (error) {
  await admin.end().catch(() => {});
  if (provisioned) {
    const cleanup = new Pool({ connectionString: databaseUrl, ssl: { ca, rejectUnauthorized: true }, max: 1, connectionTimeoutMillis: 10000 });
    try {
      await cleanup.query('BEGIN');
      for (const table of requiredTables) {
        await cleanup.query(`DROP POLICY IF EXISTS markethub_runtime_access ON public.${table}`);
      }
      await cleanup.query(`REVOKE ALL ON TABLE ${requiredTables.map((table) => `public.${table}`).join(', ')} FROM ${roleName}`);
      await cleanup.query(`REVOKE USAGE ON SCHEMA public FROM ${roleName}`);
      await cleanup.query(`REVOKE CONNECT ON DATABASE postgres FROM ${roleName}`);
      await cleanup.query(`DROP ROLE ${roleName}`);
      await cleanup.query('COMMIT');
    } catch {
      await cleanup.query('ROLLBACK').catch(() => {});
    } finally {
      await cleanup.end();
    }
  }
  console.error(`Provisioning failed (${error.code || error.message}); no credential was printed.`);
  process.exitCode = 1;
}
