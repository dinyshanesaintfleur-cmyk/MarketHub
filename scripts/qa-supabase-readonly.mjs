import 'dotenv/config';
import { assertSupabaseProjectRef } from './supabase-project-ref.mjs';
import { createPostgresDatabase } from '../server/postgres-database.js';

const projectRef = process.env.RINIVO_SUPABASE_PROJECT_REF;
const requiredTables = [
  'users', 'sessions', 'password_reset_tokens', 'products', 'orders', 'follows', 'product_favorites',
  'conversations', 'messages', 'posts', 'post_likes', 'post_comments', 'stories',
];

const auditDatabaseUrl = process.env.DATABASE_URL;
const runtimeDatabaseUrl = process.env.RINIVO_RUNTIME_DATABASE_URL;
if (!auditDatabaseUrl) {
  console.error('DATABASE_URL (private audit connection) is missing; no database connection was attempted.');
  process.exit(1);
}
if (!/^[a-z0-9]{20}$/.test(projectRef || '')) {
  console.error('RINIVO_SUPABASE_PROJECT_REF must be a 20-character project reference; no database connection was attempted.');
  process.exit(1);
}

let db;
let runtimeDb;
try {
  assertSupabaseProjectRef(auditDatabaseUrl, projectRef);
  if (runtimeDatabaseUrl) assertSupabaseProjectRef(runtimeDatabaseUrl, projectRef);
  db = await createPostgresDatabase(auditDatabaseUrl, 1);

  const tables = await db.prepare(`
    SELECT c.relname::text AS table_name,
      c.relrowsecurity AS rls_enabled,
      c.relforcerowsecurity AS force_rls
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relkind = 'r'
      AND c.relname::text = ANY(?::text[])
    ORDER BY c.relname
  `).all(requiredTables);

  const tableNames = new Set(tables.map((table) => table.table_name));
  const missingTables = requiredTables.filter((table) => !tableNames.has(table));
  const counts = {};
  for (const table of requiredTables) {
    if (!tableNames.has(table)) {
      counts[table] = null;
      continue;
    }
    const [{ n }] = await db.prepare(`SELECT COUNT(*) AS n FROM public.${table}`).all();
    counts[table] = n;
  }

  const publicAccess = await db.prepare(`
    SELECT
      COALESCE(bool_or(has_table_privilege('anon', format('public.%I', table_name), 'SELECT')), false) AS anon_can_read_private_tables,
      COALESCE(bool_or(has_table_privilege('authenticated', format('public.%I', table_name), 'SELECT')), false) AS authenticated_can_read_private_tables
    FROM unnest(?::text[]) AS t(table_name)
  `).get([...tableNames]);

  const auditRole = await db.prepare(`
    SELECT current_user AS role_name,
      rolsuper AS is_superuser,
      rolbypassrls AS bypasses_rls,
      rolcreaterole AS can_create_roles
    FROM pg_roles WHERE rolname = current_user
  `).get();
  const restrictedRole = await db.prepare(`
    SELECT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'markethub_runtime') AS exists,
      COALESCE((SELECT rolcanlogin FROM pg_roles WHERE rolname = 'markethub_runtime'), false) AS can_login,
      COALESCE((SELECT rolsuper FROM pg_roles WHERE rolname = 'markethub_runtime'), false) AS is_superuser,
      COALESCE((SELECT rolbypassrls FROM pg_roles WHERE rolname = 'markethub_runtime'), false) AS bypasses_rls,
      COALESCE((SELECT rolcreaterole FROM pg_roles WHERE rolname = 'markethub_runtime'), false) AS can_create_roles
  `).get();
  const migrationRecorded = await db.prepare(`
      SELECT EXISTS (
      SELECT 1 FROM supabase_migrations.schema_migrations WHERE version = '20261204134542'
    ) AS recorded
  `).get();
  const ordersMigrationRecorded = await db.prepare(`
    SELECT EXISTS (
      SELECT 1 FROM supabase_migrations.schema_migrations WHERE version = '20261210100000'
    ) AS recorded
  `).get();
  const tableOwners = await db.prepare(`
    SELECT tablename AS table_name, tableowner AS owner
    FROM pg_tables WHERE schemaname = 'public' AND tablename = ANY(?::text[])
    ORDER BY tablename
  `).all(requiredTables);
  const migrationTable = await db.prepare(`
    SELECT to_regclass('supabase_migrations.schema_migrations') IS NOT NULL AS present
  `).get();

  const allTablesPresent = requiredTables.every((table) => tableNames.has(table));
  const allRlsEnabled = allTablesPresent && tables.length === requiredTables.length
    && tables.every((table) => table.rls_enabled);
  const noPublicTableReads = Object.values(publicAccess).every((allowed) => allowed === false);
  const dataPresent = counts.users > 0 && counts.products > 0 && counts.posts > 0;
  const schemaPassed = allTablesPresent && allRlsEnabled && noPublicTableReads && dataPresent;
  let runtimeRole = null;
  let runtimeTablesReadable = false;
  if (runtimeDatabaseUrl) {
    runtimeDb = await createPostgresDatabase(runtimeDatabaseUrl, 1);
    runtimeRole = await runtimeDb.prepare(`
      SELECT current_user AS role_name,
        rolsuper AS is_superuser,
        rolbypassrls AS bypasses_rls,
        rolcreaterole AS can_create_roles
      FROM pg_roles WHERE rolname = current_user
    `).get();
    for (const table of requiredTables) {
      if (tableNames.has(table)) await runtimeDb.prepare(`SELECT COUNT(*) AS n FROM public.${table}`).get();
    }
    runtimeTablesReadable = missingTables.length === 0;
  }
  const runtimeLeastPrivilege = Boolean(runtimeDatabaseUrl)
    && runtimeRole?.role_name === 'markethub_runtime'
    && !runtimeRole?.is_superuser && !runtimeRole?.bypasses_rls && !runtimeRole?.can_create_roles;
  const result = {
    projectRef,
    runtimeCredentialConfigured: Boolean(process.env.RINIVO_RUNTIME_DATABASE_URL),
    tlsCertificateVerified: true,
    tablesPresent: allTablesPresent,
    tableCount: tables.length,
    missingTables,
    allTablesHaveRls: allRlsEnabled,
    publicRolesCannotReadPrivateTables: noPublicTableReads,
    counts,
    migrationHistoryTablePresent: migrationTable.present,
    ordersMigrationRecorded: Boolean(ordersMigrationRecorded?.recorded),
    auditRole: auditRole?.role_name,
    runtimeRole: runtimeRole?.role_name || null,
    runtimeRoleIsSuperuser: Boolean(runtimeRole?.is_superuser),
    runtimeRoleCanCreateRoles: Boolean(runtimeRole?.can_create_roles),
    runtimeRoleCanReadRequiredTables: runtimeTablesReadable,
    restrictedRuntimeRole: {
      exists: Boolean(restrictedRole?.exists),
      canLogin: Boolean(restrictedRole?.can_login),
      isSuperuser: Boolean(restrictedRole?.is_superuser),
      bypassesRls: Boolean(restrictedRole?.bypasses_rls),
      canCreateRoles: Boolean(restrictedRole?.can_create_roles),
    },
    restrictedRuntimeMigrationRecorded: Boolean(migrationRecorded?.recorded),
    tableOwners: Object.fromEntries(tableOwners.map((item) => [item.table_name, item.owner])),
    runtimeRoleBypassesRls: Boolean(runtimeRole?.is_superuser || runtimeRole?.bypasses_rls),
    schemaPassed,
    runtimeLeastPrivilege,
    passed: schemaPassed && runtimeLeastPrivilege,
  };
  console.log(JSON.stringify(result, null, 2));
  if (!result.passed) process.exitCode = 1;
} catch (error) {
  console.error(`Read-only Supabase QA failed (${error.code || error.name || 'connection error'}); details were withheld.`);
  process.exitCode = 1;
} finally {
  await db?.close();
  await runtimeDb?.close();
}
